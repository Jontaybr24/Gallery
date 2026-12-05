// The JSON shapes sent to browsers. They name image URLs only, never file system paths or original file names.
const mediaUrl = (file) => `/media/${file}`;

function photoView(photo) {
  return {
    id: photo.id,
    albumId: photo.albumId,
    caption: photo.caption,
    width: photo.width,
    height: photo.height,
    takenAt: photo.takenAt,
    exif: photo.exif,
    thumb: mediaUrl(photo.files.thumb),
    display: mediaUrl(photo.files.display),
  };
}

/** The album's cover photo: the chosen one, else the first photo, else null. */
function coverOf(db, album) {
  const chosen = album.coverPhotoId && db.photos[album.coverPhotoId];
  return chosen || db.photos[album.photoIds[0]] || null;
}

function albumSummary(db, album) {
  const cover = coverOf(db, album);
  return {
    id: album.id,
    slug: album.slug,
    title: album.title,
    hidden: album.hidden,
    description: album.description,
    coverPhotoId: cover ? cover.id : null,
    coverThumb: cover ? mediaUrl(cover.files.thumb) : null,
    count: album.photoIds.length,
  };
}

function albumDetail(db, album) {
  const photos = album.photoIds.map((id) => db.photos[id]).filter(Boolean);
  return { ...albumSummary(db, album), photos: photos.map(photoView) };
}

module.exports = { photoView, albumSummary, albumDetail };
