import qrcode from './qrcode.mjs';

const app = document.getElementById('app');
const audio = document.getElementById('audio');
const toastBox = document.getElementById('toast');

let code = (location.pathname.match(/^\/j\/([^/]+)/)?.[1] ?? '').toUpperCase();
let secret = code ? localStorage.getItem(`shitster:${code}`) ?? '' : '';
let state = null;
let deadline = null;
let shownTimeline = null; // welke speler je bekijkt
let doubts = null;
let loadedAudio = '';
let busy = false;
let needsPassword = false;
let mayForget = true;
let recent = [];
let recentOpen = false;
let choosing = false; // de spelleider kiest een andere playlist voor dezelfde spelers

/** Bouwt een element; tekst gaat altijd als tekst de pagina in, nooit als HTML. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('on'), 3500);
}

async function post(path, body) {
  let res;
  try {
    res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('Geen verbinding met het spel.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Er ging iets mis.');
  return data;
}

async function act(type, extra = {}) {
  if (busy) return undefined;
  busy = true;
  try {
    return (await post(`/api/rooms/${code}/action`, { secret, type, ...extra })).result;
  } catch (e) { toast(e.message); return undefined; } finally { busy = false; }
}

// ---------- verbinding ----------

let source;
function connect() {
  source?.close();
  source = new EventSource(`/api/rooms/${code}/events?secret=${encodeURIComponent(secret)}`);
  source.onmessage = (e) => {
    state = JSON.parse(e.data);
    deadline = state.remaining === null ? null : Date.now() + state.remaining;
    syncAudio();
    followPlays();
    render();
    stirred();
  };
  source.onerror = () => {
    if (source.readyState !== EventSource.CLOSED) return;
    if (!state) {
      app.replaceChildren(h('div', { className: 'stack' }, h('h1', {}, 'Dit spel bestaat niet (meer)'),
        h('button', { className: 'main', onclick: () => { location.href = '/'; } }, 'Nieuw spel')));
    } else {
      toast('Verbinding kwijt, ik probeer het opnieuw.');
      setTimeout(connect, 3000);
    }
  };
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && code && source?.readyState === EventSource.CLOSED) connect();
});

// ---------- scherm aanhouden ----------

// Zolang er gespeeld wordt, gaat de telefoon niet vanzelf op slot. Browsers staan dit alleen toe via
// https. iPhones willen eerst een tik, en na wisselen van app vervalt het; daarom vragen we het vaker.
// Een vergeten telefoon mag na een kwartier zonder nieuws weer slapen. Het apparaat van de spelleider
// houdt het langer vol, want daar komt de muziek uit en vaak raakt niemand het aan.
const idleMs = () => (state?.isHost ? 60 : 15) * 60e3;

let wakeLock = null;
let wakeAsked = false;
let idle = false;
let idleTimer;

const wantAwake = () => !!state && state.phase !== 'finished' && !idle && document.visibilityState === 'visible';

async function syncWake() {
  if (!('wakeLock' in navigator) || wakeAsked) return;
  if (!wantAwake()) { wakeLock?.release(); wakeLock = null; return; }
  if (wakeLock && !wakeLock.released) return;
  wakeAsked = true;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { wakeLock = null; } // mag nu niet: bij de volgende tik opnieuw
  wakeAsked = false;
  if (!wantAwake()) syncWake();
}

function stirred() {
  idle = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { idle = true; syncWake(); }, idleMs());
  syncWake();
}
document.addEventListener('click', stirred, true);
document.addEventListener('visibilitychange', syncWake);

// ---------- geluid (alleen bij de spelleider) ----------

if ('mediaSession' in navigator) {
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'Welk jaar is dit?', artist: 'Shitster' });
}

function syncAudio() {
  if (!state.isHost) return;
  if (!state.audioUrl) {
    if (loadedAudio) { audio.pause(); audio.removeAttribute('src'); audio.load(); loadedAudio = ''; }
  } else if (state.audioUrl !== loadedAudio) {
    loadedAudio = state.audioUrl;
    audio.src = loadedAudio;
  }
}

// Browsers spelen pas geluid af na een tik op dit apparaat. De spelers starten het nummer op hun eigen
// telefoon, dus de eerste tik van de spelleider (uiterlijk "Start het spel") speelt een stil stukje op
// hetzelfde audio-element. Daarna mag dat element ook zonder tik spelen.
const SILENCE = `data:audio/wav;base64,${btoa(`RIFF\xf4\x07\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\xd0\x07\0\0${'\x80'.repeat(2000)}`)}`;
let soundOk = false;
let heardPlays = null;

function setSound(ok) {
  if (soundOk === ok) return;
  soundOk = ok;
  render();
}

function playNow() {
  // Alleen NotAllowedError betekent dat de browser een tik wil. Afgebroken (er kwam al een ander fragment) mag gewoon.
  return audio.play().then(() => setSound(true), (e) => setSound(e.name !== 'NotAllowedError'));
}

function playAudio() {
  audio.currentTime = 0;
  playNow();
}

function unlockSound() {
  if (['playing', 'challenge', 'reveal'].includes(state.phase) && loadedAudio) { playAudio(); return; }
  loadedAudio = SILENCE;
  audio.src = SILENCE;
  playNow().then(() => { if (loadedAudio === SILENCE) { loadedAudio = ''; syncAudio(); } });
}
document.addEventListener('click', () => { if (state?.isHost && !soundOk && !loadedAudio) unlockSound(); }, true);

/** Een speler startte of herhaalde het nummer. Na herladen begint er niet vanzelf iets te spelen. */
function followPlays() {
  if (!state.isHost) return;
  const again = heardPlays !== null && state.playCount > heardPlays;
  heardPlays = Math.max(heardPlays ?? 0, state.playCount);
  if (again && loadedAudio && ['playing', 'challenge', 'reveal'].includes(state.phase)) playAudio();
}

async function startSong() {
  if (!state.isHost) { act('play'); return; }
  heardPlays = state.playCount + 1; // speelt hier al, dus straks niet nog eens
  playAudio();
  if (!await act('play')) heardPlays = state.playCount;
}

const replaySong = () => (state.isHost ? playAudio() : act('replay'));

// ---------- schermen ----------

const coins = (n) => h('span', { className: 'coins', 'aria-label': `${n} munten` }, `● ${n}`);
const playerById = (id) => state.players.find((p) => p.id === id);
const TONES = ['#f4a6a0', '#f7b977', '#f2d16b', '#b9d977', '#7fd6a4', '#74d0d6', '#8fb8f2', '#b9a3f0', '#eba0d3'];
const tone = (year) => TONES[(((Math.floor(year / 10) - 195) % TONES.length) + TONES.length) % TONES.length];

function card(c, extra = '') {
  return h('div', { className: `card ${extra}`, style: `--tone:${tone(c.year)}` }, h('b', {}, String(c.year)), h('span', {}, c.title, h('br'), c.artist));
}

const RECENT_SHOWN = 5;

async function loadRecent(password, remove) {
  if (needsPassword && !password && !code) return;
  try {
    recent = (await post('/api/recent', { password, remove, code, secret })).lists;
    if (password) localStorage.setItem('shitster:wachtwoord', password);
  } catch (e) {
    if (/klopt niet/.test(e.message)) localStorage.removeItem('shitster:wachtwoord');
    if (remove) toast(e.message);
  }
}

/** Snelkeuze: een tik zet de link van een eerdere playlist in het invoerveld. */
function recentLists(input, password) {
  const box = h('section', { className: 'tight', 'aria-label': 'Eerder gekozen playlists' });
  const draw = () => {
    const locked = password && !password.value;
    box.hidden = !recent.length && !locked;
    if (!recent.length) {
      box.replaceChildren(h('p', { className: 'soft small' }, 'Vul hieronder het spelleiderswachtwoord in om eerder gekozen playlists te zien.'));
      return;
    }
    const rows = (recentOpen ? recent : recent.slice(0, RECENT_SHOWN)).map((p) => {
      const link = `https://www.deezer.com/playlist/${p.id}`;
      const chosen = input.value.trim() === link;
      return h('div', { className: `pick ${chosen ? 'chosen' : ''}` },
        h('button', { type: 'button', className: 'grow', 'aria-pressed': String(chosen), onclick: () => { input.value = link; draw(); } },
          h('span', {}, p.name), h('span', { className: 'small count' }, `${p.count} nummers`)),
        mayForget && h('button', { type: 'button', className: 'plain', 'aria-label': `${p.name} uit de lijst halen`, onclick: async () => { await loadRecent(password?.value, p.id); draw(); } }, '×'));
    });
    box.replaceChildren(h('b', {}, 'Eerder gekozen'), ...rows, ...(recent.length > RECENT_SHOWN
      ? [h('button', { type: 'button', className: 'plain', onclick: () => { recentOpen = !recentOpen; draw(); } }, recentOpen ? 'Toon minder' : `Toon alle ${recent.length}`)] : []));
  };
  input.addEventListener('input', draw);
  password?.addEventListener('change', async () => { if (!recent.length) { await loadRecent(password.value); draw(); } });
  draw();
  return box;
}

async function loadConfig() {
  ({ password: needsPassword, mayForget } = await fetch('/api/config').then((r) => r.json()).catch(() => ({ password: false, mayForget: true })));
  await loadRecent(localStorage.getItem('shitster:wachtwoord') ?? '');
}

async function chooseList() {
  await loadConfig();
  choosing = true;
  render();
  scrollTo(0, 0);
}

/** Startscherm, of met `inRoom` het kiezen van een andere playlist voor dezelfde spelers. */
function home(inRoom = false) {
  const goal = inRoom ? state.target : 10;
  const seconds = inRoom ? state.turnSeconds : 0;
  const list = h('textarea', { id: 'list', placeholder: 'https://www.deezer.com/playlist/…\n\nof een lijst:\nDoe Maar - De bom (1982)\nABBA - Dancing Queen (1976)', autocapitalize: 'off', spellcheck: false });
  const target = h('select', {}, [5, 10, 15].map((n) => h('option', { value: n, selected: n === goal }, `${n} kaarten`)));
  const timer = h('select', {}, [[0, 'Geen timer'], [30, '30 seconden'], [60, '1 minuut'], [90, '1,5 minuut']].map(([v, t]) => h('option', { value: v, selected: v === seconds }, t)));
  const password = needsPassword && !inRoom ? h('input', { type: 'password', value: localStorage.getItem('shitster:wachtwoord') ?? '', autocomplete: 'current-password' }) : null;
  const go = h('button', { className: 'main wide' }, 'Spel klaarzetten');
  const form = h('form', {
    className: 'stack',
    onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true; go.textContent = 'Playlist inlezen…';
      if (inRoom) {
        if (await act('changeList', { list: list.value, target: target.value, turnSeconds: timer.value })) { choosing = false; doubts = null; render(); scrollTo(0, 0); }
        else { go.disabled = false; go.textContent = 'Spel klaarzetten'; }
        return;
      }
      try {
        const r = await post('/api/rooms', { list: list.value, target: target.value, turnSeconds: timer.value, password: password?.value });
        if (password) localStorage.setItem('shitster:wachtwoord', password.value);
        localStorage.setItem(`shitster:${r.code}`, r.secret);
        code = r.code; secret = r.secret;
        history.replaceState(null, '', `/j/${code}`);
        connect();
      } catch (err) { toast(err.message); go.disabled = false; go.textContent = 'Spel klaarzetten'; }
    },
  },
  h('label', {}, 'Playlist', list),
  recentLists(list, password),
  h('p', { className: 'soft small' }, 'Plak een link naar een openbare Deezer-playlist, of een lijst met op elke regel een artiest en titel. Met het jaartal erachter kan de app het beter controleren.'),
  h('div', { className: 'row' }, h('label', { className: 'grow' }, 'Winnen met', target), h('label', { className: 'grow' }, 'Timer per beurt', timer)),
  password ? h('label', {}, 'Spelleiderswachtwoord', password) : null,
  go);
  if (inRoom) {
    return h('div', { className: 'stack' },
      h('div', { className: 'tight' }, h('h1', {}, 'Andere playlist'), h('p', { className: 'soft' }, state.players.length ? `Deze spelers blijven meedoen: ${state.players.map((p) => p.name).join(', ')}.` : 'De code en de QR blijven hetzelfde.')),
      form,
      h('button', { className: 'plain', onclick: () => { choosing = false; render(); } }, 'Terug'));
  }
  const join = h('input', { placeholder: 'Code', maxLength: 4, autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Spelcode' });
  return h('div', { className: 'stack' },
    h('div', { className: 'tight' }, h('h1', {}, 'Shitster'), h('p', { className: 'soft' }, 'Hoor een nummer en leg het op de goede plek in je tijdlijn.')),
    form,
    h('form', { className: 'panel row', onsubmit: (e) => { e.preventDefault(); if (join.value.trim()) location.href = `/j/${encodeURIComponent(join.value.trim().toUpperCase())}`; } },
      h('div', { className: 'grow' }, join), h('button', {}, 'Meedoen')));
}

function joinForm(text) {
  const name = h('input', { id: 'name', value: localStorage.getItem('shitster:naam') ?? '', placeholder: 'Naam van speler of team', maxLength: 20, autocomplete: 'off', 'aria-label': 'Naam van speler of team' });
  return h('form', {
    className: 'row',
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await post(`/api/rooms/${code}/join`, { name: name.value, secret });
        secret = r.result.secret;
        localStorage.setItem(`shitster:${code}`, secret);
        localStorage.setItem('shitster:naam', name.value.trim());
        connect();
      } catch (err) { toast(err.message); }
    },
  }, h('div', { className: 'grow' }, name), h('button', { className: 'main' }, text));
}

function qr(text) {
  const q = qrcode(0, 'M');
  q.addData(text); q.make();
  const box = h('div', { className: 'qr', role: 'img', 'aria-label': 'QR-code om mee te doen' });
  box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); // eigen uitvoer, geen invoer van spelers
  return box;
}

function deckStatus() {
  const d = state.deck;
  return h('div', { className: 'panel tight' },
    h('div', { className: 'row' }, h('b', { className: 'grow' }, `${d.ready} nummers klaar`), h('span', { className: 'soft small' }, d.done ? 'Alles bekeken' : `${d.checked} van ${d.total} bekeken`)),
    d.done ? null : h('progress', { max: d.total, value: d.checked, 'aria-label': 'Voortgang' }),
    h('p', { className: 'soft small' }, `${d.doubts} met een onzeker jaar, ${d.noFragment} zonder geluidsfragment. Die doen niet mee.`));
}

function doubtList() {
  if (!state.isHost || !state.deck.doubts) return null;
  if (!doubts) {
    return h('button', { className: 'plain', onclick: async () => { doubts = await act('doubts') ?? null; render(); } }, 'Onzekere jaren zelf nakijken (verklapt titels)');
  }
  return h('div', { className: 'panel' }, h('h2', {}, 'Onzekere jaren'), doubts.map((s) => {
    const year = h('input', { type: 'number', inputMode: 'numeric', value: s.options[0] ?? '', 'aria-label': `Jaar van ${s.title}` });
    return h('div', { className: 'doubt' },
      h('div', {}, h('b', {}, s.title), h('div', { className: 'soft small' }, s.artist, s.options.length ? ` · gevonden: ${s.options.join(', ')}` : ' · geen jaar gevonden')),
      h('div', { className: 'row' }, year, h('button', {
        onclick: async () => {
          if (await act('setYear', { id: s.id, year: year.value })) {
            doubts = doubts.filter((x) => x !== s); render();
          }
        },
      }, 'Toevoegen')));
  }));
}

function lobby() {
  const canJoin = !state.me;
  return h('div', { className: 'stack' },
    h('div', { className: 'row' }, h('h1', { className: 'grow' }, 'Shitster'), h('span', { className: 'code', style: 'font-size:26px' }, state.code)),
    state.isHost ? h('div', { className: 'panel stack', style: 'justify-items:center;text-align:center' }, qr(state.joinUrl),
      h('p', { className: 'soft small', style: 'overflow-wrap:anywhere' }, `Scan om mee te doen, of ga naar ${state.joinUrl}`)) : null,
    canJoin ? h('div', { className: 'tight' }, h('b', {}, state.isHost ? 'Speel je zelf ook mee?' : 'Doe mee'), joinForm('Meedoen'),
      state.isHost ? h('p', { className: 'soft small' }, 'Doe je niet mee? Dan wordt dit na de start het overzichtsscherm. De muziek komt altijd uit dit apparaat.') : null) : null,
    h('div', { className: 'tight' }, h('b', {}, state.players.length ? 'Wie doen er mee' : 'Nog niemand doet mee'),
      h('div', { className: 'who' }, state.players.map((p) => h('div', { className: `chip ${p.online ? '' : 'away'}` }, p.name, p.id === state.me ? ' (jij)' : '',
        state.isHost ? h('button', { className: 'plain', style: 'min-height:32px;padding:0 4px', 'aria-label': `${p.name} verwijderen`, onclick: () => act('remove', { player: p.id }) }, '×') : null)))),
    deckStatus(), doubtList(),
    state.isHost ? h('button', { className: 'plain', onclick: chooseList }, 'Andere playlist kiezen') : null,
    state.isHost
      ? h('div', { className: 'bar' }, h('div', {}, h('button', { className: 'main wide', disabled: !state.canStart, onclick: () => act('start') }, state.players.length && !state.canStart ? 'Nog even nummers verzamelen…' : 'Start het spel')))
      : state.me ? h('p', { className: 'soft' }, 'Je doet mee. Wacht tot de spelleider start.') : null);
}

function scoreboard() {
  return h('div', { className: 'who' }, state.players.map((p) => h('button', {
    className: `chip ${p.id === state.active ? 'active' : ''} ${p.online ? '' : 'away'}`,
    'aria-pressed': String(p.id === viewed().id),
    onclick: () => { shownTimeline = p.id; render(); },
  }, `${p.name} ${p.cards.length}`, coins(p.tokens))));
}

function viewed() {
  const { phase, active, me } = state;
  if (shownTimeline && playerById(shownTimeline)) return playerById(shownTimeline);
  if (['playing', 'challenge', 'reveal'].includes(phase)) return playerById(active);
  return playerById(me) ?? playerById(active);
}

function timeline() {
  const p = viewed();
  const live = p.id === state.active;
  const title = h('div', { className: 'row' }, h('h2', { className: 'grow' }, p.id === state.me ? 'Jouw tijdlijn' : `Tijdlijn van ${p.name}`), h('span', { className: 'soft small' }, `${p.cards.length} van ${state.target}`));
  if (!live || !['playing', 'challenge'].includes(state.phase)) {
    const fresh = state.phase === 'reveal' && state.result?.winner === p.id ? state.song : null;
    return h('div', { className: 'stack' }, title, h('div', { className: 'line' }, p.cards.map((c) => card(c, fresh && c.title === fresh.title && c.artist === fresh.artist ? 'new' : ''))));
  }
  const mine = p.id === state.me;
  const iMayChallenge = state.phase === 'challenge' && canChallenge();
  const slot = (i) => {
    const bet = state.challenges.find((c) => c.slot === i);
    const chosen = state.selected === i;
    let text = '';
    if (chosen) text = mine ? 'Jouw keuze' : `Keuze van ${p.name}`;
    else if (bet) text = `Munt van ${playerById(bet.player)?.name ?? '?'}`;
    const clickable = !chosen && !bet && ((mine && state.phase === 'playing') || iMayChallenge);
    if (!clickable && !text) return null;
    const before = p.cards[i - 1]?.year; const after = p.cards[i]?.year;
    const where = before === undefined ? `voor ${after}` : after === undefined ? `na ${before}` : `tussen ${before} en ${after}`;
    return h('button', {
      className: `slot ${chosen ? 'mine' : bet ? 'taken' : ''}`, disabled: !clickable, 'data-slot': i,
      onclick: () => act(mine ? 'select' : 'challenge', { slot: i }),
    }, text || (iMayChallenge ? `Munt: ${where}` : where[0].toUpperCase() + where.slice(1)));
  };
  const rows = [slot(0)];
  p.cards.forEach((c, i) => rows.push(card(c), slot(i + 1)));
  return h('div', { className: 'stack' }, title, h('div', { className: 'line' }, rows));
}

function canChallenge() {
  const me = playerById(state.me);
  return !!me && me.id !== state.active && me.tokens > 0 && !me.passed && !state.challenges.some((c) => c.player === me.id);
}

const spotifySearch = (s) => `https://open.spotify.com/search/${encodeURIComponent(`${s.artist} ${s.title}`)}`;

/** Het onthulde nummer op zijn albumhoes. Een tik zoekt het op in Spotify, in de app of een nieuw venster; het spel blijft open. */
function songTile(s) {
  return h('a', { className: 'song', href: spotifySearch(s), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${s.title} van ${s.artist} uit ${s.year}, zoek in Spotify` },
    s.cover ? h('img', { src: s.cover, alt: '' }) : null,
    h('span', { className: 'year' }, String(s.year)), h('span', { className: 'title' }, s.title), h('span', {}, s.artist),
    h('span', { className: 'hint' }, 'Zoek in Spotify ↗'));
}

function stage() {
  const { phase, me, active } = state;
  const name = playerById(active)?.name;
  const mine = me === active;
  if (phase === 'waiting') return h('div', { className: 'stage' }, h('div', { className: 'disc' }), h('h2', {}, 'Even wachten op het volgende nummer'));
  if (phase === 'reveal') {
    const r = state.result; const s = state.song;
    const winner = r.winner && playerById(r.winner);
    const verdict = r.correct ? `Goed gelegd door ${name}!` : winner ? `${winner.name} kaapt de kaart!` : 'Mis, de kaart verdwijnt.';
    return h('div', { className: 'answer' },
      songTile(s),
      h('h2', { className: r.winner ? 'good' : 'bad' }, verdict),
      s.link && !(state.isHost && !me) ? h('a', { href: s.link, target: '_blank', rel: 'noopener', className: 'soft small' }, 'Beluister op Deezer') : null);
  }
  const text = {
    ready: mine ? 'Jij bent aan de beurt' : `${name} is aan de beurt`,
    playing: mine ? 'Waar hoort dit nummer?' : `${name} legt de kaart`,
    challenge: mine ? 'Zet iemand een munt in?' : canChallenge() ? 'Klopt het? Zet een munt in op een andere plek' : 'Zet iemand een munt in?',
  }[phase];
  return h('div', { className: 'stage' }, h('div', { className: `disc ${phase === 'ready' ? '' : 'spin'}` }), h('h2', {}, text),
    h('div', { id: 'clock', className: 'clock' }),
    phase === 'ready' ? h('p', { className: 'soft' }, !state.hostOnline ? 'Het apparaat met de muziek is niet verbonden.' : mine ? 'Start het nummer als iedereen klaar is.' : `${name} start het nummer.`) : null);
}

function nextLabel() {
  if (state.winner) return 'Naar de uitslag';
  if (state.players.length < 2) return 'Volgend nummer';
  const i = state.players.findIndex((p) => p.id === state.active);
  return `Beurt naar ${state.players[(i + 1) % state.players.length].name}`;
}

/** Na herladen, of als de browser het geluid tegenhoudt. */
function soundBanner() {
  if (!state.isHost || soundOk) return null;
  return h('button', { className: 'main wide sound', onclick: unlockSound }, 'Tik hier om het geluid aan te zetten');
}

// ---------- overzicht (spelleider die niet meespeelt) ----------

let toolsOpen = false;

function bigScores() {
  return h('div', { className: `scores ${state.players.length > 4 ? 'many' : ''}` }, state.players.map((p) => h('div', { className: `score ${state.phase !== 'finished' && p.id === state.active ? 'active' : ''} ${p.online ? '' : 'away'}` },
    h('div', { className: 'row' }, h('b', { className: 'grow' }, p.name), coins(p.tokens), h('b', {}, `${p.cards.length} van ${state.target}`)),
    h('div', { className: 'track' }, h('div', { style: `width:${Math.min(100, (100 * p.cards.length) / state.target)}%` })))));
}

function wideTimeline() {
  const { phase, result } = state;
  const p = playerById(phase === 'reveal' ? result.winner ?? state.active : state.active);
  const live = ['playing', 'challenge'].includes(phase);
  const mark = (i) => {
    if (!live) return null;
    if (state.selected === i) return h('div', { className: 'mark' }, h('b', {}, '?'), h('span', {}, p.name));
    const bet = state.challenges.find((c) => c.slot === i);
    return bet ? h('div', { className: 'mark bet' }, h('b', {}, '●'), h('span', {}, playerById(bet.player)?.name ?? '?')) : null;
  };
  const fresh = phase === 'reveal' && result.winner ? state.song : null;
  const items = [mark(0)];
  p.cards.forEach((c, i) => items.push(card(c, fresh && c.title === fresh.title && c.artist === fresh.artist ? 'new' : ''), mark(i + 1)));
  return h('div', { className: 'tight' }, h('h2', {}, `Tijdlijn van ${p.name}`), h('div', { className: 'across' }, items));
}

function overview() {
  const tools = toolsOpen ? controls() : null;
  return h('div', { className: 'overview' },
    soundBanner(),
    h('div', { className: 'halves' }, stage(), bigScores()),
    wideTimeline(),
    h('div', { className: 'bar' }, h('div', {},
      ...(tools ? tools.firstChild.children : []),
      h('button', { className: 'plain', onclick: () => { toolsOpen = !toolsOpen; render(); } }, toolsOpen ? 'Bediening verbergen' : 'Bediening'))));
}

function controls() {
  const { phase, isHost, me, active, players } = state;
  const mine = me === active;
  const self = playerById(me);
  const rows = [];
  const btn = (text, fn, props = {}) => h('button', { onclick: fn, ...props }, text);
  const lead = mine || (isHost && !me); // wie de grote knop krijgt; een meespelende spelleider houdt een kleine als reserve
  if (lead && phase === 'ready') rows.push(btn(state.audioReady ? 'Start het nummer' : 'Nummer klaarzetten…', startSong, { className: 'main wide', disabled: !state.audioReady }));
  if (mine && phase === 'playing') {
    rows.push(btn('Bevestig deze plek', () => act('confirm'), { className: 'main wide', disabled: state.selected === null }));
    rows.push(h('p', { className: 'soft small', style: 'text-align:center' }, 'Weet je artiest en titel? Zeg het nu hardop.'));
  }
  if (phase === 'challenge' && canChallenge()) rows.push(btn('Ik zet niets in', () => act('pass'), { className: 'wide' }));
  if (phase === 'reveal') {
    if (!state.awarded && (isHost || (me && !mine))) rows.push(btn(`Artiest en titel goed: munt voor ${playerById(active).name}`, () => act('award'), { className: 'wide' }));
    if (state.awarded) rows.push(h('p', { className: 'soft small', style: 'text-align:center' }, `${playerById(active).name} kreeg een munt voor artiest en titel.`));
    if (lead) rows.push(btn(nextLabel(), () => act('next'), { className: 'main wide' }));
  }
  if (self && self.tokens >= 3 && !state.winner && (phase === 'ready' || phase === 'reveal' || !mine) && phase !== 'waiting') {
    rows.push(btn('Koop een kaart (3 munten)', async () => { const c = await act('buy'); if (c) toast(`Gekocht: ${c.title} van ${c.artist} (${c.year})`); }, { className: 'wide' }));
  }
  const extra = [];
  if (mine && phase === 'playing' && self.tokens > 0) extra.push(btn('Ander nummer (1 munt)', () => act('skip')));
  if ((mine || isHost) && ['playing', 'challenge', 'reveal'].includes(phase)) extra.push(btn('Opnieuw horen', replaySong));
  if (isHost) {
    if (!lead && phase === 'ready') extra.push(btn(`Start voor ${playerById(active).name}`, startSong, { disabled: !state.audioReady }));
    if (!lead && phase === 'reveal') extra.push(btn(nextLabel(), () => act('next')));
    if (phase === 'challenge') extra.push(btn('Onthul nu', () => act('reveal')));
    if (['ready', 'playing'].includes(phase) && players.length > 1 && !mine) extra.push(btn('Beurt overslaan', () => act('skipTurn')));
  }
  if (extra.length) rows.push(h('div', { className: 'row' }, extra));
  return rows.length ? h('div', { className: 'bar' }, h('div', {}, rows)) : null;
}

function finished() {
  const w = playerById(state.winner);
  const order = [...state.players].sort((a, b) => b.cards.length - a.cards.length);
  return h('div', { className: 'stack' },
    h('div', { className: 'stage' }, h('div', { className: 'disc spin' }), h('h1', {}, w ? `${w.name} wint!` : 'Gelijkspel!'),
      state.outOfSongs ? h('p', { className: 'soft' }, 'De nummers zijn op. De meeste kaarten wint.') : null),
    state.isHost && !state.me ? bigScores() : order.map((p) => h('details', { className: 'panel', open: p.id === (state.me ?? state.winner) }, h('summary', {}, `${p.name}: ${p.cards.length} kaarten`), h('div', { className: 'line' }, p.cards.map((c) => card(c))))),
    state.isHost ? h('div', { className: 'bar' }, h('div', {},
      h('div', { className: 'row' }, h('button', { onclick: chooseList }, 'Andere playlist'), h('button', { className: 'main', onclick: () => act('rematch') }, 'Nog een keer')),
      h('button', { className: 'plain wide', onclick: () => { location.href = '/'; } }, 'Nieuw spel met andere spelers'))) : null);
}

let lastPhase = '';
function render() {
  if (!code) { app.replaceChildren(home()); return; }
  if (!state) { app.replaceChildren(h('p', { className: 'soft' }, 'Verbinden…')); return; }
  if (choosing && state.isHost && ['lobby', 'finished'].includes(state.phase)) {
    app.classList.remove('wide');
    if (!document.getElementById('list')) app.replaceChildren(home(true)); // staat het er al, dan blijft de invoer staan
    return;
  }
  choosing = false;
  // Niet onder iemands vingers verversen: getypte tekst en focus blijven staan.
  const focus = document.activeElement?.id; const typed = document.getElementById('name')?.value;
  const editing = state.phase === 'lobby' && lastPhase === 'lobby' && doubts && document.activeElement?.type === 'number';
  if (editing) return;
  const round = `${state.phase}:${state.active}`;
  if (round !== lastPhase && state.phase !== 'lobby') { shownTimeline = null; doubts = null; }
  const jump = round !== lastPhase && state.phase !== 'lobby';
  lastPhase = state.phase === 'lobby' ? 'lobby' : round;
  let content;
  if (state.phase === 'lobby') content = lobby();
  else if (state.phase === 'finished') content = finished();
  else if (state.isHost && !state.me) content = overview();
  else content = h('div', { className: 'stack' }, soundBanner(), scoreboard(), stage(), timeline(), controls());
  if (content.querySelector('.bar')) content.classList.add('has-bar');
  app.classList.toggle('wide', state.isHost && !state.me && state.phase !== 'lobby');
  app.replaceChildren(content);
  const name = document.getElementById('name');
  if (name && typed !== undefined) name.value = typed;
  if (focus) document.getElementById(focus)?.focus();
  if (jump) scrollTo(0, 0);
  tick();
}

function tick() {
  const el = document.getElementById('clock');
  if (!el) return;
  const s = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : null;
  el.textContent = s === null ? '' : String(s);
  el.classList.toggle('low', s !== null && s <= 5);
}
setInterval(tick, 250);

if (code) {
  render();
  connect();
} else {
  await loadConfig();
  render();
}
