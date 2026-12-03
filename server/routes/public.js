// Read-only routes anyone can call: the album list, one album with its photos, and the session check.
const { HttpError } = require('../lib/errors');
const { sendJson } = require('../lib/http');
const { albumSummary, albumDetail } = require('../model/views');

function register(router, { store, auth }) {
  router.get('/api/session', (req, res) => {
    sendJson(res, 200, { admin: auth.isAdmin(req) });
  });

  router.get('/api/albums', (req, res) => {
    const db = store.read();
    sendJson(res, 200, { albums: db.albums.map((album) => albumSummary(db, album)) });
  });

  router.get('/api/albums/:slug', (req, res, { slug }) => {
    const db = store.read();
    const album = db.albums.find((a) => a.slug === slug);
    if (!album) throw new HttpError(404, 'Album not found');
    sendJson(res, 200, { album: albumDetail(db, album) });
  });
}

module.exports = { register };
