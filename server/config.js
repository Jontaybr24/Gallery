// Settings from environment variables (`node --env-file-if-exists=.env` loads .env before this runs).
const crypto = require('node:crypto');
const path = require('node:path');

class ConfigError extends Error {}

function parseBool(name, raw, fallback) {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = raw.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(value)) return true;
  if (['false', '0', 'no', 'off'].includes(value)) return false;
  throw new ConfigError(`${name} must be true or false (got "${raw}").`);
}

function parsePort(raw) {
  if (raw === undefined || raw.trim() === '') return 3002;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ConfigError(`PORT must be a whole number from 0 to 65535 (got "${raw}").`);
  }
  return port;
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** Build the settings object. Throws ConfigError with a plain-language message if something is wrong. */
function loadConfig(env = process.env) {
  const masterPassword = env.MASTER_PASSWORD;
  if (!masterPassword) {
    throw new ConfigError(
      'MASTER_PASSWORD is not set. Copy .env.example to .env and choose a password, or pass MASTER_PASSWORD in the environment.',
    );
  }

  const publicDir = path.join(__dirname, '..', 'public');
  const dataDir = path.resolve(env.DATA_DIR || './data');
  if (isInside(dataDir, publicDir)) throw new ConfigError(`DATA_DIR (${dataDir}) must not be inside the public folder.`);

  // Without SESSION_SECRET the cookie key comes from the password, so changing the password logs everyone out.
  const sessionSecret =
    env.SESSION_SECRET || crypto.createHash('sha256').update(`gallery-session:${masterPassword}`).digest('hex');

  return Object.freeze({
    masterPassword,
    sessionSecret,
    port: parsePort(env.PORT),
    dataDir,
    publicDir,
    cookieSecure: parseBool('COOKIE_SECURE', env.COOKIE_SECURE, env.NODE_ENV === 'production'),
    trustProxy: parseBool('TRUST_PROXY', env.TRUST_PROXY, false),
  });
}

module.exports = { loadConfig, ConfigError };
