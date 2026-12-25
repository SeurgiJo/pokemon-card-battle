import { MAX_CARDS } from './config.js';
import { NAMES } from './names.js';
import { newGame, act, viewFor } from './game.js';
import * as line from './lines.js';
import { CARD_W, CARD_H, REGIONS, readCard, warmUp } from './ocr.js';
import * as net from './net.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const show = (id) => {
  document.querySelectorAll('.screen').forEach((s) => (s.hidden = s.id !== id));
  scrollTo(0, 0);
};
function confirmAsk(text) {
  $('askText').textContent = text;
  $('ask').showModal();
  return new Promise((resolve) => {
    const end = (v) => () => { $('ask').close(); resolve(v); };
    $('askYes').onclick = end(true);
    $('askNo').onclick = end(false);
    $('ask').oncancel = () => resolve(false);
  });
}

/* ---------- 내 카드 ---------- */
const KEY = 'card-battle-deck';
const validCard = (c) => c && typeof c.img === 'string' && c.img.length < 600000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c.img)
  && [c.hp, c.atk].every((n) => Number.isInteger(n) && n >= 1 && n <= 999) && typeof c.name === 'string';
const cleanCard = (c) => ({ img: c.img, hp: c.hp, atk: c.atk, name: c.name.slice(0, 12) || '포켓몬' });

let deck = [];
try { deck = JSON.parse(localStorage.getItem(KEY) ?? '[]').filter(validCard).slice(0, MAX_CARDS); } catch {}
function saveDeck() {
  try { localStorage.setItem(KEY, JSON.stringify(deck)); } catch { /* 저장 공간이 없어도 이번 판은 할 수 있음 */ }
}

function tile(card, hp = card.hp) {
  const b = el('button', 'tile');
  b.type = 'button';
  const img = el('img');
  img.src = card.img; img.alt = '';
  const s = el('span', 'stats');
  s.append(el('b', '', card.name), `HP ${hp}`);
  b.append(img, s);
  b.setAttribute('aria-label', `${card.name}, HP ${hp}, 공격력 ${card.atk}`);
  return b;
}

function renderDeck() {
  $('deckCount').textContent = `${deck.length} / ${MAX_CARDS}장`;
  $('deckGrid').replaceChildren(
    ...deck.map((c, i) => { const t = tile(c); t.onclick = () => editSaved(i); return t; }),
    ...Array.from({ length: MAX_CARDS - deck.length }, () => el('div', 'empty')),
  );
  const full = deck.length >= MAX_CARDS;
  $('btnCamera').disabled = full;
  $('filePick').disabled = full;
  $('btnPick').toggleAttribute('disabled', full);
  $('btnHost').disabled = $('btnJoin').disabled = deck.length === 0;
  $('playHint').textContent = deck.length === 0 ? '카드를 한 장 이상 올리면 시작할 수 있어요.' : '한 명이 방을 만들고, 다른 한 명은 방 번호로 들어오세요.';
}
const goDeck = () => { renderDeck(); show('deck'); };

/* ---------- 촬영 ---------- */
let stream = null;
let queue = [];
let fromCamera = false;

async function openCamera() {
  fromCamera = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
  } catch {
    // 카메라를 못 쓰면 사진 고르기로 대신합니다. 휴대폰에서는 여기서도 촬영할 수 있습니다.
    fromCamera = false;
    goDeck();
    $('playHint').textContent = '카메라를 쓸 수 없어요. "사진에서 고르기"로 올려 주세요.';
    $('playHint').scrollIntoView({ block: 'center' });
    return;
  }
  $('video').srcObject = stream;
  $('camCount').textContent = `${deck.length + 1}번째 카드`;
  show('camera');
  $('video').play().catch(() => {});
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
function shoot() {
  const v = $('video');
  if (!v.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  // 화면의 노란 틀이 원본 영상의 어디인지 계산
  const vb = v.getBoundingClientRect(), gb = $('guide').getBoundingClientRect();
  const k = Math.max(vb.width / c.width, vb.height / c.height);
  const ox = vb.left + (vb.width - c.width * k) / 2, oy = vb.top + (vb.height - c.height * k) / 2;
  const rect = { x: (gb.left - ox) / k, y: (gb.top - oy) / k, w: gb.width / k };
  stopCamera();
  openEditor(c, rect);
}

async function loadPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  let src = bmp;
  if (!src) {
    src = new Image();
    src.src = URL.createObjectURL(file);
    try { await src.decode(); } finally { URL.revokeObjectURL(src.src); }
  }
  const w = src.width, h = src.height, k = Math.min(1, 2800 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  bmp?.close();
  return c;
}
async function nextInQueue() {
  const file = queue.shift();
  if (!file || deck.length >= MAX_CARDS) { queue = []; return goDeck(); }
  try { openEditor(await loadPhoto(file)); } catch { nextInQueue(); }
}

/* ---------- 카드 맞추기와 숫자 읽기 ---------- */
// view: 사진의 어느 부분을 틀에 보여 줄지 (사진 좌표 기준 왼쪽 위와 너비)
let photo = null, view = null, editing = null, readId = 0, readTimer = 0;
const touched = new Set();
const RATIO = CARD_H / CARD_W;

function openEditor(canvas, rect) {
  photo = canvas; editing = null;
  touched.clear();
  $('fName').value = $('fHp').value = $('fAtk').value = '';
  setupEditor();
  if (rect) view = rect; else coverView();
  syncZoom(); draw(); scheduleRead(0);
}
function editSaved(i) {
  photo = null; editing = i;
  const c = deck[i];
  $('fName').value = c.name; $('fHp').value = c.hp; $('fAtk').value = c.atk;
  setupEditor();
  const img = new Image();
  img.onload = () => { if (editing === i) ctx().drawImage(img, 0, 0, CARD_W, CARD_H); };
  img.src = c.img;
}
function setupEditor() {
  readId++;
  clearTimeout(readTimer);
  const saved = editing !== null;
  $('edError').textContent = ''; $('edStatus').textContent = saved ? '숫자나 이름을 고칠 수 있어요.' : '';
  $('atkChoices').hidden = true;
  $('btnDelete').hidden = !saved;
  document.querySelector('.ed-tools').hidden = document.querySelector('.ed-photo .hint').hidden = saved;
  document.querySelectorAll('.zone').forEach((z) => (z.hidden = saved));
  $('btnSave').textContent = saved ? '고치기' : (fromCamera || queue.length) && deck.length + 1 < MAX_CARDS ? '저장하고 다음 카드' : '저장';
  $('frameCanvas').width = CARD_W; $('frameCanvas').height = CARD_H;
  show('editor');
}
const ctx = () => $('frameCanvas').getContext('2d');
const maxW = () => Math.max(photo.width, photo.height / RATIO) * 1.1;
const minW = () => maxW() / 8;
function coverView() {
  const w = Math.min(photo.width, photo.height / RATIO);
  view = { x: (photo.width - w) / 2, y: (photo.height - w * RATIO) / 2, w };
}
function draw() {
  const g = ctx(), k = CARD_W / view.w;
  g.fillStyle = '#000';
  g.fillRect(0, 0, CARD_W, CARD_H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, -view.x * k, -view.y * k, photo.width * k, photo.height * k);
}
const syncZoom = () => { $('zoom').value = (100 * Math.log(maxW() / view.w)) / Math.log(maxW() / minW()); };
function zoomTo(w, cx = 0.5, cy = 0.5) {
  w = Math.min(maxW(), Math.max(minW(), w));
  view.x += (view.w - w) * cx;
  view.y += (view.w - w) * RATIO * cy;
  view.w = w;
}
function moved() {
  view.x = Math.min(photo.width - view.w * 0.2, Math.max(-view.w * 0.8, view.x));
  view.y = Math.min(photo.height - view.w * RATIO * 0.2, Math.max(-view.w * RATIO * 0.8, view.y));
  draw(); scheduleRead(700);
}

const fingers = new Map();
const frame = $('frame');
frame.onpointerdown = (e) => { if (photo) { frame.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e); } };
frame.onpointerup = frame.onpointercancel = (e) => fingers.delete(e.pointerId);
frame.onpointermove = (e) => {
  const old = fingers.get(e.pointerId);
  if (!old || !photo) return;
  const box = frame.getBoundingClientRect();
  const k = view.w / box.width;
  const other = [...fingers.values()].find((f) => f.pointerId !== e.pointerId);
  const share = other ? 0.5 : 1;
  view.x -= (e.clientX - old.clientX) * k * share;
  view.y -= (e.clientY - old.clientY) * k * share;
  if (other) {
    const d = (a) => Math.hypot(a.clientX - other.clientX, a.clientY - other.clientY) || 1;
    zoomTo((view.w * d(old)) / d(e), ((e.clientX + other.clientX) / 2 - box.left) / box.width, ((e.clientY + other.clientY) / 2 - box.top) / box.height);
    syncZoom();
  }
  fingers.set(e.pointerId, e);
  moved();
};
frame.addEventListener('wheel', (e) => { if (photo) { e.preventDefault(); zoomTo(view.w * Math.exp(e.deltaY / 500)); syncZoom(); moved(); } }, { passive: false });
$('zoom').oninput = (e) => { zoomTo(maxW() * (minW() / maxW()) ** (e.target.value / 100)); moved(); };
$('btnRotate').onclick = () => {
  const c = document.createElement('canvas');
  c.width = photo.height; c.height = photo.width;
  const g = c.getContext('2d');
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(photo, 0, 0);
  photo = c;
  coverView(); syncZoom(); moved();
};
for (const [id, r] of [['zoneName', REGIONS.name], ['zoneHp', REGIONS.hp], ['zoneAttack', REGIONS.attack]]) {
  Object.assign($(id).style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
}

function scheduleRead(ms) {
  readId++;
  clearTimeout(readTimer);
  $('edStatus').textContent = '카드를 읽는 중…';
  readTimer = setTimeout(() => read(readId), ms);
}
let reading = Promise.resolve();
function read(id) {
  const copy = document.createElement('canvas');
  copy.width = CARD_W; copy.height = CARD_H;
  copy.getContext('2d').drawImage($('frameCanvas'), 0, 0);
  const fill = (input, value) => { if (id === readId && !touched.has(input)) $(input).value = value ?? ''; };
  reading = reading.then(async () => {
    if (id !== readId) return;
    try {
      await readCard(copy, (part) => {
        if (id !== readId) return;
        if ('hp' in part) fill('fHp', part.hp);
        if ('attack' in part) { fill('fAtk', part.attack); showChoices(part.attacks); }
        if ('name' in part) fill('fName', part.name);
      });
      if (id !== readId) return;
      const missing = [['fName', '이름'], ['fHp', 'HP'], ['fAtk', '공격력']].filter(([f]) => !$(f).value).map(([, n]) => n);
      $('edStatus').textContent = missing.length ? `${missing.join(', ')}: 못 읽었어요. 직접 적어 주세요.` : '다 읽었어요! 카드와 같은지 확인해 주세요.';
    } catch (e) {
      console.error(e);
      if (id === readId) $('edStatus').textContent = '자동으로 읽지 못했어요. 직접 적어 주세요.';
    }
  });
}
function showChoices(list) {
  $('atkChoices').hidden = list.length < 2;
  $('atkChoices').replaceChildren('다른 기술로 바꾸기', ...list.map((n) => {
    const b = el('button', 'btn small', n);
    b.type = 'button';
    b.onclick = () => { $('fAtk').value = n; touched.add('fAtk'); };
    return b;
  }));
}
for (const id of ['fName', 'fHp', 'fAtk']) $(id).oninput = () => {
  if (id !== 'fName') $(id).value = $(id).value.replace(/\D/g, '');
  touched.add(id);
};

$('edForm').onsubmit = (e) => {
  e.preventDefault();
  const hp = Number($('fHp').value), atk = Number($('fAtk').value);
  if (!hp || !atk) {
    $('edError').textContent = 'HP와 공격력을 1 이상으로 적어 주세요.';
    $(hp ? 'fAtk' : 'fHp').focus();
    return;
  }
  const name = $('fName').value.trim() || '포켓몬';
  if (editing !== null) Object.assign(deck[editing], { hp, atk, name });
  else {
    const c = document.createElement('canvas');
    c.width = 500; c.height = Math.round(500 * RATIO);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage($('frameCanvas'), 0, 0, c.width, c.height);
    deck.push({ img: c.toDataURL('image/jpeg', 0.8), hp, atk, name });
  }
  saveDeck();
  leaveEditor();
};
function leaveEditor(cancelled) {
  readId++; clearTimeout(readTimer);
  const wasEditing = editing !== null;
  photo = null; editing = null;
  if (wasEditing) return goDeck();
  if (queue.length) return nextInQueue();
  if (fromCamera && !cancelled && deck.length < MAX_CARDS) return openCamera();
  fromCamera = false;
  goDeck();
}
$('btnCancel').onclick = () => leaveEditor(true);
$('btnDelete').onclick = async () => {
  if (!(await confirmAsk(`${line.josa(deck[editing].name, '을/를')} 뺄까요?`))) return;
  deck.splice(editing, 1); saveDeck(); leaveEditor(true);
};
$('btnCamera').onclick = () => { warmUp(); openCamera(); };
$('camClose').onclick = () => { stopCamera(); fromCamera = false; goDeck(); };
$('camShoot').onclick = shoot;
$('filePick').onchange = (e) => {
  queue = [...e.target.files]; e.target.value = '';
  fromCamera = false;
  if (queue.length) { warmUp(); nextInQueue(); }
};

/* ---------- 방 ---------- */
// 방을 만든 쪽이 0번, 들어온 쪽이 1번입니다.
let room = null;

const sendDeck = (p) => room.decks[p].forEach((card, i, all) => room.link.send({ t: 'card', p, i, n: all.length, card }));

function newRoom(me) {
  room?.link?.close();
  room = { me, link: null, decks: [null, null], incoming: [], game: null, state: null, states: [], busy: false, choice: null, code: '' };
  room.decks[me] = deck.map(cleanCard);
}
function receiveCard(m) {
  if (!Number.isInteger(m.n) || m.n < 1 || m.n > MAX_CARDS || !Number.isInteger(m.i) || m.i < 0 || m.i >= m.n || !validCard(m.card)) return false;
  if (m.i === 0) room.incoming = [];
  room.incoming[m.i] = cleanCard(m.card);
  if (m.i !== m.n - 1 || room.incoming.filter(Boolean).length !== m.n) return false;
  // 방장은 손님 카드만, 손님은 방장이 보내 주는 양쪽 카드를 모두 받습니다.
  room.decks[room.me === 1 && m.p === 1 ? 1 : 1 - room.me] = room.incoming;
  return true;
}

$('btnHost').onclick = () => {
  newRoom(0);
  const mine = room;
  $('lobbyHost').hidden = false;
  $('roomCode').textContent = '····';
  $('btnShare').hidden = true;
  $('lobbyStatus').textContent = '방을 만드는 중…';
  show('lobby');
  room.link = net.host({
    onCode: (code) => {
      if (room !== mine) return;
      room.code = code;
      $('roomCode').textContent = code;
      $('btnShare').hidden = false;
      $('lobbyStatus').textContent = '친구를 기다리고 있어요…';
    },
    onStatus: (s) => {
      if (room !== mine) return;
      if (s === 'error') $('lobbyStatus').textContent = '인터넷 연결을 확인해 주세요. 계속 다시 시도하고 있어요.';
      if (s === 'on' && !room.game) $('lobbyStatus').textContent = '친구가 왔어요! 카드를 주고받는 중…';
      if (s === 'off' && !room.game) $('lobbyStatus').textContent = '친구와 연결이 끊겼어요. 다시 기다리고 있어요…';
      netNote(s);
    },
    onMessage: (m) => {
      if (room !== mine) return;
      if (m.t === 'hello') {
        if (!m.have) {
          sendDeck(0);
          // 손님이 새로고침했으면 대결을 시작할 때의 카드를 돌려줍니다.
          if (room.game) sendDeck(1);
        }
        if (room.game) broadcast(true); else room.link.send({ t: 'deck?' });
      } else if (m.t === 'card' && !room.game) {
        if (receiveCard(m)) startGame();
      } else if (m.t === 'act' && room.game && m.a && typeof m.a === 'object') {
        if (act(room.game, 1, m.a)) broadcast();
      } else if (m.t === 'bye') partnerLeft();
    },
  });
};

function startGame() {
  const [a, b] = room.decks;
  room.game = newGame(a.map((c) => c.hp), a.map((c) => c.atk), b.map((c) => c.hp), b.map((c) => c.atk));
  broadcast(true);
}
function broadcast(sync = false) {
  room.link.send({ t: 'state', s: viewFor(room.game, 1), sync });
  // 다시 연결한 친구에게만 맞춰 주면 되고, 내 화면은 이미 최신입니다.
  if (!sync || !room.state) onState(viewFor(room.game, 0), sync);
}

function joinRoom(code) {
  newRoom(1);
  const mine = room;
  room.code = code;
  $('lobbyHost').hidden = true;
  $('lobbyStatus').textContent = `${code}번 방에 들어가는 중…`;
  show('lobby');
  room.link = net.join(code, {
    hello: () => ({ have: !!room.decks[0] }),
    onStatus: (s) => {
      if (room !== mine) return;
      const text = {
        on: '들어왔어요! 카드를 주고받는 중…',
        off: '연결이 끊겨서 다시 들어가는 중…',
        missing: `${code}번 방이 없어요. 방 번호를 다시 확인해 주세요.`,
        error: '인터넷 연결을 확인해 주세요. 계속 다시 시도하고 있어요.',
        slow: '연결이 오래 걸리네요. 두 기기를 같은 와이파이에 연결해 보세요.',
      }[s];
      if (!room.state) $('lobbyStatus').textContent = text;
      netNote(s);
    },
    onMessage: (m) => {
      if (room !== mine) return;
      if (m.t === 'deck?') sendDeck(1);
      else if (m.t === 'card') receiveCard(m);
      else if (m.t === 'state' && room.decks[0]) onState(m.s, m.sync);
      else if (m.t === 'full') { leaveRoom(); $('playHint').textContent = '이미 두 명이 대결하고 있는 방이에요.'; }
      else if (m.t === 'bye') partnerLeft();
    },
  });
}
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  const code = $('codeInput').value.trim();
  if (!/^\d{4}$/.test(code)) { $('playHint').textContent = '방 번호 네 자리를 적어 주세요.'; return; }
  joinRoom(code);
};
$('codeInput').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, ''); };

$('btnShare').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${room.code}`;
  try {
    if (navigator.share) await navigator.share({ title: '카드 대결!', text: `카드 대결하자! 방 번호 ${room.code}`, url });
    else { await navigator.clipboard.writeText(url); $('lobbyStatus').textContent = '초대 링크를 복사했어요. 친구에게 붙여 넣어 보내세요.'; }
  } catch (e) {
    if (e.name !== 'AbortError') $('lobbyStatus').textContent = `친구에게 방 번호 ${room.code}번을 알려 주세요.`;
  }
};
function leaveRoom() {
  room?.link?.send({ t: 'bye' });
  room?.link?.close();
  room = null;
  $('shout').hidden = true;
  goDeck();
}
function partnerLeft() {
  leaveRoom();
  $('playHint').textContent = '친구가 방에서 나갔어요.';
}
$('btnLobbyBack').onclick = leaveRoom;
$('btnLeave').onclick = async () => {
  if (room?.state?.phase === 'over' || (await confirmAsk('대결을 그만하고 나갈까요?'))) leaveRoom();
};
$('btnAgain').onclick = leaveRoom;
const netNote = (s) => { $('netNote').textContent = s === 'on' ? '' : '연결이 끊겼어요. 다시 잇는 중…'; };

// 대결 중에는 화면이 꺼지지 않게 합니다.
let lock = null;
async function keepAwake() {
  if (!room || document.hidden) return;
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', keepAwake);

/* ---------- 대결 화면 ---------- */
const BACK = '<svg viewBox="0 0 60 80" aria-hidden="true"><path d="M36 4 8 44h18l-6 32 32-44H34z" fill="#e5483b" stroke="#14211f" stroke-width="4" stroke-linejoin="round"/></svg>';
function buildSide(root, label) {
  const slot = el('div', 'slot none'), flip = el('div', 'flip'), face = el('div', 'face'), back = el('div', 'back');
  const img = el('img'); img.alt = '';
  back.innerHTML = BACK;
  face.append(img); flip.append(face, back);
  const dmg = el('div', 'dmg');
  slot.append(flip, dmg);
  const info = el('div', 'info'), who = el('div', 'who'), pips = el('span', 'pips');
  who.append(el('span', '', label), pips);
  const nm = el('div', 'nm'), bar = el('div', 'bar'), fill = el('i'), nums = el('div', 'nums');
  const hp = el('span'), atk = el('span');
  bar.append(fill); nums.append(hp, atk); info.append(who, nm, bar, nums);
  root.replaceChildren(slot, info);
  return { slot, img, dmg, pips, nm, bar, fill, nums, hp, atk };
}
const sides = { me: buildSide($('sideMe'), '나'), opp: buildSide($('sideOpp'), '상대') };

const cardAt = (player, i) => room.decks[player][i];
function setHp(ui, hp, max) {
  const r = hp / max;
  ui.fill.style.transform = `scaleX(${r})`;
  ui.fill.className = r <= 0.25 ? 'low' : r <= 0.5 ? 'mid' : '';
  ui.hp.textContent = `HP ${hp} / ${max}`;
}
// 카드 한 장을 자리에 놓기. up이 false면 뒷면입니다.
function place(ui, player, i, hp, up) {
  const card = cardAt(player, i);
  if (up) ui.img.src = card.img; else ui.img.removeAttribute('src');
  ui.slot.className = 'slot' + (up ? ' up' : '');
  ui.nm.textContent = up ? card.name : '';
  ui.bar.style.visibility = ui.nums.style.visibility = up ? '' : 'hidden';
  if (up) { setHp(ui, hp, card.hp); ui.atk.textContent = `공격력 ${card.atk}`; }
}
function clearSlot(ui, text = '') {
  ui.slot.className = 'slot none';
  ui.nm.textContent = text;
  ui.bar.style.visibility = ui.nums.style.visibility = 'hidden';
}
function pips(ui, side) {
  ui.pips.replaceChildren(...side.hp.map((h) => el('i', h > 0 ? '' : 'out')));
  ui.pips.setAttribute('role', 'img');
  ui.pips.setAttribute('aria-label', `남은 카드 ${side.hp.filter((h) => h > 0).length}장`);
}
const say = (text, cls = '') => { $('callText').textContent = text; $('callText').className = 'call-text ' + cls; };

function onState(s, sync) {
  if (!room.state && !room.states.length) keepAwake();
  room.states.push({ s, sync });
  if (!room.busy) playStates();
}
async function playStates() {
  const mine = room;
  mine.busy = true;
  while (mine === room && mine.states.length) {
    const { s, sync } = mine.states.shift();
    const isNew = mine.state && s.seq !== mine.state.seq;
    const prev = mine.state;
    mine.state = s;
    if ($('battle').hidden) show('battle');
    if (isNew && !sync) {
      hideControls();
      if (s.event.type === 'reveal') await playReveal(s, mine);
      if (s.event.type === 'clash') await playClash(s, prev, mine);
      if (mine !== room) return;
    }
    if (isNew) mine.choice = null;
    render();
  }
  mine.busy = false;
}
function hideControls() {
  $('btnAct').hidden = $('btnAgain').hidden = true;
  $('hand').className = 'hand';
  $('hand').querySelectorAll('button').forEach((b) => (b.disabled = true));
}

function render() {
  const s = room.state, me = room.me, mine = s.sides[me], theirs = s.sides[1 - me];
  pips(sides.me, mine); pips(sides.opp, theirs);
  const choosing = s.phase === 'pick' && mine.active === null && mine.pick === null;

  if (theirs.active !== null) place(sides.opp, 1 - me, theirs.active, theirs.hp[theirs.active], true);
  else if (theirs.pick !== null) place(sides.opp, 1 - me, 0, 0, false);
  else clearSlot(sides.opp, s.phase === 'pick' ? '고르는 중…' : '');

  const i = mine.active ?? mine.pick ?? (choosing ? room.choice : null);
  if (i !== null) place(sides.me, me, i, mine.hp[i], true); else clearSlot(sides.me);
  sides.me.slot.classList.toggle('preview', choosing && i !== null);

  const hand = $('hand'), scroll = hand.scrollLeft;
  hand.className = 'hand' + (choosing ? ' choose' : '');
  hand.replaceChildren(...room.decks[me].map((c, n) => {
    const t = tile(c, mine.hp[n]);
    t.classList.toggle('out', mine.hp[n] === 0);
    t.classList.toggle('on', n === i);
    t.disabled = !choosing || mine.hp[n] === 0;
    t.onclick = () => { room.choice = n; render(); };
    return t;
  }));
  hand.scrollLeft = scroll;

  const go = $('btnAct');
  go.hidden = true; go.disabled = false;
  $('btnAgain').hidden = s.phase !== 'over';
  if (s.phase === 'pick') {
    if (!choosing) say('상대가 카드를 고르고 있어요…');
    else if (room.choice === null) say(s.event?.type === 'clash' ? '다음 카드를 골라 주세요!' : '어떤 카드로 싸울까요?');
    else { say(''); go.hidden = false; go.textContent = '이 카드로 정했다!'; go.onclick = () => send({ type: 'pick', index: room.choice }); }
  } else if (s.phase === 'fight') {
    if (mine.ready) say('상대의 공격을 기다리는 중…');
    else { say(theirs.ready ? '상대는 준비됐어요!' : ''); go.hidden = false; go.textContent = '공격!'; go.onclick = () => send({ type: 'attack' }); }
  } else {
    say(s.winner === 'draw' ? '무승부!' : s.winner === me ? '내가 이겼다!' : '아깝다, 졌어요!', 'end');
    go.hidden = false; go.disabled = mine.again;
    go.textContent = mine.again ? '친구를 기다리는 중…' : theirs.again ? '좋아, 한 판 더!' : '한 판 더!';
    go.onclick = () => send({ type: 'again' });
  }
}
function send(a) {
  $('btnAct').disabled = true;
  if (room.me === 0) { if (act(room.game, 0, a)) broadcast(); }
  else {
    room.link.send({ t: 'act', a });
    // 연결이 끊긴 순간에 눌렀으면 다시 누를 수 있게 합니다.
    setTimeout(() => { if (room && !room.busy) render(); }, 2500);
  }
}

const usedUp = (s, player) => s.sides[player].hp.filter((h) => h === 0).length;
async function playReveal(s, mine) {
  const { entered, cards } = s.event, me = room.me;
  say('');
  const words = [me, 1 - me].map((p) => {
    if (!entered[p]) return '';
    const name = cardAt(p, cards[p]).name, out = usedUp(s, p), total = s.sides[p].hp.length;
    return total > 1 && out === total - 1 ? line.lastCardLine(name) : line.goLine(name, out);
  });
  // 상대 카드는 문구가 나온 뒤에 뒤집습니다.
  const opp = 1 - me;
  if (entered[opp]) place(sides.opp, opp, 0, 0, false);
  if (entered[me]) sides.me.slot.classList.remove('up');
  const [bottom, top] = [document.querySelector('.band.bottom'), document.querySelector('.band.top')];
  [[bottom, words[0]], [top, words[1]]].forEach(([b, w]) => { b.firstChild.textContent = w; b.classList.toggle('off', !w); });
  $('shout').hidden = false;
  await wait(1900);
  $('shout').hidden = true;
  if (mine !== room) return;
  if (entered[opp]) place(sides.opp, opp, cards[opp], s.sides[opp].hp[cards[opp]], true);
  if (entered[me]) place(sides.me, me, cards[me], s.sides[me].hp[cards[me]], true);
  await wait(600);
}
async function playClash(s, prev, mine) {
  const { cards, damage, hp, ko } = s.event, me = room.me, opp = 1 - me;
  const strongest = damage[me] >= damage[opp] ? me : opp;
  const big = damage[strongest] >= cardAt(1 - strongest, cards[1 - strongest]).hp / 2;
  say(line.hitLine(cardAt(strongest, cards[strongest]).name, big, s.seq));
  sides.me.slot.classList.add('hit-up'); sides.opp.slot.classList.add('hit-down');
  await wait(400);
  if (mine !== room) return;
  for (const [ui, p] of [[sides.me, me], [sides.opp, opp]]) {
    ui.slot.classList.remove('hit-up', 'hit-down');
    ui.dmg.textContent = `-${damage[1 - p]}`;
    ui.slot.classList.add('hurt');
    setHp(ui, hp[p], cardAt(p, cards[p]).hp);
  }
  await wait(1250);
  if (mine !== room) return;
  sides.me.slot.classList.remove('hurt'); sides.opp.slot.classList.remove('hurt');
  if (ko[0] || ko[1]) {
    const loser = ko[0] ? 0 : 1;
    say(ko[0] && ko[1] ? line.bothDownLine() : line.downLine(cardAt(loser, cards[loser]).name, s.seq));
    if (ko[me]) sides.me.slot.classList.add('ko');
    if (ko[opp]) sides.opp.slot.classList.add('ko');
    await wait(1400);
  }
}

/* ---------- 시작 ---------- */
$('nameList').replaceChildren(...NAMES.map(([ko]) => { const o = el('option'); o.value = ko; return o; }));
renderDeck();
const invited = new URLSearchParams(location.search).get('room');
if (/^\d{4}$/.test(invited ?? '')) {
  $('codeInput').value = invited;
  $('playHint').textContent = deck.length ? `${invited}번 방에 초대받았어요. "들어가기"를 눌러 주세요!` : `${invited}번 방에 초대받았어요. 카드를 올린 다음 "들어가기"를 누르세요!`;
}
