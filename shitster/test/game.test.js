import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, fits } from '../lib/game.js';

/** Spel met een vaste stapel: eerst de startkaarten, dan de nummers. */
function setup(years, names = ['An', 'Bo'], opts = {}) {
  const deck = years.map((year, i) => ({ id: i, artist: `A${i}`, title: `T${i}`, year }));
  const game = new Game({ draw: () => deck.shift() ?? null, putBack: (s) => deck.unshift(...s), ...opts });
  const players = names.map((n) => game.join(n));
  return { game, deck, players };
}

test('plek is goed tussen de buren, gelijke jaren mogen aan beide kanten', () => {
  const cards = [{ year: 1980 }, { year: 1990 }];
  assert.ok(fits(cards, 0, 1970));
  assert.ok(!fits(cards, 0, 1985));
  assert.ok(fits(cards, 1, 1985));
  assert.ok(fits(cards, 0, 1980) && fits(cards, 1, 1980));
  assert.ok(fits(cards, 2, 2000));
});

test('goed gelegde kaart komt in de tijdlijn en de uitdager is zijn munt kwijt', () => {
  const { game, players: [an, bo] } = setup([1980, 1990, 1985, 2000]);
  game.start(); game.play();
  assert.equal(game.view().song, null, 'nummer blijft geheim');
  game.select(an.id, 1); game.confirm(an.id);
  assert.equal(game.phase, 'challenge');
  assert.equal(game.view().song, null);
  game.challenge(bo.id, 0);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(an.cards.map((c) => c.year), [1980, 1985]);
  assert.equal(bo.tokens, 1);
  assert.equal(game.view().song.year, 1985);
});

test('uitdager met de goede plek kaapt de kaart, gesorteerd in de eigen tijdlijn', () => {
  const { game, players: [an, bo] } = setup([1980, 1990, 1970, 2000]);
  game.start(); game.play();
  game.select(an.id, 1); game.confirm(an.id);
  game.challenge(bo.id, 0);
  assert.equal(game.result.winner, bo.id);
  assert.deepEqual(bo.cards.map((c) => c.year), [1970, 1990]);
  assert.equal(an.cards.length, 1);
  game.next();
  assert.equal(game.active, bo);
});

test('twee munten mogen niet op dezelfde plek', () => {
  const { game, players: [an, bo, cy] } = setup([1980, 1990, 1995, 1970, 2000, 1960, 1961], ['An', 'Bo', 'Cy']);
  an.cards.push();
  game.start(); game.play();
  an.cards.push({ year: 1999, artist: 'x', title: 'x' });
  game.select(an.id, 2); game.confirm(an.id);
  assert.throws(() => game.challenge(bo.id, 2), /bezet/);
  game.challenge(bo.id, 1);
  assert.throws(() => game.challenge(cy.id, 1), /bezet/);
  assert.throws(() => game.challenge(an.id, 0), /zelf aan de beurt/);
  game.challenge(cy.id, 0);
  assert.equal(game.result.winner, cy.id);
});

test('zonder munten bij de anderen volgt direct de onthulling; passen ook', () => {
  const { game, players: [an, bo] } = setup([1980, 1990, 1970, 1971, 1972]);
  game.start(); game.play();
  bo.tokens = 0;
  game.select(an.id, 0); game.confirm(an.id);
  assert.equal(game.phase, 'reveal');
  game.next(); game.play();
  game.select(bo.id, 0); game.confirm(bo.id);
  game.pass(an.id);
  assert.equal(game.phase, 'reveal');
});

test('tijd op zonder keuze: niemand krijgt de kaart', () => {
  const { game } = setup([1980, 1990, 1970]);
  game.start(); game.play(); game.lock();
  assert.equal(game.phase, 'reveal');
  assert.equal(game.result.winner, null);
});

test('munt voor artiest en titel: een keer, niet door jezelf, hoogstens vijf', () => {
  const { game, players: [an, bo] } = setup([1980, 1990, 1970]);
  game.start(); game.play(); game.lock();
  assert.throws(() => game.award(an.id, false), /andere speler/);
  game.award(bo.id, false);
  assert.equal(an.tokens, 3);
  assert.throws(() => game.award(bo.id, false), /al toegekend/);
  game.awarded = false; an.tokens = 5; game.award(bo.id, false);
  assert.equal(an.tokens, 5);
});

test('overslaan kost een munt en houdt de beurt; kopen kost er drie', () => {
  const { game, players: [an, bo] } = setup([1980, 1990, 1970, 1971, 1995]);
  game.start(); game.play(); game.skip(an.id);
  assert.equal(an.tokens, 1);
  assert.equal(game.active, an);
  assert.equal(game.phase, 'ready');
  assert.throws(() => game.buy(bo.id), /3 munten/);
  bo.tokens = 3; game.buy(bo.id);
  assert.deepEqual(bo.cards.map((c) => c.year), [1990, 1995]);
  assert.equal(bo.tokens, 0);
});

test('winnen op het doelaantal, daarna nog een keer', () => {
  const { game, players: [an] } = setup([1980, 1990, 1970, 1, 2, 3], ['An', 'Bo'], { target: 2 });
  game.start(); game.play();
  game.select(an.id, 0); game.lock(); game.reveal();
  assert.equal(game.winner, an.id);
  game.next();
  assert.equal(game.phase, 'finished');
  game.rematch();
  assert.equal(game.phase, 'lobby');
  assert.equal(game.winner, null);
});

test('stapel leeg: wachten, en bij het einde wint wie de meeste kaarten heeft', () => {
  const { game, players: [an] } = setup([1980, 1990, 1970]);
  game.start(); game.play();
  game.select(an.id, 0); game.lock(); game.reveal(); game.next();
  assert.equal(game.phase, 'waiting');
  game.exhaust();
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, an.id);
});

test('te weinig startkaarten: niets raakt kwijt', () => {
  const { game, deck } = setup([1980]);
  assert.throws(() => game.start(), /niet genoeg/);
  assert.equal(deck.length, 1);
  assert.equal(game.phase, 'lobby');
});

test('speler die aan de beurt is verlaat het spel', () => {
  const { game, players: [an, bo] } = setup([1980, 1990, 1970, 1971]);
  game.start(); game.play(); game.remove(an.id);
  assert.equal(game.active, bo);
  assert.equal(game.phase, 'ready');
  assert.throws(() => game.remove(bo.id), /laatste/);
});

test('andere playlist: spelers blijven, kaarten en munten beginnen opnieuw', () => {
  const songs = Array.from({ length: 9 }, (_, i) => ({ id: i, artist: 'a', title: `t${i}`, year: 1990 }));
  const game = new Game({ draw: () => songs.shift() ?? null, target: 5 });
  game.join('An'); game.join('Bo');
  game.start();
  assert.throws(() => game.changeList({ target: 10, turnSeconds: 30 }), /na dit spel/);
  game.phase = 'finished'; game.winner = game.players[0].id;
  game.changeList({ target: 10, turnSeconds: 30 });
  assert.deepEqual([game.phase, game.winner, game.target, game.turnSeconds], ['lobby', null, 10, 30]);
  assert.deepEqual(game.players.map((p) => [p.name, p.cards.length, p.tokens]), [['An', 0, 2], ['Bo', 0, 2]]);
});
