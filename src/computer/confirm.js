// Two-step actions. Anything that deletes, ends, installs or powers off is
// first planned: the plan lists exactly what would happen and gets a one-time
// id. Running takes only that id, so what runs is what was shown, never a
// fresh interpretation of the request. Plans expire, work once, and those that
// can't be undone also need an explicit acknowledgement.
import crypto from 'node:crypto';

export class ConfirmBook {
  constructor({ ttlMs = 5 * 60000, now = () => Date.now() } = {}) { this.ttlMs = ttlMs; this.now = now; this.plans = new Map(); }

  // preview: what the person sees. payload: what will be carried out (stays here).
  add(kind, payload, preview) {
    for (const [id, p] of this.plans) if (p.expiresAt < this.now()) this.plans.delete(id);
    while (this.plans.size >= 50) this.plans.delete(this.plans.keys().next().value);
    const id = crypto.randomBytes(12).toString('base64url');
    const plan = { id, kind, payload, preview, needsAck: Boolean(preview.irreversible), expiresAt: this.now() + this.ttlMs };
    this.plans.set(id, plan);
    return { id, kind, preview, needsAck: plan.needsAck, expiresAt: new Date(plan.expiresAt).toISOString() };
  }

  has(id) { const p = this.plans.get(String(id)); return Boolean(p && p.expiresAt > this.now()); }
  kindOf(id) { return this.plans.get(String(id))?.kind || null; }

  // Hands the plan over once. { error } when it is unknown, too old or not acknowledged.
  take(id, { ack = false } = {}) {
    const p = this.plans.get(String(id));
    if (!p || p.expiresAt < this.now()) { this.plans.delete(String(id)); return { error: 'expired' }; }
    if (p.needsAck && ack !== true) return { error: 'needs-ack' };
    this.plans.delete(p.id);
    return p;
  }
}
