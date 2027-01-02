// Computer opponents for solo play.
import { NAMES } from './names.js';
import { TIERS } from './types.js';
import { getArt, typeOf } from './art.js';
import { CARD_TYPES, cardType, drawIcon, multiplier } from './matchup.js';
import { act, damageOf, newGame } from './game.js';

// HP and attack are picked around "about", up to "spread" higher or lower, in steps of 10.
// "wins" is how often the player should be able to win. Teams that are too strong for the player's cards are toned down.
// "mix" levels bring strong, middle and weak cards together, and are tuned to "wins" in both directions.
export const LEVELS = {
  easy: { name: 'Easy', about: 50, spread: 10, tier: '1', wins: 0.7 },
  medium: { name: 'Medium', about: 100, spread: 20, tier: '2', wins: 0.6 },
  hard: { name: 'Hard', about: 150, spread: 20, tier: '3', wins: 0.5, smart: true },
  extra: { name: 'Extra Hard', about: 200, spread: 20, tier: '3', wins: 0.45, smart: true },
  master: { name: 'Master', about: 250, spread: 30, wins: 0.4, smart: true, sharp: true, mix: true },
  legendary: { name: 'Legendary', about: 320, spread: 30, wins: 0.25, smart: true, sharp: true, mix: true },
};
// Parts of a mixed team: share of the full strength, and which Pokémon play that part
const PARTS = [{ share: 1, tier: '4' }, { share: 0.5, tier: '12' }, { share: 0.75, tier: '3' }];

const random = (n) => Math.floor(Math.random() * n);
const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) { const j = random(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
};
const IDS = NAMES.map((_, i) => i + 1);

// Different Pokémon with their numbers, without pictures yet
function rollTeam(level, count, power) {
  const rule = LEVELS[level], first = random(PARTS.length), used = new Set();
  const stat = (share) => Math.max(10, Math.round(((rule.about + (Math.random() * 2 - 1) * rule.spread) * share * power) / 10) * 10);
  return shuffle(Array.from({ length: count }, (_, i) => {
    const { share, tier } = rule.mix ? PARTS[(first + i) % PARTS.length] : { share: 1, tier: rule.tier };
    let id;
    do id = IDS[random(IDS.length)]; while (used.has(id) || !tier.includes(TIERS[id - 1]));
    used.add(id);
    return { id, name: NAMES[id - 1][1], hp: stat(share), atk: stat(share), type: cardType(typeOf(id)) };
  }));
}

const tableCard = (s) => (s.active === null ? null : { hp: s.hp[s.active], atk: s.atk[s.active], type: s.type[s.active] });
// Plays one quick game without a screen. The stand-in player picks well about half the time.
function playerWins(level, player, team) {
  const game = newGame(player, team);
  while (game.phase !== 'over') {
    const [you, me] = game.sides;
    if (game.phase === 'pick') {
      if (you.active === null) act(game, 0, { type: 'pick', index: choose(random(2) ? 'hard' : 'easy', you, tableCard(me)) });
      if (game.phase === 'pick' && me.active === null) act(game, 1, { type: 'pick', index: choose(level, me, tableCard(you)) });
    } else for (const who of [0, 1]) act(game, who, { type: 'attack' });
  }
  return game.winner === 0;
}
export function winRate(level, player, team, games) {
  let won = 0;
  for (let i = 0; i < games; i++) if (playerWins(level, player, typeof team === 'function' ? team() : team)) won++;
  return won / games;
}

// Finds a fair team for these player cards.
export function pickTeam(level, player) {
  const { wins, mix } = LEVELS[level], count = player.length;
  const rate = (power) => winRate(level, player, () => rollTeam(level, count, power), 200);
  let power = 1;
  if (mix || rate(1) < wins) {
    let low = 0.05, high = mix ? 1.6 : 1;
    for (let i = 0; i < 8; i++) { power = (low + high) / 2; if (rate(power) > wins) low = power; else high = power; }
  }
  // Throw away unlucky teams that leave no real chance. (With one or two cards luck decides, so keep those.)
  let team = rollTeam(level, count, power);
  for (let i = 0; i < 30 && count > 2 && winRate(level, player, team, 60) < 0.1; i++) team = rollTeam(level, count, power);
  return team;
}

// The opponent's finished cards, as many as the player has
export async function makeDeck(level, player) {
  await document.fonts.load('40px Jua').catch(() => {});
  return Promise.all(pickTeam(level, player).map(async ({ id, ...card }) => {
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
