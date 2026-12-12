<?php
require("db.php");

$user_id = $_GET['user_id'] ?? '';
$type = $_GET['type'] ?? 'all'; // 預設查全部

if (!$user_id) {
  echo json_encode(["success" => false, "message" => "缺少 user_id"]);
  exit;
}

$data = [];

if ($type === 'put') {
    // ✅ 只查 type='put' 的可放置道具
    $sql = "
        SELECT mi.item_id, mi.count, mn.name, mi.extra_data
        FROM mined_item mi
        JOIN mined_item_name mn ON mi.item_id = mn.id
        WHERE mi.user_id = ? AND mn.type = 'put' AND mi.count > 0
    ";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("s", $user_id);
    $stmt->execute();
    $result = $stmt->get_result();

    while ($row = $result->fetch_assoc()) {
        $data[] = [
            'item_id' => (int)$row['item_id'],
            'name' => $row['name'],
            'count' => (int)$row['count'],
            'extra_data' => $row['extra_data'] ? json_decode($row['extra_data'], true) : null
        ];
    }

} else if ($type === 'all') {
    // ✅ 查詢所有可顯示在背包的道具
    $sql = "
		SELECT 
		  n.id AS item_id,
		  n.name, 
		  n.description,
		  n.type,
		  n.placeable,
		  n.default_effect,
		  n.icon,
		  n.stackable,
		  i.equipped,
		  GROUP_CONCAT(i.extra_data) AS extra_data,  -- 使用 GROUP_CONCAT 聚合 extra_data
		  SUM(i.count) AS count
		FROM mined_item i
		JOIN mined_item_name n ON i.item_id = n.id
		WHERE i.user_id = ? 
		  AND (i.count > 0 OR n.stackable = 0)
		GROUP BY n.id, i.equipped  -- ✅ 注意這裡加上 i.equipped
		ORDER BY n.rarity DESC, n.name ASC
    ";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("s", $user_id);
    $stmt->execute();
    $result = $stmt->get_result();

    while ($row = $result->fetch_assoc()) {
        $data[] = [
            'item_id' => (int)$row['item_id'],
            'name' => $row['name'],
			'description' => $row['description'],
			'type' => $row['type'],
			'placeable' => (int)$row['placeable'],
            'count' => (int)$row['count'],
			'stackable' => (int)$row['stackable'],
			'equipped' => isset($row['equipped']) ? (int)$row['equipped'] : 0,
			'icon' => $row['icon'] ? json_decode($row['icon'], true) : null,
            'default_effect' => $row['default_effect'] ? json_decode($row['default_effect'], true) : null,
            'extra_data' => $row['extra_data'] ? json_decode($row['extra_data'], true) : null  // 返回聚合後的 extra_data
        ];
    }
}

header('Content-Type: application/json');
echo json_encode(["success" => true, "items" => $data]);
?>
