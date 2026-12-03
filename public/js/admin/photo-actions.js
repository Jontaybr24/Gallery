// Photo-level actions shared by the photo grid and the viewer: cover, caption, move, delete.
// `app` is what app.js hands to the editing tools: { album(), viewer, go(), refresh(), closeViewer() }.
import { api } from '../lib/api.js';
import { toast } from '../lib/toast.js';
import { confirmBox, formBox } from './dialogs.js';

/** Reload the album; if the viewer is open, close it first (the photo it shows may be gone). */
const reload = (app) => (app.viewer.isOpen() ? app.closeViewer({ reload: true }) : app.refresh());

async function change(request, failure) {
  try {
    return await request();
  } catch (err) {
    toast(err.message || failure, 'error');
    return null;
  }
}

export async function setCover(app, album, photo) {
  const done = await change(() => api.patch(`/api/albums/${album.id}`, { coverPhotoId: photo.id }), 'Could not change the cover');
  if (!done) return;
  toast('Album cover changed');
  app.refresh();
}

export async function editCaption(app, album, photo) {
  const saved = await formBox({
    title: 'Caption',
    fields: [{ name: 'caption', label: 'Caption', type: 'textarea', value: photo.caption || '', maxLength: 1000 }],
    onSubmit: async (values) => (await api.patch(`/api/photos/${photo.id}`, { caption: values.caption })).photo,
  });
  if (!saved) return;
  photo.caption = saved.caption; // the viewer shows this same object, so draw it again
  if (app.viewer.isOpen()) app.viewer.show(album, photo.id);
}

export async function movePhoto(app, album, photo) {
  const listed = await change(() => api.get('/api/albums'), 'Could not load the albums');
  if (!listed) return;
  const options = listed.albums.filter((a) => a.id !== album.id).map((a) => ({ value: a.id, label: a.title }));
  if (options.length === 0) {
    toast('Create another album first');
    return;
  }
  const moved = await formBox({
    title: 'Move photo',
    submitLabel: 'Move',
    fields: [{ name: 'albumId', label: 'Move to album', type: 'select', options, required: true }],
    onSubmit: async (values) => (await api.patch(`/api/photos/${photo.id}`, { albumId: values.albumId })).photo,
  });
  if (!moved) return;
  toast('Photo moved');
  reload(app);
}

export async function deletePhoto(app, album, photo) {
  const confirmed = await confirmBox({
    title: 'Delete this photo?',
    message: 'It is removed from the album, and its files are deleted for good.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!confirmed) return;
  const done = await change(() => api.del(`/api/photos/${photo.id}`), 'Could not delete the photo');
  if (!done) return;
  toast('Photo deleted');
  reload(app);
}
