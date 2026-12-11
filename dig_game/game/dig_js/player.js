const db = require("../db");

async function getPlayerPosition(userId) {
  const [rows] = await db.query(`
    SELECT x, y, z, hp, mp, icon, icon_num  /* 🔴 這裡加上 mp */
    FROM mined_player_position
    WHERE user_id = ?
  `, [userId]);

  if (rows.length > 0) {
    return {
      x: rows[0].x,
      y: rows[0].y,
      z: rows[0].z ?? 0,
      hp: rows[0].hp ?? 100,
      mp: rows[0].mp ?? 0,  
      icon: rows[0].icon || "img/actor/Actor1.png",
      icon_num: rows[0].icon_num ?? 0
    };
  }
  // ✅ 查不到資料時，立刻在資料庫建立新角色初始紀錄
  const defaultPos = { 
    x: -200, y: -100, z: 0, hp: 100, mp: 0, 
    icon: "img/actor/Actor1.png", icon_num: 0 
  };

  try {
    await db.query(`
      INSERT INTO mined_player_position (user_id, x, y, z, hp, mp, icon, icon_num)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [userId, defaultPos.x, defaultPos.y, defaultPos.z, defaultPos.hp, defaultPos.mp, defaultPos.icon, defaultPos.icon_num]);
  } catch (err) {
    console.error("❌ 建立新角色座標失敗:", err);
  }

  return defaultPos;
}

async function getPlayerName(userId) {
  const [rows] = await db.query(
    "SELECT stud_name FROM typegame_stud_base WHERE nid = ?",
    [userId]
  );
  return rows.length > 0 ? rows[0].stud_name : "未知玩家";
}

async function getPlayerStats(userId) {
  try {
    const [rows] = await db.query(`
      SELECT 
        b.words AS board_words,
        IFNULL(r.exp, 0) AS rpg_exp
      FROM typegame_board b
      LEFT JOIN typegame_rpg r ON b.name = r.name
      WHERE b.name = ?
      LIMIT 1
    `, [userId]);

    if (rows.length === 0) return { attack: 1, max_hp: 100, max_mp: 0 };

    const words = parseInt(rows[0].board_words) || 0;
    const extraExp = parseInt(rows[0].rpg_exp) || 0;
    const totalExp = words + extraExp;

    // 🔴 維持你原本的等級查詢邏輯，不做任何更動
    const [lvRows] = await db.query(`
      SELECT lv AS level, hp AS base_hp
      FROM typegame_rpg_lv
      WHERE words > ?
      ORDER BY words ASC
      LIMIT 1
    `, [totalExp]);

    const level = lvRows.length > 0 ? parseInt(lvRows[0].level) : 1;
    const base_hp = lvRows.length > 0 ? parseInt(lvRows[0].base_hp) : 100;

    // 查裝備
    const [equipRows] = await db.query(`
      SELECT 
        mi.item_id,
        CAST(mn.default_effect AS CHAR) AS default_effect,
        mi.extra_data  
      FROM mined_item mi
      JOIN mined_item_name mn ON mi.item_id = mn.id
      WHERE mi.user_id = ? AND mi.equipped = 1
    `, [userId]);

    let weaponAtk = 0;
    let weaponEnhance = 0;
    let armorEnhance = 0;
    let armorMaxHp = 0;
    let totalSpeed = 0;
	let totalMaxMp = 0;

    const enhanceArray = [1, 2, 3, 5, 7, 9, 12, 15, 19, 24];
    let equippedAnims = {}; 

    for (const row of equipRows) {
      try {
        const effect = JSON.parse(row.default_effect);

        if (effect.eff) {
          equippedAnims[row.item_id] = effect.eff;
        }

        let extraData = {};
        if (row.extra_data) {
          try {
            extraData = typeof row.extra_data === "string"
              ? JSON.parse(row.extra_data)
              : row.extra_data;
          } catch {}
        }

        // 確保抓到目前的強化等級
        if (extraData.enhance) effect.enhance = extraData.enhance;
        const currentEnhance = parseInt(effect.enhance || 0);

		if (effect.atk) {
          // 基礎攻擊力不論在哪一格都會加 (包含鞋子)
          weaponAtk += parseInt(effect.atk) || 0;
          
          // 只有右手(1)或左手(2)的強化才增加額外攻擊力
          if (effect.slot === 1 || effect.slot === 2) {
            if (currentEnhance > 0) {
              weaponEnhance += enhanceArray[currentEnhance - 1] || 0;
            }
          }
        }

        if (effect.maxhp) {
		  const baseMaxHp = parseInt(effect.maxhp) || 0;
		  const boostedHp = baseMaxHp + (baseMaxHp * currentEnhance);
		  armorMaxHp += boostedHp;
		  
          if (effect.slot === 1 || effect.slot === 2) {
			armorEnhance += currentEnhance;
		  }
        }

        // 🟢 整合後的移動速度強化：基礎 spd + (強化等級 * 5)
        if (effect.spd) {
          const baseSpd = parseInt(effect.spd) || 0;
          totalSpeed += baseSpd + (currentEnhance * 5);
        }		
		if (effect.slot === 4) {
          const itemMp = parseInt(effect.mprise)*level || 0; // 等級*加成 沒設定就預設 0 
          totalMaxMp += itemMp + (currentEnhance * 10);
        }

        
      } catch (err) {
        console.warn("⚠️ 裝備解析失敗:", row.default_effect);
      }
    }
  
    let minWeaponAtk = weaponAtk > 0 ? 1 : weaponAtk;
    let minAttack = Math.floor(1 + minWeaponAtk + weaponEnhance + armorEnhance / 2);
    let maxAttack = level + weaponAtk + weaponEnhance;
    minAttack = Math.min(minAttack, maxAttack);

    return {
      success: true,
      min_attack: minAttack,
      max_attack: maxAttack,
      max_hp: base_hp + armorMaxHp,
	  max_mp: totalMaxMp,
      speed: totalSpeed,
      equippedAnims 
    };
  } catch (err) {
    console.error("❌ getPlayerStats Error:", err);
    return { success: false, error: "Server error" };
  }
}


function getClientIp(socket) {
  const xfwd = socket.handshake.headers["x-forwarded-for"];
  if (xfwd) return xfwd.split(",")[0].trim();
  return socket.handshake.address.replace(/^::ffff:/, "");
}

// 統一處理前端請求玩家名字 (排行榜 / 土地所有人)
function handlePlayer(socket) {
  socket.on("get_all_player_names", async () => {
    try {
      const [rows] = await db.query(`
        SELECT nid AS user_id, stud_name AS name
        FROM typegame_stud_base
      `);

      // ✅ 只回給這個 socket
      socket.emit("all_player_names", rows);
    } catch (err) {
      console.error("❌ get_all_player_names error:", err);
      socket.emit("all_player_names", []); // 發空陣列避免前端爆掉
    }
  });
}

async function loadHotkeys(userId, socket) {
  try {
    const [results] = await db.query(`
      SELECT h.slot_index, h.item_id, i.name
      FROM mined_hotkey h
      LEFT JOIN mined_item_name i ON i.id = h.item_id
      WHERE h.user_id = ?
    `, [userId]);

    socket.emit("hotkey_load", results);
  } catch (err) {
    console.error("❌ hotkey load error:", err);
    socket.emit("hotkey_load", []);
  }
}

function setupHotkeys(socket) {
  socket.on("hotkey_update", ({ slot_index, item_id }) => {
    db.query(`
      INSERT INTO mined_hotkey (user_id, slot_index, item_id)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE item_id = VALUES(item_id)
    `, [socket.userId, slot_index, item_id]);
  });

  socket.on("hotkey_clear", ({ slot_index }) => {
    db.query(`
      DELETE FROM mined_hotkey WHERE user_id = ? AND slot_index = ?
    `, [socket.userId, slot_index]);
  });
}

function createPlayer({ pos, name, stats }) {
  return {
    x: pos.x,
    y: pos.y,
    z: pos.z ?? 0,
    name,
    hp: pos.hp ?? 0, 
    max_hp: stats.max_hp ?? 100, 
	mp: pos.mp ?? 0,
    max_mp: stats.max_mp ?? 0,	
    speed: stats.speed ?? 0, 
    icon: pos.icon || "img/actor/Actor1.png",
    icon_num: pos.icon_num ?? 0,
    facing: "down",
    frame: 1,
    stats: stats,
    equippedAnims: stats.equippedAnims || {}
  };
}

function handleLogin(userSockets, userId, socket) {
  const oldSocket = userSockets.get(userId);
  if (oldSocket && oldSocket.id !== socket.id) {
    console.warn(`⚠️ userId=${userId} 已有舊連線，踢出 socket.id=${oldSocket.id}`);
    oldSocket.emit('force_logout', { reason: '帳號在其他地方登入' });
    oldSocket.disconnect(true);
  }
  userSockets.set(userId, socket);
}


module.exports = {
  getPlayerPosition,
  getPlayerName,
  getPlayerStats,
  getClientIp,
  handlePlayer,
  loadHotkeys,
  setupHotkeys,
  createPlayer,
  handleLogin,
};
