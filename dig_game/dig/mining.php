<?php
// mining.php - 整合開拓與購買功能
require 'db.php';
header('Content-Type: application/json');

if (!isset($_SESSION['n_login'])) {
    echo json_encode(["success" => false, "message" => "未登入"]);
    exit;
}

$user_id = $_SESSION['n_login'];
$x       = intval($_POST['x'] ?? 0);
$y       = intval($_POST['y'] ?? 0);
$z       = intval($_POST['z'] ?? 0);
$action  = $_POST['action'] ?? ''; // 'dig' or 'buy'

$SUPER_USER_ID = 213; 

if ($user_id <= 0) {
    echo json_encode(["success" => false, "error" => "缺少使用者"]);
    exit;
}

// ==========================================
// 1. 通用權限檢查 Helper
// ==========================================
function isFriendWithOwner($mysqli, $userId, $ownerId) {
    if ($userId === $ownerId) return true;
    $sql = "SELECT 1 FROM mined_friends 
            WHERE ((user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?))
              AND status='accepted' LIMIT 1";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("iiii", $userId, $ownerId, $ownerId, $userId);
    $stmt->execute();
    return $stmt->get_result()->num_rows > 0;
}

function getOwnerSetup($mysqli, $ownerId, $key) {
    $sql = "SELECT setup FROM mined_player_position WHERE user_id = ? LIMIT 1";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("i", $ownerId);
    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res->fetch_assoc();
    if (!$row || empty($row['setup'])) return 0;
    $setup = json_decode($row['setup'], true);
    return isset($setup[$key]) ? intval($setup[$key]) : 0;
}

// ==========================================
// 2. 裡世界 (Z > 0) 權限驗證
// ==========================================
if ($z > 0) {
    // 找出這個裡世界的擁有者 (z 對應 mined_blocks 的 id)
    $stmt = $mysqli->prepare("SELECT user_id FROM mined_blocks WHERE id=? LIMIT 1");
    $stmt->bind_param("i", $z);
    $stmt->execute();
    $res = $stmt->get_result();
    $worldOwnerRow = $res->fetch_assoc();
    $stmt->close();

    if (!$worldOwnerRow) {
        echo json_encode(["success" => false, "error" => "裡世界來源不存在"]);
        exit;
    }

    $worldOwnerId = intval($worldOwnerRow['user_id']);
    
    // 驗證權限：自己 OR (好友 AND 開放權限)
    $canAccess = false;
    
    if ($user_id === $worldOwnerId || $user_id === $SUPER_USER_ID) {
        $canAccess = true;
    } elseif (isFriendWithOwner($mysqli, $user_id, $worldOwnerId)) {
        // 如果是好友，檢查是否開放挖掘/購買
        // 這裡統一使用 'allow_friend_dig' 作為判斷標準
        if (getOwnerSetup($mysqli, $worldOwnerId, 'allow_friend_dig') === 1) {
            $canAccess = true;
        } else {
            echo json_encode(["success" => false, "error" => "此地主人未開放好友挖掘/建設"]);
            exit;
        }
    }

    if (!$canAccess) {
        echo json_encode(["success" => false, "error" => "你沒有此裡世界的權限"]);
        exit;
    }
}

// ==========================================
// 3. 處理請求
// ==========================================

if ($action === 'dig') {
    handleDig($mysqli, $user_id, $x, $y, $z);
} elseif ($action === 'buy') {
    handleBuy($mysqli, $user_id, $x, $y, $z);
} elseif ($action === 'item_dig') {
    $target_item_id = intval($_POST['item_id'] ?? 66); 
    handleItemDig($mysqli, $user_id, $x, $y, $z, $target_item_id);
}else {
    echo json_encode(["success" => false, "error" => "無效的動作"]);
}

// ==========================================
// 邏輯 A: 開拓 (Dig)
// ==========================================
// ==========================================
// 邏輯 A: 開拓 (Dig) - 完整版 (含 50 金幣檢查)
// ==========================================
function handleDig($mysqli, $user_id, $x, $y, $z) {
    $cost = 50;
    $nameKey = (string)$user_id;

    // 0. 預先檢查金幣是否滿 50（避免金幣不足卻觸發前端把畫面變黑）
    $stmt = $mysqli->prepare("SELECT exp FROM typegame_board WHERE name = ? LIMIT 1");
    $stmt->bind_param("s", $nameKey);
    $stmt->execute();
    $board = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$board || intval($board['exp']) < $cost) {
        echo json_encode(["success" => false, "error" => "金幣不足 50，無法開拓並購買土地！"]);
        return;
    }

    // 1. 檢查地塊是否已存在
    $stmt = $mysqli->prepare("SELECT COUNT(*) AS cnt FROM mined_blocks WHERE x=? AND y=? AND z=?");
    $stmt->bind_param("iii", $x, $y, $z);
    $stmt->execute();
    $exists = (intval($stmt->get_result()->fetch_assoc()['cnt']) > 0);
    $stmt->close();

    if ($exists) {
        // 已存在視為成功，不扣木鎬（後續前端會接著呼叫 buy 扣 50 金幣買下它）
        echo json_encode(["success" => true, "message" => "已存在", "x" => $x, "y" => $y, "z" => $z]);
        return;
    }

    // 2. 交易開始
    $mysqli->begin_transaction();
    try {
        // 鎖定檢查地塊是否剛被別人挖走
        $stmt = $mysqli->prepare("SELECT COUNT(*) AS cnt FROM mined_blocks WHERE x=? AND y=? AND z=? FOR UPDATE");
        $stmt->bind_param("iii", $x, $y, $z);
        $stmt->execute();
        if (intval($stmt->get_result()->fetch_assoc()['cnt']) > 0) {
            $mysqli->commit();
            echo json_encode(["success" => true, "message" => "已存在", "x" => $x, "y" => $y, "z" => $z]);
            return;
        }
        $stmt->close();

        // 交易內再次確認金幣足夠 (防止連點漏洞，此處僅檢查不扣款，由緊接的 buy 扣款)
        $stmt = $mysqli->prepare("SELECT exp FROM typegame_board WHERE name = ? LIMIT 1");
        $stmt->bind_param("s", $nameKey);
        $stmt->execute();
        $boardLock = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if (!$boardLock || intval($boardLock['exp']) < $cost) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "金幣不足 50，無法開拓並購買土地！"]);
            return;
        }

        // 檢查木鎬
        $pickaxe_id = 1;
        $stmt = $mysqli->prepare("SELECT id, count FROM mined_item WHERE user_id=? AND item_id=? AND count>0 LIMIT 1 FOR UPDATE");
        $stmt->bind_param("ii", $user_id, $pickaxe_id);
        $stmt->execute();
        $tool = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if (!$tool) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "你的木鎬已經用完！"]);
            return;
        }

        // 扣木鎬
        $stmt = $mysqli->prepare("UPDATE mined_item SET count = count - 1 WHERE id=?");
        $stmt->bind_param("i", $tool['id']);
        $stmt->execute();
        $stmt->close();

        // 插入地塊 (預設無主 user_id=0)
        $stmt = $mysqli->prepare("INSERT INTO mined_blocks (user_id, x, y, z) VALUES (0, ?, ?, ?)");
        $stmt->bind_param("iii", $x, $y, $z);
        $stmt->execute();
        $stmt->close();

        // 更新統計 (School Dig Count)
        $stmt = $mysqli->prepare("INSERT INTO typegame_board_school (name, dig, last_login) VALUES (?, 1, NOW()) ON DUPLICATE KEY UPDATE dig = dig + 1, last_login = NOW()");
        $stmt->bind_param("s", $nameKey);
        $stmt->execute();
        $stmt->close();

        $mysqli->commit();
        echo json_encode(["success" => true, "x" => $x, "y" => $y, "z" => $z]);

    } catch (Exception $e) {
        $mysqli->rollback();
        echo json_encode(["success" => false, "error" => "系統錯誤：" . $e->getMessage()]);
    }
}

// ==========================================
// 邏輯 B: 購買 (Buy)
// ==========================================
function handleBuy($mysqli, $user_id, $x, $y, $z) {
    $cost = 50;
    
    $mysqli->begin_transaction();
    try {
        // 1. 檢查並鎖定金錢
        $nameKey = (string)$user_id;
        $stmt = $mysqli->prepare("SELECT exp FROM typegame_board WHERE name = ? FOR UPDATE");
        $stmt->bind_param("s", $nameKey);
        $stmt->execute();
        $res = $stmt->get_result();
        $board = $res->fetch_assoc();
        $stmt->close();

        if (!$board || $board['exp'] < $cost) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "金幣不足"]);
            return;
        }

        // 2. 檢查並鎖定地塊
        $stmt = $mysqli->prepare("SELECT id, user_id FROM mined_blocks WHERE x=? AND y=? AND z=? FOR UPDATE");
        $stmt->bind_param("iii", $x, $y, $z);
        $stmt->execute();
        $block = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if (!$block) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "地塊不存在，請先開拓"]);
            return;
        }

        if ($block['user_id'] == $user_id) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "此地已是你的領地"]);
            return;
        }
        
        // 檢查是否被他人擁有 (user_id != 0 且 user_id != null)
        if ($block['user_id'] != 0 && !is_null($block['user_id'])) {
             // 特別處理：如果是戰鬥區 -1
             if ($block['user_id'] == -1) {
                 $mysqli->rollback();
                 echo json_encode(["success" => false, "error" => "戰鬥區無法購買"]);
                 return;
             }
             $mysqli->rollback();
             echo json_encode(["success" => false, "error" => "已被其他玩家購買"]);
             return;
        }

        // 3. 執行購買
        $oro1_arr = ["img" => "img/road/A01.png", "tileX" => 0, "tileY" => 0, "passable" => 1];
        $oro1_json = json_encode($oro1_arr, JSON_UNESCAPED_UNICODE);

        $stmt = $mysqli->prepare("UPDATE mined_blocks SET user_id=?, oro1=? WHERE id=?");
        $stmt->bind_param("isi", $user_id, $oro1_json, $block['id']);
        $stmt->execute();
        $stmt->close();

        // 4. 扣款
        $stmt = $mysqli->prepare("UPDATE typegame_board SET exp = exp - ? WHERE name=?");
        $stmt->bind_param("is", $cost, $nameKey);
        $stmt->execute();
        $stmt->close();

        $mysqli->commit();

        echo json_encode([
            "success" => true,
            "block_id" => $block['id'],
            "oro1" => $oro1_arr,
            "x" => $x, "y" => $y, "z" => $z
        ]);

    } catch (Exception $e) {
        $mysqli->rollback();
        echo json_encode(["success" => false, "error" => "系統錯誤：" . $e->getMessage()]);
    }
}

// ==========================================
// 邏輯 D: 特殊道具開拓 (Item Dig)
// ==========================================
function handleItemDig($mysqli, $user_id, $x, $y, $z, $use_item_id) {
    $mysqli->begin_transaction();
    try {
        // 1. 鎖定並檢查地塊是否已存在（必須是未開發）
        $stmt = $mysqli->prepare("SELECT id FROM mined_blocks WHERE x=? AND y=? AND z=? FOR UPDATE");
        $stmt->bind_param("iii", $x, $y, $z);
        $stmt->execute();
        $block = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if ($block) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "這塊土地已經被開發過了！"]);
            return;
        }

        // 2. 鎖定並檢查特殊道具數量
        $stmt = $mysqli->prepare("SELECT id, count FROM mined_item WHERE user_id=? AND item_id=? AND count > 0 FOR UPDATE");
        $stmt->bind_param("ii", $user_id, $use_item_id);
        $stmt->execute();
        $tool = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if (!$tool) {
            $mysqli->rollback();
            echo json_encode(["success" => false, "error" => "你的特殊開拓道具不足！"]);
            return;
        }

        // 3. 扣除特殊道具 1 個
        $stmt = $mysqli->prepare("UPDATE mined_item SET count = count - 1 WHERE id=?");
        $stmt->bind_param("i", $tool['id']);
        $stmt->execute();
        $stmt->close();

        // 4. 寫入地塊 (直接賦予擁有權與預設外觀)
        $oro1_arr = ["img" => "img/road/A01.png", "tileX" => 0, "tileY" => 0, "passable" => 1];
        $oro1_json = json_encode($oro1_arr, JSON_UNESCAPED_UNICODE);

        $stmt = $mysqli->prepare("INSERT INTO mined_blocks (user_id, x, y, z, oro1) VALUES (?, ?, ?, ?, ?)");
        $stmt->bind_param("iiiis", $user_id, $x, $y, $z, $oro1_json);
        $stmt->execute();
        $new_block_id = $mysqli->insert_id;
        $stmt->close();

        $mysqli->commit();

        echo json_encode([
            "success" => true,
            "message" => "使用特殊道具開拓成功！",
            "block_id" => $new_block_id,
            "oro1" => $oro1_arr,
            "x" => $x, "y" => $y, "z" => $z
        ]);

    } catch (Exception $e) {
        $mysqli->rollback();
        echo json_encode(["success" => false, "error" => "系統錯誤：" . $e->getMessage()]);
    }
}
?>