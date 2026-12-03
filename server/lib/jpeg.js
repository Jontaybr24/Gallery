// Rewrites a JPEG without metadata: drops EXIF/XMP (APP1), IPTC (APP13), comments, and anything after the image.
// The browser already makes clean copies; this guarantees no location data can reach a public file even if a
// client sends something else. Image data is copied byte for byte, so quality is untouched.
const DROPPED_MARKERS = new Set([0xe1, 0xed, 0xfe]); // APP1, APP13, COM
const corrupt = (why) => new Error(`Invalid JPEG: ${why}`);

/** Offset just past the EOI marker that ends the image, scanning entropy-coded data from `pos`. */
function endOfImage(buf, pos) {
  for (;;) {
    pos = buf.indexOf(0xff, pos);
    if (pos < 0 || pos + 1 >= buf.length) throw corrupt('truncated');
    const next = buf[pos + 1];
    if (next === 0xff) pos += 1; // fill byte
    else if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) pos += 2; // stuffed 0xFF or restart marker
    else if (next === 0xd9) return pos + 2;
    else {
      // Another segment between scans (progressive JPEG): skip its payload.
      if (pos + 4 > buf.length) throw corrupt('truncated');
      pos += 2 + buf.readUInt16BE(pos + 2);
    }
  }
}

function stripJpegMetadata(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw corrupt('missing start marker');
  const out = [buf.subarray(0, 2)];
  let pos = 2;
  while (pos + 1 < buf.length) {
    if (buf[pos] !== 0xff) throw corrupt('bad marker');
    const marker = buf[pos + 1];
    if (marker === 0xff) { pos += 1; continue; } // fill byte
    if (marker === 0x00 || marker === 0xd9) throw corrupt('no image data');
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { // markers without a length
      out.push(buf.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    if (pos + 4 > buf.length) throw corrupt('truncated');
    const end = pos + 2 + buf.readUInt16BE(pos + 2);
    if (end > buf.length || end < pos + 4) throw corrupt('bad segment length');
    if (!DROPPED_MARKERS.has(marker)) out.push(buf.subarray(pos, end));
    pos = end;
    if (marker === 0xda) { // start of scan: image data follows
      out.push(buf.subarray(pos, endOfImage(buf, pos)));
      return Buffer.concat(out);
    }
  }
  throw corrupt('no image data');
}

module.exports = { stripJpegMetadata };
