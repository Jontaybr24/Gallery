// Tiny element builder: h('a', { class: 'x', href: '/y' }, 'text', otherElement).
// Strings always become text nodes, never HTML, so photo captions and album titles are shown safely.
// Props: class, dataset (object), style (object), onclick-style listeners (lowercase), value/checked/
// disabled/hidden/selected (set as properties); anything else becomes an attribute.
const PROPERTIES = new Set(['value', 'checked', 'disabled', 'hidden', 'selected']);

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style') for (const [name, v] of Object.entries(value)) el.style.setProperty(name, v);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (PROPERTIES.has(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : String(child)); // append(string) makes a text node
  }
  return el;
}
