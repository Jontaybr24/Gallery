// Editing tools on the album list: New album, plus per-album edit, delete and reordering.
import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { on } from '../lib/hooks.js';
import { toast } from '../lib/toast.js';
import { iconButton } from '../lib/icons.js';
import { adminIcon } from './icons.js';
import { makeReorderable } from './reorder.js';
import { createAlbum, editAlbum, hideAlbum, showAlbum, deleteAlbum } from './album-actions.js';

async function saveOrder(app, ids) {
  try {
    await api.put('/api/albums/order', { ids });
  } catch (err) {
    toast(err.message, 'error');
    app.refresh(); // show what the server really has
  }
}

export function setupAlbumsPage(app) {
  on('albums:rendered', ({ tools, grid, albums }) => {
    tools.append(h('button', { class: 'btn btn-primary editing-only', type: 'button', onclick: () => createAlbum(app) },
      adminIcon('plus', 16), 'New album'));
    if (!grid) return;

    const byId = new Map(albums.map((album) => [album.id, album]));
    const reorder = makeReorderable(grid, {
      itemSelector: '.album-card',
      idOf: (card) => card.dataset.albumId,
      onReorder: (ids) => saveOrder(app, ids),
      axis: 'x',
    });
    for (const card of grid.querySelectorAll('.album-card')) {
      const album = byId.get(card.dataset.albumId);
      card.append(h('div', { class: 'tile-tools editing-only' },
        iconButton(adminIcon('earlier', 16), 'Move earlier', () => reorder.move(card, -1)),
        iconButton(adminIcon('later', 16), 'Move later', () => reorder.move(card, 1)),
        album.hidden ? iconButton(adminIcon('show', 16), 'Hide album', () => showAlbum(app, album)) : iconButton(adminIcon('hide', 16), 'Show album', () => hideAlbum(app, album)),
        iconButton(adminIcon('edit', 16), 'Edit album', () => editAlbum(app, album)),
        iconButton(adminIcon('trash', 16), 'Delete album', () => deleteAlbum(app, album))));
    }
  });
}
