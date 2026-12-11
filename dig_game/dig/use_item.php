<?php
require_once("db.php");
header("Content-Type: application/json");

// ---- input ----
$user_id = isset($_SESSION['n_login']) ? (int)$_SESSION['n_login'] : 0;
$item_id = isset($_POST['item_id']) ? (int)$_POST['item_id'] : 0;

if ($user_id <= 0 || $item_id <= 0) {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => '無效的使用請求']);
    exit;
}

try {
    $mysqli->begin_transaction();

    // 1. 取道具與效果（確認有庫存）
    $sql = "
        SELECT n.default_effect, i.id AS instance_id, i.count
        FROM mined_item i
        JOIN mined_item_name n ON i.item_id = n.id
        WHERE i.user_id = ? AND i.item_id = ? AND i.count > 0
        LIMIT 1
    ";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("ii", $user_id, $item_id);
    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res->fetch_assoc();
    $stmt->close();

    if (!$row) {
        $mysqli->rollback();
        echo json_encode(['success' => false, 'error' => '沒有這個道具或道具數量不足']);
        exit;
    }

    $effect = json_decode($row['default_effect'] ?? '{}', true) ?: [];
    $hp_restored = 0;

    // 2. 判斷是否為補血道具
    if (isset($effect['hp'])) {
        $hp_restored = (int)$effect['hp'];
        
        // 🛑 核心改變：我們在這裡把原本 SELECT hp 和 UPDATE hp 的邏輯全部砍掉了！
        // PHP 現在不知道玩家的真實血量，它只負責告訴前端：「這個道具可以補多少血」
    }

    // 3. 扣除道具數量 (這是 PHP 唯一要做的資料庫更新)
    $stmt = $mysqli->prepare("UPDATE mined_item SET count = count - 1 WHERE user_id = ? AND item_id = ? AND count > 0 LIMIT 1");
    $stmt->bind_param("ii", $user_id, $item_id);
    $stmt->execute();
    $affected = $stmt->affected_rows;
    $stmt->close();

    if ($affected <= 0) {
        $mysqli->rollback();
        echo json_encode(['success' => false, 'error' => '道具使用失敗（庫存不足）']);
        exit;
    }

    $mysqli->commit();

    // 4. 回傳成功與回復量給前端 (不再回傳 new_hp 和 max_hp)
    echo json_encode([
        'success'     => true,
        'hp_restored' => $hp_restored
    ]);

} catch (Throwable $e) {
    if ($mysqli->errno) {
        $mysqli->rollback();
    }
    echo json_encode(['success' => false, 'error' => '系統錯誤', 'detail' => $e->getMessage()]);
}
?>
