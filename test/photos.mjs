// Photographs the add-on on the practice page. Run: node test/photos.mjs <folder for the pictures> [Spotify's fonts folder]
import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
const [, , out, fonts] = process.argv, server = spawn(process.execPath, ['test/serve.js'], { cwd: new URL('../', import.meta.url) });
mkdirSync(out, { recursive: true }); await new Promise((r) => server.stdout.once('data', r));
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage({ viewport: { width: 1280, height: 800 } });
if (fonts) await p.route('**/practice-font/*', (r) => r.fulfill({ body: readFileSync(`${fonts}/${r.request().url().split('/').pop()}`), contentType: 'font/woff2' }));
await p.goto('http://127.0.0.1:4173/test/inside.html');
if (fonts) await p.addStyleTag({ content: `@font-face{font-family:SpotifyMixUI;font-weight:400;src:url(/practice-font/SpotifyMixUI-Regular.woff2)}@font-face{font-family:SpotifyMixUI;font-weight:700;src:url(/practice-font/SpotifyMixUI-Bold.woff2)}@font-face{font-family:SpotifyMixUITitle;font-weight:700;src:url(/practice-font/SpotifyMixUITitle-Bold.woff2)}body{font-family:SpotifyMixUI!important}` });
const shot = async (n) => { await p.waitForTimeout(450); await p.screenshot({ path: `${out}/${n}.png` }); };
await p.getByRole('button', { name: 'Make sections' }).waitFor(); await p.evaluate(() => document.fonts.load('700 14px SpotifyMixUITitle')); await shot('1-first');
await p.getByRole('button', { name: 'Make sections' }).click(); for (const n of ['Punk', 'Rock', 'Joke']) { await p.getByRole('textbox', { name: 'Section name' }).fill(n); await p.keyboard.press('Enter'); } await shot('2-names');
await p.getByRole('button', { name: 'Make 3 sections' }).click(); const w = p.getByRole('dialog', { name: 'Sort songs' }); await w.waitFor();
for (const [a, n] of [['Metallica', 'Punk'], ['Queen', 'Rock'], ['Drake', 'Joke']]) { await w.getByRole('searchbox').fill(a); await w.getByRole('button', { name: /^Tick these/ }).click(); await w.getByRole('button', { name: 'Put in ' + n }).click(); }
await w.getByRole('searchbox').fill(''); const rows = w.getByRole('group', { name: 'Songs' }).getByRole('checkbox'); await rows.nth(2).click(); await rows.nth(5).click({ modifiers: ['Shift'] }); await p.waitForTimeout(4500); await shot('3-sort'); await w.getByRole('button', { name: 'Done' }).click();
await p.getByRole('checkbox', { name: 'Tick Punk' }).click(); await p.getByRole('checkbox', { name: 'Tick Rock' }).click(); await p.getByRole('button', { name: 'Play Punk and Rock' }).click(); await p.mouse.move(600, 200); await p.waitForTimeout(700); await shot('4-bar');
await p.getByRole('button', { name: 'Edit sections' }).click(); await shot('5-edit'); await p.getByRole('button', { name: 'Done' }).click(); await p.setViewportSize({ width: 900, height: 600 }); await shot('6-narrow');
await b.close(); server.kill();
