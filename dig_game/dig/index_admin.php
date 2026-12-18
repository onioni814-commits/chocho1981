<?php
require("db.php");

/* ============================================================
   index_admin.php — 管理者專用文字模式（文件偽裝介面）
   功能與 index.php 完全相同（同一套 game.js / func_*.js / 後端），
   差別只在外觀：格子改為一般表格欄位、圖示改為文字、選項改為
   文件式按鈕，方便在辦公室測試功能時不被誤會在玩遊戲。
   需一併上傳同目錄的 admin_text.css 與 admin_text.js。
   ============================================================ */

// 管理者帳號白名單（213 為既有超級使用者）。若要用其他角色測試，把該角色 ID 加進來。
$ADMIN_USER_IDS = [213];

if (empty($_SESSION['n_login'])) {
  header("Location: ../type/index.php");
  exit;
}
if (!in_array((int)$_SESSION['n_login'], $ADMIN_USER_IDS, true)) {
  http_response_code(403);
  echo "<!DOCTYPE html><html lang=\"zh-TW\"><head><meta charset=\"UTF-8\">"
     . "<title>工作紀錄</title></head><body style=\"font-family:serif;color:#222\">"
     . "<h1 style=\"font-size:20px\">權限不足</h1>"
     . "<p>本文件僅供管理者開啟。</p></body></html>";
  exit;
}
?>
<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <title>工作紀錄</title>
  <link rel="stylesheet" href="css/style.css?v=1">
  <link rel="stylesheet" href="admin_text.css?v=1">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body class="admin-doc">

<div class="doc-toolbar">
  <span class="doc-title">工作紀錄.docx</span>
  <span class="menu">檔案</span><span class="menu">編輯</span><span class="menu">檢視</span><span class="menu">插入</span><span class="menu">格式</span><span class="menu">工具</span><span class="menu">說明</span>
  <span class="doc-tools">粗體　斜體　底線　字型　字級　靠左　置中　靠右　項目符號　編號　表格　圖片　連結</span>
</div>

<div class="doc-page">
  <h1>工作紀錄</h1>
  <div class="doc-meta">彙整期間：本週　／　承辦：管理者　／　版本：定稿</div>

  <h2>一、作業摘要</h2>
  <p>本文件彙整本週各項作業之進度與待辦事項，相關數據列於表一，明細可將滑鼠移至欄位查看；備註與附表列於第三節，供後續追蹤與核對。</p>

  <h2>二、資料彙整表</h2>
  <div id="gameWrapper">
    <canvas id="gameCanvas" width="960" height="672"></canvas>
    <button id="toggleChatBtn" type="button">備註開關</button>
  </div>
  <p class="doc-caption">表一：區域資料彙整（白格可通行、灰格不可通行；我＝目前位置，人／怪／商／鍛／強／寵為各類對象；滑鼠移至欄位可查看所有人、放置道具與地形）</p>

  <h2>三、備註與附表</h2>
  <div id="chatContainer">
    <div id="statusBar">
      <div class="hotkeys">
        <div class="hotkey-slot">1</div>
        <div class="hotkey-slot">2</div>
        <div class="hotkey-slot">3</div>
        <div class="hotkey-slot">4</div>
        <div class="hotkey-slot">5</div>
        <div class="hotkey-slot">6</div>
        <div class="hotkey-slot">7</div>
        <div class="hotkey-slot">8</div>
      </div>
      <div class="stats">
        <span>水晶 <span id="crystalCount">0</span></span>
        <span>HP <span id="hpCount">100</span></span>
        <span>MP <span id="mpCount">0</span></span>
        <span id="onlineUsersDisplay">線上 0</span>
        <span id="toggleFriendPanel">好友</span>
      </div>

      <div id="onlineUserPanel" style="display:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>線上名單</strong>
          <button id="closeOnlinePanel" type="button">關閉</button>
        </div>
        <ul id="onlineUserListItems" style="list-style:none;padding:0;margin:6px 0 0;"></ul>
      </div>

      <div id="friendPanel" style="display:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>好友名單</strong>
          <button id="closeFriendPanel" type="button">關閉</button>
        </div>
        <ul id="friendList" style="list-style:none;padding:0;margin:6px 0;"></ul>
        <div>
          <input type="text" id="addFriendInput" placeholder="輸入好友ID" style="width:68%;">
          <button id="addFriendBtn" type="button" style="width:26%;">新增</button>
        </div>
        <div id="friendRequests">
          <br><span>好友請求</span>
          <ul id="requestList"></ul>
          <span><a href="https://slps-gen.blogspot.com/2025/11/blog-post.html" target="_blank">加好友前請詳閱說明</a></span>
        </div>
      </div>
    </div>

    <div class="doc-two-col">
      <div class="doc-main">
        <div id="chatMessages"></div>
        <input type="text" id="chatInput" placeholder="輸入備註後按 Enter 或點擊送出" autocomplete="off" />
        <button id="sendBtn" type="button">送出</button>
      </div>

      <div id="playerInfo">
        <div class="row">
          <div><strong>金錢：</strong><span id="exp-money">--</span></div>
          <button id="getEngRewardBtn" type="button">獲取</button>
        </div>
        <div class="row">
          <div id="toolCount"><strong>木鎬：</strong><span id="pickaxeCount">--</span></div>
          <button id="getPickaxeBtn" type="button">獲取</button>
        </div>
        <div class="btn-grid">
          <div>
            <button id="inventoryBtn" type="button">道具</button>
            <button id="teleportBtn" type="button">傳送</button>
            <button id="statusBtn" type="button">狀態</button>
          </div>
          <div>
            <button id="openMenuBtn" type="button">土地選單</button>
            <button id="rankBtn" type="button">排行</button>
          </div>
          <div>
            <button type="button" onclick="window.open('https://slpstypegame.blogspot.com/2025/07/blog-post_15.html', '_blank')">公告</button>
            <button type="button" onclick="window.open('https://chiucho.com/dig/readme/item_wiki.php', '_blank')">圖鑑</button>
            <button type="button" onclick="location.href='../type/menu.php'">登出</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="doc-footer">第 1 頁，共 1 頁</div>
</div>

<div id="adminCellTip"></div>
<div id="popupOverlay" style="display:none;"></div>

<!-- 排行榜附表 -->
<div id="rankModal" style="display:none;">
  <div>
    <div style="display:flex;align-items:center;gap:8px;justify-content:space-between;">
      <strong>排行榜</strong>
      <select id="rankType">
        <option value="landlord">大地主（擁有地塊數）</option>
      </select>
      <button id="rankCloseBtn" type="button">關閉</button>
    </div>
    <div style="margin-top:10px;display:flex;gap:8px;align-items:center;">
      <input id="rankSearch" type="text" placeholder="搜尋玩家名稱..." style="flex:1;">
      <select id="rankPageSize">
        <option selected>10</option><option>20</option><option>50</option>
      </select>
      <button id="rankRefreshBtn" type="button">重新整理</button>
    </div>
    <div style="margin-top:10px;max-height:60vh;overflow:auto;">
      <table id="rankTable">
        <thead>
          <tr>
            <th style="text-align:left;">名次</th>
            <th style="text-align:left;">玩家</th>
            <th style="text-align:right;">數值</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;">
      <div id="rankTotalText">共 0 筆</div>
      <div style="display:flex;gap:6px;align-items:center;">
        <button id="rankPrevBtn" type="button">上一頁</button>
        <span id="rankPageInfo">1 / 1</span>
        <button id="rankNextBtn" type="button">下一頁</button>
      </div>
    </div>
  </div>
</div>

<!-- 背包附表 -->
<div id="inventoryPanel" style="display:none;">
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <h3 style="margin:0;">背包</h3>
    <button id="closeInventoryBtn" type="button">關閉</button>
  </div>
  <div style="margin:10px 0;">
    <button type="button" onclick="switchInventoryTab('equip')">裝備</button>
    <button type="button" onclick="switchInventoryTab('magic')">魔法</button>
    <button type="button" onclick="switchInventoryTab('potion')">藥水</button>
    <button type="button" onclick="switchInventoryTab('crystal')">水晶</button>
    <button type="button" onclick="switchInventoryTab('put')">放置</button>
    <button type="button" onclick="switchInventoryTab('other')">其他</button>
  </div>
  <ul id="inventoryEquip" class="inventoryTab inventoryItems"></ul>
  <ul id="inventoryMagic" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryPotion" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryCrystal" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryPut" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryOther" class="inventoryTab inventoryItems" style="display:none;"></ul>
</div>

<!-- 對話附表 -->
<div id="dialogBox" style="display:none;">
  <div id="dialogContent">
    <img id="dialogFace" width="1" height="1" alt="">
    <div id="dialogName" style="font-weight:bold;"></div>
    <div id="dialogText"></div>
    <button id="dialogCloseBtn" type="button">關閉</button>
  </div>
</div>
<div id="dialogMeasure" style="position:absolute;visibility:hidden;pointer-events:none;white-space:normal;word-break:break-word;padding:0;font-size:16px;line-height:20px;width:450px;"></div>

<!-- 土地選單 -->
<div id="contextMenu" style="display:none;">
  <button id="toggleOwnedBtn" type="button">顯示我的領土</button>
  <button id="openworldmap" type="button">開啟世界地圖</button>
  <button id="buyBlockBtn" type="button">購買土地（-50金幣）</button>
  <button id="sellBlockBtn" type="button">賣出土地（+50金幣）</button>
  <button id="buildTileBtn" type="button" style="display:none;">建造第一級地形</button>
  <button id="buildTile2Btn" type="button" style="display:none;">建造第二級地形</button>
  <button id="buildAutoBtn" type="button" style="display:none;">測試型地形</button>
  <button id="placeItemBtn" type="button" style="display:none;">放置道具</button>
  <button id="reclaimItemBtn" type="button" style="display:none;">收回道具</button>
  <button id="createSpawnBtn" type="button" style="display:none;">建立生怪點</button>
  <button id="recruitMerchantBtn" type="button" style="display:none;">招募商人</button>
  <button id="recruitForgeBtn" type="button" style="display:none;">招募鍛造師</button>
  <button id="recruitEnhanceBtn" type="button" style="display:none;">招募強化師</button>
  <button id="recruitPetBtn" type="button" style="display:none;">召喚寵物</button>
  <button id="recruitMountBtn" type="button" style="display:none;">召喚坐騎</button>
  <button id="toggleMountBtn" type="button" style="display:none;">上馬</button>
  <div id="soulInfo" style="margin-top:6px;display:none;"></div>
  <div id="ownerInfo" style="margin-top:6px;display:none;"></div>
  <span>座標 <span id="coordDisplay">(0,0,0)</span></span>
</div>

<!-- 傳送選單 -->
<div id="teleportMenu" style="display:none;">
  <button id="tpOwnedBtn" type="button">隨機傳送至我的領土</button>
  <button id="tpCenterBtn" type="button">傳送至世界中心</button>
  <button id="tpnewdigBtn" type="button">傳送至開墾區（免費）</button>
  <button id="tpGrade3Btn" type="button">三年級集合區</button>
  <button id="exitSmallWorldBtn" type="button" style="display:none;">離開小世界</button>
</div>

<!-- 地形筆刷（文字格線） -->
<div id="tileSelector" style="display:none;">
  <div id="tileTabs"></div>
  <canvas id="tileCanvas" width="384" height="624"></canvas>
</div>

<!-- 狀態附表 -->
<div id="statusPanel" style="display:none;">
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <h3 style="margin:0;">玩家狀態</h3>
    <button type="button" onclick="document.getElementById('statusPanel').style.display='none'">關閉</button>
  </div>
  <br>
  <div class="statusInfoBox">
    <div><strong>玩家ID：</strong><span id="status-id">--</span></div>
    <div><strong>等級：</strong><span id="status-level">--</span></div>
    <div><strong>總經驗：</strong><span id="status-exp">--</span></div>
    <div><strong>下次升級：</strong><span id="status-next-exp">--</span></div>
    <div><strong>攻擊力：</strong><span id="status-attack">--</span></div>
    <div><strong>HP：</strong><span id="status-hp">--</span> / <span id="status-maxhp">--</span></div>
    <div><strong>MP：</strong><span id="status-mp">--</span> / <span id="status-maxmp">--</span></div>
    <div><strong>速度加成：</strong><span id="status-speed">--</span>%</div>
    <div><strong>擁有土地：</strong><span id="status-land">--</span> 塊</div>
    <div><strong>水晶碎片：</strong><span id="status-crystal">--</span></div>
    <div><strong>金錢：</strong><span id="status-money">--</span></div>
    <div><strong>木鎬：</strong><span id="status-pickaxe">--</span></div>
    <div><strong>角色圖：</strong><span id="avatarDisplay" title="點選更換頭像"></span></div>
  </div>
</div>

<!-- 商店／賣出／鍛造／強化附表（內容由原程式產生，僅外觀改為文件式） -->
<div id="shopBox" class="panel-box" style="display:none;"></div>
<div id="sellBox" class="panel-box" style="display:none;"></div>
<div id="forgeBox" class="panel-box" style="display:none;"></div>
<div id="enhanceBox" class="panel-box" style="display:none;"></div>

<!-- 題目附表 -->
<div id="typingModal" style="display:none;">
  <h3>請輸入下列文字</h3>
  <div id="typingQuestion" class="zhuyin-word" oncopy="return false" oncontextmenu="return false"></div>
  <div>
    <input type="text" id="typingAnswer" placeholder="" />
  </div>
  <div style="margin-top:16px;text-align:right;">
    <button id="submitAnswerBtn" type="button">提交</button>
    <button id="cancelAnswerBtn" type="button">取消</button>
  </div>
</div>

<!-- 傳送門設定 -->
<div id="portalForm" class="portal-modal hidden">
  <div class="portal-content">
    <h3>設定次元之門座標</h3>
    <select id="portalPreset" class="my-2">
      <option value="create_world:0:0:0">創造小世界</option>
    </select>
    <div id="portalXYZ">
      <label>X 座標：<input type="number" id="portalX" value="0" readonly></label>
      <label>Y 座標：<input type="number" id="portalY" value="0" readonly></label>
      <label>Z 座標：<input type="number" id="portalZ" value="0" readonly></label>
    </div>
    <div class="portal-actions">
      <button type="button" onclick="submitPortalForm()">確認</button>
      <button type="button" onclick="closePortalForm()">取消</button>
    </div>
  </div>
</div>

<!-- 載入畫面 -->
<div id="bootScreen">
  <div style="margin-bottom:12px">文件開啟中… <span id="bootPct">0%</span></div>
  <div id="bootBarWrap"><div id="bootBar"></div></div>
  <div id="bootTip" style="margin-top:10px;color:#666;">準備內容…</div>
</div>

<script>
  const authToken = <?= json_encode($_SESSION['token'] ?? null, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;

  // 與 index.php 相同的程式模組；文字模式不需要預載地圖圖片，最後再載入 admin_text.js 覆寫繪圖
  const scripts = [
    "../game/socket.io/socket.io.js",
    "func.js",
    "func_autotile.js?v=" + Date.now(),
    "func_draw.js?v=" + Date.now(),
    "game.js?v=" + Date.now(),
    "func_player.js?v=" + Date.now(),
    "func_chat.js",
    "func_monster.js?v=" + Date.now(),
    "func_npc.js?v=" + Date.now(),
    "func_land.js?v=" + Date.now(),
    "func_item.js?v=" + Date.now(),
    "admin_text.js?v=" + Date.now()
  ];

  const bootBar = document.getElementById('bootBar');
  const bootPct = document.getElementById('bootPct');
  const bootTip = document.getElementById('bootTip');
  const bootScreen = document.getElementById('bootScreen');
  let loaded = 0;

  function updateProgress(label) {
    const pct = Math.round((loaded / scripts.length) * 100);
    bootBar.style.width = pct + '%';
    bootPct.textContent = pct + '%';
    if (label) bootTip.textContent = label;
  }

  function loadScriptSequential(i = 0) {
    if (i >= scripts.length) {
      window.__canStartGame = true;
      bootTip.textContent = "開啟文件中…";
      if (typeof window.__emitAuthIfConnected === 'function') window.__emitAuthIfConnected();
      return;
    }
    const src = scripts[i];
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => { loaded++; updateProgress("已載入內容"); loadScriptSequential(i + 1); };
    s.onerror = () => {
      console.error('載入失敗：', src);
      bootTip.textContent = src.includes('socket.io.js')
        ? "伺服器尚未啟動，請稍候再試。"
        : ("載入失敗：" + src);
    };
    document.head.appendChild(s);
  }

  window.addEventListener('load', () => {
    updateProgress("載入內容…");
    loadScriptSequential(0);
  });

  // 與 game.js 協作的啟動門閥（同 index.php）
  window.__canStartGame = false;
  window.__socketConnected = false;
  window.__emitAuthIfConnected = function () {
    if (window.__canStartGame && window.__socketConnected && window.socket) {
      window.socket.emit('auth', { token: authToken });
    }
  };
</script>

</body>
</html>
