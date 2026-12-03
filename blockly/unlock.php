<?php
session_start();
require("../db.php");
$conn->set_charset("utf8");

$user = $_SESSION['n_login'] ?? 0;
if ($user == 0) exit("未登入");

// 接收 JSON 資料
$data = json_decode(file_get_contents('php://input'), true);
if (!$data) {
    // 相容 GET (測試用)
    $level = intval($_GET['level'] ?? 0);
    $allpass = intval($_GET['allpass'] ?? 0);
    $mission = intval($_GET['mission'] ?? 0); // ✨ 新增接收 mission
    $used_blocks = null;
} else {
    $level = intval($data['level'] ?? 0);
    $allpass = intval($data['allpass'] ?? 0);
    $mission = intval($data['mission'] ?? 0); // ✨ 新增接收 mission
    $used_blocks = $conn->real_escape_string($data['used_blocks'] ?? '');
}

if ($level <= 0) exit("無效關卡");

// 檢查舊成績 (注意 WHERE 條件加上了 mission)
$sqlCheck = "SELECT allpass FROM blockly_unlock WHERE user_id=$user AND level=$level AND mission=$mission";
$res = $conn->query($sqlCheck);
$finish_time = date('Y-m-d H:i:s');

if ($res && $row = $res->fetch_assoc()) {
    $currentAllpass = intval($row['allpass']);
    $updateFields = [];

    // 只有當「這次表現 >= 歷史紀錄」時才更新
    if ($allpass >= $currentAllpass) {
        $updateFields[] = "allpass=$allpass";
        $updateFields[] = "finish_time='$finish_time'";

        if ($used_blocks !== null) {
            $updateFields[] = "used_blocks='$used_blocks'";
        }

        if (!empty($updateFields)) {
            // ✨ 更新條件也要加上 mission
            $sql = "UPDATE blockly_unlock SET " . implode(", ", $updateFields) . " WHERE user_id=$user AND level=$level AND mission=$mission";
            $conn->query($sql);
        }
    }
} else {
    // 新紀錄 (插入時包含 mission)
    $sql = "INSERT INTO blockly_unlock (user_id, level, mission, allpass, finish_time";
    if ($used_blocks !== null) $sql .= ", used_blocks";
    $sql .= ") VALUES ($user, $level, $mission, $allpass, '$finish_time'";
    if ($used_blocks !== null) $sql .= ", '$used_blocks'";
    $sql .= ")";
    $conn->query($sql);
}

echo "ok";
?>