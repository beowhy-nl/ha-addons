import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, cleanTitle, decideYear, readList } from '../lib/music.js';

test('regels in verschillende vormen', () => {
  assert.deepEqual(parseLine('Doe Maar - De bom (1982)'), { artist: 'Doe Maar', title: 'De bom', year: 1982 });
  assert.deepEqual(parseLine('12. ABBA – Dancing Queen, 1976'), { artist: 'ABBA', title: 'Dancing Queen', year: 1976 });
  assert.deepEqual(parseLine('1982; Doe Maar; De bom'), { artist: 'Doe Maar', title: 'De bom', year: 1982 });
  assert.deepEqual(parseLine('- "Queen" - "Don\'t Stop Me Now"'), { artist: 'Queen', title: "Don't Stop Me Now", year: null });
  assert.deepEqual(parseLine('2 Unlimited - No Limit'), { artist: '2 Unlimited', title: 'No Limit', year: null });
  assert.deepEqual(parseLine('Prince - 1999 (1982)'), { artist: 'Prince', title: '1999', year: 1982 });
  assert.equal(parseLine('Hier is je lijst:'), null);
});

test('titel zonder uitgave-informatie', () => {
  assert.equal(cleanTitle('België (Is er leven op Pluto ...) (Remaster)'), 'België (Is er leven op Pluto ...)');
  assert.equal(cleanTitle('Radar Love - Remastered 2015'), 'Radar Love');
  assert.equal(cleanTitle('Sinds 1 Dag Of 2 (32 Jaar)'), 'Sinds 1 Dag Of 2 (32 Jaar)');
});

test('spotify-links en onbekende sites worden geweigerd', async () => {
  await assert.rejects(readList('https://open.spotify.com/playlist/abc'), /Spotify/);
  await assert.rejects(readList('https://deezer.com.evil.example/playlist/1'), /herken ik niet/);
  await assert.rejects(readList('http://127.0.0.1/playlist/1'), /herken ik niet/);
  await assert.rejects(readList('een regel'), /te weinig/);
});

test('jaar: alleen met bevestiging', () => {
  const years = (o) => new Map(Object.entries(o).map(([y, n]) => [Number(y), n]));
  const pick = (x) => decideYear({ given: null, isrc: null, released: null, ...x }).year;
  assert.equal(pick({ years: years({ 1982: 16, 2008: 2 }), released: 2008 }), 1982);
  assert.equal(pick({ years: years({ 1971: 157, 1973: 163 }), isrc: 1973 }), null, 'losse foute datum');
  assert.equal(pick({ years: years({ 1971: 157, 1973: 163 }), isrc: 1973, given: 1973 }), 1973);
  assert.equal(pick({ years: years({ 1998: 1 }), isrc: 1998 }), 1998);
  assert.equal(pick({ years: years({ 1972: 1, 1981: 4 }), given: 1960 }), null);
  assert.equal(pick({ years: years({ 1997: 1 }), isrc: 1981, given: 1981 }), 1981);
  assert.equal(pick({ years: years({}), isrc: 1981 }), null);
});
