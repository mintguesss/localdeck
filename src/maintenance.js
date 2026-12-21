// Maintenance findings: git hygiene, idle projects, space that can be won back.
const DAY = 86400000;

export function projectFindings(projects, { idleDays = 60, now = Date.now() } = {}) {
  const out = [];
  for (const p of projects) {
    const g = p.git || {};
    if (g.isRepo) {
      if (g.changed || g.untracked) out.push({ level: 'info', project: p.id, kind: 'uncommitted', text: `${p.name}: ${g.changed} changed, ${g.untracked} untracked` });
      if (g.ahead) out.push({ level: 'warn', project: p.id, kind: 'unpushed', text: `${p.name}: ${g.ahead} commit(s) not pushed` });
      if (g.behind) out.push({ level: 'info', project: p.id, kind: 'behind', text: `${p.name}: ${g.behind} commit(s) behind ${g.upstream || 'its remote'}` });
      if (!g.remote) out.push({ level: 'info', project: p.id, kind: 'no-remote', text: `${p.name}: no remote, only on this disk` });
      const age = g.lastCommitAt ? (now - Date.parse(g.lastCommitAt)) / DAY : null;
      if (age != null && age > idleDays) out.push({ level: 'info', project: p.id, kind: 'idle', text: `${p.name}: no commit for ${Math.round(age)} days` });
    } else {
      out.push({ level: 'info', project: p.id, kind: 'no-git', text: `${p.name}: not under git` });
    }
  }
  return out;
}

// Space that can be rebuilt (virtual envs, node_modules, caches) in projects
// nobody touched for a while, and oversized logs.
export function cleanupCandidates(projects, { idleDays = 60, now = Date.now(), inUse = new Set() } = {}) {
  const out = [];
  for (const p of projects) {
    const size = p.size; if (!size) continue;
    const running = inUse.has(String(p.path).toLowerCase());
    for (const b of size.buckets || []) {
      if (running && ['venv', 'node_modules'].includes(b.kind)) continue; // a running service loads these
      const idle = b.newest ? (now - b.newest) / DAY : null;
      if (['venv', 'node_modules', 'cache', 'build'].includes(b.kind) && idle != null && idle > idleDays && b.bytes > 200 * 1048576) {
        out.push({ project: p.id, path: b.path, kind: b.kind, bytes: b.bytes, idleDays: Math.round(idle), why: `${b.kind} untouched for ${Math.round(idle)} days; can be rebuilt` });
      }
    }
    for (const f of size.bigLogs || []) out.push({ project: p.id, path: f.path, kind: 'log', bytes: f.bytes, idleDays: Math.round((now - f.mtime) / DAY), why: 'large log file' });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}
