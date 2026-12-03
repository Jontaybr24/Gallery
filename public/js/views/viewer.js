// The full-screen photo viewer: arrow keys, swipe and Escape. It shows one photo of an album at a time and
// tells app.js about changes (onChange(photoId), onClose()) so the address bar stays in step.
import { h } from '../lib/dom.js';
import { emit } from '../lib/hooks.js';
import { icon, iconButton } from '../lib/icons.js';
import { exifLine, formatDate } from '../lib/format.js';

const TYPING = 'input, textarea, select, [contenteditable]';
const SWIPE_DISTANCE = 50; // pixels

const setText = (el, text) => {
  el.textContent = text;
  el.hidden = !text;
};

export function createViewer({ onChange, onClose }) {
  let overlay = null;
  let parts = null;
  let album = null;
  let index = -1;
  let opener = null; // focused before opening, focused again after closing
  let swipe = null;

  const background = () => [document.querySelector('.site-header'), document.getElementById('app')].filter(Boolean);

  function step(delta) {
    const target = album.photos[index + delta];
    if (target) onChange(target.id);
  }

  function onKey(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (document.querySelector('dialog[open]') || (event.target.closest && event.target.closest(TYPING))) return;
    if (event.key === 'Escape') onClose();
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
    else return;
    event.preventDefault();
  }

  function build() {
    parts = {
      count: h('span', { class: 'viewer-count' }),
      img: h('img', { class: 'viewer-img', alt: '', draggable: 'false' }),
      caption: h('p', { class: 'viewer-caption' }),
      date: h('p', { class: 'viewer-date' }),
      exif: h('p', { class: 'viewer-exif' }),
      extra: h('div', { class: 'viewer-extra' }),
      prev: iconButton(icon('prev', 24), 'Previous photo', () => step(-1), 'viewer-nav viewer-prev'),
      next: iconButton(icon('next', 24), 'Next photo', () => step(1), 'viewer-nav viewer-next'),
    };
    const stage = h('div', { class: 'viewer-stage' }, parts.prev, parts.img, parts.next);
    stage.addEventListener('click', (event) => {
      if (event.target === stage) onClose(); // the dark area around the photo
    });
    stage.addEventListener('pointerdown', (event) => {
      swipe = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY };
    });
    stage.addEventListener('pointerup', (event) => {
      if (!swipe) return;
      const dx = event.clientX - swipe.x;
      const dy = event.clientY - swipe.y;
      swipe = null;
      if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    });
    stage.addEventListener('pointercancel', () => {
      swipe = null;
    });
    return h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo viewer', tabindex: '-1' },
      h('div', { class: 'viewer-top' }, parts.count, iconButton(icon('close', 20), 'Close', () => onClose())),
      stage,
      h('div', { class: 'viewer-info' }, parts.caption, parts.date, parts.exif, parts.extra));
  }

  function render() {
    const photo = album.photos[index];
    parts.count.textContent = `${index + 1} / ${album.photos.length}`;
    parts.img.alt = photo.caption || '';
    parts.img.classList.add('is-loading');
    parts.img.src = photo.thumb; // already cached, so something shows at once; the big one replaces it
    const full = new Image();
    full.onload = () => {
      if (album.photos[index] === photo) {
        parts.img.src = photo.display;
        parts.img.classList.remove('is-loading');
      }
    };
    full.src = photo.display;
    setText(parts.caption, photo.caption);
    setText(parts.date, formatDate(photo.takenAt));
    setText(parts.exif, exifLine(photo.exif));
    parts.prev.hidden = index === 0;
    parts.next.hidden = index === album.photos.length - 1;
    for (const near of [album.photos[index - 1], album.photos[index + 1]]) if (near) new Image().src = near.display;
    parts.extra.replaceChildren();
    emit('viewer:shown', { extra: parts.extra, photo, album, index });
  }

  function open() {
    opener = document.activeElement;
    overlay = build();
    document.body.append(overlay);
    document.documentElement.classList.add('viewer-open');
    for (const el of background()) el.inert = true; // keeps Tab inside the viewer
    document.addEventListener('keydown', onKey);
    overlay.focus();
  }

  /** Show `photoId` of `nextAlbum`, opening the viewer if it is closed. */
  function show(nextAlbum, photoId) {
    const next = nextAlbum.photos.findIndex((photo) => photo.id === photoId);
    if (next < 0) return false;
    album = nextAlbum;
    index = next;
    if (!overlay) open();
    render();
    return true;
  }

  function hide() {
    if (!overlay) return;
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    overlay = null;
    parts = null;
    document.documentElement.classList.remove('viewer-open');
    for (const el of background()) el.inert = false;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }

  return { show, hide, isOpen: () => overlay !== null };
}
