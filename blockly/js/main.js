// main.js
let spriteX = 100, spriteY = 100;
const sprite = document.getElementById("cat");

function updateSpritePosition() {
  sprite.style.left = spriteX + "px";
  sprite.style.top = spriteY + "px";
}

// 移動積木會呼叫此函式
function moveSprite(step) {
  spriteX += step;  // 只改左右位置
  updateSpritePosition();
}

