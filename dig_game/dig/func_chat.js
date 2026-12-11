// 送全服廣播訊息
function sendBroadcastMessage(userId, message) {
  socket.emit('chat_broadcast', { userId, message });
}

// 送私人訊息
function sendPrivateMessage(fromUserId, toUserId, message) {
  socket.emit('chat_private', { fromUserId, toUserId, message });
}

// 接收聊天訊息（用於頭上泡泡）
socket.on('chat_message', (data) => {
  // 廣播或對方發私訊，才更新泡泡
  if (data.type === 'broadcast' || data.type === 'private') {
    const displayName = players[data.from]?.name || data.name || data.from;
    messages[data.from] = {
      message: data.message,
      time: Date.now()
    };
    drawMap(); // 立即更新畫面（顯示頭上泡泡）
  }

  // 額外顯示在聊天室視窗
  if (data.type === 'broadcast') {
    appendMessage(`${data.name}: ${data.message}`);
  } else if (data.type === 'private') {
    appendMessage(`(私訊) ${data.name} 對你說：${data.message}`);
  } else if (data.type === 'private_self') {
    const toName = players[data.to]?.name || `#${data.to}`;
    appendMessage(`(私訊) 你對 ${toName} 說：${data.message}`);
  }
});


// 接收私人訊息（掉寶或其他）
let refreshInventoryTimer = null;

socket.on('chat_private', ({ fromUserId, toUserId, message }) => {
  if (String(toUserId) === String(userId)) {
    appendMessage(`${message}`);

    if (refreshInventoryTimer) clearTimeout(refreshInventoryTimer);
    refreshInventoryTimer = setTimeout(() => {
      refreshInventory();
      refreshInventoryTimer = null;
    }, 300);
  }
});



//對話相關的function

function drawBubble(msg, dx, dy) {
  const x = dx * TILE_SIZE;
  const y = dy * TILE_SIZE;

  const radius = 8;
  const tailHeight = 10;
  const tailWidth = 12;
  const paddingX = 10;
  const paddingY = 6;
  const lineHeight = 18;
  const maxWidth = 200;  // 泡泡最大寬度（避免太寬）

  // 先用臨時 Canvas 測量字串寬度跟分行
  ctx.font = "14px sans-serif";
  
  // 用這個函式回傳換行後的文字陣列
  const lines = getWrappedLines(ctx, msg, maxWidth - 2 * paddingX);

  // 泡泡寬度 = 取最大行寬 + 左右 padding
  let bubbleWidth = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > bubbleWidth) bubbleWidth = w;
  }
  bubbleWidth += 2 * paddingX;

  // 泡泡高度 = 行數 * 行高 + 上下 padding
  const bubbleHeight = lines.length * lineHeight + 2 * paddingY;

  const bubbleX = x + TILE_SIZE / 2 - bubbleWidth / 2;
  const bubbleY = y - bubbleHeight - tailHeight-30;

  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.strokeStyle = "black";
  ctx.lineWidth = 2;

  // 畫圓角矩形氣泡
  ctx.beginPath();
  ctx.moveTo(bubbleX + radius, bubbleY);
  ctx.lineTo(bubbleX + bubbleWidth - radius, bubbleY);
  ctx.quadraticCurveTo(bubbleX + bubbleWidth, bubbleY, bubbleX + bubbleWidth, bubbleY + radius);
  ctx.lineTo(bubbleX + bubbleWidth, bubbleY + bubbleHeight - radius);
  ctx.quadraticCurveTo(bubbleX + bubbleWidth, bubbleY + bubbleHeight, bubbleX + bubbleWidth - radius, bubbleY + bubbleHeight);

  // 三角形尾巴
  ctx.lineTo(bubbleX + bubbleWidth / 2 + tailWidth / 2, bubbleY + bubbleHeight);
  ctx.lineTo(bubbleX + bubbleWidth / 2, bubbleY + bubbleHeight + tailHeight);
  ctx.lineTo(bubbleX + bubbleWidth / 2 - tailWidth / 2, bubbleY + bubbleHeight);

  ctx.lineTo(bubbleX + radius, bubbleY + bubbleHeight);
  ctx.quadraticCurveTo(bubbleX, bubbleY + bubbleHeight, bubbleX, bubbleY + bubbleHeight - radius);
  ctx.lineTo(bubbleX, bubbleY + radius);
  ctx.quadraticCurveTo(bubbleX, bubbleY, bubbleX + radius, bubbleY);
  ctx.closePath();

  ctx.fill();
  ctx.stroke();

  // 文字
  ctx.fillStyle = "black";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], bubbleX + bubbleWidth / 2, bubbleY + paddingY + i * lineHeight + lineHeight / 2);
  }
}

//對話相關的function
function getWrappedLines(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (let i = 0; i < text.length; i++) {
    let testLine = line + text[i];
    let width = ctx.measureText(testLine).width;
    if (width > maxWidth && line !== "") {
      lines.push(line);
      line = text[i];
    } else {
      line = testLine;
    }
  }
  lines.push(line);
  // 限制最大行數3行，超過加...
  const maxLines = 3;
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -3) + "...";
  }
  return lines;
}