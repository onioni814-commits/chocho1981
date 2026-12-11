<?php
header("Content-Type: application/json");
require 'db.php';

$user_id = $_POST['user_id'] ?? '';
$user_answer = trim($_POST['user_answer'] ?? '');

if ($user_id === '' || $user_answer === '') {
    echo json_encode(['success' => false, 'error' => '缺少參數']);
    exit;
}

$correct_answer = $_SESSION['correct_eng'] ?? '';

if ($correct_answer === '') {
    echo json_encode(['success' => false, 'error' => '沒有題目']);
    exit;
}

if (trim(strtolower($user_answer)) !== trim(strtolower($correct_answer))) {
    echo json_encode(['success' => false, 'error' => '答案錯誤']);
    exit;
}

$char_count = mb_strlen($correct_answer, 'UTF-8');

// ✅ 給獎勵
$add_money = 50;
$stmt = $mysqli->prepare("UPDATE typegame_board SET exp = exp + ? WHERE name = ?");
$stmt->bind_param("is", $add_money, $user_id);
$stmt->execute();

// ✅ 同時將字數與經驗存進 typegame_board_school
$school_sql = "
  INSERT INTO typegame_board_school (name, eng, exp)
  VALUES (?, ?, ?)
  ON DUPLICATE KEY UPDATE
    eng = eng + VALUES(eng),
    exp = exp + VALUES(exp)
";
$school_stmt = $mysqli->prepare($school_sql);
$school_stmt->bind_param("sii", $user_id, $char_count, $add_money);
$school_stmt->execute();

// ✅ 清除答案
unset($_SESSION['correct_eng']);

echo json_encode(['success' => true, 'money_added' => $add_money]);
?>
