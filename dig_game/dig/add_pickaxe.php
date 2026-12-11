<?php
header("Content-Type: application/json");
require 'db.php';

$user_id = $_POST['user_id'] ?? '';
$user_answer = trim($_POST['user_answer'] ?? '');

if ($user_id === '' || $user_answer === '') {
    echo json_encode(['success' => false, 'error' => '缺少參數']);
    exit;
}

$correct_answer = $_SESSION['correct_answer'] ?? '';

if ($correct_answer === '') {
    echo json_encode(['success' => false, 'error' => '沒有題目']);
    exit;
}

if (trim($user_answer) !== trim($correct_answer)) {
    echo json_encode(['success' => false, 'error' => '答案錯誤']);
    exit;
}

// ✅ 以下是你原本的 add_pickaxe.php 整合過來：
$sql = "SELECT id FROM mined_item_name WHERE name = '木鎬' LIMIT 1";
$result = $mysqli->query($sql);
if (!$result || $result->num_rows === 0) {
    echo json_encode(['success' => false, 'error' => '找不到木鎬的 item_id']);
    exit;
}
$row = $result->fetch_assoc();
$pickaxe_item_id = intval($row['id']);

$stmt = $mysqli->prepare("SELECT id, count FROM mined_item WHERE user_id = ? AND item_id = ?");
$stmt->bind_param("si", $user_id, $pickaxe_item_id);
$stmt->execute();
$res = $stmt->get_result();

if ($item = $res->fetch_assoc()) {
    $new_count = $item['count'] + 1;
    $update = $mysqli->prepare("UPDATE mined_item SET count = ? WHERE id = ?");
    $update->bind_param("ii", $new_count, $item['id']);
    $update->execute();
} else {
    $new_count = 1;
    $insert = $mysqli->prepare("INSERT INTO mined_item (user_id, item_id, count) VALUES (?, ?, ?)");
    $insert->bind_param("sii", $user_id, $pickaxe_item_id, $new_count);
    $insert->execute();
}

// ✅ 增加經驗
$add_exp = 2;
$exp_sql = "UPDATE typegame_board SET words = words + ? WHERE name = ?";
$exp_stmt = $mysqli->prepare($exp_sql);
$exp_stmt->bind_param("is", $add_exp, $user_id);
$exp_stmt->execute();

$school_sql = "
  INSERT INTO typegame_board_school (name, extra_exp)
  VALUES (?, ?)
  ON DUPLICATE KEY UPDATE
    extra_exp = extra_exp + VALUES(extra_exp)
";
$school_stmt = $mysqli->prepare($school_sql);
$school_stmt->bind_param("si", $user_id, $add_exp);
$school_stmt->execute();


// ✅ 成功後清掉正確答案
unset($_SESSION['correct_answer']);
unset($_SESSION['correct_sub_s']);


echo json_encode(['success' => true, 'count' => $new_count, 'exp_added' => $add_exp]);
