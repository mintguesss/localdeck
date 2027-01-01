// Which model on this computer can answer. Every computer has other ones, so
// none is taken for granted: the one that was asked for if it is there,
// otherwise the best that is.
const GB = 1024 ** 3; const TINY = 1.5 * GB;

// A failure the page can put into plain words: code picks the sentence, the rest is the detail.
export class Trouble extends Error { constructor(code, detail = '', more = {}) { super(detail || code); this.code = code; Object.assign(this, more); } }

const same = (a, b) => a === b || a === `${b}:latest` || `${a}:latest` === b;
export const talks = (m) => (m.can ? m.can.includes('completion') : !/bert|embed|bge|minilm/i.test(`${m.family} ${m.name}`));
export const estimateMB = (bytes) => Math.round(bytes / 1048576 * 1.15 + 600);

export async function localModels(base, { fetchImpl = fetch, ms = 3000 } = {}) {
  let r; try { r = await fetchImpl(`${base}/api/tags`, { signal: AbortSignal.timeout(ms) }); } catch { throw new Trouble('no_ollama', base); }
  if (!r.ok) throw new Trouble('no_ollama', `${base} ${r.status}`); const d = await r.json().catch(() => ({}));
  return (d.models || []).map((m) => ({ name: m.name, bytes: m.size || 0, family: m.details?.family || '', can: Array.isArray(m.capabilities) ? m.capabilities : null }));
}

// A model that can look things up answers best, as long as it is not tiny and
// leaves room on the card for other programs. Without one: the largest that fits.
// now(m): whether there is room for it at this moment. When there is for none, the
// smallest: it is the closest to having some. A tiny one, or one that
// cannot look things up, makes them up: it only answers where the card could not
// hold a better one of those that are here.
export function pickModel(list, { want = '', totalMB = 0, now = null } = {}) {
  let l = list.filter(talks); const asked = want && l.find((m) => same(m.name, want)); if (asked) return asked;
  const room = (totalMB || 8192) * 1048576; const able = l.filter((m) => m.bytes >= TINY && m.bytes * 1.2 <= room); const sees = able.filter((m) => m.can?.includes('tools')); if (able.length) l = sees.length ? sees : able;
  if (now && l.length) { const can = l.filter(now); if (!can.length) return l.sort((a, b) => a.bytes - b.bytes)[0]; l = can; }
  const big = (a, b) => b.bytes - a.bytes; const fits = l.filter((m) => m.bytes * 1.2 <= room); const tools = fits.filter((m) => m.can?.includes('tools') && m.bytes >= TINY);
  return tools.filter((m) => m.bytes <= room / 2).sort(big)[0] || tools.sort(big).at(-1) || fits.sort(big)[0] || l.sort(big).at(-1) || null;
}

// Whatever went wrong, as one of a few words the page knows.
export function troubleOf(e) {
  if (e?.code && e instanceof Trouble) return e.code; const s = String(e?.message || e || '');
  if (e?.name === 'TimeoutError' || /timeout|timed out/i.test(s)) return 'slow';
  if (/not signed in|\/login|log ?in\b|authenticat|unauthori[sz]ed|invalid api key|oauth|\b401\b/i.test(s)) return 'login';
  if (/rate.?limit|usage limit|hit your limit|quota|too many requests|\b429\b/i.test(s)) return 'limit';
  if (/credit|billing|payment/i.test(s)) return 'credit';
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network|socket/i.test(s)) return 'silent';
  return 'failed';
}
