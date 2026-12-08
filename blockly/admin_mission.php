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

// 積木代碼 -> 中文名稱對照表
$blocksListAdmin = [
    "controls_repeat_ext" => "重複",
    "repeat_while"        => "迴圈：當 (While)",
    "repeat_until"        => "迴圈：直到 (Until)",
    "check_path"          => "如果 有路",
    "move_forward"        => "前進",
    "turn_left"           => "左轉",
    "turn_right"          => "右轉",
    "move_right"          => "右移",
    "move_left"           => "左移",
    "move_up"             => "上移",
    "move_down"           => "下移",
    "math_number"         => "數字",
    "controls_if"         => "條件判斷",
    "is_at_goal"          => "感測：到達終點",
    "is_path_ahead"       => "感測：前方有路",
    "logic_compare"       => "比較",
    "collect_red"         => "採集紅水晶",
    "collect_blue"        => "採集藍水晶",
];

// 讀取關卡列表 + 組裝預覽資料
$all_levels = [];
$level_preview_data = [];

$res = $conn->query("SELECT * FROM blockly_levels ORDER BY id ASC");
while ($row = $res->fetch_assoc()) {
    $lid = (int)$row['id'];
    $all_levels[] = ['id' => $lid, 'title' => $row['title']];

    // 安全格
    $safeTiles = [];
    $safeRes = $conn->query("SELECT x,y FROM blockly_level_safe_tiles WHERE level_id=$lid");
    if ($safeRes) {
        while ($s = $safeRes->fetch_assoc()) {
            $safeTiles[] = ['x' => (int)$s['x'], 'y' => (int)$s['y']];
        }
    }

    // 採集物品
    $items = [];
    if (!empty($row['item'])) {
        $decoded = json_decode($row['item'], true);
        if (is_array($decoded) && isset($decoded['items']) && is_array($decoded['items'])) {
            $items = $decoded['items'];
        }
    }

    // 這關工具箱裡開放的積木
    $usedBlocks = [];
    $toolboxXml = $row['toolbox_xml'] ?? '';
    foreach ($blocksListAdmin as $btype => $bname) {
        if (strpos($toolboxXml, 'type="' . $btype . '"') !== false) {
            $usedBlocks[] = $bname;
        }
    }

    $level_preview_data[$lid] = [
        'title'       => $row['title'],
        'description' => $row['description'],
        'start'       => [
            'x'   => (int)$row['start_x'],
            'y'   => (int)$row['start_y'],
            'dir' => (int)$row['start_dir'],
        ],
        'target'      => [
            'x' => (int)$row['target_x'],
            'y' => (int)$row['target_y'],
        ],
        'maxBlocks'   => (int)$row['max_blocks'],
        'safe'        => $safeTiles,
        'items'       => $items,
        'blocks'      => $usedBlocks,
    ];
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
<script>
window.levelPreviewData = <?php echo json_encode($level_preview_data, JSON_UNESCAPED_UNICODE); ?>;
</script>
<style>
    body { font-family: "Microsoft JhengHei", sans-serif; background: #f4f4f4; padding: 20px; }
    .container { max-width: 1000px; margin: 0 auto; background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    h1, h2 { color: #333; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { padding: 10px; border: 1px solid #ddd; text-align: left; }
    th { background: #eee; }
    .btn { padding: 6px 12px; text-decoration: none; border-radius: 4px; color: white; font-size: 14px; display: inline-block; cursor: pointer; border: none; }
    .btn-edit { background: #007bff; }
    .btn-del { background: #dc3545; }
    .btn-add-mission { background: #28a745; font-weight: bold; }
    .btn-submit { background: #28a745; font-size: 16px; padding: 10px 20px; }
    .form-group { margin-bottom: 15px; }
    label { display: block; font-weight: bold; margin-bottom: 5px; }
    input[type=text], textarea { width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }

    /* ✨ 新增：浮動視窗 (Modal) 樣式 */
    .modal-overlay {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.55);
        z-index: 1000;
        display: none;
        justify-content: center;
        align-items: center;
        padding: 20px;
    }
    .modal-content {
        background: #fff;
        width: 100%;
        max-width: 920px;
        max-height: 90vh;
        overflow-y: auto;
        border-radius: 8px;
        padding: 24px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.3);
        border-top: 5px solid #007bff;
        position: relative;
    }
    .modal-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 15px;
        padding-bottom: 10px;
        border-bottom: 1px solid #eee;
    }
    .modal-header h2 { margin: 0; }
    .modal-close {
        background: none;
        border: none;
        font-size: 26px;
        line-height: 1;
        color: #666;
        cursor: pointer;
    }
    .modal-close:hover { color: #000; }

    /* 任務編排介面樣式 */
    .mission-builder { display: flex; gap: 20px; margin-top: 10px; }
    .source-list, .target-list { flex: 1; background: #fff; border: 1px solid #ccc; padding: 10px; height: 320px; overflow-y: auto; border-radius: 4px; }
    .list-title { font-weight: bold; margin-bottom: 10px; padding-bottom: 5px; border-bottom: 2px solid #007bff; display: flex; justify-content: space-between; }
    .level-chip { padding: 10px; margin: 5px 0; background: #f8f9fa; border: 1px solid #ddd; border-radius: 4px; cursor: move; display: flex; justify-content: space-between; align-items: center; transition: 0.2s; }
    .level-chip:hover { background: #e2e6ea; border-color: #adb5bd; }
    .target-list .level-chip { background: #e7f3ff; border-color: #b8daff; }
    .add-btn { color: #28a745; cursor: pointer; font-weight: bold; font-size: 18px; }
    .remove-btn { color: #dc3545; cursor: pointer; font-weight: bold; font-size: 18px; padding: 0 5px; }
    .msg { padding: 10px; background: #d4edda; color: #155724; border-radius: 5px; margin-bottom: 15px; }
    .ghost { opacity: 0.4; background: #c8ebfb !important; }

    /* 關卡預覽小視窗樣式 (z-index 高於 Modal) */
    #levelPreviewPopup {
        position: fixed;
        z-index: 99999;
        background: #fff;
        border: 1px solid #999;
        border-radius: 8px;
        box-shadow: 0 6px 16px rgba(0,0,0,0.3);
        padding: 10px;
        display: none;
        pointer-events: none;
        max-width: 300px;
        font-size: 12px;
    }
    #levelPreviewPopup .preview-title { font-weight: bold; margin-bottom: 6px; color: #007bff; font-size: 13px; }
    #levelPreviewPopup .preview-grid {
        display: grid;
        grid-template-columns: repeat(15, 13px);
        grid-template-rows: repeat(11, 13px);
        gap: 1px;
        background: #333;
        padding: 2px;
        margin-bottom: 8px;
        border-radius: 3px;
    }
    #levelPreviewPopup .preview-tile { width: 13px; height: 13px; background: #777; font-size: 9px; line-height: 13px; text-align: center; overflow: hidden; }
    #levelPreviewPopup .preview-tile.safe   { background: #90ee90; }
    #levelPreviewPopup .preview-tile.target { background: #ff6b6b; }
    #levelPreviewPopup .preview-tile.start  { box-shadow: inset 0 0 0 2px #ffeb3b; }
    #levelPreviewPopup .preview-info { line-height: 1.7; color: #333; }
    #levelPreviewPopup .preview-blocks { margin-top: 6px; }
    #levelPreviewPopup .block-tag { display: inline-block; background: #e9ecef; border-radius: 3px; padding: 1px 6px; margin: 2px 2px 0 0; font-size: 11px; color: #444; }
</style>
</head>
<body>

<div class="container">
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <h1 style="margin:0;">🛡️ 特殊任務順序管理</h1>
        <div style="display:flex; gap: 10px;">
            <button type="button" class="btn btn-add-mission" onclick="openAddModal()">➕ 新增任務</button>
            <a href="blockly-admin.php" class="btn btn-edit" style="background:#6c757d;">⚙️ 管理關卡</a>
            <a href="../admin" class="btn" style="background:#5bc0de;">⬅️ 回系統管理</a>
        </div>
    </div>

    <?php if ($msg): ?>
        <div class="msg" style="margin-top:15px;"><?php echo $msg; ?></div>
    <?php endif; ?>

    <!-- ✨ 現有任務列表移至最上方 -->
    <h2 style="margin-top:20px;">📋 現有任務列表</h2>
    <table>
        <thead>
            <tr>
                <th width="50">ID</th>
                <th width="200">任務名稱</th>
                <th>描述</th>
                <th>關卡教學路徑 (自定義順序，滑鼠移到編號上可預覽)</th>
                <th width="180">操作</th>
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
                            if (is_array($lvls)) {
                                $parts = [];
                                foreach ($lvls as $lv) {
                                    $parts[] = "<span class='level-chip' style='display:inline-block; padding:2px 6px; margin:2px; cursor:default;' data-level-id='{$lv}'>{$lv}</span>";
                                }
                                echo implode(" ➔ ", $parts);
                            } else {
                                echo "無";
                            }
                        ?>
                    </td>
                    <td style="white-space: nowrap;">
                        <a href="index.php?mission_id=<?php echo $m['id']; ?>" target="_blank" class="btn" style="background:#28a745;">🔥 挑戰</a>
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

<!-- ✨ 新增／編輯任務浮動視窗 (編輯模式時自動顯示) -->
<div id="missionModal" class="modal-overlay" style="display: <?php echo $edit_data['id'] ? 'flex' : 'none'; ?>;">
    <div class="modal-content">
        <div class="modal-header">
            <h2><?php echo $edit_data['id'] ? "✏️ 編輯任務 (ID: {$edit_data['id']})" : "➕ 新增任務"; ?></h2>
            <button type="button" class="modal-close" onclick="closeMissionModal()" title="關閉">&times;</button>
        </div>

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
                <label>編排關卡教學順序 (左側點擊 ➕ 加入，右側可拖曳上下排序；滑鼠移到關卡上可預覽地圖):</label>
                <div class="mission-builder">
                    <div class="source-list">
                        <div class="list-title">所有關卡庫</div>
                        <?php foreach ($all_levels as $lvl): ?>
                            <div class="level-chip" style="cursor: default;" data-level-id="<?php echo $lvl['id']; ?>">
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
                                $t = "Level " . $lid;
                                foreach($all_levels as $al) if($al['id']==$lid) $t = $al['title'];
                                
                                echo "<div class='level-chip' data-level-id='{$lid}'>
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

            <div style="display:flex; gap:10px; align-items:center;">
                <button type="submit" class="btn btn-submit"><?php echo $edit_data['id'] ? "更新任務順序" : "建立任務"; ?></button>
                <button type="button" class="btn" style="background:#6c757d; padding:10px 20px;" onclick="closeMissionModal()">取消</button>
            </div>
        </form>
    </div>
</div>

<!-- 關卡預覽小視窗 -->
<div id="levelPreviewPopup"></div>

<script>
// ✨ 浮動視窗控制
const missionModal = document.getElementById('missionModal');
const isEditMode = <?php echo $edit_data['id'] ? 'true' : 'false'; ?>;

function openAddModal() {
    missionModal.style.display = 'flex';
}

function closeMissionModal() {
    if (isEditMode) {
        // 編輯模式下關閉時，清除網址的 ?edit=ID 參數
        window.location.href = 'admin_mission.php';
    } else {
        missionModal.style.display = 'none';
    }
}

// 點擊背景遮罩或按 ESC 關閉視窗
missionModal.addEventListener('click', function(e) {
    if (e.target === missionModal) closeMissionModal();
});
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && missionModal.style.display === 'flex') {
        closeMissionModal();
    }
});

// 初始化拖曳排序功能
const el = document.getElementById('selected_levels_container');
Sortable.create(el, {
    animation: 150,
    ghostClass: 'ghost',
    handle: '.level-chip',
    onEnd: function() {
        console.log('順序已調整');
    }
});

// 點擊左側關卡加入右側順序清單
function addLevel(id, title) {
    const container = document.getElementById('selected_levels_container');
    
    const div = document.createElement('div');
    div.className = 'level-chip';
    div.setAttribute('data-level-id', id);
    div.innerHTML = `
        <span>#${id} - ${title}</span>
        <input type="hidden" name="levels[]" value="${id}">
        <span class="remove-btn" onclick="this.parentElement.remove()" title="移除">×</span>
    `;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

// 關卡預覽功能
const levelPreviewPopup = document.getElementById('levelPreviewPopup');

function escapeHtmlPreview(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : str;
    return div.innerHTML;
}

function buildLevelPreviewHTML(id, data) {
    if (!data) {
        return `<div class="preview-title">#${id}</div><div style="color:#999;">⚠️ 找不到這關的資料</div>`;
    }

    const xMin = -7, xMax = 7, yMin = -5, yMax = 5;
    const safeSet = new Set((data.safe || []).map(s => s.x + ',' + s.y));
    const itemMap = {};
    (data.items || []).forEach(it => { itemMap[it.x + ',' + it.y] = it; });

    let gridHtml = '';
    for (let y = yMax; y >= yMin; y--) {
        for (let x = xMin; x <= xMax; x++) {
            const key = x + ',' + y;
            let cls = 'preview-tile';
            if (safeSet.has(key)) cls += ' safe';
            if (data.target && x === data.target.x && y === data.target.y) cls += ' target';

            let content = '';
            if (data.start && x === data.start.x && y === data.start.y) {
                cls += ' start';
                const dirArrow = ['⬆️','➡️','⬇️','⬅️'][data.start.dir] || '⬆️';
                content = dirArrow;
            } else if (itemMap[key]) {
                content = itemMap[key].type === 'red' ? '🔴' : '🔵';
            }
            gridHtml += `<div class="${cls}">${content}</div>`;
        }
    }

    const redCount = (data.items || []).filter(i => i.type === 'red').reduce((s, i) => s + (i.count || 1), 0);
    const blueCount = (data.items || []).filter(i => i.type === 'blue').reduce((s, i) => s + (i.count || 1), 0);
    let collectInfo = [];
    if (redCount > 0) collectInfo.push('🔴 x' + redCount);
    if (blueCount > 0) collectInfo.push('🔵 x' + blueCount);

    const blockTags = (data.blocks && data.blocks.length)
        ? data.blocks.map(b => `<span class="block-tag">${escapeHtmlPreview(b)}</span>`).join('')
        : '<span style="color:#999;">（未設定積木清單）</span>';

    return `
        <div class="preview-title">#${id} ${escapeHtmlPreview(data.title)}</div>
        <div class="preview-grid">${gridHtml}</div>
        <div class="preview-info">
            📝 ${data.description ? escapeHtmlPreview(data.description) : '（無描述）'}<br>
            🎯 終點：(${data.target.x}, ${data.target.y})${collectInfo.length ? ' 需採集：' + collectInfo.join(' ') : ''}<br>
            🧩 積木上限：${data.maxBlocks > 0 ? data.maxBlocks : '∞'}
        </div>
        <div class="preview-blocks">${blockTags}</div>
    `;
}

function positionLevelPreviewPopup(e) {
    const offset = 16;
    const rect = levelPreviewPopup.getBoundingClientRect();
    let left = e.clientX + offset;
    let top = e.clientY + offset;
    if (left + rect.width > window.innerWidth) left = e.clientX - rect.width - offset;
    if (top + rect.height > window.innerHeight) top = e.clientY - rect.height - offset;
    if (left < 0) left = 5;
    if (top < 0) top = 5;
    levelPreviewPopup.style.left = left + 'px';
    levelPreviewPopup.style.top = top + 'px';
}

document.addEventListener('mouseover', function (e) {
    const chip = e.target.closest('[data-level-id]');
    if (!chip) return;
    const id = chip.getAttribute('data-level-id');
    const data = (window.levelPreviewData || {})[id];
    levelPreviewPopup.innerHTML = buildLevelPreviewHTML(id, data);
    levelPreviewPopup.style.display = 'block';
    positionLevelPreviewPopup(e);
});

document.addEventListener('mousemove', function (e) {
    if (levelPreviewPopup.style.display === 'block') {
        positionLevelPreviewPopup(e);
    }
});

document.addEventListener('mouseout', function (e) {
    const chip = e.target.closest('[data-level-id]');
    if (!chip) return;
    if (chip.contains(e.relatedTarget)) return;
    levelPreviewPopup.style.display = 'none';
});
</script>

</body>
</html>