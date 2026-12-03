// Auth: password compare, signed cookie (sign, verify, tamper, expiry), login rate limit.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createAuth, signToken, verifyToken, safeEqual, COOKIE_NAME } = require('../server/auth');
const { createLimiter } = require('../server/lib/rate-limit');
const { SESSION_MAX_AGE_MS, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS } = require('../server/limits');

const SECRET = 'unit-test-secret';
const config = (extra = {}) => ({ masterPassword: 'hunter2', sessionSecret: SECRET, cookieSecure: false, trustProxy: false, ...extra });
const req = (ip = '10.0.0.1', headers = {}) => ({ headers, socket: { remoteAddress: ip } });
const cookieHeaderFrom = (setCookie) => setCookie.split(';')[0]; // "gallery_session=<token>"
const tokenOf = (setCookie) => cookieHeaderFrom(setCookie).slice(COOKIE_NAME.length + 1);
const rejects = (fn, status) => assert.throws(fn, (err) => err.status === status);

function clock(start = 1_700_000_000_000) {
  const c = { t: start, now: () => c.t, advance: (ms) => (c.t += ms) };
  return c;
}

describe('safeEqual', () => {
  it('compares equal and different strings', () => {
    assert.equal(safeEqual('correct horse', 'correct horse'), true);
    assert.equal(safeEqual('correct horse', 'correct horsf'), false);
  });
  it('does not throw for different lengths or empty input', () => {
    assert.equal(safeEqual('a', 'abcdef'), false);
    assert.equal(safeEqual('', 'x'), false);
    assert.equal(safeEqual('', ''), true);
  });
});

describe('session token', () => {
  const now = 1_700_000_000_000;

  it('verifies a freshly signed token and returns its payload', () => {
    const token = signToken(SECRET, { exp: now + 1000 });
    assert.deepEqual(verifyToken(SECRET, token, now), { exp: now + 1000 });
  });

  it('has the form base64url(json).base64url(hmac)', () => {
    const token = signToken(SECRET, { exp: 5 });
    const [body, sig] = token.split('.');
    assert.deepEqual(JSON.parse(Buffer.from(body, 'base64url').toString()), { exp: 5 });
    assert.equal(sig, crypto.createHmac('sha256', SECRET).update(body).digest('base64url'));
  });

  it('rejects a tampered payload (longer expiry, same signature)', () => {
    const [, sig] = signToken(SECRET, { exp: now + 1000 }).split('.');
    const forged = Buffer.from(JSON.stringify({ exp: now + 10 ** 12 })).toString('base64url');
    assert.equal(verifyToken(SECRET, `${forged}.${sig}`, now), null);
  });

  it('rejects a tampered signature', () => {
    const token = signToken(SECRET, { exp: now + 1000 });
    const last = token.slice(-1);
    const flipped = token.slice(0, -1) + (last === 'A' ? 'B' : 'A');
    assert.equal(verifyToken(SECRET, flipped, now), null);
  });

  it('rejects a token signed with another secret', () => {
    assert.equal(verifyToken(SECRET, signToken('other-secret', { exp: now + 1000 }), now), null);
  });

  it('rejects an expired token, including one that expires exactly now', () => {
    const token = signToken(SECRET, { exp: now });
    assert.equal(verifyToken(SECRET, token, now - 1) !== null, true);
    assert.equal(verifyToken(SECRET, token, now), null);
    assert.equal(verifyToken(SECRET, token, now + 1), null);
  });

  it('rejects malformed tokens', () => {
    const good = signToken(SECRET, { exp: now + 1000 });
    for (const bad of ['', 'abc', 'a.b.c', '.', 'x.', '.y', `${good}.extra`, 'A'.repeat(600), undefined, null, 42, {}]) {
      assert.equal(verifyToken(SECRET, bad, now), null, `should reject ${String(bad).slice(0, 20)}`);
    }
  });

  it('rejects correctly signed payloads that are not {exp: number}', () => {
    const signed = (raw) => {
      const body = Buffer.from(raw).toString('base64url');
      return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
    };
    for (const raw of ['not json', 'null', '[]', '{}', '{"exp":"9999999999999"}', '{"exp":null}']) {
      assert.equal(verifyToken(SECRET, signed(raw), now), null, raw);
    }
  });
});

describe('login', () => {
  it('sets a signed, HttpOnly, SameSite=Strict cookie that lasts 7 days', () => {
    const auth = createAuth(config());
    const setCookie = auth.login(req(), 'hunter2');
    assert.match(setCookie, new RegExp(`^${COOKIE_NAME}=[\\w-]+\\.[\\w-]+;`));
    assert.match(setCookie, /Max-Age=604800/);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.doesNotMatch(setCookie, /Secure/);
    assert.equal(auth.isAdmin(req('10.0.0.1', { cookie: cookieHeaderFrom(setCookie) })), true);
  });

  it('adds Secure when configured', () => {
    assert.match(createAuth(config({ cookieSecure: true })).login(req(), 'hunter2'), /; Secure/);
  });

  it('rejects a wrong or non-string password', () => {
    const auth = createAuth(config());
    rejects(() => auth.login(req(), 'hunter3'), 401);
    rejects(() => auth.login(req(), ''), 401);
    rejects(() => auth.login(req(), undefined), 400);
    rejects(() => auth.login(req(), { $ne: 1 }), 400);
  });

  it('is not an admin without a cookie, with garbage, or with another secret', () => {
    const auth = createAuth(config());
    assert.equal(auth.isAdmin(req()), false);
    assert.equal(auth.isAdmin(req('1.1.1.1', { cookie: `${COOKIE_NAME}=garbage` })), false);
    const foreign = createAuth(config({ sessionSecret: 'another' })).login(req(), 'hunter2');
    assert.equal(auth.isAdmin(req('1.1.1.1', { cookie: cookieHeaderFrom(foreign) })), false);
  });

  it('enforces the 7 day expiry', () => {
    const c = clock();
    const auth = createAuth(config(), { now: c.now });
    const cookie = cookieHeaderFrom(auth.login(req(), 'hunter2'));
    c.advance(SESSION_MAX_AGE_MS - 1);
    assert.equal(auth.isAdmin(req('10.0.0.1', { cookie })), true);
    c.advance(1);
    assert.equal(auth.isAdmin(req('10.0.0.1', { cookie })), false);
  });

  it('requireAdmin throws 401 unless the cookie is valid', () => {
    const auth = createAuth(config());
    rejects(() => auth.requireAdmin(req()), 401);
    const cookie = cookieHeaderFrom(auth.login(req(), 'hunter2'));
    assert.doesNotThrow(() => auth.requireAdmin(req('10.0.0.1', { cookie })));
  });

  it('clearCookie expires the cookie', () => {
    assert.match(createAuth(config()).clearCookie(), /^gallery_session=; Max-Age=0;/);
  });

  it('a cookie signed for one password stops working when the secret changes', () => {
    const a = createAuth(config({ sessionSecret: 'secret-a' }));
    const b = createAuth(config({ sessionSecret: 'secret-b' }));
    const cookie = cookieHeaderFrom(a.login(req(), 'hunter2'));
    assert.equal(a.isAdmin(req('10.0.0.1', { cookie })), true);
    assert.equal(b.isAdmin(req('10.0.0.1', { cookie })), false);
  });
});

describe('login rate limit', () => {
  const fail = (auth, ip, password = 'wrong') => assert.throws(() => auth.login(req(ip), password));

  it(`locks an IP out with 429 after ${LOGIN_MAX_FAILURES} failures, even for the right password`, () => {
    const auth = createAuth(config(), { now: clock().now });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) rejects(() => auth.login(req('9.9.9.9'), 'wrong'), 401);
    try {
      auth.login(req('9.9.9.9'), 'hunter2');
      assert.fail('should be locked out');
    } catch (err) {
      assert.equal(err.status, 429);
      assert.equal(err.headers['Retry-After'], String(LOGIN_WINDOW_MS / 1000));
    }
  });

  it('does not affect other IPs', () => {
    const auth = createAuth(config(), { now: clock().now });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) fail(auth, '9.9.9.9');
    assert.match(auth.login(req('8.8.8.8'), 'hunter2'), /^gallery_session=/);
  });

  it('lets the IP back in when the 15 minute window ends', () => {
    const c = clock();
    const auth = createAuth(config(), { now: c.now });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) fail(auth, '9.9.9.9');
    c.advance(LOGIN_WINDOW_MS - 1000);
    rejects(() => auth.login(req('9.9.9.9'), 'hunter2'), 429);
    c.advance(1000);
    assert.match(auth.login(req('9.9.9.9'), 'hunter2'), /^gallery_session=/);
  });

  it('counts failures per window: old failures expire', () => {
    const c = clock();
    const auth = createAuth(config(), { now: c.now });
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) fail(auth, '9.9.9.9');
    c.advance(LOGIN_WINDOW_MS);
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) rejects(() => auth.login(req('9.9.9.9'), 'wrong'), 401);
  });

  it('a successful login clears the failure count', () => {
    const auth = createAuth(config(), { now: clock().now });
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) fail(auth, '9.9.9.9');
    auth.login(req('9.9.9.9'), 'hunter2');
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) rejects(() => auth.login(req('9.9.9.9'), 'wrong'), 401);
  });

  it('ignores X-Forwarded-For unless TRUST_PROXY is on', () => {
    const auth = createAuth(config(), { now: clock().now });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      assert.throws(() => auth.login(req('9.9.9.9', { 'x-forwarded-for': `1.2.3.${i}` }), 'wrong'));
    }
    rejects(() => auth.login(req('9.9.9.9', { 'x-forwarded-for': '5.5.5.5' }), 'hunter2'), 429);
  });

  it('with TRUST_PROXY, uses the last X-Forwarded-For entry, so a spoofed first entry changes nothing', () => {
    const auth = createAuth(config({ trustProxy: true }), { now: clock().now });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      assert.throws(() => auth.login(req('127.0.0.1', { 'x-forwarded-for': `6.6.6.${i}, 7.7.7.7` }), 'wrong'));
    }
    rejects(() => auth.login(req('127.0.0.1', { 'x-forwarded-for': 'spoof, 7.7.7.7' }), 'hunter2'), 429);
    assert.match(auth.login(req('127.0.0.1', { 'x-forwarded-for': '7.7.7.8' }), 'hunter2'), /^gallery_session=/);
  });
});

describe('createLimiter', () => {
  it('reports seconds left only once locked', () => {
    const c = clock();
    const limiter = createLimiter({ max: 2, windowMs: 60_000, now: c.now });
    assert.equal(limiter.lockedFor('k'), 0);
    limiter.fail('k');
    assert.equal(limiter.lockedFor('k'), 0);
    limiter.fail('k');
    assert.equal(limiter.lockedFor('k'), 60);
    c.advance(30_000);
    assert.equal(limiter.lockedFor('k'), 30);
  });

  it('forgets expired entries so memory stays bounded', () => {
    const c = clock();
    const limiter = createLimiter({ max: 5, windowMs: 1000, now: c.now });
    for (let i = 0; i < 5001; i++) limiter.fail(`ip-${i}`);
    assert.equal(limiter.size(), 5001);
    c.advance(1000);
    limiter.fail('fresh');
    assert.equal(limiter.size(), 1);
  });
});
