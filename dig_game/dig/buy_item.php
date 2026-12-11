<?php
require("db.php");
header("Content-Type: application/json");

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$user_id = $_SESSION['n_login'];
$npc_id  = intval($_POST['npc_id'] ?? 0);
$item_id = intval($_POST['item_id'] ?? 0);
$count   = intval($_POST['count'] ?? 1);

if (!$user_id || !$npc_id || !$item_id || $count <= 0) {
  echo json_encode(["success" => false, "message" => "參數錯誤"]);
  exit;
}
if ($count > 99) $count = 99; // 上限

// 讀 NPC 設定（items / rate / currency）
$stmt = $mysqli->prepare("SELECT message FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();
if ($res->num_rows === 0) {
  echo json_encode(["success" => false, "message" => "找不到 NPC"]);
  exit;
}
$npc = $res->fetch_assoc();
$config = json_decode($npc['message'], true) ?: [];
$items       = $config['items'] ?? [];
$rate        = intval($config['rate'] ?? 0);
$currency_id = intval($config['currency'] ?? 20);

// ✅ 強制只允許水晶碎片 (item_id=20)
$currency_id = 20;

if (!in_array($item_id, $items, true)) {
  echo json_encode(["success" => false, "message" => "此商品不在販售清單"]);
  exit;
}

// 查商品稀有度
$stmt = $mysqli->prepare("SELECT rarity FROM mined_item_name WHERE id = ?");
$stmt->bind_param("i", $item_id);
$stmt->execute();
$row = $stmt->get_result()->fetch_assoc();
$stmt->close();

if (!$row) {
  echo json_encode(["success" => false, "message" => "找不到商品資料"]);
  exit;
}

$rarity = intval($row['rarity'] ?? 0);

// ✅ rarity=0 或未定義 → 不允許購買
if ($rarity <= 0) {
  echo json_encode(["success" => false, "message" => "此物品不可購買"]);
  exit;
}

// 計價（單價 = rarity*10 + rate）
$price_per_unit = max(0, $rarity * 10 + $rate);
$total_price    = $price_per_unit * $count;

// 幣別提示字（僅訊息用）
$currency_name = "💎 水晶碎片";

$mysqli->begin_transaction();
try {
  // 1) 扣款（條件式，避免競態：餘額不足不會成功）
  $stmt = $mysqli->prepare("
    UPDATE mined_item
    SET count = count - ?
    WHERE user_id = ? AND item_id = ? AND count >= ?
  ");
  $stmt->bind_param("isii", $total_price, $user_id, $currency_id, $total_price);
  $stmt->execute();
  if ($stmt->affected_rows === 0) {
    throw new Exception("$currency_name 不足");
  }
  $stmt->close();

  // 清除 0 或以下（可選）
  $stmt = $mysqli->prepare("DELETE FROM mined_item WHERE user_id = ? AND item_id = ? AND count <= 0");
  $stmt->bind_param("si", $user_id, $currency_id);
  $stmt->execute();
  $stmt->close();

  // 2) 給道具（upsert）
  $stmt = $mysqli->prepare("
    INSERT INTO mined_item (user_id, item_id, count)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE count = count + VALUES(count)
  ");
  $stmt->bind_param("sii", $user_id, $item_id, $count);
  if (!$stmt->execute()) {
    throw new Exception("發放道具失敗");
  }
  $stmt->close();

  // 3) 累積商店營利（earn += rate * count）
  $earn = intval($config['earn'] ?? 0);
  $earn += ($rate * $count);
  $config['earn'] = $earn;
  $new_message = json_encode($config, JSON_UNESCAPED_UNICODE);

  $stmt = $mysqli->prepare("UPDATE mined_npc SET message = ? WHERE id = ?");
  $stmt->bind_param("si", $new_message, $npc_id);
  if (!$stmt->execute()) {
    throw new Exception("更新商店營利失敗");
  }
  $stmt->close();

  $mysqli->commit();
  echo json_encode([
    "success" => true,
    "message" => "✅ 購買成功，共購買 {$count} 個",
    "unit_price" => $price_per_unit,
    "total_price" => $total_price,
    "currency" => $currency_id
  ]);
} catch (Exception $e) {
  $mysqli->rollback();
  echo json_encode(["success" => false, "message" => $e->getMessage()]);
}
