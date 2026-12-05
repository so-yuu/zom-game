const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));
app.use('/three', express.static('node_modules/three/build'));

const players = {};
const walls = {}; // key: "x,z" -> { x, z, hp }
let zombies = {}; // id -> { id, x, z, hp }
let nextZombieId = 1;

// Generate 15 random trees across the map
const trees = [];
for (let i = 0; i < 15; i++) {
  trees.push({
    id: i,
    x: Math.round((Math.random() - 0.5) * 48),
    z: Math.round((Math.random() - 0.5) * 48),
    hp: 3,
    alive: true
  });
}

// Day / Night Cycle (30s Day, 20s Night)
let isNight = false;
let phaseTimer = 30;

function randomVibrantHex() {
  const hue = Math.floor(Math.random() * 360);
  return `hsl(${hue}, 80%, 55%)`;
}

io.on('connection', (socket) => {
  socket.on('joinGame', (rawName) => {
    const name = (rawName || 'Survivor').trim().slice(0, 15) || 'Survivor';
    const color = randomVibrantHex();

    players[socket.id] = {
      name,
      color,
      x: (Math.random() - 0.5) * 8,
      y: 1,
      z: (Math.random() - 0.5) * 8,
      wood: 0,
      hp: 100
    };

    // Send full world state to newcomer
    socket.emit('initWorld', {
      players,
      trees,
      walls,
      zombies,
      isNight,
      phaseTimer
    });

    socket.broadcast.emit('newPlayer', { id: socket.id, data: players[socket.id] });
    io.emit('chatSystem', { name, color, text: 'joined the game.' });
  });

  socket.on('move', (pos) => {
    if (players[socket.id]) {
      players[socket.id].x = pos.x;
      players[socket.id].y = pos.y;
      players[socket.id].z = pos.z;
      socket.broadcast.emit('playerMoved', { id: socket.id, pos });
    }
  });

  // Left-click action: Attack nearby zombie or chop nearby tree
  socket.on('interact', () => {
    const p = players[socket.id];
    if (!p) return;

    // 1. Check nearby zombies first (range 3.5)
    for (const id in zombies) {
      const z = zombies[id];
      if (Math.hypot(p.x - z.x, p.z - z.z) <= 3.5) {
        z.hp -= 1;
        if (z.hp <= 0) {
          delete zombies[id];
          p.wood += 2; // Bonus wood for defeating a zombie
          socket.emit('updateStats', { wood: p.wood, hp: p.hp });
        }
        io.emit('zombiesUpdated', zombies);
        return;
      }
    }

    // 2. Check nearby trees (range 3.5)
    for (const tree of trees) {
      if (tree.alive && Math.hypot(p.x - tree.x, p.z - tree.z) <= 3.5) {
        tree.hp -= 1;
        p.wood += 2;
        socket.emit('updateStats', { wood: p.wood, hp: p.hp });

        if (tree.hp <= 0) {
          tree.alive = false;
          // Respawn tree after 15 seconds
          setTimeout(() => {
            tree.alive = true;
            tree.hp = 3;
            io.emit('treesUpdated', trees);
          }, 15000);
        }
        io.emit('treesUpdated', trees);
        return;
      }
    }
  });

  // Right-click or 'B' key: Build grid-snapped wall (costs 5 wood)
  socket.on('buildWall', ({ x, z }) => {
    const p = players[socket.id];
    if (!p || p.wood < 5) return;

    const gx = Math.round(x / 2) * 2;
    const gz = Math.round(z / 2) * 2;
    const key = `${gx},${gz}`;

    if (!walls[key]) {
      p.wood -= 5;
      walls[key] = { x: gx, z: gz, hp: 5 };
      socket.emit('updateStats', { wood: p.wood, hp: p.hp });
      io.emit('wallsUpdated', walls);
    }
  });

  // Chat message
  socket.on('chatMessage', (msg) => {
    const p = players[socket.id];
    const clean = (msg || '').trim().slice(0, 120);
    if (p && clean) {
      io.emit('chatMessage', { name: p.name, color: p.color, text: clean });
    }
  });

  socket.on('disconnect', () => {
    const p = players[socket.id];
    if (p) {
      io.emit('chatSystem', { name: p.name, color: p.color, text: 'left the game.' });
      delete players[socket.id];
      io.emit('playerLeft', socket.id);
    }
  });
});

// Main Server Game Loop (20 ticks per second)
setInterval(() => {
  const activeIds = Object.keys(players);

  // Move Zombies toward nearest player
  if (isNight && activeIds.length > 0) {
    for (const id in zombies) {
      const z = zombies[id];
      let nearest = null;
      let minDist = Infinity;

      for (const pid of activeIds) {
        const p = players[pid];
        const d = Math.hypot(p.x - z.x, p.z - z.z);
        if (d < minDist) {
          minDist = d;
          nearest = { id: pid, player: p };
        }
      }

      if (nearest) {
        const dx = nearest.player.x - z.x;
        const dz = nearest.player.z - z.z;
        const speed = 0.08;
        const nextX = z.x + (dx / minDist) * speed;
        const nextZ = z.z + (dz / minDist) * speed;

        // Check if a wall blocks the zombie
        const wallKey = `${Math.round(nextX / 2) * 2},${Math.round(nextZ / 2) * 2}`;
        if (walls[wallKey]) {
          walls[wallKey].hp -= 0.05;
          if (walls[wallKey].hp <= 0) {
            delete walls[wallKey];
            io.emit('wallsUpdated', walls);
          }
        } else {
          z.x = nextX;
          z.z = nextZ;
        }

        // Damage player on contact
        if (minDist < 1.3) {
          nearest.player.hp -= 0.5;
          if (nearest.player.hp <= 0) {
            // Respawn player at center
            nearest.player.hp = 100;
            nearest.player.wood = Math.floor(nearest.player.wood / 2);
            nearest.player.x = 0;
            nearest.player.z = 0;
            io.to(nearest.id).emit('respawn', nearest.player);
          }
          io.to(nearest.id).emit('updateStats', { wood: nearest.player.wood, hp: Math.ceil(nearest.player.hp) });
        }
      }
    }
    io.emit('zombiesUpdated', zombies);
  }
}, 50);

// Day/Night Timer & Zombie Spawner (1 tick per second)
setInterval(() => {
  phaseTimer -= 1;

  if (phaseTimer <= 0) {
    isNight = !isNight;
    phaseTimer = isNight ? 20 : 30;

    if (!isNight) {
      // Clear zombies at sunrise
      zombies = {};
      io.emit('zombiesUpdated', zombies);
    }
  }

  // Spawn zombies during night if players are online
  if (isNight && Object.keys(players).length > 0 && Object.keys(zombies).length < 10) {
    const angle = Math.random() * Math.PI * 2;
    const id = nextZombieId++;
    zombies[id] = {
      id,
      x: Math.cos(angle) * 24,
      z: Math.sin(angle) * 24,
      hp: 3
    };
    io.emit('zombiesUpdated', zombies);
  }

  io.emit('timeUpdate', { isNight, phaseTimer });
}, 1000);

server.listen(3000, () => {
  console.log('Zomcraft server running at http://localhost:3000');
});
