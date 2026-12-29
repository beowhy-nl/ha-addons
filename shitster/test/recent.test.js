import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RecentLists } from '../lib/recent.js';

const file = async () => path.join(await mkdtemp(path.join(os.tmpdir(), 'jp-')), 'sub', 'playlists.json');

test('hoogstens 30, nieuwste eerst, dubbele schuift naar voren, blijft bewaard', async () => {
  const f = await file();
  const r = await new RecentLists(f).load();
  for (let i = 1; i <= 32; i++) r.add({ id: i, name: `Lijst ${i}`, count: i });
  await r.add({ id: 10, name: 'Nieuwe naam', count: 5 });
  const again = await new RecentLists(f).load();
  assert.equal(again.items.length, 30);
  assert.deepEqual(again.items[0], { id: '10', name: 'Nieuwe naam', count: 5 });
  assert.equal(again.items[1].id, '32');
  assert.equal(again.items.filter((x) => x.id === '10').length, 1);
  await again.remove('32');
  assert.equal((await new RecentLists(f).load()).items[1].id, '31');
});

test('beschadigd bestand: gewoon leeg beginnen', async () => {
  const f = path.join(await mkdtemp(path.join(os.tmpdir(), 'jp-')), 'p.json');
  await writeFile(f, '{kapot');
  assert.deepEqual((await new RecentLists(f).load()).items, []);
});
