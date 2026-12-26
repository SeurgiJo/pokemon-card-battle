// 카드 사진에서 이름, HP, 공격력을 읽습니다. 사진은 기기 밖으로 나가지 않습니다.
import { NAMES } from './names.js';

export const CARD_W = 1000;
export const CARD_H = 1397;

// 카드 전체를 1로 봤을 때 각 정보가 있는 자리
export const REGIONS = {
  name: { x: 0.13, y: 0.022, w: 0.53, h: 0.09 },
  hp: { x: 0.6, y: 0.02, w: 0.38, h: 0.092 },
  attack: { x: 0.7, y: 0.48, w: 0.28, h: 0.355 },
};

const here = new URL('.', import.meta.url).href;
const workers = {};

function getWorker(kind) {
  workers[kind] ??= (async () => {
    const worker = await Tesseract.createWorker(kind === 'digits' ? 'eng' : ['kor', 'eng'], 1, {
      workerPath: here + 'tesseract-worker.min.js',
      corePath: here,
      langPath: here,
      workerBlobURL: false,
    });
    if (kind === 'digits') await worker.setParameters({ tessedit_char_whitelist: '0123456789+' });
    return worker;
  })().catch((e) => { delete workers[kind]; throw e; });
  return workers[kind];
}

export const warmUp = () => Promise.all([getWorker('digits'), getWorker('name')]).catch(() => {});

// 한 부분을 잘라 흑백으로 바꾸고 명암을 뚜렷하게 만듭니다.
function prepare(card, r, scale, mode) {
  const c = document.createElement('canvas');
  const pad = 20;
  const w = Math.round(r.w * CARD_W * scale), h = Math.round(r.h * CARD_H * scale);
  c.width = w + pad * 2; c.height = h + pad * 2;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(card, r.x * card.width, r.y * card.height, r.w * card.width, r.h * card.height, pad, pad, w, h);
  const img = g.getImageData(pad, pad, w, h);
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.round(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
    d[i] = v; hist[v]++;
  }
  const total = w * h;
  const at = (p) => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= total * p) return v; } return 255; };
  const lo = at(0.02), hi = Math.max(lo + 1, at(0.9));
  const cut = lo + (hi - lo) * 0.45;
  const bright = lo + (at(0.995) - lo) * 0.8;
  for (let i = 0; i < d.length; i += 4) {
    let v = Math.min(255, Math.max(0, ((d[i] - lo) * 255) / (hi - lo)));
    if (mode === 'invert') v = 255 - v;
    if (mode === 'dark') v = d[i] < cut ? 0 : 255;
    if (mode === 'light') v = d[i] > bright ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.putImageData(img, pad, pad);
  return c;
}

const wordsOf = (data) => (data.blocks ?? [])
  .flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words);

const plausible = (n, min) => n % 10 === 0 && n >= min && n <= 400;

async function readNumbers(card, region, scale, psm, min, minHeight) {
  const worker = await getWorker('digits');
  await worker.setParameters({ tessedit_pageseg_mode: psm });
  const votes = new Map();
  for (const mode of ['gray', 'dark', 'invert', 'light']) {
    const { data } = await worker.recognize(prepare(card, region, scale, mode), {}, { text: true, blocks: true });
    for (const word of wordsOf(data)) {
      if ((word.bbox.y1 - word.bbox.y0) / (CARD_H * scale) < minHeight) continue;
      const t = (word.text.match(/\d+/) ?? [''])[0];
      const add = (s, weight) => {
        const n = Number(s);
        if (s && s[0] !== '0' && plausible(n, min)) votes.set(n, (votes.get(n) ?? 0) + weight * Math.max(5, word.confidence));
      };
      add(t, 1);
      // 옆의 그림이나 "HP" 글자가 숫자로 붙어 읽힌 경우
      if (t.length > 2) for (const s of new Set([t.slice(0, 3), t.slice(-3), t.slice(0, 2), t.slice(1, 4)])) if (s !== t) add(s, 0.3);
    }
  }
  return [...votes].sort((a, b) => b[1] - a[1]);
}

// 한글을 자음과 모음으로 풀어서, 한 획 틀리게 읽어도 비슷한 이름을 찾습니다.
export const jamo = (s) => s.normalize('NFD').toLowerCase().replace(/[\s.,'’:·\-_|()[\]]/g, '');
const INDEX = NAMES.flatMap(([ko, en]) => [
  { name: en, key: jamo(ko), short: ko.length < 2 },
  { name: en, key: jamo(en), short: en.length < 4 },
]);

export function matchName(text) {
  const t = jamo(text);
  if (t.length < 2) return '';
  let best = { score: 0.34, len: 0, name: '' };
  for (const { name, key, short } of INDEX) {
    // key가 t 안의 어딘가에 얼마나 비슷하게 들어 있는지 계산
    let row = new Array(t.length + 1).fill(0);
    for (let i = 1; i <= key.length; i++) {
      const next = [i];
      for (let j = 1; j <= t.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (key[i - 1] === t[j - 1] ? 0 : 1));
      }
      row = next;
    }
    const dist = Math.min(...row);
    if (short && (dist > 0 || t.length > key.length + 3)) continue;
    const score = dist / key.length;
    if (score < best.score || (score === best.score && key.length > best.len)) best = { score, len: key.length, name };
  }
  return best.name;
}

async function readName(card) {
  const worker = await getWorker('name');
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  for (const mode of ['gray', 'dark', 'invert', 'light']) {
    const { data } = await worker.recognize(prepare(card, REGIONS.name, 0.8, mode));
    const name = matchName(data.text);
    if (name) return name;
  }
  return '';
}

// card: CARD_W x CARD_H 비율로 잘라 낸 카드 캔버스
export async function readCard(card, onPart = () => {}) {
  const hp = await readNumbers(card, REGIONS.hp, 0.8, '7', 30, 0.02);
  onPart({ hp: hp[0]?.[0] ?? null });
  const found = await readNumbers(card, REGIONS.attack, 0.8, '11', 10, 0.022);
  // 확실하지 않은 후보는 버리고, 기술이 여러 개면 가장 센 공격력을 고릅니다.
  const top = found[0]?.[1] ?? 0;
  const attacks = found.filter(([, v]) => v >= top * 0.35).map(([n]) => n).sort((a, b) => b - a).slice(0, 4);
  onPart({ attack: attacks[0] ?? null, attacks });
  onPart({ name: await readName(card) });
}
