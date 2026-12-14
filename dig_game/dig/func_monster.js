const monsters = {};	//怪物
const monsterSprites = {}; // 怪物圖片快取
const monsterFlashCanvas = document.createElement("canvas"); // 受擊閃白用


function loadMonsterSprite(icon) {
  if (!monsterSprites[icon]) {
    const img = new Image();
    img.src = icon;
    monsterSprites[icon] = img;
  }
}


function drawMonster(monster, dx, dy, gx, gy, gz) {
  const now = Date.now();

  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(monster.z) ? monster.z : (Number.isFinite(player?.z) ? player.z : 0));
  const mz = Number.isFinite(monster.z) ? monster.z : 0;
  if (mz !== cz) return;

  const recentlyHit = monster.attackEffectTime && now - monster.attackEffectTime < 150;

  const icon = monster.icon || "img/actor/Monster.png";
  const iconNum = typeof monster.icon_num === "number" ? monster.icon_num : 0;
  const mFacing = monster.facing || "down";
  let mFrame = monster.frame ?? 1;

  if (!monster.attackEffectTime || now - monster.attackEffectTime > 150) {
    const elapsed = now % 800;
    const animIndex = Math.floor(elapsed / 200);
    const cycle = [0, 1, 2, 1];
    mFrame = cycle[animIndex % cycle.length];
  }

  loadMonsterSprite(icon);
  const img = monsterSprites[icon];
  if (img?.complete) {
    const frameCols = monster.frameCols || 3;
    const frameRows = monster.frameRows || 4;
    const SPRITE_W = monster.frameWidth || 48;
    const SPRITE_H = monster.frameHeight || 48;
    const dirIndex = { down: 0, left: 1, right: 2, up: 3 }[mFacing] || 0;

    let sx = 0, sy = 0;

    if (icon.includes("Monster.png")) {
      const monstersPerRow = 4;
      const col = iconNum % monstersPerRow;
      const row = Math.floor(iconNum / monstersPerRow);
      sx = mFrame * SPRITE_W + col * frameCols * SPRITE_W;
      sy = dirIndex * SPRITE_H + row * frameRows * SPRITE_H;
    } else {
      sx = mFrame * SPRITE_W;
      sy = dirIndex * SPRITE_H;
    }

    let offsetX = 0, offsetY = 0;
    if (monster.moveStartTime) {
      const t = Math.min(1, (now - monster.moveStartTime) / monster.moveDuration);
      const animX = monster.fromX + (monster.toX - monster.fromX) * t;
      const animY = monster.fromY + (monster.toY - monster.fromY) * t;

      offsetX = (animX - gx) * TILE_SIZE;
      offsetY = (animY - gy) * TILE_SIZE;

      if (t >= 1) {
        monster.x = monster.toX;
        monster.y = monster.toY;
        delete monster.fromX;
        delete monster.fromY;
        delete monster.toX;
        delete monster.toY;
        delete monster.moveStartTime;
        delete monster.moveDuration;
      }
    }

    const drawW = SPRITE_W;
    const drawH = SPRITE_H;
    const offsetDrawY = TILE_SIZE - drawH;

    // 死亡淡出透明度
    let alpha = 1;
    if (monster.hp <= 0 && !monster.isDead) {
      monster.isDead = true;
      monster.deathTime = now;
    }
    if (monster.isDead && monster.deathTime) {
      const fadeProgress = Math.min(1, (now - monster.deathTime) / 1000);
      alpha = 1 - fadeProgress;
    }

    // 💥 擊退位移（純視覺，怪物實際座標不變）
    let kbX = 0, kbY = 0;
    if (monster.kb && now - monster.kb.start < 200) {
      const kt = (now - monster.kb.start) / 200;
      const k = Math.sin(kt * Math.PI) * (monster.kb.power || 10);
      kbX = monster.kb.dx * k;
      kbY = monster.kb.dy * k;
    }

    const screenX = dx * TILE_SIZE + offsetX + kbX;
    const screenY = dy * TILE_SIZE + offsetY + offsetDrawY + kbY;

    // 🖼️ 怪物圖片
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      img,
      sx, sy, SPRITE_W, SPRITE_H,
      screenX,
      screenY,
      drawW, drawH
    );
    ctx.restore();

    // ⚡ 受擊閃白（把同一幀染白疊上去）
    if (monster.flashUntil && now < monster.flashUntil && !monster.isDead) {
      const fc = monsterFlashCanvas;
      if (fc.width !== SPRITE_W || fc.height !== SPRITE_H) {
        fc.width = SPRITE_W; fc.height = SPRITE_H;
      }
      const fctx = fc.getContext("2d");
      fctx.clearRect(0, 0, SPRITE_W, SPRITE_H);
      fctx.globalCompositeOperation = "source-over";
      fctx.drawImage(img, sx, sy, SPRITE_W, SPRITE_H, 0, 0, SPRITE_W, SPRITE_H);
      fctx.globalCompositeOperation = "source-in";
      fctx.fillStyle = "#ffffff";
      fctx.fillRect(0, 0, SPRITE_W, SPRITE_H);
      ctx.save();
      ctx.globalAlpha = 0.85 * alpha;
      ctx.drawImage(fc, screenX, screenY, drawW, drawH);
      ctx.restore();
    }

    // ❗ 攻擊前搖：紅圈 + 驚嘆號，提醒玩家走位
    if (monster.windupUntil && now < monster.windupUntil && !monster.isDead) {
      const pulse = 0.6 + 0.4 * Math.sin(now / 60);
      ctx.save();
      ctx.strokeStyle = `rgba(255,40,40,${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(screenX + drawW / 2, screenY + drawH - 4, drawW * 0.42, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      const bounce = Math.abs(Math.sin(now / 90)) * 5;
      ctx.font = "bold 26px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#000";
      ctx.fillStyle = "#ffeb3b";
      ctx.strokeText("!", screenX + drawW / 2, screenY - 8 - bounce);
      ctx.fillText("!", screenX + drawW / 2, screenY - 8 - bounce);
      ctx.restore();
    }

    // ❤️ 血條
    if (monster.hp > 0 && !monster.isDead) {
      const maxHp = monster.maxHp || 20;
      const hpRatio = Math.max(0, Math.min(1, monster.hp / maxHp));
      const hpWidth = hpRatio * drawW;

      const barY = screenY - 5;
      ctx.fillStyle = "red";
      ctx.fillRect(screenX, barY, drawW, 4);
      ctx.fillStyle = "lime";
      ctx.fillRect(screenX, barY, hpWidth, 4);
    }
  }

  // 💥 扣血數字動畫（同層）
  if (monster.damageEvents) {
    monster.damageEvents = monster.damageEvents.filter(e => now - e.start < 1000);
    monster.damageEvents.forEach(e => {
      const elapsed = now - e.start;
      const progress = elapsed / 1000;
      const alpha = 1 - progress;
      const rise = progress * TILE_SIZE; // 數字往上飄的距離

      ctx.save();
      ctx.globalAlpha = alpha;

      // 計算繪製座標（含隨機偏移，避免數字疊在一起）
      const x = dx * TILE_SIZE + TILE_SIZE / 2 + (e.jitterX || 0) + (e.offsetX || 0);
      const y = dy * TILE_SIZE - rise;

      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 2;

      ctx.strokeStyle = e.stroke || "#ffAAAA";
      ctx.fillStyle = e.color || "rgba(255,0,0,0.7)";

      const label = `-${e.damage}`;
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
      ctx.restore();
    });
  }
}





socket.on("monster_update", ({ id, x, y, z, hp }) => {
  if (!monsters[id]) monsters[id] = {};
  monsters[id].x = x;
  monsters[id].y = y;
  monsters[id].z = Number.isFinite(z) ? z : (monsters[id].z ?? 0);
  monsters[id].hp = hp;
  scheduleDrawMap();
});


socket.on("monster_hp_update", ({ id, hp }) => {
  if (monsters[id]) {
    monsters[id].hp = hp;
    if (hp <= 0) {
      delete monsters[id]; // 死亡就移除
    }
  }
});




// 接收怪物移動
socket.on("monster_move", ({ id, x, y, z, facing, frame }) => {
  if (!monsters[id]) return;

  const m = monsters[id];

  m.fromX = m.x ?? x;
  m.fromY = m.y ?? y;
  m.fromZ = m.z ?? (Number.isFinite(z) ? z : 0);

  m.toX = x;
  m.toY = y;
  m.toZ = Number.isFinite(z) ? z : m.fromZ;

  m.moveStartTime = Date.now();
  m.moveDuration = 500; // 0.5 秒

  m.facing = facing;
  m.frame = frame;

  m.x = x;
  m.y = y;
  m.z = m.toZ;
});



// 怪物被攻擊
socket.on("monster_attacked", ({ id, hp, attackerId, damage: dealtDamage }) => {
  const monster = monsters[id];
  if (!monster) return;

  // 伺服器有給實際傷害就用它（寵物傷害才不會算錯），沒有才用血量差推算
  const damage = Number.isFinite(dealtDamage) ? dealtDamage : monster.hp - hp;
  monster.hp = hp;

  const currentZ = Number.isFinite(player.z) ? player.z : 0;
  const monsterZ = Number.isFinite(monster.z) ? monster.z : 0;

  if (monsterZ !== currentZ) return;

  // 播放被打的特效
  if (attackerId !== player.id) {
    monster.attackEffectTime = Date.now();
    triggerHitEffect(monster.x, monster.y, monsterZ, "player");
  }

  // ⚡ 閃白 + 擊退方向（由攻擊者位置推向怪物）
  monster.flashUntil = Date.now() + 130;
  const attacker = (String(attackerId) === String(window.userId))
    ? player
    : (typeof players !== "undefined" ? players[attackerId] : null);
  if (attacker && Number.isFinite(attacker.x)) {
    const kdx = Math.sign(monster.x - attacker.x);
    const kdy = Math.sign(monster.y - attacker.y);
    if (kdx || kdy) {
      monster.kb = { dx: kdx, dy: kdy, start: Date.now(), power: 9 };
    }
  }

  // 顯示傷害數字
  if (damage > 0) {
    monster.damageEvents = monster.damageEvents || [];
    monster.damageEvents.push({
      damage,
      jitterX: Math.round((Math.random() * 2 - 1) * 11),
      start: Date.now(),
      color: "rgba(255,0,0,0.9)", // 紅色 (玩家)
      stroke: "#ffAAAA"           // 淡紅描邊
    });
  }
});



// 怪物死亡
socket.on("monster_dead", ({ id }) => {
  const monster = monsters[id];
  if (!monster) return;

  // 標記死亡時間，不立刻刪除
  monster.isDead = true;
  monster.deathTime = Date.now();

  // 1 秒後才真正刪除怪物
  setTimeout(() => {
    delete monsters[id];
    loadBoardInfo();
  }, 1000);
});


socket.on("monster_spawn", (m) => {
  console.log(`🐛 收到怪物: id=${m.id}, 座標=(${m.x}, ${m.y}, z=${m.z})`, m);
  monsters[m.id] = m;
});

