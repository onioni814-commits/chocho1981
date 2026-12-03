<?php
include("../db.php");

$user_id = intval($_POST['user_id']);
$xml = $_POST['xml'] ?? '';

// 判斷是否已有資料
$stmt = $conn->prepare("SELECT id FROM blockly_projects WHERE user_id=?");
$stmt->bind_param("i", $user_id);
$stmt->execute();
$stmt->store_result();

if ($stmt->num_rows > 0) {
    // 更新
    $stmt2 = $conn->prepare("UPDATE blockly_projects SET project_xml=? WHERE user_id=?");
    $stmt2->bind_param("si", $xml, $user_id);
    $stmt2->execute();
    $stmt2->close();
} else {
    // 新增
    $stmt2 = $conn->prepare("INSERT INTO blockly_projects(user_id, project_xml) VALUES(?,?)");
    $stmt2->bind_param("is", $user_id, $xml);
    $stmt2->execute();
    $stmt2->close();
}

$stmt->close();
$conn->close();
echo "OK";
