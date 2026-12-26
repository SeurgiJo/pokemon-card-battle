// The attack scene: both Pokémon charge, fire at each other, and take the hit.
import * as sound from './sound.js';

// Look of each type: particle shape and colors [bright, main, dark background]
const LOOK = {
  n: ['shard', '#fff4d6', '#c9b89a', '#5d5245'], f: ['flame', '#ffe37a', '#ff6a1f', '#8c1f12'],
  w: ['drop', '#d8f6ff', '#2f9bf0', '#123f7d'], e: ['bolt', '#fffbd0', '#ffd21f', '#7a5a05'],
  g: ['leaf', '#dcff9e', '#4fbe45', '#1c5a2b'], i: ['shard', '#ffffff', '#8fe0ee', '#256a83'],
  h: ['shard', '#ffd9b0', '#e0572f', '#6e2016'], p: ['orb', '#f3c8ff', '#a84fd0', '#4a1a66'],
  d: ['shard', '#ffe9b0', '#d3a043', '#694718'], y: ['leaf', '#ffffff', '#a5c1f7', '#3b558f'],
  s: ['orb', '#ffe0ef', '#ff5f97', '#7a1d4a'], b: ['leaf', '#f1ffa5', '#a2bf2a', '#48570f'],
  r: ['shard', '#f2e3bc', '#b59c5a', '#4f4223'], o: ['orb', '#dccbff', '#7657b8', '#2b1d52'],
  a: ['flame', '#c5e3ff', '#5a5cf0', '#24217a'], k: ['orb', '#d9cfc6', '#6a5648', '#241c1a'],
  t: ['shard', '#ffffff', '#a9b8c6', '#435262'], c: ['orb', '#fff1fa', '#f29ad0', '#84365f'],
};

const T = { enter: 0.45, launch: 1.05, meet: 1.4, impact: 1.72, faint: 3, end: 3.4, endKo: 4 };
const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (v) => 1 - (1 - clamp(v)) ** 3;
const rand = (a, b) => a + Math.random() * (b - a);

let running = null;
export function stopScene() { running?.(); }

// White copy of a picture, used for the hit flash and the glow
function silhouette(img, w, h, color) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, h);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color; g.fillRect(0, 0, w, h);
  return c;
}

// me / opp: { img, art, name, look, max, from, to, hurt, note }  (note: small text under the damage)
export function playScene(canvas, { me, opp, line, typeLine, downLine, big }) {
  stopScene();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const g = canvas.getContext('2d');
  canvas.hidden = false;
  const dpr = Math.min(2, devicePixelRatio || 1);
  let W = 0, H = 0, wide = false;
  const fit = () => {
    W = canvas.clientWidth; H = canvas.clientHeight; wide = W > H;
    canvas.width = W * dpr; canvas.height = H * dpr;
  };
  fit();
  const anyKo = me.to === 0 || opp.to === 0;
  const end = anyKo ? T.endKo : T.end;

  const fighters = [me, opp].map((f, i) => {
    const [kind, bright, main, dark] = LOOK[f.look] ?? LOOK.n;
    const iw = f.img.naturalWidth || 63, ih = f.img.naturalHeight || 88;
    const w = Math.round((400 * iw) / Math.max(iw, ih)), h = Math.round((400 * ih) / Math.max(iw, ih));
    return { ...f, side: i, kind, bright, main, dark, rw: w / 400, rh: h / 400, white: silhouette(f.img, w, h, '#fff'), glow: silhouette(f.img, w, h, bright), ko: f.to === 0 };
  });
  const home = (i) => (wide ? [W * (i ? 0.74 : 0.26), H * 0.54] : [W * (i ? 0.67 : 0.33), H * (i ? 0.3 : 0.69)]);
  const size = () => (wide ? Math.min(W * 0.4, H * 0.62) : Math.min(W * 0.66, H * 0.36));

  sound.play('enter'); sound.play('charge', T.enter);
  fighters.forEach((f) => sound.playLaunch(f.kind, T.launch));
  sound.play('boom', T.meet, false);
  sound.play('hit', T.impact); sound.play('boom', T.impact, big);
  if (anyKo) sound.play('faint', T.faint);

  let bits = [];
  const add = (b) => { if (bits.length < 420) bits.push({ age: 0, spin: rand(-6, 6), turn: rand(0, 6), ...b }); };
  const burst = (x, y, f, n, power) => {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = rand(0.2, 1) * power;
      add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.35, 0.8), r: rand(0.02, 0.055) * size(), f, drag: 2.5 });
    }
  };
  const drawBit = (b) => {
    const left = 1 - b.age / b.life;
    g.globalAlpha = clamp(left * 1.6);
    g.fillStyle = b.age / b.life < 0.4 ? b.f.bright : b.f.main;
    g.strokeStyle = g.fillStyle;
    g.save();
    g.translate(b.x, b.y);
    if (b.f.kind === 'flame') { g.beginPath(); g.arc(0, 0, b.r * (0.6 + left * 0.9), 0, 7); g.fill(); }
    else if (b.f.kind === 'drop') { g.rotate(Math.atan2(b.vy, b.vx)); g.beginPath(); g.ellipse(0, 0, b.r * 1.5, b.r * 0.7, 0, 0, 7); g.fill(); }
    else if (b.f.kind === 'orb') { g.lineWidth = b.r * 0.4; g.beginPath(); g.arc(0, 0, b.r * (1.5 - left * 0.6), 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, b.r * 0.5, 0, 7); g.fill(); }
    else if (b.f.kind === 'leaf') { g.rotate(b.turn + b.age * b.spin); g.beginPath(); g.ellipse(0, 0, b.r * 1.5, b.r * 0.55, 0, 0, 7); g.fill(); }
    else { g.rotate(b.turn + b.age * b.spin); g.beginPath(); g.moveTo(b.r * 1.3, 0); g.lineTo(0, b.r * 0.7); g.lineTo(-b.r, 0); g.lineTo(0, -b.r * 0.9); g.fill(); }
    g.restore();
  };
  // Lightning keeps its shape for a moment so it doesn't flicker.
  const bolts = {};
  const drawBolt = (f, a, b, t) => {
    const key = f.side + ':' + Math.floor(t / 0.16);
    bolts[key] ??= Array.from({ length: 9 }, () => rand(-1, 1));
    const nx = -(b[1] - a[1]), ny = b[0] - a[0], len = Math.hypot(nx, ny) || 1, wob = size() * 0.16;
    for (const [lw, color] of [[size() * 0.07, f.main], [size() * 0.028, f.bright]]) {
      g.lineWidth = lw; g.strokeStyle = color; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(...a);
      bolts[key].forEach((o, i) => { const k = (i + 1) / 10; g.lineTo(a[0] + (b[0] - a[0]) * k + (nx / len) * o * wob, a[1] + (b[1] - a[1]) * k + (ny / len) * o * wob); });
      g.lineTo(...b); g.stroke();
    }
  };
  const label = (text, x, y, px, fill, align = 'center', maxW = W * 0.9) => {
    g.font = `${px}px Jua, sans-serif`;
    const w = g.measureText(text).width;
    if (w > maxW) { px *= maxW / w; g.font = `${px}px Jua, sans-serif`; }
    g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = px * 0.26; g.strokeStyle = '#14211f'; g.strokeText(text, x, y);
    g.fillStyle = fill; g.fillText(text, x, y);
  };

  const background = (t) => {
    const [a, b] = fighters;
    g.fillStyle = b.dark; g.fillRect(-50, -50, W + 100, H + 100);
    g.fillStyle = a.dark;
    g.beginPath();
    if (wide) { g.moveTo(-50, -50); g.lineTo(W * 0.58, -50); g.lineTo(W * 0.42, H + 50); g.lineTo(-50, H + 50); }
    else { g.moveTo(-50, H * 0.56); g.lineTo(W + 50, H * 0.44); g.lineTo(W + 50, H + 50); g.lineTo(-50, H + 50); }
    g.fill();
    // speed lines
    g.lineWidth = Math.max(2, size() * 0.012);
    for (let i = 0; i < 26; i++) {
      const seed = Math.sin(i * 91.7) * 0.5 + 0.5, mine = wide ? i % 2 === 0 : seed > 0.5;
      const f = mine ? a : b, dir = mine ? 1 : -1;
      const sweep = calm ? seed * 1.6 : (t * (1.2 + (i % 5) * 0.35) + seed * 7) % 1.6;
      const w = wide ? W / 2 : W, x0 = wide && !mine ? W / 2 : 0;
      const x = x0 + (dir > 0 ? sweep - 0.3 : 1.3 - sweep) * w, y = wide ? ((i * 37) % 100) / 100 * H : seed * H;
      g.globalAlpha = 0.35; g.strokeStyle = f.main;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + dir * w * 0.22, y); g.stroke();
    }
    g.globalAlpha = 1;
  };

  const drawFighter = (f, t) => {
    const s = size(), [hx, hy] = home(f.side), dir = f.side ? -1 : 1;
    const [ox, oy] = home(1 - f.side), d = Math.hypot(ox - hx, oy - hy), ux = (ox - hx) / d, uy = (oy - hy) / d;
    let move = 0, grow = 1, tilt = 0, fade = 1, drop = 0;
    if (t < T.enter) move = -(1 - ease(t / T.enter)) * W * 0.9;
    const charging = clamp((t - T.enter) / (T.launch - T.enter));
    if (t >= T.enter && t < T.launch) { move = -ease(charging) * s * 0.14; grow = 1 - 0.05 * charging; }
    if (t >= T.launch && t < T.impact) { const k = ease((t - T.launch) / 0.16); move = s * (-0.14 + 0.36 * k); grow = 0.95 + 0.17 * k; tilt = 0.09 * k * dir; }
    if (t >= T.impact) {
      const k = ease((t - T.impact) / 0.55), knock = Math.sin(clamp((t - T.impact) / 0.55) * Math.PI);
      move = s * (0.22 * (1 - k) - 0.24 * knock); grow = 1.12 - 0.12 * k; tilt = -0.2 * knock * dir;
    }
    if (f.ko && t >= T.faint) { const k = clamp((t - T.faint) / 0.65); drop = k * k * s * 0.55; tilt -= k * 0.5 * dir; fade = 1 - k * k; }
    const bob = calm ? 0 : Math.sin(t * 7 + f.side * 2) * s * 0.012;
    const sideways = t < T.enter;
    const x = hx + (sideways ? move * dir : ux * move), y = hy + (sideways ? 0 : uy * move) + drop + bob;
    f.x = x; f.y = y;

    g.globalAlpha = 0.35 * fade; g.fillStyle = '#000';
    g.beginPath(); g.ellipse(x, hy + s * f.rh * 0.5, s * 0.34, s * 0.055, 0, 0, 7); g.fill();

    g.save();
    g.translate(x, y); g.rotate(tilt);
    // Most artwork looks left, so the left-hand Pokémon is mirrored to face its opponent.
    g.scale((f.art && f.side === 0 ? -1 : 1) * grow, grow);
    const w = s * f.rw, h = s * f.rh;
    if (t >= T.enter && t < T.impact) {
      const e = 1.05 + 0.06 * Math.sin(t * 14);
      g.globalAlpha = 0.75 * charging;
      g.drawImage(f.glow, (-w * e) / 2, (-h * e) / 2, w * e, h * e);
    }
    g.globalAlpha = fade;
    g.drawImage(f.img, -w / 2, -h / 2, w, h);
    const flash = t >= T.impact ? 1 - (t - T.impact) / 0.3 : 0;
    if (flash > 0) { g.globalAlpha = flash * 0.85; g.drawImage(f.white, -w / 2, -h / 2, w, h); }
    g.restore();
    g.globalAlpha = 1;
  };

  const plate = (f, t) => {
    const w = Math.min(W * 0.42, 340), h = 16, m = 20;
    const x = wide ? (f.side ? W - m - w : m) : f.side ? m : W - m - w;
    const y = wide ? 58 : f.side ? H * 0.075 : H * 0.94;
    const hp = f.from + (f.to - f.from) * ease((t - T.impact) / 0.6), r = hp / f.max;
    label(f.name, x, y - 24, 24, '#fff6dd', 'left', w);
    g.fillStyle = '#14211f'; g.beginPath(); g.roundRect(x - 3, y - 3, w + 6, h + 6, 10); g.fill();
    g.fillStyle = r <= 0.25 ? '#e5483b' : r <= 0.5 ? '#ffcb3d' : '#58c063';
    if (hp > 0) { g.beginPath(); g.roundRect(x, y, Math.max(6, w * r), h, 7); g.fill(); }
    label(`${Math.round(hp)}`, x + w, y - 24, 22, '#ffcb3d', 'right', w * 0.3);
  };

  return new Promise((resolve) => {
    const start = performance.now();
    let last = 0, raf = 0, met = false, struck = false, emit = 0;
    const finish = () => {
      cancelAnimationFrame(raf); removeEventListener('resize', fit);
      canvas.hidden = true; running = null; resolve();
    };
    running = finish;
    addEventListener('resize', fit);
    const frame = (now) => {
      const t = Math.max(0, (now - start) / 1000), dt = Math.min(0.05, t - last);
      last = t;
      if (t >= end) return finish();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const s = size();
      const quake = calm ? 0 : Math.max(0, 1 - Math.abs(t - T.meet - 0.05) / 0.15) * 0.4 + (t >= T.impact ? Math.max(0, 1 - (t - T.impact) / 0.5) : 0);
      const amp = quake * s * (big ? 0.06 : 0.035);
      g.translate(rand(-amp, amp), rand(-amp, amp));
      background(t);
      fighters.forEach((f) => drawFighter(f, t));

      const [a, b] = fighters, mid = [(home(0)[0] + home(1)[0]) / 2, (home(0)[1] + home(1)[1]) / 2];
      emit += dt;
      while (emit > 0.016) {
        emit -= 0.016;
        for (const f of fighters) {
          if (t > T.enter && t < T.launch) {
            const q = rand(0, 6.28), r = s * 0.6;
            add({ x: f.x + Math.cos(q) * r, y: f.y + Math.sin(q) * r, vx: (-Math.cos(q) * r) / 0.4, vy: (-Math.sin(q) * r) / 0.4, life: 0.38, r: rand(0.012, 0.03) * s, f, drag: 0 });
          }
          if (t > T.launch && t < T.impact && f.kind !== 'bolt') {
            const [tx, ty] = home(1 - f.side), go = 0.34;
            for (let i = 0; i < 3; i++) add({ x: f.x, y: f.y, vx: (tx - f.x + rand(-0.2, 0.2) * s) / go, vy: (ty - f.y + rand(-0.2, 0.2) * s) / go, life: go, r: rand(0.03, 0.075) * s, f, drag: 0 });
          }
        }
      }
      if (!met && t >= T.meet) { met = true; burst(...mid, a, 45, s * 2.6); burst(...mid, b, 45, s * 2.6); }
      if (!struck && t >= T.impact) { struck = true; burst(a.x, a.y, b, big ? 80 : 50, s * 2.4); burst(b.x, b.y, a, big ? 80 : 50, s * 2.4); }
      for (const f of fighters) if (f.kind === 'bolt' && t > T.launch && t < T.impact + 0.12) drawBolt(f, [f.x, f.y], home(1 - f.side), t);
      bits = bits.filter((p) => (p.age += dt) < p.life);
      for (const p of bits) {
        const k = 1 - Math.min(1, p.drag * dt);
        p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt;
        drawBit(p);
      }
      g.globalAlpha = 1;

      // shock ring and one soft flash
      for (const [at, x, y] of [[T.meet, ...mid], [T.impact, a.x, a.y], [T.impact, b.x, b.y]]) {
        const k = (t - at) / 0.45;
        if (k > 0 && k < 1) { g.globalAlpha = 1 - k; g.lineWidth = s * 0.06 * (1 - k); g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, s * 0.75 * ease(k), 0, 7); g.stroke(); }
      }
      const white = calm ? 0 : t >= T.impact ? 0.4 * (1 - (t - T.impact) / 0.3) : 0;
      if (white > 0) { g.globalAlpha = white; g.fillStyle = '#fff'; g.fillRect(-50, -50, W + 100, H + 100); }
      g.globalAlpha = 1;

      fighters.forEach((f) => {
        plate(f, t);
        const k = (t - T.impact) / 0.18;
        if (k > 0) {
          const [hx, hy] = home(f.side), pop = k < 1 ? 0.4 + 0.9 * k : Math.max(1, 1.3 - (k - 1) * 0.3);
          g.globalAlpha = clamp((T.faint + 0.5 - t) / 0.25);
          label(`-${f.hurt}`, hx, hy - s * 0.1 - clamp(t - T.impact) * s * 0.12, s * 0.3 * pop, '#fff', 'center', W * 0.6);
          if (k > 1) label(f.note, hx, hy + s * 0.1, s * 0.11, '#ffcb3d', 'center', W * 0.45);
          g.globalAlpha = 1;
        }
      });
      const [words, from] = anyKo && t >= T.faint ? [downLine, T.faint] : t >= T.impact ? [typeLine, T.impact] : [line, 0.3];
      const since = t - from, pop = 1 + 0.7 * (1 - ease(since / 0.18));
      if (since > 0) label(words, W / 2, wide ? H * 0.92 : H * 0.5, Math.min(W * 0.085, 54) * pop, '#ffcb3d');
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
