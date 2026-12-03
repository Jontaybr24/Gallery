// HTTP smoke test against a real server: public reads work, every mutation is refused without a
// login (401) or without the X-Gallery-Request header (403), and login unlocks them.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

const ID = 'a'.repeat(24);

// Every route that changes something: [method, path, JSON body]
const MUTATIONS = [
  ['POST', '/api/albums', { title: 'x' }],
  ['PATCH', `/api/albums/${ID}`, { title: 'x' }],
  ['DELETE', `/api/albums/${ID}`],
  ['PUT', '/api/albums/order', { ids: [] }],
  ['PUT', `/api/albums/${ID}/order`, { photoIds: [] }],
  ['POST', `/api/albums/${ID}/photos`, {}],
  ['PATCH', `/api/photos/${ID}`, { caption: 'x' }],
  ['DELETE', `/api/photos/${ID}`],
];

describe('public reads', () => {
  let app;
  before(async () => {
    app = await startServer();
  });
  after(() => app.close());

  it('GET /api/session says nobody is signed in', async () => {
    const res = await app.get('/api/session');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), { admin: false });
  });

  it('GET /api/albums lists albums, empty at first', async () => {
    const res = await app.get('/api/albums');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^application\/json/);
    assert.deepEqual(res.json(), { albums: [] });
  });

  it('GET /api/albums/:slug is a JSON 404 for an unknown album', async () => {
    const res = await app.get('/api/albums/nothing-here');
    assert.equal(res.status, 404);
    assert.deepEqual(res.json(), { error: 'Album not found' });
  });

  it('serves the pages and assets', async () => {
    for (const [url, type] of [['/', 'text/html'], ['/album/some-slug', 'text/html'], ['/css/theme.css', 'text/css'], ['/js/app.js', 'text/javascript']]) {
      const res = await app.get(url);
      assert.equal(res.status, 200, url);
      assert.ok(res.headers['content-type'].startsWith(type), `${url}: ${res.headers['content-type']}`);
    }
  });
});

describe('mutations are locked', () => {
  let app;
  let cookie;
  before(async () => {
    app = await startServer();
    cookie = await app.login();
  });
  after(() => app.close());

  for (const [method, url, json] of MUTATIONS) {
    it(`${method} ${url.replace(ID, ':id')} without a login is 401`, async () => {
      const res = await app.send(method, url, { json });
      assert.equal(res.status, 401);
      assert.deepEqual(res.json(), { error: 'Login required' });
    });

    it(`${method} ${url.replace(ID, ':id')} without the X-Gallery-Request header is 403, even when signed in`, async () => {
      const res = await app.request(method, url, { json, headers: { Cookie: cookie } });
      assert.equal(res.status, 403);
      assert.match(res.json().error, /X-Gallery-Request/);
    });

    it(`${method} ${url.replace(ID, ':id')} with neither a login nor the header is 403`, async () => {
      assert.equal((await app.request(method, url, { json })).status, 403);
    });
  }

  it('login and logout are mutations too, so they need the header', async () => {
    assert.equal((await app.request('POST', '/api/login', { json: { password: app.password } })).status, 403);
    assert.equal((await app.request('POST', '/api/logout')).status, 403);
  });

  it('a wrong password is 401 and sets no cookie', async () => {
    const res = await app.send('POST', '/api/login', { json: { password: 'nope' } });
    assert.equal(res.status, 401);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  it('the right password signs in, and the cookie then unlocks mutations', async () => {
    const login = await app.send('POST', '/api/login', { json: { password: app.password } });
    assert.equal(login.status, 200);
    assert.deepEqual(login.json(), { admin: true });
    const setCookie = login.headers['set-cookie'][0];
    for (const flag of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=604800']) assert.ok(setCookie.includes(flag), flag);

    const session = await app.get('/api/session', { headers: { Cookie: setCookie.split(';')[0] } });
    assert.deepEqual(session.json(), { admin: true });

    const created = await app.send('POST', '/api/albums', { json: { title: 'Summer' }, headers: { Cookie: setCookie.split(';')[0] } });
    assert.equal(created.status, 201);
    assert.equal(created.json().album.slug, 'summer');
  });
});
