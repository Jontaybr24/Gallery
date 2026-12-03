// Line icons. Each is SVG path data on a 24x24 grid, drawn with a stroke. Add one here to use it as icon('name').
import { h } from './dom.js';

const PATHS = {
  close: 'M6 6l12 12M18 6L6 18',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
};

const NS = 'http://www.w3.org/2000/svg';

/** An <svg> for the given path data. Also used by the editing icons. */
export function svgIcon(pathData, size = 20) {
  const svg = document.createElementNS(NS, 'svg');
  const attributes = {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  };
  for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

export const icon = (name, size) => svgIcon(PATHS[name], size);

/** A round icon-only button. `label` is what screen readers and the hover tooltip say. */
export function iconButton(svg, label, onclick, extraClass = '') {
  return h('button', { class: `icon-btn ${extraClass}`.trim(), type: 'button', 'aria-label': label, title: label, onclick }, svg);
}
