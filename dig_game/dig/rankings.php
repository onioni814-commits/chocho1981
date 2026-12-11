<?php
// /api/rankings.php (mysqli 版)
header('Content-Type: application/json; charset=utf-8');
require 'db.php';

if (!isset($_SESSION['n_login'])) { echo json_encode(['ok'=>false,'message'=>'未登入']); exit; }
if (!isset($mysqli) || $mysqli->connect_errno) { http_response_code(500); echo json_encode(['ok'=>false,'message'=>'資料庫連線失敗']); exit; }

$type = $_GET['type'] ?? 'landlord';
$page = max(1, intval($_GET['page'] ?? 1));
$pageSize = min(100, max(1, intval($_GET['pageSize'] ?? 20)));
$q = trim($_GET['q'] ?? '');
$offset = ($page - 1) * $pageSize;

try {
  switch ($type) {
    case 'landlord':
      $typeLabel = '大地主（擁有地塊數）';

      // --- 1) total：需與 rows 條件一致（排除 user_id=213，且地塊數>0，姓名搜尋）
      if ($q !== '') {
        $sqlTotal = "
          SELECT COUNT(*) AS cnt FROM (
            SELECT mpp.user_id
            FROM mined_player_position mpp
            LEFT JOIN typegame_stud_base tsb ON tsb.nid = mpp.user_id
            LEFT JOIN mined_blocks mb ON mb.user_id = mpp.user_id
            WHERE mpp.user_id <> 213
              AND tsb.stud_name LIKE ?
            GROUP BY mpp.user_id, tsb.stud_name
            HAVING COUNT(mb.id) > 0
          ) t
        ";
        if (!$stmt = $mysqli->prepare($sqlTotal)) throw new Exception('prepare total failed: '.$mysqli->error);
        $like = "%{$q}%";
        $stmt->bind_param("s", $like);
      } else {
        $sqlTotal = "
          SELECT COUNT(*) AS cnt FROM (
            SELECT mpp.user_id
            FROM mined_player_position mpp
            LEFT JOIN typegame_stud_base tsb ON tsb.nid = mpp.user_id
            LEFT JOIN mined_blocks mb ON mb.user_id = mpp.user_id
            WHERE mpp.user_id <> 213
            GROUP BY mpp.user_id, tsb.stud_name
            HAVING COUNT(mb.id) > 0
          ) t
        ";
        if (!$stmt = $mysqli->prepare($sqlTotal)) throw new Exception('prepare total failed: '.$mysqli->error);
      }

      if (!$stmt->execute()) throw new Exception('execute total failed: '.$stmt->error);
      $res = $stmt->get_result();
      $total = intval(($res->fetch_assoc()['cnt'] ?? 0));
      $stmt->close();

      // --- 2) rows：同樣條件（排除 user_id=213；having >0；可搜尋姓名）
      $sqlRows = "
        SELECT
          mpp.user_id,
          COALESCE(tsb.stud_name, CONCAT('玩家#', mpp.user_id)) AS name,
          COUNT(mb.id) AS value
        FROM mined_player_position mpp
        LEFT JOIN typegame_stud_base tsb ON tsb.nid = mpp.user_id
        LEFT JOIN mined_blocks mb ON mb.user_id = mpp.user_id
        WHERE mpp.user_id <> 213
        " . ($q !== '' ? "AND tsb.stud_name LIKE ? " : "") . "
        GROUP BY mpp.user_id, tsb.stud_name
        HAVING COUNT(mb.id) > 0
        ORDER BY value DESC, mpp.user_id ASC
        LIMIT ? OFFSET ?
      ";
      if (!$stmt = $mysqli->prepare($sqlRows)) throw new Exception('prepare rows failed: '.$mysqli->error);

      if ($q !== '') {
        $like = "%{$q}%";
        $stmt->bind_param("sii", $like, $pageSize, $offset);
      } else {
        $stmt->bind_param("ii", $pageSize, $offset);
      }

      if (!$stmt->execute()) throw new Exception('execute rows failed: '.$stmt->error);

      $res = $stmt->get_result();
      $rows = [];
      while ($r = $res->fetch_assoc()) {
        $rows[] = [
          'user_id' => intval($r['user_id']),
          'name'    => $r['name'],
          'value'   => intval($r['value']),
        ];
      }
      $stmt->close();

      echo json_encode([
        'ok' => true,
        'type' => $type,
        'typeLabel' => $typeLabel,
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'rows' => $rows,
      ], JSON_UNESCAPED_UNICODE);
      exit;

    default:
      echo json_encode(['ok'=>false,'message'=>'未知的排行類型']); exit;
  }
} catch (Throwable $e) {
  http_response_code(500);
  echo json_encode(['ok'=>false,'message'=>'伺服器錯誤: '.$e->getMessage()], JSON_UNESCAPED_UNICODE);
}
