// Pages that open at once. The last answer to each question a page asks is kept, so the page
// is drawn from it and then asks again; and once the first page is calm, the answers of
// the other pages are fetched one after the other, before anyone goes there.
const kept = new Map(); // question -> { text, data }
const HOUR = 3600000;
const body = ({ at, renewing, ...rest }) => JSON.stringify(rest); // these two change without anything new to show

export const recall = (q) => { const k = kept.get(q); return k && Date.now() - k.t < HOUR ? k.data : null; };
// true when there is something new to show
export function remember(q, data) { const text = Array.isArray(data) ? JSON.stringify(data) : body(data || {}); const was = kept.get(q); kept.set(q, { t: Date.now(), text, data }); return was?.text !== text || Boolean(was?.data?.renewing) !== Boolean(data?.renewing); }

// jobs: functions that fetch one thing each. One at a time, so the page in front always comes first.
export async function ahead(jobs, { calm = () => new Promise((ok) => (globalThis.requestIdleCallback ? requestIdleCallback(ok, { timeout: 2000 }) : setTimeout(ok, 200))), stop = () => globalThis.document?.hidden || globalThis.navigator?.connection?.saveData } = {}) {
  let n = 0; for (const j of jobs) { await calm(); if (stop()) break; try { await j(); n++; } catch { /* the page asks for itself when it opens */ } } return n;
}
