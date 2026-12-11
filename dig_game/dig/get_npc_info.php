<?php
require("db.php");
header("Content-Type: application/json");

$npc_id = intval($_POST['npc_id'] ?? 0);
if (!$npc_id) {
  echo json_encode(["success" => false, "message" => "缺少 NPC ID"]);
  exit;
}

$stmt = $mysqli->prepare("SELECT * FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();
if ($res->num_rows === 0) {
  echo json_encode(["success" => false, "message" => "找不到 NPC"]);
  exit;
}

$row = $res->fetch_assoc();
$row['message_parsed'] = json_decode($row['message'], true);
echo json_encode(["success" => true, "npc" => $row]);
