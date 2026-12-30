// Made-up neighbours for demo mode: a laptop that shares two projects with this
// computer, and a small server in the cupboard.
import { brief, index, VERSION } from './fleet.js';

const H = 3600000;
export class DemoFleet {
  get linked() { return []; }
  constructor(hub) { this.hub = hub; this.version = VERSION; this.kept = new Map(); }
  rows() {
    const own = brief(this.hub); const now = Date.now(); const mine = own.projects.filter((p) => p.key); const twin = (p, o) => ({ ...p, id: `there-${p.id}`, behind: 0, ahead: 0, dirty: 0, ...o });
    const by = (n) => mine.find((p) => p.name === n); const shared = [by('lecture-transcriber') && twin(by('lecture-transcriber'), { behind: 2, dirty: 3, head: 'beef', lastCommitSubject: 'Notes keep their timestamps', lastCommitAt: new Date(now - 60 * H).toISOString() }), by('side-webapp') && twin(by('side-webapp'), { behind: 4, head: 'f00d', lastCommitSubject: 'Stripe webhook retries', lastCommitAt: new Date(now - 90 * H).toISOString() }), by('notes-api') && twin(by('notes-api'), {})].filter(Boolean);
    const third = [by('notes-api') && twin(by('notes-api'), {}), by('side-webapp') && twin(by('side-webapp'), { head: 'cafe' })].filter(Boolean).map((p) => ({ ...p, id: `nas-${p.id}` }));
    const laptop = { v: 1, version: VERSION, platform: 'win32', at: new Date(now).toISOString(), battery: true, gpu: { name: 'NVIDIA GeForce RTX 4060 Laptop GPU', usedMB: 1900, totalMB: 8188, utilPct: 6 }, cpuPct: 11, mem: { totalMB: 16384, freeMB: 2100 }, disks: [{ name: 'C', usedGB: 640, freeGB: 211 }], mode: null, alerts: [], services: { up: 1, total: 1, down: [] },
      ai: [{ key: 'demo-lap-1', ai: 'claude', title: 'Tidy the settings page', state: 'waiting', needs: 'answer', where: 'desktop', since: now - 9 * 60000, project: shared[0]?.name || null, folder: 'side-webapp', own: false, hand: true }], tools: ['claude', 'codex', 'gemini'], quota: {}, outbox: [], todos: [{ pid: 'x', project: 'dotfiles', id: 'lt1', text: 'Move the shell aliases over', at: new Date(now - 30 * H).toISOString() }], projects: shared, update: null, self: { on: true, state: 'current', why: '', at: new Date(now - 2 * H).toISOString(), last: { at: new Date(now - 26 * H).toISOString(), version: VERSION, back: false, auto: true, n: 3 } } };
    const nas = { v: 1, version: VERSION, platform: 'linux', at: new Date(now).toISOString(), battery: false, gpu: null, cpuPct: 6, mem: { totalMB: 16384, freeMB: 9100 }, disks: [{ name: '/', usedGB: 40, freeGB: 190 }, { name: '/data', usedGB: 5200, freeGB: 610 }], mode: null, alerts: [], services: { up: 5, total: 6, down: [{ id: 'photos', name: 'Photo library' }] }, ai: [], tools: ['claude'], quota: {}, outbox: [], todos: [{ pid: third[0]?.id || 'x', project: 'notes-api', id: 'nt1', text: 'Move the nightly backup to 3 am', at: new Date(now - 50 * H).toISOString() }], projects: third, update: null, self: { on: false, state: 'off', why: '', at: null, last: null } };
    const guests = [{ id: 'demo-ph1', name: 'my-phone', kind: 'phone', now: true, at: now }, { id: 'demo-tb1', name: 'my-tablet', kind: 'tablet', now: false, at: now - 5 * H }];
    return [{ ...own, guests, tools: ['claude', 'codex'], name: own.name, here: true, ok: true, at: now }, { ...laptop, name: 'laptop', ok: true, at: now }, { ...nas, name: 'nas', ok: true, at: now }];
  }
  known() { return this.rows().slice(1).map((r) => ({ name: r.name, keys: r.projects.map((p) => p.key) })); }
  async all() { return this.rows(); }
  // what one of their projects looks like inside: the same commits as here, minus those it does not have yet
  detail(id) { for (const r of this.rows().slice(1)) { const p = r.projects.find((x) => x.id === id); const mine = p && this.hub.projects.find((x) => id === `there-${x.id}` || id === `nas-${x.id}`); if (mine) { const d = this.hub.demoDetail(mine); const files = ['server/diarize.py', 'server/export.py', 'web/player.js'].slice(0, p.dirty).map((path, i) => ({ path, kind: i === 2 ? 'new' : 'changed' })); return { ...d, files, commits: d.commits.slice(p.behind).map((c) => ({ ...c, waiting: false })) }; } } return null; }
  async find() { return [...index(this.hub).map((x) => ({ ...x, c: '' })), ...['laptop', 'nas'].flatMap((c) => { const r = this.rows().find((x) => x.name === c); return [...r.projects.map((p) => ({ k: 'project', n: p.name, h: `projects/${p.id}`, c })), ...r.ai.map((s) => ({ k: 'talk', n: s.title, h: 'ai', c })), ...(c === 'nas' ? [{ k: 'service', n: 'Photo library', h: 'services', c }] : [])]; })]; }
}
export const demoOutages = () => { const now = Date.now(); const six = new Date(now); six.setHours(6, 0, 0, 0); if (six > now) six.setDate(six.getDate() - 1); return { open: [], log: [{ name: 'nas', from: +six, to: +six + 130000, why: 'gone' }, { name: 'laptop', from: +six - 9 * H, to: +six - 1.5 * H, why: 'gone' }, { name: 'nas', from: +six - 24 * H, to: +six - 24 * H + 125000, why: 'gone' }] }; };
export const demoShare = (of) => {
  const now = Date.now(); const G = 1e9; const f = (name, mb, h, from, spot = 'desktop') => ({ id: `${name.length}${Math.round(h * 10)}`, name, size: Math.round(mb * 1e6), at: now - h * H, from, spot, there: true });
  const L = { '': { dir: 'C:\\Users\\demo\\Desktop', spot: 'desktop', here: true, you: 'demo-box', left: 118 * G, got: [f('lecture-07.mp4', 812, 0.4, 'laptop'), f('IMG_2041.jpg', 4.2, 3, 'iPhone'), { ...f('notes-week-7.pdf', 1.9, 26, 'laptop'), there: false }] }, laptop: { dir: 'C:\\Users\\demo\\Desktop', spot: 'desktop', left: 211 * G, got: [f('slides-final.pptx', 23, 1.2, 'demo-box'), f('diarize-model.zip', 1460, 30, 'demo-box')], coming: [{ id: 'aaaaaaaaaaaa', name: 'recordings.zip', size: 2.4e9, at: 1.1e9, from: 'demo-box' }] }, nas: { dir: '/data/inbox', spot: 'inbox', left: 610 * G, got: [f('photos-2025.tar', 9300, 52, 'laptop', 'inbox')] } }[of]; if (!L) return { on: true, dir: '', spot: 'desktop', left: null, n: 0, got: [], coming: [] };
  return { on: true, coming: [], usual: { desktop: 'x', downloads: 'x' }, ...L, n: L.got.length };
};
export const demoSetup = (of) => {
  if (of === 'nas') return { claude: null }; const lap = of === 'laptop';
  return { tools: [{ id: 'claude-code', name: 'Claude Code', mcp: lap ? [] : ['localdeck', 'playwright'] }], agents: [{ id: 'claude', name: 'Claude Code', version: lap ? '2.1.340' : '2.1.353', signedIn: true, linked: !lap }], claude: { on: true, memo: lap ? 'b2' : 'a1', memoLines: lap ? 6 : 14, skills: lap ? [] : ['release-notes'], agents: [], commands: [], plugins: lap ? ['tidy-imports'] : [] } };
};

// A list of work half way: something to read, something to accept, something still going.
export function demoBatches(hub) {
  const zh = () => /^zh/i.test(hub.demoLang || 'zh'); const p = (z, e) => (zh() ? z : e); const at = Date.now() - 38 * 60000; const key = (n) => hub.projects?.find((x) => x.name === n)?.id || n;
  const make = () => { const x = (n, name, phase, text, o = {}) => ({ id: `ba7c0000000${n}`, text, key: key(name), name, on: 'auto', phase, why: '', at: o.c ? { c: o.c, job: `10b00000000${n}` } : null, moved: [], can: true, files: 0, plan: '', did: '', step: null, ...o }); const me = hub.fleet.rows()[0].name;
    return { id: 'ba7c00000000', at: new Date(at).toISOString(), ai: 'claude', lang: 'zh-TW', stage: 'working', items: [
      x(1, 'side-webapp', 'plan', p('登入後要記住我，不要每次重開就登出', 'Stay signed in after the browser restarts'), { c: 'laptop', moved: [{ from: 'nas', why: 'gone' }], plan: p('**原因**：`src/routes/login.ts` 寫 cookie 時沒有給期限，所以瀏覽器一關就沒了。\n\n**做法**\n1. 勾了「記住我」就給 30 天，沒勾維持原樣\n2. `src/lib/session.ts` 讀到快到期的就順延\n3. 補兩個測試', '**Why**: `src/routes/login.ts` writes the cookie without an end date, so it goes when the browser closes.\n\n**What to do**\n1. With "remember me" ticked: 30 days, otherwise as now\n2. `src/lib/session.ts` extends one that is about to end\n3. Two tests') }),
      x(2, 'notes-api', 'review', p('搜尋筆記時不分大小寫', 'Search notes without minding upper and lower case'), { c: me, files: 2, did: p('搜尋改成不分大小寫，也補了測試，全部通過。', 'Searching no longer minds upper and lower case. Tests added; all pass.') }),
      x(3, 'lecture-transcriber', 'looking', p('字幕越後面越慢，找出原因', 'Subtitles get later and later: find out why'), { c: me, step: { kind: 'read', tool: 'read', what: 'server/export.py' } }),
      x(4, 'side-webapp', 'waiting', p('頁尾的年份自動帶今年', 'Let the footer show the current year'), { why: 'busy' }),
      x(5, 'dotfiles', 'taken', p('整理沒用到的 shell 別名', 'Clear out unused shell aliases'), { c: me, files: 1, did: p('拿掉了 6 個沒用到的別名。', 'Removed 6 unused aliases.') })] }; };
  return { all: () => [make()], view: (id) => (id === 'ba7c00000000' ? make() : null), brief: () => [], tick: async () => {} };
}
