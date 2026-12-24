// Made-up neighbours for demo mode: a laptop that shares two projects with this
// computer, and a small server in the cupboard.
import { brief, index, VERSION } from './fleet.js';

const H = 3600000;
export class DemoFleet {
  get linked() { return []; }
  constructor(hub) { this.hub = hub; this.version = VERSION; this.kept = new Map(); }
  rows() {
    const own = brief(this.hub); const now = Date.now(); const mine = own.projects.filter((p) => p.key); const twin = (p, o) => ({ ...p, id: `there-${p.id}`, behind: 0, ahead: 0, dirty: 0, ...o });
    const shared = [mine[0] && twin(mine[0], { dirty: 3 }), mine[1] && twin(mine[1], { behind: 4, head: 'f00d' }), mine[2] && twin(mine[2], {})].filter(Boolean);
    const laptop = { v: 1, version: VERSION, platform: 'win32', at: new Date(now).toISOString(), battery: true, gpu: { name: 'NVIDIA GeForce RTX 4060 Laptop GPU', usedMB: 1900, totalMB: 8188, utilPct: 6 }, cpuPct: 11, mem: { totalMB: 16384, freeMB: 2100 }, disks: [{ name: 'C', usedGB: 640, freeGB: 211 }], mode: null, alerts: [], services: { up: 1, total: 1, down: [] },
      ai: [{ key: 'demo-lap-1', ai: 'claude', title: 'Tidy the settings page', state: 'waiting', needs: 'answer', where: 'desktop', since: now - 9 * 60000, project: shared[0]?.name || null, folder: 'side-webapp', own: false }], quota: {}, outbox: [], todos: [{ pid: 'x', project: 'dotfiles', id: 'lt1', text: 'Move the shell aliases over', at: new Date(now - 30 * H).toISOString() }], projects: shared, update: null };
    const nas = { v: 1, version: VERSION, platform: 'linux', at: new Date(now).toISOString(), battery: false, gpu: null, cpuPct: 6, mem: { totalMB: 16384, freeMB: 9100 }, disks: [{ name: '/', usedGB: 40, freeGB: 190 }, { name: '/data', usedGB: 5200, freeGB: 610 }], mode: null, alerts: [], services: { up: 5, total: 6, down: [{ id: 'photos', name: 'Photo library' }] }, ai: [], quota: {}, outbox: [], todos: [], projects: [], update: null };
    return [{ ...own, name: own.name, here: true, ok: true, at: now }, { ...laptop, name: 'laptop', ok: true, at: now }, { ...nas, name: 'nas', ok: true, at: now }];
  }
  async all() { return this.rows(); }
  async find() { return [...index(this.hub).map((x) => ({ ...x, c: '' })), ...['laptop', 'nas'].flatMap((c) => { const r = this.rows().find((x) => x.name === c); return [...r.projects.map((p) => ({ k: 'project', n: p.name, h: `projects/${p.id}`, c })), ...r.ai.map((s) => ({ k: 'talk', n: s.title, h: 'ai', c })), ...(c === 'nas' ? [{ k: 'service', n: 'Photo library', h: 'services', c }] : [])]; })]; }
}
export const demoOutages = () => { const now = Date.now(); const six = new Date(now); six.setHours(6, 0, 0, 0); if (six > now) six.setDate(six.getDate() - 1); return { open: [], log: [{ name: 'nas', from: +six, to: +six + 130000, why: 'gone' }, { name: 'laptop', from: +six - 9 * H, to: +six - 1.5 * H, why: 'gone' }, { name: 'nas', from: +six - 24 * H, to: +six - 24 * H + 125000, why: 'gone' }] }; };
export const demoSetup = (of) => {
  if (of === 'nas') return { claude: null }; const lap = of === 'laptop';
  return { tools: [{ id: 'claude-code', name: 'Claude Code', mcp: lap ? [] : ['localdeck', 'playwright'] }], agents: [{ id: 'claude', name: 'Claude Code', version: lap ? '2.1.340' : '2.1.353', signedIn: true, linked: !lap }], claude: { on: true, memo: lap ? 'b2' : 'a1', memoLines: lap ? 6 : 14, skills: lap ? [] : ['release-notes'], agents: [], commands: [], plugins: lap ? ['tidy-imports'] : [] } };
};
