const monsters = {};	//怪物
const monsterSprites = {}; // 怪物圖片快取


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

    const screenX = dx * TILE_SIZE + offsetX;
    const screenY = dy * TILE_SIZE + offsetY + offsetDrawY;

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
      
      // 計算繪製座標 (保持不變)
      const x = dx * TILE_SIZE + TILE_SIZE / 2;
      const y = dy * TILE_SIZE - rise;

      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 2;

      // ✅ 修改這裡：支援自訂顏色
      // 如果事件中有指定顏色就用指定的，沒有就用預設的紅色
      ctx.strokeStyle = e.stroke || "#ffAAAA";      // 預設淺紅描邊
      ctx.fillStyle = e.color || "rgba(255,0,0,0.7)"; // 預設紅色填充

      ctx.strokeText(`-${e.damage}`, x, y);
      ctx.fillText(`-${e.damage}`, x, y);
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
socket.on("monster_attacked", ({ id, hp, attackerId }) => {
  const monster = monsters[id];
  if (!monster) return;

  const damage = monster.hp - hp;
  monster.hp = hp;

  const currentZ = Number.isFinite(player.z) ? player.z : 0;
  const monsterZ = Number.isFinite(monster.z) ? monster.z : 0;

  if (monsterZ !== currentZ) return;

  // 播放被打的特效
  if (attackerId !== player.id) {
    monster.attackEffectTime = Date.now();
    triggerHitEffect(monster.x, monster.y, monsterZ, "player");
  }

  // 顯示傷害數字
  if (damage > 0) {
    monster.damageEvents = monster.damageEvents || [];
    
    // ✅ 這裡可以明確指定是 "一般玩家傷害" 的顏色
    monster.damageEvents.push({ 
      damage, 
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

