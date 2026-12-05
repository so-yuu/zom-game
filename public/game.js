import * as THREE from '/three/three.module.js';

const socket = io();
let gameStarted = false;

const startScreen = document.getElementById('startScreen');
const nameInput = document.getElementById('nameInput');
const hud = document.getElementById('hud');
const timeBadge = document.getElementById('timeBadge');
const hpBadge = document.getElementById('hpBadge');
const woodBadge = document.getElementById('woodBadge');
const chatContainer = document.getElementById('chatContainer');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');

function startGame() {
  socket.emit('joinGame', nameInput.value);
  startScreen.style.display = 'none';
  hud.style.display = 'flex';
  chatContainer.style.display = 'flex';
  gameStarted = true;
}

document.getElementById('playBtn').addEventListener('click', startGame);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') startGame(); });

function appendChat(html, isSystem = false) {
  const div = document.createElement('div');
  if (isSystem) div.className = 'sysMsg';
  div.innerHTML = html;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function escapeHTML(str) {
  return str.replace(/[&<>"']/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

chatInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    if (chatInput.value.trim()) {
      socket.emit('chatMessage', chatInput.value);
      chatInput.value = '';
    }
    chatInput.blur();
  }
});

socket.on('chatMessage', ({ name, color, text }) => {
  appendChat(`<b style="color:${color}">${escapeHTML(name)}:</b> ${escapeHTML(text)}`);
});

socket.on('chatSystem', ({ name, color, text }) => {
  appendChat(`<b style="color:${color}">${escapeHTML(name)}</b> ${escapeHTML(text)}`, true);
});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(15, 25, 15);
scene.add(dirLight);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.MeshStandardMaterial({ color: 0x3b8c3b })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const playerMeshes = {};
const treeMeshes = {};
const wallMeshes = {};
let wallPositions = [];
const zombieMeshes = {};

function createNameSprite(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(name, 128, 42);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas) }));
  sprite.scale.set(3, 0.75, 1);
  sprite.position.y = 1.6;
  return sprite;
}

function createPlayerMesh(data) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 2, 1),
    new THREE.MeshStandardMaterial({ color: data.color })
  );
  mesh.position.set(data.x, data.y, data.z);
  mesh.add(createNameSprite(data.name, data.color));
  scene.add(mesh);
  return mesh;
}

function renderTrees(trees) {
  trees.forEach((t) => {
    if (!treeMeshes[t.id]) {
      const group = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshStandardMaterial({ color: 0x6e472b }));
      trunk.position.y = 1.5;
      const leaves = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), new THREE.MeshStandardMaterial({ color: 0x226622 }));
      leaves.position.y = 4;
      group.add(trunk, leaves);
      group.position.set(t.x, 0, t.z);
      scene.add(group);
      treeMeshes[t.id] = group;
    }
    treeMeshes[t.id].visible = t.alive;
  });
}

function renderWalls(walls) {
  wallPositions = Object.values(walls);
  for (const key in wallMeshes) {
    if (!walls[key]) {
      scene.remove(wallMeshes[key]);
      delete wallMeshes[key];
    }
  }
  for (const key in walls) {
    if (!wallMeshes[key]) {
      const w = walls[key];
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(2, 2, 2),
        new THREE.MeshStandardMaterial({ color: 0x9c6b3b })
      );
      mesh.position.set(w.x, 1, w.z);
      scene.add(mesh);
      wallMeshes[key] = mesh;
    }
  }
}

function renderZombies(zombies) {
  for (const id in zombieMeshes) {
    if (!zombies[id]) {
      scene.remove(zombieMeshes[id]);
      delete zombieMeshes[id];
    }
  }
  for (const id in zombies) {
    const z = zombies[id];
    if (!zombieMeshes[id]) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1, 2, 1),
        new THREE.MeshStandardMaterial({ color: 0x2e5a27 })
      );
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 1.05), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
      eye.position.y = 0.5;
      mesh.add(eye);
      scene.add(mesh);
      zombieMeshes[id] = mesh;
    }
    zombieMeshes[id].position.set(z.x, 1, z.z);
  }
}

socket.on('initWorld', (data) => {
  for (const id in data.players) {
    if (!playerMeshes[id]) playerMeshes[id] = createPlayerMesh(data.players[id]);
  }
  renderTrees(data.trees);
  renderWalls(data.walls);
  renderZombies(data.zombies);
});

socket.on('newPlayer', ({ id, data }) => {
  if (!playerMeshes[id]) playerMeshes[id] = createPlayerMesh(data);
});

socket.on('playerMoved', ({ id, pos }) => {
  if (playerMeshes[id]) playerMeshes[id].position.set(pos.x, pos.y, pos.z);
});

socket.on('playerLeft', (id) => {
  if (playerMeshes[id]) {
    scene.remove(playerMeshes[id]);
    delete playerMeshes[id];
  }
});

socket.on('treesUpdated', renderTrees);
socket.on('wallsUpdated', renderWalls);
socket.on('zombiesUpdated', renderZombies);

socket.on('updateStats', ({ wood, hp }) => {
  woodBadge.textContent = `🪵 Wood: ${wood}`;
  hpBadge.textContent = `❤️ HP: ${hp}`;
});

socket.on('respawn', (p) => {
  const me = playerMeshes[socket.id];
  if (me) me.position.set(p.x, 1, p.z);
});

socket.on('timeUpdate', ({ isNight, phaseTimer }) => {
  timeBadge.textContent = isNight ? `🌙 Night: ${phaseTimer}s` : `☀️ Day: ${phaseTimer}s`;
  scene.background.setHex(isNight ? 0x0b1021 : 0x87ceeb);
  ambientLight.intensity = isNight ? 0.25 : 0.65;
});

window.addEventListener('mousedown', (e) => {
  if (!gameStarted || document.activeElement === chatInput) return;
  const me = playerMeshes[socket.id];
  if (!me) return;

  if (e.button === 0) socket.emit('interact');
  if (e.button === 2) socket.emit('buildWall', { x: me.position.x, z: me.position.z - 2 });
});
window.addEventListener('contextmenu', (e) => e.preventDefault());

const keys = {};
let velocityY = 0;
let isGrounded = true;

window.addEventListener('keydown', (e) => {
  if (!gameStarted) return;

  if (e.key === 'Enter') {
    chatInput.focus();
    return;
  }

  const key = e.key.toLowerCase();
  keys[key] = true;

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
    e.preventDefault();
  }
  if (e.code === 'Space' && isGrounded) {
    velocityY = 0.32;
    isGrounded = false;
  }
  if (key === 'b') {
    const me = playerMeshes[socket.id];
    if (me) socket.emit('buildWall', { x: me.position.x, z: me.position.z - 2 });
  }
});
window.addEventListener('keyup', (e) => keys[e.key.toLowerCase()] = false);

function animate() {
  requestAnimationFrame(animate);

  const me = playerMeshes[socket.id];
  if (gameStarted && me) {
    const speed = 0.16;
    let moveX = 0;
    let moveZ = 0;

    if (keys['w'] || keys['arrowup']) moveZ -= 1;
    if (keys['s'] || keys['arrowdown']) moveZ += 1;
    if (keys['a'] || keys['arrowleft']) moveX -= 1;
    if (keys['d'] || keys['arrowright']) moveX += 1;

    let changed = false;

    if (moveX !== 0 || moveZ !== 0) {
      const length = Math.hypot(moveX, moveZ);
      me.position.x = Math.max(-28, Math.min(28, me.position.x + (moveX / length) * speed));
      me.position.z = Math.max(-28, Math.min(28, me.position.z + (moveZ / length) * speed));
      changed = true;
    }

    let floorY = 1;
    for (const w of wallPositions) {
      if (Math.abs(me.position.x - w.x) < 1.3 && Math.abs(me.position.z - w.z) < 1.3 && me.position.y >= 2.5) {
        floorY = 3;
        break;
      }
    }

    if (me.position.y > floorY) isGrounded = false;

    if (!isGrounded || velocityY !== 0) {
      me.position.y += velocityY;
      velocityY -= 0.015;

      if (me.position.y <= floorY) {
        me.position.y = floorY;
        velocityY = 0;
        isGrounded = true;
      }
      changed = true;
    }

    if (changed) {
      socket.emit('move', { x: me.position.x, y: me.position.y, z: me.position.z });
    }

    camera.position.set(me.position.x, me.position.y * 0.4 + 9, me.position.z + 11);
    camera.lookAt(me.position.x, me.position.y, me.position.z);
  }

  renderer.render(scene, camera);
}
animate();
