<?php
require("db.php");
header("Content-Type: application/json");

$user_id = $_SESSION['n_login'] ?? ($_POST['user_id'] ?? '');
$npc_id = intval($_POST['npc_id'] ?? 0);

if (!$user_id || !$npc_id) {
    echo json_encode(["success" => false, "message" => "參數錯誤"]);
    exit;
}

$upgradeCost = 5;      // 升級所需黃水晶數量
$yellowCrystalId = 3;  // 黃水晶 item_id

// 直接查 NPC，不需要 JOIN block
$stmt = $mysqli->prepare("
  SELECT *
  FROM mined_npc
  WHERE id = ?
");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$res = $stmt->get_result();

if ($res->num_rows === 0) {
    echo json_encode(["success" => false, "message" => "找不到 NPC"]);
    exit;
}

$npc = $res->fetch_assoc();

// 驗證 NPC 類型
if ($npc['type'] !== 'forge') {
    echo json_encode(["success" => false, "message" => "此 NPC 不是鍛造工坊"]);
    exit;
}

// 驗證擁有權 - 直接比對 NPC 的 user_id
if ($npc['user_id'] != $user_id) {
    echo json_encode(["success" => false, "message" => "你不是該 NPC 的擁有者"]);
    exit;
}

// 解析設定
$config = json_decode($npc['message'], true) ?? [];
$currentItems = $config['items'] ?? [];
$currentLevel = intval($config['level'] ?? 1);

// 判斷下個等級
if ($currentLevel >= 3) {
    echo json_encode(["success" => false, "message" => "工坊已升到最高級"]);
    exit;
}
$nextLevel = $currentLevel + 1;

// 檢查黃水晶數量
$stmt = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id = ? AND item_id = ?");
$stmt->bind_param("si", $user_id, $yellowCrystalId);
$stmt->execute();
$row2 = $stmt->get_result()->fetch_assoc();
$crystalCount = intval($row2['count'] ?? 0);

if ($crystalCount < $upgradeCost) {
    echo json_encode(["success" => false, "message" => "黃水晶不足"]);
    exit;
}

// 扣除黃水晶
$mysqli->query("UPDATE mined_item SET count = count - $upgradeCost WHERE user_id = '$user_id' AND item_id = $yellowCrystalId");
$mysqli->query("DELETE FROM mined_item WHERE user_id = '$user_id' AND item_id = $yellowCrystalId AND count <= 0");

// 依據等級決定鍛造上限
$limitByLevel = [1 => 4, 2 => 8, 3 => 12];
$limit = $limitByLevel[$nextLevel];

// ✅ 只保留舊清單，不加新項目
$config['level'] = $nextLevel;
$new_message = json_encode($config, JSON_UNESCAPED_UNICODE);

// 更新資料庫
$stmt = $mysqli->prepare("UPDATE mined_npc SET message = ? WHERE id = ?");
$stmt->bind_param("si", $new_message, $npc_id);
$stmt->execute();

// 查詢最新 NPC
$stmt = $mysqli->prepare("SELECT * FROM mined_npc WHERE id = ?");
$stmt->bind_param("i", $npc_id);
$stmt->execute();
$newNpc = $stmt->get_result()->fetch_assoc();

echo json_encode([
    "success" => true,
    "npc" => $newNpc,
    "message" => "✅ 工坊已升級至等級 {$nextLevel}！原有鍛造清單已保留。"
]);
