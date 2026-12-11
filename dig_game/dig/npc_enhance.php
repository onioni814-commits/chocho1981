<?php
require_once("db.php");

if (empty($_SESSION['n_login'])) {
    echo json_encode(['success' => false, 'error' => '未登入']);
    exit;
}

$userId = $_SESSION['n_login'];
$itemId = intval($_POST['item_id'] ?? 0);
$npcId  = intval($_POST['npc_id'] ?? 0);

if (!$itemId || !$npcId) {
    echo json_encode(['success' => false, 'error' => '缺少參數']);
    exit;
}

// 取得 NPC 設定 (maxlv, currency, rate)
$npcRow = $mysqli->query("SELECT message FROM mined_npc WHERE id = $npcId")->fetch_assoc();
if (!$npcRow) {
    echo json_encode(['success' => false, 'error' => '找不到 NPC']);
    exit;
}
$config = json_decode($npcRow['message'], true);
$maxlv   = intval($config['maxlv'] ?? 3);
$currency= intval($config['currency'] ?? 20); // 水晶碎片
$rate    = intval($config['rate'] ?? 10);

// 查玩家裝備與屬性
$sql = "
SELECT i.id, i.extra_data, n.type, n.name, n.default_effect
FROM mined_item i
JOIN mined_item_name n ON i.item_id = n.id
WHERE i.id = ? AND i.user_id = ? AND n.type = 'equip'
LIMIT 1
";
$stmt = $mysqli->prepare($sql);
$stmt->bind_param("ii", $itemId, $userId);
$stmt->execute();
$item = $stmt->get_result()->fetch_assoc();
if (!$item) {
    echo json_encode(['success' => false, 'error' => '找不到裝備']);
    exit;
}

// 判斷強化屬性需要的水晶
$effect = json_decode($item['default_effect'], true);
if (isset($effect['atk'])) {
    $useCrystalId = 22; // 紫水晶
} elseif (isset($effect['maxhp'])) {
    $useCrystalId = 23; // 綠水晶
} else {
    echo json_encode(['success' => false, 'error' => '此裝備不能強化']);
    exit;
}

// 當前強化等級
$extra = [];
if (!empty($item['extra_data'])) {
    $decoded = json_decode($item['extra_data'], true);
    $extra = is_array($decoded) ? $decoded : [];
}
$level = intval($extra['enhance'] ?? 0);
$targetLv = $level + 1;

if ($targetLv > $maxlv || $targetLv > 10) {
    echo json_encode(['success' => false, 'error' => '已達強化上限']);
    exit;
}

// 計算玩家持有材料數量
function countItems($mysqli, $userId, $itemId) {
    $sql = "SELECT SUM(count) AS total FROM mined_item WHERE user_id = ? AND item_id = ?";
    $stmt = $mysqli->prepare($sql);
    $stmt->bind_param("ii", $userId, $itemId);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    return intval($row['total']);
}

function consumeItems($mysqli, $userId, $itemId, $amount) {
    while ($amount > 0) {
        $sql = "SELECT id, count FROM mined_item WHERE user_id = ? AND item_id = ? ORDER BY count DESC LIMIT 1";
        $stmt = $mysqli->prepare($sql);
        $stmt->bind_param("ii", $userId, $itemId);
        $stmt->execute();
        $row = $stmt->get_result()->fetch_assoc();
        if (!$row) break;

        if ($row['count'] > $amount) {
            $newCount = $row['count'] - $amount;
            $upd = $mysqli->prepare("UPDATE mined_item SET count = ? WHERE id = ?");
            $upd->bind_param("ii", $newCount, $row['id']);
            $upd->execute();
            $amount = 0;
        } else {
            $amount -= $row['count'];
            $mysqli->query("DELETE FROM mined_item WHERE id = " . intval($row['id']));
        }
    }
}

// 材料檢查
if (countItems($mysqli, $userId, $currency) < $rate) {
    echo json_encode(['success' => false, 'error' => '水晶碎片不足']);
    exit;
}
if (countItems($mysqli, $userId, $useCrystalId) < 1) {
    echo json_encode(['success' => false, 'error' => '強化水晶不足']);
    exit;
}

// 扣材料
consumeItems($mysqli, $userId, $currency, $rate);
consumeItems($mysqli, $userId, $useCrystalId, 1);

// === 將玩家支付的 rate 記入 NPC 的 earn ===
$currentEarn = intval($config['earn'] ?? 0);
$newEarn = $currentEarn + $rate;
$config['earn'] = $newEarn;
$newMessage = json_encode($config, JSON_UNESCAPED_UNICODE);

// 更新 NPC message
$updNpc = $mysqli->prepare("UPDATE mined_npc SET message = ? WHERE id = ? LIMIT 1");
$updNpc->bind_param("si", $newMessage, $npcId);
$updNpc->execute();

// 成功率
$chanceMap = [1=>1,2=>1,3=>1,4=>2,5=>3,6=>6,7=>12,8=>25,9=>50,10=>100];
$denominator = $chanceMap[$targetLv] ?? 1;
$success = (mt_rand(1, $denominator) === 1);

// 更新強化等級
if ($success) {
    $extra['enhance'] = $targetLv;
    $extraJson = json_encode($extra, JSON_UNESCAPED_UNICODE);
    $updSql = "UPDATE mined_item SET extra_data = ? WHERE id = ? LIMIT 1";
    $stmt = $mysqli->prepare($updSql);
    $stmt->bind_param("si", $extraJson, $itemId);
    $stmt->execute();
}

echo json_encode([
    'success' => true,
    'result'  => $success ? 'success' : 'fail',
    'level'   => $success ? $targetLv : $level,
    'name'    => $item['name']
]);
