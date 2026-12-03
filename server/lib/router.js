// Tiny router: literal path segments plus :param segments. Every :param name must have a validator
// (see createApp), and a value that fails it simply does not match, so handlers only ever see clean params.
// Routes are tried in the order they were added; the first match wins.
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function splitPath(pathname) {
  const trimmed = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return trimmed.split('/').slice(1);
}

function matchSegments(segments, parts) {
  if (segments.length !== parts.length) return null;
  const params = {};
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.literal !== undefined) {
      if (parts[i] !== seg.literal) return null;
      continue;
    }
    let value;
    try {
      value = decodeURIComponent(parts[i]);
    } catch {
      return null;
    }
    if (!seg.valid(value)) return null;
    params[seg.param] = value;
  }
  return params;
}

function createRouter({ params: validators = {} } = {}) {
  const routes = [];

  function add(method, pattern, handler) {
    const segments = splitPath(pattern).map((seg) => {
      if (!seg.startsWith(':')) return { literal: seg };
      const name = seg.slice(1);
      if (typeof validators[name] !== 'function') throw new Error(`Route ${pattern}: no validator for :${name}`);
      return { param: name, valid: validators[name] };
    });
    routes.push({ method, segments, handler });
  }

  /** -> { handler, params } | { status: 404 } | { status: 405, allow } */
  function match(method, pathname) {
    const wanted = method === 'HEAD' ? 'GET' : method;
    const parts = splitPath(pathname);
    const allow = new Set();
    for (const route of routes) {
      const params = matchSegments(route.segments, parts);
      if (!params) continue;
      if (route.method === wanted) return { handler: route.handler, params };
      allow.add(route.method);
    }
    return allow.size ? { status: 405, allow: [...allow].join(', ') } : { status: 404 };
  }

  const router = { match };
  for (const m of METHODS) router[m] = (pattern, handler) => add(m.toUpperCase(), pattern, handler);
  return router;
}

/** A view of `router` where every handler first runs `guard(req)` (async ok; it throws to reject). */
function guarded(router, guard) {
  const view = {};
  for (const m of METHODS) {
    view[m] = (pattern, handler) =>
      router[m](pattern, async (req, res, params) => {
        await guard(req);
        return handler(req, res, params);
      });
  }
  return view;
}

module.exports = { createRouter, guarded };
