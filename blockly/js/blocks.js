// blocks.js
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

// generators.js 的程式可以合併到 blocks.js 內
Blockly.JavaScript['move_steps'] = function(block) {
  var steps = block.getFieldValue('STEPS');
  return `moveSprite(${steps});\n`;  // 會呼叫 main.js 的 moveSprite
};
