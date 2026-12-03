// Store: loading, atomic saving, serialized updates, rollback on failure.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../server/store');

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gallery-store-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const album = (id) => ({ id, slug: id, title: id, description: '', coverPhotoId: null, createdAt: 'x', photoIds: [] });
const onDisk = async () => JSON.parse(await fs.readFile(path.join(dir, 'gallery.json'), 'utf8'));

describe('store', () => {
  it('starts empty and creates the data and photos folders', async () => {
    const store = await createStore(path.join(dir, 'nested', 'data'));
    assert.deepEqual(store.read(), { albums: [], photos: {} });
    assert.ok((await fs.stat(path.join(dir, 'nested', 'data', 'photos'))).isDirectory());
  });

  it('saves updates to gallery.json and returns the function result', async () => {
    const store = await createStore(dir);
    const result = await store.update((db) => {
      db.albums.push(album('a'));
      return 'done';
    });
    assert.equal(result, 'done');
    assert.deepEqual((await onDisk()).albums.map((a) => a.id), ['a']);
    assert.deepEqual(store.read().albums.map((a) => a.id), ['a']);
  });

  it('reloads what an earlier run saved', async () => {
    const first = await createStore(dir);
    await first.update((db) => db.albums.push(album('kept')));
    const second = await createStore(dir);
    assert.deepEqual(second.read().albums.map((a) => a.id), ['kept']);
  });

  it('writes readable, indented JSON and leaves no temp files behind', async () => {
    const store = await createStore(dir);
    await store.update((db) => db.albums.push(album('a')));
    assert.match(await fs.readFile(path.join(dir, 'gallery.json'), 'utf8'), /\n  "albums": \[/);
    assert.deepEqual((await fs.readdir(dir)).sort(), ['gallery.json', 'photos']);
  });

  it('does not change anything when the update function throws', async () => {
    const store = await createStore(dir);
    await store.update((db) => db.albums.push(album('a')));
    const before = await fs.readFile(path.join(dir, 'gallery.json'), 'utf8');
    await assert.rejects(
      store.update((db) => {
        db.albums.push(album('b'));
        throw new Error('boom');
      }),
      /boom/,
    );
    assert.deepEqual(store.read().albums.map((a) => a.id), ['a']);
    assert.equal(await fs.readFile(path.join(dir, 'gallery.json'), 'utf8'), before);
  });

  it('keeps the old snapshot when saving fails, and the next update still works', async () => {
    const store = await createStore(dir);
    await store.update((db) => db.albums.push(album('a')));
    await fs.rm(path.join(dir, 'gallery.json'));
    await fs.mkdir(path.join(dir, 'gallery.json')); // a folder in the way makes the rename fail
    await assert.rejects(store.update((db) => db.albums.push(album('b'))));
    assert.deepEqual(store.read().albums.map((a) => a.id), ['a']);
    assert.deepEqual((await fs.readdir(dir)).filter((f) => f.endsWith('.tmp')), []);
    await fs.rm(path.join(dir, 'gallery.json'), { recursive: true });
    await store.update((db) => db.albums.push(album('c')));
    assert.deepEqual(store.read().albums.map((a) => a.id), ['a', 'c']);
  });

  it('runs concurrent updates one after another without losing any', async () => {
    const store = await createStore(dir);
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        store.update(async (db) => {
          const seen = db.albums.length;
          await new Promise((resolve) => setTimeout(resolve, 5 - (i % 5))); // varied delays would reorder unqueued work
          db.albums.push(album(`n${i}`));
          assert.equal(db.albums.length, seen + 1);
        }),
      ),
    );
    assert.equal(store.read().albums.length, 25);
    assert.deepEqual(store.read().albums.map((a) => a.id), Array.from({ length: 25 }, (_, i) => `n${i}`));
    assert.equal((await onDisk()).albums.length, 25);
  });

  it('hands update functions a copy, so readers of the old snapshot never see half-done changes', async () => {
    const store = await createStore(dir);
    await store.update((db) => db.albums.push(album('a')));
    const snapshot = store.read();
    await store.update((db) => {
      db.albums[0].title = 'changed';
    });
    assert.equal(snapshot.albums[0].title, 'a');
    assert.equal(store.read().albums[0].title, 'changed');
  });

  it('refuses to start on a corrupt file instead of overwriting it', async () => {
    await fs.writeFile(path.join(dir, 'gallery.json'), '{ not json');
    await assert.rejects(createStore(dir), /not valid JSON/);
    assert.equal(await fs.readFile(path.join(dir, 'gallery.json'), 'utf8'), '{ not json');
    await fs.writeFile(path.join(dir, 'gallery.json'), '{"albums": 3}');
    await assert.rejects(createStore(dir), /does not look like gallery data/);
  });
});
