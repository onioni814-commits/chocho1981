// 土地處理邏輯
const MODE = {
  BUY: "buy",
  SELL: "sell",
  BUILD_L1: "build_l1",
  BUILD_L2: "build_l2",
  BUILD_AUTO: "build_auto", // 測試型地形（autotile，存第二層）
  RECLAIM: "reclaim",
  PLACE: "place",
  CAST_MAGIC: "cast_magic"  // 🆕 新增
};

let currentMode = null;
let actionInFlight = false;
const isPlacementMode = () => currentMode !== null;
let modePayload = null; 

let lastTileSelection = {
  level1: "img/road/A01.png",
  level2: "img/build/B01.png"
};


const TILESETS_LEVEL1 = [
  { name: "1", src: "img/road/A01.png" },
  { name: "2", src: "img/road/A02.png" },
  { name: "3", src: "img/road/A03.png" },
  { name: "4", src: "img/road/A04.png" },
  { name: "5", src: "img/road/A05.png" },
  { name: "6", src: "img/road/A06.png" },
  { name: "7", src: "img/road/A07.png" }
];

const TILESETS_LEVEL2 = [
  { name: "1", src: "img/build/B01.png" },
  { name: "2", src: "img/build/B02.png" },
  { name: "3", src: "img/build/B03.png" },
  { name: "4", src: "img/build/B04.png" },
  { name: "5", src: "img/build/B05.png" },
  { name: "6", src: "img/build/B06.png" }
];

// 裡世界（z > 0）
const TILESETS_LEVEL1_UNDER = [
  { name: "1", src: "img/road/IA01.png" },
  { name: "2", src: "img/road/IA02.png" },
  { name: "3", src: "img/road/IA03.png" },
  { name: "4", src: "img/road/IA04.png" },
  { name: "5", src: "img/road/IA05.png" },
  { name: "6", src: "img/road/IA06.png" }
];
const TILESETS_LEVEL2_UNDER = [
  { name: "1", src: "img/build/IB01.png" },
  { name: "2", src: "img/build/IB02.png" },
  { name: "3", src: "img/build/IB03.png" },
  { name: "4", src: "img/build/IB04.png" },
  { name: "5", src: "img/build/IB05.png" },
  { name: "6", src: "img/build/IB06.png" },
  { name: "7", src: "img/build/IB07.png" },
];

function startMode(mode, payload = null) {
  if (currentMode === mode) {
    // 若只是換 payload（例如換道具/換筆刷），直接覆蓋
    modePayload = payload ?? modePayload;
    return;
  }
  cancelMode(false);
  currentMode = mode;
  modePayload = payload;

  let msg = "";
  if (mode === MODE.BUY)        msg = "🟩 買地模式：在地圖上花50金幣點選購買土地（ESC/右鍵取消）。";
  else if (mode === MODE.SELL)  msg = "🟥 賣地模式：在地圖上點選賣出土地（ESC/右鍵取消）。";
  else if (mode === MODE.BUILD_L1) msg = "🟦 一階建造模式：在地圖上連點建造（ESC/右鍵取消）。";
  else if (mode === MODE.BUILD_L2) msg = "🟪 二階建造模式：在地圖上連點建造（ESC/右鍵取消）。";
  else if (mode === MODE.RECLAIM)  msg = "🟧 收回模式：在地圖上點選要收回的格子（ESC/右鍵取消）。";
  else if (mode === MODE.PLACE)    msg = "📦 放置模式：在地圖上點選要放置的位置（ESC/右鍵取消）。";
  else if (mode === MODE.CAST_MAGIC) msg = `✨ 施法模式：點選地圖目標來施放 ${payload?.name || "魔法"}（ESC/右鍵取消）。`;

  appendMessage(msg);
  const menu = document.getElementById("contextMenu");
  if (menu) menu.style.display = "none";
  const inventoryPanel = document.getElementById("inventoryPanel");
  if (inventoryPanel) inventoryPanel.style.display = "none";	
  canvas.classList.add("placing-cursor");
}

function cancelMode(announce = true) {
  if (!currentMode) return;
  if (announce) {
    const tip =
      currentMode === MODE.BUY   ? "❎ 已取消買地模式。" :
      currentMode === MODE.SELL  ? "❎ 已取消賣地模式。" :
      currentMode === MODE.RECLAIM ? "❎ 已取消收回模式。" :
      currentMode === MODE.PLACE ? "❎ 已取消放置模式。" :
      "❎ 已取消建造模式。";
    appendMessage(tip);
  }
  currentMode = null;
  actionInFlight = false;
  placementHover = null;
  modePayload = null;      
  buildBrush = null;       
  canvas.classList.remove("placing-cursor");
  if (typeof scheduleDrawMap === "function") scheduleDrawMap();
}

// 世界地圖
const openWorldMapBtn = document.getElementById("openworldmap");

openWorldMapBtn.addEventListener("click", () => {
    window.open("map_viewer.php", "_blank", "width=1200,height=800,resizable=yes,scrollbars=yes");
});

// 按鈕：進入模式
buyBtn.onclick  = () => startMode(MODE.BUY);
sellBtn.onclick = () => startMode(MODE.SELL);
buildBtn.onclick = () => {
  startMode(MODE.BUILD_L1);
  if (player.z>0){
	openTileSelectorForBrush(TILESETS_LEVEL1_UNDER, 1);  
  }else{
	openTileSelectorForBrush(TILESETS_LEVEL1, 1);  // 第一層筆刷
  }
};
build2Btn.onclick = () => {
  startMode(MODE.BUILD_L2);
  if (player.z>0){
	openTileSelectorForBrush(TILESETS_LEVEL2_UNDER, 2);  
  }else{
	openTileSelectorForBrush(TILESETS_LEVEL2, 2);  // 第二層筆刷
  }
};
buildAutoBtn.onclick = () => {
  startMode(MODE.BUILD_AUTO);
  openTileSelectorForBrush([], 2, true); // 測試型地形：只有自動・水域/地面
};
reclaimItemBtn.onclick = () => {
  startMode(MODE.RECLAIM);
  appendMessage("🟧 收回模式：在地圖上點選要收回道具的格子（ESC/右鍵可取消）。");
  const menu = document.getElementById("contextMenu");
  if (menu) menu.style.display = "none";
};



// 拖曳塗抹：建造模式按住滑鼠移動，連續建造（autotile 尤其需要）
let dragPainting = false;
let dragLastCell = "";
canvas.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  if (currentMode === MODE.BUILD_L1 || currentMode === MODE.BUILD_L2 || currentMode === MODE.BUILD_AUTO) {
    dragPainting = true;
    dragLastCell = "";
  }
});
window.addEventListener("mouseup", () => { dragPainting = false; });

// mousemove：更新高亮框
canvas.addEventListener("mousemove", (e) => {
  if (!isPlacementMode()) return;
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const { gx, gy } = screenToWorld(px, py);
  const gz = Math.trunc(player?.z ?? 0);

  placementHover = { gx, gy, gz };
  if (dragPainting && (currentMode === MODE.BUILD_L1 || currentMode === MODE.BUILD_L2 || currentMode === MODE.BUILD_AUTO)) {
    const cellKey = gx + "," + gy + "," + gz;
    if (cellKey !== dragLastCell) {
      dragLastCell = cellKey;
      handleLandAction(gx, gy, gz);
    }
  }
  if (typeof drawMap === "function") drawMap();
});





// 保留原本：右鍵 / ESC 取消
canvas.addEventListener("contextmenu", (e) => {
  if (!isPlacementMode()) return;
  e.preventDefault();
  hideTileSelector();
  cancelMode();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isPlacementMode()) {
    hideTileSelector();
    cancelMode();
  }
});

// ------------ 只在「點到 canvas 外面」才取消（手機友善）------------
function hideTileSelector() {
  const sel = document.getElementById("tileSelector");
  if (sel) sel.style.display = "none";
}

// 判斷事件是否落在指定元素內（支援 composedPath）
function isEventInside(el, evt) {
  if (!el) return false;
  const path = typeof evt.composedPath === "function" ? evt.composedPath() : [];
  return path.includes(el) || el.contains(evt.target);
}

// 用 pointerdown 能涵蓋滑鼠與觸控，不影響 canvas 的 click 邏輯
function onOutsidePointerDown(evt) {
  if (!isPlacementMode()) return;

  const sel = document.getElementById("tileSelector");
  const portalForm = document.getElementById("portalForm");

  // 點擊在 canvas / tileSelector / portalForm 內 → 不取消
  if (
    isEventInside(canvas, evt) ||
    isEventInside(sel, evt) ||
    isEventInside(portalForm, evt)
  ) return;

  // 其他區域 → 取消
  hideTileSelector();
  cancelMode();
}


// 被動監聽，完全不攔截事件傳遞，避免影響 canvas click
document.addEventListener("pointerdown", onOutsidePointerDown, { passive: true });



function openTileSelectorForBrush(tilesetList, level = 1, autoOnly = false) {
  const tileCanvas = document.getElementById("tileCanvas");
  const ctx = tileCanvas.getContext("2d");
  const tileSelector = document.getElementById("tileSelector");
  const tileTabs = document.getElementById("tileTabs");

  const isLevel1 = (level === 1);
  const lastSrc = isLevel1 ? lastTileSelection.level1 : lastTileSelection.level2;
  let currentImgSrc = tilesetList.find(t => t.src === lastSrc)?.src || tilesetList[0]?.src || "";
  const img = new Image();

  let hoverX = 0, hoverY = 0;
  let hoverStep = 0.5;
  let autotileSrc = null; // 非 null 表示目前在自動地形選單
  let hoverKind = -1;

  function drawBase() {
    // 最下面固定留一排空白：選空白格蓋下去 = 刪除該層地形（原設計）
    tileCanvas.width = img.width;
    tileCanvas.height = img.height + TILE_SIZE;
    ctx.clearRect(0, 0, tileCanvas.width, tileCanvas.height);
    ctx.drawImage(img, 0, 0);
  }
  function drawGrid() {
    ctx.save(); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(0,0,0,0.15)";
    for (let x = 0; x <= tileCanvas.width; x += TILE_SIZE) {
      ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, tileCanvas.height); ctx.stroke();
    }
    for (let y = 0; y <= tileCanvas.height; y += TILE_SIZE) {
      ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(tileCanvas.width, y + 0.5); ctx.stroke();
    }
    ctx.restore();
  }
  function drawHoverBox() {
    const px = hoverX * TILE_SIZE, py = hoverY * TILE_SIZE;
    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 0, 0.15)"; ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
    ctx.lineWidth = 2; ctx.setLineDash([6, 3]);
    ctx.strokeStyle = isLevel1 ? "rgba(0,120,255,0.9)" : "rgba(120,0,255,0.9)";
    ctx.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
    ctx.setLineDash([]); ctx.font = "12px sans-serif"; ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillText(`${hoverX}, ${hoverY} (${hoverStep})`, px + 4, py + 14);
    ctx.restore();
  }
  function renderAutotile() {
    const count = Autotile.kindCount(autotileSrc);
    const cols = 4, cell = 96, labelH = 18;
    const rows = Math.ceil(count / cols);
    tileCanvas.width = cols * cell;
    tileCanvas.height = rows * (cell + labelH);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, tileCanvas.width, tileCanvas.height);
    for (let k = 0; k < count; k++) {
      const x = (k % cols) * cell, y = Math.floor(k / cols) * (cell + labelH);
      Autotile.drawPreview(ctx, img, autotileSrc, k, x, y);
      ctx.strokeStyle = k === hoverKind ? "rgba(0,120,255,0.95)" : "rgba(0,0,0,0.2)";
      ctx.lineWidth = k === hoverKind ? 3 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
      ctx.fillStyle = "#222";
      ctx.font = "13px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(Autotile.kindDef(autotileSrc, k).name, x + cell / 2, y + cell + 14);
      ctx.textAlign = "left";
    }
  }
  function render() {
    if (autotileSrc) { renderAutotile(); return; }
    drawBase(); drawGrid(); drawHoverBox();
  }
  function drawImage() { img.src = currentImgSrc; img.onload = render; }

  tileTabs.innerHTML = "";
  if (autoOnly && window.Autotile) {
    Autotile.sheetsForZ(Math.trunc(player?.z ?? 0)).forEach(sheet => {
      const btn = document.createElement("button");
      btn.textContent = "自動・" + sheet.name;
      btn.onclick = () => {
        autotileSrc = sheet.src;
        currentImgSrc = sheet.src;
        drawImage();
      };
      tileTabs.appendChild(btn);
    });
  }
  tilesetList.forEach(tileset => {
    const btn = document.createElement("button");
    btn.textContent = tileset.name;
    btn.onclick = () => {
      autotileSrc = null;
      currentImgSrc = tileset.src;
      if (isLevel1) lastTileSelection.level1 = currentImgSrc; else lastTileSelection.level2 = currentImgSrc;
      drawImage();
    };
    tileTabs.appendChild(btn);
  });

  if (autoOnly && window.Autotile) {
    const sheet = Autotile.sheetsForZ(Math.trunc(player?.z ?? 0))[0];
    autotileSrc = sheet.src;
    currentImgSrc = sheet.src;
  }
  drawImage();
  tileSelector.style.left = "980px";
  tileSelector.style.top = "20px";
  tileSelector.style.display = "block";

  const snapDown = (v, step) => Math.floor(v / step) * step;

  tileCanvas.onmousemove = e => {
    const rect = tileCanvas.getBoundingClientRect();
    if (autotileSrc) {
      const cell = 96, labelH = 18, cols = 4;
      const cx = Math.floor((e.clientX - rect.left) / cell);
      const cy = Math.floor((e.clientY - rect.top) / (cell + labelH));
      const k = cy * cols + cx;
      hoverKind = (cx >= 0 && cx < cols && k < Autotile.kindCount(autotileSrc)) ? k : -1;
      render();
      return;
    }
    const rawX = (e.clientX - rect.left) / TILE_SIZE;
    const rawY = (e.clientY - rect.top) / TILE_SIZE;
    hoverStep = e.altKey ? 1 : 0.5;
    hoverX = snapDown(rawX, hoverStep);
    hoverY = snapDown(rawY, hoverStep);
    render();
  };


  tileCanvas.onclick = () => {
    if (autotileSrc) {
      if (hoverKind < 0) return;
      buildBrush = { level, img: autotileSrc, tileX: hoverKind, tileY: -1 };
      appendMessage("🖌️ 已選自動地形：" + Autotile.kindDef(autotileSrc, hoverKind).name +
        "（在地圖上按住拖曳連續建造）");
      return;
    }
    buildBrush = { level, img: currentImgSrc, tileX: hoverX, tileY: hoverY };
    appendMessage(`🖌️ 已選${isLevel1 ? "一階" : "二階"}筆刷`);
  };
}


async function buildTileAt(x, y, z, brush) {

  const endpoint = "build_tile.php";
  const levelKey = brush.level === 2 ? "level2" : "level1";

  const data = { 
    x, y, z, 
    user_id: userId, 
    img: brush.img, 
    tileX: brush.tileX, 
    tileY: brush.tileY,
    level: brush.level 
  };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(data)
    });
    
    // 增加 JSON 解析錯誤的防護
    if (!res.ok) throw new Error("Network response was not ok");
    const result = await res.json();

    const ok = (result.success === true) || (result.affected_rows === 1);
    if (!ok) {
      showPopupMessage(result.message || "❌ 無法在此地塊建造（非你的領地）", { type: "error" });
      return;
    }

    const key = `${x},${y},${z}`;

    // =============================
    // 更新 builtTiles（原本的）
    // =============================
    if (!builtTiles.has(key)) builtTiles.set(key, {});
    if (result.img === "__clear__") delete builtTiles.get(key)[levelKey];
    else builtTiles.get(key)[levelKey] = {
      img: result.img,
      tileX: result.tileX,
      tileY: result.tileY,
      passable: result.passable
    };

    // =============================
    // 重繪地圖
    // =============================
    if (typeof scheduleDrawMap === "function") scheduleDrawMap();

    // =============================
    // 廣播給其他玩家
    // =============================
    // 保持原本邏輯，確保 level 被正確傳送
    socket.emit("tile_built", {
      x, y, z,
      level: brush.level,
      img: result.img,
      tileX: result.tileX,
      tileY: result.tileY,
      passable: result.passable
    });

  } catch (error) {
    console.error("Build failed:", error);
    showPopupMessage("❌ 建造請求失敗", { type: "error" });
  }
}

socket.on("tile_built", (data) => {
  const z = Number.isFinite(data.z) ? Number(data.z) : 0;
  const key = `${data.x},${data.y},${z}`;

  // ===========================
  // builtTiles：維持使用者建造的圖層資料
  // ===========================
  if (!builtTiles.has(key)) builtTiles.set(key, {});

  const tileInfo = {
    img: data.img,
    tileX: Number(data.tileX ?? 0),
    tileY: Number(data.tileY ?? 0),
    passable: Number(data.passable ?? 1)
  };

  // autotile（tileY=-1）通行以本地表為準，不被廣播的預設值蓋掉
  if (tileInfo.tileY === -1 && window.Autotile) {
    const def = Autotile.kindDef(tileInfo.img, tileInfo.tileX);
    if (def) tileInfo.passable = def.passable;
  }

  const level = Number(data.level);
  const cell = builtTiles.get(key);
  if (data.img === "__clear__") delete cell["level" + level];
  if (level === 1) {
    cell.level1 = tileInfo;
  } else if (level === 2) {
    cell.level2 = tileInfo;
  }

  // ===========================
  // ⭐ 新增：同步 tiles（真正決定 passable）
  // ===========================
  let t = tiles.get(key) || {};

  if (level === 1) {
    t.passable = tileInfo.passable;     // level1 的 passable（主要通行）
  } else if (level === 2) {
    t.level2 = { ...(t.level2 || {}), passable: tileInfo.passable };
  }

  tiles.set(key, t);

  // ===========================
  // 最後重繪地圖
  // ===========================
  scheduleDrawMap();
});

async function reclaimAllAt(x, y, z) {
  // 第一次嘗試（不帶 item_id）
  const body = new URLSearchParams({ user_id: window.userId, x, y, z });
  let res = await fetch("item_reclaim.php", { method: "POST", body }).then(r => r.json());

  // 後端舊版相容：帶 item_id=all
  if (!res.success && /資料不完整/.test(res.message || "")) {
    const fallbackBody = new URLSearchParams({ user_id: window.userId, x, y, z, item_id: "all" });
    res = await fetch("item_reclaim.php", { method: "POST", body: fallbackBody }).then(r => r.json());
  }

  if (!res.success) {
    showPopupMessage(`❌ ${res.error || res.message || "收回失敗"}`, { type: "error" });
    return false;
  }

  const okMsg = res.message
    || (res.all
        ? `✅ 已收回本地塊所有道具${res.reclaimed ? `（共 ${Object.keys(res.reclaimed).length} 種）` : ""}`
        : "✅ 收回成功");
  showPopupMessage(okMsg, { type: "success" ,duration : 1000 });

  const key = `${x},${y},${z}`;
  const prev = blocks.get(key) || {};
  const newBlock = { ...prev };
  newBlock.put_item = {};
  newBlock._spriteStarted = false;
  blocks.set(key, newBlock);
 

  if (typeof removeAnimationsAt === "function") removeAnimationsAt(x, y, z);

  const soulInfo = document.getElementById("soulInfo");
  if (soulInfo) { soulInfo.style.display = "none"; soulInfo.innerHTML = ""; }

  ["createSpawnBtn","recruitMerchantBtn","recruitForgeBtn","recruitEnhanceBtn"].forEach(id => {
    const el = document.getElementById(id); if (el) el.style.display = "none";
  });

  if (typeof scheduleDrawMap === "function") scheduleDrawMap();
  socket.emit("block_item_updated", { x, y, z, put_item: {} });

  if (typeof refreshInventory === "function") refreshInventory();
  if (typeof loadBoardInfo   === "function") loadBoardInfo();

  return true;
}

let portalResolve = null;

function openPortalForm(defaults = {}) {
  const form = document.getElementById("portalForm");
  form.classList.remove("hidden");

  document.getElementById("portalXYZ").style.display = "none";

  document.getElementById("portalX").value = defaults.x ?? 0;
  document.getElementById("portalY").value = defaults.y ?? 0;
  document.getElementById("portalZ").value = defaults.z ?? 0;

  // 顯示名稱
  const createLabel = (defaults.z > 0 ? "🪐 創造小世界" : "🏠 回大世界入口");

  // 下拉選單
  const sel = document.getElementById("portalPreset");

  // 清空
  sel.innerHTML = `
    <option value="create_world:0:0:${defaults.z}">
      ${createLabel}
    </option>
  `;

  socket.emit("getTeleportPads", { userId });

  socket.once("teleportPads", (pads) => {
    pads.forEach(pad => {

      sel.innerHTML += `
        <option value="teleporter:${pad.x}:${pad.y}:${pad.z}">
          🌀 傳送陣 (${pad.x}, ${pad.y}, ${pad.z})
        </option>
      `;
    });
  });

  return new Promise((resolve) => { portalResolve = resolve; });
}



function closePortalForm() {
  document.getElementById("portalForm").classList.add("hidden");
  if (portalResolve) {
    portalResolve(null); // 真的是「取消」才回 null
    portalResolve = null;
  }
}

function submitPortalForm(evt) {
  if (evt) evt.preventDefault(); // 避免頁面 reload

  const tx = parseInt(document.getElementById("portalX").value, 10);
  const ty = parseInt(document.getElementById("portalY").value, 10);
  const tz = parseInt(document.getElementById("portalZ").value, 10);

  if (portalResolve) {
    portalResolve({ targetX: tx, targetY: ty, targetZ: tz });
    portalResolve = null;
  }

  document.getElementById("portalForm").classList.add("hidden");
}


async function placeItemAt(x, y, z, payload) {
  const target = { gx: x, gy: y, gz: z };
  const key = `${x},${y},${z}`; // 提取 key 以便後續使用
  let extra = {};

  // ==========================================
  // 🛑 新增：檢查 NPC 距離限制 
  // ==========================================
  const npcCrystalIds = [3, 7, 21, 57, 58, 59];
  if (npcCrystalIds.includes(Number(payload.itemId))) {
    // 檢查同層 (z 軸相同) 是否有任何 NPC 距離小於 5 格
    const hasNpcNearby = npcs.some(npc => {
      const npcZ = Number.isFinite(npc.z) ? Number(npc.z) : 0;
      if (npcZ !== z) return false; // 不同層不計算

      // 計算曼哈頓距離 (與後端 PHP 邏輯完全一致)
      const dist = Math.abs(Number(npc.x) - x) + Math.abs(Number(npc.y) - y);
      return dist < 5;
    });

    if (hasNpcNearby) {
      showPopupMessage("⚠️ 這裡距離其他 NPC 太近了（5 格內已有 NPC），無法放置招募水晶！", { type: "warning" });
      return; // 直接攔截，不往下執行放置請求
    }
  }


  // --- 💥 0. 攔截特殊開拓道具 (item_id = 66) ---
  if (payload.itemId == 66) {
    // 簡單的防呆：如果是表世界，且已經是 0 (已開發)，直接擋掉
    if (z === 0 && typeof world !== 'undefined' && world[key] === 0) {
      showPopupMessage("⚠️ 這裡已經被開發過了，無法使用特殊開拓道具。", { type: "warning" });
      return;
    }

    try {
      // 呼叫 mining.php 來進行「特殊開拓」
      const digRes = await fetch("mining.php", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ 
          action: "item_dig", 
          x: String(x), 
          y: String(y), 
          z: String(z ?? 0), 
          item_id: "66" 
        }).toString()
      }).then(r => r.json());

	  if (digRes.success) {
        appendMessage(`✨ ${digRes.message || "使用特殊道具開拓成功！"}`);

        // ==========================================
        // 完全比照 buyBlock() 的前端狀態更新邏輯
        // ==========================================
        
        // 1. 移除黑影
        world[key] = 0;

        // 2. 更新領地判斷 (這是高亮與選單正常的關鍵！)
        if (ownedBlocks && ownedBlocks.add) ownedBlocks.add(key);
        if (allOwnedBlocks && allOwnedBlocks.set) allOwnedBlocks.set(key, userId);

        // 3. 初始化/更新 blocks 資料 (維持與 buyBlock 一模一樣的結構)
        if (!blocks.has(key)) {
          blocks.set(key, {
            id: digRes.block_id,
            put_item: {},
            portal: null,
            user_id: userId
          });
        } else {
          const b = blocks.get(key);
          b.id = digRes.block_id;
          b.user_id = userId;
        }

        // 4. 更新地形貼圖 (讓 A01 道路立刻出現)
        if (!builtTiles.has(key)) builtTiles.set(key, {});
        if (builtTiles.get(key)) builtTiles.get(key).level1 = digRes.oro1;

        // 5. 執行重繪
        scheduleDrawMap();
        loadBoardInfo();

        // 6. 廣播事件 (除了 dug 之外，連同 bought 跟 tile_built 一起廣播)
		socket.emit("block_dug", { userId, x, y, z: (z ?? 0) });
        socket.emit("block_bought", { x, y, z: (z ?? 0), user_id: userId });
        socket.emit("tile_built", {
          x, y, z: (z ?? 0),
          level: 1, 
          img: digRes.oro1.img,
          tileX: digRes.oro1.tileX,
          tileY: digRes.oro1.tileY,
          passable: digRes.oro1.passable
        });

        // 7. 更新背包與取消放置模式
        if (typeof refreshInventory === "function") refreshInventory();
        if (placementMode) {
          placementMode.count--;
          if (placementMode.count <= 0 && typeof cancelMode === "function") {
            cancelMode();
          }
        }
      } else {
        showPopupMessage(`❌ 開拓失敗：${digRes.error || "未知錯誤"}`, { type: "error" });
      }
    } catch (err) {
      console.error("特殊道具開拓錯誤：", err);
      showPopupMessage("❌ 開拓失敗：網路或伺服器異常", { type: "error" });
    }

    // 🛑 攔截成功，直接返回，不執行下方一般道具的放置邏輯
    return; 
  }

  // =========================================================
  // 處理「一般放置」與「傳送門」
  // =========================================================

  // --- 1. 處理傳送門特殊邏輯 ---
  if (payload.itemId === 35) {
    let defaults;
    if (Number.isFinite(z) && z > 0) { // 裡世界
      let entrance = null;
      for (const [k, val] of allOwnedBlocks.entries()) {
        if (val.id === z) {
          const [sx, sy, sz] = k.split(",").map(Number);
          if (sz === 0) {
            entrance = { x: sx, y: sy, z: 0 };
            break;
          }
        }
      }
      defaults = entrance || { x: 0, y: 0, z: 0 };
    } else { // 表世界
      const block = blocks.get(key);
      defaults = { x: 0, y: 0, z: block?.id ?? 0 };
    }

    extra = await openPortalForm(defaults);
    if (!extra) return; // 使用者按取消
  }

  // --- 2. 發送 API 請求 (整合原 placeItemAPI 內容) ---
  const body = new URLSearchParams({
    x: String(x),
    y: String(y),
    z: String(z ?? 0),
    item_id: String(payload.itemId),
    targetX: extra.targetX ?? "",
    targetY: extra.targetY ?? "",
    targetZ: extra.targetZ ?? ""
  });

  let res;
  try {
    const fetchRes = await fetch("item_place.php", {
      method: "POST",
      body // 這裡沒有加 headers，建議也可以補上 Content-Type 以防萬一
    });
    res = await fetchRes.json();
  } catch (err) {
    console.error("❌ 放置請求錯誤：", err);
    showPopupMessage("❌ 放置失敗：伺服器錯誤", { type: "error" });
    return;
  }

  // --- 3. 處理請求結果 ---
  if (res && res.success) {
    // 🛡️ 安全取得並初始化 blockData
    let blockData = blocks.get(key) || { put_item: {} };
    if (!blockData.put_item) blockData.put_item = {};   
    
    // 如果是傳送門，額外紀錄座標
    if (payload.itemId === 35 && extra) {
      blockData.portal = { 
        x: extra.targetX, 
        y: extra.targetY, 
        z: extra.targetZ 
      };
    }

    // 存回 Map
    blocks.set(key, blockData);

    // 執行成功後的後續動作 (減少 CD、扣除道具等)
    await afterPlaceSuccess({ item_id: payload.itemId, name: payload.name }, target, {});

    // 通知 Socket 廣播更新
    socket.emit("block_item_updated", {
      x, y, z,
      put_item: blockData.put_item,
      portal: blockData.portal || null
    });

  } else {
    showPopupMessage(`❌ 放置失敗：${res?.error || "未知錯誤"}`, { type: "error" });
  }
}



async function afterPlaceSuccess({ item_id, name }, target, simpleNameMap = {}) {
  try {
    // 1. 計算 Z 軸
    const gz = Number.isInteger(target?.gz)
      ? target.gz
      : (typeof currentZ !== "undefined" ? currentZ
         : (typeof player?.z === "number" ? Math.trunc(player.z) : 0));

    // 2. 本地端先行更新
    const key = `${target.gx},${target.gy},${gz}`;
    const block = blocks.get(key) || {};
    if (!block.put_item) block.put_item = {};
    const iid = String(item_id);
    block.put_item[iid] = (block.put_item[iid] ?? 0) + 1;
    blocks.set(key, block);

    // 3. 重畫地圖
    if (typeof scheduleDrawMap === "function") scheduleDrawMap();

    // 4. 🔥 呼叫 updateSoulInfo
    // 去抓最新數據、更新 soulInfo 顯示、判斷並顯示召喚按鈕
    if (typeof updateSoulInfo === "function") {
         await updateSoulInfo(target.gx, target.gy, gz);
    }

  } catch (e) {
    console.error("afterPlaceSuccess error:", e);
  }

  // 5. 收尾工作
  appendMessage(`📦 已放置 ${name}。`);
  if (typeof refreshInventory === "function") refreshInventory();

}



async function handleLandAction(gx, gy, gz) {
  if (!isPlacementMode()) return false;   // 沒在任何模式 → 不處理

  if (actionInFlight) return true;        // 正在處理上一筆 → 略過點擊（但算「已處理」）
  actionInFlight = true;
  try {
    if (currentMode === MODE.BUY) {
      await buyBlock(gx, gy, gz);

    } else if (currentMode === MODE.SELL) {
      await sellBlock(gx, gy, gz);

    } else if (currentMode === MODE.BUILD_L1 || currentMode === MODE.BUILD_L2 || currentMode === MODE.BUILD_AUTO) {
      const needLevel = (currentMode === MODE.BUILD_L1) ? 1 : 2;
      if (!buildBrush || buildBrush.level !== needLevel) {
        appendMessage("⚠️ 尚未選筆刷，請在右側選擇地形。");
      } else {
        await buildTileAt(gx, gy, gz, buildBrush);
      }

    } else if (currentMode === MODE.RECLAIM) {
      await reclaimAllAt(gx, gy, gz);

    } else if (currentMode === MODE.PLACE) {
      if (!modePayload || modePayload.type !== "item") {
        appendMessage("⚠️ 尚未選擇要放置的道具。");
      } else {
        await placeItemAt(gx, gy, gz, modePayload); // 內部走 placeItemAPI + afterPlaceSuccess
      }
    }
  } finally {
    actionInFlight = false;
  }
  return true; 
}

document.getElementById("portalPreset").addEventListener("change", function () {
  const val = this.value;
  if (!val) return;

  const [name, x, y, z] = val.split(":");

  const px = document.getElementById("portalX");
  const py = document.getElementById("portalY");
  const pz = document.getElementById("portalZ");

  // 如果 value 內有值就套用，沒有就保持原來值
  if (x !== "") px.value = x;
  if (y !== "") py.value = y;
  if (z !== "") pz.value = z;
});
