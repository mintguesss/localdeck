// How the AI tools are set up on this computer, so two computers can be
// compared: names only, except for the owner's general instructions
// (CLAUDE.md) and single skills, which can be brought over on request.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSecret } from '../carry.js';
import { tools } from './landscape.js';

const NAME = /^[\w][\w .-]{0,79}$/; const MAX = 2 * 1048576; const no = (code) => ({ ok: false, code, message: code });
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } }; const dirs = (d, ok = () => true) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(ok).map((x) => x.name); } catch { return []; } };
const mark = (s) => (s == null ? null : crypto.createHash('sha1').update(s.replace(/\r\n/g, '\n').trim()).digest('hex').slice(0, 12));

export class AiSetup {
  constructor({ home = os.homedir(), now = () => new Date() } = {}) { this.home = home; this.now = now; }
  at(...p) { return path.join(this.home, '.claude', ...p); }
  skills() { return dirs(this.at('skills'), (x) => x.isDirectory() && NAME.test(x.name)).filter((n) => fs.existsSync(this.at('skills', n, 'SKILL.md'))).sort(); }
  plugins() { try { const j = JSON.parse(read(this.at('plugins', 'installed_plugins.json'))); return Object.keys(j.plugins || j).map((x) => x.split('@')[0]).filter(Boolean).sort(); } catch { return []; } }
  look(found = []) {
    const memo = read(this.at('CLAUDE.md')); const md = (d) => dirs(this.at(d), (x) => x.isFile() && x.name.endsWith('.md')).map((x) => x.slice(0, -3)).sort();
    return { tools: tools({ home: this.home }).map((t) => ({ id: t.id, name: t.name, mcp: (t.mcp || []).slice(0, 40) })), agents: found, claude: { on: fs.existsSync(this.at()), memo: mark(memo), memoLines: memo ? memo.trim().split('\n').length : 0, skills: this.skills(), agents: md('agents'), commands: md('commands'), plugins: this.plugins() } };
  }
  memo() { const s = read(this.at('CLAUDE.md')); return { text: s || '', mark: mark(s) }; }
  // Only over the version that was looked at, and with a copy of it kept beside it.
  putMemo({ text, over }) {
    if (typeof text !== 'string' || !text.trim() || text.length > 200000) return no('nothing'); const f = this.at('CLAUDE.md'); const cur = read(f); if ((mark(cur) || null) !== (over || null)) return no('changed'); if (!fs.existsSync(this.at())) return no('no-claude');
    let kept = ''; if (cur != null) { kept = `CLAUDE.md.${this.now().toISOString().replace(/[-:]|\.\d+/g, '')}.bak`; fs.writeFileSync(this.at(kept), cur); } fs.writeFileSync(f, text.replace(/\r\n/g, '\n')); return { ok: true, kept };
  }
  skill(name) {
    if (!NAME.test(name || '') || !this.skills().includes(name)) return no('gone'); const root = fs.realpathSync(this.at('skills', name)); const files = []; let sum = 0; const skipped = [];
    const walk = (d) => { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, x.name); const rel = path.relative(root, f).split(path.sep).join('/'); if (x.isDirectory()) { if (!['node_modules', '.git', '__pycache__', '.venv'].includes(x.name)) walk(f); continue; } if (!x.isFile() || isSecret(rel)) { skipped.push(rel); continue; } const b = fs.readFileSync(f); sum += b.length; if (sum > MAX || files.length > 200) throw new Error('big'); files.push({ path: rel, data: b.toString('base64') }); } };
    try { walk(root); } catch (e) { return no(e.message === 'big' ? 'big' : 'failed'); } return { ok: true, name, files, skipped };
  }
  // A new one only: a skill that is here already is never changed.
  putSkill({ name, files }) {
    if (!NAME.test(name || '') || !Array.isArray(files) || !files.length || files.length > 201) return no('bad'); if (!fs.existsSync(this.at())) return no('no-claude'); const root = this.at('skills', name); if (fs.existsSync(root)) return no('exists'); const todo = []; let sum = 0;
    for (const x of files) { const rel = String(x.path || ''); const f = path.resolve(root, rel); if (!rel || path.isAbsolute(rel) || !f.startsWith(root + path.sep) || typeof x.data !== 'string') return no('bad'); const b = Buffer.from(x.data, 'base64'); sum += b.length; if (sum > MAX) return no('big'); todo.push([f, b]); }
    if (!todo.some(([f]) => f === path.join(root, 'SKILL.md'))) return no('bad'); try { for (const [f, b] of todo) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); } } catch (e) { fs.rmSync(root, { recursive: true, force: true }); return { ok: false, code: 'failed', message: e.message }; } return { ok: true, n: todo.length };
  }
}
