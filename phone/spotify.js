// Signing in and talking to Spotify. There is no server: the browser talks to Spotify directly,
// and the sign-in stays in this browser.
import { CLIENT_ID } from './config.js';

const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public user-read-playback-state user-modify-playback-state';
const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const store = {
  get: (k) => JSON.parse(localStorage.getItem('vibify.' + k) ?? 'null'),
  set: (k, v) => localStorage.setItem('vibify.' + k, JSON.stringify(v)),
  drop: (k) => localStorage.removeItem('vibify.' + k),
};

export class SpotifyError extends Error {
  constructor(status, message, reason) { super(message); this.status = status; this.reason = reason; }
}

export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
export const clientId = () => CLIENT_ID || store.get('client') || '';
export const setClientId = (id) => store.set('client', id);
export const signedIn = () => !!store.get('token');
export const signOut = () => store.drop('token');

const base64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => base64(crypto.getRandomValues(new Uint8Array(n)));

export async function signIn() {
  const verifier = random(48), state = random(16);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  store.set('login', { verifier, state, back: location.hash });
  location.assign(`${ACCOUNTS}/authorize?` + new URLSearchParams({
    client_id: clientId(), response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES, state,
    code_challenge_method: 'S256', code_challenge: base64(new Uint8Array(hash)),
  }));
}

/** Finishes signing in when Spotify sends the person back here. */
export async function finishSignIn() {
  const back = new URLSearchParams(location.search);
  if (!back.has('code') && !back.has('error')) return;
  const login = store.get('login');
  store.drop('login');
  history.replaceState(null, '', redirectUri() + (login?.back ?? ''));
  if (back.has('error')) throw new SpotifyError(0, back.get('error') === 'access_denied' ? 'Spotify sign-in was cancelled.' : 'Spotify said: ' + back.get('error'));
  if (!login || login.state !== back.get('state')) throw new SpotifyError(0, 'That sign-in link was old. Please sign in again.');
  await requestToken({ grant_type: 'authorization_code', code: back.get('code'), redirect_uri: redirectUri(), code_verifier: login.verifier });
}

async function requestToken(fields) {
  const r = await fetch(`${ACCOUNTS}/api/token`, { method: 'POST', body: new URLSearchParams({ client_id: clientId(), ...fields }) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 400 && fields.grant_type === 'refresh_token') { signOut(); throw new SpotifyError(401, 'Please sign in to Spotify again.'); }
    throw new SpotifyError(r.status, json.error_description || 'Spotify sign-in failed.');
  }
  // Spotify sometimes hands out a new refresh token, and then the old one stops working.
  store.set('token', { access: json.access_token, refresh: json.refresh_token ?? fields.refresh_token, until: Date.now() + json.expires_in * 1000 });
}

async function accessToken(old) {
  const fresh = () => { const t = store.get('token'); return t && t.access !== old && t.until > Date.now() + 60000 ? t.access : null; };
  if (fresh()) return fresh();
  // Two open tabs must not both use the same refresh token.
  const renew = async () => {
    if (fresh()) return fresh();
    const t = store.get('token');
    if (!t) throw new SpotifyError(401, 'Please sign in to Spotify again.');
    await requestToken({ grant_type: 'refresh_token', refresh_token: t.refresh });
    return store.get('token').access;
  };
  return navigator.locks ? navigator.locks.request('vibify-token', renew) : renew();
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** One request to Spotify. Waits and tries again when Spotify asks it to slow down. */
export async function api(method, path, body) {
  let token = await accessToken();
  for (let tries = 0; ; tries++) {
    let r;
    try {
      r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
    } catch { throw new SpotifyError(0, "Can't reach Spotify. Check your internet connection."); }
    if (r.ok) { const text = await r.text(); try { return text ? JSON.parse(text) : null; } catch { return null; } }
    const error = (await r.json().catch(() => ({}))).error ?? {};
    if (r.status === 401 && tries === 0) { token = await accessToken(token); continue; }
    const pause = Number(r.headers.get('Retry-After')) || 2 ** tries;
    if (r.status === 429 && error.reason !== 'QUOTA_EXCEEDED' && tries < 5 && pause <= 30) { await wait(pause * 1000 + 200); continue; }
    if (r.status >= 500 && method === 'GET' && tries < 3) { await wait(600 * 2 ** tries); continue; }
    throw new SpotifyError(r.status, r.status === 429 ? 'Spotify is limiting this app for now. Try again later.' : error.message || 'Spotify had a problem (' + r.status + ').', error.reason);
  }
}
