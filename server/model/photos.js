// Photo operations on the `db` draft (see store.update). Files on disk are handled elsewhere (photo-files.js).
const { HttpError } = require('../lib/errors');
const { findAlbum } = require('./albums');

function findPhoto(db, id) {
  if (!Object.hasOwn(db.photos, id)) throw new HttpError(404, 'Photo not found');
  return db.photos[id];
}

/** Add a finished photo record to the end of an album. */
function addPhoto(db, albumId, photo) {
  const album = findAlbum(db, albumId);
  db.photos[photo.id] = photo;
  album.photoIds.push(photo.id);
  return photo;
}

function detach(album, photoId) {
  album.photoIds = album.photoIds.filter((id) => id !== photoId);
  if (album.coverPhotoId === photoId) album.coverPhotoId = null;
}

/** Apply { caption?, albumId? }. A different albumId moves the photo to the end of that album. */
function updatePhoto(db, id, patch) {
  const photo = findPhoto(db, id);
  if (patch.albumId !== undefined && patch.albumId !== photo.albumId) {
    const target = findAlbum(db, patch.albumId);
    detach(findAlbum(db, photo.albumId), id);
    target.photoIds.push(id);
    photo.albumId = target.id;
  }
  if (patch.caption !== undefined) photo.caption = patch.caption;
  return photo;
}

/** Remove the photo record. Returns it so the caller can delete its files. */
function removePhoto(db, id) {
  const photo = findPhoto(db, id);
  const album = db.albums.find((a) => a.id === photo.albumId);
  if (album) detach(album, id);
  delete db.photos[id];
  return photo;
}

module.exports = { findPhoto, addPhoto, updatePhoto, removePhoto };
