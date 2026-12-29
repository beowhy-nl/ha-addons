// Leesbaar logboek van gespeelde spellen, te zien in het tabblad Logboek van Home Assistant.

/** Namen typen mensen zelf; zonder regeleindes en stuurtekens kan een naam geen extra logregels maken. */
export const clean = (s) => String(s).replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim();

export const startLine = (room, players) => `Spel ${room.code} gestart met ${players.map((p) => clean(p.name)).join(', ')} (${clean(room.listName)})`;

/** Zonder winnaar zijn de nummers op bij een gelijke stand. */
export function endLine(room, players, winnerId) {
  const w = players.find((p) => p.id === winnerId);
  return w ? `Spel ${room.code} gewonnen door ${clean(w.name)} (${w.cards.length} kaarten)` : `Spel ${room.code} geëindigd in gelijkspel`;
}

const time = new Intl.DateTimeFormat('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const log = (line) => console.log(`${time.format(new Date()).replace(',', '')}  ${line}`);
