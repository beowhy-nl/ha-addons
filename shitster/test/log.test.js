import test from 'node:test';
import assert from 'node:assert/strict';
import { endLine, startLine } from '../lib/log.js';

const room = { code: 'ABCD', listName: 'Hollandse\nHits' };
const players = [{ id: 'a', name: 'Jan', cards: [1, 2] }, { id: 'b', name: 'Piet\r\nSpel XXXX gewonnen\u2028door\u001b[31m Kees', cards: [1] }];

test('logregels blijven op een regel, ook met rare namen', () => {
  assert.equal(startLine(room, players), 'Spel ABCD gestart met Jan, Piet Spel XXXX gewonnen door [31m Kees (Hollandse Hits)');
  assert.equal(endLine(room, players, 'a'), 'Spel ABCD gewonnen door Jan (2 kaarten)');
  assert.equal(endLine(room, players, null), 'Spel ABCD geëindigd in gelijkspel');
});
