// Turns an album title into a URL slug that is unique among the albums.
function slugify(text) {
  const base = String(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // drop accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return base || 'album';
}

/** Slug for `title` that no other album uses. `excludeId` lets an album keep its own slug on rename. */
function uniqueSlug(title, albums, excludeId = null) {
  const base = slugify(title);
  const taken = new Set(albums.filter((a) => a.id !== excludeId).map((a) => a.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

module.exports = { slugify, uniqueSlug };
