// The three HTML pages, and the fallback that serves everything else from public/.
const path = require('node:path');
const { HttpError } = require('../lib/errors');
const { sendFile, createStaticHandler } = require('../lib/static');

// Files only a signed-in owner may download; anyone else gets the same 404 as for a missing file.
// Written lowercase with forward slashes, matched against the decoded path.
const OWNER_ONLY = ['js/admin/', 'css/admin.css'];

function register(router, { config }) {
  const page = (file) => async (req, res) => {
    const sent = await sendFile(req, res, path.join(config.publicDir, file), { type: 'text/html; charset=utf-8' });
    if (!sent) throw new HttpError(404, 'Not found');
  };
  router.get('/', page('index.html'));
  router.get('/album/:slug', page('index.html')); // the page itself reads the slug from the address
  router.get('/admin/login', page('login.html'));
}

/** Fallback for GET/HEAD requests no route matched: static files. Returns true if it sent one. */
function createAssetHandler({ config, auth }) {
  return createStaticHandler(config.publicDir, {
    allow: (rel, req) => !OWNER_ONLY.some((prefix) => rel.startsWith(prefix)) || auth.isAdmin(req),
  });
}

module.exports = { register, createAssetHandler, OWNER_ONLY };
