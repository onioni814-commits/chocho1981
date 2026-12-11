<?php
require("db.php");
header("Content-Type: application/json");

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$userId = $_SESSION['n_login'];

// 取得前端資料
$data = json_decode(file_get_contents("php://input"), true);
$npcId = intval($data['npc_id'] ?? 0);
$img = $data['img'] ?? '';
$icon_x = intval($data['icon_x'] ?? 0);
$icon_y = intval($data['icon_y'] ?? 0);
$message = $data['message'] ?? '';

// 驗證 message 是否為合法 JSON
if (!is_string($message) || json_decode($message, true) === null) {
  echo json_encode(["success" => false, "message" => "商店設定格式錯誤"]);
  exit;
}

$old = json_decode($message, true);
$rawRate = intval($old['rate'] ?? 0);

// 限制稅金範圍
$rate_warning = "";
if ($rawRate < 0) $rate_warning = "⚠️ 已自動將稅金調整為最小值 0";
elseif ($rawRate > 50) $rate_warning = "⚠️ 已自動將稅金調整為最大值 50";

$rate = max(0, min(50, $rawRate));

// ✅ 確保 items 為純數字陣列
$items = array_map('intval', $old['items'] ?? []);

// ✅ 建立新的 JSON（保留 level）
$newMessage = json_encode([
  "items" => $items,
  "currency" => intval($old["currency"] ?? 20),
  "rate" => $rate,
  "earn" => intval($old["earn"] ?? 0),
  "level" => intval($old["level"] ?? 1)
], JSON_UNESCAPED_UNICODE);

// 查詢 NPC 位置
$stmt = $mysqli->prepare("SELECT x, y, z FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npcId);
$stmt->execute();
$result = $stmt->get_result();
if ($result->num_rows === 0) {
  echo json_encode(["success" => false, "message" => "找不到 NPC"]);
  exit;
}
$npc = $result->fetch_assoc();
$x = $npc['x'];
$y = $npc['y'];
$z = $npc['z'];

// 驗證地塊是否屬於玩家
$stmt2 = $mysqli->prepare("SELECT user_id FROM mined_blocks WHERE x = ? AND y = ? AND z = ?");
$stmt2->bind_param("iii", $x, $y, $z);
$stmt2->execute();
$result2 = $stmt2->get_result();
if ($result2->num_rows === 0) {
  echo json_encode(["success" => false, "message" => "地塊不存在"]);
  exit;
}
$row2 = $result2->fetch_assoc();
if ($row2['user_id'] != $userId) {
  echo json_encode(["success" => false, "message" => "這不是你的商店"]);
  exit;
}

// ✅ 更新 NPC 訊息與圖示
$update = $mysqli->prepare("UPDATE mined_npc SET message = ?, img = ?, icon_x = ?, icon_y = ? WHERE id = ?");
$update->bind_param("ssiii", $newMessage, $img, $icon_x, $icon_y, $npcId);
$success = $update->execute();
if (!$success) {
  echo json_encode(["success" => false, "message" => $mysqli->error]);
  exit;
}

// 查詢更新後的 NPC
$stmt3 = $mysqli->prepare("SELECT * FROM mined_npc WHERE id = ?");
$stmt3->bind_param("i", $npcId);
$stmt3->execute();
$npcResult = $stmt3->get_result();
$npcRow = $npcResult->fetch_assoc();

// 回傳
echo json_encode([
  "success" => true,
  "npc" => $npcRow,
  "warning" => $rate_warning
]);
?>
