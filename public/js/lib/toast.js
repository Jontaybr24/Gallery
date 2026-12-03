// Short messages at the bottom of the screen: toast('Saved'), toast('Could not save', 'error').
import { h } from './dom.js';

export function toast(message, kind = 'info') {
  const holder = document.getElementById('toasts');
  if (!holder) return;
  const el = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  holder.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3000);
}
