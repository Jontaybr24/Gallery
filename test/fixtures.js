// Test data: tiny real images made with ImageMagick, and builders that add metadata to a JPEG.
// Kept apart from the tests so the tests read as plain checks.

const BASE_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAMABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAUG/8QAGRAAAQUAAAAAAAAAAAAAAAAAAAMTFVFi/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgX/xAAXEQEAAwAAAAAAAAAAAAAAAAAAAhIU/9oADAMBAAIRAxEAPwCPJaEloy76lh9Sylrkdn//2Q==',
  'base64',
);

// Progressive JPEG: several scans, so the end of the image is not right after the first scan.
const PROGRESSIVE_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wgARCAAMABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAMF/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgT/2gAMAwEAAhADEAAAAZMpSv/EABcQAQADAAAAAAAAAAAAAAAAAAABEhP/2gAIAQEAAQUC0aLStL//xAAVEQEBAAAAAAAAAAAAAAAAAAAAEf/aAAgBAwEBPwGv/8QAFREBAQAAAAAAAAAAAAAAAAAAABP/2gAIAQIBAT8Bo//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEABj8CH//EABYQAQEBAAAAAAAAAAAAAAAAAABhcf/aAAgBAQABPyHbaij/2gAMAwEAAgADAAAAEPv/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/ED//xAAVEQEBAAAAAAAAAAAAAAAAAAAAEf/aAAgBAgEBPxCn/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABPxAAB//Z',
  'base64',
);

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGEAIAAAAh95TvAAAAMElEQVQY02Nctqyi4v9/BqIBy3Opd7tvLSdFg/TbXbeWkWjDTVJseCH9jnQbSPEDAIOlGSTqtggaAAAAAElFTkSuQmCC',
  'base64',
);

const TINY_WEBP = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAADQAQCdASoIAAYAAgA0JaACdLoB+AADsAD+9j/f/jduMN+C7/zNExzH8QAAAA==', 'base64');

/** A JPEG-looking buffer that is not a real image (right magic bytes, nothing else). */
const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);

/** Insert raw segments right after the JPEG start marker. */
function insertSegments(jpeg, ...segments) {
  return Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);
}

/** A JPEG segment: marker byte (e.g. 0xe1) + length + payload. */
function segment(marker, payload) {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

// ---- EXIF builder -------------------------------------------------------------------------

const TYPE_ID = { ascii: 2, short: 3, long: 4, rational: 5 };

function encodeValue(type, values, le) {
  if (type === 'ascii') return Buffer.from(`${values}\0`, 'latin1');
  const size = { short: 2, long: 4, rational: 4 }[type];
  const flat = type === 'rational' ? values.flat() : values;
  const buf = Buffer.alloc(flat.length * size);
  flat.forEach((v, i) => {
    if (size === 2) (le ? buf.writeUInt16LE : buf.writeUInt16BE).call(buf, v, i * 2);
    else (le ? buf.writeUInt32LE : buf.writeUInt32BE).call(buf, v, i * 4);
  });
  return buf;
}

/** One IFD (table plus out-of-line values) that will sit at `offset` inside the TIFF block. */
function layoutIfd(entries, offset, le) {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const w16 = (buf, v, at) => (le ? buf.writeUInt16LE(v, at) : buf.writeUInt16BE(v, at));
  const w32 = (buf, v, at) => (le ? buf.writeUInt32LE(v, at) : buf.writeUInt32BE(v, at));
  const table = Buffer.alloc(2 + sorted.length * 12 + 4);
  w16(table, sorted.length, 0);
  const extra = [];
  let next = offset + table.length;
  sorted.forEach((entry, i) => {
    const value = encodeValue(entry.type, entry.values, le);
    const count = entry.type === 'ascii' ? value.length : entry.values.length;
    const at = 2 + i * 12;
    w16(table, entry.tag, at);
    w16(table, TYPE_ID[entry.type], at + 2);
    w32(table, count, at + 4);
    if (value.length <= 4) {
      value.copy(table, at + 8);
    } else {
      w32(table, next, at + 8);
      const padded = value.length % 2 ? Buffer.concat([value, Buffer.alloc(1)]) : value;
      extra.push(padded);
      next += padded.length;
    }
  });
  return Buffer.concat([table, ...extra]);
}

/**
 * An APP1 EXIF segment. ifd0 / exif / gps are lists of { tag, type, values }.
 * Pointers to the sub-IFDs (0x8769 and 0x8825) are added for you.
 */
function buildExifSegment({ littleEndian = true, ifd0 = [], exif = [], gps = [] } = {}) {
  const le = littleEndian;
  const pointer = (tag) => ({ tag, type: 'long', values: [0] });
  const withPointers = (offsets) => [
    ...ifd0,
    ...(exif.length ? [{ ...pointer(0x8769), values: [offsets.exif] }] : []),
    ...(gps.length ? [{ ...pointer(0x8825), values: [offsets.gps] }] : []),
  ];
  const size0 = layoutIfd(withPointers({ exif: 0, gps: 0 }), 8, le).length;
  const exifAt = 8 + size0;
  const exifBytes = exif.length ? layoutIfd(exif, exifAt, le) : Buffer.alloc(0);
  const gpsAt = exifAt + exifBytes.length;
  const gpsBytes = gps.length ? layoutIfd(gps, gpsAt, le) : Buffer.alloc(0);
  const ifd0Bytes = layoutIfd(withPointers({ exif: exifAt, gps: gpsAt }), 8, le);

  const header = Buffer.alloc(8);
  header.write(le ? 'II' : 'MM', 0, 'latin1');
  if (le) {
    header.writeUInt16LE(42, 2);
    header.writeUInt32LE(8, 4);
  } else {
    header.writeUInt16BE(42, 2);
    header.writeUInt32BE(8, 4);
  }
  const tiff = Buffer.concat([header, ifd0Bytes, exifBytes, gpsBytes]);
  return segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]));
}

/** A realistic EXIF block: camera, lens, exposure settings, a date, and a GPS position. */
function sampleExifSegment(options = {}) {
  return buildExifSegment({
    ...options,
    ifd0: [
      { tag: 0x010f, type: 'ascii', values: 'Canon' },
      { tag: 0x0110, type: 'ascii', values: 'Canon EOS R5' },
    ],
    exif: [
      { tag: 0x829a, type: 'rational', values: [[1, 250]] },
      { tag: 0x829d, type: 'rational', values: [[28, 10]] },
      { tag: 0x8827, type: 'short', values: [200] },
      { tag: 0x9003, type: 'ascii', values: '2024:05:12 14:03:22' },
      { tag: 0x920a, type: 'rational', values: [[35, 1]] },
      { tag: 0xa434, type: 'ascii', values: 'RF35mm F1.8 MACRO IS STM' },
    ],
    gps: [
      { tag: 0x0001, type: 'ascii', values: 'N' },
      { tag: 0x0002, type: 'rational', values: [[48, 1], [51, 1], [30, 1]] },
      { tag: 0x0003, type: 'ascii', values: 'E' },
      { tag: 0x0004, type: 'rational', values: [[2, 1], [21, 1], [7, 1]] },
    ],
  });
}

module.exports = {
  BASE_JPEG,
  PROGRESSIVE_JPEG,
  TINY_PNG,
  TINY_WEBP,
  FAKE_JPEG,
  insertSegments,
  segment,
  buildExifSegment,
  sampleExifSegment,
};
