// Files over real HTTP: path traversal, owner-only files, upload validation (magic bytes, limits),
// and what the public pages do and do not say.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { startServer, photoParts, uploadForm } = require('./helpers');
const { BASE_JPEG, TINY_PNG, TINY_WEBP, FAKE_JPEG } = require('./fixtures');
const { MAX_UPLOAD_BYTES } = require('../server/limits');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

describe('paths and files', () => {
  let app;
  let admin;
  let photo;
  before(async () => {
    app = await startServer();
    admin = await app.admin();
    const album = (await admin.post('/api/albums', { title: 'Paths' })).json().album;
    photo = (await admin.upload(album.id, photoParts())).json().photo;
  });
  after(() => app.close());

  it('never serves anything but thumbs and display images from /media, for anyone', async () => {
    const id = photo.id;
    const attacks = [
      '/media/../gallery.json', '/media/..%2fgallery.json', '/media/%2e%2e/gallery.json', '/media/%2e%2e%2fgallery.json',
      '/media/gallery.json', '/media/gallery.json%00.jpg', '/media/.', '/media/', '/media',
      `/media/${id}-original.jpg`, `/media/${id}-thumb.jpg/../../gallery.json`, `/media/${id}-thumb.jpg%2f..%2f..%2fgallery.json`,
      `/media/..\\${id}-thumb.jpg`, `/media/${id}-thumb.jpg%00`, `/media/${id}-thumb.JPG`, `/media/${id.toUpperCase()}-thumb.jpg`,
      `/media/original/${id}/../../gallery.json`, `/media/original/..%2fgallery.json`, '/media/original/gallery.json',
      `/media/original/${id}.jpg`, `/media/original/${id}%2f..`, '/media/original/', '/media/original',
    ];
    for (const cookie of [undefined, admin.cookie]) {
      for (const attack of attacks) {
        const res = await app.get(attack, { headers: cookie ? { Cookie: cookie } : {} });
        assert.ok([401, 404].includes(res.status), `${attack} -> ${res.status}`);
        assert.equal(res.buffer.includes('"albums"'), false, `${attack} leaked data`);
        assert.equal(res.buffer.includes(BASE_JPEG), false, `${attack} leaked an image`);
      }
    }
  });

  it('never serves server code, config, or the data folder through the static handler', async () => {
    const attacks = [
      '/../server.js', '/../package.json', '/../.env', '/%2e%2e/server/config.js', '/css/..%2f..%2fserver%2fconfig.js', '/js/../../package.json',
      '/..%5c..%5cpackage.json', '/css/../../.env', '/%2e%2e%2f%2e%2e%2fetc/passwd', '/.env', '/.git/config', '/server/config.js',
      '/gallery.json', '/data/gallery.json', '/photos', '/photos/x.jpg', '/package.json', '/Dockerfile',
      `/${path.relative(path.join(__dirname, '..'), app.dir)}/gallery.json`,
    ];
    for (const attack of attacks) {
      const res = await app.get(attack, { headers: { Cookie: admin.cookie } });
      assert.equal(res.status, 404, attack);
      assert.equal(/MASTER_PASSWORD|"albums"|require\(/.test(res.text()), false, attack);
    }
  });

  it('serves only the explicit pages for HTML, and the login page only at /admin/login', async () => {
    assert.equal((await app.get('/admin/login')).status, 200);
    assert.equal((await app.get('/index.html')).status, 404);
    assert.equal((await app.get('/login.html')).status, 404);
    assert.equal((await app.get('/admin')).status, 404);
    assert.equal((await app.get('/album/Not_A_Slug')).status, 404);
  });

  it('keeps the owner-only code and styles from everyone else, in every spelling', async () => {
    const spellings = ['/js/admin/index.js', '/js//admin/index.js', '/js/%61dmin/index.js', '/js/admin/./index.js', '/css/admin.css', '/css//admin.css', '/css/%61dmin.css'];
    for (const spelling of spellings) {
      const anonymous = await app.get(spelling);
      assert.equal(anonymous.status, 404, spelling);
      assert.deepEqual(anonymous.json(), { error: 'Not found' }, 'looks exactly like a missing file');
    }
    for (const real of ['/js/admin/index.js', '/css/admin.css']) {
      const owner = await app.get(real, { headers: { Cookie: admin.cookie } });
      assert.equal(owner.status, 200, real);
    }
    assert.equal((await app.get('/js/admin/index.js', { headers: { Cookie: 'gallery_session=x.y' } })).status, 404);
  });
});


describe('upload validation', () => {
  let app;
  let admin;
  let album;
  before(async () => {
    app = await startServer();
    admin = await app.admin();
    album = (await admin.post('/api/albums', { title: 'Strict' })).json().album;
  });
  after(() => app.close());

  const photoFiles = () => fs.readdir(app.store.photosDir);
  const jpeg = (data, filename = 'x.jpg') => ({ data, filename, type: 'image/jpeg' });
  const rejects = async (parts, status, pattern) => {
    const before = await photoFiles();
    const res = await admin.upload(album.id, parts);
    assert.equal(res.status, status, res.text());
    if (pattern) assert.match(res.json().error, pattern);
    assert.deepEqual(await photoFiles(), before, 'a rejected upload must not leave files behind');
    assert.equal((await app.get(`/api/albums/${album.slug}`)).json().album.count, 0, 'nor a record');
  };

  it('accepts JPEG, PNG and WebP originals', async () => {
    for (const original of [jpeg(BASE_JPEG), { data: TINY_PNG, filename: 'a.png', type: 'image/png' }, { data: TINY_WEBP, filename: 'a.webp', type: 'image/webp' }]) {
      assert.equal((await admin.upload(album.id, photoParts({ original }))).status, 201);
    }
    const ext = (await photoFiles()).filter((f) => f.includes('-original.')).map((f) => f.split('.').pop()).sort();
    assert.deepEqual(ext, ['jpg', 'png', 'webp']);
    for (const photo of (await app.get(`/api/albums/${album.slug}`)).json().album.photos) await admin.del(`/api/photos/${photo.id}`);
  });

  it('checks magic bytes, not the file name or Content-Type', async () => {
    const html = Buffer.from('<script>alert(1)</script>');
    await rejects(photoParts({ original: jpeg(html, 'evil.jpg') }), 415, /original/);
    await rejects(photoParts({ original: { data: Buffer.from('GIF89a....'), filename: 'a.jpg', type: 'image/jpeg' } }), 415, /original/);
    await rejects(photoParts({ original: jpeg(Buffer.alloc(0)) }), 400, /original/);
    await rejects(photoParts({ display: { data: TINY_PNG, filename: 'display.jpg', type: 'image/jpeg' } }), 415, /display/);
    await rejects(photoParts({ thumb: { data: TINY_WEBP, filename: 'thumb.jpg', type: 'image/jpeg' } }), 415, /thumb/);
    await rejects(photoParts({ thumb: jpeg(html) }), 415, /thumb/);
    await rejects(photoParts({ display: jpeg(FAKE_JPEG) }), 415, /valid JPEG/);
    await rejects(photoParts({ thumb: jpeg(BASE_JPEG.subarray(0, 100)) }), 415, /valid JPEG/);
  });

  it('needs all three images and a valid meta field', async () => {
    for (const missing of ['original', 'display', 'thumb']) {
      const parts = photoParts();
      delete parts[missing];
      await rejects(parts, 400, new RegExp(missing));
    }
    const noMeta = photoParts();
    delete noMeta.meta;
    await rejects(noMeta, 400, /meta/);
    await rejects(photoParts({ meta: 'nope' }), 400);
    await rejects({ ...photoParts(), meta: JSON.stringify({ width: 0, height: 1 }) }, 400);
    await rejects({ ...photoParts(), meta: JSON.stringify({ width: 10, height: 10, caption: 'c'.repeat(2000) }) }, 400);
  });

  it('refuses requests that are not multipart or are malformed', async () => {
    const json = await admin.call('POST', `/api/albums/${album.id}/photos`, { json: { original: 'x' } });
    assert.equal(json.status, 415);
    const form = await uploadForm(photoParts());
    const wrongBoundary = await admin.call('POST', `/api/albums/${album.id}/photos`, {
      body: form.body, headers: { 'Content-Type': 'multipart/form-data; boundary=somethingelse' },
    });
    assert.equal(wrongBoundary.status, 400);
    const truncated = await admin.call('POST', `/api/albums/${album.id}/photos`, {
      body: form.body.subarray(0, Math.floor(form.body.length / 2)), headers: { 'Content-Type': form.type },
    });
    assert.equal(truncated.status, 400);
    assert.equal((await app.get(`/api/albums/${album.slug}`)).json().album.count, 0);
  });

  it('answers 404 for an unknown album before reading the body', async () => {
    const res = await admin.upload('e'.repeat(24), photoParts());
    assert.equal(res.status, 404);
    assert.equal((await admin.upload('not-an-id', photoParts())).status, 404);
  });

  it('refuses a body declared larger than the limit with 413 and closes the connection', async () => {
    const reply = await new Promise((resolve, reject) => {
      const socket = net.connect(app.port, '127.0.0.1');
      let data = '';
      socket.setTimeout(5000, () => reject(new Error('no reply')));
      socket.on('data', (chunk) => (data += chunk));
      socket.on('close', () => resolve(data));
      socket.on('error', reject);
      socket.write(
        [
          `POST /api/albums/${album.id}/photos HTTP/1.1`,
          'Host: 127.0.0.1',
          `Cookie: ${admin.cookie}`,
          'X-Gallery-Request: 1',
          'Content-Type: multipart/form-data; boundary=x',
          `Content-Length: ${MAX_UPLOAD_BYTES + 1}`,
          '',
          '',
        ].join('\r\n'),
      );
    });
    assert.match(reply, /^HTTP\/1\.1 413 /);
    assert.match(reply, /Connection: close/i);
    assert.match(reply, /Request body too large/);
  });
});

describe('public pages', () => {
  let app;
  before(async () => {
    app = await startServer();
  });
  after(() => app.close());

  async function* publicFiles(dir = PUBLIC_DIR) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) yield* publicFiles(full);
      else yield full;
    }
  }

  it('the app page says nothing about editing or signing in', async () => {
    for (const url of ['/', '/album/anything']) {
      const html = (await app.get(url)).text();
      assert.doesNotMatch(html, /admin|login|sign in|password|edit/i, url);
      assert.doesNotMatch(html, /<a[^>]*href="[^"]*(admin|login)/i, url);
    }
  });

  it('no file in public/ links to the login page', async () => {
    for await (const file of publicFiles()) {
      const text = await fs.readFile(file, 'utf8');
      assert.equal(text.includes('admin/login'), false, `${path.relative(PUBLIC_DIR, file)} mentions the login address`);
    }
  });

  it('public code and styles do not mention the owner tools (only the loader may)', async () => {
    const ownerOnly = (rel) => rel.startsWith(`js${path.sep}admin${path.sep}`) || rel === path.join('css', 'admin.css');
    const mayMention = new Set(['login.html', path.join('js', 'login.js'), path.join('js', 'app.js')]); // sign-in page, and the loader
    for await (const file of publicFiles()) {
      const rel = path.relative(PUBLIC_DIR, file);
      if (ownerOnly(rel) || mayMention.has(rel) || !/\.(html|css|js|svg)$/.test(rel)) continue;
      assert.doesNotMatch(await fs.readFile(file, 'utf8'), /admin|login|password/i, `${rel} should not mention it`);
    }
  });

  it('uses no inline scripts or styles, so the Content-Security-Policy can stay strict', async () => {
    for (const page of ['index.html', 'login.html']) {
      const html = await fs.readFile(path.join(PUBLIC_DIR, page), 'utf8');
      assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i, `${page}: inline <script>`);
      assert.doesNotMatch(html, /<style[\s>]/i, `${page}: <style>`);
      assert.doesNotMatch(html, /\sstyle\s*=/i, `${page}: style attribute`);
      assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${page}: inline event handler`);
    }
  });

  it('never loads anything from another site', async () => {
    for await (const file of publicFiles()) {
      if (!/\.(html|css|js)$/.test(file)) continue;
      const text = await fs.readFile(file, 'utf8');
      const external = text.match(/(?:src|href)\s*=\s*["']https?:\/\/|url\(\s*["']?https?:\/\/|@import\s+["']?https?:|import\s*\(?\s*["']https?:/gi);
      assert.equal(external, null, `${path.relative(PUBLIC_DIR, file)} references another site`);
    }
  });
});
