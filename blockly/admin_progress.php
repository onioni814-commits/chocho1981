<?php
session_start();
require_once("../db.php"); 

// 1. 強制設定連線編碼
$conn->set_charset("utf8mb4");

// 2. 🔐 安全檢查
$admin_id = 213; 
$user_id = $_SESSION['n_login'] ?? 0;

if ($user_id != $admin_id) {
    exit("❌ 您沒有權限存取此頁面 <a href='index.php'>回首頁</a>");
}

// ==========================================
// 🚀 處理刪除請求 (POST)
// ==========================================
$msg = "";
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'delete_player') {
    $del_uid = intval($_POST['del_uid']);
    $del_mid = intval($_POST['del_mid']);
    
    // 執行刪除 (只刪除該玩家在該任務的紀錄)
    $sql = "DELETE FROM blockly_unlock WHERE user_id = $del_uid AND mission = $del_mid";
    
    if ($conn->query($sql)) {
        $msg = "🗑️ 已清除玩家 (ID: $del_uid) 在此任務的進度";
    } else {
        $msg = "❌ 刪除失敗: " . $conn->error;
    }
}

// 3. 接收參數
$current_mission_id = isset($_GET['mission_id']) ? intval($_GET['mission_id']) : 0;
$sort_type = isset($_GET['sort']) ? $_GET['sort'] : 'class'; 
$class_filter = isset($_GET['class']) ? $_GET['class'] : ''; 

// 4. 取得任務資訊
$mission_title = "主線劇情";
$total_levels = 0;

if ($current_mission_id === 0) {
    // 主線
    $res = $conn->query("SELECT COUNT(*) as cnt FROM blockly_levels");
    if ($row = $res->fetch_assoc()) {
        $total_levels = intval($row['cnt']);
    }
} else {
    // 特殊任務
    $sql = "SELECT title, levels_json FROM blockly_mission WHERE id = $current_mission_id";
    $res = $conn->query($sql);
    if ($row = $res->fetch_assoc()) {
        $mission_title = $row['title'];
        $levels_arr = json_decode($row['levels_json'], true);
        $total_levels = is_array($levels_arr) ? count($levels_arr) : 0;
    } else {
        exit("查無此任務 ID");
    }
}

// 5. 讀取所有存在的班級
$class_options = [];
$class_sql = "SELECT DISTINCT grade, class FROM typegame_stud_base ORDER BY grade ASC, class ASC";
$class_res = $conn->query($class_sql);
while($row = $class_res->fetch_assoc()) {
    $key = $row['grade'] . '_' . $row['class'];
    $label = $row['grade'] . '年' . $row['class'] . '班';
    $class_options[] = ['key' => $key, 'label' => $label];
}

// 6. 設定排序邏輯
$order_sql = "";
switch ($sort_type) {
    case 'progress': 
        $order_sql = "cleared_count DESC, perfect_count DESC, s.grade ASC, s.class ASC, s.number ASC";
        break;
    case 'perfect': 
        $order_sql = "perfect_count DESC, cleared_count DESC, s.grade ASC, s.class ASC, s.number ASC";
        break;
    case 'class': 
    default:
        $order_sql = "s.grade ASC, s.class ASC, s.number ASC";
        break;
}

// 7. 設定篩選邏輯
$where_sql = "u.mission = $current_mission_id"; 

if ($class_filter !== '') {
    $parts = explode('_', $class_filter);
    if (count($parts) === 2) {
        $f_grade = intval($parts[0]);
        $f_class = intval($parts[1]);
        $where_sql .= " AND s.grade = $f_grade AND s.class = $f_class";
    }
}

// 8. 查詢資料
$sql = "
    SELECT 
        u.user_id,
        s.stud_name,
        s.grade,
        s.class,
        s.number,
        COUNT(u.level) as cleared_count,
        SUM(IF(u.allpass=1, 1, 0)) as perfect_count,
        MAX(u.finish_time) as last_played
    FROM 
        blockly_unlock u
    LEFT JOIN
        typegame_stud_base s ON u.user_id = s.nid
    WHERE 
        $where_sql
    GROUP BY 
        u.user_id
    ORDER BY 
        $order_sql
";
$result = $conn->query($sql);

// 9. 任務列表
$mission_list = [];
$mission_res = $conn->query("SELECT id, title FROM blockly_mission ORDER BY id ASC");
while($row = $mission_res->fetch_assoc()){
    $mission_list[] = $row;
}

function sortLink($text, $type, $current_sort, $mission_id, $class_filter) {
    $active = ($current_sort == $type) ? 'style="color:#0056b3; text-decoration:underline;"' : 'style="color:#333; text-decoration:none;"';
    $arrow = ($current_sort == $type) ? ' ▼' : '';
    return "<a href='?mission_id=$mission_id&sort=$type&class=$class_filter' $active>$text$arrow</a>";
}
?>

<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>玩家進度監控面板</title>
<style>
    body { font-family: "Microsoft JhengHei", sans-serif; background: #f0f2f5; padding: 20px; }
    .container { max-width: 1200px; margin: 0 auto; background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    
    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; border-bottom: 1px solid #eee; padding-bottom: 10px; }
    .btn { text-decoration: none; padding: 8px 15px; border-radius: 5px; background: #6c757d; color: white; font-size: 14px; }
    .btn:hover { background: #5a6268; }

    .filter-bar { background: #e9ecef; padding: 15px; border-radius: 8px; margin-bottom: 20px; display: flex; flex-wrap: wrap; gap: 15px; align-items: center; }
    .filter-group { display: flex; align-items: center; gap: 5px; }
    select { padding: 8px; font-size: 16px; border-radius: 4px; border: 1px solid #ccc; }

    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { padding: 12px 15px; text-align: left; border-bottom: 1px solid #ddd; }
    th { background-color: #f8f9fa; color: #333; font-weight: bold; cursor: pointer; }
    th a { display: block; width: 100%; }
    th:hover { background-color: #e2e6ea; }
    tr:hover { background-color: #f1f1f1; }

    .progress-wrapper { width: 100%; background: #e9ecef; height: 20px; border-radius: 10px; overflow: hidden; position: relative; }
    .progress-bar { height: 100%; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 11px; transition: width 0.5s; }
    .bg-perfect { background-color: #28a745; } 
    .bg-normal { background-color: #ffc107; color: #333; } 
    
    .badge { padding: 3px 8px; border-radius: 12px; font-size: 12px; font-weight: bold; }
    .badge-green { background: #d4edda; color: #155724; }
    .badge-orange { background: #fff3cd; color: #856404; }
    
    .class-info { font-weight: bold; color: #0056b3; }
    .student-name { font-weight: bold; font-size: 1.1em; }
    .unknown-user { color: #999; font-style: italic; }

    .msg { padding: 10px; background: #d4edda; color: #155724; border-radius: 5px; margin-bottom: 15px; }
    
    /* ✨ 刪除按鈕樣式 */
    .btn-del-mini {
        background: #dc3545; color: white; border: none; padding: 5px 10px; 
        border-radius: 4px; cursor: pointer; font-size: 13px;
    }
    .btn-del-mini:hover { background: #c82333; }
</style>
<script>
    function applyFilters() {
        const mission = document.getElementById('missionSelect').value;
        const classVal = document.getElementById('classSelect').value;
        const urlParams = new URLSearchParams(window.location.search);
        const sort = urlParams.get('sort') || 'class';
        window.location.href = `?mission_id=${mission}&class=${classVal}&sort=${sort}`;
    }
</script>
</head>
<body>

<div class="container">
    <div class="header">
        <h1>📊 玩家通關進度監控</h1>
        <div>
			<a href="blockly-admin.php" class="btn">⚙️ 管理關卡</a>
            <a href="admin_mission.php" class="btn">⚙️ 管理任務</a>
            <a href="blockly_mission_list.php" class="btn">⚙️ 任務列表</a>
			<a href="admin_progress.php" class="btn" style="background:#007bff;">📊 進度監控</a>
            <a href="index.php" class="btn">⬅️ 回遊戲首頁</a>
        </div>
    </div>

    <?php if ($msg): ?>
        <div class="msg"><?php echo $msg; ?></div>
    <?php endif; ?>

    <div class="filter-bar">
        <div class="filter-group">
            <label><strong>任務：</strong></label>
            <select id="missionSelect" onchange="applyFilters()">
                <option value="0" <?php echo ($current_mission_id == 0) ? 'selected' : ''; ?>>🌍 主線劇情</option>
                <?php foreach($mission_list as $m): ?>
                    <option value="<?php echo $m['id']; ?>" <?php echo ($current_mission_id == $m['id']) ? 'selected' : ''; ?>>
                        🔥 <?php echo htmlspecialchars($m['title']); ?>
                    </option>
                <?php endforeach; ?>
            </select>
        </div>

        <div class="filter-group">
            <label><strong>班級：</strong></label>
            <select id="classSelect" onchange="applyFilters()">
                <option value="" <?php echo ($class_filter === '') ? 'selected' : ''; ?>>🏫 全部班級</option>
                <?php foreach($class_options as $opt): ?>
                    <option value="<?php echo $opt['key']; ?>" <?php echo ($class_filter === $opt['key']) ? 'selected' : ''; ?>>
                        <?php echo $opt['label']; ?>
                    </option>
                <?php endforeach; ?>
            </select>
        </div>

        <div style="margin-left: auto; font-size: 14px; color: #666;">
            總關卡：<strong><?php echo $total_levels; ?></strong> 關｜
            目前顯示：<strong><?php echo $result ? $result->num_rows : 0; ?></strong> 位學生
        </div>
    </div>

    <table>
        <thead>
            <tr>
                <th width="140"><?php echo sortLink("班級座號", "class", $sort_type, $current_mission_id, $class_filter); ?></th>
                <th width="120">姓名</th>
                <th><?php echo sortLink("通關進度條", "progress", $sort_type, $current_mission_id, $class_filter); ?></th>
                <th width="100"><?php echo sortLink("完成度", "progress", $sort_type, $current_mission_id, $class_filter); ?></th>
                <th width="150"><?php echo sortLink("詳細數據 (完美)", "perfect", $sort_type, $current_mission_id, $class_filter); ?></th>
                <th width="130">最後遊玩</th>
                <th width="80">操作</th> </tr>
        </thead>
        <tbody>
            <?php if ($result && $result->num_rows > 0): ?>
                <?php while ($row = $result->fetch_assoc()): ?>
                    <?php 
                        $uid = $row['user_id'];
                        $cleared = intval($row['cleared_count']);
                        $perfect = intval($row['perfect_count']);
                        $normal = $cleared - $perfect; 

                        $percent = ($total_levels > 0) ? round(($cleared / $total_levels) * 100) : 0;
                        $width_perfect = ($total_levels > 0) ? ($perfect / $total_levels) * 100 : 0;
                        $width_normal = ($total_levels > 0) ? ($normal / $total_levels) * 100 : 0;

                        $has_stud_info = !empty($row['stud_name']);
                        $class_display = "";
                        if ($has_stud_info) {
                            $class_display = "{$row['grade']}年{$row['class']}班 {$row['number']}號";
                        } else {
                            $class_display = "<span class='unknown-user'>ID: $uid</span>";
                        }
                    ?>
                    <tr>
                        <td><span class="class-info"><?php echo $class_display; ?></span></td>
                        <td>
                            <?php if($has_stud_info): ?>
                                <span class="student-name"><?php echo htmlspecialchars($row['stud_name']); ?></span>
                            <?php else: ?>
                                <span class="unknown-user">未知學員</span>
                            <?php endif; ?>
                        </td>
                        <td>
                            <div class="progress-wrapper">
                                <div style="display:flex; height:100%; width:100%;">
                                    <?php if($width_perfect > 0): ?>
                                    <div class="progress-bar bg-perfect" style="width: <?php echo $width_perfect; ?>%;"></div>
                                    <?php endif; ?>
                                    <?php if($width_normal > 0): ?>
                                    <div class="progress-bar bg-normal" style="width: <?php echo $width_normal; ?>%;"></div>
                                    <?php endif; ?>
                                </div>
                            </div>
                        </td>
                        <td>
                            <strong><?php echo $percent; ?>%</strong> 
                            <span style="color:#999; font-size:12px;">(<?php echo $cleared; ?>/<?php echo $total_levels; ?>)</span>
                        </td>
                        <td>
                            <span class="badge badge-green" title="完美通關">★ <?php echo $perfect; ?></span>
                            <?php if ($normal > 0): ?>
                                <span class="badge badge-orange" title="普通通關">● <?php echo $normal; ?></span>
                            <?php endif; ?>
                        </td>
                        <td style="font-size: 13px; color: #666;">
                            <?php echo date("m-d H:i", strtotime($row['last_played'])); ?>
                        </td>
                        <td align="center">
                            <form method="post" onsubmit="return confirm('⚠️ 警告：確定要刪除這位學生的紀錄嗎？\n刪除後無法復原！');">
                                <input type="hidden" name="action" value="delete_player">
                                <input type="hidden" name="del_uid" value="<?php echo $uid; ?>">
                                <input type="hidden" name="del_mid" value="<?php echo $current_mission_id; ?>">
                                <button class="btn-del-mini">刪除</button>
                            </form>
                        </td>
                    </tr>
                <?php endwhile; ?>
            <?php else: ?>
                <tr>
                    <td colspan="7" align="center" style="padding: 30px; color: #888;">
                        <?php if ($class_filter !== ''): ?>
                            該班級還沒有任何學生的遊玩紀錄。
                        <?php else: ?>
                            目前還沒有任何玩家參與此任務的紀錄。
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endif; ?>
        </tbody>
    </table>
</div>

</body>
</html>