const db = require("../db");

// === 常數設定 ===
const CHUNK_SIZE = 20;
const VIEW_RADIUS = 10;

// === 快取資料結構 ===
const blocks = new Map();  // 每格的擁有者與資料
const world = new Set();   // 已挖掘過的格子集合（含 z）
const tiles = new Map();   // 地形資訊快取


/**
 * 從資料庫預載入所有地圖區塊，並更新到 blocks / world / tiles
 */
async function preloadWorldFromDatabase() {
  const [rows] = await db.query(`
    SELECT id, x, y, z, user_id, oro1, oro2, put_item, portal
    FROM mined_blocks
  `);

  for (const row of rows) {
    const key = `${row.x},${row.y},${row.z}`;
    world.add(key); // 標記為已挖掘

    // ----- put_item -----
    let putItem = {};
    try {
      const raw = (typeof row.put_item === "object" && row.put_item !== null)
        ? row.put_item
        : (row.put_item ? JSON.parse(row.put_item) : {});
      for (const [k, v] of Object.entries(raw)) putItem[String(k)] = v;
    } catch {}

    // ----- portal -----
    let portal = null;
    try {
      portal = (typeof row.portal === "object" && row.portal !== null)
        ? row.portal
        : (row.portal ? JSON.parse(row.portal) : null);
    } catch {
      portal = null;
    }

    const prev = blocks.get(key) || {};
    blocks.set(key, {
      ...prev,
      id: prev.id ?? row.id,
	  x: row.x,    
	  y: row.y,    
	  z: row.z,   	  
      user_id: row.user_id ?? prev.user_id,
      put_item: { ...(prev.put_item || {}), ...putItem },
      portal: portal ?? prev.portal
    });

    // ===== 解析地形 passable 到 tiles =====
    if (row.oro1 || row.oro2) {
      let tile = tiles.get(key) || {};

      const parseOro = async (oroJson, level) => {
        if (!oroJson) return;
        try {
          const info = JSON.parse(oroJson);
          const tx = Number(info.tileX);
          const ty = Number(info.tileY);
          const [res] = await db.query(
            "SELECT passable FROM mined_tile WHERE img=? AND tileX=? AND tileY=? LIMIT 1",
            [info.img, tx, ty]
          );
          if (ty === -1 && /_A[12]\.png$/.test(info.img)) {
            const blocked = {
              "img/tilesets/Outside_A2.png": [6, 14, 21, 22, 29, 30],
              "img/tilesets/Inside_A2.png": [4, 7, 12, 15, 20, 23, 28, 30, 31]
            };
            const p = /_A1\.png$/.test(info.img) ? (info.img.includes('Outside') && tx === 9 ? 0 : 3)
              : ((blocked[info.img] || []).includes(tx) ? 0 : 1);
            tile["level" + level] = { ...(tile["level" + level] || {}), passable: p };
          } else if (res.length > 0) {
            if (level === 1) tile.passable = Number(res[0].passable);
            else tile["level" + level] = { ...(tile["level" + level] || {}), passable: Number(res[0].passable) };
          }
        } catch {}
      };

      await parseOro(row.oro1, 1);
      await parseOro(row.oro2, 2);
      tiles.set(key, tile);
    }
  }

  console.log(`✅ 已載入 ${rows.length} 個區塊，tiles（含 passable）共 ${tiles.size} 筆`);

// ===== 新增：自動記錄每日首筆統計到 mined_stats =====
  try {
    const today = new Date().toISOString().split('T')[0]; // 取得 YYYY-MM-DD
    const blockCount = rows.length;

    /* 使用 INSERT IGNORE：
       如果今天已經有資料（log_date 重複），這條指令會被忽略，不會報錯。
       這樣就能保證每天只會留下「最早重啟的那一筆」。
    */
    await db.query(`
      INSERT IGNORE INTO mined_stats (timestamp, blocks, log_date) 
      VALUES (NOW(), ?, ?)
    `, [blockCount, today]);

  } catch (err) {
    console.error('❌ 無法更新 mined_stats 資料表:', err);
  }  
  
  
}

function isPassable(x, y, z = 0) {
  const key = `${x},${y},${z}`;
  if (!world.has(key)) return false;

  const tile = tiles.get(key);
  if (!tile) return true;

  if (tile.passable === 0) return false;
  if (tile.level2 && tile.level2.passable === 0) return false;

  return true;
}

/**
 * 處理方塊更新事件（放置物品、刪除物品）
 */
/**
 * 處理方塊更新事件（放置物品、刪除物品）
 */
function handleBlockUpdates(socket, blocks, gameNamespace) {
  socket.on("block_item_updated", (data) => {
    try {
      // 解構包含 portal
      const { x, y, z = 0, put_item, portal } = data;
      const key = `${x},${y},${z}`;
      const prev = blocks.get(key) || {};

      // --- 更新 put_item ---
      let newPutItem = prev.put_item ? { ...prev.put_item } : {};
      if (put_item && typeof put_item === "object") {
        const entries = Object.entries(put_item);
        if (entries.length === 0) {
          newPutItem = {}; // 清空
        } else {
          for (const [k, v] of entries) {
            const kk = String(k);
            if (v === 0 || v === null || typeof v === "undefined") {
              delete newPutItem[kk];
            } else {
              newPutItem[kk] = v;
            }
          }
        }
      }

      // --- 更新 portal ---
      let newPortal = prev.portal;
      if (typeof portal !== "undefined") {
        if (portal === null) {
          newPortal = undefined; // 移除 portal
        } else if (typeof portal === "object") {
          newPortal = { ...portal };
        } else if (typeof portal === "string") {
          try {
            newPortal = JSON.parse(portal);
          } catch {
            newPortal = portal;
          }
        }
      }

      // --- 寫回 blocks ---
      const updated = {
        ...prev,
        user_id: prev.user_id ?? null,
        put_item: newPutItem,
        _spriteStarted: false,
      };
      if (typeof newPortal !== "undefined") updated.portal = newPortal;
      else if (updated.hasOwnProperty("portal")) delete updated.portal;

      blocks.set(key, updated);

      // ==========================================
      // 🔵 [AOI 修改] 計算區塊 ID 並進行區域廣播
      // ==========================================
      // 這裡直接用 CHUNK_SIZE = 20 (檔案最上面定義的) 進行計算
      const chunkX = Math.floor(x / CHUNK_SIZE);
      const chunkY = Math.floor(y / CHUNK_SIZE);
      const chunkId = `chunk_${chunkX}_${chunkY}_${z}`;

      // 原本：gameNamespace.emit(...)  <-- 全域廣播 (刪除)
      // 修改：只發給該區塊房間
      gameNamespace.to(chunkId).emit("block_item_synced", {
        x,
        y,
        z,
        put_item: newPutItem,
        portal: newPortal ?? null,
      });
      // ==========================================

    } catch (err) {
      console.error("[handleBlockUpdates] 錯誤：", err);
    }
  });
}


/**
 * 負責處理「load_chunk」事件的主函式
 */

// blocks.js

// 🟢 修改 1: 函式參數增加了 monsters 和 npcs
function handleChunkLoading(socket, monsters, npcs) {
  
  socket.on("load_chunk", async (payload = {}) => {
    const { chunkX, chunkY, cz = 0, cx: cxParam, cy: cyParam, requestId } = payload;
    const userId = socket.userId || payload.userId || 0;
    
    // 驗證 userId
    if (!userId) {
      console.warn("[load_chunk] no userId");
      socket.emit("chunk_error", { requestId, message: "not authenticated" });
      return;
    }

    // 計算中心座標 (cx, cy)
    let cx, cy;
    if (typeof cxParam !== "undefined" && typeof cyParam !== "undefined") {
      cx = parseInt(cxParam, 10);
      cy = parseInt(cyParam, 10);
    } else if (typeof chunkX !== "undefined" && typeof chunkY !== "undefined") {
      cx = parseInt(chunkX, 10) * CHUNK_SIZE;
      cy = parseInt(chunkY, 10) * CHUNK_SIZE;
    } else {
      socket.emit("chunk_error", { requestId, message: "missing chunkX/chunkY or cx/cy" });
      return;
    }

    // 計算查詢範圍 (資料庫用)
    const minX = cx - VIEW_RADIUS;
    const maxX = cx + VIEW_RADIUS;
    const minY = cy - VIEW_RADIUS;
    const maxY = cy + VIEW_RADIUS;

    try {
      // 1. 查詢玩家位置 (驗證用，非必要但保留你原本邏輯)
      const [playerRows] = await db.query(
        `SELECT x, y, COALESCE(z,0) AS z FROM mined_player_position WHERE user_id=?`,
        [userId]
      );

      // 2. 查詢區塊資料 (地塊與擁有者)
      const [rows] = await db.query(
        `SELECT id, x, y, COALESCE(z,0) AS z, user_id, oro1, oro2
         FROM mined_blocks
         WHERE x BETWEEN ? AND ?
           AND y BETWEEN ? AND ?
           AND COALESCE(z,0)=?`,
        [minX, maxX, minY, maxY, cz]
      );

      const tilesArr = [];
      const owned = [];

      // 3. 處理資料庫回傳的地塊資料
      for (const row of rows) {
        const x = parseInt(row.x, 10) || 0;
        const y = parseInt(row.y, 10) || 0;
        const z = parseInt(row.z, 10) || 0;
        const uid = parseInt(row.user_id, 10) || 0;
        const id = parseInt(row.id, 10) || 0;

        if (uid > 0) owned.push({ id, x, y, z, user_id: uid });

        const processOro = (oroJson, level) => {
          if (!oroJson) return;

          let info;
          try {
            info = JSON.parse(oroJson);
          } catch {
            return;
          }
          if (!info || !info.img) return;

          const img = info.img.replace(/\\/g, "/");
          const tileX = Number(info.tileX) || 0;
          const tileY = Number(info.tileY) || 0;

          // 從快取取 passable
          const key = `${x},${y},${z}`;
          const t = tiles.get(key);

          const passable =
            level === 1
              ? (t?.passable ?? 1)
              : (t?.["level" + level]?.passable ?? 1);

          tilesArr.push({
            x, y, z,
            tileX, tileY,
            img, passable, level,
          });
        };

        await processOro(row.oro1, 1);
        await processOro(row.oro2, 2);
      }

      // =========================================================
      // 🟢 修改 2: 在這裡加入怪物與 NPC 的篩選邏輯
      // =========================================================
      
      // 計算目標區塊的索引 (用於比對怪物/NPC座標)
      // 如果前端傳來的是 cx (像素座標)，要轉回 chunk index
      const targetChunkX = Math.floor(cx / CHUNK_SIZE);
      const targetChunkY = Math.floor(cy / CHUNK_SIZE);
      const targetZ = parseInt(cz, 10) || 0;

      const localMonsters = [];
      const localNpcs = [];

      // A. 篩選怪物 (monsters 是 Object)
      if (monsters) {
          for (const id in monsters) {
              const m = monsters[id];
              if (!m) continue;

              const mcx = Math.floor(m.x / CHUNK_SIZE);
              const mcy = Math.floor(m.y / CHUNK_SIZE);
              const mz = m.z ?? 0;

              // 檢查是否在當前請求的 Chunk 內
              if (mcx === targetChunkX && mcy === targetChunkY && mz === targetZ) {
                  localMonsters.push(m);
              }
          }
      }

      // B. 篩選 NPC (npcs 可能是 Map 或 Array，這裡做相容處理)
      if (npcs) {
          // 如果是 Map (server.js 常見結構)
          if (npcs instanceof Map) {
              for (const npc of npcs.values()) {
                  const ncx = Math.floor(npc.x / CHUNK_SIZE);
                  const ncy = Math.floor(npc.y / CHUNK_SIZE);
                  const nz = npc.z ?? 0;
                  if (ncx === targetChunkX && ncy === targetChunkY && nz === targetZ) {
                      localNpcs.push(npc);
                  }
              }
          } 
          // 如果是 Array (舊結構)
          else if (Array.isArray(npcs)) {
              npcs.forEach(npc => {
                  const ncx = Math.floor(npc.x / CHUNK_SIZE);
                  const ncy = Math.floor(npc.y / CHUNK_SIZE);
                  const nz = npc.z ?? 0;
                  if (ncx === targetChunkX && ncy === targetChunkY && nz === targetZ) {
                      localNpcs.push(npc);
                  }
              });
          }
      }
      // =========================================================

      // 🟢 修改 3: 回傳 chunk_data 時，夾帶 monsters 和 npcs
      socket.emit("chunk_data", { 
          requestId, 
          chunkX, 
          chunkY, 
          cx, 
          cy, 
          cz, 
          tiles: tilesArr, 
          owned,
          monsters: localMonsters, // 新增
          npcs: localNpcs          // 新增
      });

    } catch (err) {
      console.error("[load_chunk] error", err);
      socket.emit("chunk_error", { requestId, message: err.message || String(err) });
    }
  });
}


function handleBlockStatus(socket) {
  socket.on("get_block_status", async ({ x, y, z = 0 }) => {
    const key = `${x},${y},${z}`;
    const block = blocks.get(key);

    if (!block) {
      socket.emit("block_status", { success: false, message: "查無資料", x, y, z });
      return;
    }

    // 構建資料
    let oro1 = null, oro2 = null, put_item = {};
    try { oro1 = typeof block.oro1 === "string" ? JSON.parse(block.oro1) : block.oro1; } catch {}
    try { oro2 = typeof block.oro2 === "string" ? JSON.parse(block.oro2) : block.oro2; } catch {}
    try { put_item = typeof block.put_item === "string" ? JSON.parse(block.put_item) : block.put_item || {}; } catch {}

    socket.emit("block_status", {
      success: true,
      data: {
        user_id: block.user_id ?? 0,
        oro1,
        oro2,
        put_item
      },
      x, y, z
    });
  });
}


// 匯出
module.exports = {
  blocks,
  world,
  tiles,
  preloadWorldFromDatabase,
  isPassable,
  handleBlockUpdates,
  handleChunkLoading,
  handleBlockStatus
};
