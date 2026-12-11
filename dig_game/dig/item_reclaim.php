<?php
header('Content-Type: application/json; charset=utf-8');
require("db.php");

$user_id = $_SESSION['n_login'] ?? '';
$x = isset($_POST['x']) ? (int)$_POST['x'] : 0;
$y = isset($_POST['y']) ? (int)$_POST['y'] : 0;
$z = isset($_POST['z']) ? (int)$_POST['z'] : 0;

$item_id_raw = $_POST['item_id'] ?? null;
$reclaim_all = ($item_id_raw === null) || (is_string($item_id_raw) && strcasecmp($item_id_raw, 'all') === 0);

// ✅ 定義超級使用者 ID（你可以改成從設定檔讀取）
$SUPER_USER_ID = 213;

if (!$user_id) {
  echo json_encode(["success" => false, "message" => "資料不完整（缺少 user_id）"]);
  exit;
}

// 讀取地塊資料（加上地塊所有者）
$stmt = $mysqli->prepare("SELECT id, user_id AS owner_id, put_item FROM mined_blocks WHERE x = ? AND y = ? AND z = ?");
$stmt->bind_param("iii", $x, $y, $z);
$stmt->execute();
$res = $stmt->get_result();
$row = $res->fetch_assoc();

if (!$row) {
  echo json_encode(["success" => false, "message" => "找不到此區塊"]);
  exit;
}

$block_owner_id = $row['owner_id'];

// ✅ 判斷權限
$is_super_user = ($user_id === $SUPER_USER_ID);
if (!$is_super_user && intval($block_owner_id) !== intval($user_id)) {
  echo json_encode(["success" => false, "message" => "你不是此地塊的擁有者"]);
  exit;
}

if (!$row['put_item']) {
  echo json_encode(["success" => false, "message" => "此區塊無道具"]);
  exit;
}

$put_item = json_decode($row['put_item'], true);
if (!is_array($put_item) || empty($put_item)) {
  echo json_encode(["success" => false, "message" => "沒有可收回的道具"]);
  exit;
}

// ✅ 決定「收回道具要加給誰」
//   - 一般玩家：加回自己
//   - 超級使用者：加回地塊擁有者
$recipient_user_id = $is_super_user ? $block_owner_id : $user_id;

// === 單一收回 ===
if (!$reclaim_all) {
  $item_id = (string)$item_id_raw;

  if (!isset($put_item[$item_id])) {
    echo json_encode(["success" => false, "message" => "該道具不存在於此地塊"]);
    exit;
  }

  $count = (int)$put_item[$item_id];

  $mysqli->begin_transaction();
  try {
    $stmt = $mysqli->prepare("
      INSERT INTO mined_item (user_id, item_id, count)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE count = count + VALUES(count)
    ");
    $iid = (int)$item_id;
    $stmt->bind_param("sii", $recipient_user_id, $iid, $count);
    $stmt->execute();

    unset($put_item[$item_id]);
    $new_put_item_json = empty($put_item) ? null : json_encode($put_item, JSON_UNESCAPED_UNICODE);

    $stmt = $mysqli->prepare("UPDATE mined_blocks SET put_item = ? WHERE x = ? AND y = ? AND z = ?");
    $stmt->bind_param("siii", $new_put_item_json, $x, $y, $z);
    $stmt->execute();

    $mysqli->commit();
  } catch (Throwable $e) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "message" => "收回失敗（交易錯誤）"]);
    exit;
  }

  $name = "道具 {$item_id}";
  $stmt = $mysqli->prepare("SELECT name FROM mined_item_name WHERE id = ?");
  $iid = (int)$item_id;
  $stmt->bind_param("i", $iid);
  $stmt->execute();
  $r2 = $stmt->get_result();
  if ($r2 && ($nrow = $r2->fetch_assoc())) {
    $name = $nrow['name'];
  }

  echo json_encode([
    "success" => true,
    "message" => $is_super_user
        ? "✅ 已幫 ID {$block_owner_id} 的玩家收回「{$name}」x{$count}"
        : "✅ 已收回「{$name}」x{$count}",
    "item_id" => (int)$item_id,
    "count"   => $count,
    "recipient" => $recipient_user_id
  ]);
  exit;
}

// === 全部收回 ===
$items_to_reclaim = [];
$total_count = 0;
foreach ($put_item as $k => $v) {
  $iid = (int)$k;
  $cnt = (int)$v;
  if ($cnt > 0) {
    $items_to_reclaim[$iid] = ($items_to_reclaim[$iid] ?? 0) + $cnt;
    $total_count += $cnt;
  }
}

if (empty($items_to_reclaim)) {
  echo json_encode(["success" => false, "message" => "沒有可收回的道具"]);
  exit;
}

$mysqli->begin_transaction();
try {
  $stmt = $mysqli->prepare("
    INSERT INTO mined_item (user_id, item_id, count)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE count = count + VALUES(count)
  ");
  foreach ($items_to_reclaim as $iid => $cnt) {
    $stmt->bind_param("sii", $recipient_user_id, $iid, $cnt);
    $stmt->execute();
  }

  // 移除 put_item
  foreach ($items_to_reclaim as $iid => $_cnt) {
    unset($put_item[(string)$iid]);
  }
  $new_put_item_json = empty($put_item) ? null : json_encode($put_item, JSON_UNESCAPED_UNICODE);

  $stmt = $mysqli->prepare("UPDATE mined_blocks SET put_item = ? WHERE x = ? AND y = ? AND z = ?");
  $stmt->bind_param("siii", $new_put_item_json, $x, $y, $z);
  $stmt->execute();

  $mysqli->commit();
} catch (Throwable $e) {
  $mysqli->rollback();
  echo json_encode(["success" => false, "message" => "收回失敗（交易錯誤）"]);
  exit;
}

// 名稱查詢
$names = [];
if (!empty($items_to_reclaim)) {
  $ids = array_keys($items_to_reclaim);
  $placeholders = implode(',', array_fill(0, count($ids), '?'));
  $types = str_repeat('i', count($ids));
  $sql = "SELECT id, name FROM mined_item_name WHERE id IN ($placeholders)";
  $stmt = $mysqli->prepare($sql);

  $bindParams = array_merge([$types], $ids);
  $tmp = [];
  foreach ($bindParams as $k => $v) {
    $tmp[$k] = &$bindParams[$k];
  }
  call_user_func_array([$stmt, 'bind_param'], $tmp);

  $stmt->execute();
  $r3 = $stmt->get_result();
  while ($nr = $r3->fetch_assoc()) {
    $names[(int)$nr['id']] = $nr['name'];
  }
}

$items_summary_parts = [];
foreach ($items_to_reclaim as $iid => $cnt) {
  $n = $names[$iid] ?? ("道具 " . $iid);
  $items_summary_parts[] = $n . " x" . $cnt;
}
$items_summary = implode('、', $items_summary_parts);

$message = $is_super_user
  ? "✅ 已幫 ID {$block_owner_id} 的玩家收回：{$items_summary}"
  : "✅ 已收回：{$items_summary}";

echo json_encode([
  "success"   => true,
  "all"       => true,
  "message"   => $message,
  "reclaimed" => $items_to_reclaim,
  "recipient" => $recipient_user_id,
  "names"     => $names
], JSON_UNESCAPED_UNICODE);

?>
