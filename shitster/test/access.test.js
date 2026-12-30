import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Limiter, readOptions, sameSecret } from '../lib/access.js';

test('limiet telt per sleutel en binnen de periode', () => {
  const l = new Limiter(2, 1000);
  l.add('a'); l.add('a');
  assert.ok(l.full('a'));
  assert.ok(!l.full('b'));
  l.hits.set('a', [Date.now() - 2000, Date.now()]);
  assert.ok(!l.full('a'));
  assert.ok(sameSecret('x', 'x') && !sameSecret('x', 'xy'));
});

test('instellingen uit Home Assistant', async () => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'jp-')), 'options.json');
  await writeFile(file, JSON.stringify({ wachtwoord: 'geheim', adres: 'muziek.example.com/' }));
  assert.deepEqual(await readOptions(file), { homeAssistant: true, publicUrl: 'https://muziek.example.com', password: 'geheim' });
});

async function withServer(port, env, run) {
  const stub = new URL('./stub.mjs', import.meta.url).href;
  const data = await mkdtemp(path.join(os.tmpdir(), 'jp-'));
  const child = spawn(process.execPath, ['--import', stub, 'server.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, DATA_DIR: data, PORT: String(port), ...env } });
  try {
    await new Promise((ok) => child.stdout.once('data', ok));
    await run((p, body, headers = {}) => fetch(`http://localhost:${port}${p}`, { method: 'POST', body: JSON.stringify(body), headers }).then(async (r) => ({ status: r.status, ...(await r.json()) })), port);
  } finally { child.kill(); }
}
const list = 'https://www.deezer.com/playlist/1';
const viaTunnel = { 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-proto': 'https' };

test('zonder wachtwoord: ook via internet, maar lijsten weghalen alleen thuis', () => withServer(3171, { HOST_PASSWORD: '', OPTIONS_FILE: '' }, async (post) => {
  assert.equal((await post('/api/rooms', { list })).status, 200);
  assert.equal((await post('/api/rooms', { list }, viaTunnel)).status, 200);
  assert.equal((await post('/api/recent', {}, viaTunnel)).lists.length, 1);
  assert.match((await post('/api/recent', { remove: '1' }, viaTunnel)).error, /alleen als/);
  assert.equal((await post('/api/recent', { remove: '1' })).lists.length, 0);
  for (let i = 0; i < 19; i++) await post('/api/rooms', { list }, viaTunnel);
  assert.match((await post('/api/rooms', { list }, viaTunnel)).error, /al veel spellen/);
}));

test('met wachtwoord: fout wordt geweigerd en na acht keer geblokkeerd, meespelen kan zonder', () => withServer(3172, { HOST_PASSWORD: 'geheim', OPTIONS_FILE: '' }, async (post) => {
  const room = await post('/api/rooms', { list, password: 'geheim' }, viaTunnel);
  assert.equal(room.status, 200);
  assert.deepEqual((await post('/api/recent', { password: 'geheim' }, viaTunnel)).lists, [{ id: '1', name: 'Testlijst', count: 40 }]);
  assert.equal((await post('/api/recent', {}, { 'cf-connecting-ip': '203.0.113.9' })).lists, undefined);
  assert.equal((await post(`/api/rooms/${room.code}/join`, { name: 'Oma' }, viaTunnel)).status, 200);
  for (let i = 0; i < 8; i++) assert.match((await post('/api/rooms', { list, password: 'x' }, viaTunnel)).error, /klopt niet/);
  assert.match((await post('/api/rooms', { list, password: 'geheim' }, viaTunnel)).error, /Te vaak/);
  assert.equal((await post('/api/rooms', { list, password: 'geheim' }, { 'cf-connecting-ip': '203.0.113.6' })).status, 200);
}));

test('QR volgt het adres waarop het spel is geopend, ook achter de tunnel', () => withServer(3173, { HOST_PASSWORD: 'geheim', OPTIONS_FILE: '' }, async (post, port) => {
  const { request } = await import('node:http');
  const send = (path_, method, headers, body) => new Promise((ok, no) => {
    const r = request({ port, path: path_, method, headers }, (res) => { let t = ''; res.on('data', (d) => { t += d; if (t.includes('\n\n')) { ok(t); res.destroy(); } }); res.on('end', () => ok(t)); });
    r.on('error', no); r.end(body);
  });
  const room = JSON.parse(await send('/api/rooms', 'POST', { ...viaTunnel, host: 'muziek.example.com' }, JSON.stringify({ list, password: 'geheim' })));
  const state = JSON.parse((await send(`/api/rooms/${room.code}/events?secret=${room.secret}`, 'GET', {})).split('\n')[0].slice(6));
  assert.equal(state.joinUrl, `https://muziek.example.com/j/${room.code}`);
}));

test('andere playlist met dezelfde spelers', () => withServer(3175, { HOST_PASSWORD: 'geheim', OPTIONS_FILE: '' }, async (post) => {
  const room = await post('/api/rooms', { list, password: 'geheim' }, viaTunnel);
  const url = `/api/rooms/${room.code}`;
  const { secret } = (await post(`${url}/join`, { name: 'Oma' }, viaTunnel)).result;
  const change = (who, body = {}) => post(`${url}/action`, { secret: who, type: 'changeList', list: 'https://www.deezer.com/playlist/2', ...body }, viaTunnel);
  assert.match((await change(secret)).error, /Alleen de spelleider/);
  assert.match((await change(room.secret, { list: 'niets' })).error, /te weinig nummers/);
  assert.equal((await change(room.secret)).result, true);
  // De spelleider ziet eerdere playlists zonder het wachtwoord opnieuw in te vullen, een speler niet.
  assert.deepEqual((await post('/api/recent', { code: room.code, secret: room.secret }, viaTunnel)).lists.map((x) => x.id), ['2', '1']);
  assert.match((await post('/api/recent', { code: room.code, secret }, viaTunnel)).error, /klopt niet/);
}));

test('wie aan de beurt is start, herhaalt en geeft de beurt door; anderen niet', () => withServer(3176, { HOST_PASSWORD: '', OPTIONS_FILE: '' }, async (post, port) => {
  const room = await post('/api/rooms', { list });
  const url = `/api/rooms/${room.code}`;
  const view = async (secret) => {
    const stop = new AbortController();
    const res = await fetch(`http://localhost:${port}${url}/events?secret=${secret}`, { signal: stop.signal });
    const { value } = await res.body.getReader().read();
    stop.abort();
    return JSON.parse(Buffer.from(value).toString().split('\n')[0].slice(6));
  };
  const until = async (ok) => { for (let i = 0; i < 150; i++) { const v = await view(room.secret); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('duurt te lang'); };
  const an = (await post(`${url}/join`, { name: 'An' })).result.secret;
  const bo = (await post(`${url}/join`, { name: 'Bo' })).result.secret;
  const act = (secret, type, extra) => post(`${url}/action`, { secret, type, ...extra });
  await until((v) => v.canStart);
  await act(room.secret, 'start');
  await until((v) => v.audioReady);
  assert.match((await act(bo, 'play')).error, /aan de beurt/);
  assert.match((await act('', 'play')).error, /aan de beurt/);
  assert.match((await act(an, 'replay')).error, /geen nummer/);
  assert.equal((await act(an, 'play')).result, true);
  assert.equal((await act(an, 'replay')).result, true);
  assert.match((await act(bo, 'replay')).error, /aan de beurt/);
  // Alleen het apparaat van de spelleider krijgt het geluid; niemand krijgt het nummer te zien.
  const [host, player] = [await view(room.secret), await view(an)];
  assert.deepEqual([host.playCount, !!host.audioUrl, host.song], [2, true, null]);
  assert.deepEqual([player.playCount, player.audioUrl, player.song], [2, null, null]);
  await act(an, 'select', { slot: 0 });
  await act(an, 'confirm');
  await act(room.secret, 'reveal');
  assert.match((await act(bo, 'next')).error, /aan de beurt/);
  await act(an, 'next');
  assert.equal((await view(bo)).active, (await view(bo)).me);
}));
