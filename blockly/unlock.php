<?php
session_start();
require("../db.php");
$conn->set_charset("utf8mb4");

header('Content-Type: application/json; charset=utf-8');

$user = $_SESSION['n_login'] ?? 0;
if ($user == 0) {
    echo json_encode(['success' => false, 'error' => '未登入'], JSON_UNESCAPED_UNICODE);
    exit;
}

// 接收 JSON 資料
$data = json_decode(file_get_contents('php://input'), true);
if (!$data) {
    // 相容 GET (測試用)
    $level = intval($_GET['level'] ?? 0);
    $allpass = intval($_GET['allpass'] ?? 0);
    $mission = intval($_GET['mission'] ?? 0);
    $used_blocks = null;
} else {
    $level = intval($data['level'] ?? 0);
    $allpass = intval($data['allpass'] ?? 0);
    $mission = intval($data['mission'] ?? 0);
    $used_blocks = $conn->real_escape_string($data['used_blocks'] ?? '');
}

if ($level <= 0) {
    echo json_encode(['success' => false, 'error' => '無效關卡'], JSON_UNESCAPED_UNICODE);
    exit;
}

// 1. 檢查並更新／新增過關紀錄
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
            $sql = "UPDATE blockly_unlock SET " . implode(", ", $updateFields) . " WHERE user_id=$user AND level=$level AND mission=$mission";
            $conn->query($sql);
        }
    }
} else {
    // 新紀錄
    $sql = "INSERT INTO blockly_unlock (user_id, level, mission, allpass, finish_time";
    if ($used_blocks !== null) $sql .= ", used_blocks";
    $sql .= ") VALUES ($user, $level, $mission, $allpass, '$finish_time'";
    if ($used_blocks !== null) $sql .= ", '$used_blocks'";
    $sql .= ")";
    $conn->query($sql);
}

// 2. 檢查整個大任務是否已全數過關，達成則發放獎勵
$reward_msg = "";
$required_levels = [];

if ($mission > 0) {
    // 特殊任務：抓出該任務包含的所有關卡 ID
    $res_m = $conn->query("SELECT levels_json FROM blockly_mission WHERE id = $mission LIMIT 1");
    if ($res_m && $row_m = $res_m->fetch_assoc()) {
        $decoded = json_decode($row_m['levels_json'], true);
        if (is_array($decoded)) {
            $required_levels = array_values(array_unique(array_map('intval', $decoded)));
        }
    }
} else {
    // 主線模式：抓出所有主線關卡 ID
    $res_l = $conn->query("SELECT id FROM blockly_levels");
    if ($res_l) {
        while ($row_l = $res_l->fetch_assoc()) {
            $required_levels[] = intval($row_l['id']);
        }
    }
}

if (count($required_levels) > 0) {
    $level_list_sql = implode(',', $required_levels);

    // 💡 預設為「全部完美通關 (allpass = 1)」才給獎
    // 若想改成「只要全部過關（不管積木有沒有超標）就給獎」，把下面的 AND allpass = 1 刪掉即可
    $sql_chk = "
        SELECT COUNT(DISTINCT level) AS cleared_cnt 
        FROM blockly_unlock 
        WHERE user_id = $user 
          AND mission = $mission 
          AND level IN ($level_list_sql)
          AND allpass = 1
    ";
    $res_chk = $conn->query($sql_chk);
    $cleared_cnt = ($res_chk && $r = $res_chk->fetch_assoc()) ? intval($r['cleared_cnt']) : 0;

    if ($cleared_cnt >= count($required_levels)) {
        // ⚠️ 請確認 give_task_reward.php 的相對路徑是否正確
        include_once("../give_task_reward.php");

        $task_code = "BLOCKLY_MISSION_" . $mission;
        $reward_result = giveTaskReward($conn, $user, $task_code);

        if (!empty($reward_result['success'])) {
            $reward_msg = $reward_result['msg'];
        }
    }
}

echo json_encode([
    'success' => true,
    'reward_msg' => $reward_msg
], JSON_UNESCAPED_UNICODE);
?>