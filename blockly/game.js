//---------------------------------
// 全域變數
//---------------------------------
const LEVELS_PER_PAGE = 15; 
let currentLevelPage = 0;   

let current = window.initialLevel || 0;
let currentMissionId = window.currentMissionId || 0; // 0 代表主線
let player = { x:0, y:0, dir: 0, path:[], walkFrame: 1, isMoving: false };
let workspace;
const yMin = -5;
const yMax = 5;
const xMin = -7;
const xMax = 7;

// 讀取資料庫傳來的角色圖與編號 (0~7)
const ACTOR_IMG_PATH = window.playerIcon || "img/Actor1.png";
const ACTOR_ICON_NUM = Number.isInteger(Number(window.playerIconNum))
  ? Math.max(0, Math.min(7, Number(window.playerIconNum)))
  : 0;
const SPRITE_SIZE = 44; // 角色顯示大小（px），可依格子大小微調
const TILE_SIZE = 48;   // 單一格子寬高（px）

// 預設為 8 人圖 (12x8)，載入後會依長寬比自動切換成單人圖 (3x4)
let sheetCols = 12;
let sheetRows = 8;

const actorPreload = new Image();
actorPreload.onload = () => {
  const ratio = actorPreload.naturalWidth / actorPreload.naturalHeight;
  if (ratio < 1.2) {
    // 單人行走圖 (3 欄 x 4 列，如 196x196 或 144x192)
    sheetCols = 3;
    sheetRows = 4;
  } else {
    // 8 人行走圖 (12 欄 x 8 列，如 576x384)
    sheetCols = 12;
    sheetRows = 8;
  }
  if (document.getElementById("player")) {
    draw();
  }
};
actorPreload.src = ACTOR_IMG_PATH;

// 遊戲方向 (0:上, 1:右, 2:下, 3:左) 對應到行走圖的列數 (0:下, 1:左, 2:右, 3:上)
const DIR_TO_ROW = {
  0: 3, // 上
  1: 2, // 右
  2: 0, // 下
  3: 1  // 左
};

// 走路影格順序：左腳(0) -> 站立(1) -> 右腳(2) -> 站立(1)
const WALK_CYCLE = [0, 1, 2, 1];

// 水晶精靈圖設定（!Crystal.png 為 12 欄 x 8 列，單格比例 1:2）
const CRYSTAL_IMG_PATH = "img/!Crystal.png";
const CRYSTAL_W = 24; // 水晶寬度（px），想放大可改成 28 或 32
const CRYSTAL_H = 48; // 水晶高度（px），維持寬度的 2 倍才不會變形
const CRYSTAL_CYCLE = [0, 1, 2, 1]; // 閃爍旋轉順序：1 -> 2 -> 3 -> 2
let crystalStep = 0;

// 啟動水晶動畫（每 220 毫秒換一格）
setInterval(() => {
  crystalStep = (crystalStep + 1) % CRYSTAL_CYCLE.length;
  const frameOffset = CRYSTAL_CYCLE[crystalStep];

  document.querySelectorAll(".crystal-sprite").forEach(el => {
    const baseCol = el.dataset.color === "blue" ? 9 : 0; // 紅水晶 0~2，藍水晶 9~11
    const col = baseCol + frameOffset;
    el.style.backgroundPosition = `-${col * CRYSTAL_W}px 0px`;
  });
}, 220);

//---------------------------------
// 1) 定義積木
//---------------------------------
function disableRunBtn(){
  const btn = document.getElementById("runBtn");
  btn.disabled = true;
  btn.style.opacity = "0.5";
  btn.style.pointerEvents = "none";
}

function enableRunBtn(){
  const btn = document.getElementById("runBtn");
  btn.disabled = false;
  btn.style.opacity = "1";
  btn.style.pointerEvents = "auto";
}

//---------------------------------
// 2) 注入 Blockly，建立 workspace
//---------------------------------
workspace = Blockly.inject('blocklyDiv', {
  toolbox: '<xml></xml>', 
  scrollbars: true,
  trashcan: true  
});

workspace.addChangeListener(() => {
    updateBlockCount();
});

function updateBlockCount() {
  if (!workspace) return;
  if (!currentLevelData) return;

  const L = currentLevelData;
  const maxBlocks = L.maxBlocks;

  if (L.toolbox) {
    workspace.updateToolbox(L.toolbox);
  } else {
    workspace.updateToolbox(`
      <xml>
        <block type="controls_repeat_ext">
          <value name="TIMES">
            <shadow type="math_number">
              <field name="NUM">3</field>
            </shadow>
          </value>
        </block>
        <block type="repeat_while"></block>
        <block type="repeat_until"></block>
        <block type="check_path"></block>
        <block type="controls_if"></block>
        <block type="logic_compare"></block>
        <block type="is_at_goal"></block>
        <block type="is_path_ahead"></block>
        <block type="move_forward"></block>
        <block type="turn_left"></block>
        <block type="turn_right"></block>
        <block type="collect_red"></block>
        <block type="collect_blue"></block>
        <block type="move_right"></block>
        <block type="move_left"></block>
        <block type="move_up"></block>
        <block type="move_down"></block>
        <block type="math_number"></block>
      </xml>
    `);
  }

  const count = workspace.getAllBlocks(false).length;
  const countElement = document.getElementById("blockCountValue");
  if (countElement) {
    countElement.innerText = count;
    if (maxBlocks !== undefined && count > maxBlocks) {
      countElement.style.color = "red";
      countElement.style.fontWeight = "bold";
    } else {
      countElement.style.color = "inherit";
      countElement.style.fontWeight = "bold";
    }
  }
}

function generateLevelButtons() {
    const isStrict = false; 

    const selector = document.getElementById('levelSelector');
    if (!selector || !window.levels_block) return;

    selector.innerHTML = '';

    const totalLevels = window.levels_block.length;
    const totalPages = Math.ceil(totalLevels / LEVELS_PER_PAGE);

    if (currentLevelPage < 0) currentLevelPage = 0;
    if (totalPages > 0 && currentLevelPage >= totalPages) currentLevelPage = totalPages - 1;

    let startIndex = currentLevelPage * LEVELS_PER_PAGE;
    let endIndex = Math.min(startIndex + LEVELS_PER_PAGE, totalLevels);

    const prevBtn = document.createElement('button');
    prevBtn.className = 'levelButton navButton';
    prevBtn.innerText = '<';
    if (currentLevelPage > 0) {
        prevBtn.onclick = () => {
            currentLevelPage--;
            generateLevelButtons();
        };
    } else {
        prevBtn.disabled = true;
    }
    selector.appendChild(prevBtn);

    for (let i = startIndex; i < endIndex; i++) {
        const level = window.levels_block[i]; 
        const button = document.createElement('button');
        const levelId = level.id;
        const displayNum = i + 1;

        button.className = 'levelButton';
        button.innerText = displayNum;
        button.dataset.levelIndex = i;
        button.dataset.levelId = levelId;

        let status = level.status ?? 0;
        button.classList.add(`status-${status}`);

        const isUnlocked = !isStrict || status > 0 || String(levelId) === String(window.initialLevel);

        if (isUnlocked) {
            button.onclick = () => {
                loadLevel(levelId); 
                setTimeout(generateLevelButtons, 50);
            };
            button.style.opacity = '1';
            button.style.cursor = 'pointer';
        } else {
            button.onclick = null;
            button.disabled = true; 
            button.style.opacity = '0.4';
            button.style.cursor = 'not-allowed';
        }

        if (String(levelId) === String(window.initialLevel)) {
            button.classList.add('current-progress'); 
            button.style.boxShadow = "0 0 10px #FFD700";
        }

        if (String(levelId) === String(current)) {
            button.style.border = "2px solid #333";
            button.style.transform = "scale(1.15)";
            button.style.zIndex = "10";
        }

        selector.appendChild(button);
    }

    const nextBtn = document.createElement('button');
    nextBtn.className = 'levelButton navButton';
    nextBtn.innerText = '>';
    if (currentLevelPage < totalPages - 1) {
        nextBtn.onclick = () => {
            currentLevelPage++;
            generateLevelButtons();
        };
    } else {
        nextBtn.disabled = true;
    }
    selector.appendChild(nextBtn);
}

async function collectItem(color) {
  const map = document.getElementById("map");
  const rowDiv = map.children[player.y - yMin];
  const tile = rowDiv?.children[player.x - xMin];
  if (!tile) return;

  if (!tile.classList.contains("item")) {
    document.getElementById("status").innerText = "❌ 這裡沒有可採集的物品！";
    await new Promise(r => setTimeout(r, 500));
    return;
  }

  const crystalSpan = tile.querySelector("span");
  const countSpan = crystalSpan?.querySelector("span");
  let remaining = countSpan ? parseInt(countSpan.innerText, 10) : 1;

  if (remaining <= 0) {
    document.getElementById("status").innerText = "❌ 這裡已經沒有水晶了！";
    tile.classList.remove("item");
    crystalSpan?.remove();
    await new Promise(r => setTimeout(r, 500));
    return;
  }

  const tileColor = tile.dataset.type;
  if (tileColor !== color) {
    document.getElementById("status").innerText = `❌ 這不是${color === "red" ? "紅" : "藍"}水晶！`;
    await new Promise(r => setTimeout(r, 500));
    return;
  }

  player.collected[color] = (player.collected[color] || 0) + 1;
  remaining--;

  if (remaining <= 0) {
    tile.classList.remove("item");
    crystalSpan?.remove();
  } else {
    if (countSpan) countSpan.innerText = remaining;
  }

  await new Promise(r => setTimeout(r, 500));
  updateCollectionStatus();
}

function updateCollectionStatus() {
  const red = player.collected.red || 0;
  const blue = player.collected.blue || 0;

  const items = currentLevelData.collect_items || [];

  const redGoal = items
    .filter(i => i.type === "red")
    .reduce((sum, i) => sum + (i.count || 0), 0);

  const blueGoal = items
    .filter(i => i.type === "blue")
    .reduce((sum, i) => sum + (i.count || 0), 0);

  let statusParts = [];

  if (redGoal > 0) {
    statusParts.push(`🔴紅水晶 ${red}/${redGoal}`);
  }
  
  if (blueGoal > 0) {
    statusParts.push(`🔵藍水晶 ${blue}/${blueGoal}`);
  }

  if (statusParts.length > 0) {
    document.getElementById("status").innerText = statusParts.join(" ");
  } else {
    document.getElementById("status").innerText = "";
  }
}

//---------------------------------
// 3) draw 函式，更新玩家畫面（自動相容單人圖與 8 人圖）
//---------------------------------
function draw() {
  let p = document.getElementById("player");
  const map = document.getElementById("map");
  const baseRow = Math.round(player.y);
  const baseCol = Math.round(player.x);
  const rowDiv = map.children[baseRow - yMin];
  const tile = rowDiv?.children[baseCol - xMin];

  if (!p) {
    p = document.createElement("div");
    p.id = "player";
    p.style.position = "absolute";
    p.style.width = `${SPRITE_SIZE}px`;
    p.style.height = `${SPRITE_SIZE}px`;
    p.style.backgroundImage = `url('${ACTOR_IMG_PATH}')`;
    p.style.backgroundRepeat = "no-repeat";
    p.style.imageRendering = "pixelated";
    p.style.zIndex = "10";
    p.style.pointerEvents = "none";
    p.style.setProperty("transition", "none", "important");
    tile?.appendChild(p);
  }

  if (tile && p.parentNode !== tile) {
    tile.appendChild(p);
  }

  // 依偵測到的欄列數動態設定背景尺寸
  p.style.backgroundSize = `${SPRITE_SIZE * sheetCols}px ${SPRITE_SIZE * sheetRows}px`;

  // 計算小數點偏移量，讓移動過程平滑
  const offsetX = (player.x - baseCol) * TILE_SIZE;
  const offsetY = -(player.y - baseRow) * TILE_SIZE;

  // 單人圖偏移為 0；8 人圖才計算 0~7 號角色的起始偏移量
  const isSingleChar = (sheetCols === 3);
  const charColOffset = isSingleChar ? 0 : (ACTOR_ICON_NUM % 4) * 3;
  const charRowOffset = isSingleChar ? 0 : Math.floor(ACTOR_ICON_NUM / 4) * 4;

  // 加上方向與走路動作
  const row = charRowOffset + (DIR_TO_ROW[player.dir] ?? 0);
  const col = charColOffset + (player.isMoving ? player.walkFrame : 1);

  p.style.backgroundPosition = `-${col * SPRITE_SIZE}px -${row * SPRITE_SIZE}px`;
  p.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
}

//---------------------------------
// 4) 關卡載入 function
//---------------------------------
function addWhenRunBlock() {
  if (workspace.getAllBlocks().some(b => b.type === 'when_run')) return;
  const block = workspace.newBlock('when_run');
  block.initSvg();
  block.render();
  block.moveBy(20, 20); 
}

let currentLevelData = null; 

async function loadLevel(i, reloadBlocks = true) { 
  try {
    const missionParam = window.currentMissionId || 0;
    
    const res = await fetch(`load_levels.php?id=${i}&mission=${missionParam}`);
    const L = await res.json();

    if (L.error) {
      alert(L.error);
      return;
    }

    current = i;
    currentLevelData = L;

    if (window.levels_block) {
        const idx = window.levels_block.findIndex(l => String(l.id) === String(i));
        if (idx !== -1) {
            const targetPage = Math.floor(idx / LEVELS_PER_PAGE);
            if (currentLevelPage !== targetPage) {
                currentLevelPage = targetPage;
            }
        }
    }
    
    generateLevelButtons();

    const levelId = L.id ?? i;
    const usedBlocks = L.used_blocks_json ?? '';

    document.getElementById("levelTitle").innerText = `${L.title}`;

	if (L.description && L.description.trim() !== "") {
        document.getElementById("goalText").innerText = "任務: " + L.description;
    } else {
        document.getElementById("goalText").innerText = "";
    }

    document.getElementById("status").innerText = "";

    const map = document.getElementById("map");
    map.innerHTML = "";
    
    for (let y = yMin; y <= yMax; y++) {
      const rowDiv = document.createElement("div");
      rowDiv.className = "row";
      rowDiv.style.display = "flex";

      for (let x = xMin; x <= xMax; x++) {
        const tile = document.createElement("div");
        tile.className = "tile";
        tile.dataset.x = x;
        tile.dataset.y = y;

        if (L.safe?.some(s => s.x === x && s.y === y)) tile.classList.add("safe");
        if (L.target && x === L.target.x && y === L.target.y) tile.classList.add("target");

        rowDiv.appendChild(tile);
      }
      map.appendChild(rowDiv);
    }
    
    if (L.collect_items?.length) {
      L.collect_items.forEach(item => {
        const tile = map.children[item.y - yMin]?.children[item.x - xMin];
        if (tile) {
          tile.classList.add("item");
          tile.dataset.type = item.type;

          const baseCol = item.type === "blue" ? 9 : 0;

          const crystalSpan = document.createElement("span");
          crystalSpan.className = "crystal-sprite";
          crystalSpan.dataset.color = item.type;
          crystalSpan.style.position = "absolute";
          crystalSpan.style.left = "50%";
          crystalSpan.style.top = "50%";
          crystalSpan.style.transform = "translate(-50%, -50%)";
          crystalSpan.style.width = `${CRYSTAL_W}px`;
          crystalSpan.style.height = `${CRYSTAL_H}px`;
          crystalSpan.style.backgroundImage = `url('${CRYSTAL_IMG_PATH}')`;
          crystalSpan.style.backgroundRepeat = "no-repeat";
          crystalSpan.style.backgroundSize = `${CRYSTAL_W * 12}px ${CRYSTAL_H * 8}px`;
          crystalSpan.style.backgroundPosition = `-${baseCol * CRYSTAL_W}px 0px`;
          crystalSpan.style.imageRendering = "pixelated";
          crystalSpan.style.pointerEvents = "none";
          crystalSpan.style.setProperty("transition", "none", "important");

          if (item.count && item.count > 1) {
            const countSpan = document.createElement("span");
            countSpan.innerText = item.count;
            countSpan.style.position = "absolute";
            countSpan.style.right = "-6px";
            countSpan.style.bottom = "0px";
            countSpan.style.fontSize = "12px";
            countSpan.style.fontWeight = "bold";
            countSpan.style.color = "#000";
            countSpan.style.textShadow = "0 0 2px #FFF";
            crystalSpan.appendChild(countSpan);
          }

          tile.innerHTML = "";
          tile.appendChild(crystalSpan);
        }
      });
    }

    const maxBlocksElement = document.getElementById("maxBlocksValue");
    if (maxBlocksElement) {
        if (!L.maxBlocks || L.maxBlocks <= 0) {
            maxBlocksElement.innerText = "∞";
        } else {
            maxBlocksElement.innerText = L.maxBlocks;
        }
    }

    player.collected = { red: 0, blue: 0 };
    updateCollectionStatus();

    player.x = L.start?.x ?? 0;
    player.y = L.start?.y ?? 0;
    player.path = [{ x: player.x, y: player.y }];
    player.dir = L.start_dir ?? 1;
    player.walkFrame = 1;
    player.isMoving = false;

    if (reloadBlocks) { 
        if (window.isGuest) {
            const guestData = JSON.parse(localStorage.getItem('blockly_guest_progress') || '{}');
            const levelIdStr = String(L.id ?? i);
            if (guestData[levelIdStr] && guestData[levelIdStr].xml) {
                 const localXML = guestData[levelIdStr].xml;
                 if (workspace) {
                     try {
                        workspace.clear(); 
                        const xmlDom = Blockly.utils.xml.textToDom(localXML);
                        Blockly.Xml.domToWorkspace(xmlDom, workspace);
                     } catch (e) { console.error(e); }
                 }
            } else {
                 workspace?.clear();
            }
        } 
        else if (usedBlocks && workspace) {
          try {
            workspace.clear(); 
            const xmlDom = Blockly.utils.xml.textToDom(usedBlocks);
            Blockly.Xml.domToWorkspace(xmlDom, workspace);
          } catch (e) {
            console.error("❌ 載入積木失敗:", e);
          }
        } else {
          workspace?.clear(); 
        }
        addWhenRunBlock();
    }

    draw(); 
    updateBlockCount(); 

  } catch (err) {
    console.error("❌ 無法載入關卡:", err);
    alert("載入關卡失敗，請重新整理頁面！");
  }
}

//---------------------------------
// 5) 動畫移動（平滑走路動畫）
//---------------------------------
player.hitUnsafe = false; 

function animateMove(startX, startY, endX, endY, duration = 300) {
  return new Promise(resolve => {
    const startTime = performance.now();
    player.isMoving = true;

    function step(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);

      player.x = startX + (endX - startX) * progress;
      player.y = startY + (endY - startY) * progress;

      // 依進度切換走路動作 (0 -> 1 -> 2 -> 1)
      const cycleIndex = Math.min(Math.floor(progress * WALK_CYCLE.length), WALK_CYCLE.length - 1);
      player.walkFrame = WALK_CYCLE[cycleIndex];

      draw();

      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        player.x = endX;
        player.y = endY;
        player.isMoving = false;
        player.walkFrame = 1; // 停下來恢復站立
        draw();
        resolve();
      }
    }

    requestAnimationFrame(step);
  });
}

async function move(dx = 0, dy = 0) {
  if (!currentLevelData) return;

  // 依據移動方向自動更新面向（支援直接上下左右移動的積木）
  if (dy > 0) player.dir = 0;
  else if (dx > 0) player.dir = 1;
  else if (dy < 0) player.dir = 2;
  else if (dx < 0) player.dir = 3;

  const L = currentLevelData;
  let oldX = player.x, oldY = player.y;
  let newX = player.x + dx;
  let newY = player.y + dy;

  let safe = false;
  if (L.safe?.some(s => s.x === newX && s.y === newY)) safe = true;

  if (!safe) {
    player.hitUnsafe = true;
    await animateMove(oldX, oldY, oldX + dx * 0.45, oldY + dy * 0.45, 160);
    await animateMove(oldX + dx * 0.45, oldY + dy * 0.45, oldX, oldY, 160);

    document.getElementById("status").innerText = "❌ 還沒達成";
    disableRunBtn();
    return;
  }

  await animateMove(oldX, oldY, newX, newY, 300);
  player.path.push({ x: newX, y: newY });
}

async function moveForward() {
  let dx = 0, dy = 0;
  switch (player.dir) {
    case 0: dy = 1; break;  
    case 1: dx = 1; break;  
    case 2: dy = -1; break; 
    case 3: dx = -1; break; 
  }
  await move(dx, dy);
}

//---------------------------------
// 6) 移動快捷函式（供 generator.js 使用）
//---------------------------------
function moveRight(){ return move(1, 0); }
function moveLeft(){ return move(-1, 0); }
async function turnLeft() {
  player.dir = (player.dir + 3) % 4; 
  draw();
  await new Promise(r => setTimeout(r, 300)); 
}
async function turnRight() {
  player.dir = (player.dir + 1) % 4; 
  draw();
  await new Promise(r => setTimeout(r, 300)); 
}

//---------------------------------
// 7) 執行 Blockly
//---------------------------------
async function runCode() {
  if (!workspace) return;
  Blockly.JavaScript.init(workspace);

  const startBlock = workspace.getTopBlocks().find(b => b.type === 'when_run');
  if (!startBlock) {
    alert("⚠️ 請先放置「當按下 ▶ 執行」積木！");
    return;
  }

  enableRunBtn();

  let code = '';
  let block = startBlock.getNextBlock(); 
  
  while (block) {
    let blockCode = Blockly.JavaScript.blockToCode(block, true); 
    if (Array.isArray(blockCode)) blockCode = blockCode[0];  
    if (blockCode) code += blockCode;
    block = block.getNextBlock(); 
  }

  try {
    await eval(`(async()=>{${code}})()`);
  } catch(e) {
    alert(e);
  }

  checkWin();
}

//---------------------------------
// 8) 判斷過關與 ✨ 全新強化的跳轉邏輯
//---------------------------------
let lastUploadedBlocksXML = ""; 

function checkWin() {
    const L = currentLevelData;
    if (!L) return;

    let usedBlocksXML = "";
    if (workspace) {
        const xmlDom = Blockly.Xml.workspaceToDom(workspace);
        usedBlocksXML = Blockly.Xml.domToText(xmlDom);
    }

    const currentLevelId = L.id;

    // --- 1. 遊戲狀態檢查 ---
    let atTarget = false;
    if (L.target !== undefined) {
        if (typeof L.target === "number") atTarget = player.x === L.target;
        else if (typeof L.target === "object") atTarget = player.x === L.target.x && player.y === L.target.y;
    }
    if (L.check && L.check(player)) atTarget = true;

    let allCollected = true;
    if (L.collect_items && L.collect_items.length > 0) {
        const goalCounts = L.collect_items.reduce((acc, item) => {
            acc[item.type] = (acc[item.type] || 0) + (item.count || 0);
            return acc;
        }, {});
        allCollected = Object.entries(goalCounts).every(([type, count]) => (player.collected[type] || 0) >= count);
    }

    let blockLimitExceeded = false;
    if (L.maxBlocks !== undefined && L.maxBlocks > 0 && workspace) {
        if (workspace.getAllBlocks(false).length > L.maxBlocks) blockLimitExceeded = true;
    }

    let win = atTarget && allCollected;
    let allpass = (win && !player.hitUnsafe && !blockLimitExceeded) ? 1 : 0; 

    // --- 2. 更新 UI ---
    if (win) {
        document.getElementById("status").innerText = "✅ 通關成功！存檔中...";
    } else {
        const red = player.collected.red || 0;
        const blue = player.collected.blue || 0;
        const redGoal = L.collect_items?.filter(i => i.type === "red").reduce((sum, i) => sum + (i.count || 0), 0) || 0;
        const blueGoal = L.collect_items?.filter(i => i.type === "blue").reduce((sum, i) => sum + (i.count || 0), 0) || 0;
        document.getElementById("status").innerText = `❌ 還沒達成 🔴${red}/${redGoal} 🔵${blue}/${blueGoal}`;
        disableRunBtn();
    }

    if (win && window.levels_block) {
        const idx = window.levels_block.findIndex(l => String(l.id) === String(currentLevelId));
        if (idx !== -1) {
            const newStatus = allpass + 1;
            if (newStatus > window.levels_block[idx].status) window.levels_block[idx].status = newStatus;
        }
    }
    if (typeof generateLevelButtons === 'function') generateLevelButtons();

    // --- 3. 統一跳轉處理 ---
    const handleSuccess = () => {
        lastUploadedBlocksXML = usedBlocksXML;
        if (!win) return;

        const targetPage = 'index.php';
        const urlParams = new URLSearchParams(window.location.search);
        const mId = urlParams.get('mission_id') || window.currentMissionId || 0;
        const isMissionMode = parseInt(mId) > 0;

        const currentIndex = window.levels_block.findIndex(l => String(l.id) === String(currentLevelId));
        const isLastLevel = (currentIndex === window.levels_block.length - 1);

        if (!isLastLevel) {
            const nextLevelId = window.levels_block[currentIndex + 1].id;
            
            let nextUrl = `${targetPage}?id=${nextLevelId}`;
            if (isMissionMode) nextUrl += `&mission_id=${mId}`;

            console.log("🚀 [單一路由跳轉] 目標：", nextUrl);
            setTimeout(() => { location.href = nextUrl; }, 1000);
            
        } else {
            const allOthersPerfect = window.levels_block.every(l => l.status === 2);
            if (allpass === 1 && allOthersPerfect) {
                document.getElementById("status").innerText = "🎉 恭喜完成所有關卡！";
                document.getElementById("status").style.color = "#d9534f";
                document.getElementById("status").style.fontWeight = "bold";
            } else {
                let msg = "✅ 通關！";
                if (blockLimitExceeded) msg = "⚠️ 通關但積木超標！";
                else if (!allOthersPerfect) msg = "✅ 最後一關完成！但前面還有關卡未完美通關。";
                document.getElementById("status").innerText = msg;
            }

            let finalUrl = `${targetPage}?id=${currentLevelId}`;
            if (isMissionMode) finalUrl += `&mission_id=${mId}`;
            
            console.log("🏁 [全破重新載入] 目標：", finalUrl);
            setTimeout(() => { location.href = finalUrl; }, 2500);
        }
    };

    // --- 4. 觸發存檔 ---
    if (win || (workspace && usedBlocksXML !== lastUploadedBlocksXML)) {
        if (!win && usedBlocksXML === lastUploadedBlocksXML) {
            handleSuccess();
        } else {
            if (window.isGuest) {
                setTimeout(handleSuccess, 100);
            } else {
                fetch(`unlock.php`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        level: currentLevelId,
                        allpass: allpass,
                        used_blocks: usedBlocksXML,
                        mission: window.currentMissionId || 0
                    })
                })
                .then(res => res.json())
                .then((data) => {
                    if (data && data.reward_msg) {
                        alert("🎉 " + data.reward_msg);
                    }
                    handleSuccess();
                })
                .catch((err) => {
                    console.error("儲存發生錯誤", err);
                    handleSuccess(); 
                });
            }
        }
    }
    player.hitUnsafe = false;
}

//---------------------------------
// 9) 重置關卡
//---------------------------------
function resetLevel(){
  enableRunBtn();
  loadLevel(current, false); 
}

// ---------------------------------
// 10) 感測器判斷函式 (給 generator.js 呼叫用)
// ---------------------------------
function isAtGoal() {
  if (!currentLevelData) return false;
  const L = currentLevelData;
  if (!L.target) return false;
  if (typeof L.target === "object") {
      return player.x === L.target.x && player.y === L.target.y;
  } else {
      return player.x === L.target;
  }
}

function isPathAhead() {
  if (!currentLevelData) return false;
  const L = currentLevelData;
  let nextX = player.x;
  let nextY = player.y;

  switch (player.dir) {
    case 0: nextY += 1; break;  
    case 1: nextX += 1; break;  
    case 2: nextY -= 1; break; 
    case 3: nextX -= 1; break; 
  }
  return L.safe?.some(s => s.x === nextX && s.y === nextY);
}

function checkPath(direction) {
  if (!currentLevelData) return false;
  let checkDir = player.dir; 
  if (direction === "left") checkDir = (player.dir + 3) % 4;
  if (direction === "right") checkDir = (player.dir + 1) % 4;
  if (direction === "backward") checkDir = (player.dir + 2) % 4;
  
  let dx = 0, dy = 0;
  if (checkDir === 0) dy = 1;
  if (checkDir === 1) dx = 1;
  if (checkDir === 2) dy = -1;
  if (checkDir === 3) dx = -1;
  
  let targetX = player.x + dx;
  let targetY = player.y + dy;
  return currentLevelData.safe?.some(s => s.x === targetX && s.y === targetY);
}

function resetPlayer() {
  const L = currentLevelData;
  if (!L) return;
  player.x = L.start.x;
  player.y = L.start.y;
  player.path = [{ x: player.x, y: player.y }];
  player.walkFrame = 1;
  player.isMoving = false;
  draw();
}