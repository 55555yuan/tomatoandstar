// Create connection to Node.js Server
const socket = io();

// --- 核心变量 ---
let canvas;
let myId; 
let experienceState = { users: {} };

// --- 图片资源 ---
let bgImg; // 背景图
// 使用二维数组存储角色图片： [ [star1, star2], [planet1, planet2], [tomato1, tomato2] ]
let charAssets = []; 

// --- 角色状态 ---
let myType = 0;   // 0: Star, 1: Planet, 2: Tomato (当前身份)
let myFrame = 0;  // 0: 形态1, 1: 形态2 (当前动画帧)
let lastAnimTime = 0; // 上次切换动画的时间点
let isColliding = false; // 碰撞锁

// --- 位置与大小 ---
let myX = 0.5; // 0.0 - 1.0
let myY = 0.5;
let bSize = 80; // 图片大小 (可以根据图片实际大小调整)

// --- 移动端控制变量 ---
let isMobileDevice = false;
let hasPermission = false;
let askButton;
let rotateX = 0; // Beta
let rotateY = 0; // Gamma

// --- 数据发送限制 ---
let lastSent = 0;
const SEND_RATE = 30; // 约 33fps

// 1. 预加载所有图片
function preload() {
  bgImg = loadImage('background.png');
  
  // 加载三组图片，每组两张
  charAssets = [
    [loadImage('star1.png'), loadImage('star2.png')],      // Type 0: Star
    [loadImage('planet1.png'), loadImage('planet2.png')],  // Type 1: Planet
    [loadImage('tomato1.png'), loadImage('tomato2.png')]   // Type 2: Tomato
  ];
}

function setup() {
  canvas = createCanvas(windowWidth, windowHeight);
  canvas.parent("sketch-container"); 
  imageMode(CENTER);
  noStroke();

  // --- 随机初始身份 ---
  // 新用户进入时，不再默认为0，而是随机 0, 1, 2
  myType = floor(random(0, 3)); 
  
  // 初始化动画计时器
  lastAnimTime = millis();

  // 移动端检测
  isMobileDevice = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // iOS 权限按钮
  if (isMobileDevice && typeof DeviceOrientationEvent.requestPermission === "function") {
    askButton = createButton("开启手机控制 / Enable Motion");
    askButton.position(width/2 - 100, height/2);
    askButton.size(200, 50);
    askButton.style("font-size", "16px");
    askButton.mousePressed(handlePermissionButtonPressed);
  } else {
    hasPermission = true;
    window.addEventListener("deviceorientation", deviceOrientationHandler, true);
  }
}

function draw() {
  // 1. 绘制背景 (填满屏幕)
  if (bgImg) {
    // 使用 image 替代 background 以支持图片拉伸填满
    image(bgImg, width/2, height/2, width, height);
  } else {
    background(0); // 备用黑色背景
  }

  // 如果是手机且没权限，显示提示并停止后续渲染
  if (isMobileDevice && !hasPermission) {
    return; 
  }

  // 2. 更新我的动画帧 (每1秒切换一次形态)
  updateAnimation();

  // 3. 计算我的位置 (手机倾斜 或 鼠标)
  calculateMyPosition();

  // 4. 碰撞检测 (改变 myType)
  checkCollision();

  // 5. 绘制其他人
  for (let id in experienceState.users) {
    if (id === myId) continue;
    
    let u = experienceState.users[id];
    if (u.deviceMoves) {
      // 传入对方的 type 和 frame
      drawCharacter(u.motionData.x * width, u.motionData.y * height, bSize, u.motionData.type, u.motionData.frame);
    }
  }

  // 6. 绘制我自己
  drawCharacter(myX * width, myY * height, bSize, myType, myFrame);

  // 7. 发送数据
  emitData();
}

// --- 核心功能函数 ---

// 动画逻辑：每1000ms切换一次 frame (0 <-> 1)
function updateAnimation() {
  if (millis() - lastAnimTime > 1000) {
    myFrame = (myFrame === 0) ? 1 : 0; // 切换 0 和 1
    lastAnimTime = millis(); // 重置计时器
  }
}

// 绘图逻辑：根据 type 和 frame 找图片
function drawCharacter(x, y, size, type, frame) {
  // 安全检查：确保 type 和 frame 在有效范围内
  // 防止网络延迟导致收到 undefined 或越界数据
  let safeType = type % 3; 
  let safeFrame = frame % 2; 

  if (charAssets[safeType] && charAssets[safeType][safeFrame]) {
    image(charAssets[safeType][safeFrame], x, y, size, size);
  }
}

// 碰撞检测逻辑：改变 type
function checkCollision() {
  let currentlyTouching = false;

  for (let id in experienceState.users) {
    if (id === myId) continue; 
    let u = experienceState.users[id];
    if (!u.deviceMoves || !u.motionData) continue;

    let d = dist(myX * width, myY * height, u.motionData.x * width, u.motionData.y * height);
    
    // 碰撞阈值
    let threshold = bSize * 0.8; 

    if (d < threshold) {
      currentlyTouching = true;
      break; 
    }
  }

  if (currentlyTouching) {
    if (!isColliding) {
      // 撞到了！切换角色身份 (Star -> Planet -> Tomato -> Star)
      myType = (myType + 1) % 3;
      isColliding = true; 
    }
  } else {
    isColliding = false;
  }
}

// 计算位置
function calculateMyPosition() {
  if (isMobileDevice) {
    // 手机模式
    let tiltX = constrain(rotateY, -30, 30);
    myX = map(tiltX, -30, 30, 0, 1);

    let tiltY = constrain(rotateX, 20, 70); 
    myY = map(tiltY, 20, 70, 0, 1);
  } else {
    // 电脑模式
    myX = mouseX / width;
    myY = mouseY / height;
  }
}

// 发送数据
function emitData() {
  let now = millis();
  if (now - lastSent < SEND_RATE) return;
  lastSent = now;

  let dataPacket = {
    x: myX,
    y: myY,
    type: myType,  // 发送我是什么 (星星/星球/番茄)
    frame: myFrame // 发送我现在的动作 (形态1/形态2)
  };

  // 本地更新状态
  if (experienceState.users[myId]) {
    experienceState.users[myId].motionData = dataPacket;
    experienceState.users[myId].deviceMoves = true;
  }

  socket.emit("motionData", dataPacket);
}

// --- 传感器与事件处理 ---

function deviceOrientationHandler(event) {
  rotateX = event.beta; 
  rotateY = event.gamma;
}

function handlePermissionButtonPressed() {
  if (typeof DeviceOrientationEvent.requestPermission === "function") {
    DeviceOrientationEvent.requestPermission()
      .then((response) => {
        if (response === "granted") {
          hasPermission = true;
          askButton.remove();
          window.addEventListener("deviceorientation", deviceOrientationHandler, true);
        }
      })
      .catch(console.error);
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// --- Socket 事件 ---

socket.on("init", (data) => {
  myId = data.id;
  experienceState = data.state;
});

socket.on("userJoined", (data) => {
  experienceState.users[data.id] = data.user;
});

socket.on("userMoved", (data) => {
  if (experienceState.users[data.id]) {
    experienceState.users[data.id].deviceMoves = data.deviceMoves;
    experienceState.users[data.id].motionData = data.motion;
  }
});

socket.on("userLeft", (id) => {
  delete experienceState.users[id];
});