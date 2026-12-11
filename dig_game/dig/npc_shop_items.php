<?php
require("db.php");
header("Content-Type: application/json");

$user_id = $_SESSION['n_login'] ?? '';
$npc_id = intval($_POST['npc_id'] ?? 0);
$items = $_POST['items'] ?? [];

if (!$user_id || !$npc_id || !is_array($items)) {
  echo json_encode(["success" => false, "message" => "參數錯誤"]);
  exit;
}

// 讀取 NPC 資料
$stmt = $mysqli->prepare("SELECT message FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();
if ($res->num_rows === 0) {
  echo json_encode(["success" => false, "message" => "找不到 NPC"]);
  exit;
}

$npc = $res->fetch_assoc();
$config = json_decode($npc['message'], true);
$level = $config['level'] ?? 1;

// 根據等級決定上限
$maxItems = [1 => 4, 2 => 8, 3 => 12][$level] ?? 4;

if (count($items) > $maxItems) {
  echo json_encode(["success" => false, "message" => "超過可販售上限（最多 $maxItems 個）"]);
  exit;
}

// 過濾非法 item
$ids = array_map('intval', $items);
$idList = implode(",", $ids);
$q = $mysqli->query("SELECT id FROM mined_item_name WHERE id IN ($idList) AND rarity > 0");
$valid = [];
while ($r = $q->fetch_assoc()) $valid[] = intval($r['id']);

if (count($valid) != count($items)) {
  echo json_encode(["success" => false, "message" => "包含無效或不可販售的道具"]);
  exit;
}

// 儲存回 message
$config['items'] = $valid;
$new_message = json_encode($config, JSON_UNESCAPED_UNICODE);

$stmt = $mysqli->prepare("UPDATE mined_npc SET message=? WHERE id=?");
$stmt->bind_param("si", $new_message, $npc_id);
$stmt->execute();

echo json_encode(["success" => true, "message" => "✅ 商店商品已更新"]);
