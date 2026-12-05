// Album operations. Each function changes the `db` draft it is given (see store.update) and
// throws HttpError when something does not exist or does not fit. No file or network access here.
const { HttpError } = require('../lib/errors');
const { newId } = require('../lib/ids');
const { uniqueSlug } = require('../lib/slug');

function findAlbum(db, id) {
  const album = db.albums.find((a) => a.id === id);
  if (!album) throw new HttpError(404, 'Album not found');
  return album;
}

/** `items` re-sorted to follow `ids`. Items missing from `ids` keep their relative order at the end. */
function applyOrder(items, ids, keyOf) {
  const byKey = new Map(items.map((item) => [keyOf(item), item]));
  const seen = new Set();
  const ordered = [];
  for (const id of ids) {
    if (!byKey.has(id)) throw new HttpError(400, 'The list contains an id that does not exist here');
    if (seen.has(id)) throw new HttpError(400, 'The list contains the same id twice');
    seen.add(id);
    ordered.push(byKey.get(id));
  }
  for (const item of items) if (!seen.has(keyOf(item))) ordered.push(item);
  return ordered;
}

function createAlbum(db, { title, description }, now = new Date()) {
  const album = {
    id: newId(),
    slug: uniqueSlug(title, db.albums),
    title,
    description,
    coverPhotoId: null,
    createdAt: now.toISOString(),
    hidden: true,
    photoIds: [],
  };
  db.albums.push(album);
  return album;
}

/** Apply { title?, description?, coverPhotoId? }. A new title makes a new slug (kept unique). */
function updateAlbum(db, id, patch) {
  const album = findAlbum(db, id);
  if (patch.title !== undefined && patch.title !== album.title) {
    album.title = patch.title;
    album.slug = uniqueSlug(patch.title, db.albums, album.id);
  }
  if (patch.description !== undefined) album.description = patch.description;
  if (patch.hidden !== undefined) album.hidden = patch.hidden;
  if (patch.coverPhotoId !== undefined) {
    if (patch.coverPhotoId !== null && !album.photoIds.includes(patch.coverPhotoId)) {
      throw new HttpError(400, 'The cover photo must be in this album');
    }
    album.coverPhotoId = patch.coverPhotoId;
  }
  return album;
}

/** Remove the album and its photo records. Returns the removed photos so the caller can delete their files. */
function deleteAlbum(db, id) {
  const album = findAlbum(db, id);
  const removed = [];
  for (const photoId of album.photoIds) {
    if (db.photos[photoId]) removed.push(db.photos[photoId]);
    delete db.photos[photoId];
  }
  db.albums = db.albums.filter((a) => a.id !== id);
  return removed;
}

function reorderAlbums(db, ids) {
  db.albums = applyOrder(db.albums, ids, (album) => album.id);
}

function reorderPhotos(db, albumId, photoIds) {
  const album = findAlbum(db, albumId);
  album.photoIds = applyOrder(album.photoIds, photoIds, (id) => id);
}

module.exports = { findAlbum, createAlbum, updateAlbum, deleteAlbum, reorderAlbums, reorderPhotos };
