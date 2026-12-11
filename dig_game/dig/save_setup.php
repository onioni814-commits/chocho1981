<?php
include("db.php");
header("Content-Type: application/json");

// 1. 登入檢查
if (!isset($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}
$user_id = $_SESSION['n_login'];

// 2. 接收參數 (預期前端傳來完整的設定物件，或單一鍵值)
// 這裡範例為：接收特定 key 和 value，更新進 JSON
$key   = $_POST['key'] ?? '';   // 例如 "allow_friend_tile"
$value = $_POST['value'] ?? 0;  // 例如 1 或 0

if ($key === '') {
    echo json_encode(["success" => false, "message" => "無效的參數"]);
    exit;
}

// 3. 先取出目前的 setup
$sql = "SELECT setup FROM mined_player_position WHERE user_id = ?";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("i", $user_id);
$stmt->execute();
$res = $stmt->get_result();
$row = $res->fetch_assoc();
$stmt->close();

// 解析目前的 JSON (如果為空則初始化為陣列)
$currentSetup = [];
if ($row && !empty($row['setup'])) {
    $currentSetup = json_decode($row['setup'], true);
    if (!is_array($currentSetup)) $currentSetup = [];
}

// 4. 更新數值
$currentSetup[$key] = intval($value); // 強制轉為數字，確保安全

// 5. 寫回資料庫
$newJson = json_encode($currentSetup, JSON_UNESCAPED_UNICODE);
$updateSql = "UPDATE mined_player_position SET setup = ? WHERE user_id = ?";
$updateStmt = $mysqli->prepare($updateSql);
$updateStmt->bind_param("si", $newJson, $user_id);
$updateStmt->execute();
$affected = $updateStmt->affected_rows;
$updateStmt->close();

echo json_encode([
    "success" => true,
    "message" => "設定已更新",
    "setup"   => $currentSetup
], JSON_UNESCAPED_UNICODE);
?>