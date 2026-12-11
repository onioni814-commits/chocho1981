<?php
require_once("db.php");

header("Content-Type: application/json");

// 接收 forge_id 陣列
$idsJson = $_POST['ids'] ?? '[]';
$ids = json_decode($idsJson, true);

if (!is_array($ids) || empty($ids)) {
    echo json_encode(["success" => false, "message" => "無效的鍛造項目"]);
    exit;
}

// 準備 SQL (動態 placeholder)
$placeholders = implode(",", array_fill(0, count($ids), "?"));
$sql = "SELECT forge_id, use_item FROM mined_item_forge WHERE forge_id IN ($placeholders)";
$stmt = $mysqli->prepare($sql);

// 綁定參數
$types = str_repeat("i", count($ids));
$stmt->bind_param($types, ...$ids);
$stmt->execute();
$result = $stmt->get_result();

$recipes = [];
while ($row = $result->fetch_assoc()) {
    $recipes[] = [
        "forge_id" => intval($row["forge_id"]),
        "use_item" => $row["use_item"] // JSON 格式直接傳回
    ];
}

echo json_encode([
    "success" => true,
    "recipes" => $recipes
]);
