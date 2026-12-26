// Computer opponents for solo play.
import { NAMES } from './names.js';
import { TIERS } from './types.js';
import { getArt, typeOf } from './art.js';
import { CARD_TYPES, cardType, drawIcon, multiplier } from './matchup.js';
import { damageOf } from './game.js';

// HP and attack are picked around "about", up to "spread" higher or lower, in steps of 10.
export const LEVELS = {
  easy: { name: 'Easy', about: 50, spread: 10, tier: '1' },
  medium: { name: 'Medium', about: 100, spread: 20, tier: '2' },
  hard: { name: 'Hard', about: 150, spread: 20, tier: '3', smart: true },
  extra: { name: 'Extra Hard', about: 200, spread: 20, tier: '3', smart: true },
  master: { name: 'Master', about: 250, spread: 30, tier: '34', smart: true, sharp: true },
  legendary: { name: 'Legendary', about: 320, spread: 30, tier: '4', smart: true, sharp: true },
};
const random = (n) => Math.floor(Math.random() * n);
const around = ({ about, spread }) => about - spread + 10 * random(spread / 5 + 1);

// A deck of different Pokémon, as many as the player has
export async function makeDeck(level, count) {
  const rule = LEVELS[level];
  const pool = NAMES.map((_, i) => i + 1).filter((id) => rule.tier.includes(TIERS[id - 1]));
  await document.fonts.load('40px Jua').catch(() => {});
  return Promise.all(Array.from({ length: count }, async () => {
    const [id] = pool.splice(random(pool.length), 1);
    const card = { name: NAMES[id - 1][1], hp: around(rule), atk: around(rule), type: cardType(typeOf(id)) };
    const art = await Promise.race([getArt(id), new Promise((r) => setTimeout(r, 4000, null))]);
    return { ...card, img: drawCard(card, art) };
  }));
}

// Smart opponents look at the card you have out and answer with a good type.
// Sharp ones also work out who would fall first.
// player: { hp, atk, type } of the card on the table, or null when it is still hidden
export function choose(level, side, player) {
  const { smart, sharp } = LEVELS[level];
  const alive = side.hp.flatMap((h, i) => (h > 0 ? [i] : []));
  if (smart && player) {
    const worth = (i) => {
      const edge = multiplier(side.type[i], player.type) - multiplier(player.type, side.type[i]);
      if (!sharp) return edge;
      const toWin = Math.ceil(player.hp / damageOf(side.atk[i], side.type[i], player.type));
      const toFall = Math.ceil(side.hp[i] / damageOf(player.atk, player.type, side.type[i]));
      return toFall - toWin + edge / 10;
    };
    const best = Math.max(...alive.map(worth));
    return alive.find((i) => worth(i) === best);
  }
  return alive[random(alive.length)];
}

function drawCard({ name, hp, atk, type }, art) {
  const c = document.createElement('canvas');
  c.width = 500; c.height = 698;
  const g = c.getContext('2d'), color = CARD_TYPES[type].color;
  g.fillStyle = '#14211f'; g.fillRect(0, 0, 500, 698);
  g.fillStyle = color; g.fillRect(16, 16, 468, 666);
  g.fillStyle = '#fff6dd'; g.fillRect(34, 96, 432, 400);
  g.save();
  g.beginPath(); g.rect(34, 96, 432, 400); g.clip();
  g.globalAlpha = 0.28; g.fillStyle = color;
  for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(250, 296); g.arc(250, 296, 420, (i * Math.PI) / 6, ((i + 0.5) * Math.PI) / 6); g.fill(); }
  g.restore();
  if (art) g.drawImage(art, 60, 106, 380, 380); else drawIcon(g, type, 250, 296, 260);
  const text = (t, x, y, px, align, max) => {
    g.font = `${px}px Jua, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = px * 0.22; g.strokeStyle = '#14211f'; g.strokeText(t, x, y, max);
    g.fillStyle = '#fff'; g.fillText(t, x, y, max);
  };
  text(name, 36, 58, 46, 'left', 270);
  text(`HP ${hp}`, 464, 58, 42, 'right', 140);
  drawIcon(g, type, 80, 590, 84);
  text('Attack', 140, 592, 46, 'left', 170);
  text(String(atk), 460, 590, 84, 'right', 170);
  return c.toDataURL('image/jpeg', 0.85);
}
