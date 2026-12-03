// Shared test helpers: a raw HTTP client, a throw-away server with its own data folder,
// a signed-in client, and a builder for upload forms.
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../server/config');
const { createStore } = require('../server/store');
const { createApp } = require('../server/app');

/**
 * Plain HTTP request that sends the path exactly as given (fetch would tidy up "/../" for us).
 * Resolves to { status, headers, buffer, text(), json() }.
 */
function request(port, method, urlPath, { headers = {}, body, json } = {}) {
  return new Promise((resolve, reject) => {
    const sent = { ...headers };
    let payload = body;
    if (json !== undefined) {
      payload = JSON.stringify(json);
      sent['Content-Type'] = 'application/json';
    }
    if (payload !== undefined) sent['Content-Length'] = Buffer.byteLength(payload);
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: sent }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buffer,
          text: () => buffer.toString('utf8'),
          json: () => JSON.parse(buffer.toString('utf8')),
        });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

/**
 * Start the app on a free port with a fresh data folder. Call close() when done.
 * `makeAuth(config)` can supply an auth object with a fake clock.
 */
async function startServer({ password = 'test-password', env = {}, makeAuth } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gallery-test-'));
  const config = loadConfig({ MASTER_PASSWORD: password, DATA_DIR: dir, ...env });
  const store = await createStore(config.dataDir);
  const server = http.createServer(createApp({ config, store, auth: makeAuth && makeAuth(config) }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const ajax = { 'X-Gallery-Request': '1' };

  const app = {
    port,
    dir,
    config,
    store,
    password,
    request: (method, urlPath, opts) => request(port, method, urlPath, opts),
    get: (urlPath, opts) => request(port, 'GET', urlPath, opts),
    /** A mutating request with the required header already added. */
    send: (method, urlPath, { headers, ...opts } = {}) => request(port, method, urlPath, { ...opts, headers: { ...ajax, ...headers } }),
    async login(pw = password) {
      const res = await app.send('POST', '/api/login', { json: { password: pw } });
      if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.text()}`);
      return res.headers['set-cookie'][0].split(';')[0];
    },
    /** A client that sends the login cookie and the required header with every request. */
    async admin() {
      const cookie = await app.login();
      const call = (method, urlPath, { headers, ...opts } = {}) =>
        request(port, method, urlPath, { ...opts, headers: { ...ajax, Cookie: cookie, ...headers } });
      return {
        cookie,
        call,
        get: (urlPath, opts) => call('GET', urlPath, opts),
        post: (urlPath, json) => call('POST', urlPath, { json }),
        patch: (urlPath, json) => call('PATCH', urlPath, { json }),
        put: (urlPath, json) => call('PUT', urlPath, { json }),
        del: (urlPath) => call('DELETE', urlPath),
        /** Upload one photo the way the browser does. */
        async upload(albumId, parts) {
          const form = await uploadForm(parts);
          return call('POST', `/api/albums/${albumId}/photos`, { body: form.body, headers: { 'Content-Type': form.type } });
        },
      };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
  return app;
}

/** Encode upload parts as multipart/form-data. parts: { name: string | { data, filename, type } } */
async function uploadForm(parts) {
  const form = new FormData();
  for (const [name, value] of Object.entries(parts)) {
    if (typeof value === 'string') form.append(name, value);
    else form.append(name, new Blob([value.data], { type: value.type }), value.filename);
  }
  const response = new Response(form);
  return { body: Buffer.from(await response.arrayBuffer()), type: response.headers.get('content-type') };
}

/** The parts of a normal upload; override any of them. */
function photoParts({ original, display, thumb, meta, ...rest } = {}) {
  const { BASE_JPEG } = require('./fixtures');
  return {
    original: original || { data: BASE_JPEG, filename: 'IMG_0001.JPG', type: 'image/jpeg' },
    display: display || { data: BASE_JPEG, filename: 'display.jpg', type: 'image/jpeg' },
    thumb: thumb || { data: BASE_JPEG, filename: 'thumb.jpg', type: 'image/jpeg' },
    meta: JSON.stringify(meta || { width: 16, height: 12, takenAt: '2024-05-12T14:03:22', exif: { camera: 'Canon EOS R5', iso: 200 } }),
    ...rest,
  };
}

module.exports = { request, startServer, uploadForm, photoParts };
