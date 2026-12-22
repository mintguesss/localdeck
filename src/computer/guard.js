// What may be deleted from the disk page. The answer is "blocked" with a reason,
// or "ok" with warnings the person has to see first. Pure apart from the
// optional realpath, so every rule is tested on any OS.
import path from 'node:path';
import { explain } from './disk.js';

const HOME_FOLDERS = ['AppData', 'AppData/Local', 'AppData/LocalLow', 'AppData/Roaming', 'Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music', 'OneDrive', 'Library', 'Library/Application Support', 'Movies', 'Applications', '.config', '.local', '.local/share', '.cache'];
const SECRETS = ['.ssh', '.gnupg', '.aws', '.kube', '.password-store', 'AppData/Roaming/Microsoft/Credentials', 'AppData/Roaming/Microsoft/Protect', 'AppData/Local/Microsoft/Credentials', 'Library/Keychains'];

const lib = (platform) => (platform === 'win32' ? path.win32 : path.posix);
export function norm(p, platform = process.platform) {
  const v = lib(platform).resolve(String(p));
  const s = v.length > 3 ? v.replace(/[\\/]+$/, '') : v;
  return platform === 'win32' || platform === 'darwin' ? s.toLowerCase() : s;
}
export function within(child, parent, platform = process.platform) {
  const P = lib(platform); const a = norm(child, platform); const b = norm(parent, platform);
  return a === b || a.startsWith(b.endsWith(P.sep) ? b : b + P.sep);
}

// ctx: { platform, home, env, protect: [paths of LocalDeck itself], processes, projects, services }
export function guard(p, ctx = {}) {
  const platform = ctx.platform || process.platform; const P = lib(platform); const env = ctx.env || process.env;
  const no = (code, extra = {}) => ({ ok: false, code, ...extra });
  const raw = String(p || '');
  if (!raw || !P.isAbsolute(raw) || raw.includes('\0')) return no('not-absolute');
  if (platform === 'win32' && (/^[\\/]{2}/.test(raw) || !/^[a-z]:[\\/]/i.test(raw))) return no('network-path');
  const full = P.resolve(raw);
  if (norm(full, platform) === norm(P.parse(full).root, platform)) return no('drive-root');
  const is = (x) => norm(full, platform) === norm(x, platform); const inside = (x) => within(full, x, platform); const holds = (x) => within(x, full, platform);

  if (platform === 'win32') {
    const drive = P.parse(full).root;
    const win = env.SystemRoot || env.windir || 'C:\\Windows';
    if (inside(win) || holds(win)) return no('windows');
    for (const d of ['System Volume Information', '$Recycle.Bin', 'Recovery', 'Boot', 'EFI', '$WinREAgent']) if (inside(drive + d)) return no('windows');
    if (/^(pagefile|swapfile|hiberfil|dumpstack\.log)(\.sys|\.tmp)?$/i.test(P.basename(full)) && norm(P.dirname(full), platform) === norm(drive, platform)) return no('windows');
    for (const d of [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, 'C:\\Program Files', 'C:\\Program Files (x86)'].filter(Boolean)) if (inside(d) || holds(d)) return no('installed-app');
    const pd = env.ProgramData || 'C:\\ProgramData'; if (inside(pd) || holds(pd)) return no('app-data-shared');
  } else {
    for (const d of ['/bin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/root', '/run', '/sbin', '/sys', '/usr', '/var', '/System', '/Library', '/private', '/snap', '/nix']) if (inside(d) || holds(d)) return no('windows');
    for (const d of ['/opt', '/Applications']) if (inside(d) || holds(d)) return no('installed-app');
  }

  const home = ctx.home;
  if (home) {
    if (is(home) || holds(home)) return no('home');
    const users = P.dirname(home); if (inside(users) && !inside(home)) return no('other-user');
    for (const d of HOME_FOLDERS) if (is(P.join(home, d))) return no('home-folder');
    for (const d of SECRETS) if (inside(P.join(home, d)) || holds(P.join(home, d))) return no('secrets');
  }
  for (const d of ctx.protect || []) if (d && (inside(d) || holds(d))) return no('localdeck');
  // A program's own folder may hold chats, saves or settings: only parts known to be rebuildable may go.
  if (home && platform === 'win32' && inside(P.join(home, 'AppData', 'Local', 'Programs'))) return no('installed-app');
  if (home) {
    const rel = P.relative(home, full).split(P.sep); const own = /^(appdata|library)$/i.test(rel[0]) || rel[0].startsWith('.');
    if (inside(home) && own) { const parts = rel.map((_, i) => P.join(home, ...rel.slice(0, i + 1))); const how = parts.map((x) => explain(x)?.how); if (how.includes('clean')) return no('use-cleanup'); if (!how.includes('trash')) return no('app-data'); }
  }

  // Games, virtual disks and the like belong to a program that keeps track of them, on any drive.
  { const root = home && inside(home) ? home : P.parse(full).root; const segs = P.relative(root, full).split(P.sep); const how = segs.map((_, i) => explain(P.join(root, ...segs.slice(0, i + 1)))?.how); if (how.some((h) => ['app', 'uninstall', 'system'].includes(h))) return no('managed'); if (how.includes('clean')) return no('use-cleanup'); }

  // something is running from there: deleting it would break it half-way
  const running = (ctx.processes || []).find((x) => x.exe && P.isAbsolute(x.exe) && within(x.exe, full, platform));
  if (running) return no('in-use', { by: running.name });
  const svc = (ctx.services || []).find((s) => s.up && [s.project, s.cwd].some((d) => d && P.isAbsolute(d) && within(d, full, platform)));
  if (svc) return no('in-use', { by: svc.name || svc.id });

  const warnings = [];
  for (const pr of ctx.projects || []) {
    if (!within(pr.path, full, platform) && !(norm(pr.path, platform) === norm(full, platform))) continue;
    const g = pr.git || {};
    if (!g.isRepo) warnings.push({ code: 'project-no-git', x: pr.name });
    else if (!g.remote) warnings.push({ code: 'project-no-remote', x: pr.name });
    else if (g.changed || g.untracked || g.ahead) warnings.push({ code: 'project-unpushed', x: pr.name });
    else warnings.push({ code: 'project', x: pr.name });
  }
  // files a service lives on: its whole folder (stopped), or something inside it (a model it loads)
  const usedBy = (ctx.services || []).filter((s) => [s.project, s.cwd].some((d) => d && P.isAbsolute(d) && (within(d, full, platform) || within(full, d, platform))));
  for (const s of usedBy) warnings.push({ code: s.up ? 'service-running' : 'service-files', x: s.name || s.id });
  return { ok: true, path: full, warnings };
}
