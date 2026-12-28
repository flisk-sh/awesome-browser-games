// games.flisk.si: static gallery from public/ plus GitHub sign-in through login.flisk.si (flisk-sh/login).
// No GitHub app and no secret here: the login token is checked with a public key, and sessions live in KV
// under a random id, so signing out really ends them.
import { placeAnswer } from './ads.js';
import { catalogAnswer } from './gate.js';
import { verifyLoginToken } from './login-token.js';

const SESSION = '__Host-games_session';
const STATE = '__Host-games_state';
const SESSION_SECONDS = 30 * 24 * 3600;

const rand = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
const cookieOf = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.get('cookie') || '')?.[1] || '';
const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function redirect(location, cookies = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

// Only a path on this site, so sign-in can never send the visitor elsewhere.
export const safePath = (value) => (/^\/(?![/\\])[A-Za-z0-9/_-]*$/.test(value || '') ? value : '/');

export async function handle(req, env, deps = {}) {
  const url = new URL(req.url);
  const origin = env.PUBLIC_ORIGIN;
  const sid = cookieOf(req, SESSION);
  const validSid = /^[a-f0-9]{48}$/.test(sid);

  if (url.pathname === '/auth/start') {
    const state = rand();
    const back = new URL('/auth/done', origin);
    back.searchParams.set('s', state);
    const next = safePath(url.searchParams.get('next'));
    // Switch account: the account picker. The session of now stays until the other sign-in is complete.
    const pick = url.searchParams.get('switch') === '1' ? '&prompt=select_account' : '';
    return redirect(`${env.LOGIN_ORIGIN}/start?return=${encodeURIComponent(back.href)}${pick}`, [cookie(STATE, `${state}.${next}`, 600)]);
  }

  if (url.pathname === '/auth/done') {
    const [state, next] = cookieOf(req, STATE).split('.');
    const who = state && url.searchParams.get('s') === state
      ? await verifyLoginToken(url.searchParams.get('flisk_token'), env.LOGIN_PUBLIC_KEY, origin, deps.now)
      : null;
    if (!who) return redirect('/?signin=failed', [cookie(STATE, '', 0)]);
    const id = rand();
    await env.SESSIONS.put(id, JSON.stringify(who), { expirationTtl: SESSION_SECONDS });
    if (validSid) await env.SESSIONS.delete(sid); // nobody can reach the session before this one any more
    return redirect(safePath(next), [cookie(SESSION, id, SESSION_SECONDS), cookie(STATE, '', 0)]);
  }

  if (url.pathname === '/auth/out') {
    if (req.method !== 'POST' || req.headers.get('origin') !== origin) return json({ error: 'not allowed' }, 403);
    // A page that was opened as one account does not sign out another that was switched to later (flisk-sh/connectors ADR 0133, rule 3).
    const as = req.headers.get('x-flisk-account'), now = as && validSid ? await env.SESSIONS.get(sid, 'json') : null;
    if (now && String(now.id) !== as) return json({ error: 'You switched to another account in another tab. Nobody was signed out.' }, 409);
    if (validSid) await env.SESSIONS.delete(sid);
    const res = json({ ok: true });
    res.headers.append('set-cookie', cookie(SESSION, '', 0));
    return res;
  }

  if (url.pathname === '/api/me') {
    // Every page asks this once, so the card for the list comes with it.
    const [user, ad] = await Promise.all([validSid ? env.SESSIONS.get(sid, 'json') : null, placeAnswer(deps)]);
    return json({ user: user ? { login: user.login, id: user.id } : null, ad });
  }

  if (url.pathname === '/catalog.json') return catalogAnswer(req, env, deps);

  // The API is two files, described in public/openapi.json. Without /v1/ here the page would come back with 200, and a tool would take it
  // for an API (platform ADR 0022).
  if (/^\/v1(\/|$)/.test(url.pathname) || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return json({ error: 'not found' }, 404);
  return env.ASSETS.fetch(req);
}

export default { fetch: (req, env) => handle(req, env) };
