// A plain full-page message, for "not found" and load errors.
import { h } from '../lib/dom.js';

export function showMessage(root, title, text, ...actions) {
  root.replaceChildren(
    h('div', { class: 'message' },
      h('h1', { class: 'message-title' }, title),
      text && h('p', { class: 'message-text' }, text),
      ...actions),
  );
}

export const homeLink = () => h('a', { class: 'btn', href: '/' }, 'Back to the albums');
