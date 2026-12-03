<?php
session_start();
require_once("../db.php"); 

// 1. ✨ 強制設定連線編碼為 utf8mb4 (解決中文截斷/亂碼問題)
$conn->set_charset("utf8mb4");

// 安全檢查 (確認是管理員)
$user_id = $_SESSION['n_login'] ?? 0;
if ($user_id != 213) { 
    exit("❌ 您沒有權限存取此頁面 <a href='index.php'>回首頁</a>");
}

$msg = "";
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $action = $_POST['action'] ?? '';
    
    // --- 刪除任務 ---
    if ($action === 'delete') {
        $id = intval($_POST['id']);
        $sql = "DELETE FROM blockly_mission WHERE id = $id";
        if ($conn->query($sql)) {
            $msg = "🗑️ 任務 ID $id 已刪除";
        } else {
            $msg = "❌ 刪除失敗: " . $conn->error;
        }
    } 
    // --- 新增或修改任務 ---
    else if ($action === 'save') {
        $id = intval($_POST['id'] ?? 0);
        $title = trim($_POST['title']);
        $desc = trim($_POST['description']);
        
        if ($title === "") $title = "未命名任務";

        $sql_title = $conn->real_escape_string($title);
        $sql_desc = $conn->real_escape_string($desc);
        
        // 處理拖曳後的順序關卡
        $selected_levels = $_POST['levels'] ?? []; 
        $selected_levels = array_map('intval', $selected_levels);
        // ✨ 重要：移除 sort($selected_levels)，以保留自定義順序
        
        $levels_json = json_encode($selected_levels);

        if ($id > 0) {
            $sql = "UPDATE blockly_mission SET title='$sql_title', description='$sql_desc', levels_json='$levels_json' WHERE id=$id";
            if ($conn->query($sql)) $msg = "✅ 任務「" . htmlspecialchars($title) . "」更新成功";
        } else {
            $sql = "INSERT INTO blockly_mission (title, description, levels_json) VALUES ('$sql_title', '$sql_desc', '$levels_json')";
            if ($conn->query($sql)) $msg = "✅ 新任務「" . htmlspecialchars($title) . "」建立成功";
        }
    }
}

// 讀取關卡列表 (供選擇用)
$all_levels = [];
$res = $conn->query("SELECT id, title FROM blockly_levels ORDER BY id ASC");
while ($row = $res->fetch_assoc()) {
    $all_levels[] = $row;
}

// 編輯模式資料預載
$edit_data = ['id' => 0, 'title' => '', 'description' => '', 'levels' => []];

if (isset($_GET['edit'])) {
    $edit_id = intval($_GET['edit']);
    $res = $conn->query("SELECT * FROM blockly_mission WHERE id = $edit_id");
    if ($row = $res->fetch_assoc()) {
        $edit_data = [
            'id' => $row['id'],
            'title' => $row['title'],
            'description' => $row['description'],
            'levels' => json_decode($row['levels_json'], true) ?? []
        ];
    }
}

// 讀取現有任務列表
$missions = [];
$res = $conn->query("SELECT * FROM blockly_mission ORDER BY id DESC");
while ($row = $res->fetch_assoc()) {
    $missions[] = $row;
}
?>

<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>特殊任務管理系統 - 拖曳排序版</title>
<script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.0/Sortable.min.js"></script>
<style>
    body { font-family: "Microsoft JhengHei", sans-serif; background: #f4f4f4; padding: 20px; }
    .container { max-width: 1000px; margin: 0 auto; background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    h1, h2 { color: #333; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { padding: 10px; border: 1px solid #ddd; text-align: left; }
    th { background: #eee; }
    .btn { padding: 5px 10px; text-decoration: none; border-radius: 4px; color: white; font-size: 14px; display: inline-block; cursor: pointer; border: none;}
    .btn-edit { background: #007bff; }
    .btn-del { background: #dc3545; }
    .btn-submit { background: #28a745; font-size: 16px; padding: 10px 20px; }
    .form-box { background: #e9ecef; padding: 20px; border-radius: 8px; margin-bottom: 30px; border-left: 5px solid #007bff; }
    .form-group { margin-bottom: 15px; }
    label { display: block; font-weight: bold; margin-bottom: 5px; }
    input[type=text], textarea { width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }

    /* ✨ 任務編排介面樣式 */
    .mission-builder { display: flex; gap: 20px; margin-top: 10px; }
    .source-list, .target-list { flex: 1; background: #fff; border: 1px solid #ccc; padding: 10px; height: 350px; overflow-y: auto; border-radius: 4px; }
    .list-title { font-weight: bold; margin-bottom: 10px; padding-bottom: 5px; border-bottom: 2px solid #007bff; display: flex; justify-content: space-between; }
    .level-chip { padding: 10px; margin: 5px 0; background: #f8f9fa; border: 1px solid #ddd; border-radius: 4px; cursor: move; display: flex; justify-content: space-between; align-items: center; transition: 0.2s; }
    .level-chip:hover { background: #e2e6ea; border-color: #adb5bd; }
    .target-list .level-chip { background: #e7f3ff; border-color: #b8daff; }
    .add-btn { color: #28a745; cursor: pointer; font-weight: bold; font-size: 18px; }
    .remove-btn { color: #dc3545; cursor: pointer; font-weight: bold; font-size: 18px; padding: 0 5px; }
    .msg { padding: 10px; background: #d4edda; color: #155724; border-radius: 5px; margin-bottom: 15px; }
    .ghost { opacity: 0.4; background: #c8ebfb !important; }
</style>
</head>
<body>

<div class="container">
    <div style="display:flex; justify-content:space-between; align-items:center;">
        <h1>🛡️ 特殊任務順序管理</h1>
        <div style="display:flex; gap: 10px;">
            <a href="blockly-admin.php" class="btn btn-edit" style="background:#6c757d;">⚙️ 管理關卡</a>
            <a href="blockly_mission_list.php" class="btn btn-edit" style="background:#6c757d;">⚙️ 任務列表</a>
            <a href="index.php" class="btn btn-edit" style="background:#6c757d;">⬅️ 回首頁</a>
        </div>
    </div>

    <?php if ($msg): ?>
        <div class="msg"><?php echo $msg; ?></div>
    <?php endif; ?>

    <div class="form-box">
        <h2><?php echo $edit_data['id'] ? "✏️ 編輯任務 (ID: {$edit_data['id']})" : "➕ 新增任務"; ?></h2>
        <form method="post" id="missionForm">
            <input type="hidden" name="action" value="save">
            <input type="hidden" name="id" value="<?php echo $edit_data['id']; ?>">

            <div class="form-group">
                <label>任務名稱:</label>
                <input type="text" name="title" value="<?php echo htmlspecialchars($edit_data['title']); ?>" required>
            </div>

            <div class="form-group">
                <label>任務描述:</label>
                <textarea name="description" rows="2"><?php echo htmlspecialchars($edit_data['description']); ?></textarea>
            </div>

            <div class="form-group">
                <label>編排關卡教學順序 (左側點擊 ➕ 加入，右側可拖曳上下排序):</label>
                <div class="mission-builder">
                    <div class="source-list">
                        <div class="list-title">所有關卡庫</div>
                        <?php foreach ($all_levels as $lvl): ?>
                            <div class="level-chip" style="cursor: default;">
                                <span>#<?php echo $lvl['id']; ?> - <?php echo htmlspecialchars($lvl['title']); ?></span>
                                <span class="add-btn" title="點擊加入順序" onclick="addLevel(<?php echo $lvl['id']; ?>, '<?php echo addslashes(htmlspecialchars($lvl['title'])); ?>')">＋</span>
                            </div>
                        <?php endforeach; ?>
                    </div>

                    <div id="selected_levels_container" class="target-list">
                        <div class="list-title">任務執行順序 (由上至下)</div>
                        <?php 
                        if (is_array($edit_data['levels'])) {
                            foreach ($edit_data['levels'] as $lid) {
                                // 找尋對應標題（簡單處理）
                                $t = "Level " . $lid;
                                foreach($all_levels as $al) if($al['id']==$lid) $t = $al['title'];
                                
                                echo "<div class='level-chip'>
                                        <span>#{$lid} - ".htmlspecialchars($t)."</span>
                                        <input type='hidden' name='levels[]' value='{$lid}'>
                                        <span class='remove-btn' onclick='this.parentElement.remove()' title='移除'>×</span>
                                      </div>";
                            }
                        }
                        ?>
                    </div>
                </div>
                <small style="color:#666; margin-top:5px; display:block;">※ 儲存後將嚴格按照右側由上至下的順序顯示給玩家。</small>
            </div>

            <button type="submit" class="btn btn-submit"><?php echo $edit_data['id'] ? "更新任務順序" : "建立任務"; ?></button>
            <?php if ($edit_data['id']): ?>
                <a href="admin_mission.php" class="btn" style="background:#6c757d; padding:10px 20px;">取消編輯</a>
            <?php endif; ?>
        </form>
    </div>

    <h2>📋 現有任務列表</h2>
    <table>
        <thead>
            <tr>
                <th width="50">ID</th>
                <th width="200">任務名稱</th>
                <th>描述</th>
                <th>關卡教學路徑 (自定義順序)</th>
                <th width="120">操作</th>
            </tr>
        </thead>
        <tbody>
            <?php foreach ($missions as $m): ?>
                <tr>
                    <td align="center"><?php echo $m['id']; ?></td>
                    <td><strong><?php echo htmlspecialchars($m['title']); ?></strong></td>
                    <td style="font-size:13px;"><?php echo htmlspecialchars($m['description']); ?></td>
                    <td style="color:#0056b3;">
                        <?php 
                            $lvls = json_decode($m['levels_json'], true);
                            echo is_array($lvls) ? implode(" ➔ ", $lvls) : "無"; 
                        ?>
                    </td>
                    <td>
                        <a href="?edit=<?php echo $m['id']; ?>" class="btn btn-edit">編輯</a>
                        <form method="post" style="display:inline-block;" onsubmit="return confirm('確定要刪除？');">
                            <input type="hidden" name="action" value="delete">
                            <input type="hidden" name="id" value="<?php echo $m['id']; ?>">
                            <button type="submit" class="btn btn-del">刪除</button>
                        </form>
                    </td>
                </tr>
            <?php endforeach; ?>
        </tbody>
    </table>
</div>

<script>
// 初始化拖曳排序功能
const el = document.getElementById('selected_levels_container');
Sortable.create(el, {
    animation: 150,
    ghostClass: 'ghost',
    handle: '.level-chip', // 整個塊都可以拖曳
    onEnd: function() {
        console.log('順序已調整');
    }
});

/**
 * 點擊左側關卡加入右側順序清單
 */
function addLevel(id, title) {
    const container = document.getElementById('selected_levels_container');
    
    const div = document.createElement('div');
    div.className = 'level-chip';
    div.innerHTML = `
        <span>#${id} - ${title}</span>
        <input type="hidden" name="levels[]" value="${id}">
        <span class="remove-btn" onclick="this.parentElement.remove()" title="移除">×</span>
    `;
    container.appendChild(div);
    
    // 自動滾動到底部
    container.scrollTop = container.scrollHeight;
}
</script>

</body>
</html>