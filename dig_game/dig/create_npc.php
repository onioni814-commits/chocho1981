<?php
require_once("db.php");
header('Content-Type: application/json');

if (!isset($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}

$user_id = $_SESSION['n_login'];
$x = intval($_POST['x'] ?? 0);
$y = intval($_POST['y'] ?? 0);
$z = intval($_POST['z'] ?? 0);
$type = $_POST['type'] ?? '';

// 1. 允許的類型
$allowed_types = ['shop', 'forge', 'enhance', 'pet', 'mount'];

if (!$user_id || $type === '' || !in_array($type, $allowed_types) 
    || !isset($_POST['x']) || !isset($_POST['y']) || !isset($_POST['z'])) {
    echo json_encode(["success" => false, "message" => "參數錯誤"]);
    exit;
}

// 2. 讀取該地塊物品
$stmt = $mysqli->prepare("SELECT put_item FROM mined_blocks WHERE x=? AND y=? AND z=?");
$stmt->bind_param("iii", $x, $y, $z);
$stmt->execute();
$row = $stmt->get_result()->fetch_assoc();

if (!$row) {
    echo json_encode(["success" => false, "message" => "找不到地塊"]);
    exit;
}

$put_item = json_decode($row['put_item'], true) ?: [];

// 3. 檢查此地點是否已有 NPC
$stmt = $mysqli->prepare("SELECT COUNT(*) AS cnt FROM mined_npc WHERE x = ? AND y = ? AND z = ?");
$stmt->bind_param("iii", $x, $y, $z);
$stmt->execute();
$check = $stmt->get_result()->fetch_assoc();
if ($check['cnt'] > 0) {
    echo json_encode(["success" => false, "message" => "此地已有 NPC"]);
    exit;
}

// 4. 檢查 5 格內是否有 NPC
$stmt = $mysqli->prepare("SELECT x, y FROM mined_npc WHERE z = ?");
$stmt->bind_param("i", $z);
$stmt->execute();
$result = $stmt->get_result();
while ($npc = $result->fetch_assoc()) {
    $dist = abs($npc['x'] - $x) + abs($npc['y'] - $y);
    if ($dist < 5) {
        echo json_encode(["success" => false, "message" => "距離太近（5 格內已有 NPC）"]);
        exit;
    }
}

// ==========================================
// 5. 設定 NPC 參數
// ==========================================

$targetConfig = [];

// 🔧 配合升級公式 (Lv * 100)，初始 maxExp 改為 100
$petMessage = json_encode([
    "follow" => 0, 
    "atk" => 1, 
    "level" => 1, 
    "exp" => 0, 
    "maxExp" => 100, 
    "lastExpTime" => 0
]);

if ($type === 'mount') {
    // 🐎 坐騎：每人限一匹（第一版）
    $stmt = $mysqli->prepare("SELECT COUNT(*) AS cnt FROM mined_npc WHERE user_id=? AND type='mount'");
    $stmt->bind_param("i", $user_id);
    $stmt->execute();
    if ($stmt->get_result()->fetch_assoc()['cnt'] > 0) {
        echo json_encode(["success" => false, "message" => "你已經有坐騎了，先放生舊的才能召喚新的"]);
        exit;
    }
    // 馬水晶 (69)
    if (isset($put_item['69']) && $put_item['69'] >= 5) {
        $targetConfig = [
            "item_id" => 69,
            "name" => "馬",
            "img" => "img/actor/horses.png",
            "message" => json_encode(["riding" => 0]),
            "icon_x" => 0,
            "icon_y" => 0
        ];
    } else {
        echo json_encode(["success" => false, "message" => "缺少馬水晶 (需要 5 個 ID:69)"]);
        exit;
    }
}
else if ($type === 'pet') {
    // 🐶 狗水晶 (57)
    if (isset($put_item['57']) && $put_item['57'] >= 5) {
        $targetConfig = [
            "item_id" => 57,
            "name" => "狗",
            "img" => "img/actor/Nature.png",
            "message" => $petMessage,
            "icon_x" => 0, 
            "icon_y" => 0
        ];
    } 
    // 🐱 貓水晶 (58)
    else if (isset($put_item['58']) && $put_item['58'] >= 5) {
        $targetConfig = [
            "item_id" => 58,
            "name" => "貓",
            "img" => "img/actor/Nature.png",
            "message" => $petMessage,
            "icon_x" => 1, 
            "icon_y" => 0
        ];
    }
    // 🐔 雞水晶 (59) - [新增區塊]
    else if (isset($put_item['59']) && $put_item['59'] >= 5) {
        $targetConfig = [
            "item_id" => 59,
            "name" => "雞",
            "img" => "img/actor/Nature.png", // 假設都在同一張圖
            "message" => $petMessage,
            "icon_x" => 2, // 指定為 2
            "icon_y" => 0  // 假設與貓狗同一排
        ];
    }
    else {
        // 修改錯誤訊息，包含 59
        echo json_encode(["success" => false, "message" => "缺少寵物水晶 (需要 5 個 ID:57, 58 或 59)"]);
        exit;
    }
} 
else {
    // 一般 NPC
    $staticConfig = [
        "shop" => [
            "item_id" => 7, "name" => "商人", "img" => "img/actor/People1.png",
            "message" => json_encode(["items" => [2,4,5], "currency" => 20, "rate" => 5, "earn" => 0]),
            "icon_x" => 0, "icon_y" => 1
        ],
        "forge" => [
            "item_id" => 3, "name" => "鍛造師", "img" => "img/actor/People5.png",
            "message" => json_encode(["items" => [17,18], "currency" => 20, "rate" => 5, "earn" => 0]),
            "icon_x" => 0, "icon_y" => 0
        ],
        "enhance" => [
            "item_id" => 21, "name" => "強化師", "img" => "img/actor/People4.png",
            "message" => json_encode(["maxlv" => 3, "currency" => 20, "rate" => 5, "earn" => 0]),
            "icon_x" => 2, "icon_y" => 0
        ]
    ];
    
    if (!isset($staticConfig[$type])) {
         echo json_encode(["success" => false, "message" => "未知的 NPC 類型"]);
         exit;
    }
    $targetConfig = $staticConfig[$type];
}

// 6. 檢查物品數量 (再次防呆)
$itemId = $targetConfig["item_id"];
if (!isset($put_item[(string)$itemId]) || $put_item[(string)$itemId] < 5) {
    echo json_encode(["success" => false, "message" => "物品數量不足"]);
    exit;
}

// ==========================================
// 🛡️ 開啟資料庫交易 (Transaction)
// ==========================================
$mysqli->begin_transaction();

try {
    // A. 扣除物品
    $put_item[(string)$itemId] -= 5;
    if ($put_item[(string)$itemId] <= 0) {
        unset($put_item[(string)$itemId]);
    }
    // 確保空陣列轉為物件 "{}"，避免 SQL 存成 "[]"
    $new_put_item = !empty($put_item) ? json_encode($put_item) : "{}"; 

    $stmt = $mysqli->prepare("UPDATE mined_blocks SET put_item=? WHERE x=? AND y=? AND z=?");
    $stmt->bind_param("siii", $new_put_item, $x, $y, $z);
    if (!$stmt->execute()) {
        throw new Exception("更新地塊失敗");
    }

    // B. 新增 NPC
    $stmt = $mysqli->prepare("INSERT INTO mined_npc (user_id, name, type, message, img, x, y, z, icon_x, icon_y) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->bind_param("isssssiiii", 
        $user_id, 
        $targetConfig["name"], 
        $type, 
        $targetConfig["message"], 
        $targetConfig["img"], 
        $x, 
        $y, 
        $z,
        $targetConfig["icon_x"], 
        $targetConfig["icon_y"]
    );

    if (!$stmt->execute()) {
        throw new Exception("建立 NPC 失敗");
    }
    
    $npcId = $mysqli->insert_id;

    // ✅ 全部成功，提交交易
    $mysqli->commit();

    // 回傳成功資料
    echo json_encode([
        "success" => true,
        "usedItemId" => $itemId,
        "npc" => [
            "id" => $npcId,
            "user_id" => $user_id,
            "name" => $targetConfig["name"],
            "type" => $type,
            "message" => $targetConfig["message"],
            "img" => $targetConfig["img"],
            "icon_x" => $targetConfig["icon_x"],
            "icon_y" => $targetConfig["icon_y"],
            "x" => $x,
            "y" => $y,
            "z" => $z,
            "facing" => "down",
            "frame" => 1
        ]
    ]);

} catch (Exception $e) {
    // ❌ 發生錯誤，回滾 (把扣掉的物品還原)
    $mysqli->rollback();
    echo json_encode(["success" => false, "message" => "系統錯誤: " . $e->getMessage()]);
}
?>