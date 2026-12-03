// Security checks over real HTTP: CSRF, login hardening (rate limit, expiry, forged cookies),
// error replies and security headers.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, photoParts } = require('./helpers');
const { createAuth } = require('../server/auth');
const { SESSION_MAX_AGE_MS, LOGIN_MAX_FAILURES, MAX_JSON_BYTES } = require('../server/limits');

describe('CSRF', () => {
  let app;
  let cookie;
  before(async () => {
    app = await startServer();
    cookie = await app.login();
  });
  after(() => app.close());

  const create = (origin) =>
    app.send('POST', '/api/albums', { json: { title: 'x' }, headers: { Cookie: cookie, ...(origin === undefined ? {} : { Origin: origin }) } });

  it('refuses a mutation whose Origin is another site, even with a valid cookie and the header', async () => {
    assert.equal((await create('https://evil.example')).status, 403);
    assert.equal((await create(`http://127.0.0.1.evil.example:${app.port}`)).status, 403);
    assert.equal((await create(`http://evil.example:${app.port}`)).status, 403);
    assert.equal((await create('null')).status, 403);
    assert.equal((await create('not a url')).status, 403);
    assert.equal((await create('')).status, 403);
    assert.deepEqual((await app.get('/api/albums')).json().albums, [], 'nothing was created');
  });

  it('accepts an Origin that matches Host, and requests without an Origin', async () => {
    assert.equal((await create(`http://127.0.0.1:${app.port}`)).status, 201);
    assert.equal((await create(`HTTP://127.0.0.1:${app.port}`)).status, 201);
    assert.equal((await create(undefined)).status, 201);
  });

  it('applies to login too', async () => {
    const res = await app.send('POST', '/api/login', { json: { password: app.password }, headers: { Origin: 'https://evil.example' } });
    assert.equal(res.status, 403);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  it('does not restrict reads', async () => {
    assert.equal((await app.get('/api/albums', { headers: { Origin: 'https://evil.example' } })).status, 200);
  });

  it('only accepts the header value 1', async () => {
    for (const value of ['0', 'true', '', ' ']) {
      const res = await app.request('POST', '/api/albums', { json: { title: 'x' }, headers: { Cookie: cookie, 'X-Gallery-Request': value } });
      assert.equal(res.status, 403, JSON.stringify(value));
    }
  });
});

describe('login hardening', () => {
  it('locks an address out with 429 after repeated wrong passwords, even for the right one', async () => {
    const app = await startServer();
    try {
      for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
        assert.equal((await app.send('POST', '/api/login', { json: { password: `wrong-${i}` } })).status, 401);
      }
      const locked = await app.send('POST', '/api/login', { json: { password: app.password } });
      assert.equal(locked.status, 429);
      assert.ok(Number(locked.headers['retry-after']) > 0);
      assert.equal(locked.headers['set-cookie'], undefined);
      assert.equal((await app.get('/api/session')).status, 200, 'reading stays possible');
    } finally {
      await app.close();
    }
  });

  it('expires the session after 7 days', async () => {
    let now = Date.now();
    const app = await startServer({ makeAuth: (config) => createAuth(config, { now: () => now }) });
    try {
      const cookie = await app.login();
      const asOwner = () => app.get('/api/session', { headers: { Cookie: cookie } }).then((r) => r.json().admin);
      assert.equal(await asOwner(), true);
      now += SESSION_MAX_AGE_MS - 1000;
      assert.equal(await asOwner(), true);
      now += 1000;
      assert.equal(await asOwner(), false);
      assert.equal((await app.send('POST', '/api/albums', { json: { title: 'x' }, headers: { Cookie: cookie } })).status, 401);
      assert.equal((await app.get(`/media/original/${'a'.repeat(24)}`, { headers: { Cookie: cookie } })).status, 401);
    } finally {
      await app.close();
    }
  });

  it('refuses forged, tampered and empty cookies', async () => {
    const app = await startServer();
    try {
      const good = await app.login();
      const [body, sig] = good.split('=')[1].split('.');
      const forgedBody = Buffer.from(JSON.stringify({ exp: Date.now() + 10 ** 10 })).toString('base64url');
      const attempts = [`gallery_session=${forgedBody}.${sig}`, `gallery_session=${body}.${sig.slice(0, -2)}AA`, `gallery_session=${body}`, 'gallery_session=', 'gallery_session=.', `gallery_session=${body}.${sig}.x`, 'other=1'];
      for (const cookie of attempts) {
        const res = await app.send('POST', '/api/albums', { json: { title: 'x' }, headers: { Cookie: cookie } });
        assert.equal(res.status, 401, cookie.slice(0, 40));
      }
      assert.equal((await app.send('POST', '/api/albums', { json: { title: 'ok' }, headers: { Cookie: good } })).status, 201);
    } finally {
      await app.close();
    }
  });

  it('a cookie from another password or secret does not work', async () => {
    const one = await startServer({ password: 'password-one' });
    const two = await startServer({ password: 'password-two' });
    try {
      const cookie = await one.login();
      assert.equal((await two.get('/api/session', { headers: { Cookie: cookie } })).json().admin, false);
    } finally {
      await one.close();
      await two.close();
    }
  });

  it('logout clears the cookie', async () => {
    const app = await startServer();
    try {
      const res = await app.send('POST', '/api/logout');
      assert.equal(res.status, 200);
      assert.match(res.headers['set-cookie'][0], /^gallery_session=; Max-Age=0;/);
    } finally {
      await app.close();
    }
  });

  it('marks the cookie Secure in production or when asked, and not otherwise', async () => {
    const cookieFor = async (env) => {
      const app = await startServer({ env });
      try {
        return (await app.send('POST', '/api/login', { json: { password: app.password } })).headers['set-cookie'][0];
      } finally {
        await app.close();
      }
    };
    assert.match(await cookieFor({ NODE_ENV: 'production' }), /; Secure/);
    assert.match(await cookieFor({ COOKIE_SECURE: 'true' }), /; Secure/);
    assert.doesNotMatch(await cookieFor({}), /Secure/);
    assert.doesNotMatch(await cookieFor({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }), /Secure/);
  });
});

describe('errors and headers', () => {
  let app;
  let admin;
  before(async () => {
    app = await startServer();
    admin = await app.admin();
  });
  after(() => app.close());

  it('answers unknown paths with a JSON 404 and wrong methods with 405 and Allow', async () => {
    const missing = await app.get('/api/nope');
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.json(), { error: 'Not found' });
    const wrong = await app.get('/api/login');
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.allow, 'POST');
    assert.equal((await app.send('DELETE', '/api/albums', { headers: { Cookie: admin.cookie } })).status, 405);
    assert.equal((await app.send('POST', '/api/session')).status, 405);
    const options = await app.request('OPTIONS', '/api/albums');
    assert.equal(options.status, 405, 'no CORS preflight is ever answered');
    assert.equal(options.headers['access-control-allow-origin'], undefined);
    assert.equal((await app.request('OPTIONS', '/api/nope')).status, 404);
  });

  it('answers HEAD without a body', async () => {
    const res = await app.request('HEAD', '/api/albums');
    assert.equal(res.status, 200);
    assert.equal(res.buffer.length, 0);
  });

  it('refuses bad JSON bodies with 400, and oversized ones with 413', async () => {
    for (const body of ['{', '[]', 'null', '"text"', '']) {
      const res = await admin.call('POST', '/api/albums', { body, headers: { 'Content-Type': 'application/json' } });
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof res.json().error, 'string');
    }
    const huge = JSON.stringify({ title: 'x', description: 'y'.repeat(MAX_JSON_BYTES) });
    const res = await admin.call('POST', '/api/albums', { body: huge, headers: { 'Content-Type': 'application/json' } });
    assert.equal(res.status, 413);
  });

  it('never runs a handler for a malformed id', async () => {
    // Values like "x" are valid album slugs, so on /api/albums/<value> the answer is 405 (only GET exists
    // there); anything else is a plain 404. Either way the router refuses before any handler runs.
    for (const id of ['x', '..', '%2e%2e', 'A'.repeat(24), `${'a'.repeat(24)}0`, 'a'.repeat(23), 'a%2fb', '%00']) {
      assert.ok([404, 405].includes((await admin.patch(`/api/albums/${id}`, { title: 'x' })).status), id);
      assert.ok([404, 405].includes((await admin.del(`/api/albums/${id}`)).status), id);
      assert.equal((await admin.patch(`/api/photos/${id}`, { caption: 'x' })).status, 404, id);
      assert.equal((await admin.del(`/api/photos/${id}`)).status, 404, id);
      assert.equal((await admin.put(`/api/albums/${id}/order`, { photoIds: [] })).status, 404, id);
      assert.equal((await admin.upload(id, photoParts())).status, 404, id);
    }
    assert.equal((await admin.patch(`/api/albums/${'b'.repeat(24)}`, { title: 'x' })).status, 404, 'a valid id that does not exist');
  });

  it('sets security headers on pages, API replies, images and errors', async () => {
    const album = (await admin.post('/api/albums', { title: 'Headers' })).json().album;
    const photo = (await admin.upload(album.id, photoParts())).json().photo;
    for (const url of ['/', '/api/albums', '/api/nope', photo.thumb, '/css/theme.css', '/admin/login']) {
      const { headers } = await app.get(url);
      assert.match(headers['content-security-policy'], /default-src 'none'/, url);
      assert.match(headers['content-security-policy'], /script-src 'self'/, url);
      assert.doesNotMatch(headers['content-security-policy'], /unsafe-inline|unsafe-eval/, url);
      assert.equal(headers['x-content-type-options'], 'nosniff', url);
      assert.equal(headers['x-frame-options'], 'DENY', url);
      assert.equal(headers['referrer-policy'], 'no-referrer', url);
    }
  });

  it('never sends permissive CORS headers', async () => {
    const res = await app.get('/api/albums', { headers: { Origin: 'https://evil.example' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });
});

