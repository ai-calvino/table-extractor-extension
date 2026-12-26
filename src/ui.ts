import { ICONS } from './formats.ts';

const paths = {
  mark: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 10h18M3 15h18M10 10v10"/><path fill="currentColor" opacity=".45" d="M4 5h16v4H4z"/>',
  rescan: '<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',
  settings: '<path d="M4 7h5m4 0h7M4 17h10m4 0h2"/><circle cx="11" cy="7" r="2.6"/><circle cx="16" cy="17" r="2.6"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  edit: '<path d="m15 5 4 4M4 20l4.7-1 11.4-11.4a2 2 0 0 0 0-2.8l-.9-.9a2 2 0 0 0-2.8 0L5 15.3 4 20Z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="9.5" r="1.5"/><path d="m4 18 4-4 3.5 3 4.5-6 5 5"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  drag: '<path stroke-width="3" d="M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1"/>',
  prev: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>'
};

export type Icon = keyof typeof ICONS | keyof typeof paths;

function isIcon(name: string | undefined): name is Icon {
  return !!name && (Object.hasOwn(ICONS, name) || Object.hasOwn(paths, name));
}

export function tableIcon(name: Icon) {
  if (name === 'copy' || name === 'download') return ICONS[name];
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
}

for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  if (isIcon(el.dataset.icon)) el.insertAdjacentHTML('afterbegin', tableIcon(el.dataset.icon));
}
