<?php
require_once("db.php");

if (empty($_SESSION['n_login'])) {
    echo json_encode(['items' => []]);
    exit;
}

$userId = $_SESSION['n_login'];

// 撈出玩家已裝備的裝備 (type=equip)
$sql = "
SELECT 
  i.id,
  n.name,
  n.type,
  n.default_effect,
  i.extra_data,
  n.icon 
FROM mined_item i
JOIN mined_item_name n ON i.item_id = n.id
WHERE i.user_id = ?
  AND i.equipped = 1
  AND n.type = 'equip'
";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("i", $userId);
$stmt->execute();
$result = $stmt->get_result();

$items = [];
while ($row = $result->fetch_assoc()) {
    $items[] = [
        'id'             => (int)$row['id'],
        'name'           => $row['name'],
        'type'           => $row['type'],
        'default_effect' => $row['default_effect'], // JSON 格式字串
        'extra_data'     => $row['extra_data'] ?: '{}', // 預設空 JSON
		'icon'           => json_decode($row['icon'], true)
    ];
}

echo json_encode(['items' => $items]);
