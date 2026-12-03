// Owner-only routes for albums and photo details. Every route here is registered through `admin`,
// a view of the router that checks the login first, so a route cannot forget to require it.
// (Uploading a photo is in upload.js.)
const { guarded } = require('../lib/router');
const { sendJson, readJson } = require('../lib/http');
const albums = require('../model/albums');
const photos = require('../model/photos');
const input = require('../model/input');
const { albumSummary, photoView } = require('../model/views');
const { deletePhotoFiles } = require('../photo-files');

function register(router, { store, auth }) {
  const admin = guarded(router, auth.requireAdmin);
  const ok = (res) => sendJson(res, 200, { ok: true });

  admin.post('/api/albums', async (req, res) => {
    const data = input.parseAlbumCreate(await readJson(req));
    const album = await store.update((db) => albumSummary(db, albums.createAlbum(db, data)));
    sendJson(res, 201, { album });
  });

  admin.put('/api/albums/order', async (req, res) => {
    const ids = input.parseIdList(await readJson(req), 'ids');
    await store.update((db) => albums.reorderAlbums(db, ids));
    ok(res);
  });

  admin.patch('/api/albums/:id', async (req, res, { id }) => {
    const patch = input.parseAlbumPatch(await readJson(req));
    const album = await store.update((db) => albumSummary(db, albums.updateAlbum(db, id, patch)));
    sendJson(res, 200, { album });
  });

  admin.delete('/api/albums/:id', async (req, res, { id }) => {
    const removed = await store.update((db) => albums.deleteAlbum(db, id));
    await deletePhotoFiles(store.photosDir, removed);
    ok(res);
  });

  admin.put('/api/albums/:id/order', async (req, res, { id }) => {
    const photoIds = input.parseIdList(await readJson(req), 'photoIds');
    await store.update((db) => albums.reorderPhotos(db, id, photoIds));
    ok(res);
  });

  admin.patch('/api/photos/:id', async (req, res, { id }) => {
    const patch = input.parsePhotoPatch(await readJson(req));
    const photo = await store.update((db) => photoView(photos.updatePhoto(db, id, patch)));
    sendJson(res, 200, { photo });
  });

  admin.delete('/api/photos/:id', async (req, res, { id }) => {
    const removed = await store.update((db) => photos.removePhoto(db, id));
    await deletePhotoFiles(store.photosDir, [removed]);
    ok(res);
  });
}

module.exports = { register };
