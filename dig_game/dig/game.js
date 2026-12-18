const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const TILE_SIZE = 48;
const VIEW_W = Math.floor(canvas.width / TILE_SIZE);
const VIEW_H = Math.floor(canvas.height / TILE_SIZE);
const world = {};
const messages = {}; 
const CHUNK_SIZE = 20;
const loadedChunks = new Map(); 
const ownedBlocks = new Set();
const builtTiles = new Map();
const tiles = new Map();
const allOwnedBlocks = new Map(); 
const blocks = new Map(); 



const imageCache = {};
function loadImage(src, callback) {
  if (imageCache[src]) {
    callback(imageCache[src]);
  } else {
    const img = new Image();
    img.onload = () => {
      imageCache[src] = img;
      callback(img);
    };
    img.src = src;
  }
}

// ⭐ 初始化 Socket.IO 連線
const socket = io("https://chiucho.com/game");
window.socket = socket; // 曝露給全域

socket.on("connect", () => {
  window.__socketConnected = true;
  window.__emitAuthIfConnected && window.__emitAuthIfConnected();
});

// 背包內容有變動 (扣除卷軸後)
socket.on("inventory_update_needed", () => {
    const panel = document.getElementById("inventoryPanel");
    if (panel && panel.style.display === "block") {
        refreshInventory();
    }
});

document.getElementById("toggleChatBtn").addEventListener("click", function() {
  const chat = document.getElementById("chatContainer");
  if (chat.style.display === "none") {
    chat.style.display = "block";
    this.textContent = "🙈";
  } else {
    chat.style.display = "none";
    this.textContent = "👁️";
  }
});

socket.on("player_stats_update", (stats) => {
  if (!player) return;

  // 更新玩家基本屬性(從後端update_player_stats)
  player.stats = stats;

  if (stats.equippedAnims) {
    player.equippedAnims = stats.equippedAnims;
  } else {
    player.equippedAnims = {};
  }
});


function ensurePromise(p) {
  if (p && typeof p.then === "function") return p;
  return Promise.resolve(p);
}


socket.on("auth_success", (data) => {
  userId = data.userId;
  window.userId = userId;
  window.myName = data.name;

  if (pendingAllPlayers) {
    handleAllPlayers(pendingAllPlayers);
    pendingAllPlayers = null;
  }

  const tasks = [
    ensurePromise(loadBoardInfo()),
    ensurePromise(loadPlayerNames()),
    ensurePromise(loadItemNames()),
  ];

  // 存起來給 init 用
  window.__dataPreload = Promise.allSettled(tasks);
});



window.__dataPreload = window.__dataPreload || Promise.resolve();

socket.on("init", async ({ userId, blocks: blockData }) => {
  // 清空舊的 blocks Map
  blocks.clear();
  for (const [key, data] of Object.entries(blockData)) {
    blocks.set(key, data);
  }

  
  const canvasEl = document.getElementById("gameCanvas");
  if (canvasEl) canvasEl.style.visibility = "hidden";

  try {
    await Promise.race([
      window.__dataPreload,          // 等資料載好
      new Promise(r => setTimeout(r, 4000)) // 4 秒保險上限
    ]);
  } catch (e) {
  
  }

  drawMap();
  socket.emit('get_npc_data');

	setTimeout(() => {
	  if (canvasEl) canvasEl.style.visibility = "visible";
	  const bootScreen = document.getElementById("bootScreen");
	  if (bootScreen) {
		bootScreen.style.transition = "opacity 220ms ease";
		bootScreen.style.opacity = "0";
		bootScreen.style.display = "none";
	  }
	  startGameLoop();
	}, 3000); 


});




socket.on("potion_anim", ({ anim, x, y, z = 0 }) => { // ✅ 多支援 z 軸
  playAnimationByName(anim, Math.floor(x), Math.floor(y));
});

socket.on("block_dug_broadcast", ({ x, y, z = 0 }) => {
  const key = `${x},${y},${z}`;
  world[key] = 0;  // ✅ 支援 z 軸的世界地圖結構
  scheduleDrawMap();       // 重繪地圖
});


socket.on('auth_failed', ({ reason }) => {
  showPopupMessage(
    `❌ 登入失敗：${reason || "你已被登出或登入逾時"}<br>將返回主選單`,
    {
      type: "error",
      duration: 5000,
      redirectUrl: "../type/menu.php"
    }
  );
});


socket.on("block_bought", ({ x, y, z = 0, user_id, oro1 }) => {
  const key = `${x},${y},${z}`;
  world[key] = 0;
  allOwnedBlocks.set(key, user_id);

  // ✅ 更新 builtTiles 中的地形資料（含 z）
  if (!builtTiles.has(key)) builtTiles.set(key, {});
  builtTiles.get(key).level1 = oro1;

  // ✅ 若是我自己買的，也要同步加進 ownedBlocks
  if (user_id === userId) {
    ownedBlocks.add(key);
  }
  scheduleDrawMap();
});



socket.on("block_sold", ({ x, y, z = 0 }) => {
  const key = `${x},${y},${z}`;
  ownedBlocks.delete(key);        // 自己的
  builtTiles.delete(key);         // 建築
  allOwnedBlocks.delete(key);     // 所有人的擁有標記
  world[key] = 1;
  scheduleDrawMap();
});






// ✅ 接收後端廣播：某格 put_item 更新（含刪除/清空）及 portal 資訊
socket.on("block_item_synced", ({ x, y, z = 0, put_item, portal }) => {
  try {
    const nz = Number.isFinite(Number(z)) ? Number(z) : 0;
    const key = `${x},${y},${nz}`;
    const prev = (typeof blocks?.get === "function") ? (blocks.get(key) || {}) : {};

    // --- 處理 put_item（保留原有邏輯） ---
    let normalized = {};
    if (put_item) {
      if (typeof put_item === "string") {
        try { normalized = JSON.parse(put_item) || {}; } catch { normalized = {}; }
      } else if (typeof put_item === "object") {
        normalized = { ...put_item };
      }
    }

    // --- 處理 portal ---
    let normalizedPortal = prev.portal;
    if (typeof portal !== "undefined") {
      if (portal === null) {
        // 明確要求刪除 portal
        normalizedPortal = undefined;
      } else if (typeof portal === "string") {
        try {
          normalizedPortal = JSON.parse(portal);
        } catch {
          // 若不是 JSON 字串，當作純字串存起來（或忽略）
          normalizedPortal = portal;
        }
      } else if (typeof portal === "object") {
        normalizedPortal = { ...portal };
      } else {
        // 其他類型直接存入
        normalizedPortal = portal;
      }
    }

    const next = {
      ...prev,
      put_item: normalized,
      _spriteStarted: false,
    };

    // 若 normalizedPortal 被設為 undefined → 移除 portal 屬性
    if (typeof normalizedPortal !== "undefined") {
      next.portal = normalizedPortal;
    } else {
      // 確保移除舊的 portal
      if (next.hasOwnProperty("portal")) delete next.portal;
    }

    // --- 寫回快取 ---
    if (typeof blocks?.set === "function") {
      blocks.set(key, next);
    } else {
      window.blocks = window.blocks || {};
      window.blocks[key] = next;
    }

    // --- 沒有妖魂 -> 清動畫 ---
    if (!normalized["6"]) {
      if (typeof removeAnimationsAt === "function") removeAnimationsAt(x, y, nz);
    }

    // --- 重新觸發該格需要的其他動畫 ---
    if (typeof triggerTileAnimations === "function") {
      triggerTileAnimations(x, y, nz, normalized);
    }

    // --- 重繪 ---
    if (typeof scheduleDrawMap === "function") scheduleDrawMap();

  } catch (e) {
    console.error("[block_item_synced] 處理失敗：", e);
  }
});


// 線上人數與名單暫存
let currentOnlineList = [];

// 更新線上人數與名單
socket.on('online_list', (data) => {
  const { count, users } = data;
  currentOnlineList = users;

  // 判斷是否有 213 在線上
  const has213 = users.some(u => u.id === 213);
  const displayCount = has213 ? count - 1 : count;

  // 更新線上人數數字
  const onlineDisplay = document.getElementById('onlineUsersDisplay');
  if (onlineDisplay) {
    onlineDisplay.textContent = `👥 ${displayCount}`;
  }

  // 更新側欄列表
  const listElem = document.getElementById('onlineUserListItems');
  if (listElem) {
    // 🔥 排除 id = 213 的玩家
    const filteredUsers = users.filter(u => u.id !== 213);

    listElem.innerHTML = filteredUsers.length
      ? filteredUsers.map(u =>
          `<li class="onlineUserItem" data-id="${u.id}" data-name="${u.name}">
             ${u.name}
           </li>`
        ).join('')
      : '<li style="color:#666;">目前沒有人在線上</li>';

    // 點玩家名稱 → 在聊天框中自動填上私聊指令
    listElem.querySelectorAll('.onlineUserItem').forEach(item => {
      item.addEventListener('click', () => {
        const toName = item.getAttribute('data-name');
        chatInput.value = `/w ${toName} `;
        chatInput.focus();
      });
    });
  }
});



// 點擊 👥 顯示或隱藏線上名單側欄
document.getElementById('onlineUsersDisplay').addEventListener('click', () => {
  const panel = document.getElementById('onlineUserPanel');
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
});

// 關閉按鈕
document.getElementById('closeOnlinePanel').addEventListener('click', () => {
  document.getElementById('onlineUserPanel').style.display = 'none';
});

// 點畫面其他地方也可以關閉（避免干擾遊戲操作）
document.addEventListener('click', (e) => {
  const panel = document.getElementById('onlineUserPanel');
  const display = document.getElementById('onlineUsersDisplay');
  if (!panel.contains(e.target) && e.target !== display) {
    panel.style.display = 'none';
  }
});


socket.on("popup", ({ message }) => {
  showPopupMessage(message, { type: "info", duration: 2000 });
});

socket.on("server_countdown", ({ seconds }) => {
  showPopupMessage(`⚠️ 伺服器將於 ${seconds} 秒後重啟，請準備登出`, { type: "warning" });
});

socket.on("force_logout", ({ redirectUrl }) => {
	console.log(redirectUrl);
  window.location.href = redirectUrl;
});



const itemNameMap = Object.create(null);

function loadItemNames() {
  socket.emit("get_all_item_names");
}
// 接收道具資料
socket.on("all_item_names", (data) => {
  Object.assign(itemNameMap, data);
});

// 道具動畫
function resolveAnimForItemId(id) {
  const info = itemNameMap[id];
  const anim = info?.default_effect?.anim;
  return (typeof anim === "string" && anim.trim() !== "") ? anim : null;
}




let gx = null;
let gy = null;
let gz = null;
let key = null;

// === 全域按鈕變數 ===
const buyBtn = document.getElementById("buyBlockBtn");
const sellBtn = document.getElementById("sellBlockBtn");
const buildBtn = document.getElementById("buildTileBtn");
const build2Btn = document.getElementById("buildTile2Btn");
const buildAutoBtn = document.getElementById("buildAutoBtn");
const ownerInfo = document.getElementById("ownerInfo");
const placeItemBtn = document.getElementById("placeItemBtn");
const reclaimItemBtn = document.getElementById("reclaimItemBtn");
const spawnBtn = document.getElementById("createSpawnBtn");
const recruitMerchantBtn = document.getElementById("recruitMerchantBtn");
const recruitForgeBtn = document.getElementById("recruitForgeBtn");
const recruitEnhanceBtn = document.getElementById("recruitEnhanceBtn");
const recruitPetBtnEl = document.getElementById("recruitPetBtn");
const recruitMountBtnEl = document.getElementById("recruitMountBtn");


function hideContextMenuButtons() {
  [buyBtn, sellBtn, buildBtn, build2Btn, buildAutoBtn, placeItemBtn, reclaimItemBtn, ownerInfo,
   spawnBtn, recruitMerchantBtn, recruitForgeBtn, recruitEnhanceBtn, recruitPetBtnEl, recruitMountBtnEl].forEach(el => {
    if (!el) return;
    el.style.display = "none";
  });
  ownerInfo.innerHTML = "";
}



function toggleNpcRecruit(btn, canRecruit, x, y, z, type) {
  btn.style.display = canRecruit ? "inline-block" : "none";
  if (canRecruit) {
    btn.onclick = () => createNpc(x, y, z, type);
  }
}

function createNpc(x, y, z, type) {
	console.log("createNpc called with:", { x, y, z, type });
  fetch("create_npc.php", {
    method: "POST",
    body: new URLSearchParams({ x, y, z, type, user_id: window.userId })
  })
  .then(res => res.json())
  .then(res => {
    if (res.success && res.npc) {
      const npc = res.npc;

      showPopupMessage(`✅ 已招募 ${npc.name}！`, { type: "success" });

      const key = `${x},${y},${z}`;
      const block = blocks.get(key) || {};

      // 1. 扣除地上的水晶數量
      if (res.usedItemId && block.put_item) {
        block.put_item[res.usedItemId] -= 5;
        if (block.put_item[res.usedItemId] <= 0) {
          delete block.put_item[res.usedItemId];
        }
      }

      // 2. 更新 block 資料（避免 drawMap 用到舊的）
      blocks.set(key, block);

      // 3. 移除該格動畫（確保包含 z）
      if (res.usedItemId) {
        removeAnimationsAt(x, y, z);
      }

      // 4. 重繪地圖（只會影響當前 z）
      scheduleDrawMap();

      // 5. 同步通知伺服器 block 資料更新
      socket.emit("block_item_updated", {
        x,
        y,
        z,
        put_item: block.put_item || {}
      });

      // 6. 廣播 NPC 給其他玩家
      socket.emit("new_npc", npc);

      // 7. 關閉右鍵選單
      document.getElementById("contextMenu").style.display = "none";
    } else {
      showPopupMessage("❌ " + (res.message || "建立 NPC 失敗"), { type: "error" });
    }
  });
}


function updateSoulInfo(x, y, z = 0) {
  return new Promise((resolve) => {
    const soulInfo = document.getElementById("soulInfo");
    soulInfo.style.display = "none";
    soulInfo.innerHTML = "";

    const requestId = `${x},${y},${z},${Date.now()}`;

    // 監聽一次性回應
    const handler = (res) => {
      if (res.x === x && res.y === y && res.z === z) {
        socket.off("block_status", handler);

        if (!res.success || !res.data?.put_item) return resolve();

        const putItem = res.data.put_item;
        const entries = Object.entries(putItem);
        if (!entries.length) return resolve();

        soulInfo.style.display = "block";
        soulInfo.innerHTML = entries.map(([itemId, count]) => {
          const name = itemNameMap[itemId]?.name || `道具 ${itemId}`;
          return `🔹 ${name} x${count}`;
        }).join("<br>");

        const soulCount = parseInt(putItem["6"]) || 0;
        spawnBtn.style.display = soulCount >= 5 ? "inline-block" : "none";
        if (soulCount >= 5) {
          spawnBtn.onclick = () => createSpawn(x, y, z, soulCount);
        }

        const blueCrystal = parseInt(putItem["7"]) || 0;
        const yellowCrystal = parseInt(putItem["3"]) || 0;
        const redCrystal = parseInt(putItem["21"]) || 0;
		const petCrystalMax = Math.max(
            parseInt(putItem["57"]) || 0,
            parseInt(putItem["58"]) || 0,
            parseInt(putItem["59"]) || 0
        );
        const recruitPetBtn = document.getElementById("recruitPetBtn");
        const recruitMountBtn = document.getElementById("recruitMountBtn");
		

        toggleNpcRecruit(recruitMerchantBtn, blueCrystal >= 5, x, y, z, "shop");
        toggleNpcRecruit(recruitForgeBtn, yellowCrystal >= 5, x, y, z, "forge");
        toggleNpcRecruit(recruitEnhanceBtn, redCrystal >= 5, x, y, z, "enhance");
		if (recruitPetBtn) {
            // 🔥 使用最大值判斷
            toggleNpcRecruit(recruitPetBtn, petCrystalMax >= 5, x, y, z, "pet");
        }	
        // 🐎 坐騎：5 個馬水晶 (69) 召喚
        if (recruitMountBtn) {
            toggleNpcRecruit(recruitMountBtn, (parseInt(putItem["69"]) || 0) >= 5, x, y, z, "mount");
        }

        resolve();
      }
    };

    socket.on("block_status", handler);
    socket.emit("get_block_status", { x, y, z, requestId });
  });
}



function openContextMenuAt(gxPos, gyPos, gzPos, pageX, pageY) {
  gx = gxPos;
  gy = gyPos;
  gz = gzPos; 

  key = `${gx},${gy},${gz}`; // 🔹 加入 z 軸


  const menu = document.getElementById("contextMenu");
  hideContextMenuButtons();

  // 🐎 上馬/下馬按鈕：騎乘中隨時可下馬；未騎乘時自己有馬才顯示
  const toggleMountBtn = document.getElementById("toggleMountBtn");
  if (toggleMountBtn) {
    const myMountNpc = (typeof npcs !== "undefined" && Array.isArray(npcs))
      ? npcs.find(n => n.type === "mount" && String(n.user_id) === String(window.userId))
      : null;
    const mountId = player.mount ? player.mount.id : (myMountNpc ? myMountNpc.id : null);
    if (mountId) {
      toggleMountBtn.style.display = "inline-block";
      toggleMountBtn.textContent = player.mount ? "🐎 下馬" : "🐎 上馬";
      toggleMountBtn.onclick = () => {
        socket.emit("toggle_mount", { npc_id: mountId });
        document.getElementById("contextMenu").style.display = "none";
      };
    } else {
      toggleMountBtn.style.display = "none";
    }
  }

  // 設定選單位置
  menu.style.left = `${pageX}px`;
  menu.style.top = `${pageY}px`;
  menu.style.display = "block";

  const isMine = ownedBlocks.has(key);
  const isOwned = allOwnedBlocks.has(key);
  const blockInfo = allOwnedBlocks.get(key);  
  const ownerId = blockInfo?.owner;           
  const isUnowned = !isOwned && world[key] === 0;
  const name = getPlayerName(ownerId) || `玩家 ${ownerId}`;
  const soulInfo = document.getElementById("soulInfo");
  soulInfo.style.display = "none";
  soulInfo.innerHTML = "";

  const block = blocks.get(key) || {};
  
  buyBtn.style.display = "block";
  sellBtn.style.display = "block";
  buildBtn.style.display = "block";
  build2Btn.style.display = "block";
  if (buildAutoBtn) buildAutoBtn.style.display = "block";
  placeItemBtn.style.display = "block"; 
  reclaimItemBtn.style.display = "block";

  if (isMine) {

    spawnBtn.style.display = "none";
    soulInfo.style.display = "block";

    updateSoulInfo(gx, gy, gz);  // ✅ 要改為三參數版本（下面解釋）

    if (block?.put_item?.["30"] > 0) {
      ownerInfo.style.color = "red";
      ownerInfo.innerHTML = "⚔ <b>此處為戰鬥區</b>";
      ownerInfo.style.display = "block";
    } else {
      ownerInfo.style.display = "none";
    }

  } else if (isUnowned) {
    ownerInfo.style.display = "none";

  } else if (isOwned && ownerId !== userId) {
    const battleTag = block?.put_item?.["30"] > 0
      ? " <span style='color:red; font-weight:bold;'>(⚔ 此處為戰鬥區)</span>"
      : "";

    ownerInfo.style.color = "black";
    ownerInfo.innerHTML = `📛 此地由 <b>${name}</b> 擁有${battleTag}`;
    ownerInfo.style.display = "block";	
  }
  
  const coordElem = document.getElementById("coordDisplay");
  if (coordElem) {
    coordElem.textContent = `(${gx}, ${gy}, ${gz})`;
  }  


}



canvas.addEventListener("contextmenu", e => {
  e.preventDefault();

  const rect = canvas.getBoundingClientRect();
  const dx = e.clientX - rect.left;
  const dy = e.clientY - rect.top;

  gx = Math.floor(player.x - VIEW_W / 2 + dx / TILE_SIZE);
  gy = Math.floor(player.y - VIEW_H / 2 + dy / TILE_SIZE);
  gz = player?.z ?? 0; // 🔹 加上目前 z 軸
  key = `${gx},${gy},${gz}`; // 🔹 加入 z 軸

  window.placeTarget = { gx, gy, gz };

  // ✅ 呼叫包含 z 軸版本的 openContextMenuAt
  openContextMenuAt(gx, gy, gz, e.pageX, e.pageY); 
  
});


document.getElementById("openMenuBtn").onclick = () => {
  const menu = document.getElementById("contextMenu");

  if (menu.style.display === "block") {
    menu.style.display = "none";
  } else {
    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + canvas.width / 2 + 48;
    const centerY = rect.top + canvas.height / 2 + 48;

    if (typeof openContextMenuAt !== "function") {
      console.error("❌ openContextMenuAt 沒有定義，無法打開選單");
    } else {
      // ✅ 加上 z 軸
      const gx = player.x;
      const gy = player.y;
      const gz = player.z ?? 0;

      openContextMenuAt(gx, gy, gz, centerX, centerY);
    }
  }
};



document.addEventListener("keydown", e => {
  // 先檢查 ESC 關閉視窗
  if (handleEscapeClose(e)) return;

  // Q 快捷鍵：切換角色位置的選單
	if (e.key.toLowerCase() === "q") {
	  const menu = document.getElementById("contextMenu");

	  if (menu.style.display === "block") {
		// 已經開啟 → 關閉
		menu.style.display = "none";
	  } else {
		// 尚未開啟 → 在角色位置開啟
		const rect = canvas.getBoundingClientRect();
		const centerX = rect.left + canvas.width / 2;
		const centerY = rect.top + canvas.height / 2;

		// ✅ 傳入 z 軸
		openContextMenuAt(player.x, player.y, player.z ?? 0, centerX, centerY);
	  }
	  return;
	}


  // 其他快捷鍵邏輯
  if (handleShopHotkeys(e)) return;
  if (handleMovementOrAttack(e)) return;
});

// 處理 ESC
function handleEscapeClose(e) {
  if (e.key !== "Escape") return false;

  // 關閉基本彈窗
  ["typingModal", "tileSelector", "dialogBox"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.style.display === "block") el.style.display = "none";
  });

  // 關閉 NPC 視窗
  ["shopBox", "sellBox", "forgeBox", "enhanceBox", "dialogBox"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.style.display === "block") el.style.display = "none";
  });

  // 關閉右鍵選單
  const menu = document.getElementById("contextMenu");
  if (menu && menu.style.display === "block") {
    menu.style.display = "none";
  }
  // 關閉玩家狀態視窗 ✅
  const statusPanel = document.getElementById("statusPanel");
  if (statusPanel && statusPanel.style.display === "block") {
    statusPanel.style.display = "none";
  }  
  // 關閉排行榜視窗 ✅
  const rankModal = document.getElementById("rankModal");
  if (rankModal && rankModal.style.display === "block") {
	rankModal.style.display = "none";
  }  

  inventoryPanel.style.display = "none";	
  return true;
}



// === 放置道具按鈕（來自右鍵選單）===

placeItemBtn.onclick = async () => {
  if (Number.isFinite(gx) && Number.isFinite(gy) && Number.isFinite(gz)) {
    window.placeTarget = { gx, gy, gz };
  } else {
    console.warn("❌ gx, gy, 或 gz 未正確設定，無法放置道具");
    return;
  }

  // 打開背包並切到「放置道具」分頁
  inventoryPanel.style.display = "block";
  switchInventoryTab("put");

  // 關閉右鍵選單
  const menu = document.getElementById("contextMenu");
  if (menu) menu.style.display = "none";

  // 重新載入背包
  if (typeof refreshInventory === "function") refreshInventory();
};







// ============ 建立生怪點（連到 create_spawn_point.php） ============
let _createSpawnBusy = false;

async function createSpawn(x, y, z = 0, soulCount = 0) {
  if (_createSpawnBusy) return;
  _createSpawnBusy = true;

  const btn = document.getElementById("createSpawnBtn");
  const oldText = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "建立中…";
  }

  try {
    const nz = Number.isFinite(z) ? Number(z) : 0;
    const body = new URLSearchParams({ x, y, z: nz });
    const res = await fetch("create_spawn_point.php", {
      method: "POST",
      body
    }).then(r => r.json());

    if (!res || !res.success) {
      showPopupMessage(`❌ ${res?.message || "建立生怪點失敗"}`, { type: "error" });
      return;
    }

    // —— 前端同步更新 blocks —— //
    const key = `${x},${y},${nz}`;
    const prev = (typeof blocks?.get === "function") ? (blocks.get(key) || {}) : (window.blocks?.[key] || {});
    const block = { ...prev };

    if (!block.put_item) block.put_item = {};
    // 收走妖魂（ID=6）
    delete block.put_item["6"];

    // 標記生怪點屬性
    block.spawn = true;
    if (typeof res.monster_id   !== "undefined") block.spawn_monster_id = res.monster_id;
    if (typeof res.interval_sec !== "undefined") block.spawn_interval   = res.interval_sec;
    if (typeof res.max_count    !== "undefined") block.spawn_max        = res.max_count;

    // 重置該格動畫旗標
    block._spriteStarted = false;

    // 寫回快取
    if (typeof blocks?.set === "function") {
      blocks.set(key, block);
    } else {
      window.blocks = window.blocks || {};
      window.blocks[key] = block;
    }

    // ✅ 整格清掉動畫
    removeAnimationsAt(x, y, nz);

    scheduleDrawMap();
    loadBoardInfo();

    const spawnBtn = document.getElementById("createSpawnBtn");
    if (spawnBtn) spawnBtn.style.display = "none";

    showPopupMessage(
      `✅ 生怪點已建立（每 ${res.interval_sec ?? 60}s 生成${res.max_count ? `，上限 ${res.max_count} 隻` : ""}）`,
      { type: "success", duration: 2500 }
    );

    const ctxMenu = document.getElementById("contextMenu");
    if (ctxMenu) ctxMenu.style.display = "none";

    // 廣播同步
	
    if (typeof socket !== "undefined") {
		
      socket.emit("new_spawn", {
        x, y, z: nz,
        monster_id: res.monster_id ?? null,
        interval_sec: res.interval_sec ?? 60,
        max_count: res.max_count ?? 1
      });
	  
	  
    }
  } catch (err) {
    console.error(err);
    showPopupMessage("❌ 建立生怪點時發生錯誤", { type: "error" });
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = oldText;
    }
    _createSpawnBusy = false;
  }
}



function updateBuiltTiles(data) {
  data.forEach(({ x, y, z = 0, tileX, tileY, img, passable, level }) => {
    const key = `${x},${y},${z}`; // key 支援 z 軸

    if (!builtTiles.has(key)) {
      builtTiles.set(key, {});
    }

    const tile = builtTiles.get(key);

    // autotile（tileY=-1）通行以本地表為準，後端查不到表時不會誤判可通行
    let p = passable;
    if (Number(tileY) === -1 && window.Autotile) {
      const def = Autotile.kindDef(img, tileX);
      if (def) p = def.passable;
    }

    if (level === 1) {
      tile.level1 = { tileX, tileY, img, passable: p };
    } else if (level === 2) {
      tile.level2 = { tileX, tileY, img, passable: p };
    }
  });

  scheduleDrawMap(); // 更新剛載入的區域
}



function sellBlock(x, y, z = 0) {
  fetch("sell_block.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `user_id=${userId}&x=${x}&y=${y}&z=${z}`
  })
  .then(res => res.json())
  .then(result => {
    if (result.success) {
      const key = `${x},${y},${z}`;

      // ✅ 改成可挖掘狀態
      world[key] = 1;

      // 移除原有資料
      blocks.delete(key);
      ownedBlocks.delete(key);
      allOwnedBlocks.delete(key);
      builtTiles.delete(key);

      removeAnimationsAt(x, y, z);

      scheduleDrawMap();
      loadBoardInfo();
      refreshInventory();

      showPopupMessage(result.message, { type: "success" });

      // 廣播給其他玩家
      socket.emit("block_sold", { x, y, z, user_id: userId, worldVal: 1 });
    } else {
      showPopupMessage("❌ " + result.error, { type: "error" });
    }
  });
}





function canDig(x, y, z) {
  const dx = Math.abs(x - player.x);
  const dy = Math.abs(y - player.y);
  return world[`${x},${y},${z}`] !== 0 && ((dx === 1 && dy === 0) || (dx === 0 && dy === 1));
}


// ✅ 開關：挖完是否自動購買
const AUTO_BUY_AFTER_DIG = true;


// ✅ 開拓 (Dig)
function dig(x, y, z) {
  const key = `${x},${y},${z}`;
  const isOwned = allOwnedBlocks.has(key);

  console.log("點擊:", key, "目前狀態:", world[key], "可挖嗎？", canDig(x, y, z));
  
  if (world[key] !== 0 && canDig(x, y, z)) {
    const ok = confirm("開拓並購買這塊土地: \n1.開拓需要木鎬×1\n2.購買需要金幣×50\n確定嗎？");
    if (!ok) return;

    // 呼叫 mining.php，動作設為 'dig'
    fetch("mining.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `action=dig&x=${x}&y=${y}&z=${z}` 
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          world[key] = 0;
          drawMap();
          loadBoardInfo();
          socket.emit("block_dug", { userId, x, y, z });

          // ✅ 挖成功 → 自動購買（若尚未被擁有）
          if (AUTO_BUY_AFTER_DIG && !isOwned) {
            buyBlock(x, y, z, { silent: true });
          }
        } else {
          showPopupMessage("❌ " + (result.error || "開拓失敗"), { type: "error", duration: 3000 });
        }
      })
      .catch(err => console.error("mining.php (dig) 錯誤：", err));
  }
}

// ✅ 購買土地 (Buy)
function buyBlock(x, y, z, opts = {}) {
  const { silent = false } = opts;
  const key = `${x},${y},${z}`;

  // 呼叫 mining.php，動作設為 'buy'
  fetch("mining.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `action=buy&x=${x}&y=${y}&z=${z}`
  })
    .then(res => res.json())
    .then(result => {
      if (result.success) {
        if (!silent) showPopupMessage("✅ 購買成功！", { type: "success", duration: 1000 });

        // 更新前端狀態
        world[key] = 0;
        if(ownedBlocks && ownedBlocks.add) ownedBlocks.add(key);
        if(allOwnedBlocks && allOwnedBlocks.set) allOwnedBlocks.set(key, userId);

        // 初始化/更新 blocks 資料
        if (!blocks.has(key)) {
          blocks.set(key, {
            id: result.block_id,
            put_item: {},
            portal: null,
            user_id: userId
          });
        } else {
          const b = blocks.get(key);
          b.id = result.block_id;
          b.user_id = userId;
        }

        // 更新地形貼圖
        if (!builtTiles.has(key)) builtTiles.set(key, {});
        if (builtTiles.get(key)) builtTiles.get(key).level1 = result.oro1;

        scheduleDrawMap();
        loadBoardInfo();

        socket.emit("block_bought", { x, y, z, user_id: userId });
      } else {
        if (!silent) {
          showPopupMessage("❌ " + (result.error || "購買失敗"), { type: "error", duration: 3000 });
        } else {
          console.warn("自動購買失敗：", result.error);
        }
      }
    })
    .catch(err => {
      if (!silent) showPopupMessage("❌ 購買請求錯誤", { type: "error", duration: 3000 });
      console.error("mining.php (buy) 錯誤：", err);
    });
}







function loadBoardInfo() {
  socket.emit("get_board_info"); 
}

// 接收回傳資料
socket.on("board_info", (data) => {
  document.getElementById("exp-money").textContent = Number(data.money).toLocaleString();
  document.getElementById("pickaxeCount").textContent = data.pickaxe;
  document.getElementById("crystalCount").textContent = data.crystal;
	
  if (typeof player !== "undefined" && String(data.user_id) === String(window.userId)) {
    if (!player.stats) player.stats = {};
    document.getElementById("hpCount").textContent = data.hp + "/" + data.max_hp;
	document.getElementById("mpCount").textContent = data.mp + "/" + data.max_mp;
    player.stats.max_hp = data.max_hp;
	player.stats.max_mp = data.max_mp;
  }
  player.equippedAnims = data.equippedAnims || {};	//初始化動畫
  
});


// 根據玩家格子座標，計算目前所在 chunk 的座標
function getChunkKey(cx, cy, cz = 0) {
  const chunkX = Math.floor(cx / CHUNK_SIZE);
  const chunkY = Math.floor(cy / CHUNK_SIZE);
  return `${chunkX},${chunkY},${cz}`;
}


function preloadChunks(cx, cy, cz = 0) {
  const centerChunkX = Math.floor(cx / CHUNK_SIZE);
  const centerChunkY = Math.floor(cy / CHUNK_SIZE);

  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      // 距離超過 2 的不要載入（圓形/菱形範圍）
      if (Math.sqrt(dx * dx + dy * dy) > 2) continue;

      const chunkX = centerChunkX + dx;
      const chunkY = centerChunkY + dy;
      const key = getChunkKey(chunkX * CHUNK_SIZE, chunkY * CHUNK_SIZE, cz);

      if (!loadedChunks.has(key)) {
        loadedChunks.set(key, Date.now());
        loadChunk(chunkX, chunkY, cz);
      } else {
        loadedChunks.set(key, Date.now());
      }
    }
  }

  cleanOldChunks();
}



// game.js

function cleanOldChunks() {
  const maxChunks = 25; // 記憶體中保留的最大區塊數
  
  // 如果載入的區塊還沒超過上限，就不需要清理
  if (loadedChunks.size <= maxChunks) return;

  // 1. 找出最舊的區塊 (value 是時間戳，從小排到大)
  const sorted = [...loadedChunks.entries()].sort((a, b) => a[1] - b[1]);
  // 取出多餘的部分 (例如現在有 27 個，就要刪掉前 2 個)
  const toRemove = sorted.slice(0, loadedChunks.size - maxChunks);

  for (const [key] of toRemove) {
    // 從 Map 中移除紀錄
    loadedChunks.delete(key);

    // 解析 Key 還原成區塊座標 "chunkX,chunkY,chunkZ"
    const parts = key.split(',');
    const cx = parseInt(parts[0], 10);
    const cy = parseInt(parts[1], 10);
    const cz = parseInt(parts[2], 10) || 0;

    // === 🧹 清理該區塊內的 怪物 (Monsters) ===
    if (typeof monsters !== 'undefined') {
        // monsters 是 Object { id: monsterData }
        for (const id in monsters) {
            const m = monsters[id];
            if (!m) continue;

            // 計算這隻怪物屬於哪個區塊
            const mcx = Math.floor(m.x / CHUNK_SIZE);
            const mcy = Math.floor(m.y / CHUNK_SIZE);
            const mcz = m.z ?? 0;

            // 如果怪物位於這個被刪除的區塊，就移除它
            if (mcx === cx && mcy === cy && mcz === cz) {
                delete monsters[id];
            }
        }
    }

    // === 🧹 清理該區塊內的 NPC ===
    if (typeof npcs !== 'undefined') {
        // 情況 A: 如果你已經改用 Map (建議)
        if (npcs instanceof Map) {
            for (const [id, n] of npcs) {
                const ncx = Math.floor(n.x / CHUNK_SIZE);
                const ncy = Math.floor(n.y / CHUNK_SIZE);
                const ncz = n.z ?? 0;

                if (ncx === cx && ncy === cy && ncz === cz) {
                    npcs.delete(id);
                }
            }
        } 
        // 情況 B: 如果你還是用 Array (舊版相容)
        else if (Array.isArray(npcs)) {
            // 使用反向迴圈來刪除陣列元素，避免索引跑掉
            for (let i = npcs.length - 1; i >= 0; i--) {
                const n = npcs[i];
                const ncx = Math.floor(n.x / CHUNK_SIZE);
                const ncy = Math.floor(n.y / CHUNK_SIZE);
                const ncz = n.z ?? 0;

                if (ncx === cx && ncy === cy && ncz === cz) {
                    npcs.splice(i, 1); // 移除該元素
                }
            }
        }
    }
  }


}



function loadChunk(chunkX, chunkY, cz = 0) {
  return new Promise((resolve, reject) => {
    const cx = chunkX * CHUNK_SIZE;
    const cy = chunkY * CHUNK_SIZE;

    // 產生唯一 requestId（確保並發回應不會混）
    const requestId = `${socket.id || 's'}_${chunkX}_${chunkY}_${cz}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`;

    // Timeout 避免永遠掛著
    let timer = setTimeout(() => {
      cleanup();
      reject(new Error('loadChunk timeout'));
    }, 20000);

    function cleanup() {
      clearTimeout(timer);
      socket.off('chunk_data', onData);
      socket.off('chunk_error', onErr);
    }

	function onData(payload) {
      // 只處理屬於自己的回應
      if (!payload || payload.requestId !== requestId) return;

      cleanup();

      // 🟢 修改 1：這裡要解構出 monsters 和 npcs
      const { tiles, owned, monsters: newMonsters, npcs: newNpcs } = payload;

      // 更新 tiles (保留原樣)
      if (Array.isArray(tiles)) {
        updateBuiltTiles(tiles);
        tiles.forEach(({ id, x, y, z }) => {
          const key = `${x},${y},${z ?? cz}`;
          world[key] = 0;
          const block = blocks.get(key) || {};
          blocks.set(key, { ...block, id: id ?? block.id });
        });
      }

      // 更新土地資訊 (保留原樣)
      if (Array.isArray(owned)) {
        owned.forEach(block => {
          const z0 = block.z ?? 0;
          const key = `${block.x},${block.y},${z0}`;
          const owner = block.user_id;
          allOwnedBlocks.set(key, { owner, id: block.id });
          if (owner === userId) ownedBlocks.add(key);
        });
      }

      // 🟢 修改 2：接收怪物資料
      if (Array.isArray(newMonsters)) {
        newMonsters.forEach(m => {
           // 確保全域變數 monsters 存在
           if (typeof monsters !== 'undefined') {
               monsters[m.id] = m; // 將怪物加入全域清單
               // 如果有預載圖片的函式就呼叫一下
               if (typeof loadMonsterSprite === 'function') loadMonsterSprite(m.icon);
           }
        });
      }

      // 🟢 修改 3：接收 NPC 資料
      if (Array.isArray(newNpcs)) {
         if (typeof npcs !== 'undefined') {
             // 假設你的 npcs 還是 Array (根據你上傳的檔案)
             newNpcs.forEach(newNpc => {
                 // 避免重複加入 (檢查 id)
                 const exists = npcs.some(n => n.id === newNpc.id);
                 if (!exists) {
                     // 初始化必要屬性，避免報錯
                     newNpc.facing = newNpc.facing || "down";
                     newNpc.frame = 1;
                     newNpc.animStep = 0;
                     
                     npcs.push(newNpc);
                     
                     // 預載圖片
                     if (typeof preloadNPCImages === 'function') preloadNPCImages([newNpc]);
                 }
             });
         }
      }

      scheduleDrawMap();
      resolve({ tiles, owned });
    }

    function onErr(err) {
      // 若 err 含 requestId，需匹配；沒有也處理
      if (err && err.requestId && err.requestId !== requestId) return;
      cleanup();
      console.error('❌ loadChunk error:', err);
      reject(err);
    }

    socket.on('chunk_data', onData);
    socket.on('chunk_error', onErr);

    // 發送請求（帶 requestId）
    socket.emit('load_chunk', { chunkX, chunkY, cz, requestId });
  });
}

function worldToScreen(gx, gy) {
  const dx = gx - Math.floor(player.x - VIEW_W / 2);
  const dy = gy - Math.floor(player.y - VIEW_H / 2);
  return {
    x: dx * TILE_SIZE,
    y: dy * TILE_SIZE
  };
}

// 由滑鼠在 canvas 的像素座標 → 地圖格座標
function screenToWorld(px, py) {
  const originGX = Math.floor(player.x - VIEW_W / 2);
  const originGY = Math.floor(player.y - VIEW_H / 2);

  const gx = originGX + Math.floor(px / TILE_SIZE);
  const gy = originGY + Math.floor(py / TILE_SIZE);
  return { gx, gy };
}




function loadRegion(cx, cy, z = player.z ?? 0) {
  
  preloadChunks(cx, cy, z);
}



// ✅ 黑名單：只有這些 item 會擋路（其餘一律可通行）
const blockingItemIds = new Set([46]);

// 依 key = "x,y,z" 檢查是否有擋路道具
function hasBlockingItemAt(key) {
  const blk = blocks?.get ? blocks.get(key) : blocks?.[key];
  if (!blk?.put_item) return false;

  for (const [id, cnt] of Object.entries(blk.put_item)) {
    const itemId = Number(id);
    const count  = Number(cnt);
    if (count > 0 && blockingItemIds.has(itemId)) {
      return true; // 命中黑名單 → 擋路
    }
  }
  return false; // 沒命中 → 可通行
}



function canMoveTo(x, y, z = player?.z ?? 0) {
  const key = `${x},${y},${z}`;

  // 1. 檢查地圖挖掘狀態
  if (world[key] !== 0) return false;

  // 2. 檢查建築物是否可通行
  if (builtTiles.has(key)) {
    const tile = builtTiles.get(key);
    const p1 = tile?.level1?.passable;
    const p2 = tile?.level2?.passable;
    if (p1 === 0 || p2 === 0) return false;
  }

  // 3. 檢查 NPC 是否佔據該格（排除寵物）
  const npcThere = npcs.some(npc => {
    const isSameTile = parseInt(npc.x) === x && parseInt(npc.y) === y && parseInt(npc.z ?? 0) === z;
    
    if (isSameTile) {
      // 如果這個 NPC 是寵物，且其 user_id 等於目前玩家的 ID，則不阻擋
      if (npc.type === 'pet') {
        return false; 
      }
      // 其他 NPC依然會擋路
      return true;
    }
    return false;
  });
  if (npcThere) return false;

  // 4. 檢查其他玩家是否佔據該格
  const playerThere = Object.values(players).some(p =>
    parseInt(p.x) === x && parseInt(p.y) === y && parseInt(p.z ?? 0) === z
  );
  if (playerThere) return false;

  // 5. 檢查有沒有放置道具
  if (hasBlockingItemAt(key)) return false;

  // 6. 可以通行
  return true;
}




document.addEventListener("click", (e) => {
  const menu = document.getElementById("contextMenu");
  const openBtn = document.getElementById("openMenuBtn");
  const inventoryPanel = document.getElementById("inventoryPanel"); // ✅ 新增

  // ✅ 只有在「不在選單內」且「不在背包內」且「不是開單按鈕」時才關閉
  if (
    menu &&
    !menu.contains(e.target) &&
    !(inventoryPanel && inventoryPanel.contains(e.target)) && // ✅ 新增安全區
    e.target !== openBtn
  ) {
    menu.style.display = "none";
  }

  const btn = e.target.closest("#toggleOwnedBtn");
  if (btn) {
    window.highlightMyLand = !window.highlightMyLand;
    btn.textContent = window.highlightMyLand ? "🟩 顯示我的領土(開)" : "🟩 顯示我的領土";

    // ✅ 按下「顯示我的領土」後順便關閉 contextMenu
    if (menu) menu.style.display = "none";

    if (typeof drawMap === "function") drawMap();
    return; // ⚠️ 避免繼續執行下面的加減數量邏輯
  }

  if (e.target.classList.contains("qty-minus") || e.target.classList.contains("qty-plus")) {
    const wrapper = e.target.closest(".qty-selector");
    const itemId = wrapper?.dataset.itemId;
    const input = document.getElementById(`buyQty-${itemId}`);
    let value = parseInt(input?.value || "1");
    if (e.target.classList.contains("qty-minus")) value = Math.max(1, value - 1);
    else value = Math.min(99, value + 1);
    input.value = value;
    input.focus();
  }
});


// 處理商店快捷鍵
function handleShopHotkeys(e) {
  const shopBox = document.getElementById("shopBox");
  if (!shopBox || shopBox.style.display === "none") return false;

  const focused = document.activeElement;
  if (!focused || !focused.classList.contains("qty-input")) return false;

  const wrapper = focused.closest(".qty-selector");
  const itemId = wrapper?.dataset.itemId;
  const input = document.getElementById(`buyQty-${itemId}`);
  if (!input) return false;

  let value = parseInt(input.value || "1");
  if (e.key === "ArrowUp") {
    value = Math.min(99, value + 1);
  } else if (e.key === "ArrowDown") {
    value = Math.max(1, value - 1);
  } else {
    return false;
  }

  input.value = value;
  e.preventDefault();
  return true;
}

let lastMoveTime = 0;

const BASE_MOVE_COOLDOWN = 200; 
const MIN_MOVE_COOLDOWN = 50;  // 最快速度限制，防止連發過快

function handleMovementOrAttack(e) {
  const now = Date.now();
  
  // ==========================================================
  // 🟢 根據玩家速度計算動態冷卻
  // 假設：每一點 speed 減少 10ms 的間隔
  // ==========================================================
  const currentSpeed = (player.stats.speed || 0) + (player.mount ? 50 : 0); // 🐎 騎馬速度 +50
  const speedBonus = currentSpeed; 
  const dynamicCooldown = Math.max(MIN_MOVE_COOLDOWN, BASE_MOVE_COOLDOWN - speedBonus);

  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
     //console.log(`[速度測試] 目前 SPD: ${currentSpeed}, 移動冷卻: ${dynamicCooldown}ms`);
  }

  if (now - lastMoveTime < dynamicCooldown) return false; 

  // ==========================================================

  let dx = 0, dy = 0;
  if (e.key === "ArrowLeft") dx = -1;
  else if (e.key === "ArrowRight") dx = 1;
  else if (e.key === "ArrowUp") dy = -1;
  else if (e.key === "ArrowDown") dy = 1;
  
  if (dx === 0 && dy === 0) return false;

  lastMoveTime = now; // 確定要移動/攻擊才更新時間

  const cz = Number.isFinite(player.z) ? player.z : 0;
  const nx = player.x + dx;
  const ny = player.y + dy;
  const nz = cz;

  updateFacing(dx, dy);

  // --- 判斷怪物 (攻擊邏輯) ---
  const monster = Object.values(monsters).find(m =>
    m.x === nx && m.y === ny && (Number.isFinite(m.z) ? m.z : 0) === nz
  );
  if (monster) {
    socket.emit("attack_monster", { userId, monsterId: monster.id, z: nz });
    return true;
  }

  // --- 判斷 NPC ---
  const npc = npcs.find(n =>
    parseInt(n.x) === nx &&
    parseInt(n.y) === ny &&
    (Number.isFinite(n.z) ? parseInt(n.z) : 0) === nz
  );
  if (npc) {
    if (npc.type === "pet" || npc.type === "mount") {
      // 寵物/坐騎可直接穿過，不回傳 true，讓後續移動邏輯執行
    } else {
      if (handleNpcClick.length >= 3) handleNpcClick(nx, ny, nz);
      else handleNpcClick(nx, ny);
      return true; 
    }
  }

  // --- 移動邏輯 ---
  if (canMoveTo.length >= 3 ? canMoveTo(nx, ny, nz) : canMoveTo(nx, ny)) {
    player.x = nx;
    player.y = ny;
    player.z = nz;

    if (tryPortalTeleport()) return true;

    if (typeof drawMap === "function") {
      if (drawMap.length >= 1) drawMap(nz); else drawMap();
    }
    
    if (typeof preloadChunks === "function") {
      preloadChunks(player.x, player.y, nz);
    }

    // 將新座標同步給後端
    socket.emit("update_position", { userId, x: player.x, y: player.y, z: nz });
  }

  return true;
}

let walkInterval = null; // 全域變數，存正在走的 interval

function walkPath(path, onComplete, z) {
  if (walkInterval) {
    clearInterval(walkInterval);
    walkInterval = null;
  }

  // 🟢 1. 計算目前的步頻（與 handleMovementOrAttack 同步）
  const baseCooldown = 200;
  const currentSpeed = ((player.stats && player.stats.speed) || 0) + (player.mount ? 50 : 0); // 🐎 騎馬速度 +50
  const currentCooldown = Math.max(50, baseCooldown - (currentSpeed));

  let i = 0;
  // 🟢 2. 使用計算出的 currentCooldown
  walkInterval = setInterval(() => {
    if (i >= path.length) {
      clearInterval(walkInterval);
      walkInterval = null;
      if (typeof onComplete === "function") onComplete();
      return;
    }

    const step = path[i];
    if (canMoveTo.length >= 3 ? canMoveTo(step.x, step.y, z) : canMoveTo(step.x, step.y)) {
      const dx = step.x - player.x;
      const dy = step.y - player.y;
      
      // 更新朝向
      if (Math.abs(dx) > Math.abs(dy)) playerFacing = dx > 0 ? "right" : "left";
      else playerFacing = dy > 0 ? "down" : "up";

      playerFrameIndex = (playerFrameIndex + 1) % 3;
      socket.emit("update_facing", { userId, facing: playerFacing, frame: playerFrameIndex });

      // 更新位置
      player.x = step.x;
      player.y = step.y;
      if (typeof z !== "undefined") player.z = z;
      
      drawMap();
      tryPortalTeleport();
      preloadChunks(player.x, player.y, player.z);
      socket.emit("update_position", { userId, x: player.x, y: player.y, z: player.z });
    }

    i++;
  }, currentCooldown); // 🟢 3. 這裡改用動態冷卻
}

function tryPortalTeleport() {
  const key3 = `${player.x},${player.y},${player.z}`;
  const block = (typeof blocks?.get === "function") ? blocks.get(key3) : null;
  const put = block?.put_item || {};
  if ((put["35"] || 0) <= 0) return false; // 不是傳送門

  // 確認 portal 資料
  const portal = block?.portal ? (
    typeof block.portal === "string" ? JSON.parse(block.portal) : block.portal
  ) : null;

  if (!portal || typeof portal.x !== "number" || typeof portal.y !== "number" || typeof portal.z !== "number") {
    console.warn("⚠️ 傳送門缺少目標座標：", block);
    return false;
  }

  // 更新玩家位置
  player.x = portal.x;
  player.y = portal.y;
  player.z = portal.z;
  if (typeof currentZ !== "undefined") currentZ = player.z;

  // 重繪地圖 & 預載區塊
  if (typeof drawMap === "function") {
    if (drawMap.length >= 1) drawMap(player.z); else drawMap();
  }
  preloadChunks(player.x, player.y, player.z);

  // 通知伺服器
  socket.emit("update_position", { userId, x: player.x, y: player.y, z: player.z });
  return true;
}



function updateFacing(dx, dy) {
  if (dx === 0 && dy === 0) return;
  if (dx === 1) playerFacing = "right";
  else if (dx === -1) playerFacing = "left";
  else if (dy === 1) playerFacing = "down";
  else if (dy === -1) playerFacing = "up";
  playerFrameIndex = (playerFrameIndex + 1) % 3;
  socket.emit("update_facing", { userId, facing: playerFacing, frame: playerFrameIndex });
}


window.addEventListener("beforeunload", () => {
  const cz = Number.isFinite(player.z) ? player.z : 0;

  fetch("save_position.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `user_id=${userId}&x=${player.x}&y=${player.y}&z=${cz}`
  });
});


function isInBattleZone(x, y, z = 0) {
  const key = `${x},${y},${z}`;
  const block = blocks.get(key);
  return world[key] === 0 && block?.put_item?.["30"] > 0;
}



/**
 * 通用施法函式
 * @param {Object} caster - 施法者 (通常是 player)
 * @param {number} targetX - 目標 X
 * @param {number} targetY - 目標 Y
 * @param {number} targetZ - 目標 Z
 * @param {Object} payload - 魔法道具/技能設定 (含 name, itemId, default_effect)
 * @param {Function} [onHit] - 命中回呼 (hitX, hitY, hitZ)
 */

const pendingMagics = new Map(); 
 
function castMagic(caster, targetX, targetY, targetZ, payload, onHit) {
  // 👉 1. 產生「施法編號」
  const castId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

  // 👉 2. 存入暫存區，
  if (typeof onHit === "function") {
    pendingMagics.set(castId, onHit);
  }

  // 👉 3. 送出施法請求給伺服器
  socket.emit("cast_magic", {
    castId: castId,
    casterId: userId,
    casterX: caster.x,
    casterY: caster.y,
    casterZ: caster.z,
    targetX, targetY, targetZ,
    
    itemId: payload?.itemId || payload?.id 
  });
}

socket.on("cast_magic", (data) => {


  const { hitAnim, projectileAnim } = data.effect;
  const { castId, casterId, targetX, targetY, targetZ } = data;

  // 👉 準備一個共用的結算函式
  const handleHit = (hitX, hitY, hitZ) => {
    // 1. 播放命中爆炸特效
    playHitEffect(hitAnim, hitX, hitY, hitZ);
    

    // 3. 🎯 核心邏輯：如果這個魔法是我放的，且有號碼牌，就把 onHit 拿出來執行！
    if (casterId === userId && castId && pendingMagics.has(castId)) {
      const storedOnHit = pendingMagics.get(castId);
      storedOnHit(hitX, hitY, hitZ); // 執行發送 attack_monster 封包
      pendingMagics.delete(castId);  // 執行完就撕毀號碼牌
    }
  };

  // 👉 根據模式播放動畫
  if (projectileAnim === "none") {
    // 【瞬間命中模式】
    handleHit(targetX, targetY, targetZ);
  } else {
    // 【飛行模式】
    playProjectileAnimation(
      projectileAnim,
      data.casterX, data.casterY,
      targetX, targetY, targetZ,
      12,
      (hitX, hitY, hitZ) => {
        // 動畫飛到目標後觸發結算
        handleHit(hitX, hitY, hitZ);
      }
    );
  }
});

let isOnCooldown = false;

canvas.addEventListener("click", async (e) => {
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;

  const { gx, gy } = screenToWorld(px, py);
  const gz = Math.trunc(player?.z ?? 0);

// ---------- 既有魔法施放 ----------
  if (currentMode === MODE.CAST_MAGIC) {
    e.preventDefault();
    e.stopPropagation();

    if (isOnCooldown) {
      console.log("魔法冷卻中！請等 1 秒！");
      return; 
    }

    isOnCooldown = true;
    setTimeout(() => { isOnCooldown = false; }, 1000); 

    const spellEffect = modePayload?.default_effect || {};
    const isHealSpell = !!spellEffect.heal;

    faceTowards(gx, gy); // 施法時先面對目標格
    castMagic(player, gx, gy, gz, modePayload, (hitX, hitY, hitZ) => {

      // ✨ 治癒系法術：找命中格上的玩家（含自己）
      if (isHealSpell) {
        let targetId = null;

        if (Math.floor(player.x) === hitX && Math.floor(player.y) === hitY && (player.z ?? 0) === hitZ) {
          targetId = userId; // 命中自己
        } else {
          for (const [uid, p] of Object.entries(players)) {
            if (Math.floor(p.x) === hitX && Math.floor(p.y) === hitY && (p.z ?? 0) === hitZ) {
              targetId = uid;
              break;
            }
          }
        }

        if (targetId) {
          socket.emit("cast_heal", { targetId, spellItemId: modePayload.itemId });
        } else {
          showPopupMessage("⚠️ 這裡沒有可以治癒的對象", { type: "warning" });
        }
        return;
      }

      // ⚔️ 原本的攻擊魔法邏輯（打怪）
      for (const monster of Object.values(monsters)) {
        if (monster.x === hitX && monster.y === hitY && monster.z === hitZ) {
          faceTowards(hitX, hitY); // 自動面對怪物
          socket.emit("attack_monster", {
            userId, 
            monsterId: monster.id, 
            attackType: "magic",
            spell: modePayload
          });
          triggerHitEffect?.(hitX, hitY, hitZ, "player", "magic");
          return;
        }
      }
    });

    return;
  }

  // ---------- 點擊怪物 ----------
  for (const monster of Object.values(monsters)) {
    if (monster.z !== gz) continue;

    const { x: mgx, y: mgy, frameWidth, frameHeight } = monster;
    const { x: screenX, y: screenY } = worldToScreen(mgx, mgy, gz);
    const SPRITE_W = frameWidth || TILE_SIZE;
    const SPRITE_H = frameHeight || TILE_SIZE;
    const drawX = screenX;
    const drawY = screenY + (TILE_SIZE - SPRITE_H);

    if (px >= drawX && px <= drawX + SPRITE_W && py >= drawY && py <= drawY + SPRITE_H) {
      const dx = Math.abs(player.x - mgx), dy = Math.abs(player.y - mgy);
      if (dx + dy === 1) {
        faceTowards(mgx, mgy); // 自動面對怪物
        socket.emit("attack_monster", { userId, monsterId: monster.id, z: gz });
        triggerHitEffect?.(mgx, mgy, gz, "player", "melee");
      } else {
        handleMonsterClick?.(mgx, mgy, gz);
      }
      return;
    }
  }

  // ---------- 土地操作 ----------
  if (isPlacementMode()) {
    e.preventDefault();
    e.stopPropagation();
    await handleLandAction(gx, gy, gz);
    return;
  }

  // ---------- 玩家/NPC 點擊 ----------
  if (typeof handleDigOrMove === "function") {
    handleDigOrMove.length >= 3 ? handleDigOrMove(gx, gy, gz) : handleDigOrMove(gx, gy);
  }
  if (typeof handlePlayerClick === "function" && (handlePlayerClick.length >= 3 ? handlePlayerClick(gx, gy, gz) : handlePlayerClick(gx, gy))) return;
  if (typeof handleNpcClick === "function" && (handleNpcClick.length >= 3 ? handleNpcClick(gx, gy, gz) : handleNpcClick(gx, gy))) return;

});






// --- 點擊玩家 ---
function handlePlayerClick(gx, gy, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player.z) ? player.z : 0);

  // 只找同層玩家，排除自己
  const target = Object.entries(players).find(([uid, p]) => {
    const pz = Number.isFinite(p.z) ? p.z : 0;
    return p.x === gx && p.y === gy && pz === cz && uid !== String(userId);
  });

  if (!target) return false;

  const [targetUid, targetPlayer] = target;
  const targetId = String(targetUid);

  // 兩者皆在同層的戰鬥區才允許玩家互打
  const bothInBattle =
    isInBattleZone(player.x, player.y, cz) &&
    isInBattleZone(targetPlayer.x, targetPlayer.y, cz);

  if (bothInBattle) {
    socket.emit("player_attack", {
      attackerId: String(userId),
      targetId,
      z: cz,       // ★ 帶層級，避免跨層誤戰
      x: gx, y: gy // （可選）讓後端做距離與區域再驗證
    });
    console.log(`🗡️ 攻擊玩家 ${targetId} at (${gx}, ${gy}, z=${cz})`);
  } else {
    // 走到目標旁邊（相容舊簽名 / 新增 z 版）
    if (typeof moveAdjacentTo === "function") {
      if (moveAdjacentTo.length >= 3) {
        moveAdjacentTo(gx, gy, () => { console.log(`🚶 抵達玩家 ${targetId} 附近 (z=${cz})`); }, cz);
      } else {
        moveAdjacentTo(gx, gy, () => { console.log(`🚶 抵達玩家 ${targetId} 附近 (z=${cz})`); });
      }
    }
  }

  return true;
}



// --- 點擊 NPC ---
function handleNpcClick(gx, gy, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player.z) ? player.z : 0);

  // 只找同層 NPC
  const npc = npcs.find(n =>
    parseInt(n.x) === gx &&
    parseInt(n.y) === gy &&
    (Number.isFinite(n.z) ? parseInt(n.z) : 0) === cz
  );
  if (!npc) return false;

  closeAllNpcDialogs();

  // --------------------------
  // 寵物邏輯
  // --------------------------
  if (npc.type === "pet") {
      openPetInterface(npc);
  }
  else if (npc.type === "mount") {
      openMountInterface(npc);
  }
  // --------------------------
  // 其他 NPC 類型
  // --------------------------
  else if (npc.type === "shop") {
    if (openNpcShop.length >= 2) openNpcShop(npc, cz);
    else openNpcShop(npc);
  } else if (npc.type === "forge") {
    if (openNpcForge.length >= 2) openNpcForge(npc, cz);
    else openNpcForge(npc);
  } else if (npc.type === "enhance") {
    if (openNpcEnhance.length >= 2) openNpcEnhance(npc, cz);
    else openNpcEnhance(npc);
  } else if (npc.message) {
    if (showNpcDialog.length >= 4) showNpcDialog(npc.name, npc.message, npc, cz);
    else showNpcDialog(npc.name, npc.message, npc);
  }

  return true;
}


// --- 點擊怪物 ---
function handleMonsterClick(gx, gy, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player.z) ? player.z : 0);

  // 找出同層怪物
  const entry = Object.entries(monsters).find(([id, m]) =>
    parseInt(m.x) === gx &&
    parseInt(m.y) === gy &&
    (Number.isFinite(m.z) ? m.z : 0) === cz
  );
  if (!entry) return false;

  const [id, monster] = entry;
  console.log(`🗡️ 點擊怪物 ${id} at (${gx}, ${gy}, z=${cz})`);

  const dist = Math.abs(player.x - gx) + Math.abs(player.y - gy);

  const doAttack = () => {
    faceTowards(gx, gy);
    socket.emit("attack_monster", { userId, monsterId: id, z: cz });
    if (typeof triggerHitEffect === "function") triggerHitEffect(gx, gy, cz);
  };

  if (dist === 1) {
    // 已在旁邊 → 直接攻擊
    doAttack();
  } else if (typeof moveAdjacentTo === "function") {
    // 自動走到鄰格再攻擊
    moveAdjacentTo.length >= 4
      ? moveAdjacentTo(gx, gy, doAttack, cz)
      : moveAdjacentTo(gx, gy, doAttack);
  }

  return true;
}



// --- 挖掘或移動 ---
function handleDigOrMove(gx, gy, gz) {
  if (isPlacementMode()) return false;	
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player.z) ? player.z : 0);
  const pass = getTilepassable(gx, gy, gz);
  console.log(`👉 座標: (${gx}, ${gy}, z=${cz}), p=${pass}`);
  const key = `${gx},${gy},${cz}`;


  // 同層有怪就不處理挖/走
  const hasMonsterHere = Object.values(monsters).some(m =>
    parseInt(m.x) === gx &&
    parseInt(m.y) === gy &&
    (Number.isFinite(m.z) ? m.z : 0) === cz
  );
  if (hasMonsterHere) return;

  // 可以挖就挖（支援 z 參數）
  const diggable = (typeof canDig === "function")
    ? (canDig.length >= 3 ? canDig(gx, gy, cz) : canDig(gx, gy))
    : false;

  if (diggable) {
    if (typeof dig === "function") {
      canDig.length >= 3 || dig.length >= 3
        ? dig(gx, gy, cz)
        : dig(gx, gy);
    }
    return;
  }

  // 尋路（支援 z）
  const start = { x: player.x, y: player.y, z: cz };
  const goal  = { x: gx,       y: gy,       z: cz };

  let path = null;
  if (typeof findPath === "function") {
    path = (findPath.length >= 2 && typeof start.z !== "undefined")
      ? findPath(start, goal)                  // 3D 版通常吃節點物件
      : findPath({ x: start.x, y: start.y }, { x: goal.x, y: goal.y }); // 舊 2D 版
  }

  if (path && path.length > 1) {
    // 走路（支援 z）
    if (typeof walkPath === "function") {
      walkPath.length >= 2
        ? walkPath(path.slice(1), () => {}, cz) // 若你的 walkPath(givenPath, onComplete, z)
        : walkPath(path.slice(1));
    }
  } else {
    console.log("❌ 找不到路徑");
  }
   
}


// --- 工具函式 ---
function moveAdjacentTo(gx, gy, onArrive, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player.z) ? player.z : 0);

  const around = [
    { x: gx + 1, y: gy,     z: cz },
    { x: gx - 1, y: gy,     z: cz },
    { x: gx,     y: gy + 1, z: cz },
    { x: gx,     y: gy - 1, z: cz }
  ];

  // 可走 & 同層 & 不被佔據
  const walkable = around.filter(p => {
    const movable = (typeof canMoveTo === "function")
      ? (canMoveTo.length >= 3 ? canMoveTo(p.x, p.y, p.z) : canMoveTo(p.x, p.y))
      : true;

    // 避開同層玩家/怪物（可選）
    const blockedByMonster = Object.values(monsters).some(m =>
      parseInt(m.x) === p.x && parseInt(m.y) === p.y && (Number.isFinite(m.z) ? m.z : 0) === cz
    );
    const blockedByPlayer = Object.entries(players).some(([uid, pl]) =>
      String(uid) !== String(userId) && pl.x === p.x && pl.y === p.y && (Number.isFinite(pl.z) ? pl.z : 0) === cz
    );

    return movable && !blockedByMonster && !blockedByPlayer;
  });

  let path = null;

  // 找第一條可行路徑（你也可以改成挑最短）
  for (const pos of walkable) {
    const start = { x: player.x, y: player.y, z: cz };
    const goal  = { x: pos.x,    y: pos.y,    z: cz };

    const tryPath = (typeof findPath === "function")
      ? (findPath.length >= 2 ? findPath(start, goal)
                              : findPath({ x: start.x, y: start.y }, { x: goal.x, y: goal.y }))
      : null;

    if (tryPath && tryPath.length > 1) {
      path = tryPath;
      break;
    }
  }

  if (path) {
    if (typeof walkPath === "function") {
      // 新版：walkPath(path, onComplete, z)；舊版：walkPath(path, onComplete)
      walkPath.length >= 3 ? walkPath(path.slice(1), onArrive, cz)
                           : walkPath(path.slice(1), onArrive);
    }
  } else {
    console.log("❌ 無法靠近目標");
  }
}


function faceTowards(gx, gy) {
  const dx = gx - player.x;
  const dy = gy - player.y;
  if (dx === 0 && dy === 0) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    playerFacing = dx > 0 ? "right" : "left";
  } else {
    playerFacing = dy > 0 ? "down" : "up";
  }
  playerFrameIndex = (playerFrameIndex + 1) % 3;
  socket.emit("update_facing", { userId, facing: playerFacing, frame: playerFrameIndex });
}

function closeAllNpcDialogs() {
  const ids = ["shopBox", "sellBox", "forgeBox", "enhanceBox", "dialogBox"];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  }
}

// 共用的狀態更新函式
async function updateStatusPanel() {
  // 向後端請求資料
  socket.emit("get_board_info");

  // 設一個一次性的監聽器（只接一次資料）
  socket.once("board_info", (data) => {
    if (!data || data.error) {
      alert("讀取資料失敗");
      return;
    }

    // ---- 1. 更新基本數值 ----
    const fields = [
      "user_id", "level", "hp", "speed", "max_hp", "max_mp", "total_exp", 
      "money", "land_count", "pickaxe", "attack", "crystal"
    ];
    
    // 簡單的迴圈處理基本欄位，如果你的 ID 命名規則不同，請保留你原本的寫法
    if(document.getElementById("status-id")) document.getElementById("status-id").innerText = data.user_id;
    if(document.getElementById("status-level")) document.getElementById("status-level").innerText = data.level;
    if(document.getElementById("status-hp")) document.getElementById("status-hp").innerText = data.hp;
    if(document.getElementById("status-speed")) document.getElementById("status-speed").innerText = data.speed;
    if(document.getElementById("status-maxhp")) document.getElementById("status-maxhp").innerText = data.max_hp;
	if(document.getElementById("status-maxmp")) document.getElementById("status-maxmp").innerText = data.max_mp;
    if(document.getElementById("status-exp")) document.getElementById("status-exp").innerText = data.total_exp;
    // 這裡保留你原本的運算邏輯
    if(document.getElementById("status-next-exp")) document.getElementById("status-next-exp").innerText = (data.next_exp - data.total_exp);
    if(document.getElementById("status-money")) document.getElementById("status-money").innerText = data.money;
    if(document.getElementById("status-land")) document.getElementById("status-land").innerText = data.land_count;
    if(document.getElementById("status-pickaxe")) document.getElementById("status-pickaxe").innerText = data.pickaxe;
    if(document.getElementById("status-attack")) document.getElementById("status-attack").innerText = data.attack;
    if(document.getElementById("status-crystal")) document.getElementById("status-crystal").innerText = data.crystal;


    // ---- 2. 顯示角色頭像 (你原本的邏輯) ----
    let avatarSpan = document.getElementById("avatarDisplay");
    if (!avatarSpan) {
      const avatarDiv = document.createElement("div");
      // 保持原本樣式
      avatarDiv.innerHTML = `
        <strong>🧍 角色圖：</strong>
        <span id="avatarDisplay" 
          style="display:inline-block; width:48px; height:48px; vertical-align:middle;
          background-image:url('img/actor/Actor1.png');
          background-position:0px 0px;
          background-size:576px 384px;
          border:1px solid #999;
          cursor:pointer;"
          title="點選更換頭像"></span>`;
      document.querySelector(".statusInfoBox").appendChild(avatarDiv);
      avatarSpan = document.getElementById("avatarDisplay");
    }

    const icon = data.icon || "img/actor/Actor1.png";
    const iconNum = parseInt(data.icon_num || 0);
    const isCustomImage = icon.includes("tv/img/");
    const userId = data.user_id;
    
    let bgSize, bgPos;
    if (isCustomImage) {
        bgSize = "144px 192px";
        bgPos = "-48px 0px"; 
    } else {
        bgSize = "576px 384px";
        const col = iconNum % 4;
        const row = Math.floor(iconNum / 4);
        const x = col * 144 + 48;
        const y = row * 192;
        bgPos = `-${x}px -${y}px`;
    }

    avatarSpan.style.backgroundImage = `url('${icon}?t=${new Date().getTime()}')`;
    avatarSpan.style.backgroundPosition = bgPos;
    avatarSpan.style.backgroundSize = bgSize;
    avatarSpan.onclick = () => {
        if(typeof showAvatarSelector === 'function') showAvatarSelector(icon, iconNum, userId);
    };


    // ---- 3. 新增：好友權限設定開關 (Setup Toggle) ----
    let setupDiv = document.getElementById("setupControls");
    if (!setupDiv) {
        setupDiv = document.createElement("div");
        setupDiv.id = "setupControls";
        setupDiv.style.marginTop = "8px";
        setupDiv.style.paddingTop = "8px";
        setupDiv.style.borderTop = "1px dashed #ccc";
        
        // 1. 修改 HTML：增加 allow_friend_dig 的 checkbox
        setupDiv.innerHTML = `
            <div style="font-weight:bold; margin-bottom:4px;">⚙️ 個人設定：</div>
            
            <label style="cursor:pointer; display:flex; align-items:center; user-select:none; margin-bottom:4px;">
                <input type="checkbox" id="allowFriendTileCheckbox" style="margin-right:6px;">
                允許好友修改地形
            </label>

            <label style="cursor:pointer; display:flex; align-items:center; user-select:none;">
                <input type="checkbox" id="allowFriendDigCheckbox" style="margin-right:6px;">
                允許好友挖掘小世界
            </label>
        `;
        document.querySelector(".statusInfoBox").appendChild(setupDiv);

        // 2. 定義通用的切換函式 (避免重複寫 code)
        const toggleSetup = async (key, checkboxId) => {
            const cb = document.getElementById(checkboxId);
            cb.addEventListener("change", async (e) => {
                const isChecked = e.target.checked;
                const val = isChecked ? 1 : 0;
                e.target.disabled = true; // 鎖定避免連點

                try {
                    const formData = new FormData();
                    formData.append("key", key); // 傳入 key (allow_friend_dig 或 allow_friend_tile)
                    formData.append("value", val);

                    const res = await fetch("save_setup.php", { method: "POST", body: formData });
                    const result = await res.json();

                    if (!result.success) {
                        alert("設定失敗：" + result.message);
                        e.target.checked = !isChecked; 
                    }
                } catch (err) {
                    console.error("API Error:", err);
                    e.target.checked = !isChecked;
                } finally {
                    e.target.disabled = false;
                }
            });
        };

        // 3. 綁定兩個開關
        toggleSetup("allow_friend_tile", "allowFriendTileCheckbox");
        toggleSetup("allow_friend_dig",  "allowFriendDigCheckbox");
    }

    // ---- 4. 更新開關狀態 (讀取後端資料) ----
    let setupData = {};
    if (data.setup) {
        if (typeof data.setup === 'string') {
            try { setupData = JSON.parse(data.setup); } catch (e) {}
        } else if (typeof data.setup === 'object') {
            setupData = data.setup;
        }
    }

    // 更新兩個 Checkbox 的顯示狀態
    const cbTile = document.getElementById("allowFriendTileCheckbox");
    if (cbTile) cbTile.checked = (parseInt(setupData.allow_friend_tile) === 1);

    const cbDig = document.getElementById("allowFriendDigCheckbox");
    if (cbDig) cbDig.checked = (parseInt(setupData.allow_friend_dig) === 1);
  });
}


// 點擊狀態按鈕時，打開面板並更新數據
document.getElementById("statusBtn").onclick = async () => {
  const statusPanel = document.getElementById("statusPanel");

  if (statusPanel.style.display === "block") {
    statusPanel.style.display = "none";
  }else{
	await updateStatusPanel();
	statusPanel.style.display = "block";	  
  }

};

(function () {
  const API_BASE = 'rankings.php';       // API 路徑
  const CANVAS_ID = 'gameCanvas';        // ←  Canvas 元素 ID
  const DIALOG_MAX_HEIGHT = '60vh';      // ← 最大高度（可用 px / vh / %）
  const DIALOG_VERTICAL_OFFSET = '-70px';

const rankContent = document.getElementById('rankContent') 
  || document.querySelector('#rankModal #rankContent'); 

  // DOM 元件
  const rankBtn = document.getElementById('rankBtn');
  const rankModal = document.getElementById('rankModal');   // 外層遮罩
  const rankCloseBtn = document.getElementById('rankCloseBtn');
  const rankType = document.getElementById('rankType');
  const rankSearch = document.getElementById('rankSearch');
  const rankPageSize = document.getElementById('rankPageSize');
  const rankRefreshBtn = document.getElementById('rankRefreshBtn');
  const rankPrevBtn = document.getElementById('rankPrevBtn');
  const rankNextBtn = document.getElementById('rankNextBtn');
  const rankPageInfo = document.getElementById('rankPageInfo');
  const rankTotalText = document.getElementById('rankTotalText');
  const rankTableBody = document.querySelector('#rankTable tbody');

  // 內層白框
  const rankDialog =
    document.getElementById('rankDialog') ||
    rankModal.querySelector('.rank-dialog') ||
    rankModal.firstElementChild;

  // 套最大高度
  if (rankDialog) {
    rankDialog.style.maxHeight = DIALOG_MAX_HEIGHT;
    rankDialog.style.overflow = 'auto';
  }

  let state = { page: 1, pageSize: 10, type: 'landlord', q: '' };
  let isOpen = false;

  function positionDialogOverCanvas() {
    if (!rankDialog) return;

    const canvas = document.getElementById(CANVAS_ID);
    if (!canvas) {
      // 找不到畫布就退回全畫面置中
      rankDialog.style.position = 'fixed';
      rankDialog.style.left = '50%';
      rankDialog.style.top = '50%';
      rankDialog.style.transform = `translate(-50%, calc(-50% + ${DIALOG_VERTICAL_OFFSET}))`;
      return;
    }

    const rect = canvas.getBoundingClientRect();

    // 先用 fixed 讓定位不受父層影響
    rankDialog.style.position = 'fixed';

    // 對齊 Canvas 中心
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    // 顯示拿到寬高
    rankDialog.style.left = centerX + 'px';
    rankDialog.style.top = centerY + 'px';
    rankDialog.style.transform = `translate(-50%, calc(-50% + ${DIALOG_VERTICAL_OFFSET}))`;
  }

  function addRepositionListeners() {
    window.addEventListener('resize', positionDialogOverCanvas);
    window.addEventListener('scroll', positionDialogOverCanvas, { passive: true });
  }
  function removeRepositionListeners() {
    window.removeEventListener('resize', positionDialogOverCanvas);
    window.removeEventListener('scroll', positionDialogOverCanvas);
  }

	function onViewportChange() {
	  positionDialogOverCanvas();
	  adjustHeights();
	}

  function openRank() {
    if (!rankModal) return;
    isOpen = true;
    rankModal.style.display = 'block';
	rankModal.style.overflow = 'hidden';   
    positionDialogOverCanvas();
	adjustHeights();
    addRepositionListeners();
    fetchAndRender();
  }

	function adjustHeights() {
	  if (!rankDialog) return;

	  // 以視窗與 Canvas 高度取較小者，再留邊距
	  const canvas = document.getElementById(CANVAS_ID);
	  const rect = canvas ? canvas.getBoundingClientRect() : { height: window.innerHeight };
	  const margin = 32; // 上下邊距
	  const avail = Math.min(rect.height, window.innerHeight) - margin * 2;

	  // 白框最大高度（兩道保險：JS 計算 + CSS 變數）
	  rankDialog.style.maxHeight = Math.max(240, avail) + 'px';
	  rankDialog.style.overflow = 'hidden'; // 白框不滾，由內容滾
	  rankDialog.style.display = 'flex';
	  rankDialog.style.flexDirection = 'column';
	  
	  // 只讓內容區滾動
	  if (rankContent) {
		// 取 header/footer 高度（若有）
		const header = document.getElementById('rankHeader');
		const footer = document.getElementById('rankFooter');
		const headerH = header ? header.offsetHeight : 0;
		const footerH = footer ? footer.offsetHeight : 0;
		const innerPad = 16; // 內距冗餘

		const maxContent = rankDialog.clientHeight - headerH - footerH - innerPad;
		rankContent.style.maxHeight = Math.max(120, maxContent) + 'px';
		rankContent.style.overflow = 'auto';
	  }
	}  

  function closeRank() {
    if (!rankModal) return;
    isOpen = false;
    rankModal.style.display = 'none';
    removeRepositionListeners();
  }

	function fetchAndRender() {
	  const params = new URLSearchParams({
		type: state.type, page: state.page, pageSize: state.pageSize, q: state.q
	  });

	  fetch(`${API_BASE}?${params.toString()}`, { credentials: 'include' })
		.then(r => r.json())
		.then(data => {
		  if (!data.ok) throw new Error(data.message || '排行榜讀取失敗');
		  renderTable(data);
		  requestAnimationFrame(() => { adjustHeights(); positionDialogOverCanvas(); });
		})
		.catch(err => {
		  console.error(err);
		  rankTableBody.innerHTML = `<tr><td colspan="3" style="padding:8px;color:#a00;">讀取失敗：${err.message}</td></tr>`;
		  requestAnimationFrame(() => { adjustHeights(); positionDialogOverCanvas(); });
		});
	}

  function renderTable(data) {
    const startRank = (data.page - 1) * data.pageSize;
    rankTableBody.innerHTML = data.rows.map((row, i) => {
      const rank = startRank + i + 1;
      const name = row.name ?? `玩家#${row.user_id}`;
      const value = row.value ?? 0;
      return `
        <tr>
          <td style="padding:6px; border-bottom:1px solid #f0f0f0;">${rank}</td>
          <td style="padding:6px; border-bottom:1px solid #f0f0f0;">${name}</td>
          <td style="padding:6px; border-bottom:1px solid #f0f0f0; text-align:right;">${value}</td>
        </tr>
      `;
    }).join('');

    const totalPages = Math.max(1, Math.ceil((data.total || 0) / data.pageSize));
    rankPageInfo.textContent = `${data.page} / ${totalPages}`;
    rankTotalText.textContent = `共 ${data.total || 0} 筆`;
    rankPrevBtn.disabled = data.page <= 1;
    rankNextBtn.disabled = data.page >= totalPages;
  }

  // 綁定事件
  if (rankBtn) rankBtn.addEventListener('click', openRank);
  if (rankCloseBtn) rankCloseBtn.addEventListener('click', closeRank);
  if (rankModal) {
    // 點遮罩關閉（避免點擊白框時關掉）
    rankModal.addEventListener('click', (e) => {
      if (e.target === rankModal) closeRank();
    });
  }

  rankType.addEventListener('change', () => { state.type = rankType.value; state.page = 1; fetchAndRender(); });
  rankSearch.addEventListener('input', (e) => { state.q = e.target.value.trim(); state.page = 1; fetchAndRender(); });
  rankPageSize.addEventListener('change', () => { state.pageSize = parseInt(rankPageSize.value, 10) || 20; state.page = 1; fetchAndRender(); });
  rankRefreshBtn.addEventListener('click', () => fetchAndRender());
  rankPrevBtn.addEventListener('click', () => { if (state.page > 1) { state.page--; fetchAndRender(); }});
  rankNextBtn.addEventListener('click', () => { state.page++; fetchAndRender(); });
})();


const CHARACTER_SHEETS = [
  { name: "1", src: "img/actor/Actor1.png" },
  { name: "2", src: "img/actor/Actor2.png" },
  { name: "3", src: "img/actor/Actor3.png" },
  { name: "4", src: "img/actor/People5.png" },
  { name: "5", src: "img/actor/People6.png" },
  // 新增自訂選項，這裡不放 src，因為 src 是動態的
  { name: "自訂", isCustom: true } 
];

function showAvatarSelector(currentIcon, currentIconNum, userId) {
  
  // 1. 建立視窗容器
  const selector = document.createElement("div");
  selector.id = "avatarSelectorModal";
  Object.assign(selector.style, {
    position: "fixed", top: "50%", left: "50%",
    transform: "translate(-50%, -50%)",
    background: "#fff", padding: "20px",
    border: "2px solid #333", zIndex: 999,
    maxHeight: "80vh", overflowY: "auto",
    boxShadow: "0 0 15px rgba(0,0,0,0.5)",
    borderRadius: "8px"
  });

  // 2. 建立分頁按鈕區
  const tabContainer = document.createElement("div");
  Object.assign(tabContainer.style, {
    display: "flex", gap: "10px", marginBottom: "15px", flexWrap: "wrap"
  });

  const sheetGrids = {};

  // 3. 迴圈產生分頁
  CHARACTER_SHEETS.forEach((sheet, sheetIndex) => {
    const tabBtn = document.createElement("button");
    tabBtn.textContent = sheet.name;
    tabBtn.style.padding = "5px 10px";
    tabBtn.style.cursor = "pointer";

    tabBtn.onclick = () => {
      for (const g of Object.values(sheetGrids)) g.style.display = "none";
      sheetGrids[sheetIndex].style.display = "grid";
    };
    tabContainer.appendChild(tabBtn);

    const grid = document.createElement("div");
    Object.assign(grid.style, {
      display: sheetIndex === 0 ? "grid" : "none",
      gridTemplateColumns: "repeat(4, 48px)",
      gap: "10px", marginBottom: "10px"
    });
    sheetGrids[sheetIndex] = grid;

    const avatarElements = [];

    // 產生 0~7 號格子
    for (let i = 0; i < 8; i++) {
      const avatar = document.createElement("div");
      Object.assign(avatar.style, {
        width: "48px", height: "48px",
        border: "1px solid #aaa", borderRadius: "4px",
        cursor: "pointer", position: "relative"
      });

      let targetIconNum = i;
      let saveIconPath = "";

      // === 邏輯分歧：一般 vs 自訂 ===
      if (!sheet.isCustom) {
        // [一般素材]
        const col = i % 4;
        const row = Math.floor(i / 4);
        const x = col * 144 + 48; 
        const y = row * 192;
        
        avatar.style.backgroundImage = `url('${sheet.src}')`;
        avatar.style.backgroundPosition = `-${x}px -${y}px`;
        avatar.style.backgroundSize = "576px 384px";
        saveIconPath = sheet.src;

        const safeCurrentIcon = currentIcon ? String(currentIcon) : "";
        if (safeCurrentIcon.includes(sheet.src) && i == currentIconNum) {
            avatar.style.outline = "3px solid red";
        }
      } else {
        // [自訂圖] 預設狀態
        avatar.style.backgroundColor = '#f0f0f0';
        avatar.title = "點擊前往製作角色"; 
        // 為了方便比對，將 HTML 存為變數
        const emptyHtml = '<span style="font-size:10px; color:#999; display:flex; justify-content:center; align-items:center; height:100%; pointer-events:none;">＋製作</span>';
        avatar.innerHTML = emptyHtml;
        targetIconNum = 0;
      }

      // === 左鍵點擊事件 ===
      avatar.onclick = () => {
        // 如果是自訂分頁 且 內容包含 "製作" (代表沒圖)，開啟製作頁面
        if (sheet.isCustom && (avatar.innerHTML.includes("製作"))) {
            window.open(`tv/maker.php?id=${i}`, '_blank');
            return;
        }

        if (sheet.isCustom) {
            saveIconPath = `tv/img/${userId}/${i}.png`;
        }

        fetch("update_icon.php", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: `user_id=${userId}&icon=${encodeURIComponent(saveIconPath)}&icon_num=${targetIconNum}`
        })
        .then(res => res.json())
        .then(data => {
          if (data.success) {
             if (typeof player !== 'undefined') {
                 player.icon = saveIconPath;
                 player.icon_num = targetIconNum;
             }
             if (typeof players !== 'undefined' && players[userId]) {
                 players[userId].icon = saveIconPath;
                 players[userId].icon_num = targetIconNum;
             }

             socket.emit("player_icon_update", { 
                 userId: userId, 
                 icon: saveIconPath, 
                 icon_num: targetIconNum 
             });
             
             selector.remove();
             updateStatusPanel();
          } else {
            alert("❌ 更新失敗！");
          }
        })
        .catch(() => alert("⚠️ 伺服器連線失敗"));
      };

      avatarElements.push(avatar);
      grid.appendChild(avatar);
    }

    // === 自訂圖讀取與右鍵刪除功能 ===
    if (sheet.isCustom && userId) {
        fetch("tv/get_custom_images.php", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: `user_id=${userId}`
        })
        .then(res => res.json())
        .then(data => {
            if (data.success && data.images) {
                data.images.forEach(index => {
                    if (index >= 0 && index < 8) {
                        const avatar = avatarElements[index];
                        const imgSrc = `tv/img/${userId}/${index}.png?t=${new Date().getTime()}`;
                        
                        // 1. 更新樣式顯示圖片
                        avatar.innerHTML = ""; 
                        avatar.title = "左鍵: 選擇 / 右鍵: 刪除"; // 更新提示
                        avatar.style.backgroundColor = "transparent";
                        avatar.style.backgroundImage = `url('${imgSrc}')`;
                        avatar.style.backgroundPosition = "-48px 0px";
                        avatar.style.backgroundSize = "144px 192px";
                        
                        // 2. 檢查選中狀態
                        const safeCurrentIcon = currentIcon ? String(currentIcon) : "";
                        if (safeCurrentIcon.includes(`tv/img/${userId}/${index}.png`)) {
                            avatar.style.outline = "3px solid red";
                        }

                        // 3. [新增] 右鍵刪除事件
                        avatar.oncontextmenu = (e) => {
                            e.preventDefault(); // 阻止瀏覽器預設右鍵選單

                            if (confirm(`確定要刪除第 ${index} 格的角色圖片嗎？\n(刪除後無法復原)`)) {
                                fetch("tv/delete_custom_image.php", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/x-www-form-urlencoded" },
                                    body: `slot_id=${index}`
                                })
                                .then(res => res.json())
                                .then(delData => {
                                    if (delData.success) {
                                        // 刪除成功，將格子還原為初始狀態
                                        avatar.style.backgroundImage = "none";
                                        avatar.style.backgroundColor = '#f0f0f0';
                                        avatar.style.outline = "none"; // 移除選中框
                                        avatar.title = "點擊前往製作角色";
                                        avatar.innerHTML = '<span style="font-size:10px; color:#999; display:flex; justify-content:center; align-items:center; height:100%; pointer-events:none;">＋製作</span>';
                                        
                                        // 移除右鍵事件 (避免空格子還能按右鍵)
                                        avatar.oncontextmenu = null; 
                                        
                                        alert("🗑️ 角色圖片已刪除");
                                    } else {
                                        alert("❌ 刪除失敗: " + delData.message);
                                    }
                                })
                                .catch(() => alert("⚠️ 伺服器連線失敗"));
                            }
                        };
                    }
                });
            }
        })
        .catch(err => console.error("無法讀取自訂圖片列表", err));
    }

    selector.appendChild(grid);
  });

  const closeBtn = document.createElement("button");
  closeBtn.textContent = "關閉";
  closeBtn.style.marginTop = "10px";
  closeBtn.style.width = "100%";
  closeBtn.onclick = () => selector.remove();

  selector.appendChild(tabContainer);
  CHARACTER_SHEETS.forEach((_, idx) => selector.appendChild(sheetGrids[idx]));
  selector.appendChild(closeBtn);
  document.body.appendChild(selector);
}

let animationTime = 0;
const animationInterval = 500; 
function updatePlayerAnimation() {
  const now = Date.now();

  if (player.x !== playerLastX || player.y !== playerLastY) {
    if (now - animationTime > animationInterval) {
      playerFrameIndex = (playerFrameIndex + 1) % PLAYER_FRAMES;
      animationTime = now;
    }

    // 記錄面向
    if (player.x > playerLastX) playerFacing = "right";
    if (player.x < playerLastX) playerFacing = "left";
    if (player.y > playerLastY) playerFacing = "down";
    if (player.y < playerLastY) playerFacing = "up";

    playerLastX = player.x;
    playerLastY = player.y;
  } else {
    playerFrameIndex = 1; // 不移動就站立
  }
}



(function () {
  let rafId = null;
  let lastDrawTime = 0;
  let running = false;

  function step(timestamp) {
    if (!running) return;
    if (timestamp - lastDrawTime > 30) { // 約 30 FPS
      drawMap();
      updatePlayerAnimation();
      lastDrawTime = timestamp;
    }
    rafId = requestAnimationFrame(step);
  }

  // 對外只掛兩個全域函式
  window.startGameLoop = function () {
    if (running) return;       // 避免重複啟動
    running = true;
    lastDrawTime = 0;
    rafId = requestAnimationFrame(step);
  };

  window.stopGameLoop = function () {
    if (!running) return;
    running = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
})();

// 聊天的程式
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');
let lastChatTime = 0; // 防洗頻

function appendMessage(text) {
    const div = document.createElement('div');
    div.textContent = text;
    div.style.wordWrap = 'break-word';
    div.style.overflowWrap = 'break-word';
    div.style.whiteSpace = 'pre-wrap'; 
    div.style.maxWidth = '100%';       	  
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

sendBtn.addEventListener('click', () => {
  const msg = chatInput.value.trim();
  if (!msg) return;

  // 1. 限制長度
  if (msg.length > 150) {
    appendMessage('[系統] 訊息太長，請縮短後再發送。');
    chatInput.value = '';
    return;
  }

  // 2. 避免大量重複字元
  if (/(.)\1{10,}/.test(msg)) {
    appendMessage('[系統] 訊息包含過多重複字元，已被過濾。');
    chatInput.value = '';
    return;
  }

  // 3. 避免亂碼（非中英文、數字與常用符號太多）
  const normalChars = msg.replace(/[a-zA-Z0-9\u4e00-\u9fa5\s.,!?！？。，、]/g, '');
  if (normalChars.length / msg.length > 0.4) {
    appendMessage('[系統] 訊息疑似亂碼，已被過濾。');
    chatInput.value = '';
    return;
  }

  // 4. 限制發言頻率（2 秒內不得連續發送）
  const now = Date.now();
  if (now - lastChatTime < 2000) {
    appendMessage('[系統] 發言太頻繁，請稍候再試。');
    return;
  }
  lastChatTime = now;

  // === 聊天邏輯 ===
  if (msg.startsWith('/w ')) {
    const parts = msg.split(' ');
    if (parts.length >= 3) {
      const toName = parts[1];
      const messageText = parts.slice(2).join(' ');

      // 依名稱找對應 userId（從 currentOnlineList）
      const target = currentOnlineList.find(u => u.name === toName);
      if (target) {
        socket.emit('chat_private', {
          fromUserId: userId,
          toUserId: target.id,
          message: messageText
        });
        //appendMessage(`[私聊 → ${toName}] ${messageText}`);
      } else {
        appendMessage(`[系統] 找不到玩家：${toName}`);
      }
    } else {
      appendMessage(`[系統] 私聊格式：/w 玩家名稱 訊息內容`);
    }
  } else {
    // 廣播
    window.socket.emit('chat_broadcast', { userId: userId , message: msg });
  }

  chatInput.value = '';
});

chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') sendBtn.click();
});

/*
// 接收聊天訊息，顯示在聊天室視窗
window.socket.on('chat_message', data => {
    // data: { from, message, type }
	const displayName = data.name || data.from;
    appendMessage(`${displayName}: ${data.message}`);
});
*/	

//傳送功能
const teleportBtn  = document.getElementById("teleportBtn");
const teleportMenu = document.getElementById("teleportMenu");

// --- 1. Socket 監聽器 (放在外面，只初始化一次) ---
socket.on("teleportPads", (pads) => {
    const menu = document.getElementById("teleportMenu");
    
    // 清除舊的項目 (建議用 class 區分，避免刪到選單標題或關閉按鈕)
    document.querySelectorAll(".tp-item-container").forEach(el => el.remove());

    if (pads.length === 0) {
        const noData = document.createElement("div");
        noData.className = "tp-item-container";
        noData.textContent = "暫無傳送陣資料";
        noData.style.padding = "10px";
        menu.appendChild(noData);
        return;
    }

    pads.forEach(pad => {
	// ✅ 新增這一段：如果 portal 是字串，就把它轉成物件
		if (typeof pad.portal === 'string') {
			try {
				pad.portal = JSON.parse(pad.portal);
			} catch (e) {
				pad.portal = null;
			}
		}		
        // 容器：放按鈕 + 編輯圖示
        const container = document.createElement("div");
        container.className = "tp-item-container";
		Object.assign(container.style, {
				display: "flex",
				alignItems: "center",     // 垂直置中
				margin: "2px 0",          // 縮小上下外距
				width: "100%"
			});

        // A. 傳送按鈕
        const btn = document.createElement("button");
        btn.className = "tpPadBtn";
        const portalName = pad.portal?.name || `傳送陣 (${pad.x}, ${pad.y}, ${pad.z})`;
        btn.textContent = `🌀 ${portalName}`;
		Object.assign(btn.style, {
				flex: "1",
				height: "24px",           // ✅ 強制設為跟上方按鈕差不多的高度
				padding: "0 8px",         // ✅ 歸零上下內距，只留左右
				fontSize: "13px",         // 稍微縮小字體更精緻
				textAlign: "left",
				cursor: "pointer",
				display: "flex",
				alignItems: "center",
				border: "1px solid #ccc", // 確保邊框統一
				backgroundColor: "#f9f9f9"
			});
        
        btn.onclick = () => {
            socket.emit("teleport_request", { 
                userId, 
                type: "teleporter",
                x: pad.x, y: pad.y, z: pad.z 
            });
            teleportMenu.style.display = "none";
            if (typeof loadBoardInfo === "function") loadBoardInfo();
        };

        // B. 編輯按鈕
		const editBtn = document.createElement("button");
		editBtn.innerHTML = "✏️";
		editBtn.title = "修改名稱";

		Object.assign(editBtn.style, {
				width: "24px",            // ✅ 寬高設為跟按鈕一樣矮
				height: "24px",
				padding: "0",             // ✅ 徹底移除 Padding
				marginLeft: "4px",
				fontSize: "12px",
				cursor: "pointer",
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				flexShrink: "0",
				border: "1px solid #ccc",
				backgroundColor: "#f9f9f9"
			});
        
        editBtn.onclick = (e) => {
            e.stopPropagation();
            const currentName = pad.portal?.name || "";
            const newName = prompt("請輸入傳送陣名稱：", currentName);
            
            // 如果使用者有點擊取消，newName 會是 null
            if (newName !== null) {
                socket.emit("updateTeleportName", { 
                    userId, x: pad.x, y: pad.y, z: pad.z, newName: newName.trim() 
                });
            }
        };

        container.appendChild(btn);
        container.appendChild(editBtn);
        menu.appendChild(container);
    });
});

socket.on("updateNameSuccess", () => {
    // 不要用 .click()，直接要求 Server 給新清單就好
    // 這樣選單就不會被關掉，且會自動執行渲染邏輯
    socket.emit("getTeleportPads", { userId });
});

teleportBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    // 切換顯示狀態
    if (teleportMenu.style.display === "block") {
        teleportMenu.style.display = "none";
        return;
    }

    // 更新介面狀態 (如離開小世界按鈕)
    if (typeof updateExitSmallWorldButton === "function") updateExitSmallWorldButton();

    // 定位邏輯：以 Canvas 中心點為基準
    const rect = canvas.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    teleportMenu.style.position = "fixed";
    teleportMenu.style.left = `${centerX}px`;
    teleportMenu.style.top = `${centerY}px`;
    teleportMenu.style.transform = "translate(-50%, -50%)"; // 確保真正居中
    teleportMenu.style.display = "block";

    // 紀錄當前座標
    teleportMenu.dataset.gx = player.x;
    teleportMenu.dataset.gy = player.y;
    teleportMenu.dataset.gz = player.z ?? 0;

    // 向 Server 請求最新的傳送陣列表
    socket.emit("getTeleportPads", { userId });
});


const exitSmallWorldBtn = document.getElementById("exitSmallWorldBtn");

// 在遊戲循環或 drawMap 後呼叫這個函式更新按鈕狀態
function updateExitSmallWorldButton() {
  if (player.z > 0) {
    exitSmallWorldBtn.style.display = "inline-block"; // 顯示
  } else {
    exitSmallWorldBtn.style.display = "none"; // 隱藏
  }
}

// 點擊事件
exitSmallWorldBtn.addEventListener("click", () => {
  if (player.z > 0) {
    socket.emit("exit_small_world");
	teleportMenu.style.display = "none";
  } else {
    socket.emit("popup", { message: "❌ 你不在小世界" });
  }
});


// 點擊外部關閉選單
document.addEventListener("click", (e) => {
  if (!teleportMenu.contains(e.target) && e.target !== teleportBtn) {
    teleportMenu.style.display = "none";
  }
});


document.getElementById("tpOwnedBtn").addEventListener("click", () => {
  if (!confirm("確定要花費 50 金幣傳送到我的領土？")) return;
  socket.emit("teleport_request", { userId, type: "owned" });
  teleportMenu.style.display = "none";
  loadBoardInfo();
});

document.getElementById("tpCenterBtn").addEventListener("click", () => {
  if (!confirm("確定要花費 50 金幣傳送到世界中心？")) return;
  socket.emit("teleport_request", { userId, type: "center" });
  teleportMenu.style.display = "none";
  loadBoardInfo();
});	

document.getElementById("tpnewdigBtn").addEventListener("click", () => {
  if (!confirm("確定要傳送到開墾區？(免費傳送)")) return;
  socket.emit("teleport_request", { userId, type: "newdig" });
  teleportMenu.style.display = "none";
  loadBoardInfo();
});	

// 綁定三年級專屬傳送按鈕
document.getElementById("tpGrade3Btn").addEventListener("click", () => {
  if (!confirm("確定要傳送到三年級集合區嗎？(非三年級將無法傳送)")) return;
  socket.emit("teleport_request", { userId, type: "grade3" });
  teleportMenu.style.display = "none";
  loadBoardInfo();
});


//顯示領土範圍功能
window.highlightMyLand = window.highlightMyLand ?? false;

// *** 新增：供 maker.php 呼叫的刷新函式 ***
window.refreshAvatarList = function() {
    const modal = document.getElementById("avatarSelectorModal");
    const avatarDisplay = document.getElementById("avatarDisplay");

    // 1. 如果選單開著，先關閉它
    if (modal) {
        modal.remove();
    }

    // 2. 自動模擬點擊頭像 -> 觸發 showAvatarSelector -> 重新 Fetch 圖片列表
    if (avatarDisplay) {
        // 稍微延遲 100ms 讓關閉動畫順暢點，這會自動重新打開選單並讀取新圖
        setTimeout(() => {
            avatarDisplay.click();
            // 自動切換到最後一個分頁 (通常是自訂分頁) 的邏輯比較複雜，
            // 這裡我們先單純重新打開，讓玩家自己點「自訂」比較保險。
        }, 100);
    }
};
