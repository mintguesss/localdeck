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
      ai: [{ key: 'demo-lap-1', ai: 'claude', title: 'Tidy the settings page', state: 'waiting', needs: 'answer', where: 'desktop', since: now - 9 * 60000, project: shared[0]?.name || null, folder: 'side-webapp', own: false }], quota: {}, outbox: [], todos: [{ pid: 'x', project: 'dotfiles', id: 'lt1', text: 'Move the shell aliases over', at: new Date(now - 30 * H).toISOString() }], projects: shared, update: null };
    const nas = { v: 1, version: VERSION, platform: 'linux', at: new Date(now).toISOString(), battery: false, gpu: null, cpuPct: 6, mem: { totalMB: 16384, freeMB: 9100 }, disks: [{ name: '/', usedGB: 40, freeGB: 190 }, { name: '/data', usedGB: 5200, freeGB: 610 }], mode: null, alerts: [], services: { up: 5, total: 6, down: [{ id: 'photos', name: 'Photo library' }] }, ai: [], quota: {}, outbox: [], todos: [{ pid: third[0]?.id || 'x', project: 'notes-api', id: 'nt1', text: 'Move the nightly backup to 3 am', at: new Date(now - 50 * H).toISOString() }], projects: third, update: null };
    return [{ ...own, name: own.name, here: true, ok: true, at: now }, { ...laptop, name: 'laptop', ok: true, at: now }, { ...nas, name: 'nas', ok: true, at: now }];
  }
  async all() { return this.rows(); }
  // what one of their projects looks like inside: the same commits as here, minus those it does not have yet
  detail(id) { for (const r of this.rows().slice(1)) { const p = r.projects.find((x) => x.id === id); const mine = p && this.hub.projects.find((x) => id === `there-${x.id}` || id === `nas-${x.id}`); if (mine) { const d = this.hub.demoDetail(mine); const files = ['server/diarize.py', 'server/export.py', 'web/player.js'].slice(0, p.dirty).map((path, i) => ({ path, kind: i === 2 ? 'new' : 'changed' })); return { ...d, files, commits: d.commits.slice(p.behind).map((c) => ({ ...c, waiting: false })) }; } } return null; }
  async find() { return [...index(this.hub).map((x) => ({ ...x, c: '' })), ...['laptop', 'nas'].flatMap((c) => { const r = this.rows().find((x) => x.name === c); return [...r.projects.map((p) => ({ k: 'project', n: p.name, h: `projects/${p.id}`, c })), ...r.ai.map((s) => ({ k: 'talk', n: s.title, h: 'ai', c })), ...(c === 'nas' ? [{ k: 'service', n: 'Photo library', h: 'services', c }] : [])]; })]; }
}
export const demoOutages = () => { const now = Date.now(); const six = new Date(now); six.setHours(6, 0, 0, 0); if (six > now) six.setDate(six.getDate() - 1); return { open: [], log: [{ name: 'nas', from: +six, to: +six + 130000, why: 'gone' }, { name: 'laptop', from: +six - 9 * H, to: +six - 1.5 * H, why: 'gone' }, { name: 'nas', from: +six - 24 * H, to: +six - 24 * H + 125000, why: 'gone' }] }; };
export const demoSetup = (of) => {
  if (of === 'nas') return { claude: null }; const lap = of === 'laptop';
  return { tools: [{ id: 'claude-code', name: 'Claude Code', mcp: lap ? [] : ['localdeck', 'playwright'] }], agents: [{ id: 'claude', name: 'Claude Code', version: lap ? '2.1.340' : '2.1.353', signedIn: true, linked: !lap }], claude: { on: true, memo: lap ? 'b2' : 'a1', memoLines: lap ? 6 : 14, skills: lap ? [] : ['release-notes'], agents: [], commands: [], plugins: lap ? ['tidy-imports'] : [] } };
};
