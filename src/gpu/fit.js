// "Will this model run right now?" Sizes come from what was actually measured
// the last time the model was loaded; models never seen loaded get an estimate,
// corrected by how far off the estimates were for the measured ones.
import { estimateMB } from './proxy.js';

const PART = /lora|lycoris|vae|embed|clip|text_encoder|controlnet|upscal|ip-?adapter|hypernet|-\d{5}-of-\d{5}|(encoder|decoder|text|vision|audio)_model/i;
const key = (name) => String(name).replace(/:latest$/, '');

export class Measured {
  constructor(data = {}) { this.data = data || {}; this.prev = null; this.dirty = false; }
  // Called every tick with what Ollama has loaded and what its processes really
  // use. Only a single, fully offloaded model that held steady for two ticks counts.
  observe(models = [], processMB = 0, now = new Date()) {
    const m = models.length === 1 ? models[0] : null;
    const whole = m && processMB > 0 && (!m.sizeMB || m.vramMB >= m.sizeMB * 0.98) && processMB >= m.vramMB * 0.9;
    const cur = whole ? { name: key(m.name), mb: processMB } : null;
    const steady = cur && this.prev?.name === cur.name && Math.abs(this.prev.mb - cur.mb) <= cur.mb * 0.03;
    this.prev = cur;
    if (!steady) return null;
    const old = this.data[cur.name];
    if (old && Math.abs(old.mb - cur.mb) <= 64) return old;
    this.data[cur.name] = { mb: cur.mb, at: now.toISOString() }; this.dirty = true;
    return this.data[cur.name];
  }
  get(name) { return this.data[key(name)] || null; }
  // Median of measured / estimated, so one odd model doesn't skew the rest.
  factor(items = []) {
    const r = items.filter((m) => m.source === 'ollama' && this.get(m.name) && m.bytes).map((m) => this.get(m.name).mb / estimateMB(m.bytes)).sort((a, b) => a - b);
    if (!r.length) return 1;
    return Math.min(2, Math.max(0.7, r[Math.floor(r.length / 2)]));
  }
}

export function sizeOf(m, measured, factor = 1) {
  if (m.source === 'file' && PART.test(`${m.folder || ''}/${m.name}`)) return null; // a piece of a model, not one to load alone
  const seen = m.source === 'ollama' ? measured?.get(m.name) : null;
  if (seen) return { mb: seen.mb, how: 'measured' };
  const llm = m.source === 'ollama' || /\.gguf$/i.test(m.name);
  if (llm) return { mb: Math.round(estimateMB(m.bytes) * factor), how: factor === 1 ? 'estimate' : 'calibrated' };
  return { mb: Math.round(m.bytes / 1048576 * 1.1 + 1000), how: 'rough' };
}

// verdict: loaded | now | after (needs others unloaded) | wait (held by equal or
// higher priority) | partly (an LLM bigger than the card: runs, partly on CPU) | too-big
export function fitModel(m, { scheduler, ctx, measured, factor = 1, owner = null }) {
  if (m.loaded) return { verdict: 'loaded', mb: m.vramMB, how: 'measured' };
  const size = sizeOf(m, measured, factor); if (!size) return null;
  const devs = scheduler.devices(ctx); if (!devs.length) return null;
  const svc = owner ? ctx.services.find((s) => s.id === owner) : null;
  const room = Math.max(...scheduler.peersOf(devs).map((g) => g.totalMB)) - scheduler.settings.safetyMB;
  if (size.mb > room) return { ...size, verdict: m.source === 'ollama' || /\.gguf$/i.test(m.name) ? 'partly' : 'too-big', roomMB: Math.round(room) };
  const { gpu, d } = scheduler.place({ client: m.name, mb: size.mb, priority: svc?.gpu?.priority ?? scheduler.settings.defaultLeasePriority ?? 30, owner, svc, want: svc ? undefined : 'auto' }, ctx, devs);
  const more = devs.length > 1 ? { gpu } : {};
  if (d.decision === 'grant') return { ...size, ...more, verdict: 'now', freeMB: d.free };
  if (d.decision === 'grant-after-preempt') return { ...size, ...more, verdict: 'after', evict: d.actions.map((a) => a.id) };
  return { ...size, ...more, verdict: 'wait', shortMB: d.shortMB };
}
