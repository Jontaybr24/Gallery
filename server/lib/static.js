// Serving files from disk: sendFile() streams one known file with ETag caching, and
// createStaticHandler() maps a URL path onto a folder safely (no "..", no dotfiles, no unknown file types).
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { mimeFor } = require('./mime');

/** Absolute path for `urlPath` inside `root`, or null if it is not a clean path under root. */
function resolveInside(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const segments = decoded.split('/').filter((s) => s !== '');
  if (segments.length === 0 || segments.some((s) => s.startsWith('.'))) return null; // also covers "." and ".."
  const full = path.join(root, ...segments);
  return full.startsWith(root + path.sep) ? full : null;
}

/** Stream `filePath` to `res`. Returns false (nothing sent) if it is not a regular file. */
async function sendFile(req, res, filePath, { cacheControl = 'no-cache', type } = {}) {
  let st;
  try {
    st = await fs.promises.stat(filePath);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;

  const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  res.setHeader('Content-Type', type || mimeFor(path.extname(filePath)) || 'application/octet-stream');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  const sent = req.headers['if-none-match'];
  if (sent && sent.split(',').some((tag) => tag.trim() === etag)) {
    res.writeHead(304);
    res.end();
    return true;
  }
  res.setHeader('Content-Length', st.size);
  res.writeHead(200);
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  await pipeline(fs.createReadStream(filePath), res).catch(() => {}); // the client hung up
  return true;
}

/**
 * Handler for GET/HEAD of everything under `rootDir`. Returns true when it sent a file.
 * `allow(relPath, req)` can veto a file; relPath is lowercase with forward slashes, e.g. "js/app.js",
 * and is computed after decoding, so no URL spelling can sneak past a rule written against it.
 */
function createStaticHandler(rootDir, { allow = () => true } = {}) {
  const root = path.resolve(rootDir);
  return async function serveStatic(req, res, pathname) {
    const file = resolveInside(root, pathname);
    if (!file) return false;
    const ext = path.extname(file);
    if (ext.toLowerCase() === '.html' || !mimeFor(ext)) return false; // pages are served by explicit routes only
    const rel = path.relative(root, file).split(path.sep).join('/').toLowerCase();
    if (!allow(rel, req)) return false;
    return sendFile(req, res, file);
  };
}

module.exports = { createStaticHandler, sendFile, resolveInside };
