// Outlined text and HP bars drawn on top of the attack scenes.
export function label(g, text, x, y, px, fill, align = 'center', maxW = Infinity) {
  g.font = `${px}px Jua, sans-serif`;
  const w = g.measureText(text).width;
  if (w > maxW) { px *= maxW / w; g.font = `${px}px Jua, sans-serif`; }
  g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = px * 0.26; g.strokeStyle = '#14211f'; g.strokeText(text, x, y);
  g.fillStyle = fill; g.fillText(text, x, y);
}
// side 0 is the player, 1 the opponent
export function plate(g, W, H, f, side, hp) {
  const wide = W > H, w = Math.min(W * 0.42, 340), h = 16, m = 20;
  const x = wide ? (side ? W - m - w : m) : side ? m : W - m - w;
  const y = wide ? 58 : side ? H * 0.075 : H * 0.94;
  const r = hp / f.max;
  label(g, f.name, x, y - 24, 24, '#fff6dd', 'left', w * 0.72);
  g.fillStyle = '#14211f'; g.beginPath(); g.roundRect(x - 3, y - 3, w + 6, h + 6, 10); g.fill();
  g.fillStyle = r <= 0.25 ? '#e5483b' : r <= 0.5 ? '#ffcb3d' : '#58c063';
  if (hp > 0) { g.beginPath(); g.roundRect(x, y, Math.max(6, w * r), h, 7); g.fill(); }
  label(g, String(Math.round(hp)), x + w, y - 24, 22, '#ffcb3d', 'right', w * 0.3);
}
