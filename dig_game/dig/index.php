<?php 
require("db.php");
?>
<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <title>字元世界</title>
  <link rel="stylesheet" href="css/style.css">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body>


<div id="gameWrapper" style="position: relative; display: inline-block;">
  <canvas id="gameCanvas" width="960" height="672"></canvas>
  <button id="toggleChatBtn" 
          style="position:absolute; top:10px; right:10px; z-index:1000;user-select: none;">
    🙈
  </button>  
</div>

<div id="chatContainer">
  <!-- 狀態列放在最上方 -->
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
		<span>💎 <span id="crystalCount">0</span></span>
		<span>❤️ <span id="hpCount">100</span></span>
		<span>🌀 <span id="mpCount">0</span></span>
		<span id="onlineUsersDisplay" style="cursor: pointer;">👥 0</span>
		<span id="toggleFriendPanel">👫 </span>		
	  </div>
		<!-- 固定在線上玩家列表（右上角側欄） -->
		<div id="onlineUserPanel" 
			 style="
			   position: fixed;
			   top: 50px;
			   right: 10px;
			   width: 200px;
			   max-height: 300px;
			   background: rgba(255, 255, 255, 0.9);
			   border: 1px solid #ccc;
			   border-radius: 8px;
			   padding: 8px;
			   box-shadow: 0 2px 8px rgba(0,0,0,0.2);
			   overflow-y: auto;
			   font-size: 14px;
			   display: none;
			   z-index: 1000;
			 ">
		  <div style="font-weight: bold; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
			<span>線上玩家</span>
			<button id="closeOnlinePanel" style="background:none;border:none;cursor:pointer;font-size:16px;">✖</button>
		  </div>
		  <ul id="onlineUserListItems" style="list-style: none; padding: 0; margin: 0;"></ul>
		</div>
		<!-- 好友面板 -->
		<div id="friendPanel" 
			 style="
			   position: fixed;
			   top: 50px;
			   right: 220px;
			   width: 200px;
			   max-height: 300px;
			   background: rgba(255, 255, 255, 0.9);
			   border: 1px solid #ccc;
			   border-radius: 8px;
			   padding: 8px;
			   box-shadow: 0 2px 8px rgba(0,0,0,0.2);
			   overflow-y: auto;
			   font-size: 14px;
			   display: none;
			   z-index: 10000;
			 ">
		  <div style="font-weight: bold; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
			<span>好友列表</span>
			<button id="closeFriendPanel" style="background:none;border:none;cursor:pointer;font-size:16px;">✖</button>
		  </div>
		  <ul id="friendList" style="list-style: none; padding: 0; margin: 0;"></ul>

		  <div style="margin-top: 8px;">
			<input type="text" id="addFriendInput" placeholder="輸入好友ID" style="width: 70%;">
			<button id="addFriendBtn" style="width: 28%;">➕</button>
		  </div>		
			<div id="friendRequests">
			  <br><span>好友請求</span>
			  <ul id="requestList"></ul>
			  <span><a href="https://slps-gen.blogspot.com/2025/11/blog-post.html" target="_blank">加好友前請詳閱說明</a><span>
			</div>		  
		</div>

		<!-- 好友切換按鈕 -->

		
	</div>

	<div style="display: flex;">
		<div style="flex: 1;">
			<div id="chatMessages"></div>
			<input type="text" id="chatInput" placeholder="輸入訊息後按 Enter 或點擊送出" autocomplete="off" />
			<button id="sendBtn">送出</button>
		</div>
 
		<div id="playerInfo">
		  <!-- 金錢 row -->
		  <div style="display: flex; justify-content: space-between; align-items: center;">
			<div><strong>💰 金錢：</strong><span id="exp-money">--</span></div>
			<button id="getEngRewardBtn">獲取</button>
		  </div>
		  <!-- 木鎬 row -->
		  <div style="display: flex; justify-content: space-between; align-items: center;">
			<div id="toolCount">
			  <strong>🪓 木鎬：</strong><span id="pickaxeCount">--</span>
			</div>
			<button id="getPickaxeBtn">獲取</button>
		  </div>  
		  <div style="display: flex; flex-direction: column; gap: 6px; margin-top: 10px;">
			<div style="display: flex; gap: 6px;">
			  <button id="inventoryBtn" style="flex: 1;">📦道具</button>
			  <button id="teleportBtn" style="flex: 1;">✨傳送</button>  
			  <button id="statusBtn" style="flex: 1;">📊狀態</button>
			</div>
			<div style="display: flex; gap: 6px;">
			  <button id="openMenuBtn" style="flex: 1;">📜土地選單</button>	
			  
			  <button id="rankBtn" style="flex: 1;">🏆排行</button>
			  
			</div>
			<div style="display: flex; gap: 6px;">
			  <button onclick="window.open('https://slpstypegame.blogspot.com/2025/07/blog-post_15.html', '_blank')" style="flex: 1;">📢公告</button>
			  <button onclick="window.open('https://chiucho.com/dig/readme/item_wiki.php', '_blank')" style="flex: 1;">🔍圖鑑</button>
			  <button onclick="location.href='../type/menu.php'" style="flex: 1;">🚪登出</button>
			</div>		
		  </div>
	
		</div>
	</div>
</div>



  <div id="popupOverlay" style="position:absolute; top:0; left:0; width:100%; height:100%; z-index:9998; display:none;"></div>
	<!-- 排行榜彈窗 -->
	<div id="rankModal" style="display:none; position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 9999;">
	  <div style="background: #fff; width: 520px; max-width: 90vw; margin: 8vh auto; border-radius: 10px; padding: 14px;">
		<div style="display:flex; align-items:center; gap:8px; justify-content: space-between;">
		  <div style="display:flex; gap:8px; align-items:center;">
			<strong>排行榜</strong>
			<select id="rankType">
			  <option value="landlord">大地主（擁有地塊數）</option>
			  <!-- 未來可加：
			  <option value="wealth">財富（貨幣）</option>
			  <option value="level">等級（EXP）</option>
			  ... -->
			</select>
		  </div>
		  <button id="rankCloseBtn">✖</button>
		</div>

		<div style="margin-top:10px; display:flex; gap:8px; align-items:center;">
		  <input id="rankSearch" type="text" placeholder="搜尋玩家名稱..." style="flex:1; padding:6px 8px;">
		  <select id="rankPageSize">
			<option selected>10</option><option>20</option><option>50</option>
		  </select>
		  <button id="rankRefreshBtn">重新整理</button>
		</div>

		<div style="margin-top:10px; max-height: 60vh; overflow:auto;">
		  <table id="rankTable" style="width:100%; border-collapse: collapse;">
			<thead>
			  <tr>
				<th style="text-align:left; border-bottom:1px solid #ddd; padding:6px;">名次</th>
				<th style="text-align:left; border-bottom:1px solid #ddd; padding:6px;">玩家</th>
				<th style="text-align:right; border-bottom:1px solid #ddd; padding:6px;">數值</th>
			  </tr>
			</thead>
			<tbody></tbody>
		  </table>
		</div>

		<div style="display:flex; justify-content: space-between; align-items:center; margin-top:10px;">
		  <div id="rankTotalText">共 0 筆</div>
		  <div style="display:flex; gap:6px; align-items:center;">
			<button id="rankPrevBtn">←</button>
			<span id="rankPageInfo">1 / 1</span>
			<button id="rankNextBtn">→</button>
		  </div>
		</div>
	  </div>
	</div>  

<div id="inventoryPanel" style="display:none;">
  <div style="display: flex; justify-content: space-between; align-items: center;">
    <h3>🎒 背包</h3>
    <button id="closeInventoryBtn">關閉</button>
  </div>
  
  <div style="margin-bottom:10px; display: flex; justify-content: space-between; align-items: center;">
    <div>
	  <button onclick="switchInventoryTab('equip')">裝備</button>
	  <button onclick="switchInventoryTab('magic')">魔法</button>
	  <button onclick="switchInventoryTab('potion')">藥水</button>
	  <button onclick="switchInventoryTab('crystal')">水晶</button>
	  <button onclick="switchInventoryTab('put')">放置</button>
	  <button onclick="switchInventoryTab('other')">其他</button>
    </div>
    
  </div>

  <ul id="inventoryEquip" class="inventoryTab inventoryItems"></ul>
  <ul id="inventoryMagic" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryPotion" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryCrystal" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryPut" class="inventoryTab inventoryItems" style="display:none;"></ul>
  <ul id="inventoryOther" class="inventoryTab inventoryItems" style="display:none;"></ul>
</div>

<div id="dialogBox" style="display: none;">
  <div id="dialogContent" style="display: flex;">
    <img id="dialogFace" width="144" height="144" style="object-fit: none; object-position: 0px 0px; image-rendering: pixelated; margin-right: 10px;">
    <div>
      <div id="dialogName" style="font-weight: bold;"></div>
      <div id="dialogText"></div>
      <button id="dialogCloseBtn"><b>╳</b></button>
    </div>
  </div>
</div>
<div id="dialogMeasure" style="
  position: absolute;
  visibility: hidden;
  pointer-events: none;
  white-space: normal;
  word-break: break-word;
  padding: 0;
  font-family: Arial;
  font-size: 16px;
  line-height: 20px;
  width: 450px;
"></div>

	<div id="contextMenu" style="display: none; position: absolute; z-index: 1000; background: white; border: 1px solid gray; padding: 8px; border-radius: 8px;width:180px">
	  <button id="toggleOwnedBtn" style="flex: 1;">🟩 顯示我的領土</button>
	  <button id="openworldmap">🗺️ 開啟世界地圖</button>
	  <button id="buyBlockBtn">💰 購買土地 (-50金幣)</button>
	  <button id="sellBlockBtn">💰 賣出土地 (+50金幣)</button>
	  <button id="buildTileBtn" style="display:none;">🏗️ 建造第一級地形</button>
	  <button id="buildTile2Btn" style="display:none;">🏗️ 建造第二級地形</button>
	  <button id="buildAutoBtn" style="display:none;">🧪 測試型地形</button>
	  <button id="placeItemBtn" style="display:none">📦 放置道具</button>
	  <button id="reclaimItemBtn" style="display:none">♻️ 收回道具</button>
	  <button id="createSpawnBtn" style="display: none;">⚠️ 建立生怪點</button>
	  <button id="recruitMerchantBtn" style="display: none;">⚠️ 招募商人</button>
	  <button id="recruitForgeBtn" style="display: none;">⚠️ 招募鍛造師</button>
	  <button id="recruitEnhanceBtn" style="display: none;">⚠️ 招募強化師</button>
	  <button id="recruitPetBtn" style="display:none;">召喚寵物</button>
	  <button id="recruitMountBtn" style="display:none;">🐎 召喚坐騎</button>
	  <button id="toggleMountBtn" style="display:none;">🐎 上馬</button>
	  <div id="soulInfo" style="margin-top:6px; display:none; color:#333;"></div>
	  <div id="ownerInfo" style="margin-top:6px; display:none; color:white;"></div> 
	  <span>🧭 座標 <span id="coordDisplay">(0,0,0)</span></span>	
	</div>	

	<div id="teleportMenu" style="display:none; position:absolute; z-index:1000; background:white; border:1px solid gray; padding:8px; border-radius:8px;">
	  <button id="tpOwnedBtn">🏠 隨機傳送至我的領土</button>
	  <button id="tpCenterBtn">🌏 傳送至世界中心</button>
	  <button id="tpnewdigBtn">🪓 傳送至開墾區(免費)</button>
	  <button id="tpGrade3Btn">🎒 三年級集合區</button>
	  <button id="exitSmallWorldBtn" style="display: none;">🚪 離開小世界</button>
	</div>
	
	
	<div id="tileSelector" style="display:none; position:absolute; border:0px solid #000;background:black;">
	  <div id="tileTabs" style="text-align:center; background:#eee;"></div> 
	  <canvas id="tileCanvas" width="384" height="624"></canvas>
	</div>




	
<div id="statusPanel">
  <div style="display: flex; justify-content: space-between; align-items: center;">
    <h3 style="margin: 0;">📊 玩家狀態</h3>
    <button onclick="document.getElementById('statusPanel').style.display='none'">關閉</button>
  </div>
	<br>
  <div class="statusInfoBox">
    <div><strong>🧍 玩家ID：</strong><span id="status-id">--</span></div>
    <div><strong>🧪 等級：</strong><span id="status-level">--</span></div>
	<div><strong>📚 總經驗：</strong><span id="status-exp">--</span></div>
	<div><strong>📈 下次升級：</strong><span id="status-next-exp">--</span></div>
	<div><strong>🗡️ 攻擊力：</strong><span id="status-attack">--</span></div>
    <div><strong>🩸 HP：</strong><span id="status-hp">--</span> / <span id="status-maxhp">--</span></div>
	<div><strong>🩸 MP：</strong><span id="status-mp">--</span> / <span id="status-maxmp">--</span></div>
	<div><strong>⚡ 速度加成：</strong><span id="status-speed">--</span>%</div>
	<div><strong>🌍 擁有土地：</strong><span id="status-land">--</span> 塊</div>
	<div><strong>💎 水晶碎片：</strong><span id="status-crystal">--</span></div>
    <div><strong>💰 金錢：</strong><span id="status-money">--</span></div>
    <div><strong>🪓 木鎬：</strong><span id="status-pickaxe">--</span></div>
	<div><strong>🧍 角色圖：</strong><span id="avatarDisplay" style="display:inline-block; width:48px; height:48px; vertical-align:middle; background-image:url('img/actor/Actor1.png'); background-position:0px 0px; background-size:576px 384px; border:1px solid #999; cursor:pointer;" title="點選更換頭像"></span></div>

  </div>  
</div>
<!-- 商店 -->
<div id="shopBox" class="panel-box"></div>
<div id="sellBox" class="panel-box"></div>
<div id="forgeBox" class="panel-box"></div>
<div id="enhanceBox" class="panel-box"></div>



	
<!-- 🔠 題目輸入視窗 -->
<div id="typingModal" style="display:none; position: absolute; top: 480px; left: 480px; transform: translate(-50%, -50%); background: white; border: 2px solid black; padding: 30px; z-index: 9999;">
  <h3>請輸入下列文字，獲得道具</h3>
  <div id="typingQuestion" class="zhuyin-word" style="user-select: none;" oncopy="return false" oncontextmenu="return false"></div>
  <div style="display: flex; justify-content: center;">
  <input type="text" id="typingAnswer" style="margin-top: 20px; width: 50%; font-size: 48px;font-weight: bold; text-align: center;font-family: 'DFKai-SB', sans-serif;" placeholder="" />
  </div>
  <div style="margin-top: 20px; text-align: right;">
    <button id="submitAnswerBtn" style="font-size: 18px; padding: 10px 20px;">提交</button>
    <button id="cancelAnswerBtn" style="font-size: 18px; padding: 10px 20px;">取消</button>
  </div>
</div>


<!-- 傳送門輸入表單 (一開始隱藏) -->
<div id="portalForm" class="portal-modal hidden">
  <div class="portal-content">
    <h3>🔮 設定次元之門座標</h3>
	<select id="portalPreset" class="my-2">
	  <option value="create_world:0:0:0">創造小世界</option>
	</select>
	<div id="portalXYZ">
		<label>X 座標：<input type="number" id="portalX" value="0" readonly></label>
		<label>Y 座標：<input type="number" id="portalY" value="0" readonly></label>
		<label>Z 座標：<input type="number" id="portalZ" value="0" readonly></label>
	</div>
    <div class="portal-actions">
      <button onclick="submitPortalForm()">✅ 確認</button>
      <button onclick="closePortalForm()">❌ 取消</button>
    </div>
  </div>
</div>


<!-- ⬇️ 載入器 UI：全畫面遮罩 + 進度條 -->
<div id="bootScreen" style="
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100dvh;
  background: #111;
  color: #fff;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  z-index: 99999;
">
  <div style="font-size:20px;margin-bottom:12px">載入中… <span id="bootPct">0%</span></div>
  <div style="width:60%;max-width:520px;height:12px;background:#333;border-radius:6px;overflow:hidden;">
    <div id="bootBar" style="height:100%;width:0%;background:#4caf50;transition:width .2s;"></div>
  </div>
  <div id="bootTip" style="margin-top:10px;font-size:16px;opacity:.8">準備資源…</div>
</div>

<script>
  const authToken = <?= json_encode($_SESSION['token']) ?>;

  // 預載圖檔
  const MAP_IMAGES = [
    "img/road/A01.png",
    "img/road/A02.png",
    "img/road/A03.png",
    "img/road/A04.png",
    "img/road/A05.png",
    "img/road/A06.png",
	"img/road/A07.png",
    "img/road/IA01.png",
    "img/road/IA02.png",
    "img/road/IA03.png",
    "img/road/IA04.png",
    "img/road/IA05.png",
	"img/road/IA06.png",	
    "img/build/B01.png",
    "img/build/B02.png",
    "img/build/B03.png",
    "img/build/B04.png",
    "img/build/B05.png",
	"img/build/B06.png",
    "img/build/IB01.png",
    "img/build/IB02.png",
    "img/build/IB03.png",
    "img/build/IB04.png",
    "img/build/IB05.png",
    "img/build/IB06.png",
    "img/build/IB07.png",	
    "img/system/IconSet.png",
	"img/system/transportation.png"
  ];

  // 載入腳本
  const scripts = [
    "../game/socket.io/socket.io.js",
    "func.js",
    "func_autotile.js?v="+ Date.now(),
    "func_draw.js?v="+ Date.now(),
    "game.js?v="+ Date.now(),
    "func_player.js?v="+ Date.now(),
    "func_chat.js",
    "func_monster.js?v="+ Date.now(),
    "func_npc.js?v="+ Date.now(),
    "func_land.js?v="+ Date.now(),
    "func_item.js?v="+ Date.now(),
    "func_combat_fx.js?v="+ Date.now()
  ];

  // ===== 進度條 =====
  const bootBar = document.getElementById('bootBar');
  const bootPct = document.getElementById('bootPct');
  const bootTip = document.getElementById('bootTip');
  const bootScreen = document.getElementById('bootScreen');

  const TOTAL_STEPS = MAP_IMAGES.length + scripts.length;
  let loaded = 0;
  function updateProgress(label) {
    const pct = Math.round((loaded / TOTAL_STEPS) * 100);
    bootBar.style.width = pct + '%';
    bootPct.textContent = pct + '%';
    if (label) bootTip.textContent = label;
  }

  // ===== 圖片預載 =====
  function preloadImages(urls) {
    return Promise.all(urls.map(src => new Promise(resolve => {
      const img = new Image();
      img.decoding = "async";
      img.loading  = "eager";
      img.onload = img.onerror = () => { loaded++; updateProgress(`已載入圖像：${src}`); resolve(); };
      img.src = src;
      (window.__imgCache ||= new Map()).set(src, img); // 可選：快取
    })));
  }

  // ===== 載入腳本 =====
  function loadScriptSequential(i = 0) {
    if (i >= scripts.length) {
      // 全部 JS 完成 → 放行
      window.__canStartGame = true;
      bootTip.textContent = "初始化…";
      if (typeof window.__emitAuthIfConnected === 'function') window.__emitAuthIfConnected();
	  startBootAnim();
      return;
    }
    const src = scripts[i];
    const s = document.createElement('script');
    s.src = src;
    s.onload  = () => { loaded++; updateProgress(`已載入模組：${src}`); loadScriptSequential(i + 1); };
    s.onerror = () => { console.error('載入失敗：', src); bootTip.textContent = `載入失敗：${src}`; };
    if (src.includes('socket.io.js')) {
      s.onerror = () => { alert("❌ 伺服器尚未啟動，請稍候再試。"); };
    }
    document.head.appendChild(s);
  }

  // ===== 啟動流程：等整個頁面 load → 圖片 → 腳本 =====
  window.addEventListener('load', async () => {
    updateProgress("預載地圖圖像…");
    await preloadImages(MAP_IMAGES);
    updateProgress("載入程式模組…");
    loadScriptSequential(0);
  });

  // ===== 與 game.js 協作的啟動門閥 =====
  window.__canStartGame = false;
  window.__socketConnected = false;
  window.__emitAuthIfConnected = function () {
    if (window.__canStartGame && window.__socketConnected && window.socket) {
      window.socket.emit('auth', { token: authToken });
    }
  };
  
function startBootAnim() {
  let dots = 0;
  const anim = setInterval(() => {
    dots = (dots + 1) % 6;               // 0~5 個點循環
    bootTip.textContent = "◀".repeat(dots) + " 建立世界 " + "▶".repeat(dots);
  }, 250);

}  




</script>




</body>
</html>
