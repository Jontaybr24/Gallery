// Reads camera details from the EXIF block of a JPEG: camera, lens, focal length, aperture, shutter, ISO
// and the date taken. Only the tags listed in TAGS are ever read. The GPS block (location) is never
// opened, because its pointer tag (0x8825) is not in the list. Never throws: bad data gives fewer fields.

const TAGS = {
  make: 0x010f, model: 0x0110, exifPointer: 0x8769,
  exposureTime: 0x829a, fNumber: 0x829d, iso: 0x8827, takenAt: 0x9003, focalLength: 0x920a, lensModel: 0xa434,
};
const IFD0_TAGS = new Set([TAGS.make, TAGS.model, TAGS.exifPointer]);
const EXIF_TAGS = new Set([TAGS.exposureTime, TAGS.fNumber, TAGS.iso, TAGS.takenAt, TAGS.focalLength, TAGS.lensModel]);
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 }; // byte, text, short, long, rational, undefined

/** Read EXIF from the start of a File or Blob -> { takenAt, exif }. */
export async function readExif(blob) {
  try {
    return parseExif(new DataView(await blob.slice(0, 256 * 1024).arrayBuffer()));
  } catch {
    return { takenAt: null, exif: {} };
  }
}

/** Find the TIFF data inside the JPEG's "Exif" APP1 segment -> { start, end } or null. */
function findTiff(view) {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let pos = 2;
  while (pos + 4 <= view.byteLength) {
    if (view.getUint8(pos) !== 0xff) return null;
    const marker = view.getUint8(pos + 1);
    if (marker === 0xff) { pos += 1; continue; } // padding
    if (marker === 0xda || marker === 0xd9) return null; // image data reached: no EXIF
    const length = view.getUint16(pos + 2);
    const isExif = marker === 0xe1 && length >= 8 && view.getUint32(pos + 4) === 0x45786966 && view.getUint16(pos + 8) === 0;
    if (isExif) return { start: pos + 10, end: Math.min(pos + 2 + length, view.byteLength) };
    pos += 2 + length;
  }
  return null;
}

function readText(view, at, count) {
  let end = at;
  while (end < at + count && view.getUint8(end) !== 0) end++;
  return new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + at, end - at)).trim();
}

/** One entry's value: text -> string, short/long -> number, rational -> [numerator, denominator]. */
function readValue(view, tiff, entry, little) {
  const type = view.getUint16(entry + 2, little);
  const count = view.getUint32(entry + 4, little);
  const size = TYPE_SIZE[type];
  if (!size || count === 0 || count > 4096) return undefined;
  const bytes = size * count;
  const at = bytes <= 4 ? entry + 8 : tiff.start + view.getUint32(entry + 8, little);
  if (at < tiff.start || at + bytes > tiff.end) return undefined;
  if (type === 2) return readText(view, at, count);
  if (type === 3) return view.getUint16(at, little);
  if (type === 4) return view.getUint32(at, little);
  if (type === 5) return [view.getUint32(at, little), view.getUint32(at + 4, little)];
  return undefined;
}

/** The wanted tags of one IFD (a table of entries) as { tag: value }. */
function readIfd(view, tiff, offset, little, wanted) {
  const values = {};
  const table = tiff.start + offset;
  if (table < tiff.start || table + 2 > tiff.end) return values;
  const count = view.getUint16(table, little);
  for (let i = 0; i < count; i++) {
    const entry = table + 2 + i * 12;
    if (entry + 12 > tiff.end) break;
    const tag = view.getUint16(entry, little);
    if (!wanted.has(tag)) continue;
    const value = readValue(view, tiff, entry, little);
    if (value !== undefined) values[tag] = value;
  }
  return values;
}

const ratio = (v) => (Array.isArray(v) && v[1] ? v[0] / v[1] : undefined);
const round1 = (n) => Math.round(n * 10) / 10;

function shutterText(v) {
  const seconds = ratio(v);
  if (!seconds || seconds <= 0) return undefined;
  return seconds >= 1 ? String(round1(seconds)) : `1/${Math.round(1 / seconds)}`;
}

function cameraName(make, model) {
  const m = typeof make === 'string' ? make : '';
  const n = typeof model === 'string' ? model : '';
  if (!n) return m;
  return m && !n.toLowerCase().startsWith(m.toLowerCase()) ? `${m} ${n}` : n;
}

/** "2024:05:12 14:03:22" -> "2024-05-12T14:03:22" (local time, no zone), or null if it is not a real date. */
function dateText(value) {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(typeof value === 'string' ? value : '');
  if (!m) return null;
  const text = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  return Number.isNaN(Date.parse(text)) ? null : text;
}

/** Parse EXIF from the first bytes of a JPEG (a DataView) -> { takenAt, exif }. */
export function parseExif(view) {
  const result = { takenAt: null, exif: {} };
  try {
    const tiff = findTiff(view);
    if (!tiff) return result;
    const order = view.getUint16(tiff.start);
    const little = order === 0x4949;
    if ((!little && order !== 0x4d4d) || view.getUint16(tiff.start + 2, little) !== 42) return result;

    const ifd0 = readIfd(view, tiff, view.getUint32(tiff.start + 4, little), little, IFD0_TAGS);
    let sub = {};
    try {
      if (typeof ifd0[TAGS.exifPointer] === 'number') sub = readIfd(view, tiff, ifd0[TAGS.exifPointer], little, EXIF_TAGS);
    } catch {
      // keep what the first table gave us
    }

    const { exif } = result;
    const camera = cameraName(ifd0[TAGS.make], ifd0[TAGS.model]);
    if (camera) exif.camera = camera;
    if (typeof sub[TAGS.lensModel] === 'string' && sub[TAGS.lensModel]) exif.lens = sub[TAGS.lensModel];
    const focal = ratio(sub[TAGS.focalLength]);
    if (focal > 0) exif.focalLength = round1(focal);
    const aperture = ratio(sub[TAGS.fNumber]);
    if (aperture > 0) exif.aperture = round1(aperture);
    const shutter = shutterText(sub[TAGS.exposureTime]);
    if (shutter) exif.shutter = shutter;
    if (typeof sub[TAGS.iso] === 'number' && sub[TAGS.iso] > 0) exif.iso = sub[TAGS.iso];
    result.takenAt = dateText(sub[TAGS.takenAt]);
  } catch {
    // a damaged block: return whatever was read before the problem
  }
  return result;
}
