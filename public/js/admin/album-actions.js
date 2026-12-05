// Album-level actions shared by the album list and the album page: create, edit, delete.
// `app` is what app.js hands to the editing tools: { album(), viewer, go(), refresh(), closeViewer() }.
import { api } from '../lib/api.js';
import { toast } from '../lib/toast.js';
import { plural } from '../lib/format.js';
import { albumUrl } from '../router.js';
import { confirmBox, formBox } from './dialogs.js';

const albumFields = (album = {}) => [
  { name: 'title', label: 'Title', value: album.title || '', required: true, maxLength: 120 },
  { name: 'description', label: 'Description (optional)', type: 'textarea', value: album.description || '', maxLength: 2000 },
];

const viewing = (app, album) => app.album() && app.album().id === album.id;

export async function createAlbum(app) {
  const album = await formBox({
    title: 'New album',
    submitLabel: 'Create',
    fields: albumFields(),
    onSubmit: async (values) => (await api.post('/api/albums', values)).album,
  });
  if (album) app.go(albumUrl(album.slug)); // straight to the new, empty album, ready for photos
}

export async function editAlbum(app, album) {
  const saved = await formBox({
    title: 'Edit album',
    fields: albumFields(album),
    onSubmit: async (values) => (await api.patch(`/api/albums/${album.id}`, values)).album,
  });
  if (!saved) return;
  if (viewing(app, album)) app.go(albumUrl(saved.slug), { replace: true, reload: true }); // a new title means a new address
  else app.refresh();
}

export async function hideAlbum(app, album) {
  await api.patch(`/api/albums/${album.id}`, { hidden: true });
  console.log(album.hidden);
  app.refresh();
}

export async function showAlbum(app, album) {
  await api.patch(`/api/albums/${album.id}`, { hidden: false });
  console.log(album.hidden);
  app.refresh();
}

export async function deleteAlbum(app, album) {
  const confirmed = await confirmBox({
    title: 'Delete this album?',
    message: `"${album.title}" and its ${plural(album.count, 'photo')} will be deleted for good.`,
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!confirmed) return;
  try {
    await api.del(`/api/albums/${album.id}`);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  toast('Album deleted');
  if (viewing(app, album)) app.go('/', { replace: true });
  else app.refresh();
}
