// The part that knows how sections work. Every section is a real playlist in the person's own Spotify.
// A tag in its description says which playlist it belongs to, its position and whether it shuffles,
// so every device sees the same sections without Vibify needing a database.

const TAG = /(?:vibify|dividers)-([A-Za-z0-9]+)-(?:(mix)|(\d+)-([so]))/;

export const readTag = (text) => {
  const m = TAG.exec(text ?? '');
  return m && { main: m[1], mix: !!m[2], order: Number(m[3] ?? 0), shuffle: m[4] === 's' };
};

const describe = (main, s) => `Part of ${main.name}. Made with Vibify (vibify-${main.id}-${s.order}-${s.shuffle ? 's' : 'o'})`;
const fullName = (main, name) => `${name} \u00B7 ${main.name}`;
// Everything after the last dot is the main playlist's name, even if that has been renamed since.
const shortName = (name) => { const dot = name.lastIndexOf(' \u00B7 '); return dot > 0 ? name.slice(0, dot) : name; };
/** Spotify lists pictures from big to small. The one before the smallest looks sharp without being heavy. */
const medium = (list) => (list?.at(-2) ?? list?.at(-1))?.url;
const chunks = (list, n = 100) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

export class Library {
  constructor(api) { this.api = api; }

  async pages(path, size) {
    const all = [];
    for (let offset = 0; ; offset += size) {
      const page = await this.api('GET', `${path}?limit=${size}&offset=${offset}`);
      all.push(...page.items);
      if (!page.next || page.items.length === 0) return all;
    }
  }

  async playlists() {
    this.me ??= await this.api('GET', '/me');
    const all = (await this.pages('/me/playlists', 50)).filter(Boolean);
    const list = all.map((p) => ({
      id: p.id, name: p.name || 'Untitled', uri: p.uri, image: medium(p.images), count: (p.items ?? p.tracks)?.total ?? 0,
      mine: p.owner?.id === this.me.id, open: p.owner?.id === this.me.id || p.collaborative, tag: p.owner?.id === this.me.id ? readTag(p.description) : null,
    }));
    this.all = list;
    return list.filter((p) => !p.tag);
  }

  async songs(id) {
    const seen = new Set(), songs = [];
    for (const row of await this.pages(`/playlists/${id}/items`, 100)) {
      const t = row?.item ?? row?.track;
      if (!t?.uri || seen.has(t.uri)) continue;
      seen.add(t.uri);
      songs.push({
        uri: t.uri, name: t.name, artists: t.artists ?? [], by: t.artists?.map((a) => a.name).join(', ') || t.show?.name || '', album: t.album?.name ?? '',
        image: medium(t.album?.images ?? t.images), ms: t.duration_ms ?? 0, local: !!row.is_local || t.uri.startsWith('spotify:local:'),
      });
    }
    return songs;
  }
}

/** One playlist and its sections. Changes show at once and are sent to Spotify in order, one after another. */
export class Divided {
  constructor(library, main) {
    Object.assign(this, { library, api: library.api, id: main.id, name: main.name, uri: main.uri, sections: [], songs: new Map(), order: [], queue: Promise.resolve(), waiting: 0 });
    this.onstatus = () => {};
  }

  async load() {
    if (!this.library.all) await this.library.playlists();
    const tagged = this.library.all.filter((p) => p.tag?.main === this.id);
    this.mix = tagged.find((p) => p.tag.mix) ?? null;
    const main = await this.library.songs(this.id);
    this.order = main.map((s) => s.uri);
    for (const s of main) this.songs.set(s.uri, s);
    this.sections = tagged.filter((p) => !p.tag.mix).sort((a, b) => a.tag.order - b.tag.order).map((p) => ({ id: p.id, uri: p.uri, name: shortName(p.name), order: p.tag.order, shuffle: p.tag.shuffle, uris: [] }));
    for (const section of this.sections) {
      const songs = await this.library.songs(section.id);
      for (const s of songs) if (!this.songs.has(s.uri)) this.songs.set(s.uri, s);
      section.uris = songs.map((s) => s.uri);
    }
  }

  /** Songs in the playlist that aren't in any section. */
  get loose() {
    const used = new Set(this.sections.flatMap((s) => s.uris));
    return this.order.filter((u) => !used.has(u));
  }

  /** Songs still in a section after being taken out of the playlist itself. */
  get strays() {
    const main = new Set(this.order);
    return this.sections.flatMap((s) => s.uris.filter((u) => !main.has(u)));
  }

  find(id) { return this.sections.find((s) => s.id === id); }

  /** Sends a change to Spotify after the ones before it. */
  send(work) {
    this.waiting++;
    this.onstatus('saving');
    const run = this.queue.then(work);
    this.queue = run.catch(() => {});
    return run.then(
      (value) => { if (--this.waiting === 0) this.onstatus('saved'); return value; },
      (error) => { this.waiting--; this.onstatus('failed', error); throw error; });
  }

  // ---- sections ----

  async add(name, uris = []) {
    const order = Math.max(0, ...this.sections.map((s) => s.order)) + 1;
    const section = { name, order, shuffle: true, uris: [] };
    const made = await this.send(() => this.api('POST', '/me/playlists', { name: fullName(this, name), public: false, description: describe(this, section), ...(this.folder && { folder: this.folder }) }));
    Object.assign(section, { id: made.id, uri: made.uri });
    this.sections.push(section);
    this.library.all?.push({ id: made.id, uri: made.uri, name: fullName(this, name), tag: { main: this.id, mix: false, order, shuffle: true } });
    if (uris.length) await this.put(uris, section.id);
    return section;
  }

  rename(section, name) {
    section.name = name;
    this.remember(section);
    return this.send(() => this.api('PUT', `/playlists/${section.id}`, { name: fullName(this, name) }));
  }

  setShuffle(section, on) {
    section.shuffle = on;
    return this.saveTag(section);
  }

  shift(section, by) {
    const at = this.sections.indexOf(section), other = this.sections[at + by];
    if (!other) return Promise.resolve();
    this.sections.splice(at, 1);
    this.sections.splice(at + by, 0, section);
    const changed = this.sections.filter((s, i) => s.order !== i + 1 && (s.order = i + 1));
    return Promise.all(changed.map((s) => this.saveTag(s)));
  }

  saveTag(section) {
    this.remember(section);
    const description = describe(this, section);
    return this.send(() => this.api('PUT', `/playlists/${section.id}`, { description }));
  }

  /** Keeps the list of playlists in step, so going back and forth doesn't show old names. */
  remember(section) {
    const p = this.library.all?.find((x) => x.id === section.id);
    if (p) Object.assign(p, { name: fullName(this, section.name), tag: { main: this.id, mix: false, order: section.order, shuffle: section.shuffle } });
  }

  /** Takes the section's playlist out of the person's library. The songs stay in the main playlist. */
  remove(section) {
    this.sections = this.sections.filter((s) => s !== section);
    if (this.library.all) this.library.all = this.library.all.filter((p) => p.id !== section.id);
    return this.send(() => this.api('DELETE', `/me/library?uris=${encodeURIComponent(section.uri)}`));
  }

  // ---- songs ----

  /** Puts songs in a section, or in none when `to` is null. `from` maps section IDs to the songs leaving them. */
  put(uris, to, from = new Map()) {
    const target = to && this.find(to), work = [];
    if (target) {
      const fresh = uris.filter((u) => !target.uris.includes(u) && !this.songs.get(u)?.local);
      target.uris.push(...fresh);
      for (const part of chunks(fresh)) work.push(() => this.api('POST', `/playlists/${target.id}/items`, { uris: part }));
    }
    for (const [id, leaving] of from) {
      const source = this.find(id);
      if (!source || id === to) continue;
      const gone = new Set(leaving);
      source.uris = source.uris.filter((u) => !gone.has(u));
      for (const part of chunks(leaving)) work.push(() => this.api('DELETE', `/playlists/${source.id}/items`, { items: part.map((uri) => ({ uri })) }));
    }
    // Adding comes first. If the connection drops halfway, a song is in two sections instead of none.
    return this.send(async () => { for (const step of work) await step(); });
  }

  clearStrays() {
    const main = new Set(this.order);
    return this.put([], null, new Map(this.sections.map((s) => [s.id, s.uris.filter((u) => !main.has(u))]).filter(([, gone]) => gone.length)));
  }

  // ---- playing ----

  /**
   * Works out what to play for a set of sections (null stands for songs without one).
   * 'mix' shuffles them all together. 'order' goes section by section, shuffling inside those that have it on. 'plain' shuffles nothing.
   */
  async prepare(ids, how) {
    const loose = this.loose;
    if (ids.length === 1 && ids[0]) { const s = this.find(ids[0]); return { uri: s.uri, id: s.id, shuffle: s.shuffle, count: s.uris.length }; }
    const everything = this.sections.every((s) => ids.includes(s.id)) && (ids.includes(null) || loose.length === 0);
    if (how !== 'order' && everything) return { uri: this.uri, id: this.id, shuffle: how === 'mix', count: this.order.length };

    const parts = [...this.sections.filter((s) => ids.includes(s.id)).map((s) => (how === 'order' && s.shuffle ? shuffled(s.uris) : s.uris)), ...(ids.includes(null) ? [loose] : [])];
    const uris = [...new Set(parts.flat())].filter((u) => !this.songs.get(u)?.local);
    const name = `Mix \u00B7 ${this.name}`;
    await this.send(async () => {
      if (!this.mix) {
        const made = await this.api('POST', '/me/playlists', { name, public: false, ...(this.folder && { folder: this.folder }), description: `The last mix from ${this.name}. Vibify rewrites it each time (vibify-${this.id}-mix)` });
        this.mix = { id: made.id, uri: made.uri, name, tag: { main: this.id, mix: true } };
        this.library.all?.push(this.mix);
      }
      const [first = [], ...rest] = chunks(uris);
      await this.api('PUT', `/playlists/${this.mix.id}/items`, { uris: first });
      for (const part of rest) await this.api('POST', `/playlists/${this.mix.id}/items`, { uris: part });
    });
    return { uri: this.mix.uri, id: this.mix.id, shuffle: how === 'mix', count: uris.length };
  }
}

export function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Starts a playlist on one of the person's devices, then makes sure shuffle ended up as asked. */
export async function play(api, what, device, pause = 500) {
  const on = device ? `device_id=${encodeURIComponent(device)}` : '';
  // Without a random start, Spotify begins a shuffled playlist with its first song every time.
  const position = what.shuffle && what.count > 1 ? Math.floor(Math.random() * what.count) : 0;
  await api('PUT', `/me/player/play?${on}`, { context_uri: what.uri, offset: { position } });
  for (let tries = 0; tries < 3; tries++) {
    await new Promise((done) => setTimeout(done, pause));
    await api('PUT', `/me/player/shuffle?state=${what.shuffle}&${on}`);
    await new Promise((done) => setTimeout(done, pause));
    const now = await api('GET', '/me/player');
    if (!now || now.shuffle_state === what.shuffle) return;
  }
}
