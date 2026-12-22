// Checks the "computer" part of the config.
import { checkCopy } from './copies.js';
import { checkRule } from './automation.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateComputer(c, { services = [], modes = [] } = {}) {
  const errs = []; if (!c) return errs;
  const ids = new Set(); for (const b of c.backups || []) { const e = checkCopy(b); if (e) errs.push(e); if (ids.has(b.id)) errs.push(`duplicate backup id "${b.id}"`); ids.add(b.id); }
  for (const r of c.automations || []) { const e = checkRule(r, { services, modes }); if (e) errs.push(e); }
  const p = c.power || {}; if (p.keepAwake && !['off', 'busy', 'always'].includes(p.keepAwake)) errs.push('power.keepAwake must be off, busy or always');
  for (const s of p.sleepAt || []) if (!TIME.test(s.at || '')) errs.push('power.sleepAt: time must be HH:MM');
  return errs;
}
