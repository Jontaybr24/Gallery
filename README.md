# Gallery

A small self-hosted photo gallery. Visitors see albums and photos. One owner signs in at `/admin/login`
and edits everything in the browser: albums, uploads, captions, covers, order.

- Node 22, no npm dependencies (only Node's built-in modules), no build step.
- Albums and photo details are stored in one JSON file; images are plain files. No database.
- The design is in `docs/superpowers/specs/2026-12-03-photo-gallery-design.md`.

## Run it

```sh
cp .env.example .env     # then set MASTER_PASSWORD in .env
npm run dev              # restarts when a file changes; http://localhost:3002
```

`npm start` runs the same server without the file watcher. `npm test` runs the tests.

`npm run dev` needs the `.env` file to exist: Node's file watcher stops with an `ENOENT` error when a file named
by `--env-file-if-exists` is missing. Without a `.env`, put the settings in the environment and use `npm start`.

| Setting | Default | Meaning |
|---|---|---|
| `MASTER_PASSWORD` | none, required | The owner's password. The server refuses to start without it. |
| `SESSION_SECRET` | derived from the password | Key that signs the login cookie. When unset, changing the password also signs everyone out. |
| `PORT` | `3002` | Port to listen on. |
| `DATA_DIR` | `./data` | Where `gallery.json` and the `photos/` folder live. |
| `COOKIE_SECURE` | `true` when `NODE_ENV=production` | Adds the `Secure` flag to the login cookie. Set `false` to run over plain http. |
| `TRUST_PROXY` | `false` | Set `true` only behind your own reverse proxy, so the login rate limit sees the real client address. |

The owner's page is `/admin/login`. Nothing public links to it; type the address.

## Docker

```sh
docker build -t gallery .
docker run -d --name gallery -p 8080:8080 \
  -e MASTER_PASSWORD='a long password' \
  -e COOKIE_SECURE=false \
  -v gallery-data:/data \
  gallery
```

- The image has no `.env` file; pass settings with `-e`. Port 8080 and `/data` are set in the Dockerfile.
- Leave out `COOKIE_SECURE=false` when the site is served over https (for example behind a reverse proxy
  that adds https).
- Back up the `/data` volume. It holds the original, full-size photos.
- Behind a reverse proxy: pass the original `Host` header (the server checks that a request's `Origin` matches
  it), allow request bodies of at least 80 MB, and set `TRUST_PROXY=true`.

## What it does

- **Public:** an album grid, an album page with the photos in columns, and a full-screen viewer (arrow keys,
  swipe, Escape; the address changes per photo, so a link opens that photo).
- **Owner:** create, rename, describe, delete and reorder albums; set a cover; upload many photos at once with
  progress per file; caption, move, delete and reorder photos; download the original file.
- **Speed:** the browser makes a 600 px thumbnail and a 2048 px display copy before uploading, so large camera
  files (10 to 25 MB) are only ever downloaded by the owner. Thumbs and display copies are cached for a year.
- **Privacy:** the two public copies are re-drawn on a canvas, so they carry no EXIF or GPS data. The
  camera, lens and exposure details are read in the browser (never location) and shown in the viewer.

To restyle the site, change the colors in `public/css/theme.css`. Every color in the site is a variable there.
To rename it, change `public/js/site.js` and the title and header text in `public/index.html`.

## Module map

Every file has a header comment that says what it is for.

```
server.js                  entry point: settings, store, HTTP server, shutdown
server/
  app.js                   request pipeline: security headers, CSRF gate, router, static files, errors
  config.js                environment variables -> settings
  limits.js                every size and limit in one place
  auth.js                  password check, signed cookie, login rate limit
  csrf.js                  X-Gallery-Request header and Origin checks for every changing request
  store.js                 gallery.json: in-memory snapshot, queued updates, atomic writes
  photo-files.js           the image files of a photo on disk
  lib/                     small generic helpers
    router.js              literal and :param routes, every param validated
    static.js              safe static file serving with ETag
    multipart.js           multipart/form-data parser
    magic.js               image type from the first bytes
    jpeg.js                strips metadata from the public JPEG copies
    cookies.js errors.js http.js ids.js mime.js rate-limit.js security-headers.js slug.js
  model/                   albums and photos as data operations (no HTTP in here)
    albums.js photos.js input.js (validation) views.js (JSON shapes sent to browsers)
  routes/                  URL -> handler wiring
    pages.js public.js login.js media.js admin.js upload.js
public/
  index.html login.html    the two pages
  css/                     theme.css (all colors), layout.css, components.css, admin.css (owner only)
  js/
    app.js                 starts the router and views; loads the owner tools when signed in
    router.js site.js      addresses and links; the site name
    login.js               the sign-in form
    views/                 albums.js album.js viewer.js message.js
    lib/                   dom.js api.js hooks.js toast.js icons.js format.js exif.js
    admin/                 owner only: bar, dialogs, upload, reorder, album and photo actions
test/                      node:test files; helpers.js starts a real server on a free port
```

The owner tools (`public/js/admin/` and `public/css/admin.css`) are only sent to a signed-in owner. The public
code loads them after asking `GET /api/session`, and they add their buttons through hooks that the public
views announce (`albums:rendered`, `album:rendered`, `viewer:shown`).

## API

Reads are public. Every request that changes something needs the owner's cookie and the header
`X-Gallery-Request: 1`, and its `Origin` (when sent) must match `Host`.

| Method and path | Who | Does |
|---|---|---|
| `GET /api/session` | anyone | `{ admin: true or false }` |
| `GET /api/albums` | anyone | the albums with cover and photo count |
| `GET /api/albums/:slug` | anyone | one album with its photos |
| `GET /media/<id>-thumb.jpg`, `GET /media/<id>-display.jpg` | anyone | the public image copies |
| `GET /media/original/:id` | owner | the original file |
| `POST /api/login`, `POST /api/logout` | anyone | start and end the owner's session |
| `POST /api/albums` | owner | create an album |
| `PATCH /api/albums/:id`, `DELETE /api/albums/:id` | owner | rename, describe, set cover; delete |
| `PUT /api/albums/order` | owner | `{ ids }`: order of the albums |
| `PUT /api/albums/:id/order` | owner | `{ photoIds }`: order of the photos |
| `POST /api/albums/:id/photos` | owner | upload one photo (multipart: `original`, `display`, `thumb`, `meta`) |
| `PATCH /api/photos/:id`, `DELETE /api/photos/:id` | owner | caption or move to another album; delete |

## Security notes

- The password is compared in constant time. The login cookie is `HttpOnly` and `SameSite=Strict`, signed
  with HMAC-SHA256, checked in constant time, and expires after 7 days (checked on the server).
- Five failed logins from one address lock that address for 15 minutes.
- Every id, slug and media file name is checked against a strict pattern before use, so paths cannot escape.
- Uploads are checked by their first bytes (JPEG, PNG, WebP), not by file name or declared type. One request
  can hold at most 80 MB.
- Originals are only sent to the signed-in owner. `gallery.json` and the data folder are never served.
- Pages send a strict Content-Security-Policy (no inline scripts or styles), so the code never uses inline
  handlers or `style` attributes. All user text (titles, captions) is put on the page with `textContent`.

## Tests

```sh
npm test
```

Covers the password and cookie checks (tampering, expiry, rate limit), the multipart parser, the store, the
router, static file safety, image handling, the browser's EXIF reader, and real HTTP requests against a
server started on a free port with a temporary data folder.
