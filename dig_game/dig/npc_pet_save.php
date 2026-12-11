<?php
require("db.php");
header('Content-Type: application/json');

// 1. 驗證參數與登入
$pet_id = intval($_POST['npc_id'] ?? 0);
$user_id = $_SESSION['n_login'] ?? 0;

if (!$pet_id || !$user_id) {
    exit(json_encode(["success" => false, "message" => "參數錯誤或未登入"]));
}

// 2. 取出這隻寵物 (檢查主人權限)
$stmt = $mysqli->prepare("SELECT user_id, message, name FROM mined_npc WHERE id=? AND type='pet' LIMIT 1");
$stmt->bind_param("i", $pet_id);
$stmt->execute();
$pet = $stmt->get_result()->fetch_assoc();
$stmt->close();

if (!$pet || $pet['user_id'] != $user_id) {
    exit(json_encode(["success" => false, "message" => "只有主人可以操作"]));
}

// 解析目前的設定
$config = json_decode($pet['message'], true) ?? [];
// 判斷目前狀態：如果是 empty (0, null, false) 代表沒在跟隨
$isCurrentlyFollowing = !empty($config['follow']); 

// =========================================================
// 🛡️ [新增] 數量限制檢查邏輯
// =========================================================

// 如果「目前沒在跟隨」(代表玩家想改成跟隨)，才需要檢查數量
if (!$isCurrentlyFollowing) {
    
    // 撈出該玩家所有「跟隨中」的寵物
    // 注意：我們需要把 message 拿出來解析，因為 follow 藏在 JSON 裡
    $stmt = $mysqli->prepare("SELECT message FROM mined_npc WHERE user_id=? AND type='pet'");
    $stmt->bind_param("i", $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    
    $activeCount = 0;
    while ($row = $result->fetch_assoc()) {
        $msg = json_decode($row['message'], true) ?? [];
        // 如果這隻寵物的 follow 為真 (1 或 true)
        if (!empty($msg['follow'])) {
            $activeCount++;
        }
    }
    $stmt->close();

    // 限制最大數量 (這裡設為 2)
    if ($activeCount >= 2) {
        exit(json_encode([
            "success" => false, 
            "message" => "❌ 隊伍已滿！最多只能攜帶 2 隻寵物 (目前已攜帶 {$activeCount} 隻)"
        ]));
    }
}
// =========================================================

// 3. 執行狀態切換 (Toggle)
// 如果原本是跟隨(true)，改成 0；原本是待機(false)，改成 1
$config['follow'] = $isCurrentlyFollowing ? 0 : 1;
$newMessage = json_encode($config, JSON_UNESCAPED_UNICODE);

// 4. 更新資料庫
$stmt = $mysqli->prepare("UPDATE mined_npc SET message=? WHERE id=?");
$stmt->bind_param("si", $newMessage, $pet_id);

if ($stmt->execute()) {
    echo json_encode(["success" => true, "follow" => $config['follow']]);
} else {
    echo json_encode(["success" => false, "message" => "資料庫更新失敗"]);
}

$stmt->close();
?>