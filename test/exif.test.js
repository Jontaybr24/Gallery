// Browser-side helpers that can run in Node: the EXIF reader and the text formatting.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { BASE_JPEG, insertSegments, buildExifSegment, sampleExifSegment, segment } = require('./fixtures');

// public/js is an ES module folder (see public/js/package.json), so load it with import().
const load = (name) => import(`../public/js/lib/${name}.js`);
const view = (buf) => new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
const parse = async (jpeg) => (await load('exif')).parseExif(view(jpeg));

describe('EXIF reader', () => {
  const full = {
    takenAt: '2024-05-12T14:03:22',
    exif: { camera: 'Canon EOS R5', lens: 'RF35mm F1.8 MACRO IS STM', focalLength: 35, aperture: 2.8, shutter: '1/250', iso: 200 },
  };

  it('reads camera, lens, settings and date (little-endian)', async () => {
    assert.deepEqual(await parse(insertSegments(BASE_JPEG, sampleExifSegment())), full);
  });

  it('reads the same data from a big-endian block', async () => {
    assert.deepEqual(await parse(insertSegments(BASE_JPEG, sampleExifSegment({ littleEndian: false }))), full);
  });

  it('never returns location data, even when a GPS block is present', async () => {
    const result = await parse(insertSegments(BASE_JPEG, sampleExifSegment()));
    assert.deepEqual(Object.keys(result).sort(), ['exif', 'takenAt']);
    assert.deepEqual(Object.keys(result.exif).sort(), ['aperture', 'camera', 'focalLength', 'iso', 'lens', 'shutter']);
    // A block with only GPS data yields nothing at all.
    const onlyGps = buildExifSegment({ gps: [{ tag: 1, type: 'ascii', values: 'N' }, { tag: 2, type: 'rational', values: [[48, 1], [51, 1], [30, 1]] }] });
    assert.deepEqual(await parse(insertSegments(BASE_JPEG, onlyGps)), { takenAt: null, exif: {} });
  });

  it('does not repeat the maker in the camera name, and joins it when the model lacks it', async () => {
    const build = (make, model) => insertSegments(BASE_JPEG, buildExifSegment({ ifd0: [{ tag: 0x010f, type: 'ascii', values: make }, { tag: 0x0110, type: 'ascii', values: model }] }));
    assert.equal((await parse(build('Canon', 'Canon EOS R5'))).exif.camera, 'Canon EOS R5');
    assert.equal((await parse(build('FUJIFILM', 'X-T5'))).exif.camera, 'FUJIFILM X-T5');
    assert.equal((await parse(build('Sony', ''))).exif.camera, 'Sony');
  });

  it('formats shutter speeds, long exposures and odd values', async () => {
    const shutter = async (num, den) =>
      (await parse(insertSegments(BASE_JPEG, buildExifSegment({ exif: [{ tag: 0x829a, type: 'rational', values: [[num, den]] }] })))).exif.shutter;
    assert.equal(await shutter(1, 8000), '1/8000');
    assert.equal(await shutter(10, 600), '1/60');
    assert.equal(await shutter(1, 2), '1/2');
    assert.equal(await shutter(1, 1), '1');
    assert.equal(await shutter(30, 1), '30');
    assert.equal(await shutter(5, 2), '2.5');
    assert.equal(await shutter(0, 1), undefined);
    assert.equal(await shutter(1, 0), undefined);
  });

  it('ignores impossible dates', async () => {
    const date = async (text) =>
      (await parse(insertSegments(BASE_JPEG, buildExifSegment({ exif: [{ tag: 0x9003, type: 'ascii', values: text }] })))).takenAt;
    assert.equal(await date('2024:05:12 14:03:22'), '2024-05-12T14:03:22');
    for (const bad of ['0000:00:00 00:00:00', '2024:13:40 99:99:99', 'yesterday', '2024-05-12 14:03:22', '']) assert.equal(await date(bad), null, bad);
  });

  it('returns nothing for files without EXIF, other formats, and damaged data', async () => {
    const empty = { takenAt: null, exif: {} };
    assert.deepEqual(await parse(BASE_JPEG), empty);
    assert.deepEqual(await parse(Buffer.from('not an image')), empty);
    assert.deepEqual(await parse(Buffer.alloc(0)), empty);
    assert.deepEqual(await parse(Buffer.from([0xff, 0xd8])), empty);
    assert.deepEqual(await parse(insertSegments(BASE_JPEG, segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<xmp/>')))), empty);
    const block = sampleExifSegment();
    for (const cut of [12, 20, 40, 80, block.length - 30]) {
      const result = await parse(insertSegments(BASE_JPEG, block.subarray(0, cut)));
      assert.equal(typeof result, 'object', `cut at ${cut} must not throw`);
    }
    const garbled = Buffer.from(block);
    garbled.fill(0xff, 20, 60);
    assert.equal(typeof (await parse(insertSegments(BASE_JPEG, garbled))), 'object');
  });

  it('readExif works on a Blob and never throws', async () => {
    const { readExif } = await load('exif');
    assert.deepEqual(await readExif(new Blob([insertSegments(BASE_JPEG, sampleExifSegment())])), full);
    assert.deepEqual(await readExif(new Blob(['plain text'])), { takenAt: null, exif: {} });
    assert.deepEqual(await readExif({}), { takenAt: null, exif: {} });
  });
});

describe('text formatting', () => {
  it('builds the camera line and skips missing parts', async () => {
    const { exifLine } = await load('format');
    assert.equal(
      exifLine({ camera: 'Canon EOS R5', lens: 'RF35mm', focalLength: 35, aperture: 2.8, shutter: '1/250', iso: 200 }),
      'Canon EOS R5 · RF35mm · 35mm · f/2.8 · 1/250s · ISO 200',
    );
    assert.equal(exifLine({ aperture: 4, iso: 100 }), 'f/4 · ISO 100');
    assert.equal(exifLine({}), '');
    assert.equal(exifLine(undefined), '');
  });

  it('formats dates and counts', async () => {
    const { formatDate, plural } = await load('format');
    assert.match(formatDate('2024-05-12T14:03:22'), /2024/);
    assert.equal(formatDate(null), '');
    assert.equal(formatDate('nonsense'), '');
    assert.equal(plural(1, 'photo'), '1 photo');
    assert.equal(plural(0, 'photo'), '0 photos');
    assert.equal(plural(12, 'photo'), '12 photos');
  });
});
