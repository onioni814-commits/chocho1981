<?php
require("db.php");
header("Content-Type: application/json");

$result = $mysqli->query("SELECT id, name, rarity FROM mined_item_name WHERE rarity > 0 ORDER BY rarity DESC, id ASC");
$items = [];
while ($row = $result->fetch_assoc()) {
  $items[] = $row;
}
echo json_encode($items, JSON_UNESCAPED_UNICODE);
