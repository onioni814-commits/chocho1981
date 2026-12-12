// 建立一個共用的詳細資訊彈窗
let itemTooltip = document.createElement("div");
itemTooltip.style.position = "fixed";
itemTooltip.style.background = "#222";
itemTooltip.style.color = "#fff";
itemTooltip.style.padding = "8px";
itemTooltip.style.border = "1px solid #888";
itemTooltip.style.borderRadius = "4px";
itemTooltip.style.fontSize = "14px";
itemTooltip.style.display = "none";
itemTooltip.style.pointerEvents = "none"; // 避免干擾滑鼠事件
itemTooltip.style.zIndex = "9999";
document.body.appendChild(itemTooltip);

// 放置模式狀態：null 或 { itemId, name, count? }
let placementMode = null;
let placementHover = null;

const inventoryPanel = document.getElementById("inventoryPanel");
const closeInventoryBtn = document.getElementById("closeInventoryBtn");

const tabMap = {
  equip: document.getElementById("inventoryEquip"),
  magic: document.getElementById("inventoryMagic"),
  potion: document.getElementById("inventoryPotion"),
  put: document.getElementById("inventoryPut"),
  crystal: document.getElementById("inventoryCrystal"),
  other: document.getElementById("inventoryOther"),
};

function switchInventoryTab(tab) {
  for (const key in tabMap) {
    tabMap[key].style.display = key === tab ? "block" : "none";
  }
}

// 初始化快速鍵 slot
document.querySelectorAll(".hotkey-slot").forEach((slot, i) => {
  slot.dataset.index = i + 1;
  slot.textContent = slot.dataset.index;

  // 拖曳事件
  slot.addEventListener("dragover", (e) => {
    e.preventDefault();
    slot.style.background = "#444";
  });

  slot.addEventListener("dragleave", () => {
    slot.style.background = "";
  });

  slot.addEventListener("drop", (e) => {
    e.preventDefault();
    slot.style.background = "";

    try {
      const data = JSON.parse(e.dataTransfer.getData("application/json"));
      const idStr = String(data.itemId ?? data.item_id);

      // 從 itemNameMap 補齊 meta
      const meta = itemNameMap?.[idStr] || {};
      const type = data.type || meta.type || "unknown";
      const name = data.name || meta.name || `道具 ${idStr}`;
      const defEff = data.default_effect || meta.default_effect || {};

      // 存 dataset
      slot.dataset.itemId = idStr;
      slot.dataset.hp = data.hp || defEff.hp || "";
      slot.dataset.type = type;
      slot.dataset.defaultEffect = JSON.stringify(defEff);

      // 顯示數字 + icon + 名稱
      slot.innerHTML = slot.dataset.index; // 保留數字
      let icon = "📌";
      slot.insertAdjacentText("beforeend", icon + " ");
      slot.append(document.createElement("br"));
      const displayNameMatch = name.match(/\(([^)]+)\)/);
      const displayName = displayNameMatch ? displayNameMatch[1] : name;
      slot.append(document.createTextNode(displayName));

      appendMessage(`🎯 已將 ${name} 指派到快速鍵 ${slot.dataset.index}`);

      // 🔹 通知後端更新 DB
      socket.emit("hotkey_update", {
        slot_index: parseInt(slot.dataset.index, 10),
        item_id: parseInt(idStr, 10)
      });
    } catch (err) {
      console.warn("drop data parse fail:", err);
    }
  });

  // 清除 slot 函式
  const clearSlot = () => {
    delete slot.dataset.itemId;
    delete slot.dataset.hp;
    delete slot.dataset.type;
    delete slot.dataset.defaultEffect;

    slot.innerHTML = slot.dataset.index;
    appendMessage(`🗑️ 已清除快速鍵 ${slot.dataset.index}`);

    // 🔹 通知後端刪除 DB 記錄
    socket.emit("hotkey_clear", {
      slot_index: parseInt(slot.dataset.index, 10)
    });
  };

  // 雙擊清除
  slot.addEventListener("dblclick", clearSlot);

  // 右鍵選單清除
  slot.addEventListener("contextmenu", (e) => {
    e.preventDefault();

    const menu = document.createElement("div");
    menu.textContent = "🗑️ 清除快速鍵";
    menu.style.position = "absolute";
    menu.style.left = e.pageX + "px";
    menu.style.top = e.pageY + "px";
    menu.style.background = "#222";
    menu.style.color = "#fff";
    menu.style.padding = "5px 10px";
    menu.style.borderRadius = "5px";
    menu.style.cursor = "pointer";
    menu.style.zIndex = 1000;

    document.body.appendChild(menu);

    menu.addEventListener("click", () => {
      clearSlot();
      document.body.removeChild(menu);
    });

    const closeMenu = () => {
      if (menu.parentNode) document.body.removeChild(menu);
      document.removeEventListener("click", closeMenu);
    };
    setTimeout(() => document.addEventListener("click", closeMenu), 0);
  });
});


// 🔹 登入時：後端會送來 hotkey_load，還原 UI
socket.on("hotkey_load", (slots) => {
  slots.forEach(({ slot_index, item_id, name }) => {
    const slot = document.querySelector(`.hotkey-slot[data-index="${slot_index}"]`);
    if (!slot) return;

    slot.dataset.itemId = String(item_id);

    // 顯示數字 + icon + 名稱
    slot.innerHTML = slot.dataset.index;
    slot.insertAdjacentText("beforeend", "📌 ");
    slot.append(document.createElement("br"));
    const displayNameMatch = name.match(/\(([^)]+)\)/);
    const displayName = displayNameMatch ? displayNameMatch[1] : name;
    slot.append(document.createTextNode(displayName));	
    //slot.append(document.createTextNode(name || `道具 ${item_id}`));
  });
});





document.addEventListener("keydown", (e) => {
  if (["1", "2", "3", "4", "5", "6", "7", "8"].includes(e.key)) {
    const index = parseInt(e.key) - 1; // 對應 slot
    const slot = document.querySelectorAll(".hotkey-slot")[index];
    if (slot && slot.dataset.itemId) {
      useHotkeyItem(slot.dataset.itemId);
    }
  }
});

function useHotkeyItem(item) {
  if (!item) return console.warn("useHotkeyItem：缺少 item");

  // 統一成物件
  if (typeof item === "string" || typeof item === "number") {
    const item_id = Number(item);
    const meta = itemNameMap[item_id] || {};
    item = {
      item_id,
      name: meta.name || `道具 ${item_id}`,
      type: meta.type || "unknown",
	  placeable: meta.placeable || 0,
      default_effect: meta.default_effect || null,
      equipped: meta.equipped || 0
    };
  } else {
    item.name = item.name || itemNameMap[item.item_id]?.name || `道具 ${item.item_id}`;
    item.type = item.type || itemNameMap[item.item_id]?.type || "unknown";
	item.placeable = item.placeable ?? itemNameMap[item.item_id]?.placeable ?? 0; 
  }

  // 確保 item_id 有效
  if (!Number.isFinite(item.item_id) || item.item_id <= 0) {
    console.warn("useHotkeyItem：item_id 無效", item);
    appendMessage("⚠️ 使用道具失敗：資料不完整");
    return;
  }

  const dummyNextRight = () => "10px";

  if (item.type === "magic") {
    // 使用 createMagicButton 模擬點擊按鈕
    const magicBtn = createMagicButton(item, dummyNextRight);
    magicBtn.onclick();
  } else if (item.default_effect?.hp) {
    // 藥水類道具（恢復 HP / poison 等）
    const tempBtn = createHpUseButton(item, dummyNextRight);
    tempBtn.onclick();
  } 
	else if (item.item_id == 64) {
	  socket.emit("teleport_request", {
		  userId: userId,
		  type: "scroll"
	  });
	}  
  else if (item.placeable) {
    // 放置道具類型 → 直接觸發放置模式
    const placeBtn = createPlaceButton(item, dummyNextRight);
    placeBtn.onclick();
  } else if (item.default_effect?.slot) {
    // 裝備類道具（有 slot 欄位）
    const equipBtn = createEquipButton(item, dummyNextRight);
    equipBtn.onclick();
  } else {
    appendMessage(`⚠️ ${item.name} 無法使用快速鍵`);
  }
}



// === refreshInventory（道具）===
function refreshInventory() {
  fetch(`get_items.php?type=all&user_id=${userId}`)
    .then(res => res.json())
    .then(data => {
      if (!data.success || !Array.isArray(data.items)) {
        console.error("❌ 載入失敗：", data);
        return;
      }

      // 清空舊清單
      for (const list of Object.values(tabMap)) list.innerHTML = "";

      if (data.items.length === 0) {
        tabMap.other.innerHTML = "<li>（沒有道具）</li>";
        return;
      }

      const simpleNameMap = {};

      data.items.forEach(item => {
        simpleNameMap[item.item_id] = item.name;

        const li = document.createElement("li");
        li.draggable = true;

        li.addEventListener("dragstart", (e) => {
          e.dataTransfer.setData("application/json", JSON.stringify({
            itemId: item.item_id,
            name: item.name,
            hp: item.default_effect?.hp || 0
          }));
        });

        // 列表項基礎樣式
        li.style.position = "relative";
        li.style.minHeight = "36px";
        li.style.paddingRight = "60px";
        li.style.borderBottom = "1px solid #ccc";
        li.style.listStyle = "none";

        let btnSlot = 0;
        const nextRight = () => `${8 + (btnSlot++) * 70}px`;

        // 建立內容區塊（圖標 + 文字）
        const content = document.createElement("div");
        content.style.display = "flex";
        content.style.alignItems = "center";

        if (item.icon && item.icon.src) {
          const img = document.createElement("div");
          img.style.width = "32px";
          img.style.height = "32px";
          img.style.marginRight = "8px";
          img.style.backgroundImage = `url(${item.icon.src})`;
          img.style.backgroundPosition = `${-item.icon.col * 32}px ${-item.icon.row * 32}px`;
          img.style.backgroundRepeat = "no-repeat";
          img.style.imageRendering = "pixelated";
          content.appendChild(img);
        }

        const label = document.createElement("span");
        let labelText = item.name;

        // 1. 解析強化等級
        let enhanceLevel = 0;
        if (item.extra_data) {
          try {
            const extraData = typeof item.extra_data === 'string' ? JSON.parse(item.extra_data) : item.extra_data;
            if (extraData && extraData.enhance) enhanceLevel = parseInt(extraData.enhance) || 0;
          } catch (_) {}
        }

        if (enhanceLevel > 0) labelText = `+${enhanceLevel} ${labelText}`;
        if (item.stackable !== 0) labelText += ` × ${item.count}`;
        if (item.equipped) labelText += `（已裝備）`;

        label.textContent = labelText;
        content.appendChild(label);
        li.appendChild(content);

        // 2. 滑鼠移入：顯示詳細 Tooltip
        li.addEventListener("mouseenter", (e) => {
          const descText = (item.description && item.description.trim() !== "") ? item.description : "";
          const effectLines = [];

          if (item.default_effect) {
            let eff = item.default_effect;
            try { if (typeof eff === "string") eff = JSON.parse(eff); } catch (_) {}

            if (eff && typeof eff === "object") {
              const enhanceArray = [1, 2, 3, 5, 7, 9, 12, 15, 19, 24];

				// 攻擊力判定：修正最小攻擊誤導問題
				if (eff.atk) {
				  const baseAtk = parseInt(eff.atk) || 0;
				  let min_atk = 0; // 預設為 0
				  let max_atk = baseAtk;
				  
				  // 只有右手(1)或左手(2)才會獲得強化加成
				  if ((eff.slot === 1 || eff.slot === 2) && enhanceLevel > 0) {
					const bonus = enhanceArray[enhanceLevel - 1] || 0;
					// 強化後的最小攻擊保底為 1 (符合你後端 minWeaponAtk > 0 ? 1 : weaponAtk 的邏輯)
					min_atk = 1 + bonus; 
					max_atk = baseAtk + bonus;
				  }

				  // 🔴 只有當數值大於 0 時才顯示，避免誤導
				  if (min_atk > 0) {
					effectLines.push(`最小攻擊 +${min_atk}`);
				  }
				  if (max_atk > 0) {
					effectLines.push(`最大攻擊 +${max_atk}`);
				  }
				}

              // 速度判定：基礎 + (強化 * 5)
              if (eff.spd) {
                const baseSpd = parseInt(eff.spd) || 0;
                const bonusSpd = enhanceLevel * 5;
                const totalSpd = baseSpd + bonusSpd;
                effectLines.push(`移動速度 +${totalSpd}%`);
              }

              if (eff.def) effectLines.push(`防禦力 +${eff.def}`);
              if (eff.hp)  effectLines.push(`使用後回復 ${eff.hp} HP`);
              
			  if (eff.heal) effectLines.push(`施放後治癒 150~${eff.heal} HP`);
			  
              if (eff.maxhp) {
                let maxhp = parseInt(eff.maxhp);
                let bonusAtk = 0;
                if (enhanceLevel > 0) {
                  maxhp += maxhp * enhanceLevel;
				  if (eff.slot === 1 || eff.slot === 2) {
                    bonusAtk += Math.floor(enhanceLevel / 2);
                  }
                }
                effectLines.push(`基礎血量 +${maxhp}`);
                if (bonusAtk > 0) effectLines.push(`最小攻擊 +${bonusAtk}`);
              }
            }
          }

          // 渲染 Tooltip 內容
          itemTooltip.innerHTML = "";
          const title = document.createElement("strong");
          title.textContent = labelText;
          itemTooltip.appendChild(title);
          itemTooltip.appendChild(document.createElement("br"));

          if (effectLines.length > 0) {
            const effectWrap = document.createElement("div");
            // 🟢 修正：防止文字撐開寬度
            effectWrap.style.wordBreak = "break-word";
            effectWrap.style.whiteSpace = "normal";
            effectLines.forEach(line => {
              const d = document.createElement("div");
              d.textContent = line;
              effectWrap.appendChild(d);
            });
            itemTooltip.appendChild(effectWrap);
          }

          if (descText) {
            const descDiv = document.createElement("div");
            descDiv.style.color = "#ccc";
            descDiv.style.fontSize = "12px";
            descDiv.style.marginTop = "4px";
            descDiv.style.whiteSpace = "pre-wrap";
            descDiv.style.wordBreak = "break-word"; // 🟢 修正：長描述自動換行
            descDiv.textContent = descText;
            itemTooltip.appendChild(descDiv);
          }

          // 🟢 修正：設定 Tooltip 最大寬度，避免清單被撐寬
          itemTooltip.style.maxWidth = "220px";
          itemTooltip.style.display = "block";
        });

        li.addEventListener("mousemove", (e) => {
          itemTooltip.style.left = (e.pageX + 15) + "px";
          itemTooltip.style.top  = (e.pageY + 15) + "px";
        });

        li.addEventListener("mouseleave", () => {
          itemTooltip.style.display = "none";
        });

        // 生成按鈕
        if (item.default_effect?.hp) li.appendChild(createHpUseButton(item, nextRight));
        if (item.default_effect?.slot) li.appendChild(createEquipButton(item, nextRight));
        if (item.placeable) li.appendChild(createPlaceButton(item, nextRight));
        if (item.type === "magic") li.appendChild(createMagicButton(item, nextRight));
		if (item.item_id == 64) { 
		   li.appendChild(createTeleportButton(item, nextRight));
		}
        // 分類放入分頁
        const targetTab = tabMap[item.type] || tabMap.other;
        targetTab.appendChild(li);
      });
    });
}

function createEquipButton(item, nextRight) {
  const equipBtn = document.createElement("button");
  equipBtn.textContent = item.equipped ? "卸下" : "裝備";
  equipBtn.style.position = "absolute";
  equipBtn.style.right = nextRight();
  equipBtn.style.top = "50%";
  equipBtn.style.transform = "translateY(-50%)";

  equipBtn.onclick = () => {
    fetch('equip_item.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `user_id=${encodeURIComponent(userId)}&item_id=${encodeURIComponent(item.item_id)}&equip=${item.equipped ? 0 : 1}`
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          // ✅ 改成用後端回傳的 message
          appendMessage(`${result.message} ${item.name}`);

          // ✅ 也更新本地 item 狀態（避免舊值誤導下一次）
          item.equipped = result.equip;


		  socket.emit("update_player_stats");	
          refreshInventory();
          if (document.getElementById("statusPanel").style.display === "block") {
            updateStatusPanel();
          }
        } else {
          appendMessage(`⚠️ ${result.message || "操作失敗"}`);
        }
      });
  };

  return equipBtn;
}



// === createPlaceButton ===
function createPlaceButton(item, nextRight) {
  const placeBtn = document.createElement("button");
  placeBtn.textContent = "放置";
  placeBtn.style.position = "absolute";
  placeBtn.style.right = nextRight();
  placeBtn.style.top = "50%";
  placeBtn.style.transform = "translateY(-50%)";

  placeBtn.onclick = (ev) => {
    if (ev) ev.stopPropagation(); // 避免關掉選單

    // 若正在其他模式，會在 startMode 裡自動 cancel 舊模式
    startMode(MODE.PLACE, {
      type: "item",
      itemId: item.item_id,
      name: item.name,
      count: item.count ?? 1
    });
  };

  return placeBtn;
}


// === createMagicButton ===
function createMagicButton(item, nextRight) {
  const magicBtn = document.createElement("button");
  magicBtn.textContent = "使用";
  magicBtn.style.position = "absolute";
  magicBtn.style.right = nextRight();
  magicBtn.style.top = "50%";
  magicBtn.style.transform = "translateY(-50%)";

  magicBtn.onclick = (ev) => {
    // 如果有事件就停止冒泡
    if (ev) ev.stopPropagation();

    appendMessage(`✨ 請在地圖上選擇一個目標來施放 ${item.name}`);

    let effect = {};
    if (item.default_effect) {
      try {
        effect = typeof item.default_effect === "string"
          ? JSON.parse(item.default_effect)
          : item.default_effect;
      } catch (err) {
        console.warn("⚠️ default_effect 解析失敗:", item.default_effect, err);
        effect = {};
      }
    }

    startMode(MODE.CAST_MAGIC, {
      itemId: item.item_id,
      name: item.name,
      default_effect: effect
    });
  };

  return magicBtn;
}

function createTeleportButton(item, nextRight) {
  const btn = document.createElement("button");
  btn.textContent = "傳送";
  btn.style.position = "absolute";
  btn.style.right = nextRight();
  btn.style.top = "50%";
  btn.style.transform = "translateY(-50%)";
  
  // 樣式
  btn.style.backgroundColor = "#6a0dad";
  btn.style.color = "white";
  btn.style.border = "1px solid #4b0082";
  btn.style.cursor = "pointer";

  btn.onclick = (ev) => {
    if (ev) ev.stopPropagation();
    
    // 🔥 直接呼叫 Socket
    socket.emit("teleport_request", {
        userId: userId,
        type: "scroll" // 卷軸
    });
    
    // 為了讓玩家有感，可以先關閉背包
    inventoryPanel.style.display = "none";
  };

  return btn;
}


function createHpUseButton(item, nextRight) {	//使用恢復道具
  const useBtn = document.createElement("button");
  const potionAnimMap = {
    "2": "poison-red",    // 紅色藥水
    "4": "poison-orange", // 澄色藥水
    "5": "poison-white"   // 白色藥水
  };

  useBtn.textContent = "使用";
  useBtn.style.position = "absolute";
  useBtn.style.right = nextRight();
  useBtn.style.top = "50%";
  useBtn.style.transform = "translateY(-50%)";

  useBtn.onclick = () => {
    // 🌟 新增：前端擋下滿血吃藥，避免浪費道具與發送無效請求
    if (typeof player !== "undefined" && player.hp >= (player.stats?.max_hp || 100)) {
      appendMessage("⚠️ 目前血量已滿，不需要使用道具！");
      return; 
    }

    fetch("use_item.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `user_id=${encodeURIComponent(userId)}&item_id=${encodeURIComponent(item.item_id)}`
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          appendMessage(`🧪 使用 ${item.name}，回復 ${result.hp_restored} HP！`);
          refreshInventory();
          if (document.getElementById("statusPanel").style.display === "block") {
            updateStatusPanel();
          }
          if (typeof player !== "undefined") {
            
            // 🛑 移除了原本自己覆寫 player.hp 和 max_hp 的舊邏輯
            
            // 🌟 關鍵改動：告訴 Node.js「我吃藥了，這罐藥水可以補多少血」
            // 讓 Node.js 去用記憶體裡最新的血量加上去，然後再廣播給所有人
            socket.emit("use_potion", { 
              hp_restored: result.hp_restored || 0 
            });

            // 播放特效動畫維持不變
            const animName = potionAnimMap[String(item.item_id)];
            const gx = player.x;
            const gy = player.y;

            if (animName && Number.isFinite(gx) && Number.isFinite(gy)) {
              playAnimationByName(animName, Math.floor(gx), Math.floor(gy));
              socket.emit("potion_anim", {
                anim: animName,
                x: Math.floor(player.x),
                y: Math.floor(player.y),
                z: player.z ?? 0
              });
            } else {
              console.warn("動畫未觸發：無有效的格座標");
            }
          }
          
          drawMap();
        } else {
          appendMessage(`⚠️ ${result.message || result.error || "使用失敗"}`);
        }
      });
  };

  return useBtn;
}



// 打開背包時預設載入
document.getElementById("inventoryBtn").addEventListener("click", () => {

  if (inventoryPanel.style.display === "block") {
    inventoryPanel.style.display = "none";
  }else{
	inventoryPanel.style.display = "block";
	switchInventoryTab("potion");  // 預設顯示裝備
	refreshInventory();
  }
});

// 關閉按鈕
closeInventoryBtn.addEventListener("click", () => {
  inventoryPanel.style.display = "none";
});



