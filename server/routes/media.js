// Image files. Thumbs and display images are public and cached for a year (their names never change).
// Originals still contain GPS data, so they are for the owner only.
const path = require('node:path');
const { HttpError } = require('../lib/errors');
const { sendFile } = require('../lib/static');
const { isStoredFile } = require('../lib/ids');

const notFound = () => new HttpError(404, 'Not found');

function register(router, { store, auth }) {
  // :id and :file are checked by the router (strict patterns), so they can never contain "/" or "..".
  router.get('/media/original/:id', async (req, res, { id }) => {
    auth.requireAdmin(req);
    const { photos } = store.read();
    const name = Object.hasOwn(photos, id) ? photos[id].files.original : null;
    if (!isStoredFile(name)) throw notFound();
    const sent = await sendFile(req, res, path.join(store.photosDir, name), { cacheControl: 'private, no-store' });
    if (!sent) throw notFound();
  });

  router.get('/media/:file', async (req, res, { file }) => {
    const sent = await sendFile(req, res, path.join(store.photosDir, file), {
      cacheControl: 'public, max-age=31536000, immutable',
    });
    if (!sent) throw notFound();
  });
}

module.exports = { register };
