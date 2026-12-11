<?php
require_once("db.php");

header("Content-Type: application/json");

$data = json_decode(file_get_contents("php://input"), true);
$npcId = intval($data['npc_id'] ?? 0);
$message = $data['message'] ?? '{}';
$img = $data['img'] ?? '';
$iconX = intval($data['icon_x'] ?? 0);
$iconY = intval($data['icon_y'] ?? 0);

if (!$npcId) {
    echo json_encode(["success" => false, "message" => "缺少 NPC ID"]);
    exit;
}

// 確認 NPC 是否存在且為 enhance
$sql = "SELECT * FROM mined_npc WHERE id = ? AND type = 'enhance' LIMIT 1";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("i", $npcId);
$stmt->execute();
$npc = $stmt->get_result()->fetch_assoc();

if (!$npc) {
    echo json_encode(["success" => false, "message" => "找不到強化師"]);
    exit;
}

// 更新資料
$sql = "UPDATE mined_npc SET message = ?, img = ?, icon_x = ?, icon_y = ? WHERE id = ? LIMIT 1";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("ssiii", $message, $img, $iconX, $iconY, $npcId);
$stmt->execute();

// 重新抓更新後的 NPC
$sql = "SELECT * FROM mined_npc WHERE id = ? LIMIT 1";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("i", $npcId);
$stmt->execute();
$npc = $stmt->get_result()->fetch_assoc();

echo json_encode(["success" => true, "npc" => $npc]);
