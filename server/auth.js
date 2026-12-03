// Login: constant-time password check, signed session cookie, per-IP limit on failed attempts.
const crypto = require('node:crypto');
const { HttpError } = require('./lib/errors');
const { parseCookies, serializeCookie } = require('./lib/cookies');
const { createLimiter } = require('./lib/rate-limit');
const { clientIp } = require('./lib/http');
const { SESSION_MAX_AGE_MS, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS } = require('./limits');

const COOKIE_NAME = 'gallery_session';

const sha256 = (text) => crypto.createHash('sha256').update(text).digest();

/** Constant-time equality for strings of any length: it compares fixed-size digests. */
function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(String(a)), sha256(String(b)));
}

const sign = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

/** token = base64url(JSON payload) + "." + base64url(HMAC-SHA256 of that first part) */
function signToken(secret, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(secret, body)}`;
}

/** The payload if the signature is right and `exp` (ms since epoch) is still in the future, else null. */
function verifyToken(secret, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 512) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!safeEqual(signature, sign(secret, body))) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload.exp !== 'number' || !(payload.exp > now)) return null;
  return payload;
}

function createAuth(config, { now = Date.now } = {}) {
  const limiter = createLimiter({ max: LOGIN_MAX_FAILURES, windowMs: LOGIN_WINDOW_MS, now });
  const cookieOptions = { httpOnly: true, sameSite: 'Strict', path: '/', secure: config.cookieSecure };

  function isAdmin(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    return verifyToken(config.sessionSecret, token, now()) !== null;
  }

  function requireAdmin(req) {
    if (!isAdmin(req)) throw new HttpError(401, 'Login required');
  }

  /** Check a login attempt. Returns the Set-Cookie value on success; throws 400, 401 or 429 otherwise. */
  function login(req, password) {
    const ip = clientIp(req, config.trustProxy);
    const wait = limiter.lockedFor(ip);
    if (wait > 0) {
      throw new HttpError(429, `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).`, {
        'Retry-After': String(wait),
      });
    }
    if (typeof password !== 'string') throw new HttpError(400, 'Password required');
    if (!safeEqual(password, config.masterPassword)) {
      limiter.fail(ip);
      throw new HttpError(401, 'Wrong password');
    }
    limiter.reset(ip);
    const token = signToken(config.sessionSecret, { exp: now() + SESSION_MAX_AGE_MS });
    return serializeCookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: SESSION_MAX_AGE_MS / 1000 });
  }

  const clearCookie = () => serializeCookie(COOKIE_NAME, '', { ...cookieOptions, maxAge: 0 });

  return { isAdmin, requireAdmin, login, clearCookie, limiter };
}

module.exports = { createAuth, signToken, verifyToken, safeEqual, COOKIE_NAME };
