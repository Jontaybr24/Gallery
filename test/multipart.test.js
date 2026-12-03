// Multipart parser: real browser-style bodies (built with the platform's FormData), plus hand-made edge cases.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { parseMultipart } = require('../server/lib/multipart');
const { MAX_MULTIPART_PARTS } = require('../server/limits');

/** Encode parts the way a browser does. parts: { name: string | { data, filename, type } } */
async function encode(parts) {
  const form = new FormData();
  for (const [name, value] of Object.entries(parts)) {
    if (typeof value === 'string') form.append(name, value);
    else form.append(name, new Blob([value.data], { type: value.type || 'application/octet-stream' }), value.filename);
  }
  const response = new Response(form);
  return { body: Buffer.from(await response.arrayBuffer()), type: response.headers.get('content-type') };
}

/** Hand-built body with an explicit boundary. Each part is [headerLines, dataBuffer]. */
function manual(boundary, parts, { preamble = '', epilogue = '', close = true } = {}) {
  const chunks = [Buffer.from(preamble)];
  for (const [headers, data] of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n${headers.join('\r\n')}\r\n\r\n`), Buffer.from(data), Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(close ? `--${boundary}--\r\n${epilogue}` : `--${boundary}`));
  return Buffer.concat(chunks);
}
const disposition = (name, filename) => `Content-Disposition: form-data; name="${name}"${filename === undefined ? '' : `; filename="${filename}"`}`;
const bad = (fn) => assert.throws(fn, (err) => err.status === 400 || err.status === 415);

describe('parseMultipart with browser-encoded bodies', () => {
  it('reads files and fields, keeping binary data byte for byte', async () => {
    const original = crypto.randomBytes(100_000);
    const { body, type } = await encode({
      original: { data: original, filename: 'IMG_0001.JPG', type: 'image/jpeg' },
      thumb: { data: Buffer.from([0xff, 0xd8, 0xff]), filename: 'thumb.jpg', type: 'image/jpeg' },
      meta: '{"width":4000,"height":3000}',
    });
    const { fields, files } = parseMultipart(body, type);
    assert.equal(fields.meta, '{"width":4000,"height":3000}');
    assert.equal(files.original.filename, 'IMG_0001.JPG');
    assert.equal(files.original.contentType, 'image/jpeg');
    assert.ok(files.original.data.equals(original));
    assert.deepEqual([...files.thumb.data], [0xff, 0xd8, 0xff]);
    assert.deepEqual(Object.keys(files).sort(), ['original', 'thumb']);
  });

  it('keeps data that contains CRLF, dashes and boundary-like text', async () => {
    const tricky = Buffer.from('line1\r\n--not-the-boundary\r\n--\r\n\r\n\r\nend\r\n');
    const { body, type } = await encode({ file: { data: tricky, filename: 'a.bin' } });
    assert.ok(parseMultipart(body, type).files.file.data.equals(tricky));
  });

  it('handles an empty file and an empty field', async () => {
    const { body, type } = await encode({ empty: { data: Buffer.alloc(0), filename: 'e.bin' }, note: '' });
    const { fields, files } = parseMultipart(body, type);
    assert.equal(files.empty.data.length, 0);
    assert.equal(fields.note, '');
  });

  it('reads UTF-8 text and file names', async () => {
    const { body, type } = await encode({ caption: 'Café at 7 – 日本', f: { data: Buffer.from('x'), filename: 'Zürich ✓.jpg' } });
    const { fields, files } = parseMultipart(body, type);
    assert.equal(fields.caption, 'Café at 7 – 日本');
    assert.equal(files.f.filename, 'Zürich ✓.jpg');
  });
});

describe('parseMultipart with hand-made bodies', () => {
  const type = 'multipart/form-data; boundary=XyZ';

  it('accepts a quoted boundary, extra parameters, a preamble and an epilogue', () => {
    const body = manual('b-1', [[[disposition('a')], 'one']], { preamble: 'ignore me\r\n', epilogue: 'trailing junk' });
    assert.equal(parseMultipart(body, 'multipart/form-data; charset=utf-8; boundary="b-1"').fields.a, 'one');
  });

  it('treats a part with filename="" as a file', () => {
    const body = manual('XyZ', [[[disposition('f', ''), 'Content-Type: image/png'], 'data']]);
    const { files } = parseMultipart(body, type);
    assert.equal(files.f.filename, '');
    assert.equal(files.f.contentType, 'image/png');
  });

  it('does not let a field called __proto__ touch prototypes', () => {
    const body = manual('XyZ', [[[disposition('__proto__')], 'x']]);
    const { fields } = parseMultipart(body, type);
    assert.equal(Object.getPrototypeOf(fields), null);
    assert.equal(({}).x, undefined);
  });

  it('rejects a body that is not multipart or has no usable boundary', () => {
    const body = manual('XyZ', [[[disposition('a')], 'x']]);
    bad(() => parseMultipart(body, 'application/json'));
    bad(() => parseMultipart(body, undefined));
    bad(() => parseMultipart(body, 'multipart/form-data'));
    bad(() => parseMultipart(body, `multipart/form-data; boundary=${'a'.repeat(71)}`));
    bad(() => parseMultipart(body, 'multipart/form-data; boundary=bad"quote'));
  });

  it('rejects bodies that do not contain the boundary or are cut short', () => {
    bad(() => parseMultipart(Buffer.from('just text'), type));
    bad(() => parseMultipart(manual('XyZ', [[[disposition('a')], 'x']], { close: false }), type));
    bad(() => parseMultipart(Buffer.from('--XyZ\r\nContent-Disposition: form-data; name="a"\r\n\r\ndata-without-end'), type));
    bad(() => parseMultipart(Buffer.from('--XyZ'), type));
    bad(() => parseMultipart(Buffer.from('--XyZgarbage'), type));
  });

  it('rejects parts without a name, with another disposition, or with endless headers', () => {
    bad(() => parseMultipart(manual('XyZ', [[['Content-Disposition: form-data'], 'x']]), type));
    bad(() => parseMultipart(manual('XyZ', [[['Content-Disposition: attachment; name="a"'], 'x']]), type));
    bad(() => parseMultipart(manual('XyZ', [[['Content-Type: text/plain'], 'x']]), type));
    const huge = manual('XyZ', [[[disposition('a'), `X-Pad: ${'p'.repeat(20_000)}`], 'x']]);
    bad(() => parseMultipart(huge, type));
  });

  it('rejects duplicate names and too many parts', () => {
    bad(() => parseMultipart(manual('XyZ', [[[disposition('a')], '1'], [[disposition('a')], '2']]), type));
    bad(() => parseMultipart(manual('XyZ', [[[disposition('a')], '1'], [[disposition('a', 'f')], '2']]), type));
    const many = Array.from({ length: MAX_MULTIPART_PARTS + 1 }, (_, i) => [[disposition(`f${i}`)], 'x']);
    bad(() => parseMultipart(manual('XyZ', many), type));
    const allowed = Array.from({ length: MAX_MULTIPART_PARTS }, (_, i) => [[disposition(`f${i}`)], 'x']);
    assert.equal(Object.keys(parseMultipart(manual('XyZ', allowed), type).fields).length, MAX_MULTIPART_PARTS);
  });
});
