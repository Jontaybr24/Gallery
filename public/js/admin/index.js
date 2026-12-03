// Loaded only for the signed-in owner (see loadOwnerTools in app.js). Adds the editing controls to the
// public views through the hooks they announce: albums:rendered, album:rendered and viewer:shown.
import { h } from '../lib/dom.js';
import { setupBar } from './bar.js';
import { createUploader } from './upload.js';
import { setupAlbumsPage } from './albums-page.js';
import { setupAlbumPage } from './album-page.js';
import { setupViewerTools } from './viewer-tools.js';

function loadStyles(href) {
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href });
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve); // plain controls are better than none
    document.head.append(link);
  });
}

/** `app` comes from app.js: { album(), viewer, go(url, options), refresh(), closeViewer(options) }. */
export async function enable(app) {
  await loadStyles('/css/admin.css');
  setupBar();
  const uploader = createUploader(app);
  setupAlbumsPage(app);
  setupAlbumPage(app, uploader);
  setupViewerTools(app);
}
