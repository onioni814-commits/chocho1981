<?php
require_once("db.php");

// 1. 初始化變數
$playerX = 0;
$playerY = 0;
$hasPlayerPos = false; // 標記是否有找到玩家座標

// 2. 取得登入玩家的座標 (用於主地圖定位)
if (isset($_SESSION['n_login'])) {
    $userId = (int)$_SESSION['n_login'];
    $res = $mysqli->query("SELECT x, y FROM mined_player_position WHERE user_id = $userId LIMIT 1");
    if ($res && $row = $res->fetch_assoc()) {
        $playerX = (int)$row['x'];
        $playerY = (int)$row['y'];
        $hasPlayerPos = true;
    }
}

// 3. [雙重邏輯] 取得所有額外地圖
// 3. [雙重邏輯修正版] 取得所有額外地圖
$maps = [];

$mapRes = $mysqli->query("
    SELECT 
        b.z, 
        COUNT(*) AS cnt, 
        
        -- 邏輯 A：透過 Z 對應到的「起源方塊 ID」找擁有者
        MAX(s_origin.stud_name) AS name_origin,
        
        -- 邏輯 B：直接看「誰在這個 Z 層蓋方塊」 (找出建設者)
        MAX(s_builder.stud_name) AS name_builder

    FROM mined_blocks b
    
    -- 【邏輯 A 的連接】 z -> origin.id -> user_id -> stud_name
    LEFT JOIN mined_blocks origin ON origin.id = b.z
    LEFT JOIN typegame_stud_base s_origin ON s_origin.nid = origin.user_id
    
    -- 【邏輯 B 的連接】 b.user_id (蓋這層的人) -> stud_name
    LEFT JOIN typegame_stud_base s_builder ON s_builder.nid = b.user_id
    
    WHERE b.z <> 0
    GROUP BY b.z
    HAVING cnt > 50
    ORDER BY cnt DESC
");

if ($mapRes) {
    // 【設定區】自定義世界名稱 (優先級最高)
    $customNames = [
        3853  => "城堡地道",
        3984  => "城堡1F",
        43    => "廢棄小屋1F",
		53    => "廢棄小屋B1",
		31    => "廢棄小屋B2",	
        1218  => "鍛造師工坊", 
    ];

    while ($row = $mapRes->fetch_assoc()) {
        $z = (int)$row['z'];
        $displayName = "";

        // 1. 優先檢查自定義名稱
        if (isset($customNames[$z])) {
            $displayName = $customNames[$z];
        } 
        // 2. 檢查邏輯 A (起源方塊擁有者)
        elseif (!empty($row['name_origin'])) {
            $displayName = $row['name_origin'] . "的小世界";
        }
        // 3. 檢查邏輯 B (該層的主要建設者)
        elseif (!empty($row['name_builder'])) {
            // 用不同的後綴來區分，或者也叫小世界都可以
            $displayName = $row['name_builder'] . "的失落世界"; 
        }
        // 4. 真的都找不到
        else {
            $displayName = "失落世界 " . $z;
        }

        $maps[] = [
            'z' => $z,
            'count' => (int)$row['cnt'],
            'name' => $displayName
        ];
    }
}


// 4. 取得挖掘排行榜 (用於玩家篩選)
$users = [];
$res = $mysqli->query("
    SELECT b.user_id, COUNT(*) AS cnt, s.stud_name
    FROM mined_blocks b
    LEFT JOIN typegame_stud_base s ON s.nid = b.user_id
    WHERE b.user_id IS NOT NULL AND b.user_id > 0
    GROUP BY b.user_id
    HAVING cnt > 100
    ORDER BY cnt DESC
");

if ($res) {
    while ($row = $res->fetch_assoc()) {
        if ($row['user_id'] != 213) {
            $users[] = [
                'user_id' => (int)$row['user_id'],
                'count' => (int)$row['cnt'],
                'stud_name' => $row['stud_name'] ?: '（未知玩家）'
            ];
        }
    }
}

// 5. [修改] API: 取得地圖資料 (支援 z 參數)
if (isset($_GET['action']) && $_GET['action'] === 'get_map_data') {
    header("Content-Type: application/json; charset=utf-8");

    // 接收 z 參數，預設為 0
    $targetZ = isset($_GET['z']) ? (int)$_GET['z'] : 0;

    // 使用 int 強制轉型確保安全
    $result = $mysqli->query("SELECT x, y, oro1, oro2, user_id FROM mined_blocks WHERE z={$targetZ}");

    if (!$result) {
        echo json_encode(["error" => "Database query failed: " . $mysqli->error]);
        exit;
    }

    $blocks = [];
    while ($row = $result->fetch_assoc()) {
        $blocks[] = [
            'gx' => (int)$row['x'],
            'gy' => (int)$row['y'],
            'oro1' => $row['oro1'],
            'oro2' => $row['oro2'],
            'user_id' => (int)$row['user_id']
        ];
    }

    echo json_encode($blocks);
    exit;
}
?>
<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>世界地圖檢視器</title>
<style>
body {
    background: #222;
    color: white;
    margin: 0;
    overflow: hidden;
    font-family: sans-serif;
}
#canvas {
    background: #333;
    display: block;
    margin: auto;
    cursor: grab;
}
#loading {
    position: absolute;
    top: 10px;
    left: 10px;
    background: #0008;
    padding: 8px 12px;
    border-radius: 8px;
    z-index: 20; /* 讓它蓋在 toolbar 上面 */
}
#hoverInfo {
    position: absolute;
    top: 10px;
    right: 10px;
    background: #0008;
    padding: 6px 10px;
    border-radius: 6px;
    z-index: 10;
    font-family: sans-serif;
}
#toolbar {
    position: absolute;
    top: 10px;
    left: 10px;
    z-index: 10;
    background: #0008;
    padding: 8px 12px;
    border-radius: 8px;
    display: flex;
    gap: 10px;
    align-items: center;
}
select {
    background: #444;
    color: white;
    border: 1px solid #666;
    padding: 4px;
    border-radius: 4px;
}
</style>
</head>
<body>

<div id="loading">載入中...</div>
<div id="hoverInfo">gx: -, gy: -</div>

<div id="toolbar">
    <div>
        <label>地圖：</label>
        <select id="mapSelect">
            <option value="0">主世界</option>
            <?php foreach ($maps as $m): ?>
                <option value="<?= $m['z'] ?>">
                    <?= htmlspecialchars($m['name']) ?> (<?= $m['count'] ?>格)
                </option>
            <?php endforeach; ?>
        </select>
    </div>

    <div>
        <label>玩家：</label>
        <select id="userSelect">
            <option value="">-- 顯示所有 --</option>
            <?php foreach ($users as $u): ?>
                <option value="<?= $u['user_id'] ?>">
                    <?= htmlspecialchars($u['stud_name']) ?> (<?= $u['count'] ?>)
                </option>
            <?php endforeach; ?>
        </select>
    </div>
</div>

<canvas id="canvas" width="1200" height="800"></canvas>

<script>
const tileSize = 48;
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const hoverInfo = document.getElementById("hoverInfo");

// 狀態變數
let blocks = [];
let images = {};
let offsetX = 0, offsetY = 0;
let scale = 1.0;
let isDragging = false;
let startX, startY;
let highlightUserId = null;

// PHP 傳來的玩家座標資料
const phpPlayerX = <?= $playerX ?>;
const phpPlayerY = <?= $playerY ?>;
const hasPlayerPos = <?= $hasPlayerPos ? 'true' : 'false' ?>;

// 調整 Canvas 大小
function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    draw();
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// [修改] 載入地圖函式 (支援切換 Z 軸)
function loadMap(zVal) {
    const loadingEl = document.getElementById("loading");
    loadingEl.style.display = "block";
    loadingEl.innerText = "載入地圖資料中...";

    // 重置資料
    blocks = [];
    images = {};

    fetch("?action=get_map_data&z=" + zVal)
        .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
        .then(data => {
            if (data.error) throw new Error(data.error);
            blocks = data;
            loadingEl.innerText = "載入圖片中...";
            
            if (blocks.length > 0) {
                // 定位邏輯：
                // 1. 如果是主世界 (z=0) 且玩家有登入，就定位到玩家位置
                // 2. 否則 (小世界或沒登入)，定位到該地圖的中心點
                if (zVal == 0 && hasPlayerPos) {
                    offsetX = -phpPlayerX * tileSize;
                    offsetY = -phpPlayerY * tileSize;
                } else {
                    // 自動計算地圖中心
                    let sumX = 0, sumY = 0;
                    for(let b of blocks) {
                        sumX += b.gx;
                        sumY += b.gy;
                    }
                    const avgX = sumX / blocks.length;
                    const avgY = sumY / blocks.length;
                    
                    offsetX = -avgX * tileSize;
                    offsetY = -avgY * tileSize;
                }
            } else {
                offsetX = 0;
                offsetY = 0;
            }

            preloadImages().then(() => {
                loadingEl.style.display = "none";
                draw();
            });
        })
        .catch(err => {
            loadingEl.innerText = "載入錯誤：" + err;
            console.error("Fetch Error:", err);
        });
}

// 預載入圖片
async function preloadImages() {
    const urls = new Set();
    for (let b of blocks) {
        try { if (b.oro1) urls.add(JSON.parse(b.oro1).img); } catch(e){}
        try { if (b.oro2) urls.add(JSON.parse(b.oro2).img); } catch(e){}
    }
    const promises = [...urls].map(url => new Promise(res => {
        const img = new Image();
        img.src = url;
        img.onload = () => { images[url] = img; res(); };
        img.onerror = () => { console.warn(`Failed: ${url}`); res(); };
    }));
    return Promise.all(promises);
}

// 繪圖
function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); 
    ctx.clearRect(0, 0, canvas.width, canvas.height); 
    ctx.setTransform(scale, 0, 0, scale, canvas.width/2 + offsetX, canvas.height/2 + offsetY);
    for (let b of blocks) drawBlock(b);
}

function drawBlock(b) {
    const gx = b.gx * tileSize;
    const gy = b.gy * tileSize;
    
    const halfWidth = canvas.width / (2 * scale);
    const halfHeight = canvas.height / (2 * scale);
    const viewCenterX = -(offsetX / scale);
    const viewCenterY = -(offsetY / scale);

    // 視窗剔除
    if (gx + tileSize < viewCenterX - halfWidth || gx > viewCenterX + halfWidth ||
        gy + tileSize < viewCenterY - halfHeight || gy > viewCenterY + halfHeight) return;

    if (b.oro1) drawLayer(b.oro1, gx, gy);
    if (b.oro2) drawLayer(b.oro2, gx, gy);
    
    if (highlightUserId && b.user_id === highlightUserId) {
        ctx.fillStyle = "rgba(139, 69, 19, 0.5)"; 
        ctx.fillRect(gx, gy, tileSize, tileSize);
    }
}

function drawLayer(oro, gx, gy) {
    try {
        const o = JSON.parse(oro);
        const img = images[o.img];
        if (!img) return;
        ctx.drawImage(img, o.tileX*tileSize, o.tileY*tileSize, tileSize, tileSize, gx, gy, tileSize, tileSize);
    } catch(e){}
}

// --------------------------------------------------------
// 滑鼠/觸控拖曳
// --------------------------------------------------------
function handleStart(e) {
    let clientX, clientY;
    if (e.type.startsWith('touch')) {
        e.preventDefault();
        if (e.touches.length > 1) return;
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
    } else {
        if (e.button !== 0) return;
        clientX = e.clientX;
        clientY = e.clientY;
        document.addEventListener("mousemove", handleMove);
        document.addEventListener("mouseup", handleEnd);
    }
    isDragging = true;
    startX = clientX - offsetX;
    startY = clientY - offsetY;
    canvas.style.cursor = "grabbing";
}

function handleMove(e) {
    if (!isDragging) return;
    let clientX, clientY;
    if (e.type.startsWith('touch')) {
        e.preventDefault();
        if (e.touches.length === 0) return;
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
    } else {
        clientX = e.clientX;
        clientY = e.clientY;
    }
    offsetX = clientX - startX;
    offsetY = clientY - startY;
    draw();
}

function handleEnd(e) {
    if (isDragging) { isDragging = false; canvas.style.cursor = "grab"; }
    if (e.type === 'mouseup') {
        document.removeEventListener("mousemove", handleMove);
        document.removeEventListener("mouseup", handleEnd);
    }
}

canvas.addEventListener("mousedown", handleStart);
canvas.addEventListener("touchstart", handleStart, { passive:false }); 
canvas.addEventListener("touchmove", handleMove, { passive:false });
canvas.addEventListener("touchend", handleEnd);
canvas.addEventListener("touchcancel", handleEnd);

// 滾輪縮放
canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const worldXBefore = (mouseX - canvas.width/2 - offsetX)/scale;
    const worldYBefore = (mouseY - canvas.height/2 - offsetY)/scale;
    scale = Math.min(Math.max(scale * zoomFactor, 0.1), 5.0);
    offsetX = mouseX - canvas.width/2 - worldXBefore*scale;
    offsetY = mouseY - canvas.height/2 - worldYBefore*scale;
    draw();
}, { passive:false });

// --------------------------------------------------------
// 顯示滑鼠所在格座標
// --------------------------------------------------------
canvas.addEventListener("mousemove", e => {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const worldX = (mouseX - canvas.width/2 - offsetX)/scale;
    const worldY = (mouseY - canvas.height/2 - offsetY)/scale;
    const gx = Math.floor(worldX / tileSize);
    const gy = Math.floor(worldY / tileSize);
    hoverInfo.innerText = `x: ${gx}, y: ${gy}`;
});

// [新增] 監聽地圖切換
document.getElementById("mapSelect").addEventListener("change", e => {
    const z = e.target.value;
    loadMap(z);
});

// 監聽玩家高亮切換
document.getElementById("userSelect").addEventListener("change", e => {
    const val = e.target.value;
    highlightUserId = val ? parseInt(val) : null;
    draw();
});

// [修改] 初始執行：載入預設地圖 (z=0)
loadMap(0);
</script>
</body>
</html>