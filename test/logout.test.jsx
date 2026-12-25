// Log out ends the session at the engine, not only in this browser, and nothing that was still on its way writes a
// session back or clears a newer one.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  configureAuth, getSession, login, logout, refreshToken, switchOrg, authFetch, handleAuthExpired, signOutUnconfirmed, SESSION_EVENT,
} from '../src/auth/client.js';
import { AuthForm } from '../src/auth/AuthForm.jsx';

const KEY = 'p.session';
const SENTENCE = 'You&#x27;re signed out on this device. We couldn&#x27;t confirm it on our side.';
let store; let calls; let answer; let events; let order;
const json = (status, body = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const put = (token, orgId = 'o1') => store.set(KEY, JSON.stringify({ token, orgId, orgs: [] }));
const outs = () => calls.filter((c) => c.path === '/v1/auth/logout');
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return [p, open]; };

beforeEach(async () => {
  store = new Map(); calls = []; events = []; order = [];
  globalThis.window = globalThis;
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: (k) => { order.push('clear'); store.delete(k); },
  };
  globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
  globalThis.dispatchEvent = (e) => { events.push(e.type); return true; };
  let hash = '#/';
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { get hash() { return hash; }, set hash(v) { order.push('login page'); hash = v; } } });
  answer = () => json(200);
  globalThis.fetch = (url, init = {}) => {
    const path = String(url).replace('/engine', '');
    calls.push({ url: String(url), path, init, stored: store.get(KEY) });
    order.push(path);
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      Promise.resolve().then(() => answer(path, init, outs().length)).then(resolve, reject);
    });
  };
  configureAuth({ product: 'p', engine: '/engine', loginHash: '#/login' });
  await new Promise((r) => { setTimeout(r, 510); }); // handleAuthExpired's own pause from the test before
  await logout(); location.hash = '#/'; calls = []; order = []; events = []; // no flag left from the test before
});

test('clears this browser first, then ends this one session, once, then the login page', async () => {
  put('tok-1');
  await logout({ type: 'click' }); // a button passes its event
  assert.deepEqual(order, ['clear', '/v1/auth/logout', 'login page']);
  assert.equal(outs()[0].stored, undefined);
  const { url, init } = outs()[0];
  assert.equal(url, '/engine/v1/auth/logout'); // no query: not every session, and no token in the address
  assert.equal(init.method, 'POST'); assert.equal(init.keepalive, true); assert.equal(init.body, undefined);
  assert.equal(new Headers(init.headers).get('authorization'), 'Bearer tok-1');
  assert.equal(signOutUnconfirmed(), false);
});

test('401: the session was over already, so it is done: no second call, no sentence', async () => {
  put('tok-1'); answer = () => json(401);
  await logout();
  assert.equal(outs().length, 1); assert.equal(signOutUnconfirmed(), false); assert.equal(location.hash, '#/login');
});

test('503, then 200: confirmed at the second try, no sentence', async () => {
  put('tok-1'); answer = (_p, _i, n) => json(n === 1 ? 503 : 200);
  await logout();
  assert.equal(outs().length, 2); assert.equal(signOutUnconfirmed(), false);
  assert.ok(!renderToStaticMarkup(<AuthForm onDone={() => {}} />).includes(SENTENCE));
});

for (const [name, fail] of [['503 twice', () => json(503)], ['offline', () => { throw new TypeError('Failed to fetch'); }], ['404', () => json(404)], ['403 (a block in front of the engine)', () => json(403)]]) {
  test(`${name}: signed out here all the same, and the login form says it was not confirmed`, async () => {
    put('tok-1'); answer = fail;
    await logout();
    assert.equal(outs().length, 2); assert.equal(store.size, 0); assert.equal(location.hash, '#/login');
    assert.equal(signOutUnconfirmed(), true);
    assert.deepEqual(events, [SESSION_EVENT, SESSION_EVENT]); // cleared, then: not confirmed (a form already open reads it)
    assert.ok(renderToStaticMarkup(<AuthForm onDone={() => {}} />).includes(SENTENCE));
    answer = () => json(200, { token: 'tok-2', orgs: [], org_id: 'o1' });
    await login('a@b.co', 'x');
    assert.equal(signOutUnconfirmed(), false); // a new session ends the sentence
    answer = () => json(401); await authFetch('/v1/x'); // hours later that session expires
    assert.equal(store.size, 0); assert.equal(signOutUnconfirmed(), false); // not said of a log out that never was
  });
}

test('no answer at all: both tries end within 3 s together', async () => {
  put('tok-1'); answer = () => new Promise(() => {});
  const t = Date.now(); await logout(); const took = Date.now() - t;
  assert.equal(outs().length, 2); assert.ok(took >= 1500 && took < 3300, `${took} ms`);
  assert.equal(store.size, 0); assert.equal(signOutUnconfirmed(), true);
});

test('no session: the login page, no call', async () => {
  await logout();
  assert.equal(outs().length, 0); assert.equal(location.hash, '#/login');
});

test('log out while a refresh is on its way: nothing comes back', async () => {
  put('tok-1'); const [wait, open] = gate();
  answer = async (p) => { if (p.endsWith('/refresh')) { await wait; return json(200, { token: 'tok-late' }); } return json(200); };
  const r = refreshToken(); await logout(); open(); await r;
  assert.equal(store.size, 0);
});

test('log out while an organization switch is on its way: nothing comes back', async () => {
  put('tok-1'); const [wait, open] = gate();
  answer = async (p) => { if (p.endsWith('/switch-org')) { await wait; return json(200, { token: 'tok-late', org_id: 'o2' }); } return json(200); };
  const s = switchOrg('o2'); s.catch(() => {}); await logout(); open();
  await assert.rejects(s, /Sign in again/); assert.equal(store.size, 0);
});

const signIn = async (token) => {
  const was = answer; answer = () => json(200, { token, orgs: [{ id: 'o1' }, { id: 'o2' }], org_id: 'o1' });
  await login('a@b.co', 'x'); answer = was; calls = []; order = [];
};

for (const [name, start] of [['signed in with this version', () => signIn('tok-1')], ['stored before it', async () => put('tok-1')]]) {
  test(`a switch ends while a refresh is on its way (${name}): the switched token stays`, async () => {
    await start(); const [wait, open] = gate();
    answer = async (p) => { if (p.endsWith('/refresh')) { await wait; return json(200, { token: 'tok-late' }); } return json(200, { token: 'tok-o2', org_id: 'o2' }); };
    const r = refreshToken(); await switchOrg('o2'); open(); await r;
    assert.equal(getSession().token, 'tok-o2'); assert.equal(getSession().orgId, 'o2');
  });
}

test('a refresh ends while a switch is on its way: the switch goes on, into the session as it is now', async () => {
  await signIn('tok-1'); const [wait, open] = gate(); const { mark } = getSession();
  answer = async (p) => { if (p.endsWith('/switch-org')) { await wait; return json(200, { token: 'tok-o2', org_id: 'o2' }); } return json(200, { token: 'tok-r' }); };
  const s = switchOrg('o2'); await refreshToken(); assert.equal(getSession().token, 'tok-r');
  store.set(KEY, JSON.stringify({ ...getSession(), extra: 'written meanwhile' })); open(); await s;
  assert.deepEqual(getSession(), { ...getSession(), token: 'tok-o2', orgId: 'o2', mark, extra: 'written meanwhile' });
});

test('log out and sign in anew while a switch is on its way: the new session stays as it is', async () => {
  await signIn('tok-1'); const [wait, open] = gate();
  answer = async (p) => { if (p.endsWith('/switch-org')) { await wait; return json(200, { token: 'tok-late', org_id: 'o2' }); } return json(200); };
  const s = switchOrg('o2'); s.catch(() => {}); await logout(); await signIn('tok-1'); open(); // even with the same token
  await assert.rejects(s, /Sign in again/); assert.equal(getSession().token, 'tok-1'); assert.equal(getSession().orgId, 'o1');
});

test('each sign-in has its own mark, kept through refresh and switch, and never sent', async () => {
  await signIn('tok-1'); const { mark } = getSession(); assert.match(mark, /^[0-9a-f]{24}$/);
  answer = (p) => json(200, p.endsWith('/refresh') ? { token: 'tok-2' } : { token: 'tok-3', org_id: 'o2' });
  await refreshToken(); assert.equal(getSession().mark, mark); await switchOrg('o2'); assert.equal(getSession().mark, mark);
  await logout();
  assert.ok(calls.length === 3 && !JSON.stringify(calls.map((c) => [c.url, c.init.body, [...new Headers(c.init.headers)]])).includes(mark));
  await signIn('tok-1'); assert.notEqual(getSession().mark, mark);
});

test('a late refresh or a late 401 of the old session leaves a new one alone', async () => {
  put('tok-1'); const [wait, open] = gate();
  answer = async (p) => { await wait; return p.endsWith('/refresh') ? json(200, { token: 'tok-late' }) : json(401); };
  const all = [refreshToken(), authFetch('/v1/x')]; put('tok-2', 'o9'); open(); await Promise.all(all);
  assert.equal(getSession().token, 'tok-2'); assert.equal(getSession().orgId, 'o9'); assert.equal(location.hash, '#/');
});

test('signed in again before the engine answered: not sent back to the login page', async () => {
  put('tok-1'); const [wait, open] = gate();
  answer = async () => { await wait; return json(503); };
  const out = logout(); put('tok-2'); open(); await out;
  assert.equal(location.hash, '#/'); assert.equal(getSession().token, 'tok-2'); assert.equal(signOutUnconfirmed(), false);
});

test('a refresh and a switch still work, and a dead session still ends on the login page', async () => {
  put('tok-1'); answer = () => json(200, { token: 'tok-2' });
  assert.equal(await refreshToken(), true); assert.equal(getSession().token, 'tok-2');
  answer = () => json(200, { token: 'tok-3', org_id: 'o2' });
  await switchOrg('o2'); assert.equal(getSession().token, 'tok-3'); assert.equal(getSession().orgId, 'o2');
  answer = () => json(401);
  await authFetch('/v1/x'); assert.equal(store.size, 0); assert.equal(location.hash, '#/login');
});

test('handleAuthExpired without a token clears, as before', () => {
  put('tok-1'); handleAuthExpired({ type: 'click' }); // a button passes its event
  assert.equal(store.size, 0); assert.equal(location.hash, '#/login');
});
