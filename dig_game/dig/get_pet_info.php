<?php
require("db.php");
header('Content-Type: application/json');

$pet_id = intval($_POST['npc_id'] ?? 0);
$player_id = $_SESSION['n_login'] ?? 0;

if (!$pet_id) {
    echo json_encode(["success" => false, "message" => "參數錯誤"]);
    exit;
}

// 取得寵物資料
$stmt = $mysqli->prepare("SELECT * FROM mined_npc WHERE id=? AND type='pet' LIMIT 1");
$stmt->bind_param("i", $pet_id);
$stmt->execute();
$result = $stmt->get_result();
$pet = $result->fetch_assoc();
$stmt->close();

if (!$pet) {
    echo json_encode(["success" => false, "message" => "找不到寵物"]);
    exit;
}

// 判斷是否為主人
$isOwner = $player_id && ($player_id == $pet['user_id']);

// 回傳前端需要的資料
echo json_encode([
    "success" => true,
    "pet" => [
        "id" => $pet['id'],
        "name" => $pet['name'],
        "user_id" => $pet['user_id'],
        "type" => $pet['type'],
        "message" => $pet['message'],
        "img" => $pet['img'],
        "icon_x" => $pet['icon_x'],
        "icon_y" => $pet['icon_y'],
        "x" => $pet['x'],
        "y" => $pet['y'],
        "z" => $pet['z'],
        "can_move" => $pet['can_move'],
        "isOwner" => $isOwner
    ]
]);
?>
