<?php
require_once("db.php");

// ✅ 若已存在題目，直接回傳
if (!empty($_SESSION['correct_eng'])) {
    $encoded = base64_encode($_SESSION['correct_eng']);
    echo json_encode(["eng" => $encoded]);
    exit;
}

$sql = "SELECT eng FROM typegame_eng WHERE hard = 1 ORDER BY RAND() LIMIT 1";
$result = $mysqli->query($sql);

if ($row = $result->fetch_assoc()) {
    $_SESSION['correct_eng'] = $row['eng'];
    $encoded = base64_encode($row['eng']);
    echo json_encode([
        "eng" => $encoded
    ]);
} else {
    echo json_encode(["error" => "找不到題目"]);
}
?>
