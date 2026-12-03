// Builds the request handler: security headers, CSRF check, routing, static files, error replies.
const { HttpError } = require('./lib/errors');
const { createRouter } = require('./lib/router');
const { sendError, pathOf } = require('./lib/http');
const { isId, isSlug, isMediaFile } = require('./lib/ids');
const { setSecurityHeaders } = require('./lib/security-headers');
const { createAuth } = require('./auth');
const { checkCsrf } = require('./csrf');
const pages = require('./routes/pages');

const ROUTE_MODULES = [
  require('./routes/public'),
  require('./routes/login'),
  require('./routes/admin'),
  require('./routes/upload'),
  require('./routes/media'),
  pages,
];

// Every :param in a route must be named here; its value is checked before any handler runs.
const PARAM_RULES = { id: isId, slug: isSlug, file: isMediaFile };

function createApp({ config, store, auth = createAuth(config) }) {
  const router = createRouter({ params: PARAM_RULES });
  const context = { config, store, auth };
  for (const routes of ROUTE_MODULES) routes.register(router, context);
  const serveAsset = pages.createAssetHandler(context);

  return async function handle(req, res) {
    try {
      setSecurityHeaders(res);
      const pathname = pathOf(req.url);
      checkCsrf(req); // before routing, so login and every other mutation need the header too

      const found = router.match(req.method, pathname);
      if (found.handler) {
        await found.handler(req, res, found.params);
        return;
      }
      const readOnly = req.method === 'GET' || req.method === 'HEAD';
      if (readOnly && (await serveAsset(req, res, pathname))) return;
      if (found.status === 405) throw new HttpError(405, 'Method not allowed', { Allow: found.allow });
      throw new HttpError(404, 'Not found');
    } catch (err) {
      sendError(res, err);
    }
  };
}

module.exports = { createApp };
