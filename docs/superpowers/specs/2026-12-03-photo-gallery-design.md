# Photo Gallery — Design (approved 2026-12-03)

## Intent
A self-hosted gallery where the owner uploads photos from their camera and sorts them into albums to show them off. Visitors browse read-only. All editing is locked behind `MASTER_PASSWORD` from `.env`. Code is split into small, obvious modules so the owner can edit it by hand.

## Goals
- Public: album grid → album page (photo grid) → full-screen viewer (arrow keys, swipe, Esc).
- Owner: log in, create/rename/describe/delete albums, set album cover, reorder albums and photos, upload many photos at once, caption, move between albums, delete.
- Login page at `/admin/login` only, with no link to it anywhere. Signed out, nothing on the page suggests that edit mode exists.
- Purple color scheme. Photos are the focus.
- Fast with 10–25 MB camera files.

## Non-goals / anti-goals
- No npm dependencies: the existing Dockerfile copies only `server.js`, `server/` and `public/`, with no `package.json` install step. There is a `package.json` for scripts only.
- No database. No multi-user accounts. No external CDNs or fonts.
- Public images must never leak GPS or other EXIF location data.

## Approaches considered
1. **Zero-dependency Node + browser-made thumbnails (picked).** Fits the Dockerfile. Canvas re-encoding strips EXIF (including GPS) from public images for free.
2. Express + multer + sharp. More conventional, with better server-side resizing, but it needs a Dockerfile change and a native dependency.
3. Static site generator. No web editing, so it fails the "edit on the page" goal.

## Decisions
- **Runtime:** Node 22, `node --env-file-if-exists=.env server.js`. `PORT` defaults to 3002 (dev); the Dockerfile sets 8080. `DATA_DIR` defaults to `./data`.
- **Config** (`server/config.js`): `MASTER_PASSWORD` is required, and the server exits with a clear message if it is missing. `SESSION_SECRET` is optional; when absent it is derived as sha256(`gallery-session:` + MASTER_PASSWORD), so changing the password logs everyone out. `COOKIE_SECURE` defaults to true when `NODE_ENV=production`.
- **Auth** (`server/auth.js`):
  - The password is compared with `crypto.timingSafeEqual` on sha256 digests.
  - The session cookie `gallery_session` holds base64url(JSON{exp}) + "." + HMAC-SHA256. It is HttpOnly and SameSite=Strict, Path=/, lasts 7 days, and is Secure per config.
  - Failed logins are rate-limited per IP: 5 failures in 15 minutes locks that IP out until the window ends (HTTP 429).
- **CSRF:** every mutating request (POST/PUT/PATCH/DELETE) must carry the `X-Gallery-Request: 1` header, and if an `Origin` header is present it must match `Host`. The same-site cookie covers the rest.
- **Storage** (`server/store.js`):
  - `DATA_DIR/gallery.json` holds `{ albums: [{ id, slug, title, description, coverPhotoId, createdAt, photoIds: [] }], photos: { [id]: { id, albumId, caption, width, height, takenAt, exif: {camera, lens, focalLength, aperture, shutter, iso}, uploadedAt, files: { thumb, display, original } } } }`.
  - The array order is the display order.
  - Writes are atomic (write a tmp file, then rename) and serialized through a promise queue.
- **Files:** `DATA_DIR/photos/<id>-thumb.jpg`, `<id>-display.jpg`, `<id>-original.<ext>`. IDs are random hex (crypto.randomBytes(12)).
- **Who sees which files:** thumbs and display images are public at `/media/<file>` with long cache headers. Originals are **admin only** at `/media/original/<id>`, because they still contain GPS EXIF.
- **Upload:**
  - The browser processes one photo per request:
    - It reads EXIF (DateTimeOriginal, Make/Model, LensModel, FNumber, ExposureTime, ISO, FocalLength) with a small parser in `public/js/lib/exif.js`, and never reads GPS.
    - It decodes the photo with `createImageBitmap(file, {imageOrientation:'from-image'})` and makes a thumb (600 px long edge, JPEG q0.82) and a display image (2048 px long edge, JPEG q0.88).
    - It POSTs a multipart form: original, display, thumb, plus a JSON `meta` field.
  - The server checks magic bytes (JPEG, PNG or WebP for the original; JPEG for derivatives) and limits each request to 80 MB.
  - Photos the browser cannot decode, such as HEIC in Chrome, show a clear per-file error and the rest of the batch continues.
  - The admin UI shows a per-file progress list.
- **Multipart:** a hand-written buffered parser, `server/lib/multipart.js`.
- **Routing:** a tiny router, `server/lib/router.js`, with `:param` patterns. Route modules: `server/routes/public.js`, `server/routes/admin.js`, `server/routes/media.js`. Static files come from `server/lib/static.js`, which is safe against path traversal and sets correct MIME types.
- **Pages:** one `public/index.html` app shell with a history-API router in `public/js/app.js`.
  - Routes: `/` (albums), `/album/:slug`, and `?photo=<id>`, which opens the viewer over the album page.
  - `/admin/login` serves `public/login.html`, a separate page.
  - On load, the app calls `GET /api/session`, which returns `{admin:bool}`. When admin, it lazily imports `public/js/admin/*.js` to add the edit controls. Public visitors never download the admin code.
- **API:**

| Access | Method and path | What it does |
|---|---|---|
| Public | `GET /api/albums` | List albums: id, slug, title, description, cover thumb, count |
| Public | `GET /api/albums/:slug` | Album with its photos |
| Public | `GET /api/session` | `{admin:bool}` |
| Login | `POST /api/login` | `{password}` → sets the cookie |
| Login | `POST /api/logout` | Clears the cookie |
| Admin | `POST /api/albums` | `{title, description}` |
| Admin | `PATCH /api/albums/:id` | `{title?, description?, coverPhotoId?}`; the slug is regenerated on rename and kept unique |
| Admin | `DELETE /api/albums/:id` | Deletes the album and its photo files; the UI confirms first |
| Admin | `PUT /api/albums/order` | `{ids}` |
| Admin | `PUT /api/albums/:id/order` | `{photoIds}` |
| Admin | `POST /api/albums/:id/photos` | Multipart upload |
| Admin | `PATCH /api/photos/:id` | `{caption?, albumId?}`; changing albumId moves the photo |
| Admin | `DELETE /api/photos/:id` | Deletes the photo and its files |

  - Errors come back as `{error}` JSON with the right status codes.
- **Look:** dark aubergine, with every color held as a CSS variable in `public/css/theme.css` so the owner can retheme it in one place:
  - Colors: background `#140d1f`, surface `#1f1530`, raised surface `#2a1d40`, accent `#a678ff`, accent strong `#8b5cf6`, text `#ece6f7`, muted text `#a99cc0`, border `#3a2a55`.
  - Type: a serif display face for titles (Georgia / "Iowan Old Style" stack) and the system sans for UI.
  - Layout:
    - Album cards are large cover images with the title below.
    - The photo grid uses CSS columns (masonry) with lazy-loaded thumbs and width/height set to avoid layout shift.
    - The viewer is a black overlay showing the display image, caption, and a small EXIF line (camera · lens · 35mm · f/2.8 · 1/250s · ISO 200).
  - Layout CSS goes in `public/css/layout.css` and component CSS in `public/css/components.css`. Mobile-first.
- **Tests:** `node --test` covering auth (sign, verify, tamper, expiry, rate limit), multipart, store, router, and an HTTP smoke test (public reads OK; mutations 401 without cookie, 403 without the header).
- **Repo:**
  - Work on the `dev` branch. `.env` is gitignored, and `.env.example` is committed.
  - The README covers setup, `npm run dev`, Docker, and a module map.
  - `package.json` has scripts `dev` (`node --watch --env-file-if-exists=.env server.js`), `start` and `test`, plus a version field.

## Left to the builder
Exact markup, micro-interactions, and drag-to-reorder versus up/down buttons (either is fine; drag is preferred on desktop and buttons on touch).
