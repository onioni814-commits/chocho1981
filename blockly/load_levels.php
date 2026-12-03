<?php
session_start();
require_once("../db.php");

header("Content-Type: application/json; charset=utf-8");

$user_id = $_SESSION['n_login'] ?? 0;
$level_id = isset($_GET['id']) ? (int)$_GET['id'] : 1;
// ✨ 新增：接收 mission 參數 (預設為 0 主線)
$mission_id = isset($_GET['mission']) ? (int)$_GET['mission'] : 0;

// 讀取單一關卡資料 (關卡本身的設定檔與 Mission 無關，不用改)
$sql = "SELECT * FROM blockly_levels WHERE id = $level_id LIMIT 1";
$res = $conn->query($sql);

if (!$res || $res->num_rows === 0) {
    echo json_encode(["error" => "關卡不存在"]);
    exit;
}

$row = $res->fetch_assoc();

// 建立關卡資料陣列
$level = [
    'id' => (int)$row['id'],
    'title' => $row['title'],
    'description' => $row['description'],
    'start' => [
        'x' => (int)$row['start_x'],
        'y' => (int)$row['start_y']
    ],
    'target' => [
        'x' => (int)$row['target_x'],
        'y' => (int)$row['target_y']
    ],
    'start_dir' => isset($row['start_dir']) ? (int)$row['start_dir'] : 1, 
    'maxBlocks' => (int)$row['max_blocks'],
    'safe' => [],
    'toolbox' => $row['toolbox_xml'],
    'used_blocks_json' => '', 
    'collect_items' => []     
];

// ✅ 讀取玩家上次使用的積木 (✨ 這裡要加上 AND mission = ...)
if ($user_id) {
    $sql2 = "SELECT used_blocks FROM blockly_unlock 
             WHERE user_id = $user_id 
             AND level = $level_id 
             AND mission = $mission_id  
             LIMIT 1";
    $res2 = $conn->query($sql2);
    if ($res2 && $r2 = $res2->fetch_assoc()) {
        $level['used_blocks_json'] = $r2['used_blocks'] ?? '';
    }
}

// 讀取安全區塊
$sql3 = "SELECT x, y FROM blockly_level_safe_tiles WHERE level_id = $level_id";
$res3 = $conn->query($sql3);
if ($res3) {
    while ($row2 = $res3->fetch_assoc()) {
        $level['safe'][] = [
            'x' => (int)$row2['x'],
            'y' => (int)$row2['y']
        ];
    }
}

// 讀取關卡要收集的道具
$level['collect_items'] = [];
if (!empty($row['item'])) {
    $itemsData = json_decode($row['item'], true);
    if (json_last_error() === JSON_ERROR_NONE && isset($itemsData['items']) && is_array($itemsData['items'])) {
        $level['collect_items'] = $itemsData['items']; 
    }
}

echo json_encode($level, JSON_UNESCAPED_UNICODE);
?>