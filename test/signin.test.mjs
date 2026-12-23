// Checks signing in and talking to Spotify, with made-up replies. Run with: node --test
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const saved = new Map();
let calls = [], replies = [];
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
globalThis.location = { origin: 'https://example.com', pathname: '/vibify/phone/', search: '', hash: '#abc', assign(url) { this.went = new URL(url); } };
globalThis.history = { replaceState: (a, b, url) => { location.cleaned = url; location.search = ''; } };
globalThis.fetch = async (url, options) => { calls.push({ url, ...options }); const [status, json, headers] = replies.shift(); return new Response(status === 204 ? null : JSON.stringify(json), { status, headers }); };
const spotify = await import('../phone/spotify.js');
const put = (k, v) => saved.set('vibify.' + k, JSON.stringify(v)), get = (k) => JSON.parse(saved.get('vibify.' + k) ?? 'null');
const good = { access_token: 'A2', refresh_token: 'R2', expires_in: 3600 };

beforeEach(() => { saved.clear(); calls = []; replies = []; location.search = ''; put('client', 'c'.repeat(32)); });

test('signing in: sends a proper request and finishes it', async () => {
  await spotify.signIn();
  const q = location.went.searchParams, login = get('login');
  assert.equal(location.went.origin, 'https://accounts.spotify.com'); assert.equal(q.get('redirect_uri'), 'https://example.com/vibify/phone/'); assert.equal(q.get('code_challenge_method'), 'S256');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(login.verifier))).toString('base64url');
  assert.equal(q.get('code_challenge'), hash); assert.ok(login.verifier.length >= 43);
  location.search = '?code=XYZ&state=' + encodeURIComponent(login.state); replies = [[200, good]];
  await spotify.finishSignIn();
  assert.equal(calls[0].body.get('code_verifier'), login.verifier); assert.equal(get('token').access, 'A2');
  assert.equal(location.cleaned, 'https://example.com/vibify/phone/#abc', 'the code is taken out of the address'); assert.equal(get('login'), null);
});

test('a sign-in this browser did not start is refused', async () => {
  location.search = '?code=XYZ&state=forged';
  await assert.rejects(spotify.finishSignIn(), /old/); assert.equal(calls.length, 0);
});

test('an expired sign-in renews itself and keeps the new refresh token', async () => {
  put('token', { access: 'A1', refresh: 'R1', until: 0 }); replies = [[200, good], [200, { id: 'me' }], [200, { id: 'me' }]];
  assert.deepEqual(await spotify.api('GET', '/me'), { id: 'me' }); await spotify.api('GET', '/me');
  assert.equal(calls.length, 3); assert.equal(calls[0].body.get('refresh_token'), 'R1'); assert.equal(get('token').refresh, 'R2'); assert.equal(calls[1].headers.Authorization, 'Bearer A2');
});

test('keeps the old refresh token when Spotify sends none', async () => {
  put('token', { access: 'A1', refresh: 'R1', until: 0 }); replies = [[200, { access_token: 'A2', expires_in: 3600 }], [204]];
  await spotify.api('GET', '/me'); assert.equal(get('token').refresh, 'R1');
});

test('after six months it asks to sign in again', async () => {
  put('token', { access: 'A1', refresh: 'R1', until: 0 }); replies = [[400, { error: 'invalid_grant' }]];
  await assert.rejects(spotify.api('GET', '/me'), { status: 401 }); assert.equal(spotify.signedIn(), false);
});

test('waits when told to slow down, and stops when the quota is gone', async () => {
  put('token', { access: 'A1', refresh: 'R1', until: Date.now() + 1e7 });
  replies = [[429, {}, { 'Retry-After': '1' }], [200, { ok: 1 }]]; assert.deepEqual(await spotify.api('GET', '/me'), { ok: 1 });
  replies = [[429, { error: { message: 'x', reason: 'QUOTA_EXCEEDED' } }]]; await assert.rejects(spotify.api('GET', '/me'), /limiting/);
});

test('passes on why Spotify said no', async () => {
  put('token', { access: 'A1', refresh: 'R1', until: Date.now() + 1e7 }); replies = [[403, { error: { message: 'Premium required', reason: 'PREMIUM_REQUIRED' } }]];
  await assert.rejects(spotify.api('PUT', '/me/player/play', {}), { status: 403, reason: 'PREMIUM_REQUIRED' });
});
