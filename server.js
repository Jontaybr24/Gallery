// Entry point: read the settings, open the data folder, start the HTTP server.
// Run with `npm run dev` (reloads on change) or `npm start`; both load .env first.
const http = require('node:http');
const { loadConfig } = require('./server/config');
const { createStore } = require('./server/store');
const { createApp } = require('./server/app');
const { REQUEST_TIMEOUT_MS } = require('./server/limits');

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(`Cannot start: ${err.message}`);
    process.exit(1);
  }

  const store = await createStore(config.dataDir);
  const server = http.createServer(createApp({ config, store }));
  server.requestTimeout = REQUEST_TIMEOUT_MS; // room for large camera files on slow links

  server.listen(config.port, () => {
    console.log(`Gallery running at http://localhost:${server.address().port}  (data in ${config.dataDir})`);
  });

  // Let `docker stop` and Ctrl+C finish in-flight requests, then exit.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }
}

main().catch((err) => {
  console.error(`Cannot start: ${err.message}`);
  process.exit(1);
});
