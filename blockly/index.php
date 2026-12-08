<?php
session_start();
require_once("../db.php");  
$conn->set_charset("utf8mb4");

$user_id = $_SESSION['n_login'] ?? 0;



// --- 1. 接收網址參數 ---
$mission_id = isset($_GET['mission_id']) ? intval($_GET['mission_id']) : 0;
$req_level_id = isset($_GET['id']) ? intval($_GET['id']) : 0; // JS 跳轉時指定的下一關 ID

// 如果未登入，跳轉至訪客頁面
if(!$user_id){
    header('Location: guest_game.php?mission_id='.$mission_id);
    exit;
}

$levels_block = [];
$mission_title = "全部關卡";
$mission_desc = "挑戰所有主線關卡！";

if ($mission_id === 0) {
    // === 模式 A：主線模式 ===
    $sql_levels = "SELECT id, title, sort_order FROM blockly_levels ORDER BY sort_order ASC, id ASC";
    $res_levels = $conn->query($sql_levels);
    
    while($row = $res_levels->fetch_assoc()){
        $levelId = intval($row['id']);
        $allpass_status = 0; 
        
        $sql_unlock = "SELECT allpass FROM blockly_unlock WHERE user_id=$user_id AND level=$levelId AND mission=0 LIMIT 1";
        $res_unlock = $conn->query($sql_unlock);
        if($res_unlock && $r2 = $res_unlock->fetch_assoc()){
            $allpass_status = intval($r2['allpass']) + 1; 
        }

        $levels_block[] = [
            'id' => $levelId,
            'title' => $row['title'],
            'status' => $allpass_status
        ];
    }
} else {
    // === 模式 B：特殊任務模式 ===
    $sql_m = "SELECT * FROM blockly_mission WHERE id = $mission_id";
    $res_m = $conn->query($sql_m);
    
    if ($res_m && $row_m = $res_m->fetch_assoc()) {
        $mission_title = $row_m['title'];
        $mission_desc = $row_m['description'];
        $target_levels = json_decode($row_m['levels_json'], true);
        
        if (is_array($target_levels)) {
            foreach ($target_levels as $lid) {
                $lid = intval($lid);
                $allpass_status = 0;
                
                // 讀取這名玩家在「這個任務中」的成績
                $sql_unlock = "SELECT allpass FROM blockly_unlock WHERE user_id=$user_id AND level=$lid AND mission=$mission_id LIMIT 1";
                $res_unlock = $conn->query($sql_unlock);
                if($res_unlock && $r2 = $res_unlock->fetch_assoc()){
                    $allpass_status = intval($r2['allpass']) + 1;
                }

                // 抓取關卡名稱供 UI 顯示
                $title = "Level $lid";
                $res_t = $conn->query("SELECT title FROM blockly_levels WHERE id=$lid");
                if ($res_t && $rt = $res_t->fetch_assoc()) {
                    $title = $rt['title'];
                }

                $levels_block[] = [
                    'id' => $lid,
                    'title' => $title,
                    'status' => $allpass_status
                ];
            }
        }
    } else {
        // 任務不存在，強制導回主線
        header("Location: index.php");
        exit;
    }
}

// --- 2. 決定初始載入哪一關 ---
$initialLevel = 0;

if (count($levels_block) > 0) {
    // 預設找第一個還沒破的關卡
    $initialLevel = $levels_block[0]['id']; 
    foreach ($levels_block as $index => $lv) {
        if ($lv['status'] < 2) {
            $initialLevel = $lv['id'];
            break; 
        }
        $initialLevel = $lv['id']; // 如果都全破了，停在最後一關
    }
}

// ✨ 核心防禦：如果網址有明確指定 id (例如 JS 剛剛跳轉過來)，優先聽網址的
if ($req_level_id > 0) {
    foreach($levels_block as $lv) {
        if($lv['id'] == $req_level_id) { 
            $initialLevel = $req_level_id; 
            break; 
        }
    }
}

// 檢查是否全破
$allCleared = count($levels_block) > 0 && 
              array_reduce($levels_block, fn($ok, $l) => $ok && $l['status'] === 2, true);

// --- 3. 讀取玩家的角色行走圖 ---
$playerIcon = 'img/Actor1.png'; // 預設圖
$playerIconNum = 0;             // 預設第 0 張

$uid = intval($user_id);
// ⚠️ 請確認 mined_player_position 的玩家編號欄位名稱是 user_id（如果不是，請改成實際欄位名，例如 id 或 player_id）
$sql_icon = "SELECT icon, icon_num FROM mined_player_position WHERE user_id = $uid LIMIT 1";
$res_icon = $conn->query($sql_icon);

if ($res_icon && $row_icon = $res_icon->fetch_assoc()) {
    if (!empty($row_icon['icon'])) {      
        // 💡 如果資料庫只存檔名（如 Actor1.png），請改用下面這行：
         $playerIcon = '../dig/' . $row_icon['icon'];
    }
    $playerIconNum = intval($row_icon['icon_num']);
}
?>

<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>Blockly 闖關 - <?php echo htmlspecialchars($mission_title); ?></title>
<script src="https://unpkg.com/blockly@12.3.1/blockly.min.js"></script>
<script>
  // 傳遞資料給 game.js
  window.levels_block = <?php echo json_encode($levels_block, JSON_UNESCAPED_UNICODE); ?>;
  window.initialLevel = <?php echo $initialLevel; ?>;
  window.currentMissionId = <?php echo $mission_id; ?>; // 讓 game.js 知道現在是不是任務模式
  window.isGuest = false;
  window.playerIcon = <?php echo json_encode($playerIcon, JSON_UNESCAPED_UNICODE); ?>;
  window.playerIconNum = <?php echo $playerIconNum; ?>;  
</script>
<link rel="stylesheet" href="style.css?v=2026">
</head>
<body>

<div id="leftPanel">
	<div style="border-bottom:1px solid #ddd; margin-bottom:10px; padding-bottom:10px;">

		<div style="display:flex; align-items:center;">
			
			<div style="flex:1; text-align:left;">
				<h2 style="margin:0; color:#007bff;">
					<?php echo htmlspecialchars($mission_title); ?>
				</h2>
			</div>

			<div style="flex:1; text-align:center;">
				<h3 id="levelTitle" style="margin:0;">載入中...</h3>
			</div>

			<div style="flex:1; text-align:right;" id="blockCount">
				已使用積木：
				<span id="blockCountValue" style="font-weight:bold;">0</span> /
				<span id="maxBlocksValue" style="font-weight:bold;">∞</span>
			</div>

		</div>


	</div>

    <?php if ($allCleared): ?>
    <div style="position:absolute; top:50%; left:200px;background-color: gold; color: #222; font-weight: bold; padding: 10px; text-align: center; border-radius: 8px; margin-bottom: 10px; font-size: 18px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); z-index: 9999;">
        🎉 恭喜！您已經完成此階段所有關卡！🎉 <!--<a download href='../type/tool/key.bat' style="text-decoration:none;">🔑</a>-->
    </div>
    <?php endif; ?>   
  
    <div id="levelSelector" style="margin-bottom: 10px;"></div>
    <div id="map"></div>

	<div id="levelBar" style="position:absolute; top:90%; left:30px;width:700px;
		display:flex;
		align-items:center;
		justify-content:space-between;
		background:#f2f2f2;
		padding:10px 20px;
		border-radius:8px;
	">

		<!-- 左 -->
		<div style="flex:1; text-align:left;">
			<button id="runBtn" onclick="runCode()">▶ 執行程式</button>
			<button id="resetBtn" onclick="resetLevel()">🔄 重置</button>
		</div>
		<!-- 中 -->
		<div id="goalText" style="flex:1; text-align:center;"></div>
		
		<!-- 右 -->
		<div id="status" style="flex:1; text-align:right;"></div>

	</div>
</div>

<div id="blocklyDiv"></div>

<script src="blocks.js"></script>
<script src="generator.js"></script>
<script src="game.js?v=20261204-2"></script>

<script>
window.onload = () => {
    if (typeof generateLevelButtons === 'function') {
        generateLevelButtons();
    }
    if (typeof loadLevel === 'function') {
        loadLevel(window.initialLevel);
    }
};
</script>
</body>
</html>