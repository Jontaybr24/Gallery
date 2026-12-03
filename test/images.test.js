// Magic-byte detection and the JPEG metadata stripper.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { sniffImage, IMAGE_EXTENSION } = require('../server/lib/magic');
const { stripJpegMetadata } = require('../server/lib/jpeg');
const { BASE_JPEG, PROGRESSIVE_JPEG, TINY_PNG, TINY_WEBP, FAKE_JPEG, insertSegments, segment, sampleExifSegment } = require('./fixtures');

describe('sniffImage', () => {
  it('recognizes JPEG, PNG and WebP by their first bytes', () => {
    assert.equal(sniffImage(BASE_JPEG), 'jpeg');
    assert.equal(sniffImage(PROGRESSIVE_JPEG), 'jpeg');
    assert.equal(sniffImage(TINY_PNG), 'png');
    assert.equal(sniffImage(TINY_WEBP), 'webp');
    assert.deepEqual(IMAGE_EXTENSION, { jpeg: 'jpg', png: 'png', webp: 'webp' });
  });

  it('rejects everything else, whatever the file name or Content-Type claimed', () => {
    const others = {
      gif: Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;'),
      html: Buffer.from('<!doctype html><script>alert(1)</script>'),
      svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      empty: Buffer.alloc(0),
      wav: Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt '),
      zip: Buffer.from('PK\x03\x04hello'),
      heic: Buffer.from('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00'),
      shortJpeg: Buffer.from([0xff, 0xd8]),
      wrongThirdByte: Buffer.from([0xff, 0xd8, 0x00, 0xe0]),
      shortPng: TINY_PNG.subarray(0, 7),
      shortWebp: Buffer.from('RIFF....WEB'),
    };
    for (const [name, buf] of Object.entries(others)) assert.equal(sniffImage(buf), null, name);
  });
});

describe('stripJpegMetadata', () => {
  const exif = sampleExifSegment();

  it('leaves an already clean JPEG unchanged, byte for byte', () => {
    assert.ok(stripJpegMetadata(BASE_JPEG).equals(BASE_JPEG));
    assert.ok(stripJpegMetadata(PROGRESSIVE_JPEG).equals(PROGRESSIVE_JPEG));
  });

  it('removes an EXIF block with GPS data', () => {
    const dirty = insertSegments(BASE_JPEG, exif);
    assert.ok(dirty.includes('Canon'), 'fixture should contain EXIF');
    const clean = stripJpegMetadata(dirty);
    assert.ok(clean.equals(BASE_JPEG));
    assert.equal(clean.includes('Exif'), false);
    assert.equal(clean.includes('Canon'), false);
  });

  it('removes XMP, IPTC and comments but keeps other segments such as ICC profiles', () => {
    const xmp = segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta gps="1"/>'));
    const iptc = segment(0xed, Buffer.from('Photoshop 3.0\0secret'));
    const comment = segment(0xfe, Buffer.from('taken at 48.85,2.35'));
    const icc = segment(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01profile-bytes'));
    const clean = stripJpegMetadata(insertSegments(BASE_JPEG, xmp, iptc, comment, icc));
    assert.ok(clean.equals(insertSegments(BASE_JPEG, icc)));
    for (const word of ['xmpmeta', 'Photoshop', 'taken at']) assert.equal(clean.includes(word), false);
  });

  it('removes anything after the end of the image, such as an embedded second JPEG with its own EXIF', () => {
    const second = insertSegments(BASE_JPEG, exif);
    const dirty = Buffer.concat([insertSegments(BASE_JPEG, exif), Buffer.from('trailing text'), second]);
    assert.ok(stripJpegMetadata(dirty).equals(BASE_JPEG));
  });

  it('handles progressive JPEGs with several scans', () => {
    const dirty = Buffer.concat([insertSegments(PROGRESSIVE_JPEG, exif), insertSegments(PROGRESSIVE_JPEG, exif)]);
    assert.ok(stripJpegMetadata(dirty).equals(PROGRESSIVE_JPEG));
  });

  it('does not mistake FF D9 inside a segment between scans for the end of the image', () => {
    // Put an APPn segment whose payload contains FF D9 after the first scan of a progressive JPEG.
    const firstScanEnd = PROGRESSIVE_JPEG.indexOf(Buffer.from([0xff, 0xc4]), 230); // next DHT after the first scan
    const trap = segment(0xe3, Buffer.from([1, 2, 0xff, 0xd9, 3, 4]));
    const input = Buffer.concat([PROGRESSIVE_JPEG.subarray(0, firstScanEnd), trap, PROGRESSIVE_JPEG.subarray(firstScanEnd)]);
    assert.ok(stripJpegMetadata(input).equals(input));
  });

  it('rejects data that is not a complete JPEG', () => {
    const broken = {
      empty: Buffer.alloc(0),
      text: Buffer.from('not a jpeg at all'),
      onlyStart: Buffer.from([0xff, 0xd8]),
      noScan: FAKE_JPEG,
      cutInHeader: BASE_JPEG.subarray(0, 30),
      cutInData: BASE_JPEG.subarray(0, BASE_JPEG.length - 12),
      missingEnd: BASE_JPEG.subarray(0, BASE_JPEG.length - 2),
      overrunLength: Buffer.concat([BASE_JPEG.subarray(0, 2), Buffer.from([0xff, 0xe0, 0xff, 0xff, 0x00]), BASE_JPEG.subarray(2)]),
      zeroLength: Buffer.concat([BASE_JPEG.subarray(0, 2), Buffer.from([0xff, 0xe0, 0x00, 0x00]), BASE_JPEG.subarray(2)]),
      garbageMarker: Buffer.concat([BASE_JPEG.subarray(0, 2), Buffer.from([0x12, 0x34]), BASE_JPEG.subarray(2)]),
    };
    for (const [name, buf] of Object.entries(broken)) assert.throws(() => stripJpegMetadata(buf), /Invalid JPEG/, name);
  });
});
