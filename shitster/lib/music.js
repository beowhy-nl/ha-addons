// Nummers inlezen, een Deezer-fragment zoeken en het oorspronkelijke jaar bepalen.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export class ListError extends Error {}

const MAX_SONGS = 150;
const UA = { 'User-Agent': 'Shitster/0.6 (prive muziekspel)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Eén verzoek tegelijk met een vaste pauze, gedeeld door alle spellen. */
function throttle(gap) {
  let tail = Promise.resolve();
  return (job) => {
    const run = tail.then(job);
    tail = run.catch(() => {}).then(() => sleep(gap));
    return run;
  };
}
const deezerQueue = throttle(110); // Deezer: 50 verzoeken per 5 seconden
const mbQueue = throttle(1050); // MusicBrainz: ongeveer 1 per seconde

async function getJson(url, queue, tries) {
  for (let i = 1; ; i++) {
    try {
      return await queue(async () => {
        const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        if (data.error?.code === 4) throw new Error('Deezer: limiet bereikt');
        return data;
      });
    } catch (e) {
      if (i >= tries) throw new Error(`${new URL(url).hostname}: ${e.message}`);
      await sleep(1000);
    }
  }
}
const deezer = (path) => getJson(`https://api.deezer.com${path}`, deezerQueue, 4);

// ---------- tekst vergelijken ----------

const NOISE = /\b(remaster(ed)?|single|album|radio|original|edit|version|versie|mix|mono|stereo|bonus|track|feat\.?|ft\.?|\d{4})\b/i;
/** Titel zonder toevoegingen als "(Remastered 2012)" of "- Radio Edit". */
export function cleanTitle(t) {
  return t.replace(/\s*[([][^)\]]*[)\]]/g, (m) => (NOISE.test(m) ? '' : m))
    .replace(/\s+-\s+.*$/, (m) => (NOISE.test(m) ? '' : m)).trim() || t;
}
const key = (s) => s.toLowerCase().replace(/ø/g, 'o').replace(/&/g, ' ').normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const titleKey = (t) => key(t.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '')) || key(t);
const artistKey = (a) => key(a.replace(/^(the|de|het)\s+/i, ''));

function near(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 3) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= Math.floor(Math.max(a.length, b.length) / 6);
}
const sameTitle = (a, b) => near(titleKey(a), titleKey(b));
const sameArtist = (a, b) => {
  const [x, y] = [artistKey(a), artistKey(b)];
  return near(x, y) || (Math.min(x.length, y.length) > 3 && (x.includes(y) || y.includes(x)));
};
const OTHER_VERSION = /\b(live|karaoke|remix|cover|instrumental|acoustic|akoestisch|demo|tribute|re-?recorded|sped up|slowed|medley|paradiso|carr[eé]|ahoy|unplugged)\b|\b(20\d\d) (radio )?mix\b/i;

// ---------- lijst inlezen ----------

/** "Artiest - Titel (1982)", "1982; Artiest; Titel", met of zonder nummering. */
export function parseLine(line) {
  let s = line.replace(/^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+)/, '').trim();
  let year = null;
  const y = s.match(/[\s,;|(\[–-]+((?:19|20)\d\d)[)\]]?\s*$/) ?? s.match(/^((?:19|20)\d\d)\s*[;,|\t:–-]\s*/);
  if (y) {
    year = Number(y[1]);
    s = s.replace(y[0], '').trim();
  }
  const parts = s.split(/\s+[-–—]\s+|\s*[;|\t]\s*/).map((p) => p.trim().replace(/^["“'](.*)["”']$/, '$1')).filter(Boolean);
  if (parts.length < 2) return null;
  return { artist: parts[0], title: parts.slice(1).join(' - '), year };
}

function sample(list, n) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** Volgt een korte deel-link, maar alleen binnen Deezer. */
async function expandLink(url) {
  for (let i = 0; i < 5; i++) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/(^|\.)deezer\.(com|page\.link)$/.test(u.hostname)) return null;
    const id = u.pathname.match(/\/playlist\/(\d+)/)?.[1];
    if (id) return id;
    const r = await fetch(u, { redirect: 'manual', headers: UA, signal: AbortSignal.timeout(10_000) });
    const next = r.headers.get('location');
    if (!next) return null;
    url = new URL(next, u).href;
  }
  return null;
}

export async function readList(text) {
  text = text.trim();
  if (!text) throw new ListError('Plak een playlist-link of een lijst met nummers.');
  const link = text.match(/^(https?:\/\/)?\S+$/) && text.match(/^(?:https?:\/\/)?([\w.-]+\.\w+\/\S*)$/);
  if (link) {
    if (/spotify/i.test(link[1])) throw new ListError('Spotify-links kunnen niet, want Spotify staat geen spellen toe. Gebruik een Deezer-playlist of plak de nummers als tekst.');
    let id;
    try { id = await expandLink(`https://${link[1]}`); } catch { id = null; }
    if (!id) throw new ListError('Deze link herken ik niet. Gebruik de link van een openbare Deezer-playlist.');
    return readPlaylist(id);
  }
  const songs = [];
  const seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    const s = parseLine(line);
    const k = s && `${artistKey(s.artist)}|${titleKey(s.title)}`;
    if (!s || seen.has(k)) continue;
    seen.add(k);
    songs.push(s);
  }
  if (songs.length < 5) throw new ListError('Ik herken te weinig nummers. Zet op elke regel: Artiest - Titel (jaar).');
  return { name: 'Eigen lijst', songs: sample(songs, MAX_SONGS) };
}

async function readPlaylist(id) {
  const info = await deezer(`/playlist/${id}`);
  if (info.error || !info.tracks) throw new ListError('Deze playlist is niet gevonden. Staat hij op openbaar?');
  let tracks = info.tracks.data;
  for (let from = tracks.length; from < Math.min(info.nb_tracks, 2000); from += 100) {
    const more = await deezer(`/playlist/${id}/tracks?limit=100&index=${from}`);
    if (!more.data?.length) break;
    tracks = tracks.concat(more.data);
  }
  const seen = new Set();
  const songs = tracks.filter((t) => t.id && t.artist?.name && t.title).map((t) => ({ artist: t.artist.name, title: t.title, year: null, track: t }))
    .filter((s) => {
      const k = `${artistKey(s.artist)}|${titleKey(s.title)}`;
      return !seen.has(k) && seen.add(k);
    });
  if (songs.length < 5) throw new ListError('In deze playlist staan te weinig nummers.');
  return { id: String(id), count: info.nb_tracks, name: info.title, songs: sample(songs, MAX_SONGS) };
}

// ---------- fragment ----------

async function findTrack({ artist, title, track }) {
  if (track?.preview && !OTHER_VERSION.test(track.title)) return track;
  const q = encodeURIComponent(`${artist} ${title.replace(/\s*[([].*?[)\]]/g, '')}`);
  const hits = ((await deezer(`/search?limit=25&q=${q}`)).data ?? [])
    .filter((t) => t.preview && sameTitle(t.title, title) && sameArtist(t.artist.name, artist)
      && !OTHER_VERSION.test(`${t.title} ${t.album?.title ?? ''}`));
  return hits[0] ?? null;
}

/** Fragment-links van Deezer verlopen, dus pas ophalen vlak voor het afspelen. */
export async function freshPreview(id) {
  return (await deezer(`/track/${id}`)).preview || null;
}

// ---------- jaar ----------

const yearOf = (d) => Number(/^\d{4}/.exec(d ?? '')?.[0]) || null;
function isrcYear(isrc) {
  const yy = Number(isrc?.slice(5, 7));
  if (!isrc || !Number.isInteger(yy)) return null;
  return yy > new Date().getFullYear() % 100 ? 1900 + yy : 2000 + yy;
}

// MusicBrainz is soms druk; eerder gevonden jaren blijven daarom bewaard.
export const DATA = process.env.DATA_DIR || fileURLToPath(new URL('../data', import.meta.url));
const CACHE = path.join(DATA, 'jaren.json');
const cache = new Map(await readFile(CACHE, 'utf8').then((t) => Object.entries(JSON.parse(t))).catch(() => []));
let saving = null;
function saveCache() {
  saving ??= setTimeout(async () => {
    saving = null;
    try {
      await mkdir(DATA, { recursive: true });
      await writeFile(CACHE, JSON.stringify(Object.fromEntries(cache)));
    } catch (e) { console.error(`Jaartallen bewaren mislukt: ${e.message}`); }
  }, 2000).unref();
}

/** Uitgavejaren in MusicBrainz: jaar -> aantal uitgaven. */
export async function yearsInMusicBrainz(artist, title) {
  const id = `${artistKey(artist)}|${titleKey(title)}`;
  if (cache.has(id)) return new Map(cache.get(id));
  const years = await searchYears(artist, title);
  if (years.size) {
    cache.set(id, [...years]);
    saveCache();
  }
  return years;
}

async function searchYears(artist, title) {
  const esc = (s) => s.replace(/["\\]/g, ' ');
  const bare = title.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '') || title;
  const q = encodeURIComponent(`recording:"${esc(bare)}" AND artist:"${esc(artist)}"`);
  const data = await getJson(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=100&query=${q}`, mbQueue, 7);
  const years = new Map();
  for (const r of data.recordings ?? []) {
    const y = yearOf(r['first-release-date']);
    if (!y || r.score < 70 || !sameTitle(r.title, title)) continue;
    years.set(y, (years.get(y) ?? 0) + (r.releases?.length ?? 1));
  }
  return years;
}

/**
 * Bepaalt het oorspronkelijke jaar; `year` is null bij twijfel.
 * - Met opgegeven jaar: een andere bron moet dat jaar bevestigen.
 * - Zonder: het vroegste jaar in MusicBrainz telt als Deezer (registratiecode of
 *   uitgavedatum) het bevestigt, of als er ook de meeste uitgaven bij horen.
 *   Zo vallen losse foute datums in MusicBrainz af.
 */
export function decideYear({ given, years, isrc, released }) {
  const sorted = [...years.keys()].sort((x, y) => x - y);
  const first = sorted[0] ?? null;
  const options = [...new Set([given, ...sorted.slice(0, 3), isrc, released].filter(Boolean))];
  const inDeezer = (y) => y === isrc || y === released;
  let sure;
  if (given) sure = given === first || (inDeezer(given) && (years.has(given) || (first !== null && given < first)));
  else sure = first !== null && (inDeezer(first) || (years.get(first) >= 3 && years.get(first) === Math.max(...years.values())));
  return { year: sure ? given ?? first : null, options };
}

/**
 * Geeft een speelbaar nummer, of null zonder fragment. Zonder zeker jaar is `year` null;
 * `retry` betekent dat MusicBrainz niet antwoordde en later proberen zin heeft.
 */
export async function resolve(wanted) {
  const found = await findTrack(wanted);
  if (!found) return null;
  const full = await deezer(`/track/${found.id}`);
  if (!full.preview) return null;
  const artist = full.artist.name;
  const title = cleanTitle(full.title);
  let years = new Map();
  let retry = false;
  try { years = await yearsInMusicBrainz(wanted.artist, wanted.title); } catch { retry = true; }
  const { year, options } = decideYear({ given: wanted.year, years, isrc: isrcYear(full.isrc), released: yearOf(full.release_date) });
  return { id: full.id, artist, title, year, options, retry, cover: full.album?.cover_big ?? full.album?.cover_medium ?? null, link: full.link ?? null };
}
