// Where this page's own API is. A linked computer can show this LocalDeck under
// /at/<name>/ at its address; then everything here goes through that computer.
const m = globalThis.location?.pathname.match(/^\/at\/([^/]+)\//);
export const ROOT = m ? `/at/${m[1]}` : '';
export const AT = m ? decodeURIComponent(m[1]) : ''; // the name it has over there, or '' at its own address
