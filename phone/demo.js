// A pretend Spotify with made-up songs. Used by "Try the demo" and by the tests.
// It is strict on purpose: anything the real one would refuse, this refuses too.

const ARTISTS = ['Paper Lanterns', 'Nova Kite', 'The Slow Trains', 'Mika Vale', 'Harbour Lights', 'DJ Pelican', 'Ines & the Echo', 'Coldwater'];
const FIRST = ['Midnight', 'Golden', 'Broken', 'Electric', 'Silent', 'Burning', 'Summer', 'Distant', 'Velvet', 'Crystal'];
const LAST = ['Highway', 'Signals', 'Hearts', 'Tide', 'Rooftops', 'Static', 'Garden', 'Runaway'];

/** Simple made-up covers. */
const cover = (i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${(i * 53) % 360} 50% ${32 + (i % 4) * 5}%)"/><circle cx="${16 + (i % 3) * 16}" cy="${44 - (i % 4) * 7}" r="${14 + (i % 5) * 3}" fill="hsl(${(i * 53 + 150) % 360} 60% 66%)"/></svg>`)}`;

export function fakeSpotify({ songs = 64, log = [] } = {}) {
  const tracks = Array.from({ length: songs }, (_, i) => ({
    uri: 'spotify:track:demo' + String(i).padStart(4, '0'), type: 'track', name: `${FIRST[i % 10]} ${LAST[(i * 3 + Math.floor(i / 10)) % 8]}`,
    artists: [{ name: ARTISTS[(i * 5 + Math.floor(i / 7)) % 8] }], album: { name: 'Demo album', images: [{ url: cover(i) }] }, duration_ms: 150000 + ((i * 7919) % 120) * 1000,
  }));
  const byUri = new Map(tracks.map((t) => [t.uri, t]));
  const me = { id: 'demo', display_name: 'Demo' };
  let made = 0;
  const playlist = (name, uris, extra = {}) => { const id = 'demolist' + ++made; return { id, uri: 'spotify:playlist:' + id, name, description: '', public: false, collaborative: false, owner: { id: 'demo' }, images: [], uris, ...extra }; };
  const lists = [
    playlist('Everything I like', tracks.map((t) => t.uri)),
    playlist('Road trip', tracks.slice(0, 12).map((t) => t.uri)),
    playlist("A friend's playlist", tracks.slice(5, 20).map((t) => t.uri), { owner: { id: 'friend' } }),
  ];
  const state = { lists, tracks, log, me, player: { shuffle_state: false, context: null }, devices: [{ id: 'phone', name: 'My phone', type: 'Smartphone', is_active: true, is_restricted: false }, { id: 'speaker', name: 'Kitchen speaker', type: 'Speaker', is_active: false, is_restricted: false }], failNext: null };
  const fail = (status, message, reason) => { throw Object.assign(new Error(message), { status, reason }); };
  const mine = (id) => { const p = lists.find((x) => x.id === id) ?? fail(404, 'Not found'); if (p.owner.id !== me.id) fail(403, 'Not your playlist'); return p; };
  const checkUris = (uris) => { if (!Array.isArray(uris) || uris.length > 100) fail(400, 'Too many ids requested'); for (const u of uris) if (!byUri.has(u)) fail(400, 'Invalid track uri: ' + u); };
  const view = ({ uris, ...p }) => ({ ...p, items: { total: uris.length } });

  async function api(method, path, body) {
    log.push({ method, path, body });
    await new Promise((done) => setTimeout(done, state.delay ?? 0));
    if (state.failNext?.(method, path)) { state.failNext = null; fail(0, "Can't reach Spotify. Check your internet connection."); }
    const url = new URL('https://x' + path), q = url.searchParams, [, a, b, c] = url.pathname.split('/');
    const page = (all) => { const offset = Number(q.get('offset')), limit = Number(q.get('limit')); return { items: all.slice(offset, offset + limit), next: offset + limit < all.length ? 'more' : null, total: all.length }; };
    if (a === 'me' && !b) return me;
    if (a === 'me' && b === 'playlists') {
      if (method === 'GET') { if (q.get('limit') > 50) fail(400, 'Invalid limit'); return page(lists.map(view)); }
      const p = playlist(body.name || fail(400, 'Missing name'), [], { description: body.description, public: body.public });
      lists.unshift(p);
      return view(p);
    }
    if (a === 'me' && b === 'library' && method === 'DELETE') { for (const uri of q.get('uris').split(',')) { const i = lists.findIndex((p) => p.uri === uri); if (i >= 0) lists.splice(i, 1); } return null; }
    if (a === 'me' && b === 'player') {
      if (method === 'GET' && !c) return state.player.context ? { ...state.player, context: { uri: state.player.context }, item: byUri.get(lists.find((x) => x.uri === state.player.context)?.uris[state.player.position]) } : null;
      if (c === 'devices') return { devices: state.devices };
      if (state.free) fail(403, 'Player command failed: Premium required', 'PREMIUM_REQUIRED');
      if (!state.devices.some((d) => d.id === q.get('device_id') || d.is_active)) fail(404, 'No active device found', 'NO_ACTIVE_DEVICE');
      if (c === 'pause') { state.player.is_playing = false; return null; }
      if (c === 'play' && !body) { state.player.is_playing = true; return null; }
      if (c === 'play') { const p = lists.find((x) => x.uri === body.context_uri) ?? fail(404, 'No such context'); if (body.offset.position >= p.uris.length) fail(400, 'Bad offset'); Object.assign(state.player, { context: p.uri, device: q.get('device_id'), position: body.offset.position, is_playing: true }); return null; }
      if (c === 'shuffle') { state.player.shuffle_state = q.get('state') === 'true'; return null; }
    }
    if (a === 'playlists' && c === 'items') {
      const p = mine(b);
      if (method === 'GET') { if (q.get('limit') > 100) fail(400, 'Invalid limit'); return page(p.uris.map((u) => ({ is_local: false, item: byUri.get(u) }))); }
      if (method === 'DELETE') { const gone = new Set(body.items.map((i) => i.uri)); checkUris([...gone]); p.uris = p.uris.filter((u) => !gone.has(u)); return { snapshot_id: 'x' }; }
      checkUris(body.uris);
      p.uris = method === 'PUT' ? [...body.uris] : [...p.uris, ...body.uris];
      return { snapshot_id: 'x' };
    }
    if (a === 'playlists' && method === 'PUT') { Object.assign(mine(b), body); return null; }
    return fail(404, 'Service not found: ' + method + ' ' + path);
  }
  return { api, state };
}
