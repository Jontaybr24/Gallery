// The owner's workflow over HTTP: albums, uploads, captions, covers, moves, reordering, deleting.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startServer, photoParts } = require('./helpers');
const { BASE_JPEG, TINY_PNG, insertSegments, sampleExifSegment } = require('./fixtures');

let app;
let admin;
before(async () => {
  app = await startServer();
  admin = await app.admin();
});
after(() => app.close());

const makeAlbum = async (title) => (await admin.post('/api/albums', { title, description: `About ${title}` })).json().album;
const uploadTo = async (album, parts) => (await admin.upload(album.id, photoParts(parts))).json().photo;
const detail = async (album) => (await app.get(`/api/albums/${album.slug}`)).json().album;
const onDisk = (name) => fs.readFile(path.join(app.store.photosDir, name));
const exists = (name) => fs.access(path.join(app.store.photosDir, name)).then(() => true, () => false);

describe('albums', () => {
  it('creates, lists in order, renames (new slug) and describes', async () => {
    const a = await makeAlbum('Rome Trip');
    assert.equal(a.slug, 'rome-trip');
    assert.deepEqual([a.title, a.description, a.count, a.coverThumb], ['Rome Trip', 'About Rome Trip', 0, null]);
    const twin = await makeAlbum('Rome Trip');
    assert.equal(twin.slug, 'rome-trip-2');

    const renamed = await admin.patch(`/api/albums/${a.id}`, { title: 'Roma', description: 'Ancient' });
    assert.equal(renamed.status, 200);
    assert.deepEqual([renamed.json().album.slug, renamed.json().album.description], ['roma', 'Ancient']);
    assert.equal((await app.get('/api/albums/rome-trip')).status, 404);
    assert.equal((await app.get('/api/albums/roma')).status, 200);
  });

  it('reorders albums', async () => {
    const before = (await app.get('/api/albums')).json().albums.map((x) => x.id);
    const reversed = [...before].reverse();
    assert.equal((await admin.put('/api/albums/order', { ids: reversed })).status, 200);
    assert.deepEqual((await app.get('/api/albums')).json().albums.map((x) => x.id), reversed);
  });

  it('rejects bad input with a 400 and a JSON error', async () => {
    for (const body of [{}, { title: '' }, { title: 'x'.repeat(200) }, { title: 'x', description: 5 }]) {
      const res = await admin.post('/api/albums', body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
      assert.equal(typeof res.json().error, 'string');
    }
    assert.equal((await admin.patch(`/api/albums/${'b'.repeat(24)}`, { title: 'x' })).status, 404);
    assert.equal((await admin.put('/api/albums/order', { ids: ['../x'] })).status, 400);
    assert.equal((await admin.put('/api/albums/order', { ids: 'x' })).status, 400);
  });

  it('deleting an album deletes its photos and their files', async () => {
    const album = await makeAlbum('Doomed');
    const photo = await uploadTo(album);
    const names = [`${photo.id}-thumb.jpg`, `${photo.id}-display.jpg`, `${photo.id}-original.jpg`];
    for (const name of names) assert.equal(await exists(name), true, name);

    assert.equal((await admin.del(`/api/albums/${album.id}`)).status, 200);
    assert.equal((await app.get(`/api/albums/${album.slug}`)).status, 404);
    for (const name of names) assert.equal(await exists(name), false, `${name} should be gone`);
    assert.equal((await app.get(photo.thumb)).status, 404);
    assert.equal((await admin.get(`/media/original/${photo.id}`)).status, 404);
  });
});

describe('photos', () => {
  it('uploads one photo and shows it in the album, with its camera data', async () => {
    const album = await makeAlbum('Uploads');
    const res = await admin.upload(album.id, photoParts());
    assert.equal(res.status, 201);
    const { photo } = res.json();
    assert.match(photo.id, /^[0-9a-f]{24}$/);
    assert.deepEqual([photo.albumId, photo.caption, photo.width, photo.height, photo.takenAt], [album.id, '', 16, 12, '2024-05-12T14:03:22']);
    assert.deepEqual(photo.exif, { camera: 'Canon EOS R5', iso: 200 });
    assert.deepEqual([photo.thumb, photo.display], [`/media/${photo.id}-thumb.jpg`, `/media/${photo.id}-display.jpg`]);

    const shown = await detail(album);
    assert.equal(shown.count, 1);
    assert.deepEqual(shown.photos.map((p) => p.id), [photo.id]);
    assert.equal(shown.coverPhotoId, photo.id);
    assert.equal(shown.coverThumb, photo.thumb);
    const listed = (await app.get('/api/albums')).json().albums.find((a) => a.id === album.id);
    assert.deepEqual([listed.count, listed.coverThumb], [1, photo.thumb]);
  });

  it('stores the three files and saves the record to gallery.json', async () => {
    const album = await makeAlbum('Files');
    const photo = await uploadTo(album, { original: { data: TINY_PNG, filename: 'shot.png', type: 'image/png' } });
    assert.ok((await onDisk(`${photo.id}-original.png`)).equals(TINY_PNG));
    assert.ok((await onDisk(`${photo.id}-thumb.jpg`)).equals(BASE_JPEG));
    const saved = JSON.parse(await fs.readFile(path.join(app.dir, 'gallery.json'), 'utf8'));
    assert.deepEqual(saved.photos[photo.id].files, {
      thumb: `${photo.id}-thumb.jpg`, display: `${photo.id}-display.jpg`, original: `${photo.id}-original.png`,
    });
    assert.ok(saved.albums.find((a) => a.id === album.id).photoIds.includes(photo.id));
  });

  it('public images carry no EXIF or GPS, while the original is kept exactly as uploaded', async () => {
    const album = await makeAlbum('Privacy');
    const dirty = insertSegments(BASE_JPEG, sampleExifSegment());
    assert.ok(dirty.includes('Exif'));
    const photo = await uploadTo(album, {
      original: { data: dirty, filename: 'IMG.JPG', type: 'image/jpeg' },
      display: { data: dirty, filename: 'display.jpg', type: 'image/jpeg' },
      thumb: { data: dirty, filename: 'thumb.jpg', type: 'image/jpeg' },
    });
    for (const url of [photo.thumb, photo.display]) {
      const res = await app.get(url);
      assert.equal(res.status, 200);
      assert.ok(res.buffer.equals(BASE_JPEG), 'metadata must be removed');
      assert.equal(res.buffer.includes('Exif'), false);
    }
    const original = await admin.get(`/media/original/${photo.id}`);
    assert.ok(original.buffer.equals(dirty));
  });

  it('never stores GPS data sent in the metadata', async () => {
    const album = await makeAlbum('Clean metadata');
    const photo = await uploadTo(album, {
      meta: { width: 4, height: 3, exif: { camera: 'X', gps: { lat: 48.85, lon: 2.35 }, GPSLatitude: 48.85 } },
    });
    assert.deepEqual(photo.exif, { camera: 'X' });
    const saved = await fs.readFile(path.join(app.dir, 'gallery.json'), 'utf8');
    assert.equal(/gps|48\.85/i.test(saved), false);
    const publicJson = (await app.get(`/api/albums/${album.slug}`)).text();
    assert.equal(/gps|48\.85|original|uploadedAt/i.test(publicJson), false);
  });

  it('serves thumbs and display images publicly with long cache headers, and originals only to the owner', async () => {
    const album = await makeAlbum('Access');
    const photo = await uploadTo(album);
    for (const url of [photo.thumb, photo.display]) {
      const res = await app.get(url);
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'image/jpeg');
      assert.match(res.headers['cache-control'], /public, max-age=31536000, immutable/);
    }
    const anonymous = await app.get(`/media/original/${photo.id}`);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.buffer.includes(BASE_JPEG), false);
    const forged = await app.get(`/media/original/${photo.id}`, { headers: { Cookie: 'gallery_session=abc.def' } });
    assert.equal(forged.status, 401);
    const owner = await admin.get(`/media/original/${photo.id}`);
    assert.equal(owner.status, 200);
    assert.equal(owner.headers['content-type'], 'image/jpeg');
    assert.match(owner.headers['cache-control'], /private/);
    assert.ok(owner.buffer.equals(BASE_JPEG));
  });

  it('keeps the original as PNG when a PNG is uploaded', async () => {
    const album = await makeAlbum('Png');
    const photo = await uploadTo(album, { original: { data: TINY_PNG, filename: 'x.png', type: 'image/png' } });
    const res = await admin.get(`/media/original/${photo.id}`);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.ok(res.buffer.equals(TINY_PNG));
  });

  it('edits captions, sets the cover, and refuses a cover from another album', async () => {
    const album = await makeAlbum('Edits');
    const other = await makeAlbum('Edits Other');
    const first = await uploadTo(album);
    const second = await uploadTo(album);
    const stranger = await uploadTo(other);

    const patched = await admin.patch(`/api/photos/${second.id}`, { caption: 'Golden hour\nover the bay' });
    assert.equal(patched.json().photo.caption, 'Golden hour\nover the bay');
    assert.equal((await detail(album)).photos[1].caption, 'Golden hour\nover the bay');

    assert.equal((await admin.patch(`/api/albums/${album.id}`, { coverPhotoId: second.id })).json().album.coverThumb, second.thumb);
    assert.equal((await detail(album)).coverPhotoId, second.id);
    assert.equal((await admin.patch(`/api/albums/${album.id}`, { coverPhotoId: stranger.id })).status, 400);
    assert.equal((await admin.patch(`/api/albums/${album.id}`, { coverPhotoId: null })).json().album.coverPhotoId, first.id);
  });

  it('moves a photo between albums', async () => {
    const from = await makeAlbum('Move From');
    const to = await makeAlbum('Move To');
    const a = await uploadTo(from);
    const b = await uploadTo(from);
    await uploadTo(to);
    await admin.patch(`/api/albums/${from.id}`, { coverPhotoId: a.id });

    const moved = await admin.patch(`/api/photos/${a.id}`, { albumId: to.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.json().photo.albumId, to.id);
    assert.deepEqual((await detail(from)).photos.map((p) => p.id), [b.id]);
    assert.equal((await detail(to)).photos.at(-1).id, a.id);
    assert.equal((await detail(from)).coverPhotoId, b.id, 'cover falls back to the first remaining photo');
    assert.equal((await admin.patch(`/api/photos/${b.id}`, { albumId: 'c'.repeat(24) })).status, 404);
  });

  it('reorders the photos of an album', async () => {
    const album = await makeAlbum('Order');
    const [a, b, c] = [await uploadTo(album), await uploadTo(album), await uploadTo(album)];
    assert.deepEqual((await detail(album)).photos.map((p) => p.id), [a.id, b.id, c.id], 'uploads append');
    assert.equal((await admin.put(`/api/albums/${album.id}/order`, { photoIds: [c.id, a.id, b.id] })).status, 200);
    assert.deepEqual((await detail(album)).photos.map((p) => p.id), [c.id, a.id, b.id]);
    assert.equal((await admin.put(`/api/albums/${album.id}/order`, { photoIds: [c.id, c.id] })).status, 400);
    assert.equal((await admin.put(`/api/albums/${album.id}/order`, { photoIds: ['d'.repeat(24)] })).status, 400);
  });

  it('deletes a photo and its three files', async () => {
    const album = await makeAlbum('Delete');
    const photo = await uploadTo(album);
    const keeper = await uploadTo(album);
    const names = [`${photo.id}-thumb.jpg`, `${photo.id}-display.jpg`, `${photo.id}-original.jpg`];

    assert.equal((await admin.del(`/api/photos/${photo.id}`)).status, 200);
    for (const name of names) assert.equal(await exists(name), false, `${name} should be gone`);
    assert.deepEqual((await detail(album)).photos.map((p) => p.id), [keeper.id]);
    assert.equal((await app.get(photo.thumb)).status, 404);
    assert.equal((await admin.del(`/api/photos/${photo.id}`)).status, 404);
    assert.equal(await exists(`${keeper.id}-thumb.jpg`), true);
  });

  it('handles several uploads at once without losing any', async () => {
    const album = await makeAlbum('Parallel');
    const results = await Promise.all(Array.from({ length: 6 }, () => admin.upload(album.id, photoParts())));
    assert.deepEqual(results.map((r) => r.status), Array(6).fill(201));
    const ids = results.map((r) => r.json().photo.id);
    assert.equal(new Set(ids).size, 6);
    assert.deepEqual((await detail(album)).photos.map((p) => p.id).sort(), [...ids].sort());
    const saved = JSON.parse(await fs.readFile(path.join(app.dir, 'gallery.json'), 'utf8'));
    assert.equal(saved.albums.find((a) => a.id === album.id).photoIds.length, 6);
  });
});
