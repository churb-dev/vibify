// Vibify on a phone. The same sections as the add-on on a PC, because every section is a playlist in the person's own Spotify.
// This page never makes sound itself. It tells the Spotify app what to play.
import * as spotify from './spotify.js';
import { Library, Divided, play } from '../src/sections.js';

const demo = new URLSearchParams(location.search).has('demo'), $ = (id) => document.getElementById(id), page = $('page'), bar = $('bar');
const store = { get: (k) => { try { return localStorage.getItem('vibify.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('vibify.' + k, v); } catch { /* lasts until the page closes */ } } };
let api = spotify.api, library = null, d = null, turn = 0;

// ---------------------------------------------------------------- small helpers

/** Builds an element. Text always goes in as text, so a song title can never turn into code. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(Infinity).filter((x) => x != null && x !== false && x !== ''));
  return e;
}
const PATHS = {
  shuffle: 'M16 3.5 21 8l-5 4.5V9.2h-2.1l-2 2.7-1.5-2 2.4-3.2H16zM3 6.8h4.3l8.8 8h-.1v-3.3l5 4.500-5 4.500v-3.300h-3.600L6.400 9.200H3zm5.200 5.400 1.500 2-2.200 3H3v-2.500h3.200z', play: 'M7 4.5v15l12.5-7.5z', pause: 'M6 4.5h4v15H6zm8 0h4v15h-4z', back: 'M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z',
  close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19l1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z', plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z', tick: 'm9.5 18.6-6-6L5 11.2l4.5 4.5L19 6.2l1.5 1.4z', more: 'M12 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4m0 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4m0 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4',
  note: 'M8 3h12v13.5a3 3 0 1 1-2-2.83V7h-8v11.5a3 3 0 1 1-2-2.83z', edit: 'M4 16.5V20h3.5L18 9.5 14.5 6zM19.4 8.1l1.3-1.3a1 1 0 0 0 0-1.4l-2.1-2.1a1 1 0 0 0-1.4 0l-1.3 1.3z', bin: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z', open: 'M5 5h6v2H7v10h10v-4h2v6H5zm8-1h7v7h-2V7.4l-6.3 6.3-1.4-1.4L16.6 6H13z',
  up: 'm12 8.2-7 7 1.4 1.4 5.6-5.6 5.6 5.6 1.4-1.4z', down: 'M5.4 8.6 4 10l8 8 8-8-1.4-1.4L12 15.2z', phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m0 3v12h8V5zm3 13.500h2V20h-2z', out: 'M5 4h8v2H7v12h6v2H5zm11 4 4.500 4-4.500 4v-3H10v-2h6z',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', PATHS[name]); svg.append(path);
  return svg;
}
const button = (cls, label, click, ...kids) => h('button', { type: 'button', class: cls, 'aria-label': label, onclick: click }, ...kids);
const pill = (cls, text, click, more = {}) => h('button', { type: 'button', class: `pill ${cls}`, onclick: click, ...more }, text);
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const long = (uris) => { const m = Math.round(uris.reduce((n, u) => n + (d.songs.get(u)?.ms ?? 0), 0) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60} min`; };
const art = (src, cls = '') => { const pic = src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: () => pic.replaceWith(icon('note')) }) : icon('note'); return h('span', { class: `cover ${cls}` }, pic); };
const coverOf = (uris) => uris.map((u) => d.songs.get(u)?.image).find(Boolean);

let toastTimer = 0;
function say(text, undo) {
  clearTimeout(toastTimer); $('toast')?.remove();
  document.body.append(h('div', { id: 'toast', role: 'status' }, h('span', { class: 'grow' }, text), undo && h('button', { type: 'button', onclick: () => { $('toast')?.remove(); undo(); } }, 'Undo')));
  toastTimer = setTimeout(() => $('toast')?.remove(), undo ? 8000 : 4000);
}
const fail = (e) => { console.error(e); if (e.status === 401 && !spotify.signedIn() && !demo) return welcome(e.message); say(e.message || 'Something went wrong.'); };
/** Changes show at once. If Spotify refuses one, the playlist is read again so the screen tells the truth. */
const keep = (work) => Promise.resolve(work).catch((e) => { fail(e); if (d) openPlaylist(d.id, true); });

// ---------------------------------------------------------------- sheets that slide up, closed by the phone's back button too

let sheet = null, skipPop = false;
function openSheet(title, body, foot) {
  // The last sheet's step back in the history has to finish first, or it would take this one with it.
  if (skipPop) return addEventListener('popstate', () => openSheet(title, body, foot), { once: true });
  const box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'grab', 'aria-hidden': 'true' }), h('div', { class: 'sheet-head' }, h('h2', { class: 'cut' }, title), button('round', 'Close', closeSheet, icon('close'))), h('div', { class: 'sheet-body' }, body), foot && h('div', { class: 'sheet-foot' }, foot));
  if (sheet) { box.classList.add('still'); sheet.replaceChildren(box); } else {
    sheet = h('div', { class: 'veil', onclick: (e) => { if (e.target === sheet) closeSheet(); } }, box);
    document.body.append(sheet); history.pushState({ sheet: true }, ''); page.inert = bar.inert = true;
  }
  (box.querySelector('[data-focus]') ?? box.querySelector('h2')).focus?.();
  return box;
}
function dropSheet() { sheet?.remove(); sheet = null; page.inert = bar.inert = false; }
function closeSheet() { if (!sheet) return; dropSheet(); skipPop = true; history.back(); }
addEventListener('popstate', () => { if (skipPop) { skipPop = false; return; } if (sheet) dropSheet(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
const choice = (name, text, click, more = {}) => h('button', { type: 'button', class: `choice${more.lit ? ' lit' : ''}`, disabled: more.off, onclick: click }, icon(name), h('span', { class: 'grow cut' }, text), more.after && h('span', { class: 'soft' }, more.after));

// ---------------------------------------------------------------- signing in

let installer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; for (const b of document.querySelectorAll('.install')) b.hidden = false; });
const installButton = () => h('button', { type: 'button', class: 'pill line install', hidden: !installer, onclick: async () => { const i = installer; installer = null; await i?.prompt(); for (const b of document.querySelectorAll('.install')) b.hidden = true; } }, 'Put Vibify on your home screen');

function welcome(message) {
  library = d = null; bar.hidden = true; dropSheet();
  const ready = !!spotify.clientId(), box = h('input', { class: 'field', 'aria-label': 'Client ID', placeholder: 'Client ID', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: 32 });
  page.replaceChildren(h('div', { class: 'welcome' }, h('img', { src: 'icon-192.png', alt: '', width: 88, height: 88 }), h('h1', {}, 'Vibify'), h('p', { class: 'soft' }, 'Your own sections inside a Spotify playlist. Tick the ones you want and play just those.'),
    message && h('p', { class: 'warn', role: 'alert' }, message),
    ready ? pill('green big', 'Sign in with Spotify', () => spotify.signIn().catch(fail)) : h('details', {}, h('summary', {}, "Vibify isn't connected to Spotify yet"), h('div', { class: 'stack' }, h('p', { class: 'soft' }, 'Whoever runs this page needs to make a free app in the Spotify developer dashboard, with this redirect address:'), h('code', {}, spotify.redirectUri()), box, pill('line', 'Use this Client ID', () => { const id = box.value.trim(); if (!/^[0-9a-f]{32}$/i.test(id)) return say("That doesn't look like a Client ID. It has 32 letters and numbers."); spotify.setClientId(id); welcome(); }))),
    pill(ready ? 'line' : 'green big', 'Try the demo', () => { location.search = '?demo'; }), installButton()));
}

// ---------------------------------------------------------------- your playlists

let filter = '';
async function openLibrary() {
  const mine = ++turn;
  d = null; bar.hidden = true; ticked.clear();
  if (!library) page.replaceChildren(head('Your playlists'), bones());
  try {
    library ??= new Library(api);
    const lists = await library.playlists();
    if (mine !== turn) return;
    const parts = new Map(); for (const p of library.all) if (p.tag && !p.tag.mix) parts.set(p.tag.main, (parts.get(p.tag.main) ?? 0) + 1);
    // The ones already divided come first.
    lists.sort((a, b) => (parts.has(b.id) ? 1 : 0) - (parts.has(a.id) ? 1 : 0));
    const list = h('div', { class: 'list' }), find = h('input', { class: 'field', type: 'search', placeholder: 'Find a playlist', 'aria-label': 'Find a playlist', value: filter, enterkeyhint: 'search' });
    const draw = () => { const show = lists.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase())); list.replaceChildren(...show.map((p) => h('a', { class: 'row', href: `#/p/${p.id}` }, art(p.image), h('span', { class: 'grow' }, h('span', { class: 'name cut' }, p.name), h('span', { class: 'soft small cut' }, `${plural(p.count, 'song')}${parts.has(p.id) ? `, ${plural(parts.get(p.id), 'section')}` : ''}`))))); if (!show.length) list.append(h('p', { class: 'soft pad' }, lists.length ? 'No playlist matches that.' : 'You have no playlists yet. Make one in Spotify first.')); };
    find.addEventListener('input', () => { filter = find.value; draw(); });
    draw();
    page.replaceChildren(head('Your playlists', button('round', 'Options', options, icon('more'))), h('div', { class: 'pad-x' }, find), list);
  } catch (e) { if (mine === turn) { page.replaceChildren(head('Your playlists'), broken(e, () => { library = null; openLibrary(); })); } }
}
const head = (title, ...tools) => h('header', { class: 'top' }, h('h1', { class: 'cut' }, title), ...tools);
const bones = () => h('div', { class: 'list', role: 'status', 'aria-label': 'Loading' }, Array.from({ length: 7 }, () => h('div', { class: 'bone' })));
const broken = (e, again) => h('div', { class: 'welcome' }, h('p', { class: 'soft' }, e.message || 'That didn\u2019t load.'), pill('green', 'Try again', again));
function options() {
  openSheet('Vibify', [choice('phone', 'Choose where it plays', devices), installer && choice('plus', 'Put Vibify on your home screen', () => { closeSheet(); installer?.prompt(); }), choice('out', demo ? 'Leave the demo' : 'Sign out', () => { closeSheet(); if (demo) location.href = location.pathname; else { spotify.signOut(); welcome(); } }), h('p', { class: 'soft small pad' }, "Vibify isn't made by Spotify.")]);
}

// ---------------------------------------------------------------- one playlist

/** The sections that are ticked to play, and the songs that are ticked to move. */
const chosen = new Set(), ticked = new Set();
let mixed = store.get('mix') !== '0', inMix = new Set(), now = null, only = false, words = '', by = 0, most = 100, rows = new Map(), shown = [];

async function openPlaylist(id, again = false) {
  const mine = ++turn;
  if (!again) { d = null; words = ''; only = false; by = 0; ticked.clear(); bar.hidden = true; page.replaceChildren(h('header', { class: 'top' }, back(), h('h1', {}, '')), bones()); scrollTo(0, 0); }
  try {
    library ??= new Library(api);
    const lists = await library.playlists(), p = lists.find((x) => x.id === id);
    if (!p) throw new Error("That playlist isn't in your library.");
    const next = new Divided(library, p);
    next.image = p.image; await next.load();
    if (mine !== turn) return;
    d = next; chosen.clear(); inMix = new Set();
    for (const k of (store.get('ticks.' + id) ?? '').split(',').filter(Boolean)) if (k === 'rest' ? d.loose.length : d.find(k)?.uris.length) chosen.add(k === 'rest' ? null : k);
    draw(); void look();
  } catch (e) { if (mine === turn) page.replaceChildren(h('header', { class: 'top' }, back()), broken(e, () => openPlaylist(id))); }
}
const back = () => h('a', { class: 'round', href: '#/', 'aria-label': 'Back to your playlists' }, icon('back'));
const order = () => [...d.sections.map((s) => s.id), ...(d.loose.length ? [null] : [])];

function draw() {
  const find = h('input', { class: 'field', type: 'search', placeholder: 'Find a song, artist or album', 'aria-label': 'Find songs', value: words, enterkeyhint: 'search' });
  find.addEventListener('input', () => { words = find.value; drawSongs(); });
  page.replaceChildren(h('header', { class: 'top' }, back(), h('h1', { class: 'cut' }, d.name), h('button', { type: 'button', class: 'round', id: 'edit', 'aria-label': 'Edit sections', onclick: edit }, icon('edit'))),
    h('div', { id: 'sections', class: 'cards', role: 'group', 'aria-label': 'Sections' }), h('h2', { class: 'pad-x songs-title' }, 'Songs'),
    h('div', { class: 'finder' }, find, h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip', id: 'all', onclick: tickAll }), h('button', { type: 'button', class: 'chip', id: 'only', 'aria-pressed': 'false', onclick: () => { only = !only; drawSongs(); } }, 'Not in a section'), h('button', { type: 'button', class: 'chip', id: 'by', onclick: () => { by = (by + 1) % 3; drawSongs(); } }))),
    h('div', { id: 'songs', class: 'list', role: 'group', 'aria-label': 'Songs' }));
  drawCards(); drawSongs(); slideToTick($('songs'));
}
function drawCards() {
  const box = $('sections'); if (!box || !d) return;
  $('edit').hidden = !d.sections.length;
  if (!d.sections.length) box.replaceChildren(h('div', { class: 'none' }, h('p', { class: 'soft' }, `${plural(d.order.length, 'song')}, no sections yet. Make some, like punk, rock and joke, then put songs in them.`), pill('green', 'Make sections', makeSections)));
  else box.replaceChildren(...d.sections.map((s) => card(s.id, s.name, s.uris, s)), d.loose.length ? card(null, 'The rest', d.loose) : '', h('button', { type: 'button', class: 'card new', onclick: makeSections }, icon('plus'), 'New section'));
  drawBar();
}
/** Tap a card to play just that section. Tap its circle to play it together with others. */
function card(key, name, uris, s) {
  const context = now?.context, on = (!!s && context === s.uri) || (!!d.mix && context === d.mix.uri && inMix.has(key)), live = on && now.playing;
  return h('div', { class: `card${on ? ' on' : ''}${live ? ' live' : ''}${chosen.has(key) ? ' picked' : ''}`, oncontextmenu: (e) => { e.preventDefault(); if (s) sectionMenu(s); } },
    h('button', { type: 'button', class: 'main', 'aria-label': uris.length ? `${live ? 'Pause' : 'Play'} just ${name}, ${plural(uris.length, 'song')}` : `Add songs to ${name}`, onclick: () => { if (!uris.length) return say(`${name} is empty. Tick some songs below, then put them in it.`); if (on && inMix.size <= 1) return toggle(live); start([key]); } }, art(coverOf(uris)), h('span', { class: 'grow' }, h('span', { class: 'name cut' }, name), h('span', { class: 'soft small cut' }, uris.length ? plural(uris.length, 'song') : 'Empty'))),
    uris.length > 0 && h('button', { type: 'button', class: 'tick-hit', role: 'checkbox', 'aria-checked': String(chosen.has(key)), 'aria-label': `Tick ${name}`, onclick: () => { if (!chosen.delete(key)) chosen.add(key); remember(); navigator.vibrate?.(8); drawCards(); } }, h('span', { class: 'tickbox' }, icon('tick'))),
    s && button('dots', `More for ${name}`, () => sectionMenu(s), icon('more')));
}
const remember = () => store.set('ticks.' + d.id, [...chosen].map((k) => k ?? 'rest').join(','));

// ---- the bar at the bottom: what plays, or what to do with the ticked songs

function drawBar() {
  if (!d) { bar.hidden = true; return; }
  bar.hidden = false; bar.classList.toggle('moving', ticked.size > 0);
  if (ticked.size) return bar.replaceChildren(button('round', 'Untick all songs', () => { ticked.clear(); paintTicks(); }, icon('close')), h('strong', { class: 'grow', role: 'status' }, `${plural(ticked.size, 'song')} ticked`), pill('green', 'Put in', putIn));
  const keys = order().filter((k) => chosen.has(k)), names = keys.map((k) => (k ? d.find(k).name : 'The rest')), what = names.length ? names.join(' + ') : 'Everything', all = names.length ? keys : order();
  const mine = !!now?.context && [d.uri, d.mix?.uri, ...d.sections.map((s) => s.uri)].includes(now.context) && all.length === inMix.size && all.every((k) => inMix.has(k)), live = mine && now.playing;
  bar.replaceChildren(h('span', { class: 'grow' }, h('strong', { class: 'cut name' }, what), h('span', { class: 'soft small cut' }, now?.playing && now.song ? `Playing ${now.song}` : names.length ? 'Ticked to play together' : 'Tick circles to play only some')),
    h('button', { type: 'button', class: 'round mix', 'aria-pressed': String(mixed), 'aria-label': 'Shuffle', onclick: () => { mixed = !mixed; store.set('mix', mixed ? '1' : '0'); drawBar(); if (mine) start(all); } }, icon('shuffle')),
    button('go', `${live ? 'Pause' : 'Play'} ${what}`, () => (mine ? toggle(live) : start(all)), icon(live ? 'pause' : 'play')));
}

// ---- songs

const ORDERS = [['Playlist order'], ['By title', (a, b) => a.name.localeCompare(b.name)], ['By artist', (a, b) => a.by.localeCompare(b.by) || a.name.localeCompare(b.name)]];
function drawSongs() {
  const list = $('songs'); if (!list || !d) return;
  const used = only ? new Set(d.sections.flatMap((s) => s.uris)) : null, w = words.toLowerCase().split(/\s+/).filter(Boolean);
  shown = d.order.map((u) => d.songs.get(u)).filter((x) => x && !x.local && !used?.has(x.uri) && w.every((y) => `${x.name} ${x.by} ${x.album}`.toLowerCase().includes(y)));
  if (by) shown.sort(ORDERS[by][1]);
  rows = new Map(); most = 100;
  list.replaceChildren(...shown.slice(0, most).map(songRow));
  if (!shown.length) list.append(h('p', { class: 'soft pad' }, w.length ? 'No song here matches that.' : only ? 'Every song is in a section.' : 'This playlist is empty.')); else grow(list);
  $('only').setAttribute('aria-pressed', String(only)); $('by').textContent = ORDERS[by][0];
  paintTicks();
}
/** Long playlists are drawn a part at a time. */
function grow(list) {
  if (most >= shown.length) return;
  const end = h('div', { style: 'height:1px' }), watch = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; watch.disconnect(); end.remove(); list.append(...shown.slice(most, most + 100).map(songRow)); most += 100; grow(list); }, { rootMargin: '800px' });
  list.append(end); watch.observe(end);
}
function songRow(x) {
  const inside = d.sections.filter((s) => s.uris.includes(x.uri)).map((s) => s.name);
  const e = h('button', { type: 'button', class: 'row song', role: 'checkbox', 'aria-checked': String(ticked.has(x.uri)), 'data-uri': x.uri, onclick: () => { if (!ticked.delete(x.uri)) ticked.add(x.uri); paintTicks(); } }, art(x.image), h('span', { class: 'grow' }, h('span', { class: 'name cut' }, x.name), h('span', { class: 'soft small cut' }, x.by), inside.length > 0 && h('span', { class: 'where small cut' }, inside.join(', '))), h('span', { class: 'tickbox' }, icon('tick')));
  rows.set(x.uri, e);
  return e;
}
function paintTicks() {
  for (const [u, e] of rows) { const on = String(ticked.has(u)); if (e.getAttribute('aria-checked') !== on) e.setAttribute('aria-checked', on); }
  const every = shown.length > 0 && shown.every((x) => ticked.has(x.uri)), a = $('all');
  if (a) { a.textContent = `${every ? 'Untick' : 'Tick'} ${shown.length === d.order.length ? 'all' : `these ${shown.length}`}`; a.disabled = !shown.length; }
  drawBar();
}
function tickAll() { const on = !shown.every((x) => ticked.has(x.uri)); for (const x of shown) if (on) ticked.add(x.uri); else ticked.delete(x.uri); paintTicks(); }

/** Press and hold a song, then slide, to tick everything the finger passes. The way Samsung's own Gallery does it. */
function slideToTick(list) {
  let timer = 0, from = -1, base = null, on = true, y = 0, frame = 0;
  const at = (e) => { const r = document.elementFromPoint(e.clientX, Math.min(innerHeight - 1, Math.max(0, e.clientY)))?.closest?.('.song'); return r ? shown.findIndex((x) => x.uri === r.dataset.uri) : -1; };
  const paint = (to) => { if (to < 0) return; ticked.clear(); for (const u of base) ticked.add(u); for (const x of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) if (on) ticked.add(x.uri); else ticked.delete(x.uri); paintTicks(); };
  const stop = () => { clearTimeout(timer); cancelAnimationFrame(frame); frame = 0; if (from >= 0) { from = -1; list.classList.remove('sliding'); return true; } return false; };
  // Near the top or bottom the list scrolls by itself, so a slide can go past the screen.
  const pull = () => { const edge = 120, up = edge - y, down = y - (innerHeight - bar.offsetHeight - edge); if (up > 0) scrollBy(0, -Math.min(16, up / 5)); else if (down > 0) scrollBy(0, Math.min(16, down / 5)); if (up > 0 || down > 0) paint(at({ clientX: innerWidth / 2, clientY: y })); frame = requestAnimationFrame(pull); };
  list.addEventListener('touchstart', (e) => {
    stop(); if (e.touches.length > 1) return;
    const t = e.touches[0], spot = { clientX: t.clientX, clientY: t.clientY }; y = t.clientY;
    timer = setTimeout(() => { from = at(spot); if (from < 0) return; base = new Set(ticked); on = !ticked.has(shown[from].uri); list.classList.add('sliding'); navigator.vibrate?.(18); paint(from); frame = requestAnimationFrame(pull); }, 380);
  }, { passive: true });
  list.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (from < 0) { if (Math.abs(t.clientY - y) > 8) clearTimeout(timer); return; } e.preventDefault(); y = t.clientY; paint(at(t)); }, { passive: false });
  // Letting go after a slide isn't a tap.
  list.addEventListener('touchend', (e) => { if (stop()) e.preventDefault(); }); list.addEventListener('touchcancel', stop);
  list.addEventListener('contextmenu', (e) => e.preventDefault());
}

function putIn() {
  const uris = shown.length ? d.order.filter((u) => ticked.has(u)) : [...ticked];
  const go = (s) => {
    const fresh = uris.filter((u) => !s.uris.includes(u));
    closeSheet(); ticked.clear();
    if (fresh.length) keep(d.put(fresh, s.id));
    drawCards(); drawSongs();
    if (!fresh.length) return say(`Those are already in ${s.name}.`);
    say(`Put ${plural(fresh.length, 'song')} in ${s.name}`, () => { keep(d.put([], null, new Map([[s.id, fresh]]))); drawCards(); drawSongs(); });
  };
  const inside = d.sections.filter((s) => s.uris.some((u) => ticked.has(u)));
  openSheet(`Put ${plural(uris.length, 'song')} in`, [d.sections.map((s) => h('button', { type: 'button', class: 'choice', onclick: () => go(s) }, art(coverOf(s.uris)), h('span', { class: 'grow cut name' }, s.name), h('span', { class: 'soft' }, s.uris.length))),
    choice('plus', 'New section', () => askName('New section', '', 'Create', async (n) => { try { go(await d.add(n)); } catch (e) { closeSheet(); fail(e); } })),
    inside.map((s) => choice('close', `Take out of ${s.name}`, () => { const out = uris.filter((u) => s.uris.includes(u)); closeSheet(); ticked.clear(); keep(d.put([], null, new Map([[s.id, out]]))); drawCards(); drawSongs(); say(`Took ${plural(out.length, 'song')} out of ${s.name}`, () => { keep(d.put(out, s.id)); drawCards(); drawSongs(); }); }))]);
}

// ---------------------------------------------------------------- making and changing sections, always by hand

function askName(title, value, ok, then) {
  const box = h('input', { class: 'field', maxlength: 60, value, 'aria-label': title, placeholder: 'Give it a name', 'data-focus': true, enterkeyhint: 'done' }), go = () => { const n = box.value.trim(); if (n) then(n); };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  openSheet(title, box, [pill('plain', 'Cancel', closeSheet), pill('green', ok, go)]); box.select();
}
function makeSections() {
  const names = [], taken = (n) => [...names, ...d.sections.map((s) => s.name)].some((x) => x.toLowerCase() === n.toLowerCase());
  const show = () => {
    const box = h('input', { class: 'field', maxlength: 60, 'aria-label': 'Section name', placeholder: names.length ? 'Add another' : 'Punk, rock, anything you like', 'data-focus': true, enterkeyhint: 'next' });
    const add = () => { const n = box.value.trim(); if (!n) return false; if (taken(n)) { say(`You already have ${n}.`); return false; } names.push(n); return true; };
    const make = async () => {
      if (box.value.trim() && !add()) return;
      if (!names.length) return box.focus();
      openSheet('Making sections', h('p', { class: 'soft', role: 'status' }, 'One moment.'));
      try { for (const n of names) await d.add(n); closeSheet(); drawCards(); drawSongs(); say('Now tick songs and press Put in.'); } catch (e) { closeSheet(); drawCards(); fail(e); }
    };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (add()) show(); else if (!box.value.trim() && names.length) make(); } });
    openSheet('Make sections', [h('div', { class: 'line' }, box, pill('line', 'Add', () => { if (add()) show(); })), names.length > 0 && h('div', { class: 'chips wrap' }, names.map((n, i) => h('button', { type: 'button', class: 'chip', 'aria-label': `Take out ${n}`, onclick: () => { names.splice(i, 1); show(); } }, n, icon('close'))))], [pill('plain', 'Cancel', closeSheet), pill('green', names.length ? `Make ${plural(names.length, 'section')}` : 'Make section', make)]);
  };
  show();
}
function sectionMenu(s) {
  const n = d.sections.indexOf(s);
  openSheet(s.name, [h('p', { class: 'soft small pad-b' }, s.uris.length ? `${plural(s.uris.length, 'song')}, ${long(s.uris)}` : 'No songs yet'),
    choice('shuffle', 'Shuffle this section', () => { keep(d.setShuffle(s, !s.shuffle)); sectionMenu(s); drawCards(); }, { lit: s.shuffle, after: s.shuffle ? 'On' : 'Off' }),
    choice('edit', 'Rename', () => askName('Rename section', s.name, 'Save', (v) => { closeSheet(); if (v !== s.name) { keep(d.rename(s, v)); drawCards(); drawSongs(); } })),
    choice('up', 'Move earlier', () => { keep(d.shift(s, -1)); closeSheet(); drawCards(); }, { off: n === 0 }), choice('down', 'Move later', () => { keep(d.shift(s, 1)); closeSheet(); drawCards(); }, { off: n === d.sections.length - 1 }),
    h('a', { class: 'choice', href: inSpotify(s.id), target: '_blank', rel: 'noreferrer' }, icon('open'), h('span', { class: 'grow' }, 'Open in Spotify')), choice('bin', 'Delete', () => remove(s))]);
}
function edit() { openSheet('Edit sections', [d.sections.map((s) => h('button', { type: 'button', class: 'choice', onclick: () => sectionMenu(s) }, art(coverOf(s.uris)), h('span', { class: 'grow' }, h('span', { class: 'name cut' }, s.name), h('span', { class: 'soft small' }, s.uris.length ? `${plural(s.uris.length, 'song')}, ${long(s.uris)}` : 'No songs yet')), icon('more'))), choice('plus', 'New section', makeSections)]); }
function remove(s) {
  openSheet(`Delete ${s.name}?`, h('p', { class: 'soft' }, `Its playlist goes away on all your devices, your PC too. The ${plural(s.uris.length, 'song')} stay in ${d.name}.`), [pill('plain', 'Cancel', closeSheet), pill('green', 'Delete', () => {
    const place = d.sections.indexOf(s); chosen.delete(s.id); remember(); keep(d.remove(s)); closeSheet(); drawCards(); drawSongs();
    say(`Deleted ${s.name}`, async () => { try { const again = await d.add(s.name, s.uris); if (!s.shuffle) await d.setShuffle(again, false); await d.shift(again, place - d.sections.indexOf(again)); drawCards(); drawSongs(); } catch (e) { fail(e); } });
  })]);
}

// ---------------------------------------------------------------- playing, in the Spotify app

const inSpotify = (id) => `https://open.spotify.com/playlist/${id}`;
let waiting = null;
async function start(keys) {
  const at = d, use = keys.filter((k) => !k || at.find(k)?.uris.length);
  if (!use.length) return say('There are no songs in there yet.');
  try {
    const what = await at.prepare(use, mixed ? 'mix' : 'plain');
    await playNow(at, what, use);
  } catch (e) { fail(e); }
}
async function playNow(at, what, keys) {
  const list = (await api('GET', '/me/player/devices')).devices.filter((x) => !x.is_restricted && x.id), want = store.get('device');
  const to = list.find((x) => x.id === want) ?? list.find((x) => x.is_active) ?? list.find((x) => x.type === 'Smartphone') ?? (list.length === 1 ? list[0] : null);
  if (!to) return list.length ? devices(() => playNow(at, what, keys).catch(fail)) : wake(at, what, keys);
  try { await play(api, what, to.id, demo ? 0 : 400); } catch (e) {
    if (e.reason === 'PREMIUM_REQUIRED') return openInstead(what, 'Starting music from here needs Spotify Premium. You can still open these songs in Spotify and press play there.');
    if (e.status === 404) return wake(at, what, keys);
    throw e;
  }
  waiting = null; inMix = new Set(keys); now = { ...now, context: what.uri, playing: true, song: null };
  if (d === at) drawCards();
  setTimeout(look, demo ? 0 : 1200);
}
/** Spotify only shows up as a place to play while its app is awake. Coming back from it starts the music. */
function wake(at, what, keys) {
  waiting = { at, what, keys };
  openInstead(what, "Spotify isn't open on this phone. Open it, then come back here and it starts by itself. Or just press play there.");
}
const openInstead = (what, text) => openSheet('Open Spotify', h('p', { class: 'soft' }, text), [pill('plain', 'Cancel', () => { waiting = null; closeSheet(); }), h('a', { class: 'pill green', href: inSpotify(what.id), target: '_blank', rel: 'noreferrer' }, 'Open Spotify')]);
async function toggle(live) { try { await api('PUT', `/me/player/${live ? 'pause' : 'play'}`); now = { ...now, playing: !live }; drawCards(); } catch (e) { if (e.status === 404) { now = null; drawCards(); } else fail(e); } }
/** What Spotify is really playing, so the buttons never lie. */
async function look() {
  if (!d || document.hidden) return;
  try { const p = await api('GET', '/me/player'), was = JSON.stringify(now); now = p ? { context: p.context?.uri ?? (typeof p.context === 'string' ? p.context : null), playing: !!p.is_playing, song: p.item?.name ?? null } : null; if (JSON.stringify(now) !== was) drawCards(); } catch { /* next time */ }
}
async function devices(then) {
  try {
    const list = (await api('GET', '/me/player/devices')).devices.filter((x) => !x.is_restricted && x.id), want = store.get('device'), next = typeof then === 'function' && !(then instanceof Event) ? then : null;
    openSheet('Play on', list.length ? list.map((x) => choice('phone', x.name, () => { store.set('device', x.id); closeSheet(); next?.(); drawBar(); }, { lit: x.id === want || (!want && x.is_active), after: x.is_active ? 'Playing here' : '' })) : h('p', { class: 'soft' }, 'No devices found. Open Spotify on your phone, PC or speaker, then try again.'));
  } catch (e) { closeSheet(); fail(e); }
}

// ---------------------------------------------------------------- getting around

function route() {
  dropSheet(); $('toast')?.remove();
  const id = /^#\/p\/([A-Za-z0-9]+)/.exec(location.hash)?.[1];
  if (id) openPlaylist(id); else openLibrary();
}
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // Signing in can finish in another tab of the same browser.
  if (!library && !demo && spotify.signedIn()) return route();
  if (waiting) { const { at, what, keys } = waiting; waiting = null; closeSheet(); setTimeout(() => playNow(at, what, keys).catch(fail), 600); } else void look();
});
setInterval(look, 10000);

async function begin() {
  if (demo) { const { fakeSpotify } = await import('./demo.js'); const fake = fakeSpotify(); api = fake.api; if (navigator.webdriver) window.fake = fake; return route(); }
  try { await spotify.finishSignIn(); } catch (e) { return welcome(e.message); }
  if (!spotify.signedIn()) return welcome();
  route();
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
void begin();
