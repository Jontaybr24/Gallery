// Failed-attempt limiter. `max` failures for one key inside a fixed window lock that key until the window ends.
function createLimiter({ max, windowMs, now = Date.now }) {
  const entries = new Map(); // key -> { count, start }

  function live(key) {
    const entry = entries.get(key);
    if (entry && now() - entry.start >= windowMs) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  function sweep() {
    if (entries.size < 5000) return;
    for (const key of [...entries.keys()]) live(key);
  }

  return {
    /** Seconds until `key` may try again, or 0 when it is not locked out. */
    lockedFor(key) {
      const entry = live(key);
      if (!entry || entry.count < max) return 0;
      return Math.max(1, Math.ceil((entry.start + windowMs - now()) / 1000));
    },
    fail(key) {
      sweep();
      const entry = live(key);
      if (entry) entry.count += 1;
      else entries.set(key, { count: 1, start: now() });
    },
    reset(key) {
      entries.delete(key);
    },
    size: () => entries.size,
  };
}

module.exports = { createLimiter };
