// The album list: a grid of large covers with the title below.
import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { emit } from '../lib/hooks.js';
import { plural } from '../lib/format.js';
import { albumUrl } from '../router.js';
import { showMessage } from './message.js';

function albumCard(album) {
  const cover = album.coverThumb
    ? h('img', { src: album.coverThumb, alt: '', loading: 'lazy', decoding: 'async' })
    : h('div', { class: 'album-cover-empty' });
  return h('article', { class: 'album-card', dataset: { albumId: album.id } },
    h('a', { class: 'album-link', href: albumUrl(album.slug) },
      h('div', { class: 'album-cover' }, cover),
      h('h2', { class: 'album-title' }, album.title),
      h('p', { class: 'album-count' }, plural(album.count, 'photo'))));
}

/** Draw the list into `root`. Returns true if it did (false if the load failed or a newer view took over). */
export async function showAlbums(root, isCurrent) {
  let albums;
  try {
    albums = (await api.get('/api/albums')).albums;
  } catch (err) {
    if (isCurrent()) showMessage(root, 'Could not load the albums', err.message);
    return false;
  }
  if (!isCurrent()) return false;

  const tools = h('div', { class: 'page-tools' });
  const grid = albums.length ? h('div', { class: 'album-grid' }, albums.map(albumCard)) : null;
  root.replaceChildren(
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Albums'), tools),
    grid || h('p', { class: 'empty' }, 'No albums yet.'),
  );
  emit('albums:rendered', { root, tools, grid, albums });
  return true;
}
