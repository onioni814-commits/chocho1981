<?php
require_once("db.php");

// 1. 初始化變數
$playerX = 0;
$playerY = 0;
$playerZ = 0;
$hasPlayerPos = false; // 標記是否有找到玩家座標

// 2. 取得登入玩家的座標（含 z，才能正確判斷玩家目前所在的是主世界還是哪個小世界）
if (isset($_SESSION['n_login'])) {
    $userId = (int)$_SESSION['n_login'];
    $stmt = $mysqli->prepare("SELECT x, y, z FROM mined_player_position WHERE user_id = ? LIMIT 1");
    $stmt->bind_param("i", $userId);
    $stmt->execute();
    $res = $stmt->get_result();
    if ($row = $res->fetch_assoc()) {
        $playerX = (int)$row['x'];
        $playerY = (int)$row['y'];
        $playerZ = (int)($row['z'] ?? 0);
        $hasPlayerPos = true;
    }
    $stmt->close();
}

// 3. [雙重邏輯] 取得所有額外地圖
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
    HAVING cnt > 100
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

// 5. API: 取得地圖資料 (支援 z 參數，改用 prepared statement)
if (isset($_GET['action']) && $_GET['action'] === 'get_map_data') {
    header("Content-Type: application/json; charset=utf-8");

    // 接收 z 參數，預設為 0
    $targetZ = isset($_GET['z']) ? (int)$_GET['z'] : 0;

	$stmt = $mysqli->prepare("SELECT x, y, oro1, oro2, user_id, put_item, portal FROM mined_blocks WHERE z = ?");
	$stmt->bind_param("i", $targetZ);

	if (!$stmt->execute()) {
		echo json_encode(["error" => "Database query failed: " . $mysqli->error]);
		exit;
	}

	$result = $stmt->get_result();

	$blocks = [];
	while ($row = $result->fetch_assoc()) {
		$block = [
			'gx' => (int)$row['x'],
			'gy' => (int)$row['y'],
			'oro1' => $row['oro1'],
			'oro2' => $row['oro2'],
			'user_id' => (int)$row['user_id']
		];

		// 檢查該格是否放有次元之門 (item_id = 35)
		$hasPortalItem = false;
		if (!empty($row['put_item'])) {
			$putItem = json_decode($row['put_item'], true);
			if (is_array($putItem) && !empty($putItem['35'])) {
				$hasPortalItem = true;
			}
		}

		if ($hasPortalItem && !empty($row['portal'])) {
			$portalData = json_decode($row['portal'], true);
			if (is_array($portalData) && isset($portalData['x'], $portalData['y'], $portalData['z'])) {
				$block['portal'] = [
					'x'    => (int)$portalData['x'],
					'y'    => (int)$portalData['y'],
					'z'    => (int)$portalData['z'],
					'name' => $portalData['name'] ?? null
				];
			}
		}

		$blocks[] = $block;
	}
	$stmt->close();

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
#backToMeBtn {
    background: #444;
    color: white;
    border: 1px solid #666;
    padding: 4px 8px;
    border-radius: 4px;
    cursor: pointer;
}
#backToMeBtn:hover {
    background: #555;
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

    <?php if ($hasPlayerPos): ?>
    <button id="backToMeBtn">📍 回到我的位置</button>
    <?php endif; ?>
	<div>
		<label style="cursor:pointer;">
			<input type="checkbox" id="autoFollowCheckbox" checked>
			自動跟隨（跨世界）
		</label>
	</div>	
</div>

<canvas id="canvas" width="1200" height="800"></canvas>

<script src="../game/socket.io/socket.io.js"></script>
<script src="func_autotile.js"></script>
<script>
const authToken = <?= json_encode($_SESSION['token'] ?? null) ?>;

const tileSize = 48;
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const hoverInfo = document.getElementById("hoverInfo");

// 狀態變數
let blocks = [];
let builtTiles = new Map(); // autotile 鄰居判定用（func_autotile.js 讀這個全域）
let builtTilesSource = null;
let images = {};
let offsetX = 0, offsetY = 0;
let scale = 1.0;
let isDragging = false;
let startX, startY;
let highlightUserId = null;
let portals = [];   // 目前地圖上所有次元之門 {gx, gy, target:{x,y,z}, name}
let currentZ = 0;   // 取代原本「直接讀 mapSelect.value」的寫法
const mapCache = {}; // 依 z 軸快取地圖資料：{ [z]: { blocks, portals } }

// PHP 傳來的玩家座標資料（含 z，才能正確判斷玩家目前身處哪個世界）
// 這裡只是「頁面載入當下」資料庫裡的座標，之後會被 Socket.IO 即時座標覆蓋更新
let phpPlayerX = <?= $playerX ?>;
let phpPlayerY = <?= $playerY ?>;
let phpPlayerZ = <?= $playerZ ?>;
let hasPlayerPos = <?= $hasPlayerPos ? 'true' : 'false' ?>;

// 調整 Canvas 大小
function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    draw();
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// 統一處理畫面置中（已補上 * scale）
function centerView(zVal, centerOverride) {
    if (centerOverride) {
        offsetX = -(centerOverride.x + 0.5) * tileSize * scale;
        offsetY = -(centerOverride.y + 0.5) * tileSize * scale;
    } else if (blocks.length > 0) {
        if (hasPlayerPos && zVal === phpPlayerZ) {
            offsetX = -(phpPlayerX + 0.5) * tileSize * scale;
            offsetY = -(phpPlayerY + 0.5) * tileSize * scale;
        } else {
            let sumX = 0, sumY = 0;
            for (let b of blocks) { sumX += b.gx; sumY += b.gy; }
            offsetX = -(sumX / blocks.length + 0.5) * tileSize * scale;
            offsetY = -(sumY / blocks.length + 0.5) * tileSize * scale;
        }
    } else {
        offsetX = 0;
        offsetY = 0;
    }
}

// 載入地圖函式 (支援記憶體快取)
function loadMap(zVal, centerOverride = null) {
    currentZ = Number(zVal);
    const loadingEl = document.getElementById("loading");

    // ✅ 如果這張地圖已經讀取過，直接從快取拿，秒切！
    if (mapCache[currentZ]) {
        blocks = mapCache[currentZ].blocks;
        portals = mapCache[currentZ].portals;
        centerView(currentZ, centerOverride);
        loadingEl.style.display = "none";
        draw();
        return;
    }

    loadingEl.style.display = "block";
    loadingEl.innerText = "載入地圖資料中...";

    blocks = [];
    portals = [];
    // ❌ 移除原本的 images = {}; 讓圖片快取跨地圖共用

    fetch("?action=get_map_data&z=" + currentZ)
        .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
        .then(data => {
            if (data.error) throw new Error(data.error);
            blocks = data;

            for (let b of blocks) {
                if (b.portal) {
                    portals.push({
                        gx: b.gx,
                        gy: b.gy,
                        target: { x: b.portal.x, y: b.portal.y, z: b.portal.z },
                        name: b.portal.name || null
                    });
                }
            }

            // ✅ 存入快取，下次切換回來就不用再打 API
            mapCache[currentZ] = { blocks, portals };

            loadingEl.innerText = "載入圖片中...";
            centerView(currentZ, centerOverride);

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

// 預載入圖片（只載入還沒下載過的圖）
async function preloadImages() {
    const urls = new Set();
    for (let b of blocks) {
        try { if (b.oro1) urls.add(JSON.parse(b.oro1).img); } catch(e){}
        try { if (b.oro2) urls.add(JSON.parse(b.oro2).img); } catch(e){}
    }

    // 過濾掉已經在 images 快取裡的網址
    const missingUrls = [...urls].filter(url => !images[url]);
    if (missingUrls.length === 0) return;

    const promises = missingUrls.map(url => new Promise(res => {
        const img = new Image();
        img.src = url;
        img.onload = () => { images[url] = img; res(); };
        img.onerror = () => { console.warn(`Failed: ${url}`); res(); };
    }));
    return Promise.all(promises);
}
// 把 blocks 的 oro1/oro2 整理成 builtTiles，讓 autotile 能查鄰居拼接
function rebuildBuiltTiles() {
    builtTiles = new Map();
    for (let b of blocks) {
        const cell = {};
        try { if (b.oro1) cell.level1 = JSON.parse(b.oro1); } catch(e){}
        try { if (b.oro2) cell.level2 = JSON.parse(b.oro2); } catch(e){}
        if (cell.level1 || cell.level2) builtTiles.set(b.gx + "," + b.gy + "," + currentZ, cell);
    }
    builtTilesSource = blocks;
}

// 繪圖
function draw() {
    if (builtTilesSource !== blocks) rebuildBuiltTiles();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, canvas.width/2 + offsetX, canvas.height/2 + offsetY);
    for (let b of blocks) drawBlock(b);
    for (let p of portals) drawPortalMarker(p);   // ← 新增
    drawPlayerMarker();
}

function drawPortalMarker(p) {
    const gx = p.gx * tileSize;
    const gy = p.gy * tileSize;

    const halfWidth = canvas.width / (2 * scale);
    const halfHeight = canvas.height / (2 * scale);
    const viewCenterX = -(offsetX / scale);
    const viewCenterY = -(offsetY / scale);

    if (gx + tileSize < viewCenterX - halfWidth || gx > viewCenterX + halfWidth ||
        gy + tileSize < viewCenterY - halfHeight || gy > viewCenterY + halfHeight) return;

    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "rgba(160, 32, 240, 0.65)";
    ctx.beginPath();
    ctx.arc(gx + tileSize/2, gy + tileSize/2, tileSize*0.42, 0, Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "white";
    ctx.font = `${Math.max(10, tileSize*0.4)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🌀", gx + tileSize/2, gy + tileSize/2);
    ctx.restore();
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

    if (b.oro1) drawLayer(b.oro1, gx, gy, b, "level1");
    if (b.oro2) drawLayer(b.oro2, gx, gy, b, "level2");
    
    if (highlightUserId && b.user_id === highlightUserId) {
        ctx.fillStyle = "rgba(139, 69, 19, 0.5)"; 
        ctx.fillRect(gx, gy, tileSize, tileSize);
    }
}

function drawLayer(oro, gx, gy, b, level) {
    try {
        const o = JSON.parse(oro);
        const img = images[o.img];
        if (!img) return;
        // autotile（tileY=-1）：依鄰居即時拼接，不能照一般格子切圖
        if (window.Autotile && Autotile.isAutotile(o)) {
            Autotile.drawCell(ctx, img, o, b.gx, b.gy, currentZ, level, gx, gy);
            return;
        }
        ctx.drawImage(img, o.tileX*tileSize, o.tileY*tileSize, tileSize, tileSize, gx, gy, tileSize, tileSize);
    } catch(e){}
}

// 標示玩家本人目前所在位置（只在玩家目前身處的那張地圖上畫出來）
function drawPlayerMarker() {
    if (!hasPlayerPos) return;
	if (currentZ !== phpPlayerZ) return;


    const screenX = phpPlayerX * tileSize;
    const screenY = phpPlayerY * tileSize;

    ctx.save();

    // 外圈淡淡的光暈，方便在格子堆裡一眼看到
    ctx.beginPath();
    ctx.arc(screenX + tileSize / 2, screenY + tileSize / 2, tileSize * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 0, 0, 0.25)";
    ctx.fill();

    // 實心紅點代表玩家
    ctx.beginPath();
    ctx.arc(screenX + tileSize / 2, screenY + tileSize / 2, tileSize * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = "red";
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
}

// --------------------------------------------------------
// 滑鼠/觸控拖曳
// --------------------------------------------------------
let dragStartRawX = 0, dragStartRawY = 0, dragMoved = false;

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
    dragStartRawX = clientX;
    dragStartRawY = clientY;
    dragMoved = false;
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

    if (Math.abs(clientX - dragStartRawX) > 5 || Math.abs(clientY - dragStartRawY) > 5) {
        dragMoved = true;
    }

    offsetX = clientX - startX;
    offsetY = clientY - startY;
    draw();
}

function handleEnd(e) {
    let endClientX, endClientY;
    if (e.type === 'touchend' || e.type === 'touchcancel') {
        if (e.changedTouches && e.changedTouches.length > 0) {
            endClientX = e.changedTouches[0].clientX;
            endClientY = e.changedTouches[0].clientY;
        }
    } else {
        endClientX = e.clientX;
        endClientY = e.clientY;
    }

    if (isDragging) {
        isDragging = false;
        canvas.style.cursor = "grab";
        if (!dragMoved && endClientX !== undefined) {
            handleCanvasClick(endClientX, endClientY);
        }
    }

    if (e.type === 'mouseup') {
        document.removeEventListener("mousemove", handleMove);
        document.removeEventListener("mouseup", handleEnd);
    }
}

function handleCanvasClick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const mouseX = clientX - rect.left;
    const mouseY = clientY - rect.top;
    const worldX = (mouseX - canvas.width/2 - offsetX) / scale;
    const worldY = (mouseY - canvas.height/2 - offsetY) / scale;
    const gx = Math.floor(worldX / tileSize);
    const gy = Math.floor(worldY / tileSize);

    const portal = portals.find(p => p.gx === gx && p.gy === gy);
    if (portal) jumpToPortal(portal);
}

function jumpToPortal(portal) {
    const targetZ = portal.target.z;
    const mapSelect = document.getElementById("mapSelect");

    let exists = false;
    for (let opt of mapSelect.options) {
        if (Number(opt.value) === targetZ) { exists = true; break; }
    }
    if (!exists) {
        const opt = document.createElement("option");
        opt.value = targetZ;
        opt.textContent = portal.name
            ? portal.name
            : (targetZ === 0 ? "主世界" : `次元之門目的地 (z=${targetZ})`);
        mapSelect.appendChild(opt);
    }
    mapSelect.value = targetZ;

    loadMap(targetZ, { x: portal.target.x, y: portal.target.y });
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
    const worldX = (mouseX - canvas.width/2 - offsetX) / scale;
    const worldY = (mouseY - canvas.height/2 - offsetY) / scale;
    const gx = Math.floor(worldX / tileSize);
    const gy = Math.floor(worldY / tileSize);

    const portal = portals.find(p => p.gx === gx && p.gy === gy);
    if (portal && !isDragging) {
        const destName = portal.name || (portal.target.z === 0 ? "主世界" : `z=${portal.target.z}`);
        hoverInfo.innerText = `x: ${gx}, y: ${gy}　🌀 次元之門 → ${destName}`;
        canvas.style.cursor = "pointer";
    } else {
        hoverInfo.innerText = `x: ${gx}, y: ${gy}`;
        if (!isDragging) canvas.style.cursor = "grab";
    }
});

// 監聽地圖切換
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

// 「回到我的位置」按鈕：切到玩家目前所在的那張地圖並置中
const backToMeBtn = document.getElementById("backToMeBtn");
if (backToMeBtn) {
    backToMeBtn.addEventListener("click", () => {
        if (!hasPlayerPos) return;
        const mapSelect = document.getElementById("mapSelect");
        if (mapSelect.value != phpPlayerZ) {
            mapSelect.value = phpPlayerZ;
            loadMap(phpPlayerZ);
        } else {
            // 已經在同一張地圖上，直接置中就好，不用重新打 API
			offsetX = -(phpPlayerX + 0.5) * tileSize * scale;
			offsetY = -(phpPlayerY + 0.5) * tileSize * scale;
            draw();
        }
    });
}

// --------------------------------------------------------
// 🔴 即時追蹤玩家座標 (不經過資料庫，直接問遊戲伺服器要目前記憶體裡的座標)
// 使用獨立的 viewer_auth / viewer_get_position 事件，
// 不會跟正在遊玩中的那個遊戲連線互踢。
// --------------------------------------------------------
function initLiveTracking() {
    if (typeof io === "undefined") {
        console.warn("Socket.IO 尚未載入，無法即時追蹤位置");
        return;
    }
    if (!authToken) {
        console.warn("沒有登入 token，無法即時追蹤位置");
        return;
    }

    const liveSocket = io("https://chiucho.com/game");

    liveSocket.on("connect", () => {
        liveSocket.emit("viewer_auth", { token: authToken });
    });

    liveSocket.on("viewer_auth_success", () => {
        // 連線成功後立刻查一次，之後每 1.5 秒查一次
        liveSocket.emit("viewer_get_position");
        setInterval(() => {
            liveSocket.emit("viewer_get_position");
        }, 1500);
    });

    liveSocket.on("viewer_auth_failed", () => {
        console.warn("地圖檢視器：驗證失敗，無法即時追蹤位置");
    });

	liveSocket.on("viewer_position", (data) => {
		if (!data || !data.success) return; // 可能玩家剛好離線，忽略即可

		const zChanged = (data.z !== phpPlayerZ);
		const changed = (data.x !== phpPlayerX || data.y !== phpPlayerY || zChanged);

		phpPlayerX = data.x;
		phpPlayerY = data.y;
		phpPlayerZ = data.z;
		hasPlayerPos = true;

		const autoFollowCb = document.getElementById("autoFollowCheckbox");
		const autoFollow = autoFollowCb ? autoFollowCb.checked : true;

		if (zChanged && autoFollow) {
			followPlayerToZ(data.z, data.x, data.y);
			return; // loadMap() 內部會自己呼叫 draw()
		}

		// 只有真的變了才重畫，避免無意義的重繪
		if (changed) draw();
	});

	// 跟隨玩家切換到新的世界（z），若下拉選單裡沒有這個世界就先加一個選項
	function followPlayerToZ(z, px, py) {
		const mapSelect = document.getElementById("mapSelect");

		let exists = false;
		for (let opt of mapSelect.options) {
			if (Number(opt.value) === z) { exists = true; break; }
		}
		if (!exists) {
			const opt = document.createElement("option");
			opt.value = z;
			opt.textContent = (z === 0 ? "主世界" : `小世界 (z=${z})`);
			mapSelect.appendChild(opt);
		}

		mapSelect.value = z;
		loadMap(z, { x: px, y: py });
	}
}

// 初始執行：載入預設地圖 (z=0)
loadMap(0);
initLiveTracking();
</script>
</body>
</html>