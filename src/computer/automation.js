// "When this happens, do that." Rules run without anyone watching, so what they
// can do is limited to things that are easy to undo: notify, free VRAM, start or
// stop a service, switch a mode. Deleting, ending programs, installing and
// powering off always need a person.
export const WHEN = ['program-running', 'program-closed', 'disk-below', 'ram-below', 'vram-below', 'gpu-hot', 'service-down', 'time'];
export const DO = ['notify', 'unload', 'stop', 'start', 'mode'];
const NEEDS_NUMBER = new Set(['disk-below', 'ram-below', 'vram-below', 'gpu-hot']);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function checkRule(r, { services = [], modes = [] } = {}) {
  const bad = (m) => `rule ${r?.id || '?'}: ${m}`;
  if (!r?.id || !/^[a-z0-9][a-z0-9-]*$/.test(r.id)) return bad('id must be lowercase letters, digits and dashes');
  if (!WHEN.includes(r.when?.type)) return bad('unknown condition');
  if (NEEDS_NUMBER.has(r.when.type) && !(Number(r.when.value) > 0)) return bad('needs a number');
  if (/^program/.test(r.when.type) && !String(r.when.value || '').trim()) return bad('needs a program name');
  if (r.when.type === 'service-down' && !services.some((s) => s.id === r.when.value)) return bad(`unknown service "${r.when.value}"`);
  if (r.when.type === 'time' && !TIME.test(r.when.value || '')) return bad('time must be HH:MM');
  if (!DO.includes(r.do?.type)) return bad('unknown action');
  if (r.do.on) return ['unload', 'stop', 'start', 'mode'].includes(r.do.type) && /^[a-z0-9][\w-]*$/i.test(r.do.target || '') ? null : bad('this cannot be done on another computer');
  if (['unload', 'stop', 'start'].includes(r.do.type) && !services.some((s) => s.id === r.do.target && !s.self)) return bad(`unknown service "${r.do.target}"`);
  if (r.do.type === 'mode' && !modes.some((m) => m.id === r.do.target)) return bad(`unknown mode "${r.do.target}"`);
  return null;
}

// ctx: { running: Set of lowercase program names, disks, memFreeMB, gpu, statuses, now }
export function holds(when, ctx) {
  const n = Number(when.value); const name = String(when.value || '').trim().toLowerCase().replace(/\.exe$/, '');
  switch (when.type) {
    case 'program-running': return ctx.running.has(name);
    case 'program-closed': return !ctx.running.has(name);
    case 'disk-below': { const d = ctx.disks.find((x) => x.name.toLowerCase() === String(when.drive || 'C').toLowerCase()); return Boolean(d) && d.freeGB < n; }
    case 'ram-below': return ctx.memFreeMB != null && ctx.memFreeMB / 1024 < n;
    case 'vram-below': return Boolean(ctx.gpu?.totalMB) && (ctx.gpu.totalMB - ctx.gpu.usedMB) / 1024 < n;
    case 'gpu-hot': return (ctx.gpu?.tempC ?? 0) >= n;
    case 'service-down': return ctx.statuses[when.value] ? !ctx.statuses[when.value].up : false;
    case 'time': {
      if (when.days?.length && !when.days.includes(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][ctx.now.getDay()])) return false;
      const [h, m] = when.value.split(':').map(Number); const late = ctx.now.getHours() * 60 + ctx.now.getMinutes() - (h * 60 + m);
      return late >= 0 && late < 10; // a computer that was asleep at the time catches up only briefly
    }
    default: return false;
  }
}

// Fires when a condition becomes true and stays true for two looks in a row,
// then not again until it has cleared and the pause is over.
export class Automation {
  constructor({ run, now = () => new Date() }) { this.run = run; this.now = now; this.st = new Map(); this.log = []; }
  async tick(rules, ctx) {
    const t = this.now().getTime();
    for (const r of rules || []) {
      if (r.enabled === false) { this.st.delete(r.id); continue; }
      const isNew = !this.st.has(r.id); const s = this.st.get(r.id) || { on: 0, fired: false, last: 0 }; this.st.set(r.id, s);
      let yes = false; try { yes = holds(r.when, ctx); } catch { /* a broken rule never fires */ }
      if (!yes) { s.on = 0; s.fired = false; continue; }
      s.on++;
      // "closed" is true for anything that was never open: wait for it to have been seen running
      if (r.when.type === 'program-closed' && isNew) s.fired = true;
      const need = r.when.type === 'time' ? 1 : 2;
      if (s.fired || s.on < need || t - s.last < (Number(r.pauseMin) || 10) * 60000) continue;
      s.fired = true; s.last = t;
      const res = await this.run(r).catch((e) => ({ ok: false, message: e.message }));
      this.log.unshift({ at: new Date(t).toISOString(), rule: r.id, name: r.name || r.id, ok: res?.ok !== false, message: res?.message || '' }); this.log.length = Math.min(this.log.length, 60);
    }
  }
}
