// One album: title, description, and its photos in CSS columns. Clicking a photo opens the viewer.
import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { emit } from '../lib/hooks.js';
import { icon } from '../lib/icons.js';
import { plural } from '../lib/format.js';
import { albumUrl } from '../router.js';
import { SITE } from '../site.js';
import { showMessage, homeLink } from './message.js';

// width and height let the browser reserve the right space before the image arrives (no layout jumps).
function photoTile(album, photo) {
  return h('figure', { class: 'photo-tile', dataset: { photoId: photo.id } },
    h('a', { class: 'photo-link', href: albumUrl(album.slug, photo.id), 'aria-label': photo.caption || 'Open photo' },
      h('img', { src: photo.thumb, alt: photo.caption || '', width: photo.width, height: photo.height, loading: 'lazy', decoding: 'async' })));
}

/** Draw the album into `root`. Returns the album data, or null if it could not be shown. */
export async function showAlbum(root, slug, isCurrent) {
  let album;
  try {
    album = (await api.get(`/api/albums/${encodeURIComponent(slug)}`)).album;
  } catch (err) {
    if (!isCurrent()) return null;
    if (err.status === 404) showMessage(root, 'Album not found', 'It may have been renamed or removed.', homeLink());
    else showMessage(root, 'Could not load this album', err.message, homeLink());
    return null;
  }
  if (!isCurrent()) return null;

  document.title = `${album.title} · ${SITE.title}`;
  const tools = h('div', { class: 'page-tools' });
  const grid = album.photos.length ? h('div', { class: 'photo-grid' }, album.photos.map((photo) => photoTile(album, photo))) : null;
  root.replaceChildren(
    h('a', { class: 'back-link', href: '/' }, icon('prev', 16), 'All albums'),
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', { class: 'page-title' }, album.title),
        album.description && h('p', { class: 'page-lead' }, album.description),
        h('p', { class: 'page-count' }, plural(album.count, 'photo'))),
      tools),
    grid || h('p', { class: 'empty' }, 'No photos in this album yet.'),
  );
  emit('album:rendered', { root, tools, grid, album });
  return album;
}
