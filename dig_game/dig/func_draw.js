const crystalSpriteSheet = new Image();
crystalSpriteSheet.src = "img/effects/!Crystal.png";


// === 爪痕動畫變數 ===
let playerHitEffect = null;     // 玩家攻擊怪物用
let monsterHitEffect = null;    // 怪物攻擊玩家用
let lastPlayerHitTime = 0;
let lastMonsterHitTime = 0;


let lastFpsTime = performance.now();
let frameCount = 0;
let currentFps = 60;

const animationMap = {};

// 動畫圖片快取池：所有動畫共用同一份，避免每次播放重新下載
const animImageCache = {};
function getAnimImage(src) {
  let img = animImageCache[src];
  if (!img) {
    img = new Image();
    img.src = src;
    animImageCache[src] = img;
    // 提前解碼，第一下攻擊就不會卡在圖片解碼
    if (img.decode) img.decode().catch(() => {});
  }
  return img;
}

fetch("get_animations.php")
  .then(res => res.json())
  .then(data => {
    if (!Array.isArray(data)) return;
    data.forEach(anim => {
      animationMap[anim.name] = anim;
      // ✅ 預載：進遊戲就先把動畫圖下載好，
      // 不然第一次攻擊才下載，圖還沒到動畫就播完了（第一下沒動畫的主因）
      if (anim.image) getAnimImage(anim.image);
    });
  })
  .catch(() => {});


// type: "player" = 玩家攻擊怪物, "monster" = 怪物攻擊玩家
// 同一格短時間內重複觸發只播一次（點擊與伺服器通知會各觸發一次）
const hitEffectDedupe = new Map();
function triggerHitEffect(gx, gy, gz = 0, type = "player", attackType = "normal", attackAnim = null) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);
  const now = Date.now();
  const key = `${type},${gx},${gy},${cz}`;
  if (now - (hitEffectDedupe.get(key) || 0) < 200) return;
  hitEffectDedupe.set(key, now);
  if (hitEffectDedupe.size > 200) hitEffectDedupe.clear();

  if (type === "monster") {
    playAnimationByName(attackAnim || "claw", gx, gy, cz);
    return;
  }
  if (attackType === "magic") return; // 魔法有投射物動畫，不另外播斬擊
  let animName = attackAnim || "slash";
  if (!attackAnim && player.equippedAnims) {
    for (const anim of Object.values(player.equippedAnims)) { animName = anim; break; }
  }
  playAnimationByName(animName, gx, gy, cz);
}



function drawHitAnimations(currentZ) {
  // 已改為 triggerHitEffect 直接播放，此函式保留相容舊呼叫點
}


function playAnimationByName(name, gx, gy, gz) {
  const cfg = animationMap[name];
  if (!cfg) return;

  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);
  const img = getAnimImage(cfg.image);

  const payload = {
    name,
    image: img,
    frameCount: cfg.frame_count,
    frameDelay: cfg.frame_delay,
    frameWidth: cfg.frame_width,
    frameHeight: cfg.frame_height,
    row: cfg.start_row,
    startCol: cfg.start_col,
    colsPerRow: cfg.cols_per_row,
    repeat: cfg.is_repeat === 1,
    gx,
    gy,
    gz: cz, 
    displayWidth: cfg.frame_width * cfg.scale,
    displayHeight: cfg.frame_height * cfg.scale,
    align: cfg.align || "center",
    layer: cfg.layer || "above"
  };

  playSpriteAnimation(payload);
}


// 動畫管理陣列
const activeAnimations = [];

// 播放動畫的核心函式
function playSpriteAnimation({
  name,
  image,
  frameCount,
  frameDelay,
  frameWidth,
  frameHeight,
  row = 0,
  startCol = 0,
  colsPerRow = frameCount,
  repeat = true,
  gx,
  gy,
  gz,
  tx,            // 目標 X
  ty,            // 目標 Y
  speed = 10,    // 飛行速度
  onHit = null,  // 抵達時觸發
  displayWidth,
  displayHeight,
  align = "center", // ★ "center" 或 "bottom"
  layer = "above"
}) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);

  const anim = {
    name,
    image,
    frameCount,
    frameDelay,
    frameWidth,
    frameHeight,
    row,
    startCol,
    colsPerRow,
    repeat,
    gx,
    gy,
    gz: cz,
    tx,
    ty,
    speed,
    onHit,
    frame: 0,
    time: 0,
    finished: false,
    progress: 0,
    displayWidth,
    displayHeight,
    align,
	layer
  };
  activeAnimations.push(anim);
}



function removeAnimationsAt(gx, gy, gz = 0, animName = null) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);

  for (let i = activeAnimations.length - 1; i >= 0; i--) {
    const anim = activeAnimations[i];
    const matchName = animName === null || anim.name === animName;
    const animZ = Number.isFinite(anim.gz) ? anim.gz : 0;

    if (anim.gx === gx && anim.gy === gy && animZ === cz && matchName) {
      activeAnimations.splice(i, 1);
    }
  }
}


function playProjectileAnimation(name, x1, y1, x2, y2, gz, speed = 10, onHit = null) {
  const cfg = animationMap[name];
  if (!cfg) {
    // 設定還沒抓到或不存在：延遲結算命中，不要讓魔法打不出去
    if (typeof onHit === "function") setTimeout(() => onHit(x2, y2, gz), 250);
    return;
  }

  // 用共用快取且立刻開始飛；圖若還沒載完，載完後自然出現，
  // 命中時機不再被圖片下載速度左右
  playSpriteAnimation({
    name,
    image: getAnimImage(cfg.image),
    frameCount: cfg.frame_count,
    frameDelay: cfg.frame_delay,
    frameWidth: cfg.frame_width,
    frameHeight: cfg.frame_height,
    row: cfg.start_row,
    startCol: cfg.start_col,
    colsPerRow: cfg.cols_per_row,
    repeat: true,
    gx: x1,
    gy: y1,
    gz,
    tx: x2,
    ty: y2,
    speed,
    progress: 0,
    displayWidth: cfg.frame_width * cfg.scale,
    displayHeight: cfg.frame_height * cfg.scale,
    onHit // 命中回呼
  });
}

function playHitEffect(name,x, y, z) {
  playAnimationByName(name, x, y, z);
}

// 繪製所有動畫 (支援 layer: above / below / mid)

// ✅ 核心優化 1：移到函式外部！絕對不要在每幀的迴圈內重複建立 Set 物件
const PRIVATE_ANIMATIONS = new Set(["teleport_blue", "teleport_red"]);

function drawSpriteAnimations(deltaTime = 16, currentZ, layer = "above") {
  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);

  // ✅ 核心優化 2：提至迴圈外部。每幀只需計算一次，避免幾十次的重複減法與 Math.floor
  const startX = Math.floor(player.x - VIEW_W / 2);
  const startY = Math.floor(player.y - VIEW_H / 2);

  for (let i = activeAnimations.length - 1; i >= 0; i--) {
    const anim = activeAnimations[i];

    // **只畫同 Z 層**
    const az = Number.isFinite(anim.gz) ? anim.gz : 0;
    if (az !== cz) continue;

    // ✅ layer 過濾 (支援 mid)
    const animLayer = anim.layer || "above";
    if (animLayer !== layer && animLayer !== "mid") continue;

    // mid 圖層一幀會被畫兩次（下半+上半），時間只推進一次
    const stepDelta = (animLayer === "mid" && layer === "above") ? 0 : deltaTime;

    // 已完成 → 移除
    if (anim.finished) {
      activeAnimations.splice(i, 1);
      continue;
    }

    // ====== 飛行動畫處理 ======
    if (Number.isFinite(anim.tx) && Number.isFinite(anim.ty)) {
      if (!Number.isFinite(anim.totalDist)) {
        const dx = anim.tx - anim.gx;
        const dy = anim.ty - anim.gy;
        anim.totalDist = Math.sqrt(dx * dx + dy * dy);
        anim.progress = 0;
      }

      if (anim.totalDist > 0) {
        const step = (anim.speed * (stepDelta / 1000)) / anim.totalDist;
        anim.progress = Math.min(anim.progress + step, 1);

        anim.fx = anim.gx + (anim.tx - anim.gx) * anim.progress;
        anim.fy = anim.gy + (anim.ty - anim.gy) * anim.progress;

        if (anim.progress >= 1) {
          anim.fx = anim.tx;
          anim.fy = anim.ty;
          if (typeof anim.onHit === "function") {
            anim.onHit(anim.tx, anim.ty, anim.gz);
          }
          activeAnimations.splice(i, 1);
          continue;
        }
      }
    } else {
      anim.fx = anim.gx;
      anim.fy = anim.gy;
    }

    // ======= 🛑 私有動畫可視篩選 =======
    if (PRIVATE_ANIMATIONS.has(anim.name)) {
      // 這個動畫在哪一格？
      const key3 = `${Math.floor(anim.gx)},${Math.floor(anim.gy)},${cz}`;

      // ownedBlocks 為你自己的地塊
      // 👇 若不是你自己的 → 不畫（但動畫仍存在）
      if (!ownedBlocks.has(key3)) continue;
    }

    // ====== 更新動畫幀 ======
    // 圖還沒載完就先停在第一幀等它，不要把動畫播完才顯示
    const imgReady = anim.image && anim.image.complete && anim.image.naturalWidth > 0;
    if (imgReady) anim.time += stepDelta;
    if (anim.time >= anim.frameDelay) {
      anim.time -= anim.frameDelay;
      anim.frame++;

      if (anim.frame >= anim.frameCount) {
        if (anim.repeat) {
          anim.frame = 0;
        } else {
          anim.finished = true;
          continue;
        }
      }
    }

    // ====== 求畫面座標 ======
    // ✅ 核心優化 3：直接使用在迴圈外算好的 startX 和 startY
    const dx = anim.fx - startX;
    const dy = anim.fy - startY;
    if (dx < 0 || dx >= VIEW_W || dy < 0 || dy >= VIEW_H) continue;

    const colsPerRow = anim.colsPerRow || anim.frameCount;
    const startIndex = (anim.row || 0) * colsPerRow + (anim.startCol || 0);
    const frameIndex = startIndex + anim.frame;

    const frameRow = Math.floor(frameIndex / colsPerRow);
    const frameCol = frameIndex % colsPerRow;

    const sx = frameCol * anim.frameWidth;
    const sy = frameRow * anim.frameHeight;

    const dw = anim.displayWidth  || anim.frameWidth;
    const dh = anim.displayHeight || anim.frameHeight;

    let drawX, drawY;
    if (anim.align === "bottom-left") {
      // 貼齊左下角
      drawX = dx * TILE_SIZE; 
      drawY = (dy + 1) * TILE_SIZE - dh;
      
    } else if (anim.align === "bottom") {
      drawX = dx * TILE_SIZE + (TILE_SIZE - dw) / 2;
      drawY = (dy + 1) * TILE_SIZE - dh; 
    } else {
      drawX = dx * TILE_SIZE + (TILE_SIZE - dw) / 2;
      drawY = dy * TILE_SIZE + (TILE_SIZE - dh) / 2;
    }

    // === 分層繪製 ===
    if (!imgReady) continue;
    if (dw <= 0 || dh <= 0) continue;

    if (anim.layer === "mid") {
      // 下半固定高度 48，上半為剩下的高度
      const bottomH = 48;
      const topH = Math.max(anim.frameHeight - bottomH, 0);

      if (layer === "below") {
        // 下半部 (底部 48px)
        ctx.drawImage(
          anim.image,
          sx, sy + topH,                // 原圖來源
          anim.frameWidth, bottomH,
          drawX, drawY + (dh - bottomH), // 畫在底部位置
          dw, bottomH
        );
      } else if (layer === "above") {
        // 上半部 (剩餘高度)
        ctx.drawImage(
          anim.image,
          sx, sy,                       // 原圖來源
          anim.frameWidth, topH,
          drawX, drawY,                 // 顯示位置
          dw, topH
        );
      }
    } else {
      // 一般情況：整張繪製
      ctx.drawImage(
        anim.image,
        sx, sy, anim.frameWidth, anim.frameHeight,
        drawX, drawY, dw, dh
      );
    }
  }
}





// 工具函式：檢查某格是否已有動畫
function hasAnimationFor(gx, gy, animName, gz = 0) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);

  return activeAnimations.some(anim =>
    anim.gx === gx &&
    anim.gy === gy &&
    (Number.isFinite(anim.gz) ? anim.gz : 0) === cz &&
    anim.name === animName
  );
}



function drawBuiltTile(gx, gy, dx, dy, key3, cz, phase = "below") {
  const tile = builtTiles.get(key3);
  if (!tile) return;

  // 兩層
  const levels = ["level1", "level2"];
  for (const level of levels) {
    const info = tile[level];
    if (!info?.img) continue;

    const pass = Number(info.passable ?? 1);

    // 分層邏輯
    if (phase === "below") {
      // 0 不通 / 1 前方 / 3 水面 / 4 下半身消失 全都在 below
      if (![0, 1, 3, 4].includes(pass)) continue;
    } 
    else if (phase === "above") {
      // 2 才會畫在玩家上方
      if (pass !== 2) continue;
    }

    loadImage(info.img, img => {
      if (window.Autotile && Autotile.isAutotile(info)) {
        Autotile.drawCell(ctx, img, info, gx, gy, cz, level,
          dx * TILE_SIZE, dy * TILE_SIZE);
        return;
      }
      ctx.drawImage(
        img,
        (info.tileX || 0) * TILE_SIZE,
        (info.tileY || 0) * TILE_SIZE,
        TILE_SIZE,
        TILE_SIZE,
        dx * TILE_SIZE,
        dy * TILE_SIZE,
        TILE_SIZE,
        TILE_SIZE
      );
    });
  }
}




function drawPlacementHoverOverlay(currentZ) {
  if (!placementMode || !placementHover) return;

  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);
  const hz = Number.isFinite(placementHover.gz) ? placementHover.gz : cz;

  if (hz !== cz) return;

  const gx = placementHover.gx;
  const gy = placementHover.gy;

  const sx = Math.floor((gx - Math.floor(player.x - VIEW_W / 2)) * TILE_SIZE);
  const sy = Math.floor((gy - Math.floor(player.y - VIEW_H / 2)) * TILE_SIZE);

  ctx.save();
  ctx.globalAlpha = 0.4;
  ctx.fillStyle = "#000000";
  ctx.fillRect(sx, sy, TILE_SIZE, TILE_SIZE);

  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#000000";
  ctx.strokeRect(sx + 1, sy + 1, TILE_SIZE - 2, TILE_SIZE - 2);
  ctx.restore();
}




function drawBaseTileColor(gx, gy, dx, dy, z) {
  const cz = Number.isFinite(z)
    ? z
    : (Number.isFinite(player?.z) ? player.z : 0);

  const key3 = `${gx},${gy},${cz}`;

  const isMine  = ownedBlocks?.has?.(key3) ?? false;
  const isOwned = allOwnedBlocks?.has?.(key3) ?? false;

  const worldVal = world?.[key3];
  const block = blocks?.get?.(key3) ?? null;

  if (isMine) {
    ctx.fillStyle = "#000"; // 自己的地（黑色或自訂顏色）
  } 
  else if (isOwned) {
    ctx.fillStyle = "#5C4033"; // 他人地（棕色）
  } 
  else if (worldVal === 0) {
     ctx.fillStyle = "#000"; // 已挖掘無主
  } 
  else {
    // 其他（例如未挖但可挖）
    const diggable = typeof canDig === "function" ? canDig(gx, gy, cz) : false;
    ctx.fillStyle = diggable ? "#ccc" : "#666";
  }

  ctx.fillRect(dx * TILE_SIZE, dy * TILE_SIZE, TILE_SIZE - 1, TILE_SIZE - 1);
}




function drawHighlightIfMyLand(gx, gy, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);

  // 判斷是否顯示（highlightMyLand 必須開啟 & 同層擁有）
  const isMine = typeof isMyLand === "function"
    ? (isMyLand.length >= 3 ? isMyLand(gx, gy, cz) : isMyLand(gx, gy))
    : false;

  if (!window.highlightMyLand || !isMine) return;

  // 計算畫面座標
  let screenPos = { x: gx * TILE_SIZE, y: gy * TILE_SIZE };
  if (typeof worldToScreen === "function") {
    screenPos = (worldToScreen.length >= 3)
      ? worldToScreen(gx, gy, cz)
      : worldToScreen(gx, gy);
  }

  // 先畫藍色（我的領土）
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = "#0000FF";
  ctx.fillRect(screenPos.x, screenPos.y, TILE_SIZE, TILE_SIZE);
  ctx.restore();

  // ===== 檢查這個格子的 id 是否存在對應裡世界格子 =====
  const key = `${gx},${gy},${cz}`;
  const block = blocks.get(key);
  const blockId = block?.id;

	if (blockId) {
	  let hasInnerWorld = false;

	  // dx, dy 從 -1 到 1，中心格 + 周圍8格
	  for (let dx = -1; dx <= 1; dx++) {
		for (let dy = -1; dy <= 1; dy++) {
		  const key2 = `${dx},${dy},${blockId}`;
		  if (blocks.has(key2)) {
			hasInnerWorld = true;
			break; // 找到就停止
		  }
		}
		if (hasInnerWorld) break; // 外層迴圈也跳出
	  }

	  if (hasInnerWorld) {
		// 畫其他顏色
		ctx.save();
		ctx.globalAlpha = 0.28;
		ctx.fillStyle = "#FFFFFF"; // 紫色表示對應裡世界
		ctx.fillRect(screenPos.x, screenPos.y, TILE_SIZE, TILE_SIZE);
		ctx.restore();
	  }
	}

}




function drawAllNpcs(currentZ) {
  // 處理 cz (currentZ)
  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);
  const now = Date.now(); // 取得當前時間，動畫用

  for (const npc of npcs) {
    const nz = Number.isFinite(npc.z) ? npc.z : 0;
    if (nz !== cz) continue; // 只畫同層
    // 🐎 騎乘中的坐騎改畫在玩家下方，這裡不重複畫
    if (npc.type === 'mount') {
      let cfg = {};
      try { cfg = JSON.parse(npc.message || "{}"); } catch (e) {}
      if (cfg.riding) continue;
    }

    // =========================================================
    // 🚀 [衝刺動畫] 座標計算 (Dash Calculation)
    // =========================================================
    let renderX = npc.x; // 預設畫在實際位置
    let renderY = npc.y;

    if (npc.dashAnim) {
      const anim = npc.dashAnim;
      const elapsed = now - anim.startTime;
      let t = elapsed / anim.duration; // 進度 0.0 ~ 1.0

      if (anim.phase === 'in') {
        // [階段一：衝向怪物]
        if (t >= 1) {
          // 到達目標！切換到回程
          anim.phase = 'out';
          anim.startTime = now; // 重置時間
          t = 1; // 鎖定在終點，準備下一幀切換

          // 💥 撞擊瞬間觸發特效 (只觸發一次)
          if (!anim.hasHit) {
            anim.hasHit = true;
            if (typeof triggerHitEffect === 'function') {
              // 在目標位置播放打擊特效
              triggerHitEffect(anim.targetX, anim.targetY, nz);
            }
          }
        }

        // 線性插值 (Lerp)：起點 -> 目標
        renderX = anim.startX + (anim.targetX - anim.startX) * t;
        renderY = anim.startY + (anim.targetY - anim.startY) * t;

      } else if (anim.phase === 'out') {
        // [階段二：跳回原位]
        if (t >= 1) {
          // 動畫結束，刪除物件，回歸正常位置
          delete npc.dashAnim;
        } else {
          // 線性插值：目標 -> 起點
          renderX = anim.targetX + (anim.startX - anim.targetX) * t;
          renderY = anim.targetY + (anim.startY - anim.targetY) * t;
        }
      }
    }
    // =========================================================


    const screenPos = (typeof worldToScreen === "function")
      ? (worldToScreen.length >= 3 ? worldToScreen(renderX, renderY, cz)
                                   : worldToScreen(renderX, renderY))
      : { x: (renderX - Math.floor(player.x - VIEW_W / 2)) * TILE_SIZE,
          y: (renderY - Math.floor(player.y - VIEW_H / 2)) * TILE_SIZE };

    const { x, y } = screenPos;

    // --- 圖片載入 ---
    const img = npcImages.get(npc.img);
    if (!img || !img.complete) continue;

    const TILE = 48;            
    const SPRITES_X = 3;        
    const SPRITES_Y = 4;        

    const charStartX = (npc.icon_x || 0) * SPRITES_X * TILE;
    const charStartY = (npc.icon_y || 0) * SPRITES_Y * TILE;

    const facingToRow = { down: 0, left: 1, right: 2, up: 3 };
    const rowIndex = facingToRow[npc.facing] ?? 0;

    // =========================================================
    // 🏃‍♂️ [修改] 動作 Frame 計算：寵物自動播放動畫
    // =========================================================
    let frameIndex = npc.frame ?? 0; // 預設使用後端同步的值

    // 如果是寵物，強制使用時間循環動畫 (跟怪物一樣)
    if (npc.type === 'pet') {
        const ANIM_SPEED = 200; // 每格停留毫秒數 (跟怪物的 200ms 一樣)
        const elapsedAnim = now % (ANIM_SPEED * 4);
        const animIndex = Math.floor(elapsedAnim / ANIM_SPEED);
        const cycle = [0, 1, 2, 1]; // 左腳 -> 站立 -> 右腳 -> 站立
        frameIndex = cycle[animIndex % cycle.length];
    }
    // =========================================================

    const sx = charStartX + frameIndex * TILE;
    const sy = charStartY + rowIndex * TILE;

    // --- 在視窗內才畫 (更新為 renderX/Y 以防衝刺時消失) ---
    // 這裡用 renderX 計算，確保寵物衝出去時不會因為本體還在原地而被切掉
    const dx = renderX - Math.floor(player.x - VIEW_W / 2);
    const dy = renderY - Math.floor(player.y - VIEW_H / 2);
    
    // 放寬一點判定 (+2/-2)，避免衝刺到邊緣時圖片突然消失
    if (dx < -2 || dx >= VIEW_W + 2 || dy < -2 || dy >= VIEW_H + 2) continue;

    // --- 繪製 ---
    ctx.drawImage(img, sx, sy, TILE, TILE, x, y, TILE, TILE);

    // 🏷️ 如果是寵物，加上主人名字
    let displayName = npc.name;

    if ((npc.type === 'pet' || npc.type === 'mount') && npc.user_id) {
        const ownerId = Number(npc.user_id);
        const ownerName = getPlayerName(ownerId);

        if (ownerName) {
            displayName = `${ownerName}的${npc.name}`;
        }
    }

    // --- 繪製名字 ---
    ctx.font = "bold 14px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.lineWidth = 2;
    ctx.strokeStyle = "black";
    // 繪製描邊
    ctx.strokeText(displayName, x + TILE / 2, y - 6);
    // 繪製填充 (如果是寵物，使用金黃色)
    if (npc.type === 'pet') {
        ctx.fillStyle = "#FFD700"; // 金黃色
    } else {
        ctx.fillStyle = "white";   // 一般 NPC 白色
    }
    ctx.fillText(displayName, x + TILE / 2, y - 6);
  }
}






function dumpCell(gx, gy, gz = (Number.isFinite(player?.z) ? player.z : 0)) {
  const key3 = `${gx},${gy},${gz}`;

  const built3 = typeof builtTiles?.get === "function" ? builtTiles.get(key3) : undefined;
  const block3 = typeof blocks?.get === "function" ? blocks.get(key3) : undefined;

  // 方便看 tileX/tileY 是否被整數化
  const pickLevels = t => t ? {
    level1: t.level1 ? {
      img: t.level1.img, tileX: t.level1.tileX, tileY: t.level1.tileY,
      typeX: typeof t.level1.tileX, typeY: typeof t.level1.tileY
    } : null,
    level2: t.level2 ? {
      img: t.level2.img, tileX: t.level2.tileX, tileY: t.level2.tileY,
      typeX: typeof t.level2.tileX, typeY: typeof t.level2.tileY
    } : null
  } : null;

  const out = {
    coord: { gx, gy, gz },
    key: key3,
    builtTiles: pickLevels(built3),
    block: block3 ? { ...block3, put_item: block3.put_item || {} } : null
  };

  console.log("[dumpCell]", out);
  return out;
}


function triggerTileAnimations(gx, gy, gz, putItem = {}) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);
  const displayIds = ["3", "6", "7", "21", "57", "58", "59", "69"]; 
  const animRequirements = {};

  // ✅ 優化：不要掃描整個圖鑑！只掃描「這格地上實際有放的道具」
  // putItem 通常只有 0~3 個項目，迴圈數直接從幾百次降到個位數
  for (const [id, countStr] of Object.entries(putItem)) {
    const count = Number(countStr || 0);
    if (count <= 0) continue;

    const info = itemNameMap[id];
    if (!info) continue;

    // 處理數字顯示
    if (displayIds.includes(id)) {
      const screen = (typeof worldToScreen === "function") 
        ? (worldToScreen.length >= 3 ? worldToScreen(gx, gy, cz) : worldToScreen(gx, gy))
        : { 
            x: (gx - Math.floor(player.x - VIEW_W / 2)) * TILE_SIZE, 
            y: (gy - Math.floor(player.y - VIEW_H / 2)) * TILE_SIZE 
          };

      ctx.save();
      ctx.font = "16px sans-serif";
      ctx.fillStyle = "yellow";
      ctx.strokeStyle = "black";
      ctx.lineWidth = 2;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.strokeText(count, screen.x + TILE_SIZE - 2, screen.y + TILE_SIZE - 2);
      ctx.fillText(count, screen.x + TILE_SIZE - 2, screen.y + TILE_SIZE - 2);
      ctx.restore();
    }

    // 處理動畫需求
    const animName = info?.default_effect?.anim;
    if (animName) {
      animRequirements[animName] = true;
    }
  }

  // 執行階段：播放或移除
  for (const [animName, isNeeded] of Object.entries(animRequirements)) {
    const has = hasAnimationFor(gx, gy, animName, cz);
    if (isNeeded && !has) {
      playAnimationByName(animName, gx, gy, cz);
    } else if (!isNeeded && has) {
      removeAnimationsAt(gx, gy, cz, animName);
    }
  }

  // 戰鬥地界效果
  if ((putItem["30"] || 0) > 0) {
    const screen = (typeof worldToScreen === "function")
      ? (worldToScreen.length >= 3 ? worldToScreen(gx, gy, cz) : worldToScreen(gx, gy))
      : {
          x: (gx - Math.floor(player.x - VIEW_W / 2)) * TILE_SIZE,
          y: (gy - Math.floor(player.y - VIEW_H / 2)) * TILE_SIZE
        };

    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "red";
    ctx.fillRect(screen.x, screen.y, TILE_SIZE, TILE_SIZE);
    ctx.restore();
  }

  // 魔力地界效果
  if ((putItem["31"] || 0) > 0) {
    const screen = (typeof worldToScreen === "function")
      ? (worldToScreen.length >= 3 ? worldToScreen(gx, gy, cz) : worldToScreen(gx, gy))
      : {
          x: (gx - Math.floor(player.x - VIEW_W / 2)) * TILE_SIZE,
          y: (gy - Math.floor(player.y - VIEW_H / 2)) * TILE_SIZE
        };

    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "blue";
    ctx.fillRect(screen.x, screen.y, TILE_SIZE, TILE_SIZE);
    ctx.restore();
  }  
}



// ----------------------------
// 判斷 tile 對應的 phase
// ----------------------------
// 取得格子階段（水面或其他）
function getTilepassable(gx, gy, gz) {
  const key = `${gx},${gy},${gz}`;
  const tile = builtTiles.get(key);

  // 收集所有層 passable
  const values = [
    tile?.passable,
    tile?.level1?.passable,
    tile?.level2?.passable
  ].filter(v => v !== undefined && v !== null);

  // 若完全沒有資料 → 預設 1
  if (values.length === 0) return 1;

  // 回傳最高優先權的
  return Math.max(...values);
}





// 玩家半透明繪製
function drawPlayerHalfTransparent(p, dx, dy, isSelf = false, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);
  const pz = Number.isFinite(p.z) ? p.z : 0;
  if (pz !== cz) return; // 只畫同層

  const icon = p.icon || "img/actor/Actor1.png";
  const iconNum = Number.isFinite(p.icon_num) ? p.icon_num : 0;

  const direction = isSelf ? playerFacing : (p.facing || "down");
  const frame = isSelf ? playerFrameIndex : (Number.isFinite(p.frame) ? p.frame : 1);

  // 載入角色圖
  loadPlayerSprite(icon);
  const img = playerSprites[icon];
  if (!img || !img.complete) return;

  const iconPerRow = 4;
  const charW = 3 * PLAYER_FRAME_WIDTH;
  const charH = 4 * PLAYER_FRAME_HEIGHT;

  const row = Math.floor(iconNum / iconPerRow);
  const col = iconNum % iconPerRow;

  const sx = frame * PLAYER_FRAME_WIDTH + col * charW;
  const sy = (PLAYER_DIRECTIONS[direction] || 0) * PLAYER_FRAME_HEIGHT + row * charH;

  const dxPix = dx * TILE_SIZE;
  const dyPix = dy * TILE_SIZE;

  // ✨ 調整比例
  const topRatio = 0.6;   // 上半身佔 60%
  const bottomRatio = 0.4; // 下半身佔 40%
  const topH = PLAYER_FRAME_HEIGHT * topRatio;
  const bottomH = PLAYER_FRAME_HEIGHT * bottomRatio;

  ctx.save();

  // 上半身正常
  ctx.drawImage(
    img,
    sx, sy, PLAYER_FRAME_WIDTH, topH,
    dxPix, dyPix, TILE_SIZE, TILE_SIZE * topRatio
  );

  // 下半身半透明
  ctx.globalAlpha = 0.4;
  ctx.drawImage(
    img,
    sx, sy + topH, PLAYER_FRAME_WIDTH, bottomH,
    dxPix, dyPix + TILE_SIZE * topRatio, TILE_SIZE, TILE_SIZE * bottomRatio
  );

  ctx.restore();
}

// 玩家下半身隱藏（pass == 4）
function drawPlayerBottomHidden(p, dx, dy, isSelf = false, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);
  const pz = Number.isFinite(p.z) ? p.z : 0;
  if (pz !== cz) return;

  const icon = p.icon || "img/actor/Actor1.png";
  const iconNum = Number.isFinite(p.icon_num) ? p.icon_num : 0;

  const direction = isSelf ? playerFacing : (p.facing || "down");
  const frame = isSelf ? playerFrameIndex : (Number.isFinite(p.frame) ? p.frame : 1);

  loadPlayerSprite(icon);
  const img = playerSprites[icon];
  if (!img || !img.complete) return;

  const iconPerRow = 4;
  const charW = 3 * PLAYER_FRAME_WIDTH;
  const charH = 4 * PLAYER_FRAME_HEIGHT;

  const row = Math.floor(iconNum / iconPerRow);
  const col = iconNum % iconPerRow;

  const sx = frame * PLAYER_FRAME_WIDTH + col * charW;
  const sy = (PLAYER_DIRECTIONS[direction] || 0) * PLAYER_FRAME_HEIGHT + row * charH;

  const dxPix = dx * TILE_SIZE;
  const dyPix = dy * TILE_SIZE;

  // 只畫上半身
  const topRatio = 0.6;
  const topH = PLAYER_FRAME_HEIGHT * topRatio;

  ctx.save();
  ctx.drawImage(
    img,
    sx, sy, PLAYER_FRAME_WIDTH, topH,
    dxPix, dyPix,
    TILE_SIZE, TILE_SIZE * topRatio
  );
  ctx.restore();
}


// 主繪製函式
function drawPlayersAndBubbles(currentZ) {
  if (!userId || !player) return;

  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);

  for (let dx = 0; dx < VIEW_W; dx++) {
    for (let dy = 0; dy < VIEW_H; dy++) {
      const gx = Math.floor(player.x + dx - VIEW_W / 2);
      const gy = Math.floor(player.y + dy - VIEW_H / 2);

      // 判斷 tile phase
	  const pass = getTilepassable(gx, gy, cz);
	  const isHalfTransparent = (pass === 3);
	  //const isHalfTransparent=0
	  

      // ------------------------
      // 其他玩家（同層）
      for (const [uid, p] of Object.entries(players)) {
        if (String(uid) === String(userId)) continue;
        const pz = Number.isFinite(p.z) ? p.z : 0;
        if (pz !== cz) continue;

        // 玩家位置匹配
        if (p.x === gx && p.y === gy) {

          // 名稱
          const nameX = dx * TILE_SIZE + TILE_SIZE / 2;
          const nameY = dy * TILE_SIZE - 14 - (p.mount ? 30 : 0);
          ctx.font = "bold 14px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 2;
          ctx.strokeStyle = "black";
          ctx.strokeText(p.name || uid, nameX, nameY);
          ctx.fillStyle = "white";
          ctx.fillText(p.name || uid, nameX, nameY);

          // 血條
          const maxHp = (p.stats?.max_hp && p.stats.max_hp > 0) ? p.stats.max_hp : Math.max(p.hp || 0, 100);
          if (p.hp !== undefined) {
            const barWidth = TILE_SIZE * 0.9;
            const barHeight = 6;
            const barX = dx * TILE_SIZE + (TILE_SIZE - barWidth) / 2;
            const barY = dy * TILE_SIZE - 10 - (p.mount ? 30 : 0);
            const percent = Math.max(0, Math.min(1, p.hp / maxHp));

            ctx.fillStyle = "black";
            ctx.fillRect(barX - 1, barY - 1, barWidth + 2, barHeight + 2);
            ctx.fillStyle = percent < 0.3 ? "darkred" : "red";
            ctx.fillRect(barX, barY, barWidth * percent, barHeight);
          }

          // 扣血動畫
          if (p.damageEvents) {
            const now = Date.now();
            p.damageEvents = p.damageEvents.filter(e => now - e.start < 1000);
            p.damageEvents.forEach(e => {
              const elapsed = now - e.start;
              const progress = elapsed / 1000;
              const alpha = 1 - progress;
              const rise = progress * TILE_SIZE;

              ctx.save();
              ctx.globalAlpha = alpha;
              ctx.font = "bold 16px sans-serif";
              ctx.textAlign = "center";
              ctx.lineWidth = 3;
              ctx.strokeStyle = "white";
              ctx.strokeText(`-${e.damage}`, dx * TILE_SIZE + TILE_SIZE / 2, dy * TILE_SIZE - rise);
              ctx.fillStyle = "red";
              ctx.fillText(`-${e.damage}`, dx * TILE_SIZE + TILE_SIZE / 2, dy * TILE_SIZE - rise);
              ctx.restore();
            });
          }

          // 聊天泡泡
          if (messages[uid] && Date.now() - messages[uid].time < 15000) {
            const msg = messages[uid].message;
            drawBubble.length >= 3 ? drawBubble(msg, dx, dy, cz) : drawBubble(msg, dx, dy);
          }
        }
      }

      // 自己
      if (gx === player.x && gy === player.y) {

        const selfName = window.myName || userId;
        const nameX = dx * TILE_SIZE + TILE_SIZE / 2;
        const nameY = dy * TILE_SIZE - 14 - (player.mount ? 30 : 0);
        ctx.font = "bold 14px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "black";
        ctx.strokeText(selfName, nameX, nameY);
        ctx.fillStyle = "white";
        ctx.fillText(selfName, nameX, nameY);

        if (messages[userId] && Date.now() - messages[userId].time < 15000) {
          const msg = messages[userId].message;
          drawBubble.length >= 3 ? drawBubble(msg, dx, dy, cz) : drawBubble(msg, dx, dy);
        }

        const maxHp = (player.stats?.max_hp && player.stats.max_hp > 0) ? player.stats.max_hp : Math.max(player.hp || 0, 100);
        if (player.hp !== undefined) {
          const barWidth = TILE_SIZE * 0.9;
          const barHeight = 6;
          const barX = dx * TILE_SIZE + (TILE_SIZE - barWidth) / 2;
          const barY = dy * TILE_SIZE - 10 - (player.mount ? 30 : 0);
          const percent = Math.max(0, Math.min(1, player.hp / maxHp));

          ctx.fillStyle = "black";
          ctx.fillRect(barX - 1, barY - 1, barWidth + 2, barHeight + 2);
          ctx.fillStyle = percent < 0.3 ? "darkred" : "red";
          ctx.fillRect(barX, barY, barWidth * percent, barHeight);
        }
      }

      // 怪物
      const key3 = `${gx},${gy},${cz}`;
      const key2 = `${gx},${gy}`;
      const isPassable = (world?.[key3] !== undefined) ? (world[key3] === 0)
                        : (world?.[key2] === 0);

      const monster = Object.values(monsters).find(m => {
        const mz = Number.isFinite(m.z) ? m.z : 0;
        if (mz !== cz) return false;

        const now = Date.now();
        if (m.moveStartTime && m.moveDuration > 0) {
          const t = Math.min(1, (now - m.moveStartTime) / m.moveDuration);
          const animX = m.fromX + (m.toX - m.fromX) * t;
          const animY = m.fromY + (m.toY - m.fromY) * t;
          return Math.floor(animX) === gx && Math.floor(animY) === gy;
        }
        return m.x === gx && m.y === gy;
      });

      if (monster && isPassable) {
        drawMonster.length >= 5 ? drawMonster(monster, dx, dy, gx, gy, cz)
                                : drawMonster(monster, dx, dy, gx, gy);
      }
    }
  }
}

function drawPlayers(currentZ) {
  if (!userId || !player) return;

  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);
  
  for (let dx = 0; dx < VIEW_W; dx++) {
    for (let dy = 0; dy < VIEW_H; dy++) {
      const gx = Math.floor(player.x + dx - VIEW_W / 2);
      const gy = Math.floor(player.y + dy - VIEW_H / 2);

      // 判斷 tile phase
	  const pass = getTilepassable(gx, gy, cz);
	  const isHalfTransparent = (pass === 3);  

      // ------------------------
      // 其他玩家（同層）
      for (const [uid, p] of Object.entries(players)) {
        if (String(uid) === String(userId)) continue;
        const pz = Number.isFinite(p.z) ? p.z : 0;
        if (pz !== cz) continue;

        // 玩家位置匹配
        if (p.x === gx && p.y === gy) {
			if (pass === 4) {
				drawPlayerBottomHidden(p, dx, dy, false, cz);
			}
			else if (pass === 3) {
				drawPlayerHalfTransparent(p, dx, dy, false, cz);
			}
			else {
				drawPlayerSprite.length >= 4 ? drawPlayerSprite(p, dx, dy, false, cz)
											 : drawPlayerSprite(p, dx, dy);
			}
        }
      }

      // 自己
      if (gx === player.x && gy === player.y) {
		if (pass === 4) {
			drawPlayerBottomHidden(player, dx, dy, true, cz);
		}
		else if (pass === 3) {
			drawPlayerHalfTransparent(player, dx, dy, true, cz);
		}
		else {
			drawPlayerSprite.length >= 4 ? drawPlayerSprite(player, dx, dy, true, cz)
										 : drawPlayerSprite(player, dx, dy, true);
		}
      }

    }
  }
}




function drawPlayerSprite(p, dx, dy, isSelf = false, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);
  const pz = Number.isFinite(p.z) ? p.z : 0;
  if (pz !== cz) return; // 只畫同層

  const icon = p.icon || "img/actor/Actor1.png";
  const iconNum = Number.isFinite(p.icon_num) ? p.icon_num : 0;

  const direction = isSelf ? playerFacing : (p.facing || "down");
  const frame = isSelf ? playerFrameIndex : (Number.isFinite(p.frame) ? p.frame : 1);

  loadPlayerSprite(icon);
  const img = playerSprites[icon];
  if (!img || !img.complete || img.naturalWidth === 0) {

    if (img && img.complete && img.naturalWidth === 0) {
       console.warn("⚠️ 發現壞掉的精靈圖路徑，已略過渲染：", icon);
    }
    return;
  }

  const iconPerRow = 4;
  const charW = 3 * PLAYER_FRAME_WIDTH;
  const charH = 4 * PLAYER_FRAME_HEIGHT;

  const row = Math.floor(iconNum / iconPerRow);
  const col = iconNum % iconPerRow;

  const sx = frame * PLAYER_FRAME_WIDTH + col * charW;
  const sy = (PLAYER_DIRECTIONS[direction] || 0) * PLAYER_FRAME_HEIGHT + row * charH;

  // 💥 攻擊前衝（只有自己，func_combat_fx.js 控制）
  let lungeX = 0, lungeY = 0;
  if (isSelf && typeof fxLungeOffset === "function") {
    const lo = fxLungeOffset();
    lungeX = lo.x; lungeY = lo.y;
  }

  // 🐎 騎乘中：先畫馬（同方向、同幀），玩家往上移坐在馬背上
  const mount = isSelf ? player.mount : p.mount;
  let rideOffsetX = 0, rideOffsetY = 0, rideClipH = PLAYER_FRAME_HEIGHT;
  if (mount) {
    loadPlayerSprite(mount.img || "img/actor/horses.png");
    const horseImg = playerSprites[mount.img || "img/actor/horses.png"];
    if (horseImg && horseImg.complete && horseImg.naturalWidth > 0) {
      const horseSx = frame * PLAYER_FRAME_WIDTH + (mount.icon_x || 0) * charW;
      const horseSy = (PLAYER_DIRECTIONS[direction] || 0) * PLAYER_FRAME_HEIGHT + (mount.icon_y || 0) * charH;
      // 馬畫大一點（64px，置中於格子），人物坐在馬背上半部
      const horseSize = 64;
      ctx.drawImage(
        horseImg,
        horseSx, horseSy, PLAYER_FRAME_WIDTH, PLAYER_FRAME_HEIGHT,
        dx * TILE_SIZE + lungeX - (horseSize - TILE_SIZE) / 2,
        dy * TILE_SIZE + lungeY + TILE_SIZE - horseSize,
        horseSize, horseSize
      );
      if (direction === "left")  { rideOffsetX = 8;  rideOffsetY = -32;  rideClipH = 42;}
      else if (direction === "right") { rideOffsetX = -8; rideOffsetY = -32; rideClipH = 42;}
      else if (direction === "up") { rideOffsetY = -30; rideClipH = 42; } // 背面：藏腳但保留身體
      else { rideOffsetY = -30; rideClipH = 32; } // 正面：只畫上半身，不遮馬頭
    }
  }

  ctx.drawImage(
    img,
    sx, sy, PLAYER_FRAME_WIDTH, rideClipH,
    dx * TILE_SIZE + lungeX + rideOffsetX, dy * TILE_SIZE + lungeY + rideOffsetY, TILE_SIZE, rideClipH
  );
}


function drawHealBubbles(currentZ) {
  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);
  const now = Date.now();

  for (const [uid, p] of Object.entries(players)) {
    if (!p.healEvents) continue;

    const pz = Number.isFinite(p.z) ? p.z : 0;
    if (pz !== cz) continue; // 只顯示同層玩家的泡泡

    // 過濾已經結束的動畫 (顯示 1 秒)
    p.healEvents = p.healEvents.filter(e => now - e.start < 1000);

    for (const e of p.healEvents) {
      const ez = Number.isFinite(e.z) ? e.z : pz; // 事件層，預設玩家層
      if (ez !== cz) continue;

      // 計算畫面位置：優先 worldToScreen
      let screen;
      if (typeof worldToScreen === "function") {
        screen = worldToScreen.length >= 3 ? worldToScreen(e.x, e.y, cz)
                                           : worldToScreen(e.x, e.y);
      } else {
        const dx = e.x - Math.floor(player.x - VIEW_W / 2);
        const dy = e.y - Math.floor(player.y - VIEW_H / 2);
        if (dx < 0 || dx >= VIEW_W || dy < 0 || dy >= VIEW_H) continue;
        screen = { x: dx * TILE_SIZE, y: dy * TILE_SIZE };
      }

      const progress = (now - e.start) / 1000; // 0~1
      const alpha = 1 - progress;               // 漸漸透明
      const rise = progress * 20;               // 往上浮動

      const screenX = screen.x + TILE_SIZE / 2;
      const screenY = screen.y - rise - 25;     // 往上，避免壓到名字

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";

      // 黑色描邊
      ctx.strokeStyle = "black";
      ctx.lineWidth = 3;
      ctx.strokeText(`+${e.amount} HP`, screenX, screenY);

      // 亮綠色字
      ctx.fillStyle = "#00FF00";
      ctx.fillText(`+${e.amount} HP`, screenX, screenY);

      ctx.restore();
    }
  }
}

function drawMpBubbles(currentZ) {
  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);
  const now = Date.now();

  for (const [uid, p] of Object.entries(players)) {
    // 🔴 改為判斷 mpEvents
    if (!p.mpEvents) continue;

    const pz = Number.isFinite(p.z) ? p.z : 0;
    if (pz !== cz) continue; // 只顯示同層玩家的泡泡

    // 過濾已經結束的動畫 (顯示 1 秒)
    p.mpEvents = p.mpEvents.filter(e => now - e.start < 1000);

    for (const e of p.mpEvents) {
      const ez = Number.isFinite(e.z) ? e.z : pz; // 事件層，預設玩家層
      if (ez !== cz) continue;

      // 計算畫面位置：優先 worldToScreen
      let screen;
      if (typeof worldToScreen === "function") {
        screen = worldToScreen.length >= 3 ? worldToScreen(e.x, e.y, cz)
                                           : worldToScreen(e.x, e.y);
      } else {
        const dx = e.x - Math.floor(player.x - VIEW_W / 2);
        const dy = e.y - Math.floor(player.y - VIEW_H / 2);
        if (dx < 0 || dx >= VIEW_W || dy < 0 || dy >= VIEW_H) continue;
        screen = { x: dx * TILE_SIZE, y: dy * TILE_SIZE };
      }

      const progress = (now - e.start) / 1000; // 0~1
      const alpha = 1 - progress;              // 漸漸透明
      const rise = progress * 20;              // 往上浮動

      // 💡 稍微往右偏移一點點，避免跟 HP 的字完全重疊
      const screenX = screen.x + TILE_SIZE / 2 ; 
      // 💡 魔力字也可以設定飄得稍微低一點或高一點
      const screenY = screen.y - rise - 45;     

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";
	  
	  ctx.lineJoin = "round";

      // 黑色描邊
      ctx.strokeStyle = "black";
      ctx.lineWidth = 3;
      ctx.strokeText(`+${e.amount} MP`, screenX, screenY); // 🔴 改為 MP

      // 🔵 亮藍色字
      ctx.fillStyle = "#33CCFF"; 
      ctx.fillText(`+${e.amount} MP`, screenX, screenY);   // 🔴 改為 MP

      ctx.restore();
    }
  }
}

function isMyLand(gx, gy, gz) {
  const cz = Number.isFinite(gz) ? gz : (Number.isFinite(player?.z) ? player.z : 0);

  const key3 = `${gx},${gy},${cz}`;
  const key2 = `${gx},${gy}`;

  // 優先使用 ownedBlocks
  if (typeof ownedBlocks !== "undefined" && ownedBlocks) {
    if (typeof ownedBlocks.has === "function") {
      return ownedBlocks.has(key3) || ownedBlocks.has(key2);
    }
    if (Array.isArray(ownedBlocks)) {
      return ownedBlocks.includes(key3) || ownedBlocks.includes(key2);
    }
  }

  // 後備：看 blocks 裡記的 user_id
  const block = blocks?.get ? (blocks.get(key3) || blocks.get(key2)) : null;
  if (block && block.user_id != null) {
    return String(block.user_id) === String(window.userId);
  }

  return false;
}

// 全域變數，用來上鎖(優化前端)
let isMapDrawing = false;

// 將原本直接呼叫 drawMap() 的地方，改用這個函式包裝
function scheduleDrawMap(currentZ) {
  if (!isMapDrawing) {
    isMapDrawing = true;
    requestAnimationFrame(() => {
      drawMap(currentZ);
      isMapDrawing = false; // 畫完後解鎖
    });
  }
}



// ===== 小世界出口標示 =====
// 入口座標來自大世界傳送門地塊的 portal 目標（與伺服器 exit_small_world
// 檢查的座標相同）；找不到時退回預設入口 (0,0)。
let exitMarkerCache = { z: null, x: 0, y: 0, hasGate: false, at: 0 };
function getSmallWorldExit(cz) {
  const now = Date.now();
  if (exitMarkerCache.z === cz && now - exitMarkerCache.at < 5000) {
    return exitMarkerCache;
  }
  let ex = 0, ey = 0, hasGate = false;
  for (const [key, b] of blocks.entries()) {
    if (!b) continue;
    // 入口座標：大世界傳送門地塊的 portal 目標
    if (b.id === cz && b.portal) {
      const portal = typeof b.portal === "string" ? JSON.parse(b.portal) : b.portal;
      if (portal && Number.isFinite(portal.x) && Number.isFinite(portal.y)) {
        ex = portal.x; ey = portal.y;
      }
    }
    // 小世界裡有沒有放次元之門（道具 35）：有放就不顯示出口標示，
    // 免得每個小世界都掛一個牌子太亂；沒放才需要標示指引離開
    if (!hasGate && Number(key.split(",")[2]) === cz && b.put_item) {
      const put = typeof b.put_item === "string"
        ? JSON.parse(b.put_item || "{}") : b.put_item;
      if (put && (put["35"] || 0) > 0) hasGate = true;
    }
  }
  exitMarkerCache = { z: cz, x: ex, y: ey, hasGate, at: now };
  return exitMarkerCache;
}

function drawSmallWorldExitMarker(cz) {
  if (!(cz > 0)) return;
  const exit = getSmallWorldExit(cz);
  if (exit.hasGate) return; // 小世界裡已放次元之門，不顯示出口標示
  const pt = worldToScreen(exit.x, exit.y);
  const cx = pt.x + TILE_SIZE / 2;
  const cy = pt.y + TILE_SIZE / 2;
  const t = performance.now() / 1000;
  const onExit = Math.floor(player.x) === exit.x && Math.floor(player.y) === exit.y;

  ctx.save();

  // 出口不在畫面內：在邊緣畫箭頭指方向，附「出口」字樣
  if (pt.x < -TILE_SIZE || pt.y < -TILE_SIZE ||
      pt.x >= canvas.width || pt.y >= canvas.height) {
    const ex = Math.max(34, Math.min(canvas.width - 34, cx));
    const ey = Math.max(34, Math.min(canvas.height - 34, cy));
    const ang = Math.atan2(cy - ey, cx - ex);
    const bob = Math.sin(t * 4) * 3;
    ctx.translate(ex + Math.cos(ang) * bob, ey + Math.sin(ang) * bob);
    ctx.fillStyle = "rgba(20,30,60,0.85)";
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#6ee7ff"; ctx.lineWidth = 2; ctx.stroke();
    ctx.rotate(ang);
    ctx.fillStyle = "#6ee7ff";
    ctx.beginPath();
    ctx.moveTo(14, 0); ctx.lineTo(-4, -9); ctx.lineTo(-4, 9);
    ctx.closePath(); ctx.fill();
    ctx.rotate(-ang);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("出口", 0, 0);
    ctx.restore();
    return;
  }

  // 光柱
  const beamGrad = ctx.createLinearGradient(0, cy - 110, 0, cy + 10);
  beamGrad.addColorStop(0, "rgba(110,231,255,0)");
  beamGrad.addColorStop(1, onExit ? "rgba(110,231,255,0.55)" : "rgba(110,231,255,0.35)");
  ctx.fillStyle = beamGrad;
  ctx.fillRect(cx - 16, cy - 110, 32, 120);

  // 地面光圈（呼吸脈動）
  const pulse = 1 + Math.sin(t * 3.2) * 0.12;
  for (const [r, alpha, w] of [[30, 0.25, 7], [22, 0.9, 3]]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy + 14, r * pulse, r * 0.42 * pulse, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(110,231,255,${alpha})`;
    ctx.lineWidth = w;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(cx, cy + 14, 18 * pulse, 8 * pulse, 0, 0, Math.PI * 2);
  ctx.fillStyle = onExit ? "rgba(180,245,255,0.75)" : "rgba(110,231,255,0.45)";
  ctx.fill();

  // 旋轉光點
  ctx.fillStyle = "#d9f7ff";
  for (let i = 0; i < 6; i++) {
    const a = t * 2.4 + i * (Math.PI / 3);
    const sx = cx + Math.cos(a) * 24;
    const sy = cy - 6 - ((t * 26 + i * 15) % 64);
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(a));
    ctx.beginPath(); ctx.arc(sx, sy, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 浮動牌子
  const label = onExit ? "站在出口，按「離開小世界」" : "出口・回大世界";
  ctx.font = "bold 15px sans-serif";
  const tw = ctx.measureText(label).width;
  const bw = tw + 22, bh = 28;
  const bx = Math.max(4, Math.min(canvas.width - bw - 4, cx - bw / 2));
  const by = Math.max(4, cy - 128 + Math.sin(t * 2.6) * 4);
  ctx.fillStyle = onExit ? "rgba(8,90,120,0.95)" : "rgba(20,30,60,0.88)";
  ctx.strokeStyle = "#6ee7ff"; ctx.lineWidth = 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 14); else ctx.rect(bx, by, bw, bh);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, bx + bw / 2, by + bh / 2 + 1);

  // 牌子下方小箭頭
  ctx.fillStyle = "#6ee7ff";
  ctx.beginPath();
  ctx.moveTo(cx - 7, by + bh + 2);
  ctx.lineTo(cx + 7, by + bh + 2);
  ctx.lineTo(cx, by + bh + 12);
  ctx.closePath(); ctx.fill();

  ctx.restore();
}

let lastDrawMapTime = 0;
function drawMap(currentZ) {
  if (typeof userId === "undefined" || !userId) return;

  const nowMs = performance.now();
  const frameDelta = lastDrawMapTime ? Math.min(nowMs - lastDrawMapTime, 100) : 33;
  lastDrawMapTime = nowMs;

  const cz = Number.isFinite(currentZ) ? currentZ : (Number.isFinite(player?.z) ? player.z : 0);

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // --- 優化 1：將不變的算式提至迴圈外，節省每幀上千次的加減乘除 ---
  const startX = Math.floor(player.x - VIEW_W / 2);
  const startY = Math.floor(player.y - VIEW_H / 2);

  // --- 優化 2：建立上層繪圖暫存佇列，將兩次雙重迴圈合併為一次 ---
  const aboveLayerQueue = [];

  for (let dx = 0; dx < VIEW_W; dx++) {
    for (let dy = 0; dy < VIEW_H; dy++) {
      const gx = startX + dx;
      const gy = startY + dy;
      
      // 這個高成本的字串拼接現在每個方格只會執行一次
      const key3 = `${gx},${gy},${cz}`;

      const isMine  = ownedBlocks.has(key3);
      const isOwned = allOwnedBlocks.has(key3);

      drawBaseTileColor(gx, gy, dx, dy, cz);
      drawBuiltTile(gx, gy, dx, dy, key3, cz, "below");

      const block = blocks.get(key3) || {};
      const putItem = block.put_item || {};
      triggerTileAnimations(gx, gy, cz, putItem);

      drawHighlightIfMyLand(gx, gy, cz, isMine, isOwned);

      // 收集需要畫在「上層」的資料
      aboveLayerQueue.push({ gx, gy, dx, dy, key3 });
    }
  }

  drawSpriteAnimations(frameDelta, cz, "below");
  drawAllNpcs(cz);
  drawPlayers(cz);
  drawHitAnimations(cz);

  // --- 優化 3：一次性繪製上層建築，不需要再算一次 gx, gy, key3 ---
  for (let i = 0; i < aboveLayerQueue.length; i++) {
    const item = aboveLayerQueue[i];
    drawBuiltTile(item.gx, item.gy, item.dx, item.dy, item.key3, cz, "above");
  }

  drawSpriteAnimations(frameDelta, cz, "above");
  drawPlacementHoverOverlay(cz);
  drawHealBubbles(cz);
  drawMpBubbles(cz);
  drawPlayersAndBubbles(cz);

  // 💥 打擊感：粒子、掉落飛行、稀有光柱、受傷紅閃
  if (typeof drawCombatFx === "function") drawCombatFx(cz);

  // 小世界出口標示（光圈＋光柱＋牌子，畫面外有邊緣箭頭）
  drawSmallWorldExitMarker(cz);

  if (isPlacementMode() && placementHover) {
    const { gx, gy } = placementHover;
    const pt = worldToScreen(gx, gy);
    // 優化：不需要重新宣告 const ctx = canvas.getContext("2d")，直接用全域的即可
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle =
      currentMode === MODE.BUY      ? "rgba(0,200,0,0.9)"  :
      currentMode === MODE.SELL     ? "rgba(220,0,0,0.9)" :
      currentMode === MODE.BUILD_L2 ? "rgba(120,0,255,0.9)":
      currentMode === MODE.BUILD_L1 ? "rgba(0,120,255,0.9)" :
      currentMode === MODE.RECLAIM  ? "rgba(255,140,0,0.95)" :
                                      "rgba(0,180,160,0.95)";
    ctx.strokeRect(pt.x, pt.y, TILE_SIZE, TILE_SIZE);
    ctx.restore();
  }

  // ---------- 顯示小世界名稱 ----------
  if (cz > 0) {
    // --- 優化 4：移除極度耗能的 Array.from，改用原生的 for...of ---
    let ownerBlock = null;
    for (const b of blocks.values()) {
      if (b && b.id === cz && b.user_id) {
        ownerBlock = b;
        break; 
      }
    }

    if (ownerBlock && ownerBlock.user_id != 213) {
      const ownerName = getPlayerName(ownerBlock.user_id) || "未知玩家";
      const text = `${ownerName}的小世界`;

      ctx.save();
      ctx.font = "20px Arial";
      ctx.textAlign = "left";      // ⬅ 左對齊
      ctx.textBaseline = "top";    // ⬅ 頂端對齊

      const metrics = ctx.measureText(text);
      const padding = 6;
      const textWidth = metrics.width;
      const textHeight = 24;

      // 左上角位置
      smallWorldLabelRect = {
        x: 0,
        y: 0,
        width: textWidth + padding * 2,
        height: textHeight + padding * 2
      };

      // 畫半透明黑底
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(
        smallWorldLabelRect.x,
        smallWorldLabelRect.y,
        smallWorldLabelRect.width,
        smallWorldLabelRect.height
      );

      // 畫白字
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, padding, padding);

      ctx.restore();
    } else {
      smallWorldLabelRect = null;
    }
  }

  const now = performance.now();
  frameCount++;
  if (now - lastFpsTime >= 1000) {
    currentFps = frameCount;
    frameCount = 0;
    lastFpsTime = now;
  }

  // 把 FPS 畫在畫面左上角

//  ctx.save();
//  ctx.fillStyle = currentFps >= 50 ? "lime" : "red";
//  ctx.font = "bold 20px Arial";
//  ctx.fillText(`FPS: ${currentFps}`, 810, 30);
//  ctx.restore();

  
}