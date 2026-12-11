// reboot_now.js
const { io } = require("socket.io-client");

const socket = io("http://localhost:3000/game");

socket.on("connect", () => {
  console.log("✅ 已連線到伺服器，發送重啟命令...");
  socket.emit("admin_reboot");
  socket.disconnect();
});
