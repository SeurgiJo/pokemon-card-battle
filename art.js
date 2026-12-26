// Finds the battle picture and cry for a card by its Pokémon name.
// Files are loaded by link from the public PokeAPI collection and kept on this device only.
// Artwork and cries are copyright The Pokémon Company, so they are not part of this repository.
import { NAMES } from './names.js';
import { TYPES } from './types.js';

const BASE = 'https://raw.githubusercontent.com/PokeAPI/';
const artUrl = (id) => `${BASE}sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
const cryUrl = (id) => `${BASE}cries/main/cries/pokemon/latest/${id}.ogg`;
const STORE = 'card-battle-art-v1';

const plain = (s) => s.normalize('NFC').toLowerCase().replace(/[.'’:]/g, '').replace(/[-\s]+/g, ' ').trim();
const LIST = NAMES.flatMap(([ko, en], i) => [[plain(en), i + 1, false], [plain(ko), i + 1, true]])
  .sort((a, b) => b[0].length - a[0].length);

// "Charizard ex" and "Dark Charizard" both find Charizard. Returns 0 when nothing fits.
export function findId(name) {
  const n = plain(name);
  if (!n) return 0;
  const exact = LIST.find(([k]) => k === n);
  if (exact) return exact[1];
  const inside = LIST.find(([k, , korean]) => (korean ? k.length > 1 && n.includes(k) : ` ${n} `.includes(` ${k} `)));
  return inside ? inside[1] : 0;
}
export const typeOf = (id) => TYPES[id - 1] ?? 'n';

async function download(url) {
  let store = null;
  try { store = await caches.open(STORE); } catch { /* private browsing: just use the network */ }
  const saved = await store?.match(url).catch(() => null);
  if (saved) return saved.blob();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await store?.put(url, res.clone()).catch(() => {});
  return res.blob();
}

const once = (load) => {
  const seen = new Map();
  return (id) => {
    if (!id) return Promise.resolve(null);
    if (!seen.has(id)) seen.set(id, load(id).catch(() => { seen.delete(id); return null; }));
    return seen.get(id);
  };
};
// A loaded <img>, or null
export const getArt = once(async (id) => {
  const img = new Image();
  img.src = URL.createObjectURL(await download(artUrl(id)));
  await img.decode();
  return img;
});
// Raw sound file, or null
export const getCry = once(async (id) => (await download(cryUrl(id))).arrayBuffer());
