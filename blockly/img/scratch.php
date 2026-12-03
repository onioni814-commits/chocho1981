<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<title>Scratch 風格 Blockly Editor</title>

<script src="https://unpkg.com/blockly@^10.0.0/blockly.min.js"></script>
<script src="https://unpkg.com/blockly@^10.0.0/javascript_compressed.js"></script>

<style>
body { margin:0; font-family:"Noto Sans TC", sans-serif; background:#e0e0e0; }

/* Header */
.header { background:#4C97FF; color:#fff; padding:10px 15px; font-size:20px; font-weight:bold; }

/* Toolbar */
.toolbar { background:#EAF4FF; padding:8px; border-bottom:2px solid #4C97FF; display:flex; gap:10px; }
.toolbar button {
    background:#FFBF00; border:none; padding:8px 14px;
    border-radius:8px; cursor:pointer; font-size:14px; font-weight:bold;
}
.toolbar button:hover { background:#FF9F00; }

/* Layout */
.container { display:flex; height:calc(100vh - 90px); border-top:2px solid #ddd; }

/* Blockly workspace */
#blocklyArea { width:70%; background:#fff; }

/* Scratch Style Stage */
#stageArea {
    width:30%; background:#CCCCCC;
    border-left:2px solid #aaa; display:flex; flex-direction:column;
}

/* Stage Window */
#stage {
    flex:1;
    background:#BFBFBF;
    border:5px solid #eee;
    margin:10px;
    position:relative;
    border-radius:10px;
    overflow:hidden;
}

/* Stage sprite */
.sprite {
    width:50px; height:50px;
    background:url('img/cat.svg') no-repeat center/contain;
    position:absolute;
    left:100px; top:100px;
}

/* Stage Grid */
#stage::before {
    content:"";
    position:absolute;
    width:100%; height:100%;
    background-image:linear-gradient(#ddd 1px, transparent 1px),
                      linear-gradient(90deg, #ddd 1px, transparent 1px);
    background-size:20px 20px;
    pointer-events:none;
}

</style>
</head>
<body>

<div class="header">Scratch Blockly Editor 🧱</div>

<div class="toolbar">
    <button onclick="saveBlocks()">💾 儲存</button>
    <button onclick="loadBlocks()">📂 載入</button>
    <button onclick="runCode()">▶️ 執行</button>
</div>

<div class="container">
    <div id="blocklyArea"></div>
    <div id="stageArea">
        <h3 style="padding-left:10px">舞台 Stage</h3>
        <div id="stage">
            <div class="sprite" id="cat"></div>
        </div>
        <div style="padding:10px;background:#fff;border-top:1px solid #ccc;">
            <button onclick="runCode()">▶️ 執行</button>
        </div>
    </div>
</div>

<script>
// 將 blocks.js 和 generators.js 的程式碼直接貼在這裡
// =================== 1. 積木定義 (blocks.js) ===================
Blockly.Blocks['move_steps'] = {
  init: function() {
    this.appendDummyInput()
        .appendField("移動")
        .appendField(new Blockly.FieldNumber(10, -999, 999, 1), "STEPS")
        .appendField("點");
    this.setPreviousStatement(true, null);
    this.setNextStatement(true, null);
    this.setColour(160);
    this.setTooltip("讓角色左右移動");
    this.setHelpUrl("");
  }
};

// =================== 2. 程式碼產生器 (Generator) ===================
Blockly.JavaScript['move_steps'] = function(block) {
  // 注意：我們使用 getFieldValue 來取得 FieldNumber 的值
  var steps = block.getFieldValue('STEPS');
  // 產生呼叫全域函式的程式碼
  return `moveSprite(${steps});\n`;
};


// ===== Blockly Workspace =====
let workspace = Blockly.inject('blocklyArea', {
    toolbox: `
    <xml>
      <category name="事件" colour="#FFBF00">
        <block type="controls_if"></block>
      </category>
      <category name="控制" colour="#FFAB19">
        <block type="controls_repeat_ext"></block>
        <block type="controls_if"></block>
      </category>
      <category name="動作" colour="#4C97FF">
        <block type="math_number"></block>
        <block type="move_steps"></block>
      </category>
      <category name="偵測" colour="#59C059">
        <block type="logic_compare"></block>
      </category>
      <category name="運算" colour="#0FBD8C">
        <block type="math_arithmetic"></block>
      </category>
      <category name="變數" custom="VARIABLE" colour="#FF8C1A"></category>
      <category name="外觀" colour="#9966FF">
        <block type="text"></block>
      </category>
      <category name="顯示" colour="#FF6699">
        <block type="text_print"></block>
      </category>
    </xml>`,
    trashcan: true,
    scrollbars: true
});

// ===== 儲存與載入 =====
function saveBlocks() {
    const xml = Blockly.Xml.workspaceToDom(workspace);
    const xmlText = Blockly.Xml.domToText(xml);
    fetch("save.php", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "user_id=1&xml=" + encodeURIComponent(xmlText)
    }).then(() => alert("✅ 已儲存"));
}

function loadBlocks() {
    const userId = 1;
    fetch(`load.php?user_id=${userId}`)
    .then(r => r.text())
    .then(xmlText => {
        if (xmlText) {
            const parser = new DOMParser();
            const xmlDom = parser.parseFromString(xmlText, "text/xml");
            Blockly.Xml.clearWorkspaceAndLoadFromXml(xmlDom.documentElement, workspace);
        }
    });
}




// =================== 3. 舞台控制 (main.js) ===================
let spriteX = 100, spriteY = 100; // 初始位置要與 CSS 吻合
const sprite = document.getElementById("cat");

function updateSpritePosition() {
  // 將數值轉換為帶有 "px" 單位字串，才能設定 CSS
  sprite.style.left = spriteX + "px";
  sprite.style.top = spriteY + "px";
}

// 移動積木會呼叫此函式 (在 runCode() 的 new Function() 中執行)
function moveSprite(step) {
  // 確保步數是數字，以防產生器輸出錯誤
  let numericStep = parseFloat(step); 
  if (isNaN(numericStep)) numericStep = 0;
  
  // 更新位置
  spriteX += numericStep;
  
  // 呼叫更新
  updateSpritePosition();
  console.log(`Cat moved. New X: ${spriteX}`); // 加入 Log 方便偵錯
}


// =================== 4. 執行程式碼 ===================
function runCode() {
  const code = Blockly.JavaScript.workspaceToCode(workspace);
  try {
    // 使用 new Function(code)() 來執行產生的 JavaScript 程式碼
    new Function(code)(); 
  } catch (e) {
    console.error("程式執行錯誤:", e);
    alert("程式執行錯誤：" + e);
  }
}

// 首次載入時，確保 sprite 的位置與 spriteX/spriteY 同步
updateSpritePosition();





</script>
</body>
</html>
