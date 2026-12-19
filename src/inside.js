// The add-on people see inside Spotify: a bar over each playlist, windows for making sections and choosing their songs, and a right-click item.
import { Library, Divided, readTag } from './sections.js';
import { insideApi, playInside } from './inside-api.js';
import { STYLE } from './inside-style.js';
import { layer, watch, extras } from './inside-link.js';

export const VERSION = '3.0';

const PATHS = {
  shuffle: 'M16 3.5 21 8l-5 4.5V9.2h-2.1l-2 2.7-1.5-2 2.4-3.2H16zM3 6.8h4.3l8.8 8h-.1v-3.3l5 4.5-5 4.5v-3.3h-3.6L6.4 9.2H3zm5.2 5.4 1.5 2-2.2 3H3v-2.5h3.2z', split: 'M4 4h16v4H4zm0 6h7v4H4zm9 0h7v4h-7zM4 16h4v4H4zm6 0h10v4H10z',
  edit: 'M4 16.5V20h3.5L18 9.5 14.5 6zM19.4 8.1l1.3-1.3a1 1 0 0 0 0-1.4l-2.1-2.1a1 1 0 0 0-1.4 0l-1.3 1.3z', close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19l1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z', play: 'M7 4.5v15l12.5-7.5z', pause: 'M6 4.5h4v15H6zm8 0h4v15h-4z',
  up: 'm12 8.2-7 7 1.4 1.4 5.6-5.6 5.6 5.6 1.4-1.4z', down: 'M5.4 8.6 4 10l8 8 8-8-1.4-1.4L12 15.2z', left: 'm14.6 4-8 8 8 8 1.4-1.4L9.4 12 16 5.4z', right: 'M9.4 4 8 5.4l6.6 6.6L8 18.6 9.4 20l8-8z', bin: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z', plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z',
  more: 'M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z', note: 'M8 3h12v13.5a3 3 0 1 1-2-2.83V7h-8v11.5a3 3 0 1 1-2-2.83z', open: 'M5 5h6v2H7v10h10v-4h2v6H5zm8-1h7v7h-2V7.4l-6.3 6.3-1.4-1.4L16.6 6H13z', tick: 'm9.5 18.6-6-6L5 11.2l4.5 4.5L19 6.2l1.5 1.4z',
};
const svgText = (name) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="${PATHS[name]}"/></svg>`;

/** Builds an element. Names always go in as text, so a playlist title can never turn into code. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false && x !== ''));
  return e;
}
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', PATHS[name]); svg.append(path);
  return svg;
}
const button = (cls, label, click, ...kids) => h('button', { type: 'button', class: cls, title: label, 'aria-label': label, onclick: click }, ...kids);
const pill = (kind, text, click, more = {}) => h('button', { type: 'button', class: `pill ${kind}`, onclick: click, ...more }, text);
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const beat = () => h('span', { class: 'beat', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));

/** Vibify's own layer over the page, with its own messages so it doesn't lean on anyone else's. */
export function stage() {
  const { host, root } = layer(VERSION), sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLE);
  root.adoptedStyleSheets = [sheet];
  let shown = null, timer = 0;
  const hush = () => { clearTimeout(timer); shown?.remove(); shown = null; };
  const say = (text, bad = false, stay = false, undo = null) => {
    hush();
    shown = h('div', { class: `toast${bad ? ' bad' : ''}`, role: bad ? 'alert' : 'status' }, h('span', { class: 'grow' }, text), undo && h('button', { type: 'button', class: 'undo', onclick: () => { hush(); undo(); } }, 'Undo'), stay && button('x', 'Close', hush, icon('close')));
    root.append(shown);
    if (!stay) timer = setTimeout(hush, undo ? 9000 : 4500);
  };
  return { host, root, say, hush };
}

/** @param S Spicetify, for the few extras. @param l Spotify's own parts. @param ui from stage(). */
export function startVibify(S, l, { root, say }) {
  const api = insideApi(l.Platform), dock = h('div', { class: 'dock', role: 'toolbar', 'aria-label': 'Vibify', hidden: true });
  root.append(dock);

  let d = null, turn = 0, veil = null, menu = null, small = l.LocalStorage.get('vibify.small') === '1', mixed = l.LocalStorage.get('vibify.mix') !== '0';
  /** The sections that are ticked, and the ones in the mix that was started last. */
  const chosen = new Set();
  let inMix = new Set();
  const fail = (e) => { console.error('[Vibify]', e); say(`Vibify: ${e?.message || 'something went wrong'}`, true); };
  const done = (text, undo) => say(text, false, false, undo);
  const time = (uris) => { const m = Math.round(uris.reduce((n, u) => n + (d?.songs.get(u)?.ms ?? 0), 0) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60} min`; };
  const keep = (work) => Promise.resolve(work).catch((e) => { fail(e); follow(true); });
  /** A section's picture is the cover of its first song that has one. */
  function cover(uris, kind = '', ...over) {
    const src = uris.map((u) => d?.songs.get(u)?.image).find(Boolean), pic = src ? h('img', { src, alt: '', onerror: () => pic.replaceWith(icon('note')) }) : icon('note');
    return h('span', { class: `cover ${kind}` }, pic, ...over);
  }

  // ---- following along ----

  const openId = () => /^\/playlist\/([A-Za-z0-9]+)/.exec(l.Platform.History.location?.pathname ?? '')?.[1] ?? null;
  let seen = null;

  /** Loads the sections of whichever playlist is on screen. On a section's own page, that's the playlist it came from. */
  async function follow(again = false) {
    const id = openId(), mine = ++turn;
    seen = id;
    if (!id) { d = null; return draw(); }
    if (d && !again && (d.id === id || d.find(id) || d.mix?.id === id)) return draw();
    if (!again) { d = null; draw(); }
    try {
      const library = new Library(api);
      await library.playlists();
      let main = id, info = await l.Platform.PlaylistAPI.getMetadata('spotify:playlist:' + id);
      const tag = info.isOwnedBySelf ? readTag(info.description) : null;
      if (tag) { main = tag.main; info = await l.Platform.PlaylistAPI.getMetadata('spotify:playlist:' + main); }
      const next = new Divided(library, { id: main, name: info.name, uri: 'spotify:playlist:' + main });
      next.folder = `${info.name} (sections)`;
      await next.load();
      if (mine !== turn) return;
      const same = d?.id === next.id;
      next.length = info.totalLength;
      d = next; chosen.clear(); if (!same) inMix = new Set();
      for (const k of (l.LocalStorage.get('vibify.ticks.' + d.id) ?? '').split(',').filter(Boolean)) if (k === 'rest' ? d.loose.length : d.find(k)?.uris.length) chosen.add(k === 'rest' ? null : k);
      draw();
    } catch (e) { if (mine === turn) { d = null; draw(); fail(new Error(`couldn't read this playlist. ${e?.message ?? ''}`)); } }
  }

  // ---- the bar ----

  function draw() {
    dock.hidden = !d || d.order.length === 0;
    if (dock.hidden) return closeMenu();
    dock.classList.toggle('small', small);
    const held = root.activeElement?.dataset.at, along = dock.querySelector('.strip')?.scrollLeft ?? 0;
    if (small) dock.replaceChildren(pill('', [icon('split'), d.sections.length ? plural(d.sections.length, 'section') : 'Sections'], () => resize(false), { title: 'Show Vibify', 'data-at': 'show' }));
    else if (!d.sections.length) dock.replaceChildren(...playAll(), h('span', { class: 'ask' }, h('b', {}, 'Vibify'), h('span', { class: 'soft tiny' }, `${plural(d.order.length, 'song')}, no sections yet`)), pill('', 'Make sections', makeSections, { 'data-at': 'make' }), tool('down', 'Make this smaller', () => resize(true)));
    else {
      const loose = d.loose, strip = h('div', { class: 'strip', role: 'group', 'aria-label': 'Sections', onwheel: (e) => { if (e.deltaY) e.preventDefault(); strip.scrollLeft += e.deltaY || e.deltaX; }, onscroll: edges }, d.sections.map((s) => card(s.id, s.name, s.uris, s)), loose.length ? card(null, 'The rest', loose) : '');
      dock.replaceChildren(
        ...playAll(),
        strip,
        h('div', { class: 'tools' }, chosen.size ? tool('close', 'Untick all', () => { chosen.clear(); remember(); draw(); }) : tool('note', 'Sort songs into sections', sortAll), tool('edit', 'Edit sections', edit), tool('down', 'Make this smaller', () => resize(true))));
      strip.scrollLeft = along;
    }
    place(); edges();
    if (held) dock.querySelector(`[data-at="${held}"]`)?.focus({ preventScroll: true });
  }
  /** Plays what's ticked, or everything, with Spotify's own pair of buttons: play, and shuffle on or off. */
  function playAll() {
    const names = order().filter((k) => chosen.has(k)).map((k) => (k ? d.find(k).name : 'The rest')), what = names.length ? names.join(' and ') : 'everything';
    const keys = names.length ? order().filter((k) => chosen.has(k)) : order(), mine = [d.uri, d.mix?.uri, ...d.sections.map((x) => x.uri)].includes(l.Player.context) && keys.length === inMix.size && keys.every((k) => inMix.has(k)), live = mine && l.Player.playing;
    const go = button('go-all', `${live ? 'Pause' : 'Play'} ${what}`, () => (mine ? (live ? l.Player.pause() : l.Player.resume()) : playThese(names.length ? keys : null)), icon(live ? 'pause' : 'play')), mix = button('act', mixed ? `Shuffle is on for ${what}` : `Shuffle is off for ${what}`, () => { mixed = !mixed; l.LocalStorage.set('vibify.mix', mixed ? '1' : '0'); if (mine) playThese(names.length ? keys : null); draw(); }, icon('shuffle'));
    go.dataset.at = 'all'; mix.dataset.at = 'mix'; mix.setAttribute('aria-pressed', String(mixed));
    return [go, mix, names.length ? h('span', { class: 'ask picked-names' }, h('b', { class: 'cut' }, names.join(' + ')), h('span', { class: 'soft tiny' }, 'ticked')) : ''];
  }
  function tool(name, label, click) { const b = button('tool', label, click, icon(name)); b.dataset.at = name; return b; }

  let held = null;
  /** One section, shaped like the shortcuts on Spotify's home page. `section` is missing for the songs that aren't in one. */
  function card(key, name, uris, section) {
    const context = l.Player.context, on = (!!section && context === section.uri) || (!!d.mix && context === d.mix.uri && inMix.has(key)), live = on && l.Player.playing, at = key ?? 'rest';
    const press = (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return pick(key); if (!uris.length) return chooseSongs(section); if (on) return live ? l.Player.pause() : l.Player.resume(); playThese([key]); };
    return h('div', { class: `card${on ? ' on' : ''}${live ? ' live' : ''}${chosen.has(key) ? ' picked' : ''}`, draggable: section ? 'true' : null,
      ondragstart: (e) => { e.stopPropagation(); held = section; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-vibify', key); },
      ondragover: (e) => { if (held && section && held !== section) { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add(d.sections.indexOf(held) < d.sections.indexOf(section) ? 'after' : 'before'); } }, ondragleave: (e) => e.currentTarget.classList.remove('before', 'after'),
      ondrop: (e) => { if (!held || !section) return; e.preventDefault(); e.stopPropagation(); const by = d.sections.indexOf(section) - d.sections.indexOf(held), moved = held; held = null; if (by) { keep(d.shift(moved, by)); draw(); } }, ondragend: () => { held = null; },
      oncontextmenu: (e) => { e.preventDefault(); sectionMenu(key, name, section, e); } },
      h('button', { type: 'button', class: 'main', 'data-at': at, title: uris.length ? `${live ? 'Pause' : 'Play'} just ${name} (${time(uris)}). Drag to reorder.` : `Add songs to ${name}`, 'aria-label': uris.length ? `${live ? 'Pause' : 'Play'} ${name}, ${plural(uris.length, 'song')}` : `Add songs to ${name}`, onclick: press },
        cover(uris, '', h('span', { class: 'over' }, icon(!uris.length ? 'plus' : live ? 'pause' : 'play'))),
        h('span', { class: 'grow' }, h('span', { class: 'name cut', style: 'display:block' }, name), h('span', { class: 'under' }, section?.shuffle && uris.length > 0 && icon('shuffle'), h('span', { class: 'cut' }, uris.length ? plural(uris.length, 'song') : 'Add songs')))),
      uris.length > 0 && h('button', { type: 'button', class: 'tickbox', role: 'checkbox', 'data-at': 'tick-' + at, 'aria-checked': String(chosen.has(key)), 'aria-label': `Tick ${name}`, title: `Tick ${name} to play it together with others`, onclick: () => pick(key) }, icon('tick')),
      h('button', { type: 'button', class: 'more-btn', 'data-at': 'more-' + at, title: `More for ${name}`, 'aria-label': `More for ${name}`, 'aria-haspopup': 'menu', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); sectionMenu(key, name, section, { clientX: r.left, clientY: r.top }); } }, icon('more'), beat()));
  }
  const remember = () => l.LocalStorage.set('vibify.ticks.' + d.id, [...chosen].map((k) => k ?? 'rest').join(','));
  const pick = (key) => { if (!chosen.delete(key)) chosen.add(key); remember(); draw(); };
  const order = () => [...d.sections.map((s) => s.id), ...(d.loose.length ? [null] : [])];
  function resize(on) { small = on; l.LocalStorage.set('vibify.small', on ? '1' : '0'); draw(); }
  /** Fades the ends of the row when there's more to scroll to. */
  function edges() { const s = dock.querySelector('.strip'); if (s) { s.classList.toggle('less', s.scrollLeft > 4); s.classList.toggle('more', s.scrollWidth - s.clientWidth - s.scrollLeft > 4); } }

  /** Sits at the bottom of the playlist, whatever the window or a theme looks like. */
  function place() {
    const view = ['.Root__main-view', '[data-testid="main-view"]', '.main-view-container', 'main'].map((q) => document.querySelector(q)?.getBoundingClientRect()).find((r) => r && r.width > 300 && r.height > 200), box = view ?? { left: 0, width: innerWidth, bottom: innerHeight - 90 };
    // A full-screen view from Spotify or another add-on gets the whole screen.
    dock.style.visibility = document.fullscreenElement || document.body.classList.contains('fad-activated') ? 'hidden' : '';
    dock.style.left = `${box.left + box.width / 2}px`;
    dock.style.bottom = `${Math.min(innerHeight - 120, Math.max(12, innerHeight - box.bottom + 16))}px`;
    dock.style.width = small || !d?.sections.length ? 'auto' : `${Math.min(1100, box.width - 48, 180 + order().length * 260)}px`;
  }

  // ---- playing ----

  /** null plays everything. One section follows its own shuffle switch, and several follow the one beside the play button. */
  async function playThese(ids) {
    try {
      const keys = (ids ?? order()).filter((k) => !k || d.find(k)?.uris.length);
      if (!keys.length) return say('There are no songs in there yet.');
      const what = await d.prepare(keys, mixed ? 'mix' : 'plain'), uris = what.id === d.id ? d.order : d.find(what.id)?.uris ?? [];
      inMix = new Set(keys);
      await playInside(l, what, uris);
      draw();
    } catch (e) { fail(e); }
  }

  // ---- menus ----

  const away = (e) => { if (!e.composedPath().includes(menu)) closeMenu(); };
  function closeMenu() { if (!menu) return; menu.remove(); menu = null; removeEventListener('pointerdown', away, true); }
  function openMenu(label, items, at, back) {
    closeMenu();
    const list = items.filter(Boolean).map((i) => (i === '-' ? h('hr') : h('button', { type: 'button', role: 'menuitem', class: i.lit ? 'lit' : '', disabled: i.off, onclick: () => { closeMenu(); i.run(); } }, icon(i.icon), h('span', { class: 'cut' }, i.text))));
    menu = h('div', { class: 'menu', role: 'menu', 'aria-label': label, onkeydown: (e) => {
      const b = [...menu.querySelectorAll('button:not(:disabled)')], n = b.indexOf(root.activeElement), to = { ArrowDown: n + 1, ArrowUp: n - 1, Home: 0, End: b.length - 1 }[e.key];
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); dock.querySelector(`[data-at="${back}"]`)?.focus(); } else if (to !== undefined) { e.preventDefault(); b[(to + b.length) % b.length]?.focus(); }
    } }, list);
    root.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(at.clientX, innerWidth - r.width - 8))}px`;
    menu.style.top = `${at.clientY + r.height > innerHeight - 8 ? Math.max(8, at.clientY - r.height - 4) : at.clientY}px`;
    menu.querySelector('button:not(:disabled)')?.focus();
    addEventListener('pointerdown', away, true);
  }
  function sectionMenu(key, name, s, at) {
    const n = d.sections.indexOf(s), on = l.Player.item, song = on && d.songs.has(on) && !d.songs.get(on).local ? on : null;
    openMenu(name, [
      { icon: 'play', text: `Play just ${name}`, run: () => playThese([key]) },
      s && { icon: 'shuffle', lit: s.shuffle, text: s.shuffle ? 'Turn shuffle off' : 'Turn shuffle on', run: () => { keep(d.setShuffle(s, !s.shuffle)); draw(); } },
      s && { icon: 'note', text: 'Choose songs', run: () => chooseSongs(s) },
      s && song && { icon: 'plus', text: s.uris.includes(song) ? 'Playing song is in here' : 'Add the playing song', off: s.uris.includes(song), run: () => { keep(d.put([song], s.id)); draw(); done(`Put ${d.songs.get(song).name} in ${s.name}`, () => { keep(d.put([], null, new Map([[s.id, [song]]]))); draw(); }); } },
      s && { icon: 'open', text: 'Open as a playlist', run: () => l.Platform.History.push(`/playlist/${s.id}`) },
      !s && { icon: 'note', text: 'Sort these songs', run: sortAll },
      s && '-',
      s && { icon: 'edit', text: 'Rename', run: () => askName('Rename section', s.name, 'Save', (v) => { close(); if (v !== s.name) { keep(d.rename(s, v)); draw(); } }) },
      s && { icon: 'left', text: 'Move left', off: n === 0, run: () => { keep(d.shift(s, -1)); draw(); } },
      s && { icon: 'right', text: 'Move right', off: n === d.sections.length - 1, run: () => { keep(d.shift(s, 1)); draw(); } },
      s && '-',
      s && { icon: 'bin', text: 'Delete', run: () => confirmDelete(d, s, close) },
    ], at, 'more-' + (key ?? 'rest'));
  }

  // ---- windows ----

  /** Escape closes it, and Tab stays inside it. */
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key !== 'Tab' || !veil) return;
    const all = [...veil.querySelectorAll('button:not(:disabled), input')], to = e.shiftKey ? all.at(-1) : all[0], edge = e.shiftKey ? all[0] : all.at(-1);
    if (!veil.contains(root.activeElement) || root.activeElement === edge) { e.preventDefault(); to?.focus(); }
  }
  function close() { veil?.remove(); veil = null; removeEventListener('keydown', onKey, true); }
  function panel(title, body, foot, size = '') {
    const had = !!veil, same = veil?.querySelector('.panel')?.getAttribute('aria-label') === title, scroll = veil?.querySelector('.body')?.scrollTop ?? 0;
    const box = h('div', { class: `panel ${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'head' }, h('h2', { class: 'cut' }, title), button('x', 'Close', close, icon('close'))), h('div', { class: 'body' }, body), foot && h('div', { class: 'foot' }, foot));
    if (!had) { veil = h('div', { class: 'veil', onmousedown: (e) => { if (e.target === veil) close(); } }); root.append(veil); addEventListener('keydown', onKey, true); }
    veil.classList.toggle('still', had && same);
    veil.replaceChildren(box);
    if (same) box.querySelector('.body').scrollTop = scroll;
    (box.querySelector('[autofocus]') ?? box.querySelector('.pill.green:not(:disabled)') ?? box.querySelector('.x')).focus({ preventScroll: true });
    return box;
  }
  const busy = (title, text, part) => panel(title, h('div', { class: 'work' }, h('p', { class: 'soft', role: 'status' }, text), h('div', { class: 'load' }, h('i', { style: `width:${Math.max(4, part * 100)}%` }))), null, 'small');
  const space = () => h('span', { class: 'grow' });

  function askName(title, value, ok, then) {
    const box = h('input', { type: 'text', class: 'field', maxlength: 60, value, 'aria-label': title, placeholder: 'Give it a name', autofocus: true }), go = () => { const name = box.value.trim(); if (name) then(name); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    panel(title, box, [space(), pill('plain', 'Cancel', close), pill('green', ok, go)], 'small');
    box.focus(); box.select();
  }

  // ---- making sections, by hand ----

  /** Type a name, press Enter, type the next. Nothing is made until the button is pressed. */
  function makeSections() {
    const at = d, names = [];
    const taken = (n) => [...names, ...at.sections.map((s) => s.name)].some((x) => x.toLowerCase() === n.toLowerCase());
    const show = () => {
      const box = h('input', { type: 'text', class: 'field', maxlength: 60, 'aria-label': 'Section name', placeholder: names.length ? 'Add another' : 'Punk, rock, gym, anything you like', autofocus: true });
      const add = () => { const n = box.value.trim(); if (!n) return false; if (taken(n)) { say(`You already have ${n}.`); return false; } names.push(n); return true; };
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (add()) show(); else if (!box.value.trim() && names.length) create(); } });
      const create = async () => {
        if (box.value.trim() && !add()) return;
        if (!names.length) return box.focus();
        const made = [];
        try { for (const [i, n] of names.entries()) { busy('Making sections', n, i / names.length); made.push(await at.add(n)); } } catch (e) { close(); fail(e); return follow(true); }
        draw(); sortAll();
      };
      panel('Make sections', [h('div', { class: 'add' }, box, pill('line', 'Add', () => { if (add()) show(); })),
        names.length > 0 && h('div', { class: 'chips' }, names.map((n, i) => h('button', { type: 'button', class: 'chip gone', 'aria-label': `Take out ${n}`, title: 'Take out', onclick: () => { names.splice(i, 1); show(); } }, n, icon('close')))),
        h('p', { class: 'soft tiny' }, 'Press Enter after each name. Next, you put songs in them.')], [space(), pill('plain', 'Cancel', close), pill('green', names.length ? `Make ${plural(names.length, 'section')}` : 'Make section', create)], 'small');
      box.focus();
    };
    show();
  }

  /**
   * A list of the playlist's songs to tick, with a search box. Click ticks one, and Shift-click ticks everything from the
   * last one to here. `want` holds what's ticked, `skip` is a section not worth mentioning beside a song.
   */
  function songList(at, want, { changed, skip, extra }) {
    const all = at.order.map((u) => at.songs.get(u)).filter((x) => x && !x.local), rows = new Map();
    let shown = all, most = 150, last = -1, only = () => true, by = 0;
    const ORDERS = [['Playlist order'], ['By title', (a, b) => a.name.localeCompare(b.name)], ['By artist', (a, b) => a.by.localeCompare(b.by) || a.name.localeCompare(b.name)]];
    const sorter = h('button', { type: 'button', class: 'chip', title: 'Change the order of this list', onclick: () => { by = (by + 1) % ORDERS.length; sorter.textContent = ORDERS[by][0]; show(); } }, ORDERS[0][0]);
    const list = h('div', { class: 'rows songs', role: 'group', 'aria-label': 'Songs' }), tickAll = h('button', { type: 'button', class: 'pill line' });
    const find = h('input', { type: 'search', class: 'field', 'aria-label': 'Find songs', placeholder: 'Find a song, artist or album', autofocus: true });
    const tell = () => { const every = shown.length > 0 && shown.every((x) => want.has(x.uri)); tickAll.textContent = `${every ? 'Untick' : 'Tick'} ${shown.length === all.length ? 'all' : `these ${shown.length}`}`; tickAll.disabled = !shown.length; changed(); };
    const set = (x, on) => { if (on) want.add(x.uri); else want.delete(x.uri); rows.get(x.uri)?.setAttribute('aria-checked', String(on)); };
    const row = (x, i) => {
      const inside = at.sections.filter((o) => o !== skip && o.uris.includes(x.uri)).map((o) => o.name);
      const b = h('button', { type: 'button', class: 'rowx song', role: 'checkbox', 'aria-checked': String(want.has(x.uri)), onclick: (e) => {
        const on = !want.has(x.uri), n = shown.indexOf(x);
        if (e.shiftKey && last >= 0) for (const y of shown.slice(Math.min(last, n), Math.max(last, n) + 1)) set(y, on); else set(x, on);
        last = n; tell();
      } }, h('span', { class: 'tickbox' }, icon('tick')), cover([x.uri], 'round'), h('span', { class: 'grow' }, h('span', { class: 'name cut', style: 'display:block' }, x.name), h('span', { class: 'soft tiny cut', style: 'display:block' }, x.by)), inside.length > 0 && h('span', { class: 'soft tiny cut where' }, inside.join(', ')));
      rows.set(x.uri, b);
      return b;
    };
    const show = () => {
      const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
      shown = all.filter((x) => { const t = `${x.name} ${x.by} ${x.album}`.toLowerCase(); return only(x) && words.every((w) => t.includes(w)); });
      if (by) shown.sort(ORDERS[by][1]);
      most = 150; last = -1; rows.clear();
      list.replaceChildren(...shown.slice(0, most).map(row));
      if (!shown.length) list.append(h('p', { class: 'soft', style: 'padding:8px' }, words.length ? 'No song here matches that.' : 'Every song is in a section.'));
      tell();
    };
    find.addEventListener('input', show);
    tickAll.addEventListener('click', () => { const on = !shown.every((x) => want.has(x.uri)); for (const x of shown) set(x, on); tell(); });
    return {
      body: [h('div', { class: 'stick' }, h('div', { class: 'add' }, find, tickAll), h('div', { class: 'chips' }, extra, sorter)), list], find, show, filter: (f) => { only = f; show(); },
      // Long playlists are drawn a part at a time.
      grow: (box) => box.querySelector('.body').addEventListener('scroll', (e) => { const b = e.target; if (most < shown.length && b.scrollHeight - b.scrollTop - b.clientHeight < 600) { list.append(...shown.slice(most, most + 150).map(row)); most += 150; } }),
    };
  }

  /** Every song: tick as many as you like, then press the section they go in. Stays open for the next lot. */
  function sortAll() {
    const at = d, want = new Set();
    if (!at.sections.length) return makeSections();
    let left = false;
    const about = h('p', { class: 'soft', role: 'status' }), places = h('div', { class: 'chips places', role: 'group', 'aria-label': 'Put the ticked songs in' });
    const used = () => new Set(at.sections.flatMap((x) => x.uris));
    const only = h('button', { type: 'button', class: 'chip', role: 'checkbox', 'aria-checked': 'false', onclick: () => { left = !left; only.setAttribute('aria-checked', String(left)); refilter(); } }, 'Only songs not in a section');
    const refilter = () => { const u = used(); songs.filter(left ? (x) => !u.has(x.uri) : () => true); };
    const put = (x) => { const uris = [...want], fresh = uris.filter((u) => !x.uris.includes(u)); if (!uris.length) return; if (!fresh.length) return say(`Those are already in ${x.name}.`); keep(at.put(uris, x.id)); want.clear(); draw(); refilter(); targets(); done(`Put ${plural(fresh.length, 'song')} in ${x.name}`, () => { keep(at.put([], null, new Map([[x.id, fresh]]))); draw(); if (veil && songs.find.isConnected) { refilter(); targets(); } }); };
    const targets = () => places.replaceChildren(...at.sections.map((x) => h('button', { type: 'button', class: 'chip', 'aria-label': `Put in ${x.name}`, disabled: !want.size, onclick: () => put(x) }, h('b', {}, x.name), ` ${x.uris.length}`)),
      h('button', { type: 'button', class: 'chip gone', onclick: () => askName('New section', '', 'Create', async (n) => { try { await at.add(n, [...want]); draw(); sortAll(); } catch (e) { close(); fail(e); } }) }, icon('plus'), 'New section'));
    const songs = songList(at, want, { extra: only, changed: () => { about.textContent = want.size ? `Put ${plural(want.size, 'ticked song')} in` : 'Tick songs, then press the section they go in. Shift-click ticks a whole run.'; for (const b of places.querySelectorAll('[aria-label]')) b.disabled = !want.size; } });
    targets(); songs.show();
    songs.grow(panel('Sort songs', songs.body, [h('div', { class: 'grow put' }, about, places), pill('green', 'Done', close)]));
    songs.find.focus();
  }

  /** One section's songs, ticked. A song can be in as many sections as you like. */
  function chooseSongs(section) {
    const at = d, had = new Set(section.uris), want = new Set(had), about = h('span', { class: 'soft', role: 'status' });
    const songs = songList(at, want, { skip: section, changed: () => { about.textContent = `${plural(want.size, 'song')} ticked`; } });
    const save = () => {
      const add = [...want].filter((u) => !had.has(u)), drop = [...had].filter((u) => !want.has(u));
      if (add.length) keep(at.put(add, section.id));
      if (drop.length) keep(at.put([], null, new Map([[section.id, drop]])));
      draw(); close();
      if (add.length || drop.length) done(`${section.name} has ${plural(want.size, 'song')} now`, () => { if (add.length) keep(at.put([], null, new Map([[section.id, add]]))); if (drop.length) keep(at.put(drop, section.id)); draw(); });
    };
    songs.show();
    songs.grow(panel(`Songs for ${section.name}`, songs.body, [about, space(), pill('plain', 'Cancel', close), pill('green', 'Save', save)]));
    songs.find.focus();
  }

  // ---- editing ----

  function edit() {
    const at = d;
    const show = () => {
      draw();
      if (!at.sections.length) return close();
      panel('Edit sections', [h('div', { class: 'rows' }, at.sections.map((s, i) => {
        const name = h('input', { type: 'text', value: s.name, maxlength: 60, 'aria-label': 'Section name' });
        name.addEventListener('change', () => { const v = name.value.trim(); if (v && v !== s.name) { keep(at.rename(s, v)); name.closest('.rowx').setAttribute('aria-label', v); draw(); } else name.value = s.name; });
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
        const shuffle = button('act', 'Shuffle this section', () => { keep(at.setShuffle(s, !s.shuffle)); show(); }, icon('shuffle'));
        shuffle.setAttribute('aria-pressed', String(s.shuffle));
        const up = button('act', 'Move up', () => { keep(at.shift(s, -1)); show(); }, icon('up')), down = button('act', 'Move down', () => { keep(at.shift(s, 1)); show(); }, icon('down'));
        up.disabled = i === 0; down.disabled = i === at.sections.length - 1;
        return h('div', { class: 'rowx', role: 'group', 'aria-label': s.name }, cover(s.uris, 'round'), h('div', { class: 'grow' }, name, h('div', { class: 'soft tiny' }, s.uris.length ? `${plural(s.uris.length, 'song')}, ${time(s.uris)}` : 'No songs yet')), shuffle, up, down, button('act', 'Choose songs', () => chooseSongs(s), icon('note')), button('act', 'Delete this section', () => confirmDelete(at, s, show), icon('bin')));
      })), at.strays.length ? h('div', { class: 'rowx' }, h('span', { class: 'grow soft' }, `${plural(at.strays.length, 'song')} no longer in ${at.name}`), pill('line', 'Clear', () => { keep(at.clearStrays()); show(); })) : '', h('p', { class: 'soft tiny' }, 'To change a few songs quickly, select them in Spotify, right-click and choose "Sections".')],
      [pill('line', 'New section', makeSections), pill('line', 'Sort songs', sortAll), pill('plain', 'Delete all', () => panel('Delete every section?', h('p', { class: 'soft' }, `All ${plural(at.sections.length, 'section')} go away on all your devices. The songs stay in ${at.name}.`), [space(), pill('plain', 'Cancel', show), pill('green', 'Delete all', async () => { const all = [...at.sections]; for (const [i, x] of all.entries()) { busy('Deleting sections', x.name, i / all.length); await keep(at.remove(x)); } chosen.clear(); close(); draw(); })], 'small')), space(), pill('green', 'Done', close)]);
    };
    show();
  }

  function confirmDelete(at, section, back) {
    panel(`Delete ${section.name}?`, h('p', { class: 'soft' }, `Its playlist goes away on all your devices. The ${plural(section.uris.length, 'song')} stay in ${at.name}.`), [space(), pill('plain', 'Cancel', back), pill('green', 'Delete', () => { const place = at.sections.indexOf(section); chosen.delete(section.id); remember(); keep(at.remove(section)); draw(); back(); done(`Deleted ${section.name}`, async () => { try { const again = await at.add(section.name, section.uris); if (!section.shuffle) await at.setShuffle(again, false); await at.shift(again, place - at.sections.indexOf(again)); draw(); } catch (e) { fail(e); } }); })], 'small');
  }

  // ---- right-click on songs ----

  function sortSongs(uris) {
    const at = d;
    const show = () => {
      panel(plural(uris.length, 'song'), h('div', { class: 'rows' }, at.sections.map((s) => {
        const inside = uris.filter((u) => s.uris.includes(u)).length, on = inside === uris.length;
        return h('button', { type: 'button', class: 'rowx song', role: 'checkbox', 'aria-checked': on ? 'true' : inside ? 'mixed' : 'false', onclick: () => { keep(on ? at.put([], null, new Map([[s.id, uris]])) : at.put(uris, s.id)).then(draw); draw(); show(); } },
          h('span', { class: 'tickbox' }, icon('tick')), cover(s.uris, 'round'), h('span', { class: 'grow' }, h('span', { class: 'name cut', style: 'display:block' }, s.name), h('span', { class: 'soft tiny' }, plural(s.uris.length, 'song'))));
      })), [pill('line', 'New section', () => askName('New section', '', 'Create', async (n) => { try { await at.add(n, uris); draw(); show(); } catch (e) { close(); fail(e); } })), space(), pill('green', 'Done', close)], 'small');
    };
    show();
  }

  extras(S, {
    icon: svgText('split'), move: sortSongs, canMove: (uris) => !!d && uris.length > 0 && uris.every((u) => d.songs.has(u) && !d.songs.get(u).local),
    open: () => { if (!d) return say('Open a playlist first, then press this.'); if (small) resize(false); if (d.sections.length) edit(); else makeSections(); },
  });
  watch(S, l, () => { if (openId() !== seen) follow(); else draw(); });
  // Panels opening, windows resizing and themes moving things about all change where the bar belongs.
  addEventListener('resize', () => { place(); edges(); });
  document.addEventListener('fullscreenchange', place);
  setInterval(() => { if (!dock.hidden) place(); }, 500);
  // Songs added to the playlist in Spotify, here or on a phone, turn up without opening it again.
  setInterval(async () => {
    const at = d;
    if (!at || veil || menu || held || at.waiting || document.hidden) return;
    try { const n = (await l.Platform.PlaylistAPI.getMetadata(at.uri)).totalLength; if (n !== undefined && n !== at.length && d === at && !veil && !at.waiting) follow(true); } catch { /* next time */ }
  }, 15000);
  follow();
}
