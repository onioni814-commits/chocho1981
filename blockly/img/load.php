<?php
include("../db.php");

$user_id = intval($_GET['user_id']);

$stmt = $conn->prepare("SELECT project_xml FROM blockly_projects WHERE user_id=?");
$stmt->bind_param("i", $user_id);
$stmt->execute();
$stmt->bind_result($xml);
if ($stmt->fetch()) {
    echo $xml;
} else {
    echo "";
}

$stmt->close();
$conn->close();
