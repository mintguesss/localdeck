// Where this page's own API is. A linked computer can show this LocalDeck under
// /at/<name>/ at its address; then everything here goes through that computer.
const m = globalThis.location?.pathname.match(/^\/at\/([^/]+)\//);
export const ROOT = m ? `/at/${m[1]}` : '';
export const AT = m ? decodeURIComponent(m[1]) : ''; // the name it has over there, or '' at its own address

// In the rig style the end of an address can name one part of the model on a page
// (#services/web, #ai/talk/…): the page stays, and the camera goes up to it.
export function partAt(hash = globalThis.location?.hash || '') {
  const [v = '', a = '', b = ''] = hash.replace(/^#/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (['', 'overview', 'services', 'gpu'].includes(v)) return { page: v || 'overview', part: a };
  if (v === 'ai' && (!a || a === 'talk')) return { page: 'ai', part: b }; if (v === 'computer' && (!a || a === 'home' || a === 'space')) return { page: a === 'space' ? 'computer/space' : 'computer', part: b };
  return { page: [v, a, b].filter(Boolean).join('/'), part: '' };
}
