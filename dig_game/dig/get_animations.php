<?php
header("Content-Type: application/json; charset=UTF-8");
require_once("db.php");

if (empty($_SESSION['n_login'])) {
    echo json_encode(["error" => "未登入"]);
    exit;
}

$sql = "SELECT id, name, image, frame_count, frame_delay, frame_width, frame_height,
               cols_per_row, start_row, start_col, is_repeat, scale, align, layer, description
        FROM mined_animations
        ORDER BY id ASC";
$result = $mysqli->query($sql);

$animations = [];
while ($row = $result->fetch_assoc()) {
    $animations[] = [
        "id"          => (int)$row["id"],
        "name"        => $row["name"],
        "image"       => $row["image"],
        "frame_count" => (int)$row["frame_count"],
        "frame_delay" => (int)$row["frame_delay"],
        "frame_width" => (int)$row["frame_width"],
        "frame_height"=> (int)$row["frame_height"],
        "cols_per_row"=> (int)$row["cols_per_row"],
        "start_row"   => (int)$row["start_row"],
        "start_col"   => (int)$row["start_col"],
        "is_repeat"   => (int)$row["is_repeat"],
        "scale"       => (float)$row["scale"],
        "align"       => $row["align"] ?? "center",
        "layer"       => $row["layer"] ?? "above",  // ✅ 新增 layer
        "description" => $row["description"] ?? ""
    ];
}

echo json_encode($animations, JSON_UNESCAPED_UNICODE);
