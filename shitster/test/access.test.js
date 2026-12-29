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

test('zonder wachtwoord: thuis wel, via internet niet', () => withServer(3171, { HOST_PASSWORD: '', OPTIONS_FILE: '' }, async (post) => {
  assert.equal((await post('/api/rooms', { list })).status, 200);
  assert.match((await post('/api/rooms', { list }, viaTunnel)).error, /zonder wachtwoord/);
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

test('stand ophalen zonder live-verbinding', () => withServer(3174, { HOST_PASSWORD: 'geheim', OPTIONS_FILE: '' }, async (post) => {
  const room = await post('/api/rooms', { list, password: 'geheim' }, viaTunnel);
  const url = `/api/rooms/${room.code}`;
  assert.equal((await post(`${url}/state`, { secret: room.secret }, viaTunnel)).isHost, true);
  const guest = await post(`${url}/state`, { secret: '' }, viaTunnel);
  assert.equal(guest.isHost, false);
  assert.equal(guest.audioUrl, null);
  const { secret } = (await post(`${url}/join`, { name: 'Oma' }, viaTunnel)).result;
  const state = await post(`${url}/state`, { secret }, viaTunnel);
  assert.ok(state.rev > guest.rev);
  assert.deepEqual(state.players.map((p) => [p.name, p.online]), [['Oma', true]]);
  assert.equal((await post('/api/rooms/XXXX/state', { secret }, viaTunnel)).status, 404);
}));
