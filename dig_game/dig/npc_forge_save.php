<?php
require("db.php");
header("Content-Type: application/json");

// 先處理 JSON 與 x-www-form-urlencoded 兩種輸入格式
$raw = file_get_contents("php://input");
$data = json_decode($raw, true);

if (is_array($data)) {
    // JSON 請求
    $npc_id = intval($data['npc_id'] ?? 0);
    $rate = intval($data['rate'] ?? 0);
    $img = $data['img'] ?? '';
    $icon_x = intval($data['icon_x'] ?? 0);
    $icon_y = intval($data['icon_y'] ?? 0);
    $message = $data['message'] ?? '';
} else {
    // x-www-form-urlencoded 請求
    $npc_id = intval($_POST['npc_id'] ?? 0);
    $rate = intval($_POST['rate'] ?? 0);
    $img = $_POST['img'] ?? '';
    $icon_x = intval($_POST['icon_x'] ?? 0);
    $icon_y = intval($_POST['icon_y'] ?? 0);
    $message = $_POST['message'] ?? '';
}

if ($npc_id <= 0) {
    echo json_encode(["success" => false, "message" => "缺少 NPC ID"]);
    exit;
}

// 讀取 NPC 原本設定
$stmt = $mysqli->prepare("SELECT message FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();
if ($res->num_rows === 0) {
    echo json_encode(["success" => false, "message" => "找不到 NPC"]);
    exit;
}

$row = $res->fetch_assoc();
$config = json_decode($row['message'], true);
if (!is_array($config)) {
    $config = ["items" => [], "currency" => 20, "rate" => 0, "earn" => 0];
}

// 更新稅金
$config['rate'] = $rate;

// 如果前端直接傳了完整 message，優先使用
if (!empty($message)) {
    $decoded = json_decode($message, true);
    if (is_array($decoded)) {
        $config = $decoded;
    }
}

// 儲存回資料庫
$newMessage = json_encode($config, JSON_UNESCAPED_UNICODE);
$stmt = $mysqli->prepare("UPDATE mined_npc SET img=?, icon_x=?, icon_y=?, message=? WHERE id=?");
$stmt->bind_param("siisi", $img, $icon_x, $icon_y, $newMessage, $npc_id);
$stmt->execute();

// 重新查詢完整 NPC 資料，回傳給前端
$stmt = $mysqli->prepare("SELECT * FROM mined_npc WHERE id=?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();
$npc = $res->fetch_assoc();

echo json_encode([
    "success" => true,
    "npc" => $npc,
    "message" => "鍛造工坊設定已更新"
]);
