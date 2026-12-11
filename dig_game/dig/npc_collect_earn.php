<?php
require("db.php");
header("Content-Type: application/json");

$user_id = $_SESSION['n_login'] ?? '';
$npc_id = intval($_POST['npc_id'] ?? 0);

if (!$user_id || !$npc_id) {
  echo json_encode(["success" => false, "message" => "參數錯誤"]);
  exit;
}

// 讀取 NPC 設定與地塊資訊
$stmt = $mysqli->prepare("
  SELECT n.id, n.type, n.x, n.y, n.z, n.message, b.user_id AS owner_id
  FROM mined_npc n
  LEFT JOIN mined_blocks b ON b.x = n.x AND b.y = n.y AND b.z = n.z
  WHERE n.id = ?
");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();

if ($res->num_rows === 0) {
  echo json_encode(["success" => false, "message" => "找不到 NPC"]);
  exit;
}

$row = $res->fetch_assoc();

// 確認 NPC 類型（僅支援 3類型）
if (!in_array($row['type'], ['shop', 'forge', 'enhance'])) {
  echo json_encode(["success" => false, "message" => "此 NPC 類型無法收取營利"]);
  exit;
}

// 確認玩家是否擁有 NPC 所在地塊
if ($row['owner_id'] != $user_id) {
  echo json_encode(["success" => false, "message" => "你不是該地塊的擁有者，無法收取營利"]);
  exit;
}

$config = json_decode($row['message'], true);
$earn = intval($config['earn'] ?? 0);
$currency_id = intval($config['currency'] ?? 20); // 預設水晶碎片

if ($earn <= 0) {
  echo json_encode(["success" => false, "message" => "沒有可收取的營利"]);
  exit;
}

// 將收益加到玩家背包
$mysqli->query("
  INSERT INTO mined_item (user_id, item_id, count)
  VALUES ('$user_id', $currency_id, $earn)
  ON DUPLICATE KEY UPDATE count = count + $earn
");

// 歸零 NPC 的營利
$config['earn'] = 0;
$new_message = json_encode($config, JSON_UNESCAPED_UNICODE);

$stmt = $mysqli->prepare("UPDATE mined_npc SET message = ? WHERE id = ?");
$stmt->bind_param("si", $new_message, $npc_id);
$stmt->execute();

echo json_encode([
  "success" => true,
  "amount" => $earn
]);
