// Pop-up dialogs on the native <dialog> element. Both return a promise.
//   confirmBox({ title, message, confirmLabel, danger })  -> true / false
//   formBox({ title, fields, submitLabel, onSubmit })     -> what onSubmit returned, or null if cancelled
// formBox keeps the dialog open and shows the message when onSubmit throws, so typed text is never lost.
import { h } from '../lib/dom.js';

function showDialog(build) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'modal' });
    const finish = (value) => {
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };
    dialog.addEventListener('cancel', (event) => { // Escape
      event.preventDefault();
      finish(null);
    });
    dialog.addEventListener('click', (event) => { // the dimmed area around the box
      if (event.target === dialog) finish(null);
    });
    dialog.append(build(finish));
    document.body.append(dialog);
    dialog.showModal();
    const first = dialog.querySelector('[autofocus]') || dialog.querySelector('input, textarea, select, button');
    if (first) first.focus();
  });
}

const cancelButton = (finish) => h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => finish(null) }, 'Cancel');

export function confirmBox({ title, message, confirmLabel = 'OK', danger = false }) {
  return showDialog((finish) =>
    h('div', { class: 'modal-body' },
      h('h2', { class: 'modal-title' }, title),
      message && h('p', { class: 'modal-text' }, message),
      h('div', { class: 'modal-actions' },
        cancelButton(finish),
        h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button', autofocus: true, onclick: () => finish(true) }, confirmLabel))),
  ).then(Boolean);
}

/** One labeled input. field: { name, label, type: 'text' | 'textarea' | 'select', value, required, maxLength, options } */
function fieldRow({ name, label, type = 'text', value = '', required = false, maxLength, options = [] }) {
  const id = `field-${name}`;
  const common = { id, name, required };
  let control;
  if (type === 'textarea') control = h('textarea', { ...common, rows: 4, maxlength: maxLength });
  else if (type === 'select') control = h('select', common, options.map((o) => h('option', { value: o.value }, o.label)));
  else control = h('input', { ...common, type: 'text', maxlength: maxLength, autocomplete: 'off' });
  if (value !== '') control.value = value; // '' on a select would leave it with nothing chosen
  return h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), control);
}

export function formBox({ title, fields, submitLabel = 'Save', onSubmit }) {
  return showDialog((finish) => {
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, submitLabel);
    const form = h('form', {
      class: 'modal-body',
      onsubmit: async (event) => {
        event.preventDefault();
        error.hidden = true;
        submit.disabled = true;
        try {
          const result = await onSubmit(Object.fromEntries(new FormData(form)));
          finish(result === undefined ? true : result);
        } catch (err) {
          error.textContent = err.message || 'Something went wrong';
          error.hidden = false;
          submit.disabled = false;
        }
      },
    },
    h('h2', { class: 'modal-title' }, title),
    fields.map(fieldRow),
    error,
    h('div', { class: 'modal-actions' }, cancelButton(finish), submit));
    return form;
  });
}
