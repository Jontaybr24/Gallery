// Checks and cleans everything a client sends before it touches the data. Throws HttpError(400) on bad input.
const { HttpError } = require('../lib/errors');
const { isId } = require('../lib/ids');
const { TITLE_MAX, DESCRIPTION_MAX, CAPTION_MAX, EXIF_TEXT_MAX, MAX_META_BYTES } = require('../limits');

const bad = (message) => new HttpError(400, message);
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** A trimmed string with control characters removed; `multiline` keeps line breaks. */
function cleanText(value, name, { max, multiline = false, required = false }) {
  if (typeof value !== 'string') throw bad(`${name} must be text`);
  let text = value.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '');
  if (!multiline) text = text.replace(/\n+/g, ' ');
  text = text.trim();
  if (required && !text) throw bad(`${name} is required`);
  if (text.length > max) throw bad(`${name} is too long (max ${max} characters)`);
  return text;
}

function parseId(value, name) {
  if (!isId(value)) throw bad(`${name} is not a valid id`);
  return value;
}

function parseAlbumCreate(body) {
  return {
    title: cleanText(body.title, 'Title', { max: TITLE_MAX, required: true }),
    description: body.description === undefined ? '' : cleanText(body.description, 'Description', { max: DESCRIPTION_MAX, multiline: true }),
  };
}

function parseAlbumPatch(body) {
  const patch = {};
  if (body.title !== undefined) patch.title = cleanText(body.title, 'Title', { max: TITLE_MAX, required: true });
  if (body.hidden !== undefined) patch.hidden = !!body.hidden;
  if (body.description !== undefined) patch.description = cleanText(body.description, 'Description', { max: DESCRIPTION_MAX, multiline: true });
  if (body.coverPhotoId !== undefined) patch.coverPhotoId = body.coverPhotoId === null ? null : parseId(body.coverPhotoId, 'coverPhotoId');
  if (Object.keys(patch).length === 0) throw bad('Nothing to update');
  return patch;
}

function parsePhotoPatch(body) {
  const patch = {};
  if (body.caption !== undefined) patch.caption = cleanText(body.caption, 'Caption', { max: CAPTION_MAX, multiline: true });
  if (body.albumId !== undefined) patch.albumId = parseId(body.albumId, 'albumId');
  if (Object.keys(patch).length === 0) throw bad('Nothing to update');
  return patch;
}

/** A list of unique valid ids from body[key]. */
function parseIdList(body, key) {
  const list = body[key];
  if (!Array.isArray(list) || list.length > 100000) throw bad(`${key} must be a list of ids`);
  const seen = new Set();
  for (const id of list) {
    parseId(id, key);
    if (seen.has(id)) throw bad(`${key} contains a duplicate id`);
    seen.add(id);
  }
  return list;
}

const intInRange = (value, name, min, max) => {
  if (!Number.isInteger(value) || value < min || value > max) throw bad(`${name} must be a whole number from ${min} to ${max}`);
  return value;
};

// Camera data is advisory: a value that does not look right is dropped, it never fails an upload.
const exifNumber = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 1000) / 1000 : undefined);
const exifText = (v) => (typeof v === 'string' ? cleanText(v.slice(0, EXIF_TEXT_MAX), 'text', { max: EXIF_TEXT_MAX }) || undefined : undefined);
const exifShutter = (v) => (typeof v === 'string' && /^[0-9][0-9./]{0,11}$/.test(v) ? v : undefined);

/** Only these camera fields are ever stored. Anything else a client sends (GPS included) is dropped. */
function parseExif(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const exif = {
    camera: exifText(raw.camera),
    lens: exifText(raw.lens),
    focalLength: exifNumber(raw.focalLength, 10000),
    aperture: exifNumber(raw.aperture, 1000),
    shutter: exifShutter(raw.shutter),
    iso: exifNumber(raw.iso, 100000000),
  };
  return Object.fromEntries(Object.entries(exif).filter(([, v]) => v !== undefined));
}

const TAKEN_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?$/;

function parseTakenAt(value) {
  return typeof value === 'string' && TAKEN_AT_RE.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** The JSON `meta` field of an upload -> { width, height, takenAt, exif, caption }. */
function parseUploadMeta(text) {
  if (typeof text !== 'string' || !text) throw bad('Missing meta field');
  if (Buffer.byteLength(text) > MAX_META_BYTES) throw bad('meta is too large');
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw bad('meta must be valid JSON');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad('meta must be a JSON object');
  return {
    width: intInRange(raw.width, 'width', 1, 100000),
    height: intInRange(raw.height, 'height', 1, 100000),
    takenAt: parseTakenAt(raw.takenAt),
    exif: parseExif(raw.exif),
    caption: raw.caption === undefined ? '' : cleanText(raw.caption, 'Caption', { max: CAPTION_MAX, multiline: true }),
  };
}

module.exports = { parseAlbumCreate, parseAlbumPatch, parsePhotoPatch, parseIdList, parseUploadMeta, parseExif };
