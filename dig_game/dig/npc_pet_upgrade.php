<?php
require("db.php");
header("Content-Type: application/json");

// 1. 驗證登入與參數
if (!isset($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}

$user_id = $_SESSION['n_login'];
$npc_id = intval($_POST['npc_id'] ?? 0);

if (!$npc_id) {
    echo json_encode(["success" => false, "message" => "參數錯誤"]);
    exit;
}

// 2. 讀取 NPC 資料
$stmt = $mysqli->prepare("SELECT * FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();

if ($res->num_rows === 0) {
    echo json_encode(["success" => false, "message" => "找不到寵物"]);
    exit;
}

$npc = $res->fetch_assoc();

// 檢查主人權限
if ($npc['user_id'] != $user_id) {
    echo json_encode(["success" => false, "message" => "這不是你的寵物"]);
    exit;
}

// 3. 解析數值與檢查經驗值
$config = json_decode($npc['message'], true) ?: [];
$currentLevel = intval($config['level'] ?? 1);
$exp = intval($config['exp'] ?? 0);
$maxExp = $currentLevel * 100;

// 🔥 檢查經驗值是否已滿
if ($exp < $maxExp) {
    echo json_encode(["success" => false, "message" => "經驗值尚未額滿 ({$exp}/{$maxExp})，無法升級"]);
    exit;
}

// 4. 判斷需要的水晶 ID (狗:57, 貓:58)
$petName = $npc['name'];
$requiredItemId = 0;
$cost = 5; // 升級費用

if (strpos($petName, '狗') !== false) {
    $requiredItemId = 57;
    $crystalName = "狗水晶";
} else if (strpos($petName, '貓') !== false) {
    $requiredItemId = 58;
    $crystalName = "貓水晶";
} else if (strpos($petName, '雞') !== false) {
    $requiredItemId = 59;
    $crystalName = "雞水晶";	
} else {
    // 若無法辨識，預設或報錯 (這邊假設預設狗水晶，或直接擋下)
    echo json_encode(["success" => false, "message" => "無法識別寵物種類，無法升級"]);
    exit;
}

// 5. 檢查玩家背包 (mined_item) 是否有足夠水晶
$stmt = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id = ? AND item_id = ?");
$stmt->bind_param("si", $user_id, $requiredItemId);
$stmt->execute();
$row = $stmt->get_result()->fetch_assoc();
$ownedCount = intval($row['count'] ?? 0);

if ($ownedCount < $cost) {
    echo json_encode(["success" => false, "message" => "升級失敗：你的背包內缺少 {$crystalName} (需要 {$cost} 個，目前擁有 {$ownedCount} 個)"]);
    exit;
}

// 6. 扣除水晶 (參考你的商店升級寫法)
$mysqli->query("UPDATE mined_item SET count = count - $cost WHERE user_id = '$user_id' AND item_id = $requiredItemId");
// 清除數量 <= 0 的紀錄
$mysqli->query("DELETE FROM mined_item WHERE user_id = '$user_id' AND item_id = $requiredItemId AND count <= 0");

// 7. 執行升級邏輯
$nextLevel = $currentLevel + 1;
$config['level'] = $nextLevel;
$config['exp'] = 0;              // 經驗歸零
$config['maxExp'] = $nextLevel * 100; // 更新最大經驗值公式
$config['atk'] = ($config['atk'] ?? 1) + 1; // 攻擊力 +1

// 儲存回資料庫
$new_message = json_encode($config, JSON_UNESCAPED_UNICODE);
$stmt = $mysqli->prepare("UPDATE mined_npc SET message = ? WHERE id = ?");
$stmt->bind_param("si", $new_message, $npc_id);

if ($stmt->execute()) {
    echo json_encode([
        "success" => true, 
        "message" => "✨ 升級成功！寵物已達到 Lv.{$nextLevel}",
        "pet" => [
            "id" => $npc_id,
            "message" => $new_message
        ]
    ]);
} else {
    echo json_encode(["success" => false, "message" => "資料庫更新失敗"]);
}
?>