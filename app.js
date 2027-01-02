import { MAX_CARDS } from './config.js';
import { NAMES } from './names.js';
import { newGame, act, viewFor } from './game.js';
import * as line from './lines.js';
import { CARD_W, CARD_H, REGIONS, readCard, warmUp } from './ocr.js';
import * as net from './net.js';
import { findId, typeOf, getArt, getCry } from './art.js';
import * as sound from './sound.js';
import { playScene, stopScene } from './scene.js';
import { CARD_TYPES, isType, cardType, lookFor, multiplier, explain, times, strongAgainst, weakTo, typeIcon } from './matchup.js';
import { LEVELS, makeDeck, choose } from './solo.js';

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
// 예전에 한글 이름으로 저장한 카드도 영어 이름으로 바꿉니다.
const ENGLISH = new Map(NAMES);
const englishName = (n) => ENGLISH.get(n.trim()) ?? n;
// Cards saved before types existed get the type of their Pokémon.
// Dragon and Steel came later (v: 2), so older cards that had to settle for Normal are updated once.
const savedType = (c) => {
  const own = cardType(typeOf(findId(c.name)));
  return !isType(c.type) || (!c.v && c.type === 'normal' && (own === 'dragon' || own === 'steel')) ? own : c.type;
};
const cleanCard = (c) => ({ v: 2, type: savedType(c), img: c.img, hp: c.hp, atk: c.atk, name: englishName(c.name).slice(0, 16) || 'Pokémon' });

let deck = [];
try { deck = JSON.parse(localStorage.getItem(KEY) ?? '[]').filter(validCard).slice(0, MAX_CARDS).map(cleanCard); } catch {}
function saveDeck() {
  try { localStorage.setItem(KEY, JSON.stringify(deck)); } catch { /* 저장 공간이 없어도 이번 판은 할 수 있음 */ }
}

function tile(card, hp = card.hp) {
  const b = el('button', 'tile');
  b.type = 'button';
  const img = el('img');
  img.src = card.img; img.alt = '';
  const badge = el('span', 'badge');
  badge.append(typeIcon(card.type));
  const s = el('span', 'stats');
  s.append(el('b', '', card.name), `HP ${hp}`);
  b.append(img, badge, s);
  b.setAttribute('aria-label', `${card.name}, ${CARD_TYPES[card.type].name} type, HP ${hp}, attack ${card.atk}`);
  return b;
}

function renderDeck() {
  $('deckCount').textContent = `${deck.length} / ${MAX_CARDS}`;
  $('deckGrid').replaceChildren(
    ...deck.map((c, i) => { const t = tile(c); t.onclick = () => editSaved(i); return t; }),
    ...Array.from({ length: MAX_CARDS - deck.length }, () => el('div', 'empty')),
  );
  const full = deck.length >= MAX_CARDS;
  $('btnCamera').disabled = full;
  $('filePick').disabled = full;
  $('btnPick').toggleAttribute('disabled', full);
  for (const b of [$('btnHost'), $('btnJoin'), ...$('levels').children]) b.disabled = deck.length === 0;
  $('playHint').textContent = deck.length === 0 ? 'Add at least one card to start.' : 'One of you creates a room. The other joins with the room code.';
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
    $('playHint').textContent = 'The camera is not available. Use "Choose photos" instead.';
    $('playHint').scrollIntoView({ block: 'center' });
    return;
  }
  $('video').srcObject = stream;
  $('camCount').textContent = `Card ${deck.length + 1}`;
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
  setType('normal');
  setupEditor();
  if (rect) view = rect; else coverView();
  syncZoom(); draw(); scheduleRead(0);
}
function editSaved(i) {
  photo = null; editing = i;
  const c = deck[i];
  $('fName').value = c.name; $('fHp').value = c.hp; $('fAtk').value = c.atk;
  touched.clear(); touched.add('type');
  setType(c.type);
  setupEditor();
  const img = new Image();
  img.onload = () => { if (editing === i) ctx().drawImage(img, 0, 0, CARD_W, CARD_H); };
  img.src = c.img;
}
function setupEditor() {
  readId++;
  clearTimeout(readTimer);
  const saved = editing !== null;
  $('edError').textContent = ''; $('edStatus').textContent = saved ? 'You can change the name or numbers.' : '';
  $('atkChoices').hidden = true;
  $('btnDelete').hidden = !saved;
  showArt();
  document.querySelector('.ed-tools').hidden = document.querySelector('.ed-photo .hint').hidden = saved;
  document.querySelectorAll('.zone').forEach((z) => (z.hidden = saved));
  $('btnSave').textContent = saved ? 'Save changes' : (fromCamera || queue.length) && deck.length + 1 < MAX_CARDS ? 'Save and add next' : 'Save';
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
  $('edStatus').textContent = 'Reading the card…';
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
        if ('name' in part) { fill('fName', part.name); showArt(); }
      });
      if (id !== readId) return;
      const missing = [['fName', 'name'], ['fHp', 'HP'], ['fAtk', 'attack']].filter(([f]) => !$(f).value).map(([, n]) => n);
      $('edStatus').textContent = missing.length ? `Couldn't read: ${missing.join(', ')}. Please type it in.` : 'All done! Check that it matches your card.';
    } catch (e) {
      console.error(e);
      if (id === readId) $('edStatus').textContent = "Couldn't read this card. Please type it in.";
    }
  });
}
function showChoices(list) {
  $('atkChoices').hidden = list.length < 2;
  $('atkChoices').replaceChildren('Use another attack', ...list.map((n) => {
    const b = el('button', 'btn small', n);
    b.type = 'button';
    b.onclick = () => { $('fAtk').value = n; touched.add('fAtk'); };
    return b;
  }));
}
for (const id of ['fName', 'fHp', 'fAtk']) $(id).oninput = () => {
  if (id !== 'fName') $(id).value = $(id).value.replace(/\D/g, '');
  touched.add(id);
  if (id === 'fName') { clearTimeout(artTimer); artTimer = setTimeout(showArt, 400); }
};

function setType(type) {
  $('typeGrid').querySelector(`[value=${type}]`).checked = true;
  const names = (list) => list.map((t) => CARD_TYPES[t].name).join(' and ');
  $('typeNote').textContent = type === 'normal' ? 'No strengths, no weaknesses.' : `Strong against ${names(strongAgainst(type))}. Weak to ${names(weakTo(type))}.`;
}
$('typeGrid').append(...Object.entries(CARD_TYPES).map(([id, t]) => {
  const label = el('label'), input = el('input');
  Object.assign(input, { type: 'radio', name: 'type', value: id });
  input.onchange = () => { touched.add('type'); setType(id); };
  label.append(input, typeIcon(id), t.name);
  return label;
}));

// Download the battle picture as soon as the name is known.
let artTimer = 0;
async function showArt() {
  clearTimeout(artTimer);
  const name = $('fName').value, id = findId(name);
  if (id && !touched.has('type')) setType(cardType(typeOf(id)));
  const still = () => $('fName').value === name;
  $('artImg').hidden = true;
  $('artNote').textContent = !name.trim() ? '' : id ? 'Getting the battle picture…' : 'No picture for this name. Your card photo will fight instead.';
  if (!id) return;
  getCry(id);
  const img = await getArt(id);
  if (!still()) return;
  if (img) { $('artImg').src = img.src; $('artImg').hidden = false; }
  $('artNote').textContent = img ? `${NAMES[id - 1][1]} is ready to fight!` : "Couldn't get the picture. Your card photo will fight instead.";
}

$('edForm').onsubmit = (e) => {
  e.preventDefault();
  const hp = Number($('fHp').value), atk = Number($('fAtk').value);
  if (!hp || !atk) {
    $('edError').textContent = 'Enter HP and attack, 1 or higher.';
    $(hp ? 'fAtk' : 'fHp').focus();
    return;
  }
  const type = $('typeGrid').querySelector(':checked').value;
  const name = englishName($('fName').value).trim() || 'Pokémon';
  if (editing !== null) Object.assign(deck[editing], { hp, atk, name, type });
  else {
    const c = document.createElement('canvas');
    c.width = 500; c.height = Math.round(500 * RATIO);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage($('frameCanvas'), 0, 0, c.width, c.height);
    deck.push({ v: 2, img: c.toDataURL('image/jpeg', 0.8), hp, atk, name, type });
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
  if (!(await confirmAsk(`Remove ${deck[editing].name}?`))) return;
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

/* ---------- Solo ---------- */
$('levels').append(...Object.entries(LEVELS).map(([id, l]) => {
  const b = el('button', 'btn primary', l.name);
  b.append(el('small', '', l.mix ? 'Mixed team' : `HP up to ${l.about + l.spread}`));
  b.onclick = () => startSolo(id);
  return b;
}));
async function startSolo(level) {
  endShow();
  newRoom(0);
  const mine = room;
  room.level = level;
  room.link = { send() {}, close() {} };
  $('lobbyHost').hidden = true;
  $('lobbyStatus').textContent = 'Your opponent is shuffling the cards…';
  $('netNote').textContent = '';
  show('lobby');
  const cards = await makeDeck(level, room.decks[0]);
  if (mine !== room) return;
  room.decks[1] = cards;
  startGame();
}
// The computer picks a card shortly after each screen settles.
async function computerPicks() {
  const mine = room, needs = () => room === mine && mine.game.phase === 'pick' && mine.game.sides[1].active === null && mine.game.sides[1].pick === null;
  if (!needs()) return;
  await wait(700);
  if (!needs()) return;
  const [you, me] = mine.game.sides;
  act(mine.game, 1, { type: 'pick', index: choose(mine.level, me, you.active === null ? null : { hp: you.hp[you.active], atk: you.atk[you.active], type: you.type[you.active] }) });
  broadcast();
}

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
  $('lobbyStatus').textContent = 'Creating a room…';
  show('lobby');
  room.link = net.host({
    onCode: (code) => {
      if (room !== mine) return;
      room.code = code;
      $('roomCode').textContent = code;
      $('btnShare').hidden = false;
      $('lobbyStatus').textContent = 'Waiting for your friend…';
    },
    onStatus: (s) => {
      if (room !== mine) return;
      if (s === 'error') $('lobbyStatus').textContent = 'Check your internet connection. Still trying…';
      if (s === 'on' && !room.game) $('lobbyStatus').textContent = 'Your friend is here! Swapping cards…';
      if (s === 'off' && !room.game) $('lobbyStatus').textContent = 'Lost your friend. Waiting for them to come back…';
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
  room.game = newGame(...room.decks);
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
  $('lobbyStatus').textContent = `Joining room ${code}…`;
  show('lobby');
  room.link = net.join(code, {
    hello: () => ({ have: !!room.decks[0] }),
    onStatus: (s) => {
      if (room !== mine) return;
      const text = {
        on: "You're in! Swapping cards…",
        off: 'Connection lost. Rejoining…',
        missing: `Room ${code} doesn't exist. Check the code and try again.`,
        error: 'Check your internet connection. Still trying…',
        slow: 'This is taking a while. Try putting both devices on the same Wi-Fi.',
      }[s];
      if (!room.state) $('lobbyStatus').textContent = text;
      netNote(s);
    },
    onMessage: (m) => {
      if (room !== mine) return;
      if (m.t === 'deck?') sendDeck(1);
      else if (m.t === 'card') receiveCard(m);
      else if (m.t === 'state' && room.decks[0]) onState(m.s, m.sync);
      else if (m.t === 'full') { leaveRoom(); $('playHint').textContent = 'That room already has two players.'; }
      else if (m.t === 'bye') partnerLeft();
    },
  });
}
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  const code = $('codeInput').value.trim();
  if (!/^\d{4}$/.test(code)) { $('playHint').textContent = 'Enter the 4-digit room code.'; return; }
  joinRoom(code);
};
$('codeInput').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, ''); };

$('btnShare').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${room.code}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Card Battle!', text: `Let's battle! Room code: ${room.code}`, url });
    else { await navigator.clipboard.writeText(url); $('lobbyStatus').textContent = 'Invite link copied. Paste it to your friend.'; }
  } catch (e) {
    if (e.name !== 'AbortError') $('lobbyStatus').textContent = `Tell your friend the room code: ${room.code}`;
  }
};
function leaveRoom() {
  room?.link?.send({ t: 'bye' });
  room?.link?.close();
  room = null;
  $('shout').hidden = true;
  stopScene();
  endShow();
  $('chart').close();
  sound.music(false);
  goDeck();
}
function partnerLeft() {
  leaveRoom();
  $('playHint').textContent = 'Your friend left the room.';
}
$('btnLobbyBack').onclick = leaveRoom;
$('btnLeave').onclick = async () => {
  if (room?.state?.phase === 'over' || (await confirmAsk('Quit this battle?'))) leaveRoom();
};
$('btnAgain').onclick = leaveRoom;
const netNote = (s) => { $('netNote').textContent = s === 'on' ? '' : 'Connection lost. Reconnecting…'; };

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
  slot.append(flip);
  const info = el('div', 'info'), who = el('div', 'who'), pips = el('span', 'pips');
  who.append(el('span', '', label), pips);
  const kind = el('div', 'kind');
  const nm = el('div', 'nm'), bar = el('div', 'bar'), fill = el('i'), nums = el('div', 'nums');
  const hp = el('span'), atk = el('span');
  bar.append(fill); nums.append(hp, atk); info.append(who, nm, kind, bar, nums);
  root.replaceChildren(slot, info);
  return { slot, img, pips, nm, kind, bar, fill, nums, hp, atk };
}
const sides = { me: buildSide($('sideMe'), 'You'), opp: buildSide($('sideOpp'), 'Opponent') };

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
  ui.kind.replaceChildren(...(up ? [typeIcon(card.type), CARD_TYPES[card.type].name] : []));
  ui.bar.style.visibility = ui.nums.style.visibility = up ? '' : 'hidden';
  if (up) { setHp(ui, hp, card.hp); ui.atk.textContent = `Attack ${card.atk}`; }
}
function clearSlot(ui, text = '') {
  ui.slot.className = 'slot none';
  ui.nm.textContent = text;
  ui.kind.replaceChildren();
  ui.bar.style.visibility = ui.nums.style.visibility = 'hidden';
}
function pips(ui, side) {
  ui.pips.replaceChildren(...side.hp.map((h) => el('i', h > 0 ? '' : 'out')));
  ui.pips.setAttribute('role', 'img');
  ui.pips.setAttribute('aria-label', `${side.hp.filter((h) => h > 0).length} cards left`);
}
const say = (text, cls = '') => { $('callText').textContent = text; $('callText').className = 'call-text ' + cls; };

function onState(s, sync) {
  if (!room.state && !room.states.length) { keepAwake(); loadAll(); loadStage(); }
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
    if (s.phase !== 'over') endShow();
    if (isNew && !sync) {
      hideControls();
      if (s.event.type === 'reveal') await playReveal(s, mine);
      if (s.event.type === 'clash') await playClash(s, prev, mine);
      if (mine !== room) return;
    }
    if (isNew) mine.choice = null;
    sound.music(s.phase !== 'over');
    render();
    if (s.phase === 'over' && isNew) {
      if (s.winner === mine.me && stage?.prepare3d($('stage'))) await celebrate(s, mine);
      else sound.play(s.winner === mine.me ? 'win' : 'lose');
    }
  }
  mine.busy = false;
  if (mine === room && mine.level) computerPicks();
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
  else clearSlot(sides.opp, s.phase === 'pick' ? 'Choosing…' : '');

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
    t.onclick = () => { room.choice = n; sound.play('tap'); render(); };
    return t;
  }));
  hand.scrollLeft = scroll;

  // Show the matchup next to each attack number.
  let matchup = '';
  if (s.phase === 'fight') {
    const a = cardAt(me, mine.active), b = cardAt(1 - me, theirs.active);
    sides.me.atk.textContent = `Attack ${a.atk} ${times(multiplier(a.type, b.type))}`;
    sides.opp.atk.textContent = `Attack ${b.atk} ${times(multiplier(b.type, a.type))}`;
    matchup = explain(a.type, b.type);
  }

  const go = $('btnAct');
  go.hidden = true; go.disabled = false;
  $('btnAgain').hidden = s.phase !== 'over';
  if (s.phase === 'pick') {
    if (!choosing) say('Your opponent is choosing…');
    else if (room.choice === null) say(s.event?.type === 'clash' ? 'Pick your next card!' : 'Which card will you play?');
    else { say(''); go.hidden = false; go.textContent = 'I choose this one!'; go.onclick = () => send({ type: 'pick', index: room.choice }); }
  } else if (s.phase === 'fight') {
    if (mine.ready) say('Waiting for your opponent…');
    else { say(theirs.ready ? 'Your opponent is ready!' : matchup); go.hidden = false; go.textContent = 'Attack!'; go.onclick = () => send({ type: 'attack' }); }
  } else {
    say(s.winner === 'draw' ? "It's a draw!" : s.winner === me ? 'You win!' : 'So close! You lost.', 'end');
    go.hidden = false; go.disabled = mine.again;
    go.textContent = mine.again ? 'Waiting for your friend…' : theirs.again ? 'Rematch? You bet!' : 'Rematch!';
    go.onclick = () => send({ type: 'again' });
  }
}
function send(a) {
  sound.play(a.type === 'pick' ? 'choose' : 'tap');
  $('btnAct').disabled = true;
  if (room.level && a.type === 'again') return startSolo(room.level);
  if (room.me === 0) {
    if (!act(room.game, 0, a)) return;
    if (room.level && a.type === 'attack') act(room.game, 1, a);
    broadcast();
  }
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
  [[bottom, words[0]], [top, words[1]]].forEach(([b, w]) => { b.querySelector('span').textContent = w; b.classList.toggle('off', !w); });
  const ids = [me, opp].map((p) => (entered[p] ? findId(cardAt(p, cards[p]).name) : 0));
  const arts = await Promise.all(ids.map(artOrNull));
  if (mine !== room) return;
  [bottom, top].forEach((b, i) => { const im = b.querySelector('img'); im.hidden = !arts[i]; if (arts[i]) im.src = arts[i].src; });
  sound.play('shout');
  sound.cry(ids[1], 0.45); sound.cry(ids[0], 1.05);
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
  const fighter = async (p) => {
    const card = cardAt(p, cards[p]), id = findId(card.name);
    const m = multiplier(cardAt(1 - p, cards[1 - p]).type, card.type);
    const art = await artOrNull(id);
    return { img: art ?? (await photoOf(card)), art: !!art, name: card.name, look: lookFor(card.type, id ? typeOf(id) : ''), max: card.hp, from: prev.sides[p].hp[cards[p]], to: hp[p], hurt: damage[1 - p], note: `${times(m)}${m === 1 ? ' Strong!' : m < 0.8 ? ' Weak' : ''}` };
  };
  say('');
  const [a, b] = await Promise.all([fighter(me), fighter(opp)]);
  if (mine !== room) return;
  const loser = ko[0] ? 0 : 1;
  await (stage?.prepare3d($('stage')) ? stage.playScene3d : playScene)($('scene'), {
    onFaint: () => { for (const p of [me, opp]) if (ko[p]) sound.cry(findId(cardAt(p, cards[p]).name), 0, 0.75); },
    me: a, opp: b, big,
    typeLine: explain(cardAt(me, cards[me]).type, cardAt(opp, cards[opp]).type),
    line: line.hitLine(cardAt(strongest, cards[strongest]).name, big, s.seq),
    downLine: ko[0] && ko[1] ? line.bothDownLine() : line.downLine(cardAt(loser, cards[loser]).name, s.seq),
  });
}
// The 3D arena is loaded when a battle starts. Until it is ready, or if it can't run, the flat scene is used.
let stage = null;
async function loadStage() {
  if (stage) return;
  try {
    const m = await import('./scene3d.js');
    $('stage').hidden = false;
    if (m.prepare3d($('stage'))) stage = m;
  } catch (e) { console.warn('3D is not available', e); }
  $('stage').hidden = true;
}
function endShow() {
  stage?.stop3d();
  $('battle').classList.remove('won');
}
// The winning Pokémon and the rest of the team celebrate behind the buttons.
async function celebrate(s, mine) {
  const me = mine.me, cards = mine.decks[me], hp = s.sides[me].hp;
  const figure = async (c) => { const id = findId(c.name), art = await artOrNull(id); return { img: art ?? (await photoOf(c)), art: !!art, name: c.name, look: lookFor(c.type, id ? typeOf(id) : '') }; };
  const first = s.event.cards[me], star = hp[first] > 0 ? first : hp.findIndex((h) => h > 0);
  const [a, ...team] = await Promise.all([cards[star], ...cards.filter((_, i) => i !== star)].map(figure));
  if (mine !== room) return;
  const left = hp.filter((h) => h > 0).length;
  $('battle').classList.add('won');
  sound.cry(findId(cards[star].name), 0.55);
  stage.playVictory3d($('scene'), { star: a, team, note: left === 1 ? 'Won with the very last card!' : `${left} Pokémon still standing!` });
}

// Don't keep the players waiting on a slow connection: the card photo steps in.
const artOrNull = (id) => Promise.race([getArt(id), wait(1200).then(() => null)]);
async function photoOf(card) {
  const img = new Image();
  img.src = card.img;
  await img.decode().catch(() => {});
  return img;
}
const loadAll = () => room.decks.flat().forEach((c) => { const id = findId(c.name); getArt(id); getCry(id); });

/* ---------- 시작 ---------- */
$('nameList').replaceChildren(...NAMES.map(([, en]) => { const o = el('option'); o.value = en; return o; }));
const tags = (list) => (list.length ? list.map((t) => { const s = el('span', 'tag'); s.append(typeIcon(t), CARD_TYPES[t].name); return s; }) : ['None']);
$('chartRows').append(...Object.keys(CARD_TYPES).map((t) => {
  const row = el('tr'), head = el('th'), strong = el('td'), weak = el('td');
  head.scope = 'row';
  head.append(...tags([t])); strong.append(...tags(strongAgainst(t))); weak.append(...tags(weakTo(t)));
  row.append(head, strong, weak);
  return row;
}));
$('btnTypes').onclick = () => { $('chart').showModal(); $('chart').scrollTop = 0; };
$('chartClose').onclick = () => $('chart').close();
// Tapping outside the chart closes it too.
$('chart').onclick = (e) => { if (e.target === $('chart')) $('chart').close(); };

const soundLabel = () => { $('btnSound').textContent = sound.isMuted() ? 'Sound off' : 'Sound on'; };
$('btnSound').onclick = () => { sound.setMuted(!sound.isMuted()); soundLabel(); };
soundLabel();
renderDeck();
const invited = new URLSearchParams(location.search).get('room');
if (/^\d{4}$/.test(invited ?? '')) {
  $('codeInput').value = invited;
  $('playHint').textContent = deck.length ? `You're invited to room ${invited}. Tap "Join"!` : `You're invited to room ${invited}. Add your cards, then tap "Join"!`;
}
