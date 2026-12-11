<?php
require("db.php");

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$user_id = $_SESSION['n_login'];
$item_id = (int)$_POST['item_id'];
$count   = max(1, (int)$_POST['count']);

// 幣別限定：只允許使用「20 = 水晶碎片」
$currency = 20;

$mysqli->begin_transaction();

try {
  // 1) 查 item rarity（後端決定可否賣與單價）
  $stmt = $mysqli->prepare("SELECT rarity FROM mined_item_name WHERE id = ?");
  $stmt->bind_param("i", $item_id);
  $stmt->execute();
  $stmt->bind_result($rarity);
  if (!$stmt->fetch()) {
    $stmt->close();
    throw new Exception("找不到物品");
  }
  $stmt->close();

  // rarity 檢查：0 或未定義一律不允許賣
  if ((int)$rarity <= 0) {
    throw new Exception("此物品不可賣出");
  }

  // 2) 從背包扣數量（防呆：count 足夠才會扣得動）
  $stmt = $mysqli->prepare("
      UPDATE mined_item
      SET count = count - ?
      WHERE user_id = ? AND item_id = ? AND count >= ?
  ");
  $stmt->bind_param("isii", $count, $user_id, $item_id, $count);
  $stmt->execute();
  if ($stmt->affected_rows === 0) {
    $stmt->close();
    throw new Exception("數量不足");
  }
  $stmt->close();

  // 3) 計價（後端計）並加到「水晶碎片」（item_id=20）
  $unit_price  = max(1, (int)$rarity * 9);  // 賣出單價 = rarity * 9
  $total_price = $unit_price * $count;

  // upsert 貨幣到背包
  $stmt = $mysqli->prepare("
      INSERT INTO mined_item (user_id, item_id, count)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE count = count + VALUES(count)
  ");
  $stmt->bind_param("sii", $user_id, $currency, $total_price);
  $ok = $stmt->execute();
  $stmt->close();

  if (!$ok) throw new Exception("更新貨幣失敗");

  $mysqli->commit();
  echo json_encode([
    "success" => true,
    "unit_price" => $unit_price,
    "total_price" => $total_price,
    "currency" => $currency
  ]);
} catch (Exception $e) {
  $mysqli->rollback();
  echo json_encode(["success" => false, "message" => $e->getMessage()]);
}
