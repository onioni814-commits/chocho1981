const db = require('./db');
const { preloadWorldFromDatabase, blocks, world, tiles ,isPassable ,handleBlockUpdates ,handleChunkLoading ,handleBlockStatus} = require("./dig_js/blocks");
const { getPlayerPosition, getPlayerName, getPlayerStats, getClientIp, handlePlayer, loadHotkeys, setupHotkeys, createPlayer, handleLogin} = require("./dig_js/player");
const muteSystem = require("./dig_js/mute"); // 🔇 禁言系統

const http = require('http');
const socketIo = require('socket.io');

const server = http.createServer(async (req, res) => {
  const urlParts = new URL(req.url, `http://${req.headers.host}`);
  const pathname = urlParts.pathname;

  if (pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('Socket.IO server is running\n');
  }

  // 其他未處理路徑回傳 404
  res.writeHead(404);
  res.end();
});


const io = socketIo(server, {
  cors: {
    origin: "*"
  }
});

// 使用命名空間 '/game'
const gameNamespace = io.of('/game');
const players = {};
const monsters = {};         // 活著的怪物（實體）
const monsterTemplates = {}; // 樣板怪物（來自資料表 mined_monster）
const monsterSpawnSettings = {};	//怪物重生
const playerAttackCooldown = {};	//攻擊冷卻時間
const userSockets = new Map(); // userId → socket
const onlineUsers = new Map();

// ==========================================
// 🔵 AOI (Area of Interest) 核心設定
// ==========================================
const AOI_CHUNK_SIZE = 20; // ✅ 配合前端畫面寬度設定為 20

// 取得某個座標屬於哪個區塊 ID 
function getChunkId(x, y, z = 0) {
  const cx = Math.floor(x / AOI_CHUNK_SIZE);
  const cy = Math.floor(y / AOI_CHUNK_SIZE);
  // 房間 ID 變成：chunk_X_Y_Z
  return `chunk_${cx}_${cy}_${z}`;
}

// 取得某個區塊周圍九宮格的所有區塊 ID (包含自己)
// 玩家需要訂閱這些房間，才能看到邊界外的東西
function getSurroundingChunks(x, y, z = 0) {
  const cx = Math.floor(x / AOI_CHUNK_SIZE);
  const cy = Math.floor(y / AOI_CHUNK_SIZE);
  const chunks = [];
  
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      // 確保 Z 軸也寫入房間名
      chunks.push(`chunk_${cx + dx}_${cy + dy}_${z}`);
    }
  }
  return chunks;
}

// 玩家移動時更新訂閱的房間
// 若跨越區塊邊界，則離開舊房間、加入新房間
function updatePlayerAOI(socket, newX, newY, newZ, oldX = null, oldY = null, oldZ = null) {
  // 確保 Z 是數字，預設 0
  const nz = Number.isFinite(newZ) ? newZ : 0;
  const oz = (oldZ !== null && Number.isFinite(oldZ)) ? oldZ : 0;

  const newChunk = getChunkId(newX, newY, nz);
  const oldChunk = (oldX !== null && oldY !== null) ? getChunkId(oldX, oldY, oz) : null;

  if (newChunk === oldChunk) return;

  // 1. 離開舊房間 (使用舊的 Z)
  if (oldChunk) {
    const oldRooms = getSurroundingChunks(oldX, oldY, oz);
    oldRooms.forEach(room => socket.leave(room));
  }

  // 2. 加入新房間 (使用新的 Z)
  const newRooms = getSurroundingChunks(newX, newY, nz);
  newRooms.forEach(room => socket.join(room));
}

// ✅ [優化版] 將新視野內的鄰居推播給「自己」
function syncNeighborsToPlayer(socket, myUserId, myX, myY, myZ) {
  // 1. 預先計算視野邊界 (Bounding Box)，比每次迴圈呼叫 Math.abs 快非常多
  const minX = myX - 50;
  const maxX = myX + 50;
  const minY = myY - 50;
  const maxY = myY + 50;
  const z = myZ ?? 0;

  // ✅ 同步玩家
  for (const pid in players) {
    if (pid === String(myUserId)) continue;
    
    const p = players[pid];
    // 優先檢查 Z 軸與物件是否存在，再檢查 X/Y 邊界
    if (p && (p.z ?? 0) === z &&
        p.x >= minX && p.x <= maxX && 
        p.y >= minY && p.y <= maxY) {
      
      socket.emit("position_update", {
        userId: pid,
        x: p.x, y: p.y, z: p.z,
        name: p.name,
        icon: p.icon, icon_num: p.icon_num,
        facing: p.facing, frame: p.frame,
        hp: p.hp, max_hp: p.stats?.max_hp,
        mount: p.mount || null
      });
    }
  }
  
  // ✅ 同步 NPC (npcs 本身是 Map，使用 .values() 是 iterator 尚可接受)
  for (const npc of npcs.values()) {
      if ((npc.z ?? 0) === z &&
          npc.x >= minX && npc.x <= maxX && 
          npc.y >= minY && npc.y <= maxY) {
          socket.emit("npc_updated", npc);
      }
  }
  
  // ✅ 同步 怪物 (改用 for...in，避免 Object.values() 產生多餘陣列消耗記憶體)
  for (const mid in monsters) {
      const m = monsters[mid];
      if (m && (m.z ?? 0) === z &&
          m.x >= minX && m.x <= maxX && 
          m.y >= minY && m.y <= maxY) {
          socket.emit("monster_spawn", m); 
      }
  }
}

// 在初始化時載入 NPC（可搭配 MySQL）
const npcs = new Map();

async function loadNPCs() {
  const [rows] = await db.query("SELECT * FROM mined_npc");
  for (const row of rows) {
    const key = `${row.x},${row.y},${row.z || 0}`;  // 加入 z，預設為 0
    npcs.set(key, row);
  }
  console.log(`✅ 已載入 ${npcs.size} 個 NPC`);
}
loadNPCs();

function isBattleZone(x, y, z = 0) {
  const key = `${x},${y},${z}`;
  const block = blocks.get(key);
  if (!block) return false;

  // 確認 put_item 是有效 JSON
  let putItem = {};
  try {
    if (typeof block.put_item === "string") {
      putItem = JSON.parse(block.put_item);
    } else if (typeof block.put_item === "object" && block.put_item !== null) {
      putItem = block.put_item;
    }
  } catch (e) {
    putItem = {};
  }

  // ✅ 判斷是否有 item_id = 30 的道具（戰鬥區設置）
  return putItem["30"] > 0;
}


// 👉 用來存放所有物品/魔法資料的記憶體快取
const gameItemData = {}; 

async function loadItemData() {
    try {
        // 撈取資料庫中所有的物品
        const [rows] = await db.query("SELECT * FROM `mined_item_name`");
        
        for (const row of rows) {

            gameItemData[row.id] = {
                id: row.id,
                name: row.name,
                type: row.type,
				placeable: row.placeable,
                description: row.description,
                effect: row.default_effect || {}, 
                icon: row.icon || {},            
                rarity: row.rarity,
                stackable: row.stackable
            };
        }
        
        console.log(`✅ 系統：成功載入 ${rows.length} 筆物品資料到記憶體！`);
        
    } catch (err) {
        console.error("❌ 系統：載入物品資料失敗！", err);
    }
}



function distanceBetween(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  return Math.sqrt(dx * dx + dy * dy);
}

async function playerRevive(userId, deathX, deathY, deathZ = 0) {
  // 1. 初始化復活點為大世界中心 (0,0,0)
  let newX = 0, newY = 0, newZ = 0;
  
  // 強制轉型
  const safeDeathZ = Number(deathZ) || 0;

  // ==========================================
  // 🅰️ 計算復活座標 (保持你原本穩定的邏輯)
  // ==========================================
  if (safeDeathZ !== 0) {
    // 裡世界死亡 -> 找入口
    const [portalRows] = await db.query(`
      SELECT x, y FROM mined_blocks WHERE id = ? AND z = 0 LIMIT 1
    `, [safeDeathZ]);

    if (portalRows.length > 0) {
      newX = portalRows[0].x;
      newY = portalRows[0].y;
      newZ = 0;
      console.log(`🔁 玩家 ${userId} 在小世界(z=${safeDeathZ})死亡，傳回入口 (${newX}, ${newY})`);
    } else {
      console.warn(`⚠️ 找不到小世界(z=${safeDeathZ})的入口，強制傳送回重生點 (0,0,0)`);
      newX = 0; newY = 0; newZ = 0;
    }

  } else {
    // 表世界死亡 -> 隨機/自家
    const [rows] = await db.query(`
      SELECT x, y FROM mined_blocks WHERE user_id = ? AND z = 0
    `, [userId]);

    const distantBlocks = rows.filter(row =>
      distanceBetween(deathX, deathY, row.x, row.y) >= 100
    );

    if (distantBlocks.length > 0) {
      const pick = distantBlocks[Math.floor(Math.random() * distantBlocks.length)];
      newX = pick.x;
      newY = pick.y;
    } else {
      let found = false;
      for (let i = 0; i < 50; i++) {
        const dx = Math.floor(Math.random() * 201) - 100;
        const dy = Math.floor(Math.random() * 201) - 100;
        const tryX = deathX + dx;
        const tryY = deathY + dy;

        if (distanceBetween(deathX, deathY, tryX, tryY) >= 100) {
          newX = tryX;
          newY = tryY;
          found = true;
          break;
        }
      }
      if (!found) { newX = 0; newY = 0; }
    }
    newZ = 0;
    console.log(`🔁 玩家 ${userId} 表世界復活於 (${newX}, ${newY}, ${newZ})`);
  }

  // ==========================================
  // 🅱️ 執行玩家狀態更新
  // ==========================================
  const socket = userSockets.get(userId);
  const player = players[userId];

  // 1. 告訴舊地點的鄰居我走了 (這段是必要的，不然會有殘影)
  if (player) {
    const oldChunkId = getChunkId(player.x, player.y, player.z);
    gameNamespace.to(oldChunkId).emit("player_left", { userId });

    // 更新記憶體
    player.x = newX;
    player.y = newY;
    player.z = newZ;
    player.hp = 1;

    // 更新全域位置表
    updateEntityLocation("p_" + userId, player.x, player.y, player.z ?? 0, newX, newY, newZ);
    
    // 🔵 AOI 更新訂閱 (雖然你現在用全廣播，但更新訂閱還是好的習慣)
    if (socket) {
        updatePlayerAOI(socket, newX, newY, newZ, player.x, player.y, player.z);
    }
  }

  // 2. 加入世界地圖緩存 & 寫入資料庫
  world.add(`${newX},${newY},${newZ}`);
  await db.query(`
    UPDATE mined_player_position SET x = ?, y = ?, z = ?, hp = 1 WHERE user_id = ?
  `, [newX, newY, newZ, userId]);

  // ==========================================
  // 3. 廣播復活 (使用你現在穩定的全服廣播)
  // ==========================================
  gameNamespace.emit("player_revive", {
    userId,
    x: newX,
    y: newY,
    z: newZ,
    hp: player?.hp || 1,
    maxHp: player?.stats?.max_hp || 100,
	name: players[userId]?.name,
	icon: players[userId]?.icon,
	icon_num: players[userId]?.icon_num,
	facing: players[userId]?.facing || 'down',
	frame: players[userId]?.frame || 1	
  });

  // ==========================================
  // 🔥 4. [關鍵修正] 呼叫 syncNeighborsToPlayer
  // ==========================================
  // 這行就是讓你復活後，立刻看到周圍「原本就站著不動」的人/怪/NPC
  if (socket) {
      syncNeighborsToPlayer(socket, userId, newX, newY, newZ);
  }
}



// ✅ 驗證使用者 Token 並綁定 userId
async function verifyToken(token) {
  try {
    const [rows] = await db.query("SELECT nid FROM typegame_stud_base WHERE token = ?", [token]);
    if (rows.length > 0) return rows[0].nid;
    return null;
  } catch (err) {
    console.error("驗證 token 失敗", err);
    return null;
  }
}




function calcMagicDamage(player, spell) {
  // 1. 取得玩家基礎屬性 (如果沒有 max_attack，給個預設值 1 防呆)
  const stats = player.stats || {};
  const baseAtk = stats.max_attack || 1; 
  
  // 2. 從伺服器驗證過的 spell 物件中，讀取 matk (沒設定的話預設為 0)
  const matk = spell?.effect?.matk || 0;

  // 3. 計算 1 ~ matk 的隨機魔法傷害
  let magicBonus = 0;
  if (matk > 0) {
    magicBonus = Math.floor(Math.random() * matk) + 1;
  }

  // 4. 總攻擊力 = 物理攻擊最大值 + 隨機魔法傷害
  const totalDamage = baseAtk + magicBonus;

  return totalDamage;
}


// === 1) 怪物模板載入：保留原樣 ===
async function loadMonstersFromDatabase() {
  const [monsterRows] = await db.query(`SELECT * FROM mined_monster`);
  for (const row of monsterRows) {
    monsterTemplates[row.id] = {
      id: row.id,
      name: row.name,
      hp: row.hp,
      atk: row.atk ?? 5,
      icon: row.icon,
      icon_num: row.icon_num,
      act: row.act ?? 0,
      frameCols: row.frame_cols ?? 3,
      frameRows: row.frame_rows ?? 4,
      frameWidth: row.frame_width ?? 48,
      frameHeight: row.frame_height ?? 48,
      x: -999, // 暫時離線
      y: -999
    };
  }
}

// === 2) 共用常數/工具 ===
const activeSpawnKeys = new Set(); // 每個生怪點一個 interval 防重複
const MONSTER_SLOT_FACTOR = 1000;
const getFixedMonsterId = (spawnId, slot) => (spawnId * MONSTER_SLOT_FACTOR + slot);



function isPassableAt(x, y, z) {
  const key = `${x},${y},${z}`;
  return world.has(key); // 若你有更嚴謹的 DB 驗證，改成查 DB 的 isPassable(...)
}

// autotile（自動地形 tileY=-1）通行判定，與 dig/func_autotile.js、
// dig/build_tile.php、dig/item_place.php 同步；改表時四處一起改。
// 回傳 0/1，查不到種類回傳 null（呼叫端再走原本的 DB 查詢）。
function autotilePassable(img, kind) {
  kind = Math.trunc(Number(kind));
  if (/_A1\.png$/.test(img)) {
    // A1 水域種類順序與 func_autotile.js 的 A1_DEFS 相同，水域可通行、人物半透明（passable=3）
    const table = {
      "img/tilesets/Outside_A1.png": [3, 3, 3, 3, 3, 3, 3, 3, 3, 0],
      "img/tilesets/Inside_A1.png": [3, 3, 3, 3, 3, 3],
    };
    const row = table[img];
    return row && kind >= 0 && kind < row.length ? row[kind] : null;
  }
  if (/_A2\.png$/.test(img)) {
    if (kind < 0 || kind >= 32) return null;
    const blocked = {
      "img/tilesets/Outside_A2.png": [6, 14, 21, 22, 29, 30],
      "img/tilesets/Inside_A2.png": [4, 7, 12, 15, 20, 23, 28, 30, 31],
    };
    return (blocked[img] || []).includes(kind) ? 0 : 1;
  }
  return null;
}

function isOccupiedByPlayer(x, y, z) {
  return Object.values(players).some(p => p.x === x && p.y === y && p.z === z);
}

function isOccupiedByMonster(x, y, z) {
  return Object.values(monsters).some(m => m.x === x && m.y === y && m.z === z);
}

// === 3) 移除：countMonstersAround（已不再使用） ===
// (刪掉舊的 countMonstersAround 定義)

// === 4) 生怪主函式（保留名稱 spawnMonster，但改為支援固定ID/槽位） ===
/**
 * 以指定生怪點附近嘗試生成怪物；支援固定 ID/槽位
 * @param {number} monsterIdFromTemplate  來自 mined_monster 的模板ID
 * @param {number} originX
 * @param {number} originY
 * @param {number} originZ
 * @param {object} options
 *   - forcedId?: number         // 固定怪物ID（spawnId*1000+slot）
 *   - spawnId?: number          // 生怪點ID
 *   - spawnSlot?: number        // 槽位（1..max_count）
 *   - tryRange?: number         // 嘗試範圍，預設 2 => 5x5
 *   - tryTimes?: number         // 嘗試次數，預設 20
 *   - （為相容，可接受舊參數但會被忽略：checkLimit/limitRadius/schedule/intervalSec/maxCount）
 */
function spawnMonster(monsterIdFromTemplate, originX, originY, originZ = 0, options = {}) {
  const {
    forcedId,
    spawnId,
    spawnSlot,
    tryRange = 1,
    tryTimes = 10,
    // 以下舊參數為相容而接收，但不再使用：
    // checkLimit, schedule, intervalSec, maxCount, limitRadius
  } = options;

  const base = monsterTemplates[monsterIdFromTemplate];
  if (!base) return false;

  for (let i = 0; i < tryTimes; i++) {
    const dx = Math.floor(Math.random() * (tryRange * 2 + 1)) - tryRange;
    const dy = Math.floor(Math.random() * (tryRange * 2 + 1)) - tryRange;
    const x = originX + dx;
    const y = originY + dy;
    const z = originZ;

    if (!isPassableAt(x, y, z)) continue;
    if (isOccupiedByPlayer(x, y, z)) continue;
    if (isOccupiedByMonster(x, y, z)) continue;

    const id = forcedId ?? (Date.now() + Math.floor(Math.random() * 10000)); // 後備用，理論上不會走到
    monsters[id] = {
      id,
      spawn_id: spawnId ?? null,
      spawn_slot: spawnSlot ?? null,
      monster_id: monsterIdFromTemplate,
      x, y, z,
      hp: base.hp,
      maxHp: base.hp,
      name: base.name,
      atk: base.atk ?? 5,
      icon: base.icon,
      icon_num: base.icon_num,
      act: base.act ?? 0,
      facing: "down",
      frame: 1,
      hateMap: {},
      frameCols: base.frameCols ?? 3,
      frameRows: base.frameRows ?? 4,
      frameWidth: base.frameWidth ?? 48,
      frameHeight: base.frameHeight ?? 48
    };

    gameNamespace.emit("monster_spawn", monsters[id]); // ✅ 廣播包含 z
    return true;
  }

  return false; // 這輪找不到合法格
}

// === 5) 對單一生怪點做 reconcile：缺哪個槽就補哪個固定ID ===
function isMonsterAliveById(monsterFixedId) {
  return !!monsters[monsterFixedId];
}

function reconcileSpawnPoint(spawnRow) {
  const spawnId = spawnRow.id;
  const monsterIdFromTemplate = spawnRow.monster_id;
  const ox = spawnRow.x;
  const oy = spawnRow.y;
  const oz = spawnRow.z ?? 0;
  const maxCount = Math.max(1, Number(spawnRow.max_count || 1));

  for (let slot = 1; slot <= maxCount; slot++) {
    const fixedId = getFixedMonsterId(spawnId, slot);
    if (!isMonsterAliveById(fixedId)) {
      spawnMonster(monsterIdFromTemplate, ox, oy, oz, {
        forcedId: fixedId,
        spawnId,
        spawnSlot: slot,
        tryRange: 1,
        tryTimes: 10
      });
    }
  }

  // （可選）如果你想在 max_count 變小時清理多餘的槽位怪：
  // for (const m of Object.values(monsters)) {
  //   if (m.spawn_id === spawnId && (m.spawn_slot || 0) > maxCount) {
  //     // 這類怪超出槽位，決定是否移除（或交給別的清理流程）
  //   }
  // }
}

// === 6) 啟動：讀生怪點 → 先 reconcile 一次 → 每點一個 interval 定期 reconcile ===
async function spawnMonstersFromSpawnPoints() {
  const [spawnRows] = await db.query(`SELECT * FROM mined_monster_spawn WHERE active = 1`);

  for (const row of spawnRows) {
    const spawnId = row.id;
    const key = `spawn:${spawnId}`;
    const intervalMs = Math.max(5, Number(row.interval_sec || 60)) * 1000;

    // 啟動前預載該點周邊 world（保底）
    // （也可等下面 preloadWorldAroundSpawnPoints 批次做）
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        world.add(`${row.x + dx},${row.y + dy},${row.z ?? 0}`);
      }
    }

    // 先補齊一次
    reconcileSpawnPoint(row);

    // 每個生怪點只啟一次 interval
    if (activeSpawnKeys.has(key)) continue;
    activeSpawnKeys.add(key);

    setInterval(() => {
      try {
        reconcileSpawnPoint(row);
      } catch (e) {
        console.error(`[reconcileSpawnPoint] spawnId=${spawnId} error:`, e);
      }
    }, intervalMs);
  }
}

// === 7) world 的保底預載：保留原名 ===
function preloadWorldAroundMonsters() {
  for (const m of Object.values(monsters)) {
    const z = m.z ?? 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${m.x + dx},${m.y + dy},${z}`;
        world.add(key);
      }
    }
  }
}

async function preloadWorldAroundSpawnPoints() {
  const [rows] = await db.query("SELECT x, y, z FROM mined_monster_spawn WHERE active = 1");
  for (const { x, y, z } of rows) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${x + dx},${y + dy},${z ?? 0}`;
        world.add(key);
      }
    }
  }
}



function shuffledDirs() {
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  for (let i = dirs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
  }
  return dirs;
}

// ✅ 怪物攻擊邏輯
async function handleMonsterAttack(m, now) {
  if (m.act !== 1) return false;

  // 攻擊冷卻 1000ms
  if (m.nextAttackAt && now < m.nextAttackAt) return false;

  const mz = m.z ?? 0;
  let targetId = null;
  let targetPlayer = null;
  let maxHate = -1;

  // 1. 搜尋仇恨目標
  for (const [uid, hate] of Object.entries(m.hateMap || {})) {
    const p = players[uid];
    if (!p || (p.z ?? 0) !== mz) continue; // 確保 p.z 存在
    const dist = Math.abs(p.x - m.x) + Math.abs(p.y - m.y);
    if (dist === 1 && hate > maxHate) {
      maxHate = hate;
      targetId = uid;
      targetPlayer = p;
    }
  }

  if (!targetId || !targetPlayer) {
    // ❗ 前搖中目標走開了：站著蓄力到前搖結束，然後揮空（走位可以躲掉）
    if (m.windupUntil) {
      if (now >= m.windupUntil) {
        m.windupUntil = 0;
        m.nextAttackAt = now + 400;
      }
      return true;
    }
    return false;
  }

  // ===========================================
  // ❗ 攻擊前搖：先蓄力約 0.5 秒（頭上驚嘆號），再真正打下去
  // ===========================================
  if (!m.windupUntil) {
    m.windupUntil = now + 500;
    const wdx = targetPlayer.x - m.x;
    const wdy = targetPlayer.y - m.y;
    m.facing = Math.abs(wdx) > Math.abs(wdy)
      ? (wdx > 0 ? "right" : "left")
      : (wdy > 0 ? "down" : "up");
    const chunkId = getChunkId(m.x, m.y, mz);
    gameNamespace.to(chunkId).emit("monster_windup", {
      id: m.id, targetId, duration: 650,
      x: m.x, y: m.y, z: m.z, facing: m.facing
    });
    gameNamespace.to(chunkId).emit("monster_move", {
      id: m.id, x: m.x, y: m.y, z: m.z, facing: m.facing, frame: m.frame
    });
    return true; // 蓄力中不移動
  }
  if (now < m.windupUntil) return true; // 還在蓄力
  m.windupUntil = 0;

  // ===========================================
  // ⚔️ 執行攻擊邏輯
  // ===========================================
  
  // 2. 計算並扣除血量
  const damage = m.atk ?? 5;
  targetPlayer.hp -= damage;
  if (targetPlayer.hp < 0) targetPlayer.hp = 0;

  // 3. 設定怪物面向
  const dxTo = targetPlayer.x - m.x;
  const dyTo = targetPlayer.y - m.y;
  m.facing = Math.abs(dxTo) > Math.abs(dyTo)
    ? (dxTo > 0 ? "right" : "left")
    : (dyTo > 0 ? "down" : "up");

  // 4. 更新狀態
  m.frame = ((m.frame || 0) + 1) % 3;
  m.nextAttackAt = now + 1000;
  
  // 🟢 [AOI 修正] 取得怪物所在的 Chunk
  const chunkId = getChunkId(m.x, m.y, mz);

  // 🟢 [AOI 修正] 只對該區塊廣播怪物揮刀動作
  gameNamespace.to(chunkId).emit("monster_move", {
    id: m.id,
    x: m.x,
    y: m.y,
    z: m.z,
    facing: m.facing,
    frame: m.frame
  });

  // 5. 廣播「扣血」封包
  const hpUpdateData = {
    userId: targetId,
    hp: targetPlayer.hp,
    maxHp: targetPlayer.stats?.max_hp || 100,
    gx: targetPlayer.x,
    gy: targetPlayer.y,
    gz: targetPlayer.z,
    isDamage: true
  };

  // 針對個人發送 (保持不變)
  if (userSockets.has(targetId)) {
      userSockets.get(targetId).emit("player_hp_update", hpUpdateData);
  } else {
      // 後備方案：如果 userSockets 沒抓到，用 namespace 找
      for (const [sid, s] of gameNamespace.sockets) {
        if (s.userId === targetId) {
          s.emit("player_hp_update", hpUpdateData);
          break;
        }
      }
  }

  // 🟢 [AOI 修正] 扣血特效也只廣播給附近的人
  // 原本: gameNamespace.emit("player_hp_update", hpUpdateData);
  gameNamespace.to(chunkId).emit("player_hp_update", hpUpdateData);

  // ===========================================
  // 💀 死亡與復活邏輯
  // ===========================================
  if (targetPlayer.hp <= 0) {
    await playerRevive(targetId, targetPlayer.x, targetPlayer.y, targetPlayer.z);
  }

  return true;
}



// ✅ 怪物移動邏輯
function handleMonsterMove(m, now) {
  const mz = m.z ?? 0;
  m.hateMap = m.hateMap || {};

  // ⭐ 1. 清除失效仇恨 (保持不變)
  for (const uid of Object.keys(m.hateMap)) {
    const p = players[uid];
    if (!p || (p.z ?? 0) !== mz) {
      delete m.hateMap[uid];
      continue;
    }
    const dist = Math.abs(p.x - m.x) + Math.abs(p.y - m.y);
    if (dist > 24) { delete m.hateMap[uid]; }
  }

  const hasHatred = Object.keys(m.hateMap).length > 0;
  const moveInterval = hasHatred ? 300 : 3000;

  if (m.nextMoveAt && now < m.nextMoveAt) return false;

  let dx = 0, dy = 0, moved = false;
  let targetUserId = null;

  // ⭐ 2. 找仇恨目標 (保持不變)
  if (m.act === 1 && hasHatred) {
    let maxHate = -1;
    for (const [uid, hate] of Object.entries(m.hateMap)) {
      const p = players[uid];
      if (!p || (p.z ?? 0) !== mz) continue;
      if (hate > maxHate) {
        maxHate = hate;
        targetUserId = uid;
      }
    }
  }

  const target = players[targetUserId];

  // ⭐ 3. 追擊邏輯 (保持不變)
  if (target) {
    const dxTotal = target.x - m.x;
    const dyTotal = target.y - m.y;
    const dist = Math.abs(dxTotal) + Math.abs(dyTotal);

    if (dist === 1) {
      m.hateMap[targetUserId] = (m.hateMap[targetUserId] || 0) + 2;
      return false; 
    }

    const tryDirs = [];
    if (Math.abs(dxTotal) > Math.abs(dyTotal)) {
      tryDirs.push([dxTotal > 0 ? 1 : -1, 0], [0, dyTotal > 0 ? 1 : -1]);
    } else {
      tryDirs.push([0, dyTotal > 0 ? 1 : -1], [dxTotal > 0 ? 1 : -1, 0]);
    }

    for (const [dxTry, dyTry] of tryDirs) {
      const tx = m.x + dxTry, ty = m.y + dyTry;
      if (canMoveToOptimized(tx, ty, mz, "m_" + m.id)) {
        dx = dxTry; dy = dyTry; moved = true; break;
      }
    }

    if (!moved) {
      for (const [dxTry, dyTry] of shuffledDirs()) {
        const tx = m.x + dxTry, ty = m.y + dyTry;
        if (canMoveToOptimized(tx, ty, mz, "m_" + m.id)) {
          dx = dxTry; dy = dyTry; moved = true; break;
        }
      }
    }
  }

  // ⭐ 4. 遊走邏輯 (保持不變)
  if (!moved) {
    for (const [dxTry, dyTry] of shuffledDirs()) {
      const tx = m.x + dxTry, ty = m.y + dyTry;
      if (canMoveToOptimized(tx, ty, mz, "m_" + m.id)) {
        dx = dxTry; dy = dyTry; moved = true; break;
      }
    }
    if (!moved) return false;
  }

  const newX = m.x + dx;
  const newY = m.y + dy;
  if (!canMoveToOptimized(newX, newY, mz, "m_" + m.id)) return false;

  // ⭐ 5. 執行移動與 AOI 處理
  
  // 紀錄舊的 Chunk ID
  const oldChunkId = getChunkId(m.x, m.y, mz);

  // 更新位置表與狀態
  updateEntityLocation("m_" + m.id, m.x, m.y, mz, newX, newY, mz);
  m.x = newX; m.y = newY; 
  
  // 設定面向
  let facing = m.facing || "down";
  if (dx === 1) facing = "right";
  else if (dx === -1) facing = "left";
  else if (dy === 1) facing = "down";
  else if (dy === -1) facing = "up";
  m.facing = facing;
  
  m.frame = ((m.frame || 0) + 1) % 3;
  m.nextMoveAt = now + moveInterval;

  // 計算新的 Chunk ID
  const newChunkId = getChunkId(newX, newY, mz);

  // 🟢 [AOI 修正] 建構廣播封包
  const movePacket = {
    id: m.id, x: m.x, y: m.y, z: m.z, facing, frame: m.frame
  };

  // 🟢 [AOI 修正] 情況 A: 還在同一個區塊 -> 只廣播給該區塊
  if (oldChunkId === newChunkId) {
      gameNamespace.to(newChunkId).emit("monster_move", movePacket);
  } 
  // 🟢 [AOI 修正] 情況 B: 跨區塊了 -> 兩個區塊都要通知
  else {
      // 通知舊區塊的人 (怪物離開邊界了)
      gameNamespace.to(oldChunkId).emit("monster_move", movePacket);
      // 通知新區塊的人 (怪物走進來了)
      gameNamespace.to(newChunkId).emit("monster_move", movePacket);
  }

  return true;
}


// ✅ 獨立的玩家掃描函式 (不受移動冷卻限制)
function scanForPlayers(m, now) {
  if (m.act !== 1) return false;
  const mz = m.z ?? 0;
  m.hateMap = m.hateMap || {};

  // 如果目前沒仇恨，才主動搜尋
  if (Object.keys(m.hateMap).length === 0) {
    const viewRange = 12; // 偵測範圍
    for (const [uid, p] of Object.entries(players)) {
      if (!p || p.z !== mz) continue;
	  if (String(uid) === '213') continue;
      const dist = Math.abs(p.x - m.x) + Math.abs(p.y - m.y);
      if (dist <= viewRange) {
        m.hateMap[uid] = 1; // 發現玩家，建立初始仇恨
        
        // ⚡【關鍵】發現玩家時，立刻縮短下一次行動時間為現在
        // 這樣主迴圈下一行執行移動/攻擊時，冷卻就已經到期了
        m.nextMoveAt = now; 
        return true;
      }
    }
  }
  return false;
}

// ✅ 怪物邏輯主迴圈 (已優化：無人區塊怪物休眠)
setInterval(async () => {
  const now = Date.now();

  for (const id in monsters) {
    const m = monsters[id];
    if (!m) continue;

    // =========================================================
    // 🟢 [效能優化] AOI 休眠機制
    // =========================================================
    // 1. 算出這隻怪物目前在哪個區塊
    const chunkId = getChunkId(m.x, m.y, m.z ?? 0);

    // 2. 檢查這個區塊的「房間」是否存在且有人
    // Socket.IO 的 adapter.rooms 是一個 Map，存著所有房間的連線資訊
    const room = gameNamespace.adapter.rooms.get(chunkId);

    // 3. 如果房間不存在(沒人訂閱) 或 房間人數為 0，怪物進入休眠
    // (注意：因為我們有做 updatePlayerAOI，玩家會訂閱周圍九宮格，
    // 所以只要玩家靠近，怪物就會自動醒來，不用擔心看不到)
    if (!room || room.size === 0) {
        continue; // 跳過這隻怪，不執行下面的 AI
    }
    // =========================================================

    // 1. ⚡ 掃描玩家 (不設冷卻，每 300ms 掃一次)
    scanForPlayers(m, now);

    // 2. ⚔️ 處理攻擊
    const attacked = await handleMonsterAttack(m, now);
    
    // 3. 🏃 處理移動 (如果沒在攻擊才移動)
    if (!attacked) {
      handleMonsterMove(m, now);
    }
  }
}, 300);


setInterval(() => {
  const updates = [];

  for (const [userId, player] of Object.entries(players)) {
    const z = player.z ?? 0;
    const key = `${player.x},${player.y},${z}`;
    const block = blocks.get(key);
    const owner = block?.user_id;

    // --- 1. 解析腳下土地的特殊道具 (put_item) ---
    // 現在不論是不是自己的地，都要解析，因為要看腳下有沒有公共回魔道具
    let putItem = {};
    if (block) {
      try {
        if (typeof block.put_item === "string") {
          putItem = JSON.parse(block.put_item);
        } else if (typeof block.put_item === "object" && block.put_item !== null) {
          putItem = block.put_item;
        }
      } catch (e) {
        putItem = {};
      }
    }

    // --- 2. 狀態與防呆判定 ---
    const maxHp = player.stats?.max_hp || 100;
    const maxMp = player.stats?.max_mp || 50; 
    
    if (player.hp === undefined) player.hp = 1;
    if (player.mp === undefined) player.mp = 0;

    // 定義兩把新鎖：
    const isStandingOnOwnLand = (owner === parseInt(userId)); // 鎖1：是否站在自己領地
    const isStandingOnManaWell = (putItem["31"] > 0);         // 鎖2：腳下是否有回魔道具

    // 【效能優化】如果既不在自己領地，也沒踩在回魔陣上，就直接跳過不處理
    if (!isStandingOnOwnLand && !isStandingOnManaWell) continue;

    let hpChanged = false;
    let mpChanged = false;
    let hpOwnedCount = 0; // 回血用：自己領地的數量
    let mpOwnedCount = 0; // 回魔用：有道具 31 的數量 (不分主人)

    // --- 3. 掃描九宮格 ---
    if (player.hp < maxHp || player.mp < maxMp) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = player.x + dx;
          const ny = player.y + dy;
          const nkey = `${nx},${ny},${z}`;
          const nBlock = blocks.get(nkey);

          if (!nBlock) continue; // 如果那格沒有資料，直接跳過

          // [回血加成] 只看是不是自己的領地
          if (nBlock.user_id === parseInt(userId)) {
            hpOwnedCount++;
          }

          // [回魔加成] 只看有沒有道具 31，完全不看 user_id 是誰
          if (player.mp < maxMp) {
            let nPutItem = {};
            try {
              if (typeof nBlock.put_item === "string") {
                nPutItem = JSON.parse(nBlock.put_item);
              } else if (typeof nBlock.put_item === "object" && nBlock.put_item !== null) {
                nPutItem = nBlock.put_item;
              }
            } catch (e) {
              nPutItem = {};
            }

            if (nPutItem["31"] > 0) {
              mpOwnedCount++;
            }
          }
        }
      }
    }

    // --- 4. 回血邏輯 (私人設施) ---
    // 條件：必須站在自己的領地上 (isStandingOnOwnLand)
    if (isStandingOnOwnLand && player.hp < maxHp) {
      const hpRegen = Math.min(1 + hpOwnedCount, 10);
      const newHp = Math.min(player.hp + hpRegen, maxHp);
      
      if (newHp !== player.hp) {
        const gainedHp = newHp - player.hp;
        player.hp = newHp;
        hpChanged = true;

        gameNamespace.emit("player_hp_update", { userId, hp: player.hp, maxHp });
        gameNamespace.emit("player_hp_gain", { userId, amount: gainedHp, x: player.x, y: player.y, z });
      }
    }

    // --- 5. 回魔邏輯 (公共設施) ---
    // 條件：必須站在有道具 31 的土地上 (isStandingOnManaWell)，不論土地是誰的
    if (isStandingOnManaWell && player.mp < maxMp) {
      const mpRegen = Math.floor((mpOwnedCount - 1) / 4) + 1;
      const newMp = Math.min(player.mp + mpRegen, maxMp);

      if (newMp !== player.mp) {
        const gainedMp = newMp - player.mp; 
        player.mp = newMp;
        mpChanged = true;

        gameNamespace.emit("player_mp_update", { userId, mp: player.mp, maxMp });
        gameNamespace.emit("player_mp_gain", { userId, amount: gainedMp, x: player.x, y: player.y, z });
      }
    }

    // --- 6. 記錄需要更新的資料 ---
    if (hpChanged || mpChanged) {
      updates.push({
        userId,
        hp: player.hp,
        mp: player.mp
      });
    }
  }

  // --- 7. 批次 UPDATE 資料庫 ---
  if (updates.length > 0) {
    const sql = `
      UPDATE mined_player_position
      SET 
        hp = CASE user_id
          ${updates.map(u => `WHEN ${u.userId} THEN ${u.hp}`).join(" ")}
        END,
        mp = CASE user_id
          ${updates.map(u => `WHEN ${u.userId} THEN ${u.mp}`).join(" ")}
        END
      WHERE user_id IN (${updates.map(u => u.userId).join(",")})
    `;

    db.query(sql).catch(err =>
      console.error("HP/MP batch update error:", err)
    );
  }
}, 5000);





/**
 * 處理所有 NPC 移動（含一般 NPC 與 pet）
 * @param {Map} npcs - NPC Map，key = "x,y,z"
 * @param {Object} onlinePlayers - 線上玩家列表 { userId: {x, y, z, ...} }
 * @param {Set} world - 已挖掘區塊集合
 * @param {Function} isPassable - 判斷格子是否可通行 function(x, y, z)
 * @param {Object} players - 線上玩家物件，用於碰撞檢查
 * @param {Object} io - Socket.IO 物件
 */
function updateNpcMovement(npcs, onlinePlayers, world, isPassable, players, io) {
  const now = Date.now();
  const pendingUpdates = []; 
  const occupiedInThisTick = new Set(); 

  for (const key of npcs.keys()) {
    occupiedInThisTick.add(key);
  }

  for (const [oldKey, npc] of npcs) {
    if (npc.type === 'mount') continue; // 🐎 坐騎不自己移動
    const currentZ = npc.z ?? 0;

    // --- 預先處理寵物狀態 ---
    let isFollowing = false;
    let owner = null;

    if (npc.type === 'pet') {
      owner = onlinePlayers[npc.user_id];
      try {
        const config = JSON.parse(npc.message || "{}");
        isFollowing = !!config.follow;
      } catch (e) {}
    }

    // --- 設定移動間隔 ---
    let moveInterval = 3000; 

    if (npc.type === 'pet') {
      // 只有在「主人在線」且「開啟跟隨」時，才使用高速 (300ms)
      if (owner && isFollowing) {
        moveInterval = 300; 
      } else {
        // 其他情況 (主人離線、隨機遊走) 改為 5秒動一次
        moveInterval = 5000; 
      }
    }

    // 時間沒到就跳過
    if (npc.nextMoveAt && now < npc.nextMoveAt) continue;

    // 🟢【關鍵修正】先更新下次移動時間！
    // 這樣後面複製 npc 資料 (...npc) 到 pendingUpdates 時，才會包含這個正確的新時間
    npc.nextMoveAt = now + moveInterval;


    let newX = npc.x;
    let newY = npc.y;
    let newZ = currentZ;
    let facing = npc.facing ?? 'down';
    let positionChanged = false;

    // --- 寵物移動邏輯 ---
    if (npc.type === 'pet') {
      
      if (owner && isFollowing) {
        const ownerZ = owner.z ?? 0;
        const dx = owner.x - npc.x;
        const dy = owner.y - npc.y;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));

        // A. 跨樓層或距離過遠 -> 觸發傳送
        if (ownerZ !== currentZ || dist > 12) {
          const searchOffsets = [
            [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], 
            [1, 1], [-1, 1], [1, -1], [-1, -1],
            [2, 0], [-2, 0], [0, 2], [0, -2],
            [2, 1], [2, -1], [-2, 1], [-2, -1],
            [1, 2], [1, -2], [-1, 2], [-1, -2],
            [2, 2], [2, -2], [-2, 2], [-2, -2]
          ];
          
          let foundSafeSpot = false;
          for (const [ox, oy] of searchOffsets) {
            const tx = owner.x + ox;
            const ty = owner.y + oy;
            const targetKey = `${tx},${ty},${ownerZ}`;

            if (canMoveToNpc(tx, ty, ownerZ, "n_" + npc.id) && !occupiedInThisTick.has(targetKey)) {
              newX = tx;
              newY = ty;
              newZ = ownerZ;
              foundSafeSpot = true;
              break;
            }
          }
          if (foundSafeSpot) positionChanged = true;
        } 
        // B. 距離很近且主人沒動 -> 待命
        else if (dist <= 2) {
          // 不執行移動
        } 
        // C. 正常跟隨移動
        else {
          let targetDirs = [];
          if (Math.abs(dx) >= Math.abs(dy)) {
            targetDirs.push({ x: dx > 0 ? 1 : -1, y: 0, face: dx > 0 ? "right" : "left" });
            targetDirs.push({ x: 0, y: dy > 0 ? 1 : -1, face: dy > 0 ? "down" : "up" });
          } else {
            targetDirs.push({ x: 0, y: dy > 0 ? 1 : -1, face: dy > 0 ? "down" : "up" });
            targetDirs.push({ x: dx > 0 ? 1 : -1, y: 0, face: dx > 0 ? "right" : "left" });
          }

          for (const dir of targetDirs) {
            const tx = npc.x + dir.x;
            const ty = npc.y + dir.y;
            const targetKey = `${tx},${ty},${currentZ}`;
            
            if (canMoveToNpc(tx, ty, currentZ, "n_" + npc.id) && !occupiedInThisTick.has(targetKey)) {
              newX = tx;
              newY = ty;
              facing = dir.face;
              positionChanged = true;
              break;
            }
          }

          if (!positionChanged) {
            const escapeDirs = [[1,0],[-1,0],[0,1],[0,-1]].sort(() => Math.random() - 0.5);
            for (const [ex, ey] of escapeDirs) {
              const tx = npc.x + ex;
              const ty = npc.y + ey;
              const targetKey = `${tx},${ty},${currentZ}`;
              if (canMoveToNpc(tx, ty, currentZ, "n_" + npc.id) && !occupiedInThisTick.has(targetKey)) {
                newX = tx;
                newY = ty;
                facing = ex !== 0 ? (ex > 0 ? "right" : "left") : (ey > 0 ? "down" : "up");
                positionChanged = true;
                break;
              }
            }
          }
        }

      } 
      else if (npc.can_move) {
        // 主人不在線 或 關閉跟隨 -> 執行隨機遊走
        const moved = randomNpcMove(npc, world, isPassable, players, npcs);
        if (moved) {
          const targetKey = `${moved.newX},${moved.newY},${currentZ}`;
          if (!occupiedInThisTick.has(targetKey)) {
            newX = moved.newX;
            newY = moved.newY;
            facing = moved.facing;
            positionChanged = true;
          }
        }
      }
    }
    // --- 一般 NPC 隨機移動 ---
    else if (npc.type === 'npc' && npc.can_move) {
      const moved = randomNpcMove(npc, world, isPassable, players, npcs);
      if (moved) {
        const targetKey = `${moved.newX},${moved.newY},${currentZ}`;
        if (!occupiedInThisTick.has(targetKey)) {
          newX = moved.newX;
          newY = moved.newY;
          facing = moved.facing;
          positionChanged = true;
        }
      }
    }

    // --- 收集需要更新的內容 ---
    if (positionChanged || newX !== npc.x || newY !== npc.y || newZ !== currentZ) {
      const newKey = `${newX},${newY},${newZ}`;
      
      occupiedInThisTick.delete(oldKey);
      occupiedInThisTick.add(newKey);

      pendingUpdates.push({
        oldKey: oldKey,
        newKey: newKey,
        npcData: { ...npc, x: newX, y: newY, z: newZ, facing: facing }
      });
    }
  }

// --- 最後統一執行 Map 更新與廣播 ---
  for (const item of pendingUpdates) {
    const oldNpc = npcs.get(item.oldKey); 

    if (oldNpc) {
       // 1. 更新伺服器端的空間索引 (Spatial Hash / Grid)
       // 確保伺服器知道舊位置已經空了，新位置有東西
       updateEntityLocation(
         "n_" + oldNpc.id,        
         oldNpc.x, oldNpc.y, oldNpc.z ?? 0, 
         item.npcData.x, item.npcData.y, item.npcData.z ?? 0
       );

       // 2. 計算「舊」區塊 ID 與「新」區塊 ID
       const oldChunkId = getChunkId(oldNpc.x, oldNpc.y, oldNpc.z);
       const newChunkId = getChunkId(item.npcData.x, item.npcData.y, item.npcData.z);

       // 3. 準備封包資料
       const movePacket = {
         id: item.npcData.id,
         x: item.npcData.x,
         y: item.npcData.y,
         z: item.npcData.z,
         facing: item.npcData.facing
       };

       // 4. 廣播給「新」區塊的玩家 (讓他們看到寵物移動過來)
       io.of("/game").to(newChunkId).emit("npc_move", movePacket);

       // 5. 🟢【關鍵修正】如果跨越了區塊 (例如傳送、切換樓層)，也要通知「舊」區塊的玩家
       if (oldChunkId !== newChunkId) {
         // 發送同樣的 move 封包給舊區塊
         // 舊區塊的玩家收到後，發現座標 (x, y, z) 已經跳到十萬八千里外 (或不同 Z 軸)
         // 他們的前端繪圖邏輯就會自動把這個 NPC 隱藏或移除
         io.of("/game").to(oldChunkId).emit("npc_move", movePacket);
       }
    }

    // 6. 更新記憶體資料
    npcs.delete(item.oldKey);
    npcs.set(item.newKey, item.npcData);
  }
	
	
}




// 專門給 NPC/寵物使用
function canMoveToNpc(x, y, z, selfId) {
  // 直接呼叫核心優化函式
  return canMoveToOptimized(x, y, z, selfId);
}


// --------------------------
// 隨機移動輔助函式
// --------------------------
function randomNpcMove(npc, world, isPassable, players, npcs) {
  const z = npc.z ?? 0;
  const directions = [
    [0, 1, "down"],
    [0, -1, "up"],
    [1, 0, "right"],
    [-1, 0, "left"]
  ];

  // 1. 隨機挑選方向
  const [dx, dy, facing] = directions[Math.floor(Math.random() * directions.length)];
  const newX = npc.x + dx;
  const newY = npc.y + dy;

  // 2. 【整合】使用優化檢查
  // 參數說明：傳入 newX, newY, z 以及最重要的 "n_" + npc.id (防止 ID 衝突)
  if (!canMoveToNpc(newX, newY, z, "n_" + npc.id)) {
    return false; // 撞牆或撞人，移動失敗
  }

  // 3. 移動成功，回傳新座標與面向
  return { newX, newY, facing };
}


setInterval(() => {
  updateNpcMovement(npcs, players, world, isPassable, players, io);
}, 200); // 每 0.2 秒檢查 NPC 是否需要移動







function log(...args) {
	const now = new Date().toLocaleString(); // 或用 .toISOString()
	console.log(`[${now}]`, ...args);
}


async function handleMonsterDrops(monster, userId) {
  const [drops] = await db.query(
    `SELECT d.*, n.type, n.name AS itemName FROM mined_drop_item d
     JOIN mined_item_name n ON d.item_id = n.id
     WHERE d.monster_id = ?`, [monster.monster_id]
  );

  if (!drops || drops.length === 0) {
    monster.hateMap = {};
    return;
  }

  const hateMap = monster.hateMap || {};
  const eligiblePlayers = Object.keys(hateMap).filter(uid => players[uid]);

  if (eligiblePlayers.length === 0) {
    console.log(`⚠️ 找不到有仇恨的玩家，掉落處理被忽略`);
    monster.hateMap = {};
    return;
  }

  // 將仇恨資料先整理成陣列，避免迴圈內重複呼叫 Object.keys
  const hateData = eligiblePlayers.map(uid => ({
    uid,
    baseHate: hateMap[uid] || 0
  }));

  // 用於暫存結算結果的記憶體容器
  const pendingStackables = {}; // key: "userId_itemId", value: { userId, itemId, amount, itemName }
  const pendingEquips = [];     // 存放獨立裝備 { userId, itemId, itemName }
  const playerMessages = {};    // 存放要發給玩家的合併訊息

  // ==========================================
  // 1. 在記憶體中結算所有掉落物分配
  // ==========================================
  for (const drop of drops) {
    if (Math.random() >= drop.chance) continue;

    const dropAmount = Math.floor(Math.random() * drop.amount) + 1;
    const itemId = drop.item_id;
    const itemType = drop.type;

    // 根據掉落機率給予仇恨加權倍率
    let hateMultiplier = 1;
    if (drop.chance < 0.1) hateMultiplier = 5;       
    else if (drop.chance < 0.3) hateMultiplier = 3;   
    else if (drop.chance < 0.6) hateMultiplier = 2; 

    // 重新計算加權後的總仇恨值
    let totalHate = 0;
    for (const p of hateData) {
      totalHate += p.baseHate * hateMultiplier;
    }

    const rand = Math.random() * totalHate;
    let sum = 0;
    let targetUserId = eligiblePlayers[0]; 

    for (const p of hateData) {
      sum += p.baseHate * hateMultiplier;
      if (rand <= sum) {
        targetUserId = p.uid;
        break;
      }
    }

    if (!targetUserId) continue;

    // --- 將分配結果寫入暫存容器 ---
    // 💥 稀有掉落標記（低機率或裝備）：前端顯示光柱與金色浮字
    const isRareDrop = drop.chance < 0.1 || itemType === 'equip';
    if (itemType !== 'equip') {
      const key = `${targetUserId}_${itemId}`;
      if (!pendingStackables[key]) {
        pendingStackables[key] = { userId: targetUserId, itemId, amount: 0, itemName: drop.itemName, rare: false };
      }
      pendingStackables[key].amount += dropAmount; // 合併同類型道具數量
      pendingStackables[key].rare = pendingStackables[key].rare || isRareDrop;
    } else {
      for (let i = 0; i < dropAmount; i++) {
        pendingEquips.push({ userId: targetUserId, itemId, itemName: drop.itemName, rare: isRareDrop });
      }
    }

    // 收集對應玩家的訊息
    if (!playerMessages[targetUserId]) playerMessages[targetUserId] = [];
    playerMessages[targetUserId].push(`${drop.itemName} x${dropAmount}`);
  }

  // ==========================================
  // 2. 批次處理資料庫寫入 (大幅降低 I/O 負載)
  // ==========================================

  // A. 處理可堆疊物品 (材料、消耗品等)
  const stackableItems = Object.values(pendingStackables);
  if (stackableItems.length > 0) {
    // 單次 Query 確認這些玩家是否已有該物品
    const conditions = stackableItems.map(() => `(user_id = ? AND item_id = ? AND equipped = 0)`).join(' OR ');
    const selectParams = stackableItems.flatMap(k => [k.userId, k.itemId]);
    
    const [existingRows] = await db.query(
      `SELECT id, user_id, item_id FROM mined_item WHERE ${conditions}`, 
      selectParams
    );

    const existingMap = new Map();
    for (const row of existingRows) {
      existingMap.set(`${row.user_id}_${row.item_id}`, row.id);
    }

    const updateData = [];
    const insertData = [];

    // 分類哪些要 UPDATE，哪些要 INSERT
    for (const item of stackableItems) {
      const rowId = existingMap.get(`${item.userId}_${item.itemId}`);
      if (rowId) {
        updateData.push({ id: rowId, amount: item.amount });
      } else {
        insertData.push(item);
      }
    }

    // 批次執行 UPDATE (使用 CASE WHEN)
    if (updateData.length > 0) {
      const updateCases = updateData.map(() => `WHEN id = ? THEN count + ?`).join(' ');
      const updateParams = updateData.flatMap(d => [d.id, d.amount]);
      const inPlaceholders = updateData.map(() => `?`).join(', ');
      
      // 補上 IN 條件的參數
      updateParams.push(...updateData.map(d => d.id)); 
      
      await db.query(`
        UPDATE mined_item 
        SET count = CASE ${updateCases} END 
        WHERE id IN (${inPlaceholders})
      `, updateParams);
    }

    // 批次執行 INSERT
    if (insertData.length > 0) {
      const insertPlaceholders = insertData.map(() => `(?, ?, ?)`).join(', ');
      const insertParams = insertData.flatMap(d => [d.userId, d.itemId, d.amount]);
      await db.query(`
        INSERT INTO mined_item (user_id, item_id, count) 
        VALUES ${insertPlaceholders}
      `, insertParams);
    }
  }

  // B. 處理不可堆疊物品 (裝備) - 批次 INSERT
  if (pendingEquips.length > 0) {
    const equipPlaceholders = pendingEquips.map(() => `(?, ?, 1, 0)`).join(', ');
    const equipParams = pendingEquips.flatMap(e => [e.userId, e.itemId]);
    await db.query(`
      INSERT INTO mined_item (user_id, item_id, count, equipped) 
      VALUES ${equipPlaceholders}
    `, equipParams);
  }

  // ==========================================
  // 3. 批次發送系統通知
  // ==========================================
  for (const [targetUserId, msgs] of Object.entries(playerMessages)) {
    // 將該玩家獲得的道具合併成一句話
    const combinedMessage = `🎁 ${monster.name} 給你 ${msgs.join('、')}`;
    
    // 優先使用你的 userSockets Map 取得 Socket 實體 (O(1) 效能最好)
    if (typeof userSockets !== 'undefined' && userSockets.has(targetUserId)) {
      userSockets.get(targetUserId).emit("chat_private", {
        fromUserId: "系統",
        toUserId: targetUserId,
        message: combinedMessage
      });
    } else {
      // 備案：如果 userSockets 沒抓到，再跑全域尋找
      for (const [id, s] of gameNamespace.sockets) {
        if (String(s.userId) === String(targetUserId)) {
          s.emit("chat_private", {
            fromUserId: "系統",
            toUserId: targetUserId,
            message: combinedMessage
          });
          break;
        }
      }
    }
  }

  // 💥 掉落特效廣播（附近玩家看得到稀有光柱，撿到的人看到道具飛向自己）
  const lootDrops = [
    ...Object.values(pendingStackables).map(i => ({
      userId: i.userId, itemId: i.itemId, itemName: i.itemName,
      amount: i.amount, rare: !!i.rare
    })),
    ...pendingEquips.map(e => ({
      userId: e.userId, itemId: e.itemId, itemName: e.itemName,
      amount: 1, rare: !!e.rare
    }))
  ];
  if (lootDrops.length > 0) {
    const lootPos = { x: monster.x, y: monster.y, z: monster.z ?? 0 };

    // 稀有光柱只廣播「這裡出了稀有物」，不帶道具名稱、數量與得主，
    // 免得附近玩家從封包內容看出是誰撿到什麼。
    if (lootDrops.some(d => d.rare)) {
      const chunkId = getChunkId(monster.x, monster.y, monster.z ?? 0);
      gameNamespace.to(chunkId).emit("monster_loot", {
        ...lootPos,
        beamOnly: true,
        drops: [{ rare: true }]
      });
    }

    // 掉落明細只送給得主本人（道具飛行、浮字、音效都只有本人看得到）。
    const dropsByUser = {};
    for (const d of lootDrops) {
      if (!dropsByUser[d.userId]) dropsByUser[d.userId] = [];
      dropsByUser[d.userId].push(d);
    }
    for (const [targetUserId, userDrops] of Object.entries(dropsByUser)) {
      let targetSocket = userSockets.get(targetUserId)
        || userSockets.get(Number(targetUserId))
        || userSockets.get(String(targetUserId));
      if (!targetSocket) {
        for (const [, s] of gameNamespace.sockets) {
          if (String(s.userId) === String(targetUserId)) { targetSocket = s; break; }
        }
      }
      if (targetSocket) {
        targetSocket.emit("monster_loot", {
          ...lootPos,
          monsterName: monster.name,
          drops: userDrops
        });
      }
    }
  }

  // 清空仇恨值
  monster.hateMap = {};
}




gameNamespace.on('connection', (socket) => {

	// ==========================================
	// 🗺️ 地圖檢視器專用：輕量驗證 + 查詢即時座標
	// 不會觸發登入互踢、不建立玩家物件，可與主遊戲連線並存
	// ==========================================
	socket.on("viewer_auth", async ({ token }) => {
		const uid = await verifyToken(token);
		if (!uid) {
			socket.emit("viewer_auth_failed");
			return;
		}
		socket.viewerUserId = uid;
		socket.emit("viewer_auth_success");
	});

	socket.on("viewer_get_position", () => {
		const uid = socket.viewerUserId;
		if (!uid) return;
		const p = players[uid];
		if (!p) {
			socket.emit("viewer_position", { success: false });
			return;
		}
		socket.emit("viewer_position", {
			success: true,
			x: p.x,
			y: p.y,
			z: p.z ?? 0
		});
	});
	// ==========================================
	// 👫 好友系統即時通知
	// ==========================================

	// A. 發送好友邀請後通知對方
	socket.on("friend_request_sent", ({ toUserId }) => {
	  const fromUserId = socket.userId;
	  if (!fromUserId || !toUserId) return;

	  const fromName = players[fromUserId]?.name || socket.name || `玩家#${fromUserId}`;

	  const targetSocket = userSockets.get(toUserId) || userSockets.get(Number(toUserId)) || userSockets.get(String(toUserId));
	  if (targetSocket) {
		targetSocket.emit("friend_request_received", {
		  fromUserId,
		  fromName
		});
	  }
	});

	// B. 接受/拒絕好友邀請後通知對方（讓發起人也即時更新好友清單）
	socket.on("friend_request_responded", ({ toUserId, status }) => {
	  const fromUserId = socket.userId;
	  if (!fromUserId || !toUserId) return;

	  const fromName = players[fromUserId]?.name || socket.name || `玩家#${fromUserId}`;

	  const targetSocket = userSockets.get(toUserId) || userSockets.get(Number(toUserId)) || userSockets.get(String(toUserId));
	  if (targetSocket) {
		targetSocket.emit("friend_request_result", {
		  fromUserId,
		  fromName,
		  status // 'accept' or 'reject'
		});
	  }
	});

	// C. 刪除好友也順便通知對方，讓雙方清單同步
	socket.on("friend_removed_notify", ({ toUserId }) => {
	  const fromUserId = socket.userId;
	  if (!fromUserId || !toUserId) return;

	  const targetSocket = userSockets.get(toUserId) || userSockets.get(Number(toUserId)) || userSockets.get(String(toUserId));
	  if (targetSocket) {
		targetSocket.emit("friend_removed", { fromUserId });
	  }
	});


	socket.on("npc_update", (npc) => {
	  const key = `${npc.x},${npc.y},${npc.z ?? 0}`;  // 預設 z=0
	  npcs.set(key, npc);
	  // 廣播給其他所有人
	  socket.broadcast.emit("npc_updated", npc);
	});

	// 新 NPC 被建立（招募）
	socket.on("new_npc", (npc) => {
	  const key = `${npc.x},${npc.y},${npc.z ?? 0}`;  // 預設 z=0
	  npcs.set(key, npc);
	  // 廣播給所有玩家（包括自己）
	  io.of("/game").emit("npc_updated", npc);
	});

	socket.on("npc_removed", ({ id }) => {
	  // 找出該 NPC
	  for (const [key, npc] of npcs.entries()) {
		if (npc.id === id) {
		  npcs.delete(key);
		  break;
		}
	  }

	  // 廣播給所有玩家（讓他們都移除）
	  io.of("/game").emit("npc_removed_broadcast", { id });
	});


	socket.on("sync_pet_data", async ({ petId }) => {  
		console.log(`[升級同步] 收到前端請求，寵物 ID: ${petId}`);

		const npcEntry = Array.from(npcs.values()).find(n => String(n.id) === String(petId));
		
		if (!npcEntry) {
			console.log(`[升級同步] ❌ 失敗：記憶體中找不到此寵物！`);
			return; 
		}


		try {

			const results = await db.query("SELECT message FROM mined_npc WHERE id = ?", [petId]);
			

			let rows = [];
			if (Array.isArray(results) && Array.isArray(results[0])) {
				rows = results[0]; // mysql2 的標準格式 [rows, fields]
			} else if (Array.isArray(results)) {
				rows = results;    // 一般自訂封裝的格式
			} else if (results && results.rows) {
				rows = results.rows; // 某些其他 DB 的格式
			}

			if (rows.length > 0) {
				npcEntry.message = rows[0].message;
				let config = {};
				try { config = JSON.parse(npcEntry.message); } catch(e){}
				console.log(`[升級同步] 🎊 寵物 ID: ${petId} 同步大成功！目前等級: Lv.${config.level || 1}`);
			} else {
				// 如果查不到資料
				console.log(`[升級同步] ❌ 失敗：資料庫回應正常，但查無此寵物資料 (ID: ${petId})`);
			}
			
		} catch (err) {
			console.error("[升級同步] 💥 資料庫查詢發生致命錯誤：", err);
		}
	});

	socket.on("update_pet_follow", ({ npc_id, follow }) => {	//調整寵物移動模式
		const npcEntry = Array.from(npcs.values()).find(n => n.id === npc_id);
		if (!npcEntry) return;

		let config = {};
		try { config = JSON.parse(npcEntry.message || "{}"); } catch(e){}
		config.follow = follow ? 1 : 0;
		npcEntry.message = JSON.stringify(config);
	})

	// 🐎 上馬/下馬（伺服器驗證：自己的馬、距離、上限一匹）
	socket.on("toggle_mount", async ({ npc_id }) => {
		const userId = socket.userId;
		const player = players[userId];
		if (!userId || !player) return;

		const entry = Array.from(npcs.entries()).find(([, n]) => String(n.id) === String(npc_id));
		if (!entry) { socket.emit("mount_error", { message: "找不到這匹馬" }); return; }
		const [oldKey, npc] = entry;
		if (npc.type !== 'mount') { socket.emit("mount_error", { message: "這不是坐騎" }); return; }
		if (String(npc.user_id) !== String(userId)) { socket.emit("mount_error", { message: "這不是你的坐騎" }); return; }

		let config = {};
		try { config = JSON.parse(npc.message || "{}"); } catch (e) {}
		const ridingThis = !!(player.mount && String(player.mount.id) === String(npc.id));

		if (ridingThis) {
			// 下馬：馬出現在玩家目前位置
			config.riding = 0;
			npc.message = JSON.stringify(config);
			const ox = npc.x, oy = npc.y, oz = npc.z ?? 0;
			npc.x = player.x; npc.y = player.y; npc.z = player.z ?? 0;
			npcs.delete(oldKey);
			npcs.set(`${npc.x},${npc.y},${npc.z}`, npc);
			updateEntityLocation("n_" + npc.id, ox, oy, oz, npc.x, npc.y, npc.z);
			player.mount = null;
			db.query("UPDATE mined_npc SET message = ?, x = ?, y = ?, z = ? WHERE id = ?",
				[npc.message, npc.x, npc.y, npc.z, npc.id]).catch(err => console.error("下馬存檔失敗", err));
			io.of("/game").emit("npc_updated", npc);
		} else {
			if (player.mount) { socket.emit("mount_error", { message: "你已經在騎馬了，先下馬" }); return; }
			const dist = Math.max(Math.abs(player.x - npc.x), Math.abs(player.y - npc.y));
			if ((player.z ?? 0) !== (npc.z ?? 0) || dist > 2) {
				socket.emit("mount_error", { message: "離馬太遠，走近一點再上馬" });
				return;
			}
			config.riding = 1;
			npc.message = JSON.stringify(config);
			npc.x = player.x; npc.y = player.y; npc.z = player.z ?? 0;
			player.mount = { id: npc.id, name: npc.name, img: npc.img, icon_x: npc.icon_x || 0, icon_y: npc.icon_y || 0 };
			db.query("UPDATE mined_npc SET message = ?, x = ?, y = ?, z = ? WHERE id = ?",
				[npc.message, npc.x, npc.y, npc.z, npc.id]).catch(err => console.error("上馬存檔失敗", err));
			io.of("/game").emit("npc_updated", npc);
		}

		// 通知自己與附近玩家騎乘狀態
		socket.emit("mount_update", { userId, mount: player.mount });
		const chunkId = getChunkId(player.x, player.y, player.z ?? 0);
		socket.to(chunkId).emit("mount_update", { userId, mount: player.mount });
		socket.to(chunkId).emit("position_update", {
			userId, x: player.x, y: player.y, z: player.z ?? 0,
			name: player.name, icon: player.icon, icon_num: player.icon_num,
			facing: player.facing, frame: player.frame,
			hp: player.hp || 100, max_hp: player.stats?.max_hp || 100,
			mount: player.mount
		});
	});;

	  socket.on("gm_spawn_monster", ({ monsterId, x, y, z = 0, options = {} }) => {
		// 檢查是否 GM
		console.log("收到 gm_spawn_monster", "userId:", socket.userId);
		if (socket.userId!=213) return;

		const success = spawnMonster(monsterId, x, y, z, options);
		socket.emit("gm_spawn_result", { success, monsterId, x, y, z });
	  });


    socket.on("get_all_item_names", async () => {	//取得道具資訊
        try {
            const [rows] = await db.query(`
                SELECT id, name, type, placeable, rarity, stackable, icon, default_effect
                FROM mined_item_name
            `);

            const data = {};
            for (const row of rows) {
                let icon = {};
                try { icon = JSON.parse(row.icon || "{}"); } catch {}
                const icon_arr = {
                    src: icon.src || "img/system/IconSet.png",
                    row: parseInt(icon.row) || 0,
                    col: parseInt(icon.col) || 0
                };

                const def = row.default_effect || {};

                data[row.id] = {
                    id: row.id,
                    name: row.name,
                    type: row.type,
					placeable: row.placeable,
                    rarity: row.rarity,
                    stackable: row.stackable,
                    icon: icon_arr,
                    default_effect: def
                };
            }

            // 只回給發 request 的 socket
            socket.emit("all_item_names", data);

        } catch (err) {
            console.error("❌ get_all_item_names error:", err);
            socket.emit("all_item_names", {});
        }
    });

  
	socket.on('auth', async ({ token }) => {
		const userId = await verifyToken(token);
		if (!userId) {
		  socket.emit('auth_failed', { reason: '無效的登入憑證' });
		  socket.disconnect();
		  return;
		}
		
		// 處理重複登入
		handleLogin(userSockets, userId, socket);
		socket.userId = userId;
		socket.ip = getClientIp(socket);
		
		const pos = await getPlayerPosition(userId);
		const name = await getPlayerName(userId);
		const stats = await getPlayerStats(userId);

		// 建立玩家資料
		players[userId] = createPlayer({ pos, name, stats });

		// 🐎 還原騎乘狀態（坐騎 message 的 riding=1，重啟/重登都在）
		players[userId].mount = null;
		for (const npc of npcs.values()) {
			if (npc.type !== 'mount' || String(npc.user_id) !== String(userId)) continue;
			let cfg = {};
			try { cfg = JSON.parse(npc.message || "{}"); } catch (e) {}
			if (cfg.riding) {
				players[userId].mount = { id: npc.id, name: npc.name, img: npc.img, icon_x: npc.icon_x || 0, icon_y: npc.icon_y || 0 };
				npc.x = pos.x; npc.y = pos.y; npc.z = pos.z ?? 0;
			}
			break;
		}
		
		// 傳送 userId 給 game.js
		socket.emit("auth_success", { userId, name});

		// 🔵 [AOI] 1. 玩家一登入，馬上計算並加入所在的房間 (Chunk)
		updatePlayerAOI(socket, pos.x, pos.y, pos.z);

		// 回傳目前所有玩家 (前端收到後建議要在 render 時判斷 z 是否相同)
		socket.emit('all_players', players);

		// =================================================================
		// 🟢 [AOI 修正] 告訴「附近的」人這個人進來了 (解決跨世界殘影的關鍵)
		// =================================================================
		const chunkId = getChunkId(pos.x, pos.y, pos.z);
		
		// 原本是 socket.broadcast.emit... 改成只對該區域廣播
		socket.to(chunkId).emit('position_update', { 
			userId, 
			...players[userId] 
		});
		// =================================================================

		socket.name = name;
		// 加入線上清單
		onlineUsers.set(userId, name);


		// 廣播線上人數與名單給所有人 (這個通常還是全服廣播，因為是 UI 列表)
		gameNamespace.emit('online_list', {
		  count: onlineUsers.size,
		  users: Array.from(onlineUsers.entries()).map(([id, name]) => ({ id, name }))
		});
		

		// 設定熱鍵
		setupHotkeys(socket);
		await loadHotkeys(socket.userId, socket);

		// 送整張地圖給前端
		const plainBlocks = Object.fromEntries(blocks);
		socket.emit("init", {
		  userId,
		  blocks: plainBlocks
		});
		
		// 🟢 [AOI 優化 + 防外掛驗證] 魔法施放區域廣播
		socket.on("cast_magic", (data) => {
			// 1. 確認施法者存在
			const userId = socket.userId; 
			const p = players[userId];
			if (!p) return;

			// ==========================================
			// 🛡️ 伺服器權威驗證：查表獲取真實魔法設定
			// ==========================================
			const spellId = data.itemId; // 從前端拿到的技能 ID
			const spellData = gameItemData[spellId]; // 從記憶體快取撈資料

			// 防呆：如果找不到這個物品，或它不是魔法
			if (!spellData || spellData.type !== 'magic') {
				socket.emit("popup", { message: "無效的魔法技能！" });
				return; 
			}

			// 📏 新增：魔法射程判斷 (扣魔力前先檢查)
			if (data.targetX !== undefined && data.targetY !== undefined) {
				const dist = Math.abs(p.x - data.targetX) + Math.abs(p.y - data.targetY);
				const magicRange = spellData.effect.range || 5; 

				if (dist > magicRange) {
					socket.emit("popup", { message: "距離太遠，無法施法！" });
					return; 
				}
			}


			const mpCost = spellData.effect.mpcost || 5; 

			// ==========================================
			// 🔮 檢查與扣除魔力 (MP)
			// ==========================================
			if (p.mp === undefined) {
				p.mp = p.stats?.max_mp || 50; 
			}

			// 檢查魔力是否足夠
			if (p.mp < mpCost) {
				socket.emit("popup", { message: "魔力不足！" });
				return; // 沒魔直接擋下，不會廣播動畫
			}
			
			// 👉 真正扣除魔力！(非常重要的一行)
			p.mp -= mpCost;

			// 廣播給「玩家自己」，更新他的 UI 魔力條
			socket.emit("player_mp_update", {
				userId: userId,
				mp: p.mp,
				maxMp: p.stats?.max_mp || 50
			});

			// ==========================================
			// 🎨 動畫覆寫與區域廣播 (AOI)
			// ==========================================
			// 取得施法發生地的區塊 (使用前端傳來的 casterX 或是玩家目前的 p.x)
			const mx = data.casterX ?? p.x;
			const my = data.casterY ?? p.y;
			const mz = data.casterZ ?? p.z ?? 0;
			const magicChunkId = getChunkId(mx, my, mz);
			
			// 🌟 重新打包 data，強制替換掉前端的 effect，改用資料庫裡正確的動畫！
			const verifiedData = {
				...data,
				effect: {
					hitAnim: spellData.effect.anim_hit || "explode",
					projectileAnim: spellData.effect.anim_start || "none"
				}
			};

			// 只廣播經過伺服器認證的安全資料給該區域的人
			gameNamespace.to(magicChunkId).emit("cast_magic", verifiedData); 
		});
		
		// 🔮 治癒魔法：對玩家（含自己）施放治癒效果
		socket.on("cast_heal", ({ targetId, spellItemId }) => {
			const casterId = socket.userId;
			const caster = players[casterId];
			if (!caster) return;

			const spellData = gameItemData[spellItemId];
			if (!spellData || spellData.type !== 'magic') return;

			const effect = spellData.effect || {};
			const healPower = parseInt(effect.heal || 0);
			if (healPower <= 0) return; // 不是治癒系魔法

			const target = players[targetId];
			if (!target) return;

			// 必須同樓層
			if ((caster.z ?? 0) !== (target.z ?? 0)) return;

			// 距離驗證（與施法射程一致，預設 5 格）
			const magicRange = effect.range || 5;
			const dist = Math.abs(caster.x - target.x) + Math.abs(caster.y - target.y);
			if (dist > magicRange) {
				socket.emit("popup", { message: "距離太遠，治癒失敗！" });
				return;
			}

			const maxHp = target.stats?.max_hp || 100;
			if (target.hp === undefined) target.hp = maxHp;

			if (target.hp >= maxHp) {
				socket.emit("popup", { message: `${target.name || "目標"} 的 HP 已滿！` });
				return;
			}

			// 隨機治癒量：150 ~ healPower
			const healAmount = Math.floor(Math.random() * (healPower - 150 + 1)) + 150;
			const newHp = Math.min(target.hp + healAmount, maxHp);
			const actualHeal = newHp - target.hp;
			target.hp = newHp;

			const chunkId = getChunkId(target.x, target.y, target.z ?? 0);

			gameNamespace.to(chunkId).emit("player_hp_update", {
				userId: targetId,
				hp: target.hp,
				maxHp: maxHp,
				gx: target.x,
				gy: target.y,
				gz: target.z ?? 0
			});

			gameNamespace.to(chunkId).emit("player_hp_gain", {
				userId: targetId,
				amount: actualHeal,
				x: target.x,
				y: target.y,
				z: target.z ?? 0
			});
		});		
		
		
		// 前端要求所有玩家名字（排行榜 / 土地所有人顯示用）
		handlePlayer(socket);
		// === 接收來自前端的更新事件 (收回、放置) ===
		handleBlockUpdates(socket, blocks, gameNamespace);
		// 地圖載入
		handleChunkLoading(socket, monsters, npcs);
		// 區塊狀態
		handleBlockStatus(socket);
		
		log('使用者', name, '已進入平台，IP:', socket.ip);
	});

	socket.on("get_board_info", async () => {
	  try {
		const user_id = socket.userId; // ✅ 永遠用登入時驗證的 userId
		if (!user_id) {
		  socket.emit("board_info", { error: "未登入或驗證失敗" });
		  return;
		}
		const player = players[user_id];
		
		// 1️⃣ 查詢 typegame_board + typegame_rpg
		const [rows] = await db.query(`
		  SELECT 
			b.words AS board_words,
			b.exp AS money,
			IFNULL(r.exp, 0) AS rpg_exp
		  FROM typegame_board b
		  LEFT JOIN typegame_rpg r ON b.name = r.name
		  WHERE b.name = ?
		  LIMIT 1
		`, [user_id]);

		if (rows.length === 0) {
		  socket.emit("board_info", {
			money: 0, total_exp: 0, level: 1, hp: 100,mp: 100,
			next_exp: 1000, max_hp: 100, max_mp: 0, attack: 0,
			pickaxe: 0, land_count: 0, crystal: 0,
			icon: 'img/actor/Actor1.png', icon_num: 0
		  });
		  return;
		}

		const row = rows[0];
		const words = Number(row.board_words);
		const money = Number(row.money);
		const extraExp = Number(row.rpg_exp);
		const total_exp = words + extraExp;

		// 2️⃣ 查等級資料
		const [lvRows] = await db.query(`
		  SELECT lv AS level, hp AS max_hp, words AS next_exp
		  FROM typegame_rpg_lv 
		  WHERE words > ?
		  ORDER BY words ASC
		  LIMIT 1
		`, [total_exp]);

		const level = lvRows.length ? lvRows[0].level : 1;
		const base_max_hp = lvRows.length ? lvRows[0].max_hp : 100;
		const next_exp = lvRows.length ? lvRows[0].next_exp : 1000;

		// 3️⃣ 查玩家位置資料（hp、icon）
		const [hpRows] = await db.query(`
		  SELECT hp, icon, icon_num, setup 
		  FROM mined_player_position 
		  WHERE user_id = ?
		`, [user_id]);
		//const hp = hpRows[0]?.hp ?? base_max_hp;
		const hp = player.hp ?? 100;
		const mp = player.mp ?? 0;
		const icon = hpRows[0]?.icon ?? 'img/actor/Actor1.png';
		const icon_num = hpRows[0]?.icon_num ?? 0;
		
		const setup = hpRows[0]?.setup ?? null;

		// 4️⃣ 查木鎬、土地、水晶（用 Promise.all 並行加速）
		const [[pickaxeRows], [landRows], [crystalRows]] = await Promise.all([
		  db.query(`
			SELECT count 
			FROM mined_item mi
			JOIN mined_item_name mn ON mi.item_id = mn.id 
			WHERE mi.user_id = ? AND mn.name = '木鎬'
			LIMIT 1
		  `, [user_id]),

		  db.query(`
			SELECT COUNT(*) AS land_count 
			FROM mined_blocks 
			WHERE user_id = ?
		  `, [user_id]),

		  db.query(`
			SELECT count 
			FROM mined_item 
			WHERE user_id = ? AND item_id = 20
		  `, [user_id]),
		]);

		const pickaxe = pickaxeRows[0]?.count ?? 0;
		const land_count = landRows[0]?.land_count ?? 0;
		const crystal = crystalRows[0]?.count ?? 0;

		// 5️⃣ 使用你現成的 getPlayerStats()
		const stats = await getPlayerStats(user_id);

		const attack = (stats?.min_attack && stats?.max_attack)
		  ? `[最小] ${stats.min_attack} ~ [最大] ${stats.max_attack}`
		  : "0";
		const max_hp = stats?.max_hp ?? base_max_hp;
		const max_mp = stats?.max_mp ?? 0;
		const speed = stats?.speed ?? 0 ;

		// 6️⃣ 回傳結果給前端
		socket.emit("board_info", {
		  user_id,	
		  money,
		  total_exp,
		  level,
		  hp,
		  mp,
		  next_exp,
		  max_hp,
		  max_mp,
		  attack,
		  speed,		  
		  pickaxe,
		  land_count,
		  crystal,
		  icon,
		  icon_num,
		  setup,
		  equippedAnims: stats?.equippedAnims || {}
		});

	  } catch (err) {
		console.error("❌ get_board_info error:", err);
		socket.emit("board_info", { error: "Server error" });
	  }
	});

	socket.on("update_player_stats", async () => {	//更新玩家攻擊力.血量.動畫
	  try {
		const userId = socket.userId;
		if (!userId) return;

		// 重新計算玩家攻擊力和血量
		const stats = await getPlayerStats(userId);

		// 更新 server 端玩家資料
		if (players[userId]) {
		  players[userId].stats = stats;
		}

		// 回傳最新 stats 給前端（可選）
		socket.emit("player_stats_update", stats);
	  } catch (err) {
		console.error("❌ update_player_stats error:", err);
	  }
	});


	socket.on("new_spawn", (raw) => {
	  const monster_id  = Number(raw?.monster_id);
	  const x           = Number(raw?.x);
	  const y           = Number(raw?.y);
	  const z           = Number.isFinite(Number(raw?.z)) ? Number(raw.z) : 0;
	  const intervalSec = Number.isFinite(raw?.interval_sec) ? Number(raw.interval_sec) : 60;
	  const maxCount    = Number.isFinite(raw?.max_count)    ? Number(raw.max_count)    : 1;
	  const limitRadius = Number.isFinite(raw?.limit_radius) ? Number(raw.limit_radius) : 30;

	  if (!Number.isFinite(monster_id) || !Number.isFinite(x) || !Number.isFinite(y)) {
		console.warn("[new_spawn] invalid payload:", raw);
		return;
	  }

	  // 建立排程
	  spawnMonster(monster_id, x, y, z, {
		checkLimit: true,
		schedule: true,
		intervalSec,
		maxCount,
		limitRadius,
	  });



	  // ……下面你的扣魂/同步維持原樣……
	  const key = `${x},${y},${z}`;
	  const getBlock = (k) => (typeof blocks?.get === "function" ? (blocks.get(k) || {}) : (blocks[k] || {}));
	  const setBlock = (k, v) => (typeof blocks?.set === "function" ? blocks.set(k, v) : (blocks[k] = v));

	  const prev = getBlock(key);
	  const put  = { ...(prev.put_item || {}) };
	  if (put.hasOwnProperty("6")) delete put["6"];

	  const next = {
		...prev,
		put_item: put,
		spawn: true,
		spawn_monster_id: monster_id,
		spawn_interval: intervalSec,
		spawn_max: maxCount,
		_spriteStarted: false,
	  };
	  setBlock(key, next);

	  gameNamespace.emit("block_item_synced", { x, y, z, put_item: put });
	});






// 攻擊怪物事件
	socket.on("attack_monster", async ({ userId, monsterId, attackType, spell }) => {
		const monster = monsters[monsterId];
		if (!monster) return;

		const setting = monsterSpawnSettings[monster.monster_id];
		const intervalSec = setting?.interval || 5;

		const player = players[userId];
		if (!player) return;

		// ✅ z 軸判斷
		if (player.z !== monster.z) return;

		// ✅ 距離與魔法判定
		const dist = Math.abs(player.x - monster.x) + Math.abs(player.y - monster.y);
		
		let serverSpellData = null;
		
		if (attackType === "magic") {
			// 1. 魔法射程判斷 (限制最多 5 格遠)
			const magicRange = 5;
			if (dist > magicRange) return;

			// 2. 找出這是什麼魔法
			const spellId = spell?.itemId || spell?.id; 
			serverSpellData = gameItemData[spellId]; 

		} else {
			if (dist > 1) return;
		}

		// ✅ 攻擊冷卻 (玩家)
		const now = Date.now();
		const lastAttack = playerAttackCooldown[userId] || 0;
		if (now - lastAttack < 500) return;
		playerAttackCooldown[userId] = now;

		// --- 計算玩家傷害 ---
		const stats = player.stats || { min_attack: 1, max_attack: 2, max_hp: 100 };
		let atk = 0;
		if (attackType === "magic") {
			atk = calcMagicDamage(player, serverSpellData);
		} else {
			atk = Math.floor(Math.random() * (stats.max_attack - stats.min_attack + 1)) + stats.min_attack;
		}

		// 🐎 騎乘中攻擊力 +10%（伺服器端計算，取整數）
		if (player.mount) atk = Math.floor(atk * 1.1);

		// 1. 玩家先造成傷害
		monster.hp -= atk;


		gameNamespace.emit("monster_attacked", {
			id: monsterId,
			hp: monster.hp,
			attackerId: userId,
			damage: atk
		});

		// 播放玩家攻擊特效
		gameNamespace.emit("player_attack", {
			userId,
			monsterId,
			attackType: attackType || "melee",
			spell: spell || null,
			damage: atk,
			x: monster.x,
			y: monster.y,
			z: monster.z,
		});

		// ----------------------------------------------------
		// 🐾 寵物協同攻擊邏輯 (助戰模式 + 經驗值系統)
		// ----------------------------------------------------
		if (monster.hp > 0) { 
			for (const [key, npc] of npcs) {
				// 條件：是寵物 + 是主人的 + 同樓層
				if (npc.type === 'pet' && String(npc.user_id) === String(userId) && npc.z === monster.z) {
					
					// 距離判斷 (給予 5 格寬限，配合衝刺動畫)
					const dist = Math.abs(npc.x - monster.x) + Math.abs(npc.y - monster.y);
					if (dist > 5) continue; 

					// 1. 先讀取並解析設定 (Config)
					let config = {};
					try {
						config = JSON.parse(npc.message || "{}");
					} catch (e) {
						config = {}; // 避免錯誤
					}

					// ====================================================
					// 🆙 經驗值成長系統 (每分鐘攻擊可得 1 點)
					// ====================================================
					const currentLevel = config.level || 1;
					const maxLevel = 10; // 最高等級

					// 如果還沒滿級，才計算經驗
					if (currentLevel < maxLevel) {
						// 升級門檻公式： 等級 * 100
						const neededExp = currentLevel * 100;
						const currentExp = config.exp || 0;

						// 如果經驗還沒滿 (滿了就等玩家按升級，不加經驗了)
						if (currentExp < neededExp) {
							const now = Date.now();
							const lastExpTime = config.lastExpTime || 0;

							// 檢查冷卻：距離上次獲得經驗是否超過 20sec
							if (now - lastExpTime >= 20000) {
								config.exp = currentExp + 1;
								config.lastExpTime = now; // 更新時間戳記
								
								// 🔥 更新記憶體 (這步很重要，不然下一分鐘判定會失效)
								npc.message = JSON.stringify(config);

								db.query("UPDATE mined_npc SET message = ? WHERE id = ?", [npc.message, npc.id]);
							}
						}
					}
					// ====================================================


					// 2. 讀取攻擊力
					let petDamage = 1; 
					if (config.atk && !isNaN(config.atk)) {
						petDamage = parseInt(config.atk);
					}

					// 3. 寵物造成傷害
					monster.hp -= petDamage;

					// ✅ 廣播寵物攻擊
					gameNamespace.emit("pet_attack", {
						petId: npc.id,
						monsterId: monsterId,
						damage: petDamage,
						x: monster.x,
						y: monster.y,
						z: monster.z
					});

					// 如果怪物被寵物打死了，跳出迴圈
					if (monster.hp <= 0) break;
				}
			}
		} 

		// ✅ 仇恨記錄
		if (!monster.hateMap) monster.hateMap = {};
		if (!monster.hateMap[userId]) monster.hateMap[userId] = 0;
		monster.hateMap[userId] += 10;

		// ✅ 若為被動怪 → 被打就記住玩家並轉為主動
		if (monster.act === 0) {
			monster.act = 1;
			monster.targetUserId = userId;
		}

		// ✅ 怪物死亡處理
		if (monster.hp <= 0) {
			const oldX = monster.x;
			const oldY = monster.y;
			const oldZ = monster.z;

			// 確保死亡時廣播 hp: 0 (防止前端血條殘留)
			gameNamespace.emit("monster_attacked", { id: monsterId, hp: 0, attackerId: userId });
			
			delete monsters[monsterId];
			gameNamespace.emit("monster_dead", { id: monsterId });

			handleMonsterDrops(monster, userId); 

			// 延遲重生
			setTimeout(() => {
				spawnMonster(monster.monster_id, oldX, oldY, {
					z: oldZ,
					checkLimit: true,
					schedule: false,
					intervalSec,
					maxCount: setting?.maxCount || 1
				});
			}, intervalSec * 1000);
		} 
		// ❌ 移除了原本這裡的 else { emit monster_attacked }
		// 因為我們已經在最上面發送過了，避免重複顯示傷害
	});


	socket.on("player_hp_sync", ({ userId, hp, maxHp }) => {
	  if (players[userId]) {
		players[userId].hp = hp;
	  }
	});

	socket.on('disconnect', async () => { // 使用者離線
	  const userId = socket.userId;
	  const ip = socket.ip || '未知IP';
	  const name = socket.name || '未知玩家';

	  if (userId && players[userId]) {
		const player = players[userId];

		// 先決定要存哪個座標（預設用目前位置）
		let saveX = player.x;
		let saveY = player.y;
		let saveZ = Number(player.z) || 0;
		
		const key = `${saveX},${saveY},${saveZ ?? 0}`;
		if (entityLocations.get(key) === "p_" + userId) {
				entityLocations.delete(key);
		}
		
		try {
		  // 若在裡世界 → 回表世界入口
		  if (saveZ !== 0) {
			const [rows] = await db.query(
			  `SELECT x, y FROM mined_blocks WHERE id = ? AND z = 0 LIMIT 1`,
			  [saveZ]
			);
			if (rows.length > 0) {
			  saveX = rows[0].x;
			  saveY = rows[0].y;
			  saveZ = 0;
			} else {
			  // 找不到入口就回 (0,0,0)
			  saveX = 0; saveY = 0; saveZ = 0;
			}
		  }

		  // 可選：把入口格加入世界可走集合（避免之後載入看不到）
		  world.add(`${saveX},${saveY},${saveZ}`);

		  // ✅ 存到資料庫（包含 z）
		  await db.query(
			`INSERT INTO mined_player_position (user_id, x, y, z, hp, mp)
			 VALUES (?, ?, ?, ?, ?, ?)
			 ON DUPLICATE KEY UPDATE x=VALUES(x), y=VALUES(y), z=VALUES(z), hp=VALUES(hp), mp=VALUES(mp)`,
			[userId, saveX, saveY, saveZ, player.hp ?? 100, player.mp ?? 0]
		  );
		  

		} catch (err) {
		  console.error('❌ disconnect 存檔失敗：', err);
		}

		// 清理記憶體 & 廣播離線
		delete players[userId];
		log('使用者', name, '已離開平台，IP:', ip);
		socket.broadcast.emit('player_left', { userId });
	  }

	  // 移除對應的 socket
	  if (socket.userId) {
		const current = userSockets.get(socket.userId);
		if (current && current.id === socket.id) {
		  userSockets.delete(socket.userId);
		  console.log(`👋 已移除 userId=${socket.userId} 對應的 socket`);
		}
	  }

	  // 清除怪物對該玩家的追蹤
	  for (const m of Object.values(monsters)) {
		if (m.targetUserId === userId) {
		  delete m.targetUserId;
		}
	  }

	  // ✅ 移除線上清單並廣播最新線上列表
	  if (socket.userId) {
		onlineUsers.delete(socket.userId);
		gameNamespace.emit('online_list', {
		  count: onlineUsers.size,
		  users: Array.from(onlineUsers.entries()).map(([id, name]) => ({ id, name }))
		});
	  }
	});


	socket.on("player_icon_update", ({ userId, icon, icon_num }) => {
	  if (!players[userId]) return;

	  // 伺服器記錄新頭像
	  players[userId].icon = icon;
	  players[userId].icon_num = icon_num;

	  // =================================================================
	  // 🔵 [AOI 修正] 改為區域廣播 (只通知附近的鄰居)
	  // =================================================================
	  // 取得玩家目前所在的區塊 ID (包含 Z 軸)
	  const chunkId = getChunkId(players[userId].x, players[userId].y, players[userId].z);
	  
	  // 使用 socket.to(chunkId) 取代 socket.broadcast
	  socket.to(chunkId).emit("player_icon_update", { userId, icon, icon_num });
	});


	socket.on('move', ({ userId, x, y, z }) => {
	  const oldData = players[userId] || {};
	  
	  // 先把舊的 Z 和新的 Z 定義清楚，方便比對
	  const oldZ = oldData.z ?? 0;
	  const newZ = z ?? oldZ; // 如果前端沒傳 z，就維持原樓層

	  // ============================================================
	  // 🟢 [修復殘影] 如果樓層(Z)變了，通知舊房間的人「我走了」
	  // ============================================================
	  if (oldZ !== newZ) {
		  const oldChunkId = getChunkId(oldData.x, oldData.y, oldZ);
		  socket.to(oldChunkId).emit('player_left', { userId });
	  }
	  // ============================================================
	  
	  updateEntityLocation("p_" + userId, oldData.x, oldData.y, oldZ, x, y, newZ);

	  // 🔵 [AOI] 更新房間訂閱
	  updatePlayerAOI(socket, x, y, newZ, oldData.x, oldData.y, oldZ);

	  players[userId] = {
		...oldData,
		x, y,
		z: newZ 
	  };

	  // 🔵 [AOI] 廣播給新房間
	  const currentChunk = getChunkId(x, y, newZ);
	  socket.to(currentChunk).emit('update', {
		userId,
		x, y,
		z: newZ,
		name: oldData.name,
		icon: oldData.icon,
		icon_num: oldData.icon_num,
		facing: oldData.facing,
		frame: oldData.frame,
		mount: oldData.mount || null
	  });
	});

	
	socket.on("update_facing", ({ userId, facing, frame }) => {
	  if (!players[userId]) return;

	  // 更新伺服器記憶體
	  players[userId].facing = facing;
	  players[userId].frame = frame;

	  // 🔵 [AOI 修正] 改為只廣播給附近的玩家
	  const chunkId = getChunkId(players[userId].x, players[userId].y, players[userId].z);
	  
	  // 原本是 socket.broadcast.emit(...) -> 改成下面這樣：
	  socket.to(chunkId).emit("position_update", {
		userId,
		x: players[userId].x,
		y: players[userId].y,
		z: players[userId].z ?? 0,
		name: players[userId].name,
		icon: players[userId].icon,
		icon_num: players[userId].icon_num,
		facing,
		frame,
		mount: players[userId].mount || null
	  });
	});


	
	
	socket.on('update_position', ({ userId, x, y, z }) => {
	  const oldData = players[userId];
	  if (!oldData) return;

	  // 落地 z（優先用參數，其次沿用舊值，最後預設 0）
	  const cz = Number.isFinite(z) ? z : (Number.isFinite(oldData.z) ? oldData.z : 0);
	  
	  // 取得舊的 Z 值
	  const oldZ = oldData.z ?? 0;

	  // =================================================================
	  // 🟢 [關鍵修正] 如果 Z 軸改變了（切換世界），要通知舊房間的人刪除角色
	  // =================================================================
	  if (oldZ !== cz) {
		  // 算出舊位置的區塊 ID
		  const oldChunkId = getChunkId(oldData.x, oldData.y, oldZ);
		  
		  // 廣播給舊鄰居：這個人離開了 (這會觸發前端移除 Sprite 和碰撞)
		  socket.to(oldChunkId).emit('player_left', { userId });
		  // 2. 🟢 [新增] 告訴自己：「這裡有哪些人/怪/NPC」 (解決進去小世界看不到人的問題)
		  syncNeighborsToPlayer(socket, userId, x, y, cz);		  
	  }
	  // =================================================================

	  updateEntityLocation("p_" + userId, oldData.x, oldData.y, oldZ, x, y, cz);

	  // 面向只看平面位移
	  const dx = x - oldData.x;
	  const dy = y - oldData.y;
	  let newFacing = oldData.facing;
	  if (dx === 1) newFacing = 'right';
	  else if (dx === -1) newFacing = 'left';
	  else if (dy === 1) newFacing = 'down';
	  else if (dy === -1) newFacing = 'up';

	  // 切層時把走路幀重置
	  const zChanged = cz !== oldZ;
	  const newFrame = zChanged ? 0 : (((oldData.frame || 0) + 1) % 3);

	  // 🔵 [AOI] 更新訂閱 (這裡會讓 socket 離開舊房間，加入新房間)
	  updatePlayerAOI(socket, x, y, cz, oldData.x, oldData.y, oldData.z);

	  // 更新記憶體
	  players[userId] = {
		...oldData,
		x, y, z: cz,
		facing: newFacing,
		frame: newFrame
	  };

	  // 🔵 [AOI] 廣播給新位置附近的鄰居 (讓他們看到你出現)
	  const currentChunk = getChunkId(x, y, cz); // 注意這裡用的是新座標
	  
	  socket.to(currentChunk).emit('position_update', {
		userId,
		x, y, z: cz,
		name: oldData.name,
		icon: oldData.icon,
		icon_num: oldData.icon_num,
		facing: newFacing,
		frame: newFrame,
		hp: oldData.hp || 100,
		max_hp: oldData.stats?.max_hp || 100,
		mount: oldData.mount || null
	  });
	});

	// 使用補血補魔道具
	socket.on("use_potion", async ({ item_id }) => {
	  const userId = socket.userId;
	  const p = players[userId];
	  if (!userId || !p) return;

	  const itemId = parseInt(item_id);
	  const itemData = gameItemData[itemId];

	  // 回復量只看伺服器自己載入的資料，玩家傳什麼數字都沒用
	  const hpEffect = itemData?.effect?.hp ? parseInt(itemData.effect.hp) || 0 : 0;
	  const mpEffect = itemData?.effect?.mp ? parseInt(itemData.effect.mp) || 0 : 0;

	  if (!itemData || (hpEffect <= 0 && mpEffect <= 0)) {
		socket.emit("potion_result", { success: false, message: "此道具無法使用" });
		return;
	  }

	  // 條件式扣除庫存：affectedRows=0 代表玩家根本沒有這個道具，直接擋下
	  const [updateResult] = await db.query(
		"UPDATE mined_item SET count = count - 1 WHERE user_id = ? AND item_id = ? AND count > 0",
		[userId, itemId]
	  );
	  if (updateResult.affectedRows === 0) {
		socket.emit("potion_result", { success: false, message: "道具數量不足" });
		return;
	  }
	  await db.query(
		"DELETE FROM mined_item WHERE user_id = ? AND item_id = ? AND count <= 0",
		[userId, itemId]
	  );

	  const maxHp = p.stats?.max_hp || 100;
	  const maxMp = p.stats?.max_mp || 0;
	  let actualHeal = 0;
	  let actualMpHeal = 0;

	  if (hpEffect > 0 && p.hp < maxHp) {
		const newHp = Math.min(p.hp + hpEffect, maxHp);
		actualHeal = newHp - p.hp;
		p.hp = newHp;

		gameNamespace.emit("player_hp_update", {
		  userId, hp: p.hp, maxHp, gx: p.x, gy: p.y, gz: p.z ?? 0
		});
		gameNamespace.emit("player_hp_gain", {
		  userId, amount: actualHeal, x: p.x, y: p.y, z: p.z ?? 0
		});
	  }

	  if (mpEffect > 0 && (p.mp ?? 0) < maxMp) {
		const newMp = Math.min((p.mp ?? 0) + mpEffect, maxMp);
		actualMpHeal = newMp - (p.mp ?? 0);
		p.mp = newMp;

		gameNamespace.emit("player_mp_update", {
		  userId, mp: p.mp, maxHp, maxMp, gx: p.x, gy: p.y, gz: p.z ?? 0
		});
		gameNamespace.emit("player_mp_gain", {
		  userId, amount: actualMpHeal, x: p.x, y: p.y, z: p.z ?? 0
		});
	  }

	  socket.emit("potion_result", {
		success: true,
		item_id: itemId,
		item_name: itemData.name,
		hp_restored: actualHeal,
		mp_restored: actualMpHeal
	  });
	});
  
	// 全服廣播聊天訊息
	const fs = require('fs');
	const logPath = '/www/log/node_game_chat.log'; // 要寫入的 log 檔案路徑

	socket.on('chat_broadcast', async (data) => {
	  // data = { userId, message }；發言者身分以登入驗證的 socket.userId 為準
	  const senderId = socket.userId;
	  if (!senderId || typeof data?.message !== 'string') return;
	  const player = players[senderId];
	  const name = player?.name || '未知玩家';

	  // 🔇 管理者禁言指令（/mute、/禁言、/unmute、/mutelist），不廣播出去
	  if (await muteSystem.handleCommand(socket, data.message)) return;

	  // 🔇 禁言中：攔截廣播，只通知本人
	  const mute = muteSystem.getActiveMute(senderId);
	  if (mute) {
		socket.emit('chat_private', {
		  fromUserId: 0, toUserId: senderId,
		  message: muteSystem.blockedNotice(mute)
		});
		fs.appendFile(logPath,
		  `[${new Date().toISOString()}] [禁言攔截] [${name}] ${data.message}\n`,
		  (err) => { if (err) console.error("❌ 無法寫入聊天 log:", err); });
		return;
	  }

	  // ✅ 廣播給所有人
	  gameNamespace.emit('chat_message', {
		from: senderId,
		name,
		message: data.message,
		type: 'broadcast'
	  });

	  // ✅ 組合 log 內容
	  const timestamp = new Date().toLocaleString('zh-TW', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hour12: false,
		timeZone: 'Asia/Taipei'
	  }); 
	  const logLine = `[${timestamp}] [廣播] [${name}] ${data.message}\n`;

	  // ✅ 寫入 log 檔案（追加模式）
	  fs.appendFile(logPath, logLine, (err) => {
		if (err) console.error("❌ 無法寫入聊天 log:", err);
	  });
	});


	socket.on('chat_private', (data) => {
		// 發言者身分以登入驗證的 socket.userId 為準
		const senderId = socket.userId;
		if (!senderId || typeof data?.message !== 'string') return;
		const fromPlayer = players[senderId];
		const fromName = fromPlayer?.name || '未知玩家';

		// 🔇 禁言中：私訊也攔截，只通知本人
		const mute = muteSystem.getActiveMute(senderId);
		if (mute) {
			socket.emit('chat_private', {
				fromUserId: 0, toUserId: senderId,
				message: muteSystem.blockedNotice(mute)
			});
			fs.appendFile(logPath,
				`[${new Date().toISOString()}] [禁言攔截-私訊] [${fromName} → ${data.toUserId}] ${data.message}\n`,
				err => { if (err) console.error("❌ 無法寫入聊天 log:", err); });
			return;
		}

		// 找到目標玩家的 socket
		const targetSocket = Array.from(gameNamespace.sockets.values())
			.find(s => String(s.userId) === String(data.toUserId));

		if (targetSocket) {
			targetSocket.emit('chat_message', {
				from: senderId,
				to: data.toUserId,
				name: fromName,
				message: data.message,
				type: 'private'
			});
		} else {
			console.log(`找不到目標玩家 socket: ${data.toUserId}`);
		}

		// 自己也收到訊息（顯示「你對 XXX 說」）
		socket.emit('chat_message', {
			from: senderId,
			to: data.toUserId,
			name: fromName,
			message: data.message,
			type: 'private_self'
		});

		// 記錄 log
		const timestamp = new Date().toLocaleString('zh-TW', {
			year: 'numeric', month: '2-digit', day: '2-digit',
			hour: '2-digit', minute: '2-digit', second: '2-digit',
			hour12: false, timeZone: 'Asia/Taipei'
		});
		const logLine = `[${timestamp}] [私訊 ${senderId} → ${data.toUserId}] [${fromName}] ${data.message}\n`;
		fs.appendFile(logPath, logLine, err => {
			if (err) console.error("❌ 無法寫入私人聊天 log:", err);
		});
	});


  
	socket.on("block_dug", ({ userId, x, y, z = 0 }) => {
	  const key = `${x},${y},${z}`;
	  world.add(key); // ✅ 加入 world 的可通行格（含 z 軸）

	  // ✅ 廣播通知其他人（加上 z 軸）
	  const chunkId = getChunkId(x, y, z);
	  gameNamespace.to(chunkId).emit("block_dug_broadcast", { x, y, z });
	});

	 
	socket.on("block_bought", ({ x, y, z = 0, user_id }) => {
	  const oro1 = {
		img: "img/road/A01.png",
		tileX: 0,
		tileY: 0,
		passable: 1
	  };

	  const key = `${x},${y},${z}`;

	  // ✅ 更新 tiles（只覆蓋 oro1，其他屬性保留）
	  const prevTile = tiles.get(key) || {};
	  tiles.set(key, { ...prevTile, oro1 });

	  // ✅ 同步更新 blocks（保留既有屬性，尤其是 id / put_item / oro2）
	  const prevBlock = blocks.get(key) || {};
	  blocks.set(key, {
		...prevBlock,
		user_id,
		oro1
	  });

	  // ✅ 廣播給所有連線玩家（加上 z）
	  const chunkId = getChunkId(x, y, z);
	  gameNamespace.to(chunkId).emit("block_bought", { x, y, z, user_id, oro1 });
	});



	socket.on("block_sold", ({ x, y, z = 0, user_id }) => {
	  const key = `${x},${y},${z}`;

	  // ✅ 移除 tiles 中的建築（第一層 oro1），保留其他屬性
	  if (tiles.has(key)) {
		const prevTile = tiles.get(key);
		const nextTile = { ...prevTile };
		delete nextTile.oro1;
		tiles.set(key, nextTile);
	  }

	  // ✅ 更新 blocks：清空擁有者與第一層建築，但保留 id / put_item / oro2 / spawn 等
	  const prevBlock = blocks.get(key) || {};
	  const nextBlock = { ...prevBlock, user_id: null };
	  if ("oro1" in nextBlock) delete nextBlock.oro1; // 僅刪第一層建築
	  blocks.set(key, nextBlock);

	  // ✅ 廣播（含 z）
	  const chunkId = getChunkId(x, y, z);
	  gameNamespace.to(chunkId).emit("block_sold", { x, y, z, user_id });
	});



	
	// 伺服器端：收到建造事件後，更新 tiles，並廣播
	socket.on("tile_built", async (data) => {

	  // 基本取值與正規化
	  const x = Number(data.x);
	  const y = Number(data.y);
	  const z = Number.isFinite(Number(data.z)) ? Number(data.z) : 0;
	  const level = Number(data.level) === 2 ? 2 : 1;
	  const img = String(data.img || "");

	  // 保留原始 tileX / tileY（可能是小數，如 0.5）
	  const rawTileX = Number.isFinite(Number(data.tileX)) ? Number(data.tileX) : 0;
	  const rawTileY = Number.isFinite(Number(data.tileY)) ? Number(data.tileY) : 0;

	  // 用整數查 DB
	  const indexTileX = Math.trunc(rawTileX);
	  const indexTileY = Math.trunc(rawTileY);

	  // 查 passable（後端為真）
	  // autotile（tileY=-1）不在 mined_tile 表裡，要先用 autotile 表判定，
	  // 否則查不到會預設 1，廣播出去把池塘、柵欄變成可通行。
	  let passable = 1;
	  const ap = indexTileY === -1 ? autotilePassable(img, indexTileX) : null;
	  if (ap !== null) {
		passable = ap;
	  } else {
		try {
		  const [rows] = await db.query(
			"SELECT passable FROM mined_tile WHERE img=? AND tileX=? AND tileY=? LIMIT 1",
			[img, indexTileX, indexTileY]
		  );
		  if (rows.length > 0) passable = Number(rows[0].passable);
		} catch (e) {
		  console.log("passable 查詢錯誤:", e);
		}
	  }

	  // key
	  const key = `${x},${y},${z}`;
	  world.add(key);

	  // ↓↓↓↓↓ 這一段就是你說「後端沒 tiles.set」的完整整合 ↓↓↓↓↓

	  // 先取出該 tile（若沒有則建新物件）
	  const t = tiles.get(key) || {};

	  // 要寫入的 tile 資訊（給前端畫面、也給 AI 用）
	  const info = {
		img,
		tileX: rawTileX,  // 保留小數（顯示位置用）
		tileY: rawTileY,
		passable          // 後端查完的真的 passable
	  };

	  // 分層寫入
	  if (level === 1) {

		// 前端渲染用
		t.oro1 = info;

		// 給 isPassable() 用的主要通行層
		t.passable = passable;

	  } else if (level === 2) {

		// 前端渲染層
		t.oro2 = info;

		// 給第二層邏輯（若你後來需要 isPassable2 也能用）
		t.level2 = { ...(t.level2 || {}), passable };
	  }

	  // 最重要！正式寫入 tiles（以前你缺這一行）
	  tiles.set(key, t);

	  // ↑↑↑↑↑ 完整 tiles.set() 整合 ↑↑↑↑↑

	  const chunkId = getChunkId(x, y, z);
	  
	  // 廣播給所有前端（保留小數 tileX/tileY）
	  gameNamespace.to(chunkId).emit("tile_built", {
		x, y, z,
		level,
		img,
		tileX: rawTileX,
		tileY: rawTileY,
		passable
	  });
	});




	socket.on("potion_anim", (data) => {
	  if (!data || typeof data.anim !== "string") return;
	  if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return;
	  const z = Number.isFinite(data.z) ? data.z : 0;

	  const allowedAnims = new Set(["heal-red", "heal-blue", "poison-red"]);
	  if (!allowedAnims.has(data.anim)) return;
	  
	  const chunkId = getChunkId(data.x, data.y, z);
	  socket.to(chunkId).emit("potion_anim", {
		anim: data.anim,
		x: Math.floor(data.x),
		y: Math.floor(data.y),
		z
	  });
	});

	socket.on("getTeleportPads", async ({ userId }) => {
		const [pads] = await db.query(
			`SELECT x, y, z, portal FROM mined_blocks
			 WHERE user_id = ?
			 AND JSON_EXTRACT(put_item, '$."47"') = 1`,
			[userId]
		);
		socket.emit("teleportPads", pads);
	});

	socket.on("updateTeleportName", async ({ userId, x, y, z, newName }) => {
		try {
			// 限制名稱長度預防惡意灌水
			const sanitizedName = newName.substring(0, 20);

			await db.query(
				`UPDATE mined_blocks 
				 SET portal = JSON_SET(IFNULL(portal, '{}'), '$.name', ?)
				 WHERE user_id = ? AND x = ? AND y = ? AND z = ?`,
				[sanitizedName, userId, x, y, z]
			);

			// 成功後，叫前端重新抓一次列表
			socket.emit("updateNameSuccess", { x, y, z, newName: sanitizedName });
			// 同時觸發獲取新列表，讓 UI 自動更新
			socket.emit("getTeleportPads", { userId });
		} catch (error) {
			console.error("更新名稱失敗:", error);
		}
	});
	 
	socket.on("teleport_request", async ({ userId, type = "owned", x, y, z }) => {
		const player = players[userId];
		if (!player) return;

		const curX = player.x;
		const curY = player.y;
		const curZ = player.z || 0;

		// 預設目標位置 (如果沒變更就是原地)
		let newX = curX, newY = curY, newZ = curZ;

		// ==================================================
		// ⚔️ 限制檢查：裡世界 (z > 0)
		// ==================================================
		// 只有在 "不是" 使用卷軸的情況下，才禁止從裡世界傳送
		// 這樣卷軸就可以在任何地方使用
		if (type !== "scroll" && curZ > 0) {
			socket.emit("popup", { message: "❌ 私人空間中無法使用普通傳送功能，請登出後再登入就可以離開" });
			return;
		}

		try {
			// ==================================================
			// 📜 邏輯分支：使用傳送卷軸 (Item ID 64)
			// ==================================================
			if (type === "scroll") {
				const ITEM_ID = 64;

				// 1. 檢查道具是否存在且數量 > 0
				const [items] = await db.query(
					`SELECT id, count FROM mined_item WHERE user_id = ? AND item_id = ? AND count > 0 LIMIT 1`,
					[userId, ITEM_ID]
				);

				if (!items || items.length === 0) {
					socket.emit("popup", { message: "❌ 你沒有傳送卷軸！" });
					return;
				}
				const itemRow = items[0];

				// 2. 扣除道具 (原子操作)
				await db.query(`UPDATE mined_item SET count = count - 1 WHERE id = ?`, [itemRow.id]);
				// 清理數量為 0 的紀錄
				await db.query(`DELETE FROM mined_item WHERE id = ? AND count <= 0`, [itemRow.id]);

				// 3. 尋找玩家領地
				const [lands] = await db.query(
					`SELECT x, y, z FROM mined_blocks WHERE user_id = ? AND z = 0`,
					[userId]
				);

				// 4. 決定座標
				if (lands.length > 0) {
					// 有領地：隨機選一個
					const randomLand = lands[Math.floor(Math.random() * lands.length)];
					newX = randomLand.x;
					newY = randomLand.y;
					newZ = randomLand.z; 
				} else {
					// 沒領地：回重生點 (0, 0, 0)
					newX = 0;
					newY = 0;
					newZ = 0;
				}

				// 通知前端需要重整背包
				socket.emit("inventory_update_needed");
				socket.emit("popup", { message: "🌀 卷軸發動！空間正在扭曲..." });
			}
			// ==================================================
			// 🏰 邏輯分支：傳送陣 (teleporter)
			// ==================================================
			else if (type === "teleporter") {
				const [[block]] = await db.query(
					`SELECT x, y, z FROM mined_blocks
					 WHERE user_id = ?
					 AND x = ? AND y = ? AND z = ?
					 AND JSON_EXTRACT(put_item,'$."47"') = 1`,
					[userId, x, y, z]
				);
				if (!block) {
					socket.emit("popup", { message: "❌ 傳送陣不存在或不是你的!" });
					return;
				}
				newX = block.x;
				newY = block.y;
				newZ = block.z;
			}
			// ==================================================
			// ⛏️ 邏輯分支：新挖掘點 (newdig)
			// ==================================================
			else if (type === "newdig") {
				newX = 3;
				newY = 63;
				newZ = 0;
			}
			// ==================================================
			// 🎒 邏輯分支：三年級專區 (grade3)
			// ==================================================
			else if (type === "grade3") {
				// 去資料庫驗證該 userId (nid) 的年級
				const [[studInfo]] = await db.query(
					`SELECT grade FROM typegame_stud_base WHERE nid = ?`,
					[userId]
				);
				const userGrade = parseInt(studInfo.grade, 10);
				
				// 如果找不到資料，或是年級轉換為數字後不是 3
				if (!studInfo) {
					socket.emit("popup", { message: "❌ 找不到學生基本資料！" });
					return;
				}

				// 將資料庫撈出來的 grade 轉成數字進行嚴格比對 (避免字串 '3' 與數字 3 的問題)
				if (![3, 99].includes(userGrade)) {
					socket.emit("popup", { message: "這個功能只有三年級的學生可以使用喔！" });
					return;
				}

				// 驗證通過，設定專屬座標
				newX = -200;
				newY = -100;
				newZ = 0;
			}			
			// ==================================================
			// 💰 邏輯分支：金幣傳送 (center / random)
			// ==================================================
			else {
				// 扣金幣邏輯
				const [[row]] = await db.query(
					`SELECT exp FROM typegame_board WHERE name = ?`,
					[userId]
				);
				if (!row || row.exp < 50) {
					socket.emit("popup", { message: "❌ 金幣不足，無法傳送" });
					return;
				}

				if (type === "center") {
					newX = 2;
					newY = 4;
				} else {
					const [owned] = await db.query(
						`SELECT x, y FROM mined_blocks WHERE user_id = ?`,
						[userId]
					);
					const distantOwned = owned.filter(r =>
						Math.abs(r.x - curX) + Math.abs(r.y - curY) > 10
					);

					if (distantOwned.length > 0) {
						const pick = distantOwned[Math.floor(Math.random() * distantOwned.length)];
						newX = pick.x;
						newY = pick.y;
					} else {
						for (let i = 0; i < 50; i++) {
							const dx = Math.floor(Math.random() * 101) - 50;
							const dy = Math.floor(Math.random() * 101) - 50;
							if (Math.abs(dx) + Math.abs(dy) <= 20) continue;
							newX = curX + dx;
							newY = curY + dy;
							break;
						}
						console.log(`✨ 隨機傳送至 (${newX}, ${newY})`);
					}
				}

				// 扣50金幣
				await db.query(
					`UPDATE typegame_board SET exp = exp - 50 WHERE name = ?`,
					[userId]
				);
			}

			// ==================================================
			// 🚀 通用流程：執行傳送與 AOI 更新
			// ==================================================

			const oldChunkId = getChunkId(curX, curY, curZ);
			// 對舊區塊廣播離開訊息 (這樣舊鄰居才會把你刪掉，解決殘影)
			gameNamespace.to(oldChunkId).emit("player_left", { userId });

			// ==========================================
			// 🔵 AOI 修正重點 1: 更新房間訂閱
			// ==========================================
			// 這一步最重要！如果不做，你人過去了，但 Socket 還在聽舊地圖的廣播
			updatePlayerAOI(socket, newX, newY, newZ, curX, curY, curZ);

			// 更新伺服器狀態
			updateEntityLocation("p_" + userId, curX, curY, curZ, newX, newY, newZ);
			player.x = newX;
			player.y = newY;
			player.z = newZ;

			// 資料庫存檔
			await db.query(
				`UPDATE mined_player_position SET x=?, y=?, z=? WHERE user_id=?`,
				[newX, newY, newZ, userId]
			);

			// 更新地圖快取 (確保傳送點被記錄)
			world.add(`${newX},${newY},${newZ}`);

			// ==========================================
			// 🔵 AOI 修正重點 2: 區域廣播 "我來了"
			// ==========================================
			const newChunkId = getChunkId(newX, newY, newZ);

			// 告訴「那個區域」的人(包含自己)：玩家 XXX 復活/傳送過來了
			gameNamespace.to(newChunkId).emit("player_revive", {
				userId,
				x: newX,
				y: newY,
				z: newZ,
				hp: player.hp,
				maxHp: player.stats?.max_hp,
				name: player.name,            // 名字
				icon: player.icon,            // 角色圖 ID
				icon_num: player.icon_num,    // 角色圖編號/樣式
				facing: player.facing || 'down', // 面向 (給個預設值以防萬一)
				frame: player.frame || 0 ,     // 動畫影格    
				reviveType: "teleport"	
			});

			// ==========================================
			// 🔵 AOI 修正重點 3: 把「新鄰居」推播給「自己」
			// ==========================================
			// 因為傳送過去後，那邊原本站著不動的人不會發送 update，
			// 所以我們要主動掃描一次附近的玩家，發給這個使用者的 socket
			for (const pid in players) {
				// 跳過自己
				if (pid === String(userId)) continue;

				const p = players[pid];
				// 簡單判斷：同樓層且距離在 50 格內 (大約是 AOI 範圍)
				if ((p.z ?? 0) === newZ && Math.abs(p.x - newX) < 50 && Math.abs(p.y - newY) < 50) {
					socket.emit("position_update", {
						userId: pid,
						x: p.x,
						y: p.y,
						z: p.z ?? 0,
						name: p.name,
						icon: p.icon,
						icon_num: p.icon_num,
						facing: p.facing,
						frame: p.frame,
						hp: p.hp,
						max_hp: p.stats?.max_hp,
						mount: p.mount || null
					});
				}
			}

			// ==========================================
			// 🔵 修正：寵物跟隨傳送 (解決殘影問題)
			// ==========================================
			// 1. 先找出所有寵物
			const myPets = [];
			for (const [key, npc] of npcs) {
				if (npc.type === 'pet' && String(npc.user_id) === String(userId)) {
					myPets.push({ key, npc }); // 保存舊 Key 和物件引用
				}
			}

			// 定義分散的偏移量 (避免大家疊在一起導致 Map Key 衝突)
			const offsets = [
				{ dx: 1, dy: 0 }, { dx: -1, dy: 0 },
				{ dx: 0, dy: 1 }, { dx: 0, dy: -1 },
				{ dx: 1, dy: 1 }, { dx: -1, dy: -1 }
			];

			// 2. 遍歷寵物進行傳送
			myPets.forEach(({ key: oldKey, npc }, index) => {

				// --- A. 處理舊位置 ---
				const oldX = npc.x;
				const oldY = npc.y;
				const oldZ = npc.z ?? 0;
				const petOldChunkId = getChunkId(oldX, oldY, oldZ);

				// 告訴舊區域：這隻寵物刪除
				gameNamespace.to(petOldChunkId).emit("npc_left", { id: npc.id });

				// 從記憶體移除舊 Key (這步很重要，不然舊位置會殘留)
				npcs.delete(oldKey);


				// --- B. 計算新位置 (避免重疊) ---
				const offset = offsets[index % offsets.length];

				let petNewX = newX + offset.dx;
				let petNewY = newY + offset.dy;
				let petNewZ = newZ;

				// 【防呆檢查】如果新位置剛好被佔用了
				let safeKey = `${petNewX},${petNewY},${petNewZ}`;
				if (npcs.has(safeKey)) {
					petNewX += 1; // 簡單位移，防止死循環
					safeKey = `${petNewX},${petNewY},${petNewZ}`;
				}

				// --- C. 更新物件與記憶體 ---
				npc.x = petNewX;
				npc.y = petNewY;
				npc.z = petNewZ;

				// 重置移動計時器，避免它傳送過去瞬間又想跑回來
				npc.nextMoveAt = Date.now() + 2000;

				// 存入 Map
				npcs.set(safeKey, npc);

				// --- D. 更新空間索引與資料庫 ---
				updateEntityLocation("n_" + npc.id, oldX, oldY, oldZ, petNewX, petNewY, petNewZ);

				// --- E. 通知新區域 (讓主人和新鄰居看到) ---
				const petNewChunkId = getChunkId(petNewX, petNewY, petNewZ);
				gameNamespace.to(petNewChunkId).emit("npc_updated", { ...npc });
			});

			// 卷軸不跳出彈窗(因為有特效)，其他方式才跳
			if (type !== "scroll") {
				socket.emit("popup", { message: "✅ 傳送成功！" });
			}

		} catch (err) {
			console.error("Teleport Error:", err);
			socket.emit("popup", { message: "⚠️ 傳送發生錯誤" });
		}
	});

	socket.on("exit_small_world", async () => {
	  const player = players[socket.userId];
	  if (!player) return;

	  const cz = player.z;

	  // 找 blocks 中 id = cz 的區塊
	  const ownerBlock = Array.from(blocks.values()).find(b => 
		b && b.id === cz && b.user_id && b.portal
	  );

	  let newX, newY, newZ;

	  if (!ownerBlock) {
		// 找不到 ownerBlock → 強制傳送回(0,0,0)
		newX = 0;
		newY = 0;
		newZ = 0;
	  } else {

		// 只有在小世界且站在入口才能使用
		if (cz > 0 && (player.x !== ownerBlock.portal.x || player.y !== ownerBlock.portal.y)) {
		  socket.emit("popup", { message: "❌ 你必須站在小世界的入口才能返回大世界" });
		  return;
		}

		newX = ownerBlock.x;
		newY = ownerBlock.y;
		newZ = 0;
	  }

	const oldChunkId = getChunkId(player.x, player.y, player.z);
	gameNamespace.to(oldChunkId).emit("player_left", { userId: socket.userId });

	  // ==========================================
	  // 🔵 AOI 修正重點 1: 更新房間訂閱
	  // ==========================================
	  // 離開小世界的房間，加入大世界的房間
	  updatePlayerAOI(socket, newX, newY, newZ, player.x, player.y, player.z);

	  
	  updateEntityLocation("p_" + socket.userId, player.x, player.y, player.z ?? 0, newX, newY, newZ);
	  // 更新世界快取
	  world.add(`${newX},${newY},${newZ}`);

	  // 更新資料庫
	  await db.query(
		`UPDATE mined_player_position SET x=?, y=?, z=? WHERE user_id=?`,
		[newX, newY, newZ, socket.userId]
	  );

	  // 更新玩家資料
	  player.x = newX;
	  player.y = newY;
	  player.z = newZ;

	  // ==========================================
	  // 🔵 AOI 修正重點 2: 區域廣播 "我回來了"
	  // ==========================================
	  const newChunkId = getChunkId(newX, newY, newZ);

	  // 只廣播給大世界入口附近的玩家
	  gameNamespace.to(newChunkId).emit("player_revive", {
		userId: socket.userId,
		x: newX,
		y: newY,
		z: newZ,
		hp: player.hp,
		maxHp: player.stats?.max_hp
	  });


	  // ==========================================
	  // 🔵 AOI 修正重點 3: 把「新鄰居」推播給「自己」
	  // ==========================================
	  // 讓自己能立刻看到大世界入口處的其他玩家
	  for (const pid in players) {
		if (pid === String(socket.userId)) continue;
		
		const p = players[pid];
		// 檢查：同在大世界(z=0) 且 距離夠近
		if ((p.z ?? 0) === newZ && Math.abs(p.x - newX) < 50 && Math.abs(p.y - newY) < 50) {
		  socket.emit("position_update", {
			userId: pid,
			x: p.x,
			y: p.y,
			z: p.z ?? 0,
			name: p.name,
			icon: p.icon,
			icon_num: p.icon_num,
			facing: p.facing,
			frame: p.frame,
			hp: p.hp,
			max_hp: p.stats?.max_hp,
			mount: p.mount || null
		  });
		}
	  }

	  socket.emit("popup", { 
		message: ownerBlock 
		  ? "✅ 已回到大世界！" 
		  : "⚠️ 找不到小世界入口，已傳送至大世界預設位置" 
	  });
	});




});



(async () => {
  await muteSystem.init({ db, userSockets, players }); // 🔇 禁言系統（自動建表、載入名單）
  await loadMonstersFromDatabase();             // ✅ 1. 載入怪物種類資料（id, name, hp）
  await preloadWorldFromDatabase(world, tiles); 
  await preloadWorldAroundSpawnPoints();        // ✅ 2. 預先把重生點附近加入 world
  await spawnMonstersFromSpawnPoints();         // ✅ 3. 根據 spawn 資料表讓怪物誕生
  await loadItemData();							// 載入道具資料
})();


// === 定時公告功能 ===

// 每 10 分鐘抽一則公告，廣播給所有玩家
async function broadcastRandomMessage() {
  try {
	const [rows] = await db.query(
	  "SELECT message FROM mined_broadcast WHERE is_active = 1 ORDER BY RAND() LIMIT 1"
	);
	if (rows.length > 0) {
	  const msg = rows[0].message;
	  gameNamespace.emit('chat_message', {
		from: 0,
		name: '系統公告',
		message: msg,
		type: 'broadcast'
	  });
	}
  } catch (err) {
	console.error("❌ 無法讀取公告:", err);
  }
}

// 每 10 分鐘播一次
setInterval(broadcastRandomMessage, 10 * 60 * 1000);
	

// 🕒 設定每日自動重啟時間
const RESTART_HOUR = 2;            // e.g. 凌晨 4 點
const RESTART_MINUTE = 0;
const COUNTDOWN_SECONDS = 10;      // 倒數秒數

function manualRestart() {
	console.log(`🔁 [${new Date().toLocaleTimeString()}] 伺服器準備重新啟動，倒數計時開始`);
  let countdown = COUNTDOWN_SECONDS;
  const { spawn } = require("child_process");

  const countdownInterval = setInterval(() => {
    if (countdown === 0) {
      clearInterval(countdownInterval);
      console.log("🔁 伺服器重啟中...");
		
      // 通知所有玩家登出
      for (const [id, socket] of gameNamespace.sockets) {
		socket.emit("force_logout", {
		  reason: "伺服器重啟",               // 可以是其他地方登入或重啟等理由
		  redirectUrl: "../type/menu.php"           // 加上這個也無妨
		});
      }

		const child = spawn("sh", ["/www/web/game/auto_restart.sh"], {
		  detached: true,
		  stdio: "ignore"
		});

		child.unref(); // ✅ 放生 child

      return;
    }

    // 每秒通知倒數
    gameNamespace.emit("server_countdown", {
      seconds: countdown
    });

    countdown--;
  }, 1000);
}




// ✅ 安排每日固定時間自動重啟
function scheduleDailyRestart() {
  const now = new Date();
  const target = new Date();
  target.setHours(RESTART_HOUR, RESTART_MINUTE, 0, 0);

  if (target <= now) {
    target.setDate(target.getDate() + 1);
  }

  const msUntilRestart = target - now - (COUNTDOWN_SECONDS * 1000);
  console.log(`🕒 現在時間：${now}`);
  console.log(`🕒 預定重啟時間：${target}`);
  console.log(`📢 倒數將於 ${(new Date(now.getTime() + msUntilRestart)).toLocaleTimeString()} 開始`);

  setTimeout(() => {
    manualRestart();
  }, msUntilRestart);
}

// ✅ 玩家連線後允許「本機」發送手動重啟指令
gameNamespace.on("connection", (socket) => {
  socket.on("admin_reboot", () => {
    const ip = socket.handshake.address;

    // ✅ 僅允許從 localhost 或 127.0.0.1 發送
    if (ip === '::1' || ip === '127.0.0.1' || ip.startsWith('::ffff:127.0.0.1')) {
      console.log("🛠️ 管理員觸發手動重啟");
      manualRestart();
    } else {
      console.warn(`⛔ 來自 ${ip} 的 admin_reboot 被拒絕`);
    }
  });


  
	socket.on("teleport_player", ({ userId, x, y, z = 0 }) => {
	  const p = players[userId];
	  if (!p) return;

      // ==========================================
      // ✅ 插入在這裡：通知舊房間的玩家「我離開了」
      // ==========================================
      const oldChunkId = getChunkId(p.x, p.y, p.z);
      gameNamespace.to(oldChunkId).emit("player_left", { userId });
      // ==========================================


      // ==========================================
      // ✅ 補上：更新 AOI 房間訂閱
      // ==========================================
      // 必須取得該玩家的 socket 才能更新房間
      const targetSocket = userSockets.get(userId);
      if (targetSocket) {
          updatePlayerAOI(targetSocket, Number(x), Number(y), Number(z), p.x, p.y, p.z);
      }


	  updateEntityLocation("p_" + userId, p.x, p.y, p.z ?? 0, Number(x), Number(y), Number(z));
	  // ✅ 更新伺服器記憶體座標
	  p.x = Number(x);
	  p.y = Number(y);
	  p.z = Number(z);
	  
	  // ✅ 廣播新座標給所有玩家（改成 AOI 區域廣播）
      const newChunkId = getChunkId(p.x, p.y, p.z);
      
      // 原本是 gameNamespace.emit(...) -> 改成 to(newChunkId)
	  gameNamespace.to(newChunkId).emit("position_update", {
		userId,
		x: p.x,
		y: p.y,
		z: p.z,
		name: p.name,
		icon: p.icon,
		icon_num: p.icon_num,
		facing: p.facing || "down",
		frame: p.frame || 1,
		hp: p.hp ?? 100,
		max_hp: p.stats?.max_hp ?? 100,
		mount: p.mount || null
	  });
	});


	const ATTACK_COOLDOWN = 500;
	// 玩家互相攻擊
	socket.on("player_attack", ({ attackerId, targetId }) => {
	  const now = Date.now();		
	  if (playerAttackCooldown[attackerId] && now - playerAttackCooldown[attackerId] < ATTACK_COOLDOWN) {
		return; // 還在冷卻中，忽略
	  }
	  playerAttackCooldown[attackerId] = now;		

	  const attacker = players[attackerId];
	  const target = players[targetId];
	  if (!attacker || !target) return;

	  // ✅ 加入 z 軸判斷（同世界）
	  if ((attacker.z ?? 0) !== (target.z ?? 0)) return;
	  // 不能攻擊自己
	  if (attackerId === targetId) return;

	  // 必須兩人都在戰鬥區
	  if (!isBattleZone(attacker.x, attacker.y, attacker.z ?? 0) ||
		  !isBattleZone(target.x, target.y, target.z ?? 0)) {
		return;
	  }

	  // 攻擊距離必須為 1（四向相鄰）
	  const dist = Math.abs(attacker.x - target.x) + Math.abs(attacker.y - target.y);
	  if (dist > 1) return;

	  // 計算玩家攻擊力 (跟打怪時一致)
	  const stats = attacker.stats || { min_attack: 1, max_attack: 1 };
	  const minAtk = stats.min_attack;
	  const maxAtk = stats.max_attack;
	  let damage = Math.floor(Math.random() * (maxAtk - minAtk + 1)) + minAtk;
  if (attacker.mount) damage = Math.floor(damage * 1.1); // 🐎 騎乘中攻擊力 +10%（PvP 同打怪）

	  target.hp = Math.max(0, (target.hp || 0) - damage);


	  // 如果死亡 → 觸發重生
	  if (target.hp <= 0) {
		playerRevive(targetId, target.x, target.y, target.z ?? 0);
		// 更新資料庫
		db.query("UPDATE mined_player_position SET hp = ? WHERE user_id = ?", [target.hp, targetId]);		
	  }

	  // 廣播血條更新（給所有玩家）
	  gameNamespace.emit("player_hp_update", {
		userId: targetId,
		hp: target.hp,
		maxHp: target.stats?.max_hp || 100,
		gx: target.x,
		gy: target.y,
		gz: target.z ?? 0
	  });

	  // 扣血浮動動畫
	  gameNamespace.emit("player_damage", {
		userId: targetId,
		x: target.x,
		y: target.y,
		z: target.z ?? 0,
		damage
	  });

	  // 顯示命中特效（紅色爪痕）
	  gameNamespace.emit("player_attack", {
		userId: attackerId,
		targetId,
		monsterId: null,
		x: target.x,
		y: target.y,
		z: target.z ?? 0
	  });
	});

  
});

// 全域變數(未來要處理碰撞座標的問題)
const entityLocations = new Map();

// 更新位置函式 (保持不變)
function updateEntityLocation(id, oldX, oldY, oldZ, newX, newY, newZ) {
    const oldKey = `${oldX},${oldY},${oldZ}`;
    const newKey = `${newX},${newY},${newZ}`;
    
    // 只有當舊位置紀錄的是「我」的時候才刪除 (避免刪到別人的，雖然加了前綴後機率極低，但這是好習慣)
    if (entityLocations.get(oldKey) === id) {
        entityLocations.delete(oldKey);
    }
    entityLocations.set(newKey, id);
}

// ✅ 優化後的碰撞檢查 (核心)
function canMoveToOptimized(x, y, z, selfId) {
    const key = `${x},${y},${z}`;

    // 1. 【這裡就是你問的檢查】確保地圖區塊存在
    // 如果 world 變數是全域的，直接讀取；如果是傳入的，請確保這裡讀得到
    if (typeof world !== 'undefined' && !world.has(key)) return false;

    // 2. 【這裡就是你問的檢查】地形是否可通行 (牆壁/障礙物)
    if (!isPassable(x, y, z)) return false;
    
    // 3. 檢查快速查詢表 (是否有其他人擋路)
    const occupantId = entityLocations.get(key);
    
    // 如果有人，且那個人不是我自己 (防止自己擋自己)
    if (occupantId && occupantId !== selfId) {
        return false;
    }
    
    return true;
}



// ✅ 啟動排程
scheduleDailyRestart();

server.listen(3000);
