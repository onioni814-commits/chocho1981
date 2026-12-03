<?php
require_once("../db.php"); 
$conn->set_charset("utf8mb4");

// 1. 接收 mission_id 參數 (預設 0 = 主線)
$mission_id = isset($_GET['mission_id']) ? intval($_GET['mission_id']) : 0;
$mission_title = "全部關卡";
$mission_desc = "挑戰所有關卡！";
$levels_block = [];

if ($mission_id === 0) {
    // === 主線模式 ===
    // ✨ 修改點：改用 sort_order 排序，確保教學難度曲線正確
    $res = $conn->query("SELECT id, sort_order FROM blockly_levels ORDER BY sort_order ASC, id ASC");
    while($row = $res->fetch_assoc()){
        $levels_block[] = [
            'id' => intval($row['id']),
            'status' => 0, // 預設未通關
            'sort_order' => intval($row['sort_order'])
        ];
    }
} else {
    // === 特殊任務模式 ===
    $sql = "SELECT * FROM blockly_mission WHERE id = $mission_id";
    $res = $conn->query($sql);
    if ($res && $row = $res->fetch_assoc()) {
        $mission_title = $row['title'];
        $mission_desc = $row['description'];
        $target_levels = json_decode($row['levels_json'], true);

        if (is_array($target_levels)) {
            foreach ($target_levels as $lid) {
                $levels_block[] = [
                    'id' => intval($lid),
                    'status' => 0 
                ];
            }
        }
    } else {
        header("Location: guest_game.php");
        exit;
    }
}

// 2. 讀取所有任務列表
$mission_list = [];
$mRes = $conn->query("SELECT id, title FROM blockly_mission ORDER BY id ASC");
while($row = $mRes->fetch_assoc()){
    $mission_list[] = $row;
}
?>

<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>東區勝利國小 Blockly 教學 <?php echo htmlspecialchars($mission_title); ?> - 遊客體驗版</title>
<script src="https://unpkg.com/blockly@12.3.1/blockly.min.js"></script>
<script>
  // ✨ 設定遊客模式
  window.isGuest = true;

  // 傳遞 PHP 資料給 JS
  window.levels_block = <?php echo json_encode($levels_block, JSON_UNESCAPED_UNICODE); ?>;
  window.userLevelStatuses = {};
  window.currentMissionId = <?php echo $mission_id; ?>;

  // ✨ 初始化：從 LocalStorage 讀取遊客進度
  (function initGuestProgress() {
      const savedData = localStorage.getItem('blockly_guest_progress');
      let guestData = {};
      if (savedData) {
          try { guestData = JSON.parse(savedData); } catch(e) {}
      }

      // 1. 遍歷當前任務的關卡，填入狀態
      window.levels_block.forEach(l => {
          const lid = l.id;
          if (guestData[lid]) {
              const s = guestData[lid].allpass + 1;
              l.status = s;
              window.userLevelStatuses[lid] = s;
          }
      });

      // 2. ✨ 核心修正：計算初始關卡
      // 因為 window.levels_block 在 PHP 端已經依 sort_order 排好序
      // 我們依序找到第一個「未完美通關」的關卡
      window.initialLevel = window.levels_block.length > 0 ? window.levels_block[0].id : 0; 
      
      for (let i = 0; i < window.levels_block.length; i++) {
          const l = window.levels_block[i];
          if (l.status < 2) { // 只要不是完全成功(2)就停在這
              window.initialLevel = l.id;
              break;
          }
          // 如果全部都完美通關，則停在最後一關
          window.initialLevel = l.id;
      }
  })();
  
  function clearGuestProgress() {
      if(confirm('確定要清除所有遊客進度嗎？(畫面將重新整理)')) {
          localStorage.removeItem('blockly_guest_progress');
          location.reload();
      }
  }

  function changeMission(select) {
      window.location.href = "?mission_id=" + select.value;
  }
</script>
<link rel="stylesheet" href="style.css">
<style>
/* ... (保留原本的 CSS 樣式) ... */
@media screen and (max-width: 900px) {
    #leftPanel {
        width: 100% !important; height: auto !important;
        position: relative !important; border-right: none !important;
        padding-bottom: 20px; overflow: visible !important;
    }
    #blocklyDiv {
        position: relative !important; width: 100% !important;
        height: 500px !important; left: 0 !important;
        top: 0 !important; margin-top: 10px;
    }
    #ad-container {
        width: 100% !important; position: relative !important;
        right: auto !important; bottom: auto !important;
        border-left: none !important; box-shadow: none !important;
        margin-top: 20px;
    }
}	
</style>
</head>
<body>

<div id="leftPanel">
    <div class="guest-badge">👤 遊客體驗模式　<?php echo htmlspecialchars($mission_desc); ?>　　<a href="#" onclick="clearGuestProgress()" style="font-size:12px; color:#d9534f;">清除進度</a></div>


    <div id="levelHeader">
      <h3 id="levelTitle">Loading...</h3>
        <div id="blockCount">
          已使用積木：
          <span id="blockCountValue" style="font-weight: bold;">0</span> / 
          <span id="maxBlocksValue" style="font-weight: bold;">∞</span>
        </div>      
    </div>
  <div id="levelSelector" style="margin-bottom: 10px;"></div>
  <div id="map"></div>

  <div id="levelInfo">
    <div id="goalText"></div>
    <div id="status"></div>
  </div>

  <button id="runBtn" onclick="runCode()">▶ 執行程式</button>
  <button id="resetBtn" onclick="resetLevel()">🔄 重置</button>
</div>

<div id="blocklyDiv"></div>

<script src="blocks.js"></script>
<script src="generator.js"></script>
<script src="game.js"></script>

<script>
window.onload = () => {
    // 確保 game.js 載入後執行繪製按鈕
    if (typeof generateLevelButtons === 'function') {
        generateLevelButtons();
    }
    // 載入初始關卡
    if (typeof loadLevel === 'function') {
        loadLevel(window.initialLevel);
    }
};
</script>

<div id="ad-container" style="position: fixed; bottom: 0; right: 0; width: 50%; height: 100px; z-index: 9999; background-color: #f0f0f0; display: flex; justify-content: center; align-items: center; border-top: 1px solid #ccc; border-left: 1px solid #ccc; box-shadow: -2px 0 5px rgba(0,0,0,0.1);">
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8589499970602733" crossorigin="anonymous"></script>
    <ins class="adsbygoogle" style="display:block; width: 100%; height: 100%;" data-ad-client="ca-pub-8589499970602733" data-ad-slot="7661187881" data-ad-format="horizontal" data-full-width-responsive="true"></ins>
    <script>(adsbygoogle = window.adsbygoogle || []).push({});</script>
</div>
</body>
</html>