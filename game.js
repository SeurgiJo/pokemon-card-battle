// 대결 규칙. 화면이나 통신과 관계없는 순수한 계산만 있습니다.
// 방을 만든 쪽(0번)이 이 계산을 맡고, 결과를 두 화면에 똑같이 보여 줍니다.

import { multiplier } from './matchup.js';

// 카드는 { hp, atk, type } 모양입니다.
export function newGame(cards0, cards1) {
  const side = (cards) => ({
    max: cards.map((c) => c.hp), hp: cards.map((c) => c.hp), atk: cards.map((c) => c.atk), type: cards.map((c) => c.type),
    active: null, pick: null, ready: false, again: false,
  });
  return { phase: 'pick', seq: 0, event: null, winner: null, sides: [side(cards0), side(cards1)] };
}

// 행동을 적용합니다. 규칙에 맞지 않는 행동은 무시하고 false를 돌려줍니다.
export function act(game, who, action) {
  const me = game.sides[who];

  if (action.type === 'pick' && game.phase === 'pick') {
    const i = action.index;
    if (me.active !== null || me.pick !== null) return false;
    if (!Number.isInteger(i) || !(me.hp[i] > 0)) return false;
    me.pick = i;
    if (game.sides.every((s) => s.active !== null || s.pick !== null)) reveal(game);
    return true;
  }

  if (action.type === 'attack' && game.phase === 'fight') {
    if (me.ready) return false;
    me.ready = true;
    if (game.sides.every((s) => s.ready)) clash(game);
    return true;
  }

  if (action.type === 'again' && game.phase === 'over') {
    me.again = true;
    if (game.sides.every((s) => s.again)) {
      const [a, b] = game.sides;
      const seq = game.seq + 1;
      Object.assign(game, newGame(asCards(a), asCards(b)), { seq, event: { type: 'restart' } });
    }
    return true;
  }
  return false;
}

const asCards = (s) => s.max.map((hp, i) => ({ hp, atk: s.atk[i], type: s.type[i] }));

function reveal(game) {
  const entered = game.sides.map((s) => s.active === null);
  for (const s of game.sides) {
    if (s.active === null) s.active = s.pick;
    s.pick = null;
  }
  game.phase = 'fight';
  game.seq++;
  game.event = { type: 'reveal', entered, cards: game.sides.map((s) => s.active) };
}

// 공격력에 상성 배수(1.0, 0.8, 0.6)를 곱합니다.
export const damageOf = (atk, type, target) => Math.max(1, Math.round(atk * multiplier(type, target)));

// 두 카드가 동시에 공격합니다. 둘 다 쓰러질 수도 있습니다.
function clash(game) {
  const [a, b] = game.sides;
  const damage = [
    damageOf(a.atk[a.active], a.type[a.active], b.type[b.active]),
    damageOf(b.atk[b.active], b.type[b.active], a.type[a.active]),
  ];
  a.hp[a.active] = Math.max(0, a.hp[a.active] - damage[1]);
  b.hp[b.active] = Math.max(0, b.hp[b.active] - damage[0]);
  const cards = [a.active, b.active];
  const hp = [a.hp[a.active], b.hp[b.active]];
  const ko = hp.map((h) => h === 0);
  game.sides.forEach((s, i) => { s.ready = false; if (ko[i]) s.active = null; });

  const alive = game.sides.map((s) => s.hp.some((h) => h > 0));
  if (alive[0] && alive[1]) game.phase = ko[0] || ko[1] ? 'pick' : 'fight';
  else {
    game.phase = 'over';
    game.winner = alive[0] ? 0 : alive[1] ? 1 : 'draw';
  }
  game.seq++;
  game.event = { type: 'clash', cards, damage, hp, ko };
}

// 상대가 몰래 고른 카드는 숨기고 보냅니다.
export function viewFor(game, who) {
  const v = structuredClone(game);
  const other = v.sides[1 - who];
  if (other.pick !== null) other.pick = 'hidden';
  return v;
}
