<?php
require("db.php");
header("Content-Type: application/json");

if (!isset($_SESSION['n_login'])) {
  echo json_encode(["success" => false, "message" => "未登入"]);
  exit;
}

$user_id = $_SESSION['n_login'];
$x = (int)($_POST['x'] ?? 0);
$y = (int)($_POST['y'] ?? 0);
$z = isset($_POST['z']) ? (int)$_POST['z'] : 0; // z 軸

$pickaxe_item_id = 66; // 拓荒卷軸 item_id=66
$pickaxe_count = 1;   // 返還數量

if ($user_id === '') {
  echo json_encode(["success" => false, "error" => "缺少使用者"]);
  exit;
}

try {
  $mysqli->begin_transaction();

  // 1) 鎖住該地塊（避免被同時操作）
  $stmt = $mysqli->prepare("SELECT user_id, put_item FROM mined_blocks WHERE x=? AND y=? AND z=? FOR UPDATE");
  $stmt->bind_param("iii", $x, $y, $z);
  $stmt->execute();
  $res = $stmt->get_result();
  if ($res->num_rows === 0) {
    $stmt->close();
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "找不到地塊"]);
    exit;
  }
  $row = $res->fetch_assoc();
  $stmt->close();

  // 2) 檢查是否為玩家的土地
  $owner = (int)$row['user_id'];
  if ($owner !== (int)$user_id) {
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "這不是你的土地"]);
    exit;
  }

  // 3) 解析 put_item（回收所有地上道具）
  $put_items = [];
  if (!empty($row['put_item'])) {
    $decoded = json_decode($row['put_item'], true);
    if (is_array($decoded)) $put_items = $decoded;
  }

  $return_items = [];
  foreach ($put_items as $itemId => $count) {
    $cnt = (int)$count;
    if ($cnt <= 0) continue;
    $iid = (int)$itemId;
    $return_items[$iid] = ($return_items[$iid] ?? 0) + $cnt;
  }

  // 4) 刪除該地塊
  $stmtDel = $mysqli->prepare("DELETE FROM mined_blocks WHERE x=? AND y=? AND z=? AND user_id=?");
  $stmtDel->bind_param("iiii", $x, $y, $z, $owner);
  $stmtDel->execute();
  if ($stmtDel->affected_rows !== 1) {
    $stmtDel->close();
    $mysqli->rollback();
    echo json_encode(["success" => false, "error" => "賣地失敗，地塊不存在或權限錯誤"]);
    exit;
  }
  $stmtDel->close();

  // 5) 回收道具到玩家背包
  $reclaimedList = [];
  if (!empty($return_items)) {
    foreach ($return_items as $iid => $cnt) {
      if ($cnt <= 0) continue;

      // 5-1) 查名稱
      $stmtName = $mysqli->prepare("SELECT name FROM mined_item_name WHERE id = ?");
      $stmtName->bind_param("i", $iid);
      $stmtName->execute();
      $nameRow = $stmtName->get_result()->fetch_assoc();
      $stmtName->close();
      $itemName = $nameRow ? $nameRow['name'] : ("道具 #".$iid);

      // 5-2) 背包累加或插入
      $stmt3 = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id = ? AND item_id = ?");
      $stmt3->bind_param("si", $user_id, $iid);
      $stmt3->execute();
      $res3 = $stmt3->get_result();
      $stmt3->close();

      if ($res3 && $res3->num_rows > 0) {
        $stmt4 = $mysqli->prepare("UPDATE mined_item SET count = count + ? WHERE user_id = ? AND item_id = ?");
        $stmt4->bind_param("isi", $cnt, $user_id, $iid);
        $stmt4->execute();
        $stmt4->close();
      } else {
        $stmt5 = $mysqli->prepare("INSERT INTO mined_item (user_id, item_id, count) VALUES (?, ?, ?)");
        $stmt5->bind_param("sii", $user_id, $iid, $cnt);
        $stmt5->execute();
        $stmt5->close();
      }

      $reclaimedList[] = "【{$itemName}】×{$cnt}";
    }
  }



  // 7) 返還拓荒卷軸 (item_id = 66)
  $stmtChk = $mysqli->prepare("SELECT count FROM mined_item WHERE user_id = ? AND item_id = ?");
  $stmtChk->bind_param("si", $user_id, $pickaxe_item_id);
  $stmtChk->execute();
  $resChk = $stmtChk->get_result();
  $stmtChk->close();

  if ($resChk && $resChk->num_rows > 0) {
    $stmtAdd = $mysqli->prepare("UPDATE mined_item SET count = count + ? WHERE user_id = ? AND item_id = ?");
    $stmtAdd->bind_param("isi", $pickaxe_count, $user_id, $pickaxe_item_id);
    $stmtAdd->execute();
    $stmtAdd->close();
  } else {
    $stmtIns = $mysqli->prepare("INSERT INTO mined_item (user_id, item_id, count) VALUES (?, ?, ?)");
    $stmtIns->bind_param("sii", $user_id, $pickaxe_item_id, $pickaxe_count);
    $stmtIns->execute();
    $stmtIns->close();
  }

  $mysqli->commit();

  // 8) 回傳訊息
  $popupMsg = "✅ 賣地成功，獲得 {$pickaxe_count} 個拓荒卷軸";
  if (!empty($reclaimedList)) {
    $popupMsg .= "<br>回收道具：<br>" . implode("<br>", $reclaimedList);
  }

  echo json_encode([
    "success" => true,
    "message" => $popupMsg
  ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
  if ($mysqli->errno) $mysqli->rollback();
  echo json_encode(["success" => false, "error" => "例外：" . $e->getMessage()]);
}
?>
