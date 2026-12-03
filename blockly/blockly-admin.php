<?php
require_once("../db.php");  
$conn->set_charset("utf8");

// -------------------- 新增關卡 --------------------
if (isset($_POST['create_level'])) {
    // 新增關卡時，自動取目前最大的 sort_order + 10，讓新關卡預設排在最後
    $resOrder = $conn->query("SELECT MAX(sort_order) as max_so FROM blockly_levels");
    $rowOrder = $resOrder->fetch_assoc();
    $nextOrder = ((int)$rowOrder['max_so']) + 10;

    $conn->query("INSERT INTO blockly_levels 
        (title, description, sort_order, start_x, start_y, start_dir, target_x, target_y, max_blocks, toolbox_xml, item) 
        VALUES ('新關卡', '請編輯描述', $nextOrder, 0, 0, 0, 1, 0, 10, '<xml></xml>', '{}')");
    $newId = $conn->insert_id;
    header("Location: ?id=$newId");
    exit;
}

// -------------------- 刪除關卡 --------------------
if (isset($_POST['delete_level'])) {
    $id = (int)$_POST['id'];
    $conn->query("DELETE FROM blockly_level_safe_tiles WHERE level_id=$id");
    $conn->query("DELETE FROM blockly_levels WHERE id=$id");
    header("Location: ?");
    exit;
}

// -------------------- 儲存更新 --------------------
if (isset($_POST['save_level'])) {
    $id = (int)$_POST['id'];
    $sort_order = (int)$_POST['sort_order']; // 接收排序權重
    $title = $conn->real_escape_string($_POST['title']);
    $description = $conn->real_escape_string($_POST['description']);
    $start_x = (int)$_POST['start_x'];
    $start_y = (int)$_POST['start_y'];
    $start_dir = (int)$_POST['start_dir'];
    $target_x = (int)$_POST['target_x'];
    $target_y = (int)$_POST['target_y'];
    $max = (int)$_POST['maxBlocks'];
    $toolbox_xml = $conn->real_escape_string($_POST['toolbox_xml']);

    // 儲存 item JSON
    $itemArr = [];
    if (!empty($_POST['item_data'])) {
        $itemArr = json_decode($_POST['item_data'], true);
    }
    $itemJson = json_encode(["items" => $itemArr], JSON_UNESCAPED_UNICODE);

    $conn->query("UPDATE blockly_levels 
        SET title='$title', description='$description', sort_order=$sort_order,
            start_x=$start_x, start_y=$start_y, start_dir=$start_dir,
            target_x=$target_x, target_y=$target_y, 
            max_blocks=$max, toolbox_xml='$toolbox_xml', item='$itemJson'
        WHERE id=$id");

    // 儲存安全格
    $conn->query("DELETE FROM blockly_level_safe_tiles WHERE level_id=$id");
    if (!empty($_POST['safe'])) {
        foreach ($_POST['safe'] as $coord) {
            list($x,$y) = explode(',', $coord);
            $conn->query("INSERT INTO blockly_level_safe_tiles(level_id,x,y) VALUES($id,$x,$y)");
        }
    }
    echo "<div style='background:#dfd;padding:10px;border-left:5px solid #28a745;margin-bottom:10px;'>✅ 更新成功 (ID: $id, 權重: $sort_order)</div>";
}

// -------------------- 載入資料 (改用 sort_order 排序) --------------------
$levels = $conn->query("SELECT id, title, sort_order FROM blockly_levels ORDER BY sort_order ASC, id ASC");
$editId = isset($_GET['id']) ? (int)$_GET['id'] : 0;
$level = null;
$safe = [];
$items = [];

if ($editId > 0) {
    $res = $conn->query("SELECT * FROM blockly_levels WHERE id=$editId");
    $level = $res->fetch_assoc();

    $safeRes = $conn->query("SELECT x,y FROM blockly_level_safe_tiles WHERE level_id=".$editId);
    while($s = $safeRes->fetch_assoc()) $safe[$s['x'].','.$s['y']] = true;

    if (!empty($level['item'])) {
        $decoded = json_decode($level['item'], true);
        $items = $decoded['items'] ?? [];
    }
}

// -------------------- 可選積木列表 --------------------
$blocksList = [
    "controls_repeat_ext" => "重複",
	"repeat_while" => "迴圈：當 (While)",     
    "repeat_until" => "迴圈：直到 (Until)",  
	"check_path" => "如果 有路", 	
    "move_forward" => "前進",
    "turn_left" => "左轉",
    "turn_right" => "右轉",
    "move_right" => "右移",
    "move_left" => "左移",
    "move_up" => "上移",
    "move_down" => "下移",
    "math_number" => "數字",
    "controls_if" => "條件判斷",
	"is_at_goal" => "感測：到達終點",
	"is_path_ahead" => "感測：前方有路",
    "logic_compare" => "比較",
    "collect_red" => "採集紅水晶",
    "collect_blue" => "採集藍水晶"    
];
?>
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Blockly 關卡後台 - 排序加強版</title>
<style>
/* 基礎頁面樣式 */
body { font-family: "Microsoft JhengHei", sans-serif; padding: 20px; background: #f4f4f4; color: #333; }
.header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; border-bottom: 2px solid #007bff; padding-bottom: 10px; }
.header h1 { margin: 0; color: #007bff; font-size: 24px; }

/* 按鈕樣式 */
.btn { text-decoration: none; padding: 8px 15px; border-radius: 5px; background: #6c757d; color: white; font-size: 14px; border: none; cursor: pointer; display: inline-block; margin-left: 5px; }
.btn:hover { background: #5a6268; }
.btn-primary { background: #007bff; }
.btn-create { background: #28a745; color:white; }

/* 容器與標籤 */
.card { background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
.form-group { margin-bottom: 15px; }
.label-tag { background: #eee; padding: 2px 8px; border-radius: 4px; font-size: 13px; font-weight: bold; }

/* ✨ 新增：並排佈局容器 */
.editor-container {
    display: flex;
    gap: 30px;              /* 地圖與工具箱之間的間距 */
    align-items: flex-start;
    margin-top: 15px;
}

/* ✨ 新增：左側地圖區塊 */
.map-section {
    flex-shrink: 0;         /* 防止地圖被擠壓變形 */
}

/* ✨ 新增：右側工具箱區塊 */
.toolbox-section {
    flex-grow: 1;           /* 佔滿右側剩餘空間 */
    background: #fff;
    padding: 15px;
    border: 1px solid #ddd;
    border-radius: 8px;
    min-width: 400px;       /* 確保右側有足夠寬度顯示 XML */
}

/* 網格樣式 */
.grid {
    display: grid;
    grid-template-columns: repeat(15, 30px);
    gap: 2px;
    margin-top: 5px;
}
.tile {
    width: 30px; height: 30px;
    border: 1px solid #ccc;
    text-align: center;
    font-size: 10px;
    cursor: pointer;
    position: relative;
    user-select: none;
    background: #fff;
    color: #999;
}
.tile.safe { background: #90ee90; border-color: #28a745; color: #000; }
.tile span.item-icon { pointer-events: none; }
.tile span.item-count { pointer-events: none; font-weight: bold; }

/* 積木選擇與文字區樣式 */
.toolbox-blocks { 
    display: flex; 
    flex-wrap: wrap; 
    gap: 10px; 
    background: #f9f9f9; 
    padding: 10px; 
    border: 1px solid #ddd;
    margin-bottom: 10px;
}
.toolbox-blocks label { display: flex; align-items: center; gap: 3px; cursor: pointer; }

/* 調整 XML 文字區高度以填滿右側空間 */
textarea#toolbox_xml {
    width: 100%; 
    height: 250px;           /* 增加高度，方便在大空間閱讀 XML */
    font-family: monospace; 
    font-size: 12px;
    padding: 10px;
    box-sizing: border-box;
    border: 1px solid #ccc;
}
</style>
<script>
let itemData = <?= json_encode($items, JSON_UNESCAPED_UNICODE) ?> || [];
let selectedItemType = 'red';

window.addEventListener('DOMContentLoaded', () => {
  bindTileEvents();
  renderItems();
  syncHiddenField();
});

function bindTileEvents() {
  document.querySelectorAll('.tile').forEach(tile => {
    tile.addEventListener('click', (e) => {
      if (e.button !== 0) return;
      const cb = tile.querySelector('input[type=checkbox]');
      if (!cb) return;
      cb.checked = !cb.checked;
      tile.classList.toggle('safe', cb.checked);
    });

    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const coord = tile.dataset.coord;
      if (!coord) return;
      const [x,y] = coord.split(',').map(Number);
      showItemMenu(e.pageX, e.pageY, x, y);
    });
  });
}

function renderItems() {
  document.querySelectorAll('.tile').forEach(tile=>{
    tile.querySelectorAll('span.item-icon, span.item-count').forEach(el=>el.remove());
  });

  (itemData || []).forEach(it=>{
    const tileId = 't<?= $editId ?>_' + it.x + '_' + it.y;
    const tile = document.getElementById(tileId);
    if (!tile) return;

    const spIcon = document.createElement('span');
    spIcon.className = 'item-icon';
    spIcon.textContent = it.type === 'red' ? '🔴' : '🔵';
    spIcon.style.position = 'absolute';
    spIcon.style.left = '5px';
    spIcon.style.top = '3px';
    spIcon.style.fontSize = '18px';
    tile.appendChild(spIcon);

    if (it.count && it.count > 1) {
      const sp = document.createElement('span');
      sp.className = 'item-count';
      sp.textContent = it.count;
      sp.style.position = 'absolute';
      sp.style.right = '2px';
      sp.style.bottom = '1px';
      sp.style.fontSize = '11px';
      sp.style.background = 'rgba(255,255,255,0.8)';
      sp.style.padding = '0 2px';
      tile.appendChild(sp);
    }
  });
  syncHiddenField();
}

function syncHiddenField() {
  const h = document.getElementById('item_data');
  if (h) h.value = JSON.stringify(itemData || []);
}

function showItemMenu(pageX, pageY, gx, gy) {
  const old = document.getElementById('itemMenu');
  if (old) old.remove();

  const menu = document.createElement('div');
  menu.id = 'itemMenu';
  menu.style.position = 'absolute';
  menu.style.left = pageX + 'px';
  menu.style.top = pageY + 'px';
  menu.style.background = '#fff';
  menu.style.border = '1px solid #ccc';
  menu.style.padding = '6px';
  menu.style.zIndex = 9999;
  menu.style.boxShadow = '0 2px 8px rgba(0,0,0,0.2)';
  menu.innerHTML = `
    <div style="padding:4px; border-bottom:1px solid #eee"><strong>座標 (${gx},${gy})</strong></div>
    <div style="cursor:pointer;padding:6px" onclick="menuAction_setItem(${gx},${gy},'red')">🔴 放置紅水晶</div>
    <div style="cursor:pointer;padding:6px" onclick="menuAction_setItem(${gx},${gy},'blue')">🔵 放置藍水晶</div>
    <div style="cursor:pointer;padding:6px" onclick="menuAction_editCount(${gx},${gy})">✏️ 設定數量</div>
    <div style="cursor:pointer;padding:6px;color:#d9534f" onclick="menuAction_remove(${gx},${gy})">❌ 刪除物品</div>
  `;
  document.body.appendChild(menu);
  setTimeout(()=>{ document.addEventListener('click', () => menu.remove(), { once:true }); }, 10);
}

function menuAction_setItem(x,y,type) {
  const idx = itemData.findIndex(it => it.x===x && it.y===y);
  if (idx >= 0) itemData[idx].type = type;
  else itemData.push({ type, x, y, count: 1 });
  renderItems();
}

function menuAction_editCount(x,y) {
  const idx = itemData.findIndex(it => it.x===x && it.y===y);
  let cur = (idx >= 0) ? itemData[idx].count : 1;
  const v = prompt('請輸入物品數量：', cur);
  if (v !== null && !isNaN(v) && Number(v) > 0) {
    if (idx >= 0) itemData[idx].count = parseInt(v);
    else itemData.push({ type: selectedItemType, x, y, count: parseInt(v) });
    renderItems();
  }
}

function menuAction_remove(x,y) {
  itemData = itemData.filter(it => !(it.x===x && it.y===y));
  renderItems();
}

function updateToolboxXML() {
    const checkboxes = document.querySelectorAll('.block-checkbox');
    let xml = '<xml>';
    checkboxes.forEach(cb => {
        if(cb.checked){
            const type = cb.value;
            if (type === 'controls_repeat_ext') {
                xml += `\n  <block type="controls_repeat_ext">\n    <value name="TIMES">\n      <shadow type="math_number">\n        <field name="NUM">3</field>\n      </shadow>\n    </value>\n  </block>`;
            } else {
                xml += `\n  <block type="${type}"></block>`;
            }
        }
    });
    xml += '\n</xml>';
    document.getElementById('toolbox_xml').value = xml;
}
</script>
</head>
<body>

<div class="header">
    <h1>📦 Blockly 關卡管理系統</h1>
    <div>
        <a href="blockly-admin.php" class="btn btn-primary">⚙️ 管理關卡</a>
        <a href="admin_mission.php" class="btn">⚙️ 管理任務</a>
        <a href="blockly_mission_list.php" class="btn">⚙️ 任務列表</a>
		<a href="admin_progress.php" class="btn">⚙️ 進度監控</a>
        <a href="index.php" class="btn" style="background:#5bc0de">⬅️ 回遊戲首頁</a>
    </div>
</div>

<div class="card" style="margin-bottom:20px; display:flex; align-items:center; gap:20px;">
    <form method="GET" style="margin:0;">
        <span class="label-tag">切換關卡：</span>
        <select name="id" onchange="this.form.submit()" style="padding:5px; border-radius:4px;">
            <option value="">-- 請選擇關卡 (依排序權重) --</option>
            <?php while($lv = $levels->fetch_assoc()): ?>
            <option value="<?= $lv['id']; ?>" <?= $editId == $lv['id'] ? 'selected' : '' ?>>
                [排序:<?= $lv['sort_order']; ?>] #<?= $lv['id']; ?> - <?= htmlspecialchars($lv['title']); ?>
            </option>
            <?php endwhile; ?>
        </select>
    </form>

    <form method="POST" style="margin:0;">
        <button type="submit" name="create_level" class="btn btn-create">➕ 新增關卡 (自動排序至最後)</button>
    </form>
</div>

<?php if ($level): ?>
<div class="card">
    <form method="post">
    <input type="hidden" name="id" value="<?= $level['id']; ?>">

    <div style="border-bottom:1px solid #eee; padding-bottom:10px; margin-bottom:20px; display:flex; justify-content:space-between; align-items:center;">
        <h3 style="margin:0;">編輯關卡：#<?= $level['id']; ?> - <?= htmlspecialchars($level['title']); ?></h3>
        <div>
            <span class="label-tag">排序權重：</span>
            <input type="number" name="sort_order" value="<?= $level['sort_order']; ?>" style="width:70px; padding:4px;" title="數字越小越前面">
        </div>
    </div>

    <div class="form-group">
        標題: <input name="title" value="<?= $level['title']; ?>" style="width:250px; padding:4px;">
        &nbsp;&nbsp;
        描述: <input name="description" value="<?= $level['description']; ?>" style="width:400px; padding:4px;">
    </div>

    <div class="form-group">
        <span class="label-tag">起點位置</span> 
        X <input size="2" name="start_x" value="<?= $level['start_x']; ?>"> 
        Y <input size="2" name="start_y" value="<?= $level['start_y']; ?>">
        &nbsp;&nbsp;
        方向:
        <select name="start_dir">
          <option value="0" <?= $level['start_dir']==0?'selected':'' ?>>上 (↑)</option>
          <option value="1" <?= $level['start_dir']==1?'selected':'' ?>>右 (→)</option>
          <option value="2" <?= $level['start_dir']==2?'selected':'' ?>>下 (↓)</option>
          <option value="3" <?= $level['start_dir']==3?'selected':'' ?>>左 (←)</option>
        </select>
        &nbsp;&nbsp;&nbsp;&nbsp;
        <span class="label-tag">終點目標</span>
        X <input size="2" name="target_x" value="<?= $level['target_x']; ?>"> 
        Y <input size="2" name="target_y" value="<?= $level['target_y']; ?>">
    </div>

    <div class="form-group">
        最多可使用積木數: <input type="number" name="maxBlocks" value="<?= $level['max_blocks']; ?>" style="width:60px;">
    </div>

    <div style="background:#fff3cd; padding:10px; border-radius:5px; margin-bottom:15px;">
        <strong>💡 操作提示：</strong><br>
        1. 點擊網格切換「安全路徑」(綠色)。<br>
        2. 在網格上點擊<strong>右鍵</strong>可以放置或刪除水晶物品。
    </div>

	<div class="form-group">
		<strong>🪨 採集物品預設：</strong>
		<label><input type="radio" name="item_type" value="red" checked onclick="selectedItemType='red'">🔴 紅水晶</label>
		<label><input type="radio" name="item_type" value="blue" onclick="selectedItemType='blue'">🔵 藍水晶</label>
		<input type="hidden" name="item_data" id="item_data" value='<?= htmlspecialchars(json_encode($items, JSON_UNESCAPED_UNICODE)); ?>'>
	</div>

	<div class="editor-container">
		
		<div class="map-section">
			<strong>🗺️ 安全格與採集物品地圖</strong><br>
			<div class="grid">
				<?php
				for($y=5; $y>=-5; $y--):
					for($x=-7;$x<=7;$x++):
						$coord="$x,$y";
						$checked = isset($safe[$coord]);
						$tid="t{$editId}_{$x}_{$y}";
						$cid="c{$editId}_{$x}_{$y}";
				?>
				<div id="<?= $tid ?>" class="tile <?= $checked ? 'safe' : '' ?>" data-coord="<?= $x . ',' . $y ?>">
					<?= $x . "," . $y ?>
					<input type="checkbox" style="display:none" id="<?= $cid ?>" name="safe[]" value="<?= $coord ?>" <?= $checked ? 'checked' : '' ?>>
				</div>
				<?php endfor; endfor; ?>
			</div>
		</div>

		<div class="toolbox-section">
			<strong>🧩 積木工具箱 (Toolbox XML)</strong><br>
			<div class="toolbox-blocks" style="margin-top: 10px; margin-bottom: 10px;">
			<?php
			$currentXml = $level['toolbox_xml'];
			foreach($blocksList as $type=>$label):
				$checked = strpos($currentXml, "type=\"$type\"")!==false ? "checked" : "";
			?>
			<label>
				<input type="checkbox" class="block-checkbox" value="<?= $type ?>" <?= $checked ?> onchange="updateToolboxXML()">
				<?= $label ?>
			</label>
			<?php endforeach; ?>
			</div>
			<textarea id="toolbox_xml" name="toolbox_xml"><?= htmlspecialchars($level['toolbox_xml']); ?></textarea>
		</div>

	</div>
    <div style="margin-top:20px; border-top:1px solid #eee; padding-top:20px;">
        <button type="submit" name="save_level" class="btn btn-create" style="padding:10px 30px; font-size:16px;">💾 儲存所有變更</button>
        &nbsp;&nbsp;
        <button type="submit" name="delete_level" class="btn" style="background:#d9534f" onclick="return confirm('警告！此操作無法復原，確定要刪除整個關卡？')">
        ❌ 刪除關卡
        </button>
    </div>
    </form>
</div>

<?php else: ?>
<div class="card" style="text-align:center; padding:50px; color:#666;">
    <h3>👋 您好！請從上方選單選擇關卡進行編輯，或點擊「新增關卡」按鈕。</h3>
</div>
<?php endif; ?>

</body>
</html>