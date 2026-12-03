// The image files of a photo in DATA_DIR/photos: <id>-thumb.jpg, <id>-display.jpg, <id>-original.<ext>.
// File names are built here from an id we generated and an extension we chose, never from client input.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { isStoredFile } = require('./lib/ids');

const fileNames = (id, ext) => ({
  thumb: `${id}-thumb.jpg`,
  display: `${id}-display.jpg`,
  original: `${id}-original.${ext}`,
});

async function writeFileAtomic(file, data) {
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

/** Write the three files. If any write fails, the ones already written are removed again. */
async function savePhotoFiles(photosDir, files, { thumb, display, original }) {
  const written = [];
  try {
    for (const [kind, data] of [['thumb', thumb], ['display', display], ['original', original]]) {
      const target = path.join(photosDir, files[kind]);
      await writeFileAtomic(target, data);
      written.push(target);
    }
  } catch (err) {
    await Promise.all(written.map((file) => fs.rm(file, { force: true })));
    throw err;
  }
}

/** Delete the files of these photo records. Missing files are fine; other errors are logged, not thrown. */
async function deletePhotoFiles(photosDir, photos) {
  for (const photo of photos) {
    for (const name of Object.values(photo.files)) {
      if (!isStoredFile(name)) continue; // never build a path from anything but a name we generate
      await fs.rm(path.join(photosDir, name), { force: true }).catch((err) => console.error('Could not delete', name, err.message));
    }
  }
}

module.exports = { fileNames, savePhotoFiles, deletePhotoFiles };
