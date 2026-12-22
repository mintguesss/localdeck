// Pure helpers for wording: no page needed, so the tests can call them.

// claude-haiku-5-5 -> Haiku 5.5
export const shortModel = (m) => { const c = m.match(/^claude-(fable|mythos|opus|sonnet|haiku)-(\d)(?:-(\d{1,2}))?(?:-\d{6,})?$/); return c ? `${c[1][0].toUpperCase()}${c[1].slice(1)} ${c[2]}${c[3] ? `.${c[3]}` : ''}` : m.replace(/^gemini-/, '').replace(/:latest$/, ''); };

// The audit log as sentences: repeats are folded together, waiting and getting VRAM is one event.
export function story(list) {
  const out = []; const sorted = [...list].sort((a, b) => (a.at < b.at ? -1 : 1));
  for (const a of sorted) {
    const p = out.at(-1); const near = p && Date.parse(a.at) - Date.parse(p.end) < 90000;
    if (a.action === 'lease') {
      const open = [...out].reverse().find((x) => x.type === 'lease' && x.who === a.client && !x.got && Date.parse(a.at) - Date.parse(x.end) < 90000);
      if (open) { open.end = a.at; if (a.decision === 'grant') { open.got = true; open.mb = a.mb; } } else out.push({ type: 'lease', who: a.client, mb: a.mb, got: a.decision === 'grant', at: a.at, end: a.at, n: 1 });
    } else { const key = [a.action, a.service, a.what, a.message, a.ok, (a.keys || []).join()].join('|'); if (near && p.key === key) { p.n++; p.end = a.at; } else out.push({ type: a.action, key, a, at: a.at, end: a.at, n: 1, ok: a.ok }); }
  }
  // the same program borrowing again and again within the hour reads as one line
  const merged = []; for (const x of out) { const p = merged.findLast?.((y) => y.type === 'lease' && x.type === 'lease' && y.who === x.who && y.got === x.got && Date.parse(x.at) - Date.parse(y.end) < 3600000); if (p) { p.n++; p.end = x.end; p.mb = Math.max(p.mb, x.mb); } else merged.push({ ...x }); }
  return merged.sort((a, b) => (a.end < b.end ? 1 : -1));
}
