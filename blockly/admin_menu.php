<?php
session_start();
require_once("../db.php");

// 1. 強制設定連線編碼為 utf8mb4 (避免中文截斷/亂碼)
$conn->set_charset("utf8mb4");

// 2. 安全檢查 (管理員)
$user_id = $_SESSION['n_login'] ?? 0;
if ($user_id != 213) {
    exit("❌ 您沒有權限存取此頁面 <a href='index.php'>回首頁</a>");
}

// ---------- 積木代碼 -> 中文名稱對照表 (與 blockly-admin.php 一致) ----------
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

// ---------- 讀取所有關卡 + 組裝預覽資料 ----------
$levels = [];

$res = $conn->query("SELECT * FROM blockly_levels ORDER BY sort_order ASC, id ASC");
while ($row = $res->fetch_assoc()) {
    $lid = (int)$row['id'];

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

    // 這關工具箱裡開放的積木（比對 toolbox_xml 字串）
    $usedBlocks = [];
    $toolboxXml = $row['toolbox_xml'] ?? '';
    foreach ($blocksListAdmin as $btype => $bname) {
        if (strpos($toolboxXml, 'type="' . $btype . '"') !== false) {
            $usedBlocks[] = $bname;
        }
    }

    $levels[] = [
        'id'          => $lid,
        'title'       => $row['title'],
        'description' => $row['description'],
        'sort_order'  => (int)$row['sort_order'],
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
?>
<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>關卡總覽管理</title>
<style>
body {
    font-family: "Microsoft JhengHei", sans-serif;
    background: #f4f4f4;
    margin: 0;
    padding: 20px;
    color: #333;
}

.header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20px;
    border-bottom: 2px solid #007bff;
    padding-bottom: 10px;
    flex-wrap: wrap;
    gap: 10px;
}
.header h1 { margin: 0; color: #007bff; font-size: 24px; }

.btn {
    text-decoration: none;
    padding: 8px 15px;
    border-radius: 5px;
    background: #6c757d;
    color: white;
    font-size: 14px;
    border: none;
    cursor: pointer;
    display: inline-block;
    margin-left: 5px;
}
.btn:hover { background: #5a6268; }
.btn-primary { background: #007bff; }
.btn-primary:hover { background: #0062cc; }
.btn-create { background: #28a745; }
.btn-create:hover { background: #218838; }

.nav-group { display: flex; flex-wrap: wrap; gap: 5px; }

/* ---------- 卡片容器：一排五格，每格最低 200px ---------- */
.level-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 16px;
}

/* 強制桌面大螢幕盡量維持一排 5 格 */
@media (min-width: 1100px) {
    .level-grid {
        grid-template-columns: repeat(5, minmax(200px, 1fr));
    }
}

.level-card {
    display: block;
    background: #fff;
    border: 1px solid #ddd;
    border-radius: 8px;
    padding: 10px;
    text-decoration: none;
    color: #333;
    box-shadow: 0 2px 4px rgba(0,0,0,0.08);
    transition: transform 0.15s, box-shadow 0.15s;
    min-width: 200px;
    box-sizing: border-box;
}
.level-card:hover {
    transform: translateY(-3px);
    box-shadow: 0 6px 14px rgba(0,0,0,0.2);
    border-color: #007bff;
}

.level-card .card-title {
    font-weight: bold;
    color: #007bff;
    font-size: 14px;
    margin-bottom: 6px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.level-card .card-title .sort-tag {
    display: inline-block;
    background: #eee;
    color: #666;
    font-size: 11px;
    font-weight: normal;
    border-radius: 3px;
    padding: 0 5px;
    margin-right: 4px;
}

/* 迷你地圖 15x11 */
.mini-grid {
    display: grid;
    grid-template-columns: repeat(15, 1fr);
    grid-template-rows: repeat(11, 1fr);
    gap: 1px;
    background: #333;
    padding: 2px;
    border-radius: 4px;
    aspect-ratio: 15 / 11;
    margin-bottom: 8px;
}
.mini-tile {
    background: #777;
    font-size: 8px;
    line-height: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
}
.mini-tile.safe   { background: #90ee90; }
.mini-tile.target { background: #ff6b6b; }
.mini-tile.start  { box-shadow: inset 0 0 0 1.5px #ffeb3b; }

.card-info {
    font-size: 12px;
    line-height: 1.6;
    color: #444;
    margin-bottom: 6px;
}
.card-info .desc {
    color: #777;
    font-size: 11px;
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-bottom: 4px;
}

.card-blocks { display: flex; flex-wrap: wrap; gap: 3px; }
.block-tag {
    background: #eef3f8;
    border: 1px solid #dce6f0;
    border-radius: 3px;
    padding: 1px 5px;
    font-size: 10px;
    color: #456;
}

.empty-hint {
    text-align: center;
    padding: 60px;
    color: #888;
}
</style>
</head>
<body>

<div class="header">
    <h1>🗺️ 關卡總覽管理</h1>
    <div class="nav-group">
        <form method="post" action="blockly-admin.php" style="display:inline; margin:0;">
            <button type="submit" name="create_level" class="btn btn-create">➕ 新增關卡</button>
        </form>
        <a href="blockly-admin.php" class="btn btn-primary">⚙️ 管理關卡</a>
        <a href="admin_mission.php" class="btn">⚙️ 管理任務</a>
        <a href="blockly_mission_list.php" class="btn">⚙️ 任務列表</a>
        <a href="admin_progress.php" class="btn">📊 進度監控</a>
        <a href="index.php" class="btn" style="background:#5bc0de">⬅️ 回遊戲首頁</a>
    </div>
</div>

<?php if (empty($levels)): ?>
    <div class="empty-hint">
        <h3>目前尚無任何關卡。</h3>
        <p>點擊右上角「➕ 新增關卡」開始建立第一關！</p>
    </div>
<?php else: ?>
<div class="level-grid">
<?php foreach ($levels as $lv):
    $xMin = -7; $xMax = 7; $yMin = -5; $yMax = 5;
    $safeSet = [];
    foreach ($lv['safe'] as $s) { $safeSet[$s['x'] . ',' . $s['y']] = true; }
    $itemMap = [];
    foreach ($lv['items'] as $it) { $itemMap[$it['x'] . ',' . $it['y']] = $it; }

    $redCount = 0; $blueCount = 0;
    foreach ($lv['items'] as $it) {
        $cnt = isset($it['count']) ? (int)$it['count'] : 1;
        if ($it['type'] === 'red') $redCount += $cnt;
        else if ($it['type'] === 'blue') $blueCount += $cnt;
    }
    $dirArrows = ['⬆️','➡️','⬇️','⬅️'];
?>
    <a class="level-card" href="blockly-admin.php?id=<?= $lv['id'] ?>" title="點擊編輯此關卡">
        <div class="card-title">
            <span class="sort-tag">排序:<?= $lv['sort_order'] ?></span>#<?= $lv['id'] ?> - <?= htmlspecialchars($lv['title']) ?>
        </div>

        <div class="mini-grid">
            <?php for ($y = $yMax; $y >= $yMin; $y--): ?>
                <?php for ($x = $xMin; $x <= $xMax; $x++):
                    $key = "$x,$y";
                    $cls = "mini-tile";
                    if (isset($safeSet[$key])) $cls .= " safe";
                    if ($x === $lv['target']['x'] && $y === $lv['target']['y']) $cls .= " target";

                    $content = "";
                    if ($x === $lv['start']['x'] && $y === $lv['start']['y']) {
                        $cls .= " start";
                        $content = $dirArrows[$lv['start']['dir']] ?? '⬆️';
                    } elseif (isset($itemMap[$key])) {
                        $content = $itemMap[$key]['type'] === 'red' ? '🔴' : '🔵';
                    }
                ?>
                <div class="<?= $cls ?>"><?= $content ?></div>
                <?php endfor; ?>
            <?php endfor; ?>
        </div>

        <div class="card-info">
            <?php if (!empty($lv['description'])): ?>
                <span class="desc">📝 <?= htmlspecialchars($lv['description']) ?></span>
            <?php endif; ?>
            🎯 終點：(<?= $lv['target']['x'] ?>, <?= $lv['target']['y'] ?>)<br>
            <?php if ($redCount > 0 || $blueCount > 0): ?>
                💎 需採集：
                <?php if ($redCount > 0): ?>🔴x<?= $redCount ?> <?php endif; ?>
                <?php if ($blueCount > 0): ?>🔵x<?= $blueCount ?><?php endif; ?>
                <br>
            <?php endif; ?>
            🧩 積木上限：<?= $lv['maxBlocks'] > 0 ? $lv['maxBlocks'] : '∞' ?>
        </div>

        <div class="card-blocks">
            <?php if (!empty($lv['blocks'])): ?>
                <?php foreach ($lv['blocks'] as $b): ?>
                    <span class="block-tag"><?= htmlspecialchars($b) ?></span>
                <?php endforeach; ?>
            <?php else: ?>
                <span style="color:#aaa; font-size:11px;">（未設定積木）</span>
            <?php endif; ?>
        </div>
    </a>
<?php endforeach; ?>
</div>
<?php endif; ?>

</body>
</html>