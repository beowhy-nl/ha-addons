// Vervangt Deezer en MusicBrainz door vaste antwoorden, voor de schermtest zonder internet.
const songs = Array.from({ length: 40 }, (_, i) => ({ id: 100 + i, artist: `Band ${i}`, title: `Liedje ${i}`, year: 1960 + ((i * 17) % 63) }));
const wav = (() => {
  const n = 8000 * 5; const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return `data:audio/wav;base64,${b.toString('base64')}`;
})();
const track = (s) => ({ id: s.id, title: s.title, artist: { name: s.artist }, preview: `${wav}#${s.id}`, release_date: `${s.year}-01-01`, isrc: `NLA00${String(s.year % 100).padStart(2, '0')}00001`, album: {}, link: `https://www.deezer.com/track/${s.id}` });
globalThis.fetch = async (url) => {
  const u = new URL(url); let data;
  if (u.hostname === 'musicbrainz.org') {
    const s = songs.find((x) => u.searchParams.get('query').includes(`"${x.title}"`));
    data = { recordings: [{ title: s.title, score: 100, 'first-release-date': String(s.year), releases: [1, 2] }] };
  } else if (u.pathname.startsWith('/playlist/')) data = { title: 'Testlijst', nb_tracks: songs.length, tracks: { data: songs.map(track) } };
  else if (u.pathname.startsWith('/track/')) data = track(songs.find((s) => s.id === Number(u.pathname.split('/')[2])));
  else if (u.pathname === '/search') data = { data: songs.filter((s) => u.searchParams.get('q') === `${s.artist} ${s.title}`).map(track) };
  return new Response(JSON.stringify(data));
};
