'use strict';

const W = 1000;
const H = 700;
const $ = (id) => document.getElementById(id);
const canvas = $('gameCanvas');
const ctx = canvas.getContext('2d');
const startScreen = $('startScreen');
const gameScreen = $('gameScreen');
const entryStatus = $('entryStatus');
const overlay = $('canvasOverlay');
const pressed = { up: false, down: false, left: false, right: false, fire: false };
let socket = null;
let role = null;
let myId = null;
let roomCode = '';
let latestState = null;
let localDemo = false;
let lastInputSent = 0;
let pointerFiring = false;
let aim = { x: W / 2, y: H / 2 };
let lastFrame = performance.now();
let demoState = null;
let demoClock = 0;
let messageTimeout = null;
const COLORS = ['#6ee7ff', '#ffcf70', '#c3a5ff', '#86f7b5', '#ff91b8', '#f3f27c', '#80a9ff', '#ff9d72'];

function setEntryMessage(message, isError = false) {
  entryStatus.textContent = message;
  entryStatus.style.color = isError ? '#ff9bad' : '#ffd17a';
}
function showGame() {
  startScreen.classList.add('hidden');
  gameScreen.classList.remove('hidden');
}
function showStart() {
  gameScreen.classList.add('hidden');
  startScreen.classList.remove('hidden');
  entryStatus.textContent = '';
}
function setOverlay(title, message, visible = true) {
  $('overlayTitle').textContent = title;
  $('overlayText').textContent = message;
  overlay.classList.toggle('hidden', !visible);
}
function showRoom(code, mode) {
  roomCode = code || '';
  $('roomCodeDisplay').textContent = code || 'DEMO';
  $('modeLabel').textContent = mode;
  $('gameHeading').textContent = 'Defiendan el núcleo';
  $('teacherControls').classList.toggle('hidden', role !== 'host');
  $('startGameBtn').classList.remove('hidden');
  $('pauseGameBtn').classList.add('hidden');
  $('resumeGameBtn').classList.add('hidden');
}
function updateControls(status) {
  if (role !== 'host') return;
  $('startGameBtn').classList.toggle('hidden', status !== 'lobby');
  $('pauseGameBtn').classList.toggle('hidden', status !== 'playing');
  $('resumeGameBtn').classList.toggle('hidden', status !== 'paused');
}
function showRoster(players = []) {
  $('playerCount').textContent = String(players.length);
  $('rosterHint').textContent = players.length ? 'En equipo para defender el núcleo.' : 'Todavía no se unió nadie.';
  const list = $('playerList');
  list.replaceChildren();
  players.forEach((player) => {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'player-dot'; dot.style.color = player.color; dot.style.background = player.color;
    const name = document.createElement('span'); name.textContent = player.name + (player.id === myId ? ' (vos)' : '');
    const tag = document.createElement('span'); tag.textContent = player.id === myId ? 'CONECTADO' : 'EN LÍNEA';
    li.append(dot, name, tag); list.append(li);
  });
}
let heartbeatTimer = null;
function getWebSocketUrl() {
  const configured = String(window.GAME_CONFIG?.websocketUrl || '').trim();
  if (configured && !configured.includes('REEMPLAZAR-POR-TU-SERVICIO')) {
    const url = new URL(configured);
    if (url.protocol === 'https:') url.protocol = 'wss:';
    if (url.protocol === 'http:') url.protocol = 'ws:';
    if (url.protocol !== 'wss:' && url.protocol !== 'ws:') throw new Error('La dirección del servidor debe usar https:// o wss://.');
    return url.toString();
  }
  // Atajo para pruebas locales: el frontend puede servirse desde otro puerto.
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') return 'ws://localhost:3000';
  return '';
}
function connectToServer(payload) {
  let serverUrl = '';
  try { serverUrl = getWebSocketUrl(); }
  catch (error) { setEntryMessage(error.message, true); return; }
  if (!serverUrl) {
    setEntryMessage('Falta configurar la URL pública del servidor. El docente debe completar site/config.js. La demo local sí funciona.', true);
    return;
  }
  if (socket && socket.readyState <= WebSocket.OPEN) socket.close();
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  socket = new WebSocket(serverUrl);
  setEntryMessage('Conectando con el servidor de la sala...');
  socket.addEventListener('open', () => {
    socket.send(JSON.stringify(payload));
    // Mantiene despierto el servicio gratuito mientras la sala está abierta.
    heartbeatTimer = setInterval(() => {
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
    }, 20000);
  });
  socket.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    handleServerMessage(message);
  });
  socket.addEventListener('error', () => setEntryMessage('No se pudo conectar. Revisá que el servidor de Render esté activo y que la URL de config.js sea correcta.', true));
  socket.addEventListener('close', () => {
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    if (!localDemo && role) {
      $('connectionText').textContent = 'Conexión cerrada';
      setOverlay('Conexión interrumpida', 'El servidor se desconectó. Volvé a la pantalla inicial e intentá entrar de nuevo.');
    }
  });
}
function handleServerMessage(message) {
  if (message.type === 'error') {
    setEntryMessage(message.message, true);
    if (!role) return;
    return;
  }
  if (message.type === 'created') {
    role = 'host'; myId = null;
    showGame(); showRoom(message.code, 'PANEL DEL DOCENTE');
    $('connectionText').textContent = `Sala creada · máximo ${message.maxPlayers} jugadores`;
    setOverlay('Sala preparada', 'Compartí el código con tus alumnos. Cuando estén listos, comenzá la misión.');
    showRoster([]);
  }
  if (message.type === 'joined') {
    role = 'player'; myId = message.id;
    showGame(); showRoom(message.code, 'JUGADOR CONECTADO');
    $('teacherControls').classList.add('hidden');
    $('connectionText').textContent = 'Conectado a la sala del docente';
    setOverlay('¡Ya estás en el equipo!', 'Esperá a que el docente inicie la misión.');
  }
  if (message.type === 'roster') showRoster(message.players || []);
  if (message.type === 'state') {
    latestState = message;
    $('baseHpText').textContent = Math.round(message.baseHp);
    $('baseHpBar').style.width = `${Math.max(0, message.baseHp)}%`;
    $('scoreText').textContent = String(message.score).padStart(4, '0');
    $('waveText').textContent = String(message.wave).padStart(2, '0');
    showRoster(message.players || []);
    updateControls(message.status);
    if (message.status === 'lobby') setOverlay('Sala preparada', 'El docente está organizando al equipo. La misión todavía no comenzó.');
    else if (message.status === 'playing') setOverlay('', '', false);
    else if (message.status === 'paused') setOverlay('Misión en pausa', 'Esperá a que el docente indique continuar.');
    else if (message.status === 'ended') setOverlay('Misión finalizada', `El equipo consiguió ${message.score} puntos. El docente puede reiniciar la partida.`);
  }
  if (message.type === 'notice') {
    $('connectionText').textContent = message.message;
    if (message.message.includes('desconectó')) setOverlay('Sala cerrada', 'El docente cerró la sala. Volvé a la pantalla inicial.');
  }
}

$('createBtn').addEventListener('click', () => {
  role = null; localDemo = false; latestState = null;
  const pin = $('teacherPin').value.trim();
  if (!pin) return setEntryMessage('Ingresá la clave docente configurada en Render.', true);
  connectToServer({ type: 'create', name: $('teacherName').value.trim() || 'Docente', pin });
});
$('joinBtn').addEventListener('click', () => {
  const name = $('playerName').value.trim();
  const code = $('roomCode').value.trim().toUpperCase();
  if (!name) return setEntryMessage('Escribí tu nombre o un apodo para identificarte.', true);
  if (!/^[A-Z0-9]{5}$/.test(code)) return setEntryMessage('El código de sala tiene 5 letras o números.', true);
  role = null; localDemo = false; latestState = null;
  connectToServer({ type: 'join', name, code });
});
$('roomCode').addEventListener('input', () => { $('roomCode').value = $('roomCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
$('startGameBtn').addEventListener('click', () => sendControl('start'));
$('pauseGameBtn').addEventListener('click', () => sendControl('pause'));
$('resumeGameBtn').addEventListener('click', () => sendControl('resume'));
$('resetGameBtn').addEventListener('click', () => sendControl('reset'));
function sendControl(action) { if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'control', action })); }
$('copyCodeBtn').addEventListener('click', async () => {
  if (!roomCode) return;
  try { await navigator.clipboard.writeText(roomCode); $('copyCodeBtn').textContent = '✓'; setTimeout(() => $('copyCodeBtn').textContent = '▣', 1200); }
  catch { $('copyCodeBtn').textContent = roomCode; }
});
$('leaveBtn').addEventListener('click', () => {
  localDemo = false; role = null; myId = null; latestState = null; demoState = null;
  if (socket) { socket.close(); socket = null; }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  for (const key of Object.keys(pressed)) pressed[key] = false;
  pointerFiring = false; showStart();
});

function beginDemo() {
  if (socket) { socket.close(); socket = null; }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  role = 'demo'; myId = 'demo-player'; localDemo = true; latestState = null;
  const companions = [
    { id: 'bot1', name: 'ALIADO 1', color: COLORS[1], x: 390, y: 315, bot: true, angle: 0 },
    { id: 'bot2', name: 'ALIADO 2', color: COLORS[2], x: 610, y: 315, bot: true, angle: 2.1 },
    { id: 'bot3', name: 'ALIADO 3', color: COLORS[3], x: 500, y: 470, bot: true, angle: 4.1 }
  ];
  demoState = {
    status: 'playing', score: 0, baseHp: 100, wave: 1, spawn: 1,
    players: [{ id: myId, name: 'VOS', color: COLORS[0], x: 500, y: 230, bot: false }, ...companions],
    enemies: [], bullets: [], effects: []
  };
  demoClock = 0; showGame(); showRoom('DEMO', 'DEMOSTRACIÓN LOCAL');
  $('teacherControls').classList.add('hidden');
  $('connectionText').textContent = 'Demo local · no requiere conexión';
  showRoster(demoState.players);
  setOverlay('', '', false);
  $('gameHeading').textContent = 'Demo cooperativa';
}
$('demoBtn').addEventListener('click', beginDemo);

function setKey(key, value) { if (Object.prototype.hasOwnProperty.call(pressed, key)) pressed[key] = value; }
window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  const map = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', ' ': 'fire' };
  if (map[key]) { event.preventDefault(); setKey(map[key], true); }
});
window.addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase();
  const map = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', ' ': 'fire' };
  if (map[key]) { event.preventDefault(); setKey(map[key], false); }
});
window.addEventListener('blur', () => { for (const key of Object.keys(pressed)) pressed[key] = false; pointerFiring = false; });
function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: Math.max(0, Math.min(W, (event.clientX - rect.left) / rect.width * W)), y: Math.max(0, Math.min(H, (event.clientY - rect.top) / rect.height * H)) };
}
canvas.addEventListener('pointermove', event => { aim = canvasPoint(event); });
canvas.addEventListener('pointerdown', event => { if (event.button === 0) { pointerFiring = true; aim = canvasPoint(event); canvas.setPointerCapture?.(event.pointerId); } });
canvas.addEventListener('pointerup', () => { pointerFiring = false; });
canvas.addEventListener('pointercancel', () => { pointerFiring = false; });
canvas.addEventListener('contextmenu', event => event.preventDefault());
document.querySelectorAll('[data-key]').forEach(button => {
  const key = button.dataset.key;
  button.addEventListener('pointerdown', e => { e.preventDefault(); setKey(key, true); button.setPointerCapture?.(e.pointerId); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => button.addEventListener(type, () => setKey(key, false)));
});
$('touchFire').addEventListener('pointerdown', e => { e.preventDefault(); pointerFiring = true; $('touchFire').setPointerCapture?.(e.pointerId); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => $('touchFire').addEventListener(type, () => pointerFiring = false));

setInterval(() => {
  if (!socket || socket.readyState !== WebSocket.OPEN || role !== 'player') return;
  const now = performance.now();
  if (now - lastInputSent < 55) return;
  lastInputSent = now;
  socket.send(JSON.stringify({ type: 'input', input: { ...pressed, fire: pressed.fire || pointerFiring, aimX: aim.x, aimY: aim.y } }));
}, 20);

function drawBackground(time) {
  ctx.fillStyle = '#071222'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(97,157,201,.075)'; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  for (let i = 0; i < 52; i++) {
    const x = (i * 193 + 31) % W, y = (i * 107 + 61) % H;
    const alpha = .15 + (Math.sin(time / 900 + i) + 1) * .15;
    ctx.fillStyle = `rgba(164,218,255,${alpha})`; ctx.fillRect(x, y, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
  }
  const glow = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 240);
  glow.addColorStop(0, 'rgba(32,127,163,.13)'); glow.addColorStop(1, 'rgba(32,127,163,0)');
  ctx.fillStyle = glow; ctx.fillRect(240, 90, 520, 520);
}
function drawBase(time) {
  const pulse = 1 + Math.sin(time / 240) * .045;
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(pulse, pulse);
  ctx.strokeStyle = 'rgba(110,231,255,.24)'; ctx.lineWidth = 2; ctx.setLineDash([7, 8]); ctx.beginPath(); ctx.arc(0, 0, 75, time / 900, time / 900 + Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.shadowBlur = 30; ctx.shadowColor = '#50dff7';
  ctx.fillStyle = 'rgba(58,201,230,.13)'; ctx.beginPath(); ctx.arc(0, 0, 41, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#6ee7ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#b9f7ff'; ctx.font = '800 12px "DM Sans",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('NÚCLEO', 0, 4);
  ctx.restore();
}
function drawPlayer(player, isMe, time) {
  const angle = player.aimX != null ? Math.atan2(player.aimY - player.y, player.aimX - player.x) : (isMe ? Math.atan2(aim.y - player.y, aim.x - player.x) : time / 1700);
  ctx.save(); ctx.translate(player.x, player.y); ctx.rotate(angle);
  ctx.shadowBlur = 17; ctx.shadowColor = player.color;
  ctx.fillStyle = player.color; ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(-12, -11); ctx.lineTo(-7, 0); ctx.lineTo(-12, 11); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f6fbff'; ctx.beginPath(); ctx.arc(2, 0, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore(); ctx.shadowBlur = 0;
  ctx.font = '700 11px "DM Sans",sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#e9f6ff'; ctx.fillText(player.name, player.x, player.y - 22);
  if (isMe) { ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(player.x, player.y, 24, 0, Math.PI * 2); ctx.stroke(); }
}
function drawEnemy(enemy, time) {
  ctx.save(); ctx.translate(enemy.x, enemy.y);
  const wobble = Math.sin(time / 130 + enemy.id) * 2;
  ctx.shadowBlur = 15; ctx.shadowColor = '#ff7191';
  ctx.fillStyle = enemy.size > 20 ? '#ff9c6d' : '#fa6f93';
  ctx.beginPath(); ctx.ellipse(0, wobble, enemy.size, enemy.size * .82, 0, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0; ctx.fillStyle = '#401a39';
  ctx.beginPath(); ctx.arc(-5, -2 + wobble, 3, 0, Math.PI * 2); ctx.arc(5, -2 + wobble, 3, 0, Math.PI * 2); ctx.fill();
  if (enemy.maxHp > 1 && enemy.hp < enemy.maxHp) { ctx.fillStyle = '#2a1c30'; ctx.fillRect(-15, -enemy.size - 9, 30, 3); ctx.fillStyle = '#ffd17a'; ctx.fillRect(-15, -enemy.size - 9, 30 * enemy.hp / enemy.maxHp, 3); }
  ctx.restore();
}
function drawState(state, time) {
  drawBackground(time); drawBase(time);
  (state.enemies || []).forEach(e => drawEnemy(e, time));
  ctx.save(); ctx.shadowBlur = 14; ctx.shadowColor = '#ffe28a'; ctx.fillStyle = '#ffe28a';
  (state.bullets || []).forEach(b => { ctx.beginPath(); ctx.arc(b.x, b.y, b.r || 4, 0, Math.PI * 2); ctx.fill(); }); ctx.restore();
  (state.effects || []).forEach(e => { const k = Math.max(0, 1 - e.age / .45); ctx.strokeStyle = e.color; ctx.globalAlpha = k; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y, 5 + (1 - k) * 25, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; });
  (state.players || []).forEach(p => drawPlayer(p, p.id === myId, time));
}
function updateDemo(dt) {
  if (!demoState || demoState.status !== 'playing') return;
  const players = demoState.players;
  const me = players[0];
  const dx = (pressed.right ? 1 : 0) - (pressed.left ? 1 : 0), dy = (pressed.down ? 1 : 0) - (pressed.up ? 1 : 0);
  const length = Math.hypot(dx, dy) || 1;
  me.x = Math.max(25, Math.min(W - 25, me.x + dx / length * 230 * dt));
  me.y = Math.max(25, Math.min(H - 25, me.y + dy / length * 230 * dt));
  demoClock += dt;
  const targetEnemy = demoState.enemies[0];
  const fire = pressed.fire || pointerFiring;
  if (fire && demoClock - (me.lastShot || 0) > .22) {
    const vx = aim.x - me.x, vy = aim.y - me.y, len = Math.hypot(vx, vy) || 1;
    demoState.bullets.push({ x: me.x, y: me.y, vx: vx / len * 560, vy: vy / len * 560, r: 4, life: 1 }); me.lastShot = demoClock;
  }
  players.slice(1).forEach((bot, i) => {
    bot.angle += dt * (.4 + i * .1);
    bot.x = W / 2 + Math.cos(bot.angle + i * 2) * (135 + i * 22);
    bot.y = H / 2 + Math.sin(bot.angle + i * 2) * (105 + i * 15);
    if (targetEnemy && demoClock - (bot.lastShot || 0) > .38) {
      const vx = targetEnemy.x - bot.x, vy = targetEnemy.y - bot.y, len = Math.hypot(vx, vy) || 1;
      demoState.bullets.push({ x: bot.x, y: bot.y, vx: vx / len * 520, vy: vy / len * 520, r: 3, life: 1 }); bot.lastShot = demoClock;
    }
  });
  demoState.spawn -= dt;
  if (demoState.spawn <= 0 && demoState.enemies.length < 30) {
    demoState.spawn = Math.max(.45, 1.4 - demoState.wave * .08);
    const edge = Math.floor(Math.random() * 4);
    const x = edge === 1 ? W + 15 : edge === 3 ? -15 : Math.random() * W;
    const y = edge === 0 ? -15 : edge === 2 ? H + 15 : Math.random() * H;
    const size = Math.random() < .17 ? 22 : 15;
    demoState.enemies.push({ id: Math.random(), x, y, size, hp: size > 20 ? 3 : 1, maxHp: size > 20 ? 3 : 1, speed: 58 + demoState.wave * 6 });
  }
  demoState.enemies.forEach(e => {
    const vx = W / 2 - e.x, vy = H / 2 - e.y, len = Math.hypot(vx, vy) || 1;
    e.x += vx / len * e.speed * dt; e.y += vy / len * e.speed * dt;
    if (Math.hypot(e.x - W / 2, e.y - H / 2) < 40) { e.hp = 0; demoState.baseHp = Math.max(0, demoState.baseHp - (e.size > 20 ? 8 : 4)); demoState.effects.push({ x: e.x, y: e.y, age: 0, color: '#ff667e' }); }
  });
  demoState.bullets.forEach(b => {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H) b.dead = true;
    for (const e of demoState.enemies) if (e.hp > 0 && Math.hypot(b.x - e.x, b.y - e.y) < e.size + 5) { e.hp--; b.dead = true; if (e.hp <= 0) { demoState.score += e.size > 20 ? 30 : 10; demoState.effects.push({ x: e.x, y: e.y, age: 0, color: '#ffe28a' }); } break; }
  });
  demoState.bullets = demoState.bullets.filter(b => !b.dead);
  demoState.enemies = demoState.enemies.filter(e => e.hp > 0);
  demoState.effects = demoState.effects.map(e => ({ ...e, age: e.age + dt })).filter(e => e.age < .45);
  demoState.wave = 1 + Math.floor(demoState.score / 160);
  if (demoState.baseHp <= 0) { demoState.status = 'ended'; setOverlay('¡Fin de la demo!', `Los compañeros virtuales consiguieron ${demoState.score} puntos.`); }
  $('baseHpText').textContent = Math.round(demoState.baseHp); $('baseHpBar').style.width = `${demoState.baseHp}%`;
  $('scoreText').textContent = String(demoState.score).padStart(4, '0'); $('waveText').textContent = String(demoState.wave).padStart(2, '0');
}
function frame(now) {
  const dt = Math.min(.05, Math.max(.001, (now - lastFrame) / 1000)); lastFrame = now;
  if (localDemo && demoState) { updateDemo(dt); drawState(demoState, now); }
  else if (latestState) drawState(latestState, now);
  else { drawBackground(now); drawBase(now); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Cuando la pestaña se oculta, se liberan las teclas para evitar movimientos pegados.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { for (const key of Object.keys(pressed)) pressed[key] = false; pointerFiring = false; }
});
