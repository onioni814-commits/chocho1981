<?php
require_once("db.php");

header('Content-Type: application/json; charset=utf-8');

$user_id = $_SESSION['n_login'] ?? null;
if (!$user_id) {
    echo json_encode(['error' => '未登入']);
    exit;
}

// 取得 action
$action = $_POST['action'] ?? $_GET['action'] ?? '';

switch ($action) {

	// 發送好友請求
	case 'add':
		$friend_id = intval($_POST['friend_id'] ?? 0);
		if ($friend_id == 0 || $friend_id == $user_id) {
			echo json_encode(['error' => '無效的好友ID']);
			exit;
		}
		if ($friend_id == 213) {
			echo json_encode(['error' => '無法加管理者為好友']);
			exit;
		}        

		// ✅ 檢查好友上限（10）
		$sql = "SELECT COUNT(*) AS cnt FROM mined_friends 
				WHERE (user_id=? OR friend_id=?) AND status='accepted'";
		$stmt = $mysqli->prepare($sql);
		$stmt->bind_param("ii", $user_id, $user_id);
		$stmt->execute();
		$result = $stmt->get_result();
		$row = $result->fetch_assoc();
		if ($row['cnt'] >= 10) {
			echo json_encode(['error' => '好友已達上限 10 人']);
			exit;
		}

		// 檢查是否已存在請求或好友
		$sql = "SELECT * FROM mined_friends 
				WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)";
		$stmt = $mysqli->prepare($sql);
		$stmt->bind_param("iiii", $user_id, $friend_id, $friend_id, $user_id);
		$stmt->execute();
		$result = $stmt->get_result();

		if ($row = $result->fetch_assoc()) {
			if ($row['status'] === 'rejected') {
				// 之前被拒絕，覆蓋成 pending
				$sql = "UPDATE mined_friends SET status='pending' WHERE id=?";
				$stmt = $mysqli->prepare($sql);
				$stmt->bind_param("i", $row['id']);
				$stmt->execute();
				echo json_encode(['success' => true, 'message' => '好友請求重新送出']);
				exit;
			} else {
				echo json_encode(['error' => '已經是好友或請求已存在']);
				exit;
			}
		}

		// 如果沒有任何紀錄，直接 INSERT
		$sql = "INSERT INTO mined_friends (user_id, friend_id) VALUES (?, ?)";
		$stmt = $mysqli->prepare($sql);
		$stmt->bind_param("ii", $user_id, $friend_id);
		$stmt->execute();

		echo json_encode(['success' => true]);
		break;



    // 查看收到的好友請求
	case 'requests':
		$sql = "SELECT f.id, u.stud_name AS friend_name, u.nid AS friend_id
				FROM mined_friends f
				JOIN typegame_stud_base u ON f.user_id = u.nid
				WHERE f.friend_id=? AND f.status='pending'";
		$stmt = $mysqli->prepare($sql);
		$stmt->bind_param("i", $user_id);
		$stmt->execute();
		$result = $stmt->get_result();
		$requests = $result->fetch_all(MYSQLI_ASSOC);

		echo json_encode($requests);
		break;

    // 接受 / 拒絕好友請求
    case 'handle':
        $request_id = intval($_POST['request_id'] ?? 0);
        $status_action = $_POST['status'] ?? ''; // 'accept' 或 'reject'

        if (!$request_id || !in_array($status_action, ['accept','reject'])) {
            echo json_encode(['error' => '參數錯誤']);
            exit;
        }

        $status = $status_action === 'accept' ? 'accepted' : 'rejected';
        $sql = "UPDATE mined_friends SET status=? WHERE id=?";
        $stmt = $mysqli->prepare($sql);
        $stmt->bind_param("si", $status, $request_id);
        $stmt->execute();

        echo json_encode(['success' => true]);
        break;

    // 取得好友列表
	case 'list':
		$sql = "SELECT u.nid AS id, u.stud_name AS name
				FROM mined_friends f
				JOIN typegame_stud_base u ON (u.nid = f.friend_id OR u.nid = f.user_id)
				WHERE (f.user_id=? OR f.friend_id=?) AND f.status='accepted' AND u.nid<>?";
		$stmt = $mysqli->prepare($sql);
		$stmt->bind_param("iii", $user_id, $user_id, $user_id);
		$stmt->execute();
		$result = $stmt->get_result();
		$friends = $result->fetch_all(MYSQLI_ASSOC);

		echo json_encode($friends);
		break;

	case 'remove':
		$friend_id = intval($_POST['friend_id'] ?? 0);
		if (!$friend_id) {
			echo json_encode(['error'=>'好友ID錯誤']);
			exit;
		}

		$sql = "DELETE FROM mined_friends 
				WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)";
		$stmt = $mysqli->prepare($sql);
		$stmt->bind_param("iiii", $user_id, $friend_id, $friend_id, $user_id);
		$stmt->execute();

		echo json_encode(['success'=>true]);
		break;


    default:
        echo json_encode(['error' => '未知的 action']);
        break;
}
