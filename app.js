import express from "express";
import http from "http";
import { Server } from "socket.io";

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const port = process.env.PORT || 4444;

app.use(express.static("public"));

server.listen(port, () => {
  console.log("listening on: " + port);
});

// 核心状态存储
let experienceState = {
  users: {} // socket.id -> { deviceMoves, motionData }
};

io.on("connection", (socket) => {
  console.log("User connected: ", socket.id);

  // 初始化用户数据
  experienceState.users[socket.id] = {
    deviceMoves: false, // 标记是否发送过数据
    motionData: {
      x: 0.5, // 归一化坐标 0-1
      y: 0.5,
      shape: 0 // 默认图片形态 0
    }
  };

  // 1. 发送完整的当前状态给新用户
  socket.emit("init", {
    id: socket.id,
    state: experienceState
  });

  // 2. 告诉其他人有新用户加入
  socket.broadcast.emit("userJoined", {
    id: socket.id,
    user: experienceState.users[socket.id]
  });

  // 3. 接收前端发来的数据（位置 + 形态）
  socket.on("motionData", (data) => {
    const user = experienceState.users[socket.id];
    if (!user) return;

    user.deviceMoves = true;
    user.motionData = data; // data 包含 x, y, shape

    // 转发给其他人
    socket.broadcast.emit("userMoved", {
      id: socket.id,
      deviceMoves: user.deviceMoves,
      motion: user.motionData
    });
  });

  // 4. 断开连接
  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
    delete experienceState.users[socket.id];
    io.emit("userLeft", socket.id);
  });
});