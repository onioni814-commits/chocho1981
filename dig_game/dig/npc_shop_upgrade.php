<?php
require("db.php");
header("Content-Type: application/json");

$user_id = $_SESSION['n_login'] ?? ($_POST['user_id'] ?? '');
$npc_id = intval($_POST['npc_id'] ?? 0);

if (!$user_id || !$npc_id) {
  echo json_encode(["success" => false, "message" => "參數錯誤"]);
  exit;
}

$upgradeCost = 5;
$blueCrystalId = 7; // 藍水晶的 item_id

// 讀取 NPC 訊息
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
$currentLevel = intval($config['level'] ?? 1);

if ($currentLevel >= 3) {
  echo json_encode(["success" => false, "message" => "已升到最高級"]);
  exit;
}

$nextLevel = $currentLevel + 1;

// 檢查藍水晶數量
$stmt = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id = ? AND item_id = ?");
$stmt->bind_param("si", $user_id, $blueCrystalId);
$stmt->execute();
$row = $stmt->get_result()->fetch_assoc();
$currency = intval($row['count'] ?? 0);

if ($currency < $upgradeCost) {
  echo json_encode(["success" => false, "message" => "藍水晶不足"]);
  exit;
}

// 扣除藍水晶
$mysqli->query("UPDATE mined_item SET count = count - $upgradeCost WHERE user_id = '$user_id' AND item_id = $blueCrystalId");
$mysqli->query("DELETE FROM mined_item WHERE user_id = '$user_id' AND item_id = $blueCrystalId AND count <= 0");

// 更新 NPC 等級
$config['level'] = $nextLevel;
$new_message = json_encode($config, JSON_UNESCAPED_UNICODE);

$stmt = $mysqli->prepare("UPDATE mined_npc SET message = ? WHERE id = ?");
$stmt->bind_param("si", $new_message, $npc_id);
$stmt->execute();

echo json_encode(["success" => true, "message" => "✅ 商店升級至第 {$nextLevel} 級！"]);
?>
