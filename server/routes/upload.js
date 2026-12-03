// Owner-only photo upload: POST /api/albums/:id/photos with a multipart form holding the
// original, the browser-made display and thumb JPEGs, and a JSON `meta` field. One photo per request.
const { guarded } = require('../lib/router');
const { HttpError } = require('../lib/errors');
const { sendJson, readBody } = require('../lib/http');
const { parseMultipart } = require('../lib/multipart');
const { sniffImage, IMAGE_EXTENSION } = require('../lib/magic');
const { stripJpegMetadata } = require('../lib/jpeg');
const { newId } = require('../lib/ids');
const { findAlbum } = require('../model/albums');
const { addPhoto } = require('../model/photos');
const { parseUploadMeta } = require('../model/input');
const { photoView } = require('../model/views');
const { fileNames, savePhotoFiles, deletePhotoFiles } = require('../photo-files');
const { MAX_UPLOAD_BYTES } = require('../limits');

function fileData(files, name) {
  const file = files[name];
  if (!file || file.data.length === 0) throw new HttpError(400, `Missing "${name}" file`);
  return file.data;
}

/** Read and check the request body -> { original, ext, display, thumb, meta }. Types come from magic bytes only. */
async function readPhotoUpload(req) {
  const body = await readBody(req, MAX_UPLOAD_BYTES);
  const { fields, files } = parseMultipart(body, req.headers['content-type']);

  const original = fileData(files, 'original');
  const kind = sniffImage(original);
  if (!kind) throw new HttpError(415, 'The original must be a JPEG, PNG or WebP image');

  const derived = {};
  for (const name of ['display', 'thumb']) {
    const data = fileData(files, name);
    if (sniffImage(data) !== 'jpeg') throw new HttpError(415, `The ${name} image must be a JPEG`);
    try {
      derived[name] = stripJpegMetadata(data); // public files never carry EXIF or GPS
    } catch {
      throw new HttpError(415, `The ${name} image is not a valid JPEG`);
    }
  }
  return { original, ext: IMAGE_EXTENSION[kind], ...derived, meta: parseUploadMeta(fields.meta) };
}

function register(router, { store, auth }) {
  const admin = guarded(router, auth.requireAdmin);

  admin.post('/api/albums/:id/photos', async (req, res, { id: albumId }) => {
    findAlbum(store.read(), albumId); // 404 before a large body is read
    const upload = await readPhotoUpload(req);

    const id = newId();
    const files = fileNames(id, upload.ext);
    const { meta } = upload;
    const photo = {
      id,
      albumId,
      caption: meta.caption,
      width: meta.width,
      height: meta.height,
      takenAt: meta.takenAt,
      exif: meta.exif,
      uploadedAt: new Date().toISOString(),
      files,
    };

    await savePhotoFiles(store.photosDir, files, upload);
    try {
      await store.update((db) => addPhoto(db, albumId, photo));
    } catch (err) {
      await deletePhotoFiles(store.photosDir, [photo]); // e.g. the album was deleted meanwhile
      throw err;
    }
    sendJson(res, 201, { photo: photoView(photo) });
  });
}

module.exports = { register };
