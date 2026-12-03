// Router: literal and :param segments, validated params, 404 vs 405, HEAD, guarded views.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createRouter, guarded } = require('../server/lib/router');
const { isId, isSlug, isMediaFile } = require('../server/lib/ids');

const ID = 'a'.repeat(24);
const rules = { id: isId, slug: isSlug, file: isMediaFile };

function build() {
  const router = createRouter({ params: rules });
  const h = (name) => () => name;
  router.get('/api/albums', h('list'));
  router.post('/api/albums', h('create'));
  router.put('/api/albums/order', h('order'));
  router.get('/api/albums/:slug', h('show'));
  router.patch('/api/albums/:id', h('patch'));
  router.put('/api/albums/:id/order', h('photoOrder'));
  router.delete('/api/albums/:id', h('remove'));
  router.get('/media/:file', h('media'));
  router.get('/', h('home'));
  return router;
}
const handlerName = (found) => found.handler && found.handler();

describe('router', () => {
  const router = build();

  it('matches literal paths and the root', () => {
    assert.equal(handlerName(router.match('GET', '/api/albums')), 'list');
    assert.equal(handlerName(router.match('POST', '/api/albums')), 'create');
    assert.equal(handlerName(router.match('GET', '/')), 'home');
  });

  it('captures validated params and decodes them', () => {
    const show = router.match('GET', '/api/albums/summer-2024');
    assert.equal(handlerName(show), 'show');
    assert.deepEqual(show.params, { slug: 'summer-2024' });
    const patch = router.match('PATCH', `/api/albums/${ID}`);
    assert.deepEqual(patch.params, { id: ID });
    assert.deepEqual(router.match('PUT', `/api/albums/${ID}/order`).params, { id: ID });
  });

  it('prefers the first registered route, so literal "order" is not taken as an id', () => {
    assert.equal(handlerName(router.match('PUT', '/api/albums/order')), 'order');
  });

  it('does not match a param that fails its validator', () => {
    for (const value of ['not-hex', 'A'.repeat(24), 'a'.repeat(23), 'a'.repeat(25), '..', '%2e%2e', `${ID}%2f..`, `${ID}/x`, 'a%00']) {
      const found = router.match('PATCH', `/api/albums/${value}`);
      assert.equal(found.handler, undefined, `must not match ${value}`);
    }
    assert.equal(router.match('GET', '/api/albums/Not_A_Slug').handler, undefined);
    assert.equal(router.match('GET', `/api/albums/${'a'.repeat(81)}`).handler, undefined);
    assert.equal(router.match('GET', '/api/albums/bad%E0%A4%A').handler, undefined); // malformed percent-encoding
  });

  it('only lets media names through that match <id>-thumb|display.jpg', () => {
    assert.equal(handlerName(router.match('GET', `/media/${ID}-thumb.jpg`)), 'media');
    assert.equal(handlerName(router.match('GET', `/media/${ID}-display.jpg`)), 'media');
    for (const name of ['gallery.json', `${ID}-original.jpg`, `${ID}-thumb.png`, '..%2fgallery.json', `${ID}-thumb.jpg%00.png`, `%2e%2e%2f${ID}-thumb.jpg`]) {
      assert.equal(router.match('GET', `/media/${name}`).handler, undefined, name);
    }
  });

  it('ignores one trailing slash but not other differences', () => {
    assert.equal(handlerName(router.match('GET', '/api/albums/')), 'list');
    assert.equal(router.match('GET', '//api/albums').handler, undefined);
    assert.equal(router.match('GET', '/api//albums').handler, undefined);
    assert.equal(router.match('GET', '/API/albums').handler, undefined);
  });

  it('answers 404 for unknown paths and 405 with Allow for a known path and wrong method', () => {
    assert.deepEqual(router.match('GET', '/nope'), { status: 404 });
    const wrong = router.match('DELETE', '/api/albums');
    assert.equal(wrong.status, 405);
    assert.deepEqual(wrong.allow.split(', ').sort(), ['GET', 'POST']);
    assert.equal(router.match('GET', `/api/albums/${ID}/order`).status, 405);
  });

  it('treats HEAD like GET', () => {
    assert.equal(handlerName(router.match('HEAD', '/api/albums')), 'list');
  });

  it('refuses a route whose :param has no validator', () => {
    assert.throws(() => createRouter({ params: rules }).get('/x/:unknown', () => {}), /no validator for :unknown/);
  });
});

describe('guarded', () => {
  it('runs the guard before every handler, and never runs the handler if the guard throws', async () => {
    const router = createRouter({ params: rules });
    const calls = [];
    const admin = guarded(router, (req) => {
      calls.push('guard');
      if (!req.ok) throw Object.assign(new Error('nope'), { status: 401 });
    });
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) admin[method]('/x', () => calls.push(`handler:${method}`));

    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      calls.length = 0;
      const { handler } = router.match(method, '/x');
      await assert.rejects(() => handler({ ok: false }, {}, {}), { status: 401 });
      assert.deepEqual(calls, ['guard'], `${method} handler must not run`);
      await handler({ ok: true }, {}, {});
      assert.deepEqual(calls, ['guard', 'guard', `handler:${method.toLowerCase()}`]);
    }
  });
});
