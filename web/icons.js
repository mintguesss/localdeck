// Line icons, drawn on a 24 grid and coloured by the text around them.
import { raw } from './app.js';

const P = {
  broom: 'M20 4l-7.5 7.5M10 9l5 5M9.5 9.5L4 14.5 9.5 20l5-5.5M7 17.5l2-2', power: 'M12 3.5v8M7.3 6.8a7.5 7.5 0 1 0 9.4 0',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', screen: 'M3 5h18v11H3zM9 20h6M12 16v4',
  chat: 'M4 5h16v11H9l-5 4z', mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3', speaker: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  image: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 9.5a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0M21 16l-5-5-9 9', eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  detect: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0', cut: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8.4 8L20 19M8.4 16L20 5',
  match: 'M9 15l6-6M10.5 6.5l1.8-1.8a4.2 4.2 0 0 1 6 6l-1.8 1.8M13.5 17.5l-1.8 1.8a4.2 4.2 0 0 1-6-6l1.8-1.8', search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M21 21l-5-5', text: 'M5 7V4h14v3M12 4v16M9 20h6',
  part: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', video: 'M5 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM15 10l6-3v10l-6-3', pose: 'M14 4.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0M12 7v7M7 10h10M12 14l-4 7M12 14l4 7',
  folder: 'M3 6h6l2 2h10v11H3z', grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z', terminal: 'M3 5h18v14H3zM7 9.5l3 2.5-3 2.5M13 15h4', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18',
  branch: 'M8.2 5a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0M8.2 19a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0M20.2 8a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0M6 7.2v9.6M18 10.2c0 4.3-6 3.3-11 6.8', up: 'M12 20V5M6 11l6-6 6 6', down: 'M12 4v15M6 13l6 6 6-6', back: 'M20 12H5M11 6l-6 6 6 6',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', check: 'M4.5 12.5l5 5L20 7', alert: 'M12 4l9.5 16h-19zM12 10v4.5M12 17.3v.2', clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3.5 2', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', disk: 'M3 6h18v12H3zM3 14h18M7 16h.1',
  link: 'M9.5 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M19.5 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M14.5 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M9.5 7h5M8.2 9.2l2.6 6.6M15.8 9.2l-2.6 6.6', gear: 'M4 7h9M18 7h2M4 17h2M11 17h9M18 7a2.4 2.4 0 1 1-4.8 0A2.4 2.4 0 0 1 18 7M11 17a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0', key: 'M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0M11 12l9-9M16 7l3 3', pulse: 'M3 12h4l3-8 4 16 3-8h4', chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  edit: 'M4 20l1-4L16.5 4.5l3 3L8 19zM14 7l3 3', laptop: 'M5 5h14v10H5zM2 19h20l-2-4H4z', tablet: 'M4 5h16v14H4zM11 16h2', tower: 'M7 3h10v18H7zM10 7h4M10 10h4M12 16.5v.2',
  spark: 'M12 4c.9 4.6 2.4 6.1 7 7-4.6.9-6.1 2.4-7 7-.9-4.6-2.4-6.1-7-7 4.6-.9 6.1-2.4 7-7zM19 3v4M17 5h4', plus: 'M12 5v14M5 12h14', play: 'M7 5l12 7-12 7z', stop: 'M7 7h10v10H7z', phone: 'M8 3h8v18H8zM11 18h2', palette: 'M12 3c4 5 6.5 8.2 6.5 11.3a6.5 6.5 0 0 1-13 0C5.5 11.2 8 8 12 3zM9 14.5a3 3 0 0 0 3 3', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', server: 'M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.1M8 16.5h.1', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.1M4.5 12h.1M4.5 18h.1', file: 'M6 3h8l5 5v13H6zM14 3v5h5', refresh: 'M20 11a8 8 0 0 0-14.5-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.5 4l2.5-2.5M21 20v-5.5h-5.5',
};
export const icon = (name, cls = '') => raw(`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[name] || P.part}"/></svg>`);
export const ROLE_ICON = { background: 'cut', punctuation: 'text', speech: 'mic', voice: 'speaker', caption: 'eye', detect: 'detect', segment: 'cut', pose: 'pose', match: 'match', embed: 'search', image: 'image', part: 'part', video: 'video', chat: 'chat' };
