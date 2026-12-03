// Editing tools inside the full-screen viewer: caption, cover, move, original file, delete.
import { h } from '../lib/dom.js';
import { on } from '../lib/hooks.js';
import { adminIcon } from './icons.js';
import { editCaption, setCover, movePhoto, deletePhoto } from './photo-actions.js';

function toolButton(label, iconName, onclick, { danger = false, disabled = false } = {}) {
  return h('button', { class: `btn editing-only${danger ? ' btn-danger' : ''}`, type: 'button', disabled, onclick },
    adminIcon(iconName, 16), label);
}

export function setupViewerTools(app) {
  on('viewer:shown', ({ extra, photo, album }) => {
    const isCover = album.coverPhotoId === photo.id;
    extra.append(
      toolButton('Edit caption', 'edit', () => editCaption(app, album, photo)),
      toolButton(isCover ? 'Album cover' : 'Use as cover', 'star', () => setCover(app, album, photo), { disabled: isCover }),
      toolButton('Move', 'move', () => movePhoto(app, album, photo)),
      h('a', { class: 'btn editing-only', href: `/media/original/${photo.id}`, target: '_blank', rel: 'noopener' },
        adminIcon('download', 16), 'Original'),
      toolButton('Delete', 'trash', () => deletePhoto(app, album, photo), { danger: true }));
  });
}
