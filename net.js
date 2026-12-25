// 두 기기를 직접 잇는 통신. 화면이 꺼졌다 켜져도 다시 연결합니다.
import { PEER_OPTIONS } from './config.js';

const PREFIX = 'pkm-card-battle-kr-';
const BEAT = 3000;
const LOST = 12000;

const newPeer = (id) => (id ? new Peer(id, PEER_OPTIONS) : new Peer(PEER_OPTIONS));
const randomCode = () => String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));

// 공통: 연결 하나를 감시하면서 메시지를 주고받습니다.
function watch(conn, { onMessage, onLost }) {
  let last = Date.now();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearInterval(timer);
    try { conn.close(); } catch {}
    onLost();
  };
  const timer = setInterval(() => {
    if (Date.now() - last > LOST) return finish();
    if (conn.open) conn.send({ t: 'beat' });
  }, BEAT);
  conn.on('data', (m) => {
    if (done) return;
    last = Date.now();
    if (m && typeof m === 'object' && m.t !== 'beat') onMessage(m);
  });
  conn.on('close', finish);
  conn.on('error', finish);
  return {
    send: (m) => { if (!done && conn.open) conn.send(m); },
    stop: () => { done = true; clearInterval(timer); setTimeout(() => { try { conn.close(); } catch {} }, 300); },
  };
}

// 새로고침해도 같은 사람으로 알아보게 하는 표시
function myToken() {
  const make = () => crypto.getRandomValues(new Uint32Array(2)).join('-');
  try {
    const t = sessionStorage.getItem('card-battle-me') ?? make();
    sessionStorage.setItem('card-battle-me', t);
    return t;
  } catch { return make(); }
}

// 방 만들기. 상대 한 명만 받습니다.
export function host({ onCode, onMessage, onStatus }) {
  let peer, link = null, token = null, code = randomCode(), opened = false, closed = false, retry;

  function start() {
    if (closed) return;
    peer = newPeer(PREFIX + code);
    peer.on('open', () => { if (!opened) { opened = true; onCode(code); } });
    peer.on('connection', (conn) => {
      const w = watch(conn, {
        onMessage: (m) => {
          if (m.t === 'hello') {
            if (token && token !== m.token) { w.send({ t: 'full' }); w.stop(); return; }
            token = m.token;
            if (link && link !== w) link.stop();
            link = w;
            onStatus('on');
          }
          if (link === w) onMessage(m);
        },
        onLost: () => { if (link === w) { link = null; onStatus('off'); } },
      });
    });
    peer.on('disconnected', () => { if (!closed && !peer.destroyed) later(() => !peer.destroyed && peer.disconnected && peer.reconnect()); });
    peer.on('error', (e) => {
      if (closed) return;
      if (e.type === 'unavailable-id' && !opened) code = randomCode();
      if (!opened && e.type !== 'unavailable-id') onStatus('error');
      if (peer.destroyed || e.type === 'unavailable-id') { peer.destroy(); later(start); }
    });
  }
  const later = (fn) => { clearTimeout(retry); retry = setTimeout(() => !closed && fn(), 2000); };
  // 초대 링크를 보내느라 다른 앱에 다녀오면 중계 서버와 끊겨 있을 수 있어 새로 잇습니다.
  let hiddenAt = 0;
  const onVisible = () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (opened && !peer.destroyed && !peer.disconnected && Date.now() - hiddenAt > 5000) peer.disconnect();
  };
  document.addEventListener('visibilitychange', onVisible);
  start();
  return {
    send: (m) => link?.send(m),
    close: () => { closed = true; document.removeEventListener('visibilitychange', onVisible); clearTimeout(retry); link?.stop(); setTimeout(() => peer.destroy(), 500); },
  };
}

// 코드로 방에 들어가기
export function join(code, { hello, onMessage, onStatus }) {
  const token = myToken();
  let peer, link = null, everOn = false, closed = false, retry, opening;

  function start() {
    if (closed) return;
    peer?.destroy();
    const p = (peer = newPeer());
    // 응답이 없으면 처음부터 다시 시도
    clearTimeout(opening);
    opening = setTimeout(() => { if (!closed && p === peer && !link) { if (!everOn) onStatus('slow'); start(); } }, 15000);
    p.on('open', () => {
      if (p !== peer || link) return;
      const conn = p.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => {
        if (p !== peer || closed) return;
        clearTimeout(opening);
        const w = watch(conn, {
          onMessage,
          onLost: () => { if (link !== w) return; link = null; onStatus('off'); again(); },
        });
        link = w;
        everOn = true;
        link.send({ t: 'hello', token, ...hello() });
        onStatus('on');
      });
    });
    p.on('error', (e) => {
      if (p !== peer || closed || link) return;
      if (e.type === 'peer-unavailable' && !everOn) { api.close(); onStatus('missing'); return; }
      if (!everOn) onStatus('error');
      again();
    });
  }
  const again = () => { clearTimeout(retry); clearTimeout(opening); retry = setTimeout(start, 1500); };
  const api = {
    send: (m) => link?.send(m),
    close: () => { closed = true; clearTimeout(retry); clearTimeout(opening); link?.stop(); setTimeout(() => peer?.destroy(), 500); },
  };
  start();
  return api;
}
