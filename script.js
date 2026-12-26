/* ============================================================
   FERAS DO ECLIPSE — protótipo de luta 2D (HTML/CSS/Canvas JS)
   Arquivo único de lógica: estado do jogo, personagens, entrada,
   colisões, animações, interface e IA. Sem bibliotecas externas.
   ============================================================ */
(() => {
'use strict';

/* ---------------- Utilidades ---------------- */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, f) { // f<1 escurece, f>1 clareia para branco
  const [r, g, b] = hexRgb(hex);
  if (f >= 1) {
    const t = clamp(f - 1, 0, 1);
    return 'rgb(' + Math.round(r + (255 - r) * t) + ',' + Math.round(g + (255 - g) * t) + ',' + Math.round(b + (255 - b) * t) + ')';
  }
  return 'rgb(' + Math.round(r * f) + ',' + Math.round(g * f) + ',' + Math.round(b * f) + ')';
}
function rr(c, x, y, w, h, r) { // retângulo arredondado
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/* ---------------- Configurações e controles salvos ---------------- */
const SAVE_KEY = 'feras-do-eclipse-v1';
const DEFAULT_BINDINGS = {
  p1: { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', quick: 'KeyF', strong: 'KeyG', block: 'KeyH', special: 'KeyJ' },
  p2: { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', quick: 'Digit1', strong: 'Digit2', block: 'Digit3', special: 'Digit4' }
};
function loadSaved() {
  const fallback = {
    settings: { sound: true, volume: 0.7, reduceShake: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches },
    bindings: JSON.parse(JSON.stringify(DEFAULT_BINDINGS))
  };
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return fallback;
    const data = JSON.parse(raw);
    if (data.settings) Object.assign(fallback.settings, data.settings);
    if (data.bindings) {
      for (const side of ['p1', 'p2']) {
        if (data.bindings[side]) Object.assign(fallback.bindings[side], data.bindings[side]);
      }
    }
    return fallback;
  } catch (e) { return fallback; }
}
const saved = loadSaved();
const settings = saved.settings;
let bindings = saved.bindings;
function saveAll() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ settings, bindings })); } catch (e) { /* armazenamento indisponível: segue o jogo */ }
}

/* ---------------- Áudio (Web Audio API, sem arquivos) ---------------- */
const AudioSys = {
  ctx: null, gain: null, noiseBuf: null,
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = settings.sound ? settings.volume : 0;
      this.gain.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  },
  setGain() {
    if (this.gain && this.ctx) this.gain.gain.setValueAtTime(settings.sound ? settings.volume : 0, this.ctx.currentTime);
  },
  tone(f0, f1, dur, type, vol, delay) {
    if (!this.ctx || !settings.sound) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, f0), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); g.connect(this.gain);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  },
  noise(dur, vol, freq, type) {
    if (!this.ctx || !settings.sound || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq || 1000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.gain);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }
};
function sfx(name) {
  AudioSys.ensure();
  if (!AudioSys.ctx || !settings.sound) return;
  switch (name) {
    case 'click': AudioSys.tone(660, 920, 0.08, 'sine', 0.12); break;
    case 'swing': AudioSys.noise(0.12, 0.16, 1600, 'bandpass'); break;
    case 'swingStrong': AudioSys.noise(0.2, 0.22, 850); AudioSys.tone(200, 80, 0.18, 'sawtooth', 0.07); break;
    case 'hit': AudioSys.tone(170, 60, 0.12, 'square', 0.22); AudioSys.noise(0.08, 0.18, 900); break;
    case 'hitStrong': AudioSys.tone(130, 40, 0.26, 'square', 0.3); AudioSys.noise(0.2, 0.28, 600); break;
    case 'block': AudioSys.tone(950, 520, 0.09, 'triangle', 0.16); AudioSys.noise(0.06, 0.1, 3200, 'highpass'); break;
    case 'special': AudioSys.tone(280, 1250, 0.35, 'sawtooth', 0.11); AudioSys.tone(1250, 2400, 0.3, 'sine', 0.08, 0.05); break;
    case 'jump': AudioSys.tone(300, 540, 0.13, 'sine', 0.07); break;
    case 'ko': AudioSys.tone(420, 45, 0.75, 'sawtooth', 0.22); AudioSys.noise(0.45, 0.22, 500); break;
    case 'round': AudioSys.tone(523, 523, 0.12, 'triangle', 0.16); AudioSys.tone(784, 784, 0.16, 'triangle', 0.16, 0.13); break;
    case 'fight': AudioSys.tone(784, 784, 0.1, 'triangle', 0.18); AudioSys.tone(1046, 1046, 0.24, 'triangle', 0.2, 0.1); break;
    case 'deny': AudioSys.tone(150, 110, 0.09, 'square', 0.1); break;
  }
}

/* ---------------- Dados dos lutadores ---------------- */
const CHARACTERS = [
  {
    id: 'ravena', name: 'Ravena', species: 'Loba', speciesKey: 'wolf', tail: 1.0,
    style: 'Sombra ágil', difficulty: 'Fácil',
    desc: 'Veloz e evasiva como a própria sombra. Entra, bate e some antes que você pisque.',
    speed: 5, power: 3, range: 3, speedVal: 332, powerMul: 0.92, rangeVal: 6, hp: 96, scale: 0.98,
    special: 'dash', dashSpeed: 600, specialName: 'Dano Sombrio', armLong: 0,
    palettes: [
      { main: '#8d7bf0', dark: '#352a6e', accent: '#c9b8ff' },
      { main: '#5b93d6', dark: '#1f3559', accent: '#a8dcff' },
      { main: '#d65b84', dark: '#5e1f38', accent: '#ffb9cd' }
    ]
  },
  {
    id: 'brasa', name: 'Brasa', species: 'Tigre', speciesKey: 'tiger', tail: 0.75,
    style: 'Chama equilibrada', difficulty: 'Média',
    desc: 'Equilíbrio perfeito entre velocidade e força, com uma onda de energia flamejante.',
    speed: 3, power: 4, range: 3, speedVal: 290, powerMul: 1.06, rangeVal: 8, hp: 104, scale: 1.0,
    special: 'projectile', specialName: 'Onda Flamejante', armLong: 0,
    palettes: [
      { main: '#f0a13c', dark: '#6e3a12', accent: '#ffd23c' },
      { main: '#e05c4a', dark: '#5e2015', accent: '#ffb03c' },
      { main: '#f2d24b', dark: '#6e5510', accent: '#ff8a3d' }
    ]
  },
  {
    id: 'mako', name: 'Mako', species: 'Tubarão', speciesKey: 'shark', tail: 0.7,
    style: 'Investida das marés', difficulty: 'Média',
    desc: 'Alcance enorme e investidas como ondas do mar. Perfeito para manter distância.',
    speed: 3, power: 4, range: 5, speedVal: 294, powerMul: 1.08, rangeVal: 18, hp: 108, scale: 1.03,
    special: 'dash', dashSpeed: 700, specialName: 'Maré Cortante', armLong: 4,
    palettes: [
      { main: '#4fb3c9', dark: '#17404f', accent: '#8ff0ff' },
      { main: '#5b7de0', dark: '#1d2c5e', accent: '#9fd0ff' },
      { main: '#3fc9a7', dark: '#12503e', accent: '#8fffd8' }
    ]
  },
  {
    id: 'iris', name: 'Íris', species: 'Raposa', speciesKey: 'fox', tail: 1.35,
    style: 'Ilusão veloz', difficulty: 'Difícil',
    desc: 'A mais rápida da arena. Suas três ilusões de energia confundem quem fica parado.',
    speed: 5, power: 2, range: 4, speedVal: 340, powerMul: 0.85, rangeVal: 12, hp: 92, scale: 0.95,
    special: 'multi', specialName: 'Três Ilusões', armLong: 0,
    palettes: [
      { main: '#ef6fd0', dark: '#5e1f52', accent: '#8ff7ff' },
      { main: '#9d6bf0', dark: '#371f66', accent: '#ffb3ec' },
      { main: '#4fd0c9', dark: '#14454f', accent: '#ffe98a' }
    ]
  },
  {
    id: 'bastiao', name: 'Bastião', species: 'Gorila', speciesKey: 'gorilla', tail: 0,
    style: 'Força da montanha', difficulty: 'Média',
    desc: 'Lento, mas quase impossível de derrubar. Cada soco seu faz o templo inteiro tremer.',
    speed: 2, power: 5, range: 2, speedVal: 240, powerMul: 1.24, rangeVal: 0, hp: 124, scale: 1.1,
    special: 'wave', specialName: 'Punho Sísmico', armLong: 12,
    palettes: [
      { main: '#8a6a4a', dark: '#3a2a18', accent: '#d9a05b' },
      { main: '#6e7a5a', dark: '#26301c', accent: '#c9e08a' },
      { main: '#7a5a6e', dark: '#33202e', accent: '#e0a8c9' }
    ]
  },
  {
    id: 'quill', name: 'Quill', species: 'Ouriço', speciesKey: 'hedgehog', tail: 0.15,
    style: 'Técnica de espinhos', difficulty: 'Média',
    desc: 'Técnico e preciso: espinhos de energia disparam de longe para furar qualquer guarda.',
    speed: 3, power: 3, range: 5, speedVal: 300, powerMul: 1.0, rangeVal: 18, hp: 98, scale: 0.94,
    special: 'big', specialName: 'Flecha de Espinhos', armLong: 0,
    palettes: [
      { main: '#7ac74f', dark: '#2c521c', accent: '#d8ff8a' },
      { main: '#c9a23c', dark: '#54400f', accent: '#ffe98a' },
      { main: '#4fb3c9', dark: '#174a5e', accent: '#8ff0ff' }
    ]
  }
];

/* ---------------- Canvas e palco ---------------- */
const LOGICAL_W = 960, LOGICAL_H = 540, GROUND_Y = 468;
const ARENA_MIN = 58, ARENA_MAX = 902;
const canvas = $('game-canvas');
const ctx = canvas.getContext('2d');
let view = { s: 1, ox: 0, oy: 0 };
function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  const s = Math.min(window.innerWidth / LOGICAL_W, window.innerHeight / LOGICAL_H);
  view = { s: s * dpr, ox: ((window.innerWidth - LOGICAL_W * s) / 2) * dpr, oy: ((window.innerHeight - LOGICAL_H * s) / 2) * dpr };
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

const stars = [];
for (let i = 0; i < 120; i++) stars.push({ x: Math.random() * LOGICAL_W, y: Math.random() * 300, r: rand(0.6, 2), p: rand(0, TAU) });

/* ---------------- Partículas ---------------- */
const particles = [];
function addParticle(p) { if (particles.length < 420) particles.push(p); }
function burst(x, y, color, n, power, kind) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), sp = rand(power * 0.3, power);
    addParticle({
      type: kind || 'spark', x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      life: 0, max: rand(0.25, 0.6), size: rand(2, 4.5), color,
      rot: rand(0, TAU), vr: rand(-8, 8)
    });
  }
}
function dust(x, y, n, spread) {
  for (let i = 0; i < n; i++) {
    addParticle({
      type: 'dust', x: x + rand(-14, 14), y: y - rand(0, 6),
      vx: rand(-spread, spread), vy: rand(-46, -8),
      life: 0, max: rand(0.35, 0.8), size: rand(5, 11), color: '#cbb6e8', rot: 0, vr: 0
    });
  }
}
function ringBurst(x, y, color) {
  addParticle({ type: 'ring', x, y, vx: 0, vy: 0, life: 0, max: 0.4, size: 8, color, rot: 0, vr: 0 });
}
function floatText(x, y, text, color, size) {
  addParticle({ type: 'text', x, y, vx: 0, vy: -52, life: 0, max: 0.95, size: size || 22, color: color || '#ffd9a0', text, rot: 0, vr: 0 });
}
function ember(x, y) {
  addParticle({
    type: 'ember', x, y, vx: rand(-14, 14), vy: rand(-38, -14),
    life: 0, max: rand(2.2, 4.5), size: rand(1.4, 3.2),
    color: Math.random() < 0.5 ? '#ffb454' : '#b18cff', rot: rand(0, TAU), vr: rand(-2, 2)
  });
}
function trailDot(x, y, color, size) {
  addParticle({ type: 'trail', x, y, vx: rand(-16, 16), vy: rand(-16, 16), life: 0, max: rand(0.25, 0.5), size: size || rand(4, 8), color, rot: 0, vr: 0 });
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    if (p.life >= p.max) { particles.splice(i, 1); continue; }
    if (p.type === 'spark') { p.vy += 520 * dt; p.vx *= (1 - 2.4 * dt); }
    if (p.type === 'ember') { p.x += Math.sin(p.life * 3 + p.rot) * 12 * dt; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
  }
}
function drawParticles(c) {
  for (const p of particles) {
    const k = 1 - p.life / p.max;
    c.save();
    c.globalAlpha = clamp(k * 1.4, 0, 1);
    if (p.type === 'spark') {
      c.strokeStyle = p.color; c.lineWidth = p.size * 0.7; c.lineCap = 'round';
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); c.stroke();
    } else if (p.type === 'ring') {
      c.strokeStyle = p.color; c.lineWidth = 3.5 * k + 0.5;
      c.beginPath(); c.arc(p.x, p.y, p.size + (1 - k) * 52, 0, TAU); c.stroke();
    } else if (p.type === 'text') {
      c.font = '900 ' + p.size + 'px Impact, "Arial Black", sans-serif';
      c.textAlign = 'center';
      c.lineWidth = 5; c.strokeStyle = 'rgba(20,4,40,0.9)';
      c.strokeText(p.text, p.x, p.y);
      c.fillStyle = p.color; c.fillText(p.text, p.x, p.y);
    } else {
      c.globalAlpha = (p.type === 'dust' ? 0.35 : 0.85) * k;
      c.fillStyle = p.color;
      const s = p.type === 'dust' ? p.size * (1.6 - k * 0.6) : p.size * (0.5 + k * 0.5);
      c.beginPath(); c.arc(p.x, p.y, s, 0, TAU); c.fill();
    }
    c.restore();
  }
}

/* ---------------- Cenário: Templo do Eclipse ---------------- */
function drawTower(c, x, baseY, w, seed) {
  c.fillStyle = '#1d0b33';
  let y = baseY, ww = w;
  for (let lvl = 0; lvl < 4; lvl++) {
    const h = 34;
    c.fillRect(x - ww / 2, y - h, ww, h);
    // telhado curvo
    c.beginPath();
    c.moveTo(x - ww / 2 - 12, y - h);
    c.quadraticCurveTo(x, y - h - 16, x + ww / 2 + 12, y - h);
    c.quadraticCurveTo(x, y - h - 5, x - ww / 2 - 12, y - h);
    c.fill();
    // janelas acesas
    c.fillStyle = 'rgba(255,180,84,0.85)';
    for (let i = -1; i <= 1; i++) {
      if (Math.sin(seed * 7 + lvl * 3 + i * 5) > -0.2) c.fillRect(x + i * (ww / 3.2) - 3, y - h + 12, 6, 9);
    }
    c.fillStyle = '#1d0b33';
    y -= h + 6; ww *= 0.78;
  }
  c.fillRect(x - 1.5, y - 18, 3, 18);
}
function drawBackground(c, t, focusX) {
  // céu
  const sky = c.createLinearGradient(0, 0, 0, GROUND_Y);
  sky.addColorStop(0, '#0d0518');
  sky.addColorStop(0.42, '#2b0f3d');
  sky.addColorStop(0.72, '#5e1c44');
  sky.addColorStop(1, '#8a3a3f');
  c.fillStyle = sky;
  c.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // estrelas
  for (const s of stars) {
    const a = 0.35 + 0.3 * Math.sin(t * 1.6 + s.p);
    if (a <= 0.05) continue;
    c.globalAlpha = a;
    c.fillStyle = '#e8dcff';
    c.beginPath(); c.arc(s.x, s.y, s.r, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;

  // lua eclipsada com coroa
  const mx = 480, my = 116;
  const corona = c.createRadialGradient(mx, my, 50, mx, my, 150);
  corona.addColorStop(0, 'rgba(255,190,110,0.5)');
  corona.addColorStop(0.5, 'rgba(255,150,80,0.16)');
  corona.addColorStop(1, 'rgba(255,150,80,0)');
  c.fillStyle = corona;
  c.beginPath(); c.arc(mx, my, 150, 0, TAU); c.fill();
  c.save();
  c.translate(mx, my); c.rotate(t * 0.02);
  c.fillStyle = 'rgba(255,205,140,0.5)';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU, len = 68 + (i % 2 ? 16 : 30) + Math.sin(t * 2 + i) * 4;
    c.save(); c.rotate(a);
    c.beginPath();
    c.moveTo(56, -3.5); c.lineTo(56 + len, 0); c.lineTo(56, 3.5);
    c.closePath(); c.fill();
    c.restore();
  }
  c.restore();
  const disc = c.createRadialGradient(mx - 14, my - 14, 8, mx, my, 60);
  disc.addColorStop(0, '#241238');
  disc.addColorStop(1, '#0a0414');
  c.fillStyle = disc;
  c.beginPath(); c.arc(mx, my, 58, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(255,190,110,0.85)'; c.lineWidth = 3;
  c.beginPath(); c.arc(mx, my, 58, 0, TAU); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.05)';
  c.beginPath(); c.arc(mx - 18, my + 8, 9, 0, TAU); c.fill();
  c.beginPath(); c.arc(mx + 16, my - 12, 6, 0, TAU); c.fill();

  // raios suaves de luz da lua sobre a arena (camada de profundidade)
  c.save();
  c.translate(mx, my); c.rotate(Math.sin(t * 0.07) * 0.04);
  c.fillStyle = 'rgba(255,205,140,0.05)';
  for (const ro of [-0.35, -0.08, 0.22]) {
    c.save(); c.rotate(ro);
    c.beginPath();
    c.moveTo(-14, 40); c.lineTo(14, 40); c.lineTo(120, 420); c.lineTo(-120, 420);
    c.closePath(); c.fill();
    c.restore();
  }
  c.restore();

  const par = (focusX - 480) * 0.035; // parallax suave

  // montanhas distantes
  c.fillStyle = '#17082c';
  c.beginPath();
  c.moveTo(0, GROUND_Y);
  const peaks = [[0, 320], [110, 258], [230, 318], [350, 272], [470, 322], [590, 262], [720, 318], [840, 268], [960, 322]];
  for (const [px, py] of peaks) c.lineTo(px - par * 0.4, py);
  c.lineTo(LOGICAL_W, GROUND_Y); c.closePath(); c.fill();

  // templos ao fundo
  drawTower(c, 128 - par, GROUND_Y - 6, 92, 1);
  drawTower(c, 848 + par, GROUND_Y - 6, 104, 2);
  drawTower(c, 480 - par * 0.6, GROUND_Y - 10, 66, 3);

  // pilares em primeiro plano (laterais)
  for (const side of [-1, 1]) {
    const px = side < 0 ? 34 : LOGICAL_W - 68;
    c.fillStyle = '#12061f';
    c.fillRect(px, 150, 34, GROUND_Y - 150);
    c.fillRect(px - 6, 128, 46, 24);
    c.fillRect(px - 6, GROUND_Y - 26, 46, 26);
    c.strokeStyle = 'rgba(177,140,255,0.16)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(px + 10, 190); c.lineTo(px + 16, 260); c.lineTo(px + 9, 330); c.stroke();
    // trepadeiras
    c.strokeStyle = 'rgba(52,110,62,0.8)'; c.lineWidth = 3;
    c.beginPath();
    c.moveTo(px + 28, 152);
    c.quadraticCurveTo(px + 38, 200, px + 30, 232);
    c.stroke();
    c.fillStyle = 'rgba(70,140,80,0.85)';
    c.beginPath(); c.arc(px + 34, 196, 4, 0, TAU); c.fill();
    c.beginPath(); c.arc(px + 29, 218, 3, 0, TAU); c.fill();
  }

  // chão de pedra
  const gnd = c.createLinearGradient(0, GROUND_Y, 0, LOGICAL_H);
  gnd.addColorStop(0, '#3a2140');
  gnd.addColorStop(0.25, '#271631');
  gnd.addColorStop(1, '#10071c');
  c.fillStyle = gnd;
  c.fillRect(0, GROUND_Y, LOGICAL_W, LOGICAL_H - GROUND_Y);
  c.fillStyle = 'rgba(255,170,90,0.13)';
  c.fillRect(0, GROUND_Y, LOGICAL_W, 3);
  c.strokeStyle = 'rgba(10,4,20,0.55)'; c.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const y = GROUND_Y + 14 + i * i * 3.1;
    c.beginPath(); c.moveTo(0, y); c.lineTo(LOGICAL_W, y); c.stroke();
  }
  c.strokeStyle = 'rgba(10,4,20,0.4)';
  for (let i = -6; i <= 6; i++) {
    c.beginPath();
    c.moveTo(480 + i * 46, GROUND_Y + 4);
    c.lineTo(480 + i * 105, LOGICAL_H);
    c.stroke();
  }
  // círculo rúnico brilhante no centro da arena
  const pulse = 0.55 + 0.3 * Math.sin(t * 2.2);
  c.save();
  c.translate(480, GROUND_Y + 36);
  c.scale(1, 0.24);
  c.strokeStyle = 'rgba(255,170,80,' + (pulse * 0.8) + ')';
  c.lineWidth = 5;
  c.beginPath(); c.arc(0, 0, 248, 0, TAU); c.stroke();
  c.strokeStyle = 'rgba(177,140,255,' + (pulse * 0.7) + ')';
  c.lineWidth = 3;
  c.beginPath(); c.arc(0, 0, 205, 0, TAU); c.stroke();
  c.save(); c.rotate(t * 0.12);
  c.fillStyle = 'rgba(255,205,140,0.8)';
  for (let i = 0; i < 12; i++) {
    c.save(); c.rotate((i / 12) * TAU);
    c.fillRect(222, -4, 16, 8);
    c.restore();
  }
  c.restore();
  c.restore();

  // grama em silhueta no primeiro plano (base da tela)
  c.strokeStyle = 'rgba(6,3,12,0.9)'; c.lineWidth = 3; c.lineCap = 'round';
  for (let gx = 8; gx < LOGICAL_W; gx += 17) {
    const sway = Math.sin(t * 1.4 + gx * 0.11) * 4;
    const gh = 16 + ((gx * 7) % 13);
    c.beginPath();
    c.moveTo(gx, LOGICAL_H);
    c.quadraticCurveTo(gx + sway, LOGICAL_H - gh * 0.6, gx + sway * 1.6 - 3, LOGICAL_H - gh);
    c.stroke();
    c.beginPath();
    c.moveTo(gx + 6, LOGICAL_H);
    c.quadraticCurveTo(gx + 9 - sway, LOGICAL_H - gh * 0.5, gx + 12 - sway * 1.4, LOGICAL_H - gh * 0.75);
    c.stroke();
  }

  // vinheta cinematográfica
  const vig = c.createRadialGradient(480, 260, 240, 480, 270, 640);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(4,1,10,0.5)');
  c.fillStyle = vig;
  c.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
}

/* ---------------- Desenho dos lutadores (vetorial procedural) ---------------- */
function limb(c, x1, y1, x2, y2, x3, y3, w, colA, colB) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = colA; c.lineWidth = w;
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
  c.strokeStyle = colB; c.lineWidth = w;
  c.beginPath(); c.moveTo(x2, y2); c.lineTo(x3, y3); c.stroke();
}
function drawFigure(c, def, pal, o) {
  const dir = o.dir || 1;
  const t = o.t || 0;
  const flash = o.flash || 0;
  const MAIN = shade(pal.main, 1 + flash * 0.85);
  const DARK = shade(pal.dark, 1 + flash * 0.6);
  const ACC = shade(pal.accent, 1 + flash * 0.5);
  const LIGHT = shade(pal.main, 1.38 + flash * 0.4);
  const MID = shade(pal.main, 0.78);

  c.save();
  c.globalAlpha = o.alpha == null ? 1 : o.alpha;
  c.translate(o.x, o.y);
  if (o.koFall > 0) c.rotate(-dir * o.koFall * 1.42);
  const S = def.scale * (o.scaleMul || 1);
  c.scale(dir * S, S);

  const crouch = o.crouch || 0;
  const seed = o.seed || 0;
  let bob = Math.sin(t * 2.3 + seed) * 2;
  if (o.moving && o.grounded) bob = -Math.abs(Math.sin(o.walkPhase || 0)) * 3;
  if (o.victory) bob = -Math.abs(Math.sin(t * 5.5 + seed)) * 11;
  if (!o.grounded) bob = 0;

  let lean = 0;
  if (o.state === 'hit') lean = -7;
  if (o.attackType === 'quick' && o.attackT != null) lean = 5;
  if (o.attackType === 'strong' && o.attackT != null) lean = o.attackT < 0.35 ? -5 : 9;

  const hipY = -64 + crouch * 30 + bob * 0.35;
  const shoulderY = hipY - 44;
  const headR = def.speciesKey === 'gorilla' ? 23 : (def.speciesKey === 'hedgehog' ? 20 : 21);
  const headX = 7 + crouch * 5 + lean;
  const headY = shoulderY - headR - 3 + bob * 0.5;

  /* --- cauda --- */
  if (def.tail > 0.1) {
    const wag = Math.sin(t * 3.1 + seed) * (o.victory ? 7 : 3.5);
    const tl = 36 * def.tail;
    c.lineCap = 'round';
    c.strokeStyle = MID; c.lineWidth = def.speciesKey === 'fox' ? 15 : 11;
    c.beginPath();
    c.moveTo(-6, hipY + 8);
    c.quadraticCurveTo(-tl - 8, hipY + 2 + wag * 0.4, -tl - 18, hipY - 16 + wag);
    c.stroke();
    c.strokeStyle = ACC; c.lineWidth = def.speciesKey === 'fox' ? 10 : 8;
    c.beginPath();
    c.moveTo(-tl - 10, hipY - 6 + wag * 0.7);
    c.quadraticCurveTo(-tl - 15, hipY - 12 + wag * 0.85, -tl - 18, hipY - 16 + wag);
    c.stroke();
    if (def.speciesKey === 'shark') {
      c.fillStyle = ACC;
      c.beginPath();
      c.moveTo(-tl - 20, hipY - 26 + wag); c.lineTo(-tl - 34, hipY - 8 + wag); c.lineTo(-tl - 16, hipY - 2 + wag);
      c.closePath(); c.fill();
    }
  }

  /* --- pernas --- */
  let footF = { x: 14, y: -3 }, footB = { x: -14, y: -3 };
  if (!o.grounded) { footF = { x: 13, y: -24 }; footB = { x: -11, y: -33 }; }
  else if (o.moving) {
    const sw = Math.sin(o.walkPhase || 0) * 15;
    footF = { x: 13 + sw, y: -3 - Math.max(0, Math.cos(o.walkPhase || 0)) * 6 };
    footB = { x: -13 - sw * 0.9, y: -3 - Math.max(0, -Math.cos(o.walkPhase || 0)) * 6 };
  }
  if (crouch > 0.4) { footF.x = 19; footB.x = -18; }
  const kneeF = { x: (2 + footF.x) / 2 + 7, y: (hipY + footF.y) / 2 };
  const kneeB = { x: (-3 + footB.x) / 2 + 4, y: (hipY + footB.y) / 2 };
  limb(c, -3, hipY, kneeB.x, kneeB.y, footB.x, footB.y, 11, shade(pal.dark, 0.7 + flash * 0.4), shade(pal.dark, 0.8 + flash * 0.4));
  limb(c, 3, hipY, kneeF.x, kneeF.y, footF.x, footF.y, 11, DARK, shade(pal.dark, 1.12 + flash * 0.4));
  c.fillStyle = ACC;
  c.beginPath(); c.ellipse(footF.x + 3, footF.y - 1, 8, 4, 0, 0, TAU); c.fill();
  c.beginPath(); c.ellipse(footB.x + 3, footB.y - 1, 8, 4, 0, 0, TAU); c.fill();

  /* --- posições das mãos conforme o estado --- */
  const shF = { x: 10 + lean * 0.4, y: shoulderY + 5 };
  const shB = { x: -9 + lean * 0.3, y: shoulderY + 7 };
  let handF = { x: 29, y: shoulderY + 25 + (def.armLong || 0) * 0.6 };
  let handB = { x: 15, y: shoulderY + 35 + (def.armLong || 0) * 0.8 };
  if (!o.grounded && o.state !== 'attack' && o.state !== 'special') { handF = { x: 25, y: shoulderY - 2 }; handB = { x: -15, y: shoulderY + 15 }; }
  if (crouch > 0.4) { handF.y += 8; handB.y += 8; }
  let striking = false;
  if (o.blocking) { handF = { x: 31, y: shoulderY + 16 }; handB = { x: 26, y: shoulderY + 33 }; }
  if (o.victory) { handF = { x: 17, y: shoulderY - 32 + bob * 0.6 }; handB = { x: -17, y: shoulderY + 26 }; }
  if (o.state === 'hit') { handF = { x: 12, y: shoulderY + 38 }; handB = { x: -14, y: shoulderY + 30 }; }
  if ((o.state === 'attack' || o.state === 'special') && o.attackType === 'quick' && o.attackT != null) {
    const p = o.attackT;
    const ext = p < 0.32 ? easeOut(p / 0.32) : (p < 0.62 ? 1 : 1 - (p - 0.62) / 0.38);
    handF = { x: 29 + 36 * ext, y: shoulderY + 21 - 3 * ext };
    handB = { x: 4, y: shoulderY + 31 };
    striking = ext > 0.55;
  }
  if ((o.state === 'attack' || o.state === 'special') && o.attackType === 'strong' && o.attackT != null) {
    const p = o.attackT;
    let ext, lift;
    if (p < 0.36) { const w = p / 0.36; ext = -0.45 * w; lift = -16 * w; }
    else if (p < 0.55) { const w = (p - 0.36) / 0.19; ext = -0.45 + 1.85 * w; lift = -16 + 20 * w; }
    else { const w = (p - 0.55) / 0.45; ext = 1.4 - 1.4 * w; lift = 4; }
    handF = { x: 29 + 30 * ext, y: shoulderY + 22 + lift };
    handB = { x: 8, y: shoulderY + 33 };
    striking = ext > 0.7;
  }
  if (o.state === 'special') {
    handF = { x: 36, y: shoulderY + 20 };
    handB = { x: 30, y: shoulderY + 30 };
    striking = def.special === 'dash';
  }

  const elbF = { x: (shF.x + handF.x) / 2 + 2, y: (shF.y + handF.y) / 2 + 11 };
  const elbB = { x: (shB.x + handB.x) / 2 - 1, y: (shB.y + handB.y) / 2 + 12 };
  if (striking) { elbF.x = (shF.x + handF.x) / 2; elbF.y = (shF.y + handF.y) / 2 + 3; }

  /* --- braço de trás --- */
  limb(c, shB.x, shB.y, elbB.x, elbB.y, handB.x, handB.y, 10, MID, shade(pal.main, 0.85 + flash * 0.6));
  c.fillStyle = DARK;
  c.beginPath(); c.arc(handB.x, handB.y, 6, 0, TAU); c.fill();

  /* --- tronco --- */
  rr(c, -17 + lean * 0.3, shoulderY, 35, hipY - shoulderY + 15, 13);
  c.fillStyle = DARK; c.fill();
  c.strokeStyle = 'rgba(8,2,18,0.6)'; c.lineWidth = 2.5; c.stroke();
  c.save();
  rr(c, -17 + lean * 0.3, shoulderY, 35, hipY - shoulderY + 15, 13);
  c.clip();
  c.fillStyle = MAIN;
  c.beginPath();
  c.ellipse(4 + lean * 0.4, shoulderY + 24, def.speciesKey === 'gorilla' ? 15 : 12, 19, 0, 0, TAU);
  c.fill();
  c.strokeStyle = ACC; c.lineWidth = 6; c.globalAlpha = (o.alpha == null ? 1 : o.alpha) * 0.9;
  c.beginPath(); c.moveTo(-14, shoulderY + 2); c.lineTo(16, hipY + 4); c.stroke();
  c.globalAlpha = o.alpha == null ? 1 : o.alpha;
  if (def.speciesKey === 'tiger') {
    c.strokeStyle = 'rgba(30,14,4,0.65)'; c.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      c.beginPath(); c.moveTo(-13, shoulderY + 12 + i * 11); c.lineTo(-5, shoulderY + 16 + i * 11); c.stroke();
      c.beginPath(); c.moveTo(15, shoulderY + 10 + i * 11); c.lineTo(8, shoulderY + 14 + i * 11); c.stroke();
    }
  }
  if (def.speciesKey === 'shark') {
    c.fillStyle = ACC;
    c.beginPath();
    c.moveTo(-12, shoulderY - 10); c.lineTo(-26, shoulderY - 26); c.lineTo(-8, shoulderY - 24);
    c.closePath(); c.fill();
  }
  c.restore();
  rr(c, -17 + lean * 0.3, hipY - 3, 35, 9, 4);
  c.fillStyle = ACC; c.fill();

  /* --- cabeça --- */
  c.save();
  c.translate(headX, headY);
  const key = def.speciesKey;
  if (key === 'hedgehog') {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.72 + i * 0.19);
      const bx = Math.cos(a) * (headR - 3), by = Math.sin(a) * (headR - 3);
      const tx = Math.cos(a) * (headR + 13), ty = Math.sin(a) * (headR + 13);
      const px2 = Math.cos(a + Math.PI / 2) * 5, py2 = Math.sin(a + Math.PI / 2) * 5;
      c.fillStyle = DARK;
      c.beginPath();
      c.moveTo(bx + px2, by + py2); c.lineTo(tx, ty); c.lineTo(bx - px2, by - py2);
      c.closePath(); c.fill();
      c.fillStyle = ACC;
      c.beginPath(); c.arc(tx, ty, 2.2, 0, TAU); c.fill();
    }
  }
  if (key === 'wolf' || key === 'fox') {
    const big = key === 'fox' ? 1.18 : 1;
    c.fillStyle = MAIN;
    for (const sgn of [-1, 1]) {
      c.beginPath();
      c.moveTo(sgn * 3 - 7, -headR + 6);
      c.lineTo(sgn * 4 - 2, -headR - 13 * big);
      c.lineTo(sgn * 9 + 5, -headR + 5);
      c.closePath(); c.fill();
      c.fillStyle = ACC;
      c.beginPath();
      c.moveTo(sgn * 3 - 4, -headR + 2);
      c.lineTo(sgn * 4 - 1, -headR - 8 * big);
      c.lineTo(sgn * 7 + 4, -headR + 2);
      c.closePath(); c.fill();
      c.fillStyle = MAIN;
    }
  }
  if (key === 'tiger') {
    c.fillStyle = MAIN;
    for (const ex of [-12, 12]) {
      c.beginPath(); c.arc(ex, -headR + 3, 6.5, 0, TAU); c.fill();
      c.fillStyle = ACC;
      c.beginPath(); c.arc(ex, -headR + 3, 3, 0, TAU); c.fill();
      c.fillStyle = MAIN;
    }
  }
  if (key === 'shark') {
    c.fillStyle = ACC;
    c.beginPath();
    c.moveTo(-4, -headR + 4);
    c.quadraticCurveTo(2, -headR - 16, 12, -headR + 2);
    c.quadraticCurveTo(4, -headR - 4, -4, -headR + 4);
    c.closePath(); c.fill();
  }
  if (key === 'gorilla') {
    c.fillStyle = MID;
    for (const ex of [-headR, headR]) { c.beginPath(); c.arc(ex, 1, 6, 0, TAU); c.fill(); }
  }
  c.fillStyle = MAIN;
  c.beginPath(); c.arc(0, 0, headR, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(8,2,18,0.55)'; c.lineWidth = 2.5; c.stroke();
  if (key === 'wolf' || key === 'fox') {
    c.fillStyle = LIGHT;
    c.beginPath();
    c.moveTo(-headR + 6, 6); c.lineTo(-headR - 4, 14); c.lineTo(-6, 17); c.lineTo(-8, 6);
    c.closePath(); c.fill();
  }
  // focinho / boca por espécie
  if (key === 'wolf' || key === 'fox') {
    c.fillStyle = LIGHT;
    c.beginPath();
    c.moveTo(6, -3); c.lineTo(30, 5); c.lineTo(26, 12); c.lineTo(8, 13);
    c.closePath(); c.fill();
    c.fillStyle = '#20142e';
    c.beginPath(); c.ellipse(28, 5.5, 3.6, 2.8, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(20,10,30,0.6)'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(24, 11); c.lineTo(14, 12); c.stroke();
  } else if (key === 'tiger') {
    c.fillStyle = LIGHT;
    c.beginPath(); c.ellipse(13, 8, 12, 9, 0, 0, TAU); c.fill();
    c.fillStyle = '#7a2e22';
    c.beginPath();
    c.moveTo(20, 3); c.lineTo(26, 5); c.lineTo(21, 9); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(40,18,4,0.7)'; c.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      c.beginPath(); c.moveTo(-8 + i * 2, -headR + 2); c.lineTo(-5 + i * 2, -headR + 8); c.stroke();
    }
  } else if (key === 'shark') {
    c.fillStyle = LIGHT;
    c.beginPath();
    c.moveTo(4, -5); c.lineTo(27, 1); c.lineTo(25, 11); c.lineTo(6, 13);
    c.closePath(); c.fill();
    c.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const txp = 11 + i * 4.5;
      c.beginPath();
      c.moveTo(txp, 10.5); c.lineTo(txp + 2.2, 14.5); c.lineTo(txp + 4.4, 10.5);
      c.closePath(); c.fill();
    }
    c.strokeStyle = 'rgba(10,30,40,0.55)'; c.lineWidth = 2;
    c.beginPath(); c.arc(-7, 2, 7, -0.7, 0.9); c.stroke();
    c.beginPath(); c.arc(-11, 4, 7, -0.7, 0.9); c.stroke();
  } else if (key === 'gorilla') {
    c.fillStyle = LIGHT;
    c.beginPath(); c.ellipse(9, 10, 13, 10, 0, 0, TAU); c.fill();
    c.fillStyle = DARK;
    rr(c, -3, -11, 25, 7.5, 3.5); c.fill();
    c.fillStyle = '#20142e';
    c.beginPath(); c.arc(15, 7, 2, 0, TAU); c.fill();
    c.beginPath(); c.arc(21, 8, 2, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(20,10,30,0.6)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(12, 14); c.quadraticCurveTo(18, 16.5, 24, 14); c.stroke();
  } else if (key === 'hedgehog') {
    c.fillStyle = LIGHT;
    c.beginPath();
    c.moveTo(7, -1); c.lineTo(25, 7); c.lineTo(9, 12);
    c.closePath(); c.fill();
    c.fillStyle = '#20142e';
    c.beginPath(); c.arc(23, 6.5, 3, 0, TAU); c.fill();
  }
  // olho
  if (o.state === 'hit' || o.koFall > 0) {
    c.strokeStyle = '#20142e'; c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(7, -7); c.lineTo(14, -1); c.stroke();
    c.beginPath(); c.moveTo(14, -7); c.lineTo(7, -1); c.stroke();
  } else {
    c.fillStyle = ACC;
    c.beginPath(); c.arc(10, -4, 3, 0, TAU); c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath(); c.arc(10.8, -4.8, 1.3, 0, TAU); c.fill();
    if (o.attackType) {
      c.strokeStyle = 'rgba(20,10,30,0.8)'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(4, -10); c.lineTo(15, -7); c.stroke();
    }
  }
  c.restore(); // cabeça

  /* --- braço da frente --- */
  limb(c, shF.x, shF.y, elbF.x, elbF.y, handF.x, handF.y, 11, MAIN, shade(pal.main, 1.1 + flash * 0.5));
  c.fillStyle = ACC;
  c.beginPath(); c.arc(handF.x, handF.y, 6.5, 0, TAU); c.fill();
  if (striking) {
    c.strokeStyle = LIGHT; c.lineWidth = 2.2; c.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      c.beginPath();
      c.moveTo(handF.x + 4, handF.y + i * 4);
      c.lineTo(handF.x + 11, handF.y + i * 5);
      c.stroke();
    }
  }

  /* --- escudo de defesa --- */
  if (o.blocking) {
    c.save();
    c.globalAlpha = (o.alpha == null ? 1 : o.alpha) * 0.85;
    c.fillStyle = 'rgba(150,210,255,0.14)';
    c.strokeStyle = ACC; c.lineWidth = 4;
    c.beginPath();
    c.arc(24, shoulderY + 24, 33, -1.25, 1.25);
    c.stroke();
    c.beginPath();
    c.moveTo(24 + Math.cos(-1.25) * 33, shoulderY + 24 + Math.sin(-1.25) * 33);
    c.arc(24, shoulderY + 24, 33, -1.25, 1.25);
    c.lineTo(24 - 8, shoulderY + 24 + Math.sin(1.25) * 20);
    c.lineTo(24 - 8, shoulderY + 24 + Math.sin(-1.25) * 20);
    c.closePath(); c.fillStyle = 'rgba(150,210,255,0.10)'; c.fill();
    c.restore();
  }

  /* --- arco de impacto do golpe --- */
  if (striking && o.attackType && o.attackType !== 'special') {
    const inten = o.strike == null ? 1 : o.strike;
    c.save();
    c.globalAlpha = (o.alpha == null ? 1 : o.alpha) * inten * 0.85;
    c.strokeStyle = ACC; c.lineWidth = 7; c.lineCap = 'round';
    c.beginPath(); c.arc(38, shoulderY + 21, 30, -0.95, 0.85); c.stroke();
    c.strokeStyle = '#ffffff'; c.lineWidth = 2.5;
    c.beginPath(); c.arc(38, shoulderY + 21, 30, -0.7, 0.6); c.stroke();
    c.restore();
  }

  /* --- brilho de conjuração do especial --- */
  if (o.state === 'special' && (o.castGlow || 0) > 0) {
    const gx = 46, gy = shoulderY + 23, gr = 5 + 9 * o.castGlow;
    const grad = c.createRadialGradient(gx, gy, 1, gx, gy, gr * 2.1);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.35, shade(pal.accent, 1.1));
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = grad;
    c.beginPath(); c.arc(gx, gy, gr * 2.1, 0, TAU); c.fill();
    c.restore();
  }

  c.restore();
}

/* ---------------- Estado global do jogo ---------------- */
const G = {
  screen: 'title', mode: 'cpu', cpuDiff: 'normal',
  fighters: [null, null], projectiles: [],
  phase: 'idle', phaseT: 0, announcedFight: false,
  round: 1, wins: [0, 0], timer: 99, roundWinner: null,
  shake: 0, hitstop: 0, time: 0, paused: false,
  ghost: [100, 100], training: { block: false, crouch: false }, tourney: null
};
const ATTACKS = {
  quick:  { dur: 0.30, start: 0.09, end: 0.21, dmg: 6,  kb: 150, stun: 0.22, reach: 66 },
  strong: { dur: 0.52, start: 0.19, end: 0.35, dmg: 12, kb: 290, stun: 0.36, reach: 74 }
};
const SPECIAL_MELEE = { dmg: 20, kb: 380, stun: 0.46, reach: 82 };
const FIGHTER_SCALE = 1.18; // lutadores maiores na arena (Fase 2)

/* ---------------- Entrada (teclado + toque + CPU) ---------------- */
const keysDown = new Set();
const touchHeld = { p1: new Set(), p2: new Set() };
const pressedAt = { p1: {}, p2: {} };
const dummyPressedAt = {};
function queuePress(sideKey, action) { pressedAt[sideKey][action] = { at: G.time, used: false }; }
function pressFresh(store, action) {
  const r = store[action];
  return !!(r && !r.used && (G.time - r.at) <= 0.16);
}
function consumePress(store, action) { if (store[action]) store[action].used = true; }
function bindingFor(sideKey, action) { return bindings[sideKey][action]; }
function actionForCode(code, sideKey) {
  const b = bindings[sideKey];
  for (const a in b) if (b[a] === code) return a;
  return null;
}
function makeHumanInput(sideIdx) {
  const sideKey = sideIdx === 0 ? 'p1' : 'p2';
  const store = pressedAt[sideKey];
  return {
    held(action) { return keysDown.has(bindingFor(sideKey, action)) || touchHeld[sideKey].has(action); },
    pressed(action) { return pressFresh(store, action); },
    consume(action) { consumePress(store, action); }
  };
}
function makeStoreInput(store, heldFn) {
  return {
    held: heldFn,
    pressed(action) { return pressFresh(store, action); },
    consume(action) { consumePress(store, action); }
  };
}
function makeDummyInput() {
  return makeStoreInput(dummyPressedAt, (action) => {
    if (action === 'block') return G.training.block;
    if (action === 'down') return G.training.crouch;
    return false;
  });
}

/* ---------------- Lutadores: criação e física ---------------- */
function createFighter(charIdx, palIdx, side, x, dir) {
  const def = CHARACTERS[charIdx];
  const f = {
    def, pal: def.palettes[palIdx], palIdx, side,
    x, y: GROUND_Y, vx: 0, vy: 0, dir,
    hp: def.hp, maxHp: def.hp, energy: 0,
    state: 'free', stateT: 0, attackType: null, attackDur: 0.3, attackHitDone: false,
    specialDur: 0.55, specialSpawned: false, lowAttack: false,
    grounded: true, crouchAmt: 0, moving: false, blockHeld: false,
    walkPhase: Math.random() * 6, flash: 0, denyT: 0, lastDenyAt: -9,
    combo: 0, lastHitAt: -9, dead: false, koFall: 0,
    baseH: 152 * def.scale * FIGHTER_SCALE, height: 152 * def.scale * FIGHTER_SCALE, halfW: 24 * def.scale * FIGHTER_SCALE
  };
  return f;
}
function resetFighterForRound(f, x, dir) {
  f.x = x; f.y = GROUND_Y; f.vx = 0; f.vy = 0; f.dir = dir;
  f.hp = f.maxHp; f.energy = 0;
  f.state = 'free'; f.stateT = 0; f.attackType = null; f.attackHitDone = false;
  f.grounded = true; f.crouchAmt = 0; f.moving = false; f.blockHeld = false;
  f.flash = 0; f.denyT = 0; f.combo = 0; f.lastHitAt = -9;
  f.dead = false; f.koFall = 0;
  f.height = f.baseH; f.halfW = 24 * f.def.scale * FIGHTER_SCALE;
  f.homeX = x;
}
function bodyHeight(f) { return f.height; }
function refreshBody(f) {
  f.height = f.baseH * (1 - f.crouchAmt * 0.32);
  f.halfW = 24 * f.def.scale * FIGHTER_SCALE;
}
function physicsStep(f, dt) {
  if (!f.grounded) {
    f.vy += 2250 * dt;
    f.y += f.vy * dt;
    if (f.y >= GROUND_Y) {
      if (f.vy > 280) dust(f.x, GROUND_Y, 7, 95);
      f.y = GROUND_Y; f.vy = 0; f.grounded = true;
    }
  } else {
    f.y = GROUND_Y;
  }
  f.x += f.vx * dt;
  if (f.x < ARENA_MIN) { f.x = ARENA_MIN; if (f.vx < 0) f.vx = 0; }
  if (f.x > ARENA_MAX) { f.x = ARENA_MAX; if (f.vx > 0) f.vx = 0; }
}
function approach(v, target, maxDelta) {
  if (v < target) return Math.min(target, v + maxDelta);
  return Math.max(target, v - maxDelta);
}

/* ---------------- Combate ---------------- */
function isBlocking(def, atk) {
  if (!atk) return false;
  return def.state === 'free' && def.blockHeld && def.grounded &&
    Math.sign(atk.x - def.x) === def.dir;
}
function isDashInvuln(f) {
  return f.state === 'special' && f.def.special === 'dash' && f.stateT >= 0.08 && f.stateT <= 0.42;
}
function contactPoint(atk, foe) {
  const cx = atk ? lerp(atk.x, foe.x, 0.62) : foe.x;
  const cy = foe.y - bodyHeight(foe) * 0.52;
  return { x: cx, y: cy };
}
function damageFighter(foe, dmg, o) {
  if (foe.dead || foe.state === 'ko') return;
  const atk = o.attacker || null;
  const atkDir = atk ? (Math.sign(atk.x - foe.x) || -foe.dir) : -foe.dir;
  const cp = contactPoint(atk, foe);
  if (isBlocking(foe, atk)) {
    const final = dmg * 0.22; // dano residual: defesa não é invencibilidade
    foe.hp = Math.max(0, foe.hp - final);
    foe.state = 'hit'; foe.stateT = Math.min(0.3, (o.stun || 0.25) * 0.7);
    foe.attackType = null; foe.flash = Math.max(foe.flash, 0.45);
    foe.vx = atkDir * (o.kb || 150) * 0.3;
    foe.energy = clamp(foe.energy + 11, 0, 100);
    if (atk) { atk.energy = clamp(atk.energy + 4, 0, 100); atk.combo = 0; atk.lastHitAt = -9; atk.vx = -atkDir * 55; }
    burst(cp.x, cp.y, '#9fd0ff', 9, 210);
    ringBurst(cp.x, cp.y, '#9fd0ff');
    sfx('block');
    G.shake += 0.1;
  } else {
    // combo simples: acertos seguidos em até 0.85s somam bônus pequeno
    let mult = 1;
    if (atk) {
      if (G.time - atk.lastHitAt <= 0.85 && atk.combo >= 1) atk.combo += 1; else atk.combo = 1;
      atk.lastHitAt = G.time;
      if (atk.combo > 1) mult = 1 + Math.min(atk.combo - 1, 3) * 0.12;
    }
    const final = dmg * mult;
    foe.hp = Math.max(0, foe.hp - final);
    foe.state = 'hit'; foe.stateT = o.stun || 0.25;
    foe.attackType = null; foe.flash = 1;
    foe.vx = atkDir * (o.kb || 150);
    if (o.launch && foe.grounded && foe.hp > 0) { foe.vy = -200; foe.grounded = false; }
    foe.energy = clamp(foe.energy + 5, 0, 100);
    const strongHit = o.kind === 'strong' || o.kind === 'special';
    if (atk) atk.energy = clamp(atk.energy + (o.energyGain || 8), 0, 100);
    G.hitstop = Math.max(G.hitstop, strongHit ? 0.07 : 0.045);
    G.shake += strongHit ? 0.55 : 0.3;
    burst(cp.x, cp.y, atk ? atk.pal.accent : '#ffd9a0', strongHit ? 18 : 11, strongHit ? 330 : 250);
    ringBurst(cp.x, cp.y, atk ? atk.pal.accent : '#ffd9a0');
    sfx(strongHit ? 'hitStrong' : 'hit');
    if (atk && atk.combo >= 2 && foe.hp > 0) {
      floatText(foe.x, foe.y - bodyHeight(foe) - 16, 'Combo x' + atk.combo + '!', atk.pal.accent, 23);
    }
  }
  if (foe.hp <= 0) {
    foe.hp = 0; foe.dead = true; foe.state = 'ko'; foe.koFall = 0;
    foe.attackType = null; foe.vx = atkDir * (o.kb || 150) * 0.55;
    const cp2 = contactPoint(atk, foe);
    burst(cp2.x, cp2.y, '#ffffff', 26, 380);
    burst(cp2.x, cp2.y, foe.pal.accent, 20, 300);
    ringBurst(cp2.x, cp2.y, '#ffffff');
    G.shake += 0.9;
  }
}
function tryMelee(f, foe, atk, kind) {
  if (isDashInvuln(foe)) return false;
  const reach = atk.reach + f.def.rangeVal;
  const dx = (foe.x - f.x) * f.dir;
  if (dx < -8 || dx > reach + foe.halfW) return false;
  const atkTop = f.y - (f.lowAttack ? f.height * 0.48 : f.height * 0.9);
  const atkBot = f.y - 2;
  const foeTop = foe.y - bodyHeight(foe);
  if (!(foeTop < atkBot && foe.y > atkTop)) return false;
  damageFighter(foe, atk.dmg * f.def.powerMul, {
    attacker: f, kb: atk.kb, stun: atk.stun, kind,
    launch: kind === 'strong', energyGain: kind === 'strong' ? 10 : 8
  });
  return true;
}
function startAttack(f, type) {
  const a = ATTACKS[type];
  f.state = 'attack'; f.attackType = type;
  f.attackDur = a.dur; f.stateT = 0; f.attackHitDone = false;
  f.lowAttack = f.crouchAmt > 0.45;
  if (!f.grounded) f.vy *= 0.38; // leve "flutuação" para o ataque aéreo ser utilizável
  sfx(type === 'strong' ? 'swingStrong' : 'swing');
}
function denySpecial(f) {
  if (G.time - f.lastDenyAt < 0.5) return;
  f.lastDenyAt = G.time; f.denyT = 0.45;
  floatText(f.x, f.y - bodyHeight(f) - 14, 'Sem energia!', '#ff9a9a', 17);
  sfx('deny');
}
function tryStartSpecial(f) {
  if (f.energy < 50) { denySpecial(f); return false; }
  f.energy -= 50;
  f.state = 'special'; f.attackType = 'special';
  f.stateT = 0; f.attackHitDone = false; f.specialSpawned = false;
  f.specialDur = f.def.special === 'dash' ? 0.55 : 0.5;
  f.lowAttack = false;
  if (f.grounded) f.vx = 0;
  showSpecialToast(f);
  sfx('special');
  const hx = f.x + f.dir * 46, hy = f.y - f.height * 0.6;
  burst(hx, hy, f.pal.accent, 12, 170);
  ringBurst(hx, hy, f.pal.accent);
  return true;
}
function spawnProjectile(owner, x, y, vx, vy, dmg, type, radius) {
  G.projectiles.push({
    owner: owner.side, x, y, vx, vy, dmg, type, radius,
    color: owner.pal.accent, life: 0, hitDone: false, rot: rand(0, TAU)
  });
}
function fireSpecial(f) {
  const hx = f.x + f.dir * 50;
  const hy = f.y - f.height * 0.62;
  const pm = f.def.powerMul;
  if (f.def.special === 'projectile') {
    spawnProjectile(f, hx, hy, f.dir * 440, 0, 18 * pm, 'orb', 15);
  } else if (f.def.special === 'big') {
    spawnProjectile(f, hx, hy, f.dir * 480, 0, 17 * pm, 'spike', 19);
  } else if (f.def.special === 'multi') {
    for (const k of [-1, 0, 1]) spawnProjectile(f, hx, hy + k * 16, f.dir * 405, k * 58, 11 * pm, 'orb', 12);
  } else if (f.def.special === 'wave') {
    spawnProjectile(f, f.x + f.dir * 56, GROUND_Y - 13, f.dir * 315, 0, 18 * pm, 'wave', 21);
    dust(f.x + f.dir * 40, GROUND_Y, 8, 120);
  }
  burst(hx, hy, f.pal.accent, 10, 200);
}
function updateAttackState(f, foe, dt) {
  f.stateT += dt;
  f.crouchAmt = lerp(f.crouchAmt, 0, Math.min(1, dt * 10));
  if (f.state === 'attack') {
    const a = ATTACKS[f.attackType];
    if (f.grounded && f.attackType === 'strong' && f.stateT < a.start) f.vx = f.dir * 95;
    else if (f.grounded && f.attackType === 'quick' && f.stateT < a.start) f.vx = f.dir * 45;
    else if (f.grounded) f.vx *= Math.max(0, 1 - 6 * dt);
    if (!f.attackHitDone && f.stateT >= a.start && f.stateT <= a.end) {
      if (tryMelee(f, foe, a, f.attackType)) f.attackHitDone = true;
    }
    if (f.stateT >= a.dur) { f.state = 'free'; f.attackType = null; f.vx = 0; }
  } else if (f.state === 'special') {
    if (!f.specialSpawned && f.stateT >= 0.12) {
      f.specialSpawned = true;
      if (f.def.special !== 'dash') fireSpecial(f);
    }
    if (f.def.special === 'dash') {
      if (f.stateT >= 0.1 && f.stateT <= 0.4 && f.grounded) {
        f.vx = f.dir * f.def.dashSpeed;
        trailDot(f.x - f.dir * 16, f.y - f.height * 0.55, f.pal.accent, rand(7, 13));
        trailDot(f.x - f.dir * 30, f.y - f.height * 0.4, f.pal.main, rand(5, 10));
        if (!f.attackHitDone && tryMelee(f, foe, SPECIAL_MELEE, 'special')) f.attackHitDone = true;
      } else if (f.grounded) {
        f.vx *= Math.max(0, 1 - 7 * dt);
      }
    } else if (f.grounded) {
      f.vx *= Math.max(0, 1 - 8 * dt);
    }
    if (f.stateT >= f.specialDur) { f.state = 'free'; f.attackType = null; f.vx = 0; }
  }
  physicsStep(f, dt);
  refreshBody(f);
}
function updateFighter(f, foe, input, dt) {
  f.flash = Math.max(0, f.flash - dt * 5);
  f.denyT = Math.max(0, f.denyT - dt);
  if (G.time - f.lastHitAt > 0.85) f.combo = 0;

  if (f.state === 'ko') {
    f.koFall = Math.min(1, f.koFall + dt * 1.5);
    f.vx *= Math.max(0, 1 - 4 * dt);
    physicsStep(f, dt);
    return;
  }
  if (f.state === 'hit') {
    f.stateT -= dt;
    f.crouchAmt = lerp(f.crouchAmt, 0, Math.min(1, dt * 8));
    f.vx *= Math.max(0, 1 - (f.grounded ? 9 : 1.2) * dt);
    if (f.stateT <= 0) f.state = 'free';
    physicsStep(f, dt);
    refreshBody(f);
    return;
  }
  if (f.state === 'attack' || f.state === 'special') {
    updateAttackState(f, foe, dt);
    return;
  }
  if (f.state === 'win') {
    f.vx *= Math.max(0, 1 - 8 * dt);
    physicsStep(f, dt);
    return;
  }
  // estado livre: mover, agachar, defender, pular, atacar
  const wantCrouch = input.held('down') && f.grounded;
  f.blockHeld = input.held('block') && f.grounded && !f.dead;
  const crouchTarget = wantCrouch ? 1 : 0;
  f.crouchAmt = approach(f.crouchAmt, crouchTarget, dt * 6);
  const moveDir = (input.held('right') ? 1 : 0) - (input.held('left') ? 1 : 0);
  const canMove = !wantCrouch && !f.blockHeld;
  if (canMove) {
    const target = moveDir * f.def.speedVal;
    const acc = f.grounded ? 2800 : 1300;
    f.vx = approach(f.vx, target, acc * dt);
  } else {
    f.vx = approach(f.vx, 0, (f.grounded ? 2400 : 600) * dt);
  }
  f.moving = canMove && moveDir !== 0 && f.grounded;
  if (f.moving) {
    f.walkPhase += Math.abs(f.vx) * dt * 0.055;
    if (Math.random() < dt * 5) dust(f.x - f.dir * 10, GROUND_Y, 1, 34);
  }
  if (f.grounded && input.pressed('up')) {
    input.consume('up');
    if (!wantCrouch && !f.blockHeld) {
      f.vy = -985; f.grounded = false;
      dust(f.x, GROUND_Y, 5, 70);
      sfx('jump');
    }
  }
  if (!f.blockHeld) {
    if (input.pressed('special')) {
      input.consume('special');
      if (tryStartSpecial(f)) return;
    } else if (input.pressed('quick')) {
      input.consume('quick');
      startAttack(f, 'quick');
      return;
    } else if (input.pressed('strong')) {
      input.consume('strong');
      startAttack(f, 'strong');
      return;
    }
  }
  if (f.grounded) f.dir = foe.x >= f.x ? 1 : -1;
  physicsStep(f, dt);
  refreshBody(f);
}
function idleFighterUpdate(f, dt) {
  f.flash = Math.max(0, f.flash - dt * 5);
  f.denyT = Math.max(0, f.denyT - dt);
  f.blockHeld = false;
  if (f.state === 'ko') {
    f.koFall = Math.min(1, f.koFall + dt * 1.5);
    f.vx *= Math.max(0, 1 - 4 * dt);
  } else {
    f.crouchAmt = lerp(f.crouchAmt, 0, Math.min(1, dt * 8));
    f.vx *= Math.max(0, 1 - 6 * dt);
    if (f.state === 'win') { /* pose de vitória é desenhada; nada a mover */ }
  }
  physicsStep(f, dt);
  refreshBody(f);
}
function resolveBodyCollision(a, b) {
  if (!a || !b || a.dead || b.dead) return;
  const minD = a.halfW + b.halfW + 6;
  const dx = b.x - a.x;
  if (Math.abs(dx) >= minD) return;
  if (Math.abs(a.y - b.y) > 110) return; // um deles está pulando por cima
  const sgn = dx >= 0 ? 1 : -1;
  const push = (minD - Math.abs(dx)) / 2;
  const aDashing = a.state === 'special' && a.def.special === 'dash';
  const bDashing = b.state === 'special' && b.def.special === 'dash';
  if (aDashing && !bDashing) { b.x += push * 2 * sgn; }
  else if (bDashing && !aDashing) { a.x -= push * 2 * sgn; }
  else { a.x -= push * sgn; b.x += push * sgn; }
  a.x = clamp(a.x, ARENA_MIN, ARENA_MAX);
  b.x = clamp(b.x, ARENA_MIN, ARENA_MAX);
}

/* ---------------- Projécteis ---------------- */
function updateProjectiles(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const p = G.projectiles[i];
    p.life += dt; p.rot += dt * 9;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (Math.random() < 0.75) trailDot(p.x + rand(-5, 5), p.y + rand(-5, 5), p.color, rand(3, 7));
    if (p.type === 'wave' && Math.random() < 0.5) dust(p.x - Math.sign(p.vx) * 12, GROUND_Y, 1, 60);
    let remove = p.life > 3.5 || p.x < -40 || p.x > LOGICAL_W + 40;
    const target = G.fighters[1 - p.owner];
    if (!remove && target && !target.dead && !p.hitDone && !isDashInvuln(target)) {
      let hit = false;
      if (p.type === 'wave') {
        hit = target.grounded && target.crouchAmt < 0.5 &&
          Math.abs(target.x - p.x) < target.halfW + p.radius;
      } else {
        const cx = clamp(p.x, target.x - target.halfW, target.x + target.halfW);
        const cy = clamp(p.y, target.y - bodyHeight(target), target.y);
        const ddx = p.x - cx, ddy = p.y - cy;
        hit = (ddx * ddx + ddy * ddy) < p.radius * p.radius;
      }
      if (hit) {
        const owner = G.fighters[p.owner];
        damageFighter(target, p.dmg, {
          attacker: owner, kb: p.type === 'wave' ? 210 : 240,
          stun: 0.42, kind: 'special', energyGain: 10
        });
        burst(p.x, p.y, p.color, 14, 260);
        ringBurst(p.x, p.y, p.color);
        remove = true;
      }
    }
    if (remove) G.projectiles.splice(i, 1);
  }
}
function drawProjectiles(c) {
  for (const p of G.projectiles) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    if (p.type === 'wave') {
      const dirx = Math.sign(p.vx) || 1;
      c.fillStyle = p.color;
      c.globalAlpha = 0.85;
      for (let i = 0; i < 3; i++) {
        const bx = p.x - dirx * i * 15, bh = 26 - i * 6 + Math.sin(p.life * 22 + i * 2) * 5;
        c.beginPath();
        c.moveTo(bx - 13, GROUND_Y + 2);
        c.lineTo(bx, GROUND_Y - bh);
        c.lineTo(bx + 13, GROUND_Y + 2);
        c.closePath(); c.fill();
      }
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(p.x, GROUND_Y - 14, 5, 0, TAU); c.fill();
    } else if (p.type === 'spike') {
      c.translate(p.x, p.y); c.rotate(p.rot);
      c.fillStyle = p.color;
      for (let i = 0; i < 6; i++) {
        c.save(); c.rotate((i / 6) * TAU);
        c.beginPath();
        c.moveTo(6, -4); c.lineTo(p.radius + 7, 0); c.lineTo(6, 4);
        c.closePath(); c.fill();
        c.restore();
      }
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(0, 0, 6.5, 0, TAU); c.fill();
    } else {
      const g = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.radius * 1.9);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, p.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(p.x, p.y, p.radius * 1.9, 0, TAU); c.fill();
    }
    c.restore();
  }
}
function drawFighterEntity(c, f, t) {
  // sombra
  const airH = clamp(GROUND_Y - f.y, 0, 320);
  const shScale = 1 - airH / 520;
  c.save();
  c.globalAlpha = 0.34 * shScale + 0.08;
  c.fillStyle = '#000000';
  c.beginPath();
  c.ellipse(f.x, GROUND_Y + 8, 36 * f.def.scale * shScale, 8 * shScale, 0, 0, TAU);
  c.fill();
  c.restore();

  let strike = 0;
  if (f.state === 'attack') {
    const a = ATTACKS[f.attackType];
    if (f.stateT >= a.start - 0.04 && f.stateT <= a.end + 0.05) {
      const mid = (a.start + a.end) / 2;
      strike = clamp(1 - Math.abs(f.stateT - mid) / ((a.end - a.start) / 2 + 0.05), 0, 1);
    }
  }
  let castGlow = 0;
  if (f.state === 'special' && f.def.special !== 'dash') {
    castGlow = !f.specialSpawned ? clamp(f.stateT / 0.12, 0, 1) : clamp(1 - (f.stateT - 0.12) / 0.18, 0, 1);
  }
  drawFigure(c, f.def, f.pal, {
    x: f.x, y: f.y, dir: f.dir, t,
    state: f.state === 'win' ? 'free' : f.state,
    victory: f.state === 'win',
    grounded: f.grounded, moving: f.moving, walkPhase: f.walkPhase,
    crouch: f.crouchAmt,
    attackType: f.attackType,
    attackT: f.attackDur ? f.stateT / f.attackDur : 0,
    strike, castGlow,
    blocking: f.state === 'free' && f.blockHeld && f.grounded,
    flash: f.flash, koFall: f.koFall,
    scaleMul: FIGHTER_SCALE,
    seed: f.side * 1.7 + f.def.scale * 3
  });
}

/* ---------------- CPU (IA simples e justa) ---------------- */
const CPU_PARAMS = {
  facil:   { react: 0.50, block: 0.16, special: 0.30, retreat: 0.28, jump: 0.08 },
  normal:  { react: 0.30, block: 0.36, special: 0.55, retreat: 0.18, jump: 0.12 },
  dificil: { react: 0.17, block: 0.55, special: 0.80, retreat: 0.12, jump: 0.18 }
};
let cpuAI = null;
function createCPU() {
  return { thinkT: 0, held: { left: false, right: false, down: false, block: false }, pressedAt: {} };
}
function cpuPress(ai, action) { ai.pressedAt[action] = { at: G.time, used: false }; }
function clearCpuHeld(ai) { ai.held.left = ai.held.right = ai.held.down = ai.held.block = false; }
function updateCPU(dt) {
  if (!cpuAI) return;
  const ai = cpuAI;
  if ((G.mode !== 'cpu' && G.mode !== 'tournament') || G.phase !== 'fight') { clearCpuHeld(ai); return; }
  const me = G.fighters[1], foe = G.fighters[0];
  if (!me || !foe || me.dead) { clearCpuHeld(ai); return; }
  ai.thinkT -= dt;
  if (ai.thinkT > 0) return;
  const P = CPU_PARAMS[G.cpuDiff];
  ai.thinkT = P.react * rand(0.85, 1.25); // reação com atraso — nunca instantânea
  clearCpuHeld(ai);
  if (me.state === 'attack' || me.state === 'special' || me.state === 'hit') { ai.thinkT = 0.1; return; }
  const dist = Math.abs(foe.x - me.x);
  const toFoe = foe.x >= me.x ? 1 : -1;
  const towardKey = toFoe > 0 ? 'right' : 'left';
  const awayKey = toFoe > 0 ? 'left' : 'right';
  const reachNow = 68 + me.def.rangeVal;
  const foeThreat = (foe.state === 'attack' || foe.state === 'special') && dist < 240;
  if (foeThreat && Math.random() < P.block) {
    ai.held.block = true;
    ai.thinkT = P.react * 1.8;
    return;
  }
  if (!me.grounded) {
    if (Math.random() < 0.65) cpuPress(ai, Math.random() < 0.62 ? 'quick' : 'strong');
    return;
  }
  if (dist <= reachNow + 16) {
    if (me.energy >= 50 && Math.random() < P.special) { cpuPress(ai, 'special'); return; }
    if (Math.random() < P.retreat * 0.7) { ai.held[awayKey] = true; return; }
    if (Math.random() < 0.11) { cpuPress(ai, 'up'); return; }
    if (Math.random() < 0.16) { ai.held.down = true; if (Math.random() < 0.5) cpuPress(ai, 'quick'); return; }
    cpuPress(ai, Math.random() < 0.62 ? 'quick' : 'strong');
    return;
  }
  // fora de alcance: aproximar, às vezes pular ou recuar
  if (dist > 360 && Math.random() < P.jump) { cpuPress(ai, 'up'); ai.held[towardKey] = true; return; }
  if (Math.random() < P.retreat * 0.5) { ai.held[awayKey] = true; return; }
  if (Math.random() < 0.1) { ai.held.block = true; return; }
  ai.held[towardKey] = true;
  if (me.def.special === 'dash' && me.energy >= 50 && dist > 170 && dist < 460 && Math.random() < P.special * 0.7) {
    cpuPress(ai, 'special');
  }
}
function makeCpuInput() {
  const ai = cpuAI;
  if (!ai) return makeStoreInput({}, () => false);
  return makeStoreInput(ai.pressedAt, (action) => !!ai.held[action]);
}

/* ---------------- Fluxo da luta ---------------- */
let announceTimeout = null;
let toastTimeout = null;
function announce(main, sub) {
  const el = $('announce');
  $('announce-main').textContent = main;
  $('announce-sub').textContent = sub || '';
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  if (announceTimeout) clearTimeout(announceTimeout);
  announceTimeout = setTimeout(() => el.classList.remove('show'), 1700);
}
function showSpecialToast(f) {
  const el = $('special-toast');
  el.textContent = '✦ ' + f.def.specialName.toUpperCase() + ' DE ' + f.def.name.toUpperCase() + '! ✦';
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.remove('show'), 1200);
}
const TOURNEY_STAGES = ['Quartas de final', 'Semifinal', 'A grande final'];
function makeTourneyBracket(playerChar) {
  const pool = CHARACTERS.map((c, i) => i).filter((i) => i !== playerChar);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
  }
  const opponents = pool.slice(0, 3);
  return { stage: 1, opponents, pals: opponents.map(() => Math.floor(Math.random() * 3)) };
}
function startMatch() {
  AudioSys.ensure();
  if (G.mode === 'tournament') {
    if (!G.tourney) G.tourney = makeTourneyBracket(sel.p1.char);
    const ti = G.tourney.stage - 1;
    sel.p2.char = G.tourney.opponents[ti];
    sel.p2.pal = G.tourney.pals[ti];
  }
  G.fighters = [
    createFighter(sel.p1.char, sel.p1.pal, 0, 295, 1),
    createFighter(sel.p2.char, sel.p2.pal, 1, 665, -1)
  ];
  G.wins = [0, 0]; G.round = 1; G.timer = 99;
  G.ghost = [G.fighters[0].hp, G.fighters[1].hp];
  G.projectiles.length = 0;
  cpuAI = (G.mode === 'cpu' || G.mode === 'tournament') ? createCPU() : null;
  pressedAt.p1 = {}; pressedAt.p2 = {};
  for (const k in dummyPressedAt) delete dummyPressedAt[k];
  G.training.block = false; G.training.crouch = false;
  syncTrainingButtons();
  G.paused = false;
  $('pause-overlay').classList.add('hidden');
  $('result-overlay').classList.add('hidden');
  $('training-bar').classList.toggle('hidden', G.mode !== 'training');
  $('touch-controls-p2').classList.toggle('show', G.mode === 'local');
  $('name-p1').textContent = CHARACTERS[sel.p1.char].name + (G.mode === 'training' || G.mode === 'local' ? '' : '');
  $('name-p2').textContent = CHARACTERS[sel.p2.char].name;
  showScreen('game');
  startRound();
  updateHUD(0);
}
function startRound() {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  // entrada: começam nas bordas e caminham ao centro durante o intro
  resetFighterForRound(a, 118, 1);
  resetFighterForRound(b, 842, -1);
  a.homeX = 295; b.homeX = 665;
  G.projectiles.length = 0;
  G.timer = 99;
  G.ghost = [a.hp, b.hp];
  G.shake = 0; G.hitstop = 0;
  G.phase = 'intro'; G.phaseT = 0; G.announcedFight = false;
  if (G.mode === 'training') {
    announce('TREINO', 'O boneco não ataca — pratique!');
  } else if (G.mode === 'tournament' && G.tourney) {
    announce('ROUND ' + G.round, TOURNEY_STAGES[G.tourney.stage - 1] + ' · contra ' + CHARACTERS[sel.p2.char].name);
    sfx('round');
  } else {
    announce('ROUND ' + G.round, G.wins[0] === 1 && G.wins[1] === 1 ? 'Round decisivo!' : 'Melhor de três rounds');
    sfx('round');
  }
  updateHUD(0);
}
function endRound(winner, reason) {
  if (G.phase !== 'fight') return;
  G.phase = 'roundEnd'; G.phaseT = 0;
  G.roundWinner = winner;
  if (winner !== null && G.mode !== 'training') G.wins[winner] += 1;
  const loser = winner === null ? null : G.fighters[1 - winner];
  if (loser && !loser.dead) { /* timeout: ninguém caiu */ }
  if (reason === 'ko') {
    sfx('ko');
    if (G.mode === 'training') announce('NOCAUTE!', 'Vida restaurada — continue treinando');
    else announce('NOCAUTE!', G.fighters[winner].def.name + ' venceu o round');
  } else if (reason === 'time') {
    announce('FIM DO TEMPO!', G.fighters[winner].def.name + ' venceu o round');
  } else {
    announce('EMPATE', 'Ninguém pontuou — o round será repetido');
  }
  if (winner !== null && G.fighters[winner] && !G.fighters[winner].dead) {
    const w = G.fighters[winner];
    w.state = 'win'; w.attackType = null; w.vx = 0;
  }
  updateHUD(0);
}
function checkFightEnd() {
  if (G.phase !== 'fight') return;
  const [a, b] = G.fighters;
  if (!a || !b) return;
  if (a.dead && b.dead) { endRound(null, 'draw'); return; }
  if (a.dead) { endRound(1, 'ko'); return; }
  if (b.dead) { endRound(0, 'ko'); return; }
  if (G.mode !== 'training' && G.timer <= 0) {
    if (a.hp === b.hp) endRound(null, 'draw');
    else endRound(a.hp > b.hp ? 0 : 1, 'time');
  }
}
function resetTrainingPoint() {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  resetFighterForRound(a, 295, 1);
  resetFighterForRound(b, 665, -1);
  G.projectiles.length = 0;
  G.ghost = [a.hp, b.hp];
  G.phase = 'fight'; G.phaseT = 0;
  announce('DE NOVO!', 'Vidas restauradas');
}
function endMatch(winner) {
  G.phase = 'matchEnd'; G.phaseT = 0;
  const wf = G.fighters[winner];
  if (G.mode === 'tournament' && G.tourney) {
    const stageName = TOURNEY_STAGES[G.tourney.stage - 1];
    const btnNext = $('btn-rematch');
    if (winner !== 0) {
      $('result-kicker').textContent = 'TORNEIO ENCERRADO';
      $('result-title').textContent = 'DERROTA NO TORNEIO';
      $('result-sub').textContent = 'Você caiu nas ' + stageName + ' para ' + wf.def.name + '. Levante, sacuda a poeira do eclipse e tente de novo!';
      btnNext.textContent = 'Tentar de novo';
    } else if (G.tourney.stage < 3) {
      const nextName = TOURNEY_STAGES[G.tourney.stage];
      const nextOpp = CHARACTERS[G.tourney.opponents[G.tourney.stage]].name;
      $('result-kicker').textContent = 'TORNEIO · ' + stageName.toUpperCase();
      $('result-title').textContent = 'VITÓRIA!';
      $('result-sub').textContent = 'Você avançou! Próxima etapa: ' + nextName + ' contra ' + nextOpp + '.';
      btnNext.textContent = 'Próxima luta →';
    } else {
      $('result-kicker').textContent = 'TORNEIO CONCLUÍDO';
      $('result-title').textContent = 'CAMPEÃO DO ECLIPSE!';
      $('result-sub').textContent = 'Quartas, semifinal e final vencidas — ' + wf.def.name + ' leva o título da noite!';
      btnNext.textContent = 'Jogar outro torneio';
    }
    $('result-overlay').classList.remove('hidden');
    sfx('round');
    return;
  }
  $('btn-rematch').textContent = 'Revanche';
  const wname = wf ? wf.def.name : 'Ninguém';
  let title = 'VITÓRIA!';
  let sub = '';
  if (G.mode === 'cpu') {
    sub = winner === 0
      ? wname + ' vence a CPU por ' + G.wins[0] + ' × ' + G.wins[1] + '. A noite é sua!'
      : 'A CPU venceu com ' + wname + ' por ' + G.wins[0] + ' × ' + G.wins[1] + '. Peça revanche!';
  } else {
    sub = wname + ' vence a luta por ' + G.wins[0] + ' × ' + G.wins[1] + ' rounds. Que eclipse glorioso!';
  }
  if (winner === 1 && G.mode === 'local') title = 'VITÓRIA DO JOGADOR 2!';
  if (winner === 0 && G.mode === 'local') title = 'VITÓRIA DO JOGADOR 1!';
  $('result-title').textContent = title;
  $('result-sub').textContent = sub;
  $('result-kicker').textContent = 'FIM DA LUTA · ' + wname.toUpperCase() + ' VENCEU';
  $('result-overlay').classList.remove('hidden');
  sfx('round');
}
function updateMatchPhases(dtReal, dtF) {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  if (G.phase === 'intro') {
    G.phaseT += dtReal;
    // caminhada de entrada até as posições de luta
    for (const f of [a, b]) {
      const target = f.homeX == null ? f.x : f.homeX;
      const dx = target - f.x;
      if (G.phaseT < 0.98 && Math.abs(dx) > 6) {
        f.vx = Math.sign(dx) * 300;
        f.moving = true;
        f.walkPhase += Math.abs(f.vx) * dtF * 0.055;
        f.dir = dx >= 0 ? 1 : -1;
        if (Math.random() < dtF * 6) dust(f.x - f.dir * 10, GROUND_Y, 1, 34);
      } else {
        f.vx = 0; f.moving = false;
        f.dir = f.side === 0 ? 1 : -1;
      }
    }
    if (!G.announcedFight && G.phaseT >= 1.05) {
      G.announcedFight = true;
      announce('LUTEM!', G.mode === 'training' ? 'Hora de praticar' : '');
      sfx('fight');
    }
    idleFighterUpdate(a, dtF);
    idleFighterUpdate(b, dtF);
    if (G.phaseT >= 1.65) { G.phase = 'fight'; G.phaseT = 0; }
  } else if (G.phase === 'roundEnd') {
    G.phaseT += dtReal;
    idleFighterUpdate(a, dtF);
    idleFighterUpdate(b, dtF);
    updateProjectiles(dtF);
    if (G.phaseT >= 2.3) {
      if (G.mode === 'training') resetTrainingPoint();
      else if (G.wins[0] >= 2 || G.wins[1] >= 2) endMatch(G.wins[0] >= 2 ? 0 : 1);
      else { if (G.roundWinner !== null) G.round += 1; startRound(); }
    }
  } else if (G.phase === 'fight') {
    if (G.mode !== 'training') {
      G.timer = Math.max(0, G.timer - dtReal);
      if (G.timer <= 0) checkFightEnd();
    }
  } else if (G.phase === 'matchEnd') {
    idleFighterUpdate(a, dtF);
    idleFighterUpdate(b, dtF);
  }
}
function updateGameplay(dtReal) {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  const timeScale = (G.phase === 'roundEnd' && G.phaseT < 0.75) ? 0.35 : 1;
  let dtF = dtReal * timeScale;
  if (G.hitstop > 0) { G.hitstop -= dtReal; dtF = 0; }
  if (G.phase === 'fight' && dtF > 0) {
    updateCPU(dtF);
    const inputA = makeHumanInput(0);
    let inputB;
    if (G.mode === 'cpu' || G.mode === 'tournament') inputB = makeCpuInput();
    else if (G.mode === 'training') inputB = makeDummyInput();
    else inputB = makeHumanInput(1);
    updateFighter(a, b, inputA, dtF);
    updateFighter(b, a, inputB, dtF);
    resolveBodyCollision(a, b);
    updateProjectiles(dtF);
    checkFightEnd();
  }
  updateMatchPhases(dtReal, dtF);
}
function updateHUD(dt) {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  const sides = [
    { f: a, hp: $('hp-p1'), gh: $('hp-ghost-p1'), en: $('en-p1'), pips: $('pips-p1') },
    { f: b, hp: $('hp-p2'), gh: $('hp-ghost-p2'), en: $('en-p2'), pips: $('pips-p2') }
  ];
  sides.forEach((s, i) => {
    const pct = clamp((s.f.hp / s.f.maxHp) * 100, 0, 100);
    s.hp.style.width = pct + '%';
    G.ghost[i] += (s.f.hp - G.ghost[i]) * Math.min(1, dt * 2.6 + (dt === 0 ? 1 : 0));
    if (Math.abs(s.f.hp - G.ghost[i]) < 0.15) G.ghost[i] = s.f.hp;
    s.gh.style.width = clamp((G.ghost[i] / s.f.maxHp) * 100, 0, 100) + '%';
    s.en.style.width = clamp(s.f.energy, 0, 100) + '%';
    s.en.classList.toggle('ready', s.f.energy >= 50);
    s.en.classList.toggle('denied', s.f.denyT > 0);
    const kids = s.pips.children;
    for (let k = 0; k < kids.length; k++) kids[k].classList.toggle('won', k < G.wins[i]);
  });
  const timerEl = $('timer');
  if (G.mode === 'training') {
    timerEl.textContent = '∞';
    timerEl.classList.remove('low');
  } else {
    const t = Math.ceil(G.timer);
    timerEl.textContent = String(t);
    timerEl.classList.toggle('low', t <= 10 && G.phase === 'fight');
  }
  $('round-label').textContent = G.mode === 'training' ? 'TREINO'
    : (G.mode === 'tournament' && G.tourney ? 'TORNEIO · ROUND ' + G.round : 'ROUND ' + G.round);
}

/* ---------------- Seleção de lutadores ---------------- */
const sel = { p1: { char: 0, pal: 0 }, p2: { char: 1, pal: 0 } };
const hoverChar = { p1: null, p2: null };
const STAT_LABELS = [['Velocidade', 'speed'], ['Força', 'power'], ['Alcance', 'range']];
function statsHTML(def) {
  let html = '';
  for (const [label, key] of STAT_LABELS) {
    html += '<div class="stat-row"><span class="stat-name">' + label + '</span><span class="segs">';
    for (let i = 1; i <= 5; i++) html += '<i class="' + (i <= def[key] ? 'on' : '') + '"></i>';
    html += '</span></div>';
  }
  html += '<span class="badge">Dificuldade: ' + def.difficulty + '</span>';
  return html;
}
function renderDetail(sideKey, charIdx) {
  const idx = charIdx == null ? sel[sideKey].char : charIdx;
  const def = CHARACTERS[idx];
  $('dname-' + sideKey).textContent = def.name;
  $('dmeta-' + sideKey).textContent = def.species + ' · ' + def.style + ' · Especial: ' + def.specialName;
  $('ddesc-' + sideKey).textContent = def.desc;
  $('dstats-' + sideKey).innerHTML = statsHTML(def);
}
function renderPalettes(sideKey) {
  const wrap = $('pal-' + sideKey);
  wrap.innerHTML = '';
  const lbl = document.createElement('span');
  lbl.textContent = 'Variação de cor:';
  wrap.appendChild(lbl);
  const def = CHARACTERS[sel[sideKey].char];
  def.palettes.forEach((pal, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pal-dot' + (i === sel[sideKey].pal ? ' picked' : '');
    b.style.background = 'linear-gradient(135deg,' + pal.accent + ',' + pal.main + ' 55%,' + pal.dark + ')';
    b.setAttribute('aria-label', 'Cor ' + (i + 1) + ' de ' + def.name);
    b.title = def.name + ' — variação ' + (i + 1);
    b.addEventListener('click', () => {
      sel[sideKey].pal = i;
      sfx('click');
      renderPalettes(sideKey);
      renderDetail(sideKey);
    });
    wrap.appendChild(b);
  });
}
function renderCardSelection() {
  for (const sideKey of ['p1', 'p2']) {
    const grid = $('grid-' + sideKey);
    const cls = sideKey === 'p1' ? 'picked-p1' : 'picked-p2';
    Array.from(grid.children).forEach((card, i) => {
      card.classList.toggle(cls, i === sel[sideKey].char);
    });
  }
}
function selectChar(sideKey, idx) {
  sel[sideKey].char = idx;
  renderCardSelection();
  renderDetail(sideKey, idx);
  renderPalettes(sideKey);
}
function buildSelectGrid(sideKey) {
  const grid = $('grid-' + sideKey);
  grid.innerHTML = '';
  CHARACTERS.forEach((def, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'char-card';
    btn.setAttribute('aria-label', 'Escolher ' + def.name + ', ' + def.species + ', ' + def.style);
    const cv = document.createElement('canvas');
    cv.width = 120; cv.height = 120;
    const c2 = cv.getContext('2d');
    drawFigure(c2, def, def.palettes[0], {
      x: 62, y: 114, dir: 1, t: idx * 1.37, seed: idx * 0.9,
      state: 'free', grounded: true, moving: false, attackT: 0, scaleMul: 0.72
    });
    const nm = document.createElement('span'); nm.className = 'card-name'; nm.textContent = def.name;
    const st = document.createElement('span'); st.className = 'card-style'; st.textContent = def.style;
    btn.appendChild(cv); btn.appendChild(nm); btn.appendChild(st);
    btn.addEventListener('click', () => { selectChar(sideKey, idx); sfx('click'); });
    btn.addEventListener('mouseenter', () => { hoverChar[sideKey] = idx; renderDetail(sideKey, idx); });
    btn.addEventListener('mouseleave', () => { hoverChar[sideKey] = null; renderDetail(sideKey, sel[sideKey].char); });
    grid.appendChild(btn);
  });
}
function buildSelect() {
  buildSelectGrid('p1');
  buildSelectGrid('p2');
  renderCardSelection();
  renderDetail('p1'); renderDetail('p2');
  renderPalettes('p1'); renderPalettes('p2');
  syncModeUI();
}
function drawPreviews(t) {
  for (const sideKey of ['p1', 'p2']) {
    const cv = $('preview-' + sideKey);
    if (!cv) continue;
    const c2 = cv.getContext('2d');
    const idx = hoverChar[sideKey] == null ? sel[sideKey].char : hoverChar[sideKey];
    const def = CHARACTERS[idx];
    c2.clearRect(0, 0, cv.width, cv.height);
    drawFigure(c2, def, def.palettes[sel[sideKey].pal], {
      x: 78, y: 162, dir: 1, t: t, seed: idx * 0.9 + (sideKey === 'p2' ? 2 : 0),
      state: 'free', grounded: true, moving: false, attackT: 0, scaleMul: 1.0
    });
  }
}
function syncModeUI() {
  document.querySelectorAll('.mode-btn').forEach((b) => {
    b.classList.toggle('selected-mode', b.dataset.mode === G.mode);
  });
  $('cpu-options').style.display = (G.mode === 'cpu' || G.mode === 'tournament') ? 'flex' : 'none';
  $('col-p2').classList.toggle('locked', G.mode === 'tournament');
  $('btn-random-p2').style.display = G.mode === 'tournament' ? 'none' : '';
  const label = G.mode === 'cpu' ? 'CPU — Adversário' : (G.mode === 'local' ? 'Jogador 2' : (G.mode === 'tournament' ? 'CPU — Chave do torneio' : 'Boneco de treino'));
  $('label-p2').textContent = label;
  const hints = {
    cpu: 'Você é o Jogador 1 (WASD + F G H J). A CPU reage com atraso — sem leitura de mente. Escolha a dificuldade acima.',
    local: 'Jogador 1: WASD + F G H J · Jogador 2: Setas + teclas 1 2 3 4 — os dois no mesmo teclado! No celular, o Jogador 2 usa os botões menores no topo da tela.',
    training: 'Treino: o boneco não ataca e a vida dele se restaura ao cair. Botões na tela durante a luta controlam o boneco.',
    tournament: 'Torneio contra a CPU: vença as quartas, a semifinal e a final (3 lutas). O adversário de cada fase é sorteado — você escolhe apenas o seu lutador.'
  };
  $('select-hint').textContent = hints[G.mode];
  $('btn-random-p2').textContent = G.mode === 'cpu' ? 'Adversário aleatório' : (G.mode === 'local' ? 'Jogador 2 aleatório' : 'Boneco aleatório');
}

/* ---------------- Tela de controles (remapeável) ---------------- */
const ACTION_DEFS = [
  ['left', 'Mover para a esquerda'],
  ['right', 'Mover para a direita'],
  ['up', 'Pular'],
  ['down', 'Agachar'],
  ['quick', 'Ataque rápido'],
  ['strong', 'Ataque forte'],
  ['block', 'Defesa (segurar)'],
  ['special', 'Habilidade especial (50 de energia)']
];
let capturing = null;
function codeLabel(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const arrows = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
  if (arrows[code]) return arrows[code];
  if (code === 'Space') return 'Espaço';
  return code;
}
function buildControls() {
  for (const sideKey of ['p1', 'p2']) {
    const wrap = $('table-' + sideKey);
    wrap.innerHTML = '';
    for (const [action, label] of ACTION_DEFS) {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const lab = document.createElement('span');
      lab.textContent = label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'key-btn';
      btn.dataset.side = sideKey;
      btn.dataset.action = action;
      btn.textContent = codeLabel(bindings[sideKey][action]);
      btn.setAttribute('aria-label', 'Tecla de ' + label + '. Clique para trocar.');
      btn.addEventListener('click', () => startRebind(sideKey, action, btn));
      row.appendChild(lab); row.appendChild(btn);
      wrap.appendChild(row);
    }
  }
}
function cancelRebind() {
  if (!capturing) return;
  capturing.btn.classList.remove('capturing');
  capturing.btn.textContent = codeLabel(bindings[capturing.side][capturing.action]);
  capturing = null;
}
function startRebind(sideKey, action, btn) {
  cancelRebind();
  capturing = { side: sideKey, action, btn };
  btn.classList.add('capturing');
  btn.textContent = 'Pressione uma tecla…';
}
function completeRebind(code) {
  if (!capturing) return;
  const { side, action } = capturing;
  const old = bindings[side][action];
  // troca com outra ação do mesmo jogador se a tecla já estiver em uso (evita duplicar)
  for (const a in bindings[side]) {
    if (a !== action && bindings[side][a] === code) bindings[side][a] = old;
  }
  bindings[side][action] = code;
  capturing = null;
  saveAll();
  buildControls();
  sfx('click');
}

/* ---------------- Configurações (som / volume / tremor) ---------------- */
function syncSettingsUI() {
  const txt = settings.sound ? 'Ligado' : 'Desligado';
  for (const id of ['toggle-sound', 'pause-sound-toggle']) {
    const b = $(id);
    if (b) { b.textContent = txt; b.setAttribute('aria-pressed', String(settings.sound)); }
  }
  $('btn-mute-quick').textContent = 'Som: ' + txt;
  $('title-volume').value = Math.round(settings.volume * 100);
  $('pause-volume').value = Math.round(settings.volume * 100);
  $('opt-shake').checked = settings.reduceShake;
  $('opt-shake-pause').checked = settings.reduceShake;
  AudioSys.setGain();
}
function toggleSound() {
  AudioSys.ensure();
  settings.sound = !settings.sound;
  saveAll();
  syncSettingsUI();
  if (settings.sound) sfx('click');
}
function setVolumeFromSlider(v) {
  settings.volume = clamp(v / 100, 0, 1);
  saveAll();
  syncSettingsUI();
}
function setReduceShake(v) {
  settings.reduceShake = !!v;
  saveAll();
  syncSettingsUI();
}

/* ---------------- Telas, pausa e treino ---------------- */
function showScreen(name) {
  G.screen = name;
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  const target = $('screen-' + name);
  if (target) target.classList.add('active');
  if (name !== 'game') {
    G.paused = false;
    $('pause-overlay').classList.add('hidden');
    $('btn-pause').textContent = '❚❚ Pausar';
  }
}
function setPaused(v) {
  if (G.screen !== 'game') return;
  if (!$('result-overlay').classList.contains('hidden')) return;
  if (G.phase === 'matchEnd' || G.phase === 'idle') return;
  G.paused = !!v;
  $('pause-overlay').classList.toggle('hidden', !G.paused);
  $('btn-pause').textContent = G.paused ? 'Continuar' : '❚❚ Pausar';
  if (G.paused) sfx('click');
}
function syncTrainingButtons() {
  const b = $('tr-block'), c = $('tr-crouch');
  if (!b || !c) return;
  b.setAttribute('aria-pressed', String(G.training.block));
  b.textContent = G.training.block ? 'Boneco defendendo (toque p/ parar)' : 'Boneco: defender';
  c.setAttribute('aria-pressed', String(G.training.crouch));
  c.textContent = G.training.crouch ? 'Boneco agachado (toque p/ parar)' : 'Boneco: agachar';
}

/* ---------------- Eventos de interface ---------------- */
function wireUI() {
  $('btn-play').addEventListener('click', () => { sfx('click'); syncModeUI(); showScreen('select'); });
  $('btn-training').addEventListener('click', () => { sfx('click'); G.mode = 'training'; syncModeUI(); showScreen('select'); });
  $('btn-tournament').addEventListener('click', () => { sfx('click'); G.mode = 'tournament'; syncModeUI(); showScreen('select'); });
  $('btn-controls').addEventListener('click', () => { sfx('click'); showScreen('controls'); });
  $('btn-credits').addEventListener('click', () => { sfx('click'); showScreen('credits'); });
  $('btn-select-back').addEventListener('click', () => { sfx('click'); showScreen('title'); });
  $('btn-controls-back').addEventListener('click', () => { cancelRebind(); sfx('click'); showScreen('title'); });
  $('btn-credits-back').addEventListener('click', () => { sfx('click'); showScreen('title'); });

  document.querySelectorAll('.mode-btn').forEach((b) => {
    b.addEventListener('click', () => { G.mode = b.dataset.mode; sfx('click'); syncModeUI(); });
  });
  $('cpu-diff').addEventListener('change', (e) => { G.cpuDiff = e.target.value; sfx('click'); });
  $('btn-random-p2').addEventListener('click', () => {
    sel.p2.char = Math.floor(Math.random() * CHARACTERS.length);
    sel.p2.pal = Math.floor(Math.random() * 3);
    selectChar('p2', sel.p2.char);
    renderPalettes('p2');
    sfx('click');
  });
  $('btn-start-match').addEventListener('click', () => {
    AudioSys.ensure();
    if (G.mode === 'tournament') G.tourney = null; // chave nova a cada entrada pela seleção
    startMatch();
  });

  $('btn-reset-keys').addEventListener('click', () => {
    bindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
    saveAll();
    buildControls();
    sfx('click');
  });

  $('toggle-sound').addEventListener('click', toggleSound);
  $('pause-sound-toggle').addEventListener('click', toggleSound);
  $('btn-mute-quick').addEventListener('click', toggleSound);
  $('title-volume').addEventListener('input', (e) => setVolumeFromSlider(Number(e.target.value)));
  $('pause-volume').addEventListener('input', (e) => setVolumeFromSlider(Number(e.target.value)));
  $('opt-shake').addEventListener('change', (e) => setReduceShake(e.target.checked));
  $('opt-shake-pause').addEventListener('change', (e) => setReduceShake(e.target.checked));

  $('btn-pause').addEventListener('click', () => setPaused(!G.paused));
  $('btn-resume').addEventListener('click', () => setPaused(false));
  $('btn-restart').addEventListener('click', () => { sfx('click'); startMatch(); });
  $('btn-pause-menu').addEventListener('click', () => {
    sfx('click');
    G.phase = 'idle'; G.projectiles.length = 0;
    $('pause-overlay').classList.add('hidden');
    showScreen('title');
  });
  $('btn-rematch').addEventListener('click', () => {
    sfx('click');
    if (G.mode === 'tournament' && G.tourney && G.phase === 'matchEnd') {
      if (G.wins[0] >= 2 && G.tourney.stage < 3) {
        G.tourney.stage += 1; // avançou na chave: startMatch usa o próximo adversário
      } else {
        G.tourney = null; // derrota ou título: nova chave do zero
      }
    }
    startMatch();
  });
  $('btn-reselect').addEventListener('click', () => { sfx('click'); $('result-overlay').classList.add('hidden'); G.phase = 'idle'; showScreen('select'); });
  $('btn-result-menu').addEventListener('click', () => { sfx('click'); $('result-overlay').classList.add('hidden'); G.phase = 'idle'; showScreen('title'); });

  $('tr-block').addEventListener('click', () => { G.training.block = !G.training.block; syncTrainingButtons(); sfx('click'); });
  $('tr-crouch').addEventListener('click', () => { G.training.crouch = !G.training.crouch; syncTrainingButtons(); sfx('click'); });
  $('tr-reset').addEventListener('click', () => {
    const [a, b] = G.fighters;
    if (!a || !b) return;
    resetFighterForRound(a, 295, 1);
    resetFighterForRound(b, 665, -1);
    G.projectiles.length = 0;
    G.ghost = [a.hp, b.hp];
    announce('VIDAS RESTAURADAS', 'Continue treinando');
    sfx('click');
  });
  $('tr-jump').addEventListener('click', () => { dummyPressedAt.up = { at: G.time, used: false }; });

  // toque (Jogador 1)
  document.querySelectorAll('.touch-btn').forEach((btn) => {
    const side = btn.dataset.side, action = btn.dataset.action;
    const down = (e) => {
      e.preventDefault();
      try { if (e.pointerId != null && btn.setPointerCapture) btn.setPointerCapture(e.pointerId); } catch (err) { /* captura indisponível */ }
      AudioSys.ensure();
      touchHeld[side].add(action);
      btn.classList.add('held');
      queuePress(side, action);
    };
    const up = (e) => {
      e.preventDefault();
      touchHeld[side].delete(action);
      btn.classList.remove('held');
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}

/* ---------------- Teclado global ---------------- */
window.addEventListener('keydown', (e) => {
  AudioSys.ensure();
  if (capturing) {
    e.preventDefault();
    if (e.code === 'Escape') cancelRebind();
    else completeRebind(e.code);
    return;
  }
  keysDown.add(e.code);
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (G.screen === 'game') { e.preventDefault(); setPaused(!G.paused); }
    return;
  }
  if (G.screen === 'game') {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat && !G.paused) {
      const a1 = actionForCode(e.code, 'p1');
      if (a1) queuePress('p1', a1);
      const a2 = actionForCode(e.code, 'p2');
      if (a2) queuePress('p2', a2);
    }
  }
});
window.addEventListener('keyup', (e) => { keysDown.delete(e.code); });
window.addEventListener('blur', () => {
  keysDown.clear();
  touchHeld.p1.clear(); touchHeld.p2.clear();
  document.querySelectorAll('.touch-btn.held').forEach((b) => b.classList.remove('held'));
  if (G.screen === 'game' && (G.phase === 'fight' || G.phase === 'intro')) setPaused(true);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.screen === 'game' && (G.phase === 'fight' || G.phase === 'intro')) setPaused(true);
});
document.addEventListener('pointerdown', () => AudioSys.ensure(), { passive: true });

/* ---------------- Loop principal ---------------- */
let lastTs = 0;
let animT = 0;
let emberAcc = 0;
function drawScene(dt) {
  const c = ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#07030f';
  c.fillRect(0, 0, canvas.width, canvas.height);
  let shX = 0, shY = 0;
  if (G.shake > 0.01) {
    const m = G.shake * (settings.reduceShake ? 1.6 : 9);
    shX = rand(-m, m); shY = rand(-m, m) * 0.6;
  }
  c.setTransform(view.s, 0, 0, view.s, view.ox + shX * view.s, view.oy + shY * view.s);
  c.save();
  c.beginPath(); c.rect(0, 0, LOGICAL_W, LOGICAL_H); c.clip();
  const inGame = G.screen === 'game' && G.fighters[0] && G.fighters[1];
  const focusX = inGame ? (G.fighters[0].x + G.fighters[1].x) / 2 : 480;
  drawBackground(c, G.screen === 'game' ? animT : animT + performance.now() / 1000, focusX);
  if (inGame) {
    drawFighterEntity(c, G.fighters[0], animT);
    drawFighterEntity(c, G.fighters[1], animT);
    drawProjectiles(c);
  }
  drawParticles(c);
  c.restore();
  G.shake *= Math.exp(-7 * dt);
  if (G.shake < 0.01) G.shake = 0;
}
function frame(ts) {
  requestAnimationFrame(frame);
  const now = ts / 1000;
  let dt = lastTs ? now - lastTs : 0;
  lastTs = now;
  dt = clamp(dt, 0, 0.05);
  if (!G.paused) {
    animT += dt;
    if (G.screen === 'game') {
      G.time += dt;
      updateGameplay(dt);
      updateHUD(dt);
    }
    const pdt = (G.screen === 'game' && G.hitstop > 0) ? dt * 0.15 : dt;
    updateParticles(pdt);
    emberAcc += dt;
    while (emberAcc > 0.14) {
      emberAcc -= 0.14;
      ember(rand(20, LOGICAL_W - 20), rand(505, 545));
    }
    if (G.screen === 'select') drawPreviews(animT);
  }
  drawScene(dt);
}

/* ---------------- Inicialização ---------------- */
buildSelect();
buildControls();
wireUI();
syncSettingsUI();
showScreen('title');
requestAnimationFrame(frame);
})();
