// The same project on several computers: which copy is behind, which has work
// that is nowhere else. Only facts git gives; no page code, so it can be tested.

// rows: what /api/all answers. -> [{ key, name, state, on: [{ c, here, id, ok, head, ahead, behind, dirty, at }] }]
// state: both (unsaved work on two), twin (the same work on both), dirty, push, pull, differ, same
export function sameProjects(rows) {
  const by = new Map();
  for (const r of rows) for (const p of r.projects || []) { if (!p.key) continue; if (!by.has(p.key)) by.set(p.key, []); by.get(p.key).push({ c: r.name, here: Boolean(r.here), ok: r.ok, id: p.id, name: p.name, head: p.head, branch: p.branch, ahead: p.ahead, behind: p.behind, dirty: p.dirty, work: p.work || null, at: p.lastCommitAt }); }
  const out = [];
  for (const [key, on] of by) {
    if (new Set(on.map((x) => x.c)).size < 2) continue; const dirty = on.filter((x) => x.dirty); const heads = new Set(on.map((x) => x.head).filter(Boolean));
    const state = dirty.length > 1 && dirty.every((x) => x.work && x.work === dirty[0].work) ? 'twin' : dirty.length > 1 ? 'both' : dirty.length ? 'dirty' : on.some((x) => x.ahead) ? 'push' : on.some((x) => x.behind) ? 'pull' : heads.size > 1 && new Set(on.map((x) => x.branch)).size === 1 ? 'differ' : 'same';
    out.push({ key, name: on[0].name, state, on });
  }
  const rank = ['both', 'dirty', 'twin', 'push', 'pull', 'differ', 'same']; return out.sort((a, b) => rank.indexOf(a.state) - rank.indexOf(b.state) || a.name.localeCompare(b.name));
}

// what a computer looks like, for its picture
export const kindOf = (r) => (r.battery || /laptop|mobile/i.test(r.gpu?.name || '') ? 'laptop' : r.mem && !r.gpu && (r.disks || []).length > 1 ? 'nas' : 'tower');

// One list of what needs a hand, across all of them, the pressing first.
// The phones and tablets LocalDeck is open on, wherever they signed in: each one
// once, the ones that are open first. A computer that is off knows nothing new.
export function guestsOf(rows, max = 3) {
  const m = new Map(); for (const r of rows) for (const g of r.guests || []) { const x = { ...g, now: Boolean(g.now && r.ok), on: r.name }; const k = g.name || g.id; const was = m.get(k); if (!was || x.now > was.now || (x.now === was.now && x.at > was.at)) m.set(k, x); }
  return [...m.values()].sort((a, b) => b.now - a.now || b.at - a.at).slice(0, max);
}
export function needsOf(rows) {
  const out = [];
  for (const r of rows) {
    if (!r.data && r.alerts === undefined) continue; const at = { c: r.name, here: Boolean(r.here) }; const stale = !r.ok; if (stale) continue; // what an absent computer said last is not news
    for (const s of r.ai || []) if (s.state === 'waiting') out.push({ ...at, rank: 0, kind: 'ai', s });
    for (const a of r.alerts || []) out.push({ ...at, rank: a.level === 'error' ? 1 : 3, kind: 'alert', a });
    const said = new Set((r.alerts || []).map((a) => a.key)); for (const s of r.services?.down || []) if (![...said].some((k) => String(k).includes(s.id))) out.push({ ...at, rank: 2, kind: 'down', s });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

// What to look for: every word somewhere in the name, the group or the computer; a name that starts with it comes first.
export function search(list, q, max = 30) {
  const words = q.toLowerCase().normalize('NFKC').split(/\s+/).filter(Boolean); if (!words.length) return [];
  const score = (x) => { const n = x.n.toLowerCase(); const all = `${n} ${(x.s || '').toLowerCase()} ${(x.c || '').toLowerCase()} ${(x.w || '').toLowerCase()}`; if (!words.every((w) => all.includes(w))) return -1; return (n === q ? 8 : 0) + (n.startsWith(words[0]) ? 4 : 0) + (words.every((w) => n.includes(w)) ? 2 : 0) + ({ page: 1.5, project: 1, service: 0.8, talk: 0.5 }[x.k] || 0); };
  return list.map((x) => [score(x), x]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0] || a[1].n.length - b[1].n.length).slice(0, max).map(([, x]) => x);
}

// does this read like a question rather than a name to look for?
export const asksSomething = (q) => /[?？]\s*$/.test(q) || /(為什麼|怎麼|如何|哪個|哪些|哪一|是誰|誰在|什麼|多少|幫我|可以嗎|有沒有|是不是|嗎$|呢$)/.test(q) || /^\s*(why|how|what|which|who|when|where|can|could|should|is|are|does|do|will)\s+\S/i.test(q);

// Is version x older than version y? "0.9.2" is older than "0.10.0".
export const older = (x, y) => { const n = (v) => String(v || '').split('.').map(Number); const [p, q] = [n(x), n(y)]; for (let i = 0; i < 3; i++) if ((p[i] || 0) !== (q[i] || 0)) return (p[i] || 0) < (q[i] || 0); return false; };
