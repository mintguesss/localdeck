// What the assistant can do about the computer itself: cleaning, closing programs,
// what starts with the computer, updates, moving things to the bin, backups, power.
// It looks, and it proposes. A proposal is only the name of one of the plans of the
// Computer page (src/computer/index.js) with its parameters, checked here against
// what is really there. Pressing its button opens the same "shall I?" as on that
// page, which lists exactly what would happen; nothing runs from here.
import path from 'node:path';

export const PARTS = ['space', 'programs', 'startup', 'slow', 'updates', 'backups', 'network'];
export const CHORES = ['clean', 'empty-bin', 'close', 'startup-off', 'startup-on', 'update', 'trash', 'backup', 'sleep', 'restart', 'shutdown'];
const DAY = 86400000; const MB = 1048576;
// sizes in the words of the page (1 GB = 1024 MB), so an answer and its buttons say the same
const size = (b) => (b == null ? null : b >= 1024 * MB ? `${(b / 1024 / MB).toFixed(1)} GB` : `${Math.round(b / MB)} MB`);

// What is behind the names of the things that can be cleaned
const CLEANS = {
  temp: 'temporary files nothing touched for 3 days', pip: 'Python package cache', npm: 'npm package cache', uv: 'uv package cache', yarn: 'Yarn cache', gradle: 'Gradle cache', go: 'Go build cache',
  chrome: 'Chrome cache (not passwords or bookmarks)', edge: 'Edge cache (not passwords or bookmarks)', shaders: 'graphics shader cache', dumps: 'crash dumps',
};
const cleans = (d) => (d?.targets || []).map((t) => ({ id: t.id, what: CLEANS[t.id] || t.id, size: size(t.bytes), ...(t.busy ? { notNow: `${t.busy} is running` } : {}) }));
const total = (d) => size((d?.targets || []).filter((t) => !t.busy).reduce((a, t) => a + t.bytes, 0)) || '0 MB';
const full = (d) => (d?.bins || []).filter((b) => b.bytes > 0); const bins = (d) => full(d).map((b) => ({ drive: b.drive, size: size(b.bytes), items: b.items }));
const programs = (c, n) => c.appList().items.slice(0, n).map((a) => ({ id: a.key, name: a.name, memory: size(a.mb * MB), canClose: a.end.ok, ...(a.end.ok ? {} : { why: a.end.code }) }));
const starts = (d) => (d?.items || []).filter((e) => !e.system).map((e) => ({ id: e.id, name: e.title, on: Boolean(e.enabled), memoryNow: e.nowMB ? size(e.nowMB * MB) : null, ...(e.admin ? { needsAdmin: true } : {}), ...(e.gone ? { programIsGone: true } : {}), ...(e.service ? { service: e.service } : {}) }));
const news = (c) => (c.updates?.items || []).map((u) => ({ id: u.id, name: u.name, from: u.from, to: u.to }));
// the largest things that may go, from the last look at the drives
function large(c, n) { const out = []; for (const root of c.drives()) { const d = c.disk(root); for (const x of d.scan ? d.biggest : []) if (x.can && !['clean', 'app', 'uninstall', 'system'].includes(x.about?.how)) out.push({ path: x.path, bytes: x.bytes, size: size(x.bytes), ...(x.newest ? { lastChanged: new Date(x.newest).toISOString().slice(0, 10) } : {}) }); } return out.sort((a, b) => b.bytes - a.bytes).slice(0, n).map(({ bytes, ...x }) => x); }

const OFF = { error: 'the computer pages are switched off in the settings' };
export async function lookAt(hub, part) {
  const c = hub.computer; if (!c?.on) return OFF;
  switch (part) {
    case 'space': { const d = await c.cleanupNow(DAY); return { drives: hub.state.disks || [], canClean: cleans(d), canCleanTotal: total(d), recycleBin: bins(d), largest: large(c, 20), grewLately: c.drives().flatMap((r) => (c.getScan(r)?.grew || []).slice(0, 6).map((g) => ({ path: g.path, grew: size(g.grew) }))) }; }
    case 'programs': return { memory: c.appList().mem, programs: programs(c, 25), cpu: c.brief().cpuBy };
    case 'startup': return { items: starts(await c.startupNow(DAY / 24)) };
    case 'slow': { const s = await c.checkSlow(); return { causes: s.causes, health: c.overview().health?.findings || [], runningForDays: c.overview().uptimeDays }; }
    case 'updates': return { lookedAt: c.updates?.at || null, canInstall: Boolean(c.updates?.canInstall), items: news(c) };
    case 'backups': { const b = c.backupInfo(); return { copies: b.copies.map((x) => ({ id: x.id, name: x.name, from: x.from, to: x.to, lastAt: x.lastResult?.okAt || null, late: Boolean(x.overdue) })), onlyOnThisComputer: b.atRisk.slice(0, 20) }; }
    case 'network': return { ports: c.network().ports.slice(0, 40) };
    default: return { error: `part must be one of ${PARTS.join(', ')}` };
  }
}

// The same in short, for one that cannot look things up itself. Only from what is
// known already: a question should not wait for a look at the whole drive.
export async function inShort(hub) {
  const c = hub.computer; if (!c?.on) return null; const known = (n) => c.lists?.[n]?.v; const quick = async (n, get) => { try { return known(n) || hub.config?.demo ? await get() : null; } catch { return null; } };
  const [d, s] = await Promise.all([quick('cleanup', () => c.cleanupNow(DAY)), quick('startup', () => c.startupNow(DAY))]);
  return { canClean: cleans(d), canCleanTotal: total(d), recycleBin: bins(d), programs: programs(c, 12), startup: starts(s).filter((e) => e.on).slice(0, 18), updates: news(c).slice(0, 10), largest: large(c, 8), backups: c.backupInfo().copies.map((x) => ({ id: x.id, name: x.name })), slow: c.slow?.causes?.map((x) => x.code) || null };
}

const list = (v) => [...new Set((Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map((x) => String(x).trim()).filter(Boolean))].slice(0, 20);
const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
const none = (what, known) => ({ error: `no such ${what}; known: ${known.slice(0, 40).join(', ') || 'none'}` });

// One wish of the assistant as proposals with a button each, or { error } it can learn from.
// What was asked for but cannot be done is named too, so that the answer does not promise it.
export async function chore(hub, input = {}) {
  const r = await plan(hub, input); if (r.error) return r; const got = new Set(r.proposals.flatMap((p) => [p.name, p.params.key, p.params.id, p.params.drive, ...(p.params.ids || []), ...(p.params.paths || []), ...(p.items || []).map((x) => x.name)]).filter(Boolean).map((x) => String(x).toLowerCase()));
  const out = list(input.targets).filter((w) => !got.has(w.toLowerCase()) && !got.has(w.toLowerCase().replace(/:\\?$/, ''))); return out.length ? { ...r, leftOut: out } : r;
}
async function plan(hub, input) {
  const c = hub.computer; if (!c?.on) return OFF; const what = String(input.do || ''); const want = list(input.targets); const why = String(input.why || '').slice(0, 300);
  if (!CHORES.includes(what)) return { error: `do must be one of ${CHORES.join(', ')}` };
  const one = (kind, params, x = {}) => ({ chore: what, kind, params, ...x, why }); const pick = (items, names) => { const got = []; const lost = []; for (const w of want) { const x = items.find((i) => names(i).some((n) => same(n, w))); if (!x) lost.push(w); else if (!got.includes(x)) got.push(x); } return { got, lost }; };
  if (['sleep', 'restart', 'shutdown'].includes(what)) { const min = Math.min(720, Math.max(1, Math.round(Number(input.minutes) || 1))); return { proposals: [one('power', { action: what, delaySec: min * 60 }, { minutes: min })] }; }
  if (!want.length) return { error: 'targets is empty: name what, by the ids from get_computer' };

  if (what === 'clean') {
    const all = (await c.cleanupNow(DAY)).targets; const { got } = pick(all, (t) => [t.id]); const now = got.filter((t) => !t.busy).sort((a, b) => b.bytes - a.bytes);
    if (!now.length) return got.length ? { error: `not while ${got[0].busy} is running` } : none('thing to clean', all.map((t) => t.id));
    return { proposals: [one('clean', { ids: now.map((t) => t.id) }, { items: now.map((t) => ({ id: t.id, bytes: t.bytes })), bytes: now.reduce((a, t) => a + t.bytes, 0) })] };
  }
  if (what === 'empty-bin') { const all = full(await c.cleanupNow(DAY)); const { got } = pick(all, (b) => [b.drive, `${b.drive}:`, `${b.drive}:\\`]); return got.length ? { proposals: got.map((b) => one('bin', { drive: b.drive }, { name: b.drive, bytes: b.bytes })) } : none('drive with something in its bin', all.map((b) => b.drive)); }
  if (what === 'close') {
    const all = c.appList().items; const { got } = pick(all, (a) => [a.key, a.name]); const may = got.filter((a) => a.end.ok);
    if (!may.length) return got.length ? { error: got[0].service ? `${got[0].name} is a service: use propose_action` : `${got[0].name} cannot be closed from here (${got[0].end.code})` } : none('program', all.filter((a) => a.end.ok).map((a) => a.key));
    return { proposals: may.map((a) => one('end', { key: a.key }, { name: a.name, mb: a.mb })) };
  }
  if (what === 'startup-off' || what === 'startup-on') {
    const on = what === 'startup-on'; const all = (await c.startupNow(DAY / 24)).items; const { got } = pick(all, (e) => [e.id, e.title, e.name]); const may = got.filter((e) => !e.admin && !e.system && Boolean(e.enabled) !== on && !(e.self && !on));
    if (!may.length) return got.length ? { error: got[0].admin ? `${got[0].title} can only be changed by an administrator, in the settings of the system` : `${got[0].title} is already ${got[0].enabled ? 'on' : 'off'}, or has to stay` } : none('startup item', all.map((e) => e.title));
    return { proposals: may.map((e) => one('startup', { id: e.id, on }, { name: e.title, mb: e.nowMB || null })) };
  }
  if (what === 'update') { const all = c.updates?.items || []; const { got } = pick(all, (u) => [u.id, u.name]); if (!got.length) return none('update', all.map((u) => u.id)); if (!c.updates.canInstall) return { error: 'updates cannot be installed from here' }; return { proposals: [one('update', { ids: got.map((u) => u.id) }, { items: got.map((u) => ({ name: u.name, from: u.from, to: u.to })) })] }; }
  if (what === 'backup') { const all = c.backupInfo().copies; const { got } = pick(all, (b) => [b.id, b.name]); return got.length ? { proposals: got.map((b) => one('copy', { id: b.id }, { name: b.name })) } : none('backup', all.map((b) => b.id)); }

  // To the bin: only what the last look at the drives has seen, and what the guard lets go. Never a path that was made up.
  const seen = new Map(); for (const r of c.drives()) { const s = c.getScan(r); if (s) for (const n of [...s.nodes, ...s.big]) seen.set(String(n[0]).toLowerCase(), n); }
  const items = []; const no = []; for (const w of want) { const n = seen.get(w.toLowerCase()); const v = n ? c.verdict(n[0]) : { why: 'not seen in the last look at the drives' }; if (v.can) items.push({ path: n[0], name: path.win32.basename(n[0]), bytes: n[1] }); else no.push(`${w}: ${v.why}`); }
  return items.length ? { proposals: [one('trash', { paths: items.map((i) => i.path) }, { items, bytes: items.reduce((a, i) => a + i.bytes, 0) })] } : { error: `none of these can be moved to the bin: ${no.join('; ')}` };
}
