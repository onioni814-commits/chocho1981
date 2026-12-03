<?php
session_start();
require_once("../db.php");

// 1. 取得使用者 ID (用於判斷是否顯示管理員按鈕)
$user_id = $_SESSION['n_login'] ?? 0;
$is_admin = ($user_id == 213);
?>
<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<title>選擇挑戰任務</title>
<style>
  body { font-family: "Microsoft JhengHei", sans-serif; padding: 20px; background: #f0f2f5; }
  
  /* 卡片樣式 */
  .mission-card {
    background: white; padding: 20px; margin-bottom: 15px;
    border-radius: 8px; box-shadow: 0 2px 5px rgba(0,0,0,0.1);
  }

  /* 按鈕樣式 */
  .btn {
    display: inline-block; padding: 8px 15px; background: #007bff;
    color: white; text-decoration: none; border-radius: 5px; font-size: 14px;
    border: none; cursor: pointer;
  }
  .btn:hover { background: #0056b3; }
  
  /* 不同顏色的按鈕 (選用) */
  .btn-secondary { background: #6c757d; }
  .btn-secondary:hover { background: #5a6268; }
  .btn-admin { background: #17a2b8; }
  .btn-admin:hover { background: #138496; }

  /* ✨ 新增 Header 排版樣式 (Flexbox) */
  .header { 
      display: flex; 
      justify-content: space-between; 
      align-items: center; 
      margin-bottom: 20px; 
      border-bottom: 1px solid #eee; 
      padding-bottom: 10px; 
  }
  
  /* 按鈕群組容器 */
  .btn-group {
      display: flex;
      gap: 10px; /* 按鈕之間的間距 */
  }
</style>
</head>
<body>

<div class="header">
    <h1>🎯 特殊挑戰任務</h1>
    
    <div class="btn-group">
        <?php if ($is_admin): ?>
			<a href="blockly-admin.php" class="btn btn-secondary">⚙️ 管理關卡</a>
            <a href="admin_mission.php" class="btn btn-secondary">⚙️ 管理任務</a>
			<a href="blockly_mission_list.php" class="btn btn-admin">⚙️ 任務列表</a>
            <a href="admin_progress.php" class="btn btn-secondary">📊 進度監控</a>
        <?php endif; ?>
        
        <a href="index.php" class="btn btn-secondary">⬅️ 回遊戲首頁</a>
    </div>
</div>

<?php
$sql = "SELECT * FROM blockly_mission ORDER BY id ASC";
$res = $conn->query($sql);

if ($res && $res->num_rows > 0) {
    while ($row = $res->fetch_assoc()) {
        $mid = $row['id'];
        $levels = json_decode($row['levels_json']);
        $count = is_array($levels) ? count($levels) : 0;
        
        echo "<div class='mission-card'>";
        echo "<h3>" . htmlspecialchars($row['title']) . "</h3>";
        echo "<p>" . htmlspecialchars($row['description']) . "</p>";
        echo "<p style='color:#666; font-size:0.9em;'>包含關卡數：{$count} 關</p>";
        
        // 進入任務頁面
        echo "<a href='index.php?mission_id={$mid}' class='btn'>🔥 開始挑戰</a>";
        echo "</div>";
    }
} else {
    echo "<p style='text-align:center; color:#666;'>目前沒有特殊任務。</p>";
}
?>

</body>
</html>