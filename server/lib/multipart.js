// Hand-written multipart/form-data parser for a request body that is already fully in memory.
// parseMultipart(body, contentType) -> { fields: {name: string}, files: {name: {filename, contentType, data}} }
// Anything malformed throws HttpError(400).
const { HttpError } = require('./errors');
const { MAX_MULTIPART_PARTS, MAX_PART_HEADER_BYTES } = require('../limits');

const CRLF2 = Buffer.from('\r\n\r\n');
const bad = (why) => new HttpError(400, `Malformed multipart body: ${why}`);

function boundaryOf(contentType) {
  if (!/^\s*multipart\/form-data\b/i.test(contentType || '')) throw new HttpError(415, 'Expected multipart/form-data');
  const m = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = m && (m[1] ?? m[2]);
  if (!boundary || boundary.length > 70 || !/^[0-9A-Za-z'()+_,\-./:=? ]+$/.test(boundary)) throw bad('missing or invalid boundary');
  return boundary;
}

function parsePartHeaders(text) {
  const headers = {};
  for (const line of text.split('\r\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return headers;
}

/** Parse `form-data; name="x"; filename="y"` into { name, filename }. Browsers write " inside a value as %22. */
function parseDisposition(value) {
  if (!/^form-data\s*(;|$)/i.test(value || '')) throw bad('part is not form-data');
  const params = {};
  const re = /;\s*([A-Za-z*-]+)\s*=\s*(?:"([^"]*)"|([^;\s]*))/g;
  let m;
  while ((m = re.exec(value))) params[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  return params;
}

function parseMultipart(body, contentType) {
  const boundary = boundaryOf(contentType);
  const open = Buffer.from(`--${boundary}`);
  const sep = Buffer.from(`\r\n--${boundary}`);

  // The body starts with the first boundary, possibly after a preamble we ignore.
  let pos;
  if (body.subarray(0, open.length).equals(open)) {
    pos = open.length;
  } else {
    const at = body.indexOf(sep);
    if (at < 0) throw bad('no boundary found');
    pos = at + sep.length;
  }

  const fields = Object.create(null);
  const files = Object.create(null);
  let parts = 0;
  for (;;) {
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) return { fields, files }; // closing "--"; epilogue ignored
    while (body[pos] === 0x20 || body[pos] === 0x09) pos++;
    if (body[pos] !== 0x0d || body[pos + 1] !== 0x0a) throw bad('expected a line break after the boundary');
    pos += 2;
    if (++parts > MAX_MULTIPART_PARTS) throw bad('too many parts');

    const headerEnd = body.indexOf(CRLF2, pos - 2);
    if (headerEnd < 0 || headerEnd - pos > MAX_PART_HEADER_BYTES) throw bad('bad part headers');
    const headers = parsePartHeaders(headerEnd > pos ? body.toString('utf8', pos, headerEnd) : '');
    const dataStart = headerEnd + 4;
    const dataEnd = body.indexOf(sep, dataStart);
    if (dataEnd < 0) throw bad('missing closing boundary');

    const disposition = parseDisposition(headers['content-disposition']);
    const name = disposition.name;
    if (!name || name.length > 100) throw bad('part without a name');
    if (name in fields || name in files) throw bad(`duplicate field "${name}"`);
    const data = body.subarray(dataStart, dataEnd);
    if (disposition.filename !== undefined) {
      files[name] = { filename: disposition.filename, contentType: headers['content-type'] || '', data };
    } else {
      fields[name] = data.toString('utf8');
    }
    pos = dataEnd + sep.length;
  }
}

module.exports = { parseMultipart };
