/* ============================================================
   admin_text.js — index_admin.php 專用文字模式
   原則：不改任何遊戲邏輯（移動／打怪／買賣／建造／NPC 全走原本的
   game.js、func_*.js 與後端），只在最後載入時覆寫「繪圖」函式，
   把圖片換成一般格子＋文字。原 index.php 不載入本檔，不受影響。
   ============================================================ */
(function () {
  "use strict";
  window.ADMIN_TEXT_MODE = true;

  var FONT = '"PMingLiU","MingLiU","DFKai-SB",serif';
  var hoverCell = null;      // {gx, gy, gz}
  var hitMarks = [];         // {gx, gy, gz, time, label}

  /* ---------- 小工具 ---------- */
  function has(name) { return typeof window[name] !== "undefined"; }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function tileCode(img) {
    if (!img) return "";
    var base = String(img).split("/").pop() || "";
    return base.replace(/\.[a-z0-9]+$/i, "");
  }
  function passableLabel(p) {
    switch (Number(p)) {
      case 0: return "不可通行";
      case 1: return "可通行";
      case 2: return "上層遮蓋";
      case 3: return "水面";
      case 4: return "下半身隱藏";
      default: return "通行值 " + p;
    }
  }
  function itemName(id) {
    try {
      var info = (typeof itemNameMap !== "undefined") ? itemNameMap[id] : null;
      return (info && info.name) ? info.name : ("道具 " + id);
    } catch (e) { return "道具 " + id; }
  }
  function ownerName(id) {
    if (id == null || id === "") return null;
    try {
      if (typeof playerNames !== "undefined" && playerNames) {
        return playerNames.get(Number(id)) || playerNames.get(String(id)) || null;
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function putItemsOf(block) {
    var put = (block && block.put_item) || {};
    if (typeof put === "string") {
      try { put = JSON.parse(put) || {}; } catch (e) { put = {}; }
    }
    return Object.keys(put)
      .filter(function (id) { return Number(put[id]) > 0; })
      .map(function (id) { return { id: id, count: Number(put[id]), name: itemName(id) }; });
  }
  function npcGlyph(npc) {
    if (!npc) return "人";
    if (npc.type === "shop") return "商";
    if (npc.type === "forge") return "鍛";
    if (npc.type === "enhance") return "強";
    if (npc.type === "pet") return "寵";
    if (npc.type === "mount") return "馬";
    return (npc.name ? String(npc.name).charAt(0) : "人");
  }
  function npcTypeLabel(npc) {
    if (!npc) return "";
    if (npc.type === "shop") return "商人";
    if (npc.type === "forge") return "鍛造師";
    if (npc.type === "enhance") return "強化師";
    if (npc.type === "pet") return "寵物";
    if (npc.type === "mount") return "坐騎";
    return npc.type || "NPC";
  }

  /* ---------- 通行判定（底色只看這個，讓路一眼可見） ----------
     與 game.js canMoveTo 的地形部分一致：未開墾（world !== 0）、
     任一層地形 passable 為 0、或有擋路道具（id 46）即不可通行。
     NPC／玩家／怪物是暫時佔據，以文字顯示，不影響底色。 */
  function passableInfo(gx, gy, gz) {
    var key = gx + "," + gy + "," + gz;
    var worldVal;
    try { worldVal = (typeof world !== "undefined") ? world[key] : undefined; } catch (e) {}
    if (worldVal !== 0) return { passable: false, reason: "未開墾" };
    try {
      var tile = (typeof builtTiles !== "undefined" && builtTiles.get) ? builtTiles.get(key) : null;
      var levels = [tile && tile.level1, tile && tile.level2];
      for (var i = 0; i < levels.length; i++) {
        var info = levels[i];
        if (info && info.passable != null && Number(info.passable) === 0) {
          return { passable: false, reason: "地形不可通行" };
        }
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof hasBlockingItemAt === "function" && hasBlockingItemAt(key)) {
        return { passable: false, reason: "擋路道具" };
      }
    } catch (e) { /* ignore */ }
    return { passable: true, reason: "可通行" };
  }

  /* ---------- 格子資訊（滑鼠移過時顯示） ---------- */
  function cellInfoLines(gx, gy, gz) {
    var key = gx + "," + gy + "," + gz;
    var lines = [];
    lines.push("座標 (" + gx + ", " + gy + ", " + gz + ")");

    var block = null, ownerId = null, isMine = false, isOwned = false;
    try {
      block = (typeof blocks !== "undefined" && blocks.get) ? blocks.get(key) : null;
      if (typeof allOwnedBlocks !== "undefined" && allOwnedBlocks.has(key)) {
        isOwned = true;
        ownerId = (allOwnedBlocks.get(key) || {}).owner;
      }
      if (typeof ownedBlocks !== "undefined" && ownedBlocks.has(key)) isMine = true;
    } catch (e) { /* ignore */ }
    if (ownerId == null && block && block.user_id != null) {
      ownerId = block.user_id; isOwned = true;
    }

    var worldVal;
    try { worldVal = (typeof world !== "undefined") ? world[key] : undefined; } catch (e) {}
    if (isMine) lines.push("所有人：我");
    else if (isOwned) lines.push("所有人：" + (ownerName(ownerId) || ("玩家 " + ownerId)));
    else if (worldVal === 0) lines.push("所有人：無（已開墾）");
    else lines.push("所有人：無（未開墾）");

    var pass = passableInfo(gx, gy, gz);
    lines.push("通行：" + (pass.passable ? "可通行" : "不可通行（" + pass.reason + "）"));

    // 地形 tile
    var tile = null;
    try { tile = (typeof builtTiles !== "undefined" && builtTiles.get) ? builtTiles.get(key) : null; } catch (e) {}
    var tileLines = [];
    ["level1", "level2"].forEach(function (lv, i) {
      var info = tile && tile[lv];
      if (info && info.img) {
        tileLines.push("第" + (i + 1) + "層 " + tileCode(info.img) +
          " (" + (info.tileX != null ? info.tileX : 0) + "," + (info.tileY != null ? info.tileY : 0) + ")" +
          "／" + passableLabel(info.passable != null ? info.passable : 1));
      }
    });
    lines.push("地形：" + (tileLines.length ? tileLines.join("；") : "無"));

    // 放置道具
    var items = putItemsOf(block);
    lines.push("放置道具：" + (items.length
      ? items.map(function (it) { return it.name + " ×" + it.count; }).join("、")
      : "無"));
    if (block && block.portal) lines.push("備註：傳送門");
    if (gz > 0 && typeof getSmallWorldExit === "function") {
      var ex2 = getSmallWorldExit(gz);
      if (!ex2.hasGate && ex2.x === gx && ex2.y === gy) lines.push("備註：小世界出口（站在此格按離開小世界）");
    }
    if (block && (block.spawn || block.spawn_monster_id)) lines.push("備註：生怪點");

    // 格子上的角色
    try {
      if (typeof player !== "undefined" && player && player.x === gx && player.y === gy &&
          (Number(player.z) || 0) === gz) {
        lines.push("角色：我" + (player.hp != null ? "（HP " + player.hp + "）" : ""));
      }
      if (typeof players !== "undefined" && players) {
        Object.keys(players).forEach(function (uid) {
          var p = players[uid];
          if (!p || String(uid) === String(window.userId)) return;
          if (p.x === gx && p.y === gy && (Number(p.z) || 0) === gz) {
            lines.push("玩家：" + (p.name || ownerName(uid) || ("玩家 " + uid)) +
              (p.hp != null ? "（HP " + p.hp + "）" : ""));
          }
        });
      }
      if (typeof npcs !== "undefined" && Array.isArray(npcs)) {
        npcs.forEach(function (n) {
          if (n && n.x === gx && n.y === gy && (Number(n.z) || 0) === gz) {
            var who = n.name || "NPC";
            if (n.type === "pet" && n.user_id) {
              var on = ownerName(n.user_id);
              if (on) who = on + "的" + who;
            }
            lines.push(npcTypeLabel(n) + "：" + who);
          }
        });
      }
      if (typeof monsters !== "undefined" && monsters) {
        Object.keys(monsters).forEach(function (id) {
          var m = monsters[id];
          if (m && m.x === gx && m.y === gy && (Number(m.z) || 0) === gz) {
            lines.push("怪物：" + (m.name || ("怪物 " + id)) +
              (m.hp != null ? "（HP " + m.hp + (m.maxHp ? "/" + m.maxHp : "") + "）" : ""));
          }
        });
      }
    } catch (e) { /* ignore */ }

    return lines;
  }

  /* ---------- Canvas 文字繪圖 ---------- */
  function cellText(text, dx, dy, opt) {
    opt = opt || {};
    var x = dx * TILE_SIZE + (opt.x != null ? opt.x : TILE_SIZE / 2);
    var y = dy * TILE_SIZE + (opt.y != null ? opt.y : TILE_SIZE / 2);
    ctx.save();
    ctx.font = (opt.bold ? "bold " : "") + (opt.size || 16) + "px " + FONT;
    ctx.textAlign = opt.align || "center";
    ctx.textBaseline = opt.baseline || "middle";
    ctx.fillStyle = opt.color || "#333";
    if (opt.alpha != null) ctx.globalAlpha = opt.alpha;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // 底格：只以顏色區分通行——白格可通行、灰格不可通行，讓路一眼可見。
  // 不寫所有人名字（滑鼠移過才顯示）。
  window.drawBaseTileColor = function (gx, gy, dx, dy, z) {
    var cz = Number.isFinite(z) ? z : (Number(player && player.z) || 0);
    var pass = passableInfo(gx, gy, cz);
    ctx.fillStyle = pass.passable ? "#ffffff" : "#d9d9d9";
    ctx.fillRect(dx * TILE_SIZE, dy * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    ctx.strokeStyle = "#c4c4c4";
    ctx.lineWidth = 1;
    ctx.strokeRect(dx * TILE_SIZE + 0.5, dy * TILE_SIZE + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
  };

  // 建造地形：不畫圖，格子下方以小字標圖號與座標（例：A01 3,5）
  window.drawBuiltTile = function (gx, gy, dx, dy, key3, cz, phase) {
    if (phase === "above") return; // 只畫一次
    var tile = null;
    try { tile = builtTiles.get(key3); } catch (e) { return; }
    if (!tile) return;
    var labels = [];
    ["level1", "level2"].forEach(function (lv) {
      var info = tile[lv];
      if (info && info.img) {
        labels.push(tileCode(info.img) + " " +
          (info.tileX != null ? info.tileX : 0) + "," + (info.tileY != null ? info.tileY : 0));
      }
    });
    labels.forEach(function (label, i) {
      cellText(label, dx, dy, {
        size: 10, color: "#8a8a8a", align: "left", baseline: "alphabetic",
        x: 3, y: TILE_SIZE - 3 - i * 11
      });
    });
  };

  window.drawHighlightIfMyLand = function (gx, gy, gz) {
    if (!window.highlightMyLand) return;
    var cz = Number.isFinite(gz) ? gz : (Number(player && player.z) || 0);
    var key = gx + "," + gy + "," + cz;
    var mine = false;
    try { mine = ownedBlocks.has(key); } catch (e) { return; }
    if (!mine) return;
    var pt = worldToScreen(gx, gy);
    ctx.save();
    ctx.strokeStyle = "#2f5496";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(pt.x + 2, pt.y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
    ctx.restore();
  };

  // 地上道具：右上角小字標記（戰鬥區=戰、魔力區=魔、其餘取道具名首字）
  window.triggerTileAnimations = function (gx, gy, gz, putItem) {
    var items = putItemsOf({ put_item: putItem || {} });
    if (!items.length) return;
    var pt = worldToScreen(gx, gy);
    var dx = pt.x / TILE_SIZE, dy = pt.y / TILE_SIZE;
    var marks = items.map(function (it) {
      if (it.id === "30") return "戰";
      if (it.id === "31") return "魔";
      return it.name.charAt(0) + (it.count > 1 ? it.count : "");
    });
    cellText(marks.join(" "), dx, dy, {
      size: 11, color: "#7a5b00", align: "right", baseline: "alphabetic",
      x: TILE_SIZE - 3, y: 13
    });
  };

  // 圖形動畫全部停用，改以「擊」字短暫標記；投射物仍須觸發命中結算
  window.drawSpriteAnimations = function () {};
  window.playAnimationByName = function (name, gx, gy, gz) {
    hitMarks.push({ gx: gx, gy: gy, gz: Number(gz) || 0, time: Date.now(), label: "擊" });
  };
  window.playHitEffect = window.playAnimationByName;
  window.triggerHitEffect = function (gx, gy, gz) {
    hitMarks.push({ gx: gx, gy: gy, gz: Number(gz) || 0, time: Date.now(), label: "擊" });
  };
  window.drawHitAnimations = function () {};
  window.playProjectileAnimation = function (name, x1, y1, x2, y2, gz, speed, onHit) {
    // 原本靠動畫飛到才結算魔法傷害；文字模式以短暫延遲代替，結算照常
    setTimeout(function () { if (typeof onHit === "function") onHit(x2, y2, gz); }, 250);
  };
  window.drawBubble = function () {}; // 聊天泡泡不畫在地圖上（備註欄仍看得到）

  window.drawAllNpcs = function (currentZ) {
    var cz = Number.isFinite(currentZ) ? currentZ : (Number(player && player.z) || 0);
    var now = Date.now();
    if (typeof npcs === "undefined" || !Array.isArray(npcs)) return;
    npcs.forEach(function (npc) {
      if (!npc || (Number(npc.z) || 0) !== cz) return;
      var renderX = npc.x, renderY = npc.y;
      if (npc.dashAnim) {
        var anim = npc.dashAnim;
        var t = Math.min(1, (now - anim.startTime) / anim.duration);
        if (anim.phase === "in") {
          if (t >= 1) {
            anim.phase = "out"; anim.startTime = now; t = 1;
            if (!anim.hasHit) {
              anim.hasHit = true;
              hitMarks.push({ gx: anim.targetX, gy: anim.targetY, gz: cz, time: now, label: "擊" });
            }
          }
          renderX = anim.startX + (anim.targetX - anim.startX) * t;
          renderY = anim.startY + (anim.targetY - anim.startY) * t;
        } else {
          if (t >= 1) delete npc.dashAnim;
          else {
            renderX = anim.targetX + (anim.startX - anim.targetX) * t;
            renderY = anim.targetY + (anim.startY - anim.targetY) * t;
          }
        }
      }
      var pt = worldToScreen(renderX, renderY);
      var dx = pt.x / TILE_SIZE, dy = pt.y / TILE_SIZE;
      if (dx < -1 || dx > VIEW_W || dy < -1 || dy > VIEW_H) return;
      cellText(npcGlyph(npc), dx, dy, { size: 20, bold: true, color: "#444" });
      cellText(npcTypeLabel(npc), dx, dy, {
        size: 10, color: "#999", baseline: "alphabetic", y: TILE_SIZE - 14
      });
    });
  };

  window.drawPlayers = function (currentZ) {
    var cz = Number.isFinite(currentZ) ? currentZ : (Number(player && player.z) || 0);
    if (typeof players !== "undefined" && players) {
      Object.keys(players).forEach(function (uid) {
        var p = players[uid];
        if (!p || String(uid) === String(window.userId)) return;
        if ((Number(p.z) || 0) !== cz) return;
        var pt = worldToScreen(p.x, p.y);
        var dx = pt.x / TILE_SIZE, dy = pt.y / TILE_SIZE;
        if (dx < 0 || dx >= VIEW_W || dy < 0 || dy >= VIEW_H) return;
        cellText("人", dx, dy, { size: 20, color: "#555" });
      });
    }
    if (typeof player !== "undefined" && player && (Number(player.z) || 0) === cz) {
      var pt2 = worldToScreen(player.x, player.y);
      var dx2 = pt2.x / TILE_SIZE, dy2 = pt2.y / TILE_SIZE;
      ctx.save();
      ctx.strokeStyle = "#222";
      ctx.lineWidth = 2;
      ctx.strokeRect(pt2.x + 3, pt2.y + 3, TILE_SIZE - 6, TILE_SIZE - 6);
      ctx.restore();
      cellText("我", dx2, dy2, { size: 22, bold: true, color: "#111" });
      var arrow = { up: "↑", down: "↓", left: "←", right: "→" }[
        (typeof playerFacing !== "undefined" && playerFacing) || "down"] || "↓";
      cellText(arrow, dx2, dy2, {
        size: 12, color: "#666", align: "right", baseline: "alphabetic",
        x: TILE_SIZE - 5, y: TILE_SIZE - 5
      });
    }
  };

  function drawMonstersAdmin(cz) {
    if (typeof monsters === "undefined" || !monsters) return;
    var now = Date.now();
    Object.keys(monsters).forEach(function (id) {
      var m = monsters[id];
      if (!m || (Number(m.z) || 0) !== cz) return;
      var rx = m.x, ry = m.y;
      if (m.moveStartTime && m.moveDuration > 0) {
        var t = Math.min(1, (now - m.moveStartTime) / m.moveDuration);
        rx = m.fromX + (m.toX - m.fromX) * t;
        ry = m.fromY + (m.toY - m.fromY) * t;
        if (t >= 1) {
          m.x = m.toX; m.y = m.toY;
          delete m.fromX; delete m.fromY; delete m.toX; delete m.toY;
          delete m.moveStartTime; delete m.moveDuration;
        }
      }
      var pt = worldToScreen(rx, ry);
      var dx = pt.x / TILE_SIZE, dy = pt.y / TILE_SIZE;
      if (dx < -1 || dx > VIEW_W || dy < -1 || dy > VIEW_H) return;
      var alpha = 1;
      if (m.hp <= 0 && !m.isDead) { m.isDead = true; m.deathTime = now; }
      if (m.isDead && m.deathTime) alpha = Math.max(0, 1 - (now - m.deathTime) / 1000);
      cellText("怪", dx, dy, { size: 20, bold: true, color: "#8b0000", alpha: alpha });
      if (m.hp > 0) {
        cellText(m.hp + (m.maxHp ? "/" + m.maxHp : ""), dx, dy, {
          size: 10, color: "#8b0000", baseline: "alphabetic", y: TILE_SIZE - 14, alpha: alpha
        });
      }
      if (m.damageEvents) {
        m.damageEvents = m.damageEvents.filter(function (e) { return now - e.start < 1000; });
        m.damageEvents.forEach(function (e) {
          var progress = (now - e.start) / 1000;
          cellText("-" + e.damage, dx, dy, {
            size: 14, bold: true, color: "#b00000",
            y: 6 - progress * 14, alpha: 1 - progress
          });
        });
      }
    });
  }
  window.drawMonster = function () {}; // 由 drawMonstersAdmin 統一處理

  function drawFloatingNumbers(cz) {
    var now = Date.now();
    if (typeof players === "undefined" || !players) return;
    Object.keys(players).forEach(function (uid) {
      var p = players[uid];
      if (!p || (Number(p.z) || 0) !== cz) return;
      var pt = worldToScreen(p.x, p.y);
      var dx = pt.x / TILE_SIZE, dy = pt.y / TILE_SIZE;
      [["damageEvents", "-", "#b00000", 6], ["healEvents", "+", "#2e7d32", -8], ["mpEvents", "+", "#2f5496", -22]]
        .forEach(function (cfg) {
          var list = p[cfg[0]];
          if (!list) return;
          p[cfg[0]] = list.filter(function (e) { return now - e.start < 1000; });
          p[cfg[0]].forEach(function (e) {
            var progress = (now - e.start) / 1000;
            var amount = e.damage != null ? e.damage : e.amount;
            cellText(cfg[1] + amount, dx, dy, {
              size: 13, bold: true, color: cfg[2],
              y: cfg[3] - progress * 12, alpha: 1 - progress
            });
          });
        });
    });
  }
  window.drawPlayersAndBubbles = function () {};
  window.drawHealBubbles = function () {};
  window.drawMpBubbles = function () {};

  window.drawPlacementHoverOverlay = function (currentZ) {
    try {
      if (typeof placementMode === "undefined" || !placementMode || !placementHover) return;
      var pt = worldToScreen(placementHover.gx, placementHover.gy);
      ctx.save();
      ctx.strokeStyle = "#222";
      ctx.lineWidth = 2;
      ctx.strokeRect(pt.x + 1, pt.y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      ctx.restore();
    } catch (e) { /* ignore */ }
  };

  // 主繪圖：與原 drawMap 相同順序，但無 FPS、無小世界所有人名字
  window.drawMap = function (currentZ) {
    if (typeof userId === "undefined" || !userId) return;
    if (typeof player === "undefined" || !player) return;
    var cz = Number.isFinite(currentZ) ? currentZ : (Number(player.z) || 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var startX = Math.floor(player.x - VIEW_W / 2);
    var startY = Math.floor(player.y - VIEW_H / 2);
    for (var dx = 0; dx < VIEW_W; dx++) {
      for (var dy = 0; dy < VIEW_H; dy++) {
        var gx = startX + dx, gy = startY + dy;
        var key = gx + "," + gy + "," + cz;
        window.drawBaseTileColor(gx, gy, dx, dy, cz);
        window.drawBuiltTile(gx, gy, dx, dy, key, cz, "below");
        var block = null;
        try { block = blocks.get(key); } catch (e) { /* ignore */ }
        if (block && block.put_item) window.triggerTileAnimations(gx, gy, cz, block.put_item);
        window.drawHighlightIfMyLand(gx, gy, cz);
      }
    }

    window.drawAllNpcs(cz);
    drawMonstersAdmin(cz);
    window.drawPlayers(cz);

    // 小世界出口標示（文字版：「出」字加框，滑鼠移過看明細）
    if (cz > 0 && typeof getSmallWorldExit === "function") {
      var exitPos = getSmallWorldExit(cz);
      if (!exitPos.hasGate) {
      var ept = worldToScreen(exitPos.x, exitPos.y);
      if (ept.x >= 0 && ept.y >= 0 && ept.x < canvas.width && ept.y < canvas.height) {
        ctx.save();
        ctx.strokeStyle = "#2f5496";
        ctx.lineWidth = 2;
        ctx.strokeRect(ept.x + 3, ept.y + 3, TILE_SIZE - 6, TILE_SIZE - 6);
        ctx.restore();
        cellText("出", ept.x / TILE_SIZE, ept.y / TILE_SIZE, {
          size: 20, bold: true, color: "#2f5496"
        });
      }
      }
    }
    drawFloatingNumbers(cz);

    // 命中標記
    var now = Date.now();
    hitMarks = hitMarks.filter(function (h) { return now - h.time < 350 && h.gz === cz; });
    hitMarks.forEach(function (h) {
      var pt = worldToScreen(h.gx, h.gy);
      cellText(h.label, pt.x / TILE_SIZE, pt.y / TILE_SIZE, {
        size: 18, bold: true, color: "#b00000", alpha: 1 - (now - h.time) / 350
      });
    });

    window.drawPlacementHoverOverlay(cz);

    // 放置／買賣等模式的目標框（沿用原邏輯的顏色區分，但改細線）
    try {
      if (typeof isPlacementMode === "function" && isPlacementMode() && placementHover) {
        var pt2 = worldToScreen(placementHover.gx, placementHover.gy);
        ctx.save();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#2f5496";
        ctx.strokeRect(pt2.x + 1, pt2.y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        ctx.restore();
      }
    } catch (e) { /* ignore */ }

    // 滑鼠所在格外框
    if (hoverCell && hoverCell.gz === cz) {
      var pt3 = worldToScreen(hoverCell.gx, hoverCell.gy);
      if (pt3.x >= 0 && pt3.y >= 0 && pt3.x < canvas.width && pt3.y < canvas.height) {
        ctx.save();
        ctx.strokeStyle = "#888";
        ctx.lineWidth = 1;
        ctx.strokeRect(pt3.x + 1.5, pt3.y + 1.5, TILE_SIZE - 3, TILE_SIZE - 3);
        ctx.restore();
      }
    }

    // 左上角小字座標，像文件頁眉註記
    ctx.save();
    ctx.font = "12px " + FONT;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#888";
    ctx.fillText("座標 (" + player.x + ", " + player.y + ", " + cz + ")", 6, 4);
    ctx.restore();
  };

  /* ---------- 滑鼠移過：顯示所有人／道具／地形 ---------- */
  function setupHoverTip() {
    var tip = document.getElementById("adminCellTip");
    var cv = document.getElementById("gameCanvas");
    if (!tip || !cv) return;
    cv.addEventListener("mousemove", function (e) {
      if (typeof player === "undefined" || !player || typeof screenToWorld !== "function") return;
      var rect = cv.getBoundingClientRect();
      var pos = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      var gz = Math.trunc(Number(player.z) || 0);
      var changed = !hoverCell || hoverCell.gx !== pos.gx || hoverCell.gy !== pos.gy || hoverCell.gz !== gz;
      hoverCell = { gx: pos.gx, gy: pos.gy, gz: gz };
      tip.textContent = cellInfoLines(pos.gx, pos.gy, gz).join("\n");
      tip.style.display = "block";
      var x = e.clientX + 16, y = e.clientY + 16;
      if (x + 330 > window.innerWidth) x = e.clientX - 330;
      if (y + 190 > window.innerHeight) y = e.clientY - 190;
      tip.style.left = Math.max(4, x) + "px";
      tip.style.top = Math.max(4, y) + "px";
      if (changed && typeof scheduleDrawMap === "function") scheduleDrawMap();
    });
    cv.addEventListener("contextmenu", function () { tip.style.display = "none"; });
    cv.addEventListener("mouseleave", function () {
      tip.style.display = "none";
      hoverCell = null;
      if (typeof scheduleDrawMap === "function") scheduleDrawMap();
    });
  }

  /* ---------- 圖示改文字 ---------- */
  window.renderItemIcon = function () {
    return '<span class="admin-item-icon">項</span>';
  };

  // NPC 圖示選擇：編號按鈕（圖1～圖8），回傳值與原版相同
  window.showSimpleNpcSelector = function (onSelect, imgSrc) {
    imgSrc = imgSrc || "img/actor/People1.png";
    var overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(240,240,240,.8);" +
      "display:flex;justify-content:center;align-items:center;z-index:10008";
    var box = document.createElement("div");
    box.style.cssText = "background:#fff;border:1px solid #888;padding:18px 22px";
    box.innerHTML = "<div style='margin-bottom:10px'>選擇圖示編號</div>";
    var grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(4,64px);gap:8px";
    for (var y = 0; y < 2; y++) {
      for (var x = 0; x < 4; x++) {
        (function (x, y) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = "圖" + (y * 4 + x + 1);
          btn.title = "x:" + x + ", y:" + y;
          btn.style.padding = "14px 0";
          btn.onclick = function () {
            onSelect(imgSrc, x, y);
            overlay.remove();
          };
          grid.appendChild(btn);
        })(x, y);
      }
    }
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "關閉";
    close.style.cssText = "display:block;width:100%;margin-top:12px";
    close.onclick = function () { overlay.remove(); };
    box.appendChild(grid);
    box.appendChild(close);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  };

  // 地形筆刷選擇：空白格線＋座標小字，不顯示圖塊圖片；選取邏輯與原版相同
  window.openTileSelectorForBrush = function (tilesetList, level, autoOnly) {
    level = level || 1;
    var tileCanvas = document.getElementById("tileCanvas");
    var tctx = tileCanvas.getContext("2d");
    var tileSelector = document.getElementById("tileSelector");
    var tileTabs = document.getElementById("tileTabs");
    var isLevel1 = level === 1;
    var lastSrc = isLevel1 ? lastTileSelection.level1 : lastTileSelection.level2;
    var currentImgSrc = ((tilesetList.filter(function (t) { return t.src === lastSrc; })[0] || tilesetList[0]) || {}).src || "";
    var hoverX = 0, hoverY = 0, hoverStep = 0.5;
    var autotileSrc = null, hoverKind = -1;
    var cols = 8, rows = 13; // 原 tileCanvas 384x624；圖片較大時依實際尺寸擴充

    function render() {
      if (autotileSrc && window.Autotile) {
        var count = Autotile.kindCount(autotileSrc);
        var acols = 4, cellW = 120, cellH = 36;
        tileCanvas.width = acols * cellW;
        tileCanvas.height = Math.ceil(count / acols) * cellH;
        tctx.fillStyle = "#fff";
        tctx.fillRect(0, 0, tileCanvas.width, tileCanvas.height);
        tctx.font = "14px " + FONT;
        tctx.textAlign = "center"; tctx.textBaseline = "middle";
        for (var k = 0; k < count; k++) {
          var x = (k % acols) * cellW, y = Math.floor(k / acols) * cellH;
          tctx.strokeStyle = k === hoverKind ? "#2f5496" : "#d2d2d2";
          tctx.lineWidth = k === hoverKind ? 2 : 1;
          tctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
          tctx.fillStyle = "#222";
          tctx.fillText(Autotile.kindDef(autotileSrc, k).name, x + cellW / 2, y + cellH / 2);
        }
        return;
      }
      tileCanvas.width = cols * TILE_SIZE;
      tileCanvas.height = rows * TILE_SIZE;
      tctx.fillStyle = "#fff";
      tctx.fillRect(0, 0, tileCanvas.width, tileCanvas.height);
      tctx.font = "11px " + FONT;
      tctx.textAlign = "center";
      tctx.textBaseline = "middle";
      for (var cx = 0; cx < cols; cx++) {
        for (var cy = 0; cy < rows; cy++) {
          tctx.strokeStyle = "#d2d2d2";
          tctx.strokeRect(cx * TILE_SIZE + 0.5, cy * TILE_SIZE + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
          tctx.fillStyle = "#999";
          tctx.fillText(cx + "," + cy, cx * TILE_SIZE + TILE_SIZE / 2, cy * TILE_SIZE + TILE_SIZE / 2);
        }
      }
      tctx.strokeStyle = "#2f5496";
      tctx.lineWidth = 2;
      tctx.strokeRect(hoverX * TILE_SIZE + 1, hoverY * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      tctx.fillStyle = "#2f5496";
      tctx.textAlign = "left";
      tctx.fillText(hoverX + ", " + hoverY + " (" + hoverStep + ")",
        hoverX * TILE_SIZE + 4, hoverY * TILE_SIZE + 10);
    }
    function measure() {
      var img = new Image();
      img.onload = function () {
        cols = Math.max(8, Math.ceil(img.naturalWidth / TILE_SIZE));
        rows = Math.ceil(img.naturalHeight / TILE_SIZE) + 1; // 最下面一排空白=刪除地形
        render();
      };
      img.onerror = render;
      img.src = currentImgSrc; // 只量尺寸，不顯示圖片
    }

    tileTabs.innerHTML = "";
    var label = document.createElement("span");
    label.textContent = autoOnly ? "測試型地形：" : (isLevel1 ? "第一層地形 " : "第二層地形 ") + "圖號：";
    tileTabs.appendChild(label);
    tilesetList.forEach(function (tileset) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = tileset.name + "（" + tileCode(tileset.src) + "）";
      btn.onclick = function () {
        autotileSrc = null;
        currentImgSrc = tileset.src;
        if (isLevel1) lastTileSelection.level1 = currentImgSrc;
        else lastTileSelection.level2 = currentImgSrc;
        measure();
      };
      tileTabs.appendChild(btn);
    });

    if (autoOnly && window.Autotile) {
      Autotile.sheetsForZ(Math.trunc((window.player && player.z) || 0)).forEach(function (sheet) {
        var abtn = document.createElement("button");
        abtn.type = "button";
        abtn.textContent = "自動・" + sheet.name;
        abtn.onclick = function () {
          autotileSrc = sheet.src;
          currentImgSrc = sheet.src;
          render();
        };
        tileTabs.appendChild(abtn);
      });
    }

    if (autoOnly && window.Autotile) {
      var sheet0 = Autotile.sheetsForZ(Math.trunc((window.player && player.z) || 0))[0];
      autotileSrc = sheet0.src;
      currentImgSrc = sheet0.src;
    }
    tileSelector.style.display = "block";
    measure();

    tileCanvas.onmousemove = function (e) {
      var rect = tileCanvas.getBoundingClientRect();
      if (autotileSrc && window.Autotile) {
        var cx = Math.floor((e.clientX - rect.left) / 120);
        var cy = Math.floor((e.clientY - rect.top) / 36);
        var k = cy * 4 + cx;
        hoverKind = (cx >= 0 && cx < 4 && k < Autotile.kindCount(autotileSrc)) ? k : -1;
        render();
        return;
      }
      hoverStep = e.altKey ? 1 : 0.5;
      hoverX = Math.floor(((e.clientX - rect.left) / TILE_SIZE) / hoverStep) * hoverStep;
      hoverY = Math.floor(((e.clientY - rect.top) / TILE_SIZE) / hoverStep) * hoverStep;
      render();
    };
    tileCanvas.onclick = function () {
      if (autotileSrc && window.Autotile) {
        if (hoverKind < 0) return;
        window.buildBrush = { level: level, img: autotileSrc, tileX: hoverKind, tileY: -1 };
        if (typeof appendMessage === "function") {
          appendMessage("已選自動地形：" + Autotile.kindDef(autotileSrc, hoverKind).name);
        }
        return;
      }
      window.buildBrush = { level: level, img: currentImgSrc, tileX: hoverX, tileY: hoverY };
      if (typeof appendMessage === "function") {
        appendMessage("已選" + (isLevel1 ? "一階" : "二階") + "筆刷：" +
          tileCode(currentImgSrc) + " " + hoverX + "," + hoverY);
      }
    };
  };

  /* ---------- 全站文字清理：emoji 換成文字（聊天內容不動） ---------- */
  var REPLACEMENTS = [
    ["💎", "水晶 "], ["💰", "金錢 "], ["❤️", "HP "], ["❤", "HP "],
    ["🌀", "MP "], ["🪓", "木鎬 "], ["👥", "線上 "], ["👫", "好友"],
    ["🧍", ""], ["📦", ""], ["✨", ""], ["📊", ""], ["📜", ""], ["🏆", ""],
    ["📢", ""], ["🔍", ""], ["🚪", ""], ["🟩", ""], ["🟥", ""], ["🟦", ""],
    ["🟪", ""], ["🟧", ""], ["🗺️", ""], ["🗺", ""], ["🏗️", ""], ["🏗", ""],
    ["⚠️", "注意："], ["⚠", "注意："], ["🧭", "座標 "], ["🎒", ""], ["🔮", ""],
    ["✅", "完成："], ["❌", "錯誤："], ["⚔️", ""], ["⚔", ""], ["📛", ""],
    ["🛒", ""], ["📥", ""], ["✏️", ""], ["✏", ""], ["🛠️", ""], ["🛠", ""],
    ["➕", "新增"], ["⬆️", ""], ["⬆", ""], ["💾", ""], ["🗑️", ""], ["🗑", ""],
    ["📌", ""], ["🙈", "備註開關"], ["👁️", "備註開關"], ["👁", "備註開關"],
    ["🏠", ""], ["🌏", ""], ["🎒", ""], ["🔠", ""], ["⚙️", ""], ["⚙", ""],
    ["🧪", ""], ["📚", ""], ["📈", ""], ["🗡️", ""], ["🗡", ""], ["🩸", ""],
    ["⚡", ""], ["🌍", ""], ["🖌️", ""], ["🖌", ""], ["🎁", ""], ["🐛", ""]
  ];
  function cleanText(s) {
    if (typeof s !== "string") return s;
    var out = s;
    REPLACEMENTS.forEach(function (pair) { out = out.split(pair[0]).join(pair[1]); });
    try {
      out = out.replace(/\p{Extended_Pictographic}/gu, "");
    } catch (e) { /* 舊瀏覽器略過 */ }
    out = out.replace(/[\uFE0F\u200D]/g, "");
    return out;
  }
  window.__adminCleanText = cleanText;

  function cleanNode(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      var parent = node.parentElement;
      if (parent && (parent.closest("#chatMessages") || parent.closest("#typingQuestion") ||
                     parent.closest("script") || parent.closest("style"))) return;
      var cleaned = cleanText(node.nodeValue);
      if (cleaned !== node.nodeValue) node.nodeValue = cleaned;
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.id === "chatMessages" || node.id === "typingQuestion") return;
    // 頭像選擇格：補編號文字（原本靠背景圖辨認）
    if (node.id === "avatarSelectorModal") labelAvatarCells(node);
    Array.prototype.forEach.call(node.childNodes, cleanNode);
  }
  function labelAvatarCells(modal) {
    var grids = modal.querySelectorAll("div");
    grids.forEach(function (grid) {
      var cells = Array.prototype.filter.call(grid.children, function (el) {
        return el.tagName === "DIV" && el.style && el.style.width === "48px";
      });
      cells.forEach(function (cell, i) {
        if (!cell.textContent.trim()) {
          cell.textContent = "圖" + (i + 1);
          cell.style.textAlign = "center";
          cell.style.lineHeight = "48px";
          cell.style.fontSize = "13px";
          cell.style.color = "#555";
        }
      });
    });
  }

  function setupTextCleaning() {
    cleanNode(document.body);
    var observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        if (m.type === "characterData") cleanNode(m.target);
        m.addedNodes.forEach(cleanNode);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    var origAlert = window.alert;
    window.alert = function (msg) { origAlert.call(window, cleanText(String(msg))); };
    var origConfirm = window.confirm;
    window.confirm = function (msg) { return origConfirm.call(window, cleanText(String(msg))); };
    if (typeof window.showPopupMessage === "function") {
      var origPopup = window.showPopupMessage;
      window.showPopupMessage = function (msg, options) {
        return origPopup(cleanText(String(msg)), options);
      };
    }
    // 世界地圖是圖形頁面，文字模式下攔截，避免在辦公室誤開
    var mapBtn = document.getElementById("openworldmap");
    if (mapBtn) {
      var clone = mapBtn.cloneNode(true);
      clone.textContent = "世界地圖（文字模式停用）";
      clone.onclick = function () {
        if (typeof appendMessage === "function") {
          appendMessage("文字模式不開啟圖形世界地圖；目前座標看表格左上角，格子資訊把滑鼠移過去即可。");
        }
      };
      mapBtn.replaceWith(clone);
    }
  }

  // 道具說明框（func_item.js 建立的深色 tooltip）改為文件式白底
  try {
    if (typeof itemTooltip !== "undefined" && itemTooltip) {
      itemTooltip.style.background = "#ffffe1";
      itemTooltip.style.color = "#222";
      itemTooltip.style.border = "1px solid #888";
      itemTooltip.style.borderRadius = "0";
      itemTooltip.style.zIndex = "30001";
    }
  } catch (e) { /* ignore */ }

  setupHoverTip();
  setupTextCleaning();
  if (typeof scheduleDrawMap === "function") scheduleDrawMap();
})();
