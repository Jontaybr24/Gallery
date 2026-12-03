// The two buttons in the page header while signed in: show or hide the editing controls, and sign out.
import { api } from '../lib/api.js';
import { h } from '../lib/dom.js';

const KEY = 'gallery-editing';

function wasEditing() {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

function remember(editing) {
  try {
    localStorage.setItem(KEY, editing ? 'on' : 'off');
  } catch {
    // private mode: the choice just lasts until the page is closed
  }
}

export function setupBar() {
  const editing = wasEditing();
  document.body.classList.toggle('editing', editing);

  const toggle = h('button', {
    class: 'btn btn-ghost', type: 'button', 'aria-pressed': String(editing), title: 'Show or hide the editing controls',
    onclick: () => {
      const now = !document.body.classList.contains('editing');
      document.body.classList.toggle('editing', now);
      toggle.setAttribute('aria-pressed', String(now));
      remember(now);
    },
  }, 'Editing');

  const signOut = h('button', {
    class: 'btn btn-ghost', type: 'button',
    onclick: async () => {
      try {
        await api.post('/api/logout');
      } finally {
        location.reload();
      }
    },
  }, 'Sign out');

  document.getElementById('header-tools').replaceChildren(toggle, signOut);
}
