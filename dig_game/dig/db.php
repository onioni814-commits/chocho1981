<?php
session_start(); // 一定要先呼叫
if (empty($_SESSION['n_login'])) {
	header("Location: ../type/index.php");
	exit;
}
$userId = $_SESSION['n_login'];

$host = 'localhost';
$user = 'root';
$pass = 'Cho1826172701@';
$dbname = 'vic';

$mysqli = new mysqli($host, $user, $pass, $dbname);
if ($mysqli->connect_errno) {
    http_response_code(500);
    echo json_encode(["error" => "Failed to connect to MySQL: " . $mysqli->connect_error]);
    exit();
}
$mysqli->set_charset("utf8mb4");


function getNearestSpawnDistance($mysqli, $x, $y) {
    // 使用 SQL 計算曼哈頓距離並排序取最近一筆
    $stmt = $mysqli->prepare("
        SELECT ABS(x - ?) + ABS(y - ?) AS distance
        FROM mined_monster_spawn
        ORDER BY distance ASC
        LIMIT 1
    ");
    $stmt->bind_param("ii", $x, $y);
    $stmt->execute();
    $result = $stmt->get_result();
    $row = $result->fetch_assoc();

    return $row ? (int)$row['distance'] : null; // 回傳最近距離或 null（如果沒有資料）
}

?>
