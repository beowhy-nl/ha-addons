import http from 'node:http';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Game, GameError } from './lib/game.js';
import * as music from './lib/music.js';
import { RecentLists } from './lib/recent.js';
import { endLine, log, startLine } from './lib/log.js';
import { Limiter, clientIp, isPublic, readOptions, sameSecret } from './lib/access.js';

const options = await readOptions();
const HOST_PASSWORD = options.password;
const recent = await new RecentLists(path.join(music.DATA, 'playlists.json')).load();

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const VERSION = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8')).version;
const MAX_ROOMS = 50;
const MAX_CLIENTS = 60;
const IDLE_MS = 6 * 3600e3;
const MIN_READY_EXTRA = 5;
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ'; // zonder letters die op cijfers lijken
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const CSP = "default-src 'self'; img-src 'self' data: https://*.dzcdn.net; media-src 'self' data: https://*.dzcdn.net; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";

const rooms = new Map();

/** Adres waarop telefoons in hetzelfde netwerk deze computer vinden. */
function lanAddress() {
  const all = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const rank = (a) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
  return all.sort((a, b) => rank(a) - rank(b))[0];
}

function joinBase(req) {
  if (options.publicUrl) return options.publicUrl;
  const host = req.headers.host || `localhost:${PORT}`;
  const lan = lanAddress();
  if (/^(localhost|127\.|\[::1\])/.test(host) && lan) return `http://${lan}:${PORT}`;
  return `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${host}`;
}

function newCode() {
  for (;;) {
    const code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    if (!rooms.has(code)) return code;
  }
}

const clamp = (v, lo, hi, dflt) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : dflt);

const wrongPasswords = new Limiter(8, 10 * 60e3);
const newRooms = new Limiter(20, 60 * 60e3);
const wrongCodes = new Limiter(30, 10 * 60e3);

/** Zonder wachtwoord mag een vreemde via internet geen eerdere playlists weghalen. */
const mayForget = (req) => !!HOST_PASSWORD || !isPublic(req);

/** Alleen de spelleider heeft het wachtwoord nodig; meespelen gaat met de QR. */
function checkPassword(body, req) {
  const ip = clientIp(req);
  if (!HOST_PASSWORD) return; // bewuste keuze van de eigenaar: iedereen mag een spel klaarzetten
  if (wrongPasswords.full(ip)) throw new GameError('Te vaak geprobeerd. Wacht tien minuten.');
  if (sameSecret(String(body.password ?? ''), HOST_PASSWORD)) return;
  wrongPasswords.add(ip);
  throw new GameError('Het spelleiderswachtwoord klopt niet.');
}

/** Leest de playlist in; telt mee voor de limiet, want het vraagt veel van Deezer en MusicBrainz. */
async function loadList(body, req) {
  if (newRooms.full(clientIp(req))) throw new GameError('Je hebt net al veel spellen gemaakt. Probeer het later opnieuw.');
  newRooms.add(clientIp(req));
  const list = await music.readList(String(body.list ?? ''));
  if (list.id) await recent.add(list);
  return list;
}

const freshProgress = (list) => ({ total: list.songs.length, checked: 0, noFragment: 0, done: false });
const settings = (body) => ({ target: clamp(body.target, 3, 20, 10), turnSeconds: clamp(body.turnSeconds, 0, 300, 0) });

async function createRoom(body, req) {
  checkPassword(body, req);
  if (rooms.size >= MAX_ROOMS) throw new GameError('Er lopen al te veel spellen op deze server.');
  const list = await loadList(body, req);
  const room = {
    code: newCode(),
    hostSecret: randomBytes(16).toString('hex'),
    joinBase: joinBase(req),
    listName: list.name,
    members: new Map(), // geheim -> spelernummer
    clients: new Set(),
    deck: [],
    doubts: [],
    progress: freshProgress(list),
    audio: null,
    plays: 0, // telt hoe vaak het fragment moet klinken; het apparaat van de spelleider speelt het af
    timer: null,
    timerKey: '',
    touched: Date.now(),
  };
  room.game = new Game({
    ...settings(body),
    draw: () => (room.deck.length ? room.deck.splice(randomInt(room.deck.length), 1)[0] : null),
    putBack: (songs) => room.deck.push(...songs),
  });
  rooms.set(room.code, room);
  prepareDeck(room, list.songs);
  return room;
}

/** De spelleider kiest voor dezelfde spelers een andere playlist, in de wachtruimte of na afloop. */
async function changeList(room, secret, body, req) {
  if (secret !== room.hostSecret) throw new GameError('Alleen de spelleider kan dit.');
  const ready = () => { if (!['lobby', 'finished'].includes(room.game.phase)) throw new GameError('Dat kan pas na dit spel.'); };
  ready();
  const list = await loadList(body, req);
  ready(); // tijdens het inlezen kan het spel gestart zijn
  room.game.changeList(settings(body));
  Object.assign(room, { listName: list.name, deck: [], doubts: [], progress: freshProgress(list) });
  prepareDeck(room, list.songs);
  return true;
}

async function prepareDeck(room, songs) {
  const { progress } = room;
  const alive = () => rooms.get(room.code) === room && room.progress === progress; // stopt bij een andere playlist
  const queue = songs.map((wanted) => ({ wanted, tries: 1 }));
  while (queue.length) {
    if (!alive()) return;
    const item = queue.shift();
    try {
      const song = await music.resolve(item.wanted);
      if (!alive()) return;
      if (song?.retry && item.tries < 3) {
        item.tries++;
        queue.push(item);
        continue;
      }
      if (!song) room.progress.noFragment++;
      else if (song.year) room.deck.push(song);
      else room.doubts.push(song);
    } catch (e) {
      if (!alive()) return;
      room.progress.noFragment++;
      console.error(`Opzoeken mislukt: ${e.message}`);
    }
    room.progress.checked++;
    if (room.game.phase === 'waiting' && room.deck.length) room.game.prepare();
    sync(room);
  }
  room.progress.done = true;
  sync(room);
}

/** Na elke wijziging: geluid klaarzetten, tijd bewaken en iedereen bijwerken. */
function sync(room) {
  const { game } = room;
  if (room.progress.done && !room.deck.length) game.exhaust();
  if (!room.endLogged && (game.winner || game.phase === 'finished')) {
    room.endLogged = true;
    log(endLine(room, game.players, game.winner));
  }
  if (game.phase === 'ready' && room.audio?.song !== game.song) loadAudio(room);

  const key = ['playing', 'challenge'].includes(game.phase) ? `${game.phase}:${game.song.id}` : '';
  if (key !== room.timerKey) {
    clearTimeout(room.timer);
    room.timerKey = key;
    room.deadline = null;
    const seconds = game.phase === 'playing' ? game.turnSeconds : game.phase === 'challenge' ? game.challengeSeconds : 0;
    if (seconds) {
      room.deadline = Date.now() + seconds * 1000;
      room.timer = setTimeout(() => {
        if (room.timerKey !== key) return;
        if (game.phase === 'playing') game.lock(); else game.reveal();
        sync(room);
      }, seconds * 1000);
    }
  }
  for (const c of room.clients) send(room, c);
}

async function loadAudio(room) {
  const { game } = room;
  const audio = { song: game.song, url: null };
  room.audio = audio;
  try {
    audio.url = await music.freshPreview(audio.song.id);
  } catch (e) {
    console.error(`Fragment ophalen mislukt: ${e.message}`);
  }
  if (room.audio !== audio || game.phase !== 'ready') return;
  if (!audio.url) game.prepare(); // geen fragment meer: volgende nummer
  sync(room);
}

function view(room, secret) {
  const { game } = room;
  const isHost = secret === room.hostSecret;
  const online = new Set([...room.clients].map((c) => room.members.get(c.secret)));
  const state = game.view();
  state.players = state.players.map((p) => ({ ...p, online: online.has(p.id) }));
  return {
    ...state,
    code: room.code,
    joinUrl: `${room.joinBase}/j/${room.code}`,
    listName: room.listName,
    me: room.members.get(secret) ?? null,
    isHost,
    remaining: room.deadline ? Math.max(0, room.deadline - Date.now()) : null,
    audioReady: !!room.audio?.url,
    playCount: room.plays,
    hostOnline: [...room.clients].some((c) => c.secret === room.hostSecret),
    audioUrl: isHost && ['ready', 'playing', 'challenge', 'reveal'].includes(state.phase) ? room.audio?.url ?? null : null,
    deck: { ...room.progress, ready: room.deck.length, doubts: room.doubts.length },
    canStart: enoughSongs(room),
  };
}

const enoughSongs = (room) => {
  const n = room.game.players.length;
  return n > 0 && room.deck.length >= n + (room.progress.done ? 1 : MIN_READY_EXTRA);
};

const send = (room, client) => client.res.write(`data: ${JSON.stringify(view(room, client.secret))}\n\n`);

function act(room, secret, body) {
  const { game } = room;
  const isHost = secret === room.hostSecret;
  const me = room.members.get(secret);
  const host = () => { if (!isHost) throw new GameError('Alleen de spelleider kan dit.'); };
  const turn = () => { if (!isHost && (!me || game.active?.id !== me)) throw new GameError('Alleen wie aan de beurt is, kan dit.'); };
  const mine = () => { if (!me) throw new GameError('Je doet niet mee aan dit spel.'); return me; };
  switch (body.type) {
    case 'start':
      host();
      if (!enoughSongs(room)) throw new GameError('Er staan nog niet genoeg nummers klaar.');
      game.start();
      room.endLogged = false;
      return log(startLine(room, game.players));
    case 'play':
      turn();
      if (!room.audio?.url) throw new GameError('Het fragment wordt nog opgehaald.');
      game.play();
      room.plays++;
      return true;
    case 'replay':
      turn();
      if (!['playing', 'challenge', 'reveal'].includes(game.phase)) throw new GameError('Er speelt nu geen nummer.');
      room.plays++;
      return true;
    case 'next': turn(); return game.next();
    case 'reveal': host(); if (game.phase === 'challenge') game.reveal(); return undefined;
    case 'skipTurn': host(); return game.skipTurn();
    case 'rematch': host(); return game.rematch();
    case 'remove': {
      host();
      game.remove(String(body.player));
      for (const [s, id] of room.members) if (id === body.player) room.members.delete(s);
      return undefined;
    }
    case 'doubts':
      host();
      if (game.phase !== 'lobby') throw new GameError('Dat kan alleen voor de start.');
      return room.doubts.map(({ id, artist, title, options }) => ({ id, artist, title, options }));
    case 'setYear': {
      host();
      const i = room.doubts.findIndex((s) => s.id === body.id);
      const year = Number(body.year);
      if (i < 0) throw new GameError('Dit nummer staat niet meer in de lijst.');
      if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new GameError('Vul een geldig jaar in.');
      const [song] = room.doubts.splice(i, 1);
      room.deck.push({ ...song, year });
      return true;
    }
    case 'select': return game.select(mine(), body.slot);
    case 'confirm': return game.confirm(mine());
    case 'skip': return game.skip(mine());
    case 'challenge': return game.challenge(mine(), body.slot);
    case 'pass': return game.pass(mine());
    case 'buy': return game.buy(mine());
    case 'award': if (!isHost) mine(); return game.award(me, isHost);
    default: throw new GameError('Onbekende actie.');
  }
}

async function readBody(req) {
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new GameError('De lijst is te groot.');
  }
  try { return JSON.parse(raw || '{}') ?? {}; } catch { throw new GameError('Ongeldig verzoek.'); }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function openStream(room, secret, req, res) {
  if (room.clients.size >= MAX_CLIENTS) return json(res, 429, { error: 'Er kijken al te veel telefoons mee.' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  const client = { res, secret };
  room.clients.add(client);
  const beat = setInterval(() => res.write(':\n\n'), 20_000);
  req.on('close', () => { clearInterval(beat); room.clients.delete(client); sync(room); });
  return sync(room);
}

async function api(req, res, url) {
  const [, , , rawCode, action] = url.pathname.split('/');
  if (!rawCode && req.method === 'POST') {
    const room = await createRoom(await readBody(req), req);
    return json(res, 200, { code: room.code, secret: room.hostSecret });
  }
  if (wrongCodes.full(clientIp(req))) return json(res, 429, { error: 'Te vaak geprobeerd. Wacht tien minuten.' });
  const room = rooms.get(String(rawCode).toUpperCase());
  if (!room) wrongCodes.add(clientIp(req));
  if (!room) return json(res, 404, { error: 'Dit spel bestaat niet (meer).' });
  room.touched = Date.now();
  if (action === 'events' && req.method === 'GET') return openStream(room, url.searchParams.get('secret') ?? '', req, res);
  if (req.method !== 'POST') return json(res, 405, { error: 'Niet toegestaan.' });
  const body = await readBody(req);
  let result;
  if (action === 'join') {
    const secret = body.secret === room.hostSecret ? body.secret : randomBytes(16).toString('hex');
    if (room.members.has(secret)) throw new GameError('Je doet al mee.');
    room.members.set(secret, room.game.join(body.name).id);
    result = { secret };
  } else if (action === 'action') {
    const secret = String(body.secret ?? '');
    result = body.type === 'changeList' ? await changeList(room, secret, body, req) : act(room, secret, body);
  } else return json(res, 404, { error: 'Niet gevonden.' });
  json(res, 200, { ok: true, result });
  return sync(room);
}

async function page(res, pathname) {
  const name = pathname === '/' || /^\/j\/[^/]*$/.test(pathname) ? 'index.html' : path.basename(pathname);
  try {
    let data = await readFile(path.join(PUBLIC, name));
    // Een nieuw adres per versie, zodat geen browser of proxy oude bestanden blijft gebruiken.
    if (name === 'index.html') data = data.toString().replaceAll('{versie}', VERSION);
    res.writeHead(200, {
      'Content-Type': `${TYPES[path.extname(name)] ?? 'application/octet-stream'}; charset=utf-8`,
      'Cache-Control': 'no-cache',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
    });
    res.end(data);
  } catch { json(res, 404, { error: 'Niet gevonden.' }); }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/config') json(res, 200, { password: !!HOST_PASSWORD, mayForget: mayForget(req) });
    else if (url.pathname === '/api/recent' && req.method === 'POST') {
      const body = await readBody(req);
      // Wat er thuis gespeeld is, gaat vreemden niets aan. De spelleider van een lopend spel gaf het wachtwoord al.
      const room = rooms.get(String(body.code ?? ''));
      if (!room || body.secret !== room.hostSecret) checkPassword(body, req);
      if (body.remove && !mayForget(req)) throw new GameError('Via internet kan dit alleen als er een spelleiderswachtwoord is ingesteld.');
      if (body.remove) await recent.remove(body.remove);
      json(res, 200, { lists: recent.items });
    } else if (url.pathname.startsWith('/api/rooms')) await api(req, res, url);
    else await page(res, url.pathname);
  } catch (e) {
    const known = e instanceof GameError || e instanceof music.ListError;
    if (!known) console.error(e);
    if (!res.headersSent) json(res, known ? 400 : 500, { error: known ? e.message : 'Er ging iets mis op de server.' });
  }
});

setInterval(() => {
  for (const [code, room] of rooms) {
    if (room.clients.size || Date.now() - room.touched < IDLE_MS) continue;
    clearTimeout(room.timer);
    rooms.delete(code);
  }
}, 600e3).unref();

server.listen(PORT, () => {
  console.log('\nShitster draait.');
  if (options.homeAssistant) {
    console.log('  Open het spel op http://<adres van Home Assistant>:<poort uit het tabblad Configuratie>');
    if (options.publicUrl) console.log(`  Adres in de QR: ${options.publicUrl}`);
    console.log(`  Spelleiderswachtwoord: ${HOST_PASSWORD ? 'ingesteld' : 'niet ingesteld, iedereen met het adres kan een spel klaarzetten'}`);
    return;
  }
  const lan = lanAddress();
  console.log(`  Op deze computer:       http://localhost:${PORT}`);
  if (lan) console.log(`  Op telefoons (zelfde wifi): http://${lan}:${PORT}`);
  console.log('\nLaat dit venster open zolang jullie spelen.\n');
});
