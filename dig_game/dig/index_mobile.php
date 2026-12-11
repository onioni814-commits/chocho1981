<?php 
require("db.php");
if (empty($_SESSION['n_login'])) {
  header("Location: ../type/index.php");
  exit;
}
$userId = $_SESSION['n_login'];
?>
<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <title>字元世界（手機版）</title>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <link rel="stylesheet" href="css/mobile.css?v=1" />
</head>
<body class="mobile-app">

  <!-- 置頂狀態列（行動版） -->
  <header id="statusBar">
    <div class="hotkeys">
      <div class="hotkey-slot">1</div>
      <div class="hotkey-slot">2</div>
      <div class="hotkey-slot">3</div>
    </div>
    <div class="stats">
      <span>💎 <span id="crystalCount">0</span></span>
      <span>❤️ <span id="hpCount">100</span></span>
      <span>📚 <span id="expCount">0</span></span>
      <span>🧭 <span id="coordDisplay">(0,0)</span></span>
    </div>
  </header>

  <!-- 主視區 -->
  <main id="mainArea">
    <div id="gameWrapper">
      <canvas id="gameCanvas" width="960" height="672"></canvas>
      <div id="popupOverlay"></div>

      <!-- 排行榜彈窗 -->
      <div id="rankModal" class="modal">
        <div class="modal-card">
          <div class="modal-head">
            <div class="title-row">
              <strong>排行榜</strong>
              <select id="rankType">
                <option value="landlord">大地主（擁有地塊數）</option>
              </select>
            </div>
            <button id="rankCloseBtn" class="icon-btn">✖</button>
          </div>

          <div class="row gap">
            <input id="rankSearch" type="text" placeholder="搜尋玩家名稱..." />
            <select id="rankPageSize">
              <option selected>10</option><option>20</option><option>50</option>
            </select>
            <button id="rankRefreshBtn" class="btn">重新整理</button>
          </div>

          <div class="table-wrap">
            <table id="rankTable">
              <thead>
                <tr>
                  <th>名次</th>
                  <th>玩家</th>
                  <th class="t-right">數值</th>
                </tr>
              </thead>
              <tbody></tbody>
            </table>
          </div>

          <div class="modal-foot">
            <div id="rankTotalText">共 0 筆</div>
            <div class="pager">
              <button id="rankPrevBtn" class="btn">←</button>
              <span id="rankPageInfo">1 / 1</span>
              <button id="rankNextBtn" class="btn">→</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 土地 / 道具選單（浮動） -->
      <div id="contextMenu" class="menu-card">
        <button id="toggleOwnedBtn" class="btn wide">🟩 顯示我的領土</button>
        <button id="buyBlockBtn" class="btn">💰 購買土地 (-50金幣)</button>
        <button id="sellBlockBtn" class="btn">💰 賣出土地 (+50金幣)</button>
        <button id="buildTileBtn" class="btn" style="display:none;">🏗️ 建造第一級地形</button>
        <button id="buildTile2Btn" class="btn" style="display:none;">🏗️ 建造第二級地形</button>
        <button id="placeItemBtn" class="btn" style="display:none">📦 放置道具</button>
        <button id="reclaimItemBtn" class="btn" style="display:none">♻️ 收回道具</button>
        <button id="createSpawnBtn" class="btn warn" style="display:none;">⚠️ 建立生怪點</button>
        <button id="recruitMerchantBtn" class="btn warn" style="display:none;">⚠️ 招募商人</button>
        <button id="recruitForgeBtn" class="btn warn" style="display:none;">⚠️ 招募鍛造師</button>
        <button id="recruitEnhanceBtn" class="btn warn" style="display:none;">⚠️ 招募強化師</button>
        <div id="soulInfo" class="note" style="display:none;"></div>
        <div id="ownerInfo" class="note inverse" style="display:none;"></div>
      </div>

      <!-- 傳送選單（浮動） -->
      <div id="teleportMenu" class="menu-card small">
        <button id="tpOwnedBtn" class="btn">🏠 隨機傳送至我的領土</button>
        <button id="tpCenterBtn" class="btn">🌏 傳送至世界中心</button>
      </div>

      <!-- Tile 選擇器 -->
      <div id="tileSelector" class="tile-selector">
        <div id="tileTabs" class="tabs"></div>
        <canvas id="tileCanvas" width="384" height="624"></canvas>
      </div>

      <!-- 對話框 -->
      <div id="dialogBox" class="dialog">
        <div id="dialogContent" class="dialog-inner">
          <img id="dialogFace" width="144" height="144" style="object-fit:none; object-position:0 0; image-rendering:pixelated;">
          <div class="dialog-text">
            <div id="dialogName" class="dialog-name"></div>
            <div id="dialogText" class="dialog-body"></div>
            <button id="dialogCloseBtn" class="icon-btn"><b>╳</b></button>
          </div>
        </div>
      </div>
      <div id="dialogMeasure"></div>

      <!-- 聊天/玩家資訊（行動版浮動面板） -->
      <aside id="playerHud">
        <div id="chatContainer" class="panel">
          <div id="chatMessages"></div>
          <div class="chat-input-row">
            <input type="text" id="chatInput" placeholder="輸入訊息…" autocomplete="off" />
            <button id="sendBtn" class="btn">送出</button>
          </div>

          <div id="playerInfo" class="info-grid">
            <div class="row between">
              <div><strong>💰 金錢：</strong><span id="exp-money">--</span></div>
              <button id="getEngRewardBtn" class="btn sm">獲取</button>
            </div>
            <div class="row between">
              <div id="toolCount"><strong>🪓 木鎬：</strong><span id="pickaxeCount">--</span></div>
              <button id="getPickaxeBtn" class="btn sm">獲取</button>
            </div>

            <div class="row gap">
              <button id="inventoryBtn" class="btn flex1">📦道具</button>
              <button id="teleportBtn" class="btn flex1">✨傳送</button>
              <button id="statusBtn" class="btn flex1">📊狀態</button>
            </div>

            <div class="row gap">
              <button id="openMenuBtn" class="btn flex1">📜土地選單</button>
              <button id="rankBtn" class="btn flex1">🏆排行</button>
            </div>

            <div class="row gap">
              <button onclick="window.open('https://slpstypegame.blogspot.com/2025/07/blog-post_15.html','_blank')" class="btn flex1">📢公告</button>
              <button onclick="location.href='../type/menu.php'" class="btn flex1 warn">🚪登出</button>
            </div>
          </div>
        </div>
      </aside>

      <!-- 背包 -->
      <div id="inventoryPanel" class="panel sheet">
        <div class="row between vcenter">
          <h3>🎒 背包</h3>
          <button id="closeInventoryBtn" class="icon-btn">關閉</button>
        </div>

        <div class="row wrap gap">
          <div class="tabbar">
            <button onclick="switchInventoryTab('equip')" class="btn sm">裝備</button>
            <button onclick="switchInventoryTab('potion')" class="btn sm">藥水</button>
            <button onclick="switchInventoryTab('put')" class="btn sm">放置</button>
            <button onclick="switchInventoryTab('other')" class="btn sm">其他</button>
          </div>
        </div>

        <ul id="inventoryEquip" class="inventoryTab inventoryItems"></ul>
        <ul id="inventoryPotion" class="inventoryTab inventoryItems" style="display:none;"></ul>
        <ul id="inventoryPut" class="inventoryTab inventoryItems" style="display:none;"></ul>
        <ul id="inventoryOther" class="inventoryTab inventoryItems" style="display:none;"></ul>
      </div>

      <!-- 狀態面板 -->
      <div id="statusPanel" class="panel sheet">
        <div class="row between vcenter">
          <h3>📊 玩家狀態</h3>
          <button onclick="document.getElementById('statusPanel').style.display='none'" class="icon-btn">關閉</button>
        </div>
        <div class="statusInfoBox">
          <div><strong>🧪 等級：</strong><span id="status-level">--</span></div>
          <div><strong>📚 總經驗：</strong><span id="status-exp">--</span></div>
          <div><strong>📈 下次升級：</strong><span id="status-next-exp">--</span></div>
          <div><strong>🗡️ 攻擊力：</strong><span id="status-attack">--</span></div>
          <div><strong>🩸 HP：</strong><span id="status-hp">--</span> / <span id="status-maxhp">--</span></div>
          <div><strong>🌍 擁有土地：</strong><span id="status-land">--</span> 塊</div>
          <div><strong>💎 水晶碎片：</strong><span id="status-crystal">--</span></div>
          <div><strong>💰 金錢：</strong><span id="status-money">--</span></div>
          <div><strong>🪓 木鎬：</strong><span id="status-pickaxe">--</span></div>
          <div>
            <strong>🧍 角色圖：</strong>
            <span id="avatarDisplay" title="點選更換頭像"></span>
          </div>
        </div>
      </div>

      <!-- 商店群 -->
      <div id="shopBox" class="panel sheet"></div>
      <div id="sellBox" class="panel sheet"></div>
      <div id="forgeBox" class="panel sheet"></div>
      <div id="enhanceBox" class="panel sheet"></div>

      <!-- 題目輸入 -->
      <div id="typingModal" class="typing-modal">
        <h3>請輸入下列文字，獲得道具</h3>
        <div id="typingQuestion" class="zhuyin-word" oncopy="return false" oncontextmenu="return false"></div>
        <input type="text" id="typingAnswer" class="typing-input" placeholder="" />
        <div class="row end gap">
          <button id="submitAnswerBtn" class="btn">提交</button>
          <button id="cancelAnswerBtn" class="btn ghost">取消</button>
        </div>
      </div>

    </div>
  </main>

  <!-- Socket 與 JS（保持原順序/檔名） -->
  <script src="../game/socket.io/socket.io.js" onerror="socketLoadFailed = true;"></script>
  <script src="func.js"></script>
  <script>
    const authToken = <?= json_encode($_SESSION['token']) ?>;
    if (typeof socketLoadFailed !== "undefined" && socketLoadFailed) {
      showPopupMessage("❌ 伺服器尚未啟動，請稍候再試。", { type: "error", duration: 60000 });
      window.stop();
    }

    // 行動版：讓 Canvas 依容器自動縮放（不改你原本的繪圖邏輯）
    (function fitCanvas() {
      const canvas = document.getElementById('gameCanvas');
      const wrap = document.getElementById('gameWrapper');
      const resize = () => {
        const w = wrap.clientWidth;
        const h = wrap.clientHeight;
        // 只調整「顯示大小」，像素尺寸仍由你的程式決定，避免破壞邏輯
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
      };
      window.addEventListener('resize', resize);
      resize();
    })();
  </script>
  <script src="func_draw.js"></script>
  <script src="game.js"></script>
  <script src="func_player.js"></script>
  <script src="func_chat.js"></script>
  <script src="func_monster.js"></script>
  <script src="func_npc.js"></script>
  <script src="func_land.js"></script>
  <script src="func_item.js"></script>
</body>
</html>
