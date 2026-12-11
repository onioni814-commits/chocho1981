function findPath(start, goal) {	//路徑演算法
  const openSet = [start];
  const cameFrom = {};
  const gScore = { [key(start)]: 0 };
  const fScore = { [key(start)]: heuristic(start, goal) };
  const closedSet = new Set(); // 新增：紀錄已拜訪

  function key(pos) {
    return `${pos.x},${pos.y}`;
  }

  function heuristic(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); // 曼哈頓距離
  }

  while (openSet.length > 0) {
    openSet.sort((a, b) => fScore[key(a)] - fScore[key(b)]);
    const current = openSet.shift();
	const currentKey = key(current);
    if (closedSet.has(currentKey)) continue; // ⭐ 避免重複處理
    closedSet.add(currentKey);               // ⭐ 加入已處理清單
	
    if (current.x === goal.x && current.y === goal.y) {
      // 回溯路徑
      const path = [current];
      let k = key(current);
      while (cameFrom[k]) {
        path.unshift(cameFrom[k]);
        k = key(cameFrom[k]);
      }
      return path;
    }

    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 },
    ];

    for (const neighbor of neighbors) {
      const k = key(neighbor);
      if (!canMoveTo(neighbor.x, neighbor.y)) continue;
	  if (closedSet.has(k)) continue; // ⭐ 如果已拜訪，就跳過
      const tentativeG = gScore[key(current)] + 1;
      if (tentativeG < (gScore[k] || Infinity)) {
        cameFrom[k] = current;
        gScore[k] = tentativeG;
        fScore[k] = tentativeG + heuristic(neighbor, goal);
        if (!openSet.find(p => p.x === neighbor.x && p.y === neighbor.y)) {
          openSet.push(neighbor);
        }
      }
    }
  }

  return null; // 沒有路徑
}





// 顯示題目彈窗(以下是出題系統)
function showTypingModal(sub, sub_s = null) {
  document.getElementById("typingModal").style.display = "block";
  document.getElementById("typingAnswer").value = "";

  if (sub_s === null) {
    // 🟦 英文模式
	const e_sub = atob(sub);
    window.typingMode = "eng";
    window.correctAnswer = e_sub;
    document.getElementById("typingQuestion").className = "english-mode";
    document.getElementById("typingQuestion").innerHTML = e_sub;
  } else {
    // 🟥 注音模式
    window.typingMode = "zhuyin";
    window.correctAnswer = sub;
    document.getElementById("typingQuestion").className = "zhuyin-mode";

    const chars = sub.split("");
    const zhuyinList = sub_s.split(",");

    if (chars.length !== zhuyinList.length) {
      document.getElementById("typingQuestion").innerHTML = "❌ 題目與注音不一致";
      return;
    }

    let html = "";
    for (let i = 0; i < chars.length; i++) {
      let parts = zhuyinList[i].split("");
      let tone = "";
      const toneMarks = ["ˊ", "ˇ", "ˋ", "˙"];

      parts = parts.filter(p => {
        if (toneMarks.includes(p)) {
          tone = p;
          return false;
        }
        return true;
      });

      const zhuyinBody = parts.join("");

      html += `
        <div class="zhuyin-block">
          <div class="zh-word">${chars[i]}</div>
          <div class="zhuyin-container">
            <div class="zhuyin">${zhuyinBody}</div>
            ${tone ? `<div class="tone">${tone}</div>` : ""}
          </div>
        </div>
      `;
    }

    document.getElementById("typingQuestion").innerHTML = html;
  }
    // 🔹 自動把焦點移到輸入框，讓玩家可以直接打字
  document.getElementById("typingAnswer").focus();
}



document.getElementById("submitAnswerBtn").addEventListener("click", () => {

  const mode = window.typingMode || "zhuyin"; // 預設為注音
  let userAns = document.getElementById("typingAnswer").value;
  if (mode !== "eng") {
    // 中文模式才清除空白
    userAns = userAns
      .replace(/\s+/g, "")   // 去除所有空白
      .replace(/　/g, "")    // 去除全形空白
      .trim();
  }  
  
  const apiUrl = mode === "eng" ? "add_eng_reward.php" : "add_pickaxe.php";
  const nextQuestionApi = mode === "eng" ? "get_typing_eng.php" : "get_typing_question.php";

  fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `user_id=${userId}&user_answer=${encodeURIComponent(userAns)}`
  })
    .then(res => res.json())
    .then(result => {
      if (result.success) {
		if (mode !== "eng") {  
			showPopupMessage("✅ 成功獲得木鎬！", { type: "success", duration: 1000 });	
		}else{
			showPopupMessage("✅ 成功獲得金幣50個！", { type: "success", duration: 1000 });	
		}
        loadBoardInfo();

        // 無論哪個模式都出下一題
        fetch(nextQuestionApi)
          .then(res => res.json())
          .then(q => {
            if (mode === "eng") {
              showTypingModal(q.eng);  // 英文模式只需要 eng
            } else {
              showTypingModal(q.sub, q.sub_s); // 注音模式需要 sub 與 sub_s
            }
          });

      } else {
        alert("❌ " + result.error);
        document.getElementById("typingModal").style.display = "none";
      }
    });
});

// 綁定取消按鈕
document.getElementById("cancelAnswerBtn").addEventListener("click", () => {
  document.getElementById("typingModal").style.display = "none";
});

document.getElementById("getPickaxeBtn").addEventListener("click", () => {
  fetch("get_typing_question.php")
    .then(res => res.json())
    .then(q => {
      showTypingModal(q.sub, q.sub_s);
    });
});
// ✅ 新增：讓 Enter 也能送出答案
document.getElementById("typingAnswer").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    document.getElementById("submitAnswerBtn").click();
  }
});

document.getElementById("getEngRewardBtn").addEventListener("click", () => {
  fetch("get_typing_eng.php")
    .then(res => res.json())
    .then(data => {
      if (data.eng) {
        showTypingModal(data.eng); 
      } else {
        alert("無法取得題目");
      }
    });
});


// 顯示題目彈窗(以上是出題系統)


function showPopupMessage(message, options = {}) {
  const {
    type = "info",         // 可選：info, success, warning, error
    duration = 2000,       // 顯示時間（毫秒）
    redirectUrl = null,    // 若有設定 → 自動跳轉
    domElement = null,     // 若要插入自訂元素
  } = options;

  // 移除舊提示
  const existing = document.getElementById("popupMessage");
  if (existing) existing.remove();

  const div = document.createElement("div");
  div.id = "popupMessage";
  div.className = `popup-message ${type}`;

  // 轉換換行符號成 <br>
  div.innerHTML = message.replace(/\n/g, "<br>");

  if (domElement) {
    div.appendChild(domElement);
  }

  document.getElementById("gameWrapper").appendChild(div);

  // 顯示遮罩，避免 canvas 抢焦點
  const overlay = document.getElementById("popupOverlay");
  if (overlay) overlay.style.display = "block";

  setTimeout(() => {
    div.classList.add("fade-out");
  }, duration - 500);

  setTimeout(() => {
    div.remove();
    if (overlay) overlay.style.display = "none";
    if (redirectUrl) {
      location.href = redirectUrl;
    }
  }, duration);
}

document.addEventListener("mousedown", (e) => {
  if (e.button === 2) closePopupMessage();
}, true);

function closePopupMessage() {
  const div = document.getElementById("popupMessage");
  if (div) div.remove();
  const overlay = document.getElementById("popupOverlay");
  if (overlay) overlay.style.display = "none";
}









//----結束----