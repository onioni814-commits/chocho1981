<?php
require_once("db.php");

$sql = "SELECT sub, sub_s FROM typegame_sub WHERE hard = 1 ORDER BY RAND() LIMIT 1";
$result = $mysqli->query($sql);

// ✅ 如果已經有題目，直接回傳
if (!empty($_SESSION['correct_answer']) && !empty($_SESSION['correct_sub_s'])) {
    echo json_encode([
        "sub" => $_SESSION["correct_answer"],
        "sub_s" => $_SESSION["correct_sub_s"]
    ]);
    exit;
}

// ✅ 否則從資料庫出新題目
$sql = "SELECT sub, sub_s FROM typegame_sub WHERE hard = 1 ORDER BY RAND() LIMIT 1";
$result = $mysqli->query($sql);

if ($row = $result->fetch_assoc()) {
    $_SESSION['correct_answer'] = $row['sub'];
    $_SESSION['correct_sub_s'] = $row['sub_s']; // ✅ 新增：注音也記下來
    echo json_encode([
        "sub" => $row["sub"],
        "sub_s" => $row["sub_s"]
    ]);
} else {
    echo json_encode(["error" => "找不到題目"]);
}


?>


