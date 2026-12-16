<?php
include("db.php");
header("Content-Type: application/json");

// ---- 登入檢查 ----
if (!isset($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}
$user_id = $_SESSION['n_login'];

// ---- 參數接收 ----
$x       = isset($_POST['x']) ? intval($_POST['x']) : 0;
$y       = isset($_POST['y']) ? intval($_POST['y']) : 0;
$z       = isset($_POST['z']) ? intval($_POST['z']) : 0;

$level   = isset($_POST['level']) ? intval($_POST['level']) : 1; // 預設 1
$img     = str_replace("\\", "/", $_POST['img'] ?? "");
$tileX   = isset($_POST['tileX']) ? floatval($_POST['tileX']) : 0.0;
$tileY   = isset($_POST['tileY']) ? floatval($_POST['tileY']) : 0.0;

// ---- 決定目標欄位 (Safe Whitelisting) ----
$targetCol = ($level === 2) ? 'oro2' : 'oro1';
$msgSuffix = ($level === 2) ? "（第二層）" : "";

// ---- 基本檢查 ----
if ($user_id <= 0) {
    echo json_encode(["success" => false, "code" => "missing_user", "message" => "缺少使用者", "affected_rows" => 0], JSON_UNESCAPED_UNICODE);
    exit;
}

if (!is_string($img) || $img === "") {
    echo json_encode(["success" => false, "code" => "missing_img", "message" => "缺少地形圖片", "affected_rows" => 0], JSON_UNESCAPED_UNICODE);
    exit;
}

// ---- 準備要寫入的 JSON ----
$oroJson = json_encode([
    "img"   => $img,
    "tileX" => $tileX,
    "tileY" => $tileY
], JSON_UNESCAPED_UNICODE);

// ---- 1. 先找出地塊 & 檢查擁有者 ----
$findSql = "SELECT user_id, $targetCol 
            FROM mined_blocks
            WHERE x = ? AND y = ? AND (z = ? OR (z IS NULL AND ? = 0))
            LIMIT 1";
$find = $mysqli->prepare($findSql);
$find->bind_param("iiii", $x, $y, $z, $z);
$find->execute();
$found = $find->get_result()->fetch_assoc();
$find->close();

if (!$found) {
    echo json_encode([
        "success" => false,
        "code" => "not_found",
        "message" => "此地塊不存在或尚未購買",
        "affected_rows" => 0,
        "x"=>$x, "y"=>$y, "z"=>$z
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$SUPER_USER_ID = 213;
$ownerId = intval($found['user_id']);

// ---- Helper: 檢查好友關係 ----
function isFriendWithOwner($mysqli, $userId, $ownerId) {
    if ($userId === $ownerId) return true;
    $sql = "SELECT 1 FROM mined_friends 
            WHERE ((user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?))
              AND status='accepted'
            LIMIT 1";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("iiii", $userId, $ownerId, $ownerId, $userId);
    $stmt->execute();
    $result = $stmt->get_result();
    return $result->num_rows > 0;
}

// ---- Helper: 檢查擁有者的設定 (新功能) ----
function getOwnerSetup($mysqli, $ownerId, $key) {
    $sql = "SELECT setup FROM mined_player_position WHERE user_id = ? LIMIT 1";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("i", $ownerId);
    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res->fetch_assoc();
    
    // 如果沒有 setup 或為空，預設回傳 0
    if (!$row || empty($row['setup'])) return 0;
    
    $setup = json_decode($row['setup'], true);
    // 確保取出來是數字 (0或1)
    return isset($setup[$key]) ? intval($setup[$key]) : 0;
}

// ==========================================
// 2. 核心權限判斷 (修改重點)
// ==========================================
$canBuild = false;
$rejectMessage = "此地塊不屬於你，無法建造";

if ($user_id === $ownerId || $user_id === $SUPER_USER_ID) {
    // 情況 A: 本人或超級管理員 -> 允許
    $canBuild = true;
} else {
    // 情況 B: 訪客 -> 檢查是否為好友
    if (isFriendWithOwner($mysqli, $user_id, $ownerId)) {
        // 是好友 -> 檢查主人是否開啟 "allow_friend_tile"
        $allowed = getOwnerSetup($mysqli, $ownerId, 'allow_friend_tile');
        
        if ($allowed === 1) {
            $canBuild = true;
        } else {
            $rejectMessage = "此地塊主人尚未開放好友建造權限"; // 更明確的錯誤訊息
        }
    } else {
        $rejectMessage = "此地塊不屬於你或你的好友，無法建造";
    }
}

if (!$canBuild) {
    echo json_encode([
        "success" => false,
        "code" => "not_permitted",
        "message" => $rejectMessage,
        "affected_rows" => 0,
        "x"=>$x, "y"=>$y, "z"=>$z
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
// ==========================================


// ---- autotile（自動地形 tileY=-1）通行判定，與 dig/func_autotile.js 同步 ----
function autotile_passable($img, $kind) {
    $kind = (int)$kind;
    if (preg_match('/_A1\.png$/', $img)) {
        // A1 水域種類順序與 func_autotile.js 的 A1_DEFS 相同
        $table = [
            'img/tilesets/Outside_A1.png' => [3, 3, 3, 3, 3, 3, 3, 3, 3, 0],
            'img/tilesets/Inside_A1.png'  => [3, 3, 3, 3, 3, 3],
        ];
        return $table[$img][$kind] ?? null;
    }
    if (preg_match('/_A2\.png$/', $img)) {
        if ($kind < 0 || $kind >= 32) return null;
        $blocked = [
            'img/tilesets/Outside_A2.png' => [6, 14, 21, 22, 29, 30],
            'img/tilesets/Inside_A2.png'  => [4, 7, 12, 15, 20, 23, 28, 30, 31],
        ];
        return in_array($kind, $blocked[$img] ?? [], true) ? 0 : 1;
    }
    return null;
}

// ---- 3. 檢查 Passable (通用邏輯) ----
$tileXInt = (int)floor($tileX);
$tileYInt = (int)floor($tileY);
$passable = 1;

if ((int)$tileY === -1) {
    $ap = autotile_passable($img, $tileX);
    if ($ap !== null) $passable = $ap;
} else {
$q = $mysqli->prepare("SELECT passable FROM mined_tile WHERE img = ? AND tileX = ? AND tileY = ? LIMIT 1");
$q->bind_param("sii", $img, $tileXInt, $tileYInt);
$q->execute();
$r = $q->get_result();
if ($row = $r->fetch_assoc()) {
    $passable = (int)$row['passable'];
}
$q->close();
}

// ---- 4. 如果內容相同 → 不更新 (直接回傳成功) ----
$existingOro = $found[$targetCol] ?? '';
if ($existingOro === $oroJson) {
    echo json_encode([
        "success"       => true,
        "code"          => "no_change",
        "message"       => "",
        "notify"        => false,
        "affected_rows" => 0,
        "x"=>$x, "y"=>$y, "z"=>$z,
        "tileX"=>$tileX, "tileY"=>$tileY, "img"=>$img,
        "passable"=>$passable,
        "level" => $level 
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// ---- 5. 執行更新 ----
// 注意：即使是好友建造，資料庫的 user_id 欄位還是要對應 ownerId，以確保更新的是該地塊
if ($user_id === $SUPER_USER_ID) {
    $sql = "UPDATE mined_blocks
            SET $targetCol = ?
            WHERE x = ? AND y = ? AND (z = ? OR (z IS NULL AND ? = 0))";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("siiii", $oroJson, $x, $y, $z, $z);
} else {
    $sql = "UPDATE mined_blocks
            SET $targetCol = ?
            WHERE x = ? AND y = ? AND user_id = ? AND (z = ? OR (z IS NULL AND ? = 0))";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("siiiii", $oroJson, $x, $y, $ownerId, $z, $z);
}

$stmt->execute();
$affected = $stmt->affected_rows;
$stmt->close();

// ---- 回傳結果 ----
echo json_encode([
  "success"       => ($affected === 1),
  "code"          => ($affected === 1 ? "updated" : "no_update"),
  "message"       => ($affected === 1 ? "已更新地形{$msgSuffix}" : "更新未生效"),
  "notify"        => ($affected === 1),
  "affected_rows" => $affected,
  "x"=>$x, "y"=>$y, "z"=>$z,
  "tileX"=>$tileX, "tileY"=>$tileY, "img"=>$img,
  "passable"=>$passable,
  "level" => $level
], JSON_UNESCAPED_UNICODE);
?>