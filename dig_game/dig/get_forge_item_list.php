<?php
require("db.php");
header("Content-Type: application/json; charset=utf-8");

// 查出所有 forge_id 與對應的道具名稱
$sql = "
  SELECT 
    f.id AS forge_row_id,
    f.forge_id,
    n.name
  FROM mined_item_forge f
  LEFT JOIN mined_item_name n ON f.forge_id = n.id
  ORDER BY f.id ASC
";

$result = $mysqli->query($sql);

$list = [];
while ($row = $result->fetch_assoc()) {
  $list[] = [
    'forge_id' => intval($row['forge_id']),
    'name' => $row['name'] ?? '(未命名)'
  ];
}

echo json_encode([
  'success' => true,
  'items' => $list
], JSON_UNESCAPED_UNICODE);
