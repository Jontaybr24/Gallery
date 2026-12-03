// Random ids and the strict patterns every id, slug and media file name must match.
// These patterns are what keep user-controlled strings out of file paths.
const crypto = require('node:crypto');

const ID_RE = /^[0-9a-f]{24}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MEDIA_FILE_RE = /^[0-9a-f]{24}-(?:thumb|display)\.jpg$/;
const STORED_FILE_RE = /^[0-9a-f]{24}-(?:thumb|display)\.jpg$|^[0-9a-f]{24}-original\.(?:jpg|png|webp)$/;

const newId = () => crypto.randomBytes(12).toString('hex');
const isId = (v) => typeof v === 'string' && ID_RE.test(v);
const isSlug = (v) => typeof v === 'string' && v.length <= 80 && SLUG_RE.test(v);
const isMediaFile = (v) => typeof v === 'string' && MEDIA_FILE_RE.test(v);
const isStoredFile = (v) => typeof v === 'string' && STORED_FILE_RE.test(v);

module.exports = { newId, isId, isSlug, isMediaFile, isStoredFile };
