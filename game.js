// Neon Metro Runner — an original 3D endless runner.
// All art is procedural (canvas textures + geometry). No copied assets.
import * as THREE from 'three';
import { createWorld, PLACES, SEGS_PER_PLACE, TRAIN_TOP } from './world.js?v=fps1';

/* ---------------- persistence (Poki-safe: incognito may block storage) ---------------- */
const SAVE_KEY = 'neon-metro-runner-v1';
const defaultSave = () => ({
  best: 0, bank: 0, outfit: 'classic', owned: ['classic'],
  sheruOwned: [], sheruEquipped: {},
  settings: { music: 0.55, sfx: 0.8, quality: 'auto', shake: true, ghost: true, camera: 'follow', fps: false },
  diamonds: 0, story: { done: {} }, raceWins: 0, raceHistory: [],
  weekly: null, daily: null, tourney: null, lastSpin: '', records: [], ghost: null,
  missionsClaimed: [], achievements: [], lastDaily: '', achClaimed: [], rewardHistory: [], rewardCal: { day: 0, lastClaim: '', streak: 0, totalClaims: 0 },
  stats: { coins: 0, distance: 0, jumps: 0, nearMiss: 0, powerups: 0, runs: 0, slides: 0, bossWins: 0, cleanRuns: 0, chests: 0, missionsDone: 0, maxSpeed: 0 },
  tutorialDone: false,
});
let save = defaultSave();
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) save = Object.assign(defaultSave(), JSON.parse(raw));
  save.settings = Object.assign(defaultSave().settings, save.settings || {});
  save.stats = Object.assign(defaultSave().stats, save.stats || {});
  if (!Array.isArray(save.sheruOwned)) save.sheruOwned = [];
  if (!save.sheruEquipped || typeof save.sheruEquipped !== 'object') save.sheruEquipped = {};
  if (!Array.isArray(save.records)) save.records = [];
  if (typeof save.diamonds !== 'number') save.diamonds = 0;
  if (!save.story || typeof save.story !== 'object') save.story = { done: {} };
  if (!save.story.done) save.story.done = {};
  if (!Array.isArray(save.raceHistory)) save.raceHistory = [];
  if (!Array.isArray(save.achClaimed)) save.achClaimed = [];
  if (!Array.isArray(save.rewardHistory)) save.rewardHistory = [];
  if (!save.rewardCal || typeof save.rewardCal !== 'object') save.rewardCal = { day: 0, lastClaim: '', streak: 0, totalClaims: 0 };
  // QA: corrupt/old saves must never produce NaN balances or crashes.
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0) ? v : d;
  save.best = num(save.best, 0); save.bank = Math.floor(num(save.bank, 0)); save.diamonds = Math.floor(num(save.diamonds, 0));
  save.raceWins = Math.floor(num(save.raceWins, 0));
  for (const k of Object.keys(save.stats)) save.stats[k] = num(save.stats[k], 0);
  save.settings.music = Math.min(1, num(save.settings.music, 0.55));
  save.settings.sfx = Math.min(1, num(save.settings.sfx, 0.8));
  if (!['auto','low','medium','high'].includes(save.settings.quality)) save.settings.quality = 'auto';
  if (!['follow','front','side','speed'].includes(save.settings.camera)) save.settings.camera = 'follow';
  for (const k of ['owned','missionsClaimed','achievements']) if (!Array.isArray(save[k])) save[k] = k === 'owned' ? ['classic'] : [];
  if (!save.story.worldBonus || typeof save.story.worldBonus !== 'object') save.story.worldBonus = {};
  save.rewardCal.day = Math.min(30, Math.floor(num(save.rewardCal.day, 0)));
  save.rewardCal.streak = Math.floor(num(save.rewardCal.streak, 0));
  save.rewardCal.totalClaims = Math.floor(num(save.rewardCal.totalClaims, 0));
  if (typeof save.rewardCal.lastClaim !== 'string') save.rewardCal.lastClaim = '';
  save.records = save.records.filter((r) => r && Number.isFinite(r.score)).slice(0, 50);
  save.rewardHistory = save.rewardHistory.slice(0, 50);
} catch (e) { save = defaultSave(); /* storage unavailable/corrupt — play session-only */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }

/* ---------------- DOM helpers ---------------- */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dampK = (k, dt) => 1 - Math.exp(-k * dt); // frame-rate independent smoothing
const damp = (a, b, k, dt) => a + (b - a) * dampK(k, dt);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
let toastTimer = 0;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

/* ---------------- Poki SDK hooks (guarded; game runs standalone) ---------------- */
const Poki = {
  sdk: () => (typeof window !== 'undefined' && window.PokiSDK) ? window.PokiSDK : null,
  init() { try { const s = this.sdk(); if (s) s.init().catch(() => {}); } catch (e) {} },
  loadingFinished() { try { const s = this.sdk(); if (s && s.gameLoadingFinished) s.gameLoadingFinished(); } catch (e) {} },
  gameplayStart() { try { const s = this.sdk(); if (s) s.gameplayStart(); } catch (e) {} },
  gameplayStop() { try { const s = this.sdk(); if (s) s.gameplayStop(); } catch (e) {} },
  commercialBreak() { try { const s = this.sdk(); if (s) return s.commercialBreak(); } catch (e) {} return Promise.resolve(); },
  rewardedBreak() { try { const s = this.sdk(); if (s) return s.rewardedBreak(); } catch (e) {} return null; },
};
Poki.init();

/* ---------------- audio: synthesized music + SFX ---------------- */
const AudioSys = {
  ctx: null, master: null, musicGain: null, sfxGain: null, musicTimer: null, step: 0,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain(); this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain(); this.sfxGain.connect(this.master);
    this.applyVolumes(); this.startMusic();
  },
  applyVolumes() {
    if (!this.ctx) return;
    this.musicGain.gain.value = save.settings.music * 0.5;
    this.sfxGain.gain.value = save.settings.sfx;
  },
  tone(freq, dur, type, vol, slideTo, dest) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfxGain); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol, filterFreq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!this.noiseBuf) {
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq || 1200;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol || 0.25, t); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxGain); src.start(t); src.stop(t + dur);
  },
  click() { this.tone(700, 0.07, 'triangle', 0.15, 500); },
  coin() { this.tone(1320, 0.09, 'sine', 0.16); setTimeout(() => this.tone(1760, 0.14, 'sine', 0.14), 45); },
  jump() { this.tone(320, 0.22, 'sine', 0.18, 720); },
  slide() { this.noise(0.28, 0.16, 700); },
  lane() { this.noise(0.12, 0.07, 2400); },
  power() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 'triangle', 0.16), i * 70)); },
  crash() { this.noise(0.5, 0.5, 500); this.tone(120, 0.5, 'sawtooth', 0.3, 40); },
  thunder() { // bijli ki garaj: gehri goonj + der tak rumbling
    if (!this.ctx) return;
    this.noise(1.5, 0.5, 240); this.tone(58, 1.4, 'sine', 0.32, 34);
    setTimeout(() => this.noise(2.4, 0.34, 130), 260);
    setTimeout(() => this.noise(1.8, 0.2, 90), 950);
  },
  horn() { this.tone(370, 0.55, 'sawtooth', 0.10); this.tone(466, 0.55, 'sawtooth', 0.08); },
  breakCrate() { this.noise(0.2, 0.3, 900); },
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.22, 'triangle', 0.18), i * 110)); },
  startMusic() {
    if (this.musicTimer) return;
    // Upbeat synth loop: bass line + arpeggio in A minor, scheduled per 8th note.
    const bass = [110, 110, 131, 110, 98, 98, 147, 131];
    const arp = [440, 523, 659, 880, 659, 523, 587, 784];
    this.musicTimer = setInterval(() => {
      if (!this.ctx || save.settings.music <= 0.01) return;
      const s = this.step++;
      if (s % 2 === 0) this.tone(bass[(s / 2) % 8], 0.24, 'triangle', 0.20, null, this.musicGain);
      this.tone(arp[s % 8], 0.16, 'square', 0.045, null, this.musicGain);
      if (s % 4 === 2) this.noise(0.04, 0.03, 6000);
    }, 215);
  },
};

/* ---------------- procedural textures ---------------- */
function makeTex(w, h, draw, rx, ry) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  let src = c;
  if (navigator.maxTouchPoints > 0 && Math.max(w, h) > 512) { // phone: aadhi texture, GPU memory/upload kam
    const c2 = document.createElement('canvas'); c2.width = w >> 1; c2.height = h >> 1;
    c2.getContext('2d').drawImage(c, 0, 0, c2.width, c2.height); src = c2;
  }
  const t = new THREE.CanvasTexture(src);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx || 1, ry || 1);
  t.anisotropy = (navigator.maxTouchPoints > 0) ? 2 : 4; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function speckle(g, w, h, n, colors, sMin, sMax) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = pick(colors);
    const s = rand(sMin, sMax);
    g.beginPath(); g.ellipse(rand(0, w), rand(0, h), s, s * rand(0.5, 1), rand(0, 3), 0, 7); g.fill();
  }
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

const TEX = {};
function buildTextures() {
  TEX.ballast = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3a3f4a'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1100, ['#565d6b', '#2c3038', '#6b7280', '#454b57', '#7a7f8a'], 3, 11);
    speckle(g, w, h, 300, ['rgba(0,0,0,.35)'], 6, 18);
  }, 6, 10);
  TEX.concrete = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8d929c'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 700, ['#7c818b', '#9aa0aa', '#6f747f', '#a8adb6'], 1, 4);
    g.strokeStyle = 'rgba(40,44,54,.55)'; g.lineWidth = 4;
    for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * w / 2, 0); g.lineTo(i * w / 2, h); g.stroke(); g.beginPath(); g.moveTo(0, i * h / 2); g.lineTo(w, i * h / 2); g.stroke(); }
    g.strokeStyle = 'rgba(50,54,64,.35)'; g.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) { g.beginPath(); let x = rand(0, w), y = rand(0, h); g.moveTo(x, y); for (let j = 0; j < 5; j++) { x += rand(-46, 46); y += rand(-46, 46); g.lineTo(x, y); } g.stroke(); }
  }, 2, 8);
  TEX.wall = makeTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#cfd6dd'; g.fillRect(0, 0, w, h);
    const tw = 64, th = 32;
    for (let y = 0; y < h / th; y++) for (let x = 0; x < w / tw; x++) {
      const shade = 198 + Math.floor(rand(-16, 16));
      g.fillStyle = (y > 11) ? `rgb(${shade - 60},${shade - 48},${shade - 30})` : `rgb(${shade},${shade + 7},${shade + 14})`;
      g.fillRect(x * tw + 2, y * th + 2, tw - 4, th - 4);
      g.fillStyle = 'rgba(255,255,255,.20)'; g.fillRect(x * tw + 2, y * th + 2, tw - 4, 5);
    }
    g.fillStyle = '#0e7490'; g.fillRect(0, 96, w, 44);
    g.fillStyle = '#fff'; g.font = '900 30px Arial'; g.textAlign = 'center';
    g.fillText('NEON CITY  •  METROLINE  •  NEON CITY  •  METROLINE', w / 2, 128);
    // posters (original art)
    const posters = [['#f472b6', '#7c3aed', 'RIDE'], ['#f59e0b', '#dc2626', 'ZOOM'], ['#06b6d4', '#1d4ed8', 'CITY']];
    posters.forEach((p, i) => {
      const x = 70 + i * 330, y = 190;
      const grad = g.createLinearGradient(x, y, x, y + 210); grad.addColorStop(0, p[0]); grad.addColorStop(1, p[1]);
      g.fillStyle = '#f8fafc'; g.fillRect(x - 7, y - 7, 214, 224);
      g.fillStyle = grad; g.fillRect(x, y, 200, 210);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(x + 100, y + 78, 44, 0, 7); g.fill();
      g.fillStyle = p[1]; g.beginPath(); g.arc(x + 100, y + 78, 30, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = '900 42px Arial'; g.fillText(p[2], x + 100, y + 185);
    });
    const grime = g.createLinearGradient(0, h - 120, 0, h);
    grime.addColorStop(0, 'rgba(30,32,40,0)'); grime.addColorStop(1, 'rgba(30,32,40,.55)');
    g.fillStyle = grime; g.fillRect(0, h - 120, w, 120);
  }, 3, 1);
  TEX.trainSide = makeTex(1024, 320, (g, w, h) => {
    const body = g.createLinearGradient(0, 0, 0, h);
    body.addColorStop(0, '#e8edf2'); body.addColorStop(0.45, '#c3ccd6'); body.addColorStop(0.8, '#98a4b3'); body.addColorStop(1, '#6e7a89');
    g.fillStyle = body; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(0, 0, w, 16);
    // livery stripe
    g.fillStyle = '#0891b2'; g.fillRect(0, 196, w, 40);
    g.fillStyle = '#f472b6'; g.fillRect(0, 236, w, 12);
    // windows
    for (let i = 0; i < 6; i++) {
      const x = 42 + i * 164;
      if (i === 2 || i === 5) continue; // door bays
      const wg = g.createLinearGradient(x, 52, x + 118, 168);
      wg.addColorStop(0, '#bfe9ff'); wg.addColorStop(0.35, '#2c4a63'); wg.addColorStop(0.6, '#101d2b'); wg.addColorStop(1, '#3d6a8a');
      g.fillStyle = '#20262f'; rr(g, x - 5, 47, 128, 126, 16); g.fill();
      g.fillStyle = wg; rr(g, x, 52, 118, 116, 13); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.beginPath(); g.moveTo(x + 12, 168); g.lineTo(x + 58, 52); g.lineTo(x + 86, 52); g.lineTo(x + 40, 168); g.fill();
    }
    // doors
    [370, 862].forEach((x) => {
      g.fillStyle = '#aeb9c6'; rr(g, x, 42, 128, 252, 10); g.fill();
      g.strokeStyle = 'rgba(30,38,50,.7)'; g.lineWidth = 4; rr(g, x, 42, 128, 252, 10); g.stroke();
      g.beginPath(); g.moveTo(x + 64, 42); g.lineTo(x + 64, 294); g.stroke();
      [x + 14, x + 72].forEach((wx) => {
        const wg = g.createLinearGradient(wx, 62, wx + 42, 168);
        wg.addColorStop(0, '#a8dcf5'); wg.addColorStop(1, '#14222f');
        g.fillStyle = wg; rr(g, wx, 62, 42, 106, 9); g.fill();
      });
      g.fillStyle = '#fbbf24'; g.fillRect(x + 56, 196, 16, 44);
    });
    g.fillStyle = '#164e63'; g.font = '900 34px Arial'; g.textAlign = 'left';
    g.fillText('METROLINE', 44, 34);
    g.fillStyle = '#334155'; g.font = '700 24px Arial'; g.fillText('2047', 920, 34);
    // panel seams + grime
    g.strokeStyle = 'rgba(60,72,88,.4)'; g.lineWidth = 2;
    for (let x = 0; x <= w; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    const grime = g.createLinearGradient(0, h - 70, 0, h);
    grime.addColorStop(0, 'rgba(25,28,36,0)'); grime.addColorStop(1, 'rgba(25,28,36,.65)');
    g.fillStyle = grime; g.fillRect(0, h - 70, w, 70);
    speckle(g, w, h, 500, ['rgba(40,46,58,.18)'], 1, 4);
  }, 1, 1);
  TEX.trainFront = makeTex(512, 512, (g, w, h) => {
    const body = g.createLinearGradient(0, 0, 0, h);
    body.addColorStop(0, '#eef2f6'); body.addColorStop(0.6, '#b7c2cf'); body.addColorStop(1, '#778494');
    g.fillStyle = body; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111827'; rr(g, 86, 26, 340, 52, 10); g.fill();
    g.fillStyle = '#fbbf24'; g.font = '900 34px Arial'; g.textAlign = 'center';
    g.fillText('NEON CITY', w / 2, 63);
    const wg = g.createLinearGradient(60, 100, 452, 268);
    wg.addColorStop(0, '#cdefff'); wg.addColorStop(0.4, '#24435c'); wg.addColorStop(1, '#0d1826');
    g.fillStyle = '#1c232e'; rr(g, 52, 94, 408, 182, 26); g.fill();
    g.fillStyle = wg; rr(g, 62, 104, 388, 162, 22); g.fill();
    g.fillStyle = 'rgba(255,255,255,.30)';
    g.beginPath(); g.moveTo(120, 266); g.lineTo(230, 104); g.lineTo(300, 104); g.lineTo(190, 266); g.fill();
    g.fillStyle = '#0891b2'; g.fillRect(0, 316, w, 58);
    g.fillStyle = '#f472b6'; g.fillRect(0, 374, w, 16);
    // headlight housings (emissive lamps are geometry on top)
    [104, 408].forEach((x) => {
      g.fillStyle = '#141a23'; g.beginPath(); g.arc(x, 438, 46, 0, 7); g.fill();
      g.strokeStyle = '#5b6b7d'; g.lineWidth = 6; g.beginPath(); g.arc(x, 438, 46, 0, 7); g.stroke();
    });
    g.fillStyle = '#dc2626'; g.beginPath(); g.arc(w / 2, 438, 17, 0, 7); g.fill();
    const grime = g.createLinearGradient(0, h - 60, 0, h);
    grime.addColorStop(0, 'rgba(25,28,36,0)'); grime.addColorStop(1, 'rgba(25,28,36,.6)');
    g.fillStyle = grime; g.fillRect(0, h - 60, w, 60);
  });
  TEX.building = makeTex(256, 512, (g, w, h) => {
    g.fillStyle = '#2a3040'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 900, ['#232936', '#333b4d', '#1d222e'], 2, 7);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 7; x++) {
      const lit = Math.random() < 0.46;
      g.fillStyle = lit ? pick(['#ffd98a', '#fff3c4', '#bfe9ff', '#ffc4dd']) : '#121826';
      g.fillRect(28 + x * 66, 30 + y * 60, 42, 36);
      g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(28 + x * 66, 30 + y * 60, 42, 6);
    }
  });
  TEX.roof = makeTex(512, 512, (g, w, h) => {
    g.fillStyle = '#7d8794'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1200, ['#6d7784', '#8d97a3', '#5d6672'], 1, 5);
    g.strokeStyle = 'rgba(40,48,60,.5)'; g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); }
  }, 1, 4);
  TEX.crate = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9a6b3f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#8a5f36' : '#a57647'; g.fillRect(0, i * h / 5, w, h / 5 - 3); }
    speckle(g, w, h, 350, ['rgba(70,45,20,.35)', 'rgba(255,220,170,.18)'], 1, 4);
    g.strokeStyle = '#5f3f22'; g.lineWidth = 22; g.strokeRect(11, 11, w - 22, h - 22);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.lineWidth = 15; g.stroke();
  });
  TEX.glow = makeTex(128, 128, (g, w, h) => {
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,240,200,.55)'); grad.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
  TEX.blob = makeTex(128, 128, (g) => { // naram kinare wali contact shadow
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,.92)'); grad.addColorStop(0.55, 'rgba(0,0,0,.55)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  });
  TEX.coinFace = makeTex(128, 128, (g) => {
    g.fillStyle = '#f59e0b'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill();
    g.fillStyle = '#fbbf24'; g.beginPath(); g.arc(64, 64, 50, 0, 7); g.fill();
    g.fillStyle = '#b45309'; g.font = '900 58px Arial'; g.textAlign = 'center'; g.fillText('N', 64, 84);
  });
}
function iconSprite(letter, color) {
  const tex = makeTex(128, 128, (g) => {
    g.fillStyle = color; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
    g.fillStyle = '#fff'; g.font = '900 52px Arial'; g.textAlign = 'center'; g.fillText(letter, 64, 82);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.05, 1.05, 1);
  return s;
}

/* ---------------- renderer / scene ---------------- */
// sasta material: phone par kaafi tez
const PHONE = navigator.maxTouchPoints > 0;
const autoPhone = () => PHONE && save.settings.quality === 'auto'; // FPS: Mohit phone 20-34, Auto sabse halka
function stdMat(p) {
  const { roughness, metalness, envMapIntensity, ...rest } = p || {};
  if (PHONE) { delete rest.bumpMap; delete rest.bumpScale; }
  return new THREE.MeshLambertMaterial(rest);
}
const canvas = $('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !PHONE, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x8fb4d9, 45, 165);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 250);

// Environment reflections (tiny procedural env scene -> PMREM)
{
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x33415e);
  const add = (c, x, y, z, s) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshBasicMaterial({ color: c }));
    m.position.set(x, y, z); envScene.add(m);
  };
  add(0xfff2cc, 0, 18, 0, 14); add(0x22d3ee, -18, 6, -8, 8); add(0xf472b6, 18, 5, 6, 8); add(0xbfd9ff, 0, 8, -20, 10);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
}

// Sky dome with vertical gradient (recoloured per district)
const skyUniforms = { top: { value: new THREE.Color(0x2b4a8f) }, horizon: { value: new THREE.Color(0xf6a56b) } };
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(190, 18, 10),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vP; void main(){ float t = clamp(normalize(vP).y * 1.6 + 0.25, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(t, 0.75)), 1.0); }',
  })
);
scene.add(sky);

const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x4a4238, 0.85); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe3b3, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -20; sun.shadow.camera.right = 20;
sun.shadow.camera.top = 28; sun.shadow.camera.bottom = -12;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 75;
sun.shadow.bias = -0.0006;
scene.add(sun); scene.add(sun.target);
sun.shadow.normalBias = 0.025;
// Sheru hamesha saaf dikhe: camera ki taraf se halki fill light (shadow nahi, sasti).
// Raat/gufa/volcano mein zyada, din mein bahut halki. Low quality par band.
const heroFill = new THREE.DirectionalLight(0xfff1dd, 0.35);
scene.add(heroFill); scene.add(heroFill.target);
// One pooled headlight spotlight for the nearest train (beams/glow do the rest — cheaper).
const headSpots = [0].map(() => {
  const s = new THREE.SpotLight(0xfff1c4, 0, 60, 0.42, 0.55, 1.1);
  scene.add(s); scene.add(s.target); return s;
});

let MAT = {};
function buildMaterials() {
  const std = (o) => stdMat(o);
  MAT = {
    ballast: std({ map: TEX.ballast, bumpMap: TEX.ballast, bumpScale: 0.6, roughness: 0.96, metalness: 0.02 }),
    concrete: std({ map: TEX.concrete, bumpMap: TEX.concrete, bumpScale: 0.25, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.7 }),
    wall: std({ map: TEX.wall, bumpMap: TEX.wall, bumpScale: 0.15, roughness: 0.38, metalness: 0.04, envMapIntensity: 0.9 }),
    rail: std({ color: 0xb9c4cf, roughness: 0.22, metalness: 0.95, envMapIntensity: 1.6 }),
    sleeper: std({ color: 0x4c3a2a, roughness: 0.95 }),
    steel: std({ color: 0x5b6675, roughness: 0.42, metalness: 0.85, envMapIntensity: 1.1 }),
    darkSteel: std({ color: 0x232830, roughness: 0.6, metalness: 0.7 }),
    building: std({ map: TEX.building, roughness: 0.85, metalness: 0.05, emissive: 0xffffff, emissiveMap: TEX.building, emissiveIntensity: 0.28 }),
    trainSide: std({ map: TEX.trainSide, bumpMap: TEX.trainSide, bumpScale: 0.12, roughness: 0.28, metalness: 0.55, envMapIntensity: 1.5 }),
    trainFront: std({ map: TEX.trainFront, roughness: 0.3, metalness: 0.5, envMapIntensity: 1.4 }),
    trainRoof: std({ map: TEX.roof, bumpMap: TEX.roof, bumpScale: 0.2, roughness: 0.55, metalness: 0.6, envMapIntensity: 1.0 }),
    glass: std({ color: 0x9fd8f2, roughness: 0.06, metalness: 0.9, envMapIntensity: 2.2 }),
    lampOn: std({ color: 0xfff6d8, emissive: 0xffedb5, emissiveIntensity: 3.4, roughness: 0.3 }),
    redLamp: std({ color: 0xffdddd, emissive: 0xff2233, emissiveIntensity: 2.4 }),
    coin: std({ map: TEX.coinFace, color: 0xffd34d, emissive: 0xcc8800, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.9, envMapIntensity: 1.8 }),
    crate: std({ map: TEX.crate, bumpMap: TEX.crate, bumpScale: 0.3, roughness: 0.9 }),
    cone: std({ color: 0xf97316, roughness: 0.55 }),
    coneWhite: std({ color: 0xf8fafc, roughness: 0.4 }),
    barrier: std({ color: 0xfacc15, roughness: 0.5, metalness: 0.25 }),
    barrierDark: std({ color: 0x1f2937, roughness: 0.6 }),
    puddle: std({ color: 0x9fc8e8, roughness: 0.03, metalness: 0.9, envMapIntensity: 2.6, transparent: true, opacity: 0.82 }),
    beam: new THREE.MeshBasicMaterial({ color: 0xffeeb8, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  };
}
const geoCache = new Map();
function cachedGeo(key, make) { let v = geoCache.get(key); if (!v) { v = make(); geoCache.set(key, v); } return v; }
function box(w, h, d, mat, x, y, z, shadow) {
  const m = new THREE.Mesh(cachedGeo('b' + w + ',' + h + ',' + d, () => new THREE.BoxGeometry(w, h, d)), mat);
  m.position.set(x || 0, y || 0, z || 0);
  m.receiveShadow = true; if (shadow === true) m.castShadow = true;
  return m;
}
function cyl(rt, rb, h, mat, x, y, z, seg) {
  const s = seg || 10;
  const m = new THREE.Mesh(cachedGeo('c' + rt + ',' + rb + ',' + h + ',' + s, () => new THREE.CylinderGeometry(rt, rb, h, s)), mat);
  m.position.set(x || 0, y || 0, z || 0); m.receiveShadow = true;
  return m;
}
/* ---------------- performance: mesh merging + object pools ---------------- */
// Ek hi material wale hisson ko ek mesh mein jodta hai (draw calls kam). Joint groups waise hi rehte hain.
function mergeGeos(list) {
  const out = new THREE.BufferGeometry(), index = [];
  let base = 0;
  list.forEach((g) => {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) index.push(ix[i] + base);
    base += g.attributes.position.count;
  });
  ['position', 'normal', 'uv'].forEach((name) => {
    const size = list[0].attributes[name].itemSize;
    const arr = new Float32Array(base * size);
    let off = 0;
    list.forEach((g) => { arr.set(g.attributes[name].array, off); off += g.attributes[name].array.length; });
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  });
  out.setIndex(index);
  return out;
}
function bake(node) {
  node.children.forEach((c) => { if (!c.isMesh && !c.isSprite) bake(c); });
  const buckets = new Map();
  node.children.forEach((m) => {
    if (!m.isMesh || m.isInstancedMesh || Array.isArray(m.material) || m.name || m.children.length || !m.geometry.index) return;
    const key = m.material.uuid + m.castShadow + m.receiveShadow;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(m);
  });
  buckets.forEach((meshes) => {
    if (meshes.length < 2) return;
    const geos = meshes.map((m) => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); });
    const merged = new THREE.Mesh(mergeGeos(geos), meshes[0].material);
    merged.castShadow = meshes[0].castShadow; merged.receiveShadow = meshes[0].receiveShadow;
    geos.forEach((g) => g.dispose());
    meshes.forEach((m) => node.remove(m));
    node.add(merged);
  });
  return node;
}
// Har model ek hi baar banta hai; khel ke dauraan wahi dobara use hota hai.
const templates = new Map(), pools = new Map();
function template(key, make) {
  let t = templates.get(key);
  if (!t) {
    t = bake(make());
    t.traverse((o) => { if (o.isMesh && !o.name) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
    templates.set(key, t);
  }
  return t;
}
function acquire(key, make) {
  const free = pools.get(key);
  if (free && free.length) return free.pop();
  const o = template(key, make).clone();
  o.userData.poolKey = key;
  return o;
}
function release(o) {
  scene.remove(o);
  const key = o.userData.poolKey;
  if (key === undefined) return;
  if (!pools.has(key)) pools.set(key, []);
  const free = pools.get(key);
  if (!free.includes(o)) free.push(o);
}
const sharedMats = new Map();
function shared(key, make) { let m = sharedMats.get(key); if (!m) { m = make(); sharedMats.set(key, m); } return m; }

function glowSprite(color, scale, opacity) {
  const s = new THREE.Sprite(shared('glow' + color + '/' + opacity, () => new THREE.SpriteMaterial({ map: TEX.glow, color, transparent: true, opacity: opacity ?? 0.85, blending: THREE.AdditiveBlending, depthWrite: false })));
  s.scale.set(scale, scale, 1);
  return s;
}

/* ---------------- environment segments (recycled) ---------------- */
const LANES = [-2.3, 0, 2.3];
const SEG_LEN = 40, SEG_COUNT = 7;
const segments = [];
const lampGlows = [];
const signalMats = [];
let world = null;
const placeOfSeg = (k) => Math.floor(Math.max(0, k) / SEGS_PER_PLACE) % PLACES.length;
const placeAt = (z) => placeOfSeg(Math.round(z / SEG_LEN));
function segmentFor(k) {
  const place = placeOfSeg(k), v = Math.abs(k) % 2, entrance = k > 0 && k % SEGS_PER_PLACE === 0;
  const s = acquire('seg' + place + '.' + v + (entrance ? 'e' : ''), () => world.buildSegment(place, v, entrance));
  s.visible = true; s.position.set(0, 0, k * SEG_LEN); s.matrixAutoUpdate = false; s.updateMatrix();
  // FPS: Auto-phone par aadhe glow sprites (har dusra), baaki quality par saare wapas
  let _spr = 0; s.traverse((o) => { if (o.isSprite) { o.visible = !(autoPhone() && (_spr++ % 2 === 1)) && save.settings.quality !== 'low'; } });
  s.userData.k = k;
  scene.add(s);
  return s;
}
function layTrack() {
  segments.forEach((s) => release(s));
  segments.length = 0;
  for (let i = 0; i < SEG_COUNT; i++) segments.push(segmentFor(i));
}
function recycleTrack() {
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    s.visible = s.position.z < G.z + (save.settings.quality === 'low' || autoPhone() ? 140 : save.settings.quality === 'medium' ? 165 : 195); // FPS: Auto-phone 140m
    if (s.position.z + SEG_LEN / 2 >= G.z - 34) continue;
    const k = s.userData.k + SEG_COUNT;
    release(s);
    segments[i] = segmentFor(k);
  }
}

/* ---------------- runner character ---------------- */
// Hero "Sheru Bhai": upright white lion, premium white 3-piece suit, gold chains, sunglasses.
// Shop outfits recolour the suit only (classic = reference white suit).
const OUTFITS = [
  { id: 'classic', name: 'White Suit', price: 0, jacket: 0xece0c8, cap: 0xc9a24d, shoes: 0xf5efe0, pants: 0xdccfb2 }, // QA: fallback barf mein ghule nahi, halka contrast
  { id: 'sunset', name: 'Blue Suit', price: 150, jacket: 0x1d4ed8, cap: 0x1e3a8a, shoes: 0x111827, pants: 0x1e3a8a },
  { id: 'violet', name: 'Violet Suit', price: 300, jacket: 0x7c3aed, cap: 0x4c1d95, shoes: 0x111827, pants: 0x5b21b6 },
  { id: 'gold', name: 'Green Suit', price: 600, jacket: 0x15803d, cap: 0x14532d, shoes: 0x3f2a14, pants: 0x166534 },
  { id: 'mint', name: 'Mint Suit', price: 450, jacket: 0xa7f3d0, cap: 0x6ee7b7, shoes: 0xf8fafc, pants: 0x99e6c4 },
];
const runner = { group: new THREE.Group(), parts: {}, mats: {} };
const officer = { group: new THREE.Group(), parts: {} };
function limb(matTop, matBot, matEnd, upperLen, lowerLen, r) {
  const joint = new THREE.Group();
  joint.add(cyl(r, r * 0.85, upperLen, matTop, 0, -upperLen / 2, 0));
  const mid = new THREE.Group(); mid.position.y = -upperLen; joint.add(mid);
  mid.add(cyl(r * 0.85, r * 0.7, lowerLen, matBot, 0, -lowerLen / 2, 0));
  return { joint, mid };
}
function buildRunner() {
  const g = runner.group;
  // UPRIGHT anthropomorphic white lion (reference): fluffy cream mane, white
  // 3-piece suit, gold chains + watch, black sunglasses, white shoes.
  // Original procedural 3D (photo-real exact match impossible); closest premium stylized.
  const std = (o) => new THREE.MeshStandardMaterial(o); // hero only: glossy suit/gold/glass
  runner.mats.jacket = std({ color: 0xf6f1e7, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.9 }); // blazer (shop)
  runner.mats.cap = std({ color: 0xefe7d8, roughness: 0.5, envMapIntensity: 0.7 });                        // waistcoat (shop)
  runner.mats.shoes = std({ color: 0xfbf8f1, roughness: 0.28, envMapIntensity: 1.1 });                      // shoes (shop)
  runner.mats.pants = std({ color: 0xf2ecdf, roughness: 0.48, envMapIntensity: 0.8 });                      // trousers (shop)
  const jacketM = runner.mats.jacket, waistM = runner.mats.cap;
  const shoeM = runner.mats.shoes, pantsM = runner.mats.pants;
  const shirtM = std({ color: 0xffffff, roughness: 0.55 });
  const fur = std({ color: 0xe9d8b8, roughness: 0.8, envMapIntensity: 0.4 }); // fur sheen
  const furLight = std({ color: 0xf7ecd2, roughness: 0.78, envMapIntensity: 0.45 });
  const maneMats = [0xd9b978, 0xc9a45c, 0xb98f45, 0xe6cd96] // QA: sunehra-bhoora mane, safed barf se alag dikhe.map((c) => std({ color: c, roughness: 0.85, envMapIntensity: 0.35 }));
  const noseM = std({ color: 0x8a4f47, roughness: 0.4 });
  const dark = std({ color: 0x17110c, roughness: 0.3 });
  const amber = std({ color: 0xe09a1e, roughness: 0.15, emissive: 0x6a3400, emissiveIntensity: 0.6 });
  const gold = std({ color: 0xd9a62e, roughness: 0.22, metalness: 0.95, envMapIntensity: 1.9 });
  const goldDark = std({ color: 0xb07f1a, roughness: 0.3, metalness: 0.95, envMapIntensity: 1.6 });
  const glassM = std({ color: 0x0a0c10, roughness: 0.08, metalness: 0.6, envMapIntensity: 2.4 });
  const soleM = std({ color: 0x3a2c20, roughness: 0.7 });
  const ball = cachedGeo('lball', () => new THREE.SphereGeometry(1, 14, 11));
  const orb = (parent, mat, x, y, z, sx, sy, sz, rz, rx) => {
    const m = new THREE.Mesh(ball, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    if (rz) m.rotation.z = rz; if (rx) m.rotation.x = rx; parent.add(m); return m;
  };
  // Fluffy mane lock: soft elongated ellipsoid (never a sharp cone), pointing
  // along direction (dx,dy) in the XY plane, gently flattened front-to-back.
  const tuft = (parent, mat, x, y, z, w, len, dx, dy) => {
    const m = new THREE.Mesh(ball, mat);
    m.position.set(x, y, z); m.scale.set(w, len, w * 0.78);
    m.rotation.z = Math.atan2(-dx, dy); parent.add(m); return m;
  };

  /* ---- hips / pelvis ---- */
  const hips = new THREE.Group(); hips.position.y = 1.00; g.add(hips); runner.parts.hips = hips;
  orb(hips, pantsM, 0, 0.02, 0, 0.265, 0.20, 0.185);                 // pelvis in trousers
  orb(hips, jacketM, 0, 0.13, -0.02, 0.285, 0.16, 0.20);             // jacket skirt over hips
  // Jacket tails (back view while running): two flaps + centre vent.
  [-1, 1].forEach((s) => {
    const tail = box(0.20, 0.42, 0.045, jacketM, s * 0.115, -0.10, -0.205, false);
    tail.rotation.x = 0.10; tail.rotation.z = s * 0.05; hips.add(tail);
  });
  hips.add(box(0.46, 0.05, 0.03, waistM, 0, 0.10, -0.20, false));    // back waist seam
  hips.add(box(0.50, 0.07, 0.40, soleM, 0, 0.17, 0, false));          // QA: dark belt, peeche se saaf dikhe
  hips.add(box(0.09, 0.06, 0.03, gold, 0, 0.17, -0.21, false));       // belt buckle (back)

  // Lion tail emerging behind the suit, cream tuft at the end.
  const tailBase = new THREE.Group(); tailBase.position.set(0, 0.10, -0.20); hips.add(tailBase);
  const tailMid = new THREE.Group(); tailMid.position.set(0, -0.24, -0.14); tailBase.add(tailMid);
  const tailEnd = new THREE.Group(); tailEnd.position.set(0, -0.24, -0.10); tailMid.add(tailEnd);
  const t1 = cyl(0.038, 0.032, 0.34, fur, 0, -0.13, -0.06, 8); t1.rotation.x = 0.45; tailBase.add(t1);
  const t2 = cyl(0.032, 0.027, 0.34, fur, 0, -0.13, -0.04, 8); t2.rotation.x = 0.35; tailMid.add(t2);
  orb(tailEnd, maneMats[2], 0, -0.10, -0.03, 0.070, 0.125, 0.070);
  tuft(tailEnd, maneMats[1], 0, -0.20, -0.03, 0.055, 0.11, 0, -1);
  runner.parts.tail = tailBase; runner.parts.tailMid = tailMid; runner.parts.tailEnd = tailEnd;

  /* ---- torso: blazer, waistcoat, shirt, lapels ---- */
  const torso = new THREE.Group(); torso.position.y = 0.04; hips.add(torso); runner.parts.torso = torso;
  orb(torso, jacketM, 0, 0.34, -0.01, 0.305, 0.37, 0.205);           // broad blazer chest
  orb(torso, jacketM, 0, 0.60, -0.01, 0.315, 0.17, 0.20);            // shoulders
  orb(torso, waistM, 0, 0.30, 0.145, 0.185, 0.30, 0.10);             // waistcoat front
  const shirt = box(0.15, 0.34, 0.045, shirtM, 0, 0.52, 0.185, false); shirt.rotation.x = -0.08; torso.add(shirt);
  [-1, 1].forEach((s) => {
    const lapel = box(0.105, 0.42, 0.035, jacketM, s * 0.155, 0.47, 0.20, false);
    lapel.rotation.z = s * 0.30; lapel.rotation.y = s * -0.18; torso.add(lapel);   // blazer lapels
    const panel = box(0.13, 0.46, 0.035, jacketM, s * 0.225, 0.22, 0.155, false);
    panel.rotation.z = s * 0.10; panel.rotation.y = s * -0.35; torso.add(panel);   // open jacket fronts
    torso.add(box(0.13, 0.035, 0.03, waistM, s * 0.24, 0.10, 0.145, false));      // pocket flaps
    orb(torso, jacketM, s * 0.315, 0.58, 0, 0.115, 0.13, 0.13);                   // shoulder caps
  });
  torso.add(box(0.075, 0.06, 0.025, shirtM, -0.235, 0.44, 0.175, false));          // pocket square
  for (let i = 0; i < 4; i++) orb(torso, gold, 0, 0.40 - i * 0.105, 0.235 - i * 0.012, 0.021, 0.021, 0.014); // waistcoat gold buttons
  orb(torso, goldDark, 0.185, 0.16, 0.20, 0.024, 0.024, 0.015);                    // jacket button
  const collar = cyl(0.145, 0.175, 0.13, jacketM, 0, 0.72, -0.03, 12); collar.scale.z = 0.85; torso.add(collar);
  const neck = cyl(0.105, 0.13, 0.20, fur, 0, 0.74, 0.02, 10); torso.add(neck);

  /* ---- gold chains (bounce as one group) ---- */
  const chains = new THREE.Group(); chains.position.set(0, 0.66, 0.16); torso.add(chains);
  runner.parts.chains = chains;
  [[0.125, 0.017, 0.02], [0.165, 0.015, 0.045], [0.205, 0.013, 0.065]].forEach(([r, tube, z], i) => {
    const c = new THREE.Mesh(cachedGeo('chain' + r, () => new THREE.TorusGeometry(r, tube, 7, 26, Math.PI)),
      i === 1 ? goldDark : gold);
    c.rotation.z = Math.PI; c.rotation.x = 0.22; c.scale.y = 1.28; c.position.z = z; chains.add(c);
  });
  orb(chains, gold, 0, -0.285, 0.075, 0.038, 0.048, 0.018);          // medallion
  orb(chains, amber, 0, -0.285, 0.092, 0.018, 0.024, 0.010);         // amber stone

  /* ---- lion head, face, sunglasses ---- */
  const headG = new THREE.Group(); headG.position.set(0, 0.80, 0.03); torso.add(headG); runner.parts.head = headG;
  orb(headG, fur, 0, 0.14, 0, 0.195, 0.205, 0.19);                   // skull
  orb(headG, furLight, 0, 0.06, 0.11, 0.165, 0.155, 0.12);           // face front / cheeks
  runner.parts.ears = [];
  [-1, 1].forEach((s) => {
    orb(headG, fur, s * 0.105, 0.225, 0.10, 0.085, 0.055, 0.07);     // brow
    orb(headG, furLight, s * 0.068, 0.005, 0.175, 0.080, 0.062, 0.075); // muzzle pads
    orb(headG, amber, s * 0.080, 0.175, 0.165, 0.033, 0.037, 0.020);    // amber eyes (behind glasses)
    orb(headG, dark, s * 0.080, 0.175, 0.182, 0.014, 0.023, 0.009);     // pupils
    const ear = new THREE.Group(); ear.position.set(s * 0.165, 0.315, -0.03); headG.add(ear);
    orb(ear, fur, 0, 0.02, 0, 0.072, 0.082, 0.040);
    orb(ear, noseM, 0, 0.02, 0.032, 0.036, 0.046, 0.016);
    runner.parts.ears.push(ear);
  });
  const bridge = box(0.06, 0.14, 0.055, furLight, 0, 0.11, 0.185, false); bridge.rotation.x = 0.25; headG.add(bridge);
  orb(headG, noseM, 0, 0.045, 0.235, 0.055, 0.037, 0.032);           // lion nose
  headG.add(box(0.012, 0.04, 0.012, noseM, 0, -0.02, 0.23, false));
  headG.add(box(0.10, 0.013, 0.012, noseM, 0, -0.045, 0.215, false)); // mouth
  orb(headG, furLight, 0, -0.085, 0.125, 0.088, 0.055, 0.075);       // jaw / chin
  tuft(headG, maneMats[3], 0, -0.16, 0.10, 0.060, 0.10, 0, -1);      // chin beard tuft
  // Black sunglasses: glossy lenses, gold bridge + temples, top bar.
  [-1, 1].forEach((s) => {
    orb(headG, glassM, s * 0.082, 0.175, 0.185, 0.078, 0.058, 0.030);
    orb(headG, furLight, s * 0.058, 0.20, 0.212, 0.016, 0.010, 0.006); // lens glint
    const temple = box(0.018, 0.018, 0.20, goldDark, s * 0.165, 0.20, 0.08, false);
    temple.rotation.y = s * 0.10; headG.add(temple);
  });
  headG.add(box(0.055, 0.016, 0.02, gold, 0, 0.20, 0.205, false));   // gold bridge
  headG.add(box(0.30, 0.018, 0.02, dark, 0, 0.232, 0.19, false));    // top frame bar

  /* ---- fluffy flowing mane: overlapping soft locks, no spikes ---- */
  const maneG = new THREE.Group(); maneG.position.set(0, 0.14, -0.04); headG.add(maneG); runner.parts.mane = maneG;
  orb(maneG, maneMats[1], 0, 0.02, -0.13, 0.32, 0.40, 0.22);         // mane mass behind head
  orb(maneG, maneMats[0], 0, -0.28, -0.14, 0.30, 0.30, 0.20);        // lower mane over shoulders
  // Layered rings of soft locks around the face; longer below and at the sides.
  const rings = [
    [-0.17, 0.335, 18, 0.175], [-0.09, 0.345, 18, 0.165], [-0.01, 0.335, 16, 0.15], [0.06, 0.305, 14, 0.13],
  ];
  rings.forEach(([z, r, n, len], ring) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.21;
      const dx = Math.cos(a), dy = Math.sin(a);
      if (ring === 3 && dy > 0.72 && Math.abs(dx) < 0.45) continue;  // forehead stays clear
      const flow = dy < -0.3 ? 1.45 : dy < 0.25 ? 1.15 : 0.85;       // longer flowing down/sides
      const mat = maneMats[(i + ring) % 4];
      tuft(maneG, mat, dx * r, dy * r * 1.08, z, 0.085, len * flow, dx * 0.75, dy - 0.55);
    }
  });
  // Side falls flowing onto shoulders/chest + back fall (gameplay back view).
  [-1, 1].forEach((s) => {
    for (let i = 0; i < 5; i++) {
      tuft(maneG, maneMats[i % 4], s * (0.30 - i * 0.012), -0.30 - i * 0.13, 0.02 - i * 0.035,
        0.095, 0.17, s * 0.30, -1);
      tuft(maneG, maneMats[(i + 2) % 4], s * (0.24 - i * 0.015), -0.34 - i * 0.12, -0.16,
        0.09, 0.16, s * 0.22, -1);
    }
    tuft(maneG, maneMats[0], s * 0.20, -0.52, 0.10, 0.085, 0.17, s * 0.35, -1); // chest-side wisps
  });
  for (let i = 0; i < 4; i++) tuft(maneG, maneMats[i % 4], (i - 1.5) * 0.13, -0.48 - (i % 2) * 0.10, -0.22, 0.10, 0.19, (i - 1.5) * 0.25, -1);

  /* ---- arms: suit sleeves, paw hands, gold watch (left wrist) ---- */
  const mkArm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * 0.335, 0.56, 0); torso.add(sh);
    orb(sh, jacketM, 0, -0.06, 0, 0.105, 0.16, 0.11);                // upper-arm sleeve muscle
    sh.add(cyl(0.088, 0.072, 0.34, jacketM, 0, -0.17, 0, 10));
    const el = new THREE.Group(); el.position.y = -0.34; sh.add(el);
    orb(el, jacketM, 0, -0.01, 0, 0.072, 0.075, 0.075);              // elbow
    el.add(cyl(0.070, 0.058, 0.30, jacketM, 0, -0.15, 0, 10));       // forearm sleeve
    el.add(cyl(0.062, 0.062, 0.055, shirtM, 0, -0.315, 0, 10));      // shirt cuff
    orb(el, gold, side * 0.055, -0.30, 0.045, 0.016, 0.016, 0.012);  // cufflink
    if (side < 0) {                                                   // gold watch, left wrist
      const watch = new THREE.Mesh(cachedGeo('watch', () => new THREE.TorusGeometry(0.066, 0.018, 7, 18)), gold);
      watch.rotation.x = Math.PI / 2; watch.position.y = -0.27; el.add(watch);
      orb(el, dark, 0, -0.27, 0.068, 0.034, 0.034, 0.016);           // watch face
      orb(el, gold, 0, -0.27, 0.082, 0.020, 0.020, 0.008);
    }
    const paw = new THREE.Group(); paw.position.y = -0.36; el.add(paw);
    orb(paw, fur, 0, -0.045, 0.01, 0.068, 0.085, 0.062);             // paw hand
    [-0.04, 0, 0.04].forEach((dx) => orb(paw, furLight, dx, -0.125, 0.025, 0.024, 0.038, 0.028)); // fingers
    orb(paw, fur, side * -0.062, -0.07, 0.035, 0.026, 0.045, 0.026); // thumb
    orb(paw, gold, 0.04, -0.105, 0.045, 0.020, 0.014, 0.014);        // gold ring
    return { sh, el };
  };
  runner.parts.armL = mkArm(-1); runner.parts.armR = mkArm(1);

  /* ---- legs: white trousers, white shoes with gold buckle ---- */
  const mkLeg = (side) => {
    const hip = new THREE.Group(); hip.position.set(side * 0.145, -0.04, 0); hips.add(hip);
    orb(hip, pantsM, 0, -0.16, 0, 0.125, 0.24, 0.13);                // thigh
    hip.add(cyl(0.108, 0.082, 0.46, pantsM, 0, -0.23, 0, 10));
    hip.add(box(0.018, 0.40, 0.02, waistM, 0, -0.23, 0.105, false)); // trouser crease
    const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
    orb(knee, pantsM, 0, -0.02, 0.01, 0.082, 0.09, 0.09);            // knee
    knee.add(cyl(0.076, 0.060, 0.42, pantsM, 0, -0.21, 0, 10));      // shin
    knee.add(box(0.016, 0.36, 0.018, waistM, 0, -0.21, 0.072, false));
    knee.add(cyl(0.068, 0.072, 0.06, waistM, 0, -0.415, 0, 10));     // trouser cuff
    // Shoe: rounded toe, heel, dark sole, gold buckle strap. Sole rests at y=0.
    const shoe = new THREE.Group(); shoe.position.set(0, -0.492, 0.02); knee.add(shoe);
    orb(shoe, shoeM, 0, 0.045, 0.055, 0.078, 0.052, 0.155);
    orb(shoe, shoeM, 0, 0.075, -0.045, 0.072, 0.065, 0.085);
    shoe.add(box(0.145, 0.032, 0.34, soleM, 0, 0.008, 0.045, false));
    shoe.add(box(0.13, 0.045, 0.07, soleM, 0, 0.02, -0.10, false));  // heel
    const strap = box(0.15, 0.028, 0.045, goldDark, 0, 0.095, 0.045, false); strap.rotation.x = -0.25; shoe.add(strap);
    shoe.add(box(0.055, 0.035, 0.02, gold, 0, 0.105, 0.07, false));  // gold buckle
    return { hip, knee };
  };
  runner.parts.legL = mkLeg(-1); runner.parts.legR = mkLeg(1);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  const shadowBlob = new THREE.Mesh(cachedGeo('blob', () => new THREE.PlaneGeometry(1.15, 1.15)),
    new THREE.MeshBasicMaterial({ map: TEX.blob, transparent: true, opacity: 0.5, depthWrite: false }));
  shadowBlob.rotation.x = -Math.PI / 2; shadowBlob.position.y = 0.02; shadowBlob.scale.set(1, 1.15, 1);
  runner.blob = shadowBlob; scene.add(shadowBlob);
  bake(g);
  scene.add(g);
  applyOutfit();
}
function applyOutfit() {
  const o = OUTFITS.find((x) => x.id === save.outfit) || OUTFITS[0];
  // GLB hero: single texture, so shop outfits apply a soft tint (classic = exact original).
  if (runner.glbMats) {
    const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(o.jacket), o.id === 'classic' ? 0 : 0.38);
    runner.glbMats.forEach((m) => { if (m.color) m.color.copy(tint); });
  }
  if (!runner.mats.jacket) return;
  runner.mats.jacket.color.setHex(o.jacket);
  runner.mats.cap.color.setHex(o.cap);
  runner.mats.shoes.color.setHex(o.shoes);
  runner.mats.pants.color.setHex(o.pants);
}

/* ---- Exact uploaded GLB hero (SheruBhai_Rigged.glb, embedded base64) ---- */
// Model faces +Z (glTF convention, preview front); game forward is +Z
// (camera behind at z-9.7, runner moves +Z), so no Y rotation while running.
// Menu rotation.y = PI already turns him to face the camera. Feet at y=0,
// height 1.843 -> scale to ~2.0 to match previous hero / mobile visibility.
runner.glbReady = false; runner.glbMixer = null; runner.glbActions = {}; runner.glbClip = null; runner.glbMats = null;
runner.glbTS = 1; runner.glbTSTarget = 1; // smoothed animation speed (no sudden jumps)
const CLIP_FADE = { Running: 0.22, Idle: 0.25, Jumping: 0.10, Sliding: 0.12 };
function setGLBClip(name, timeScale) {
  const next = runner.glbActions[name];
  if (!next) return;
  runner.glbTSTarget = timeScale || 1;
  if (runner.glbClip === name) return;
  const prev = runner.glbActions[runner.glbClip];
  const fade = CLIP_FADE[name] || 0.18;
  // Looping clips (Running/Idle) keep their phase — resetting them on every
  // landing/state flicker was a visible jerk. One-shots restart cleanly.
  if (name === 'Jumping' || name === 'Sliding') next.reset();
  next.enabled = true; next.setEffectiveWeight(1); next.fadeIn(fade); next.play();
  if (prev && prev !== next) prev.fadeOut(fade);
  runner.glbClip = name;
}
function shrinkTex(tex) { // FPS: phone par GLB texture 512 tak (GPU bandwidth kam)
  if (!PHONE || !tex || !tex.image) return;
  const img = tex.image, w = img.width || 0, h = img.height || 0;
  if (Math.max(w, h) <= 512) return;
  try {
    const k = 512 / Math.max(w, h), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    tex.image = c; tex.needsUpdate = true;
  } catch (e) { /* texture waisi hi rahegi */ }
}
async function loadSheruGLB() {
  try {
    const [{ GLTFLoader }, modelMod] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('./sheru-model.js?v=fps1'),
    ]);
    const b64 = modelMod.SHERU_GLB_BASE64;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const gltf = await new Promise((resolve, reject) => {
      new GLTFLoader().parse(bytes.buffer, '', resolve, reject);
    });
    const model = gltf.scene;
    model.scale.setScalar(2.25 / 1.843);
    model.position.y = 0; // feet already at y=0 in the GLB
    const mats = [];
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => {
          if (m && !mats.includes(m)) mats.push(m);
          if (m && m.map) { shrinkTex(m.map); m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = Math.min(PHONE ? 1 : 4, renderer.capabilities.getMaxAnisotropy()); m.map.needsUpdate = true; }
          if (m && m.emissiveMap) { shrinkTex(m.emissiveMap); m.emissiveMap.colorSpace = THREE.SRGBColorSpace; }
          if (m && m.isMeshStandardMaterial) { m.roughness = Math.min(Math.max(m.roughness, 0.34), 0.72); m.envMapIntensity = 0.85; } // fur/suit sheen, model waisa hi
        });
      }
    });
    runner.glbMats = mats;
    runner.glbMixer = new THREE.AnimationMixer(model);
    (gltf.animations || []).forEach((clip) => {
      const action = runner.glbMixer.clipAction(clip);
      if (clip.name === 'Jumping') { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
      runner.glbActions[clip.name] = action;
    });
    // Hide procedural fallback hero, show exact GLB model.
    [...runner.group.children].forEach((c) => { c.visible = false; });
    runner.group.add(model);
    runner.glbModel = model;
    runner.bones = {};
    model.traverse((o) => { if (o.name) runner.bones[o.name] = o; });
    applySheruClothes(save.sheruEquipped);
    if (backpack) { backpack.position.set(0, 1.32, -0.38); runner.group.add(backpack); backpack.visible = false; }
    runner.glbReady = true;
    applyOutfit();
    setGLBClip('Idle', 1);
    runner.glbMixer.update(0.01);
  } catch (e) {
    console.warn('Sheru GLB load failed, procedural hero fallback:', e);
    runner.glbReady = false;
    if (!runner._glbRetry) { runner._glbRetry = true; setTimeout(() => { if (!runner.glbReady) loadSheruGLB(); }, 2500); } // QA: ek retry
  }
}
/* ---- Exact uploaded GLB chaser (Crocodile_Rigged.glb, embedded base64) ---- */
// Replaces the police officer visual inside officer.group, reusing all of
// his positioning logic (menu beside Sheru, chase behind, catch rush).
// Model faces +Z (glasses +Z, tail -Z), feet at y=0, height 1.892 ->
// scale to ~2.1, slightly smaller than Sheru (2.25). Menu rotation.y =
// PI-0.22 turns him to face the camera; chase rotation.y -> 0 runs +Z.
// Procedural officer stays as fallback if the GLB fails to load.
officer.glbReady = false; officer.glbMixer = null; officer.glbActions = {}; officer.glbClip = null;
officer.glbTS = 1; officer.glbTSTarget = 1;
function setCrocClip(name, timeScale) {
  const next = officer.glbActions[name];
  if (!next) return;
  officer.glbTSTarget = timeScale || 1;
  if (officer.glbClip === name) return;
  const prev = officer.glbActions[officer.glbClip];
  const fade = CLIP_FADE[name] || 0.18;
  if (name === 'Jumping' || name === 'Sliding') next.reset();
  next.enabled = true; next.setEffectiveWeight(1); next.fadeIn(fade); next.play();
  if (prev && prev !== next) prev.fadeOut(fade);
  officer.glbClip = name;
}
async function loadCrocGLB() {
  try {
    const [{ GLTFLoader }, modelMod] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('./crocodile-model.js?v=fps1'),
    ]);
    const b64 = modelMod.CROCODILE_GLB_BASE64;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const gltf = await new Promise((resolve, reject) => {
      new GLTFLoader().parse(bytes.buffer, '', resolve, reject);
    });
    const model = gltf.scene;
    model.scale.setScalar(2.1 / 1.892);
    model.position.y = 0; // feet already at y=0 in the GLB
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => {
          if (m && m.map) { shrinkTex(m.map); m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = Math.min(PHONE ? 1 : 4, renderer.capabilities.getMaxAnisotropy()); m.map.needsUpdate = true; }
          if (m && m.emissiveMap) { shrinkTex(m.emissiveMap); m.emissiveMap.colorSpace = THREE.SRGBColorSpace; }
          if (m && m.isMeshStandardMaterial) { m.roughness = Math.min(Math.max(m.roughness, 0.34), 0.72); m.envMapIntensity = 0.85; } // fur/suit sheen, model waisa hi
        });
      }
    });
    officer.glbMixer = new THREE.AnimationMixer(model);
    (gltf.animations || []).forEach((clip) => {
      const action = officer.glbMixer.clipAction(clip);
      if (clip.name === 'Jumping' || clip.name === 'Sliding') { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
      officer.glbActions[clip.name] = action;
    });
    // Hide procedural fallback officer, show exact GLB crocodile.
    [...officer.group.children].forEach((c) => { c.visible = false; });
    officer.group.add(model);
    officer.glbModel = model;
    officer.glbReady = true;
    setCrocClip('Idle', 1);
    officer.glbMixer.update(0.01);
  } catch (e) {
    console.warn('Crocodile GLB load failed, procedural officer fallback:', e);
    officer.glbReady = false;
    if (!officer._glbRetry) { officer._glbRetry = true; setTimeout(() => { if (!officer.glbReady) loadCrocGLB(); }, 2500); }
  }
}
function animateCroc(dt) {
  if (!officer.glbReady || !officer.glbMixer) return;
  if (G.state === 'menu' || G.state === 'gameover') setCrocClip('Idle', 1);
  else if (G.state === 'caught') setCrocClip(G.catchT < 0.85 ? 'Running' : 'Idle', 1.25);
  else if (G.state === 'playing' && G.chase > 0) setCrocClip('Running', clamp(G.speed / 12.5, 1.2, 3.4));
  if (!officer.group.visible) return; // hidden croc: no matrix/mixer cost
  officer.glbTS = damp(officer.glbTS, officer.glbTSTarget, 7, dt);
  const ca = officer.glbActions[officer.glbClip]; if (ca) ca.timeScale = officer.glbTS;
  // FPS: 199-node croc peeche ho to mixer har dusre frame (dt jod kar, animation wahi)
  officer._mixAcc = (officer._mixAcc || 0) + dt;
  const behind = G.state === 'playing' && officer.group.position.z < G.z - 1.5;
  if (behind && autoPhone() && (officer._mixSkip = !officer._mixSkip)) return;
  officer.glbMixer.update(officer._mixAcc); officer._mixAcc = 0;
}

/* ---------------- Sheru Bhai Fashion Store ----------------
   Clothing meshes attach directly to Sheru's GLB skeleton bones
   (Chest / UpperArm / LowerArm / UpperLeg / LowerLeg / Foot / Head /
   Neck / Hips), so every item follows Idle/Running/Jumping/Sliding.
   Limb bones: local +Y runs along the limb. Torso bones: identity. */
const SHOP_CATS = [
  ['shirts', '👕 Shirts'], ['pants', '👖 Pants'], ['shorts', '🩳 Shorts'],
  ['shoes', '👟 Shoes'], ['glasses', '🕶️ Glasses'], ['accessories', '🎒 Accessories'],
  ['special', '⭐ Special'], ['suits', '🤵 Suit Colors'],
];
// slot: top|bottom|shoes|glasses|hat|watch|chain|backpack|scarf|cape|mask
const SHOP_ITEMS = [
  // shirts (style: tee|full|half|hoodie|jersey|designer)
  { id: 'top_none', cat: 'shirts', slot: 'top', name: 'Original White Suit', icon: '🤍', price: 0, style: 'none' },
  { id: 'tee_red', cat: 'shirts', slot: 'top', name: 'Red T-Shirt', icon: '👕', price: 150, style: 'tee', color: 0xdc2626 },
  { id: 'tee_blue', cat: 'shirts', slot: 'top', name: 'Blue T-Shirt', icon: '👕', price: 150, style: 'tee', color: 0x2563eb },
  { id: 'tee_stripe', cat: 'shirts', slot: 'top', name: 'Striped Tee', icon: '🦓', price: 300, style: 'tee', color: 0xf8fafc, color2: 0x111827, pattern: 'stripes' },
  { id: 'shirt_full_white', cat: 'shirts', slot: 'top', name: 'White Full Shirt', icon: '👔', price: 400, style: 'full', color: 0xf8fafc },
  { id: 'shirt_full_check', cat: 'shirts', slot: 'top', name: 'Check Full Shirt', icon: '🏁', price: 550, style: 'full', color: 0xef4444, color2: 0x1e3a8a, pattern: 'checks' },
  { id: 'shirt_half_green', cat: 'shirts', slot: 'top', name: 'Green Half Shirt', icon: '🌿', price: 350, style: 'half', color: 0x16a34a },
  { id: 'shirt_half_floral', cat: 'shirts', slot: 'top', name: 'Floral Half Shirt', icon: '🌺', price: 600, style: 'half', color: 0xf59e0b, color2: 0xdb2777, pattern: 'dots' },
  { id: 'hoodie_purple', cat: 'shirts', slot: 'top', name: 'Purple Hoodie', icon: '🧥', price: 700, style: 'hoodie', color: 0x7c3aed },
  { id: 'hoodie_black', cat: 'shirts', slot: 'top', name: 'Black Hoodie', icon: '🖤', price: 700, style: 'hoodie', color: 0x1f2937 },
  { id: 'jacket_denim', cat: 'shirts', slot: 'top', name: 'Denim Jacket', icon: '🧥', price: 800, style: 'full', color: 0x3b6ea5, pattern: 'denim' },
  { id: 'jersey_india', cat: 'shirts', slot: 'top', name: 'Cricket Jersey', icon: '🏏', price: 650, style: 'jersey', color: 0x1d4ed8, color2: 0xf97316, pattern: 'jersey' },
  { id: 'jersey_football', cat: 'shirts', slot: 'top', name: 'Football Jersey', icon: '⚽', price: 650, style: 'jersey', color: 0xdc2626, color2: 0xffffff, pattern: 'jersey' },
  { id: 'designer_gold', cat: 'shirts', slot: 'top', name: 'Designer Gold Shirt', icon: '✨', price: 1200, style: 'designer', color: 0xf59e0b, color2: 0x78350f, pattern: 'dots' },
  { id: 'designer_neon', cat: 'shirts', slot: 'top', name: 'Neon Designer Shirt', icon: '🌈', price: 1100, style: 'designer', color: 0x06b6d4, color2: 0xec4899, pattern: 'stripes' },
  // pants
  { id: 'bot_none', cat: 'pants', slot: 'bottom', name: 'Original Suit Pants', icon: '🤍', price: 0, style: 'none' },
  { id: 'jeans_blue', cat: 'pants', slot: 'bottom', name: 'Blue Jeans', icon: '👖', price: 300, style: 'pants', color: 0x2b5ea7, pattern: 'denim' },
  { id: 'jeans_black', cat: 'pants', slot: 'bottom', name: 'Black Jeans', icon: '🖤', price: 300, style: 'pants', color: 0x1f2937, pattern: 'denim' },
  { id: 'cargo_khaki', cat: 'pants', slot: 'bottom', name: 'Cargo Pants', icon: '🪖', price: 500, style: 'cargo', color: 0x8a7a4a },
  { id: 'cargo_camo', cat: 'pants', slot: 'bottom', name: 'Camo Cargo', icon: '🌲', price: 650, style: 'cargo', color: 0x4d7c0f, color2: 0x365314, pattern: 'camo' },
  { id: 'sports_track', cat: 'pants', slot: 'bottom', name: 'Sports Trousers', icon: '🏃', price: 450, style: 'pants', color: 0x111827, color2: 0x22d3ee, pattern: 'sideStripe' },
  { id: 'pants_red', cat: 'pants', slot: 'bottom', name: 'Red Pants', icon: '❤️', price: 350, style: 'pants', color: 0xb91c1c },
  { id: 'pants_white', cat: 'pants', slot: 'bottom', name: 'White Pants', icon: '🤍', price: 350, style: 'pants', color: 0xf1f5f9 },
  // shorts
  { id: 'shorts_blue', cat: 'shorts', slot: 'bottom', name: 'Blue Shorts', icon: '🩳', price: 200, style: 'shorts', color: 0x2563eb, pattern: 'denim' },
  { id: 'shorts_black', cat: 'shorts', slot: 'bottom', name: 'Black Shorts', icon: '🩳', price: 200, style: 'shorts', color: 0x111827 },
  { id: 'shorts_beach', cat: 'shorts', slot: 'bottom', name: 'Beach Shorts', icon: '🏖️', price: 350, style: 'shorts', color: 0xf97316, color2: 0x0ea5e9, pattern: 'dots' },
  { id: 'shorts_cargo', cat: 'shorts', slot: 'bottom', name: 'Cargo Shorts', icon: '🩳', price: 400, style: 'shortsCargo', color: 0x78716c },
  // shoes
  { id: 'shoes_none', cat: 'shoes', slot: 'shoes', name: 'Original White Shoes', icon: '🤍', price: 0, style: 'none' },
  { id: 'sneakers_red', cat: 'shoes', slot: 'shoes', name: 'Red Sneakers', icon: '👟', price: 300, style: 'sneakers', color: 0xdc2626, color2: 0xffffff },
  { id: 'sneakers_blue', cat: 'shoes', slot: 'shoes', name: 'Blue Sneakers', icon: '👟', price: 300, style: 'sneakers', color: 0x2563eb, color2: 0xffffff },
  { id: 'sports_neon', cat: 'shoes', slot: 'shoes', name: 'Neon Sports Shoes', icon: '⚡', price: 600, style: 'sneakers', color: 0xa3e635, color2: 0x111827 },
  { id: 'boots_brown', cat: 'shoes', slot: 'shoes', name: 'Brown Boots', icon: '🥾', price: 700, style: 'boots', color: 0x7c4a21, color2: 0x3f2a14 },
  { id: 'boots_black', cat: 'shoes', slot: 'shoes', name: 'Black Boots', icon: '🥾', price: 700, style: 'boots', color: 0x1f2937, color2: 0x000000 },
  { id: 'shoes_gold', cat: 'shoes', slot: 'shoes', name: 'Premium Gold Shoes', icon: '👑', price: 1500, style: 'sneakers', color: 0xf59e0b, color2: 0xfff7ed },
  // glasses (overlay frames over original sunglasses)
  { id: 'glasses_none', cat: 'glasses', slot: 'glasses', name: 'Original Sunglasses', icon: '🕶️', price: 0, style: 'none' },
  { id: 'glasses_black', cat: 'glasses', slot: 'glasses', name: 'Black Sunglasses', icon: '🕶️', price: 250, style: 'glasses', color: 0x111827, color2: 0x0f172a },
  { id: 'glasses_red', cat: 'glasses', slot: 'glasses', name: 'Red Glasses', icon: '❤️', price: 400, style: 'glasses', color: 0xdc2626, color2: 0x7f1d1d },
  { id: 'glasses_blue', cat: 'glasses', slot: 'glasses', name: 'Blue Glasses', icon: '💙', price: 400, style: 'glasses', color: 0x2563eb, color2: 0x172554 },
  { id: 'glasses_gold', cat: 'glasses', slot: 'glasses', name: 'Gold Glasses', icon: '👑', price: 1200, style: 'glasses', color: 0xd9a62e, color2: 0x451a03 },
  // accessories
  { id: 'cap_red', cat: 'accessories', slot: 'hat', name: 'Red Cap', icon: '🧢', price: 250, style: 'cap', color: 0xdc2626 },
  { id: 'cap_blue', cat: 'accessories', slot: 'hat', name: 'Blue Cap', icon: '🧢', price: 250, style: 'cap', color: 0x2563eb },
  { id: 'hat_cowboy', cat: 'accessories', slot: 'hat', name: 'Cowboy Hat', icon: '🤠', price: 600, style: 'cowboy', color: 0x92400e },
  { id: 'hat_crown', cat: 'accessories', slot: 'hat', name: 'Royal Crown', icon: '👑', price: 2000, style: 'crown', color: 0xf59e0b },
  { id: 'watch_sport', cat: 'accessories', slot: 'watch', name: 'Sports Watch', icon: '⌚', price: 500, style: 'watch', color: 0x111827, color2: 0x22d3ee },
  { id: 'watch_gold', cat: 'accessories', slot: 'watch', name: 'Gold Watch', icon: '⌚', price: 1300, style: 'watch', color: 0xd9a62e, color2: 0x111827 },
  { id: 'chain_gold', cat: 'accessories', slot: 'chain', name: 'Big Gold Chain', icon: '⛓️', price: 900, style: 'chain', color: 0xd9a62e },
  { id: 'chain_silver', cat: 'accessories', slot: 'chain', name: 'Silver Chain', icon: '⛓️', price: 600, style: 'chain', color: 0xcbd5e1 },
  { id: 'backpack_red', cat: 'accessories', slot: 'backpack', name: 'Red Backpack', icon: '🎒', price: 550, style: 'backpack', color: 0xdc2626, color2: 0x7f1d1d },
  { id: 'backpack_blue', cat: 'accessories', slot: 'backpack', name: 'Blue Backpack', icon: '🎒', price: 550, style: 'backpack', color: 0x2563eb, color2: 0x172554 },
  { id: 'scarf_red', cat: 'accessories', slot: 'scarf', name: 'Red Scarf', icon: '🧣', price: 350, style: 'scarf', color: 0xdc2626, color2: 0xfbbf24, pattern: 'checks' },
  { id: 'scarf_green', cat: 'accessories', slot: 'scarf', name: 'Green Scarf', icon: '🧣', price: 350, style: 'scarf', color: 0x16a34a },
  // special outfit components (cape / mask only via presets + own cards)
  { id: 'cape_red', cat: 'special', slot: 'cape', name: 'Hero Cape', icon: '🦸', price: 800, style: 'cape', color: 0xdc2626 },
  { id: 'mask_ninja', cat: 'special', slot: 'mask', name: 'Ninja Mask', icon: '🥷', price: 700, style: 'mask', color: 0x111827 },
];
const SPECIAL_OUTFITS = [
  { id: 'sp_police', name: 'Police Uniform', icon: '👮', price: 1800, preset: { top: 'shirt_full_white', bottom: 'jeans_black', shoes: 'boots_black', hat: 'cap_blue', glasses: 'glasses_black' } },
  { id: 'sp_hero', name: 'Superhero Costume', icon: '🦸', price: 2500, preset: { top: 'tee_blue', bottom: 'pants_red', shoes: 'boots_red2', cape: 'cape_red', glasses: 'glasses_none' } },
  { id: 'sp_racing', name: 'Racing Outfit', icon: '🏎️', price: 2200, preset: { top: 'designer_neon', bottom: 'sports_track', shoes: 'sports_neon', hat: 'cap_red', glasses: 'glasses_black' } },
  { id: 'sp_football', name: 'Football Outfit', icon: '⚽', price: 1600, preset: { top: 'jersey_football', bottom: 'shorts_black', shoes: 'sneakers_red' } },
  { id: 'sp_business', name: 'Business Suit', icon: '💼', price: 2000, preset: { top: 'shirt_full_white', bottom: 'jeans_black', shoes: 'boots_black', watch: 'watch_gold' } },
  { id: 'sp_street', name: 'Street Fashion', icon: '🔥', price: 1500, preset: { top: 'hoodie_purple', bottom: 'cargo_camo', shoes: 'sneakers_blue', hat: 'cap_red', backpack: 'backpack_red', chain: 'chain_silver' } },
  { id: 'sp_royal', name: 'Royal Golden Outfit', icon: '👑', price: 5000, preset: { top: 'designer_gold', bottom: 'pants_white', shoes: 'shoes_gold', hat: 'hat_crown', glasses: 'glasses_gold', chain: 'chain_gold', watch: 'watch_gold' } },
  { id: 'sp_ninja', name: 'Ninja Outfit', icon: '🥷', price: 2400, preset: { top: 'hoodie_black', bottom: 'jeans_black', shoes: 'boots_black', mask: 'mask_ninja' } },
  { id: 'sp_golden', name: 'Golden Lion Outfit', icon: '🌟', price: 0, lockAch: 'a_coin_master', preset: { top: 'designer_gold', bottom: 'pants_white', shoes: 'shoes_gold', glasses: 'glasses_gold', chain: 'chain_gold' } },
  { id: 'sp_ice', name: 'Ice Lion Outfit', icon: '🧊', price: 0, lockAch: 'a_explorer', preset: { top: 'shirt_full_white', bottom: 'jeans_blue', shoes: 'sneakers_blue', hat: 'cap_blue', glasses: 'glasses_blue' } },
  { id: 'sp_fire', name: 'Fire Lion Outfit', icon: '🔥', price: 0, lockAch: 'a_boss_slayer', preset: { top: 'tee_red', bottom: 'pants_red', shoes: 'sneakers_red', cape: 'cape_red' } },
  { id: 'sp_jungle', name: 'Jungle Explorer Outfit', icon: '🌴', price: 0, lockAch: 'a_world_traveler', preset: { top: 'shirt_half_green', bottom: 'cargo_camo', shoes: 'boots_brown', backpack: 'backpack_red' } },
  { id: 'sp_legendary', name: 'Legendary Crown Outfit', icon: '👑', price: 0, lockAch: 'a_legendary', preset: { top: 'designer_gold', bottom: 'pants_white', shoes: 'shoes_gold', hat: 'hat_crown', glasses: 'glasses_gold', chain: 'chain_gold', cape: 'cape_red' } },
];
// hero preset uses red boots alias
SHOP_ITEMS.push({ id: 'boots_red2', cat: 'shoes', slot: 'shoes', name: 'Hero Boots', icon: '🥾', price: 700, style: 'boots', color: 0xb91c1c, color2: 0x450a0a });
const shopItemById = (id) => SHOP_ITEMS.find((x) => x.id === id);
const shopState = { open: false, cat: 'shirts', preview: null, selected: null, rotY: Math.PI + 0.18, rotTarget: Math.PI + 0.18 };
const clothMatCache = new Map();
function clothTexture(item) {
  if (!item.pattern) return null;
  const key = 'tex' + item.id;
  if (clothMatCache.has(key)) return clothMatCache.get(key);
  const c1 = '#' + item.color.toString(16).padStart(6, '0');
  const c2 = '#' + (item.color2 || 0xffffff).toString(16).padStart(6, '0');
  const tex = makeTex(128, 128, (g, w, h) => {
    g.fillStyle = c1; g.fillRect(0, 0, w, h); g.fillStyle = c2;
    if (item.pattern === 'stripes') { for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 14); }
    else if (item.pattern === 'checks') { for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) if ((x + y) % 64 === 0) g.fillRect(x, y, 32, 32); }
    else if (item.pattern === 'dots') { for (let y = 12; y < h; y += 28) for (let x = 12; x < w; x += 28) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } }
    else if (item.pattern === 'camo') { for (let i = 0; i < 42; i++) { g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 8 + Math.random() * 16, 5 + Math.random() * 9, Math.random() * 3, 0, 7); g.fill(); } }
    else if (item.pattern === 'denim') { g.globalAlpha = 0.25; for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 2, h); g.globalAlpha = 1; }
    else if (item.pattern === 'jersey') { g.fillRect(0, 0, w, 26); g.fillRect(0, h - 22, w, 22); g.fillStyle = '#ffffff'; g.font = '900 64px Arial'; g.textAlign = 'center'; g.fillText('7', w / 2, h / 2 + 24); }
    else if (item.pattern === 'sideStripe') { g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h); }
  }, 2, 2);
  clothMatCache.set(key, tex);
  return tex;
}
function clothMat(item, colorOverride) {
  const color = colorOverride !== undefined ? colorOverride : item.color;
  const key = 'mat' + item.id + '_' + color + '_' + (colorOverride === undefined ? item.pattern || '' : '');
  if (!clothMatCache.has(key)) {
    const tex = colorOverride === undefined ? clothTexture(item) : null;
    clothMatCache.set(key, new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : color, map: tex || undefined,
      roughness: 0.72, metalness: (color === 0xd9a62e || color === 0xf59e0b) ? 0.75 : 0.02,
    }));
  }
  return clothMatCache.get(key);
}
let clothMeshes = [];
function clothAdd(parent, mesh) {
  mesh.castShadow = true; mesh.frustumCulled = false;
  parent.add(mesh); clothMeshes.push(mesh); return mesh;
}
function clothEllipsoid(parent, item, x, y, z, sx, sy, sz, colorOverride) {
  const m = new THREE.Mesh(cachedGeo('clothBall', () => new THREE.SphereGeometry(1, 18, 13)), clothMat(item, colorOverride));
  m.position.set(x, y, z); m.scale.set(sx, sy, sz);
  return clothAdd(parent, m);
}
function clothBox(parent, item, x, y, z, w, h, d, colorOverride) {
  const m = box(w, h, d, clothMat(item, colorOverride), x, y, z, true);
  return clothAdd(parent, m);
}
// Vertical elliptical tube (constant radius) for waist/hem bands, where
// ellipsoid shells taper and would let the original suit poke through.
function clothTube(parent, item, x, y, z, rx, h, rz, colorOverride) {
  const m = new THREE.Mesh(
    cachedGeo('clothTube', () => new THREE.CylinderGeometry(1, 1, 1, 20)),
    clothMat(item, colorOverride));
  m.position.set(x, y, z); m.scale.set(rx, h, rz);
  return clothAdd(parent, m);
}
// Cylinder along a limb bone (+Y = along limb), from y0, length len.
function clothLimb(parent, item, radius, y0, len, colorOverride) {
  const m = new THREE.Mesh(
    cachedGeo('clothCyl' + radius + '_' + len, () => new THREE.CylinderGeometry(radius * 0.92, radius, len, 14)),
    clothMat(item, colorOverride));
  m.position.y = y0 + len / 2;
  return clothAdd(parent, m);
}
function clearSheruClothes() {
  clothMeshes.forEach((m) => { if (m.parent) m.parent.remove(m); });
  clothMeshes = []; // geometries/materials are cached & reused
}
function applySheruClothes(equipped) {
  clearSheruClothes();
  if (!runner.glbReady || !runner.bones) return;
  const B = runner.bones;
  const get = (slot) => { const it = shopItemById((equipped || {})[slot]); return it && it.style !== 'none' ? it : null; };
  const sides = ['Left', 'Right'];
  // ---- top ----
  const top = get('top');
  if (top && B.Chest) {
    clothEllipsoid(B.Chest, top, 0, -0.03, 0.022, 0.285, 0.40, 0.230);
    // Belly/hem: taller + wider and raised so it fully overlaps the chest
    // shell above and the pants waistband below — no waistcoat band or
    // buttons showing between shirt torso and hem.
    clothEllipsoid(B.Chest, top, 0, -0.26, 0.020, 0.280, 0.260, 0.230);
    // Constant-radius hem tube fills the taper zone at the waist; its flat
    // bottom edge (world y≈0.83) sits over the pants waistband.
    clothTube(B.Chest, top, 0, -0.20, 0.020, 0.265, 0.26, 0.215);
    clothEllipsoid(B.Chest, top, 0, 0.25, 0.012, 0.272, 0.145, 0.202); // shoulders
    const sleeveLen = top.style === 'tee' || top.style === 'jersey' ? 0.15
      : top.style === 'half' ? 0.20 : 0.26;
    sides.forEach((sd) => {
      if (B[sd + 'UpperArm']) clothLimb(B[sd + 'UpperArm'], top, 0.102, -0.02, sleeveLen);
      if ((top.style === 'full' || top.style === 'hoodie' || top.style === 'designer') && B[sd + 'LowerArm'])
        clothLimb(B[sd + 'LowerArm'], top, 0.086, -0.01, 0.20);
    });
    if (top.style === 'hoodie') {
      clothEllipsoid(B.Chest, top, 0, 0.30, -0.15, 0.15, 0.13, 0.09);       // hood behind neck
      clothBox(B.Chest, top, 0, -0.16, 0.240, 0.24, 0.14, 0.05);             // kangaroo pocket
    }
    if (top.style === 'full' || top.style === 'designer') {
      for (let i = 0; i < 4; i++) clothEllipsoid(B.Chest, top, 0, 0.18 - i * 0.11, 0.258 - i * 0.006, 0.017, 0.017, 0.012, 0xf8fafc);
      clothBox(B.Chest, top, -0.14, 0.10, 0.232, 0.10, 0.11, 0.035);         // chest pocket
    }
  }
  // ---- bottom ----
  const bot = get('bottom');
  if (bot && B.Hips) {
    const shorts = bot.style === 'shorts' || bot.style === 'shortsCargo';
    // Pelvis shell taller/wider, plus a constant-radius waistband tube so
    // the original white trousers never show above the jeans, and a lower
    // pelvis shell covering the crotch between the leg cylinders.
    clothEllipsoid(B.Hips, bot, 0, -0.01, 0.015, 0.262, 0.225, 0.205);
    clothTube(B.Hips, bot, 0, 0.02, 0.015, 0.258, 0.28, 0.202);
    clothEllipsoid(B.Hips, bot, 0, shorts ? -0.10 : -0.14, 0.010,
      0.235, shorts ? 0.135 : 0.170, 0.178); // crotch cover
    sides.forEach((sd, i) => {
      const sgn = i === 0 ? 1 : -1;
      if (B[sd + 'UpperLeg']) clothLimb(B[sd + 'UpperLeg'], bot, shorts ? 0.142 : 0.132, -0.03, shorts ? 0.26 : 0.40);
      if (!shorts && B[sd + 'LowerLeg']) clothLimb(B[sd + 'LowerLeg'], bot, 0.108, -0.02, 0.38);
      if ((bot.style === 'cargo' || bot.style === 'shortsCargo') && B[sd + 'UpperLeg'])
        clothBox(B[sd + 'UpperLeg'], bot, sgn * 0.138, 0.17, 0.02, 0.05, 0.14, 0.13);
    });
    clothBox(B.Hips, bot, 0, 0.12, 0.205, 0.38, 0.05, 0.035, bot.color2 || 0x78350f); // belt on waistband
  }
  // ---- shoes ----
  const shoes = get('shoes');
  if (shoes) sides.forEach((sd) => {
    if (B[sd + 'Foot']) {
      clothEllipsoid(B[sd + 'Foot'], shoes, 0, 0.055, -0.012, 0.078, 0.165, 0.068);
      clothBox(B[sd + 'Foot'], shoes, 0, 0.055, 0.045, 0.145, 0.325, 0.04, shoes.color2 || 0xffffff); // sole
      clothBox(B[sd + 'Foot'], shoes, 0, -0.02, -0.055, 0.13, 0.085, 0.06, shoes.color2 || 0xffffff);   // heel tab / strap
    }
    if (shoes.style === 'boots' && B[sd + 'LowerLeg']) clothLimb(B[sd + 'LowerLeg'], shoes, 0.115, 0.16, 0.22);
  });
  // ---- glasses overlay ----
  const gl = get('glasses');
  if (gl && B.Head) {
    [-1, 1].forEach((sgn) => {
      const ring = new THREE.Mesh(cachedGeo('clothRing', () => new THREE.TorusGeometry(0.058, 0.013, 8, 20)), clothMat(gl));
      ring.position.set(sgn * 0.078, 0.205, 0.165); clothAdd(B.Head, ring);
      const lens = new THREE.Mesh(cachedGeo('clothLens', () => new THREE.CircleGeometry(0.052, 18)),
        new THREE.MeshStandardMaterial({ color: gl.color2 || 0x111827, transparent: true, opacity: 0.72, roughness: 0.15, metalness: 0.4, side: THREE.DoubleSide }));
      lens.position.set(sgn * 0.078, 0.205, 0.163); clothAdd(B.Head, lens);
      clothBox(B.Head, gl, sgn * 0.155, 0.225, 0.05, 0.018, 0.018, 0.24);
    });
    clothBox(B.Head, gl, 0, 0.225, 0.168, 0.05, 0.016, 0.016);
  }
  // ---- hat ----
  const hat = get('hat');
  if (hat && B.Head) {
    if (hat.style === 'cap') {
      clothEllipsoid(B.Head, hat, 0, 0.315, -0.02, 0.185, 0.115, 0.185);
      const brim = clothBox(B.Head, hat, 0, 0.265, 0.20, 0.24, 0.025, 0.16); brim.rotation.x = 0.12;
    } else if (hat.style === 'cowboy') {
      const brim = new THREE.Mesh(cachedGeo('clothBrim', () => new THREE.CylinderGeometry(0.27, 0.27, 0.022, 20)), clothMat(hat));
      brim.position.set(0, 0.30, -0.01); brim.scale.z = 0.85; clothAdd(B.Head, brim);
      clothEllipsoid(B.Head, hat, 0, 0.37, -0.01, 0.155, 0.11, 0.155);
    } else if (hat.style === 'crown') {
      const band = new THREE.Mesh(cachedGeo('clothCrown', () => new THREE.CylinderGeometry(0.165, 0.175, 0.11, 18, 1, true)), clothMat(hat));
      band.position.set(0, 0.36, -0.01); clothAdd(B.Head, band);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = new THREE.Mesh(cachedGeo('clothSpike', () => new THREE.ConeGeometry(0.035, 0.11, 8)), clothMat(hat));
        spike.position.set(Math.cos(a) * 0.16, 0.46, -0.01 + Math.sin(a) * 0.16); clothAdd(B.Head, spike);
      }
    }
  }
  // ---- watch / chain / backpack / scarf / cape / mask ----
  const watch = get('watch');
  if (watch && B.LeftLowerArm) {
    const band = new THREE.Mesh(cachedGeo('clothWatch', () => new THREE.TorusGeometry(0.092, 0.022, 8, 18)), clothMat(watch));
    band.rotation.x = Math.PI / 2; band.position.y = 0.185; clothAdd(B.LeftLowerArm, band);
    clothEllipsoid(B.LeftLowerArm, watch, 0, 0.185, -0.095, 0.04, 0.04, 0.02, watch.color2 || 0x111827);
  }
  const chain = get('chain');
  if (chain && B.Neck) {
    const ring = new THREE.Mesh(cachedGeo('clothChain', () => new THREE.TorusGeometry(0.125, 0.020, 8, 24)), clothMat(chain));
    ring.rotation.x = 1.25; ring.position.set(0, 0.01, 0.035); ring.scale.y = 1.25; clothAdd(B.Neck, ring);
    clothEllipsoid(B.Neck, chain, 0, -0.16, 0.205, 0.045, 0.055, 0.022);
  }
  const bp = get('backpack');
  if (bp && B.Chest) {
    clothEllipsoid(B.Chest, bp, 0, 0.06, -0.225, 0.175, 0.24, 0.095);
    clothBox(B.Chest, bp, 0, -0.06, -0.315, 0.20, 0.18, 0.045, bp.color2 || bp.color);
    [-1, 1].forEach((sgn) => clothBox(B.Chest, bp, sgn * 0.16, 0.16, 0.12, 0.06, 0.36, 0.24, bp.color2 || bp.color));
  }
  const scarf = get('scarf');
  if (scarf && B.Neck) {
    const ring = new THREE.Mesh(cachedGeo('clothScarf', () => new THREE.TorusGeometry(0.135, 0.048, 10, 22)), clothMat(scarf));
    ring.rotation.x = Math.PI / 2 - 0.18; ring.position.set(0, 0.015, 0.01); clothAdd(B.Neck, ring);
    if (B.Chest) clothBox(B.Chest, scarf, 0.06, 0.02, 0.252, 0.12, 0.36, 0.035);
  }
  const cape = get('cape');
  if (cape && B.Chest) {
    const c = clothBox(B.Chest, cape, 0, -0.18, -0.245, 0.46, 0.88, 0.03);
    c.rotation.x = 0.10;
    clothEllipsoid(B.Chest, cape, 0, 0.16, 0.262, 0.058, 0.058, 0.028, 0xfbbf24); // emblem
  }
  const mask = get('mask');
  if (mask && B.Head) {
    clothEllipsoid(B.Head, mask, 0, 0.085, 0.045, 0.175, 0.145, 0.175);
    clothBox(B.Head, mask, 0, 0.335, -0.01, 0.34, 0.07, 0.30); // head wrap
  }
}

function animateGLB(dt, t, sliding) {
  if (G.state === 'menu') {
    if (shopState.open) {
      // Shop preview: Sheru centred, closer to camera and scaled up;
      // shop camera (updateCamera) frames head-to-shoes above the sheet.
      let d = (shopState.rotTarget - shopState.rotY) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      shopState.rotY += d * Math.min(1, dt * 7);
      runner.group.position.set(0, 0, G.z - 0.2);
      runner.group.scale.setScalar(1.12);
      runner.group.rotation.set(0, shopState.rotY, 0);
      runner.blob.position.set(0, 0.03, G.z - 0.2);
      runner.blob.scale.set(1.12, 1.29, 1);
    } else {
      runner.group.position.set(-0.85, 0, G.z + 0.6);
      runner.group.scale.setScalar(1);
      runner.group.rotation.set(0, Math.PI + 0.18, 0);
      runner.blob.position.set(-0.85, 0.03, G.z + 0.6);
    }
    setGLBClip('Idle', 1);
    officer.group.visible = !shopState.open; officer.blob.visible = !shopState.open;
    officer.group.position.set(0.95, 0, G.z + 0.35);
    officer.group.rotation.set(0, Math.PI - 0.22, 0);
    officer.blob.position.set(0.95, 0.03, G.z + 0.35);
    if (!officer.glbReady) poseIdle(officer.parts, t, true);
  } else if (G.state === 'caught' || G.state === 'gameover') {
    // Collision fall: lose balance, pitch forward + roll sideways onto
    // the ground, impact bounce, then lie still (Idle slowed = breathing).
    const ft = G.state === 'caught' ? G.catchT : 2.1;
    const fp = clamp(ft / 0.78, 0, 1);                    // fall progress
    const fe = fp * fp * (3 - 2 * fp);                   // smoothstep
    const grav = fe * fe;                                 // gravity accelerates
    const bounce = fp >= 1 ? Math.exp(-(ft - 0.78) * 7) * Math.sin((ft - 0.78) * 16) * 0.05 : 0;
    runner.group.rotation.x = 1.32 * grav + bounce;      // face-forward fall
    runner.group.rotation.z = G.fallSide * 0.58 * grav;  // sideways roll
    runner.group.rotation.y = lerp(runner.group.rotation.y, G.fallSide * 0.22, clamp(dt * 5, 0, 1));
    // Pivot is at the feet: lift by body radius so the torso rests ON
    // the ground (not sunk), pull back slightly so head clears obstacle.
    runner.group.position.set(G.x + G.fallSide * 0.18 * fe,
      G.y * (1 - fe) + 0.30 * fe + Math.abs(bounce) * 0.6, G.z - 0.30 * fe);
    runner.blob.position.set(G.x + G.fallSide * 0.18 * fe, 0.03, G.z + 0.55 * fe);
    runner.blob.scale.set(1.15, 2.3 * fe + 1.15 * (1 - fe), 1);
    setGLBClip('Idle', 0.35);
  } else {
    if (G.turnT > 0) G.turnT -= dt;
    runner.group.rotation.y = G.lean * 0.7 + (G.turnT > 0 ? Math.PI * (G.turnT / 0.38) : 0);
    runner.group.rotation.z = G.lean;
    runner.group.rotation.x = G.jet > 0 ? 0.28 : clamp((G.speed - 20) * 0.006, 0, 0.18); // sprint forward lean
    if (G.recoverT > 0) {
      // Revive recovery: rise smoothly from the lying fall pose.
      G.recoverT = Math.max(0, G.recoverT - dt);
      const rp = G.recoverT / 0.75, re = rp * rp * (3 - 2 * rp);
      runner.group.rotation.x += 1.32 * re;
      runner.group.rotation.z += G.fallSide * 0.58 * re;
      runner.group.position.y += 0.30 * re;
    } else if (G.stumbleT > 0) {
      // Shield save: brief stumble lean + wobble, then recover.
      G.stumbleT = Math.max(0, G.stumbleT - dt);
      const sp = Math.sin(clamp(1 - G.stumbleT / 0.55, 0, 1) * Math.PI);
      runner.group.rotation.x += 0.38 * sp;
      runner.group.rotation.z += G.fallSide * 0.22 * sp * Math.sin(t * 22);
    }
    G.airT = G.grounded ? 0 : (G.airT || 0) + dt;
    if (G.jet > 0) setGLBClip('Jumping', 0.7);
    else if (sliding) { setGLBClip('Sliding', 1.35); if (Math.random() < 0.5) burst(G.x, G.y + 0.12, G.z - 0.4, 2, 0xffcc88, 1.4, 1.2); }
    // Hysteresis: tiny ground-height flickers (ramps/train roofs) must not
    // flip Running->Jumping->Running and reset the stride every few frames.
    else if (!G.grounded && (G.vy > 1 || G.airT > 0.09 || G.y - (G._ground || 0) > 0.18)) setGLBClip('Jumping', 1.15);
    else if (G.recoverT > 0.22) setGLBClip('Idle', 0.8);
    else { G.runPhase += dt * (6.5 + G.speed * 0.55); setGLBClip('Running', clamp(G.speed / 13, 1.2, 3.4) * (G.stumbleT > 0 ? 0.55 : 1)); }
    runner.group.visible = !(G.invuln > 0 && Math.floor(t * 14) % 2 === 0);
  }
  runner.glbTS = damp(runner.glbTS, runner.glbTSTarget, 7, dt);
  const ra = runner.glbActions[runner.glbClip]; if (ra) ra.timeScale = runner.glbTS;
  if (runner.glbMixer) runner.glbMixer.update(dt);
  if ((G.state === 'caught' || G.state === 'gameover') && runner.bones) {
    // Limb flail overlay on top of the slowed Idle clip: arms/legs windmill
    // while falling, settle as he lies; head turns toward the crocodile.
    const ft = G.state === 'caught' ? G.catchT : 2.1;
    const env = Math.sin(clamp(ft / 1.0, 0, 1) * Math.PI) * 0.9 + 0.08;
    const B = runner.bones, w = Math.sin(ft * 17), w2 = Math.sin(ft * 17 + Math.PI);
    if (B.LeftUpperArm) B.LeftUpperArm.rotation.z += env * (0.9 + w * 0.55);
    if (B.RightUpperArm) B.RightUpperArm.rotation.z -= env * (0.9 + w2 * 0.55);
    if (B.LeftLowerArm) B.LeftLowerArm.rotation.x += env * w * 0.7;
    if (B.RightLowerArm) B.RightLowerArm.rotation.x += env * w2 * 0.7;
    if (B.LeftUpperLeg) B.LeftUpperLeg.rotation.x += env * w2 * 0.65;
    if (B.RightUpperLeg) B.RightUpperLeg.rotation.x += env * w * 0.65;
    if (B.LeftLowerLeg) B.LeftLowerLeg.rotation.x += env * Math.abs(w) * 0.8;
    if (B.RightLowerLeg) B.RightLowerLeg.rotation.x += env * Math.abs(w2) * 0.8;
    if (B.Head) { B.Head.rotation.y += G.fallSide * 0.45 * clamp(ft, 0, 1); B.Head.rotation.x += 0.18 * clamp(ft, 0, 1); }
    if (B.Spine) B.Spine.rotation.z += G.fallSide * 0.14 * clamp(ft / 0.78, 0, 1);
  }
}
function buildOfficer() {
  // Generic original police officer: khaki shirt, navy trousers, cap, moustache, belt. No insignia.
  const g = officer.group;
  const skin = stdMat({ color: 0xa86a3f, roughness: 0.65 });
  const khaki = stdMat({ color: 0xb8a06a, roughness: 0.75 });
  const navy = stdMat({ color: 0x1e2a4a, roughness: 0.8 });
  const dark = stdMat({ color: 0x1c1410, roughness: 0.85 });
  const hips = new THREE.Group(); hips.position.y = 1.02; g.add(hips); officer.parts.hips = hips;
  const torso = new THREE.Group(); torso.position.y = 0.06; hips.add(torso); officer.parts.torso = torso;
  const chest = cyl(0.27, 0.33, 0.66, khaki, 0, 0.36, 0, 12); chest.scale.z = 0.75; torso.add(chest);
  torso.add(cyl(0.34, 0.34, 0.11, dark, 0, 0.02, 0, 12));                       // belt
  torso.add(box(0.13, 0.09, 0.03, MAT.barrier, 0, 0.02, 0.26, false));           // buckle
  torso.add(box(0.07, 0.5, 0.02, navy, 0, 0.38, 0.24, false));                   // placket
  [-1, 1].forEach((s) => torso.add(box(0.16, 0.05, 0.24, khaki, s * 0.30, 0.66, 0))); // epaulettes
  const badge = cyl(0.055, 0.055, 0.02, MAT.barrier, -0.15, 0.52, 0.24, 10); badge.rotation.x = Math.PI / 2; torso.add(badge);
  const headG = new THREE.Group(); headG.position.y = 0.82; torso.add(headG); officer.parts.head = headG;
  const head = new THREE.Mesh(cachedGeo('ohead', () => new THREE.SphereGeometry(0.235, 16, 12)), skin);
  head.position.y = 0.14; headG.add(head);
  const capTop = cyl(0.20, 0.25, 0.17, navy, 0, 0.36, 0, 14); headG.add(capTop);
  headG.add(box(0.34, 0.04, 0.30, navy, 0, 0.28, 0.28));                          // cap brim
  headG.add(cyl(0.255, 0.255, 0.06, MAT.redLamp, 0, 0.29, 0, 14));                // cap band
  const eyeB = stdMat({ color: 0x14100c, roughness: 0.3 });
  [-1, 1].forEach((s) => {
    const eb = new THREE.Mesh(cachedGeo('oeye', () => new THREE.SphereGeometry(0.028, 8, 6)), eyeB);
    eb.position.set(s * 0.085, 0.17, 0.215); headG.add(eb);
    const brow = box(0.10, 0.028, 0.02, dark, s * 0.085, 0.235, 0.22, false); brow.rotation.z = s * 0.25; headG.add(brow);
  });
  const mo = new THREE.Mesh(cachedGeo('mo', () => new THREE.TorusGeometry(0.085, 0.032, 6, 12, Math.PI)), dark);
  mo.position.set(0, 0.055, 0.205); mo.rotation.z = Math.PI; mo.scale.y = 0.75; headG.add(mo); // moustache
  const mkArm = (side) => {
    const a = limb(khaki, skin, skin, 0.36, 0.34, 0.09);
    a.joint.position.set(side * 0.33, 0.62, 0); torso.add(a.joint);
    const hand = new THREE.Mesh(cachedGeo('hand', () => new THREE.SphereGeometry(0.085, 10, 8)), skin);
    hand.position.y = -0.38; a.mid.add(hand);
    return { sh: a.joint, el: a.mid };
  };
  const mkLeg = (side) => {
    const l = limb(navy, navy, navy, 0.48, 0.46, 0.115);
    l.joint.position.set(side * 0.16, -0.04, 0); hips.add(l.joint);
    l.mid.add(box(0.17, 0.09, 0.36, dark, 0, -0.50, 0.07));
    return { hip: l.joint, knee: l.mid };
  };
  officer.parts.armL = mkArm(-1); officer.parts.armR = mkArm(1);
  officer.parts.legL = mkLeg(-1); officer.parts.legR = mkLeg(1);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const blob = new THREE.Mesh(cachedGeo('blob', () => new THREE.PlaneGeometry(1.15, 1.15)),
    new THREE.MeshBasicMaterial({ map: TEX.blob, transparent: true, opacity: 0.46, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02;
  officer.blob = blob; scene.add(blob);
  bake(g);
  scene.add(g);
}
function poseIdle(parts, t, isOfficer) {
  const br = Math.sin(t * 2.2) * 0.03;
  parts.hips.position.y = (isOfficer ? 1.02 : 1.00) + br;
  parts.torso.rotation.x = 0.03;
  if (isOfficer) {
    // impatient: foot tapping, one hand on hip, other pointing/wagging
    parts.legR.hip.rotation.x = -0.12 + Math.max(0, Math.sin(t * 7)) * 0.22;
    parts.legR.knee.rotation.x = Math.max(0, Math.sin(t * 7 + 0.6)) * 0.5;
    parts.legL.hip.rotation.x = 0.06; parts.legL.knee.rotation.x = 0.05;
    parts.armL.sh.rotation.z = 0.85; parts.armL.sh.rotation.x = 0.15; parts.armL.el.rotation.x = -1.9;
    parts.armR.sh.rotation.z = -0.25; parts.armR.sh.rotation.x = -1.15 + Math.sin(t * 3.4) * 0.14; parts.armR.el.rotation.x = -0.25;
    parts.head.rotation.y = Math.sin(t * 0.9) * 0.16;
  } else {
    poseLionIdle(parts, t);
  }
}
function poseLionExtras(parts, t, energy) {
  // Fluffy mane bounce, gold-chain bounce, tail sway, ear bounce (hero only).
  if (parts.mane) {
    parts.mane.rotation.z = Math.sin(t * 6.1) * 0.035 * energy;
    parts.mane.rotation.x = Math.sin(t * 4.7 + 0.7) * 0.05 * energy - 0.02 * energy;
    parts.mane.position.y = 0.14 + Math.abs(Math.sin(t * 6.1)) * 0.018 * energy;
  }
  if (parts.chains) {
    parts.chains.position.y = 0.66 + Math.abs(Math.sin(t * 6.1 + 0.5)) * 0.020 * energy;
    parts.chains.rotation.x = Math.sin(t * 6.1 + 0.9) * 0.10 * energy;
    parts.chains.rotation.z = Math.sin(t * 3.05) * 0.05 * energy;
  }
  if (parts.tail) {
    parts.tail.rotation.y = Math.sin(t * 3.9) * 0.38 * energy;
    parts.tail.rotation.x = -0.35 * energy + Math.sin(t * 5.3) * 0.10 * energy;
    parts.tailMid.rotation.y = Math.sin(t * 3.9 - 0.8) * 0.45 * energy;
    parts.tailEnd.rotation.y = Math.sin(t * 3.9 - 1.6) * 0.50 * energy;
  }
  if (parts.ears) parts.ears.forEach((e, i) => {
    e.rotation.z = (i ? -1 : 1) * (0.05 + Math.max(0, Math.sin(t * 6.1 + i)) * 0.08 * energy);
    e.rotation.x = -0.12 * energy;
  });
}
// Upright human-like run: opposite arm/leg swing, knee + elbow bend, hip and
// torso counter-twist, forward lean, head bob. Feet strike near ground each stride.
function poseLionRun(p, phase, amp) {
  const s = Math.sin(phase), c = Math.cos(phase);
  p.legL.hip.rotation.x = s * 0.95 * amp; p.legR.hip.rotation.x = -s * 0.95 * amp;
  p.legL.knee.rotation.x = (0.16 + Math.max(0, -s) * 1.25 + Math.max(0, c) * 0.30) * amp;
  p.legR.knee.rotation.x = (0.16 + Math.max(0, s) * 1.25 + Math.max(0, -c) * 0.30) * amp;
  p.legL.hip.rotation.z = 0.03; p.legR.hip.rotation.z = -0.03;
  p.armL.sh.rotation.x = -s * 0.92 * amp; p.armR.sh.rotation.x = s * 0.92 * amp;
  p.armL.sh.rotation.z = 0.16 + Math.max(0, s) * 0.07;
  p.armR.sh.rotation.z = -0.16 - Math.max(0, -s) * 0.07;
  p.armL.el.rotation.x = -1.05 - Math.max(0, -s) * 0.42;
  p.armR.el.rotation.x = -1.05 - Math.max(0, s) * 0.42;
  p.hips.position.y = 1.00 + Math.abs(c) * 0.095 * amp;
  p.hips.position.x = 0;
  p.hips.rotation.set(0.05, s * 0.11 * amp, c * 0.045 * amp);
  p.torso.rotation.set(0.16, -s * 0.15 * amp, 0);
  p.torso.scale.set(1, 1, 1);
  p.head.rotation.x = Math.sin(phase * 2) * 0.045 - 0.06;
  p.head.rotation.z = c * 0.04 * amp;
}
function poseLionIdle(p, t) {
  // Reference standing pose: upright, arms relaxed at sides, proud head.
  const br = Math.sin(t * 2.0);
  p.hips.position.y = 1.00 + br * 0.008;
  p.hips.position.x = Math.sin(t * 0.7) * 0.018;                     // gentle weight shift
  p.hips.rotation.set(0, Math.sin(t * 0.7) * 0.04, Math.sin(t * 0.7) * 0.02);
  p.torso.rotation.x = br * 0.015 - 0.01;
  p.torso.rotation.y = Math.sin(t * 0.7) * -0.03;
  p.torso.scale.set(1 + br * 0.014, 1, 1);                           // breathing chest
  p.legL.hip.rotation.set(0.03, 0, 0.045); p.legL.knee.rotation.x = 0.04;
  p.legR.hip.rotation.set(-0.03, 0, -0.045); p.legR.knee.rotation.x = 0.05;
  p.armL.sh.rotation.set(Math.sin(t * 2.0) * 0.04, 0, 0.13); p.armL.el.rotation.x = -0.16;
  p.armR.sh.rotation.set(Math.sin(t * 2.0 + Math.PI) * 0.04, 0, -0.13); p.armR.el.rotation.x = -0.16;
  p.head.rotation.y = Math.sin(t * 0.55) * 0.22;                     // looking around
  p.head.rotation.x = Math.sin(t * 0.9) * 0.04 - 0.02;
  p.head.rotation.z = Math.sin(t * 1.1) * 0.035;
  poseLionExtras(p, t, 0.30);
}
function poseRun(parts, phase, amp, hipsY) {
  const s = Math.sin(phase), c = Math.cos(phase);
  parts.legL.hip.rotation.x = s * amp; parts.legR.hip.rotation.x = -s * amp;
  parts.legL.knee.rotation.x = Math.max(0, -s) * amp * 1.5 + 0.14 + Math.max(0, c) * 0.18;
  parts.legR.knee.rotation.x = Math.max(0, s) * amp * 1.5 + 0.14 + Math.max(0, -c) * 0.18;
  parts.armL.sh.rotation.x = -s * amp * 0.98; parts.armR.sh.rotation.x = s * amp * 0.98;
  parts.armL.sh.rotation.z = 0.14 + Math.max(0, s) * 0.06;
  parts.armR.sh.rotation.z = -0.14 - Math.max(0, -s) * 0.06;
  parts.armL.el.rotation.x = -1.02 - Math.max(0, -s) * 0.38;
  parts.armR.el.rotation.x = -1.02 - Math.max(0, s) * 0.38;
  parts.hips.position.y = hipsY + Math.abs(c) * 0.105;
  parts.hips.rotation.y = s * 0.10 * amp;
  parts.hips.rotation.z = c * 0.045 * amp;
  parts.torso.rotation.x = 0.17;
  parts.torso.rotation.y = -s * 0.14 * amp;
  parts.head.rotation.x = Math.sin(phase * 2) * 0.045 - 0.05;
  parts.head.rotation.z = c * 0.05 * amp;
  parts.head.rotation.y = 0;
}

/* ---------------- trains ---------------- */
function buildTrain(length, livery) {
  const g = new THREE.Group();
  const W = 2.05, H = 3.05, baseY = 0.42;
  const rep = Math.max(1, Math.round(length / 11));
  const sideMat = shared('side' + rep + '/' + livery, () => {
    const m = MAT.trainSide.clone();
    m.map = shared('sideTex' + rep, () => { const t = TEX.trainSide.clone(); t.needsUpdate = true; t.repeat.set(rep, 1); return t; });
    if (m.bumpMap) m.bumpMap = m.map;
    if (livery) m.color.setHex(livery);
    return m;
  });
  const bodyMats = [sideMat, sideMat, MAT.trainRoof, MAT.darkSteel, MAT.trainFront, MAT.trainFront];
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, length), bodyMats);
  body.position.y = baseY + H / 2; body.castShadow = true; body.receiveShadow = true; g.add(body);
  // beveled nose layers (front faces -z toward the runner)
  const nose = box(W * 0.92, H * 0.9, 0.55, MAT.trainFront, 0, baseY + H * 0.48, -length / 2 - 0.22);
  nose.rotation.x = 0.1; g.add(nose);
  g.add(box(W * 0.96, 0.3, length * 0.98, MAT.darkSteel, 0, baseY - 0.08, 0)); // skirt
  // roof units + pantograph
  for (let z = -length / 2 + 2.2; z < length / 2 - 1; z += 4.4) {
    g.add(box(1.25, 0.3, 2.1, MAT.steel, 0, baseY + H + 0.16, z));
  }
  const panZ = length / 2 - 3;
  [[-0.5, 0.55], [0.5, -0.55]].forEach(([x, rz]) => {
    const arm = cyl(0.035, 0.035, 1.5, MAT.darkSteel, x * 0.6, baseY + H + 0.72, panZ, 8);
    arm.rotation.z = rz; g.add(arm);
  });
  g.add(box(1.5, 0.07, 0.34, MAT.darkSteel, 0, baseY + H + 1.42, panZ));
  // bogies + wheels
  [-length / 2 + 2, 0, length / 2 - 2].forEach((z) => {
    g.add(box(1.7, 0.42, 2.6, MAT.darkSteel, 0, 0.32, z));
    [-0.95, 0.95].forEach((dz) => [-0.72, 0.72].forEach((x) => {
      const wheel = cyl(0.34, 0.34, 0.14, MAT.steel, x, 0.34, z + dz, 18);
      wheel.rotation.z = Math.PI / 2; g.add(wheel);
    }));
  });
  // headlights: emissive lamps + glow + volumetric beams
  [-0.62, 0.62].forEach((x) => {
    const lamp = cyl(0.17, 0.2, 0.14, MAT.lampOn, x, 1.05, -length / 2 - 0.52, 16);
    lamp.rotation.x = Math.PI / 2; g.add(lamp);
    const glow = glowSprite(0xfff0bd, 2.6, 0.95);
    glow.position.set(x, 1.05, -length / 2 - 0.75); g.add(glow);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.55, 15, 12, 1, true), MAT.beam);
    cone.rotation.x = Math.PI / 2; // apex at lamp (+z side), opening widening toward -z
    cone.position.set(x, 0.95, -length / 2 - 0.6 - 7.5);
    g.add(cone);
  });
  const tail = glowSprite(0xff4455, 1.1, 0.8);
  tail.position.set(0, 1.05, length / 2 + 0.3); g.add(tail);
  g.userData = { length, topY: baseY + H + 0.05 };
  return g;
}

/* ---------------- particles + rain ---------------- */
const P_COUNT = 380;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_COUNT * 3), pVel = new Float32Array(P_COUNT * 3), pLife = new Float32Array(P_COUNT);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0xffe9a8, size: 0.14, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
particles.frustumCulled = false; scene.add(particles);
let pCursor = 0, pAlive = 0, dynQ = PHONE ? 0.7 : 1; // dynQ: auto-scaler particle/rain factor
function burst(x, y, z, n, color, spread, up) {
  particles.material.color.setHex(color);
  const count = Math.round(n * qualityFactor() * dynQ);
  for (let i = 0; i < count; i++) {
    const k = pCursor; pCursor = (pCursor + 1) % P_COUNT;
    pPos.set([x, y, z], k * 3);
    pVel.set([rand(-spread, spread), rand(0.5, up || 3), rand(-spread, spread)], k * 3);
    if (pLife[k] <= 0) pAlive++; pLife[k] = rand(0.35, 0.8);
  }
}
function updateParticles(dt) {
  if (!pAlive) return;
  for (let k = 0; k < P_COUNT; k++) {
    if (pLife[k] <= 0) continue;
    pLife[k] -= dt; if (pLife[k] <= 0) { pAlive--; pPos[k * 3 + 1] = -50; }
    pVel[k * 3 + 1] -= 6.5 * dt;
    pPos[k * 3] += pVel[k * 3] * dt; pPos[k * 3 + 1] += pVel[k * 3 + 1] * dt; pPos[k * 3 + 2] += pVel[k * 3 + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true;
}
const R_COUNT = 850;
const rGeo = new THREE.BufferGeometry();
const rPos = new Float32Array(R_COUNT * 3);
for (let i = 0; i < R_COUNT; i++) rPos.set([rand(-22, 22), rand(0, 26), rand(-15, 70)], i * 3);
rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
const rain = new THREE.Points(rGeo, new THREE.PointsMaterial({ color: 0xaed6f5, size: 0.09, transparent: true, opacity: 0.65, depthWrite: false }));
rain.frustumCulled = false; rain.visible = false; scene.add(rain);
let rainAmount = 0, snowAmount = 0;
// Weather particle quality: Low par bilkul band, warna auto-scaler ke saath scale.
function wxQ() { return save.settings.quality === 'low' ? 0 : qualityFactor() * dynQ; }
function updateRain(dt, centerZ) {
  const q = wxQ();
  rain.visible = rainAmount > 0.03 && q > 0;
  if (!rain.visible) return;
  rain.material.opacity = 0.65 * Math.min(1, rainAmount);
  const n = Math.floor(R_COUNT * Math.min(1, rainAmount) * q);
  rGeo.setDrawRange(0, n);
  const slant = 3.5 + WX.cur.wind * 7; // toofaan mein baarish tedhi girti hai
  for (let i = 0; i < n; i++) {
    rPos[i * 3 + 1] -= 27 * dt; rPos[i * 3] += slant * dt;
    if (rPos[i * 3 + 1] < 0) { rPos[i * 3 + 1] = 26; rPos[i * 3] = rand(-22, 22); rPos[i * 3 + 2] = centerZ + rand(-15, 70); }
    else if (rPos[i * 3] > 24) rPos[i * 3] = -24;
  }
  rGeo.attributes.position.needsUpdate = true;
}
/* barf: dheere girti, hawa mein lehrati */
const S_COUNT = 700;
const sGeo = new THREE.BufferGeometry();
const sPos = new Float32Array(S_COUNT * 3), sPhase = new Float32Array(S_COUNT);
for (let i = 0; i < S_COUNT; i++) { sPos.set([rand(-24, 24), rand(0, 26), rand(-15, 70)], i * 3); sPhase[i] = rand(0, 6.28); }
sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
const snowPts = new THREE.Points(sGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.21, transparent: true, opacity: 0.9, depthWrite: false }));
snowPts.frustumCulled = false; snowPts.visible = false; scene.add(snowPts);
function updateSnow(dt, centerZ, t) {
  const q = wxQ();
  snowPts.visible = snowAmount > 0.03 && q > 0;
  if (!snowPts.visible) return;
  snowPts.material.opacity = 0.92 * Math.min(1, snowAmount);
  const n = Math.floor(S_COUNT * Math.min(1, snowAmount) * q);
  sGeo.setDrawRange(0, n);
  for (let i = 0; i < n; i++) {
    sPos[i * 3 + 1] -= 4.4 * dt;
    sPos[i * 3] += (Math.sin(t * 1.6 + sPhase[i]) * 1.1 + WX.cur.wind * 2.2) * dt;
    if (sPos[i * 3 + 1] < 0) { sPos[i * 3 + 1] = 26; sPos[i * 3] = rand(-24, 24); sPos[i * 3 + 2] = centerZ + rand(-15, 70); }
    else if (sPos[i * 3] > 26) sPos[i * 3] = -26;
  }
  sGeo.attributes.position.needsUpdate = true;
}
/* patte / phool-pankhudi / dhool: jagah ke hisaab se rang badalta hai */
const L_COUNT = 260;
const lGeo = new THREE.BufferGeometry();
const lPos = new Float32Array(L_COUNT * 3), lPhase = new Float32Array(L_COUNT);
for (let i = 0; i < L_COUNT; i++) { lPos.set([rand(-17, 17), rand(0, 13), rand(-12, 65)], i * 3); lPhase[i] = rand(0, 6.28); }
lGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
const leafPts = new THREE.Points(lGeo, new THREE.PointsMaterial({ color: 0x7bc950, size: 0.17, transparent: true, opacity: 0.85, depthWrite: false }));
leafPts.frustumCulled = false; leafPts.visible = false; scene.add(leafPts);
function updateLeaves(dt, centerZ, t) {
  const amt = WX.cur.leaf, q = wxQ();
  leafPts.visible = amt > 0.04 && q > 0;
  if (!leafPts.visible) return;
  leafPts.material.opacity = 0.85 * Math.min(1, amt);
  const n = Math.floor(L_COUNT * Math.min(1, amt) * q);
  lGeo.setDrawRange(0, n);
  const wind = 1.6 + WX.cur.wind * 5;
  for (let i = 0; i < n; i++) {
    lPos[i * 3 + 1] -= (0.75 + Math.sin(t * 2.2 + lPhase[i]) * 0.45) * dt;
    lPos[i * 3] += (wind + Math.sin(t * 1.8 + lPhase[i] * 2) * 1.3) * dt;
    lPos[i * 3 + 2] += Math.cos(t * 1.4 + lPhase[i]) * 0.8 * dt;
    if (lPos[i * 3 + 1] < 0.05 || lPos[i * 3] > 19) { lPos[i * 3 + 1] = rand(6, 13); lPos[i * 3] = rand(-17, -8); lPos[i * 3 + 2] = centerZ + rand(-10, 65); }
  }
  lGeo.attributes.position.needsUpdate = true;
}
/* baarish ke chheente (pairon ke neeche + aas-paas ki zameen par) */
const SP_COUNT = 170;
const spGeo = new THREE.BufferGeometry();
const spPos = new Float32Array(SP_COUNT * 3), spVel = new Float32Array(SP_COUNT * 3), spLife = new Float32Array(SP_COUNT);
for (let i = 0; i < SP_COUNT; i++) spPos[i * 3 + 1] = -50;
spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
const splashPts = new THREE.Points(spGeo, new THREE.PointsMaterial({ color: 0xcfe8ff, size: 0.085, transparent: true, opacity: 0.85, depthWrite: false }));
splashPts.frustumCulled = false; splashPts.visible = false; scene.add(splashPts);
let spCursor = 0, spAlive = 0, spAcc = 0;
function splashBurst(x, y, z, n) {
  if (wxQ() <= 0) return;
  for (let i = 0; i < n; i++) {
    const k = spCursor; spCursor = (spCursor + 1) % SP_COUNT;
    spPos.set([x + rand(-0.16, 0.16), y, z + rand(-0.16, 0.16)], k * 3);
    spVel.set([rand(-1.1, 1.1), rand(1.1, 2.5), rand(-1.1, 1.1)], k * 3);
    if (spLife[k] <= 0) spAlive++;
    spLife[k] = rand(0.22, 0.4);
  }
}
function updateSplashes(dt) {
  // aas-paas ki zameen par bhi chheente, taaki poori sadak geeli lage
  if (rainAmount > 0.25 && G.state === 'playing') {
    spAcc += dt * 46 * Math.min(1, rainAmount) * wxQ();
    while (spAcc >= 1) { spAcc -= 1; splashBurst(G.x + rand(-4.5, 4.5), 0.05, G.z + rand(-3, 16), 2); }
  }
  splashPts.visible = spAlive > 0;
  if (!spAlive) return;
  for (let k = 0; k < SP_COUNT; k++) {
    if (spLife[k] <= 0) continue;
    spLife[k] -= dt;
    if (spLife[k] <= 0) { spAlive--; spPos[k * 3 + 1] = -50; continue; }
    spVel[k * 3 + 1] -= 9.5 * dt;
    spPos[k * 3] += spVel[k * 3] * dt; spPos[k * 3 + 1] += spVel[k * 3 + 1] * dt; spPos[k * 3 + 2] += spVel[k * 3 + 2] * dt;
  }
  spGeo.attributes.position.needsUpdate = true;
}

/* ---------------- districts / day-night / weather ---------------- */
const DISTRICTS = [
  { name: 'Dawn Depot', goal: 500, sky: 0x2b4a8f, horizon: 0xf6a56b, fog: 0xd9a37e, sun: 0xffc98a, sunI: 2.0, hemi: 0.8, lamp: 0.45, rain: 0, fogNear: 45, fogFar: 165, expoK: 1.02, sunX: -30, sunH: 13 }, // golden sunrise: neeche garam suraj
  { name: 'Midday Market', goal: 650, sky: 0x2f7fd0, horizon: 0xbfe3ff, fog: 0xa8cdea, sun: 0xfff4e0, sunI: 2.7, hemi: 1.05, lamp: 0.12, rain: 0, fogNear: 55, fogFar: 190, expoK: 1.0, sunX: -14, sunH: 36 },
  { name: 'Rainy Rush', goal: 750, sky: 0x3d4c63, horizon: 0x8fa5ba, fog: 0x7e93a8, sun: 0xcfe0f2, sunI: 1.15, hemi: 0.75, lamp: 0.8, rain: 1, fogNear: 30, fogFar: 120, expoK: 1.06, sunX: -18, sunH: 26 },
  { name: 'Dusk District', goal: 850, sky: 0x2a2358, horizon: 0xff7e5f, fog: 0x8a5f7d, sun: 0xffa668, sunI: 1.5, hemi: 0.6, lamp: 0.9, rain: 0, fogNear: 40, fogFar: 150, expoK: 1.04, sunX: 28, sunH: 11 }, // golden sunset
  { name: 'Neon Night', goal: 1000, sky: 0x050818, horizon: 0x1d2a5e, fog: 0x141c3d, sun: 0x9db8ff, sunI: 0.55, hemi: 0.42, lamp: 1.25, rain: 0.35, fogNear: 34, fogFar: 135, expoK: 1.12, sunX: 16, sunH: 24 },
];
const themeTarget = { sky: new THREE.Color(), horizon: new THREE.Color(), fog: new THREE.Color(), sun: new THREE.Color(), hemiSky: new THREE.Color(0xcfe6ff), hemiGnd: new THREE.Color(0x4a4238), sunI: 2, hemi: 0.85, lamp: 0.5, rain: 0, fogNear: 45, fogFar: 165, expo: 1.12, sunX: -18, sunH: 30 };
let curSunX = -18, curSunH = 30; // smoothed sun position (golden hour transitions)
const DIM = [1, 1, 0.82, 0.8, 0.55];
let currentPlace = -1;
function applyPlace(i) {
  currentPlace = i;
  const p = PLACES[i], d = DISTRICTS[G.district % DISTRICTS.length], dim = DIM[G.district % DIM.length];
  themeTarget.sky.setHex(p.sky).multiplyScalar(dim); themeTarget.horizon.setHex(p.horizon).multiplyScalar(dim);
  themeTarget.fog.setHex(p.fog).multiplyScalar(dim); themeTarget.sun.setHex(p.sun);
  // color grading: har jagah ka apna saturation + exposure + ambient rang
  const sat = p.sat || 0;
  themeTarget.sky.offsetHSL(0, sat, 0); themeTarget.horizon.offsetHSL(0, sat * 0.8, 0); themeTarget.fog.offsetHSL(0, sat * 0.5, 0);
  themeTarget.expo = (p.expo || 1.12) * (d.expoK || 1);
  themeTarget.hemiSky.setHex(p.hemiSky || 0xcfe6ff); themeTarget.hemiGnd.setHex(p.hemiGnd || 0x4a4238);
  themeTarget.sunX = d.sunX ?? -18; themeTarget.sunH = d.sunH ?? 30;
  themeTarget.sunI = p.sunI * dim; themeTarget.hemi = p.hemi * (0.5 + 0.5 * dim); themeTarget.lamp = d.lamp;
  themeTarget.rain = p.snow ? 0 : p.dry ? 0 : d.rain; // barf wali jagah par baarish nahi, barf girti hai
  themeTarget.fogNear = p.fogNear; themeTarget.fogFar = p.fogFar;
  // patton ka rang jagah ke hisaab se: jungle hare, sheher gulabi pankhudi, registan dhool
  leafPts.material.color.setHex(i === 5 ? 0xd9b878 : i === 8 ? 0xff8a3c : (i === 2 || i === 3 || i === 7 || i === 10) ? 0xf6a8c8 : 0x7bc950); // volcano=angaare
  weatherPlaceCheck();
}
function applyDistrictTheme() { applyPlace(placeAt(G.z + 40)); }

/* ---------------- dynamic weather system ----------------
   Mausam apne aap badalta hai (har ~45-75s ya district badalne par).
   District ka apna mausam-mizaaj hai; jagah (barf/registan/gufa) usey
   majboor karti hai. Saare params dheere-dheere blend hote hain, isliye
   aasmaan/roshni/dhundh achanak nahi, naturally badalte hain. */
const WEATHERS = {
  sunny:  { label: '☀️ Dhoop nikal aayi', rain: 0,    snow: 0,   snowG: 0, fogFarK: 1.06, fogNearK: 1.1,  sunK: 1.12, hemiK: 1.06, lamp: 0,    cloud: 0.22, wet: 0,    leaf: 0.4,  gray: 0,    dark: 0,    wind: 0.25 },
  cloudy: { label: '☁️ Baadal chha gaye', rain: 0,    snow: 0,   snowG: 0, fogFarK: 0.86, fogNearK: 0.9,  sunK: 0.62, hemiK: 0.92, lamp: 0.25, cloud: 1,    wet: 0.08, leaf: 0.55, gray: 0.48, dark: 0.12, wind: 0.55 },
  rainy:  { label: '🌧️ Baarish shuru!',   rain: 0.9,  snow: 0,   snowG: 0, fogFarK: 0.64, fogNearK: 0.72, sunK: 0.45, hemiK: 0.82, lamp: 0.7,  cloud: 1,    wet: 1,    leaf: 0.2,  gray: 0.62, dark: 0.22, wind: 0.85 },
  snowy:  { label: '❄️ Barf gir rahi hai', rain: 0,   snow: 0.95, snowG: 1, fogFarK: 0.62, fogNearK: 0.75, sunK: 0.72, hemiK: 1.02, lamp: 0.35, cloud: 0.8,  wet: 0.25, leaf: 0,    gray: 0.28, dark: 0.05, wind: 0.45 },
  foggy:  { label: '🌫️ Kohra chha gaya',  rain: 0.06, snow: 0,   snowG: 0, fogFarK: 0.46, fogNearK: 0.52, sunK: 0.55, hemiK: 0.88, lamp: 0.85, cloud: 0.7,  wet: 0.4,  leaf: 0.15, gray: 0.72, dark: 0.15, wind: 0.15 },
  stormy: { label: '⛈️ Toofaan aa gaya!', rain: 1.2,  snow: 0,   snowG: 0, fogFarK: 0.54, fogNearK: 0.62, sunK: 0.34, hemiK: 0.72, lamp: 1,    cloud: 1,    wet: 1,    leaf: 0.7,  gray: 0.78, dark: 0.34, wind: 1.7 },
};
const DISTRICT_WEATHER = [
  ['sunny', 'cloudy', 'foggy', 'sunny', 'rainy'],
  ['sunny', 'sunny', 'cloudy', 'rainy', 'cloudy'],
  ['rainy', 'stormy', 'cloudy', 'rainy', 'foggy'],
  ['cloudy', 'foggy', 'rainy', 'sunny', 'cloudy'],
  ['foggy', 'rainy', 'stormy', 'cloudy', 'foggy'],
];
const WX_KEYS = ['rain', 'snow', 'snowG', 'fogFarK', 'fogNearK', 'sunK', 'hemiK', 'lamp', 'cloud', 'wet', 'leaf', 'gray', 'dark', 'wind'];
const WX = {
  name: 'sunny', timer: rand(45, 75), flash: 0, boltT: rand(3, 7), boltPhase: 0, thunderT: -1, wetCur: 0,
  cur: Object.assign({}, WEATHERS.sunny),
};
function weatherAllowed(name) {
  const p = PLACES[currentPlace];
  if (!p) return true;
  if (currentPlace === 4) return name === 'foggy' || name === 'cloudy'; // gufa mein baarish/barf/bijli nahi
  if (p.dry && name === 'snowy') return false; // registan mein barf nahi
  if (currentPlace === 8 && (name === 'rainy' || name === 'stormy')) return false; // volcano par baarish nahi
  return true;
}
function setWeather(name, announce) {
  if (!WEATHERS[name] || name === WX.name) return;
  WX.name = name;
  WX.timer = rand(45, 75);
  if (announce && G.state === 'playing') banner(WEATHERS[name].label, 2100);
}
function pickWeather() {
  const p = PLACES[currentPlace];
  let pool;
  if (p && p.snow) pool = ['snowy', 'snowy', 'cloudy', 'foggy'];
  else if (currentPlace === 4) pool = ['foggy', 'cloudy'];
  else if (currentPlace === 5) pool = ['sunny', 'sunny', 'cloudy', 'foggy'];
  else if (currentPlace === 8) pool = ['cloudy', 'foggy', 'sunny']; // volcano: baarish/barf nahi
  else if (currentPlace === 10) pool = ['foggy', 'cloudy', 'rainy', 'foggy']; // neon raat
  else pool = DISTRICT_WEATHER[G.district % DISTRICT_WEATHER.length];
  const opts = pool.filter((w) => w !== WX.name && weatherAllowed(w));
  if (opts.length) setWeather(pick(opts), true);
}
function weatherPlaceCheck() { // jagah badli aur mausam wahan mumkin nahi -> badal do
  if (currentPlace >= 0 && !weatherAllowed(WX.name)) pickWeather();
}
/* badal (sprites) + geeli sadak ki chamak + barf ki safed parat: lazy build */
let cloudGroup = null, cloudMat = null, wetPlane = null, snowPlane = null, wetStreak = null;
const cloudData = [];
function buildWeatherFX() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = rand(45, 211), y = rand(45, 88), r = rand(20, 46);
    const gr = g.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  cloudMat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false });
  cloudGroup = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Sprite(cloudMat);
    const d = { x: rand(-70, 70), y: rand(27, 44), z: rand(-25, 175), w: rand(34, 66) };
    sp.scale.set(d.w, d.w * rand(0.3, 0.42), 1);
    cloudData.push(d); cloudGroup.add(sp);
  }
  scene.add(cloudGroup);
  const mkPlane = (color, blending) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 150),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: blending || THREE.NormalBlending }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 2; scene.add(m); return m;
  };
  wetPlane = mkPlane(0x9fd2f2, THREE.AdditiveBlending); wetPlane.position.y = 0.045;
  wetStreak = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 150),
    new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0xcfe8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  wetStreak.rotation.x = -Math.PI / 2; wetStreak.position.y = 0.06; wetStreak.renderOrder = 3; scene.add(wetStreak);
  snowPlane = mkPlane(0xf4f9ff); snowPlane.position.y = 0.055; snowPlane.renderOrder = 3;
}
const _wxGray = new THREE.Color(0x72808f), _wxWhite = new THREE.Color(0xffffff);
const _effSky = new THREE.Color(), _effHor = new THREE.Color(), _effFog = new THREE.Color();
function updateWeather(dt, t) {
  if (!cloudGroup) buildWeatherFX();
  // mausam ka timer sirf daudte waqt chalta hai
  if (G.state === 'playing') {
    WX.timer -= dt;
    if (WX.timer <= 0) pickWeather();
  }
  // params ko target ki taraf dheere-dheere blend karo (natural transition)
  const target = WEATHERS[WX.name], k = dampK(0.26, dt);
  for (const key of WX_KEYS) WX.cur[key] = lerp(WX.cur[key], target[key], k);
  // geelapan baarish rukne ke baad bhi kuch der rehta hai
  const wetT = Math.max(WX.cur.wet, Math.min(1, rainAmount));
  WX.wetCur = damp(WX.wetCur, wetT, wetT > WX.wetCur ? 0.35 : 0.045, dt);
  // bijli: chamak + doosri chamak + der se garaj
  if (WX.name === 'stormy' && currentPlace !== 4) {
    WX.boltT -= dt;
    if (WX.boltT <= 0) {
      WX.flash = 1; WX.boltPhase = 0.14; WX.thunderT = rand(0.35, 1.7); WX.boltT = rand(3, 8.5);
    }
  }
  if (WX.boltPhase > 0) { WX.boltPhase -= dt; if (WX.boltPhase <= 0) WX.flash = Math.max(WX.flash, 0.75); }
  WX.flash *= Math.exp(-dt * 13);
  if (WX.flash < 0.01) WX.flash = 0;
  if (WX.thunderT > 0) { WX.thunderT -= dt; if (WX.thunderT <= 0) AudioSys.thunder(); }
  // badal: hawa ke saath behte hain, hero ke saath recycle hote hain
  const q = wxQ();
  cloudGroup.visible = q > 0 && WX.cur.cloud > 0.04 && currentPlace !== 4;
  if (cloudGroup.visible) {
    cloudMat.opacity = 0.62 * WX.cur.cloud;
    cloudMat.color.copy(_wxWhite).lerp(_wxGray, clamp(WX.cur.gray + WX.flash * -0.4, 0, 1));
    cloudGroup.children.forEach((sp, i) => {
      const d = cloudData[i];
      d.x += (0.7 + WX.cur.wind * 2.4) * dt;
      if (d.x > 85) d.x = -85;
      sp.position.set(d.x, d.y, G.z + d.z);
    });
  }
  // geeli sadak ki chamak + barf ki parat (hero ke saath chalti hain)
  const p = PLACES[currentPlace];
  wetPlane.visible = WX.wetCur > 0.03;
  if (wetPlane.visible) { wetPlane.material.opacity = 0.22 * WX.wetCur; wetPlane.position.z = G.z + 52; }
  wetStreak.visible = wetPlane.visible && save.settings.quality !== 'low';
  if (wetStreak.visible) { wetStreak.material.opacity = 0.20 * WX.wetCur; wetStreak.position.z = G.z + 52; }
  const snowGround = (p && p.snow) ? 0.42 : (p && p.dry) ? 0 : WX.cur.snowG * 0.5;
  snowPlane.visible = snowGround > 0.03;
  if (snowPlane.visible) { snowPlane.material.opacity = snowGround; snowPlane.position.z = G.z + 52; }
  updateRain(dt, G.z);
  updateSnow(dt, G.z, t);
  updateLeaves(dt, G.z, t);
  updateSplashes(dt);
}
function updateTheme(dt) {
  const here = placeAt(G.z + 30);
  if (here !== currentPlace) {
    applyPlace(here);
    if (G.state === 'playing' && G.z > 40) banner(PLACES[here].name, 1600);
  }
  const t = dampK(0.55, dt), w = WX.cur, p = PLACES[currentPlace];
  // base theme (jagah+district) par mausam ka asar: gray/dark aasmaan, kam roshni
  const dimK = 1 - w.dark * 0.3;
  _effSky.copy(themeTarget.sky).lerp(_wxGray, w.gray * 0.62).multiplyScalar(dimK);
  _effHor.copy(themeTarget.horizon).lerp(_wxGray, w.gray * 0.5).multiplyScalar(dimK);
  _effFog.copy(themeTarget.fog).lerp(_wxGray, w.gray * 0.55);
  if (WX.flash > 0) { _effSky.lerp(_wxWhite, WX.flash * 0.55); _effHor.lerp(_wxWhite, WX.flash * 0.45); }
  skyUniforms.top.value.lerp(_effSky, t);
  skyUniforms.horizon.value.lerp(_effHor, t);
  scene.fog.color.lerp(_effFog, t);
  // dhundh: door ki visibility kam, par paas ki rukawatein saaf (near bhi scale hota hai)
  scene.fog.near = damp(scene.fog.near, themeTarget.fogNear * w.fogNearK, 0.5, dt);
  scene.fog.far = damp(scene.fog.far, Math.min(themeTarget.fogFar * w.fogFarK, autoPhone() ? 148 : 999), 0.5, dt);
  sun.color.lerp(themeTarget.sun, t);
  sun.intensity = lerp(sun.intensity, themeTarget.sunI * w.sunK + WX.flash * 7, t);
  hemi.intensity = lerp(hemi.intensity, themeTarget.hemi * w.hemiK + WX.flash * 2.6, t);
  hemi.color.lerp(themeTarget.hemiSky, t); hemi.groundColor.lerp(themeTarget.hemiGnd, t);
  renderer.toneMappingExposure = lerp(renderer.toneMappingExposure, themeTarget.expo * (1 - w.dark * 0.06), t);
  curSunX = damp(curSunX, themeTarget.sunX, 0.4, dt); curSunH = damp(curSunH, themeTarget.sunH, 0.4, dt);
  // hero fill: andhere mein Sheru saaf dikhe (raat/gufa/volcano/neon)
  const fillT = 0.22 + clamp(themeTarget.lamp, 0, 1.3) * 0.55 + (currentPlace === 4 || currentPlace === 8 || currentPlace === 10 ? 0.35 : 0);
  heroFill.intensity = lerp(heroFill.intensity, fillT, t);
  heroFill.color.copy(themeTarget.sun).lerp(_wxWhite, 0.45);
  heroFill.position.set(G.x + 6, 7, G.z - 9);
  heroFill.target.position.set(G.x, 1.2, G.z + 2);
  const dry = p && (p.dry || currentPlace === 4);
  const rainT = dry ? 0 : Math.max(themeTarget.rain, w.rain);
  rainAmount = lerp(rainAmount, rainT, t);
  const snowT = (p && p.snow) ? 0.85 : dry ? 0 : w.snow;
  snowAmount = lerp(snowAmount, snowT, t);
  MAT.puddle.opacity = 0.3 + WX.wetCur * 0.6;
  const lampEff = clamp(themeTarget.lamp + w.lamp * 0.65, 0, 1.6);
  if (Math.abs((updateTheme._lamp ?? -1) - lampEff) > 0.02) { updateTheme._lamp = lampEff; lampGlows.forEach((gl) => { gl.material.opacity = 0.68 * lampEff; }); }
  MAT.beam.opacity = 0.07 + lampEff * 0.11;
}

/* ---------------- game state ---------------- */
const G = {
  state: 'loading', // menu | playing | caught | paused | gameover | ad
  lane: 1, x: 0, y: 0, vy: 0, z: 0, speed: 0, baseSpeed: 22.5,
  sliding: 0, grounded: true, runPhase: 0, squash: 0, lean: 0,
  score: 0, coins: 0, distance: 0, district: 0, districtStart: 0,
  magnet: 0, shield: 0, double: 0, sneakers: 0, invuln: 0, jet: 0, boost: 0, finder: 0, slowPickup: 0, ice: 0, nextBonus: 800, nightChallenge: false,
  revived: false, shake: 0, slowmo: 0, menuAngle: 0, intro: 0, chase: 0, catchT: 0, officerPhase: 0, inputQueue: [], coyote: 0, fastFall: false,
  fallSide: 1, stumbleT: 0, recoverT: 0,
  nearMissChain: 0, hintStep: 0, runTime: 0,
};
let obstacles = [], coinsArr = [], powers = [], debris = [];
let nextSpawnZ = 55, nextPowerZ = 150, nextChestZ = 420;
const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.09, 16);

let renderScale = PHONE ? 0.75 : 1; // FPS: Auto-phone 0.75 se shuru, 60 target
let glowKill = false; // scaler ne glow band kiye to applyQuality wapas na khole
function qualityFactor() { const q = save.settings.quality; return q === 'high' ? 1 : q === 'medium' ? 0.65 : q === 'low' ? 0.35 : PHONE ? 0.5 : 0.8; }
function applyQuality() {
  const q = save.settings.quality; // 'auto' starts at medium and scales down if needed
  const dpr = window.devicePixelRatio || 1;
  const cap = q === 'high' ? 1.75 : q === 'medium' ? 1.2 : q === 'low' ? 1 : PHONE ? 1 : 1.5; // Auto-phone pixelRatio 1 x renderScale
  renderer.setPixelRatio(Math.max(0.5, Math.min(dpr, cap) * (q === 'auto' ? renderScale : 1)));
  const shadows = q === 'high' || q === 'medium' || (q === 'auto' && !PHONE);
  headSpots.forEach((s) => { s.visible = q === 'high'; });
  heroFill.visible = q !== 'low' && !autoPhone(); // FPS: Auto-phone par fill light band
  const shadowType = (q === 'high' || q === 'medium') ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  if (renderer.shadowMap.type !== shadowType) {
    renderer.shadowMap.type = shadowType;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  lampGlows.forEach((g) => { g.visible = q !== 'low' && !glowKill; g.material.visible = q !== 'low' && !glowKill; });
  if (renderer.shadowMap.enabled !== shadows) {
    renderer.shadowMap.enabled = shadows;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  sun.castShadow = shadows;
  const sm = q === 'high' ? 1024 : 512;
  if (sun.shadow.mapSize.x !== sm) {
    sun.shadow.mapSize.set(sm, sm);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  onResize();
}
let fpsAcc = 0, fpsFrames = 0, fpsTimer = 0, goodWindows = 0;
function autoScale(dt) {
  if (save.settings.quality !== 'auto') return;
  fpsAcc += dt; fpsFrames++; fpsTimer += dt;
  if (fpsTimer < 0.35) return; // FPS: tez reaction (pehle 0.5s)
  const fps = fpsFrames / Math.max(0.001, fpsAcc);
  fpsAcc = 0; fpsFrames = 0; fpsTimer = 0;
  if (fps < 50) {
    goodWindows = 0;
    const step = fps < 28 ? 0.2 : fps < 38 ? 0.14 : fps < 45 ? 0.09 : 0.05;
    if (renderScale > 0.5) { renderScale = Math.max(0.5, renderScale - step); applyQuality(); }
    if (fps < 45) dynQ = Math.max(0.15, dynQ - 0.2); // particles/rain/weather kam
    if (fps < 38 && !glowKill) { glowKill = true; lampGlows.forEach((g) => { g.visible = false; g.material.visible = false; }); }
  } else if (fps > 57) {
    const maxRS = PHONE ? 0.9 : 1;
    if (++goodWindows >= 3 && (renderScale < maxRS || dynQ < 1 || glowKill)) {
      goodWindows = 0;
      if (glowKill) { glowKill = false; applyQuality(); }
      else if (dynQ < 1) dynQ = Math.min(1, dynQ + 0.2);
      else { renderScale = Math.min(maxRS, renderScale + 0.05); applyQuality(); }
    }
  } else goodWindows = 0;
}
/* ---------------- obstacle / pickup builders ---------------- */
const TRAIN_LENGTHS = [24, 28, 32], LIVERIES = [0, 1, 2, 3];
const RAMP_LEN = 5.5;
function buildBarrierModel() {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) g.add(box(0.36, 0.72, 0.1, i % 2 ? MAT.barrierDark : MAT.barrier, -0.72 + i * 0.36, 0.62, 0));
  [-0.85, 0.85].forEach((x) => g.add(box(0.1, 1.0, 0.1, MAT.steel, x, 0.5, 0)));
  g.add(box(1.9, 0.12, 0.14, MAT.steel, 0, 1.02, 0));
  const lamp = new THREE.Mesh(cachedGeo('blamp', () => new THREE.SphereGeometry(0.09, 10, 8)), MAT.redLamp);
  lamp.position.set(0, 1.2, 0); g.add(lamp);
  return g;
}
function buildConesModel() {
  const g = new THREE.Group();
  [[-0.55, -0.1], [0, 0.13], [0.55, -0.04]].forEach(([x, z]) => {
    g.add(cyl(0.05, 0.24, 0.72, MAT.cone, x, 0.36, z, 14));
    g.add(cyl(0.145, 0.185, 0.18, MAT.coneWhite, x, 0.42, z, 14));
    g.add(box(0.5, 0.06, 0.5, MAT.cone, x, 0.03, z));
  });
  return g;
}
function buildCratesModel() {
  const g = new THREE.Group();
  const c1 = box(1.05, 1.05, 1.05, MAT.crate, -0.28, 0.53, 0, true); c1.rotation.y = 0.12; g.add(c1);
  const c2 = box(0.85, 0.85, 0.85, MAT.crate, 0.52, 0.43, 0.25); c2.rotation.y = -0.2; g.add(c2);
  const c3 = box(0.8, 0.8, 0.8, MAT.crate, 0.05, 1.42, -0.05); c3.rotation.y = 0.3; g.add(c3);
  return g;
}
function buildRampModel(topY) {
  const len = RAMP_LEN, angle = Math.atan2(topY, len);
  const g = new THREE.Group();
  const ramp = box(1.9, 0.18, len + 0.6, MAT.steel, 0, topY / 2, len / 2, true);
  ramp.rotation.x = -angle; g.add(ramp); // rises toward +z (the train)
  [-0.8, 0.8].forEach((x) => {
    const rail = box(0.08, 0.08, len, MAT.barrier, x, topY / 2 + 0.45, len / 2);
    rail.rotation.x = -angle; g.add(rail);
  });
  return g;
}
const getBarrier = () => acquire('barrier', buildBarrierModel);
const getSign = (i) => acquire('sign' + i, () => world.buildSign(i));
const getCones = () => acquire('cones', buildConesModel);
const getCrates = () => acquire('crates', buildCratesModel);
const getRamp = (topY) => acquire('ramp' + topY.toFixed(2), () => buildRampModel(topY));
const getTrain = (len, livery) => {
  const g = acquire('train' + len + '/' + livery, () => world.buildTrain(len, livery));
  return g;
};
function place(g, lane, z) { g.position.set(LANES[lane], 0, z); g.rotation.set(0, 0, 0); return g; }
function addObstacle(o) { o.group.visible = true; scene.add(o.group); obstacles.push(o); return o; }
function makeBarrier(lane, z) {
  return addObstacle({ group: place(getBarrier(), lane, z), type: 'barrier', lane, z0: z - 0.35, z1: z + 0.35, y0: 0, y1: 1.0, passed: false });
}
function makeSign(lane, z) {
  return addObstacle({ group: place(getSign(Math.floor(rand(0, world.SIGN_COUNT))), lane, z), type: 'sign', lane, z0: z - 0.3, z1: z + 0.3, y0: 1.25, y1: 2.75, passed: false });
}
function makeCones(lane, z) {
  return addObstacle({ group: place(getCones(), lane, z), type: 'cones', lane, z0: z - 0.4, z1: z + 0.4, y0: 0, y1: 0.72, passed: false });
}
function makeCrates(lane, z) {
  return addObstacle({ group: place(getCrates(), lane, z), type: 'crates', lane, z0: z - 0.65, z1: z + 0.65, y0: 0, y1: 1.85, passed: false, breakable: true });
}
function makeRamp(lane, z, topY) {
  const g = place(getRamp(topY), lane, z);
  scene.add(g);
  return { group: g, type: 'ramp', lane, z0: z, z1: z + RAMP_LEN, topY, passed: true, decorative: true };
}
function makeSpinner(lane, z) {
  const g = new THREE.Group();
  g.add(cyl(0.09, 0.12, 1.5, MAT.steel, -1.05, 0.75, 0, 10));
  const arm = new THREE.Group(); arm.position.set(-1.05, 0.95, 0); arm.name = 'arm';
  for (let i = 0; i < 4; i++) arm.add(box(0.5, 0.34, 0.1, i % 2 ? MAT.barrierDark : MAT.barrier, 0.35 + i * 0.52, 0, 0));
  const lamp = new THREE.Mesh(cachedGeo('blamp', () => new THREE.SphereGeometry(0.09, 10, 8)), MAT.redLamp);
  lamp.position.set(2.15, 0, 0); arm.add(lamp); g.add(arm);
  return addObstacle({ group: place(g, lane, z), type: 'spinner', lane, z0: z - 0.4, z1: z + 0.4, y0: 0.4, y1: 1.3, passed: false, phase: rand(0, 6.28), arm });
}
function makeBridge(lane, z) {
  const g = new THREE.Group();
  g.add(box(2.0, 0.22, 18, MAT.steel, 0, 1.09, 9, true));
  [-0.92, 0.92].forEach((x) => g.add(box(0.09, 0.5, 18, MAT.barrier, x, 1.45, 9)));
  for (let i = 0; i < 6; i++) g.add(box(2.0, 0.1, 0.5, MAT.barrierDark, 0, 1.22, 1.5 + i * 3));
  const o = addObstacle({ group: place(g, lane, z), type: 'bridge', lane, z0: z, z1: z + 18, y0: 0, y1: 1.2, topY: 1.2, passed: true, decorative: true, phase: rand(0, 6.28), sink: 0 });
  return o;
}

/* Phase 3 obstacles: sab mein warning nishan, free lane hamesha bachta hai */
const warnLamp = (g,x,y,z)=>{ const l=new THREE.Mesh(cachedGeo('blamp',()=>new THREE.SphereGeometry(0.1,10,8)),MAT.redLamp); l.position.set(x,y,z); g.add(l); };
function makeRockfall(lane,z){
  const g=new THREE.Group();
  const sh=new THREE.Mesh(cachedGeo('rockShadow',()=>new THREE.CircleGeometry(0.95,18)),shared('rockShadowMat',()=>new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:0.45,depthWrite:false})));
  sh.rotation.x=-Math.PI/2; sh.position.y=0.05; sh.name='shadow'; g.add(sh);
  const rock=new THREE.Mesh(cachedGeo('fallRock',()=>new THREE.DodecahedronGeometry(0.85,0)),MAT.darkSteel);
  rock.position.y=9; rock.castShadow=true; rock.name='rock'; g.add(rock);
  [-0.95,0.95].forEach(x=>{ g.add(box(0.12,0.5,0.12,MAT.barrier,x,0.25,0)); warnLamp(g,x,0.62,0); });
  return addObstacle({group:place(g,lane,z),type:'rockfall',lane,z0:z-0.7,z1:z+0.7,y0:0,y1:1.15,passed:false,rock,shadow:sh,fallT:0,landed:false});
}
function makeRolling(lane,z){
  const g=new THREE.Group();
  const log=cyl(0.55,0.55,2.0,MAT.sleeper,0,0.55,0,12); log.rotation.z=Math.PI/2; log.castShadow=true; log.name='log'; g.add(log);
  [-0.7,0,0.7].forEach(x=>{ const band=cyl(0.57,0.57,0.14,MAT.barrier,x,0.55,0,12); band.rotation.z=Math.PI/2; band.name='band'+x; g.add(band); });
  warnLamp(g,0,1.35,0);
  return addObstacle({group:place(g,lane,z),type:'rolling',lane,z0:z-0.6,z1:z+0.6,y0:0,y1:1.1,passed:false,vel:-3.6,log});
}
function makeSwing(lane,z){
  const g=new THREE.Group();
  [-1.15,1.15].forEach(x=>{ g.add(box(0.14,2.9,0.14,MAT.steel,x,1.45,0,true)); warnLamp(g,x,3.0,0); });
  g.add(box(2.5,0.14,0.14,MAT.steel,0,2.9,0));
  const pivot=new THREE.Group(); pivot.position.set(0,2.9,0); pivot.name='pivot'; g.add(pivot);
  [-0.75,0.75].forEach(x=>pivot.add(box(0.06,1.7,0.06,MAT.darkSteel,x,-0.85,0)));
  const log=cyl(0.34,0.34,1.9,MAT.sleeper,0,-1.75,0,10); log.rotation.z=Math.PI/2; log.castShadow=true; pivot.add(log);
  return addObstacle({group:place(g,lane,z),type:'swing',lane,z0:z-0.45,z1:z+0.45,y0:0.5,y1:1.6,passed:false,phase:rand(0,6.28),pivot,logX:LANES[lane]});
}
function makeIce(lane,z){
  const g=new THREE.Group();
  const ice=new THREE.Mesh(cachedGeo('icePatch',()=>new THREE.PlaneGeometry(2.1,14)),shared('iceMat',()=>new THREE.MeshPhongMaterial({color:0xbfe9ff,transparent:true,opacity:0.75,shininess:140,specular:0xffffff})));
  ice.rotation.x=-Math.PI/2; ice.position.y=0.06; g.add(ice);
  [-0.9,0.9].forEach(x=>warnLamp(g,x,0.35,-6.5));
  return addObstacle({group:place(g,lane,z+7),type:'ice',lane,z0:z,z1:z+14,y0:0,y1:0.1,passed:true,decorative:true});
}
function makeLava(lane,z){
  const g=new THREE.Group();
  const lava=new THREE.Mesh(cachedGeo('lavaStrip',()=>new THREE.PlaneGeometry(2.1,3.2)),shared('lavaMat',()=>new THREE.MeshBasicMaterial({color:0xff5a1f})));
  lava.rotation.x=-Math.PI/2; lava.position.y=0.07; lava.name='lava'; g.add(lava);
  [-1.05,1.05].forEach(x=>{ g.add(box(0.16,0.4,3.2,MAT.darkSteel,x,0.2,0)); warnLamp(g,x,0.55,-1.6); });
  return addObstacle({group:place(g,lane,z),type:'lava',lane,z0:z-1.6,z1:z+1.6,y0:0,y1:0.35,passed:false});
}
function makeParkedTrain(lane, z, withRamp) {
  const len = pick(TRAIN_LENGTHS);
  const train = place(getTrain(len, pick(LIVERIES)), lane, z + len / 2);
  const topY = train.userData.topY;
  const o = addObstacle({ group: train, type: 'train', lane, z0: z, z1: z + len, y0: 0, y1: topY, topY, passed: false });
  if (withRamp) obstacles.push(makeRamp(lane, z - RAMP_LEN, topY));
  return o;
}
function makeOncomingTrain(lane, z) {
  const len = 30;
  const train = place(getTrain(len, 0), lane, z + len / 2);
  const topY = train.userData.topY;
  return addObstacle({ group: train, type: 'oncoming', lane, z0: z, z1: z + len, y0: 0, y1: topY, topY, passed: false, vel: -18, warned: false });
}

/* coins: saare ek hi draw call mein (InstancedMesh) */
const MAX_COINS = 420, coinFree = [], debrisFree = [];
let coinMesh = null;
function buildCoinMesh() {
  coinMesh = new THREE.InstancedMesh(coinGeo, MAT.coin, MAX_COINS);
  coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  coinMesh.frustumCulled = false; coinMesh.count = 0; scene.add(coinMesh);
}
function syncCoins() {
  let n = 0;
  for (const c of coinsArr) {
    if (c.taken || n >= MAX_COINS || c.mesh.position.z > G.z + 95 || c.mesh.position.z < G.z - 12) continue;
    c.mesh.updateMatrix();
    coinMesh.setMatrixAt(n++, c.mesh.matrix);
  }
  coinMesh.count = n;
  coinMesh.instanceMatrix.needsUpdate = true;
}
function spawnCoins(lane, z, n, y, arc) {
  for (let i = 0; i < n; i++) {
    const m = coinFree.pop() || new THREE.Object3D();
    m.rotation.set(Math.PI / 2, 0, 0);
    const yy = (y || 0.85) + (arc ? Math.sin((i / Math.max(1, n - 1)) * Math.PI) * 1.15 : 0);
    m.position.set(LANES[lane], yy, z + i * 1.7);
    coinsArr.push({ mesh: m, lane, z: m.position.z, y: yy, taken: false, vx: 0, vy: 0, vz: 0 });
  }
}
function debrisPiece() {
  return debrisFree.pop() || new THREE.Mesh(cachedGeo('unit', () => new THREE.BoxGeometry(1, 1, 1)), MAT.crate);
}
const POWER_TYPES = [
  { id: 'magnet', color: '#db2777', name: 'Coin Magnet', weight: 15 },
  { id: 'shield', color: '#0284c7', name: 'Shield', weight: 13 },
  { id: 'double', color: '#d97706', name: 'Double Coins', weight: 14 },
  { id: 'boost', color: '#06b6d4', name: 'Super Speed', weight: 12 },
  { id: 'sneakers', color: '#059669', name: 'Super Jump', weight: 14 },
  { id: 'jet', color: '#ef4444', name: 'Jetpack', weight: 14 },
  { id: 'star', color: '#facc15', name: 'Star', weight: 18 },
  { id: 'box', color: '#8b5cf6', name: 'Mystery Box', weight: 12 },
  { id: 'invinc', color: '#f59e0b', name: 'Invincibility', weight: 8 },
  { id: 'finder', color: '#22c55e', name: 'Treasure Finder', weight: 9 },
  { id: 'slowmo', color: '#38bdf8', name: 'Slow Motion', weight: 9 },
];
const JET_Y = 8.4, JET_TIME = 7;
const getPower = (type) => acquire('power' + type.id, () => world.buildPickup(type.id, type.color));
function weightedPower() {
  let r = Math.random() * POWER_TYPES.reduce((s, p) => s + p.weight, 0);
  return POWER_TYPES.find((p) => (r -= p.weight) <= 0) || POWER_TYPES[0];
}
function spawnPower(lane, z, id) {
  const type = id ? POWER_TYPES.find((p) => p.id === id) : weightedPower();
  // train ke andar item na aaye
  const blocked = (l) => obstacles.some((o) => o.lane === l && z > o.z0 - 3 && z < o.z1 + 3);
  if (blocked(lane)) lane = [0, 1, 2].find((l) => !blocked(l)) ?? lane;
  const g = getPower(type);
  g.traverse((o) => { if (o.isSprite) o.visible = !autoPhone(); }); // FPS: pickup glow Auto-phone par band
  g.position.set(LANES[lane], 1.15, z); g.rotation.set(0, 0, 0);
  scene.add(g);
  powers.push({ group: g, ring: g.getObjectByName('ring'), type, lane, z, taken: false });
}
function openMysteryBox() {
  const r = Math.random();
  if (r < 0.4) { const n = pick([20, 30, 50]); G.coins += n; toast('🎁 Mystery Box: 🪙 +' + n); }
  else if (r < 0.65) { const n = pick([500, 1000]) * (G.double > 0 ? 2 : 1); G.score += n; toast('🎁 Mystery Box: +' + n + ' points'); }
  else {
    const what = pick(['magnet', 'shield', 'double', 'sneakers', 'jet', 'boost']);
    toast('🎁 Mystery Box: ' + POWER_TYPES.find((p) => p.id === what).name);
    givePower(what);
  }
}
function givePower(id) {
  if (id === 'magnet') G.magnet = 9;
  if (id === 'shield') G.shield = 1;
  if (id === 'double') G.double = 11;
  if (id === 'sneakers') G.sneakers = 11;
  if (id === 'boost') { G.boost = 6; G.invuln = Math.max(G.invuln, 6); }
  if (id === 'star') { const n = 500 * (G.double > 0 ? 2 : 1); G.score += n; toast('⭐ Star bonus +' + n); }
  if (id === 'box') openMysteryBox();
  if (id === 'jet') startJet();
  if (id === 'invinc') { G.invuln = Math.max(G.invuln, 8); }
  if (id === 'finder') { G.finder = 25; toast('🧭 Treasure Finder: khazane par hari roshni dikhegi!'); }
  if (id === 'slowmo') { G.slowPickup = 6; toast('🐌 Slow Motion! Sab dheere chalega'); }
  ringPulse(G.x, G.y + 1.1, G.z, 0xa5f3fc);
}
/* power-up activation ring effect (pooled-ish, chhota) */
const _rings = [];
function ringPulse(x, y, z, color) {
  const m = new THREE.Mesh(cachedGeo('pulseRing', () => new THREE.TorusGeometry(0.7, 0.05, 8, 28)),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
  m.position.set(x, y, z); scene.add(m); _rings.push({ m, t: 0 });
}
function updateRings(dt) {
  for (let i = _rings.length - 1; i >= 0; i--) {
    const r = _rings[i]; r.t += dt;
    r.m.scale.setScalar(1 + r.t * 5); r.m.material.opacity = Math.max(0, 0.9 - r.t * 1.8);
    r.m.position.z = G.z; r.m.position.y = G.y + 1.1;
    if (r.t > 0.55) { scene.remove(r.m); r.m.material.dispose(); _rings.splice(i, 1); }
  }
}
function startJet() {
  G.jet = JET_TIME; G.sliding = 0; G.inputQueue.length = 0; G.fastFall = false; G.grounded = false; G.vy = 0;
  // hawa mein sikkon ki line, lane badal-badal kar
  let lane = G.lane;
  const end = G.z + G.speed * (JET_TIME - 1);
  for (let z = G.z + 14; z < end; z += 8 * 1.7) {
    spawnCoins(lane, z, 8, JET_Y + 0.95, false);
    lane = lane === 1 ? pick([0, 2]) : 1;
  }
}

// Khel shuru hone se pehle sab model bana kar GPU par daal do, taaki beech mein atke nahi.
function prewarm() {
  buildCoinMesh();
  const items = [getBarrier(), getCones(), getCrates(), getRamp(TRAIN_TOP), getTrain(30, 0)];
  for (let i = 0; i < world.SIGN_COUNT; i++) items.push(getSign(i));
  POWER_TYPES.forEach((t) => items.push(getPower(t)));
  const lazy = [];
  PLACES.forEach((p, i) => { [0, 1].forEach((v) => { lazy.push(() => release(acquire('seg' + i + '.' + v, () => world.buildSegment(i, v, false)))); }); });
  PLACES.forEach((p, i) => { lazy.push(() => release(acquire('seg' + i + '.0e', () => world.buildSegment(i, 0, true)))); });
  TRAIN_LENGTHS.forEach((l) => { LIVERIES.forEach((c) => { lazy.push(() => release(getTrain(l, c))); }); });
  if (!PHONE) lazy.forEach((f) => f()); else window.__lazyPrewarm = lazy; // phone: load tez, baaki menu ke baad idle mein
  const piece = debrisPiece();
  coinMesh.setMatrixAt(0, new THREE.Matrix4()); coinMesh.count = 1;
  const all = [...items, piece];
  all.forEach((o, i) => { o.position.set(0, 0, 20 + i); o.traverse((c) => { c.frustumCulled = false; }); scene.add(o); });
  const wasRain = rain.visible; rain.visible = true;
  camera.position.set(0, 4.7, -9.7); camera.lookAt(0, 1.4, 11);
  renderer.compile(scene, camera);
  renderer.render(scene, camera);
  rain.visible = wasRain;
  items.forEach((o) => { o.traverse((c) => { c.frustumCulled = true; }); release(o); });
  scene.remove(piece); debrisFree.push(piece);
  coinMesh.count = 0;
}

/* Spawn patterns — always leave a survivable path. */
function spawnPattern(z) {
  // QA: pehle 150m hamesha naram/tutorial — ek hi rukawat, saaf raasta,
  // koi full-width ya achanak band lane nahi. (z = track position, reset par 0)
  if (z < 80) {           // ~62m: side lane mein cones, beech saaf
    makeCones(0, z);
    spawnCoins(1, z - 4, 7, 0.85, false);
    return 34;
  }
  if (z < 114) {          // ~96m: beech mein jumpable barrier, dono side saaf
    makeBarrier(1, z);
    spawnCoins(1, z - 4.2, 5, 0.8, true);
    spawnCoins(0, z - 3, 5, 0.85, false);
    return 34;
  }
  if (z < 150) {          // ~130m: beech mein slideable sign, dono side saaf
    makeSign(1, z);
    spawnCoins(1, z - 2, 4, 0.55, false);
    spawnCoins(2, z - 3, 5, 0.85, false);
    return 36;
  }
  const lanes = [0, 1, 2];
  const free = pick(lanes);
  const others = lanes.filter((l) => l !== free);
  const roll = Math.random();
  const diff = clamp(G.distance / 2600, 0, 1);
  if (G.distance > 70 && Math.random() < 0.13) {
    // teeno lane mein seedhi sikke ki lines, kabhi ant mein chaabi wala box
    [0, 1, 2].forEach((l) => spawnCoins(l, z, 9, 0.85, false));
    if (Math.random() < 0.45) spawnPower(free, z + 19, 'box');
    return 44;
  }
  if (roll < 0.08 && G.distance > 420) {
    // moving / sinking bridge platform with coin line on top (jump on!)
    const bl = pick(lanes); makeBridge(bl, z);
    spawnCoins(bl, z + 2, 8, 2.05, false);
    others.filter((l) => l !== bl).forEach((l) => { if (Math.random() < 0.7) makeBarrier(l, z + rand(4, 12)); });
    return 58;
  }
  if (roll < 0.16 && G.distance > 160) {
    // parked train + ramp in one lane, jump/slide obstacles elsewhere
    const tl = pick(lanes);
    const o = makeParkedTrain(tl, z + 6, true);
    spawnCoins(tl, z + 9, 8, o.topY + 0.85, false);
    others.filter((l) => l !== tl).forEach((l) => { if (Math.random() < 0.8) (Math.random() < 0.5 ? makeBarrier : makeSign)(l, z + rand(2, 10)); });
    if (Math.random() < 0.7) spawnCoins(free === tl ? others[0] : free, z, 6, 0.85, false);
    return 56 + diff * 6;
  }
  if (roll < 0.30 && G.distance > 260) {
    // oncoming train — keep other lanes clear nearby, coins reward the brave lane next to it
    const tl = pick(lanes);
    makeOncomingTrain(tl, z + 115);
    const rewardLane = tl === 1 ? pick([0, 2]) : 1;
    spawnCoins(rewardLane, z + 6, 7, 0.85, false);
    return 70; // keep the track clear while the oncoming train passes
  }
  if (roll < 0.48) {
    others.forEach((l) => makeBarrier(l, z));
    spawnCoins(free, z - 3, 6, 0.85, false);
    if (Math.random() < 0.6) spawnCoins(pick(others), z - 4.2, 5, 0.8, true);
    return rand(30, 38) - diff * 3;
  }
  if (roll < 0.64) {
    others.forEach((l) => makeSign(l, z));
    spawnCoins(free, z - 3, 6, 0.85, false);
    spawnCoins(pick(others), z - 2, 4, 0.55, false);
    return rand(30, 38) - diff * 3;
  }
  if (roll < 0.80) {
    makeCrates(pick(others), z);
    makeCones(others[1], z + rand(-1, 1));
    spawnCoins(free, z - 3, 7, 0.85, false);
    return rand(29, 37) - diff * 3;
  }
  if (roll < 0.90 && G.distance > 300) {
    // rotating barrier arm: time it or take the free lane
    others.forEach((l) => makeSpinner(l, z));
    spawnCoins(free, z - 3, 6, 0.85, false);
    return rand(32, 40) - diff * 3;
  }
  if (roll < 0.96 && G.distance > 650) {
    // Phase 3: naye obstacles (district badhne par), free lane saaf
    const kind = pick(['rockfall','rolling','swing','ice','lava']);
    const mk = { rockfall: makeRockfall, rolling: makeRolling, swing: makeSwing, ice: makeIce, lava: makeLava }[kind];
    others.forEach((l) => mk(l, z + rand(-1.5, 1.5)));
    spawnCoins(free, z - 3, 6, 0.85, false);
    if (kind === 'lava') spawnCoins(pick(others), z - 4.2, 5, 0.8, true);
    return rand(34, 42) - diff * 3;
  }
  if (z < 215) { // shuruaat mein slalom nahi — seedha barrier pattern, free lane saaf
    others.forEach((l) => makeBarrier(l, z));
    spawnCoins(free, z - 3, 6, 0.85, false);
    return rand(32, 40);
  }
  // staggered slalom
  const order = lanes.sort(() => Math.random() - 0.5);
  order.forEach((l, i) => {
    if (i === 2 && Math.random() < 0.5) return;
    pick([makeBarrier, makeCones, makeSign])(l, z + i * 13);
  });
  spawnCoins(order[2], z + 14, 6, 0.85, false);
  return 50 - diff * 5;
}
function ensureSpawns() {
  while (nextSpawnZ < G.z + 190) nextSpawnZ += spawnPattern(nextSpawnZ);
  while (nextPowerZ < G.z + 190) { spawnPower(Math.floor(rand(0, 3)), nextPowerZ); nextPowerZ += rand(80, 140); }
}
function cleanupEntities() {
  const behind = G.z - 26;
  obstacles = obstacles.filter((o) => {
    if (o.z1 < behind) { release(o.group); return false; }
    return true;
  });
  coinsArr = coinsArr.filter((c) => {
    if (c.taken || c.mesh.position.z < behind) { coinFree.push(c.mesh); return false; }
    return true;
  });
  powers = powers.filter((p) => {
    if (p.taken || p.z < behind) { release(p.group); return false; }
    return true;
  });
}

/* ---------------- missions / achievements ---------------- */
const MISSIONS = [
  { id: 'm_coins1', name: 'Coin Collector', desc: 'Collect 250 coins total', stat: 'coins', target: 250, reward: 60 },
  { id: 'm_dist1', name: 'City Sprinter', desc: 'Run 2,000m total', stat: 'distance', target: 2000, reward: 80 },
  { id: 'm_jump', name: 'High Flyer', desc: 'Jump 60 times', stat: 'jumps', target: 60, reward: 50 },
  { id: 'm_slide', name: 'Low Rider', desc: 'Slide 40 times', stat: 'slides', target: 40, reward: 50 },
  { id: 'm_near', name: 'Daredevil', desc: '25 near misses', stat: 'nearMiss', target: 25, reward: 120 },
  { id: 'm_power', name: 'Power Hungry', desc: 'Grab 15 power-ups', stat: 'powerups', target: 15, reward: 100 },
  { id: 'm_coins2', name: 'Coin Tycoon', desc: 'Collect 1,500 coins total', stat: 'coins', target: 1500, reward: 250 },
  { id: 'm_dist2', name: 'Marathon Runner', desc: 'Run 10,000m total', stat: 'distance', target: 10000, reward: 300 },
];
function logReward(source, coins, diamonds) {
  save.rewardHistory = save.rewardHistory || [];
  save.rewardHistory.unshift({ source, coins: coins || 0, diamonds: diamonds || 0, date: new Date().toLocaleDateString() });
  save.rewardHistory = save.rewardHistory.slice(0, 50);
}
function grantReward(source, coins, diamonds) {
  if (coins) save.bank += coins;
  if (diamonds) save.diamonds = (save.diamonds || 0) + diamonds;
  logReward(source, coins, diamonds); persist(); refreshMenu();
}
const worldsUnlockedCount = () => { try { return STORY_WORLDS.filter((w, i) => storyUnlocked(i)).length; } catch (e) { return 1; } };
const ACHIEVEMENTS = [
  { id: 'a_first', name: 'First Run', desc: 'Pehli daud poori karo', tier: '🥉 Bronze', target: 1, val: () => save.stats.runs, reward: 50, dia: 0 },
  { id: 'a_coin_collector', name: 'Coin Collector', desc: '1,000 coins collect karo', tier: '🥉 Bronze', target: 1000, val: () => save.stats.coins, reward: 150, dia: 2 },
  { id: 'a_coin_master', name: 'Coin Master', desc: '10,000 coins collect karo', tier: '🥇 Gold', target: 10000, val: () => save.stats.coins, reward: 1000, dia: 15, outfit: 'sp_golden' },
  { id: 'a_long_runner', name: 'Long Runner', desc: 'Kul 5,000m daudo', tier: '🥉 Bronze', target: 5000, val: () => Math.floor(save.stats.distance), reward: 200, dia: 2 },
  { id: 'a_marathon', name: 'Marathon Lion', desc: 'Kul 20,000m daudo', tier: '🥈 Silver', target: 20000, val: () => Math.floor(save.stats.distance), reward: 600, dia: 8 },
  { id: 'a_jump_master', name: 'Jump Master', desc: '100 baar jump karo', tier: '🥈 Silver', target: 100, val: () => save.stats.jumps, reward: 300, dia: 3 },
  { id: 'a_survivor', name: 'Survivor', desc: 'Bina takraye daud poori karo', tier: '🥈 Silver', target: 1, val: () => save.stats.cleanRuns, reward: 250, dia: 3 },
  { id: 'a_speed', name: 'Speed Champion', desc: '40 speed tak pahuncho', tier: '🥇 Gold', target: 40, val: () => Math.floor(save.stats.maxSpeed || 0), reward: 500, dia: 5 },
  { id: 'a_boss_hunter', name: 'Boss Hunter', desc: 'Pehla boss harao', tier: '🥈 Silver', target: 1, val: () => save.stats.bossWins, reward: 400, dia: 5 },
  { id: 'a_boss_slayer', name: 'Boss Slayer', desc: '10 boss harao', tier: '💎 Diamond', target: 10, val: () => save.stats.bossWins, reward: 2000, dia: 30, outfit: 'sp_fire' },
  { id: 'a_explorer', name: 'Explorer', desc: '3 worlds unlock karo', tier: '🥈 Silver', target: 3, val: worldsUnlockedCount, reward: 400, dia: 5, outfit: 'sp_ice' },
  { id: 'a_world_traveler', name: 'World Traveler', desc: 'Saare 8 worlds unlock karo', tier: '🥇 Gold', target: 8, val: worldsUnlockedCount, reward: 1200, dia: 20, outfit: 'sp_jungle' },
  { id: 'a_mission_master', name: 'Mission Master', desc: '50 missions poore karo', tier: '🥇 Gold', target: 50, val: () => save.stats.missionsDone || 0, reward: 1000, dia: 15 },
  { id: 'a_power_expert', name: 'Power-up Expert', desc: '100 power-ups lo', tier: '🥈 Silver', target: 100, val: () => save.stats.powerups, reward: 500, dia: 5 },
  { id: 'a_racing_champ', name: 'Racing Champion', desc: '10 races jeeto', tier: '🥇 Gold', target: 10, val: () => save.raceWins || 0, reward: 1000, dia: 15 },
  { id: 'a_treasure', name: 'Treasure Hunter', desc: '20 treasure chests dhoondo', tier: '🥈 Silver', target: 20, val: () => save.stats.chests || 0, reward: 600, dia: 8 },
  { id: 'a_daily_player', name: 'Daily Player', desc: '7 din daily reward lo', tier: '🥉 Bronze', target: 7, val: () => (save.rewardCal && save.rewardCal.totalClaims) || 0, reward: 300, dia: 5 },
  { id: 'a_legendary', name: 'Legendary Lion', desc: 'Baaki saari 17 achievements unlock karo', tier: '💎 Diamond', target: 17, val: () => ACHIEVEMENTS.filter((x) => x.id !== 'a_legendary' && save.achievements.includes(x.id)).length, reward: 5000, dia: 100, outfit: 'sp_legendary' },
];
function checkAchievements() {
  ACHIEVEMENTS.forEach((a) => {
    if (!save.achievements.includes(a.id) && a.val() >= a.target) {
      save.achievements.push(a.id);
      if (a.outfit && !save.sheruOwned.includes(a.outfit)) save.sheruOwned.push(a.outfit);
      persist();
      toast('🏅 Achievement unlocked: ' + a.name + (a.outfit ? ' + outfit unlock!' : ' — Rewards mein claim karo'));
      AudioSys.fanfare();
    }
  });
}
/* ---------------- pro features: weekly / spin / trophies / records / ghost / chest / ambient ---------------- */
const WEEKLY_POOL = [
  { id: 'w_coins', name: 'Coin Rush', desc: 'Collect 400 coins this week', stat: 'coins', target: 400, reward: 200 },
  { id: 'w_dist', name: 'Long Runner', desc: 'Run 5,000m this week', stat: 'distance', target: 5000, reward: 250 },
  { id: 'w_jump', name: 'Jump Master', desc: 'Jump 80 times this week', stat: 'jumps', target: 80, reward: 150 },
  { id: 'w_slide', name: 'Slide Star', desc: 'Slide 50 times this week', stat: 'slides', target: 50, reward: 150 },
  { id: 'w_near', name: 'Daredevil Week', desc: '20 near misses this week', stat: 'nearMiss', target: 20, reward: 300 },
  { id: 'w_power', name: 'Power Week', desc: 'Grab 20 power-ups this week', stat: 'powerups', target: 20, reward: 200 },
  { id: 'w_runs', name: 'Run Machine', desc: 'Complete 10 runs this week', stat: 'runs', target: 10, reward: 250 },
  { id: 'w_boss', name: 'Boss Hunter', desc: 'Defeat 3 bosses this week', stat: 'bossWins', target: 3, reward: 500 },
  { id: 'w_coins2', name: 'Coin Tycoon Week', desc: 'Collect 5,000 coins this week', stat: 'coins', target: 5000, reward: 600 },
  { id: 'w_best', name: 'New Record Week', desc: 'Beat your personal best score', stat: 'best', target: 1, reward: 400 },
];
const weekKey = () => Math.floor(Date.now() / 604800000);
function ensureWeekly() {
  if (!save.weekly || save.weekly.week !== weekKey())
    save.weekly = { week: weekKey(), base: { ...save.stats, best: save.best }, claimed: [] };
  if (save.weekly.base.best === undefined) save.weekly.base.best = save.best;
  if (save.weekly.base.bossWins === undefined) save.weekly.base.bossWins = 0;
  return save.weekly;
}
function weeklyChallenges() {
  const k = weekKey(), out = [];
  for (let i = 0; i < 3; i++) out.push(WEEKLY_POOL[(k + i * 2) % WEEKLY_POOL.length]);
  return out;
}
const weeklyProgress = (w) => w.stat === 'best' ? (save.best > (ensureWeekly().base.best || 0) ? 1 : 0) : Math.max(0, Math.floor((save.stats[w.stat] || 0) - (ensureWeekly().base[w.stat] || 0)));
function weeklyHTML() {
  ensureWeekly();
  return '<h3 style="margin:18px 0 6px">📅 Weekly Challenges</h3>' + weeklyChallenges().map((w) => {
    const cur = Math.min(weeklyProgress(w), w.target), done = cur >= w.target, claimed = save.weekly.claimed.includes(w.id);
    return `<div class="row-item"><div class="grow"><div class="name">📅 ${w.name}</div>
      <div class="sub">${w.desc} — ${cur.toLocaleString()} / ${w.target.toLocaleString()}</div>
      <div class="progress"><div style="width:${(cur / w.target) * 100}%"></div></div></div>
      <button class="small-btn" data-weekly="${w.id}" ${(!done || claimed) ? 'disabled' : ''}>${claimed ? 'Claimed ✓' : 'Claim 🪙' + w.reward}</button></div>`;
  }).join('');
}
/* Daily missions: roz naye, 5 mission + sab poore karne par bonus */
const DAILY_MISSIONS = [
  { id: 'd_coins', name: 'Coin Collector', desc: 'Aaj 200 coins collect karo', stat: 'coins', target: 200, reward: 120 },
  { id: 'd_dist', name: 'Long Run', desc: 'Aaj 2,000m daudo', stat: 'distance', target: 2000, reward: 150 },
  { id: 'd_jump', name: 'Jump Star', desc: 'Aaj 30 baar jump karo', stat: 'jumps', target: 30, reward: 100 },
  { id: 'd_power', name: 'Power Grab', desc: 'Aaj 3 power-ups lo', stat: 'powerups', target: 3, reward: 100 },
  { id: 'd_clean', name: 'Clean Run', desc: 'Bina takraye 300m+ daud poori karo (menu/race/story se khatam karo)', stat: 'cleanRuns', target: 1, reward: 200 },
];
function ensureDaily() {
  const today = new Date().toDateString();
  if (!save.daily || save.daily.date !== today)
    save.daily = { date: today, base: { ...save.stats }, claimed: [], bonusClaimed: false };
  if (save.daily.base.cleanRuns === undefined) save.daily.base.cleanRuns = save.stats.cleanRuns || 0;
  return save.daily;
}
const dailyProgress = (m) => Math.max(0, Math.floor((save.stats[m.stat] || 0) - (ensureDaily().base[m.stat] || 0)));
function dailyHTML() {
  ensureDaily();
  const allDone = DAILY_MISSIONS.every((m) => dailyProgress(m) >= m.target);
  return '<h3 style="margin:4px 0 6px">🌞 Daily Missions (aaj ke)</h3>' + DAILY_MISSIONS.map((m) => {
    const cur = Math.min(dailyProgress(m), m.target), done = cur >= m.target, claimed = save.daily.claimed.includes(m.id);
    return `<div class="row-item"><div class="grow"><div class="name">🌞 ${m.name}</div>
      <div class="sub">${m.desc} — ${cur.toLocaleString()} / ${m.target.toLocaleString()}</div>
      <div class="progress"><div style="width:${(cur / m.target) * 100}%"></div></div></div>
      <button class="small-btn" data-daily="${m.id}" ${(!done || claimed) ? 'disabled' : ''}>${claimed ? 'Claimed ✓' : 'Claim 🪙' + m.reward}</button></div>`;
  }).join('') +
  `<div class="row-item"><div class="grow"><div class="name">🎁 All Daily Bonus</div><div class="sub">Saare 5 daily mission poore karo — 🪙300 + 💎5</div></div>
   <button class="small-btn" data-daily-bonus="1" ${(!allDone || save.daily.bonusClaimed) ? 'disabled' : ''}>${save.daily.bonusClaimed ? 'Claimed ✓' : 'Claim 🎁'}</button></div>`;
}
const TROPHIES = [
  { icon: '🥉', name: 'Bronze Runner', test: () => save.best >= 3000 },
  { icon: '🥈', name: 'Silver Sprinter', test: () => save.best >= 10000 },
  { icon: '🥇', name: 'Gold Champion', test: () => save.best >= 25000 },
  { icon: '🏆', name: 'Coin King', test: () => save.stats.coins >= 3000 },
  { icon: '👑', name: 'Marathon King', test: () => save.stats.distance >= 30000 },
  { icon: '💎', name: 'Diamond Legend', test: () => save.best >= 50000 },
];
function trophiesHTML() {
  return '<h3 style="margin:18px 0 6px">🏆 Trophy Collection</h3><div class="trophy-grid">' +
    TROPHIES.map((t) => { const got = t.test();
      return `<div class="trophy ${got ? 'got' : 'locked'}"><div class="trophy-icon">${got ? t.icon : '🔒'}</div><div>${t.name}</div></div>`; }).join('') + '</div>';
}
function recordsHTML() {
  const rows = (save.records || []).map((r, i) =>
    `<div class="row-item"><div class="grow"><div class="name">${['🥇','🥈','🥉'][i] || (i + 1) + '.'} ${r.score.toLocaleString()} points</div>
     <div class="sub">📏 ${r.dist.toLocaleString()}m · 🪙 ${r.coins} · ${r.date}</div></div></div>`).join('');
  return `<p class="muted">🏆 Personal best: <b>${save.best.toLocaleString()}</b> · Total runs: ${save.stats.runs} · Total distance: ${Math.floor(save.stats.distance).toLocaleString()}m</p>
    <h3 style="margin:12px 0 6px">📋 Top Runs (is phone par)</h3>` +
    (rows || '<p class="muted">Abhi koi record nahi — pehli daud lagao!</p>') +
    '<p class="muted">Global leaderboard ke liye online server chahiye, isliye ye list sirf tumhare phone ki hai.</p>';
}
const SPIN_PRIZES = [
  { label: '🪙50', coins: 50 }, { label: '🪙100', coins: 100 }, { label: '🎁250', coins: 250 },
  { label: '🪙75', coins: 75 }, { label: '💎500', coins: 500 }, { label: '🪙100', coins: 100 },
  { label: '🪙150', coins: 150 }, { label: '👑1000', coins: 1000 },
];
let spinAngle = 0, spinning = false;
function spinHTML() {
  const free = save.lastSpin !== new Date().toDateString();
  return `<div class="spin-wrap"><div class="spin-pointer">▼</div>
    <div id="spin-wheel" style="transform:rotate(${spinAngle}deg)">${SPIN_PRIZES.map((p, i) =>
      `<span style="transform:rotate(${i * 45 + 22.5}deg) translateY(-92px)">${p.label}</span>`).join('')}</div></div>
    <p class="muted" style="text-align:center">🪙 Balance: <b>${save.bank}</b> · ${free ? 'Aaj ka FREE spin ready hai!' : 'Extra spin: 🪙50'}</p>
    <button class="big-btn gold" id="btn-spin-go" style="width:100%">${free ? '🎡 FREE SPIN' : '🎡 SPIN (🪙50)'}</button>`;
}
function doSpin() {
  if (spinning) return;
  const today = new Date().toDateString(), free = save.lastSpin !== today;
  if (!free && save.bank < 50) { toast('🪙 Coins kam hain! Spin ke liye 🪙50 chahiye'); return; }
  if (!free) save.bank -= 50;
  save.lastSpin = today; persist(); spinning = true;
  const idx = Math.floor(Math.random() * SPIN_PRIZES.length);
  spinAngle += 360 * 6 + (360 - idx * 45 - 22.5) - (spinAngle % 360);
  const wheel = $('spin-wheel');
  if (wheel) wheel.style.transform = `rotate(${spinAngle}deg)`;
  AudioSys.power();
  setTimeout(() => {
    spinning = false;
    const prize = SPIN_PRIZES[idx];
    grantReward('🎡 Lucky Spin', prize.coins, 0);
    toast('🎡 Lucky Spin: +' + prize.coins + ' coins!');
    AudioSys.fanfare(); checkAchievements();
    openPanel('🎡 Lucky Spin', spinHTML(), panelReturn); wirePanel();
  }, 3400);
}
/* treasure chests */
let chests = [], chestBeacon = null;
function spawnChest(lane, z) {
  const g = new THREE.Group();
  g.add(box(0.95, 0.55, 0.7, MAT.crate, 0, 0.3, 0, true));
  const lid = box(1.0, 0.28, 0.74, MAT.barrier, 0, 0.68, 0); lid.rotation.x = -0.5; g.add(lid);
  g.add(box(0.2, 0.3, 0.1, MAT.coin, 0, 0.45, 0.38));
  g.position.set(LANES[lane], 0, z); scene.add(g);
  chests.push({ group: g, lane, z, taken: false });
}
function updateChests(dt, t) {
  while (nextChestZ < G.z + 190) { spawnChest(Math.floor(rand(0, 3)), nextChestZ); nextChestZ += rand(320, 520); }
  for (const c of chests) {
    if (c.taken) continue;
    c.group.rotation.y = Math.sin(t * 2 + c.z) * 0.25;
    c.group.position.y = Math.abs(Math.sin(t * 3 + c.z)) * 0.12;
    if (Math.abs(c.z - G.z) < 1.0 && Math.abs(G.x - LANES[c.lane]) < 1.05 && G.y < 2.0) {
      c.taken = true; scene.remove(c.group); save.stats.chests = (save.stats.chests || 0) + 1;
      const n = pick([60, 80, 100, 150]) * (G.double > 0 ? 2 : 1);
      G.coins += n; toast('🧰 Secret Treasure! 🪙 +' + n);
      burst(G.x, 1.1, G.z, 60, 0xfbbf24, 3, 4.5); AudioSys.fanfare();
    }
  }
  chests = chests.filter((c) => !c.taken && c.z > G.z - 26);
  // Treasure Finder: sabse paas wale khazane par hari roshni ka khamba
  if (G.finder > 0) {
    if (!chestBeacon) {
      chestBeacon = new THREE.Mesh(cachedGeo('beacon', () => new THREE.CylinderGeometry(0.55, 0.9, 16, 12, 1, true)),
        new THREE.MeshBasicMaterial({ color: 0x22ff88, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      scene.add(chestBeacon);
    }
    const near = chests.filter((c) => !c.taken && c.z > G.z - 4).sort((a, b) => a.z - b.z)[0];
    chestBeacon.visible = !!near;
    if (near) { chestBeacon.position.set(LANES[near.lane], 8, near.z); chestBeacon.material.opacity = 0.24 + Math.abs(Math.sin(t * 4)) * 0.2; }
  } else if (chestBeacon) chestBeacon.visible = false;
}
/* ghost runner (best-run replay, translucent) */
let ghostGroup = null;
function buildGhost() {
  const mat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.38, depthWrite: false });
  const g = new THREE.Group();
  const body = new THREE.Mesh(cachedGeo('ghostBody', () => new THREE.SphereGeometry(0.42, 12, 10)), mat);
  body.scale.set(0.85, 1.25, 0.7); body.position.y = 1.15; g.add(body);
  const head = new THREE.Mesh(cachedGeo('ghostHead', () => new THREE.SphereGeometry(0.34, 12, 10)), mat);
  head.position.y = 1.95; g.add(head);
  const mane = new THREE.Mesh(cachedGeo('ghostMane', () => new THREE.TorusGeometry(0.36, 0.16, 8, 16)), mat);
  mane.position.y = 1.95; g.add(mane);
  [-0.2, 0.2].forEach((x) => {
    const leg = new THREE.Mesh(cachedGeo('ghostLeg', () => new THREE.CylinderGeometry(0.11, 0.09, 0.85, 8)), mat);
    leg.position.set(x, 0.45, 0); leg.name = x < 0 ? 'legL' : 'legR'; g.add(leg);
    const arm = new THREE.Mesh(cachedGeo('ghostArm', () => new THREE.CylinderGeometry(0.09, 0.07, 0.75, 8)), mat);
    arm.position.set(x * 2.4, 1.2, 0); arm.name = x < 0 ? 'armL' : 'armR'; g.add(arm);
  });
  g.visible = false; scene.add(g); ghostGroup = g;
}
function updateGhost(dt, t) {
  if (!ghostGroup) buildGhost();
  const gh = save.ghost;
  if (G.state !== 'playing' || save.settings.ghost === false || !gh || !gh.samples || gh.samples.length < 2) {
    ghostGroup.visible = false; return;
  }
  const sm = gh.samples;
  while (G.ghostIdx < sm.length - 2 && sm[G.ghostIdx + 1][0] < G.runTime) G.ghostIdx++;
  const a = sm[G.ghostIdx], b = sm[Math.min(G.ghostIdx + 1, sm.length - 1)];
  const k = b[0] > a[0] ? clamp((G.runTime - a[0]) / (b[0] - a[0]), 0, 1) : 0;
  const gz = lerp(a[1], b[1], k);
  if (gz < G.z - 6 || gz > G.z + 55) { ghostGroup.visible = false; return; }
  ghostGroup.visible = true;
  ghostGroup.position.set(lerp(a[2], b[2], k), lerp(a[3], b[3], k) + Math.abs(Math.sin(t * 11)) * 0.07, gz);
  ghostGroup.rotation.set(a[4] ? 0.7 : 0.12, 0, 0);
  const sw = Math.sin(t * 11) * 0.75;
  ghostGroup.children.forEach((c) => {
    if (c.name === 'legL' || c.name === 'armR') c.rotation.x = sw;
    if (c.name === 'legR' || c.name === 'armL') c.rotation.x = -sw;
  });
}
/* ambient birds + waterfall + fish + tree monkeys */
let birds = null, waterfall = null, fishes = null, treeMonkeys = null;
function buildAmbient() {
  birds = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0x1f2937, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const b = new THREE.Group();
    [-1, 1].forEach((s) => {
      const w = new THREE.Mesh(cachedGeo('birdWing', () => new THREE.PlaneGeometry(0.85, 0.28)), mat);
      w.position.x = s * 0.42; w.name = s < 0 ? 'wl' : 'wr'; b.add(w);
    });
    b.userData = { ph: rand(0, 6.28), r: rand(14, 26), h: rand(9, 15), sp: rand(0.14, 0.24) };
    birds.add(b);
  }
  scene.add(birds);
  const tex = makeTex(128, 256, (g, w, h) => {
    g.fillStyle = '#7dd3fc'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (let i = 0; i < 26; i++) g.fillRect(Math.random() * w, Math.random() * h, 3, 34);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(2, 3);
  waterfall = new THREE.Mesh(new THREE.PlaneGeometry(7, 16),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }));
  waterfall.position.set(-16, 7, 80); waterfall.rotation.y = Math.PI / 2.6;
  scene.add(waterfall);
  // nadi mein uchhalti machhliyan (river place)
  fishes = new THREE.Group();
  const fishMat = new THREE.MeshLambertMaterial({ color: 0xf59e0b });
  const fishMat2 = new THREE.MeshLambertMaterial({ color: 0x38bdf8 });
  for (let i = 0; i < 6; i++) {
    const f = new THREE.Group();
    const body = new THREE.Mesh(cachedGeo('fishBody', () => new THREE.SphereGeometry(0.32, 8, 6)), i % 2 ? fishMat : fishMat2);
    body.scale.set(0.55, 0.8, 1.7); f.add(body);
    const tailF = new THREE.Mesh(cachedGeo('fishTail', () => new THREE.ConeGeometry(0.24, 0.45, 4)), i % 2 ? fishMat : fishMat2);
    tailF.position.z = -0.68; tailF.rotation.x = -Math.PI / 2; tailF.scale.x = 0.35; f.add(tailF);
    f.userData = { side: i % 2 ? 1 : -1, x: rand(11, 22), ph: rand(0, 6.28), sp: rand(0.5, 0.9), off: rand(0, 90) };
    fishes.add(f);
  }
  scene.add(fishes);
  // pedon par kudte bandar (forest / temple)
  treeMonkeys = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const m = buildAnimal('monkey', false);
    m.scale.setScalar(0.55);
    m.userData.tree = { side: i % 2 ? 1 : -1, ph: rand(0, 6.28), off: i * 34 + rand(0, 12) };
    treeMonkeys.add(m);
  }
  scene.add(treeMonkeys);
}
function updateAmbient(dt, t) {
  if (!birds) buildAmbient();
  const showBirds = save.settings.quality !== 'low' && rainAmount < 0.55 && WX.name !== 'stormy';
  birds.children.forEach((b, i) => { b.visible = !autoPhone() || i < 4; }); // FPS: aadhe panchhi
  birds.visible = showBirds;
  if (showBirds) birds.children.forEach((b) => {
    const u = b.userData, a = t * u.sp + u.ph;
    b.position.set(Math.cos(a) * u.r, u.h + Math.sin(t * 1.7 + u.ph) * 0.8, G.z + 42 + Math.sin(a) * u.r * 0.6);
    b.rotation.y = -a;
    const flap = Math.sin(t * 9 + u.ph * 3) * 0.65;
    b.children.forEach((w) => { w.rotation.z = (w.name === 'wl' ? 1 : -1) * flap; });
  });
  const wet = currentPlace === 1 || currentPlace === 6; // forest / river
  waterfall.visible = wet;
  if (wet) {
    waterfall.position.z = G.z + 78;
    waterfall.material.map.offset.y -= dt * 0.9;
  }
  const lowQ = save.settings.quality === 'low';
  fishes.visible = !lowQ && currentPlace === 6; fishes.children.forEach((f, i) => { if (autoPhone() && i >= 3) f.visible = false; });
  if (fishes.visible) fishes.children.forEach((f) => {
    const u = f.userData, cyc = (t * u.sp + u.ph) % 1; // 0..1 uchhaal ka chakkar
    const jump = Math.sin(cyc * Math.PI);
    f.position.set(u.side * u.x, -3.35 + jump * 1.9, G.z + 14 + ((u.off + t * 2) % 95));
    f.rotation.x = (0.5 - cyc) * 1.5;
    f.rotation.y = u.side > 0 ? 0.25 : -0.25;
    f.visible = cyc > 0.04 && cyc < 0.96 && !(autoPhone() && fishes.children.indexOf(f) >= 3);
  });
  treeMonkeys.visible = !lowQ && (currentPlace === 1 || currentPlace === 9); treeMonkeys.children.forEach((m, i) => { m.visible = !(autoPhone() && i >= 2); });
  if (treeMonkeys.visible) treeMonkeys.children.forEach((m) => {
    const u = m.userData.tree;
    const hop = Math.abs(Math.sin(t * 2.6 + u.ph));
    m.position.set(u.side * (7.6 + Math.sin(t * 0.7 + u.ph) * 1.1), 3.1 + hop * 0.85, G.z + 16 + ((u.off + t * 1.5) % 85));
    m.rotation.y = u.side > 0 ? -0.7 : 0.7;
    m.userData.legs.forEach((l, j) => { l.rotation.x = Math.sin(t * 7 + u.ph + (j % 2) * Math.PI) * 0.7; });
    m.userData.tail.rotation.z = Math.sin(t * 4 + u.ph) * 0.6;
  });
}


/* ---------------- Rewards Center: 30-day calendar / achievements / leaderboard / history ---------------- */
const CAL_REWARDS = Array.from({ length: 30 }, (_, i) => {
  const d = i + 1;
  if (d === 7) return { coins: 700, dia: 10, label: '🎁 Bada Reward' };
  if (d === 14) return { coins: 1200, dia: 20, label: '🎁 Bada Reward' };
  if (d === 21) return { coins: 1800, dia: 30, label: '🎁 Bada Reward' };
  if (d === 30) return { coins: 3000, dia: 60, label: '👑 MEGA Reward' };
  return { coins: 100 + d * 20, dia: d % 5 === 0 ? 3 : 0, label: '' };
});
const rewardsState = { tab: 'daily', lb: 'score' };
const dateKey = (dt) => dt.getFullYear() + '-' + (dt.getMonth() + 1) + '-' + dt.getDate();
function calState() {
  if (!save.rewardCal) save.rewardCal = { day: 0, lastClaim: '', streak: 0, totalClaims: 0 };
  return save.rewardCal;
}
function calClaimedToday() { return calState().lastClaim === dateKey(new Date()) || save.lastDaily === new Date().toDateString(); }
function rewardsHTML() {
  const tabs = [['daily', '🎁 Daily'], ['ach', '🏅 Achievements'], ['lb', '🏆 Leaderboard'], ['hist', '🧾 History']];
  let html = '<div class="rew-tabs">' + tabs.map(([id, label]) =>
    `<button class="shop-tab ${rewardsState.tab === id ? 'active' : ''}" data-rew-tab="${id}">${label}</button>`).join('') + '</div>';
  html += `<p class="muted">🪙 <b>${save.bank.toLocaleString()}</b> coins · 💎 <b>${save.diamonds || 0}</b> diamonds</p>`;
  if (rewardsState.tab === 'daily') {
    const cal = calState(), claimed = calClaimedToday();
    const nextDay = cal.day >= 30 ? 1 : cal.day + 1;
    const r = CAL_REWARDS[nextDay - 1];
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    const ms = midnight - Date.now(), hh = Math.floor(ms / 3600000), mm = Math.floor(ms % 3600000 / 60000);
    html += `<h3 style="margin:8px 0 4px">📅 30-Day Daily Rewards</h3>
      <p class="muted">🔥 Streak: <b>${cal.streak || 0} din</b> · Din miss ho jaye to progress nahi ghatega, agla din wahi se milega.</p>
      <div class="cal-grid">` + CAL_REWARDS.map((rw, i) => {
        const d = i + 1, done = d <= cal.day, isNext = d === nextDay && !claimed;
        return `<div class="cal-day ${done ? 'done' : ''} ${isNext ? 'next' : ''} ${[7,14,21,30].includes(d) ? 'big' : ''}">
          <div class="cal-num">${done ? '✅' : 'Day ' + d}</div><div>🪙${rw.coins}</div>${rw.dia ? `<div>💎${rw.dia}</div>` : ''}${rw.label ? `<div class="cal-label">${rw.label}</div>` : ''}</div>`;
      }).join('') + `</div>
      <button class="big-btn gold" id="btn-cal-claim" style="width:100%" ${claimed ? 'disabled' : ''}>${claimed ? '✅ Aaj ka reward mil gaya — agla ' + hh + 'h ' + mm + 'm mein' : '🎁 Day ' + nextDay + ' Claim karo: 🪙' + r.coins + (r.dia ? ' + 💎' + r.dia : '')}</button>
      <div id="cal-confetti"></div>`;
  } else if (rewardsState.tab === 'ach') {
    html += '<h3 style="margin:8px 0 4px">🏅 Achievements (' + save.achievements.length + '/18)</h3>' + ACHIEVEMENTS.map((a) => {
      const got = save.achievements.includes(a.id), claimed = (save.achClaimed || []).includes(a.id);
      const cur = Math.min(Math.floor(a.val()), a.target);
      return `<div class="row-item"><div class="grow"><div class="name">${got ? '🏅' : '🔒'} ${a.name} <span class="sub">${a.tier}</span></div>
        <div class="sub">${a.desc} — ${cur.toLocaleString()} / ${a.target.toLocaleString()} · Reward 🪙${a.reward}${a.dia ? ' + 💎' + a.dia : ''}${a.outfit ? ' + outfit' : ''}</div>
        <div class="progress"><div style="width:${(cur / a.target) * 100}%"></div></div></div>
        <button class="small-btn" data-ach-claim="${a.id}" ${(!got || claimed) ? 'disabled' : ''}>${claimed ? 'Claimed ✓' : got ? 'Claim 🎁' : 'Locked'}</button></div>`;
    }).join('');
  } else if (rewardsState.tab === 'lb') {
    const lbTabs = [['score', '🏆 Score'], ['dist', '📏 Distance'], ['coins', '🪙 Coins'], ['boss', '🐊 Boss'], ['weekly', '📅 Weekly']];
    html += '<div class="rew-tabs">' + lbTabs.map(([id, label]) =>
      `<button class="shop-tab ${rewardsState.lb === id ? 'active' : ''}" data-lb-tab="${id}">${label}</button>`).join('') + '</div>';
    let rows = [];
    const recs = (save.records || []).slice();
    if (rewardsState.lb === 'score') rows = recs.sort((a, b) => b.score - a.score).map((r) => ({ v: r.score.toLocaleString() + ' points', sub: '📏 ' + r.dist.toLocaleString() + 'm · ' + r.date }));
    else if (rewardsState.lb === 'dist') rows = recs.sort((a, b) => b.dist - a.dist).map((r) => ({ v: r.dist.toLocaleString() + 'm', sub: '🏆 ' + r.score.toLocaleString() + ' · ' + r.date }));
    else if (rewardsState.lb === 'coins') rows = recs.sort((a, b) => b.coins - a.coins).map((r) => ({ v: '🪙 ' + r.coins.toLocaleString(), sub: '📏 ' + r.dist.toLocaleString() + 'm · ' + r.date }));
    else if (rewardsState.lb === 'boss') rows = [{ v: '🐊 ' + (save.stats.bossWins || 0) + ' boss jeete', sub: 'Tumhari kul boss jeet' }];
    else rows = recs.filter((r) => r.ts && Date.now() - r.ts < 604800000).sort((a, b) => b.score - a.score)
      .map((r) => ({ v: r.score.toLocaleString() + ' points', sub: 'Is hafte · ' + r.date }));
    html += '<h3 style="margin:8px 0 4px">🏆 Local Leaderboard (is phone par)</h3>' +
      (rows.length ? rows.slice(0, 10).map((r, i) =>
        `<div class="row-item lb-row ${i === 0 ? 'lb-gold' : i === 1 ? 'lb-silver' : i === 2 ? 'lb-bronze' : ''}"><div class="grow">
          <div class="name">${['🥇','🥈','🥉'][i] || (i + 1) + '.'} Sheru Bhai (Tum) — ${r.v}</div><div class="sub">${r.sub}</div></div>
          <div>#${i + 1}</div></div>`).join('')
        : '<p class="muted">Abhi koi record nahi — pehli daud lagao!</p>') +
      `<p class="muted">🌐 Global leaderboard ke liye online server/backend chahiye, isliye ye list sirf tumhare phone ki hai — koi nakli online player nahi dikhaya gaya.</p>
       <button class="menu-btn wide" id="btn-lb-refresh">🔄 Refresh</button>`;
  } else {
    const hist = save.rewardHistory || [];
    html += '<h3 style="margin:8px 0 4px">🧾 Reward History (aakhri 50)</h3>' +
      (hist.length ? hist.map((h) => `<div class="row-item"><div class="grow"><div class="name">${h.source}</div>
        <div class="sub">${h.date}</div></div><div>${h.coins ? '🪙 +' + h.coins.toLocaleString() : ''}${h.diamonds ? ' 💎 +' + h.diamonds : ''}</div></div>`).join('')
        : '<p class="muted">Abhi koi reward history nahi hai.</p>');
  }
  return html;
}
function openRewards(tab) {
  if (tab) rewardsState.tab = tab;
  openPanel('🎁 Rewards Center', rewardsHTML(), 'menu'); wirePanel();
}
function claimCalendar() {
  if (calClaimedToday()) return;
  const cal = calState(), today = new Date(), yesterday = new Date(Date.now() - 86400000);
  cal.streak = cal.lastClaim === dateKey(yesterday) ? (cal.streak || 0) + 1 : 1;
  cal.day = cal.day >= 30 ? 1 : cal.day + 1;
  cal.lastClaim = dateKey(today); cal.totalClaims = (cal.totalClaims || 0) + 1;
  save.lastDaily = today.toDateString();
  const r = CAL_REWARDS[cal.day - 1];
  grantReward('📅 Daily Calendar Day ' + cal.day, r.coins, r.dia);
  AudioSys.fanfare(); checkAchievements();
  const box = $('cal-confetti');
  if (box) box.innerHTML = Array.from({ length: 28 }, (_, i) =>
    `<span class="confetti" style="left:${(i * 37) % 100}%;animation-delay:${(i % 7) * 0.09}s;background:${['#fbbf24','#38bdf8','#f472b6','#a3e635','#a78bfa'][i % 5]}">${i % 4 === 0 ? '🪙' : ''}</span>`).join('');
  toast('🎁 Day ' + cal.day + ' reward: +🪙' + r.coins + (r.dia ? ' +💎' + r.dia : ''));
  setTimeout(() => openRewards('daily'), 1100);
}

/* ---------------- UI panels ---------------- */
let panelReturn = 'menu';
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }
function refreshMenu() {
  $('menu-coins').textContent = save.bank;
  const md=$('menu-diamonds'); if(md) md.textContent = save.diamonds||0;
  $('menu-best').textContent = save.best.toLocaleString();
  const today = new Date().toDateString();
  const daily = $('btn-daily');
  const calClaimed = (save.rewardCal && save.rewardCal.lastClaim === today) || save.lastDaily === today;
  daily.disabled = false;
  daily.textContent = calClaimed ? '🎁 Daily Claimed ✓' : '🎁 Daily Reward Ready!';
  $('menu-achievements').textContent = '🏅 Achievements: ' + save.achievements.length + ' / ' + ACHIEVEMENTS.length +
    (save.achievements.length ? ' — ' + ACHIEVEMENTS.filter((a) => save.achievements.includes(a.id)).map((a) => a.name).join(' · ') : '');
}
function openPanel(title, html, from) {
  if (!shopState.open) $('panel-wrap').classList.remove('shop-mode');
  panelReturn = from || 'menu';
  $('panel-title').textContent = title;
  $('panel-body').innerHTML = html;
  hide('menu'); hide('pause'); show('panel-wrap');
}
function closePanel() {
  closeShop(true);
  hide('panel-wrap');
  if (panelReturn === 'pause' && G.state === 'paused') show('pause');
  else if (G.state === 'menu') { show('menu'); refreshMenu(); }
}
function missionsHTML() {
  let html = dailyHTML() + '<h3 style="margin:18px 0 6px">🎯 Lifetime Missions</h3>' + MISSIONS.map((m) => {
    const cur = Math.min(Math.floor(save.stats[m.stat] || 0), m.target);
    const done = cur >= m.target;
    const claimed = save.missionsClaimed.includes(m.id);
    return `<div class="row-item"><div class="grow"><div class="name">🎯 ${m.name}</div>
      <div class="sub">${m.desc} — ${cur.toLocaleString()} / ${m.target.toLocaleString()}</div>
      <div class="progress"><div style="width:${(cur / m.target) * 100}%"></div></div></div>
      <button class="small-btn" data-claim="${m.id}" ${(!done || claimed) ? 'disabled' : ''}>${claimed ? 'Claimed ✓' : 'Claim 🪙' + m.reward}</button></div>`;
  }).join('');
  html += '<h3 style="margin:18px 0 6px">🏅 Achievements (' + save.achievements.length + '/18)</h3>' + ACHIEVEMENTS.map((a) => {
    const got = save.achievements.includes(a.id); const cur = Math.min(Math.floor(a.val()), a.target);
    return `<div class="row-item"><div class="grow"><div class="name">${got ? '🏅' : '🔒'} ${a.name} <span class="sub">${a.tier}</span></div>
      <div class="sub">${a.desc} — ${cur.toLocaleString()} / ${a.target.toLocaleString()}</div>
      <div class="progress"><div style="width:${(cur / a.target) * 100}%"></div></div></div><div>${got ? 'Unlocked' : 'Locked'}</div></div>`;
  }).join('');
  html += weeklyHTML() + trophiesHTML();
  return html;
}
function shopOwned(id) {
  const it = shopItemById(id);
  return !it || it.price === 0 || save.sheruOwned.includes(id);
}
function shopEquippedId(slot) { return save.sheruEquipped[slot] || null; }
const hexCss = (c) => '#' + (c === undefined || c === null ? 0x334155 : c).toString(16).padStart(6, '0');
// Coloured disc behind the emoji so the icon colour matches the item name
// (e.g. red disc + 👕 for Red T-Shirt, blue disc + 👖 for Blue Jeans).
function shopIconHTML(icon, color, color2) {
  const c1 = hexCss(color), c2 = hexCss(color2 !== undefined ? color2 : color);
  return `<div class="shop-icon" style="background:linear-gradient(135deg,${c1},${c2})"><span class="shop-icon-disc" style="background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.55),${c1} 62%,${c2})">${icon}</span></div>`;
}
const SPECIAL_COLORS = { sp_police: 0x1e3a8a, sp_hero: 0x2563eb, sp_racing: 0x06b6d4, sp_football: 0xdc2626, sp_business: 0x1f2937, sp_street: 0x7c3aed, sp_royal: 0xf59e0b, sp_ninja: 0x111827, sp_golden: 0xfbbf24, sp_ice: 0x7dd3fc, sp_fire: 0xef4444, sp_jungle: 0x16a34a, sp_legendary: 0xa855f7 };
function shopHTML() {
  const cat = shopState.cat;
  const preview = shopState.preview || save.sheruEquipped;
  const sel = shopState.selected;
  let html = `<div class="shop-top">
      <div class="shop-coins">🪙 <b>${save.bank.toLocaleString()}</b></div>
      <div class="shop-views">
        <button class="view-btn" data-view="front">Front</button>
        <button class="view-btn" data-view="side">Side</button>
        <button class="view-btn" data-view="back">Back</button>
      </div>
    </div>
    <p class="muted shop-hint">👆 Upar Sheru Bhai ko drag karke ghumao (360°) · Item tap karo = preview, phir Buy / Equip</p>
    <div class="shop-tabs">` +
    SHOP_CATS.map(([id, label]) =>
      `<button class="shop-tab ${cat === id ? 'active' : ''}" data-cat="${id}">${label}</button>`).join('') +
    `</div>`;
  if (cat === 'suits') {
    html += `<p class="muted" style="margin:8px 2px">Sheru ke suit ka rang badlo (classic = original white suit).</p><div class="shop-grid">` +
      OUTFITS.map((o) => {
        const owned = save.owned.includes(o.id);
        const active = save.outfit === o.id;
        const cant = !owned && !active && save.bank < o.price;
        return `<div class="shop-card ${active ? 'equipped' : ''} ${cant ? 'locked' : ''}" data-outfit-card="${o.id}">
          ${shopIconHTML('🤵', o.jacket, o.cap)}
          <div class="shop-name">${o.name}</div>
          <div class="shop-price">${active ? 'Equipped ✓' : owned ? 'Owned' : (cant ? '🔒 ' : '') + '🪙 ' + o.price}</div>
          <button class="small-btn ${active ? 'blue' : ''} ${cant ? 'cant-afford' : ''}" data-outfit="${o.id}" ${active ? 'disabled' : ''}>${active ? 'Equipped ✓' : owned ? 'Equip' : cant ? '🔒 Buy' : 'Buy'}</button></div>`;
      }).join('') + `</div>`;
    return html;
  }
  if (cat === 'special') {
    html += `<div class="shop-grid ${sel ? 'has-preview' : ''}">` + SPECIAL_OUTFITS.map((sp) => {
      const owned = save.sheruOwned.includes(sp.id);
      const equipped = Object.entries(sp.preset).every(([slot, id]) => save.sheruEquipped[slot] === id);
      const isSel = sel && sel.kind === 'special' && sel.id === sp.id;
      const achLocked = sp.lockAch && !owned; const cant = achLocked || (!owned && save.bank < sp.price);
      return `<div class="shop-card ${equipped ? 'equipped' : ''} ${isSel ? 'selected' : ''} ${cant ? 'locked' : ''}" data-special="${sp.id}">
        ${shopIconHTML(sp.icon, SPECIAL_COLORS[sp.id] || 0x334155)}
        <div class="shop-name">${sp.name}</div>
        <div class="shop-price">${equipped ? 'Equipped ✓' : owned ? 'Owned' : achLocked ? '🔒 Achievement se unlock' : (cant ? '🔒 ' : '') + '🪙 ' + sp.price.toLocaleString()}</div>
        <button class="small-btn ${equipped ? 'blue' : ''} ${cant ? 'cant-afford' : ''}" data-special-buy="${sp.id}" ${equipped ? 'disabled' : ''}>${equipped ? 'Equipped ✓' : owned ? 'Equip' : achLocked ? '🔒 Locked' : cant ? '🔒 Buy' : 'Buy'}</button></div>`;
    }).join('') + `</div>`;
  } else {
    html += `<div class="shop-grid ${sel ? 'has-preview' : ''}">` + SHOP_ITEMS.filter((it) => it.cat === cat).map((it) => {
      const owned = shopOwned(it.id);
      const equipped = shopEquippedId(it.slot) === it.id || (it.style === 'none' && !shopEquippedId(it.slot));
      const previewing = preview[it.slot] === it.id;
      const cant = !owned && !equipped && save.bank < it.price;
      return `<div class="shop-card ${equipped ? 'equipped' : ''} ${previewing && !equipped ? 'selected' : ''} ${cant ? 'locked' : ''}" data-item="${it.id}">
        ${shopIconHTML(it.icon, it.color !== undefined ? it.color : 0xf8fafc, it.color2)}
        <div class="shop-name">${it.name}</div>
        <div class="shop-price">${equipped ? 'Equipped ✓' : owned ? (it.price === 0 ? 'Free' : 'Owned') : (cant ? '🔒 ' : '') + '🪙 ' + it.price.toLocaleString()}</div>
        <button class="small-btn ${equipped ? 'blue' : ''} ${cant ? 'cant-afford' : ''}" data-item-buy="${it.id}" ${equipped ? 'disabled' : ''}>${equipped ? 'Equipped ✓' : owned ? 'Equip' : cant ? '🔒 Buy' : 'Buy'}</button></div>`;
    }).join('') + `</div>`;
  }
  if (sel) {
    const name = sel.kind === 'special'
      ? (SPECIAL_OUTFITS.find((x) => x.id === sel.id) || {}).name
      : (shopItemById(sel.id) || {}).name;
    const price = sel.kind === 'special'
      ? (SPECIAL_OUTFITS.find((x) => x.id === sel.id) || {}).price
      : (shopItemById(sel.id) || {}).price;
    const owned = sel.kind === 'special' ? save.sheruOwned.includes(sel.id) : shopOwned(sel.id);
    const cant = !owned && save.bank < (price || 0);
    html += `<div class="shop-preview-bar"><span>👀 Preview: <b>${name || ''}</b>${owned ? '' : ' · ' + (cant ? '🔒 ' : '') + '🪙 ' + (price || 0).toLocaleString()}</span>
      <button class="small-btn ${cant ? 'cant-afford' : ''}" id="shop-preview-action">${owned ? 'Equip' : cant ? '🔒 Buy & Equip' : 'Buy & Equip'}</button></div>`;
  }
  return html;
}
function refreshShop() {
  $('panel-title').textContent = '🦁 Sheru Fashion Store';
  $('panel-body').innerHTML = shopHTML();
  wirePanel();
  const activeTab = $('panel-body').querySelector('.shop-tab.active');
  if (activeTab) activeTab.scrollIntoView({ block: 'nearest', inline: 'center' });
}
function openShop() {
  shopState.open = true;
  shopState.preview = { ...save.sheruEquipped };
  shopState.selected = null;
  shopState.rotY = Math.PI + 0.18; shopState.rotTarget = shopState.rotY;
  $('panel-wrap').classList.add('shop-mode');
  openPanel('🦁 Sheru Fashion Store', shopHTML(), 'menu');
  wirePanel();
}
function closeShop(revert) {
  if (!shopState.open) return;
  shopState.open = false;
  shopState.preview = null;
  shopState.selected = null;
  $('panel-wrap').classList.remove('shop-mode');
  if (revert) applySheruClothes(save.sheruEquipped);
}
function shopPreviewItem(it) {
  if (!shopState.preview) shopState.preview = { ...save.sheruEquipped };
  if (it.style === 'none') delete shopState.preview[it.slot];
  else shopState.preview[it.slot] = it.id;
  shopState.selected = { kind: 'item', id: it.id };
  applySheruClothes(shopState.preview);
  AudioSys.click();
  refreshShop();
}
function shopBuyItem(it) {
  if (!shopOwned(it.id)) {
    if (save.bank < it.price) { toast('🪙 Coins kam hain! Chahiye 🪙' + it.price.toLocaleString() + ' — aur coins collect karo'); AudioSys.click(); return; }
    save.bank -= it.price; save.sheruOwned.push(it.id);
    toast('🎉 Kharida: ' + it.name);
  }
  if (it.style === 'none') delete save.sheruEquipped[it.slot];
  else save.sheruEquipped[it.slot] = it.id;
  shopState.preview = { ...save.sheruEquipped };
  persist(); applySheruClothes(save.sheruEquipped); AudioSys.power();
  refreshShop();
}
function shopPreviewSpecial(sp) {
  shopState.preview = { ...save.sheruEquipped, ...sp.preset };
  shopState.selected = { kind: 'special', id: sp.id };
  applySheruClothes(shopState.preview);
  AudioSys.click();
  refreshShop();
}
function shopBuySpecial(sp) {
  if (sp.lockAch && !save.sheruOwned.includes(sp.id)) { toast('🔒 Ye outfit achievement se unlock hoga — Rewards Center mein dekho'); AudioSys.click(); return; }
  if (!save.sheruOwned.includes(sp.id)) {
    if (save.bank < sp.price) { toast('🪙 Coins kam hain! Chahiye 🪙' + sp.price.toLocaleString() + ' — aur coins collect karo'); AudioSys.click(); return; }
    save.bank -= sp.price; save.sheruOwned.push(sp.id);
    toast('🎉 Kharida: ' + sp.name);
  }
  Object.assign(save.sheruEquipped, sp.preset);
  shopState.preview = { ...save.sheruEquipped };
  persist(); applySheruClothes(save.sheruEquipped); AudioSys.power();
  refreshShop();
}
function settingsHTML() {
  const s = save.settings;
  return `
  <div class="setting-row"><label>🎵 Music volume</label><input type="range" id="set-music" min="0" max="100" value="${Math.round(s.music * 100)}"></div>
  <div class="setting-row"><label>🔊 Sound effects</label><input type="range" id="set-sfx" min="0" max="100" value="${Math.round(s.sfx * 100)}"></div>
  <div class="setting-row"><label>🎨 Graphics quality</label>
    <select id="set-quality">
      <option value="auto" ${s.quality === 'auto' ? 'selected' : ''}>Auto (smooth)</option>
      <option value="low" ${s.quality === 'low' ? 'selected' : ''}>Low (fastest)</option>
      <option value="medium" ${s.quality === 'medium' ? 'selected' : ''}>Medium</option>
      <option value="high" ${s.quality === 'high' ? 'selected' : ''}>High (best)</option>
    </select></div>
  <div class="setting-row"><label>📷 Camera shake</label><button class="toggle" id="set-shake">${s.shake ? 'ON' : 'OFF'}</button></div>
  <div class="setting-row"><label>👻 Ghost runner (best run)</label><button class="toggle" id="set-ghost">${s.ghost !== false ? 'ON' : 'OFF'}</button></div>
  <div class="setting-row"><label>🎥 Camera mode</label><select id="set-camera">
    <option value="follow" ${s.camera==='follow'?'selected':''}>Follow (normal)</option>
    <option value="front" ${s.camera==='front'?'selected':''}>Front view</option>
    <option value="side" ${s.camera==='side'?'selected':''}>Side cinematic</option>
    <option value="auto" ${s.camera==='auto'?'selected':''}>High-speed auto</option></select></div>
  <div class="setting-row"><label>📊 FPS counter (testing)</label><button class="toggle" id="set-fps">${s.fps ? 'ON' : 'OFF'}</button></div>
  <p class="muted">Auto quality keeps the game smooth by lowering resolution if your phone slows down. Low = shadows, weather particles aur wildlife band, sabse tez.</p>`;
}
function howtoHTML() {
  return `<div class="keys">
    <span>👆 Tap</span><span>Tap anywhere to play — Sheru Bhai runs, the crocodile chases!</span>
    <span>👉 Swipe ◀ ▶</span><span>Swipe left / right on the screen to switch lane</span>
    <span>👆 Swipe ▲</span><span>Swipe up to jump over barriers &amp; cones</span>
    <span>👇 Swipe ▼</span><span>Swipe down to slide under signs</span>
    <span><kbd>◀</kbd><kbd>▶</kbd><kbd>▲</kbd><kbd>▼</kbd></span><span>Desktop: arrow keys / WASD / mouse drag also work</span>
    <span>🐊</span><span>Crash and the crocodile will catch Sheru — revive to escape!</span>
    <span><kbd>P</kbd> / <kbd>Esc</kbd></span><span>Pause</span>
    <span>🪙</span><span>Collect coins — magnet pulls them in</span>
    <span>🛡 ⚡ 🧲 👟</span><span>Shield, 2× score, magnet &amp; super sneakers</span>
    <span>🚆</span><span>Run up ramps onto train roofs for coin lines. Watch for oncoming headlights!</span>
    <span>🚀 ⭐ 🎁</span><span>Jetpack se udo, Star se bonus, chaabi wale Mystery Box se surprise</span>
    <span>🌍</span><span>Har thodi door par nayi location: pahad, jungle, sheher, galiyan, gufa, registan, nadi, station</span>
    <span>🏁</span><span>Reach each district goal to clear it and change the time of day &amp; weather</span>
  </div>`;
}
function wirePanel() {
  $('panel-body').querySelectorAll('[data-rew-tab]').forEach((b) => b.onclick = () => { rewardsState.tab = b.dataset.rewTab; AudioSys.click(); openRewards(); });
  $('panel-body').querySelectorAll('[data-lb-tab]').forEach((b) => b.onclick = () => { rewardsState.lb = b.dataset.lbTab; AudioSys.click(); openRewards('lb'); });
  const calBtn = $('btn-cal-claim'); if (calBtn) calBtn.onclick = claimCalendar;
  const lbRef = $('btn-lb-refresh'); if (lbRef) lbRef.onclick = () => { AudioSys.click(); openRewards('lb'); toast('🔄 Leaderboard refresh ho gaya'); };
  $('panel-body').querySelectorAll('[data-ach-claim]').forEach((b) => b.onclick = () => {
    const a = ACHIEVEMENTS.find((x) => x.id === b.dataset.achClaim);
    if (!a || !save.achievements.includes(a.id) || (save.achClaimed || []).includes(a.id)) return;
    save.achClaimed.push(a.id);
    grantReward('🏅 Achievement: ' + a.name, a.reward, a.dia);
    AudioSys.fanfare(); toast('🏅 ' + a.name + ': +🪙' + a.reward + (a.dia ? ' +💎' + a.dia : ''));
    openRewards('ach');
  });
  $('panel-body').querySelectorAll('[data-story]').forEach((b) => b.onclick = () => { const [w,i]=b.dataset.story.split('-').map(Number); hide('panel-wrap'); startStory(w,i); });
  $('panel-body').querySelectorAll('[data-daily]').forEach((b) => b.onclick = () => {
    ensureDaily(); const m = DAILY_MISSIONS.find((x) => x.id === b.dataset.daily);
    if (!m || save.daily.claimed.includes(m.id) || dailyProgress(m) < m.target) return;
    save.daily.claimed.push(m.id); save.stats.missionsDone = (save.stats.missionsDone || 0) + 1; grantReward('🌞 Daily Mission: ' + m.name, m.reward, 0); checkAchievements();
    AudioSys.coin(); toast('🌞 Daily complete: +' + m.reward + ' coins');
    openPanel('🎯 Missions', missionsHTML(), panelReturn); wirePanel();
  });
  $('panel-body').querySelectorAll('[data-daily-bonus]').forEach((b) => b.onclick = () => {
    ensureDaily();
    if (save.daily.bonusClaimed || !DAILY_MISSIONS.every((m) => dailyProgress(m) >= m.target)) return;
    save.daily.bonusClaimed = true; grantReward('🎁 All Daily Bonus', 300, 5);
    AudioSys.fanfare(); toast('🎁 All Daily Bonus: +🪙300 +💎5');
    openPanel('🎯 Missions', missionsHTML(), panelReturn); wirePanel();
  });
  $('panel-body').querySelectorAll('[data-race-diff]').forEach((b) => b.onclick = () => { hide('panel-wrap'); clearRace(); startRace(b.dataset.raceDiff); });
  $('panel-body').querySelectorAll('[data-tourney-claim]').forEach((b) => b.onclick = () => {
    const tr = ensureTourney();
    if (tr.claimed || !tr.bestPos || tr.bestPos > 2) return;
    tr.claimed = true; const c = tr.bestPos === 1 ? 500 : 250; grantReward('🏆 Weekly Tournament', c, tr.bestPos === 1 ? 10 : 5);
    AudioSys.fanfare(); toast('🏆 Weekly Tournament reward: +🪙' + c);
    openPanel('🏁 Racing', raceHTML(), panelReturn); wirePanel();
  });
  $('panel-body').querySelectorAll('[data-weekly]').forEach((b) => b.onclick = () => {
    ensureWeekly(); const w = weeklyChallenges().find((x) => x.id === b.dataset.weekly);
    if (!w || save.weekly.claimed.includes(w.id) || weeklyProgress(w) < w.target) return;
    save.weekly.claimed.push(w.id); save.stats.missionsDone = (save.stats.missionsDone || 0) + 1; grantReward('📅 Weekly: ' + w.name, w.reward, 0); checkAchievements();
    AudioSys.coin(); toast('📅 Weekly complete: +' + w.reward + ' coins');
    openPanel('🎯 Missions', missionsHTML(), panelReturn); wirePanel();
  });
  const spinBtn = $('btn-spin-go');
  if (spinBtn) spinBtn.onclick = doSpin;
  $('panel-body').querySelectorAll('[data-claim]').forEach((b) => b.onclick = () => {
    const m = MISSIONS.find((x) => x.id === b.dataset.claim);
    if (!m || save.missionsClaimed.includes(m.id)) return;
    save.missionsClaimed.push(m.id); save.stats.missionsDone = (save.stats.missionsDone || 0) + 1; grantReward('🎯 Mission: ' + m.name, m.reward, 0); checkAchievements();
    AudioSys.coin(); toast('🎯 Mission complete: +' + m.reward + ' coins');
    openPanel('🎯 Missions', missionsHTML(), panelReturn); wirePanel();
  });
  $('panel-body').querySelectorAll('[data-outfit]').forEach((b) => b.onclick = () => {
    const o = OUTFITS.find((x) => x.id === b.dataset.outfit);
    if (!o) return;
    if (!save.owned.includes(o.id)) {
      if (save.bank < o.price) { toast('🪙 Coins kam hain! Chahiye 🪙' + o.price); return; }
      save.bank -= o.price; save.owned.push(o.id); toast('👕 Unlocked ' + o.name);
    }
    save.outfit = o.id; persist(); applyOutfit(); AudioSys.power();
    if (shopState.open) refreshShop();
    else { openPanel('👕 Shop', shopHTML(), panelReturn); wirePanel(); }
  });
  // --- Sheru Fashion Store wiring ---
  $('panel-body').querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => {
    shopState.cat = b.dataset.cat; AudioSys.click(); refreshShop();
  });
  $('panel-body').querySelectorAll('[data-view]').forEach((b) => b.onclick = () => {
    shopState.rotTarget = b.dataset.view === 'front' ? Math.PI : b.dataset.view === 'back' ? 0 : Math.PI / 2;
    AudioSys.click();
  });
  $('panel-body').querySelectorAll('[data-item]').forEach((card) => card.onclick = (e) => {
    if (e.target.closest('[data-item-buy]')) return;
    const it = shopItemById(card.dataset.item);
    if (it) shopPreviewItem(it);
  });
  $('panel-body').querySelectorAll('[data-item-buy]').forEach((b) => b.onclick = () => {
    const it = shopItemById(b.dataset.itemBuy);
    if (it) shopBuyItem(it);
  });
  $('panel-body').querySelectorAll('[data-special]').forEach((card) => card.onclick = (e) => {
    if (e.target.closest('[data-special-buy]')) return;
    const sp = SPECIAL_OUTFITS.find((x) => x.id === card.dataset.special);
    if (sp) shopPreviewSpecial(sp);
  });
  $('panel-body').querySelectorAll('[data-special-buy]').forEach((b) => b.onclick = () => {
    const sp = SPECIAL_OUTFITS.find((x) => x.id === b.dataset.specialBuy);
    if (sp) shopBuySpecial(sp);
  });
  const prevAction = $('shop-preview-action');
  if (prevAction && shopState.selected) prevAction.onclick = () => {
    const sel = shopState.selected;
    if (sel.kind === 'special') {
      const sp = SPECIAL_OUTFITS.find((x) => x.id === sel.id);
      if (sp) shopBuySpecial(sp);
    } else {
      const it = shopItemById(sel.id);
      if (it) shopBuyItem(it);
    }
  };
  const mus = $('set-music'), sfx = $('set-sfx'), qual = $('set-quality'), shake = $('set-shake'), ghostT = $('set-ghost');
  const fpsT = $('set-fps'); if (fpsT) fpsT.onclick = () => { save.settings.fps = !save.settings.fps; persist(); fpsT.textContent = save.settings.fps ? 'ON' : 'OFF'; updateFpsOverlay(0, true); AudioSys.click(); };
  const camSel = $('set-camera'); if (camSel) camSel.onchange = () => { save.settings.camera = camSel.value; persist(); toast('🎥 Camera: ' + camSel.value); };
  if (ghostT) ghostT.onclick = () => { save.settings.ghost = save.settings.ghost === false; persist(); ghostT.textContent = save.settings.ghost ? 'ON' : 'OFF'; AudioSys.click(); };
  if (mus) mus.oninput = () => { save.settings.music = mus.value / 100; persist(); AudioSys.init(); AudioSys.applyVolumes(); };
  if (sfx) sfx.oninput = () => { save.settings.sfx = sfx.value / 100; persist(); AudioSys.init(); AudioSys.applyVolumes(); AudioSys.click(); };
  if (qual) qual.onchange = () => { save.settings.quality = qual.value; persist(); renderScale = PHONE ? 0.75 : 1; dynQ = PHONE ? 0.7 : 1; glowKill = false; applyQuality(); toast('Graphics: ' + qual.value); };
  if (shake) shake.onclick = () => { save.settings.shake = !save.settings.shake; persist(); shake.textContent = save.settings.shake ? 'ON' : 'OFF'; AudioSys.click(); };
}

/* ---------------- run flow ---------------- */
function clearEntities() {
  obstacles.forEach((o) => release(o.group));
  coinsArr.forEach((c) => coinFree.push(c.mesh));
  powers.forEach((p) => release(p.group));
  debris.forEach((d) => { scene.remove(d.mesh); debrisFree.push(d.mesh); });
  obstacles = []; coinsArr = []; powers = []; debris = [];
  chests.forEach((c) => scene.remove(c.group)); chests = [];
}
function resetRun() {
  clearEntities();
  if (MEGA.boss) { clearBossTele(MEGA.boss); scene.remove(MEGA.boss.group); MEGA.boss = null; updateBossHUD(); }
  MEGA.bossNext = 1000; MEGA._finalDone = false;
  MEGA.animals.forEach(a => scene.remove(a)); MEGA.animals = [];
  Object.assign(G, {
    lane: 1, x: 0, y: 0, vy: 0, z: 0, speed: G.baseSpeed, sliding: 0, grounded: true, lean: 0, laneT: 1, laneFromX: 0, airT: 0,
    score: 0, coins: 0, distance: 0, district: 0, districtStart: 0,
    magnet: 0, shield: 0, double: 0, sneakers: 0, invuln: 0, jet: 0, boost: 0, finder: 0, slowPickup: 0, ice: 0, nextBonus: 800, nightChallenge: false, revived: false, ghostRec: [], ghostIdx: 0, ghostTimer: 0,
    shake: 0, slowmo: 0, nearMissChain: 0, hintStep: 0, runTime: 0, intro: 0,
    bankedCoins: 0, bankedDistance: 0, _frozen: null, nextMilestone: 1000, _bestBonusGiven: false, chase: 0, catchT: 0, inputQueue: [], coyote: 0, fastFall: false, fallSide: 1, stumbleT: 0, recoverT: 0, _fallImpact: false, _caughtBanner: false,
  });
  runner.group.rotation.set(0, 0, 0); runner.group.scale.setScalar(1); runner.group.visible = true;
  layTrack();
  nextSpawnZ = 62; nextPowerZ = 95; nextChestZ = 420; currentPlace = -1;
  WX.name = 'sunny'; WX.timer = rand(45, 75); WX.flash = 0; WX.thunderT = -1; WX.wetCur = 0;
  Object.assign(WX.cur, WEATHERS.sunny); rainAmount = 0; snowAmount = 0;
  [0, 1, 2].forEach((l) => spawnCoins(l, 24, 7, 0.85, false));
  applyDistrictTheme(0);
  ensureSpawns();
  updateHUD();
}
function startRun() {
  if (!MEGA._keepMode) { MEGA.mode = 'endless'; MEGA.story = null; clearRace(); } MEGA._keepMode = false;
  AudioSys.init(); AudioSys.click();
  hide('menu'); hide('gameover'); hide('pause'); hide('panel-wrap');
  resetRun();
  show('hud');
  // Tap-to-play: Sheru sprints immediately, officer chases then falls behind.
  G.state = 'playing'; G.chase = 2.6; G.intro = 0; G.turnT = 0.38;
  officer.group.position.set(0.45, 0, G.z - 2.3); officer.group.rotation.set(0, 0.35, 0); // QA: camera ki taraf munh karke ghumne se prone frame aata tha
  if (officer.glbReady && officer.glbActions.Running) { officer.glbClip = null; setCrocClip('Running', 1.6); officer.glbActions.Running.reset(); }
  officer.group.visible = true; officer.blob.visible = true;
  save.stats.runs++; persist();
  Poki.gameplayStart(); showHint();
  camera.position.set(0, 4.4, G.z - 9.7); camState.x = 0; camState.y = 4.4; camState.lookX = 0; camState.lookY = 1.45;
  banner('🏃 Bhaago, Sheru!', 1100);
}
function showHint() {
  if (save.tutorialDone) return;
  const hints = ['👉 Swipe left / right to switch lane', '👆 Swipe up to jump!', '👇 Swipe down to slide!'];
  const h = $('hint');
  h.textContent = hints[Math.min(G.hintStep, hints.length - 1)];
  h.classList.remove('hidden');
}
function banner(text, ms) {
  const b = $('banner'); b.textContent = text; b.classList.remove('hidden');
  setTimeout(() => b.classList.add('hidden'), ms || 1800);
}
function pauseGame() {
  if (G.state !== 'playing') return;
  G.state = 'paused'; Poki.gameplayStop();
  $('pause-stats').innerHTML = `Score <b>${Math.floor(G.score).toLocaleString()}</b> · 🪙 <b>${G.coins}</b> · 📏 <b>${Math.floor(G.distance)}m</b>`;
  show('pause'); AudioSys.click();
}
function resumeGame() {
  if (G.state !== 'paused') return;
  hide('pause'); G.state = 'playing'; Poki.gameplayStart(); AudioSys.click();
}
function toMenu() {
  if (G.state === 'playing' && G.distance >= 300 && !G.revived) { save.stats.cleanRuns++; persist(); }
  G.state = 'menu'; Poki.gameplayStop();
  hide('hud'); hide('pause'); hide('gameover'); hide('panel-wrap'); hide('hint');
  clearEntities(); resetRun(); G.state = 'menu';
  show('menu'); refreshMenu(); AudioSys.click();
}
function endRun() {
  // QA: crash ke pal par freeze kiye hue number hi final hain (HUD = panel).
  if (G._frozen) { G.score = G._frozen.score; G.distance = G._frozen.distance; G.coins = G._frozen.coins; }
  updateHUD();
  checkStoryEnd();
  if (MEGA.boss) { clearBossTele(MEGA.boss); scene.remove(MEGA.boss.group); MEGA.boss=null; updateBossHUD(); }
  if (MEGA.mode === 'race') { /* keep racers visible behind panel */ }
  G.state = 'gameover'; Poki.gameplayStop();
  const finalScore = Math.floor(G.score);
  const isBest = finalScore > save.best;
  if (isBest) save.best = finalScore;
  const newCoins = G.coins - (G.bankedCoins || 0);
  const newDist = Math.floor(G.distance) - (G.bankedDistance || 0);
  save.bank += newCoins;
  save.stats.coins += newCoins; save.stats.distance += newDist;
  G.bankedCoins = G.coins; G.bankedDistance = Math.floor(G.distance);
  save.records.push({ score: finalScore, dist: Math.floor(G.distance), coins: G.coins, date: new Date().toLocaleDateString(), ts: Date.now(), boss: save.stats.bossWins || 0 });
  save.records.sort((a, b) => b.score - a.score); save.records = save.records.slice(0, 10);
  if (isBest && G.ghostRec && G.ghostRec.length > 12) save.ghost = { score: finalScore, samples: G.ghostRec.slice(0, 900) };
  if (ghostGroup) ghostGroup.visible = false;
  if (isBest && finalScore > 0 && !G._bestBonusGiven) { G._bestBonusGiven = true; grantReward('🏆 New Personal Best Bonus', 200, 5); }
  persist(); checkAchievements();
  if (isBest && finalScore > 0) { banner('🏆 NEW RECORD!', 2400); [0xfbbf24,0x38bdf8,0xf472b6,0xa3e635].forEach((c,i)=>setTimeout(()=>burst(G.x,2.4,G.z+2,70,c,3.6,5.5),i*180)); AudioSys.fanfare(); }
  $('go-stats').innerHTML =
    `Score <b>${finalScore.toLocaleString()}</b><br>🏆 Best <b>${save.best.toLocaleString()}</b><br>` +
    `🪙 Coins <b>${G.coins}</b> &nbsp; 📏 Distance <b>${Math.floor(G.distance)}m</b><br>` +
    `🏙 District <b>${G.district + 1} · ${DISTRICTS[G.district % DISTRICTS.length].name}</b>`;
  $('go-newbest').classList.toggle('hidden', !isBest);
  $('btn-revive-coins').disabled = save.bank < 50 || G.revived;
  $('btn-revive-ad').disabled = G.revived;
  $('btn-revive-ad').textContent = G.revived ? '📺 Revive used' : '📺 Revive — Watch Ad';
  show('gameover');
}
function districtClear() {
  // Seamless: no popup, no pause — reward + banner, keep running into next district.
  const reward = 40 + G.district * 20;
  grantReward('🏁 District Clear', reward, 0);
  AudioSys.fanfare();
  G.district++; G.districtStart = G.distance;
  applyDistrictTheme(G.district);
  const d = DISTRICTS[G.district % DISTRICTS.length];
  banner('🏁 District Clear! +🪙' + reward + ' · 🏙 ' + d.name + (d.rain > 0.5 ? ' 🌧' : ''), 2200);
  if (G.nightChallenge) { G.nightChallenge = false; grantReward('🌙 Night Challenge', 200, 0); setTimeout(() => toast('🌙 Night Challenge complete! +🪙200'), 2400); }
  if (d.name === 'Neon Night') { G.nightChallenge = true; setTimeout(() => { if (G.state === 'playing') banner('🌙 NIGHT CHALLENGE: district poora karo, +🪙200!', 2400); }, 2400); }
  if (Math.random() < 0.65) setTimeout(() => { if (G.state === 'playing') pickWeather(); }, 2600); // banner ke baad mausam badle
  burst(G.x, 2.2, G.z + 2, 90, 0xfbbf24, 3.4, 5);
  checkAchievements(); updateHUD();
}
function revive() {
  hide('gameover');
  officer.group.visible = false; officer.blob.visible = false; // Sheru escapes!
  G.recoverT = 0.75; // rise smoothly from the lying pose (animateGLB)
  G._frozen = null; // revive ke baad score phir badhega
  G.revived = true; G.state = 'playing'; G.invuln = 3; G.speed = Math.max(19, G.speed * 0.7);
  // clear danger right ahead so the revive is fair
  obstacles.forEach((o) => { if (o.z0 > G.z - 2 && o.z0 < G.z + 26 && o.type !== 'ramp') { scene.remove(o.group); o.z1 = -999; o.passed = true; } });
  Poki.gameplayStart();
  banner('✨ REVIVED!', 1200);
  AudioSys.power();
}
function crash() {
  if (G.invuln > 0) return;
  if (G.shield > 0) {
    G.shield = 0; G.invuln = 2.2; G.shake = 0.5; G.stumbleT = 0.55; G.fallSide = Math.random() < 0.5 ? -1 : 1;
    burst(G.x, 1.2, G.z, 60, 0x38bdf8, 3, 4);
    toast('🛡 Shield saved you!');
    AudioSys.power();
    obstacles.forEach((o) => { if (o.z0 > G.z - 2 && o.z0 < G.z + 14 && o.type !== 'ramp') { scene.remove(o.group); o.z1 = -999; o.passed = true; } });
    return;
  }
  G.shake = 1.1;
  burst(G.x, 1.1, G.z, 60, 0xff8866, 3.6, 4.5);
  const f = $('flash'); f.style.opacity = 0.55;
  setTimeout(() => { f.style.opacity = 0; }, 90);
  AudioSys.crash();
  if (navigator.vibrate) navigator.vibrate(160);
  // Officer rushes in and catches Sheru, then the game-over panel appears.
  G._frozen = { score: G.score, distance: G.distance, coins: G.coins }; // HUD/panel ek jaise
  updateHUD();
  G.state = 'caught'; G.catchT = 0; G.fallSide = Math.random() < 0.5 ? -1 : 1; G._fallImpact = false; G._caughtBanner = false; Poki.gameplayStop();
  officer.group.visible = true; officer.blob.visible = true;
  officer.group.position.set(G.x + 0.4, 0, G.z - 4.2);
  officer.group.rotation.set(0, 0, 0);
}

/* ---------------- input: screen swipe only (+ keyboard/mouse on desktop) ---------------- */
// Small FIFO buffer (150ms): jump/slide pressed just before landing fire the
// instant Sheru touches ground; quick successive inputs are never dropped.
const BUFFER_MS = 150;
function queueAction(action) {
  const now = performance.now(), q = G.inputQueue;
  while (q.length && now - q[0].at > BUFFER_MS) q.shift();
  if (q.length && q[q.length - 1].action === action) { q[q.length - 1].at = now; return; }
  if (q.length >= 3) q.shift();
  q.push({ action, at: now });
}
function processBuffered() {
  const q = G.inputQueue;
  if (!q.length) return;
  if (G.state !== 'playing' || G.jet > 0) { q.length = 0; return; }
  const now = performance.now();
  // A fast-fall slide stays armed until landing, however long the fall is.
  if (!G.grounded && G.fastFall) for (const e of q) if (e.action === 'slide') e.at = now;
  while (q.length && now - q[0].at > BUFFER_MS) q.shift();
  if (!q.length || !G.grounded) return;
  const action = q.shift().action; // one action per landing; next fires next step
  if (action === 'jump') doJump(); else doSlide();
}
function moveLane(dir) {
  if (G.state !== 'playing') return;
  const nl = clamp(G.lane - dir, 0, 2); // screen ka right = -x
  if (nl !== G.lane) {
    // Retarget from the CURRENT x, so a second swipe mid-lane-change chains
    // straight into the next lane instead of waiting for the first to finish.
    G.lane = nl; G.laneFromX = G.x; G.laneT = 0;
    const dist = Math.abs(LANES[nl] - G.x);
    G.laneDur = clamp(3.2 / (24 + G.speed * 0.5), 0.09, 0.16) * clamp(dist / 2.3, 0.45, 1.5);
    AudioSys.lane(); if (G.hintStep === 0) { G.hintStep = 1; showHint(); }
  }
}
function doJump() {
  G._grav = 26 * (1 + clamp((G.speed - 22) / 55, 0, 0.6)); G.vy = (G.sneakers > 0 ? 13.4 : 11.2) * Math.sqrt(G._grav / 26);
  G.grounded = false; G.sliding = 0; G.coyote = 0; G.fastFall = false; // jump cancels slide
  save.stats.jumps++; AudioSys.jump();
  burst(G.x, G.y + 0.1, G.z, 8, 0xcfd8e3, 1.1, 1.2);
  if (G.hintStep === 1) { G.hintStep = 2; showHint(); }
}
function jump() {
  if (G.state !== 'playing' || G.jet > 0) return;
  if (G.grounded || G.coyote > 0) doJump(); else queueAction('jump');
}
function doSlide() {
  if (G.sliding <= 0) { save.stats.slides++; AudioSys.slide(); }
  G.sliding = 0.78;
  if (G.hintStep >= 2 && !save.tutorialDone) { save.tutorialDone = true; persist(); hide('hint'); }
}
function slide() {
  if (G.state !== 'playing' || G.jet > 0) return;
  if (!G.grounded) { // fast-fall, then slide the moment he lands
    G.vy = Math.min(G.vy, -20); G.fastFall = true; queueAction('slide'); return;
  }
  doSlide();
}
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return; // held key must not machine-gun actions
  AudioSys.init();
  if (k === 'arrowleft' || k === 'a') moveLane(-1);
  else if (k === 'arrowright' || k === 'd') moveLane(1);
  else if (k === 'arrowup' || k === 'w' || k === ' ') { if (G.state === 'menu') startRun(); else jump(); }
  else if (k === 'arrowdown' || k === 's') slide();
  else if (k === 'p' || k === 'escape') { if (G.state === 'paused') resumeGame(); else pauseGame(); }
  else if (k === 'enter' && G.state === 'menu') startRun();
});
// Swipe anywhere: fires on MOVE the moment 14px is crossed (not on release),
// direction-locked by dominant axis, then re-arms from the trigger point so
// one continuous drag can chain left->jump->right without lifting the finger,
// while each 14px segment still produces exactly one action (no double-fire).
const SWIPE_PX = 14;
let swipe = null; // { id, x, y } of the active pointer segment origin
document.addEventListener('pointerdown', (e) => {
  AudioSys.init();
  if (swipe || !e.isPrimary) return; // one finger drives; ignore extra touches
  if (e.target.closest('button, .panel, select, input')) return;
  swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
}, { passive: true });
document.addEventListener('pointermove', (e) => {
  if (!swipe || e.pointerId !== swipe.id || G.state !== 'playing') return;
  e.preventDefault(); // no scroll/refresh gesture stealing the swipe
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) < SWIPE_PX) return;
  if (ax > ay * 1.15) moveLane(dx > 0 ? 1 : -1);
  else if (ay > ax * 1.15) { if (dy < 0) jump(); else slide(); }
  else return; // ambiguous diagonal: wait a few px until direction is clear
  swipe.x = e.clientX; swipe.y = e.clientY; // re-arm for the next chained move
}, { passive: false });
const endSwipe = (e) => { if (swipe && e.pointerId === swipe.id) swipe = null; };
document.addEventListener('pointerup', endSwipe, { passive: true });
document.addEventListener('pointercancel', endSwipe, { passive: true });
// Tap anywhere on the menu (except buttons) to play.
$('menu').addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  if (G.state === 'menu') startRun();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'playing') pauseGame(); });

/* ---------------- HUD ---------------- */
let hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHUD() {
  setText('hud-score', Math.floor(G.score).toLocaleString());
  setText('hud-mult', 'x' + (G.double > 0 ? 2 : 1) + (G.nearMissChain > 1 ? '  🔥 near-miss x' + G.nearMissChain : ''));
  setText('hud-coins', String(G.coins));
  setText('hud-distance', String(Math.floor(G.distance)));
  const d = DISTRICTS[G.district % DISTRICTS.length];
  setText('hud-district', 'District ' + (G.district + 1) + ' · ' + d.name);
  const fill = Math.round(clamp((G.distance - G.districtStart) / d.goal, 0, 1) * 200) / 200;
  if (hudCache.fill !== fill) { hudCache.fill = fill; $('district-fill').style.transform = 'scaleX(' + fill + ')'; }
  const chips = [];
  if (G.jet > 0) chips.push('🚀 ' + Math.ceil(G.jet) + 's');
  if (G.magnet > 0) chips.push('🧲 ' + Math.ceil(G.magnet) + 's');
  if (G.shield > 0) chips.push('🛡 Shield');
  if (G.double > 0) chips.push('⚡ Double Coins ' + Math.ceil(G.double) + 's');
  if (G.sneakers > 0) chips.push('👟 Super Jump ' + Math.ceil(G.sneakers) + 's');
  if (G.boost > 0) chips.push('🚀 Super Speed ' + Math.ceil(G.boost) + 's');
  if (G.invuln > 0) chips.push('✨ Invincible ' + Math.ceil(G.invuln) + 's');
  if (G.finder > 0) chips.push('🧭 Finder ' + Math.ceil(G.finder) + 's');
  if (G.slowPickup > 0) chips.push('🐌 Slow-Mo ' + Math.ceil(G.slowPickup) + 's');
  if (G.ice > 0) chips.push('🧊 Fislan!');
  const chipsHtml = chips.map((c) => `<div class="power-chip">${c}</div>`).join('');
  if (hudCache.chips !== chipsHtml) { hudCache.chips = chipsHtml; $('power-timers').innerHTML = chipsHtml; }
}

/* ---------------- per-frame update ---------------- */
function groundHeightAt() {
  let ground = 0;
  for (const o of obstacles) {
    if (Math.abs(G.x - LANES[o.lane]) > 1.0) continue;
    if (o.type === 'ramp' && G.z >= o.z0 - 0.4 && G.z <= o.z1) {
      ground = Math.max(ground, o.topY * clamp((G.z - o.z0) / (o.z1 - o.z0), 0, 1));
    } else if (o.type === 'bridge' && G.z >= o.z0 && G.z <= o.z1 && Math.abs(G.x - o.group.position.x) < 1.05 && G.y > o.topY - 0.85) {
      ground = Math.max(ground, o.topY - (o.sink || 0));
    } else if ((o.type === 'train' || o.type === 'oncoming') && G.z >= o.z0 && G.z <= o.z1 && G.y > o.topY - 0.7) {
      ground = Math.max(ground, o.topY);
    }
  }
  return ground;
}
let hudTimer = 0, dustTimer = 0;
function update(dtRaw, visual = true, frameDt = dtRaw) {
  const dt = dtRaw * (G.slowmo > 0 ? 0.45 : G.slowPickup > 0 ? 0.62 : 1);
  if (G.slowmo > 0) G.slowmo -= dtRaw;
  if (G.slowPickup > 0) G.slowPickup -= dtRaw;
  const t = performance.now() / 1000;
  if (visual) {
    // Theme/particles/rain/auto-scaler once per RENDERED frame with the
    // full frame dt — running them per physics substep multiplied their
    // rates and made animation/camera advance unevenly.
    updateWeather(frameDt, t);
    updateTheme(frameDt);
    updateParticles(frameDt);
    const sigPhase = Math.floor(t * 1.4);
    if (sigPhase !== update._sig) { update._sig = sigPhase; signalMats.forEach((m, i) => { m.emissiveIntensity = (sigPhase + i) % 2 ? 2.0 : 0.25; }); }
    autoScale(frameDt);
  }

  if (G.state === 'playing') {
    G.runTime += dt;
    const targetSpeed = Math.min(48, G.baseSpeed + G.distance * 0.014 + G.district * 1.2) * (G.boost > 0 ? 1.45 : 1);
    // Smooth sprint start: ease in over the first ~2.2s, then full speed.
    const ease = clamp(G.runTime / 1.6, 0, 1);
    const easeK = ease * ease * (3 - 2 * ease);
    G.speed = lerp(14, targetSpeed, easeK);
    if (G.speed > (save.stats.maxSpeed || 0)) save.stats.maxSpeed = G.speed;
    if (G.distance >= (G.nextMilestone || 1000)) { const ms = G.nextMilestone; G.nextMilestone += 1000; const bonus = 50 + (ms / 1000) * 25; grantReward('📏 ' + ms + 'm Milestone', bonus, ms % 5000 === 0 ? 5 : 0); toast('📏 ' + ms + 'm milestone! +🪙' + bonus); AudioSys.fanfare(); }
    const dz = G.speed * dt;
    G.z += dz; G.distance += dz;
    G.score += dz * 2.2 * (G.double > 0 ? 2 : 1);
    if (G.magnet > 0) G.magnet -= dt; if (G.double > 0) G.double -= dt;
    if (G.sneakers > 0) G.sneakers -= dt; if (G.invuln > 0) G.invuln -= dt; if (G.boost > 0) G.boost -= dt; if (G.finder > 0) G.finder -= dt; if (G.ice > 0) G.ice -= dt;
    if (G.sliding > 0) G.sliding -= dt;
    // lane + vertical physics
    const targetX = LANES[G.lane];
    const prevX = G.x;
    if (G.laneT < 1) {
      // Smoothstep lane change: gentle start/stop instead of linear snap.
      G.laneT = Math.min(1, (G.laneT || 0) + (dt / (G.laneDur || 0.16)) * (G.ice > 0 ? 0.5 : 1)); // barf par fislan: lane dheere badalta hai
      const lt = G.laneT, le = 1 - Math.pow(1 - lt, 3); // ease-out: moves NOW, settles gently
      G.x = lerp(G.laneFromX ?? G.x, targetX, le);
    } else G.x = targetX + (G.ice > 0 && G.grounded ? Math.sin(t * 6) * 0.14 : 0);
    // Lean from lateral VELOCITY (per second), damped — the old per-frame
    // delta made lean depend on FPS and substep count (visible jitter).
    const latVel = dt > 0 ? (G.x - prevX) / dt : 0;
    G.lean = damp(G.lean, clamp(latVel * -0.042, -0.5, 0.5), 14, dt);
    const ground = groundHeightAt(); G._ground = ground;
    if (G.jet > 0) {
      G.jet -= dt; G.y = damp(G.y, JET_Y, 3.5, dt); G.vy = 0; G.grounded = false;
      if (Math.random() < 0.6) burst(G.x, G.y + 0.7, G.z - 0.45, 2, 0xff9a3c, 0.4, 0.6);
      if (G.jet <= 0) { G.jet = 0; G.invuln = 2.5; } // aaram se utro
    } else if (!G.grounded || G.y > ground + 0.02) {
      if (G.y > ground + 0.02) G.grounded = false; // ran off a roof/ramp edge
      if (G.coyote > 0) G.coyote -= dt;
      G.vy -= (G._grav || 26) * (G.fastFall && G.vy < 0 ? 1.8 : 1) * dt; G.y += G.vy * dt;
      if (G.y <= ground) {
        const hard = G.vy < -9;
        G.y = ground; G.vy = 0; G.grounded = true; G.fastFall = false; G.squash = hard ? 0.32 : 0.18;
        burst(G.x, G.y + 0.08, G.z, 12, 0xcfd8e3, 1.4, 1.4);
        if (save.settings.shake && hard) G.shake = Math.max(G.shake, 0.22);
      }
    } else { G.y = ground; G.grounded = true; }
    if (G.grounded) G.coyote = 0.09; // brief grace jump after leaving a roof/ramp
    processBuffered(); // buffered jump/slide fire the same step he lands
    // district goal
    const d = DISTRICTS[G.district % DISTRICTS.length];
    if (G.distance - G.districtStart >= d.goal) districtClear();
    // Special events: har ~800m bonus coin stage, kabhi treasure event
    if (G.distance >= G.nextBonus) {
      G.nextBonus += 800;
      banner('🪙 BONUS COIN STAGE!', 2000); AudioSys.fanfare();
      [0, 1, 2].forEach((l) => spawnCoins(l, G.z + 24, 14, 0.85, false));
      if (Math.random() < 0.5) { [0, 1, 2].forEach((l) => spawnChest(l, G.z + 52 + l * 4)); setTimeout(() => toast('🧰 TREASURE EVENT! Teen khazane aage hain!'), 2100); }
    }
    ensureSpawns();
    G._clean = (G._clean || 0) - dt; if (G._clean <= 0) { G._clean = 0.5; cleanupEntities(); }
    // obstacles: move oncoming, warn, collide, near-miss
    for (const o of obstacles) {
      o.group.visible = o.z0 < G.z + (save.settings.quality === 'low' || autoPhone() ? 140 : 175);
      const animated = o.type === 'oncoming' || o.type === 'rockfall' || o.type === 'rolling' || o.type === 'swing';
      if (!animated && o.z0 > G.z + 2) continue; // aage wala abhi collision nahi
      if (o.type === 'rockfall' && !o.landed) {
        const dzr = o.z0 - G.z;
        if (dzr < 34 && dzr > -2) { o.fallT += dt * 1.5; const k = clamp(o.fallT, 0, 1); o.rock.position.y = 9 - k * k * 8.15; o.rock.rotation.x += dt * 3; o.shadow.scale.setScalar(0.5 + k * 0.8);
          if (k >= 1) { o.landed = true; burst(LANES[o.lane], 0.4, o.z0, 30, 0x9aa5b1, 2, 2.6); G.shake = Math.max(G.shake, 0.3); AudioSys.tone(70, 0.3, 'sine', 0.35, 40); } }
      }
      if (o.type === 'rolling') {
        if (o.z0 - G.z < 90) { o.group.position.z += o.vel * dt; o.z0 += o.vel * dt; o.z1 += o.vel * dt; o.log.rotation.x -= dt * 6.5; }
      }
      if (o.type === 'swing') {
        o.pivot.rotation.z = Math.sin(t * 1.7 + o.phase) * 0.78;
        o.logX = LANES[o.lane] + Math.sin(o.pivot.rotation.z) * 1.75;
      }
      if (o.type === 'lava') { const lv = o.group.getObjectByName('lava'); if (lv) lv.material.color.setHSL(0.05 + Math.sin(t * 5 + o.z0) * 0.02, 1, 0.52); }
      if (animated && o.z0 > G.z + 2) continue;
      if (o.type === 'oncoming') {
        o.group.position.z += o.vel * dt; o.z0 += o.vel * dt; o.z1 += o.vel * dt;
        o.group.position.y = Math.abs(Math.sin(t * 17)) * 0.022;
        o.group.rotation.z = Math.sin(t * 8.5) * 0.007;
        if (o.z0 > G.z && o.z0 < G.z + 60 && Math.random() < dt * 14) burst(LANES[o.lane] + pick([-0.75, 0.75]), 0.22, o.z0 + rand(1, 9), 3, 0xffb347, 1.2, 1.6);
        if (!o.warned && o.z0 - G.z < 85 && o.z0 > G.z) { o.warned = true; AudioSys.horn(); banner('🚆 TRAIN COMING!', 1100); }
      }
      if (o.type === 'spinner' && o.arm) o.arm.rotation.z = t * 2.1 + o.phase;
      if (o.type === 'bridge') {
        o.group.position.x = LANES[o.lane] + Math.sin(t * 0.7 + o.phase) * 1.05;
        const onTop = Math.abs(G.x - o.group.position.x) < 1.05 && G.z >= o.z0 && G.z <= o.z1 && G.y > o.topY - 0.4;
        o.sink = clamp((o.sink || 0) + (onTop ? dt * 0.35 : -dt * 0.5), 0, 0.75);
        o.group.position.y = -o.sink;
      }
      if (o.decorative || o.passed) continue;
      const inZ = G.z > o.z0 - 0.32 && G.z < o.z1 + 0.32;
      const inLane = Math.abs(G.x - LANES[o.lane]) < 0.92;
      if (inZ && inLane && G.state === 'playing') {
        if (o.type === 'barrier' || o.type === 'cones') { if (G.y < o.y1 - 0.18) crash(); }
        else if (o.type === 'sign') { const top = G.y + (G.sliding > 0 ? 0.85 : 1.78); if (top > o.y0 && G.y < o.y1) crash(); }
        else if (o.type === 'crates') {
          if (G.y < 1.45) {
            o.passed = true; scene.remove(o.group);
            for (let i = 0; i < 7; i++) {
              const piece = debrisPiece();
              piece.scale.set(rand(0.25, 0.5), rand(0.25, 0.5), rand(0.25, 0.5)); piece.rotation.set(0, 0, 0);
              piece.position.set(G.x + rand(-0.5, 0.5), rand(0.4, 1.4), G.z + rand(0, 0.6));
              scene.add(piece);
              debris.push({ mesh: piece, vx: rand(-3.4, 3.4), vy: rand(2.5, 5.5), vz: rand(2, 6), rot: rand(-7, 7), life: 1.1 });
            }
            burst(G.x, 0.9, G.z + 0.4, 26, 0xd9a05b, 2.4, 3.4);
            AudioSys.breakCrate(); G.shake = Math.max(G.shake, 0.3);
            G.score += 15; toast('📦 Smashed! +15');
          }
        }
        else if (o.type === 'spinner') { const horiz = Math.abs(Math.cos(t * 2.1 + o.phase)) > 0.72; if (horiz && G.y < 1.05 && G.sliding <= 0) crash(); }
        else if (o.type === 'train' || o.type === 'oncoming') { if (G.y < o.topY - 0.55) crash(); }
        else if (o.type === 'rockfall' || o.type === 'rolling') { if (G.y < o.y1 - 0.2) crash(); }
        else if (o.type === 'swing') { if (Math.abs(G.x - o.logX) < 0.95 && G.y < 1.25 && G.sliding <= 0) crash(); }
        else if (o.type === 'lava') { if (G.y < 0.35 && G.jet <= 0) crash(); }
      }
      if (!o.passed && o.z1 < G.z - 0.4) {
        o.passed = true;
        const laneDiff = Math.abs(G.lane - o.lane);
        if (G.jet <= 0 && laneDiff === 1 && (o.type === 'train' || o.type === 'oncoming' || o.type === 'barrier' || o.type === 'crates')) {
          G.nearMissChain++;
          const bonus = 25 * G.nearMissChain * (G.double > 0 ? 2 : 1);
          G.score += bonus; save.stats.nearMiss++;
          G.slowmo = 0.16;
          const f = $('flash'); f.style.opacity = 0.16; setTimeout(() => { f.style.opacity = 0; }, 70);
          toast('🔥 Near miss +' + bonus);
          AudioSys.tone(980, 0.14, 'triangle', 0.14, 1400);
        } else if (laneDiff > 1) G.nearMissChain = 0;
      }
    }
    for (const o of obstacles) if (o.type === 'ice' && G.grounded && Math.abs(G.x - LANES[o.lane]) < 1.0 && G.z > o.z0 && G.z < o.z1) G.ice = 0.35;
    // coins (crash ke baad usi step mein aur collect nahi — freeze pakka)
    for (const c of coinsArr) {
      if (G.state !== 'playing') break;
      if (c.taken || c.mesh.position.z > G.z + 48 || c.mesh.position.z < G.z - 8) continue;
      c.mesh.rotation.y += dt * 5;
      const dx = G.x - c.mesh.position.x, dy = (G.y + 0.95) - c.mesh.position.y, dzz = G.z - c.mesh.position.z;
      const dist2 = dx * dx + dy * dy + dzz * dzz;
      if (G.magnet > 0 && dist2 < 42) {
        c.mesh.position.x += dx * dt * 7; c.mesh.position.y += dy * dt * 7; c.mesh.position.z += dzz * dt * 7;
      }
      if (dist2 < 1.15) {
        c.taken = true;
        G.coins += (G.double > 0 ? 2 : 1); G.score += 10 * (G.double > 0 ? 2 : 1);
        burst(c.mesh.position.x, c.mesh.position.y, c.mesh.position.z, 8, 0xffd34d, 1.2, 2);
        AudioSys.coin();
      }
    }
    // power-ups
    for (const p of powers) {
      if (G.state !== 'playing') break;
      p.group.visible = !p.taken && p.z < G.z + (autoPhone() ? 90 : 120); // FPS: door ke pickup glow band
      if (p.taken || p.z > G.z + 55 || p.z < G.z - 8) continue;
      p.group.rotation.y += dt * 2.6;
      p.ring.rotation.x += dt * 3.4;
      p.group.position.y = 1.15 + Math.sin(t * 3 + p.z) * 0.16;
      if (Math.abs(p.z - G.z) < 0.95 && Math.abs(G.x - LANES[p.lane]) < 1.0 && G.y < 2.2 && G.jet <= 0) {
        p.taken = true; scene.remove(p.group);
        save.stats.powerups++;
        if (p.type.id !== 'star' && p.type.id !== 'box') toast('✨ ' + p.type.name + '!');
        givePower(p.type.id);
        burst(G.x, G.y + 1.2, G.z, 34, 0xa5f3fc, 2, 3.4);
        AudioSys.power(); checkAchievements();
      }
    }
    G.ghostTimer -= dt;
    if (G.ghostTimer <= 0 && G.ghostRec.length < 900) { G.ghostTimer = 0.2; G.ghostRec.push([+G.runTime.toFixed(2), +G.z.toFixed(1), +G.x.toFixed(2), +G.y.toFixed(2), G.sliding > 0 ? 1 : 0]); }
    updateChests(dt, t);
    dustTimer -= dt;
    if (G.grounded && dustTimer <= 0) {
      dustTimer = 0.13; G._foot = !G._foot;
      const fx = G.x + (G._foot ? 0.22 : -0.22);
      if (rainAmount > 0.3) splashBurst(fx, G.y + 0.05, G.z - 0.3, 7); // geeli sadak par chheente
      else if (snowAmount > 0.3) burst(fx, G.y + 0.06, G.z - 0.35, 3, 0xffffff, 0.5, 0.7);
      else burst(fx, G.y + 0.06, G.z - 0.35, 3, 0xcbb59a, 0.55, 0.8);
    }
    if (visual) { hudTimer -= frameDt; if (hudTimer <= 0) { hudTimer = autoPhone() ? 0.2 : 0.12; updateHUD(); } }
  }
  // debris physics (visual frame only)
  if (visual && debris.length) {
    let w = 0;
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i];
      d.life -= frameDt; d.vy -= 13 * frameDt;
      d.mesh.position.x += d.vx * frameDt; d.mesh.position.y += d.vy * frameDt; d.mesh.position.z += d.vz * frameDt;
      d.mesh.rotation.x += d.rot * frameDt; d.mesh.rotation.y += d.rot * 0.7 * frameDt;
      if (d.mesh.position.y < 0.2) { d.mesh.position.y = 0.2; d.vy *= -0.35; }
      if (d.life <= 0) { scene.remove(d.mesh); debrisFree.push(d.mesh); } else debris[w++] = d;
    }
    debris.length = w;
  }
  // recycle environment, follow with sky/sun (visual frame only)
  if (visual) recycleTrack();
  sky.position.z = G.z + 40;
  sun.position.set(G.x + curSunX, curSunH, G.z - 12);
  sun.target.position.set(G.x, 0, G.z + 18);
  // headlight spotlights -> nearest train fronts ahead
  let nearest = null;
  for (const o of obstacles) {
    if ((o.type === 'oncoming' || o.type === 'train') && o.z0 > G.z - 6 && o.z0 < G.z + 85 && (!nearest || o.z0 < nearest.z0)) nearest = o;
  }
  const spot = headSpots[0];
  if (!nearest) spot.intensity = 0;
  else {
    spot.position.set(LANES[nearest.lane], 1.15, nearest.z0 - 0.6);
    spot.target.position.set(LANES[nearest.lane], 0.3, nearest.z0 - 34);
    spot.intensity = 260 + themeTarget.lamp * 320;
  }
  if (G.state === 'caught') {
    G.catchT += dtRaw;
    G.speed = Math.max(0, G.speed - 26 * dtRaw);
    G.z += G.speed * dtRaw;
    const op = officer.group.position;
    const tx = G.x + 0.95, tz = G.z + 0.35; // croc stops beside fallen Sheru
    op.x = damp(op.x, tx, 7, dtRaw);
    op.z = damp(op.z, tz, 7, dtRaw);
    officer.group.rotation.y = damp(officer.group.rotation.y, -0.55, 6, dtRaw);
    G.officerPhase += dtRaw * 13;
    if (G.catchT < 0.85) { if (!officer.glbReady) poseRun(officer.parts, G.officerPhase, 1.0, 1.02); }
    else {
      // grab: arm reaches onto Sheru's shoulder, Sheru stumbles
      if (!officer.glbReady) {
        poseRun(officer.parts, G.officerPhase, 0.25, 1.02);
        officer.parts.armR.sh.rotation.x = -1.25; officer.parts.armR.el.rotation.x = -0.35;
        officer.parts.armL.sh.rotation.x = -0.9;
      }
      if (!G._caughtBanner) { G._caughtBanner = true; banner('🐊 Pakda Gaya!', 1200); AudioSys.tone(392, 0.25, 'square', 0.16, 262); }
    }
    officer.blob.position.set(op.x, 0.03, op.z);
    if (!G._fallImpact && G.catchT >= 0.78) {
      // Ground impact: dust burst, camera shake thump, vibration.
      G._fallImpact = true; G.shake = Math.max(G.shake, 0.85);
      burst(G.x, 0.25, G.z + 0.9, 46, 0xcbb59a, 2.6, 2.2);
      burst(G.x, 0.15, G.z + 0.2, 26, 0xb8c4d4, 2.0, 1.4);
      AudioSys.tone(72, 0.35, 'sine', 0.4, 38);
      if (navigator.vibrate) navigator.vibrate(90);
    }
    if (G.catchT >= 2.1) { G._caughtBanner = false; endRun(); } // lie ~1.3s, then panel
  }
  if (G.state === 'playing' && G.chase > 0) {
    G.chase -= dtRaw;
    const k = clamp(1 - G.chase / 2.6, 0, 1);          // 0 -> 1 over the chase
    const back = 2.3 + k * k * 9;                      // officer falls behind
    const op = officer.group.position;
    op.x = damp(op.x, G.x + 0.35, 4, dtRaw);
    op.z = G.z - back; op.y = 0;
    officer.group.rotation.x = 0; officer.group.rotation.z = 0; // QA: kabhi leta hua nahi
    officer.group.rotation.y = damp(officer.group.rotation.y, 0, 8, dtRaw);
    G.officerPhase += dtRaw * (13 - k * 3);
    if (!officer.glbReady) poseRun(officer.parts, G.officerPhase, 1.05, 1.02);
    officer.blob.position.set(op.x, 0.03, op.z);
    if (G.chase <= 0) { officer.group.visible = false; officer.blob.visible = false; }
  }
  if (visual) {
    updateRings(frameDt);
    animateRunner(frameDt * (G.slowmo > 0 ? 0.45 : 1), t);
    updateAmbient(frameDt, t); updateGhost(frameDt, t); megaUpdate(frameDt, t);
    updateCamera(frameDt, t);
    const sl = G.state === 'playing' ? Math.round(clamp((G.speed - 26) / 24, 0, 0.85) * 20) / 20 : 0;
    if (update._sl !== sl) { update._sl = sl; $('speed-lines').style.opacity = sl; }
  }
}
let backpack = null;
function animateRunner(dt, t) {
  animateCroc(dt);
  const p = runner.parts;
  runner.group.position.set(G.x, G.y, G.z);
  runner.blob.position.set(G.x, (G._ground || 0) + 0.03, G.z);
  const blobScale = clamp(1 - G.y * 0.12, 0.45, 1);
  runner.blob.scale.set(blobScale, blobScale * 1.15, 1);
  runner.blob.material.opacity = 0.52 * blobScale;
  if (G.squash > 0) G.squash -= dt * 2.4;
  G.squashCur = damp(G.squashCur || 0, Math.max(0, G.squash), 18, dt);
  const sq = 1 - G.squashCur * 0.55;
  runner.group.scale.set(2 - sq > 1.18 ? 1.18 : 1 + (1 - sq) * 0.6, sq, 1);
  const sliding = G.sliding > 0 && G.grounded;
  if (backpack) {
    backpack.visible = G.jet > 0 && G.state !== 'menu';
    if (backpack.visible) backpack.children.forEach((c) => { if (c.name === 'flame') c.scale.setScalar(rand(0.7, 1.15)); });
  }
  if (runner.glbReady) { animateGLB(dt, t, sliding); return; }
  if (G.state === 'menu') {
    // Tap-to-play scene: Sheru + croc side by side; shop = Sheru solo preview.
    if (shopState.open) {
      let d = (shopState.rotTarget - shopState.rotY) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      shopState.rotY += d * Math.min(1, dt * 7);
      runner.group.position.set(0, 0, G.z - 0.2);
      runner.group.scale.setScalar(1.12);
      runner.group.rotation.set(0, shopState.rotY, 0);
      runner.blob.position.set(0, 0.03, G.z - 0.2);
      runner.blob.scale.set(1.12, 1.29, 1);
    } else {
      runner.group.position.set(-0.85, 0, G.z + 0.6);
      runner.group.scale.setScalar(1);
      runner.group.rotation.set(0, Math.PI + 0.18, 0);
      runner.blob.position.set(-0.85, 0.03, G.z + 0.6);
    }
    poseIdle(p, t, false);
    officer.group.visible = !shopState.open; officer.blob.visible = !shopState.open;
    officer.group.position.set(0.95, 0, G.z + 0.35);
    officer.group.rotation.set(0, Math.PI - 0.22, 0);
    officer.blob.position.set(0.95, 0.03, G.z + 0.35);
    if (!officer.glbReady) poseIdle(officer.parts, t, true);
    return;
  }
  if (G.state === 'caught' || G.state === 'gameover') {
    // Caught: stumbles to a stop, arms out for balance, head turned to officer.
    const ft2 = G.state === 'caught' ? G.catchT : 2.1;
    const fp2 = clamp(ft2 / 0.78, 0, 1), fe2 = fp2 * fp2 * (3 - 2 * fp2);
    runner.group.rotation.y = lerp(runner.group.rotation.y, G.fallSide * 0.22, clamp(dt * 5, 0, 1));
    runner.group.rotation.x = 1.32 * fe2 * fe2;
    runner.group.rotation.z = G.fallSide * 0.58 * fe2 * fe2;
    runner.group.position.set(G.x + G.fallSide * 0.18 * fe2, G.y * (1 - fe2) + 0.30 * fe2, G.z - 0.30 * fe2);
    p.hips.position.y = 0.82; p.hips.position.x = 0; p.hips.rotation.set(0.10, 0.15, 0.06);
    p.torso.rotation.x = 0.22; p.torso.scale.set(1, 1, 1);
    p.legL.hip.rotation.x = -0.55; p.legL.knee.rotation.x = 0.85;
    p.legR.hip.rotation.x = 0.45; p.legR.knee.rotation.x = 0.55;
    p.armL.sh.rotation.set(-0.7, 0, 0.85); p.armL.el.rotation.x = -0.5;
    p.armR.sh.rotation.set(0.55, 0, -0.85); p.armR.el.rotation.x = -0.7;
    p.head.rotation.y = 0.80; p.head.rotation.x = 0.14;
    poseLionExtras(p, t, 0.18);
    if (p.ears) p.ears.forEach((e, i) => { e.rotation.x = 0.45; e.rotation.z = (i ? -1 : 1) * 0.30; });
    return;
  }
  runner.group.rotation.x = 0;
  p.torso.scale.set(1, 1, 1);
  if (G.turnT > 0) G.turnT -= dt;
  runner.group.rotation.y = G.lean * 0.7 + (G.turnT > 0 ? Math.PI * (G.turnT / 0.38) : 0);
  runner.group.rotation.z = G.lean;
  if (sliding) {
    // Slide: leans back low, legs stretched forward, arms trailing.
    p.hips.position.y = 0.52; p.hips.position.x = 0; p.hips.rotation.x = -0.12;
    p.torso.rotation.x = -0.52;
    p.legL.hip.rotation.x = -1.25; p.legL.knee.rotation.x = 0.28;
    p.legR.hip.rotation.x = -1.05; p.legR.knee.rotation.x = 0.48;
    p.armL.sh.rotation.set(0.75, 0, 0.35); p.armL.el.rotation.x = -0.35;
    p.armR.sh.rotation.set(0.60, 0, -0.35); p.armR.el.rotation.x = -0.55;
    p.head.rotation.x = 0.34; poseLionExtras(p, t, 0.85);
    if (Math.random() < 0.5) burst(G.x, G.y + 0.12, G.z - 0.4, 2, 0xffcc88, 1.4, 1.2);
  } else if (!G.grounded) {
    // Jump: one knee drives up, other leg trails, arms reach up.
    const up = G.vy > 0;
    p.hips.position.y = 1.02; p.hips.position.x = 0; p.hips.rotation.x = up ? -0.06 : 0.08;
    p.torso.rotation.x = up ? 0.02 : 0.14;
    p.legL.hip.rotation.x = up ? -1.05 : -0.65; p.legL.knee.rotation.x = up ? 1.35 : 0.70;
    p.legR.hip.rotation.x = up ? 0.55 : 0.30; p.legR.knee.rotation.x = up ? 0.85 : 1.05;
    p.armL.sh.rotation.set(up ? -2.45 : -1.85, 0, 0.30); p.armL.el.rotation.x = -0.45;
    p.armR.sh.rotation.set(up ? -1.75 : -2.25, 0, -0.30); p.armR.el.rotation.x = -0.65;
    p.head.rotation.x = up ? -0.20 : 0.12; poseLionExtras(p, t, 1.2);
  } else {
    G.runPhase += dt * (6.5 + G.speed * 0.55);
    poseLionRun(p, G.runPhase, 1.0);
    poseLionExtras(p, G.runPhase * 0.55, 1.0);
    p.head.rotation.y = G.lean * -0.7;
  }
  if (G.state === 'playing') p.head.rotation.y = G.lean * -0.8;
  runner.group.visible = !(G.invuln > 0 && Math.floor(t * 14) % 2 === 0);
  if (G.jet > 0) {
    // Jetpack flight: body tilted forward, legs trailing, arms swept back.
    const ph = t * 11;
    p.hips.position.y = 1.00 + Math.sin(ph) * 0.04; p.hips.position.x = 0; p.hips.rotation.x = 0.10;
    p.torso.rotation.x = 0.30;
    p.legL.hip.rotation.x = 0.45 + Math.sin(ph) * 0.22; p.legL.knee.rotation.x = 0.55;
    p.legR.hip.rotation.x = 0.60 + Math.sin(ph + Math.PI) * 0.22; p.legR.knee.rotation.x = 0.70;
    p.armL.sh.rotation.set(0.65, 0, 0.45); p.armL.el.rotation.x = -0.30;
    p.armR.sh.rotation.set(0.65, 0, -0.45); p.armR.el.rotation.x = -0.30;
    poseLionExtras(p, t, 1.1);
  }
}
const camState = { x: 0, y: 4.75, lookX: 0, lookY: 1.45 };
function updateCamera(dt, t) {
  if (G.shake > 0) G.shake -= dt * 2.2;
  const shakeAmp = save.settings.shake ? Math.max(0, G.shake) * 0.32 : 0;
  const sx = rand(-shakeAmp, shakeAmp), sy = rand(-shakeAmp, shakeAmp);
  if (megaCamera(dt, t)) { /* mega camera modes */ }
  else if (G.state === 'menu' && shopState.open) {
    // Shop preview camera: pulled back + tilted so Sheru's full body
    // (head to shoes) sits in the top ~55% above the 45vh bottom sheet,
    // on both mobile portrait and desktop (vertical FOV framing).
    camera.position.set(0, 1.10, G.z - 8.2);
    camera.lookAt(0, 0.15, G.z - 0.2);
    camera.fov = damp(camera.fov, 50, 4, dt);
  } else if (G.state === 'menu') {
    // Front view of Sheru + croc standing on the track.
    camera.position.set(Math.sin(t * 0.35) * 0.7, 2.15 + Math.sin(t * 0.6) * 0.12, G.z - 6.4);
    camera.lookAt(0.05, 1.15, G.z + 0.6);
    camera.fov = damp(camera.fov, 55, 3, dt);
  } else {
    const targetFov = 62 + clamp((G.speed - 20) * 0.55, 0, 18);
    camera.fov = damp(camera.fov, targetFov, 2.4, dt);
    // Critically-damped follow on separate state; shake is added only to
    // the rendered position (previously it fed back into the lerp and
    // random-walked = constant camera jitter). Look target smoothed too.
    camState.x = damp(camState.x, G.x * 0.58, 6, dt);
    camState.y = damp(camState.y, 4.75 + G.y * (G.jet > 0 ? 0.55 : 0.38), 5, dt);
    camState.lookX = damp(camState.lookX, G.x * 0.78, 7, dt);
    camState.lookY = damp(camState.lookY, 1.45 + G.y * 0.3, 6, dt);
    camera.position.set(camState.x + sx, camState.y + sy, G.z - 9.7);
    camera.lookAt(camState.lookX, camState.lookY, G.z + 11);
  }
  if (Math.abs(camera.fov - (updateCamera._fov || 0)) > 0.01) { updateCamera._fov = camera.fov; camera.updateProjectionMatrix(); }
}


/* ================= MEGA UPGRADE: wildlife / boss / race / story / camera ================= */
const MEGA = { mode: 'endless', animals: [], butterflies: null, boss: null, bossNext: 1000, race: null, story: null, replay: null, photo: false, photoAngle: 0, soundT: 8 };
const ANIMAL_DEFS = {
  deer:{c:0xb07a45,c2:0xe8d3ae,s:1,neck:.55,legs:.85,ears:1}, zebra:{c:0xf3f4f6,c2:0x111827,s:1.05,neck:.5,legs:.8,stripes:1},
  elephant:{c:0x8b93a1,c2:0x6b7280,s:1.9,neck:.15,legs:.75,trunk:1,ears:2}, giraffe:{c:0xe0a83c,c2:0x8a5a1d,s:1.25,neck:1.5,legs:1.25,spots:1},
  rabbit:{c:0xd6c7b2,c2:0xffffff,s:.45,neck:.12,legs:.3,ears:2}, monkey:{c:0x8a5a33,c2:0xe8c39a,s:.65,neck:.2,legs:.45,tail:1},
  tiger:{c:0xf59e0b,c2:0x111827,s:1,neck:.3,legs:.7,stripes:1}, cheetah:{c:0xfbbf24,c2:0x78350f,s:.95,neck:.35,legs:.8,spots:1},
  wolf:{c:0x6b7280,c2:0xd1d5db,s:.9,neck:.3,legs:.7}, lion:{c:0xd9a05b,c2:0x92400e,s:1.05,neck:.3,legs:.72,mane:1},
};
const PLACE_ANIMALS = [['rabbit','deer'],['deer','monkey','rabbit'],['monkey','rabbit'],['monkey','rabbit'],['rabbit'],['zebra','giraffe','elephant'],['deer','elephant','monkey'],['rabbit','monkey'],['rabbit'],['monkey','deer','elephant'],['rabbit']];
const _megaMats=new Map(); function megaMat(c){ let m=_megaMats.get(c); if(!m){ m=new THREE.MeshLambertMaterial({color:c}); _megaMats.set(c,m);} return m; }
function buildAnimal(species, golden){
  const d = ANIMAL_DEFS[species] || ANIMAL_DEFS.deer;
  const g = new THREE.Group(); const bodyC = golden ? 0xffd34d : d.c, c2 = golden ? 0xfff3b0 : d.c2;
  const mat = megaMat(bodyC), mat2 = megaMat(c2), dark = megaMat(0x1f2937);
  const body = new THREE.Mesh(cachedGeo('aniBody',()=>new THREE.SphereGeometry(.55,10,8)), mat);
  body.scale.set(.85,.78,1.45); body.position.y=.95; body.castShadow=true; g.add(body);
  if(d.stripes||d.spots) for(let i=0;i<5;i++){ const s=new THREE.Mesh(cachedGeo('aniStripe',()=>new THREE.TorusGeometry(.46,.045,6,14)),mat2); s.position.set(0,.95,-.45+i*.24); s.scale.set(.9,.82,1); g.add(s); }
  const neck = new THREE.Group(); neck.position.set(0,1.12,.68); g.add(neck);
  const neckM = new THREE.Mesh(cachedGeo('aniNeck',()=>new THREE.CylinderGeometry(.17,.24,1,8)),mat);
  neckM.scale.y=d.neck+.35; neckM.position.y=(d.neck+.35)/2; neckM.rotation.x=.35; neck.add(neckM);
  const head = new THREE.Group(); head.position.set(0,d.neck+.42,.22); neck.add(head);
  const skull=new THREE.Mesh(cachedGeo('aniHead',()=>new THREE.SphereGeometry(.3,10,8)),mat); skull.scale.set(.85,.9,1.15); head.add(skull);
  const snout=new THREE.Mesh(cachedGeo('aniSnout',()=>new THREE.SphereGeometry(.18,8,7)),mat2); snout.scale.set(.8,.65,1.5); snout.position.set(0,-.08,.32); head.add(snout);
  [-1,1].forEach(s=>{ const eye=new THREE.Mesh(cachedGeo('aniEye',()=>new THREE.SphereGeometry(.045,6,6)),dark); eye.position.set(s*.17,.08,.24); head.add(eye);
    const ear=new THREE.Mesh(cachedGeo('aniEar',()=>new THREE.ConeGeometry(.11,.42,7)),mat); ear.position.set(s*.2,.32,-.05); ear.rotation.z=s*-.35; ear.scale.y=d.ears||1; head.add(ear); });
  if(d.mane){ const mane=new THREE.Mesh(cachedGeo('aniMane',()=>new THREE.TorusGeometry(.34,.17,8,14)),mat2); mane.position.z=-.05; head.add(mane); }
  if(d.trunk){ const tr=new THREE.Mesh(cachedGeo('aniTrunk',()=>new THREE.CylinderGeometry(.07,.11,.95,8)),mat); tr.position.set(0,-.45,.42); tr.rotation.x=.25; head.add(tr); }
  if(species==='deer'||species==='giraffe') [-1,1].forEach(s=>{ const a=new THREE.Mesh(cachedGeo('aniAntler',()=>new THREE.CylinderGeometry(.025,.04,.55,6)),mat2); a.position.set(s*.16,.5,-.08); a.rotation.z=s*-.5; head.add(a); });
  const legs=[];
  [[-.3,.48],[.3,.48],[-.3,-.5],[.3,-.5]].forEach(([x,z],i)=>{
    const hip=new THREE.Group(); hip.position.set(x,.82,z); g.add(hip);
    const leg=new THREE.Mesh(cachedGeo('aniLeg',()=>new THREE.CylinderGeometry(.09,.065,1,7)),mat);
    leg.scale.y=d.legs; leg.position.y=-d.legs/2; leg.castShadow=true; hip.add(leg); legs.push(hip);
  });
  const tail=new THREE.Mesh(cachedGeo('aniTail',()=>new THREE.CylinderGeometry(.035,.06,.8,6)),mat2);
  tail.position.set(0,1.05,-.85); tail.rotation.x=.8; g.add(tail);
  const blob=new THREE.Mesh(cachedGeo('aniBlob',()=>new THREE.PlaneGeometry(1.5,2.1)),
    shared('aniBlobMat',()=>new THREE.MeshBasicMaterial({map:TEX.blob,transparent:true,opacity:.42,depthWrite:false})));
  blob.rotation.x=-Math.PI/2; blob.position.y=.03; g.add(blob);
  g.scale.setScalar(d.s); g.userData={species,neck,head,legs,tail,golden:!!golden,ph:rand(0,6.28),state:'graze',vx:0,bonusDone:false};
  return g;
}
function spawnAnimal(){
  if(save.settings.quality==='low') return; if(MEGA.animals.length>=(save.settings.quality==='high'?8:save.settings.quality==='medium'?5:autoPhone()?3:6)) return;
  const pool = PLACE_ANIMALS[currentPlace] || PLACE_ANIMALS[1];
  const golden = Math.random()<0.035;
  const sp = pick(pool); const a = buildAnimal(sp,golden);
  const side = Math.random()<.5?-1:1;
  a.position.set(side*rand(4.6,8.5),0,G.z+rand(75,115));
  a.rotation.y = side<0? rand(.4,1.4):rand(-1.4,-.4);
  a.userData.side=side; a.userData.cross = G.distance>200 && Math.random()<0.10; // QA: tutorial zone mein raasta paar nahi
  if(a.userData.cross){ a.position.x=side*7; banner('🦌 Janwar raasta paar kar raha hai!',1400); }
  scene.add(a); MEGA.animals.push(a);
}
function buildButterflies(){
  const geo=new THREE.BufferGeometry(); const n=36; const pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){ pos[i*3]=rand(-7,7); pos[i*3+1]=rand(.6,2.6); pos[i*3+2]=rand(0,60); }
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  MEGA.butterflies=new THREE.Points(geo,new THREE.PointsMaterial({color:0xf9a8d4,size:.16,transparent:true,opacity:.9}));
  scene.add(MEGA.butterflies);
}
function updateWildlife(dt,t){
  if(!MEGA.butterflies) buildButterflies();
  const show = save.settings.quality!=='low';
  MEGA.butterflies.visible=show && !autoPhone() && G.state==='playing';
  if(MEGA.butterflies.visible){ MEGA.butterflies.position.z=G.z+10; MEGA.butterflies.position.y=Math.sin(t*2.3)*.25; MEGA.butterflies.rotation.y=Math.sin(t*.4)*.15; }
  if(G.state!=='playing') { MEGA.animals.forEach(a=>a.visible=false); return; }
  if(!MEGA._aniT) MEGA._aniT=2;
  MEGA._aniT-=dt;
  if(MEGA._aniT<=0){ MEGA._aniT=rand(3.5,7); if(MEGA.animals.length<(save.settings.quality==='high'?8:save.settings.quality==='medium'?5:autoPhone()?3:6)) spawnAnimal(); }
  MEGA.soundT-=dt;
  if(MEGA.soundT<=0){ MEGA.soundT=rand(7,15); if(Math.random()<.6) AudioSys.tone(rand(1200,1900),.12,'sine',.035,rand(1600,2400)); }
  for(let i=MEGA.animals.length-1;i>=0;i--){
    const a=MEGA.animals[i], u=a.userData; a.visible=true;
    const dz=a.position.z-G.z;
    if(dz<-18){ scene.remove(a); MEGA.animals.splice(i,1); continue; }
    const near = Math.abs(dz)<16;
    if(u.cross && dz<55 && dz>4){
      u.state='cross'; a.position.x += (u.side<0?1:-1)*dt*3.2; a.rotation.y=u.side<0?Math.PI/2:-Math.PI/2;
      if(Math.abs(a.position.x-G.x)<.85 && Math.abs(dz)<.8 && G.y<.75 && !u.bonusDone){ u.bonusDone=true; G.slowmo=.25; toast('🦌 Janwar se bache!'); AudioSys.tone(700,.15,'triangle',.1,500); }
    } else if(near && Math.abs(a.position.x)<9){
      u.state='flee'; a.position.x += Math.sign(a.position.x||1)*dt*5.5; a.position.z += dt*2;
      a.rotation.y = Math.sign(a.position.x||1)>0? Math.PI/2.4 : -Math.PI/2.4;
    } else {
      u.state = Math.sin(t*.5+u.ph)>0?'graze':'walk';
      if(u.state==='walk') a.position.z += Math.cos(a.rotation.y)*dt*.7, a.position.x += Math.sin(a.rotation.y)*dt*.7;
    }
    if(dz>62){ a.visible=false; continue; } a.visible=true;
    const run = u.state==='flee'||u.state==='cross';
    const sw=Math.sin(t*(run?13:5)+u.ph)*(run?.75:.28);
    u.legs.forEach((l,j)=>{ l.rotation.x=(j===0||j===3)?sw:-sw; });
    u.neck.rotation.x = u.state==='graze'? .55+Math.sin(t*1.3+u.ph)*.14 : Math.sin(t*2+u.ph)*.08;
    u.head.rotation.y = Math.sin(t*.9+u.ph)*.35;
    u.tail.rotation.z = Math.sin(t*3+u.ph)*.45;
    a.position.y = run? Math.abs(Math.sin(t*13+u.ph))*.12 : 0;
    if(u.golden && !u.bonusDone && Math.abs(dz)<2.5){ u.bonusDone=true; const b=100; G.coins+=b; banner('✨ Golden janwar! +🪙'+b,1800); burst(a.position.x,1.6,a.position.z,50,0xffd34d,2.5,3.5); AudioSys.fanfare(); }
  }
}
/* ---- Boss ---- */
function buildBossCroc(tint,scale){
  const g=new THREE.Group(); const mat=megaMat(tint), belly=megaMat(0xfde68a), dark=megaMat(0x111827), red=megaMat(0xdc2626);
  const body=new THREE.Mesh(cachedGeo('bossBody',()=>new THREE.SphereGeometry(1,12,10)),mat); body.scale.set(1.05,1.25,.95); body.position.y=1.65; body.castShadow=true; g.add(body);
  const bel=new THREE.Mesh(cachedGeo('bossBelly',()=>new THREE.SphereGeometry(.82,10,8)),belly); bel.scale.set(.82,1.15,.55); bel.position.set(0,1.5,.55); g.add(bel);
  const head=new THREE.Group(); head.position.set(0,3.15,.25); g.add(head);
  const skull=new THREE.Mesh(cachedGeo('bossHead',()=>new THREE.SphereGeometry(.72,12,10)),mat); skull.scale.set(1,.78,1.35); head.add(skull);
  const jaw=new THREE.Mesh(cachedGeo('bossJaw',()=>new THREE.BoxGeometry(.85,.22,1.25)),mat); jaw.position.set(0,-.42,.55); head.add(jaw);
  for(let i=0;i<8;i++){ const tooth=new THREE.Mesh(cachedGeo('bossTooth',()=>new THREE.ConeGeometry(.07,.28,6)),megaMat(0xffffff)); tooth.position.set(-.35+(i%2)*.7,-.28,-.1+Math.floor(i/2)*.38); tooth.rotation.x=Math.PI; head.add(tooth); }
  [-1,1].forEach(s=>{ const eye=new THREE.Mesh(cachedGeo('bossEye',()=>new THREE.SphereGeometry(.13,8,8)),red); eye.position.set(s*.38,.34,.55); head.add(eye);
    const arm=new THREE.Group(); arm.position.set(s*1.05,2.25,0); g.add(arm);
    const am=new THREE.Mesh(cachedGeo('bossArm',()=>new THREE.CylinderGeometry(.22,.16,1.7,8)),mat); am.position.y=-.8; arm.add(am); arm.rotation.z=s*.45; arm.name=s<0?'armL':'armR';
    const leg=new THREE.Mesh(cachedGeo('bossLeg',()=>new THREE.CylinderGeometry(.34,.26,1.15,8)),mat); leg.position.set(s*.55,.55,0); g.add(leg); });
  const tail=new THREE.Mesh(cachedGeo('bossTail',()=>new THREE.CylinderGeometry(.12,.48,2.6,8)),mat); tail.position.set(0,.75,-1.7); tail.rotation.x=1.15; g.add(tail);
  for(let i=0;i<6;i++){ const spike=new THREE.Mesh(cachedGeo('bossSpike',()=>new THREE.ConeGeometry(.16,.5,6)),dark); spike.position.set(0,2.85-i*.32,-.55-i*.28); g.add(spike); }
  const blob=new THREE.Mesh(cachedGeo('bossBlob',()=>new THREE.PlaneGeometry(3.4,3.4)),
    shared('aniBlobMat',()=>new THREE.MeshBasicMaterial({map:TEX.blob,transparent:true,opacity:.42,depthWrite:false})));
  blob.rotation.x=-Math.PI/2; blob.position.y=.04; g.add(blob);
  g.scale.setScalar(scale); g.userData={head,jaw,tail}; return g;
}
const BOSS_TINTS=[0x2f9e44,0xb45309,0x7dd3fc,0x166534,0x581c87];
const BOSS_NAMES=['🌴 Jungle Magarmachh','🏜️ Desert Magarmachh','🧊 Ice Magarmachh','🌑 Dark Forest Magarmachh','🌋 Volcano Magarmachh'];
function clearBossTele(b){ if(b&&b.tele){ scene.remove(b.tele.mesh); if(b.tele.rock) scene.remove(b.tele.rock); b.tele=null; } }
function startBoss(){
  const final = G.distance>=4900 && !MEGA._finalDone;
  const idx=Math.floor(G.distance/1000);
  const hp=final?14:Math.min(12,7+idx); // difficulty: har boss pehle se sakht
  const name=final?'👑 FINAL BOSS — Magarmachh Raja':BOSS_NAMES[idx%BOSS_NAMES.length]+' Boss';
  const group=buildBossCroc(BOSS_TINTS[idx%BOSS_TINTS.length], final?1.55:1.25);
  scene.add(group);
  MEGA.boss={group,hp,max:hp,t:0,atkT:2.2,tele:null,final,idx,name,atkCount:0,lunge:0};
  banner('🐊 '+name+' aa gaya! Attacks se bacho!',2800);
  AudioSys.tone(98,.7,'sawtooth',.22,55); G.shake=Math.max(G.shake,.5);
  updateBossHUD();
}
function updateBossHUD(){
  let el=$('boss-bar');
  if(!el){ el=document.createElement('div'); el.id='boss-bar'; el.innerHTML='<div id="boss-name">🐊 BOSS</div><div class="boss-track"><div id="boss-fill"></div></div>'; document.body.appendChild(el); }
  if(!MEGA.boss){ el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  $('boss-name').textContent=MEGA.boss.name+' · HP '+MEGA.boss.hp+'/'+MEGA.boss.max;
  $('boss-fill').style.width=(MEGA.boss.hp/MEGA.boss.max*100)+'%';
}
function endBoss(win){
  const b=MEGA.boss; if(!b) return;
  clearBossTele(b);
  scene.remove(b.group); MEGA.boss=null; updateBossHUD();
  if(win){
    save.stats.bossWins++;
    const coins=b.final?1500:700, dia=b.final?25:10;
    grantReward('🐊 Boss jeeta', coins, dia);
    if(b.final) MEGA._finalDone=true;
    if(!save.sheruOwned.includes('sp_royal')) save.sheruOwned.push('sp_royal');
    persist(); refreshMenu();
    banner('🏆 BOSS HARA! +🪙'+coins+' +💎'+dia,3200); AudioSys.fanfare();
    burst(G.x,2.6,G.z+3,110,0xffd34d,4,6);
    toast('👑 Royal outfit unlock! Shop mein pehno'); checkAchievements();
  }
}
function updateBoss(dt,t){
  if(G.state!=='playing'){ if(MEGA.boss) updateBossHUD(); return; }
  if(!MEGA.boss && G.distance>=MEGA.bossNext && MEGA.mode==='endless') startBoss();
  const b=MEGA.boss; if(!b) return;
  b.t+=dt;
  const g=b.group;
  if(b.lunge>0) b.lunge=Math.max(0,b.lunge-dt*1.6);
  const lungeK=Math.sin(clamp(b.lunge,0,1)*Math.PI);
  g.position.set(G.x*.55, Math.abs(Math.sin(t*7))*.18+lungeK*.5, G.z-7.5+lungeK*5.6);
  g.rotation.y=Math.sin(t*1.4)*.16;
  g.userData.head.rotation.x=Math.sin(t*2.2)*.12;
  g.userData.jaw.position.y=-.42-Math.abs(Math.sin(t*3.2))*.22;
  g.userData.tail.rotation.z=Math.sin(t*4)*.35;
  ['armL','armR'].forEach((n,i)=>{ const a=g.getObjectByName(n); if(a) a.rotation.x=Math.sin(t*7+(i?Math.PI:0))*.8; });
  if(b.tele){
    b.tele.t-=dt;
    b.tele.mesh.traverse(o=>{ if(o.material&&o.material.transparent) o.material.opacity=.35+Math.abs(Math.sin(t*14))*.4; });
    b.tele.mesh.position.z=G.z+16;
    if(b.tele.rock){ const k=clamp(1-b.tele.t/b.tele.dur,0,1); b.tele.rock.position.set(LANES[b.tele.lane],9-k*k*8.2,G.z+1.2); b.tele.rock.rotation.x+=dt*4; }
    if(b.tele.t<=0){
      const type=b.tele.type, lane=b.tele.lane; clearBossTele(b);
      let hit=false;
      if(type==='slam'){ burst(LANES[lane],.4,G.z+1,60,0xef4444,3,4); hit=(G.lane===lane&&G.y<.7); }
      else if(type==='charge'){ b.lunge=1; burst(G.x,.4,G.z-1,70,0xfb923c,3.4,4); hit=(G.y<.85); } // jump karke bacho
      else { burst(LANES[lane],.5,G.z+1.2,60,0xa78bfa,3,4.4); hit=(G.lane===lane&&G.y<1.2&&G.sliding<=0); } // rock: slide/jump/lane
      G.shake=Math.max(G.shake,.65); AudioSys.tone(65,.4,'sine',.4,35);
      if(hit && G.jet<=0 && G.invuln<=0){ crash(); }
      else { b.hp--; toast('💥 Boss attack dodge! Boss HP '+b.hp); AudioSys.power(); updateBossHUD(); if(b.hp<=0){ endBoss(true); MEGA.bossNext=Math.floor(G.distance/1000+1)*1000; } }
      b.atkT=Math.max(1.9,rand(2.6,3.6)-b.idx*.18); // aage ke boss tez attack karte hain
    }
  } else {
    b.atkT-=dt;
    if(b.atkT<=0){
      b.atkCount++;
      const type=['slam','charge','rock'][(b.atkCount+Math.floor(rand(0,2)))%3];
      const lane=Math.floor(rand(0,3));
      const color=type==='slam'?0xef4444:type==='charge'?0xfb923c:0xa78bfa;
      const width=type==='charge'?7.2:2.1;
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,34),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.5,depthWrite:false}));
      mesh.rotation.x=-Math.PI/2; mesh.position.set(type==='charge'?0:LANES[lane],.06,G.z+16); scene.add(mesh);
      let rock=null;
      if(type==='rock'){ rock=new THREE.Mesh(cachedGeo('fallRock',()=>new THREE.DodecahedronGeometry(0.85,0)),MAT.darkSteel); rock.castShadow=true; scene.add(rock); }
      const dur=Math.max(.95,1.25-b.idx*.06);
      b.tele={type,lane,t:dur,dur,mesh,rock};
      banner(type==='slam'?'⚠️ Boss slam! Lane badlo!':type==='charge'?'⚠️ Boss CHARGE! Jump karo!':'⚠️ Boss ne patthar phenka! Slide ya lane badlo!',1200);
      AudioSys.tone(880,.18,'square',.12,660);
    }
  }
  if(b.t>75) endBoss(false);
}
/* ---- Race ---- */
function ensureTourney(){
  if(!save.tourney||save.tourney.week!==weekKey()) save.tourney={week:weekKey(),bestPos:0,claimed:false};
  return save.tourney;
}
function raceHTML(){
  const tr=ensureTourney();
  const hist=(save.raceHistory||[]).slice(0,5).map(r=>`<div class="row-item"><div class="grow"><div class="name">🏁 Position ${r.pos}/4</div><div class="sub">${r.date} · ${r.time}s</div></div></div>`).join('');
  return `<p class="muted">Tiger, Cheetah aur Wolf ke saath 1000m race! Ye AI competitors hain (online multiplayer ke liye server chahiye).</p>
  <h3 style="margin:14px 0 6px">🎚️ Difficulty chuno</h3>
  <div class="row-item"><div class="grow"><div class="name">🟢 Easy</div><div class="sub">Dheere competitors, normal reward</div></div><button class="small-btn" data-race-diff="easy">Race ▶</button></div>
  <div class="row-item"><div class="grow"><div class="name">🟡 Normal</div><div class="sub">Barabar ki takkar, 1.5× reward</div></div><button class="small-btn" data-race-diff="normal">Race ▶</button></div>
  <div class="row-item"><div class="grow"><div class="name">🔴 Hard</div><div class="sub">Bahut tez competitors, 2× reward</div></div><button class="small-btn" data-race-diff="hard">Race ▶</button></div>
  <h3 style="margin:18px 0 6px">🏆 Weekly Tournament</h3>
  <div class="row-item"><div class="grow"><div class="name">${tr.bestPos?('Is hafte best position: '+tr.bestPos+'/4'):'Is hafte abhi race nahi ki'}</div>
  <div class="sub">Position 1 = 🪙500+💎10 · Position 2 = 🪙250+💎5 (hafte mein ek baar)</div></div>
  <button class="small-btn" data-tourney-claim="1" ${(!tr.bestPos||tr.bestPos>2||tr.claimed)?'disabled':''}>${tr.claimed?'Claimed ✓':'Claim 🏆'}</button></div>
  <h3 style="margin:18px 0 6px">📋 Race History (wins: ${save.raceWins||0})</h3>${hist||'<p class="muted">Abhi koi race nahi</p>'}`;
}
function startRace(diff){
  diff=diff||'normal';
  MEGA.mode='race'; MEGA._keepMode=true; startRun();
  const species=['tiger','cheetah','wolf'];
  const racers=species.map((sp,i)=>{
    const a=buildAnimal(sp,false); a.scale.multiplyScalar(1.15);
    const x=[-3.7,3.7,-5.1][i]; a.position.set(x,0,0); scene.add(a);
    return {a,sp,x,dist:0,speed:rand(19,21.5),ph:rand(0,6)};
  });
  MEGA.race={racers,finish:1000,count:3.2,done:false,diff};
  G.state='countdown';
  banner('🏁 Race shuru hone wali hai… 3',900);
}
function updateRace(dt,t){
  const r=MEGA.race; if(!r) return;
  let el=$('race-pos');
  if(!el){ el=document.createElement('div'); el.id='race-pos'; document.body.appendChild(el); }
  if(G.state==='countdown'){
    r.count-=dt;
    const n=Math.ceil(r.count);
    el.textContent=n>0?('🏁 '+n):'🏁 GO!';
    el.classList.remove('hidden');
    if(r.count<=0){ G.state='playing'; banner('🏁 GO! Bhaago!',900); setTimeout(()=>el.classList.add('hidden'),700); }
    r.racers.forEach(x=>{ x.a.position.z=G.z; });
    return;
  }
  if(G.state!=='playing'){ el.classList.add('hidden'); return; }
  const diff=(r.diff==='easy'?0.88:r.diff==='hard'?1.14:1.0)+Math.min(.15,(save.raceWins||0)*.015);
  r.racers.forEach(x=>{
    const rubber=clamp((G.distance-x.dist)*.004,-1.6,1.9);
    x.speed=clamp(x.speed+rand(-.6,.6)*dt,18.5,25.5*diff);
    x.dist+=(x.speed+rubber)*dt;
    x.a.position.set(x.x,Math.abs(Math.sin(t*12+x.ph))*.14,x.dist);
    x.a.rotation.y=0;
    const sw=Math.sin(t*12+x.ph)*.8;
    x.a.userData.legs.forEach((l,j)=>l.rotation.x=(j===0||j===3)?sw:-sw);
    x.a.userData.tail.rotation.z=Math.sin(t*5+x.ph)*.5;
  });
  const pos=1+r.racers.filter(x=>x.dist>G.distance).length;
  el.textContent='🏁 Position '+pos+'/4 · '+Math.floor(G.distance)+'/1000m';
  el.classList.remove('hidden');
  if(!r.done && G.distance>=r.finish){
    r.done=true;
    const mult=r.diff==='hard'?2:r.diff==='normal'?1.5:1;
    const base=[{c:800,d:15},{c:450,d:8},{c:250,d:4},{c:100,d:1}][pos-1];
    const rewards={c:Math.round(base.c*mult),d:Math.round(base.d*mult)};
    const tr=ensureTourney(); if(!tr.bestPos||pos<tr.bestPos) tr.bestPos=pos;
    save.stats.cleanRuns++;
    grantReward('🏁 Race position ' + pos, rewards.c, rewards.d);
    if(pos===1) save.raceWins=(save.raceWins||0)+1;
    save.raceHistory=save.raceHistory||[]; save.raceHistory.unshift({pos,date:new Date().toLocaleDateString(),time:Math.round(G.runTime)}); save.raceHistory=save.raceHistory.slice(0,10);
    persist(); refreshMenu();
    checkAchievements(); banner('🏁 Race khatam! Position '+pos+' · +🪙'+rewards.c+' +💎'+rewards.d,3600);
    AudioSys.fanfare(); burst(G.x,2.6,G.z+2,100,0xfbbf24,4,6);
    el.classList.add('hidden');
    setTimeout(()=>{ if(G.state==='playing') crash(); },2500);
  }
}
function clearRace(){ if(MEGA.race){ MEGA.race.racers.forEach(x=>scene.remove(x.a)); MEGA.race=null; } const el=$('race-pos'); if(el) el.classList.add('hidden'); }
/* ---- Story ---- */
const STORY_WORLDS=[
 {name:'🌴 Green Jungle',place:1,desc:'Jungle mein Sheru ka safar shuru!'},
 {name:'🏔️ Snow Mountains',place:0,desc:'Barfili chotiyon par daud!'},
 {name:'🏜️ Burning Desert',place:5,desc:'Garam registan, tez daud!'},
 {name:'🏛️ Ancient Temple',place:9,desc:'Purane mandir mein khazana chhupa hai!'},
 {name:'🌑 Dark Forest',place:4,desc:'Andheri gufa se niklo!'},
 {name:'🌉 Waterfall Valley',place:6,desc:'Nadi aur jharne ke saath daud!'},
 {name:'🌋 Volcano World',place:8,desc:'Lava ki naaliyon se bacho!'},
 {name:'🌃 Futuristic Neon City',place:10,desc:'Neon sheher ki final daud!'},
];
function storyMission(w,i){
  const types=[{k:'distance',label:'m daudo',t:400+i*180+w*120},{k:'coins',label:'coins lo',t:25+i*12+w*8},{k:'score',label:'score banao',t:1500+i*700+w*500}];
  const m=types[i%3];
  if(i===9) return {k:'distance',label:'m daudo — ⭐ FINAL CHALLENGE',t:Math.round((400+9*180+w*120)*1.6),reward:(120+9*40+w*60)*2,final:true};
  return {...m,reward:120+i*40+w*60};
}
function storyDoneCount(w){ const d=(save.story&&save.story.done)||{}; let n=0; for(let i=0;i<10;i++) if(d[w+'-'+i]) n++; return n; }
function storyUnlocked(w){ return w===0||storyDoneCount(w-1)>=3; }
function storyHTML(){
  return STORY_WORLDS.map((w,wi)=>{
    const un=storyUnlocked(wi), done=storyDoneCount(wi);
    let missions='';
    if(un) for(let i=0;i<10;i++){ const m=storyMission(wi,i); const isDone=save.story&&save.story.done&&save.story.done[wi+'-'+i];
      missions+=`<div class="row-item"><div class="grow"><div class="name">${isDone?'✅':(i===9?'⭐':'🎯')} Mission ${i+1}${i===9?' — FINAL CHALLENGE':''}: ${m.t} ${m.label}</div><div class="sub">Reward 🪙${m.reward}</div></div><button class="small-btn" data-story="${wi}-${i}" ${isDone?'disabled':''}>${isDone?'Done':'Play ▶'}</button></div>`; }
    return `<h3 style="margin:16px 0 4px">${un?w.name:'🔒 '+w.name} <span class="sub">(${done}/10)</span></h3><div class="progress"><div style="width:${done*10}%"></div></div><p class="muted">${un?w.desc:'Pichhle world ke 3 mission poore karo'}</p>${missions}`;
  }).join('');
}
function startStory(w,i){
  MEGA.mode='story'; MEGA.story={w,i,...storyMission(w,i)}; MEGA._keepMode=true;
  startRun();
  applyPlace(STORY_WORLDS[w].place);
  banner(STORY_WORLDS[w].name+' · Mission '+(i+1)+': '+MEGA.story.t+' '+MEGA.story.label,3200);
}
function checkStoryEnd(){
  if(MEGA.mode!=='story'||!MEGA.story) return;
  const s=MEGA.story; const val=s.k==='distance'?G.distance:s.k==='coins'?G.coins:G.score;
  if(val>=s.t){
    save.story=save.story||{done:{}}; save.story.done=save.story.done||{};
    if(!save.story.done[s.w+'-'+s.i]){
      const before=storyDoneCount(s.w);
      save.story.done[s.w+'-'+s.i]=true; save.stats.missionsDone=(save.stats.missionsDone||0)+1; grantReward('📖 Story Mission', s.reward, 2); save.stats.cleanRuns++;
      const after=storyDoneCount(s.w);
      let extra='';
      if(after>=10 && !(save.story.worldBonus&&save.story.worldBonus[s.w])){
        save.story.worldBonus=save.story.worldBonus||{}; save.story.worldBonus[s.w]=true;
        grantReward('👑 World Complete', 1000, 20); extra=' 👑 WORLD COMPLETE! +🪙1000 +💎20';
        [0xfbbf24,0x38bdf8,0xf472b6].forEach((c,ci)=>setTimeout(()=>burst(G.x,2.6,G.z+2,90,c,4,6),ci*250));
      } else if(before<3 && after>=3 && s.w<7) extra=' 🔓 Naya world unlock: '+STORY_WORLDS[s.w+1].name+'!';
      persist(); refreshMenu();
      checkAchievements(); setTimeout(()=>banner('🌟 Story Mission Complete! +🪙'+s.reward+' +💎2'+extra,3800),400); AudioSys.fanfare(); }
  }
  MEGA.story=null;
}
/* ---- Camera / replay / photo ---- */
function megaCamera(dt,t){
  const mode=save.settings.camera||'follow';
  if(G.state!=='playing'&&G.state!=='caught') return false;
  if(MEGA.photo){
    camera.position.set(G.x+Math.sin(MEGA.photoAngle)*7,2.4,G.z+Math.cos(MEGA.photoAngle)*7);
    camera.lookAt(G.x,1.3,G.z); return true;
  }
  if(MEGA.replay){
    camera.position.set(G.x+8.5,2.6,G.z+2); camera.lookAt(G.x,1.2,G.z+4); return true;
  }
  if(mode==='front'){ camera.position.set(G.x*.7,2.3,G.z+10.5); camera.lookAt(G.x,1.35,G.z); return true; }
  if(mode==='side'){ camera.position.set(G.x+10.5,2.7,G.z+1); camera.lookAt(G.x,1.25,G.z+5); return true; }
  if(mode==='auto'&&G.speed>36){ camera.position.set(camState.x,5.6,G.z-12.5); camera.lookAt(camState.lookX,1.3,G.z+13); return true; }
  return false;
}
function takeScreenshot(){
  try{
    renderer.render(scene,camera);
    const a=document.createElement('a'); a.download='sheru-bhai.png'; a.href=renderer.domElement.toDataURL('image/png'); a.click();
    toast('📸 Screenshot save ho gaya!');
  }catch(e){ toast('📸 Screenshot nahi ho paya'); }
}
function startReplay(){
  const sm=G.ghostRec&&G.ghostRec.length>10?G.ghostRec:(save.ghost&&save.ghost.samples);
  if(!sm||sm.length<10){ toast('🎬 Replay ke liye pehle ek run khelo'); return; }
  hide('gameover'); show('hud');
  MEGA.replay={samples:sm.slice(-75),t:0};
  G.state='replay'; banner('🎬 Replay — side camera',1800);
}
function updateReplay(dt,t){
  if(!MEGA.replay) return;
  const r=MEGA.replay; r.t+=dt;
  const sm=r.samples; const idx=clamp(Math.floor(r.t/0.2),0,sm.length-1); const s=sm[idx];
  G.x=s[2]; G.y=s[3]; G.z=s[1]; G.sliding=s[4]?0.5:0;
  runner.group.position.set(G.x,G.y,G.z);
  if(idx>=sm.length-1||r.t>16){ MEGA.replay=null; G.state='gameover'; show('gameover'); banner('🎬 Replay khatam',1400); }
}
function megaUpdate(dt,t){
  updateWildlife(dt,t);
  updateBoss(dt,t);
  updateRace(dt,t);
  updateReplay(dt,t);
  const dEl=$('menu-diamonds'); if(dEl) dEl.textContent=save.diamonds||0;
}
function megaWire(){
  const race=$('btn-race'), story=$('btn-story');
  if(race) race.onclick=()=>{ AudioSys.init(); openPanel('🏁 Racing — AI Competitors',raceHTML(),'menu'); wirePanel(); };
  if(story) story.onclick=()=>{ AudioSys.init(); openPanel('📖 Story Mode — 8 Worlds',storyHTML(),'menu'); wirePanel(); };
  const rep=$('btn-replay'); if(rep) rep.onclick=()=>startReplay();
  const shot=$('btn-shot'); if(shot) shot.onclick=(e)=>{ e.stopPropagation(); takeScreenshot(); };
  const photo=$('btn-photo'); if(photo) photo.onclick=(e)=>{ e.stopPropagation();
    if(G.state==='playing'){ MEGA.photo=true; G.state='photo'; banner('📷 Photo Mode — drag ghumao, phir 📸 dabao',2400); }
    else if(G.state==='photo'){ takeScreenshot(); MEGA.photo=false; G.state='playing'; }
  };
  let dragX=null;
  window.addEventListener('pointerdown',e=>{ if(G.state==='photo') dragX=e.clientX; });
  window.addEventListener('pointermove',e=>{ if(G.state==='photo'&&dragX!==null){ MEGA.photoAngle+=(e.clientX-dragX)*.01; dragX=e.clientX; } });
  window.addEventListener('pointerup',()=>dragX=null);
}

/* ---------------- buttons ---------------- */
function wireButtons() {
  megaWire();
  const click = (id, fn) => $(id).addEventListener('click', () => { AudioSys.init(); fn(); });
  click('btn-missions', () => { openPanel('🎯 Missions', missionsHTML(), 'menu'); wirePanel(); AudioSys.click(); });
  click('btn-shop', () => { openShop(); AudioSys.click(); });
  click('btn-spin', () => { openPanel('🎡 Lucky Spin', spinHTML(), 'menu'); wirePanel(); AudioSys.click(); });
  click('btn-records', () => { openPanel('🏆 Records', recordsHTML(), 'menu'); wirePanel(); AudioSys.click(); });
  const rewBtn = $('btn-rewards'); if (rewBtn) rewBtn.addEventListener('click', () => { AudioSys.init(); openRewards('daily'); AudioSys.click(); });
  // Drag on the transparent preview area (outside the sheet) rotates Sheru 360°.
  let shopDragX = null;
  const wrap = $('panel-wrap');
  wrap.addEventListener('pointerdown', (e) => {
    if (shopState.open && (e.target === wrap || e.target.classList.contains('shop-hint'))) {
      shopDragX = e.clientX;
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
    }
  });
  wrap.addEventListener('pointermove', (e) => {
    if (shopDragX === null || !shopState.open) return;
    shopState.rotY += (e.clientX - shopDragX) * 0.012;
    shopState.rotTarget = shopState.rotY;
    shopDragX = e.clientX;
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
    wrap.addEventListener(ev, () => { shopDragX = null; }));
  click('btn-howto', () => { openPanel('❓ How to Play', howtoHTML(), 'menu'); AudioSys.click(); });
  click('btn-settings', () => { openPanel('⚙️ Settings', settingsHTML(), 'menu'); wirePanel(); AudioSys.click(); });
  click('panel-close', () => { closePanel(); AudioSys.click(); });
click('btn-daily', () => { openRewards('daily'); AudioSys.click(); });
  click('btn-pause', pauseGame);
  click('btn-resume', resumeGame);
  click('btn-restart-pause', () => { hide('pause'); startRun(); });
  click('btn-settings-pause', () => { openPanel('⚙️ Settings', settingsHTML(), 'pause'); wirePanel(); });
  click('btn-quit-pause', toMenu);
  click('btn-restart', async () => { await Poki.commercialBreak(); startRun(); });
  click('btn-quit-go', toMenu);
  click('btn-revive-coins', () => {
    if (save.bank < 50 || G.revived) return;
    save.bank -= 50; persist(); revive();
  });
  click('btn-revive-ad', async () => {
    if (G.revived) return;
    const rewarded = Poki.rewardedBreak();
    if (rewarded) {
      const ok = await rewarded.catch(() => false);
      if (ok) revive(); else toast('Ad not completed — no revive');
      return;
    }
    // No Poki SDK (standalone/GitHub Pages): clearly simulated in-game countdown.
    G.state = 'ad'; hide('gameover'); show('ad-modal');
    let n = 3; $('ad-count').textContent = n; $('ad-fill').style.width = '0%';
    const iv = setInterval(() => {
      n--;
      $('ad-fill').style.width = ((3 - n) / 3 * 100) + '%';
      if (n > 0) $('ad-count').textContent = n;
      else { clearInterval(iv); hide('ad-modal'); revive(); }
    }, 1000);
  });
}

/* ---------------- resize / boot ---------------- */
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 120));

/* FPS counter (testing ke liye, settings se ON/OFF, default band) */
let fpsEl = null, fpsAcc2 = 0, fpsFrames2 = 0;
function updateFpsOverlay(rawDt, force) {
  if (!save.settings.fps) { if (fpsEl) fpsEl.style.display = 'none'; return; }
  if (!fpsEl) { fpsEl = document.createElement('div'); fpsEl.id = 'fps-counter'; document.body.appendChild(fpsEl); }
  fpsEl.style.display = 'block';
  fpsAcc2 += rawDt; fpsFrames2++;
  if (!force && fpsAcc2 < 0.5) return;
  const fps = fpsFrames2 / Math.max(0.001, fpsAcc2);
  fpsAcc2 = 0; fpsFrames2 = 0;
  const info = renderer.info.render;
  fpsEl.textContent = Math.round(fps) + ' FPS · ' + info.calls + ' draws · ' + Math.round(info.triangles / 1000) + 'k tris';
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
async function boot() {
  const steps = [
    ['Painting trains & city…', () => { buildTextures(); buildMaterials(); }],
    ['Duniya ban rahi hai…', () => {
      world = createWorld({ MAT, TEX, makeTex, stdMat, shared, cachedGeo, glowSprite, rand, pick, PHONE, LANES, lampGlows, signalMats });
    }],
    ['Warming up Sheru Bhai…', () => { buildRunner(); buildOfficer();
      backpack = world.buildBackpack(); backpack.position.set(0, 0.38, -0.36); backpack.visible = false; runner.parts.torso.add(backpack); }],
    ['Sheru Bhai aa raha hai…', async () => { await Promise.all([
      Promise.race([loadSheruGLB(), new Promise((r) => setTimeout(r, 15000))]),
      Promise.race([loadCrocGLB(), new Promise((r) => setTimeout(r, 15000))]),
    ]); }],
    ['Taiyari ho rahi hai…', () => { applyQuality(); prewarm(); }],
    ['Tuning lights…', () => { applyDistrictTheme(0); applyQuality(); onResize(); wireButtons(); resetRun(); }],
  ];
  for (let i = 0; i < steps.length; i++) {
    $('load-text').textContent = steps[i][0];
    $('load-fill').style.width = ((i + 1) / steps.length * 100) + '%';
    await nextFrame();
    await steps[i][1]();
  }
  await nextFrame();
  hide('loading'); show('menu'); refreshMenu();
  G.state = 'menu';
  Poki.loadingFinished();
  if (window.__lazyPrewarm) { const q = window.__lazyPrewarm; window.__lazyPrewarm = null;
    // Build one pooled item at a time in menu idle only — never during a
    // run (a segment/train build mid-run is a visible hitch).
    const step = () => { if (!q.length) return; if (G.state === 'playing') { setTimeout(step, 500); return; } const f = q.shift(); try { f(); } catch (e) {} setTimeout(step, 60); };
    setTimeout(step, 800); }
  let last = performance.now(), dtSmooth = 1 / 60;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const rawDt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now;
    // Light dt smoothing: absorbs 1-frame hitches (GC, texture upload)
    // without changing average game speed.
    dtSmooth += (rawDt - dtSmooth) * 0.35;
    const dt = clamp(dtSmooth, 0.001, 0.05);
    if (G.state !== 'paused' && G.state !== 'ad') {
      // Physics substeps (anti-tunneling); visuals/animation/camera run
      // ONCE on the last substep with the full frame dt.
      const steps = G.state === 'playing' ? clamp(Math.ceil(G.speed * dt / 0.45), 1, 6) : 1;
      for (let i = 0; i < steps; i++) update(dt / steps, i === steps - 1, dt);
    }
    syncCoins();
    renderer.render(scene, camera);
    updateFpsOverlay(rawDt); // always: hides itself when toggled off
  });
}
boot().catch((err) => {
  $('load-text').textContent = 'Load nahi hua — internet check karke page refresh karo. (' + err.message + ')';
  console.error(err);
});


