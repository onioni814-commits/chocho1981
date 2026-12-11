<?php
require("db.php");

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$user_id = $_SESSION['n_login'];
$item_id = (int)($_POST['item_id'] ?? 0);
$equip = (int)($_POST['equip'] ?? 0);

if (!$user_id || !$item_id) {
  echo json_encode(["success" => false, "message" => "缺少參數"]);
  exit;
}

// 先查該物品目前 equipped 狀態
$stmt = $mysqli->prepare("SELECT equipped FROM mined_item WHERE user_id = ? AND item_id = ?");
$stmt->bind_param("si", $user_id, $item_id);
$stmt->execute();
$res = $stmt->get_result()->fetch_assoc();

if (!$res) {
  echo json_encode(["success" => false, "message" => "背包中沒有這件物品"]);
  exit;
}

$currentEquipped = (int)$res['equipped'];

// 如果前端傳來的 equip 和實際狀態一樣 → 自動反轉
if ($equip === $currentEquipped) {
  $equip = $currentEquipped ? 0 : 1;
}

// 取得該道具的 default_effect
$stmt = $mysqli->prepare("SELECT default_effect FROM mined_item_name WHERE id = ?");
$stmt->bind_param("i", $item_id);
$stmt->execute();
$result = $stmt->get_result();
$item = $result->fetch_assoc();

if (!$item) {
  echo json_encode(["success" => false, "message" => "找不到道具資料"]);
  exit;
}

$default_effect = isset($item['default_effect']) && !empty($item['default_effect']) 
    ? json_decode($item['default_effect'], true) 
    : null;

// 如果是要裝備，檢查是否有同 slot 已裝備
if ($equip === 1 && $default_effect && isset($default_effect['slot'])) {
  $slot = $default_effect['slot'];

  $stmt = $mysqli->prepare("SELECT m.item_id, n.default_effect 
                              FROM mined_item m 
                              JOIN mined_item_name n ON m.item_id = n.id 
                             WHERE m.user_id = ? AND m.equipped = 1");
  $stmt->bind_param("i", $user_id);
  $stmt->execute();
  $result = $stmt->get_result();

  while ($existing_item = $result->fetch_assoc()) {
    $existing_effect = json_decode($existing_item['default_effect'], true);
    if (isset($existing_effect['slot']) && $existing_effect['slot'] == $slot) {
      echo json_encode(["success" => false, "message" => "同部位已有裝備，無法重複裝備"]);
      exit;
    }
  }
}

// 更新 equip 狀態
$stmt = $mysqli->prepare("UPDATE mined_item SET equipped = ? WHERE user_id = ? AND item_id = ?");
$stmt->bind_param("isi", $equip, $user_id, $item_id);
$success = $stmt->execute();

if ($success) {
  echo json_encode([
    "success" => true,
    "equip" => $equip,
    "message" => $equip ? "已裝備" : "已卸下"
  ]);
} else {
  echo json_encode(["success" => false, "message" => "更新失敗"]);
}
?>
