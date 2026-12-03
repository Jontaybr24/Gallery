// The upload progress list in the corner of the screen: one row per file.
// addRow(name) returns { status(text), progress(0..1), done(), fail(message) } for that row.
import { h } from '../lib/dom.js';
import { plural } from '../lib/format.js';

export function createUploadPanel() {
  const list = h('ul', { class: 'upload-list' });
  const title = h('span', { class: 'upload-title' });
  const panel = h('section', { class: 'upload-panel', hidden: true, 'aria-label': 'Uploads' },
    h('div', { class: 'upload-head' }, title, h('button', { class: 'btn btn-ghost', type: 'button', onclick: clearFinished }, 'Clear')),
    list);
  document.body.append(panel);

  function update() {
    const rows = [...list.children];
    const open = rows.filter((row) => !row.classList.contains('is-done') && !row.classList.contains('is-error')).length;
    const failed = rows.filter((row) => row.classList.contains('is-error')).length;
    title.textContent = open ? `Adding ${plural(open, 'photo')}…` : `${plural(rows.length - failed, 'photo')} added${failed ? `, ${failed} failed` : ''}`;
    panel.hidden = rows.length === 0;
  }

  function clearFinished() {
    for (const row of [...list.children]) {
      if (row.classList.contains('is-done') || row.classList.contains('is-error')) row.remove();
    }
    update();
  }

  function addRow(name) {
    const status = h('span', { class: 'upload-status' }, 'Waiting');
    const bar = h('span');
    const row = h('li', { class: 'upload-row' },
      h('span', { class: 'upload-name', title: name }, name),
      status,
      h('div', { class: 'upload-bar' }, bar));
    list.append(row);
    update();
    return {
      status: (text) => { status.textContent = text; },
      progress: (fraction) => {
        bar.style.transform = `scaleX(${fraction})`;
        status.textContent = fraction < 1 ? `Uploading ${Math.round(fraction * 100)}%` : 'Saving…';
      },
      done: () => {
        row.classList.add('is-done');
        bar.style.transform = 'scaleX(1)';
        status.textContent = 'Added';
        update();
      },
      fail: (message) => {
        row.classList.add('is-error');
        status.textContent = message;
        update();
      },
    };
  }

  return { addRow };
}
