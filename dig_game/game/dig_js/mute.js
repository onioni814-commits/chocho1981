// ============================================================
// 禁言系統（mute.js）
//
// 管理者在遊戲聊天欄輸入指令（只有 ADMIN_IDS 能用）：
//   /mute 玩家名稱 10d 罵髒話        禁言 10 天（原因可省略）
//   /禁言 玩家名稱 10天 罵髒話       中文指令也可以
//   /mute @123 12h                   用玩家 ID 禁言 12 小時
//   /mute 玩家名稱 30m               禁言 30 分鐘（只寫數字 = 天）
//   /unmute 玩家名稱                 提前解除禁言
//   /解禁 玩家名稱
//   /mutelist                        查看目前禁言名單
//   /禁言名單
//
// 行為：
//   - 被禁言者不能發全服廣播，也不能發私訊；仍可收訊息、照常玩遊戲。
//   - 禁言存資料庫 mined_chat_mute（第一次啟動自動建表），重開機不消失。
//   - 時間到自動解除；若當時在線上，會收到系統通知。
//   - 攔截與管理操作都寫入聊天 log（/www/log/node_game_chat.log）。
// ============================================================

const fs = require('fs');

// 管理者 ID（可加其他老師帳號，例如 [213, 456]）
const ADMIN_IDS = [213];

const LOG_PATH = '/www/log/node_game_chat.log';
const MAX_MUTE_MS = 365 * 24 * 60 * 60 * 1000; // 最長 365 天，避免打錯數字

let db = null;
let userSockets = null; // Map userId -> socket
let players = null;     // 線上玩家資料（找名字用）
let ready = false;

// userId(string) -> { userId, until(ms), reason, mutedBy }
const mutes = new Map();

function isAdmin(userId) {
  return ADMIN_IDS.some(id => String(id) === String(userId));
}

function logLine(text) {
  const ts = new Date().toLocaleString('zh-TW', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, timeZone: 'Asia/Taipei'
  });
  fs.appendFile(LOG_PATH, `[${ts}] ${text}\n`, () => {});
}

function formatTime(ms) {
  return new Date(ms).toLocaleString('zh-TW', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
    timeZone: 'Asia/Taipei'
  });
}

function remainingText(until) {
  let diff = until - Date.now();
  if (diff <= 0) return '已到期';
  const totalMins = Math.max(1, Math.ceil(diff / 60000));
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins - days * 1440) / 60);
  const mins = totalMins - days * 1440 - hours * 60;
  if (days > 0) return `${days} 天 ${hours} 小時`;
  if (hours > 0) return `${hours} 小時 ${mins} 分鐘`;
  return `${mins} 分鐘`;
}

// 通知某位在線玩家（用既有 chat_private 事件，前端會顯示在聊天視窗）
function notify(userId, message) {
  const s = userSockets && userSockets.get(userId);
  if (s) s.emit('chat_private', { fromUserId: 0, toUserId: userId, message });
}

async function init(deps) {
  db = deps.db;
  userSockets = deps.userSockets;
  players = deps.players;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS mined_chat_mute (
        user_id INT NOT NULL PRIMARY KEY,
        muted_until BIGINT NOT NULL,
        reason VARCHAR(255) NULL,
        muted_by INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    // 清掉已過期的舊紀錄，再載入仍在禁言中的
    await db.query('DELETE FROM mined_chat_mute WHERE muted_until <= ?', [Date.now()]);
    const [rows] = await db.query(
      'SELECT user_id, muted_until, reason, muted_by FROM mined_chat_mute WHERE muted_until > ?',
      [Date.now()]
    );
    mutes.clear();
    for (const row of rows) {
      mutes.set(String(row.user_id), {
        userId: row.user_id,
        until: Number(row.muted_until),
        reason: row.reason || '',
        mutedBy: row.muted_by
      });
    }
    ready = true;
    console.log(`🔇 禁言系統啟動，目前禁言中 ${mutes.size} 人`);
  } catch (err) {
    console.error('❌ 禁言系統初始化失敗（聊天照常，禁言暫時停用）:', err);
  }

  // 每 30 秒掃一次到期者：自動解除並通知在線玩家
  const timer = setInterval(sweepExpired, 30 * 1000);
  if (timer.unref) timer.unref();
}

async function sweepExpired() {
  const now = Date.now();
  for (const [key, mute] of Array.from(mutes.entries())) {
    if (mute.until <= now) {
      mutes.delete(key);
      try {
        await db.query('DELETE FROM mined_chat_mute WHERE user_id = ?', [mute.userId]);
      } catch (err) { console.error('禁言到期清除失敗:', err); }
      notify(mute.userId, '[系統] 你的禁言已解除，可以在頻道發言了。請注意用詞。');
      logLine(`[禁言到期] userId=${mute.userId} 自動解除`);
    }
  }
}

// 取得仍有效的禁言（過期視同解除）；回傳 mute 物件或 null
function getActiveMute(userId) {
  if (!ready || isAdmin(userId)) return null;
  const mute = mutes.get(String(userId));
  if (!mute) return null;
  if (mute.until <= Date.now()) {
    mutes.delete(String(userId));
    db.query('DELETE FROM mined_chat_mute WHERE user_id = ?', [mute.userId])
      .catch(err => console.error('禁言到期清除失敗:', err));
    return null;
  }
  return mute;
}

// 擋下發言時給當事人的提示
function blockedNotice(mute) {
  const reason = mute.reason ? `原因：${mute.reason}。` : '';
  return `[系統] 你目前被禁言，無法在頻道發言。${reason}` +
    `解除時間：${formatTime(mute.until)}（還剩 ${remainingText(mute.until)}）。`;
}

// 登入時若在禁言中，提醒一次
function notifyIfMuted(socket) {
  const mute = getActiveMute(socket.userId);
  if (mute) {
    socket.emit('chat_private', {
      fromUserId: 0, toUserId: socket.userId, message: blockedNotice(mute)
    });
  }
}

// 解析時長：10 / 10d / 10天 / 12h / 12小時 / 30m / 30分 / 30分鐘
function parseDuration(text) {
  const m = /^(\d+)(d|天|h|小時|m|分|分鐘)?$/i.exec(String(text || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!n || n <= 0) return null;
  const unit = (m[2] || 'd').toLowerCase();
  let ms;
  if (unit === 'm' || unit === '分' || unit === '分鐘') ms = n * 60 * 1000;
  else if (unit === 'h' || unit === '小時') ms = n * 60 * 60 * 1000;
  else ms = n * 24 * 60 * 60 * 1000;
  if (ms > MAX_MUTE_MS) return null;
  return ms;
}

// 依 @ID 或玩家名稱找人（離線也可以）。回傳 {userId, name} 或 {error}
async function resolveTarget(token) {
  if (token.startsWith('@')) {
    const id = parseInt(token.slice(1), 10);
    if (!id) return { error: `ID 格式錯誤：${token}（例：@123）` };
    let name = players && players[id] ? players[id].name : null;
    if (!name) {
      try {
        const [rows] = await db.query(
          'SELECT stud_name FROM typegame_stud_base WHERE nid = ?', [id]);
        if (rows.length) name = rows[0].stud_name;
      } catch (err) { /* 查不到名字不影響禁言 */ }
    }
    return { userId: id, name: name || `#${id}` };
  }
  try {
    const [rows] = await db.query(
      'SELECT nid, stud_name FROM typegame_stud_base WHERE stud_name = ?', [token]);
    if (rows.length === 1) return { userId: rows[0].nid, name: rows[0].stud_name };
    if (rows.length > 1) {
      const list = rows.map(r => `@${r.nid}`).join('、');
      return { error: `有 ${rows.length} 位玩家叫「${token}」，請改用 ID 指定：${list}` };
    }
  } catch (err) {
    console.error('禁言查玩家失敗:', err);
  }
  // 資料庫查不到時，退而找線上玩家
  if (players) {
    for (const [uid, p] of Object.entries(players)) {
      if (p && p.name === token) return { userId: Number(uid), name: token };
    }
  }
  return { error: `找不到玩家「${token}」。請確認名稱，或改用 @玩家ID。` };
}

async function applyMute(adminId, target, durationMs, reason) {
  const until = Date.now() + durationMs;
  await db.query(
    `INSERT INTO mined_chat_mute (user_id, muted_until, reason, muted_by)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE muted_until = VALUES(muted_until),
       reason = VALUES(reason), muted_by = VALUES(muted_by)`,
    [target.userId, until, reason || null, adminId]
  );
  mutes.set(String(target.userId), {
    userId: target.userId, until, reason: reason || '', mutedBy: adminId
  });
  return until;
}

async function removeMute(userId) {
  const existed = mutes.delete(String(userId));
  const [result] = await db.query(
    'DELETE FROM mined_chat_mute WHERE user_id = ?', [userId]);
  return existed || (result && result.affectedRows > 0);
}

const HELP = '[系統] 禁言指令：/mute 玩家名稱 10d 原因（或 /禁言 玩家名稱 10天 原因）；' +
  '/unmute 玩家名稱 解除；/mutelist 查看名單。時長可用 30m、12h、10d，只寫數字是天。';

// 處理管理者指令。回傳 true 表示這句話是指令、不要廣播出去。
async function handleCommand(socket, message) {
  const adminId = socket.userId;
  if (!isAdmin(adminId)) return false;
  const text = String(message || '').trim();
  const match = /^\/(mute|unmute|mutelist|mutehelp|禁言名單|禁言|解禁)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return false;

  const reply = (msg) => socket.emit('chat_private',
    { fromUserId: 0, toUserId: adminId, message: msg });

  if (!ready) {
    reply('[系統] 禁言系統尚未就緒（資料庫初始化失敗），請看伺服器 log。');
    return true;
  }

  const cmd = match[1];
  const rest = (match[2] || '').trim();

  try {
    if (cmd === 'mutehelp') { reply(HELP); return true; }

    if (cmd === 'mutelist' || cmd === '禁言名單') {
      const active = Array.from(mutes.values())
        .filter(m => m.until > Date.now())
        .sort((a, b) => a.until - b.until);
      if (!active.length) { reply('[系統] 目前沒有人被禁言。'); return true; }
      const lines = await Promise.all(active.map(async (m) => {
        let name = players && players[m.userId] ? players[m.userId].name : null;
        if (!name) {
          try {
            const [rows] = await db.query(
              'SELECT stud_name FROM typegame_stud_base WHERE nid = ?', [m.userId]);
            if (rows.length) name = rows[0].stud_name;
          } catch (err) { /* ignore */ }
        }
        const reason = m.reason ? `，原因：${m.reason}` : '';
        return `・${name || '#' + m.userId}（@${m.userId}）到 ${formatTime(m.until)}` +
          `（還剩 ${remainingText(m.until)}）${reason}`;
      }));
      reply(`[系統] 禁言名單共 ${active.length} 人：\n${lines.join('\n')}`);
      return true;
    }

    if (cmd === 'unmute' || cmd === '解禁') {
      if (!rest) { reply('[系統] 用法：/unmute 玩家名稱'); return true; }
      const target = await resolveTarget(rest.split(/\s+/)[0]);
      if (target.error) { reply(`[系統] ${target.error}`); return true; }
      const removed = await removeMute(target.userId);
      if (removed) {
        reply(`[系統] 已解除 ${target.name}（@${target.userId}）的禁言。`);
        notify(target.userId, '[系統] 你的禁言已解除，可以在頻道發言了。請注意用詞。');
        logLine(`[解禁] 管理者 ${adminId} 解除 ${target.name}(@${target.userId}) 的禁言`);
      } else {
        reply(`[系統] ${target.name}（@${target.userId}）目前沒有被禁言。`);
      }
      return true;
    }

    // /mute 或 /禁言
    const parts = rest.split(/\s+/).filter(Boolean);
    if (parts.length < 2) { reply(HELP); return true; }
    const durationMs = parseDuration(parts[1]);
    if (!durationMs) {
      reply(`[系統] 時長格式看不懂：「${parts[1]}」。可用 30m、12h、10d、10天，只寫數字是天（最長 365 天）。`);
      return true;
    }
    const target = await resolveTarget(parts[0]);
    if (target.error) { reply(`[系統] ${target.error}`); return true; }
    if (isAdmin(target.userId)) {
      reply('[系統] 不能禁言管理者。');
      return true;
    }
    const reason = parts.slice(2).join(' ');
    const until = await applyMute(adminId, target, durationMs, reason);
    const reasonText = reason ? `，原因：${reason}` : '';
    reply(`[系統] 已禁言 ${target.name}（@${target.userId}），到 ${formatTime(until)}` +
      `（${remainingText(until)}）自動解除${reasonText}。`);
    notify(target.userId,
      `[系統] 你已被禁言，無法在頻道發言${reasonText}。` +
      `解除時間：${formatTime(until)}（還剩 ${remainingText(until)}）。`);
    logLine(`[禁言] 管理者 ${adminId} 禁言 ${target.name}(@${target.userId}) ` +
      `到 ${formatTime(until)}${reasonText}`);
    return true;
  } catch (err) {
    console.error('禁言指令處理失敗:', err);
    reply('[系統] 禁言指令執行失敗，請看伺服器 log。');
    return true;
  }
}

module.exports = {
  init,
  isAdmin,
  getActiveMute,
  blockedNotice,
  notifyIfMuted,
  handleCommand,
  // 供測試
  _parseDuration: parseDuration,
  _mutes: mutes
};
