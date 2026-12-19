// A pretend Spotify app for trying the add-on in a normal browser and for the tests.
// Playlists are made up, but the artists are real so genre lookups can be tried for real.
const A = {
  Metallica: '2ye2Wgw4gimLv2eAKyk1NB', 'Linkin Park': '6XyY86QOPPrYVGvF9ch6wz', Queen: '1dfeR4HaWDbWqFHLkxsg1d', 'Arctic Monkeys': '7Ln80lUS6He07XvHI8qqHH', 'Tame Impala': '5INjqkS1o8h1imAzPqGZBb',
  Drake: '3TVXtAsR1Inumwj472S9r4', 'Kendrick Lamar': '2YZyLoL8N0Wb9xBt1NhZWg', Eminem: '7dGJo4pcD2V6oG8kP0tJRR', 'Travis Scott': '0Y5tJX1MQlPlqiwlOH1tJY', 'Daft Punk': '4tZwfgrHOc3mvqYlEYSvVi', Skrillex: '5he5w2lnU9x7JFhnwcekXX',
  Avicii: '1vCWHaC5f2uS3yhpwWbIA6', 'Taylor Swift': '06HL4z0CvFAxyc27GXpf02', 'Billie Eilish': '6qqNVTkY8uBg9cP3Jd7DAH', 'Bad Bunny': '4q3ewBCX7sLwd24euuV69X', SZA: '7tYKF4w9nC0nq9CsPZTHyP', 'Frank Ocean': '2h93pZq0e7k5yf4dywlkpM', 'Hans Zimmer': '0YC192cP3KPCRWx8zr8MfZ',
};
const COUNT = [5, 4, 4, 5, 4, 7, 6, 5, 6, 5, 4, 4, 6, 4, 4, 4, 3, 3];

/** Simple made-up covers. */
const art = (i, n) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${i * 47 + n * 20} 55% ${34 + n * 7}%)"/><circle cx="${18 + n * 14}" cy="${44 - n * 8}" r="${15 + (i % 4) * 4}" fill="hsl(${i * 47 + 150} 65% 66%)"/></svg>`)}`;

export function fakeSpicetify() {
  const songs = Object.entries(A).flatMap(([name, id], i) => Array.from({ length: COUNT[i] }, (_, n) => ({ type: 'track', uri: `spotify:track:${id.slice(0, 18)}${String(n).padStart(4, '0')}`, name: `${name} song ${n + 1}`, artists: [{ name, uri: 'spotify:artist:' + id }], album: { name: 'Album', images: [{ url: art(i, n % 3), label: 'standard' }] }, duration: { milliseconds: 180000 + n * 9000 } })));
  // Spread out, the way a real playlist is.
  const mixed = songs.map((s, i) => [(i * 37) % songs.length, s]).sort((a, b) => a[0] - b[0]).map(([, s]) => s), byUri = new Map(songs.map((s) => [s.uri, s]));
  let made = 0, uid = 0, path = '/playlist/mainplaylist1';
  const list = (id, name, rows, mine = true, description = '') => ({ type: 'playlist', uri: 'spotify:playlist:' + id, name, description, isOwnedBySelf: mine, canAdd: mine, rows: rows.map((s) => ({ ...s, uid: 'u' + ++uid })) });
  const root = { type: 'folder', name: '<root>', items: [list('mainplaylist1', 'Everything I like', mixed), list('friendslist01', "A friend's mix", mixed.slice(0, 30), false)] };
  const flat = (items = root.items) => items.flatMap((i) => (i.type === 'folder' ? [i, ...flat(i.items)] : [i]));
  const find = (uri) => flat().find((p) => p.uri === uri) ?? (() => { throw new Error('No such playlist ' + uri); })();
  const own = (uri) => { const p = find(uri); if (!p.isOwnedBySelf) throw new Error('Not allowed'); return p; };
  const log = [], listeners = { song: [], path: [] }, player = { shuffle: false, context: null };
  const soon = () => new Promise((done) => setTimeout(done, 5));
  const PlaylistAPI = {
    async getContents(uri) { await soon(); return { items: find(uri).rows.map((r) => ({ ...r })), totalLength: find(uri).rows.length }; },
    async getMetadata(uri) { await soon(); const { rows, ...p } = find(uri); return { ...p, totalLength: rows.length }; },
    async add(uri, uris, where) { log.push(['add', uri, uris.length]); await soon(); if (!where) throw new Error('where?'); own(uri).rows.push(...uris.map((u) => ({ ...(byUri.get(u) ?? (() => { throw new Error('Unknown song ' + u); })()), uid: 'u' + ++uid }))); },
    async remove(uri, rows) { log.push(['remove', uri, rows.length]); await soon(); const gone = new Set(rows.map((r) => r.uid ?? (() => { throw new Error('uid missing'); })())); const p = own(uri); p.rows = p.rows.filter((r) => !gone.has(r.uid)); },
    async setAttributes(uri, a) { log.push(['set', uri, a]); await soon(); Object.assign(own(uri), { name: a.name ?? '', description: a.description ?? '' }); },
  };
  const RootlistAPI = {
    async getContents() { await soon(); const copy = (i) => (i.type === 'folder' ? { ...i, items: i.items.map(copy) } : { ...i, rows: undefined, totalLength: i.rows.length }); return copy(root); },
    async createPlaylist(name, where) { await soon(); const p = list('made' + String(++made).padStart(8, '0'), name, []); const f = where?.after?.uri && flat().find((x) => x.uri === where.after.uri); if (f) f.items.push(p); else root.items.unshift(p); return p.uri; },
    async createFolder(name) { await soon(); root.items.unshift({ type: 'folder', uri: 'spotify:folder:f' + ++made, name, items: [] }); },
    async remove(rows) { await soon(); const gone = new Set(rows.map((r) => r.uri)); const prune = (f) => { f.items = f.items.filter((i) => !gone.has(i.uri)); f.items.filter((i) => i.type === 'folder').forEach(prune); }; prune(root); },
  };
  const store = new Map(), blocked = [];
  const tell = (name) => { for (const f of listeners[name] ?? []) f(); };
  // Spotify's own player. Spicetify's Player below is a thin wrapper over it, which other add-ons can and do change.
  const origin = {
    get _state() { return { item: player.first && byUri.get(player.first), isPaused: !player.going, shuffle: player.shuffle, context: player.context ? { uri: player.context } : undefined }; },
    async play({ uri }, context, options) { await soon(); const p = find(uri); if (options.skipTo && !p.rows.some((r) => r.uri === options.skipTo.uri)) throw new Error('Song not in there'); player.context = uri; player.first = options.skipTo?.uri ?? p.rows[0]?.uri; player.going = true; data = { context: { uri }, item: byUri.get(player.first) }; tell('song'); },
    setShuffle: (v) => { player.shuffle = v; }, pause: () => { player.going = false; tell('state'); }, resume: () => { player.going = true; tell('state'); },
  };
  let data = null;
  const S = {
    Platform: { PlaylistAPI, RootlistAPI, PlaylistPermissionsAPI: { setBasePermission: async (uri, level) => { if (level !== 'BLOCKED') throw new Error('which?'); blocked.push(own(uri).uri); } }, History: { get location() { return { pathname: path }; }, listen: (f) => { listeners.path.push(f); return () => {}; }, push: (p) => { path = typeof p === 'string' ? p : p.pathname; listeners.path.forEach((f) => f({ pathname: path })); } } },
    Player: { origin, get data() { return data; }, addEventListener: (n, f) => (listeners[n === 'songchange' ? 'song' : 'state'] ??= []).push(f), getShuffle: () => player.shuffle, setShuffle: origin.setShuffle, isPlaying: () => !!player.going, playUri: (uri, c, o = {}) => origin.play({ uri }, c, o) },
    LocalStorage: { get: (k) => store.get(k) ?? null, set: (k, v) => store.set(k, v), remove: (k) => store.delete(k) },
    Topbar: { Button: class { constructor(label, icon, onClick) { Object.assign(this, { label, icon, onClick }); S.topbar = this; } } },
    ContextMenu: { Item: class { constructor(name, onClick, shouldAdd, icon) { Object.assign(this, { name, onClick, shouldAdd, icon }); } register() { (S.menu ??= []).push(this); } } },
    showNotification: (m, bad) => { (S.notes ??= []).push([m, !!bad]); },
  };
  return { S, player, log, find, flat, root, songs, blocked };
}
