// Helpers for reading a request body and writing JSON replies.
const { HttpError } = require('./errors');
const { MAX_JSON_BYTES } = require('../limits');

function sendJson(res, status, body, headers = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(json);
}

/** Turn any thrown value into a JSON {error} reply. Unknown errors become a generic 500. */
function sendError(res, err) {
  const known = err instanceof HttpError;
  if (!known) console.error(err);
  if (res.headersSent) {
    res.destroy(); // a file stream failed half way; nothing sensible left to send
    return;
  }
  const status = known ? err.status : 500;
  const headers = known ? { ...err.headers } : {};
  if (status === 413) headers.Connection = 'close'; // the rest of the oversized body is not read
  sendJson(res, status, { error: known ? err.message : 'Internal server error' }, headers);
}

/** Read the whole request body into a Buffer, refusing anything over `limit` bytes. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooBig = () => new HttpError(413, 'Request body too large');
    const declared = req.headers['content-length'];
    if (declared !== undefined && Number(declared) > limit) return reject(tooBig());

    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        reject(tooBig());
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks, size));
    });
    req.on('error', reject);
    req.on('close', () => {
      if (!req.complete && !failed) reject(new HttpError(400, 'Request was interrupted'));
    });
  });
}

/** Read a JSON object body. Anything else (invalid JSON, arrays, null) is a 400. */
async function readJson(req, limit = MAX_JSON_BYTES) {
  const buf = await readBody(req, limit);
  let data;
  try {
    data = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return data;
}

/** The path part of the request target ("/a/b?x=1" -> "/a/b"), still percent-encoded. */
function pathOf(url) {
  if (typeof url !== 'string' || !url.startsWith('/')) throw new HttpError(400, 'Bad request target');
  const end = url.search(/[?#]/);
  return end < 0 ? url : url.slice(0, end);
}

/** Address used for login rate limiting. X-Forwarded-For is only believed when TRUST_PROXY is on. */
function clientIp(req, trustProxy = false) {
  let ip = req.socket.remoteAddress || 'unknown';
  const forwarded = req.headers['x-forwarded-for'];
  if (trustProxy && typeof forwarded === 'string') {
    ip = forwarded.split(',').pop().trim() || ip; // last entry = added by our own proxy
  }
  return ip.replace(/^::ffff:/, '').slice(0, 64);
}

module.exports = { sendJson, sendError, readBody, readJson, pathOf, clientIp };
