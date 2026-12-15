<?php
require_once("db.php");

$x = (int)$_POST['x'];
$y = (int)$_POST['y'];
$z = isset($_POST['z']) ? (int)$_POST['z'] : 0; // ✅ 預設表世界 z=0

// ✅ 查詢該地塊 put_item 中的妖魂數量（加上 z 條件）
$stmt = $mysqli->prepare("SELECT put_item FROM mined_blocks WHERE x = ? AND y = ? AND z = ?");
$stmt->bind_param("iii", $x, $y, $z);
$stmt->execute();
$result = $stmt->get_result();
$row = $result->fetch_assoc();

if (!$row) {
  echo json_encode(["success" => false, "message" => "找不到地塊資料"]);
  exit;
}

$put_item = json_decode($row['put_item'], true) ?: [];
$soul = isset($put_item["6"]) ? (int)$put_item["6"] : 0;

// ✅ 沒有妖魂不可生怪
if ($soul <= 0) {
  echo json_encode(["success" => false, "message" => "此地沒有可用的妖魂"]);
  exit;
}

// 計算 atk 值
$atk = intdiv($soul, 5);

// 隨機取出一隻 atk 相符的非主動怪物
$stmt = $mysqli->prepare("SELECT id FROM mined_monster WHERE atk = ? and act=0");
$stmt->bind_param("i", $atk);
$stmt->execute();
$result = $stmt->get_result();
$monsters = [];
while ($row = $result->fetch_assoc()) {
  $monsters[] = $row['id'];
}

if (count($monsters) === 0) {
  echo json_encode(["success" => false, "message" => "妖魂異常"]);
  exit;
}

// ✅ 檢查最近的重生點距離：只在大世界（z=0）檢查。
// 小世界座標從 (0,0) 附近開始算，若不分 z 會誤判太靠近大世界重生點，
// 導致學生在自己小世界裡無法建立生怪點；在小世界死亡是傳回入口，
// 本來就不需要防守重生點。
$nearest = ($z === 0) ? getNearestSpawnDistance($mysqli, $x, $y, $z) : null;
if (!is_null($nearest) && $nearest < 5) {
  echo json_encode(["success" => false, "message" => "此區太靠近重生點（距離 " . $nearest . "），無法放置妖魂"]);
  exit;
}

$monster_id = $monsters[array_rand($monsters)]; // 隨機選一隻

// ✅ 插入生怪點（加上 z）
$stmt = $mysqli->prepare("INSERT INTO mined_monster_spawn (x, y, z, monster_id, interval_sec) VALUES (?, ?, ?, ?, 60)");
$stmt->bind_param("iiii", $x, $y, $z, $monster_id);
$stmt->execute();

// ✅ 將該地塊上的妖魂歸零（移除 put_item["6"]）
unset($put_item["6"]);
$new_put_item = !empty($put_item) ? json_encode($put_item, JSON_UNESCAPED_UNICODE) : null;

// ✅ 更新地塊（加上 z）
$stmt = $mysqli->prepare("UPDATE mined_blocks SET put_item = ? WHERE x = ? AND y = ? AND z = ?");
$stmt->bind_param("siii", $new_put_item, $x, $y, $z);
$stmt->execute();

// ✅ 回傳前端
echo json_encode([
  "success" => true,
  "monster_id" => $monster_id,
  "interval_sec" => 60,
  "max_count" => 1
]);
