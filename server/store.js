// JSON file persistence. One in-memory snapshot, atomic writes, and updates run one at a time.
//   store.read()        -> the current snapshot (treat it as read-only)
//   store.update(fn)    -> fn(draft) may change a copy of the data and return a value; the copy is saved and
//                          becomes the snapshot. If fn throws, or saving fails, nothing changes.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const emptyData = () => ({ albums: [], photos: {} });

async function load(file) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return emptyData();
    throw err;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${err.message}). Fix it or move it away; it was not touched.`);
  }
  if (!data || !Array.isArray(data.albums) || !data.photos || typeof data.photos !== 'object') {
    throw new Error(`${file} does not look like gallery data (expected "albums" and "photos"). It was not touched.`);
  }
  return data;
}

/** Write via a temp file and rename, so a crash never leaves a half-written gallery.json. */
async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const handle = await fs.open(tmp, 'w');
    try {
      await handle.writeFile(text);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

async function createStore(dataDir) {
  const photosDir = path.join(dataDir, 'photos');
  await fs.mkdir(photosDir, { recursive: true });
  const file = path.join(dataDir, 'gallery.json');
  let data = await load(file);
  let tail = Promise.resolve();

  function update(fn) {
    const run = tail.then(async () => {
      const draft = structuredClone(data);
      const result = await fn(draft);
      await writeAtomic(file, JSON.stringify(draft, null, 2));
      data = draft;
      return result;
    });
    tail = run.catch(() => {}); // a failed update must not block the next one
    return run;
  }

  return { read: () => data, update, dataDir, photosDir, file };
}

module.exports = { createStore };
