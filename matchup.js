// Card types and which one beats which.
// Change "beats" or the numbers in multiplier() to change the rules.
export const STRONG = 1.0, EVEN = 0.8, WEAK = 0.6;

export const CARD_TYPES = {
  fire: { name: 'Fire', color: '#e8512f', beats: { grass: 'Fire burns Grass!', steel: 'Fire melts Steel!' }, look: 'f',
    path: 'M12 1.500c.8 4.500 6.500 6.500 6.500 13a6.500 6.500 0 0 1-13 0c0-3 1.800-4.500 2.200-7.500 1.800 1 2.700 2.300 2.900 4 1.500-2.500 2-5.500 1.400-9.500z' },
  water: { name: 'Water', color: '#2f86e0', beats: { fire: 'Water puts out Fire!' }, look: 'w',
    path: 'M12 2c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z' },
  grass: { name: 'Grass', color: '#3f9f43', beats: { water: 'Grass drinks up Water!' }, look: 'g',
    path: 'M21 3C10 3 4 7.500 4 14.500c0 1.200.2 2.300.6 3.300L2.500 21l1.700 1.200 2.200-2.900C14 22 21 16 21 3zM8 16c1.500-4 4-6.500 8-8.500-3 3-5 5.500-6.500 9.200z' },
  electric: { name: 'Electric', color: '#e0a800', beats: { water: 'Electric zaps Water!' }, look: 'e',
    path: 'M14.500 1.500 4.500 13.500h6l-2 9 11-13h-6.500z' },
  psychic: { name: 'Psychic', color: '#b04fc4', beats: { fighting: 'Psychic outsmarts Fighting!' }, look: 's',
    path: 'M12 5C6 5 1.500 12 1.500 12S6 19 12 19s10.500-7 10.500-7S18 5 12 5zm0 2.800a4.200 4.200 0 1 1 0 8.400 4.200 4.200 0 0 1 0-8.400zm0 2.400a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z' },
  fighting: { name: 'Fighting', color: '#b5622c', beats: { electric: 'Fighting grounds Electric!', dark: 'Fighting stands up to Dark!' }, look: 'h',
    path: 'M4 7.500A1.700 1.700 0 0 1 7.400 7.500V5.700a1.700 1.700 0 0 1 3.600 0V5a1.700 1.700 0 0 1 3.600 0v.9a1.700 1.700 0 0 1 3.500 0V9.500l1.400 1.200c.9.800 1 2 .5 3L18 17.500V21.500H7.500V18C5 16.500 4 14.500 4 12zM8 11.500v1.600h5.500c.6 1.300 0 2.400-1.600 3l.6 1.500c2.900-1 3.900-3.300 2.800-6.100z' },
  dark: { name: 'Dark', color: '#4a4668', beats: { psychic: 'Dark spooks Psychic!' }, look: 'k',
    path: 'M14.500 2A10.200 10.200 0 1 0 22 15.500 8.600 8.600 0 0 1 14.500 2z' },
  steel: { name: 'Steel', color: '#6f8596', beats: { fairy: 'Steel shields against Fairy!' }, look: 't',
    path: 'M7 2.500h10L22.500 12 17 21.500H7L1.500 12zM12 7.800a4.200 4.200 0 1 0 0 8.400 4.200 4.200 0 0 0 0-8.400z' },
  dragon: { name: 'Dragon', color: '#a8862a', beats: { fire: 'Dragon scales block Fire!' }, look: 'a',
    path: 'M3 2.500 8.500 6h7L21 2.500 19.500 11 15.500 19 12 22 8.500 19 4.500 11zM7.300 10.500l1 2.300 2.700.9zM16.700 10.500l-3.700 3.200 2.700-.9z' },
  fairy: { name: 'Fairy', color: '#e0679f', beats: { dragon: 'Fairy charms Dragon!' }, look: 'c',
    path: 'M12 21.500 3.500 13A5.600 5.600 0 0 1 12 5.700 5.600 5.600 0 0 1 20.500 13z' },
  normal: { name: 'Normal', color: '#80776a', beats: {}, look: 'n',
    path: 'M12 1.800l3.100 6.800 7.400.8-5.500 5 1.500 7.300L12 18l-6.500 3.700L7 14.400l-5.500-5 7.400-.8z' },
};
export const isType = (t) => Object.hasOwn(CARD_TYPES, t);

// The 18 game types, folded into the card types above
const FOLD = { f: 'fire', w: 'water', i: 'water', g: 'grass', b: 'grass', e: 'electric', s: 'psychic', o: 'psychic', c: 'fairy', a: 'dragon', t: 'steel', h: 'fighting', r: 'fighting', d: 'fighting', k: 'dark', p: 'dark' };
export const cardType = (letter) => FOLD[letter] ?? 'normal';
// Colors and effects for the attack scene. The Pokémon's own look is kept when it fits the chosen type.
export const lookFor = (type, letter) => (cardType(letter) === type ? letter : CARD_TYPES[type].look);

export function multiplier(attacker, defender) {
  if (CARD_TYPES[attacker].beats[defender]) return STRONG;
  if (CARD_TYPES[defender].beats[attacker]) return WEAK;
  return EVEN;
}
export const explain = (a, b) => CARD_TYPES[a].beats[b] ?? CARD_TYPES[b].beats[a] ?? 'An even match!';
export const times = (m) => `×${m.toFixed(1)}`;

export const strongAgainst = (t) => Object.keys(CARD_TYPES[t].beats);
export const weakTo = (t) => Object.keys(CARD_TYPES).filter((o) => CARD_TYPES[o].beats[t]);

export function typeIcon(type) {
  const t = CARD_TYPES[type];
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-6 -6 36 36');
  svg.setAttribute('class', 'type-icon');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(NS, 'circle'), p = document.createElementNS(NS, 'path');
  c.setAttribute('cx', 12); c.setAttribute('cy', 12); c.setAttribute('r', 16.5);
  c.setAttribute('fill', t.color); c.setAttribute('stroke', '#14211f'); c.setAttribute('stroke-width', 2.5);
  p.setAttribute('d', t.path); p.setAttribute('fill', '#fff'); p.setAttribute('fill-rule', 'evenodd');
  svg.append(c, p);
  return svg;
}
export function drawIcon(g, type, x, y, size) {
  const t = CARD_TYPES[type];
  g.save();
  g.translate(x, y); g.scale(size / 36, size / 36);
  g.beginPath(); g.arc(0, 0, 16.5, 0, 7);
  g.fillStyle = t.color; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#14211f'; g.stroke();
  g.translate(-12, -12); g.fillStyle = '#fff'; g.fill(new Path2D(t.path), 'evenodd');
  g.restore();
}
