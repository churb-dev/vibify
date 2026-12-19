// Tries the Spotify add-on in a real browser next to badly behaved add-ons and themes. Run: node test/browser.mjs [an older build]
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url), server = spawn(process.execPath, ['test/serve.js'], { cwd: root }), old = process.argv[2] && readFileSync(process.argv[2], 'utf8');
await new Promise((r) => server.stdout.once('data', r));
const b = await chromium.launch({ channel: 'chrome' });
let failed = 0;

/** Opens the practice page. `before` runs once the pretend Spotify is there and before Vibify starts. */
async function open({ before, css, size = [1280, 800] } = {}) {
  const c = await b.newContext({ viewport: { width: size[0], height: size[1] } }), p = await c.newPage();
  p.errors = []; p.on('pageerror', (e) => p.errors.push(String(e)));
  // No real lookups: every artist gets a made-up answer.
  await p.route(/musicbrainz|listenbrainz/, (r) => r.fulfill({ json: r.request().url().includes('musicbrainz') ? { urls: [] } : [] }));
  if (before) await p.addInitScript(`window.practiceBefore = ${before};`);
  await p.goto('http://127.0.0.1:4173/test/inside.html');
  if (css) await p.addStyleTag({ content: css });
  return p;
}
const dock = (p) => p.locator('#vibify-addon .dock'), cards = (p) => p.locator('#vibify-addon .card .name');
/** Makes punk, rock and joke by hand, then ticks songs and puts them in. */
async function divide(p) {
  await p.getByRole('button', { name: 'Make sections' }).click(); for (const n of ['Punk', 'Rock', 'Joke']) { await p.getByRole('textbox', { name: 'Section name' }).fill(n); await p.keyboard.press('Enter'); }
  await p.getByRole('button', { name: 'Make 3 sections' }).click(); const w = p.getByRole('dialog', { name: 'Sort songs' }); await w.waitFor();
  for (const [artist, n] of [['Metallica', 'Punk'], ['Queen', 'Rock'], ['Drake', 'Joke']]) { await w.getByRole('searchbox').fill(artist); await w.getByRole('button', { name: /^Tick these/ }).click(); await w.getByRole('button', { name: 'Put in ' + n }).click(); }
  await w.getByRole('button', { name: 'Done' }).click(); await cards(p).first().waitFor();
}
const bar = (p) => p.locator('#bar').textContent();
async function works(p) {
  await dock(p).waitFor(); await divide(p); const name = await cards(p).first().textContent();
  await p.locator('#vibify-addon .card .main').first().click(); await p.waitForFunction((n) => document.querySelector('#bar').textContent.includes(`from ${n}`), name);
  await p.locator('#vibify-addon .card.on').waitFor({ timeout: 3000 }); assert.equal(await p.locator('#vibify-addon .card.on .name').textContent(), name);
  const box = await dock(p).boundingBox(); assert.ok(box.width > 500 && box.height === 72 && box.y > 400, JSON.stringify(box));
}
async function check(name, run) { try { await run(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n     ', String(e.stack).split('\n').filter((x) => /element|intercept|Error|rror:/.test(x)).slice(0, 14).join('\n      ')); } }

await check('on its own: divide, play, pause, edit, move, delete', async () => {
  const p = await open(); await works(p);
  await p.locator('#vibify-addon .card .main').first().click(); await p.locator('#vibify-addon .card.on:not(.live)').waitFor(); await p.locator('#vibify-addon .card .main').first().click(); await p.locator('#vibify-addon .card.live').waitFor();
  await p.locator('#vibify-addon .card').nth(1).click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Rename' }).click(); await p.getByRole('textbox', { name: 'Rename section' }).fill('Night drive'); await p.keyboard.press('Enter'); await p.waitForFunction(() => [...document.querySelector('#vibify-addon').shadowRoot.querySelectorAll('.card .name')].some((e) => e.textContent === 'Night drive'));
  await p.getByRole('button', { name: 'More for Night drive' }).click(); await p.getByRole('menuitem', { name: 'Move left' }).click(); assert.equal(await cards(p).first().textContent(), 'Night drive');
  await p.getByRole('button', { name: 'More for Night drive' }).click(); await p.getByRole('menuitem', { name: 'Turn shuffle off' }).click(); await p.locator('#vibify-addon .card').first().locator('.main').click(); await p.waitForFunction(() => /Night drive.*shuffle off/.test(document.querySelector('#bar').textContent));
  await p.getByRole('button', { name: 'More for Night drive' }).click(); await p.getByRole('menuitem', { name: 'Delete' }).click(); await p.getByRole('button', { name: 'Delete', exact: true }).click(); await p.waitForTimeout(200); assert.ok(!(await cards(p).allTextContents()).includes('Night drive'));
  assert.ok(await p.evaluate(() => fake.blocked.length === 3), 'sections are made private'); assert.deepEqual(p.errors, []);
});
const inMix = (p) => p.evaluate(() => { const id = fake.S.Player.origin._state.context.uri; return [fake.find(id).name, [...new Set(fake.find(id).rows.map((r) => r.artists[0].name))].sort().join()]; });
await check('punk and rock together, without joke', async () => {
  const p = await open(); await dock(p).waitFor(); await divide(p);
  await p.getByRole('checkbox', { name: 'Tick Punk' }).click(); await p.getByRole('checkbox', { name: 'Tick Rock' }).click(); assert.equal(await p.locator('#vibify-addon .picked-names b').textContent(), 'Punk + Rock');
  await p.getByRole('button', { name: 'Play Punk and Rock' }).click(); await p.waitForFunction(() => /from Mix.*shuffle on/.test(document.querySelector('#bar').textContent)); assert.equal((await inMix(p))[1], 'Metallica,Queen');
  await p.waitForTimeout(800); assert.deepEqual(await p.locator('#vibify-addon .card.on .name').allTextContents(), ['Punk', 'Rock']);
  await p.getByRole('button', { name: 'Shuffle is on for Punk and Rock' }).click(); await p.waitForFunction(() => /Metallica.*from Mix.*shuffle off/.test(document.querySelector('#bar').textContent));
  await p.getByRole('button', { name: 'Untick all' }).click(); await p.getByRole('button', { name: 'Play everything' }).click(); await p.waitForFunction(() => /from Everything I like, shuffle off/.test(document.querySelector('#bar').textContent)); assert.deepEqual(p.errors, []);
});
await check('nothing is sorted by itself, and nothing is looked up', async () => {
  const p = await open(), asked = []; p.on('request', (r) => { if (!/127\.0\.0\.1|^data:/.test(r.url())) asked.push(r.url()); }); await dock(p).waitFor(); await p.getByRole('button', { name: 'Make sections' }).click(); await p.getByRole('textbox', { name: 'Section name' }).fill('Punk'); await p.getByRole('button', { name: 'Make section', exact: true }).click(); await p.getByRole('dialog', { name: 'Sort songs' }).waitFor();
  assert.deepEqual(await p.evaluate(() => fake.flat().filter((x) => x.name.startsWith('Punk')).map((x) => x.rows.length)), [0]); assert.deepEqual(asked, []);
});
await check('ticking many songs: Shift for a run, across searches, and taking some out again', async () => {
  const p = await open(); await dock(p).waitFor(); await divide(p); const rows = (w) => w.getByRole('group', { name: 'Songs' }).getByRole('checkbox'), size = (n) => p.evaluate((n) => fake.flat().find((x) => x.name.startsWith(n)).rows.length, n);
  await p.getByRole('button', { name: 'Sort songs into sections' }).click(); const w = p.getByRole('dialog', { name: 'Sort songs' }), before = await size('Rock'); await w.getByRole('checkbox', { name: 'Only songs not in a section' }).click();
  await rows(w).nth(2).click(); await rows(w).nth(9).click({ modifiers: ['Shift'] }); await w.getByText('Put 8 ticked songs in').waitFor(); await rows(w).nth(4).click(); await w.getByRole('searchbox').fill('avicii'); await rows(w).first().click(); await w.getByText('Put 8 ticked songs in').waitFor();
  await w.getByRole('button', { name: 'Put in Rock' }).click(); await expect8(); async function expect8() { for (let i = 0; i < 40 && (await size('Rock')) !== before + 8; i++) await p.waitForTimeout(50); assert.equal(await size('Rock'), before + 8); }
  assert.equal(await w.getByRole('button', { name: 'Put in Rock' }).isDisabled(), true); await w.getByRole('button', { name: 'Done' }).click();
  await p.getByRole('button', { name: 'More for Rock' }).click(); await p.getByRole('menuitem', { name: 'Choose songs' }).click(); const c = p.getByRole('dialog', { name: 'Songs for Rock' }); await c.getByRole('searchbox').fill('queen'); await c.getByRole('button', { name: /^Untick these/ }).click(); await c.getByRole('button', { name: 'Save' }).click(); await p.waitForTimeout(300); assert.equal(await size('Rock'), 8);
  // Songs picked in Spotify itself, then right-click.
  await p.evaluate(() => fake.S.menu[0].onClick(fake.songs.slice(0, 5).map((x) => x.uri))); const m = p.getByRole('dialog', { name: '5 songs' }); await m.getByRole('checkbox', { name: /Joke/ }).click(); await m.getByRole('button', { name: 'Done' }).click(); await p.waitForTimeout(300); assert.equal(await size('Joke'), 12); assert.deepEqual(p.errors, []);
});
await check('undo, drag to reorder, remembered ticks, the playing song, and songs added elsewhere', async () => {
  const p = await open(); await dock(p).waitFor(); await divide(p); const size = (n) => p.evaluate((n) => fake.flat().find((x) => x.name.startsWith(n + ' '))?.rows.length ?? null, n), soon = async (f, want) => { for (let i = 0; i < 60; i++) { if (JSON.stringify(await f()) === JSON.stringify(want)) return; await p.waitForTimeout(50); } assert.deepEqual(await f(), want); };
  await p.getByRole('button', { name: 'More for Rock' }).click(); await p.getByRole('menuitem', { name: 'Delete' }).click(); await p.getByRole('button', { name: 'Delete', exact: true }).click(); await soon(() => size('Rock'), null); await p.getByRole('button', { name: 'Undo' }).click(); await soon(() => size('Rock'), 4); await soon(() => cards(p).allTextContents(), ['Punk', 'Rock', 'Joke', 'The rest']);
  await p.locator('#vibify-addon .card').nth(0).dragTo(p.locator('#vibify-addon .card').nth(2)); await soon(() => cards(p).allTextContents(), ['Rock', 'Joke', 'Punk', 'The rest']);
  await p.getByRole('checkbox', { name: 'Tick Punk' }).click(); await p.evaluate(() => fake.S.Platform.History.push('/search')); await dock(p).waitFor({ state: 'hidden' }); await p.evaluate(() => fake.S.Platform.History.push('/playlist/mainplaylist1')); await dock(p).waitFor(); assert.equal(await p.getByRole('checkbox', { name: 'Tick Punk' }).getAttribute('aria-checked'), 'true');
  await p.getByRole('button', { name: 'Play Punk', exact: true }).click(); await p.getByRole('button', { name: 'Pause Punk', exact: true }).waitFor(); await p.getByRole('button', { name: 'More for Joke' }).click(); await p.getByRole('menuitem', { name: 'Add the playing song' }).click(); await soon(() => size('Joke'), 8); await p.getByRole('button', { name: 'Undo' }).click(); await soon(() => size('Joke'), 7);
  const rest = await p.locator('#vibify-addon .card').last().locator('.under').textContent(); await p.evaluate(() => { const m = fake.find('spotify:playlist:mainplaylist1'); m.rows.push({ ...m.rows[0], uri: 'spotify:track:brandnew', uid: 'new' }); }); await p.waitForTimeout(16500); assert.notEqual(await p.locator('#vibify-addon .card').last().locator('.under').textContent(), rest); assert.deepEqual(p.errors, []);
});
await check('sections made by the old Dividers still show', async () => { const p = await open({ before: `(S) => { window.early = (async () => { const u = await S.Platform.RootlistAPI.createPlaylist('Gym \u00B7 Everything I like', {}); await S.Platform.PlaylistAPI.setAttributes(u, { name: 'Gym \u00B7 Everything I like', description: 'Made with Dividers (dividers-mainplaylist1-1-s)' }); await S.Platform.PlaylistAPI.add(u, [fake.songs[0].uri], {}); })(); }` }); await p.evaluate(() => early); await p.reload(); await p.evaluate(() => early); await p.evaluate(() => { fake.S.Platform.History.push('/search'); }); await p.waitForTimeout(300); await p.evaluate(() => { fake.S.Platform.History.push('/playlist/mainplaylist1'); }); await cards(p).first().waitFor(); assert.equal(await cards(p).first().textContent(), 'Gym'); });
await check('another add-on crashes whenever the song changes', async () => { const p = await open({ before: `(S) => S.Player.addEventListener('songchange', () => { throw new Error('someone else broke'); })` }); await works(p); });
await check('a theme that repaints and hides everything', async () => {
  const p = await open({ css: `* { font-family: "Comic Sans MS" !important; background: crimson !important; transform: rotate(3deg) !important; } html > div, body > div:last-child, #vibify-addon { display: none !important; opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; filter: invert(1) !important; } :root { --green: red; --raised: red; --text: "Comic Sans MS"; --encore-body-font-stack: "Comic Sans MS"; }` });
  await dock(p).waitFor(); const look = await dock(p).evaluate((e) => { const s = getComputedStyle(e), g = getComputedStyle(e.querySelector('.go-all')); return [s.backgroundColor, g.backgroundColor, /Comic/.test(s.fontFamily)]; }); assert.deepEqual(look, ['rgb(31, 31, 31)', 'rgb(30, 215, 96)', false]);
  await p.getByRole('button', { name: 'Make sections' }).click({ timeout: 3000 }); await p.getByRole('textbox', { name: 'Section name' }).fill('Punk', { timeout: 3000 });
});
await check('add-ons that took over the player buttons', async () => { const p = await open({ before: `(S) => { S.Player.playUri = S.Player.setShuffle = S.Player.getShuffle = () => { throw new Error('taken over'); }; Object.defineProperty(S.Player, 'data', { get() { throw new Error('gone'); } }); }` }); await works(p); });
await check('Spicetify is missing its menus, messages and storage', async () => { const p = await open({ before: `(S) => { delete S.ContextMenu; delete S.showNotification; delete S.LocalStorage; S.Topbar = { get Button() { throw new Error('no'); } }; }` }); await works(p); });
await check("Spotify's parts turn up late, and only in its own list", async () => { const p = await open({ before: `(S) => { const { PlaylistAPI, RootlistAPI } = S.Platform; delete S.Platform.PlaylistAPI; delete S.Platform.RootlistAPI; setTimeout(() => { S.Platform.Registry = { resolve: (k) => ({ PlaylistAPI, RootlistAPI })[k.description] }; }, 1500); }` }); await works(p); });
await check('something keeps clearing strange things off the page', async () => { const p = await open({ before: `() => { setInterval(() => { if ((window.swept ??= 0) < 5) for (const e of document.querySelectorAll('#vibify-addon')) { e.remove(); window.swept++; } }, 300); }` }); await works(p); assert.ok(await p.evaluate(() => window.swept > 1)); });
await check('a full-screen add-on gets the screen to itself', async () => { const p = await open(); await dock(p).waitFor(); await p.evaluate(() => document.body.classList.add('fad-activated')); await dock(p).waitFor({ state: 'hidden' }); await p.evaluate(() => document.body.classList.remove('fad-activated')); await dock(p).waitFor(); });
await check('something Vibify needs never arrives: it says so', async () => { const c = await b.newContext(), p = await c.newPage(); await p.clock.install(); await p.addInitScript(`window.practiceBefore = (S) => { delete S.Platform.RootlistAPI; };`); await p.goto('http://127.0.0.1:4173/test/inside.html'); await p.waitForTimeout(500); for (let i = 0; i < 12; i++) await p.clock.runFor(5000); assert.match(await p.locator('#vibify-addon .toast').textContent(), /can't start.*RootlistAPI/); });
if (old) await check('the old Dividers is still loaded too', async () => { const p = await open(); await dock(p).waitFor(); await p.addScriptTag({ content: old }); await p.waitForTimeout(800); assert.equal(await p.locator('#vibify-addon').count(), 1); assert.equal(await p.evaluate(() => document.querySelector('#vibify-addon').dataset.version), '3.0'); await works(p); });
for (const size of [[1920, 1080], [900, 600]]) await check(`fits a ${size.join(' by ')} window`, async () => { const p = await open({ size }); await dock(p).waitFor(); await divide(p); const d = await dock(p).boundingBox(), v = await p.locator('#view').boundingBox(); assert.ok(d.x >= v.x && d.x + d.width <= v.x + v.width && d.y + d.height <= v.y + v.height, JSON.stringify([d, v])); });
await b.close(); server.kill(); console.log(failed ? `${failed} failed` : 'all fine'); process.exit(failed ? 1 : 0);
