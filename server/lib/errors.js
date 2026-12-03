// HttpError: throw it from any handler to answer with a JSON {error} body and that status.
class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.headers = headers; // extra response headers, e.g. Retry-After
  }
}

module.exports = { HttpError };
