// Icons for the editing controls (same format as lib/icons.js: 24x24 stroke paths).
import { svgIcon } from '../lib/icons.js';

const PATHS = {
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  star: 'M12 3L14.35 9.26L21.04 9.56L15.8 13.74L17.58 20.19L12 16.5L6.42 20.19L8.2 13.74L2.97 9.56L9.65 9.26Z',
  move: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4',
  earlier: 'M15 5l-7 7 7 7',
  later: 'M9 5l7 7-7 7',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  show: 'M12 4c-7 0-12 8-12 8s5 8 12 8 12-8 12-8-5-8-12-8zm0 14a6 6 0 1 1 0-12 6 6 0 0 1 0 12zm0-10a4 4 0 1 0 .001 8.001A4 4 0 0 0 12 8z',
  hide: 'M15 18l-.722-3.25M2 8a10.645 10.645 0 0 0 20 0M20 15l-1.726-2.05M4 15l1.726-2.05M9 18l.722-3.25',

};

export const adminIcon = (name, size) => svgIcon(PATHS[name], size);
