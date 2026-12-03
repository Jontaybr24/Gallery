// Albums, photos, input checks, slugs, ids and the JSON views, all without touching disk.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { slugify, uniqueSlug } = require('../server/lib/slug');
const { newId, isId, isSlug, isMediaFile, isStoredFile } = require('../server/lib/ids');
const albums = require('../server/model/albums');
const photos = require('../server/model/photos');
const input = require('../server/model/input');
const { albumSummary, albumDetail, photoView } = require('../server/model/views');

const emptyDb = () => ({ albums: [], photos: {} });
const status = (code) => (err) => err.status === code;

function photo(id, albumId, extra = {}) {
  return {
    id, albumId, caption: '', width: 4, height: 3, takenAt: null, exif: {}, uploadedAt: 'x',
    files: { thumb: `${id}-thumb.jpg`, display: `${id}-display.jpg`, original: `${id}-original.jpg` },
    ...extra,
  };
}
const idOf = (n) => String(n).padStart(24, '0');

/** Two albums: A with photos 1,2,3 and B with photo 4. */
function sampleDb() {
  const db = emptyDb();
  const a = albums.createAlbum(db, { title: 'Alpha', description: '' });
  const b = albums.createAlbum(db, { title: 'Beta', description: '' });
  for (const n of [1, 2, 3]) photos.addPhoto(db, a.id, photo(idOf(n), a.id));
  photos.addPhoto(db, b.id, photo(idOf(4), b.id));
  return { db, a, b };
}

describe('slugs and ids', () => {
  it('slugify makes lowercase, dash-separated ASCII', () => {
    assert.equal(slugify('Summer in Zürich, 2024!'), 'summer-in-zurich-2024');
    assert.equal(slugify('  --Hello   World--  '), 'hello-world');
    assert.equal(slugify('日本'), 'album');
    assert.equal(slugify(''), 'album');
    assert.equal(slugify('x'.repeat(100)).length, 60);
    assert.equal(slugify(`${'a'.repeat(59)} b`), 'a'.repeat(59));
  });

  it('uniqueSlug adds -2, -3 and lets an album keep its own slug', () => {
    const list = [{ id: '1', slug: 'trip' }, { id: '2', slug: 'trip-2' }];
    assert.equal(uniqueSlug('Trip', list), 'trip-3');
    assert.equal(uniqueSlug('Other', list), 'other');
    assert.equal(uniqueSlug('Trip', list, '1'), 'trip');
  });

  it('ids are 24 random hex characters', () => {
    const a = newId();
    assert.match(a, /^[0-9a-f]{24}$/);
    assert.notEqual(a, newId());
  });

  it('validators accept only the exact shapes', () => {
    const id = 'ab12'.repeat(6);
    assert.ok(isId(id) && !isId(id.toUpperCase()) && !isId(`${id}0`) && !isId('../'.repeat(8)) && !isId(7) && !isId(undefined));
    assert.ok(isSlug('a') && isSlug('a-b-2') && !isSlug('A') && !isSlug('a--b') && !isSlug('-a') && !isSlug('a b') && !isSlug('a/b'));
    assert.ok(isMediaFile(`${id}-thumb.jpg`) && isMediaFile(`${id}-display.jpg`) && !isMediaFile(`${id}-original.jpg`));
    assert.ok(isStoredFile(`${id}-original.webp`) && !isStoredFile(`${id}-original.gif`) && !isStoredFile('gallery.json'));
  });
});

describe('albums', () => {
  it('creates albums in order, with unique slugs', () => {
    const db = emptyDb();
    const a = albums.createAlbum(db, { title: 'Trip', description: 'd' });
    const b = albums.createAlbum(db, { title: 'Trip', description: '' });
    assert.deepEqual([a.slug, b.slug], ['trip', 'trip-2']);
    assert.deepEqual(db.albums.map((x) => x.id), [a.id, b.id]);
    assert.deepEqual({ ...a, id: 0, createdAt: 0 }, { id: 0, slug: 'trip', title: 'Trip', description: 'd', coverPhotoId: null, createdAt: 0, photoIds: [] });
  });

  it('regenerates the slug on rename, keeps it unique, and keeps it when the title is unchanged', () => {
    const { db, a, b } = sampleDb();
    albums.updateAlbum(db, a.id, { title: 'Beta' }); // "beta" belongs to the other album
    assert.equal(a.slug, 'beta-2');
    albums.updateAlbum(db, a.id, { title: 'Beta' }); // unchanged title keeps the slug
    assert.equal(a.slug, 'beta-2');
    albums.updateAlbum(db, a.id, { title: 'Beta!' }); // same base slug: must not collide with itself
    assert.equal(a.slug, 'beta-2');
    albums.updateAlbum(db, b.id, { title: 'Gamma', description: 'new' });
    assert.deepEqual([b.slug, b.description], ['gamma', 'new']);
    albums.updateAlbum(db, a.id, { title: 'Beta' }); // "beta" is free again
    assert.equal(a.slug, 'beta');
  });

  it('only accepts a cover photo that is in the album, or null', () => {
    const { db, a } = sampleDb();
    albums.updateAlbum(db, a.id, { coverPhotoId: idOf(2) });
    assert.equal(a.coverPhotoId, idOf(2));
    assert.throws(() => albums.updateAlbum(db, a.id, { coverPhotoId: idOf(4) }), status(400));
    assert.throws(() => albums.updateAlbum(db, a.id, { coverPhotoId: idOf(99) }), status(400));
    albums.updateAlbum(db, a.id, { coverPhotoId: null });
    assert.equal(a.coverPhotoId, null);
  });

  it('404s for an album that does not exist', () => {
    const db = emptyDb();
    assert.throws(() => albums.updateAlbum(db, idOf(1), { title: 'x' }), status(404));
    assert.throws(() => albums.deleteAlbum(db, idOf(1)), status(404));
    assert.throws(() => albums.reorderPhotos(db, idOf(1), []), status(404));
  });

  it('deleting an album removes its photos and returns them', () => {
    const { db, a, b } = sampleDb();
    const removed = albums.deleteAlbum(db, a.id);
    assert.deepEqual(removed.map((p) => p.id), [idOf(1), idOf(2), idOf(3)]);
    assert.deepEqual(db.albums.map((x) => x.id), [b.id]);
    assert.deepEqual(Object.keys(db.photos), [idOf(4)]);
  });

  it('reorders albums; unnamed albums keep their order at the end', () => {
    const db = emptyDb();
    const [a, b, c] = ['A', 'B', 'C'].map((title) => albums.createAlbum(db, { title, description: '' }));
    albums.reorderAlbums(db, [c.id, a.id, b.id]);
    assert.deepEqual(db.albums.map((x) => x.title), ['C', 'A', 'B']);
    albums.reorderAlbums(db, [b.id]);
    assert.deepEqual(db.albums.map((x) => x.title), ['B', 'C', 'A']);
    assert.throws(() => albums.reorderAlbums(db, [a.id, a.id]), status(400));
    assert.throws(() => albums.reorderAlbums(db, [idOf(9)]), status(400));
  });

  it('reorders photos within an album and refuses photos from elsewhere', () => {
    const { db, a } = sampleDb();
    albums.reorderPhotos(db, a.id, [idOf(3), idOf(1)]);
    assert.deepEqual(a.photoIds, [idOf(3), idOf(1), idOf(2)]);
    assert.throws(() => albums.reorderPhotos(db, a.id, [idOf(4)]), status(400));
    assert.throws(() => albums.reorderPhotos(db, a.id, [idOf(1), idOf(1)]), status(400));
  });
});

describe('photos', () => {
  it('adds to the end of an album', () => {
    const { db, a } = sampleDb();
    photos.addPhoto(db, a.id, photo(idOf(5), a.id));
    assert.equal(a.photoIds.at(-1), idOf(5));
    assert.throws(() => photos.addPhoto(db, idOf(77), photo(idOf(6), idOf(77))), status(404));
    assert.equal(db.photos[idOf(6)], undefined);
  });

  it('changes the caption', () => {
    const { db } = sampleDb();
    assert.equal(photos.updatePhoto(db, idOf(1), { caption: 'Sunrise' }).caption, 'Sunrise');
    assert.throws(() => photos.updatePhoto(db, idOf(50), { caption: 'x' }), status(404));
  });

  it('moves a photo to the end of another album and clears the cover it had', () => {
    const { db, a, b } = sampleDb();
    albums.updateAlbum(db, a.id, { coverPhotoId: idOf(2) });
    const moved = photos.updatePhoto(db, idOf(2), { albumId: b.id });
    assert.equal(moved.albumId, b.id);
    assert.deepEqual(a.photoIds, [idOf(1), idOf(3)]);
    assert.deepEqual(b.photoIds, [idOf(4), idOf(2)]);
    assert.equal(a.coverPhotoId, null);
  });

  it('moving to the same album changes nothing; to a missing album is a 404', () => {
    const { db, a } = sampleDb();
    photos.updatePhoto(db, idOf(1), { albumId: a.id });
    assert.deepEqual(a.photoIds, [idOf(1), idOf(2), idOf(3)]);
    assert.throws(() => photos.updatePhoto(db, idOf(1), { albumId: idOf(99) }), status(404));
    assert.deepEqual(a.photoIds, [idOf(1), idOf(2), idOf(3)]);
  });

  it('removes a photo from its album and from the cover', () => {
    const { db, a } = sampleDb();
    albums.updateAlbum(db, a.id, { coverPhotoId: idOf(1) });
    const removed = photos.removePhoto(db, idOf(1));
    assert.equal(removed.id, idOf(1));
    assert.equal(db.photos[idOf(1)], undefined);
    assert.deepEqual(a.photoIds, [idOf(2), idOf(3)]);
    assert.equal(a.coverPhotoId, null);
    assert.throws(() => photos.removePhoto(db, idOf(1)), status(404));
  });

  it('does not treat object prototype names as photo ids', () => {
    const db = emptyDb();
    for (const key of ['__proto__', 'constructor', 'toString']) assert.throws(() => photos.findPhoto(db, key), status(404));
  });
});

describe('views', () => {
  it('uses the chosen cover, else the first photo, else nothing', () => {
    const { db, a, b } = sampleDb();
    assert.equal(albumSummary(db, a).coverThumb, `/media/${idOf(1)}-thumb.jpg`);
    albums.updateAlbum(db, a.id, { coverPhotoId: idOf(3) });
    assert.equal(albumSummary(db, a).coverPhotoId, idOf(3));
    const empty = albums.createAlbum(db, { title: 'Empty', description: '' });
    assert.deepEqual([albumSummary(db, empty).coverThumb, albumSummary(db, empty).coverPhotoId], [null, null]);
    assert.equal(albumSummary(db, b).count, 1);
  });

  it('photo views name public image URLs only', () => {
    const view = photoView(photo(idOf(1), idOf(2), { exif: { camera: 'X' } }));
    assert.deepEqual(Object.keys(view).sort(), ['albumId', 'caption', 'display', 'exif', 'height', 'id', 'takenAt', 'thumb', 'width']);
    assert.equal(JSON.stringify(view).includes('original'), false);
    assert.equal(JSON.stringify(view).includes('uploadedAt'), false);
  });

  it('album detail lists photos in album order and skips dangling ids', () => {
    const { db, a } = sampleDb();
    a.photoIds.push(idOf(404));
    assert.deepEqual(albumDetail(db, a).photos.map((p) => p.id), [idOf(1), idOf(2), idOf(3)]);
  });
});

describe('input checks', () => {
  it('cleans album text: trims, drops control characters, keeps description line breaks', () => {
    const parsed = input.parseAlbumCreate({ title: '  Trip \u0000to\nRome\u0007  ', description: 'a\r\nb\n\nc \u0001' });
    assert.deepEqual(parsed, { title: 'Trip to Rome', description: 'a\nb\n\nc' });
    assert.deepEqual(input.parseAlbumCreate({ title: 'x' }), { title: 'x', description: '' });
  });

  it('keeps markup as plain text (escaping happens when it is shown)', () => {
    assert.equal(input.parseAlbumCreate({ title: '<img src=x onerror=alert(1)>' }).title, '<img src=x onerror=alert(1)>');
  });

  it('rejects bad album input with 400', () => {
    for (const body of [{}, { title: '' }, { title: '   ' }, { title: 5 }, { title: 'x'.repeat(121) }, { title: 'x', description: 7 }, { title: 'x', description: 'y'.repeat(2001) }]) {
      assert.throws(() => input.parseAlbumCreate(body), status(400), JSON.stringify(body).slice(0, 50));
    }
  });

  it('album and photo patches only take known fields and need at least one', () => {
    assert.deepEqual(input.parseAlbumPatch({ title: 'T', coverPhotoId: null, junk: 1 }), { title: 'T', coverPhotoId: null });
    assert.deepEqual(input.parsePhotoPatch({ caption: '', albumId: idOf(1), junk: 1 }), { caption: '', albumId: idOf(1) });
    for (const fn of [input.parseAlbumPatch, input.parsePhotoPatch]) assert.throws(() => fn({ junk: 1 }), status(400));
    assert.throws(() => input.parseAlbumPatch({ title: '' }), status(400));
    assert.throws(() => input.parseAlbumPatch({ coverPhotoId: '../x' }), status(400));
    assert.throws(() => input.parsePhotoPatch({ albumId: 'nope' }), status(400));
    assert.throws(() => input.parsePhotoPatch({ caption: 'c'.repeat(1001) }), status(400));
  });

  it('id lists must be arrays of unique valid ids', () => {
    assert.deepEqual(input.parseIdList({ ids: [idOf(1), idOf(2)] }, 'ids'), [idOf(1), idOf(2)]);
    for (const body of [{}, { ids: 'x' }, { ids: [1] }, { ids: ['../x'] }, { ids: [idOf(1), idOf(1)] }, { ids: {} }]) {
      assert.throws(() => input.parseIdList(body, 'ids'), status(400), JSON.stringify(body));
    }
  });

  const meta = (extra = {}) => JSON.stringify({ width: 4000, height: 3000, ...extra });

  it('reads upload metadata and fills defaults', () => {
    assert.deepEqual(input.parseUploadMeta(meta()), { width: 4000, height: 3000, takenAt: null, exif: {}, caption: '' });
    const full = input.parseUploadMeta(meta({ takenAt: '2024-05-12T14:03:22', caption: ' hi ', exif: { camera: 'Canon EOS R5', lens: 'RF35', focalLength: 35, aperture: 2.8, shutter: '1/250', iso: 200 } }));
    assert.deepEqual(full.exif, { camera: 'Canon EOS R5', lens: 'RF35', focalLength: 35, aperture: 2.8, shutter: '1/250', iso: 200 });
    assert.deepEqual([full.takenAt, full.caption], ['2024-05-12T14:03:22', 'hi']);
  });

  it('never stores GPS or other unknown camera fields', () => {
    const { exif } = input.parseUploadMeta(meta({ exif: { camera: 'X', gps: { lat: 1, lon: 2 }, GPSLatitude: 48.8, latitude: 1, longitude: 2, location: 'Paris' } }));
    assert.deepEqual(exif, { camera: 'X' });
    assert.equal(JSON.stringify(exif).match(/gps|lat|lon|location/i), null);
  });

  it('drops camera values that look wrong instead of failing the upload', () => {
    const { exif, takenAt } = input.parseUploadMeta(meta({
      takenAt: 'last tuesday',
      exif: { camera: 7, lens: { a: 1 }, focalLength: -3, aperture: 'f2', shutter: '<b>', iso: Infinity },
    }));
    assert.deepEqual(exif, {});
    assert.equal(takenAt, null);
    assert.equal(input.parseUploadMeta(meta({ takenAt: '2024-13-45T00:00:00' })).takenAt, null);
    assert.deepEqual(input.parseExif('nope'), {});
    assert.equal(input.parseExif({ camera: 'c'.repeat(500) }).camera.length, 100);
  });

  it('rejects broken or oversized metadata with 400', () => {
    for (const text of [undefined, '', 'not json', '[]', 'null', meta({ width: 0 }), meta({ width: 1.5 }), meta({ height: '3' }), JSON.stringify({ width: 5 }), meta({ caption: 7 }), meta({ pad: 'x'.repeat(9000) })]) {
      assert.throws(() => input.parseUploadMeta(text), status(400), String(text).slice(0, 40));
    }
  });
});
