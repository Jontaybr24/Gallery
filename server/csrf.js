// CSRF defense for every state-changing request: a custom header (which a cross-site page cannot add
// without a CORS preflight, and we never allow one) plus an Origin check. The SameSite cookie covers the rest.
const { HttpError } = require('./lib/errors');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function originMatchesHost(origin, host) {
  if (typeof host !== 'string') return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false; // includes the literal Origin "null"
  }
}

/** Throws 403 unless a mutating request carries `X-Gallery-Request: 1` and (when sent) a same-host Origin. */
function checkCsrf(req) {
  if (!MUTATING_METHODS.has(req.method)) return;
  if (req.headers['x-gallery-request'] !== '1') throw new HttpError(403, 'Missing X-Gallery-Request header');
  const origin = req.headers.origin;
  if (origin !== undefined && !originMatchesHost(origin, req.headers.host)) throw new HttpError(403, 'Origin not allowed');
}

module.exports = { checkCsrf, MUTATING_METHODS };
