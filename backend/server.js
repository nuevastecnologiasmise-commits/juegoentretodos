'use strict';

const http = require('node:http');
const { WebSocketServer, WebSocket } = require('./websocket');

const PORT = Number(process.env.PORT || 3000);
const HOST_PIN = String(process.env.HOST_PIN || '').trim();
const MAX_PLAYERS = 24;
const WIDTH = 1000;
const HEIGHT = 700;
const TICK_MS = 1000 / 30;
const SNAPSHOT_MS = 90;

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    return res.end(JSON.stringify({ ok: true, service: 'defensores-del-nucleo', realtime: 'websocket' }));
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Defensores del Núcleo: servidor de partidas en línea.');
});

const wss = new WebSocketServer({ server, maxPayload: 8192, perMessageDeflate: false });
let room = null;
let lastSnapshot = 0;
let lastTick = Date.now();
let enemyId = 0;
const colors = ['#6ee7ff', '#ffcf70', '#c3a5ff', '#86f7b5', '#ff91b8', '#f3f27c', '#80a9ff', '#ff9d72'];

function send(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function broadcast(payload) {
  if (!room) return;
  for (const ws of room.clients) send(ws, payload);
}
function broadcastState() {
  if (!room) return;
  const game = room.game;
  const state = {
    type: 'state',
    code: room.code,
    status: game.status,
    score: game.score,
    baseHp: game.baseHp,
    wave: game.wave,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, x: p.x, y: p.y, aimX: p.input.aimX, aimY: p.input.aimY, alive: p.alive })),
    enemies: game.enemies.map(e => ({ id: e.id, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, size: e.size })),
    bullets: game.bullets.map(b => ({ x: b.x, y: b.y, r: b.r })),
    effects: game.effects.map(e => ({ x: e.x, y: e.y, age: e.age, color: e.color }))
  };
  broadcast(state);
}
function makeGame() {
  return { status: 'lobby', score: 0, baseHp: 100, wave: 1, enemies: [], bullets: [], effects: [], spawnClock: 0 };
}
function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function resetGame() {
  room.game = makeGame();
  let index = 0;
  for (const p of room.players.values()) {
    const angle = (index / Math.max(room.players.size, 1)) * Math.PI * 2;
    p.x = WIDTH / 2 + Math.cos(angle) * 160;
    p.y = HEIGHT / 2 + Math.sin(angle) * 130;
    p.alive = true;
    p.input = { up: false, down: false, left: false, right: false, fire: false, aimX: WIDTH / 2, aimY: HEIGHT / 2 };
    p.lastShot = 0;
    index++;
  }
}
function safeName(value) {
  return String(value || 'Jugador').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Jugador';
}
function addEffect(x, y, color = '#ffe28a') {
  room.game.effects.push({ x, y, age: 0, color });
  if (room.game.effects.length > 40) room.game.effects.shift();
}
function spawnEnemy() {
  const edge = Math.floor(Math.random() * 4);
  let x, y;
  if (edge === 0) { x = Math.random() * WIDTH; y = -20; }
  else if (edge === 1) { x = WIDTH + 20; y = Math.random() * HEIGHT; }
  else if (edge === 2) { x = Math.random() * WIDTH; y = HEIGHT + 20; }
  else { x = -20; y = Math.random() * HEIGHT; }
  const size = Math.random() < 0.18 ? 23 : 16;
  const hp = size > 20 ? 3 : 1;
  room.game.enemies.push({ id: ++enemyId, x, y, hp, maxHp: hp, size, speed: 50 + room.game.wave * 7 + Math.random() * 12 });
}
function dist2(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; }
function tick(dt) {
  if (!room || room.game.status !== 'playing') return;
  const game = room.game;
  const now = Date.now();
  for (const p of room.players.values()) {
    const input = p.input;
    const vx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const vy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const mag = Math.hypot(vx, vy) || 1;
    const speed = 235;
    p.x = Math.max(28, Math.min(WIDTH - 28, p.x + (vx / mag) * speed * dt));
    p.y = Math.max(28, Math.min(HEIGHT - 28, p.y + (vy / mag) * speed * dt));
    if (input.fire && now - p.lastShot > 230) {
      const dx = input.aimX - p.x, dy = input.aimY - p.y;
      const len = Math.hypot(dx, dy) || 1;
      game.bullets.push({ x: p.x + dx / len * 20, y: p.y + dy / len * 20, vx: dx / len * 570, vy: dy / len * 570, r: 4, life: 1.2 });
      p.lastShot = now;
    }
  }

  game.spawnClock += dt;
  const spawnEvery = Math.max(0.48, 1.55 - game.wave * 0.09);
  while (game.spawnClock >= spawnEvery && game.enemies.length < 45) {
    game.spawnClock -= spawnEvery;
    spawnEnemy();
  }

  for (const e of game.enemies) {
    const alivePlayers = [...room.players.values()];
    let target = { x: WIDTH / 2, y: HEIGHT / 2 };
    if (alivePlayers.length && Math.random() < 0.6) {
      let best = Infinity;
      for (const p of alivePlayers) {
        const d = dist2(e, p);
        if (d < best) { best = d; target = p; }
      }
    }
    const dx = target.x - e.x, dy = target.y - e.y;
    const len = Math.hypot(dx, dy) || 1;
    e.x += dx / len * e.speed * dt;
    e.y += dy / len * e.speed * dt;
    if (Math.hypot(e.x - WIDTH / 2, e.y - HEIGHT / 2) < 40) {
      game.baseHp = Math.max(0, game.baseHp - (e.size > 20 ? 8 : 4));
      addEffect(e.x, e.y, '#ff667e');
      e.hp = 0;
    }
    for (const p of alivePlayers) {
      if (Math.hypot(e.x - p.x, e.y - p.y) < e.size + 15) {
        addEffect(p.x, p.y, '#ff8aa2');
        e.hp = 0;
        // El impacto empuja al enemigo y no elimina al alumno: el equipo puede seguir jugando.
        p.x = Math.max(30, Math.min(WIDTH - 30, p.x + (p.x - e.x) * 0.45));
        p.y = Math.max(30, Math.min(HEIGHT - 30, p.y + (p.y - e.y) * 0.45));
      }
    }
  }

  for (const b of game.bullets) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0 || b.x < -20 || b.x > WIDTH + 20 || b.y < -20 || b.y > HEIGHT + 20) b.dead = true;
    for (const e of game.enemies) {
      if (e.hp > 0 && dist2(b, e) < (e.size + 6) ** 2) {
        e.hp -= 1; b.dead = true;
        if (e.hp <= 0) { game.score += e.size > 20 ? 30 : 10; addEffect(e.x, e.y); }
        break;
      }
    }
  }
  game.bullets = game.bullets.filter(b => !b.dead);
  game.enemies = game.enemies.filter(e => e.hp > 0);
  game.effects = game.effects.map(e => ({ ...e, age: e.age + dt })).filter(e => e.age < 0.45);
  game.wave = 1 + Math.floor(game.score / 160);
  if (game.baseHp <= 0) {
    game.status = 'ended';
    broadcast({ type: 'notice', message: '¡Se agotó la energía del núcleo! La misión terminó.' });
    broadcastState();
  }
}

wss.on('connection', (ws) => {
  ws.role = 'unassigned';
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return send(ws, { type: 'error', message: 'Mensaje no válido.' }); }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'ping') return send(ws, { type: 'pong' });

    if (msg.type === 'create') {
      if (!HOST_PIN) return send(ws, { type: 'error', message: 'El servidor todavía no tiene configurada la clave docente HOST_PIN en Render.' });
      if (String(msg.pin || '') !== HOST_PIN) return send(ws, { type: 'error', message: 'La clave docente no es correcta.' });
      if (room) return send(ws, { type: 'error', message: 'Ya hay una sala activa en esta computadora. Cerrá la sala anterior o reiniciá el servidor.' });
      room = { code: makeCode(), host: ws, clients: new Set([ws]), players: new Map(), game: makeGame() };
      ws.role = 'host';
      send(ws, { type: 'created', code: room.code, maxPlayers: MAX_PLAYERS });
      return;
    }

    if (msg.type === 'join') {
      const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (!room || code !== room.code) return send(ws, { type: 'error', message: 'No encontramos esa sala. Revisá el código que mostró el docente.' });
      if (room.game.status !== 'lobby') return send(ws, { type: 'error', message: 'La partida ya comenzó. Pedile al docente que habilite una nueva ronda.' });
      if (room.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', message: `La sala llegó al máximo de ${MAX_PLAYERS} jugadores.` });
      const id = `p${Math.random().toString(36).slice(2, 9)}`;
      const index = room.players.size;
      const angle = (index / Math.max(MAX_PLAYERS, 1)) * Math.PI * 2;
      const p = {
        id, name: safeName(msg.name), color: colors[index % colors.length],
        x: WIDTH / 2 + Math.cos(angle) * 160, y: HEIGHT / 2 + Math.sin(angle) * 130,
        input: { up: false, down: false, left: false, right: false, fire: false, aimX: WIDTH / 2, aimY: HEIGHT / 2 },
        lastShot: 0
      };
      room.players.set(id, p); room.clients.add(ws);
      ws.role = 'player'; ws.playerId = id;
      send(ws, { type: 'joined', id, name: p.name, color: p.color, code: room.code });
      broadcast({ type: 'roster', players: [...room.players.values()].map(x => ({ id: x.id, name: x.name, color: x.color })) });
      broadcastState();
      return;
    }

    if (msg.type === 'input' && room && ws.role === 'player') {
      const p = room.players.get(ws.playerId);
      if (!p) return;
      const input = msg.input || {};
      p.input = {
        up: !!input.up, down: !!input.down, left: !!input.left, right: !!input.right, fire: !!input.fire,
        aimX: Math.max(0, Math.min(WIDTH, Number(input.aimX) || WIDTH / 2)),
        aimY: Math.max(0, Math.min(HEIGHT, Number(input.aimY) || HEIGHT / 2))
      };
      return;
    }

    if (msg.type === 'control' && room && ws === room.host) {
      const action = msg.action;
      if (action === 'start') { room.game.status = 'playing'; broadcast({ type: 'notice', message: '¡Misión iniciada! ¡Defiendan el núcleo entre todos!' }); }
      else if (action === 'pause' && room.game.status === 'playing') room.game.status = 'paused';
      else if (action === 'resume' && room.game.status === 'paused') room.game.status = 'playing';
      else if (action === 'reset') resetGame();
      broadcastState();
      return;
    }
  });

  ws.on('close', () => {
    if (!room) return;
    if (ws === room.host) {
      const oldClients = [...room.clients];
      for (const client of oldClients) send(client, { type: 'notice', message: 'El docente se desconectó. La sala se cerró.' });
      room = null;
      for (const client of oldClients) { if (client !== ws && client.readyState === WebSocket.OPEN) client.close(); }
      return;
    }
    room.clients.delete(ws);
    if (ws.role === 'player' && room.players.has(ws.playerId)) {
      room.players.delete(ws.playerId);
      broadcast({ type: 'roster', players: [...room.players.values()].map(x => ({ id: x.id, name: x.name, color: x.color })) });
      broadcastState();
    }
  });
});

setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
  lastTick = now;
  tick(dt);
  if (room && room.game.status === 'playing' && now - lastSnapshot >= SNAPSHOT_MS) {
    lastSnapshot = now;
    broadcastState();
  }
}, TICK_MS);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n============================================');
  console.log('  DEFENSORES DEL NÚCLEO - servidor listo');
  console.log(`  Puerto HTTP/health: ${PORT}`);
  console.log('  Servicio WebSocket listo para la web pública.');
  console.log('============================================\n');
});
