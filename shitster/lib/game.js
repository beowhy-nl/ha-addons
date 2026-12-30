// Spelregels, zonder netwerk of klok: de server geeft nummers aan en bewaakt de tijd.
import { randomBytes } from 'node:crypto';

export const MAX_TOKENS = 5;
export const CARD_PRICE = 3;
const START_TOKENS = 2;
const MAX_PLAYERS = 10;

export class GameError extends Error {}
const need = (ok, message) => { if (!ok) throw new GameError(message); };

/** Past een kaart met dit jaar op plek `slot` (0 = helemaal vooraan)? */
export function fits(cards, slot, year) {
  return (slot === 0 || cards[slot - 1].year <= year)
    && (slot === cards.length || cards[slot].year >= year);
}

function insertSorted(cards, card) {
  let i = cards.findIndex((c) => c.year > card.year);
  if (i < 0) i = cards.length;
  cards.splice(i, 0, card);
}

const publicCard = ({ artist, title, year }) => ({ artist, title, year });

export class Game {
  /** `draw()` geeft een nummer, of null als er (nog) geen klaarstaat. */
  constructor({ draw, putBack, target = 10, turnSeconds = 0, challengeSeconds = 20 }) {
    this.draw = draw;
    this.putBack = putBack;
    this.target = target;
    this.turnSeconds = turnSeconds;
    this.challengeSeconds = challengeSeconds;
    this.players = [];
    this.turn = 0;
    this.resetRound();
    this.phase = 'lobby';
  }

  resetRound() {
    this.song = null;
    this.selected = null;
    this.challenges = [];
    this.passed = new Set();
    this.result = null;
    this.awarded = false;
  }

  get active() { return this.players[this.turn]; }

  player(id) {
    const p = this.players.find((x) => x.id === id);
    need(p, 'Deze speler doet niet mee.');
    return p;
  }

  join(rawName) {
    const name = String(rawName ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
    need(name, 'Vul een naam in.');
    need(this.phase === 'lobby', 'Het spel is al begonnen.');
    need(this.players.length < MAX_PLAYERS, `Er kunnen maximaal ${MAX_PLAYERS} spelers of teams meedoen.`);
    need(!this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()), 'Die naam is al bezet.');
    const p = { id: randomBytes(4).toString('hex'), name, tokens: START_TOKENS, cards: [] };
    this.players.push(p);
    return p;
  }

  start() {
    need(this.phase === 'lobby', 'Het spel is al begonnen.');
    need(this.players.length > 0, 'Er doet nog niemand mee.');
    const songs = [];
    for (let i = 0; i < this.players.length; i++) {
      const s = this.draw();
      if (!s) {
        this.putBack?.(songs);
        throw new GameError('Er staan nog niet genoeg nummers klaar.');
      }
      songs.push(s);
    }
    this.players.forEach((p, i) => { p.cards = [publicCard(songs[i])]; p.tokens = START_TOKENS; });
    this.turn = 0;
    this.winner = null;
    this.prepare();
  }

  /** Zet het volgende nummer klaar; zonder nummer wacht het spel. */
  prepare() {
    this.resetRound();
    this.song = this.draw();
    this.phase = this.song ? 'ready' : 'waiting';
  }

  /** De stapel is leeg en er komt niets meer bij: de meeste kaarten wint. */
  exhaust() {
    if (this.phase !== 'waiting') return;
    const most = Math.max(...this.players.map((p) => p.cards.length));
    const best = this.players.filter((p) => p.cards.length === most);
    this.winner = best.length === 1 ? best[0].id : null;
    this.outOfSongs = true;
    this.phase = 'finished';
  }

  play() {
    need(this.phase === 'ready', 'Er staat geen nummer klaar.');
    this.phase = 'playing';
  }

  checkSlot(slot) {
    need(Number.isInteger(slot) && slot >= 0 && slot <= this.active.cards.length, 'Die plek bestaat niet.');
  }

  select(pid, slot) {
    need(this.phase === 'playing', 'Je kunt nu geen kaart leggen.');
    need(this.active.id === pid, 'Je bent niet aan de beurt.');
    this.checkSlot(slot);
    this.selected = slot;
  }

  confirm(pid) {
    need(this.phase === 'playing', 'Je kunt nu geen kaart leggen.');
    need(this.active.id === pid, 'Je bent niet aan de beurt.');
    need(this.selected !== null, 'Kies eerst een plek.');
    this.lock();
  }

  /** Na bevestigen of als de tijd op is. */
  lock() {
    if (this.phase !== 'playing') return;
    if (this.selected !== null && this.mayStillChallenge().length) this.phase = 'challenge';
    else this.reveal();
  }

  freeSlots() {
    const taken = new Set([this.selected, ...this.challenges.map((c) => c.slot)]);
    return this.active.cards.length + 1 - taken.size;
  }

  mayStillChallenge() {
    if (this.freeSlots() < 1) return [];
    return this.players.filter((p) => p !== this.active && p.tokens > 0
      && !this.passed.has(p.id) && !this.challenges.some((c) => c.player === p.id));
  }

  challenge(pid, slot) {
    need(this.phase === 'challenge', 'Je kunt nu geen munt inzetten.');
    const p = this.player(pid);
    need(p !== this.active, 'Je bent zelf aan de beurt.');
    need(p.tokens > 0, 'Je hebt geen munten meer.');
    need(!this.challenges.some((c) => c.player === pid), 'Je hebt al een munt ingezet.');
    this.checkSlot(slot);
    need(slot !== this.selected && !this.challenges.some((c) => c.slot === slot), 'Die plek is al bezet.');
    p.tokens--;
    this.challenges.push({ player: pid, slot });
    if (!this.mayStillChallenge().length) this.reveal();
  }

  pass(pid) {
    need(this.phase === 'challenge', 'Er valt nu niets te passen.');
    need(this.player(pid) !== this.active, 'Je bent zelf aan de beurt.');
    this.passed.add(pid);
    if (!this.mayStillChallenge().length) this.reveal();
  }

  reveal() {
    if (this.phase !== 'playing' && this.phase !== 'challenge') return;
    const { cards } = this.active;
    const right = (slot) => fits(cards, slot, this.song.year);
    const correct = this.selected !== null && right(this.selected);
    const thief = correct ? null : this.challenges.find((c) => right(c.slot));
    // Bewaar hoe de tijdlijn erbij lag, zodat iedereen de uitslag kan zien.
    this.result = {
      correct,
      winner: correct ? this.active.id : thief?.player ?? null,
      before: cards.map(publicCard),
    };
    if (correct) cards.splice(this.selected, 0, publicCard(this.song));
    else if (thief) insertSorted(this.player(thief.player).cards, publicCard(this.song));
    this.phase = 'reveal';
    if (this.result.winner) this.checkWin(this.player(this.result.winner));
  }

  checkWin(p) {
    if (!this.winner && p.cards.length >= this.target) this.winner = p.id;
  }

  /** Artiest en titel goed genoemd: een munt voor wie aan de beurt was. */
  award(byId, isHost) {
    need(this.phase === 'reveal', 'Dat kan pas na de onthulling.');
    need(!this.awarded, 'De munt is al toegekend.');
    need(isHost || byId !== this.active.id, 'Een andere speler moet dit goedkeuren.');
    this.awarded = true;
    this.active.tokens = Math.min(MAX_TOKENS, this.active.tokens + 1);
  }

  skip(pid) {
    need(this.phase === 'playing', 'Je kunt alleen overslaan als er een nummer speelt.');
    need(this.active.id === pid, 'Je bent niet aan de beurt.');
    need(this.active.tokens > 0, 'Je hebt geen munten meer.');
    this.active.tokens--;
    this.prepare();
  }

  buy(pid) {
    const p = this.player(pid);
    need(['ready', 'playing', 'challenge', 'reveal'].includes(this.phase), 'Dat kan nu niet.');
    need(!this.winner, 'Het spel is al beslist.');
    need(p !== this.active || this.phase === 'ready' || this.phase === 'reveal', 'Leg eerst je kaart.');
    need(p.tokens >= CARD_PRICE, `Een kaart kost ${CARD_PRICE} munten.`);
    const s = this.draw();
    need(s, 'Er staat nu geen kaart klaar.');
    p.tokens -= CARD_PRICE;
    insertSorted(p.cards, publicCard(s));
    this.checkWin(p);
    if (this.winner) { this.phase = 'finished'; }
    return publicCard(s);
  }

  next() {
    need(this.phase === 'reveal', 'De ronde is nog bezig.');
    if (this.winner) { this.phase = 'finished'; return; }
    this.turn = (this.turn + 1) % this.players.length;
    this.prepare();
  }

  /** Speler die weg is overslaan zonder munt. */
  skipTurn() {
    need(['ready', 'playing'].includes(this.phase), 'Dat kan nu niet.');
    this.turn = (this.turn + 1) % this.players.length;
    // Een nummer dat al te horen was, komt niet terug.
    if (this.phase === 'playing') this.prepare();
  }

  remove(pid) {
    const i = this.players.indexOf(this.player(pid));
    need(this.phase === 'lobby' || this.players.length > 1, 'De laatste speler kan niet weg.');
    const wasActive = this.phase !== 'lobby' && i === this.turn;
    this.players.splice(i, 1);
    this.challenges = this.challenges.filter((c) => c.player !== pid);
    this.passed.delete(pid);
    if (i < this.turn) this.turn--;
    this.turn %= this.players.length || 1;
    if (['lobby', 'finished', 'waiting'].includes(this.phase)) return;
    if (wasActive) {
      if (this.winner && this.winner !== pid) { this.phase = 'finished'; return; }
      this.winner = null;
      if (this.phase !== 'ready') this.prepare();
    } else if (this.winner === pid) {
      this.winner = null;
    } else if (this.phase === 'challenge' && !this.mayStillChallenge().length) {
      this.reveal();
    }
  }

  rematch() {
    need(this.phase === 'finished', 'Het spel is nog bezig.');
    this.resetRound();
    this.winner = null;
    this.outOfSongs = false;
    this.players.forEach((p) => { p.cards = []; p.tokens = START_TOKENS; });
    this.phase = 'lobby';
  }

  /** Zelfde spelers, andere nummers: terug naar de wachtruimte met eventueel andere instellingen. */
  changeList({ target, turnSeconds }) {
    need(['lobby', 'finished'].includes(this.phase), 'Dat kan pas na dit spel.');
    if (this.phase === 'finished') this.rematch();
    this.target = target;
    this.turnSeconds = turnSeconds;
  }

  /** Wat iedereen mag zien. Het nummer blijft geheim tot de onthulling. */
  view() {
    const revealed = this.phase === 'reveal' || (this.phase === 'finished' && this.result);
    return {
      phase: this.phase,
      target: this.target,
      turnSeconds: this.turnSeconds,
      active: this.phase === 'lobby' ? null : this.active?.id ?? null,
      players: this.players.map((p) => ({ ...p, passed: this.passed.has(p.id) })),
      selected: this.selected,
      challenges: this.challenges,
      result: this.result,
      awarded: this.awarded,
      winner: this.winner ?? null,
      outOfSongs: !!this.outOfSongs,
      song: revealed && this.song ? { ...publicCard(this.song), cover: this.song.cover, link: this.song.link } : null,
    };
  }
}
