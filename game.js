'use strict';

/* ============================================================
   Tank Battle — 坦克大战
   A top-down arcade tank shooter in the browser.
   All graphics are drawn with the Canvas API (no assets).
   ============================================================ */

// ---------- Constants ----------
const TILE = 40;
const COLS = 13;
const ROWS = 13;
const SIZE = TILE * COLS;                 // 520
const TANK = 34;                          // tank body size (px)
const PAD = (TILE - TANK) / 2;            // 3, centers a tank inside a tile
const BULLET = 8;                         // bullet size (px)

const DIR = { UP: 0, RIGHT: 1, DOWN: 2, LEFT: 3 };
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const DIR_ANGLE = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

const T = { EMPTY: 0, BRICK: 1, STEEL: 2, BASE: 3 };
const CHAR = { '.': T.EMPTY, 'B': T.BRICK, 'S': T.STEEL };

// Enemy archetypes: [color, dark, speed, fire interval, hp, score]
const ENEMY_TYPES = [
  { color: '#e74c3c', dark: '#a93226', speed: 95,  fire: 2.0, hp: 1, score: 100 },
  { color: '#e67e22', dark: '#b9770e', speed: 155, fire: 2.0, hp: 1, score: 200 },
  { color: '#f1c40f', dark: '#b7950b', speed: 95,  fire: 0.9, hp: 1, score: 300 },
  { color: '#9b59b6', dark: '#6c3483', speed: 80,  fire: 1.6, hp: 3, score: 400 },
];

const MAPS = [
  [
    '.............',
    '..B..B..B..B.',
    '.B.B.B.B.B.B.',
    '.B.B.....B.B.',
    '.B.B.BBB.B.B.',
    '.....B.B.....',
    'BB.B.B.B.B.BB',
    '.....B.B.....',
    '.B.B.BBB.B.B.',
    '.B.B.....B.B.',
    '.B.B.B.B.B.B.',
    '..B..B..B..B.',
    '.............',
  ],
  [
    '.............',
    '..S..S..S..S.',
    '.B.B.S.S.B.B.',
    '.B.......B.B.',
    '.B.S.BBB.S.B.',
    '.....B.B.....',
    'SS.B.B.B.B.SS',
    '.....B.B.....',
    '.B.S.BBB.S.B.',
    '.B.......B.B.',
    '.B.B.S.S.B.B.',
    '..S..S..S..S.',
    '.............',
  ],
  [
    '.............',
    'B.B.B.B.B.B.B',
    '.B.......B...',
    '.B.SS.SS.B...',
    '.B.B...B.B...',
    '...B.B.B.....',
    'B.S.B.B.B.S.B',
    '...B.B.B.....',
    '.B.B...B.B...',
    '.B.SS.SS.B...',
    '.B.......B...',
    'B.B.B.B.B.B.B',
    '.............',
  ],
];

const BASE_POS = { c: 6, r: 12 };
const PLAYER_SPAWN = { c: 4, r: 12 };
const SPAWN_POINTS = [{ c: 0, r: 0 }, { c: 6, r: 0 }, { c: 12, r: 0 }];

const POWERUP_TYPES = [
  { id: 'star',   color: '#e74c3c', label: '★', weight: 3 },
  { id: 'shield', color: '#3498db', label: '盾', weight: 2 },
  { id: 'bomb',   color: '#e67e22', label: 'B', weight: 2 },
  { id: 'clock',  color: '#2ecc71', label: 'T', weight: 2 },
  { id: 'heart',  color: '#ff5b5b', label: '+', weight: 1 },
];

// ---------- Canvas & DOM ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const elScore = document.getElementById('score');
const elLevel = document.getElementById('level');
const elLives = document.getElementById('lives');
const elWeapon = document.getElementById('weapon');
const elEnemies = document.getElementById('enemies');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySub = document.getElementById('overlay-sub');

// ---------- Sound (Web Audio, generated) ----------
const Sound = (() => {
  let ac = null;
  function ensure() {
    if (!ac) {
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
    }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(freq, dur, type, vol, slide) {
    const a = ensure();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, a.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(1, slide), a.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.07, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g);
    g.connect(a.destination);
    o.start();
    o.stop(a.currentTime + dur);
  }
  return {
    unlock: ensure,
    shoot()   { tone(880, 0.06, 'square', 0.045, 220); },
    boom()    { tone(130, 0.28, 'sawtooth', 0.12, 40); },
    powerup() { tone(660, 0.12, 'square', 0.07); setTimeout(() => tone(990, 0.14, 'square', 0.07), 90); },
    hit()     { tone(200, 0.05, 'triangle', 0.08); },
    over()    { tone(300, 0.55, 'sawtooth', 0.1, 55); },
  };
})();

// ---------- Input ----------
const input = { dir: -1, fire: false };
const held = new Set();
let dirOrder = [];

function keyToDir(code) {
  switch (code) {
    case 'ArrowUp': case 'KeyW': return DIR.UP;
    case 'ArrowRight': case 'KeyD': return DIR.RIGHT;
    case 'ArrowDown': case 'KeyS': return DIR.DOWN;
    case 'ArrowLeft': case 'KeyA': return DIR.LEFT;
    default: return -1;
  }
}
function setDir(d) {
  if (!held.has(d)) { held.add(d); dirOrder.push(d); }
  input.dir = dirOrder[dirOrder.length - 1];
}
function clearDir(d) {
  held.delete(d);
  dirOrder = dirOrder.filter(x => x !== d);
  input.dir = dirOrder.length ? dirOrder[dirOrder.length - 1] : -1;
}
function resetInput() {
  held.clear();
  dirOrder = [];
  input.dir = -1;
  input.fire = false;
}

window.addEventListener('keydown', e => {
  Sound.unlock();
  const d = keyToDir(e.code);
  if (d >= 0) { setDir(d); e.preventDefault(); }
  if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') { input.fire = true; e.preventDefault(); }
  if (e.code === 'Enter') { handleStartKey(); }
  if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); }
});
window.addEventListener('keyup', e => {
  const d = keyToDir(e.code);
  if (d >= 0) clearDir(d);
  if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') input.fire = false;
});
window.addEventListener('blur', resetInput);

// Touch controls
document.querySelectorAll('#dpad .dir').forEach(btn => {
  const d = +btn.dataset.dir;
  btn.addEventListener('pointerdown', e => { e.preventDefault(); Sound.unlock(); setDir(d); });
  btn.addEventListener('pointerup', e => { e.preventDefault(); clearDir(d); });
  btn.addEventListener('pointerleave', e => { clearDir(d); });
  btn.addEventListener('pointercancel', e => { clearDir(d); });
});
const fireBtn = document.getElementById('fire-btn');
fireBtn.addEventListener('pointerdown', e => { e.preventDefault(); Sound.unlock(); input.fire = true; });
fireBtn.addEventListener('pointerup', e => { e.preventDefault(); input.fire = false; });
fireBtn.addEventListener('pointerleave', e => { input.fire = false; });
fireBtn.addEventListener('pointercancel', e => { input.fire = false; });

// ---------- Game state ----------
let state = 'menu';            // menu | playing | paused | clear | over
let grid = [];
let baseAlive = true;
let level = 1;
let score = 0;
let lives = 3;

let player = null;
let enemies = [];
let bullets = [];
let powerups = [];
let explosions = [];
let particles = [];

let spawnQueue = [];
let spawnTimer = 0;
let clearTimer = 0;
let respawnTimer = 0;
let freezeUntil = 0;
let messageTimer = 0;
let lastMessage = '';

// ---------- Small helpers ----------
function rand(a, b) { return a + Math.random() * (b - a); }
function irand(a, b) { return Math.floor(rand(a, b + 1)); }
function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function buildGrid(mapIndex) {
  const map = MAPS[mapIndex % MAPS.length];
  grid = [];
  for (let r = 0; r < ROWS; r++) {
    grid[r] = [];
    for (let c = 0; c < COLS; c++) {
      grid[r][c] = CHAR[map[r][c]] || T.EMPTY;
    }
  }
  protectBase();
}

// Build a brick "cage" around the base so it is never trivially open.
function protectBase() {
  for (let r = 11; r <= 12; r++) {
    for (let c = 3; c <= 9; c++) grid[r][c] = T.EMPTY;
  }
  grid[11][5] = T.BRICK; grid[11][6] = T.BRICK; grid[11][7] = T.BRICK;
  grid[12][5] = T.BRICK; grid[12][7] = T.BRICK;
  grid[12][6] = T.BASE;
  baseAlive = true;
}

function tileAt(c, r) {
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return T.STEEL;
  return grid[r][c];
}

function isSolid(t) { return t === T.BRICK || t === T.STEEL || t === T.BASE; }

function tilesOverlapping(x, y, size) {
  const out = [];
  const c0 = Math.floor(x / TILE);
  const c1 = Math.floor((x + size - 1) / TILE);
  const r0 = Math.floor(y / TILE);
  const r1 = Math.floor((y + size - 1) / TILE);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([c, r]);
  return out;
}

function blockedAt(x, y, size) {
  if (x < 0 || y < 0 || x + size > SIZE || y + size > SIZE) return true;
  for (const [c, r] of tilesOverlapping(x, y, size)) {
    if (isSolid(tileAt(c, r))) return true;
  }
  return false;
}

function collidesWithTanks(x, y, size, self) {
  const all = [player, ...enemies].filter(t => t && t.active && t !== self);
  for (const t of all) {
    if (rectsOverlap(x, y, size, size, t.x, t.y, TANK, TANK)) return t;
  }
  return null;
}

// ---------- Entity factories ----------
function makeTank(x, y, dir, opts) {
  return Object.assign({
    x, y, dir,
    active: true,
    moving: false,
    speed: 130,
    fireTimer: 0,
    fireInterval: 1.0,
    maxBullets: 1,
    hp: 1,
    color: '#2ecc71',
    dark: '#27ae60',
    flash: 0,
    shieldUntil: 0,
    weapon: 0,
    thinkTimer: 0,
    score: 100,
    type: 0,
  }, opts);
}

function makePlayer() {
  return makeTank(PLAYER_SPAWN.c * TILE + PAD, PLAYER_SPAWN.r * TILE + PAD, DIR.UP, {
    color: '#2ecc71',
    dark: '#1e8449',
    speed: 135,
    fireInterval: 0.28,
    maxBullets: 1,
    weapon: 0,
    shieldUntil: Date.now() + 3000,   // spawn protection
  });
}

function makeEnemy(type, sp) {
  const tp = ENEMY_TYPES[type];
  return makeTank(sp.c * TILE + PAD, sp.r * TILE + PAD, DIR.DOWN, {
    type,
    color: tp.color,
    dark: tp.dark,
    speed: tp.speed,
    fireInterval: tp.fire,
    hp: tp.hp,
    score: tp.score,
    shieldUntil: Date.now() + 900,   // brief spawn protection
  });
}

function buildSpawnQueue(levelNum) {
  const total = Math.min(4 + levelNum * 2, 20);
  const q = [];
  for (let i = 0; i < total; i++) {
    const pArmor = Math.min(0.05 + levelNum * 0.03, 0.25);
    const pPower = Math.min(0.10 + levelNum * 0.04, 0.30);
    const pFast  = Math.min(0.20 + levelNum * 0.03, 0.35);
    const r = Math.random();
    let type = 0;
    if (r < pArmor) type = 3;
    else if (r < pArmor + pPower) type = 2;
    else if (r < pArmor + pPower + pFast) type = 1;
    q.push(type);
  }
  for (let i = q.length - 1; i > 0; i--) {
    const j = irand(0, i);
    [q[i], q[j]] = [q[j], q[i]];
  }
  return q;
}

// ---------- Level / game flow ----------
function startLevel(n) {
  level = n;
  buildGrid(n - 1);
  enemies = [];
  bullets = [];
  powerups = [];
  explosions = [];
  particles = [];
  spawnQueue = buildSpawnQueue(n);
  spawnTimer = 0.9;
  respawnTimer = 0;
  freezeUntil = 0;
  player = makePlayer();
  updateHUD();
  showMessage('第 ' + n + ' 关');
}

function startGame() {
  if (state === 'playing' || state === 'paused') return;
  resetInput();
  score = 0;
  lives = 3;
  startLevel(1);
  state = 'playing';
  overlay.classList.add('hidden');
}

function handleStartKey() {
  if (state === 'menu' || state === 'over' || state === 'clear') startGame();
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    showOverlay('已暂停', '按 P / Esc 继续');
  } else if (state === 'paused') {
    state = 'playing';
    overlay.classList.add('hidden');
  }
}

function gameOver(reason) {
  if (state !== 'playing') return;
  state = 'over';
  Sound.over();
  const title = reason === 'base' ? '基地被摧毁!' : '游戏结束';
  showOverlay(title, '最终得分 ' + score + ' · 按 Enter 重新开始');
}

function levelClear() {
  state = 'clear';
  clearTimer = 2.2;
  showOverlay('过关!', '得分 ' + score + ' · 准备下一关...');
}

function showOverlay(title, sub) {
  overlayTitle.textContent = title;
  overlaySub.textContent = sub;
  overlay.classList.remove('hidden');
}

function showMessage(text) {
  lastMessage = text;
  messageTimer = 1.6;
}

// ---------- Movement ----------
function moveTank(tank, dir, dt) {
  const dist = tank.speed * dt;
  const nx = tank.x + DX[dir] * dist;
  const ny = tank.y + DY[dir] * dist;
  if (!blockedAt(nx, ny, TANK) && !collidesWithTanks(nx, ny, TANK, tank)) {
    tank.x = nx;
    tank.y = ny;
    return true;
  }
  return false;
}

function snappedPos(tank, dir) {
  let x = tank.x;
  let y = tank.y;
  if (dir === DIR.UP || dir === DIR.DOWN) {
    const col = Math.round((tank.x - PAD) / TILE);
    x = col * TILE + PAD;
  } else {
    const row = Math.round((tank.y - PAD) / TILE);
    y = row * TILE + PAD;
  }
  return { x, y };
}

function canMoveDir(e, d) {
  const nx = e.x + DX[d] * 5;
  const ny = e.y + DY[d] * 5;
  return !blockedAt(nx, ny, TANK) && !collidesWithTanks(nx, ny, TANK, e);
}

function chooseDirection(e) {
  // Bias toward moving down (toward the base), fall back to a random free direction.
  const options = [DIR.DOWN, DIR.DOWN, DIR.DOWN, DIR.UP, DIR.LEFT, DIR.RIGHT];
  for (let i = 0; i < 12; i++) {
    const d = options[irand(0, options.length - 1)];
    if (canMoveDir(e, d)) { e.dir = d; return; }
  }
  e.dir = DIR.DOWN;
}

// ---------- Firing ----------
function countBullets(owner) {
  let n = 0;
  for (const b of bullets) if (b.active && b.owner === owner) n++;
  return n;
}

function fire(tank, owner) {
  const size = BULLET;
  const offset = TANK / 2 + 4;
  const bx = tank.x + TANK / 2 - size / 2 + DX[tank.dir] * offset;
  const by = tank.y + TANK / 2 - size / 2 + DY[tank.dir] * offset;
  bullets.push({
    x: bx,
    y: by,
    dir: tank.dir,
    owner,
    speed: owner === 'player' ? 400 : 260,
    canBreakSteel: owner === 'player' && player.weapon >= 2,
    active: true,
    size,
  });
  Sound.shoot();
}

function updatePlayer(dt) {
  if (!player.active) return;
  const p = player;

  // Turn: snap to the nearest lane if the target lane is free.
  if (input.dir >= 0 && input.dir !== p.dir) {
    const s = snappedPos(p, input.dir);
    if (!blockedAt(s.x, s.y, TANK) && !collidesWithTanks(s.x, s.y, TANK, p)) {
      p.dir = input.dir;
      p.x = s.x;
      p.y = s.y;
    }
  }

  // Move.
  p.moving = moveTank(p, p.dir, dt);

  // Fire.
  p.fireTimer -= dt;
  if (input.fire && p.fireTimer <= 0 && countBullets('player') < p.maxBullets) {
    fire(p, 'player');
    p.fireTimer = p.fireInterval;
  }
}

function updateEnemy(e, dt) {
  if (!e.active) return;
  const now = Date.now();
  const frozen = now < freezeUntil;

  // Fire (unless still protected from spawn or frozen).
  if (!frozen && e.shieldUntil <= now) {
    e.fireTimer -= dt;
    if (e.fireTimer <= 0) {
      fire(e, 'enemy');
      e.fireTimer = e.fireInterval * rand(0.8, 1.35);
    }
  }

  // Move.
  if (!frozen) {
    if (!moveTank(e, e.dir, dt)) {
      e.thinkTimer -= dt;
      if (e.thinkTimer <= 0) {
        chooseDirection(e);
        e.thinkTimer = 0.3;
      }
    }
  }
}

function updateSpawning(dt) {
  spawnTimer -= dt;
  if (spawnQueue.length === 0) return;
  const maxActive = Math.min(4, 3 + Math.floor(level / 3));
  if (enemies.length >= maxActive) return;
  if (spawnTimer > 0) return;

  const type = spawnQueue.shift();
  let spawned = null;
  for (const sp of SPAWN_POINTS) {
    const x = sp.c * TILE + PAD;
    const y = sp.r * TILE + PAD;
    if (!collidesWithTanks(x, y, TANK, null)) {
      spawned = makeEnemy(type, sp);
      break;
    }
  }
  if (!spawned) {
    spawnQueue.unshift(type);
    spawnTimer = 0.4;
    return;
  }
  enemies.push(spawned);
  spawnTimer = rand(1.1, 2.0);
}

// ---------- Bullets & collisions ----------
function updateBullets(dt) {
  for (const b of bullets) {
    if (!b.active) continue;
    const dist = b.speed * dt;
    const steps = Math.max(1, Math.ceil(dist / 6));
    const step = dist / steps;
    for (let i = 0; i < steps && b.active; i++) {
      b.x += DX[b.dir] * step;
      b.y += DY[b.dir] * step;
      bulletCollide(b);
    }
  }
  bullets = bullets.filter(b => b.active);
}

function bulletCollide(b) {
  // Out of bounds.
  if (b.x < 0 || b.y < 0 || b.x + b.size > SIZE || b.y + b.size > SIZE) {
    b.active = false;
    addExplosion(b.x, b.y, false);
    return;
  }

  // Walls.
  for (const [c, r] of tilesOverlapping(b.x, b.y, b.size)) {
    const t = tileAt(c, r);
    if (t === T.BRICK) {
      grid[r][c] = T.EMPTY;
      b.active = false;
      addExplosion(c * TILE + TILE / 2, r * TILE + TILE / 2, false);
      spawnDebris(c, r);
      Sound.hit();
      return;
    }
    if (t === T.STEEL) {
      if (b.canBreakSteel) grid[r][c] = T.EMPTY;
      b.active = false;
      addExplosion(b.x, b.y, false);
      return;
    }
    if (t === T.BASE) {
      b.active = false;
      if (b.owner === 'enemy') destroyBase();
      return;
    }
  }

  // Bullet vs bullet (cancel).
  for (const o of bullets) {
    if (o === b || !o.active || o.owner === b.owner) continue;
    if (rectsOverlap(b.x, b.y, b.size, b.size, o.x, o.y, o.size, o.size)) {
      b.active = false;
      o.active = false;
      addExplosion(b.x, b.y, false);
      return;
    }
  }

  // Bullet vs tank.
  if (b.owner === 'player') {
    for (const e of enemies) {
      if (!e.active) continue;
      if (rectsOverlap(b.x, b.y, b.size, b.size, e.x, e.y, TANK, TANK)) {
        b.active = false;
        hitEnemy(e);
        return;
      }
    }
  } else {
    if (player.active && rectsOverlap(b.x, b.y, b.size, b.size, player.x, player.y, TANK, TANK)) {
      b.active = false;
      hitPlayer();
    }
  }
}

function hitEnemy(e) {
  e.hp--;
  e.flash = 0.12;
  Sound.hit();
  if (e.hp <= 0) {
    e.active = false;
    addExplosion(e.x + TANK / 2, e.y + TANK / 2, true);
    Sound.boom();
    score += e.score;
    maybeDropPowerup(e.x, e.y);
    updateHUD();
  }
}

function hitPlayer() {
  const now = Date.now();
  if (player.shieldUntil > now) {
    addExplosion(player.x + TANK / 2, player.y + TANK / 2, false);
    return;
  }
  player.active = false;
  addExplosion(player.x + TANK / 2, player.y + TANK / 2, true);
  Sound.boom();
  lives--;
  updateHUD();
  if (lives <= 0) {
    gameOver('lives');
    return;
  }
  respawnTimer = 1.2;
}

function respawnPlayer() {
  player = makePlayer();
}

function destroyBase() {
  if (!baseAlive) return;
  baseAlive = false;
  grid[BASE_POS.r][BASE_POS.c] = T.EMPTY;
  addExplosion(BASE_POS.c * TILE + TILE / 2, BASE_POS.r * TILE + TILE / 2, true);
  Sound.boom();
  gameOver('base');
}

// ---------- Power-ups ----------
function pickWeighted(list) {
  const total = list.reduce((s, p) => s + p.weight, 0);
  let r = Math.random() * total;
  for (const p of list) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return list[0];
}

function maybeDropPowerup(x, y) {
  if (Math.random() > 0.28) return;
  const type = pickWeighted(POWERUP_TYPES);
  const gx = Math.round(x / TILE) * TILE + 8;
  const gy = Math.round(y / TILE) * TILE + 8;
  powerups.push({ x: gx, y: gy, type: type.id, active: true, t: 0 });
}

function applyPowerup(p) {
  switch (p.type) {
    case 'star':
      if (player.weapon < 2) player.weapon++;
      player.maxBullets = player.weapon + 1;
      break;
    case 'shield':
      player.shieldUntil = Date.now() + 8000;
      break;
    case 'bomb':
      for (const e of enemies) {
        if (e.active) {
          e.active = false;
          score += e.score;
          addExplosion(e.x + TANK / 2, e.y + TANK / 2, true);
        }
      }
      Sound.boom();
      break;
    case 'clock':
      freezeUntil = Date.now() + 6000;
      break;
    case 'heart':
      lives = Math.min(lives + 1, 6);
      break;
  }
  Sound.powerup();
  addExplosion(p.x + 12, p.y + 12, false);
  updateHUD();
}

function updatePowerups(dt) {
  for (const p of powerups) {
    p.t += dt;
    if (!p.active || !player.active) continue;
    if (rectsOverlap(p.x, p.y, 24, 24, player.x, player.y, TANK, TANK)) {
      p.active = false;
      applyPowerup(p);
    }
  }
  powerups = powerups.filter(p => p.active);
}

// ---------- Effects ----------
function addExplosion(x, y, big) {
  explosions.push({ x, y, big, life: 0, maxLife: big ? 0.4 : 0.25 });
}

function spawnDebris(c, r) {
  for (let i = 0; i < 6; i++) {
    particles.push({
      x: c * TILE + TILE / 2,
      y: r * TILE + TILE / 2,
      vx: rand(-70, 70),
      vy: rand(-70, 70),
      life: rand(0.3, 0.55),
      maxLife: 0.55,
    });
  }
}

function updateFx(dt) {
  for (const e of explosions) e.life += dt;
  explosions = explosions.filter(e => e.life < e.maxLife);
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  particles = particles.filter(p => p.life > 0);
}

// ---------- Main update ----------
function update(dt) {
  if (messageTimer > 0) messageTimer -= dt;
  if (freezeUntil && freezeUntil < Date.now()) freezeUntil = 0;

  updatePlayer(dt);
  for (const e of enemies) updateEnemy(e, dt);
  updateSpawning(dt);
  updateBullets(dt);
  updatePowerups(dt);
  updateFx(dt);

  if (player.flash > 0) player.flash -= dt;
  for (const e of enemies) if (e.flash > 0) e.flash -= dt;

  // Respawn the player after a death delay.
  if (!player.active && respawnTimer > 0) {
    respawnTimer -= dt;
    if (respawnTimer <= 0 && lives > 0) respawnPlayer();
  }

  enemies = enemies.filter(e => e.active);

  // Level clear: everything spawned and destroyed.
  if (state === 'playing' && spawnQueue.length === 0 && enemies.length === 0) {
    levelClear();
  }

  updateHUD();
}

function updateHUD() {
  elScore.textContent = score;
  elLevel.textContent = level;
  elLives.textContent = lives;
  elLives.classList.toggle('danger', lives <= 1);
  elWeapon.textContent = '★'.repeat((player ? player.weapon : 0) + 1);
  elEnemies.textContent = enemies.length + spawnQueue.length;
}

// ---------- Rendering ----------
function render() {
  ctx.clearRect(0, 0, SIZE, SIZE);
  drawBackground();
  drawGrid();
  drawBase();
  drawPowerups();
  drawTanks();
  drawBullets();
  drawFx();
  drawMessage();
}

function drawBackground() {
  ctx.fillStyle = '#0f0f14';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  ctx.lineWidth = 1;
  for (let i = 1; i < COLS; i++) {
    ctx.beginPath(); ctx.moveTo(i * TILE, 0); ctx.lineTo(i * TILE, SIZE); ctx.stroke();
  }
  for (let i = 1; i < ROWS; i++) {
    ctx.beginPath(); ctx.moveTo(0, i * TILE); ctx.lineTo(SIZE, i * TILE); ctx.stroke();
  }
}

function drawGrid() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = grid[r][c];
      if (t === T.BRICK) drawBrick(c * TILE, r * TILE);
      else if (t === T.STEEL) drawSteel(c * TILE, r * TILE);
    }
  }
}

function drawBrick(x, y) {
  ctx.fillStyle = '#c05a2a';
  ctx.fillRect(x, y, TILE, TILE);
  ctx.strokeStyle = '#8a3d1a';
  ctx.lineWidth = 1;
  for (let i = 0; i <= TILE; i += 10) {
    ctx.beginPath(); ctx.moveTo(x + i, y); ctx.lineTo(x + i, y + TILE); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(x, y + 20); ctx.lineTo(x + TILE, y + 20); ctx.stroke();
}

function drawSteel(x, y) {
  ctx.fillStyle = '#88919c';
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = '#c3cbd4';
  ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
  ctx.fillStyle = '#6a7680';
  ctx.fillRect(x + 8, y + 8, TILE - 16, TILE - 16);
  ctx.strokeStyle = '#4a5258';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
}

function drawBase() {
  const x = BASE_POS.c * TILE;
  const y = BASE_POS.r * TILE;
  if (baseAlive) {
    const pulse = 0.6 + 0.4 * Math.sin(Date.now() / 200);
    ctx.fillStyle = '#14141c';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = `rgba(46, 204, 113, ${pulse})`;
    ctx.beginPath();
    ctx.moveTo(x + TILE / 2, y + 4);
    ctx.lineTo(x + TILE - 4, y + TILE / 2);
    ctx.lineTo(x + TILE / 2, y + TILE - 4);
    ctx.lineTo(x + 4, y + TILE / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e6f9ee';
    ctx.beginPath();
    ctx.arc(x + TILE / 2, y + TILE / 2, 5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#222';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 6, y + 6); ctx.lineTo(x + TILE - 6, y + TILE - 6);
    ctx.moveTo(x + TILE - 6, y + 6); ctx.lineTo(x + 6, y + TILE - 6);
    ctx.stroke();
  }
}

function drawTank(t) {
  if (!t.active) return;
  const now = Date.now();
  const half = TANK / 2;

  ctx.save();
  ctx.translate(t.x + half, t.y + half);
  ctx.rotate(DIR_ANGLE[t.dir]);

  // Treads.
  ctx.fillStyle = t.dark;
  ctx.fillRect(-half, -half, 6, TANK);
  ctx.fillRect(half - 6, -half, 6, TANK);

  // Hull.
  ctx.fillStyle = t.flash > 0 ? '#ffffff' : t.color;
  ctx.fillRect(-half + 5, -half + 5, TANK - 10, TANK - 10);

  // Turret.
  ctx.fillStyle = t.dark;
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fill();

  // Barrel (points up in local space).
  ctx.fillStyle = t.color;
  ctx.fillRect(-3, -half, 6, half - 3);

  ctx.restore();

  // Shield / spawn-protection ring.
  if (t.shieldUntil > now) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(t.x + half, t.y + half, half + 5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBullets() {
  for (const b of bullets) {
    if (!b.active) continue;
    ctx.fillStyle = b.owner === 'player' ? '#f5f3b0' : '#ff8a80';
    ctx.fillRect(b.x, b.y, b.size, b.size);
    ctx.fillStyle = b.owner === 'player' ? '#fff' : '#ffd0cb';
    ctx.fillRect(b.x + 2, b.y + 2, b.size - 4, b.size - 4);
  }
}

function drawPowerups() {
  for (const p of powerups) {
    if (!p.active) continue;
    const bob = Math.sin(p.t * 5) * 2;
    const x = p.x;
    const y = p.y + bob;
    const meta = POWERUP_TYPES.find(pt => pt.id === p.type);

    ctx.fillStyle = 'rgba(10,10,16,0.85)';
    ctx.fillRect(x, y, 24, 24);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, 22, 22);

    ctx.fillStyle = meta.color;
    ctx.font = 'bold 13px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.label, x + 12, y + 13);
  }
}

function drawFx() {
  for (const e of explosions) {
    const p = e.life / e.maxLife;
    const r = (e.big ? 26 : 13) * (0.3 + p);
    const alpha = 1 - p;
    ctx.strokeStyle = `rgba(255, ${Math.floor(210 * alpha)}, 0, ${alpha})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = '#c07a3a';
    ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    ctx.globalAlpha = 1;
  }
}

function drawMessage() {
  if (messageTimer <= 0) return;
  const a = Math.min(1, messageTimer);
  ctx.font = 'bold 36px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = `rgba(0,0,0,${0.45 * a})`;
  ctx.fillRect(0, SIZE / 2 - 40, SIZE, 80);
  ctx.fillStyle = `rgba(255,255,255,${a})`;
  ctx.fillText(lastMessage, SIZE / 2, SIZE / 2);
}

// ---------- Main loop ----------
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  if (state === 'playing') {
    update(dt);
  } else if (state === 'clear') {
    clearTimer -= dt;
    updateFx(dt);
    if (clearTimer <= 0) {
      startLevel(level + 1);
      state = 'playing';
      overlay.classList.add('hidden');
    }
  }

  render();
}

// ---------- Boot ----------
showOverlay('坦克大战', '按 Enter 开始游戏');
updateHUD();
requestAnimationFrame(loop);
