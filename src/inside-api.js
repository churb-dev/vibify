// Lets the section code in sections.js run inside the Spotify app. It asks for things the way the web version does,
// and this answers using Spotify's own inner workings, so no developer account or extra sign-in is needed.

const uriOf = (id) => 'spotify:playlist:' + id;
const idOf = (uri) => uri.split(':').pop();

/** @param platform Spicetify.Platform */
export function insideApi(platform, { settle = 400 } = {}) {
  const { PlaylistAPI, RootlistAPI } = platform;
  // Spotify gives every picture in a few sizes, and by its own kind of address.
  const pictures = (list) => { const p = list?.find((i) => i.label === 'standard') ?? list?.at(-1); return p?.url ? [{ url: p.url.replace(/^spotify:image:/, 'https://i.scdn.co/image/') }] : []; };
  const reading = new Map(); // one read per playlist, shared by the pages of a big one
  let folder = null;
  const pause = () => new Promise((done) => setTimeout(done, settle));

  const contents = (id, fresh) => {
    if (fresh || !reading.has(id)) reading.set(id, PlaylistAPI.getContents(uriOf(id), { limit: 9999999 }).then((r) => r.items));
    return reading.get(id);
  };
  const view = (item) => ({
    is_local: !!item.isLocal || item.uri.startsWith('spotify:local:'),
    item: {
      uri: item.uri, name: item.name, artists: (item.artists ?? []).map((a) => ({ name: a.name, uri: a.uri })), show: item.show && { name: item.show.name },
      album: { name: item.album?.name, images: pictures(item.album?.images) }, duration_ms: item.duration?.milliseconds ?? 0,
    },
  });

  async function remove(id, uris) {
    const gone = new Set(uris), rows = (await contents(id, true)).filter((i) => gone.has(i.uri)).map(({ uri, uid }) => ({ uri, uid }));
    if (rows.length) await PlaylistAPI.remove(uriOf(id), rows);
  }

  async function create({ name, description, folder: wanted }) {
    let where = { before: 'start' };
    if (wanted) {
      // A folder keeps the library tidy. If Spotify won't make one, the playlist goes at the top instead.
      try { folder = await folderNamed(wanted); if (folder) where = { after: { uri: folder } }; } catch { folder = null; }
    }
    const made = await RootlistAPI.createPlaylist(name, where), uri = typeof made === 'string' ? made : made.uri;
    await PlaylistAPI.setAttributes(uri, { name, description });
    // Keeps sections off the person's profile, the same way Spotify's own "Make private" does. If it can't, the section still works.
    try { await platform.PlaylistPermissionsAPI?.setBasePermission(uri, 'BLOCKED'); } catch (e) { console.warn('[Vibify] left public', e); }
    return { id: idOf(uri), uri, name, description };
  }

  async function folderNamed(name) {
    const find = async () => (await RootlistAPI.getContents()).items.find((i) => i.type === 'folder' && i.name === name)?.uri;
    const there = await find();
    if (there || !RootlistAPI.createFolder) return there;
    await RootlistAPI.createFolder(name, { before: 'start' });
    await pause();
    return find();
  }

  async function forget(uri) {
    await RootlistAPI.remove([{ uri }]);
    // An empty sections folder is only clutter. Not being able to remove it is no problem.
    try {
      const empty = (await RootlistAPI.getContents()).items.filter((i) => i.type === 'folder' && i.name.endsWith(' (sections)') && i.items?.length === 0);
      if (empty.length) await RootlistAPI.remove(empty.map((i) => ({ uri: i.uri })));
    } catch { /* it stays, empty */ }
  }

  async function playlists() {
    const flat = (items) => items.flatMap((i) => (i.type === 'folder' ? flat(i.items ?? []) : i.type === 'playlist' ? [i] : []));
    const all = flat((await RootlistAPI.getContents()).items);
    return all.map((p) => ({ id: idOf(p.uri), uri: p.uri, name: p.name, description: p.description ?? '', images: p.images ?? [], items: { total: p.totalLength ?? 0 }, owner: { id: p.isOwnedBySelf ? 'me' : 'other' }, collaborative: !!p.canAdd }));
  }

  return async function api(method, path, body) {
    const url = new URL(path, 'https://inside'), [, a, b, c] = url.pathname.split('/'), what = `${method} ${a}/${b === 'playlists' || b === 'library' ? b : ''}${c ? '/' + c : ''}`;
    const page = (list) => { const at = Number(url.searchParams.get('offset')), n = Number(url.searchParams.get('limit')); return { items: list.slice(at, at + n), next: at + n < list.length ? 'more' : null }; };
    if (method === 'GET' && a === 'me' && !b) return { id: 'me' };
    if (what === 'GET me/playlists') return page(await playlists());
    if (what === 'POST me/playlists') return create(body);
    if (what === 'DELETE me/library') return forget(url.searchParams.get('uris'));
    if (what === 'GET playlists//items') return page((await contents(b, url.searchParams.get('offset') === '0')).map(view));
    if (what === 'POST playlists//items') return PlaylistAPI.add(uriOf(b), body.uris, { after: 'end' });
    if (what === 'DELETE playlists//items') return remove(b, body.items.map((i) => i.uri));
    if (what === 'PUT playlists//items') {
      const rows = (await contents(b, true)).map(({ uri, uid }) => ({ uri, uid }));
      if (rows.length) await PlaylistAPI.remove(uriOf(b), rows);
      return body.uris.length ? PlaylistAPI.add(uriOf(b), body.uris, { after: 'end' }) : null;
    }
    if (method === 'PUT' && a === 'playlists') {
      // Spotify may treat a missing name or description as "clear it", so both are always sent.
      const now = await PlaylistAPI.getMetadata(uriOf(b));
      return PlaylistAPI.setAttributes(uriOf(b), { name: now.name, description: now.description ?? '', ...body });
    }
    throw new Error('Not available inside Spotify: ' + method + ' ' + path);
  };
}

/** Plays a playlist and makes sure shuffle ends up as asked. */
export async function playInside(spicetify, what, uris) {
  const { Player } = spicetify;
  Player.setShuffle(what.shuffle);
  // Without a random start, a shuffled playlist would begin with its first song every time.
  const first = what.shuffle && uris.length > 1 ? uris[Math.floor(Math.random() * uris.length)] : null;
  await Player.playUri(what.uri, {}, first ? { skipTo: { uri: first } } : {});
  for (let tries = 0; tries < 4; tries++) {
    await new Promise((done) => setTimeout(done, 350));
    if (Player.getShuffle() === what.shuffle) return;
    Player.setShuffle(what.shuffle);
  }
}
