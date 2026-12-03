// Entry point: starts the router, draws the right view, keeps the viewer in step with the address,
// and, for the signed-in owner only, loads the editing tools afterwards.
import { api } from './lib/api.js';
import { createRouter, albumUrl, trackScroll, restoreScroll } from './router.js';
import { showAlbums } from './views/albums.js';
import { showAlbum } from './views/album.js';
import { showMessage, homeLink } from './views/message.js';
import { createViewer } from './views/viewer.js';
import { SITE } from './site.js';

const root = document.getElementById('app');
const state = { route: null, album: null };
let latest = 0; // lets a slow response notice that a newer view has taken over
let reloadOnNext = false;

const viewer = createViewer({
  // Moving between photos replaces the address, so Back closes the viewer in one step.
  onChange: (photoId) => router.go(albumUrl(state.album.slug, photoId), { replace: true, state: history.state }),
  onClose: () => closeViewer(),
});
const router = createRouter(render);

function closeViewer({ reload = false } = {}) {
  if (history.state && history.state.viewer) {
    reloadOnNext = reload; // we pushed this address when the viewer opened, so step back over it
    history.back();
  } else {
    router.go(albumUrl(state.album.slug), { replace: true, reload });
  }
}

function showPhoto(photoId) {
  if (!photoId) return viewer.hide();
  if (!viewer.show(state.album, photoId)) router.go(albumUrl(state.album.slug), { replace: true }); // unknown photo: drop it
}

async function render(route, { reload = false, pop = false } = {}) {
  const mine = ++latest;
  const isCurrent = () => mine === latest;
  const previous = state.route;
  state.route = route;
  if (reloadOnNext) {
    reload = true;
    reloadOnNext = false;
  }
  const newPage = !previous || previous.name !== route.name || previous.slug !== route.slug;

  if (route.name === 'album') {
    if (reload || !state.album || state.album.slug !== route.slug) {
      const album = await showAlbum(root, route.slug, isCurrent);
      if (!isCurrent()) return;
      state.album = album;
      if (!album) viewer.hide();
      else if (newPage) restoreScroll(pop);
    }
    if (state.album) showPhoto(route.photo);
    return;
  }

  viewer.hide();
  state.album = null;
  if (route.name === 'albums') {
    document.title = SITE.title;
    if ((await showAlbums(root, isCurrent)) && newPage) restoreScroll(pop);
  } else {
    document.title = `Not found · ${SITE.title}`;
    showMessage(root, 'Page not found', 'There is nothing at this address.', homeLink());
  }
}

// For the signed-in owner: load the editing tools, hand them what they need, and draw the page again with them.
async function loadOwnerTools() {
  try {
    const { admin } = await api.get('/api/session');
    if (!admin) return;
    const tools = await import('./admin/index.js');
    await tools.enable({
      album: () => state.album,
      viewer,
      go: router.go,
      refresh: () => render(state.route, { reload: true }),
      closeViewer,
    });
    await render(state.route, { reload: true });
  } catch (err) {
    console.error('Could not load the editing tools', err);
  }
}

// Let phones color their address bar like the page, using the theme's own background color.
const background = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
if (background) document.head.append(Object.assign(document.createElement('meta'), { name: 'theme-color', content: background }));

trackScroll();
router.start();
loadOwnerTools();
