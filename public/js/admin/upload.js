// The upload queue. For each photo, one at a time: read its camera details, make the two small
// copies in the browser, send everything in one request, and report progress in the panel.
// A photo that fails (for example an unreadable HEIC file) shows its own error and the rest carry on.
import { readExif } from '../lib/exif.js';
import { toast } from '../lib/toast.js';
import { plural } from '../lib/format.js';
import { makeDerivatives } from './process-image.js';
import { postForm } from './post-form.js';
import { createUploadPanel } from './upload-panel.js';
import { ALLOWED_TYPES, ALLOWED_EXTENSIONS, MAX_ORIGINAL_MB } from './image-settings.js';

function checkFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  const typeOk = ALLOWED_TYPES.includes(file.type) || (!file.type && ALLOWED_EXTENSIONS.includes(extension));
  if (!typeOk) throw new Error('Not a JPEG, PNG or WebP image (HEIC and RAW files are not supported)');
  if (file.size === 0) throw new Error('The file is empty');
  if (file.size > MAX_ORIGINAL_MB * 1024 * 1024) throw new Error(`Too large (the limit is ${MAX_ORIGINAL_MB} MB per photo)`);
}

async function uploadOne({ file, albumId, row }) {
  checkFile(file);
  row.status('Reading…');
  const { takenAt, exif } = await readExif(file); // never throws; GPS is never read
  row.status('Preparing…');
  const { thumb, display, width, height } = await makeDerivatives(file);
  row.status('Uploading…');
  const form = new FormData();
  form.append('original', file, file.name);
  form.append('display', display, 'display.jpg');
  form.append('thumb', thumb, 'thumb.jpg');
  form.append('meta', JSON.stringify({ width, height, takenAt, exif }));
  await postForm(`/api/albums/${albumId}/photos`, form, (fraction) => row.progress(fraction));
  row.done();
}

export function createUploader(app) {
  const panel = createUploadPanel();
  const queue = [];
  let running = false;

  async function run() {
    if (running) return;
    running = true;
    let added = 0;
    let failed = 0;
    while (queue.length) {
      const job = queue.shift();
      try {
        await uploadOne(job);
        added++;
      } catch (err) {
        failed++;
        job.row.fail(err.message || 'Upload failed');
      }
    }
    running = false;
    if (added) app.refresh();
    if (failed) toast(`${plural(failed, 'photo')} could not be added. See the list for why.`, 'error');
    else if (added) toast(`${plural(added, 'photo')} added`);
  }

  /** Queue `files` (a File list or array) for `album`. */
  function add(files, album) {
    for (const file of files) queue.push({ file, albumId: album.id, row: panel.addRow(file.name) });
    run();
  }

  return { add };
}
