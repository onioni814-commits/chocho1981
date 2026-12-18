const player = { x: 0, y: 0 };
const players = {}; // 用來儲存其他玩家的位置
const PLAYER_FRAME_WIDTH = 48;
const PLAYER_FRAME_HEIGHT = 48;
const PLAYER_FRAMES = 3;
const PLAYER_DIRECTIONS = { down: 0, left: 1, right: 2, up: 3 };
const playerNames = new Map(); // user_id → name

let playerFrameIndex = 1; // 0:左腳, 1:站立, 2:右腳
let playerFacing = 'down'; // 初始面向
let playerTick = 0;
let playerLastX = 0;
let playerLastY = 0;
let userId = null;
let myName = null;
let pendingAllPlayers = null;	// 初始時取得所有玩家


// 收到 all_players 時
socket.on("all_players", (playersData) => {
  if (!window.userId) {
    pendingAllPlayers = playersData;
    return;
  }
  const me = playersData[String(window.userId)];
  if (me) {
    player.x = me.x ?? 0;
    player.y = me.y ?? 0;
    player.z = me.z ?? 0;
    player.mount = me.mount || null; // 🐎 騎乘狀態
	player.stats = me.stats || {};
    loadRegion(player.x, player.y, player.z);
  }
  handleAllPlayers(playersData);
});

socket.on("player_icon_update", (data) => {	//換頭像
  const { userId, icon, icon_num } = data;
  if (players[userId]) {
    players[userId].icon = icon;
    players[userId].icon_num = icon_num;
  }
});

socket.on("position_update", ({ 
  userId: uid, 
  x, y, z, 
  name, 
  icon, icon_num, 
  facing, frame, 
  hp, max_hp, speed, mount
}) => {
  // ==========================================================
  // 🔴 AOI 驗證邏輯 (Debug 用)
  // ==========================================================
  if (typeof player !== "undefined" && player.x !== undefined && String(uid) !== String(userId)) {
    const dx = Math.abs(x - player.x);
    const dy = Math.abs(y - player.y);
    if (dx > 50 || dy > 50) {
      console.error(`⚠️ [AOI 失效] ${name}(${uid}) 距離過遠: X=${dx}, Y=${dy}`);
    }
  }

  // ==========================================================
  // 🟢 玩家資料初始化與基本屬性更新
  // ==========================================================
  const isNew = !players[uid];  
  if (!players[uid]) players[uid] = {};

  // 更新基礎物理狀態與外觀
  Object.assign(players[uid], {
    userId: uid,
    x, y,
    z: Number.isFinite(z) ? z : (players[uid].z ?? 0),
    name,
    icon,
    icon_num,
    facing: facing || "down",
    frame: frame ?? 1,
    hp: hp ?? players[uid].hp ?? 100,
    mount: mount !== undefined ? mount : (players[uid].mount || null), // 🐎
  });

  // 🟢 統一將屬性存入 stats 物件
  if (!players[uid].stats) players[uid].stats = {};
  
  // 只有當後端有傳送值時才更新，否則保留舊值
  if (max_hp !== undefined) players[uid].stats.max_hp = max_hp;
  if (speed !== undefined) players[uid].stats.speed = speed;

  // ==========================================================
  // 🔵 特殊邏輯處理 (好友提示 / 自己更新)
  // ==========================================================
  
  // 好友上線提示
  if (isNew && typeof isFriend === "function" && isFriend(uid)) { 
    appendMessage(`你的好友 ${name} 上線了！`); 
  }

  // 如果封包是「自己」的更新 (來自伺服器的座標校正)
  if (String(uid) === String(userId)) {
    player.x = x;
    player.y = y;
    player.z = Number.isFinite(z) ? z : (player.z ?? 0);
    player.hp = hp ?? player.hp ?? 100;
    
    // 🟢 同步更新自己的 stats
    if (!player.stats) player.stats = {};
    if (max_hp !== undefined) player.stats.max_hp = max_hp;
    if (speed !== undefined) player.stats.speed = speed;

    // 從其他玩家清單移除自己，避免畫圖重複
    delete players[uid];

    // 重新載入地圖區塊
    if (typeof preloadChunks === "function") {
      preloadChunks(x, y, player.z);
    }
  }

  // 刷新畫面
  if (typeof scheduleDrawMap === "function") scheduleDrawMap();
});



// 收到好友邀請：即時跳通知 + 重新整理請求清單（不用重整網頁！）
socket.on("friend_request_received", ({ fromUserId, fromName }) => {
  showPopupMessage(`📨 ${fromName} 向你發送了好友邀請！`, { type: "info", duration: 3000 });
  loadFriendRequests(); // 現有函式，重新抓一次好友請求列表
});

// 對方回應了你的邀請
socket.on("friend_request_result", ({ fromName, status }) => {
  const msg = status === "accept"
    ? `✅ ${fromName} 接受了你的好友邀請！`
    : `❌ ${fromName} 拒絕了你的好友邀請`;
  showPopupMessage(msg, { type: status === "accept" ? "success" : "warning", duration: 3000 });
  loadFriendList(); // 現有函式，重新抓好友清單（接受時對方會出現在清單裡）
});

// 對方刪除了你
socket.on("friend_removed", () => {
  loadFriendList();
});



// 用來記錄每個攻擊事件的上一次動畫時間
const attackCooldowns = new Map();

socket.on("player_attack", ({ 
  userId, 
  monsterId, 
  targetId, 
  x, y, z, 
  attackType = "melee", 
  spell = null, 
  damage 
}) => {
  const now = Date.now();
 
  const packetZ = Number(z);
  const cz = Number.isFinite(packetZ)
    ? packetZ
    : (players[userId] && Number.isFinite(players[userId].z) ? players[userId].z : -999);
  if (cz !== (player.z ?? 0)) return;

  const key = `${userId}-${monsterId || targetId || "none"}-z${cz}`;
  const lastAttack = attackCooldowns.get(key) || 0;
  if (now - lastAttack < 1600) return;
  attackCooldowns.set(key, now);

  // ③ 播放攻擊特效
  if (attackType === "magic") {
    // 魔法攻擊
    playerHitEffect = {
      gx: x,
      gy: y,
      gz: cz, // 這裡用修正後的 cz
      time: Date.now(),
      attackType,
      spell,
    };
  } else {
    // 近戰攻擊 → 預設 slash
    triggerHitEffect(x, y, cz);
  }

  // ④ Debug log
  if (targetId) {
    console.log(`玩家 ${userId} 用 ${attackType} 攻擊玩家 ${targetId} @ (${x}, ${y}, z=${cz})`, spell ? `[spell=${spell}]` : "");
  } else if (monsterId) {
    console.log(`玩家 ${userId} 用 ${attackType} 攻擊怪物 ${monsterId} @ (${x}, ${y}, z=${cz})`, spell ? `[spell=${spell}]` : "");
  }
});


socket.on("player_damage", ({ userId, x, y, z, damage }) => {
  if (!players[userId]) players[userId] = {};

  const p = players[userId];
  // 紀錄玩家當前層（伺服器有給 z 就用，否則沿用舊值或預設 0）
  p.z = Number.isFinite(z) ? z : (Number.isFinite(p.z) ? p.z : 0);

  if (!p.damageEvents) p.damageEvents = [];

  p.damageEvents.push({
    damage,
    start: Date.now(),
    x, y,              // 雖然目前繪製沒用到，先存起來
    z: p.z             // 事件層，避免之後跨層誤顯示
  });

  scheduleDrawMap();
});


socket.on("player_hp_update", ({ userId, hp, maxHp, gx, gy, gz, isDamage }) => {
  if (!players[userId]) players[userId] = {};
  const p = players[userId];

  p.hp = hp;
  p.stats = p.stats || {};
  p.stats.max_hp = maxHp;

  // 🛑 死亡時，不允許 hp_update 覆寫層級
  if (hp > 0 && Number.isFinite(gz)) {
    p.z = gz;
  }

  if (String(userId) === String(window.userId)) {
    player.hp = hp;
    player.stats = player.stats || {};
    player.stats.max_hp = maxHp;

    if (hp > 0) {
      player.z = p.z;
    }

    document.getElementById("hpCount").textContent = hp + "/" + maxHp;
  }

  // 爪痕動畫（死亡那擊仍然允許）
  if (
    isDamage &&
    typeof gx !== "undefined" &&
    typeof gy !== "undefined" &&
    p.z === (gz ?? player.z ?? 0)
  ) {
    triggerHitEffect(gx, gy, gz, "monster");
  }

  scheduleDrawMap();
});



socket.on("player_hp_gain", ({ userId, amount, x, y, z }) => {
  // 找到對應的玩家
  if (!players[userId]) players[userId] = {};
  const p = players[userId];

  // 更新玩家層級（若有帶 z）
  p.z = Number.isFinite(z) ? z : (Number.isFinite(p.z) ? p.z : 0);

  // 初始化 healEvents 陣列
  if (!p.healEvents) p.healEvents = [];

  // 加入新的回血事件（含 z）
  p.healEvents.push({ amount, x, y, z: p.z, start: Date.now() });

  // 如果是自己，也同步到 player 變數（避免 players 裡沒自己時看不到）
  if (typeof player !== "undefined" && String(userId) === String(window.userId)) {
    if (!player.healEvents) player.healEvents = [];
    player.healEvents.push({ amount, x, y, z: p.z, start: Date.now() });
    // 可選：若伺服器傳了 z，也更新自己層
    if (Number.isFinite(z)) player.z = z;
  }

  // 立刻重畫，讓泡泡顯示
  scheduleDrawMap();
});

socket.on("player_mp_update", ({ userId, mp, maxMp, gx, gy, gz }) => {
  if (!players[userId]) players[userId] = {};
  const p = players[userId];

  p.mp = mp;
  p.stats = p.stats || {};
  p.stats.max_mp = maxMp;

  // 更新 Z 軸 (魔力沒有死亡問題，直接更新即可)
  if (Number.isFinite(gz)) {
    p.z = gz;
  }

  // 判斷是否為本地玩家
  if (String(userId) === String(window.userId)) {
    player.mp = mp;
    player.stats = player.stats || {};
    player.stats.max_mp = maxMp;

    if (Number.isFinite(gz)) {
      player.z = p.z;
    }

    // 更新介面上的魔力條數值
    // ⚠️ 請確保你的 HTML 裡面有一個 id="mpCount" 的元素
    const mpElement = document.getElementById("mpCount");
    if (mpElement) {
      mpElement.textContent = mp + "/" + maxMp;
    }
  }

  scheduleDrawMap();
});


socket.on("player_mp_gain", ({ userId, amount, x, y, z }) => {
  // 找到對應的玩家
  if (!players[userId]) players[userId] = {};
  const p = players[userId];

  // 更新玩家層級（若有帶 z）
  p.z = Number.isFinite(z) ? z : (Number.isFinite(p.z) ? p.z : 0);

  // 初始化 mpEvents 陣列 (特地取名 mpEvents，以與 hp 的 healEvents 區分)
  if (!p.mpEvents) p.mpEvents = [];

  // 加入新的回魔事件（含 z）
  p.mpEvents.push({ amount, x, y, z: p.z, start: Date.now() });

  // 如果是自己，也同步到 player 變數
  if (typeof player !== "undefined" && String(userId) === String(window.userId)) {
    if (!player.mpEvents) player.mpEvents = [];
    player.mpEvents.push({ amount, x, y, z: p.z, start: Date.now() });
    
    // 若伺服器傳了 z，也更新自己層級
    if (Number.isFinite(z)) player.z = z;
  }

  // 立刻重畫，讓魔力泡泡顯示
  scheduleDrawMap();
});

socket.on("player_revive", ({ userId, x, y, z, hp, maxHp , name, icon, icon_num, facing, frame, reviveType}) => {

  const newZ = Number.isFinite(z) ? z : 0;

  if (String(userId) === String(window.userId)) {
    player.x = x;
    player.y = y;
    player.z = newZ;
    player.hp = hp;
    player.stats = player.stats || {};
    player.stats.max_hp = maxHp;

	if (reviveType !== "teleport") {
        showPopupMessage("💀 你已經死亡<br><br>隨機傳送至其他區域", {
          type: "warning",
          duration: 3000
        });
    }

    if (typeof preloadChunks === "function") {
      preloadChunks(x, y, newZ);
    }
  } 

  else {
    if (!players[userId]) {
        players[userId] = {};
    }
    const p = players[userId]; 

    p.x = x;
    p.y = y;
    p.z = newZ;
    p.hp = hp;
    p.stats = p.stats || {};
    p.stats.max_hp = maxHp;

    if (name) p.name = name;
    if (icon) p.icon = icon;
    if (icon_num !== undefined && icon_num !== null) p.icon_num = icon_num;
    if (facing) p.facing = facing;
    if (frame !== undefined) p.frame = frame;    
  }

  scheduleDrawMap(newZ);
  loadBoardInfo();
});


// 接收玩家離線事件，刪除該玩家資料，並更新畫面
socket.on('player_left', ({ userId }) => {
  delete players[userId];
  delete messages[userId]; // 如果你有儲存聊天訊息，可以一併清除
  drawMap();
});


function loadPlayerNames() {
  socket.emit("get_all_player_names");  
}


// 接收伺服器回傳
socket.on("all_player_names", (data) => {
  data.forEach(p => {
    playerNames.set(Number(p.user_id), p.name);
  });
});

function getPlayerName(userId) {
  return playerNames.get(userId);
}

const playerSprites = {}; // 快取不同圖片
function loadPlayerSprite(icon) {
  if (!playerSprites[icon]) {
    const img = new Image();
    img.src = icon;
    playerSprites[icon] = img;
  }
}

function handleAllPlayers(data) {
  for (const [uidRaw, pos] of Object.entries(data)) {
    const uid = String(uidRaw); // 統一字串

    // 紀錄名稱（無論自己還是其他玩家）
    const name = pos.name || uid;
    if (!playerNames.has(uid)) {
      playerNames.set(uid, name);
    }

    if (uid === String(window.userId)) {
      // 更新自己
	  player.id = uid;
      player.hp = pos.hp;
      player.stats = player.stats || {};
      player.stats.max_hp = pos.maxHp ?? 100;
      player.icon = pos.icon;
      player.icon_num = pos.icon_num;
      player.mount = pos.mount || null; // 🐎
      // 不加入 players，避免分身
    } else {
      // 其他玩家
      players[uid] = pos;
    }
  }
}


const friendPanel = document.getElementById('friendPanel');
const toggleFriendBtn = document.getElementById('toggleFriendPanel');
const closeFriendBtn = document.getElementById('closeFriendPanel');
const friendListEl = document.getElementById('friendList');
const addFriendInput = document.getElementById('addFriendInput');
const addFriendBtn = document.getElementById('addFriendBtn');

// 開關好友面板
toggleFriendBtn.addEventListener('click', () => {
  friendPanel.style.display = friendPanel.style.display === 'none' ? 'block' : 'none';
});
closeFriendBtn.addEventListener('click', () => friendPanel.style.display = 'none');

let friendsList = []; // 前端好友清單

async function loadFriendList() {
  try {
    const res = await fetch('friend.php?action=list');
    const data = await res.json();
    if (!Array.isArray(data)) return;

    // 更新全域 friendsList
    friendsList = data;

    // 渲染好友面板
    friendListEl.innerHTML = '';
    if (data.length === 0) {
      friendListEl.innerHTML = '<li>沒有好友</li>';
      return;
    }
    data.forEach(f => {
      const li = document.createElement('li');
      li.style.display = 'flex';
      li.style.justifyContent = 'space-between';
      li.style.alignItems = 'center';
      li.style.marginBottom = '4px';
      li.innerHTML = `
        <span>${f.name} (#${f.id})</span>
        <button onclick="removeFriend(${f.id})" style="font-size:12px;">❌</button>
      `;
      friendListEl.appendChild(li);
    });
  } catch (err) {
    console.error(err);
  }
}

// 新增好友

addFriendBtn.addEventListener('click', async () => {
  const friendId = parseInt(addFriendInput.value);
  if (!friendId) return alert('請輸入有效好友ID');
  const formData = new FormData();
  formData.append('action', 'add');
  formData.append('friend_id', friendId);
  const res = await fetch('friend.php', { method: 'POST', body: formData });
  const data = await res.json();
  if (data.success) {
    alert('好友請求已發送');
    addFriendInput.value = '';

    // 🔴 新增：即時通知對方
    socket.emit("friend_request_sent", { toUserId: friendId });
  } else {
    alert(data.error || '發送失敗');
  }
});

// 刪除好友
async function removeFriend(friendId) {
    if (!confirm(`確定要刪除好友 #${friendId} 嗎？`)) return;

    const formData = new FormData();
    formData.append('action', 'remove');
    formData.append('friend_id', friendId);

    try {
        const res = await fetch('friend.php', { method: 'POST', body: formData });
        const data = await res.json();

        if (data.success) {
            alert('好友已刪除');
            loadFriendList(); // 重新載入好友列表

            // 🔴 新增：即時通知對方
            socket.emit("friend_removed_notify", { toUserId: parseInt(friendId) });

        } else if (data.error) {
            alert('錯誤: ' + data.error);
        }
    } catch (err) {
        console.error(err);
        alert('刪除好友時發生錯誤');
    }
}


function loadFriendRequests() {
    fetch("friend.php?action=requests")
    .then(res => res.json())
    .then(data => {
        const list = document.getElementById("requestList");
        list.innerHTML = "";
        if (data.length === 0) {
            list.innerHTML = "<li>沒有好友請求</li>";
            return;
        }
        data.forEach(req => {
            const li = document.createElement("li");
            li.innerHTML = `
                ${req.friend_name} 
                <button onclick="handleRequest(${req.id}, '${req.friend_id}', 'accept')">接受</button>
                <button onclick="handleRequest(${req.id}, '${req.friend_id}', 'reject')">拒絕</button>
            `;
            list.appendChild(li);
        });
    });
}

function handleRequest(requestId, requesterId, action){
    fetch("friend.php", {
        method: "POST",
        headers: {"Content-Type":"application/x-www-form-urlencoded"},
        body: `action=handle&request_id=${requestId}&status=${action}`
    })
    .then(res => res.json())
    .then(data => {
        if(data.success){
            loadFriendList();
            loadFriendRequests();

            // 🔴 新增：即時通知發起請求的那個人
            socket.emit("friend_request_responded", { toUserId: parseInt(requesterId), status: action });
        } else {
            alert(data.error || "處理失敗");
        }
    });
}

// 判斷是否是好友
function isFriend(otherId) {
  return friendsList.some(f => String(f.id) === String(otherId));
}

// 頁面載入就自動拉一次
loadFriendList();
loadFriendRequests();

/*
function updatePlayerCoords() {
  const coordElem = document.getElementById("coordDisplay");
  if (coordElem) {
    coordElem.textContent = `(${player.x}, ${player.y}, ${player.z})`;
  }
  
}
*/
