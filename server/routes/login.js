// Sign in and sign out. Everything else about the session lives in auth.js.
const { sendJson, readJson } = require('../lib/http');

function register(router, { auth }) {
  router.post('/api/login', async (req, res) => {
    const { password } = await readJson(req);
    const cookie = auth.login(req, password); // throws 400, 401 or 429
    sendJson(res, 200, { admin: true }, { 'Set-Cookie': cookie });
  });

  router.post('/api/logout', (req, res) => {
    sendJson(res, 200, { admin: false }, { 'Set-Cookie': auth.clearCookie() });
  });
}

module.exports = { register };
