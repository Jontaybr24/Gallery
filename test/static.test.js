// Static file serving: path traversal, file types, caching, and the owner-only veto hook.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStaticHandler, resolveInside } = require('../server/lib/static');
const { request } = require('./helpers');

describe('resolveInside', () => {
  const root = path.resolve('/srv/public');
  const inside = (urlPath) => resolveInside(root, urlPath);

  it('maps clean paths under the root', () => {
    assert.equal(inside('/css/a.css'), path.join(root, 'css', 'a.css'));
    assert.equal(inside('/js//app.js'), path.join(root, 'js', 'app.js'));
    assert.equal(inside('/Mixed%20Name.png'), path.join(root, 'Mixed Name.png'));
  });

  it('refuses traversal in every spelling', () => {
    const attacks = [
      '/../secret', '/a/../../secret', '/..', '/%2e%2e/secret', '/%2E%2E/secret', '/a/%2e%2e/%2e%2e/secret', '/..%2fsecret',
      '/..%5csecret', '/a\\..\\secret', '/%252e%252e/secret', '/./a.css', '/a/./b.css', '/.%2e/secret',
    ];
    for (const attack of attacks) {
      const resolved = inside(attack);
      assert.ok(resolved === null || resolved.startsWith(root + path.sep), `${attack} -> ${resolved}`);
      assert.ok(resolved === null || !resolved.includes('..'), `${attack} -> ${resolved}`);
    }
    for (const attack of ['/../secret', '/..', '/%2e%2e/secret', '/..%2fsecret', '/a\\..\\secret', '/./a.css']) {
      assert.equal(inside(attack), null, attack);
    }
  });

  it('refuses NUL bytes, dotfiles, malformed encoding and empty paths', () => {
    for (const attack of ['/a%00.css', '/.env', '/css/.hidden', '/.git/config', '/%E0%A4%A', '/', '//', '']) {
      assert.equal(inside(attack), null, attack);
    }
  });
});

describe('createStaticHandler', () => {
  let dir;
  let server;
  let port;
  const seen = [];

  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gallery-static-'));
    const files = {
      'css/a.css': 'body{}',
      'js/app.js': 'export {}',
      'js/admin/x.js': 'owner only',
      'img/p.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
      'Mixed/File.JS': 'x',
      'index.html': '<h1>page</h1>',
      'data.json': '{"secret":1}',
      'notes.bin': 'binary',
      '.env': 'MASTER_PASSWORD=x',
    };
    for (const [name, text] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
      await fs.writeFile(path.join(dir, name), text);
    }
    const serve = createStaticHandler(dir, {
      allow: (rel, req) => {
        seen.push(rel);
        return !rel.startsWith('js/admin/') || req.headers['x-owner'] === '1';
      },
    });
    server = http.createServer(async (req, res) => {
      const pathname = req.url.split('?')[0];
      if (!(await serve(req, res, pathname))) {
        res.writeHead(404);
        res.end('nope');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });
  after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });

  const get = (urlPath, opts) => request(port, 'GET', urlPath, opts);

  it('serves known file types with the right Content-Type', async () => {
    const css = await get('/css/a.css');
    assert.equal(css.status, 200);
    assert.equal(css.headers['content-type'], 'text/css; charset=utf-8');
    assert.equal(css.text(), 'body{}');
    assert.equal((await get('/js/app.js')).headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal((await get('/img/p.svg')).headers['content-type'], 'image/svg+xml');
  });

  it('answers conditional requests with 304 and supports HEAD', async () => {
    const first = await get('/css/a.css');
    assert.match(first.headers.etag, /^W\/"/);
    assert.equal(first.headers['cache-control'], 'no-cache');
    const again = await get('/css/a.css', { headers: { 'If-None-Match': first.headers.etag } });
    assert.equal(again.status, 304);
    assert.equal(again.buffer.length, 0);
    const head = await request(port, 'HEAD', '/css/a.css');
    assert.equal(head.status, 200);
    assert.equal(head.headers['content-length'], '6');
    assert.equal(head.buffer.length, 0);
  });

  it('never serves HTML pages, unknown types, dotfiles or directories', async () => {
    for (const p of ['/index.html', '/data.json', '/notes.bin', '/.env', '/css', '/css/', '/js/admin']) {
      assert.equal((await get(p)).status, 404, p);
    }
  });

  it('refuses traversal attempts sent as raw request paths', async () => {
    for (const p of ['/../data.json', '/css/../../x', '/%2e%2e/data.json', '/css/..%2f..%2fdata.json', '/..%5cdata.json', '/css/a.css%00.png']) {
      const res = await get(p);
      assert.equal(res.status, 404, p);
      assert.doesNotMatch(res.text(), /secret/, p);
    }
  });

  it('lets the allow hook veto files, whatever spelling of the path is used', async () => {
    for (const p of ['/js/admin/x.js', '/js//admin/x.js', '/js/%61dmin/x.js', '/js/admin/../admin/x.js']) {
      assert.equal((await get(p)).status, 404, p);
    }
    const allowed = await get('/js/admin/x.js', { headers: { 'X-Owner': '1' } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.text(), 'owner only');
  });

  it('gives the allow hook a lowercase, forward-slash path relative to the root', async () => {
    seen.length = 0;
    await get('/Mixed/File.JS');
    assert.deepEqual(seen, ['mixed/file.js']);
  });
});
