// Fixed limits and sizes in one place. Edit a number here to tune the server.
const MB = 1024 * 1024;

module.exports = Object.freeze({
  // Login session
  SESSION_MAX_AGE_MS: 7 * 24 * 60 * 60 * 1000,
  LOGIN_MAX_FAILURES: 5,
  LOGIN_WINDOW_MS: 15 * 60 * 1000,

  // Requests
  MAX_UPLOAD_BYTES: 80 * MB,
  MAX_JSON_BYTES: 64 * 1024,
  MAX_META_BYTES: 8 * 1024,
  REQUEST_TIMEOUT_MS: 15 * 60 * 1000,

  // Multipart parsing
  MAX_MULTIPART_PARTS: 10,
  MAX_PART_HEADER_BYTES: 8 * 1024,

  // Text fields
  TITLE_MAX: 120,
  DESCRIPTION_MAX: 2000,
  CAPTION_MAX: 1000,
  EXIF_TEXT_MAX: 100,
});
