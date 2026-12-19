// Stands between Vibify and everything else running in Spotify. Other add-ons can crash, replace or remove the shared
// pieces that Spicetify hands out, so Vibify goes straight to Spotify's own parts and brings its own version of the rest.

const attempt = (f, other = null) => { try { return f() ?? other; } catch { return other; } };

/** One of Spotify's own parts, even if Spicetify's shortcut to it is missing. */
function part(S, name) {
  const P = S?.Platform;
  return attempt(() => P[name]) ?? attempt(() => P.Registry.resolve(Symbol.for(name)));
}

/** What Vibify can't work without, or the names of what's missing so far. */
export function link(S, page = globalThis) {
  const PlaylistAPI = part(S, 'PlaylistAPI'), RootlistAPI = part(S, 'RootlistAPI'), History = part(S, 'History'), origin = attempt(() => S.Player.origin) ?? part(S, 'PlayerAPI');
  const missing = Object.entries({ Spicetify: S, PlaylistAPI, RootlistAPI, History, Player: origin?.play }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) return { missing };
  const state = () => origin._state ?? attempt(() => origin.getState()) ?? {};
  return {
    missing,
    Platform: { PlaylistAPI, RootlistAPI, History, get PlaylistPermissionsAPI() { return part(S, 'PlaylistPermissionsAPI'); } },
    Player: {
      playUri: (uri, context = {}, options = {}) => origin.play({ uri }, context, options),
      getShuffle: () => !!state().shuffle, setShuffle: (on) => origin.setShuffle(on),
      pause: () => origin.pause(), resume: () => origin.resume(),
      get playing() { const s = state(); return !!s.item && !s.isPaused; },
      get item() { return state().item?.uri; },
      get context() { return state().context?.uri ?? attempt(() => S.Player.data.context.uri); },
    },
    LocalStorage: {
      get: (k) => attempt(() => page.localStorage.getItem(k)) ?? attempt(() => S.LocalStorage.get(k)),
      set: (k, v) => attempt(() => page.localStorage.setItem(k, v)), remove: (k) => attempt(() => page.localStorage.removeItem(k)),
    },
  };
}

/** Waits for Spotify to finish loading. If something never turns up, `stuck` is told what, and the wait goes on. */
export async function linked(stuck, { every = 200, patience = 45000, now = Date.now } = {}) {
  for (const start = now(), told = { yet: false }; ; ) {
    const l = link(globalThis.Spicetify);
    if (!l.missing.length && globalThis.document?.body) return l;
    if (!told.yet && now() - start > patience) { told.yet = true; stuck(l.missing); }
    await new Promise((done) => setTimeout(done, every));
  }
}

/**
 * Calls `f` whenever the page or the music changes. The events are only for speed: Spicetify stops telling add-ons about
 * a new song as soon as one of them crashes, so this also looks for itself.
 */
export function watch(S, l, f, every = 600) {
  let before = '';
  const look = () => {
    const now = attempt(() => [l.Platform.History.location?.pathname, l.Player.context, l.Player.playing, l.Player.getShuffle()].join('|'), '');
    if (now !== before) { before = now; try { f(); } catch (e) { console.error('[Vibify]', e); } }
  };
  attempt(() => l.Platform.History.listen(() => setTimeout(look)));
  for (const name of ['songchange', 'onplaypause']) attempt(() => S.Player.addEventListener(name, () => setTimeout(look)));
  const timer = setInterval(look, every);
  look();
  return () => clearInterval(timer);
}

/** This used to be called Dividers, and older copies still carry that name. */
const COPIES = '#vibify-addon, #dividers-addon';

/** Puts Vibify's own layer on the page, out of reach of themes, and puts it back if something clears it away. */
export function layer(version) {
  // Only one copy at a time. An older one left behind goes.
  for (const old of document.querySelectorAll(COPIES)) old.remove();
  const host = document.createElement('div');
  host.id = 'vibify-addon';
  host.dataset.version = version;
  const hold = () => { for (const [k, v] of [['all', 'initial'], ['display', 'block'], ['position', 'static'], ['visibility', 'visible'], ['opacity', '1'], ['pointer-events', 'auto']]) host.style.setProperty(k, v, 'important'); };
  hold();
  // Beside the page's body rather than in it, where themes and add-ons do their work.
  document.documentElement.append(host);
  let left = 50;
  new MutationObserver(() => { if (!host.isConnected && left-- > 0) document.documentElement.append(host); }).observe(document.documentElement, { childList: true });
  // An older Vibify can still be loaded next to this one. Two bars on top of each other would be no use to anyone.
  setInterval(() => { for (const other of document.querySelectorAll(COPIES)) if (other !== host) other.remove(); }, 500);
  // Typing a name must not trigger shortcuts from Spotify or other add-ons, like space for pause.
  for (const type of ['keydown', 'keypress', 'keyup']) host.addEventListener(type, (e) => e.stopPropagation());
  return { host, root: host.attachShadow({ mode: 'open' }) };
}

/** The right-click item and the button at the top. Nice to have, so Vibify works without them. */
export function extras(S, { move, canMove, open, icon }) {
  let menu = false, top = false, tries = 0;
  const go = () => {
    if (!menu) menu = attempt(() => { new S.ContextMenu.Item('Sections', (uris) => move([...uris]), (uris) => attempt(() => canMove([...uris]), false), icon).register(); return true; }, false);
    if (!top) top = attempt(() => { new S.Topbar.Button('Vibify', icon, open); return true; }, false);
    if ((!menu || !top) && tries++ < 60) setTimeout(go, 1000);
  };
  go();
}
