<?php
require("db.php");

$user_id = $_SESSION['n_login'];
if (!$user_id) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$icon = $_POST['icon'] ?? '';
$icon_num = intval($_POST['icon_num'] ?? 0);

$stmt = $mysqli->prepare("UPDATE mined_player_position SET icon = ?, icon_num = ? WHERE user_id = ?");
$stmt->bind_param("sis", $icon, $icon_num, $user_id);
$ok = $stmt->execute();

echo json_encode(["success" => $ok]);
