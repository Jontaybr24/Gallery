// Editing tools on an album page: add photos (button or drag files onto the page), edit and delete the
// album, and on each photo: use as cover, move to another album, delete, and reorder.
import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';
import { on } from '../lib/hooks.js';
import { toast } from '../lib/toast.js';
import { iconButton } from '../lib/icons.js';
import { adminIcon } from './icons.js';
import { makeReorderable } from './reorder.js';
import { editAlbum, deleteAlbum } from './album-actions.js';
import { setCover, movePhoto, deletePhoto } from './photo-actions.js';
import { ALLOWED_TYPES } from './image-settings.js';

async function savePhotoOrder(app, album, photoIds) {
  try {
    await api.put(`/api/albums/${album.id}/order`, { photoIds });
    album.photos.sort((a, b) => photoIds.indexOf(a.id) - photoIds.indexOf(b.id)); // keep the viewer's order in step
  } catch (err) {
    toast(err.message, 'error');
    app.refresh();
  }
}

function photoTools(app, album, photo, reorder, tile) {
  const cover = iconButton(adminIcon('star', 16), 'Use as album cover', () => setCover(app, album, photo));
  cover.setAttribute('aria-pressed', String(album.coverPhotoId === photo.id));
  return h('div', { class: 'tile-tools editing-only' },
    iconButton(adminIcon('earlier', 16), 'Move earlier', () => reorder.move(tile, -1)),
    iconButton(adminIcon('later', 16), 'Move later', () => reorder.move(tile, 1)),
    cover,
    iconButton(adminIcon('move', 16), 'Move to another album', () => movePhoto(app, album, photo)),
    iconButton(adminIcon('trash', 16), 'Delete photo', () => deletePhoto(app, album, photo)));
}

export function setupAlbumPage(app, uploader) {
  on('album:rendered', ({ tools, grid, album }) => {
    const picker = h('input', {
      type: 'file', multiple: true, hidden: true, accept: ALLOWED_TYPES.join(','),
      onchange: () => {
        uploader.add([...picker.files], album);
        picker.value = '';
      },
    });
    tools.append(
      picker,
      h('button', { class: 'btn btn-primary editing-only', type: 'button', onclick: () => picker.click() }, adminIcon('plus', 16), 'Add photos'),
      h('button', { class: 'btn editing-only', type: 'button', onclick: () => editAlbum(app, album) }, adminIcon('edit', 16), 'Edit'),
      h('button', { class: 'btn btn-danger editing-only', type: 'button', onclick: () => deleteAlbum(app, album) }, adminIcon('trash', 16), 'Delete'));
    if (!grid) return;

    const byId = new Map(album.photos.map((photo) => [photo.id, photo]));
    const reorder = makeReorderable(grid, {
      itemSelector: '.photo-tile',
      idOf: (tile) => tile.dataset.photoId,
      onReorder: (ids) => savePhotoOrder(app, album, ids),
      axis: 'y',
    });
    for (const tile of grid.querySelectorAll('.photo-tile')) {
      tile.append(photoTools(app, album, byId.get(tile.dataset.photoId), reorder, tile));
    }
  });

  setupFileDrop(app, uploader);
}

/** Dropping image files anywhere on an album page adds them to that album. */
function setupFileDrop(app, uploader) {
  const carriesFiles = (event) => event.dataTransfer && [...event.dataTransfer.types].includes('Files');
  const canDrop = () => document.body.classList.contains('editing') && app.album();
  const hint = (on) => document.body.classList.toggle('drop-active', on);
  let depth = 0; // dragenter/dragleave fire for every element crossed

  window.addEventListener('dragenter', (event) => {
    if (!carriesFiles(event) || !canDrop()) return;
    depth++;
    hint(true);
  });
  window.addEventListener('dragleave', (event) => {
    if (!carriesFiles(event) || !canDrop()) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) hint(false);
  });
  window.addEventListener('dragover', (event) => {
    if (carriesFiles(event)) event.preventDefault(); // otherwise the browser would open the file
  });
  window.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    depth = 0;
    hint(false);
    const album = canDrop();
    if (album) uploader.add([...event.dataTransfer.files], album);
    else toast('Open an album first to add photos to it');
  });
}
