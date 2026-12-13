<?php
require_once("db.php");

header("Content-Type: application/json");

if (empty($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}

$user_id = $_SESSION['n_login'] ?? ($_POST['user_id'] ?? '');
$npcId = intval($_POST['npc_id'] ?? 0);

if (!$npcId || !$user_id) {
    echo json_encode(["success" => false, "message" => "缺少參數"]);
    exit;
}

// 查詢 NPC
$sql = "SELECT * FROM mined_npc WHERE id = ? AND type = 'enhance' LIMIT 1";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("i", $npcId);
$stmt->execute();
$npc = $stmt->get_result()->fetch_assoc();

if (!$npc) {
    echo json_encode(["success" => false, "message" => "找不到強化師"]);
    exit;
}

// 解析 NPC message
$message = [];
try {
    $message = json_decode($npc['message'], true);
} catch (Exception $e) {
    $message = [];
}

$maxlv = intval($message['maxlv'] ?? 3);

// 如果已經到達上限 (10)，禁止升級
if ($maxlv >= 10) {
    echo json_encode(["success" => false, "message" => "強化師已達最大等級"]);
    exit;
}

// 升級所需道具：紅水晶 (item_id=21) * 5
$upgradeItemId = 21;
$upgradeAmount = 5;

// 檢查玩家是否有足夠紅水晶
$sql = "SELECT SUM(count) AS total FROM mined_item WHERE user_id = ? AND item_id = ?";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("ii", $user_id, $upgradeItemId);
$stmt->execute();
$row = $stmt->get_result()->fetch_assoc();
$playerCrystals = intval($row['total'] ?? 0);

if ($playerCrystals < $upgradeAmount) {
    echo json_encode(["success" => false, "message" => "紅水晶不足 (需要 5 個)"]);
    exit;
}

if ($npc['user_id'] != $user_id) {
    echo json_encode(["success" => false, "message" => "你不是該強化師的擁有者"]);
    exit;
}

// 扣除紅水晶
function consumeItems($mysqli, $user_id, $itemId, $amount) {
    while ($amount > 0) {
        $sql = "SELECT id, count FROM mined_item WHERE user_id = ? AND item_id = ? ORDER BY count DESC LIMIT 1";
        $stmt = $mysqli->prepare($sql);
        $stmt->bind_param("ii", $user_id, $itemId);
        $stmt->execute();
        $row = $stmt->get_result()->fetch_assoc();
        if (!$row) break;

        if ($row['count'] > $amount) {
            $newCount = $row['count'] - $amount;
            $upd = $mysqli->prepare("UPDATE mined_item SET count = ? WHERE id = ?");
            $upd->bind_param("ii", $newCount, $row['id']);
            $upd->execute();
            $amount = 0;
        } else {
            $amount -= $row['count'];
            $mysqli->query("DELETE FROM mined_item WHERE id = " . intval($row['id']));
        }
    }
}

consumeItems($mysqli, $user_id, $upgradeItemId, $upgradeAmount);

// 升級強化師的 maxlv (最高 10)
$newMaxlv = min($maxlv + 1, 10);
$message['maxlv'] = $newMaxlv;

// 更新 DB
$newMessage = json_encode($message, JSON_UNESCAPED_UNICODE);
$sql = "UPDATE mined_npc SET message = ? WHERE id = ? LIMIT 1";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("si", $newMessage, $npcId);
$stmt->execute();

// 重新抓最新 NPC
$sql = "SELECT * FROM mined_npc WHERE id = ? LIMIT 1";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("i", $npcId);
$stmt->execute();
$npc = $stmt->get_result()->fetch_assoc();

echo json_encode(["success" => true, "npc" => $npc]);
