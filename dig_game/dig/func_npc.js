let npcs = [];	//NPC
const npcImages = new Map();

socket.on("npc_updated", (npc) => {
  const index = npcs.findIndex(n => n.id === npc.id);
  let needPreload = false;

  if (index >= 0) {
    // 檢查舊資料與新資料的圖片路徑是否不同
    if (npcs[index].img !== npc.img) {
      needPreload = true; 
    }
    // 更新陣列中的資料
    npcs[index] = npc;
  } else {
    // 全新的 NPC 加入
    npcs.push(npc);
    needPreload = true;
  }
  if (needPreload) {
    // 小技巧：原本是把整個 npcs 陣列丟進去，現在我們只要丟 [npc] 這個包含單一物件的陣列
    // 這樣 preload 裡面的 for...of 迴圈就只要跑 1 次，效能極佳！
    preloadNPCImages([npc]);
  }
  // 觸發節流版本的畫面更新
  scheduleDrawMap(npc.z);
});

socket.on("npc_removed_broadcast", ({ id }) => {
  npcs = npcs.filter(n => n.id !== id);
  scheduleDrawMap();
});

// 監聽 NPC 離開/消失事件 (針對陣列結構修正)
socket.on("npc_left", ({ id }) => {

  const index = npcs.findIndex(n => n.id == id);
  if (index !== -1) {
    npcs.splice(index, 1);
    scheduleDrawMap();
  }
});

// 用來暫存各個怪物的累積傷害
const petDamageBuffer = {}; 

socket.on("pet_attack", ({ petId, monsterId, damage, x, y, z }) => {
  // 1. 基本檢查：樓層與怪物是否存在
  const currentZ = player.z ?? 0;
  const targetZ = z ?? 0;
  if (currentZ !== targetZ) return;

  const monster = monsters[monsterId];
  if (!monster) return;

  // ------------------------------------------------
  // 🚀 新增：設定寵物衝刺動畫資料
  // ------------------------------------------------
  // 在 npcs 陣列中找到這隻寵物 (注意: id 可能是字串或數字，用 == 比較保險)
  const pet = npcs.find(n => n.id == petId);
  
  if (pet) {
    // 給寵物掛上動畫物件，繪圖引擎 (drawMap) 會讀取這個來改變繪製位置
    pet.dashAnim = {
      startTime: Date.now(),     // 動畫開始時間
      duration: 150,             // 單程時間 (毫秒)：越小衝越快，建議 150~200
      startX: pet.x,             // 起點 (寵物當前位置)
      startY: pet.y,             
      targetX: monster.x,        // 目標 (怪物位置)
      targetY: monster.y,
      phase: 'in',               // 狀態: 'in'(衝進去) -> 'out'(跳回來)
      hasHit: false              // 標記是否已觸發打擊點 (給繪圖迴圈用)
    };
  }

  // ==========================================
  // 🔢 傷害加總邏輯 (Buffer System)
  // ==========================================
  if (!petDamageBuffer[monsterId]) {
    
    petDamageBuffer[monsterId] = {
      totalDamage: damage,
      timer: setTimeout(() => {

        // 再次檢查怪物是否存在
        if (monsters[monsterId]) {
          const m = monsters[monsterId];
          if (!m.damageEvents) m.damageEvents = [];

          m.damageEvents.push({
            start: Date.now(),
            damage: petDamageBuffer[monsterId].totalDamage, // 取出加總值
            color: "#FFD700",  // 金色
            stroke: "#000000", // 黑色描邊
            offsetX: 15        // 往右偏一點
          });
        }

        delete petDamageBuffer[monsterId];
        
      }, 100) 
    };

  } else {
    // 累積傷害
    petDamageBuffer[monsterId].totalDamage += damage;
  }
});


const walkFrames = [0, 1, 2, 1];  

setInterval(() => {
  for (const npc of npcs) {
    if (npc.can_move === 1) {
      // 只有 can_move=1 的 NPC 會播放走路動畫
      npc.animStep = (npc.animStep + 1) % walkFrames.length;
      npc.frame = walkFrames[npc.animStep];
    } else {
      // can_move=0 的 NPC 永遠用站立幀（通常是 frame 1）
      npc.frame = 1;
      npc.animStep = 0;
    }
  }

}, 200);  // 播放速度

function preloadNPCImages(npcs) {
  for (const npc of npcs) {
    // 加上 npc.img 的存在性檢查，避免 undefined 錯誤
    if (npc.img && !npcImages.has(npc.img)) {
      const img = new Image();
      // 替換為節流版本的畫圖，避免多張圖片載入時引發重繪風暴
      img.onload = () => scheduleDrawMap(); 
      img.src = npc.img;
      npcImages.set(npc.img, img);
    }
  }
}

socket.on("npc_move", ({ id, x, y, z, facing }) => {
  const npc = npcs.find(n => n.id === id);
  if (npc) {
    npc.x = x;
    npc.y = y;
    npc.z = (typeof z !== "undefined") ? z : npc.z ?? 0; // 沒給 z 時用原值或 0
    if (facing) npc.facing = facing;
    drawMap();
  }
});

/**
 * 通用移除 NPC 函式 (整合版)
 * @param {Object} npc - NPC 物件
 * @param {Object} options - 選項設定 { confirmMsg, button, originalBtnText }
 */
function dismissNpc(npc, options = {}) {
    // 1. 設定確認訊息 (如果沒傳，就用預設的)
    const defaultMsg = `確定要解雇 ${npc.name} 嗎？此動作無法復原。`;
    const confirmMsg = options.confirmMsg || defaultMsg;

    if (!confirm(confirmMsg)) return;

    // 2. 處理按鈕狀態 (如果有傳入按鈕 DOM)
    if (options.button) {
        options.button.disabled = true;
        options.button.innerText = "處理中...";
    }

    // 3. 發送請求
    fetch("dismiss_npc.php", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            npc_id: npc.id,
            user_id: window.userId || "" // 防呆
        })
    })
    .then(res => res.text()) // 先轉文字，避免 PHP 報錯導致 JSON 解析失敗看不到錯誤
    .then(text => {
        try {
            return JSON.parse(text);
        } catch (e) {
            console.error("Server Error:", text);
            throw new Error("伺服器回應格式錯誤");
        }
    })
    .then(res => {
        if (res.success) {
            // --- 成功處理 ---
            const msg = `❌ 已放生/解雇 ${npc.name}，退回 ${res.refund} 個水晶！`;
            
            // 顯示訊息 (相容你的 showPopupMessage 或 alert)
            if (typeof showPopupMessage === "function") {
                showPopupMessage(msg, { type: "success" });
            } else {
                alert(msg);
            }

            // --- 關鍵：從本地記憶體移除 (相容 Map 與 Array) ---
            if (npcs instanceof Map) {
                // 新架構：npcs 是 Map
                const key = "n_" + npc.id;
                if (npcs.has(key)) npcs.delete(key);
            } else if (Array.isArray(npcs)) {
                // 舊架構：npcs 是 Array
                npcs = npcs.filter(n => n.id !== npc.id);
            }

            // --- 更新畫面 ---
            if (typeof drawMap === "function") drawMap();

            // --- 通知 Socket ---
            if (typeof socket !== "undefined") {
                socket.emit("npc_removed", { id: npc.id });
            }

            // --- 關閉所有可能的介面 ---
            if (typeof closeModal === "function") closeModal(); // 舊的
            if (typeof closeEnhance === "function") closeEnhance(); // 新的寵物/強化介面
            if (typeof closeShop === "function") closeShop();
            if (typeof closeForge === "function") closeForge();

        } else {
            // --- 失敗處理 ---
            const errMsg = "⚠️ " + res.message;
            if (typeof showPopupMessage === "function") {
                showPopupMessage(errMsg, { type: "error" });
            } else {
                alert(errMsg);
            }
            
            // 恢復按鈕
            if (options.button) {
                options.button.disabled = false;
                options.button.innerText = options.originalBtnText || "再試一次";
            }
        }
    })
    .catch(err => {
        console.error(err);
        alert("❌ 連線錯誤，請檢查網路或 F12 Console");
        // 恢復按鈕
        if (options.button) {
            options.button.disabled = false;
            options.button.innerText = options.originalBtnText || "再試一次";
        }
    });
}

let dialogPages = [];
let currentPage = 0;
let typingIndex = 0;
let typingInterval = null;
let isTyping = false; 

function showNpcDialog(name, text, npc) {
  const box = document.getElementById("dialogBox");
  const canvas = document.getElementById("gameCanvas");

  const boxWidth = canvas.clientWidth - 60;
  const boxHeight = canvas.clientHeight / 3 - 50;
  box.style.width = boxWidth + "px";
  box.style.height = boxHeight + "px";

  const rect = canvas.getBoundingClientRect();
  box.style.left = rect.left + 10 + "px";
  box.style.top = rect.top + 10 + "px";

  document.getElementById("dialogName").textContent = name;

  // 🔸 分頁處理：依行數分頁
  dialogPages = splitTextIntoPagesByLineCount(text, 5);  // 每頁最多 5 行
  currentPage = 0;

  // 設定 NPC 頭像
  const faceImg = document.getElementById("dialogFace");
  const faceFile = npc.img.replace("img/actor", "img/faces");
  faceImg.src = faceFile;
  faceImg.style.objectPosition = `-${npc.icon_x * 144}px -${npc.icon_y * 144}px`;

  box.style.display = "block";
  renderDialogPageWithTyping();
}

// 🔸 渲染一頁：逐字顯示
function renderDialogPageWithTyping() {
  const text = dialogPages[currentPage] || "";
  const dialogText = document.getElementById("dialogText");
  dialogText.innerHTML = "";

  typingIndex = 0;
  clearInterval(typingInterval);
  isTyping = true; // ✅ 開始打字

  const replacedText = text.replace(/\n/g, "<br>");
  const chars = [...replacedText];

  typingInterval = setInterval(() => {
    typingIndex++;
    dialogText.innerHTML = chars.slice(0, typingIndex).join("");

    if (typingIndex >= chars.length) {
      clearInterval(typingInterval);
      typingInterval = null;
      isTyping = false; // ✅ 打字完成

      if (currentPage < dialogPages.length - 1) {
        dialogText.innerHTML += `<div style="position: absolute; right: 10px; bottom: 10px; color: gray;">▶ 點擊繼續</div>`;
      }
    }
  }, 25);
}


// 🔸 點擊切換頁面（或跳過打字）
document.getElementById("dialogBox").onclick = () => {
  if (isTyping) {

    clearInterval(typingInterval);
    typingInterval = null;
    isTyping = false;

    const fullText = dialogPages[currentPage] || "";
    document.getElementById("dialogText").innerHTML =
      fullText.replace(/\n/g, "<br>") +
      (currentPage < dialogPages.length - 1
        ? `<div style="position: absolute; right: 10px; bottom: 10px; color: gray;">▶ 點擊繼續</div>`
        : "");
    return;
  }

  if (currentPage < dialogPages.length - 1) {
    currentPage++;
    renderDialogPageWithTyping();
  } else {
    document.getElementById("dialogBox").style.display = "none";
  }
};


// 🔸 關閉按鈕
document.getElementById("dialogCloseBtn").onclick = (e) => {
  e.stopPropagation();
  document.getElementById("dialogBox").style.display = "none";
};

// 🔸 分頁函式
function splitTextIntoPagesByLineCount(text, maxLines = 5, maxLineLength = 80) {
  const lines = [];
  const rawLines = text.split("\n");

  for (const rawLine of rawLines) {
    let buffer = "";
    let len = 0;

    for (let i = 0; i < rawLine.length; i++) {
      const ch = rawLine[i];
      const charCode = ch.charCodeAt(0);
      const charLen = charCode > 255 ? 2 : 1;  // 中文或全形字為 2，其他為 1

      if (len + charLen > maxLineLength) {
        lines.push(buffer);
        buffer = ch;
        len = charLen;
      } else {
        buffer += ch;
        len += charLen;
      }
    }

    if (buffer) lines.push(buffer);
  }

  // 分頁
  const pages = [];
  for (let i = 0; i < lines.length; i += maxLines) {
    const page = lines.slice(i, i + maxLines).join("<br>");
    pages.push(page);
  }

  return pages;
}

function openNpcShop(npc) {
  fetch("get_npc_info.php", {
    method: "POST",
    body: new URLSearchParams({ npc_id: npc.id })
  })
  .then(res => res.json())
  .then(async data => {
    if (!data.success) {
      alert("❌ 無法讀取商店設定");
      return;
    }

    const npcData = data.npc;
    let config;
    try {
      config = JSON.parse(npcData.message);
    } catch (e) {
      alert("❌ 商店設定錯誤！");
      return;
    }

    const { items, rate } = config;
    if (!Array.isArray(items)) return;

    // ✅ 強制使用水晶碎片
    const currency = 20;
    const cur = "💎";
    const currency_name = "水晶碎片";

    let shopTitle = "玩家 " + npcData.user_id;
    let showEditBtn = false;

    if (npcData.can_move === 0) {
      if (npcData.user_id) {
        const ownerId = Number(npcData.user_id);
        if (playerNames.has(ownerId)) {
          shopTitle = playerNames.get(ownerId);
        }
        if (ownerId === window.userId) {
          showEditBtn = true;
        }
      }
    }

    // 一次讀取背包
    const invRes = await fetch(`get_items.php?type=all&user_id=${userId}`).then(r => r.json());
    const inventory = (invRes.success && Array.isArray(invRes.items)) ? invRes.items : [];

    // ✅ rarity=0 的商品不顯示在購買清單
    const renderBuyList = () => items.map(id => {
      const item = itemNameMap[id];
      if (!item) return "";
      if (Number(item.rarity) <= 0) return ""; // 不可購買
      const price = item.rarity * 10 + rate;
      const iconHtml = renderItemIcon(item.icon);
      return `
        <div class="shop-item">
          <div class="shop-info">
            ${iconHtml}
            <span>${item.name} - ${cur}${price}</span>
          </div>
          <div class="qty-selector" data-item-id="${item.id}">
            <button class="qty-minus" type="button">−</button>
            <input class="qty-input" id="buyQty-${item.id}" value="1" readonly />
            <button class="qty-plus" type="button">+</button>
          </div>
          <button onclick="buyItem(${npcData.id}, ${item.id}, ${currency})">購買</button>
        </div>
      `;
    }).join("");

    // ✅ rarity=0 不顯示在賣出清單
    const renderSellList = () => items.map(id => {
      const item = itemNameMap[id];
      if (!item) return "";
      if (Number(item.rarity) <= 0) return ""; // 不可賣
      const inv = inventory.find(i => i.item_id === id);
      if (!inv || inv.count <= 0) return "";
      const price = item.rarity * 9;
      const iconHtml = renderItemIcon(item.icon);
      return `
        <div class="sell-item" data-item-id="${item.id}" data-price="${price}" data-max="${inv.count}">
          <div class="sell-info">
            ${iconHtml}
            <span>${item.name} × ${inv.count} <br> ${cur}${price}/個</span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <div class="qty-selector">
              <button class="qty-minus" type="button">−</button>
              <input class="qty-input" type="text" value="1" readonly />
              <button class="qty-plus" type="button">＋</button>
            </div>
            <span class="total-price">${cur}${price}</span>
            <button class="sell-btn">賣出</button>
          </div>
        </div>
      `;
    }).join("");

    const shopBox = document.getElementById("shopBox");

    shopBox.innerHTML = `
      <div id="shopHeader" style="display:flex;justify-content:space-between;align-items:center;">
        <h3>🛒 ${shopTitle} 的商店</h3>
        <div id="shopHeaderButtons">
          ${showEditBtn ? `<button onclick="openNpcEditor(${npcData.id})">✏️ 編輯商店</button>` : ""}
          <button onclick="closeShop()">關閉</button>
        </div>
      </div>
      <div class="shop-tabs">
        <button class="tab-btn active" data-tab="buy">📥 購買</button>
        <button class="tab-btn" data-tab="sell">📦 賣出</button>
      </div>
      <div id="tab-buy" class="tab-content active">${renderBuyList() || "<p>目前沒有可購買的物品</p>"}</div>
      <div id="tab-sell" class="tab-content">${renderSellList() || "<p>沒有可賣出的物品</p>"}</div>
    `;

    // Tab 切換
    shopBox.querySelectorAll(".tab-btn").forEach(btn => {
      btn.onclick = () => {
        shopBox.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        shopBox.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
        btn.classList.add("active");
        shopBox.querySelector(`#tab-${btn.dataset.tab}`).classList.add("active");
      };
    });

    // 綁定賣出功能（局部更新）
    const bindSellButtons = () => {
      shopBox.querySelectorAll(".sell-item").forEach(itemEl => {
        const price = parseInt(itemEl.dataset.price);
        const max = parseInt(itemEl.dataset.max);
        const itemId = parseInt(itemEl.dataset.itemId);
        const minusBtn = itemEl.querySelector(".qty-minus");
        const plusBtn = itemEl.querySelector(".qty-plus");
        const input = itemEl.querySelector(".qty-input");
        const totalPrice = itemEl.querySelector(".total-price");
        const sellBtn = itemEl.querySelector(".sell-btn");
        let qty = 1;

        const updateDisplay = () => {
          input.value = qty;
          totalPrice.textContent = cur + (price * qty);
        };
        minusBtn.onclick = () => { if (qty > 1) { qty--; updateDisplay(); } };
        plusBtn.onclick = () => { if (qty < max) { qty++; updateDisplay(); } };

        sellBtn.onclick = () => {
          fetch("sell_item.php", {
            method: "POST",
            body: new URLSearchParams({
              user_id: userId,
              item_id: itemId,
              count: qty,
              currency 
            })
          })
          .then(res => res.json())
          .then(async data => {
            if (data.success) {
              const got = (typeof data.total_price === "number") ? data.total_price : (price * qty);
              showPopupMessage(`✅ 賣出成功，獲得 ${cur}${got}`);

              const invRes2 = await fetch(`get_items.php?type=all&user_id=${userId}`).then(r => r.json());
              const inventory2 = (invRes2.success && Array.isArray(invRes2.items)) ? invRes2.items : [];
              inventory.splice(0, inventory.length, ...inventory2);
              const sellTab = shopBox.querySelector("#tab-sell");
              sellTab.innerHTML = renderSellList() || "<p>沒有可賣出的物品</p>";
              bindSellButtons();
              loadBoardInfo();
            } else {
              showPopupMessage(`❌ ${data.message}`);
            }
          });
        };
      });
    };
    bindSellButtons();

    const canvas = document.getElementById("gameCanvas");
    const rect = canvas.getBoundingClientRect();
    shopBox.style.left = (rect.left + window.scrollX + 2) + "px";
    shopBox.style.top = (rect.top + window.scrollY + 2) + "px";
    shopBox.style.display = "block";

    loadBoardInfo();
  });
}




// 簡化 Icon 渲染
function renderItemIcon(iconData) {
  let icon = null;

  if (typeof iconData === "string") {
    try {
      icon = JSON.parse(iconData);
    } catch (e) {
      console.warn("❗ icon JSON 格式錯誤：", iconData);
      return "";
    }
  } else if (typeof iconData === "object" && iconData !== null) {
    icon = iconData;
  }

  if (icon?.src) {
    const size = 32;
    const bgX = -(icon.col || 0) * size;
    const bgY = -(icon.row || 0) * size;
    return `<div style="
      width:${size}px;
      height:${size}px;
      background-image: url('${icon.src}');
      background-position: ${bgX}px ${bgY}px;
      background-repeat: no-repeat;
      image-rendering: pixelated;
      display:inline-block;
    "></div>`;
  }

  return "";
}






function sellItem(itemId, price) {
  fetch("sell_item.php", {
    method: "POST",
    body: new URLSearchParams({
      user_id: userId,
      item_id: itemId,
      price: price
    })
  })
  .then(res => res.json())
  .then(data => {
    if (data.success) {
      showPopupMessage("✅ 賣出成功，獲得 💎" + price);
      refreshInventory();
      openNpcShop(currentNpc); // 重新載入商店	  
    } else {
      showPopupMessage("❌ " + data.message);
    }
  });
}


async function openNpcEditor(npcId) {
  const res = await fetch("get_npc_info.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ npc_id: npcId })
  }).then(r => r.json());

  if (!res.success) {
    alert(res.message);
    return;
  }

  const npc = res.npc;

  // 根據 NPC 類型選擇不同編輯器
  if (npc.type === "shop") {
    editNpcShop(npc);
  } else if (npc.type === "forge") {
    editNpcForge(npc);
  } else if (npc.type === "enhance") {
    editNpcEnhance(npc);
  } else {
    alert(`❌ 這個 NPC (${npc.name}) 沒有對應的編輯器 (type=${npc.type})`);
  }
}

// 建立 NPC 商店編輯介面
let currentEditingNpc = null;

async function editNpcShop(npc) {
  currentEditingNpc = npc;

  // 解析商店設定
  let config = {};
  if (typeof npc.message === "string") {
    try {
      config = JSON.parse(npc.message);
    } catch (e) {
      alert("❌ 商店設定格式錯誤");
      return;
    }
  } else {
    config = npc.message ?? {};
  }

  // 初始化商店資料
  currentEditingNpc.items = config.items ?? [];
  const rate = config.rate ?? 0;
  const currency = config.currency ?? 20;
  const earn = config.earn ?? 0;
  const level = config.level ?? 1;
  const maxItems = level === 1 ? 4 : (level === 2 ? 8 : 12);

  // NPC 圖示裁切
  const TILE_SIZE = 48;
  const iconsPerCharX = 3;
  const iconsPerCharY = 4;
  const offsetX = npc.icon_x * iconsPerCharX * TILE_SIZE + TILE_SIZE;
  const offsetY = npc.icon_y * iconsPerCharY * TILE_SIZE;

  const container = document.createElement("div");
  container.style.padding = "10px";
  container.innerHTML = `
    <h3>🛠️ 編輯商店</h3>
    <label>商店等級：${level}</label>（上限 ${maxItems} 件商品）
    <br><br>
    <label>價格稅金：</label>
    <input type="number" id="shopRateInput" value="${rate}" style="width:60px" /> (0 ~ 50)
    <br><br>
    <label>商店圖示：</label>
    <div id="selectedIconPreview"
      style="
        width:${TILE_SIZE}px;
        height:${TILE_SIZE}px;
        display:inline-block;
        vertical-align:middle;
        background-image: url('${npc.img}');
        background-position: -${offsetX}px -${offsetY}px;
        background-repeat: no-repeat;
        image-rendering: pixelated;
        cursor: pointer;
      "
      title="點擊更換圖示"
    ></div>
    <br><br>
    <label>販售商品：</label>
    <div id="shopItemsList" style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;"></div>
    <button id="addShopItemBtn">➕ 新增商品</button>
    <br><br>
    <button id="upgradeShopBtn">⬆️ 升級商店 (5藍水晶)</button><br><br>
    <button id="collectEarningsBtn">💰 收取營利 (${earn} 水晶)</button>
    <br><br>
    <button id="saveShopBtn">💾 儲存</button>
    <br><br>
    <button id="dismissNpcBtn" style="background-color:#b33;color:#fff;">🗑️ 解雇NPC</button>		
    <button onclick="closeModal()">❌ 關閉</button>
  `;
  showModal(container);

	let itemNameMap = {}; // 全局儲存ID->名稱

	async function initShopItems() {
	  // 先抓道具清單
	  const res = await fetch("get_item_list.php");
	  const itemData = await res.json();
	  if (!itemData || !Array.isArray(itemData)) return alert("無法取得道具清單！");

	  // 建立全局對應表
	  itemData.forEach(item => itemNameMap[item.id] = item.name);

	  // 取得後再渲染商店商品列表
	  renderItems();
	}

	initShopItems(); // 頁面載入時先執行
	

	const shopItemsList = document.getElementById("shopItemsList");
	// 設定為 flex 容器，允許換行
	shopItemsList.style.display = "flex";
	shopItemsList.style.flexWrap = "wrap";
	shopItemsList.style.gap = "4px"; // 物品間距	
	
	function renderItems() {
	  shopItemsList.innerHTML = "";
	  currentEditingNpc.items.forEach(id => {
		const name = itemNameMap[id] ?? `#${id}`;
		const div = document.createElement("div");
		div.textContent = name;
		div.style.padding = "2px 4px";
		div.style.border = "1px solid #ccc";
		div.style.cursor = "pointer";
		div.style.flex = "0 0 calc(20% - 4px)"; // 每行 4 個
		div.title = "點擊移除";
		div.onclick = () => {
		  const idx = currentEditingNpc.items.indexOf(id);
		  if (idx >= 0) currentEditingNpc.items.splice(idx, 1);
		  renderItems();
		};
		shopItemsList.appendChild(div);
	  });
	}

	// -------------------------
	// 新增商品按鈕
	document.getElementById("addShopItemBtn").onclick = async () => {
	  if (currentEditingNpc.items.length >= maxItems) {
		alert("已達商店等級上限商品數量！");
		return;
	  }

	  // 取得所有道具資料
	  const res = await fetch("get_item_list.php");
	  const itemData = await res.json();
	  if (!itemData || !Array.isArray(itemData)) return alert("無法取得道具清單！");

	  // 過濾已經加入商店的道具
	  const available = itemData.filter(i => !currentEditingNpc.items.includes(i.id));
	  if (!available.length) return alert("沒有可選的道具了！");

	  // 🔹 建立文字選擇器
	  const selector = document.createElement("div");
	  selector.style.position = "fixed";
	  selector.style.left = "50%";
	  selector.style.top = "50%";
	  selector.style.transform = "translate(-50%, -50%)";
	  selector.style.backgroundColor = "#222";
	  selector.style.color = "#fff";
	  selector.style.padding = "10px";
	  selector.style.border = "2px solid #888";
	  selector.style.zIndex = 9999;
	  selector.style.maxHeight = "400px";
	  selector.style.overflowY = "auto";
	  selector.style.minWidth = "200px";

	  // 🔹 建立關閉按鈕
	  const closeBtn = document.createElement("div");
	  closeBtn.textContent = "✖ 關閉";
	  closeBtn.style.textAlign = "right";
	  closeBtn.style.cursor = "pointer";
	  closeBtn.style.fontWeight = "bold";
	  closeBtn.style.marginBottom = "8px";
	  closeBtn.onclick = () => {
		document.body.removeChild(selector);
	  };
	  selector.appendChild(closeBtn);

	  // 🔹 加入可選道具
	  available.forEach(item => {
		const btn = document.createElement("div");
		btn.style.padding = "4px 8px";
		btn.style.cursor = "pointer";
		btn.style.borderBottom = "1px solid #444";
		btn.textContent = item.name;
		btn.title = `#${item.id} ${item.name}`;
		btn.onclick = () => {
		  currentEditingNpc.items.push(item.id);
		  document.body.removeChild(selector);
		  renderItems(); // 更新商品列表
		};
		selector.appendChild(btn);
	  });

	  document.body.appendChild(selector);
	};


  // 解雇 NPC
  document.getElementById("dismissNpcBtn").onclick = () => dismissNpc(npc);



  // 點擊圖示更換
  document.getElementById("selectedIconPreview").onclick = () => {
    showSimpleNpcSelector((img, iconX, iconY) => {
      currentEditingNpc.img = img;
      currentEditingNpc.icon_x = iconX;
      currentEditingNpc.icon_y = iconY;
      const offsetX = iconX * 3 * 48 + 48;
      const offsetY = iconY * 4 * 48;
      const preview = document.getElementById("selectedIconPreview");
      preview.style.backgroundImage = `url('${img}')`;
      preview.style.backgroundPosition = `-${offsetX}px -${offsetY}px`;
    }, currentEditingNpc.img);
  };

  // 升級商店
  document.getElementById("upgradeShopBtn").onclick = () => upgradeNpcShop(npc.id);

  // 收取營利
  document.getElementById("collectEarningsBtn").onclick = async () => {
    const res = await fetch("npc_collect_earn.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ npc_id: npc.id })
    }).then(r => r.json());

    if (res.success) {
      showPopupMessage(`✅ 成功收取 ${res.amount} 水晶碎片`, { type: "success" });
      loadBoardInfo();
      refreshInventory();
      try {
        const cfg = JSON.parse(currentEditingNpc.message || "{}");
        cfg.earn = 0;
        currentEditingNpc.message = JSON.stringify(cfg);
      } catch (e) {
        console.warn("❗ 無法更新 earn 狀態", e);
      }
      document.getElementById("collectEarningsBtn").innerText = `💰 收取營利 (0 水晶)`;
    } else {
      showPopupMessage(`❌ ${res.message}`, { type: "error" });
    }
  };

	// 儲存商店
	document.getElementById("saveShopBtn").onclick = () => {
	  saveNpcShop(npc.id);
	  closeShop(); // 儲存後關閉商店介面
	};

}

// 儲存編輯後商店
function saveNpcShop(npcId) {
  const rate = parseInt(document.getElementById("shopRateInput").value);

  // 🔁 先取得原 message
  let oldMessage = {};
  try {
    oldMessage = JSON.parse(currentEditingNpc.message || "{}");
  } catch (e) {
    console.warn("❗ 原始 message 解析失敗", e);
  }

  // 🔧 更新內容
  const newMessage = {
    ...oldMessage,
    rate,
    earn: oldMessage.earn ?? 0,
    currency: oldMessage.currency ?? 20,
    items: currentEditingNpc.items ?? [], // ✅ 使用 currentEditingNpc.items
    level: oldMessage.level ?? 1
  };

  // ✅ 發送儲存請求
  fetch("npc_shop_save.php", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      npc_id: npcId,
      message: JSON.stringify(newMessage),
      img: currentEditingNpc.img,
      icon_x: currentEditingNpc.icon_x,
      icon_y: currentEditingNpc.icon_y
    })
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        let message = "✅ 商店資料已儲存";  
        if (data.warning) message = `️${data.warning}<br><br>✅ 商店資料已儲存`;

        // 更新本地 npcs
        const updatedNpc = data.npc;
        const index = npcs.findIndex(n => n.id === updatedNpc.id);
        if (index >= 0) {
          updatedNpc.frame = npcs[index].frame;
          updatedNpc.facing = npcs[index].facing;
          updatedNpc.animStep = npcs[index].animStep;
          npcs[index] = updatedNpc;
        } else {
          updatedNpc.frame = 1;
          updatedNpc.facing = "down";
          updatedNpc.animStep = 0;
          npcs.push(updatedNpc);
        }

        // 更新編輯狀態
        currentEditingNpc.message = updatedNpc.message;
        currentEditingNpc.img = updatedNpc.img;
        currentEditingNpc.icon_x = updatedNpc.icon_x;
        currentEditingNpc.icon_y = updatedNpc.icon_y;

        socket.emit("npc_update", updatedNpc);
        showPopupMessage(message);
        closeModal();
        scheduleDrawMap();
      } else {
        alert("❌ 儲存失敗: " + data.message);
      }
    });
}



function upgradeNpcShop(npcId) {
  fetch("npc_shop_upgrade.php", {
    method: "POST",
    body: new URLSearchParams({
      user_id: window.userId,
      npc_id: npcId
    })
  })
    .then(res => res.json())
    .then(res => {
      if (res.success) {
        showPopupMessage("✅ 商店升級成功，已新增商品！");
        refreshInventory?.();

        // 🔁 正確方式：使用 POST 再抓一次最新 npc 資料
        fetch("get_npc_info.php", {
          method: "POST",
          body: new URLSearchParams({ npc_id: npcId })
        })
          .then(r => r.json())
          .then(data => {
            if (data.success) {
              closeShop();
              openNpcShop(data.npc); // ✅ 傳入最新 NPC 設定
			  refreshInventory();
            } else {
              showPopupMessage("❌ 無法重新載入商店資料", { type: "error" });
            }
          });
      } else {
        showPopupMessage(res.message || "❌ 升級失敗", { type: "error" });
      }
    });
}



function showSimpleNpcSelector(onSelect, imgSrc = "img/actor/People1.png") {
  const TILE_SIZE = 48;
  const CHAR_PER_ROW = 4;  // 每行4角色
  const CHAR_PER_COL = 2;  // 每列2角色
  const ICONS_X = 3;       // 每角色橫向3格
  const ICONS_Y = 4;       // 每角色縱向4格

  const overlay = document.createElement("div");
  overlay.style.position = "fixed";
  overlay.style.top = "0";
  overlay.style.left = "0";
  overlay.style.width = "100vw";
  overlay.style.height = "100vh";
  overlay.style.background = "rgba(0,0,0,0.5)";
  overlay.style.display = "flex";
  overlay.style.justifyContent = "center";
  overlay.style.alignItems = "center";
  overlay.style.zIndex = "9999";

  const container = document.createElement("div");
  container.style.position = "relative";
  container.style.background = "#fff";
  container.style.padding = "20px";
  container.style.borderRadius = "8px";

  const closeBtn = document.createElement("button");
  closeBtn.innerText = "✖";
  closeBtn.style.position = "absolute";
  closeBtn.style.top = "5px";
  closeBtn.style.right = "5px";
  closeBtn.style.fontSize = "16px";
  closeBtn.style.background = "transparent";
  closeBtn.style.border = "none";
  closeBtn.style.cursor = "pointer";
  closeBtn.style.color = "#333";
  closeBtn.title = "關閉";
  closeBtn.onclick = () => document.body.removeChild(overlay);
  container.appendChild(closeBtn);

  const grid = document.createElement("div");
  grid.style.display = "grid";
  grid.style.gridTemplateColumns = "repeat(4, 1fr)";
  grid.style.gap = "10px";

  // 4列 × 2行，共8角色
  for (let y = 0; y < CHAR_PER_COL; y++) {
    for (let x = 0; x < CHAR_PER_ROW; x++) {
      const offsetX = x * ICONS_X * TILE_SIZE; // 不要額外 + TILE_SIZE
      const offsetY = y * ICONS_Y * TILE_SIZE;

      const div = document.createElement("div");
      div.style.width = TILE_SIZE + "px";
      div.style.height = TILE_SIZE + "px";
      div.style.backgroundImage = `url('${imgSrc}')`;
      div.style.backgroundPosition = `-${offsetX}px -${offsetY}px`;
      div.style.backgroundRepeat = "no-repeat";
      div.style.imageRendering = "pixelated";
      div.style.cursor = "pointer";
      div.title = `角色 x:${x}, y:${y}`;
      div.onclick = () => {
        // 回傳正確的 icon_x / icon_y
        onSelect(imgSrc, x, y);
        document.body.removeChild(overlay);
      };

      grid.appendChild(div);
    }
  }

  container.appendChild(grid);
  overlay.appendChild(container);
  document.body.appendChild(overlay);
}












function showModal(contentElement) {
  let modalBg = document.getElementById("modalBackground");
  if (!modalBg) {
    modalBg = document.createElement("div");
    modalBg.id = "modalBackground";
    modalBg.style.position = "fixed";
    modalBg.style.top = 0;
    modalBg.style.left = 0;
    modalBg.style.width = "100%";
    modalBg.style.height = "100%";
    modalBg.style.background = "rgba(0,0,0,0.3)";
    modalBg.style.zIndex = 999;
    document.body.appendChild(modalBg);
  } else {
    modalBg.innerHTML = "";
    modalBg.style.display = "block";
  }

  const modal = document.createElement("div");
  modal.style.background = "white";
  modal.style.padding = "20px";
  modal.style.borderRadius = "10px";
  modal.style.boxShadow = "0 0 10px rgba(0,0,0,0.3)";
  modal.style.position = "absolute";
  modal.style.zIndex = 1000;

  modal.appendChild(contentElement);
  modalBg.appendChild(modal);

  // ✅ 將彈窗定位在 canvas 中央
  const canvas = document.querySelector("canvas");
  if (canvas) {
    const rect = canvas.getBoundingClientRect();
    modal.style.left = rect.left + rect.width / 2 - modal.offsetWidth / 2 + "px";
    modal.style.top = rect.top + rect.height / 2 - modal.offsetHeight / 2 + "px";

    // 等待內容渲染完成後再微調
    setTimeout(() => {
      modal.style.left = rect.left + rect.width / 2 - modal.offsetWidth / 2 + "px";
      modal.style.top = rect.top + rect.height / 2 - modal.offsetHeight / 2 + "px";
    }, 10);
  }
}


function closeModal() {
  const modalBg = document.getElementById("modalBackground");
  if (modalBg) modalBg.style.display = "none";
}



function closeShop() {
  document.getElementById("shopBox").style.display = "none";
  document.getElementById("sellBox").style.display = "none";
}

function buyItem(a, b, c) {
  // 相容兩種呼叫：
  // 1) buyItem(npcId, itemId)
  // 2) buyItem(event, npcId, itemId)
  let evt, npcId, itemId;
  if (a && typeof a.preventDefault === "function") {
    evt = a; npcId = b; itemId = c;
  } else {
    npcId = a; itemId = b;
  }

  // 讀數量（預設 1）
  const qtyInput = document.getElementById(`buyQty-${itemId}`);
  let count = parseInt(qtyInput?.value || "1", 10);
  if (!Number.isFinite(count) || count <= 0) {
    showPopupMessage("❌ 請輸入有效的購買數量", { type: "error" });
    return;
  }
  if (count > 99) count = 99; // 與後端一致

  const btn = evt?.currentTarget instanceof HTMLElement ? evt.currentTarget : null;
  if (btn) btn.disabled = true;

  fetch("buy_item.php", {
    method: "POST",
    body: new URLSearchParams({
      user_id: window.userId,
      npc_id: npcId,
      item_id: itemId,
      count: count
    })
  })
    .then(res => res.json())
    .then(res => {
      if (res.success) {
        const CURRENCY_META = { 20: { symbol: "💎" }, 1: { symbol: "🪓" } };
        const cur = CURRENCY_META[res.currency]?.symbol || "💰";
        const got = typeof res.total_price === "number" ? res.total_price : 0;

        showPopupMessage(res.message || `✅ 購買成功，共購買 ${count} 個（花費 ${cur}${got}）`);
        refreshInventory?.();
        openNpcShop({ id: npcId }); // 重新載入商店
      } else {
        showPopupMessage(res.message || "❌ 購買失敗", { type: "error" });
      }
    })
    .catch(err => {
      showPopupMessage("❌ 發生錯誤：" + err, { type: "error" });
    })
    .finally(() => {
      if (btn) btn.disabled = false;
    });
}




async function openNpcForge(npc) {
  // 1) 先取權威資料；若失敗就用呼叫者帶進來的 npc
  let npcData = npc;
  try {
    const res = await fetch("get_npc_info.php", {
      method: "POST",
      body: new URLSearchParams({ npc_id: npc.id })
    }).then(r => r.json());

    if (res && res.success && res.npc) {
      npcData = res.npc;
    }
  } catch (_) {}

  // 2) 解析設定
  let config;
  try {
    config = typeof npcData.message === "string" ? JSON.parse(npcData.message) : npcData.message || {};
  } catch (e) {
    alert("❌ 鍛造師設定錯誤！");
    return;
  }

  const { items, currency, rate } = config || {};
  if (!Array.isArray(items)) return;

  // 3) 從後端查詢這些 forge_id 的配方資料
  let recipes = [];
  try {
    const res = await fetch("get_forge_recipes.php", {
      method: "POST",
      body: new URLSearchParams({ ids: JSON.stringify(items ?? []) })
    }).then(r => r.json());

    if (res && res.success && Array.isArray(res.recipes)) {
      recipes = res.recipes;
    }
  } catch (e) {
    console.warn("鍛造配方讀取失敗", e);
  }

  if (!recipes.length) recipes = [];

  // 4) 標題與是否顯示「編輯」按鈕
  let forgeTitle = "玩家 "+ npcData.user_id;
  let showEditBtn = false;

  if (npcData.can_move === 0) {
    if (npcData.user_id) {
      const ownerId = Number(npcData.user_id);
      if (playerNames.has(ownerId)) forgeTitle = playerNames.get(ownerId);
      if (ownerId === window.userId) showEditBtn = true;
    }
  }

  // 5) 生成鍛造清單（依 items 順序排列）
  const itemOrder = items ?? [];
  const recipesMap = new Map();
  recipes.forEach(r => recipesMap.set(r.forge_id, r));

  const html = itemOrder.length
    ? itemOrder.map(forgeId => {
        const recipe = recipesMap.get(forgeId);
        if (!recipe) return "";

        const targetItem = itemNameMap[recipe.forge_id] || { name: "未知道具" };
        const iconHtml = renderItemIcon(targetItem.icon);

        let materialsHtml = "";
        try {
          const materials = JSON.parse(recipe.use_item);
          materialsHtml = Object.entries(materials)
            .map(([itemId, count]) => {
              const materialItem = itemNameMap[itemId] || { name: "未知材料" };
              return `<li>${materialItem.name} × ${count}</li>`;
            })
            .join("");
        } catch (e) {
          materialsHtml = "<li>❌ 配方資料錯誤</li>";
        }

        return `
          <div class="forge-item">
            <div class="forge-info">
              <strong class="forge-title" style="cursor:pointer;">
                ${iconHtml} ${targetItem.name}
              </strong>
              <div class="forge-details" style="display:none; margin-left:10px;">
                <ul>${materialsHtml}</ul>
                <ul>製作費： 💎 ${rate} 水晶碎片</ul>
              </div>
            </div>
            <button onclick="forgeItem(${recipe.forge_id})">鍛造</button>
          </div>
        `;
      }).join("")
    : `<div style="color:#aaa;padding:10px;">這個鍛造師的雇主還沒決定要讓他鍛造什麼</div>`;

  // 6) 渲染 UI
  const forgeBox = document.getElementById("forgeBox");
  forgeBox.innerHTML = `
    <div id="forgeHeader" style="display:flex;justify-content:space-between;align-items:center;">
      <h3>⚒️ ${forgeTitle} 的鍛造工坊</h3>
      <div id="forgeHeaderButtons">
        <button onclick="closeForge()">關閉</button>
      </div>
    </div>
    <div class="forge-items">${html}</div>
  `;

  if (showEditBtn) {
    const editBtn = document.createElement("button");
    editBtn.textContent = "✏️ 編輯工坊";
    editBtn.onclick = () => openNpcEditor(npcData.id);
    document.getElementById("forgeHeaderButtons").prepend(editBtn);
  }

  // 7) 綁定 toggle 詳細材料事件
  forgeBox.querySelectorAll(".forge-title").forEach(el => {
    el.addEventListener("click", () => {
      const details = el.nextElementSibling;
      if (details) {
        details.style.display = details.style.display === "none" ? "block" : "none";
      }
    });
  });

  forgeBox.style.display = "block";
}




// 鍛造按鈕
function forgeItem(forgeId) {
  fetch("forge_item.php", {
    method: "POST",
    body: new URLSearchParams({
      user_id: userId,
      forge_id: forgeId
    })
  })
  .then(res => res.json())
  .then(data => {
    if (data.success) {
      showPopupMessage(`✅ 鍛造成功，獲得 ${data.item_name}`, { duration: 1000 });	
      loadBoardInfo();   // 更新玩家資訊（包含水晶碎片數）
      refreshInventory(); // 更新背包
    } else {
      showPopupMessage(`❌ ${data.message}`);
    }
  });
}

function closeForge(){
	forgeBox.style.display = "none";
}


let currentEditingForge = null;

async function editNpcForge(npc) {
  currentEditingForge = npc;

  // 解析設定
  let config = {};
  if (typeof npc.message === "string") {
    try {
      config = JSON.parse(npc.message);
    } catch (e) {
      alert("❌ 工坊設定格式錯誤");
      return;
    }
  } else {
    config = npc.message ?? {};
  }

  // 預設設定
  const items = config.items ?? [];
  const rate = config.rate ?? 0;
  const earn = config.earn ?? 0;
  const level = config.level ?? 1;
  const maxItems = level === 1 ? 4 : (level === 2 ? 8 : 12);

  // 計算圖示預覽
  const TILE_SIZE = 48;
  const offsetX = npc.icon_x * 3 * TILE_SIZE + TILE_SIZE;
  const offsetY = npc.icon_y * 4 * TILE_SIZE;

  // 建立主介面
  const container = document.createElement("div");
  container.style.padding = "10px";
  container.innerHTML = `
    <h3>⚒️ 編輯鍛造工坊</h3>
    <label>工坊等級：${level}</label>（上限 ${maxItems} 種鍛造道具）
    <br><br>
    <label>稅金設定：</label>
    <input type="number" id="forgeRateInput" value="${rate}" style="width:60px" /> (0 ~ 50)
    <br><br>
    <label>工坊圖示：</label>
    <div id="forgeIconPreview"
      style="
        width:${TILE_SIZE}px;height:${TILE_SIZE}px;
        display:inline-block;vertical-align:middle;
        background-image:url('${npc.img}');
        background-position:-${offsetX}px -${offsetY}px;
        background-repeat:no-repeat;image-rendering:pixelated;
        cursor:pointer;
      "
      title="點擊更換圖示"
    ></div>
    <br><br>

    <label>可鍛造道具：</label>
    <div id="forgeItemsList" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;"></div>
    <button id="addForgeItemBtn">➕ 新增可鍛造道具</button>

    <br><br>
    <button id="upgradeForgeBtn">⬆️ 升級工坊 (5黃水晶)</button><br><br>
    <button id="collectForgeEarningsBtn">💰 收取營利 (${earn} 水晶)</button>
    <br><br>
    <button id="saveForgeBtn">💾 儲存</button>
    <br><br>
    <button id="dismissForgeNpcBtn" style="background-color:#b33;color:#fff;">🗑️ 解雇NPC</button>
    <button onclick="closeModal()">❌ 關閉</button>
  `;

  showModal(container);

  // 解雇按鈕
  document.getElementById("dismissForgeNpcBtn").onclick = () => dismissNpc(npc);

  // 更換圖示
  document.getElementById("forgeIconPreview").onclick = () => {
    showSimpleNpcSelector((img, iconX, iconY) => {
      currentEditingForge.img = img;
      currentEditingForge.icon_x = iconX;
      currentEditingForge.icon_y = iconY;

      const offsetX = iconX * 3 * 48 + 48;
      const offsetY = iconY * 4 * 48;
      const preview = document.getElementById("forgeIconPreview");
      preview.style.backgroundImage = `url('${img}')`;
      preview.style.backgroundPosition = `-${offsetX}px -${offsetY}px`;
    }, currentEditingForge.img);
  };

  // 收取營利
  document.getElementById("collectForgeEarningsBtn").onclick = async () => {
    const res = await fetch("npc_collect_earn.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ npc_id: npc.id })
    }).then(r => r.json());

    if (res.success) {
      showPopupMessage(`✅ 成功收取 ${res.amount} 水晶碎片`, { type: "success" });
      loadBoardInfo();
      refreshInventory();

      try {
        const cfg = JSON.parse(currentEditingForge.message || "{}");
        cfg.earn = 0;
        currentEditingForge.message = JSON.stringify(cfg);
      } catch (e) {
        console.warn("❗ 無法更新 earn 狀態", e);
      }
      document.getElementById("collectForgeEarningsBtn").innerText = `💰 收取營利 (0 水晶)`;
    } else {
      showPopupMessage(`❌ ${res.message}`, { type: "error" });
    }
  };

  // 初始化 forgeItemsList
  const forgeItemsList = document.getElementById("forgeItemsList");

  function renderForgeItems() {
    forgeItemsList.innerHTML = "";
    (currentEditingForge.items ?? []).forEach(id => {
      const name = forgeItemMap[id] ?? `#${id}`;
      const div = document.createElement("div");
      div.textContent = name;
      div.style.padding = "2px 4px";
      div.style.border = "1px solid #ccc";
      div.style.cursor = "pointer";
      div.style.flex = "0 0 calc(20% - 4px)";
      div.title = "點擊移除";
      div.onclick = () => {
        const idx = currentEditingForge.items.indexOf(id);
        if (idx >= 0) currentEditingForge.items.splice(idx, 1);
        renderForgeItems();
      };
      forgeItemsList.appendChild(div);
    });
  }

  let forgeItemMap = {}; // forge_id → 道具名稱

  // 初始化道具資料
	async function initForgeItems() {
	  const res = await fetch("get_forge_item_list.php");
	  const data = await res.json();

	  if (!data.success || !Array.isArray(data.items)) {
		return alert("❌ 無法取得鍛造道具清單");
	  }

	  // 正確使用 forge_id
	  data.items.forEach(it => forgeItemMap[it.forge_id] = it.name);
	  currentEditingForge.items = config.items ?? [];
	  renderForgeItems();
	}


  await initForgeItems();

  // 新增鍛造道具
  document.getElementById("addForgeItemBtn").onclick = async () => {
    if (currentEditingForge.items.length >= maxItems) {
      alert("已達工坊等級上限鍛造數量！");
      return;
    }

	const res = await fetch("get_forge_item_list.php");
	const data = await res.json();
	if (!data.success || !Array.isArray(data.items)) {
	  return alert("❌ 無法取得鍛造清單");
	}

	const available = data.items.filter(i => !currentEditingForge.items.includes(i.forge_id));
	if (!available.length) return alert("沒有可選的鍛造項目！");

    const selector = document.createElement("div");
    selector.style.position = "fixed";
    selector.style.left = "50%";
    selector.style.top = "50%";
    selector.style.transform = "translate(-50%, -50%)";
    selector.style.backgroundColor = "#222";
    selector.style.color = "#fff";
    selector.style.padding = "10px";
    selector.style.border = "2px solid #888";
    selector.style.zIndex = 9999;
    selector.style.maxHeight = "400px";
    selector.style.overflowY = "auto";
    selector.style.minWidth = "200px";

    const closeBtn = document.createElement("div");
    closeBtn.textContent = "✖ 關閉";
    closeBtn.style.textAlign = "right";
    closeBtn.style.cursor = "pointer";
    closeBtn.style.fontWeight = "bold";
    closeBtn.style.marginBottom = "8px";
    closeBtn.onclick = () => document.body.removeChild(selector);
    selector.appendChild(closeBtn);

	available.forEach(item => {
	  const btn = document.createElement("div");
	  btn.textContent = item.name;
	  btn.onclick = () => {
		currentEditingForge.items.push(item.forge_id);
		document.body.removeChild(selector);
		renderForgeItems();
	  };
	  selector.appendChild(btn);
	});

    document.body.appendChild(selector);
  };

  // 升級工坊
  document.getElementById("upgradeForgeBtn").onclick = () => upgradeNpcForge(npc.id);

  // 儲存工坊
  document.getElementById("saveForgeBtn").onclick = async () => {
	  await saveNpcForge(npc.id);     // 呼叫儲存
	  closeForge();                    // 儲存後自動關閉鍛造視窗
  };
  
  
}


// 儲存設定
function saveNpcForge(npcId) {
  const rate = parseInt(document.getElementById("forgeRateInput").value) || 0;

  let oldMessage = {};
  try {
    oldMessage = JSON.parse(currentEditingForge.message || "{}");
  } catch (e) {}

  const newMessage = {
    ...oldMessage,
    rate,
    earn: oldMessage.earn ?? 0,
    currency: oldMessage.currency ?? 20,
    level: oldMessage.level ?? 1,
    items: currentEditingForge.items ?? []
  };

  fetch("npc_forge_save.php", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      npc_id: npcId,
      message: JSON.stringify(newMessage),
      img: currentEditingForge.img,
      icon_x: currentEditingForge.icon_x,
      icon_y: currentEditingForge.icon_y
    })
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        showPopupMessage("✅ 鍛造工坊設定已儲存");
        const updatedNpc = data.npc;
        const idx = npcs.findIndex(n => n.id === updatedNpc.id);
        if (idx >= 0) {
          updatedNpc.frame = npcs[idx].frame;
          updatedNpc.facing = npcs[idx].facing;
          updatedNpc.animStep = npcs[idx].animStep;
          npcs[idx] = updatedNpc;
        } else npcs.push(updatedNpc);
        socket.emit("npc_update", updatedNpc);
        scheduleDrawMap();
        closeModal();
      } else alert("❌ 儲存失敗：" + data.message);
    });
}


// 升級工坊 (比照商店)
async function upgradeNpcForge(npcId) {
  const res = await fetch("npc_forge_upgrade.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ npc_id: npcId })
  }).then(r => r.json());

  if (res.success) {
    showPopupMessage("✅ 工坊升級成功！");
    refreshInventory();

    const info = await fetch("get_npc_info.php", {
      method: "POST",
      body: new URLSearchParams({ npc_id: npcId })
    }).then(r => r.json());

    if (info.success) {
      closeModal();
      editNpcForge(info.npc);
    } else {
      showPopupMessage("❌ 無法重新載入工坊資料", { type: "error" });
    }
  } else {
    showPopupMessage(`❌ ${res.message}`, { type: "error" });
  }
}


// 建立或取得 enhanceBox
if (!document.getElementById("enhanceBox")) {
  const box = document.createElement("div");
  box.id = "enhanceBox";
  box.style.display = "none";
  document.body.appendChild(box);
}

function closeEnhance() {
  document.getElementById("enhanceBox").style.display = "none";
}

function openNpcEnhance(npc) {
  fetch("get_npc_info.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ npc_id: npc.id })
  })
    .then(r => r.json())
    .then(res => {
      if (!res.success) {
        alert(res.message || "❌ 無法讀取 NPC");
        return;
      }
      const freshNpc = res.npc;
      renderNpcEnhance(freshNpc);  // 用最新資料開啟強化師
    });
}

function renderNpcEnhance(npc) {
  let config;
  try {
    config = JSON.parse(npc.message);
  } catch (e) {
    alert("❌ 強化師設定錯誤！");
    return;
  }

  
  const maxlv = config.maxlv || 3;
  const enhanceLevel = (maxlv - 2) > 0 ? (maxlv - 2) : 1;	

  fetch("get_player_equips.php")
    .then(res => res.json())
    .then(data => {
      if (!data.items || !Array.isArray(data.items)) {
        alert("❌ 無法讀取玩家裝備");
        return;
      }

      let enhanceTitle = "玩家 " + npc.user_id;
      let showEditBtn = false;

		if (npc.can_move === 0) {
		  if (npc.user_id) {
			const ownerId = Number(npc.user_id);
			if (playerNames.has(ownerId)) {
			  enhanceTitle = playerNames.get(ownerId);
			}
			if (ownerId === window.userId) {
			  showEditBtn = true;
			}
		  }
		}

	const chanceMap = {1:1,2:1,3:1,4:2,5:3,6:6,7:12,8:25,9:50,10:100};

	const html = data.items.map(item => {
	  const effect = JSON.parse(item.default_effect || "{}");
	  const extra = item.extra_data ? JSON.parse(item.extra_data) : {};
	  const enhanceLv = extra.enhance ? extra.enhance : 0;
	  const displayName = (enhanceLv > 0 ? `+${enhanceLv}` : "") + item.name;
	  const iconHtml = renderItemIcon(JSON.stringify(item.icon));

	  if (!("atk" in effect) && !("maxhp" in effect)) return "";

	  const crystalText = "atk" in effect ? "紫水晶 ×1" : "綠水晶 ×1";
	  const materialText = `需要：💎 ${config.rate} 水晶碎片 + 🧊 ${crystalText}`;

	  const nextLv = enhanceLv + 1;
	  const successRate = nextLv > 10 ? 100 : Math.min(Math.round(100 / (chanceMap[nextLv] || 1)), 100);

	  if (enhanceLv >= maxlv) {
		return `
		  <div class="forge-item">
			<div class="forge-line">
			  <span class="forge-name">${iconHtml} ${displayName}</span><br>
			  <span class="forge-status">已達強化上限 (+${maxlv})</span><br>
			  <span class="forge-material" style="flex-basis:100%;">${materialText}</span>
			</div>
		  </div>
		`;
	  }

	  return `
		<div class="forge-item">
		  <div class="forge-line">
			<span class="forge-name">${iconHtml} ${displayName}</span><br>
			<span class="forge-status">強化到 +${nextLv} (成功率 ${successRate}%)</span><br>
			<span class="forge-material" style="flex-basis:100%;">${materialText}</span>
		  </div>
		  <button class="enhance-btn" data-id="${item.id}">強化</button>
		</div>
	  `;
	}).join("");



      const enhanceBox = document.getElementById("enhanceBox");
      enhanceBox.innerHTML = `
        <div id="enhanceHeader" style="display:flex;justify-content:space-between;align-items:flex-start;">
          <div>
            <h3 class="enhance-title">✨ ${enhanceTitle} 的強化師</h3>
          </div>
          <div id="enhanceHeaderButtons" style="flex-shrink:0;">
            <button onclick="closeEnhance()">關閉</button>
          </div>
        </div>
        <div class="enhance-info">
          等級 <strong>${enhanceLevel}</strong> · 最大強化能力 <strong>+${maxlv}</strong><br>
          🛠️ 請將要強化的裝備，裝備於身上
        </div>
        <div class="forge-items">${html}</div>
      `;


      if (showEditBtn) {
        const editBtn = document.createElement("button");
        editBtn.textContent = "✏️ 編輯強化師";
        editBtn.onclick = () => openNpcEditor(npc.id);
        document.getElementById("enhanceHeaderButtons").prepend(editBtn);
      }

      enhanceBox.querySelectorAll(".enhance-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const res = await fetch("npc_enhance.php", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              item_id: btn.dataset.id,
              npc_id: npc.id
            })
          }).then(r => r.json());

          if (!res.success) {
			showPopupMessage(`強化失敗：${res.error}`,{ type: "error" });  
            return;
          }
          if (res.result === "success") {
			showPopupMessage(`成功強化為 +${res.level}${res.name || ""}`);  
          } else {
			showPopupMessage(`強化失敗，裝備保持 +${res.level}`,{ type: "error" });  
          }
          refreshInventory();
		  loadBoardInfo();
          openNpcEnhance(npc); // 重新打開，用最新資料
        });
      });

      enhanceBox.style.display = "block";
    });
}



let currentEditingEnhance = null;

function editNpcEnhance(npc) {
  let config;
  currentEditingEnhance = npc;

  // 確保 npc.message 是物件
  if (typeof npc.message === "string") {
    try {
      config = JSON.parse(npc.message);
    } catch (e) {
      alert("❌ 強化師設定格式錯誤");
      return;
    }
  } else {
    config = npc.message ?? {};
  }

  const maxlv = config.maxlv ?? 3;
  const rate = config.rate ?? 10;
  const earn = config.earn ?? 0;

  // 正確計算圖示位置（使用 icon_x, icon_y）
  const TILE_SIZE = 48;
  const iconsPerCharX = 3;  // 每角色橫向3幀
  const iconsPerCharY = 4;  // 每角色縱向4方向
  const offsetX = npc.icon_x * iconsPerCharX * TILE_SIZE + TILE_SIZE; // 取中間幀
  const offsetY = npc.icon_y * iconsPerCharY * TILE_SIZE;             // 正面方向

  const container = document.createElement("div");
  container.style.padding = "10px";
  container.innerHTML = `
    <h3>✨ 編輯強化師</h3>
    <label>強化費用 (水晶碎片)：</label>
    <input type="number" id="enhanceRateInput" value="${rate}" style="width:60px" min="0" />
    <br><br>
    <label>強化師圖示：</label>
    <div id="enhanceIconPreview"
      style="
        width:${TILE_SIZE}px; height:${TILE_SIZE}px;
        display:inline-block; vertical-align:middle;
        background-image:url('${npc.img}');
        background-position:-${offsetX}px -${offsetY}px;
        background-repeat:no-repeat; image-rendering:pixelated;
        cursor:pointer;
      "
      title="點擊更換圖示"
    ></div>
    <br><br>
    <button id="upgradeEnhanceBtn">⬆️ 升級強化師 (5紅水晶)</button><br><br>
    <button id="collectEnhanceEarningsBtn">💰 收取營利 (${earn} 水晶)</button>
    <br><br>
    <button onclick="saveNpcEnhance(${npc.id})">💾 儲存</button>
	<br><br>
	<button id="dismissEnhanceNpcBtn" style="background-color:#b33;color:#fff;">🗑️ 解雇NPC</button>
    <button onclick="closeModal()">❌ 關閉</button>
  `;

  showModal(container);

  // 解雇按鈕事件
  document.getElementById("dismissEnhanceNpcBtn").onclick = () => dismissNpc(currentEditingEnhance);

  // 點擊圖示切換
  document.getElementById("enhanceIconPreview").onclick = () => {
    showSimpleNpcSelector((img, iconX, iconY) => {
      currentEditingEnhance.img = img;
      currentEditingEnhance.icon_x = iconX;
      currentEditingEnhance.icon_y = iconY;

      const offsetX = iconX * 3 * 48 + 48;  // 中間幀
      const offsetY = iconY * 4 * 48;       // 正面方向

      const preview = document.getElementById("enhanceIconPreview");
      preview.style.backgroundImage = `url('${img}')`;
      preview.style.backgroundPosition = `-${offsetX}px -${offsetY}px`;
    }, currentEditingEnhance.img);
  };

  // 升級強化師
  document.getElementById("upgradeEnhanceBtn").onclick = () => {
    upgradeNpcEnhance(npc.id);
  };

  // 收取營利
  document.getElementById("collectEnhanceEarningsBtn").onclick = async () => {
    const res = await fetch("npc_collect_earn.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ npc_id: npc.id })
    }).then(r => r.json());

    if (res.success) {
      showPopupMessage(`✅ 成功收取 ${res.amount} 水晶碎片`, { type: "success" });
      loadBoardInfo();
      refreshInventory();

      try {
        const cfg = JSON.parse(currentEditingEnhance.message || "{}");
        cfg.earn = 0;
        currentEditingEnhance.message = JSON.stringify(cfg);
      } catch (e) {
        console.warn("❗ 無法更新 earn 狀態", e);
      }

      const btn = document.getElementById("collectEnhanceEarningsBtn");
      if (btn) btn.innerText = `💰 收取營利 (0 水晶)`;
    } else {
      showPopupMessage(`❌ ${res.message}`, { type: "error" });
    }
  };
}



function upgradeNpcEnhance(npcId) {
  fetch("npc_enhance_upgrade.php", {
    method: "POST",
    body: new URLSearchParams({
      user_id: window.userId,
      npc_id: npcId
    })
  })
    .then(res => res.json())
    .then(res => {
      if (res.success) {
        showPopupMessage("✅ 強化師升級成功！最大強化能力提升", { type: "success" });
        refreshInventory?.();

        // 再抓一次最新 NPC 資料更新畫面
        fetch("get_npc_info.php", {
          method: "POST",
          body: new URLSearchParams({ npc_id: npcId })
        })
          .then(r => r.json())
          .then(data => {
            if (data.success) {
              openNpcEnhance(data.npc); // 重新開啟最新資料
              refreshInventory();
            } else {
              showPopupMessage("❌ 無法重新載入強化師資料", { type: "error" });
            }
          });
      } else {
        showPopupMessage(res.message || "❌ 升級失敗", { type: "error" });
      }
    });
}


function saveNpcEnhance(npcId) {
  const rate = parseInt(document.getElementById("enhanceRateInput").value) || 10;

  // 先抓舊 message
  let oldMessage = {};
  try {
    oldMessage = JSON.parse(currentEditingEnhance.message || "{}");
  } catch (e) {
    console.warn("❗ 原始 message 解析失敗", e);
  }

  // 更新 message
  const newMessage = {
    ...oldMessage,
    rate,
    earn: oldMessage.earn ?? 0,
    currency: oldMessage.currency ?? 20,
    maxlv: oldMessage.maxlv ?? 3 // 升級邏輯在 upgradeNpcEnhance，不直接修改
  };

  fetch("npc_enhance_save.php", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      npc_id: npcId,
      message: JSON.stringify(newMessage),
      img: currentEditingEnhance.img,
      icon_x: currentEditingEnhance.icon_x,
      icon_y: currentEditingEnhance.icon_y
    })
  })
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        const updatedNpc = data.npc;

        const index = npcs.findIndex(n => n.id === updatedNpc.id);
        if (index >= 0) {
          updatedNpc.frame = npcs[index].frame;
          updatedNpc.facing = npcs[index].facing;
          updatedNpc.animStep = npcs[index].animStep;
          npcs[index] = updatedNpc;
        } else {
          updatedNpc.frame = 1;
          updatedNpc.facing = "down";
          updatedNpc.animStep = 0;
          npcs.push(updatedNpc);
        }

        currentEditingEnhance.message = updatedNpc.message;
        currentEditingEnhance.img = updatedNpc.img;
        currentEditingEnhance.icon_x = updatedNpc.icon_x;
        currentEditingEnhance.icon_y = updatedNpc.icon_y;

        socket.emit("npc_update", updatedNpc);
        showPopupMessage("✅ 強化師資料已儲存");
		refreshInventory();
        closeModal();
        scheduleDrawMap();
      } else {
        alert("❌ 儲存失敗: " + data.message);
      }
    });
}


function openPetInterface(npc) {
  // 如果不是寵物或點擊者不是主人，直接 return
  if (npc.type !== 'pet') {
    alert("❌ 這不是寵物");
    return;
  }

  // 取得寵物最新資訊
  fetch("get_pet_info.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ npc_id: npc.id })
  })
  .then(r => r.json())
  .then(res => {
    if (!res.success) {
      alert(res.message || "❌ 無法讀取寵物資訊");
      return;
    }

    const pet = res.pet;

    // 判斷是否為主人
    if (!pet.isOwner) {
      alert("❌ 只有主人可以操作寵物");
      return;
    }

    // 渲染寵物介面
    renderPetInterface(pet);
  })
  .catch(err => {
    console.error(err);
    alert("❌ 取得寵物資訊失敗");
  });
}

/**
 * 渲染寵物介面 (修正版：升級按鈕獨立，不影響控制)
 */
/**
 * 渲染寵物介面
 * 包含：深色 RPG 風格、背包水晶升級機制、防誤觸放生按鈕
 */
function renderPetInterface(pet) {
    let config;
    try {
        config = pet.message ? JSON.parse(pet.message) : {};
    } catch (e) {
        config = {};
    }

    // --- 1. 數值與狀態 ---
    const level = config.level || pet.level || 1;
    const atk = config.atk || 1;
    const exp = config.exp || 0;
    // 🔥 確保前端顯示的 maxExp 永遠是 level * 100 (跟後端同步)
    const maxExp = level * 100;

    // 計算百分比
    const expPercent = Math.min(100, Math.max(0, (exp / maxExp) * 100));
    const expDisplayStr = expPercent.toFixed(1);

    // 判斷是否可升級
    const canUpgrade = (exp >= maxExp);

    // 跟隨狀態
    if (typeof pet.follow !== "boolean") {
        pet.follow = (config.follow === 1 || config.follow === true);
    }
    const followStatusHtml = pet.follow
        ? `<span style="color: #4CAF50;">❤️ 跟隨中</span>`
        : `<span style="color: #FF5722;">🛑 定點待命</span>`;

    const btnText = pet.follow ? "切換為定點待命" : "切換為跟隨主人";
    const btnClass = pet.follow ? "btn-wander" : "btn-follow";

    // --- 2. 介面 HTML & CSS ---

    // 準備升級區塊的 HTML (預設為空)
    let upgradeSectionHtml = '';

    if (canUpgrade) {
        upgradeSectionHtml = `
            <div style="margin-bottom: 5px; color: #ffeb3b; font-size: 13px; text-align: center; text-shadow: 0 0 5px #ff5722;">
                ⚠️ 經驗已滿 (需 5 個水晶)
            </div>
            <button id="btnUpgrade" class="pet-btn btn-upgrade" style="margin-bottom: 10px;">
                ✨ 消耗水晶升級 (Lv.${level + 1})
            </button>
        `;
    }

    const html = `
        <style>
            /* 面板容器 (Flex Column + 最小高度) */
            #enhanceBox {
                background: #2c2119;
                border: 2px solid #cfa35e;
                border-radius: 10px;
                box-shadow: 0 5px 15px rgba(0,0,0,0.5);
                color: #e0d2b4;
                padding: 15px;
                font-family: "微軟正黑體", sans-serif;
                min-width: 300px;
                
                /* 🔥 關鍵設定：開啟 Flex 垂直排列 */
                display: flex;
                flex-direction: column;
                min-height: 550px; /* 拉長面板高度，創造底部空間 */
            }

            /* 標題 */
            .pet-header {
                font-size: 20px; font-weight: bold; color: #ffcc00;
                text-shadow: 1px 1px 2px rgba(0,0,0,0.7);
                border-bottom: 2px solid rgba(207, 163, 94, 0.3);
                padding-bottom: 10px; margin-bottom: 15px; text-align: center;
            }
            .pet-stats-row {
                display: flex; justify-content: space-around; margin-bottom: 15px;
                font-size: 15px; background: rgba(0,0,0,0.2); padding: 8px; border-radius: 5px;
            }
            .pet-stat-item { display: flex; align-items: center; gap: 5px; }

            /* 經驗條 */
            .exp-label { font-size: 13px; margin-bottom: 4px; color: #aaa; }
            .pet-exp-container {
                width: 100%; background: #1a130f; height: 16px;
                border-radius: 8px; overflow: hidden; position: relative;
                margin-bottom: 20px; border: 1px solid #3d2e24;
                box-shadow: inset 0 2px 5px rgba(0,0,0,0.3);
            }
            .pet-exp-bar {
                height: 100%; width: ${expPercent}%;
                background: linear-gradient(180deg, #66bb6a 0%, #43a047 50%, #2e7d32 100%);
                transition: width 0.4s ease-in-out; box-shadow: 0 0 5px rgba(76, 175, 80, 0.7);
            }
            .pet-exp-bar.full {
                background: linear-gradient(180deg, #ffd700 0%, #ffa000 50%, #ff6f00 100%);
                box-shadow: 0 0 8px #ffeb3b;
            }
            .pet-exp-text {
                position: absolute; width: 100%; text-align: center; top: 0;
                line-height: 16px; font-size: 11px; color: #fff;
                text-shadow: 1px 1px 2px #000; font-weight: bold;
            }

            /* 按鈕容器 */
            .btn-group {
                display: flex;
                gap: 8px;
                flex-direction: column;
                /* 不需要 margin-top: auto，它會自然排在上面 */
            }

            /* 通用按鈕 */
            .pet-btn {
                border: none; padding: 10px 0; border-radius: 5px;
                font-size: 14px; font-weight: bold; cursor: pointer;
                transition: all 0.2s; color: white; width: 100%;
                text-shadow: 1px 1px 1px rgba(0,0,0,0.3);
                box-shadow: 0 3px 0 rgba(0,0,0,0.2);
            }
            .pet-btn:hover { transform: translateY(-1px); filter: brightness(1.1); }
            .pet-btn:active { transform: translateY(2px); box-shadow: 0 1px 0 rgba(0,0,0,0.2); }

            .btn-follow { background: linear-gradient(to bottom, #4a90e2, #357abd); }
            .btn-wander { background: linear-gradient(to bottom, #f0ad4e, #ec971f); }
            .btn-upgrade { background: linear-gradient(to bottom, #9c27b0, #7b1fa2); }

            /* 關閉按鈕 */
            .btn-close {
                background: linear-gradient(to bottom, #d9534f, #c9302c);
            }

            /* 🗑️ [放生按鈕] 位於最底部的孤兒 */
            .btn-dismiss {
                /* 🔥 關鍵：把這顆按鈕推到容器的最底部 */
                margin-top: auto;

                /* 靠左對齊 */
                align-self: flex-start;

                background: #3e2723;      /* 深咖啡色 */
                border: 1px solid #5d4037;
                color: #ffab91;           /* 淺紅文字 */
                font-size: 12px;          /* 字體較小 */
                padding: 5px 10px;        /* 小巧的內距 */
                width: auto;              /* 不自動填滿 */
                border-radius: 4px;
                cursor: pointer;
                transition: all 0.2s;
                /* 確保不會跟 .pet-btn 的樣式衝突 */
                box-shadow: none;
                text-shadow: none;
            }
            .btn-dismiss:hover {
                background: #b71c1c;      /* 移上去變鮮紅 */
                color: white;
                border-color: #d32f2f;
            }
        </style>

        <div class="pet-header">🐾 ${pet.name} <span style="font-size:0.8em; color:#ccc;">(Lv.${level})</span></div>

        <div class="pet-stats-row">
            <div class="pet-stat-item">
                <span style="font-size: 1.2em;">⚔️</span>
                <span>攻擊力: <b style="color:#f0ad4e;">${atk}</b></span>
            </div>
            <div class="pet-stat-item" style="border-left: 1px solid rgba(255,255,255,0.1); padding-left: 15px;">
                <span style="font-size: 1.2em;">📍</span>
                <span>狀態: ${followStatusHtml}</span>
            </div>
        </div>

        <div class="exp-label">經驗值:</div>
        <div class="pet-exp-container" title="經驗值: ${exp} / ${maxExp}">
            <div class="pet-exp-bar ${canUpgrade ? 'full' : ''}"></div>
            <div class="pet-exp-text">${exp} / ${maxExp} (${expDisplayStr}%)</div>
        </div>

        <div class="btn-group">
            ${upgradeSectionHtml}

            <button id="toggleFollow" class="pet-btn ${btnClass}">${btnText}</button>
            <button onclick="closeEnhance()" class="pet-btn btn-close">關閉介面</button>
        </div>

        <button id="btnDismiss" class="btn-dismiss">👋 放生 (退回水晶)</button>
    `;

    const enhanceBox = document.getElementById("enhanceBox");
    enhanceBox.innerHTML = html;
	enhanceBox.style.display = "flex"; 
    enhanceBox.style.flexDirection = "column"; // 確保方向正確

    // --- 3. 事件綁定 ---

    // [A] 升級事件 (只有顯示時才綁定)
    if (canUpgrade) {
        const upBtn = document.getElementById("btnUpgrade");
        upBtn.addEventListener("click", async () => {
            if (!confirm(`確定要消耗背包內的 5 個水晶讓 ${pet.name} 升級嗎？`)) return;

            upBtn.disabled = true;
            upBtn.innerText = "升級祈禱中...";

            const res = await fetch("npc_pet_upgrade.php", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ npc_id: pet.id })
            }).then(r => r.json());

            if (res.success) {
                alert(res.message);
                pet.message = res.pet.message;
                renderPetInterface(pet);
			// 🔍 瀏覽器端監視點 1
				console.log("✅ [前端] PHP 升級成功！準備呼叫 Node.js 同步...");

				// 🔥 關鍵修正：把 Socket 發送移到最前面，絕對不要讓後面的 UI 渲染干擾它
				if (typeof socket !== 'undefined') {
					console.log(`📡 [前端] 發射 sync_pet_data 訊號，寵物 ID: ${pet.id}`);
					socket.emit("sync_pet_data", { petId: pet.id });
				} else {
					// 如果跑到這裡，代表你的 socket 變數名稱不對，或是沒傳進來
					console.error("❌ [前端] 找不到 socket 變數，無法通知 Node.js！");
				}			
            } else {
                alert("❌ " + res.message);
                upBtn.disabled = false;
                upBtn.innerText = `✨ 消耗水晶升級 (Lv.${level + 1})`;
            }
        });
    }

    // [B] 控制事件 (現在永遠綁定，不會被吃掉)
    const toggleBtn = document.getElementById("toggleFollow");
    toggleBtn.addEventListener("click", async () => {
        toggleBtn.disabled = true;
        toggleBtn.innerText = "處理中...";
        toggleBtn.style.filter = "grayscale(1)";

        const res = await fetch("npc_pet_save.php", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ npc_id: pet.id })
        }).then(r => r.json());

        if (!res.success) {
            alert(res.message || "切換失敗");
            toggleBtn.disabled = false;
            toggleBtn.innerText = btnText; // 恢復原本文字
            toggleBtn.style.filter = "none";
            return;
        }

        pet.follow = !pet.follow;
        config.follow = pet.follow ? 1 : 0;
        pet.message = JSON.stringify(config);

        renderPetInterface(pet);

        if (typeof socket !== 'undefined') {
            socket.emit("update_pet_follow", { npc_id: pet.id, follow: pet.follow ? 1 : 0 });
        }
    });

    // [C] 🗑️ 放生事件 (連結至通用 dismissNpc 函式)
    const btnDismiss = document.getElementById("btnDismiss");
    if (btnDismiss) {
        btnDismiss.addEventListener("click", () => {
            // 定義寵物專用的感性訊息
            const petMsg = `😢 你確定要放生 ${pet.name} 嗎？\n\n` +
                `• 該寵物將會永遠消失\n` +
                `• 等級歸零\n` +
                `• 系統將退回 5 個水晶到你的背包`;

            // 呼叫整合後的 dismissNpc 函式
            dismissNpc(pet, {
                confirmMsg: petMsg,           // 傳入自訂訊息
                button: btnDismiss,           // 傳入按鈕 (讓函式幫你鎖定/解鎖)
                originalBtnText: "👋 放生 (退回水晶)" // 失敗時恢復的文字
            });
        });
    }
}
// 範例：關閉介面
function closeEnhance() {
  const enhanceBox = document.getElementById("enhanceBox");
  enhanceBox.style.display = "none";
  enhanceBox.innerHTML = "";
}


// ============================================================
// 🐎 坐騎系統
// ============================================================
socket.on("mount_update", ({ userId: uid, mount }) => {
  if (String(uid) === String(window.userId)) {
    player.mount = mount || null;
    if (typeof showPopupMessage === "function") {
      showPopupMessage(mount ? "🐎 上馬！移動速度 +50、攻擊力 +10%" : "🐎 下馬了", { type: "success" });
    }
  } else if (players[uid]) {
    players[uid].mount = mount || null;
  }
  if (typeof scheduleDrawMap === "function") scheduleDrawMap();
});

socket.on("mount_error", ({ message }) => {
  if (typeof showPopupMessage === "function") showPopupMessage("⚠️ " + message, { type: "error" });
  else alert(message);
});

function openMountInterface(npc) {
  if (String(npc.user_id) !== String(window.userId)) {
    const ownerName = (typeof getPlayerName === "function") ? getPlayerName(Number(npc.user_id)) : null;
    if (typeof showPopupMessage === "function") {
      showPopupMessage(`這是 ${ownerName || "別人"} 的坐騎`, { type: "info" });
    }
    return;
  }
  let box = document.getElementById("mountInterface");
  if (box) box.remove();
  box = document.createElement("div");
  box.id = "mountInterface";
  box.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2000;background:#fff;border:2px solid #8b5a2b;border-radius:12px;padding:20px 26px;text-align:center;box-shadow:0 4px 20px rgba(0,0,0,.3);font-family:sans-serif;";
  const riding = !!(player.mount && String(player.mount.id) === String(npc.id));
  box.innerHTML = `
    <div style="font-size:20px;font-weight:bold;margin-bottom:6px;">🐎 ${npc.name}</div>
    <div style="color:#666;font-size:14px;margin-bottom:14px;">騎乘時移動速度 +50、攻擊力 +10%</div>
    <button id="mountToggleBtn" style="display:block;width:100%;padding:10px;margin-bottom:8px;font-size:16px;font-weight:bold;background:#16a34a;color:#fff;border:none;border-radius:8px;cursor:pointer;">${riding ? "下馬" : "上馬"}</button>
    <button id="mountDismissBtn" style="display:block;width:100%;padding:8px;margin-bottom:8px;font-size:14px;background:#e5e7eb;border:none;border-radius:8px;cursor:pointer;">👋 放生（退回 5 個馬水晶）</button>
    <button id="mountCloseBtn" style="display:block;width:100%;padding:8px;font-size:14px;background:#fff;border:1px solid #ccc;border-radius:8px;cursor:pointer;">關閉</button>`;
  document.body.appendChild(box);
  box.querySelector("#mountToggleBtn").onclick = () => {
    socket.emit("toggle_mount", { npc_id: npc.id });
    box.remove();
  };
  box.querySelector("#mountDismissBtn").onclick = () => {
    if (riding) {
      if (typeof showPopupMessage === "function") showPopupMessage("⚠️ 先下馬才能放生", { type: "error" });
      return;
    }
    box.remove();
    dismissNpc(npc, { confirmMsg: `確定要放生 ${npc.name} 嗎？會退回 5 個馬水晶。` });
  };
  box.querySelector("#mountCloseBtn").onclick = () => box.remove();
}
