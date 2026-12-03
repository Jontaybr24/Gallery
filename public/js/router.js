// Address handling with the History API. Routes:
//   /                   the album list
//   /album/<slug>       one album; add ?photo=<id> and the viewer opens over it
// Clicks on links to those addresses are handled here without reloading the page.

/** Work out which route an address is. Accepts anything with pathname and search (location, URL). */
export function parseLocation({ pathname, search } = location) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '/') return { name: 'albums' };
  const match = /^\/album\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
  if (!match) return { name: 'notfound' };
  const photo = new URLSearchParams(search).get('photo');
  return { name: 'album', slug: match[1], photo: /^[0-9a-f]{24}$/.test(photo || '') ? photo : null };
}

export const albumUrl = (slug, photoId) => `/album/${slug}${photoId ? `?photo=${photoId}` : ''}`;

/**
 * onRoute(route, options) is called for the first view, every link click and every Back/Forward.
 * go(url, { replace, state, ...options }) changes the address and passes options (e.g. reload) on.
 */
export function createRouter(onRoute) {
  function go(url, { replace = false, state = null, ...options } = {}) {
    if (replace) history.replaceState(state, '', url);
    else history.pushState(state, '', url);
    return onRoute(parseLocation(), options);
  }

  window.addEventListener('popstate', () => onRoute(parseLocation(), { pop: true }));

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || parseLocation(url).name === 'notfound') return;
    event.preventDefault();
    go(url.pathname + url.search, { state: url.searchParams.has('photo') ? { viewer: true } : null });
  });

  return { go, start: () => onRoute(parseLocation(), {}) };
}

// Remember how far each page was scrolled, so Back returns to the same place.
const scrolls = new Map();

export function trackScroll() {
  history.scrollRestoration = 'manual';
  window.addEventListener('scroll', () => scrolls.set(location.pathname, window.scrollY), { passive: true });
}

export function restoreScroll(remembered) {
  window.scrollTo(0, remembered ? scrolls.get(location.pathname) || 0 : 0);
}
