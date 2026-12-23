// Tries the phone app at Samsung screen sizes, with a pretend Spotify. Run: node test/phone.mjs [folder for pictures]
import { chromium, devices } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const out = process.argv[2], server = spawn(process.execPath, ['test/serve.js'], { cwd: new URL('../', import.meta.url) });
await new Promise((r) => server.stdout.once('data', r)); if (out) mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' }), URL_ = 'http://127.0.0.1:4173/phone/';
let failed = 0;
const PHONES = ['Galaxy S24', 'Galaxy A55', 'Galaxy S8', 'Galaxy Z Flip 7', 'Galaxy Z Fold 7', 'Galaxy Z Fold 7 Cover', 'Galaxy Tab S9', 'Galaxy S24 landscape'];
async function open(name, query = '?demo') { const { defaultBrowserType, ...device } = devices[name], c = await b.newContext(device), p = await c.newPage(); p.setDefaultTimeout(6000); p.bad = []; p.on('pageerror', (e) => p.bad.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') p.bad.push(m.text()); }); await p.goto(URL_ + query); return p; }
/** Four at a time, so the whole lot takes well under a minute. */
const jobs = [], check = (name, run) => { jobs.push([name, run]); };
async function attempt([name, run]) { try { await run(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n     ', String(e.stack).split('\n').filter((x) => /rror|expect|waiting for|intercept|phone\.mjs:\d+/.test(x)).slice(0, 4).join('\n      ')); } }
const list = (p, name) => p.evaluate((n) => fake.state.lists.find((x) => x.name.startsWith(n))?.uris ?? null, name), soon = async (f, want) => { for (let i = 0; i < 60; i++) { if (JSON.stringify(await f()) === JSON.stringify(want)) return; await new Promise((r) => setTimeout(r, 50)); } assert.deepEqual(await f(), want); };
const songs = (p) => p.getByRole('group', { name: 'Songs' }).getByRole('checkbox'), put = async (p, to) => { await p.getByRole('button', { name: 'Put in' }).tap(); await p.getByRole('dialog').getByRole('button', { name: new RegExp(`^${to}`) }).tap(); await p.getByRole('dialog').waitFor({ state: 'detached' }); };
async function build(p) {
  await p.getByRole('link', { name: /Everything I like/ }).tap(); await p.getByRole('button', { name: 'Make sections' }).tap();
  for (const n of ['Punk', 'Rock', 'Joke']) { await p.getByRole('textbox', { name: 'Section name' }).fill(n); await p.keyboard.press('Enter'); }
  await p.getByRole('button', { name: 'Make 3 sections' }).tap(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  for (const [artist, n] of [['Paper Lanterns', 'Punk'], ['Nova Kite', 'Rock'], ['Coldwater', 'Joke']]) { await p.getByRole('searchbox').fill(artist); await p.getByRole('button', { name: /^Tick these/ }).tap(); await put(p, n); }
  await p.getByRole('searchbox').fill('');
}
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const name of PHONES) check(`${name}: make sections, tick songs, play punk and rock without joke`, async () => {
  const p = await open(name), shot = async (n) => { if (out) { await p.waitForTimeout(350); await p.screenshot({ path: `${out}/${name.replace(/ /g, '-')}-${n}.png` }); } };
  await p.getByRole('link', { name: /Everything I like/ }).waitFor(); await shot('1-playlists'); await build(p); const punk = await list(p, 'Punk'), rock = await list(p, 'Rock'); assert.ok(punk.length > 3 && rock.length > 3);
  await p.getByRole('checkbox', { name: 'Tick Punk' }).tap(); await p.getByRole('checkbox', { name: 'Tick Rock' }).tap(); await p.getByRole('button', { name: 'Play Punk + Rock' }).tap(); await p.getByRole('button', { name: 'Pause Punk + Rock' }).waitFor();
  assert.deepEqual([...await list(p, 'Mix')].sort(), [...punk, ...rock].sort()); assert.equal(await p.evaluate(() => fake.state.player.shuffle_state), true); await p.locator('#toast').waitFor({ state: 'detached', timeout: 9000 }); await shot('2-playing');
  await songs(p).nth(1).tap(); await songs(p).nth(2).tap(); await shot('3-ticked'); await p.getByRole('button', { name: 'Put in' }).tap(); await shot('4-put-in');
  assert.ok(await fits(p) <= 0, 'no sideways scrolling'); await p.goBack(); await p.getByRole('dialog').waitFor({ state: 'detached' }); assert.match(p.url(), /#\/p\//, 'back only closed the sheet');
  // Everything that's pressed is big enough for a thumb.
  const small = await p.evaluate(() => [...document.querySelectorAll('button, a')].filter((e) => e.offsetParent && !e.closest('[inert]')).map((e) => [e.getAttribute('aria-label') ?? e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.width < 40 || r.height < 40)).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`)); assert.deepEqual(small, []); assert.deepEqual(p.bad, []); await p.context().close();
});
check('press, hold and slide ticks a run of songs, and a plain swipe only scrolls', async () => {
  const p = await open('Galaxy S24'); await build(p); await songs(p).first().scrollIntoViewIfNeeded(); await p.evaluate(() => scrollTo(0, 400)); await p.waitForTimeout(200);
  const cdp = await p.context().newCDPSession(p), touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 150, y }] }), row = (await p.evaluate(() => [...document.querySelectorAll('.song')].map((e) => e.getBoundingClientRect()).filter((r) => r.top > 230).map((r) => r.top + r.height / 2)))[0], ticks = () => p.evaluate(() => document.querySelectorAll('.song[aria-checked=true]').length);
  await touch('touchStart', row); await p.waitForTimeout(480); for (let i = 1; i <= 12; i++) await touch('touchMove', row + i * 17); await touch('touchEnd'); assert.equal(await ticks(), 4); await p.getByRole('button', { name: 'Untick all songs' }).tap(); assert.equal(await ticks(), 0);
  const top = await p.evaluate(() => scrollY); await touch('touchStart', row + 200); for (let i = 1; i <= 10; i++) { await touch('touchMove', row + 200 - i * 18); await p.waitForTimeout(16); } await touch('touchEnd'); await p.waitForTimeout(400); assert.equal(await ticks(), 0); assert.ok((await p.evaluate(() => scrollY)) > top); assert.deepEqual(p.bad, []);
});
check('undo, take out, rename, delete, and it is all there after opening again', async () => {
  const p = await open('Galaxy S24'); await build(p); const n = (await list(p, 'Rock')).length; await songs(p).nth(0).tap(); await put(p, 'Rock').catch(() => {}); await p.getByRole('button', { name: 'Undo' }).tap(); await soon(async () => (await list(p, 'Rock')).length, n);
  await p.getByRole('button', { name: 'Edit sections' }).tap(); await p.getByRole('dialog').getByRole('button', { name: /^Joke/ }).tap(); await p.getByRole('button', { name: 'Rename' }).tap(); await p.getByRole('textbox', { name: 'Rename section' }).fill('Silly'); await p.getByRole('button', { name: 'Save' }).tap(); await soon(async () => !!(await list(p, 'Silly')), true);
  await p.getByRole('button', { name: 'Edit sections' }).tap(); await p.getByRole('dialog').getByRole('button', { name: /^Punk/ }).tap(); await p.getByRole('button', { name: 'Delete' }).tap(); await p.getByRole('dialog', { name: 'Delete Punk?' }).getByRole('button', { name: 'Delete' }).tap(); await soon(() => list(p, 'Punk'), null);
  await p.getByRole('link', { name: 'Back to your playlists' }).tap(); await p.getByText(/2 sections/).waitFor(); await p.getByRole('link', { name: /Everything I like/ }).tap(); assert.deepEqual(await p.locator('.card .name').allTextContents().then(async (x) => (x.length ? x : (await p.locator('.card .name').first().waitFor(), p.locator('.card .name').allTextContents()))), ['Rock', 'Silly', 'The rest']); assert.deepEqual(p.bad, []);
});
check("Spotify isn't open yet: says so, then plays by itself on coming back", async () => {
  const p = await open('Galaxy S24'); await build(p); await p.evaluate(() => { fake.state.keep = fake.state.devices; fake.state.devices = []; }); await p.getByRole('button', { name: 'Play just Punk' }).tap(); const link = p.getByRole('dialog', { name: 'Open Spotify' }).getByRole('link', { name: 'Open Spotify' }); assert.match(await link.getAttribute('href'), /^https:\/\/open\.spotify\.com\/playlist\/demolist/);
  await p.evaluate(() => { fake.state.devices = fake.state.keep; document.dispatchEvent(new Event('visibilitychange')); }); await p.getByRole('button', { name: 'Pause just Punk' }).waitFor(); assert.deepEqual(p.bad, []);
});
check('no Premium: offers to open the right songs in Spotify instead', async () => { const p = await open('Galaxy A55'); await build(p); await p.evaluate(() => { fake.state.free = true; }); await p.getByRole('checkbox', { name: 'Tick Punk' }).tap(); await p.getByRole('checkbox', { name: 'Tick Rock' }).tap(); await p.getByRole('button', { name: 'Play Punk + Rock' }).tap(); await p.getByText(/needs Spotify Premium/).waitFor(); assert.equal(await p.getByRole('link', { name: 'Open Spotify' }).getAttribute('href'), 'https://open.spotify.com/playlist/' + await p.evaluate(() => fake.state.lists.find((x) => x.name.startsWith('Mix')).id)); });
check('large text, the way Samsung settings can make it', async () => { const p = await open('Galaxy S24'); await p.addStyleTag({ content: 'html{font-size:150%}' }); await build(p); assert.ok(await fits(p) <= 0); if (out) { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/large-text.png` }); } });
check('before signing in: nothing is asked of Spotify, and the setup is explained', async () => { const p = await open('Galaxy S24', ''); await p.getByText("Vibify isn't connected to Spotify yet").tap(); await p.getByText('http://127.0.0.1:4173/phone/').waitFor(); if (out) await p.screenshot({ path: `${out}/welcome.png` }); assert.deepEqual(p.bad, []); });
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await attempt(jobs.shift()); }));
await b.close(); server.kill(); console.log(failed ? `${failed} failed` : 'all fine'); process.exit(failed ? 1 : 0);
