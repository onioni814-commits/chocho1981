Blockly.Blocks['move_right'] = {
  init() {
    this.appendDummyInput().appendField("往右走一步");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(200);
  }
};


Blockly.Blocks['move_left'] = {
  init() {
    this.appendDummyInput().appendField("往左走一步");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(200);
  }
};


Blockly.Blocks['move_up'] = {
  init() {
    this.appendDummyInput().appendField("往上走一步");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(200);
  }
};


Blockly.Blocks['move_down'] = {
  init() {
    this.appendDummyInput().appendField("往下走一步");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(200);
  }
};

// 向前走一步
Blockly.Blocks['move_forward'] = {
  init() {
    this.appendDummyInput().appendField("向前走一步");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(200);
  }
};

// 向左轉 90 度
Blockly.Blocks['turn_left'] = {
  init() {
    this.appendDummyInput().appendField("向左轉");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(160);
  }
};

// 向右轉 90 度
Blockly.Blocks['turn_right'] = {
  init() {
    this.appendDummyInput().appendField("向右轉");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(160);
  }
};

Blockly.Msg["CONTROLS_REPEAT_TITLE"] = "重複 %1 次";
Blockly.Msg["CONTROLS_REPEAT_INPUT_DO"] = "執行";

Blockly.Blocks['when_run'] = {
  init() {
    this.appendDummyInput().appendField("當按下 ▶ 執行");
    this.setNextStatement(true);    // 可以接下去的積木
    this.setColour(120);
    this.setDeletable(false);       // 不可刪除
    this.setMovable(false);         // 不可移動
    this.setEditable(false);        // 不可編輯文字
  }
};

// 採集紅水晶
Blockly.Blocks['collect_red'] = {
  init() {
    this.appendDummyInput().appendField("採集紅水晶");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(60); // 紅色系
  }
};

// 採集藍水晶
Blockly.Blocks['collect_blue'] = {
  init() {
    this.appendDummyInput().appendField("採集藍水晶");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour(210); // 藍色系
  }
};

// blocks.js 

// 判斷：是否到達終點
Blockly.Blocks['is_at_goal'] = {
  init() {
    this.appendDummyInput().appendField("到達終點 🏁");
    this.setOutput(true, "Boolean"); // 這是一個會回傳 True/False 的積木
    this.setColour(210);
  }
};

// 判斷：前方是否有路
Blockly.Blocks['is_path_ahead'] = {
  init() {
    this.appendDummyInput().appendField("前方有路 🛣️");
    this.setOutput(true, "Boolean");
    this.setColour(210);
  }
};

// blocks.js 新增內容

// 1. 自訂：當...執行 (While)
Blockly.Blocks['repeat_while'] = {
  init: function() {
    this.appendValueInput("BOOL")
        .setCheck("Boolean")
        .appendField("當"); // 標籤文字
    this.appendDummyInput()
        .appendField("執行");
    this.appendStatementInput("DO")
        .setCheck(null);
    this.setPreviousStatement(true, null);
    this.setNextStatement(true, null);
    this.setColour(120); // 綠色
    this.setTooltip("當條件成立時，一直重複執行");
  }
};

// 2. 自訂：重複直到... (Until)
Blockly.Blocks['repeat_until'] = {
  init: function() {
    this.appendValueInput("BOOL")
        .setCheck("Boolean")
        .appendField("重複直到"); // 標籤文字
    this.appendStatementInput("DO")
        .setCheck(null);
    this.setPreviousStatement(true, null);
    this.setNextStatement(true, null);
    this.setColour(120); // 綠色
    this.setTooltip("一直重複執行，直到條件成立為止");
  }
};

Blockly.Blocks['check_path'] = {
  init: function() {
    this.appendDummyInput()
        .appendField("如果")          // 1️⃣ 第一段文字
        .appendField(new Blockly.FieldDropdown([ // 2️⃣ 中間放下拉選單
          ["前方","forward"], 
          ["左邊","left"], 
          ["右邊","right"],
          ["後方","backward"]
        ]), "DIR")
        .appendField("有路");         // 3️⃣ 第三段文字

    this.appendStatementInput("DO")
        .setCheck(null)
        .appendField("就執行");       // 建議：加個"就"字，語氣更連貫

    this.setPreviousStatement(true, null);
    this.setNextStatement(true, null);
    this.setColour(210);
    this.setTooltip("檢查指定方向是否有路");
  }
};