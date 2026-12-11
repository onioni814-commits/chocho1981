<?php
require_once("db.php");
header("Content-Type: application/json");

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$user_id = $_SESSION['n_login'];
$forge_id = intval($_POST['forge_id'] ?? 0);

if ($user_id === '' || $forge_id <= 0) {
    echo json_encode(["success" => false, "message" => "缺少必要參數"]);
    exit;
}

// 讀取對應 forge NPC 的 message（取得 rate 與更新 earn）
$stmt = $mysqli->prepare("SELECT id, message FROM mined_npc WHERE type='forge' LIMIT 1");
$stmt->execute();
$npcRow = $stmt->get_result()->fetch_assoc();
if (!$npcRow) {
    echo json_encode(["success" => false, "message" => "找不到鍛造師"]);
    exit;
}

$message = json_decode($npcRow['message'], true);
if (!is_array($message)) $message = [];
$rate = isset($message['rate']) ? intval($message['rate']) : 0;
$currencyId = isset($message['currency']) ? intval($message['currency']) : 20; // 預設水晶碎片

// 查找鍛造配方
$stmt = $mysqli->prepare("SELECT use_item FROM mined_item_forge WHERE forge_id = ?");
$stmt->bind_param("i", $forge_id);
$stmt->execute();
$res = $stmt->get_result();
$row = $res->fetch_assoc();

if (!$row) {
    echo json_encode(["success" => false, "message" => "找不到鍛造配方"]);
    exit;
}

$use_item = json_decode($row['use_item'], true);
if (!is_array($use_item)) $use_item = [];

// 取得道具名稱
function getItemName($mysqli, $itemId) {
    $stmt = $mysqli->prepare("SELECT name FROM mined_item_name WHERE id = ?");
    $stmt->bind_param("i", $itemId);
    $stmt->execute();
    $res = $stmt->get_result()->fetch_assoc();
    return $res ? $res['name'] : "道具 #$itemId";
}

// 檢查材料，收集缺少的項目
$missing = [];
foreach ($use_item as $itemId => $count) {
    $stmt = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id=? AND item_id=?");
    $stmt->bind_param("si", $user_id, $itemId);
    $stmt->execute();
    $checkRes = $stmt->get_result()->fetch_assoc();
    if (!$checkRes || $checkRes['count'] < $count) {
        $name = getItemName($mysqli, $itemId);
        $missing[] = "- {$name} x{$count}";
    }
}

if (!empty($missing)) {
    echo json_encode([
        "success" => false,
        "message" => "材料不足，需要以下物品：\n" . implode("\n", $missing)
    ]);
    exit;
}

// 檢查水晶碎片數量
$stmt = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id=? AND item_id=?");
$stmt->bind_param("si", $user_id, $currencyId);
$stmt->execute();
$crystalRes = $stmt->get_result()->fetch_assoc();
if (!$crystalRes || $crystalRes['count'] < $rate) {
    echo json_encode(["success" => false, "message" => "水晶碎片不足"]);
    exit;
}

// 檢查是否可堆疊
$stmt = $mysqli->prepare("SELECT name, stackable FROM mined_item_name WHERE id = ?");
$stmt->bind_param("i", $forge_id);
$stmt->execute();
$nameRes = $stmt->get_result()->fetch_assoc();
$item_name = $nameRes ? $nameRes['name'] : "道具 #$forge_id";
$stackable = $nameRes ? intval($nameRes['stackable']) : 1;

// 不可堆疊裝備檢查例外清單（可同時擴充多個 item_id）
$nonStackableExceptions = [35]; 

// 不可堆疊的裝備：檢查是否已擁有
if ($stackable === 0 && !in_array($forge_id, $nonStackableExceptions, true)) {
    $stmt = $mysqli->prepare("SELECT id FROM mined_item WHERE user_id=? AND item_id=?");
    $stmt->bind_param("si", $user_id, $forge_id);
    $stmt->execute();
    $hasItem = $stmt->get_result()->fetch_assoc();
    if ($hasItem) {
        echo json_encode(["success" => false, "message" => "此裝備只能擁有一件"]);
        exit;
    }
}


// 扣除材料
foreach ($use_item as $itemId => $count) {
    $stmt = $mysqli->prepare("UPDATE mined_item SET count = count - ? WHERE user_id=? AND item_id=? AND count >= ?");
    $stmt->bind_param("isii", $count, $user_id, $itemId, $count);
    $stmt->execute();
    $mysqli->query("DELETE FROM mined_item WHERE user_id='$user_id' AND item_id=$itemId AND count <= 0");
}

// 扣除水晶碎片
$stmt = $mysqli->prepare("UPDATE mined_item SET count = count - ? WHERE user_id=? AND item_id=? AND count >= ?");
$stmt->bind_param("isii", $rate, $user_id, $currencyId, $rate);
$stmt->execute();
$mysqli->query("DELETE FROM mined_item WHERE user_id='$user_id' AND item_id=$currencyId AND count <= 0");

// 加入鍛造成品
if ($stackable === 0) {
    $stmt = $mysqli->prepare("INSERT INTO mined_item (user_id, item_id, count) VALUES (?, ?, 1)");
    $stmt->bind_param("si", $user_id, $forge_id);
    $stmt->execute();
} else {
    $stmt = $mysqli->prepare("INSERT INTO mined_item (user_id, item_id, count)
        VALUES (?, ?, 1)
        ON DUPLICATE KEY UPDATE count = count + 1");
    $stmt->bind_param("si", $user_id, $forge_id);
    $stmt->execute();
}

// 更新 NPC message 裡的 earn
$message['earn'] = ($message['earn'] ?? 0) + $rate;
$newMessage = json_encode($message, JSON_UNESCAPED_UNICODE);
$stmt = $mysqli->prepare("UPDATE mined_npc SET message=? WHERE id=?");
$stmt->bind_param("si", $newMessage, $npcRow['id']);
$stmt->execute();

echo json_encode([
    "success" => true,
    "item_id" => $forge_id,
    "item_name" => $item_name
]);
