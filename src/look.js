// How the dashboard looks is the owner's choice: colours, background, glass.
// Everything is a number, a colour or a word from a list, so nothing typed or
// imported can become CSS of its own. The picture is kept in the state folder.
import fs from 'node:fs';
import path from 'node:path';

export const STYLES = ['glass', 'rig']; export const MODES = ['dark', 'light']; export const BACKGROUNDS = ['ribbons', 'glow', 'mesh', 'dots', 'plain', 'studio', 'image']; export const FONTS = ['system', 'serif', 'kai', 'mono'];
export const LOOK = { style: 'glass', mode: 'dark', accent: '#a996f5', tone: null, colour: 60, background: 'ribbons', dim: 30, blur: 0, motion: true, glass: 50, frost: 36, corners: 20, font: 'system', v: '' };
const RANGE = { colour: [0, 100], dim: [0, 80], blur: [0, 40], glass: [10, 95], frost: [0, 60], corners: [4, 32] };
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);

export function cleanLook(x) {
  if (!x || typeof x !== 'object') return null; const o = { ...LOOK };
  if (STYLES.includes(x.style)) o.style = x.style; if (MODES.includes(x.mode)) o.mode = x.mode; if (BACKGROUNDS.includes(x.background)) o.background = x.background; if (FONTS.includes(x.font)) o.font = x.font; if (hex(x.accent)) o.accent = hex(x.accent); o.tone = hex(x.tone); if (typeof x.motion === 'boolean') o.motion = x.motion; if (/^[a-z0-9]{1,16}$/.test(x.v || '')) o.v = x.v; // which picture
  for (const [k, [a, b]] of Object.entries(RANGE)) if (Number.isFinite(Number(x[k])) && x[k] !== null && x[k] !== '') o[k] = Math.round(Math.min(b, Math.max(a, Number(x[k]))));
  return o;
}

// By content, not by name; an SVG could carry scripts, so it is not accepted.
export function imageType(b) {
  if (b.length > 12) { if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'; if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'; if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp'; }
  return null;
}
const TYPE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export class Picture {
  constructor(dir) { this.dir = dir; }
  find() { for (const e of Object.keys(TYPE)) { const f = path.join(this.dir, `background.${e}`); try { const s = fs.statSync(f); return { file: f, type: TYPE[e], bytes: s.size, v: Math.round(s.mtimeMs).toString(36) }; } catch { /* next */ } } return null; }
  save(b) { const e = imageType(b); if (!e) return { ok: false, message: 'only JPEG, PNG or WebP pictures' }; this.remove(); fs.writeFileSync(path.join(this.dir, `background.${e}`), b, { mode: 0o600 }); return { ok: true, v: this.find().v }; }
  remove() { for (const e of Object.keys(TYPE)) fs.rmSync(path.join(this.dir, `background.${e}`), { force: true }); return { ok: true }; }
}
