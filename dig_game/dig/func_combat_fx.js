// ============================================================
// 打擊感升級包（func_combat_fx.js）
// 音效（WebAudio 合成，不需音檔）、命中粒子、
// 攻擊前衝、受傷紅閃、掉落物飛向玩家、稀有掉落光柱。
// 怪物受擊閃白／擊退／攻擊前搖在 func_monster.js 繪製，
// 怪物攻擊前搖時機在伺服器（game/server.js）。
// 管理者文字模式（index_admin.php）不載入本檔案。
// ============================================================

(function () {
  "use strict";

  // ---------- 設定 ----------
  var MAX_PARTICLES = 300;

  var soundOn = true;
  try { soundOn = localStorage.getItem("dig_sound") !== "0"; } catch (e) {}

  // ---------- 音效（合成） ----------
  var audioCtx = null;
  var masterGain = null;
  var lastSoundAt = {};

  function ensureAudio() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      return true;
    }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      audioCtx = new AC();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.5;
      masterGain.connect(audioCtx.destination);
      return true;
    } catch (e) { return false; }
  }
  // 瀏覽器要求使用者互動後才能出聲：第一次點擊/按鍵時喚醒
  document.addEventListener("pointerdown", ensureAudio);
  document.addEventListener("keydown", ensureAudio);

  function tone(freq, dur, type, vol, slideTo, delay) {
    var t0 = audioCtx.currentTime + (delay || 0);
    var osc = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); g.connect(masterGain);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, filterFreq, vol, slideTo, delay) {
    var t0 = audioCtx.currentTime + (delay || 0);
    var len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
    var buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = audioCtx.createBufferSource();
    src.buffer = buf;
    var filter = audioCtx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq, t0);
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(Math.max(60, slideTo), t0 + dur);
    filter.Q.value = 1.2;
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter); filter.connect(g); g.connect(masterGain);
    src.start(t0);
  }

  var SOUNDS = {
    swing: function (v) { noise(0.09, 1400, 0.10 * v, 350); },
    hit:   function (v) { tone(190, 0.09, "square", 0.12 * v, 70); noise(0.06, 700, 0.10 * v, 200); },
    magic: function (v) { tone(620, 0.18, "sine", 0.10 * v, 1240); },
    hurt:  function (v) { tone(230, 0.16, "sawtooth", 0.12 * v, 110); },
    warn:  function (v) { tone(1175, 0.07, "square", 0.06 * v); tone(1175, 0.07, "square", 0.06 * v, null, 0.11); },
    die:   function (v) { tone(420, 0.35, "triangle", 0.14 * v, 60); noise(0.25, 500, 0.08 * v, 120); },
    loot:  function (v) { tone(988, 0.10, "sine", 0.12 * v); tone(1319, 0.16, "sine", 0.12 * v, null, 0.08); },
    rare:  function (v) { tone(988, 0.10, "sine", 0.12 * v); tone(1319, 0.12, "sine", 0.12 * v, null, 0.08);
                          tone(1568, 0.22, "sine", 0.14 * v, null, 0.16); }
  };

  function playSound(name, vol) {
    if (!soundOn || !SOUNDS[name]) return;
    var now = Date.now();
    if (lastSoundAt[name] && now - lastSoundAt[name] < 45) return; // 同種音效節流
    lastSoundAt[name] = now;
    if (!ensureAudio()) return;
    try { SOUNDS[name](vol == null ? 1 : vol); } catch (e) {}
  }

  // 靜音開關（加在狀態列）
  function addSoundToggle() {
    var bar = document.querySelector("#statusBar .stats") || document.getElementById("statusBar");
    if (!bar || document.getElementById("soundToggle")) return;
    var btn = document.createElement("span");
    btn.id = "soundToggle";
    btn.style.cursor = "pointer";
    btn.title = "音效開關";
    var render = function () { btn.textContent = soundOn ? "🔊" : "🔇"; };
    render();
    btn.addEventListener("click", function () {
      soundOn = !soundOn;
      try { localStorage.setItem("dig_sound", soundOn ? "1" : "0"); } catch (e) {}
      render();
      if (soundOn) playSound("loot", 0.7);
    });
    bar.appendChild(btn);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addSoundToggle);
  } else {
    addSoundToggle();
  }

  // ---------- 共用工具 ----------
  function selfId() { return window.userId; }
  function inView(gx, gy, gz) {
    if (typeof player === "undefined" || !player) return false;
    if (Number(gz || 0) !== Number(player.z || 0)) return false;
    return Math.abs(gx - player.x) <= VIEW_W / 2 + 1 &&
           Math.abs(gy - player.y) <= VIEW_H / 2 + 1;
  }
  function distVol(gx, gy) {
    var d = Math.abs(gx - player.x) + Math.abs(gy - player.y);
    return Math.max(0.25, 1 - d * 0.07);
  }

  // ---------- 粒子 ----------
  var particles = [];
  function spawnParticles(gx, gy, gz, color, count, speed) {
    for (var i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) particles.shift();
      var ang = Math.random() * Math.PI * 2;
      var sp = (0.4 + Math.random() * 0.9) * (speed || 2.2); // 格/秒
      particles.push({
        x: gx + 0.5, y: gy + 0.5, z: Number(gz || 0),
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 1.2,
        start: Date.now(), life: 320 + Math.random() * 280,
        size: 2 + Math.random() * 3, color: color
      });
    }
  }

  // ---------- 前衝 / 受傷紅閃 ----------
  var lunge = null; // {start, dx, dy}
  window.fxLungeOffset = function () {
    if (!lunge) return { x: 0, y: 0 };
    var t = (Date.now() - lunge.start) / 220;
    if (t >= 1) { lunge = null; return { x: 0, y: 0 }; }
    var k = Math.sin(t * Math.PI) * 9; // 衝出去再回來
    return { x: lunge.dx * k, y: lunge.dy * k };
  };

  var hurtFlashUntil = 0;

  // ---------- 掉落飛行 / 稀有光柱 ----------
  var lootFlights = []; // {itemId, itemName, amount, rare, fromX, fromY, z, start}
  var beams = [];       // {x, y, z, start}
  var lootLabels = [];  // {text, rare, start}
  var iconCache = {};

  function itemIcon(itemId) {
    var info = (typeof itemNameMap !== "undefined") ? itemNameMap[itemId] : null;
    if (!info || !info.icon || !info.icon.src) return null;
    var src = info.icon.src;
    if (!iconCache[src]) {
      var img = new Image();
      img.src = src;
      iconCache[src] = img;
    }
    return { img: iconCache[src], row: info.icon.row || 0, col: info.icon.col || 0 };
  }

  // ---------- 繪製（由 drawMap 呼叫） ----------
  window.drawCombatFx = function (cz) {
    var now = Date.now();
    var z = Number(cz || 0);

    // 稀有光柱
    beams = beams.filter(function (b) { return now - b.start < 1100; });
    beams.forEach(function (b) {
      if (b.z !== z || !inView(b.x, b.y, b.z)) return;
      var p = worldToScreen(b.x, b.y);
      var t = (now - b.start) / 1100;
      var alpha = 0.55 * (1 - t);
      var grad = ctx.createLinearGradient(0, p.y - TILE_SIZE * 2.2, 0, p.y + TILE_SIZE);
      grad.addColorStop(0, "rgba(255,215,0,0)");
      grad.addColorStop(1, "rgba(255,215,0," + alpha + ")");
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(p.x + TILE_SIZE * 0.32, p.y - TILE_SIZE * 2.2, TILE_SIZE * 0.36, TILE_SIZE * 3.2);
      ctx.restore();
    });

    // 粒子
    particles = particles.filter(function (pt) { return now - pt.start < pt.life; });
    particles.forEach(function (pt) {
      if (pt.z !== z) return;
      var age = (now - pt.start) / 1000;
      var wx = pt.x + pt.vx * age;
      var wy = pt.y + pt.vy * age + 2.4 * age * age; // 重力
      var originX = Math.floor(player.x - VIEW_W / 2);
      var originY = Math.floor(player.y - VIEW_H / 2);
      var sx = (wx - originX) * TILE_SIZE;
      var sy = (wy - originY) * TILE_SIZE;
      ctx.save();
      ctx.globalAlpha = 1 - (now - pt.start) / pt.life;
      ctx.fillStyle = pt.color;
      ctx.fillRect(sx - pt.size / 2, sy - pt.size / 2, pt.size, pt.size);
      ctx.restore();
    });

    // 掉落物飛向自己
    lootFlights = lootFlights.filter(function (f) { return now - f.start < 650; });
    lootFlights.forEach(function (f) {
      if (f.z !== z) return;
      var t = Math.min(1, (now - f.start) / 600);
      var ease = t * t * (3 - 2 * t);
      var from = worldToScreen(f.fromX, f.fromY);
      var to = worldToScreen(player.x, player.y);
      var x = from.x + (to.x - from.x) * ease + TILE_SIZE / 2;
      var y = from.y + (to.y - from.y) * ease + TILE_SIZE / 2 -
              Math.sin(t * Math.PI) * TILE_SIZE * 0.9; // 拋物線
      var icon = itemIcon(f.itemId);
      ctx.save();
      if (f.rare) {
        ctx.beginPath();
        ctx.arc(x, y, 20, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,215,0,0.35)";
        ctx.fill();
      }
      if (icon && icon.img.complete && icon.img.naturalWidth > 0) {
        ctx.drawImage(icon.img, icon.col * 32, icon.row * 32, 32, 32, x - 16, y - 16, 32, 32);
      } else {
        ctx.font = "bold 18px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = f.rare ? "#ffd700" : "#ffffff";
        ctx.strokeStyle = "#000";
        ctx.lineWidth = 3;
        ctx.strokeText("◆", x, y);
        ctx.fillText("◆", x, y);
      }
      ctx.restore();
    });

    // 撿到道具的浮字（自己頭上）
    lootLabels = lootLabels.filter(function (l) { return now - l.start < 1300; });
    lootLabels.forEach(function (l) {
      var t = (now - l.start) / 1300;
      var p = worldToScreen(player.x, player.y);
      ctx.save();
      ctx.globalAlpha = 1 - t * t;
      ctx.font = "bold " + (l.rare ? 17 : 14) + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#000";
      ctx.fillStyle = l.rare ? "#ffd700" : "#b6ffb6";
      var y = p.y - 26 - t * 34 - (l.slot || 0) * 18;
      ctx.strokeText(l.text, p.x + TILE_SIZE / 2, y);
      ctx.fillText(l.text, p.x + TILE_SIZE / 2, y);
      ctx.restore();
    });

    // 受傷紅閃（畫面邊緣）
    if (now < hurtFlashUntil) {
      var a = 0.28 * (hurtFlashUntil - now) / 260;
      ctx.save();
      ctx.strokeStyle = "rgba(255,0,0," + a + ")";
      ctx.lineWidth = 26;
      ctx.strokeRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  };

  // ---------- 事件 ----------
  if (typeof socket === "undefined") return;

  // 玩家攻擊（近戰/魔法/PvP）：音效、粒子、自己前衝
  socket.on("player_attack", function (d) {
    if (!d || !inView(d.x, d.y, d.z)) return;
    var isSelf = String(d.userId) === String(selfId());
    var vol = isSelf ? 1 : distVol(d.x, d.y);
    if (d.attackType === "magic") {
      playSound("magic", vol);
      spawnParticles(d.x, d.y, d.z, "#b388ff", 9, 2.6);
    } else {
      playSound("swing", vol * 0.8);
      playSound("hit", vol);
      spawnParticles(d.x, d.y, d.z, "#fff59d", 8, 2.2);
    }
    if (isSelf) {
      var dx = Math.sign(d.x - player.x), dy = Math.sign(d.y - player.y);
      if (dx || dy) lunge = { start: Date.now(), dx: dx, dy: dy };
    }
  });

  // 寵物攻擊：小粒子 + 輕音效
  socket.on("pet_attack", function (d) {
    if (!d || !inView(d.x, d.y, d.z)) return;
    playSound("hit", distVol(d.x, d.y) * 0.55);
    spawnParticles(d.x, d.y, d.z, "#ffe082", 5, 1.8);
  });

  // 怪物死亡：爆散粒子 + 音效
  socket.on("monster_dead", function (d) {
    var m = (typeof monsters !== "undefined") ? monsters[d.id] : null;
    if (!m || !inView(m.x, m.y, m.z)) return;
    playSound("die", distVol(m.x, m.y));
    spawnParticles(m.x, m.y, m.z, "#cfd8dc", 18, 3.0);
    spawnParticles(m.x, m.y, m.z, "#90a4ae", 10, 2.0);
  });

  // 怪物攻擊前搖：頭上驚嘆號（func_monster 繪製），目標是自己時提示音
  socket.on("monster_windup", function (d) {
    var m = (typeof monsters !== "undefined") ? monsters[d.id] : null;
    if (m) {
      m.windupUntil = Date.now() + (d.duration || 450);
      if (d.facing) m.facing = d.facing;
    }
    if (String(d.targetId) === String(selfId())) playSound("warn", 0.9);
  });

  // 自己受傷：音效 + 紅閃
  socket.on("player_hp_update", function (d) {
    if (!d || !d.isDamage) return;
    if (String(d.userId) !== String(selfId())) return;
    playSound("hurt", 1);
    hurtFlashUntil = Date.now() + 260;
  });

  // 掉落：稀有光柱（大家看得到）+ 自己的掉落飛過來
  socket.on("monster_loot", function (d) {
    if (!d || !inView(d.x, d.y, d.z)) return;
    var mine = (d.drops || []).filter(function (dr) {
      return String(dr.userId) === String(selfId());
    });
    var anyRare = (d.drops || []).some(function (dr) { return dr.rare; });
    if (anyRare) beams.push({ x: d.x, y: d.y, z: Number(d.z || 0), start: Date.now() });
    if (!mine.length) return;
    mine.forEach(function (dr, i) {
      setTimeout(function () {
        lootFlights.push({
          itemId: dr.itemId, itemName: dr.itemName, amount: dr.amount,
          rare: !!dr.rare, fromX: d.x, fromY: d.y, z: Number(d.z || 0),
          start: Date.now()
        });
      }, i * 130);
      setTimeout(function () {
        lootLabels.push({
          text: "+" + dr.itemName + (dr.amount > 1 ? " x" + dr.amount : ""),
          rare: !!dr.rare, slot: i, start: Date.now()
        });
        playSound(dr.rare ? "rare" : "loot", 1);
      }, 600 + i * 130);
    });
  });
})();
