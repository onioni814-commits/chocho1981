<?php
header('Content-Type: application/json; charset=utf-8');
require("db.php");
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$user_id = $_SESSION['n_login'];
$x = isset($_POST['x']) ? (int)$_POST['x'] : 0;
$y = isset($_POST['y']) ? (int)$_POST['y'] : 0;
$z = isset($_POST['z']) ? (int)$_POST['z'] : 0;
$item_id = isset($_POST['item_id']) ? (int)$_POST['item_id'] : 0;
$count   = isset($_POST['count'])   ? (int)$_POST['count']   : 1;

$targetX = isset($_POST['targetX']) ? (int)$_POST['targetX'] : null;
$targetY = isset($_POST['targetY']) ? (int)$_POST['targetY'] : null;
$targetZ = isset($_POST['targetZ']) ? (int)$_POST['targetZ'] : null;

if (!$user_id || !$item_id || $count <= 0) {
  echo json_encode(["success" => false, "message" => "資料不完整"], JSON_UNESCAPED_UNICODE);
  exit;
}

/** =========================
 *  通行判斷輔助方法（原樣保留）
 *  ========================= */
if (!defined('DEFAULT_ALLOW_IF_UNKNOWN')) define('DEFAULT_ALLOW_IF_UNKNOWN', true);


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

function lookup_passable(mysqli $mysqli, array $tile): ?int {
  $img   = isset($tile['img']) ? trim((string)$tile['img']) : null;
  $tileX = isset($tile['tileX']) ? (int)$tile['tileX'] : null;
  $tileY = isset($tile['tileY']) ? (int)$tile['tileY'] : null;

  if ($img === null || $tileX === null || $tileY === null) return null;
  if ($tileY === -1) return autotile_passable($img, $tileX);

  $stmt = $mysqli->prepare("SELECT passable FROM mined_tile WHERE img = ? AND tileX = ? AND tileY = ? LIMIT 1");
  $stmt->bind_param("sii", $img, $tileX, $tileY);
  $stmt->execute();
  if ($row = $stmt->get_result()->fetch_assoc()) return (int)$row['passable'];

  return null;
}

function resolve_block_passable(mysqli $mysqli, ?string $oro2Json, ?string $oro1Json): ?int {
  if (!empty($oro2Json)) {
    $t2 = json_decode($oro2Json, true);
    if (is_array($t2)) {
      $p2 = lookup_passable($mysqli, $t2);
      if ($p2 !== null) return $p2;
    }
  }
  if (!empty($oro1Json)) {
    $t1 = json_decode($oro1Json, true);
    if (is_array($t1)) {
      $p1 = lookup_passable($mysqli, $t1);
      if ($p1 !== null) return $p1;
    }
  }
  return null;
}

try {
  $mysqli->begin_transaction();

  // 0) 檢查該層是否已挖掘
  $stmt = $mysqli->prepare("SELECT user_id AS owner_id, put_item, oro1, oro2 FROM mined_blocks WHERE x = ? AND y = ? AND z = ? LIMIT 1");
  $stmt->bind_param("iii", $x, $y, $z);
  $stmt->execute();
  $anyBlock = $stmt->get_result()->fetch_assoc();

  if (!$anyBlock) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "message" => "未挖掘的區域不可放置"], JSON_UNESCAPED_UNICODE);
    exit;
  }

  // 1) 鎖定玩家道具數量
  $stmt = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id = ? AND item_id = ? FOR UPDATE");
  $stmt->bind_param("si", $user_id, $item_id);
  $stmt->execute();
  $inv = $stmt->get_result()->fetch_assoc();

  if (!$inv || (int)$inv['count'] < $count) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "道具數量不足"], JSON_UNESCAPED_UNICODE);
    exit;
  }

	// 檢查該道具是否為可放置道具
	$stmt = $mysqli->prepare("SELECT placeable FROM mined_item_name WHERE id = ? LIMIT 1");
	$stmt->bind_param("i", $item_id);
	$stmt->execute();
	$chk = $stmt->get_result()->fetch_assoc();

	if (!$chk || (int)$chk['placeable'] !== 1) {
	  $mysqli->rollback();
	  echo json_encode(["success" => false, "message" => "此道具不可放置"], JSON_UNESCAPED_UNICODE);
	  exit;
	}

  // 2) 通行檢查
  $oro2Json = $anyBlock['oro2'] ?? null;
  $oro1Json = $anyBlock['oro1'] ?? null;

  if (empty($oro2Json) && empty($oro1Json)) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "此地塊尚未設定地形，禁止放置"], JSON_UNESCAPED_UNICODE);
    exit;
  }

  /** =========================
   *  ★ 新增大型道具檢查
   *  ========================= */
  $stmt = $mysqli->prepare("SELECT default_effect FROM mined_item_name WHERE id = ? LIMIT 1");
  $stmt->bind_param("i", $item_id);
  $stmt->execute();
  $effectRow = $stmt->get_result()->fetch_assoc();

  $effect = [];
  if (!empty($effectRow['default_effect'])) {
    $decoded = json_decode($effectRow['default_effect'], true);
    if (is_array($decoded)) $effect = $decoded;
  }

  $size = isset($effect['size']) ? (int)$effect['size'] : 0;

  if ($size > 0) {
    // 擴展檢查範圍
    $minX = $x - $size;
    $maxX = $x + $size;
    $minY = $y - $size;
    $maxY = $y + $size;

    $stmt = $mysqli->prepare("
      SELECT COUNT(*) AS cnt FROM mined_blocks 
      WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ? AND z = ? AND user_id = ?
    ");
    $stmt->bind_param("iiiiss", $minX, $maxX, $minY, $maxY, $z, $user_id);
    $stmt->execute();
    $check = $stmt->get_result()->fetch_assoc();

    // 需要 (2*size+1)^2 格都屬於自己
    $needCount = pow(2 * $size + 1, 2);
    if ((int)$check['cnt'] < $needCount) {
      $mysqli->rollback();
      echo json_encode([
        "success" => false,
        "error" => "此大型道具需要周圍 {$needCount} 格土地都屬於你，才能放置"
      ], JSON_UNESCAPED_UNICODE);
      exit;
    }
  }


  // 3) 讀取並鎖住該地塊
  $stmt = $mysqli->prepare("SELECT put_item, portal FROM mined_blocks WHERE x = ? AND y = ? AND z = ? AND user_id = ? FOR UPDATE"); // ★ 修正點：加上 portal 欄位，並 FOR UPDATE
  $stmt->bind_param("iiis", $x, $y, $z, $user_id);
  $stmt->execute();
  $ownBlock = $stmt->get_result()->fetch_assoc();

  if (!$ownBlock) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "找不到此區塊或你不是擁有者"], JSON_UNESCAPED_UNICODE);
    exit;
  }

  // 4) 累加 put_item
  $put_item = [];
  if (!empty($ownBlock['put_item'])) {
    $decoded = json_decode($ownBlock['put_item'], true);
    if (is_array($decoded)) $put_item = $decoded;
  }

  $key = (string)$item_id;
  $put_item[$key] = ($put_item[$key] ?? 0) + $count;
  $put_item_json = json_encode($put_item, JSON_UNESCAPED_UNICODE);

  /** =========================
   *  傳送門邏輯
   *  ========================= */
  if ($item_id === 35 && $targetX !== null && $targetY !== null && $targetZ !== null) {

    // ★ 修正點：改為查 x,y,z 範圍（不再使用 id）
    $rangeQuery = "SELECT 
                      MIN(x) AS min_x, MAX(x) AS max_x,
                      MIN(y) AS min_y, MAX(y) AS max_y,
                      MIN(z) AS min_z, MAX(z) AS max_z
                   FROM mined_blocks";
    $rangeResult = $mysqli->query($rangeQuery);

    if ($rangeResult && $rangeRow = $rangeResult->fetch_assoc()) {
        $minX = (int)$rangeRow['min_x'];
        $maxX = (int)$rangeRow['max_x'];
        $minY = (int)$rangeRow['min_y'];
        $maxY = (int)$rangeRow['max_y'];


        if (
            $targetX >= $minX && $targetX <= $maxX &&
            $targetY >= $minY && $targetY <= $maxY 
        ) {
            $portalJson = json_encode([
                "x" => $targetX,
                "y" => $targetY,
                "z" => $targetZ
            ], JSON_UNESCAPED_UNICODE);

            // ★ 修正點：傳送門更新只執行一次（移除重複 UPDATE）
            $stmt = $mysqli->prepare("UPDATE mined_blocks SET put_item = ?, portal = ? WHERE x = ? AND y = ? AND z = ? AND user_id = ?");
            $stmt->bind_param("ssiiis", $put_item_json, $portalJson, $x, $y, $z, $user_id);
            $stmt->execute();
        } else {
            // ★ 修正點：加入 rollback 避免前面更新被提交
            $mysqli->rollback();
            echo json_encode(["status" => "error", "error" => "次元之門目標座標超出地圖範圍"]);
            exit;
        }
    } else {
        $mysqli->rollback();
        echo json_encode(["status" => "error", "error" => "無法取得地圖範圍"]);
        exit;
    }

  } else {
    // 非傳送門物品
    $stmt = $mysqli->prepare("UPDATE mined_blocks SET put_item = ? WHERE x = ? AND y = ? AND z = ? AND user_id = ?");
    $stmt->bind_param("siiis", $put_item_json, $x, $y, $z, $user_id);
    $stmt->execute();
  }

  // 5) 扣除背包數量
  $stmt = $mysqli->prepare("UPDATE mined_item SET count = count - ? WHERE user_id = ? AND item_id = ? AND count >= ?");
  $stmt->bind_param("isii", $count, $user_id, $item_id, $count);
  $stmt->execute();

  if ($stmt->affected_rows <= 0) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "道具數量不足（併發）"], JSON_UNESCAPED_UNICODE);
    exit;
  }

  $mysqli->commit();

  // ★ 修正點：傳送門成功時回傳 portal 目標資訊
  $response = [
    "success"   => true,
    "new_count" => (int)$put_item[$key],
    "message"   => "✅ 放置成功"
  ];
  if ($item_id === 35 && isset($portalJson)) {
    $response["portal"] = json_decode($portalJson, true);
  }

  echo json_encode($response, JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
  if ($mysqli->in_transaction) $mysqli->rollback();
  echo json_encode(["success" => false, "message" => "伺服器錯誤：無法放置"], JSON_UNESCAPED_UNICODE);
}
