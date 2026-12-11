<?php
require("db.php");

if (!isset($_SESSION['n_login'])) {
  http_response_code(403);
  exit("Unauthorized");
}

$user_id = intval($_SESSION['n_login']);
$x = intval($_POST["x"]);
$y = intval($_POST["y"]);
$z = intval($_POST["z"] ?? 0); // 新增 z 座標，預設 0

$stmt = $mysqli->prepare("
  INSERT INTO mined_player_position (user_id, x, y, z, hp)
  VALUES (?, ?, ?, ?, 100)
  ON DUPLICATE KEY UPDATE x = VALUES(x), y = VALUES(y), z = VALUES(z)
");
$stmt->bind_param("iiii", $user_id, $x, $y, $z);
$stmt->execute();
