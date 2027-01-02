// All sound effects and music are made on the spot, so there are no sound files.
// Only the Pokémon cries come from outside (see art.js).
import { getCry } from './art.js';

const KEY = 'card-battle-muted';

// Sound recipes. t is the start time in seconds.
export function makeFx(ctx, out) {
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  const env = (t, dur, vol, attack) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(out);
    return g;
  };
  const tone = (t, type, from, to, dur, vol, attack = 0.008) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(env(t, dur, vol, attack));
    o.start(t); o.stop(t + dur + 0.05);
  };
  const noise = (t, dur, filter, from, to, vol, q = 1, attack = 0.008) => {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf; s.loop = true;
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    s.connect(f).connect(env(t, dur, vol, attack));
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  };
  const notes = (t, list, step, type, vol, len = 1.4) => list.forEach((n, i) => n && tone(t + i * step, type, n, n, step * len, vol));

  const launch = {
    flame: (t) => { noise(t, 0.75, 'lowpass', 500, 2600, 1.8, 1, 0.08); tone(t, 'sawtooth', 90, 180, 0.6, 0.5); },
    drop: (t) => { noise(t, 0.7, 'bandpass', 500, 2400, 1.8, 1.5, 0.1); for (let i = 0; i < 6; i++) tone(t + i * 0.09, 'sine', 320 + i * 60, 900 + i * 90, 0.1, 0.35); },
    bolt: (t) => { for (let i = 0; i < 9; i++) { tone(t + i * 0.065, 'square', 1700 - i * 90, 120, 0.07, 0.16); noise(t + i * 0.065, 0.05, 'highpass', 3000, 5000, 0.3); } },
    leaf: (t) => { for (let i = 0; i < 6; i++) noise(t + i * 0.09, 0.14, 'bandpass', 1800 + i * 300, 5200, 1.8, 3); },
    orb: (t) => { tone(t, 'sine', 220, 1100, 0.7, 0.3, 0.05); tone(t, 'triangle', 227, 1180, 0.7, 0.25, 0.05); tone(t + 0.1, 'sine', 1500, 400, 0.5, 0.12); },
    shard: (t) => { for (let i = 0; i < 4; i++) { tone(t + i * 0.12, 'triangle', 190 - i * 15, 60, 0.16, 0.5); noise(t + i * 0.12, 0.1, 'lowpass', 1500, 300, 0.45); } },
  };
  return {
    tone, noise, launch,
    tap: (t) => tone(t, 'triangle', 520, 780, 0.09, 0.25),
    choose: (t) => notes(t, [523, 659, 1047], 0.07, 'square', 0.22),
    shout: (t) => {
      noise(t, 0.35, 'bandpass', 400, 4500, 0.6, 1.2, 0.12);
      tone(t + 0.3, 'sine', 170, 42, 0.5, 0.9);
      noise(t + 0.3, 0.25, 'lowpass', 2500, 200, 0.6);
      notes(t + 0.36, [392, 523, 659, 784], 0.09, 'sawtooth', 0.11);
    },
    enter: (t) => noise(t, 0.4, 'bandpass', 300, 3500, 1.6, 1.5, 0.15),
    charge: (t) => { tone(t, 'sawtooth', 90, 620, 0.6, 0.3, 0.3); tone(t, 'sine', 180, 1300, 0.6, 0.35, 0.3); },
    boom: (t, big) => {
      tone(t, 'sine', big ? 150 : 180, 32, big ? 0.9 : 0.55, 1);
      noise(t, big ? 1 : 0.55, 'lowpass', big ? 3500 : 2200, 90, 0.9);
    },
    hit: (t) => { tone(t, 'square', 320, 60, 0.16, 0.35); noise(t, 0.14, 'bandpass', 1800, 500, 0.8); },
    faint: (t) => { tone(t, 'square', 620, 70, 0.7, 0.18); tone(t + 0.55, 'sine', 110, 38, 0.35, 0.8); },
    // the two attacks pushing against each other
    clash: (t) => { noise(t, 0.85, 'bandpass', 300, 1800, 1.3, 0.8, 0.25); tone(t, 'sawtooth', 70, 210, 0.82, 0.3, 0.3); tone(t, 'square', 105, 330, 0.82, 0.12, 0.3); },
    firework: (t) => { tone(t, 'sine', 500, 1700, 0.22, 0.08); tone(t + 0.22, 'sine', 130, 45, 0.3, 0.4); noise(t + 0.22, 0.7, 'highpass', 1500, 5000, 0.28); },
    fanfare: (t) => {
      const chord = (at, list, len, vol) => list.forEach((n) => { tone(at, 'sawtooth', n, n, len, vol, 0.02); tone(at, 'square', n * 1.003, n * 1.003, len, vol * 0.5, 0.02); });
      [[0, 0.16], [0.17, 0.16], [0.34, 0.16], [0.51, 0.5]].forEach(([at, len]) => chord(t + at, [262, 330, 392, 523], len, 0.1));
      chord(t + 1.02, [233, 294, 349, 466], 0.42, 0.1); chord(t + 1.45, [262, 330, 392, 523], 0.28, 0.1); chord(t + 1.75, [294, 370, 440, 587], 0.28, 0.1);
      chord(t + 2.05, [330, 392, 523, 659], 1.8, 0.11);
      notes(t + 2.05, [1047, 1319, 1568, 2093, 1568, 2093, 2637], 0.11, 'triangle', 0.16, 2);
      for (const at of [0, 0.51, 1.02, 1.45, 1.75, 2.05]) { tone(t + at, 'sine', 150, 48, 0.25, 0.7); noise(t + at, at === 2.05 ? 1.4 : 0.15, 'highpass', 5000, 8000, 0.25); }
    },
    win: (t) => { notes(t, [523, 523, 523, 698, 0, 622, 698, 1047], 0.13, 'square', 0.16, 1.6); notes(t, [262, 0, 262, 349, 0, 311, 349, 523], 0.13, 'triangle', 0.35, 1.6); },
    lose: (t) => notes(t, [440, 415, 392, 330, 262], 0.22, 'triangle', 0.35, 1.5),
  };
}

let ctx = null, master, musicOut, fx, musicTimer = 0, musicWanted = false;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

// Browsers only allow sound after a tap.
function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -14; squash.ratio.value = 6;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    musicOut = ctx.createGain();
    musicOut.gain.value = 0.45;
    musicOut.connect(master);
    master.connect(squash).connect(ctx.destination);
    fx = makeFx(ctx, master);
  }
  if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {});
  if (musicWanted) startMusic();
}
addEventListener('pointerdown', unlock, true);
addEventListener('pointerup', unlock, true);
addEventListener('keydown', unlock, true);
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
});

const ready = () => ctx?.state === 'running' && !muted;
export const isMuted = () => muted;
export function setMuted(v) {
  muted = v;
  try { localStorage.setItem(KEY, v ? '1' : '0'); } catch {}
  if (master) master.gain.setTargetAtTime(v ? 0 : 0.6, ctx.currentTime, 0.02);
}
// play('boom', 0.5, true): half a second from now, big version
export function play(name, delay = 0, ...args) {
  if (ready()) fx[name](ctx.currentTime + 0.01 + delay, ...args);
}
export function playLaunch(kind, delay = 0) {
  if (ready()) fx.launch[kind](ctx.currentTime + 0.01 + delay);
}

const decoded = new Map();
// Some older iPhones can't play this file type. Then the other sounds simply carry on without it.
export async function cry(id, delay = 0, speed = 1) {
  if (!id || !ready()) return;
  const at = ctx.currentTime + delay;
  if (!decoded.has(id)) {
    const raw = await getCry(id);
    if (!raw) return;
    decoded.set(id, await ctx.decodeAudioData(raw.slice(0)).catch(() => null));
  }
  const buffer = decoded.get(id);
  if (!buffer || ctx.currentTime > at + 0.6) return;
  const s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = buffer; s.playbackRate.value = speed; g.gain.value = 0.8;
  s.connect(g).connect(master);
  s.start(Math.max(at, ctx.currentTime));
}

/* Battle music: an original four-bar loop */
const STEP = 60 / 152 / 4;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const ROOTS = [45, 41, 48, 43];
const TUNE = [
  69, 0, 72, 76, 0, 74, 72, 0, 69, 0, 72, 74, 76, 0, 72, 0,
  65, 0, 69, 72, 0, 74, 72, 0, 69, 0, 65, 69, 72, 0, 69, 0,
  67, 0, 72, 76, 0, 79, 76, 0, 72, 0, 76, 79, 81, 0, 79, 0,
  74, 0, 79, 78, 0, 74, 71, 0, 74, 76, 78, 79, 81, 0, 83, 0,
];
export function scheduleStep(m, i, t) {
  const root = ROOTS[Math.floor(i / 16) % 4], beat = i % 16;
  if (beat % 2 === 0) m.tone(t, 'sawtooth', hz(root - (beat % 4 ? 0 : 12)), hz(root - (beat % 4 ? 0 : 12)), STEP * 1.7, 0.28);
  if (TUNE[i]) m.tone(t, 'square', hz(TUNE[i]), hz(TUNE[i]), STEP * 1.6, 0.13);
  if (beat % 4 === 0) m.tone(t, 'sine', 140, 45, 0.16, 0.7);
  if (beat % 8 === 4) m.noise(t, 0.13, 'bandpass', 2200, 1200, 0.45);
  if (beat % 2) m.noise(t, 0.04, 'highpass', 7000, 9000, 0.14);
}
let step = 0, nextAt = 0, musicFx = null;
function startMusic() {
  if (musicTimer || !ctx) return;
  musicFx ??= makeFx(ctx, musicOut);
  step = 0; nextAt = 0;
  musicOut.gain.cancelScheduledValues(ctx.currentTime);
  musicOut.gain.setValueAtTime(0.45, ctx.currentTime);
  musicTimer = setInterval(() => {
    if (ctx.state !== 'running') return;
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.05;
    while (nextAt < ctx.currentTime + 0.3) {
      if (!muted) scheduleStep(musicFx, step, nextAt);
      step = (step + 1) % 64;
      nextAt += STEP;
    }
  }, 90);
}
export function music(on) {
  musicWanted = on;
  if (on) return startMusic();
  clearInterval(musicTimer); musicTimer = 0;
  if (ctx) musicOut.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
}
