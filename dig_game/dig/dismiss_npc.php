<?php
require_once("db.php");
header('Content-Type: application/json');

// 1. 驗證登入
if (!isset($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}

$user_id = $_SESSION['n_login'];
$npc_id = intval($_POST['npc_id'] ?? 0);

if (!$user_id || !$npc_id) {
    echo json_encode(["success" => false, "message" => "參數錯誤"]);
    exit;
}

// 2. 查詢 NPC 資訊
$stmt = $mysqli->prepare("SELECT * FROM mined_npc WHERE id=?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$npc = $stmt->get_result()->fetch_assoc();

if (!$npc) {
    echo json_encode(["success" => false, "message" => "找不到 NPC"]);
    exit;
}

// 3. 檢查權限 (是否為主人)
if ($npc['user_id'] != $user_id) {
    $creator_id = intval($npc['user_id']);
    $stmt = $mysqli->prepare("SELECT stud_name FROM typegame_stud_base WHERE nid=?");
    $stmt->bind_param("i", $creator_id);
    $stmt->execute();
    $creator = $stmt->get_result()->fetch_assoc();
    $creator_name = $creator ? $creator['stud_name'] : "未知玩家";

    echo json_encode([
        "success" => false,
        "message" => "這是 {$creator_name} 的夥伴，只有 {$creator_name} 才能進行操作"
    ]);
    exit;
}

// 4. 決定要退回的物品 ID
$type = $npc['type'];
$itemId = 0;
$refund = 5; // 固定退回 5 個

if ($type === 'pet') {
    // 🐶🐱🐔 寵物特殊判斷：看名字或圖示來決定退哪種水晶
    
    // 優先判斷名字 (如果玩家沒改名)
    if (strpos($npc['name'], '狗') !== false) {
        $itemId = 57; // 狗水晶
    } else if (strpos($npc['name'], '貓') !== false) {
        $itemId = 58; // 貓水晶
    } else if (strpos($npc['name'], '雞') !== false) {
        $itemId = 59; // 雞水晶 (新增)
    } else {
        // 如果名字被改掉了，用 icon_x 做備案 
        // 0=狗(57), 1=貓(58), 2=雞(59)
        if ($npc['icon_x'] == 1) {
            $itemId = 58;
        } else if ($npc['icon_x'] == 2) {
            $itemId = 59;
        } else {
            $itemId = 57; // 預設回傳狗水晶
        }
    }
} else {
    // 一般 NPC 設定
    $config = [
        "shop" => ["item_id" => 7],
        "forge" => ["item_id" => 3],
        "enhance" => ["item_id" => 21]
    ];
    
    if (isset($config[$type])) {
        $itemId = $config[$type]["item_id"];
    } else {
        echo json_encode(["success" => false, "message" => "無法拆除此類型的 NPC"]);
        exit;
    }
}

// ==========================================
// 🛡️ 開啟交易 (Transaction)
// ==========================================
$mysqli->begin_transaction();

try {
    // A. 更新玩家背包 (退回水晶)
    $stmt = $mysqli->prepare("INSERT INTO mined_item (user_id, item_id, count) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE count = count + ?");
    $stmt->bind_param("iiii", $user_id, $itemId, $refund, $refund);
    if (!$stmt->execute()) {
        throw new Exception("退回物品失敗");
    }

    // B. 刪除 NPC
    $stmt = $mysqli->prepare("DELETE FROM mined_npc WHERE id=? AND user_id=?");
    $stmt->bind_param("ii", $npc_id, $user_id);
    if (!$stmt->execute()) {
        throw new Exception("刪除 NPC 失敗");
    }

    // ✅ 提交交易
    $mysqli->commit();

    echo json_encode([
        "success" => true, 
        "refund" => $refund, 
        "itemId" => $itemId,
        "message" => "已放生 {$npc['name']}，並退回 {$refund} 個水晶"
    ]);

} catch (Exception $e) {
    // ❌ 發生錯誤，全部還原
    $mysqli->rollback();
    echo json_encode(["success" => false, "message" => "系統錯誤: " . $e->getMessage()]);
}
?>