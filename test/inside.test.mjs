// Checks the version that runs inside Spotify, against a pretend Spotify app. Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { Library, Divided } from '../src/sections.js';
import { insideApi, playInside } from '../src/inside-api.js';
import { fakeSpicetify } from './fake-inside.js';

async function open(id = 'mainplaylist1') {
  const fake = fakeSpicetify(), api = insideApi(fake.S.Platform, { settle: 0 });
  const load = async () => { const lib = new Library(api); await lib.playlists(); const main = await fake.S.Platform.PlaylistAPI.getMetadata('spotify:playlist:' + id); const d = new Divided(lib, { id, name: main.name, uri: main.uri }); d.folder = main.name + ' (sections)'; await d.load(); return d; };
  return { fake, api, load, d: await load() };
}

test('sections work inside Spotify and land in one folder', async () => {
  const { fake, d, load } = await open(), before = fake.find(d.uri).rows.map((r) => r.uid);
  const a = await d.add('Gym', d.order.slice(0, 20)), b = await d.add('Chill', d.order.slice(20, 25));
  await d.rename(b, 'Late night'); await d.setShuffle(a, false); await d.shift(b, -1);
  await d.put(a.uris.slice(0, 3), b.id, new Map([[a.id, a.uris.slice(0, 3)]]));
  const again = await load();
  assert.deepEqual(again.sections.map((s) => [s.name, s.shuffle, s.uris.length]), [['Late night', true, 8], ['Gym', false, 17]]);
  assert.deepEqual(fake.root.items.filter((i) => i.type === 'folder').map((f) => [f.name, f.items.length]), [['Everything I like (sections)', 2]]);
  assert.deepEqual(fake.find(d.uri).rows.map((r) => r.uid), before, 'the original is untouched');
  await again.remove(again.sections[0]); assert.equal((await load()).sections.length, 1);
  const last = await load(); await last.remove(last.sections[0]); assert.equal(fake.root.items.some((i) => i.type === 'folder'), false, 'no empty folder left behind');
});

test("someone else's playlist can be divided too", async () => {
  const { d, load } = await open('friendslist01');
  await d.add('Mine now', d.order.slice(0, 4)); assert.equal((await load()).sections[0].uris.length, 4);
});

test('renaming keeps the tag, so a section is not forgotten', async () => {
  const { fake, d } = await open(), a = await d.add('A', d.order.slice(0, 3));
  await d.rename(a, 'B'); assert.match(fake.find(a.uri).description, /vibify-mainplaylist1-1-s/); assert.equal(fake.find(a.uri).name, 'B \u00B7 Everything I like');
});

test('playing: shuffle follows the section, and a mix can be rewritten', async () => {
  const { fake, d } = await open(), a = await d.add('A', d.order.slice(0, 12)), b = await d.add('B', d.order.slice(12, 20));
  await d.setShuffle(a, false);
  await playInside(fake.S, await d.prepare([a.id], 'mix'), a.uris); assert.deepEqual([fake.player.context, fake.player.shuffle, fake.player.first], [a.uri, false, a.uris[0]]);
  let what = await d.prepare([a.id, b.id], 'order'); assert.deepEqual(fake.find(what.uri).rows.slice(0, 12).map((r) => r.uri), a.uris);
  what = await d.prepare([b.id, null], 'mix'); assert.equal(fake.find(what.uri).rows.length, d.order.length - 12);
  await playInside(fake.S, what, fake.find(what.uri).rows.map((r) => r.uri)); assert.equal(fake.player.shuffle, true);
});
