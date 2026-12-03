

Blockly.JavaScript.forBlock['move_right'] = () => `await move(1,0);\n`;
Blockly.JavaScript.forBlock['move_left'] = () => `await move(-1,0);\n`;
Blockly.JavaScript.forBlock['move_up'] = () => `await move(0,1);\n`;
Blockly.JavaScript.forBlock['move_down'] = () => `await move(0,-1);\n`;
Blockly.JavaScript.forBlock['turn_left'] = () => `await turnLeft();\n`;
Blockly.JavaScript.forBlock['turn_right'] = () => `await turnRight();\n`;
Blockly.JavaScript.forBlock['move_forward'] = () => `await moveForward();\n`;
Blockly.JavaScript.forBlock['when_run'] = () => '';
Blockly.JavaScript.forBlock['collect_red'] = () => `await collectItem("red");\n`;
Blockly.JavaScript.forBlock['collect_blue'] = () => `await collectItem("blue");\n`;

Blockly.JavaScript.forBlock['is_at_goal'] = function(block) {
  var code = 'isAtGoal()'; 
  // 第二個參數是用來處理運算優先級，函式呼叫通常使用 ORDER_FUNCTION_CALL
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

// 前方是否有路
Blockly.JavaScript.forBlock['is_path_ahead'] = function(block) {
  var code = 'isPathAhead()';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

// generator.js 新增內容

// 產生 While 迴圈 (當...的時候)
Blockly.JavaScript.forBlock['repeat_while'] = function(block) {
  // 取得缺口裡的條件 (如果沒放，預設為 false)
  var argument0 = Blockly.JavaScript.valueToCode(block, 'BOOL', Blockly.JavaScript.ORDER_NONE) || 'false';
  var branch = Blockly.JavaScript.statementToCode(block, 'DO');
  
  // 翻譯成 while (條件) { ... }
  return 'while (' + argument0 + ') {\n' + branch + '}\n';
};

// 產生 Until 迴圈 (直到...為止)
Blockly.JavaScript.forBlock['repeat_until'] = function(block) {
  // 取得缺口裡的條件
  var argument0 = Blockly.JavaScript.valueToCode(block, 'BOOL', Blockly.JavaScript.ORDER_NONE) || 'false';
  var branch = Blockly.JavaScript.statementToCode(block, 'DO');
  
  // ✨ 重點：這裡要加驚嘆號 "!" 變成 while (!條件)
  return 'while (!' + argument0 + ') {\n' + branch + '}\n';
};

Blockly.JavaScript.forBlock['check_path'] = function(block) {
  var dropdown_dir = block.getFieldValue('DIR');
  var branch = Blockly.JavaScript.statementToCode(block, 'DO');
  // 呼叫 game.js 的新函式 checkPath(direction)
  return 'if (checkPath("' + dropdown_dir + '")) {\n' + branch + '}\n';
};
