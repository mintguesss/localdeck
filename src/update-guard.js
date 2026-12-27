// Runs before anything else when LocalDeck starts, and needs nothing but Node:
// a new version that does not get to its feet three times in a row is taken
// back, so a computer nobody is near does not stay without LocalDeck. The note
// is written by the update (update.js) and lies in .git, where no page, backup
// or configuration touches it.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TRIES = 3; const fileOf = (root) => path.join(root, '.git', 'localdeck-update.json');
export function readNote(root) { try { const n = JSON.parse(fs.readFileSync(fileOf(root), 'utf8')); return n && typeof n === 'object' ? n : null; } catch { return null; } }
export function writeNote(root, n) { try { fs.writeFileSync(fileOf(root), JSON.stringify(n)); return true; } catch { return false; } }

export function guard(root, { say = console.log, git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }).trim(), packages = npmCi } = {}) {
  const n = readNote(root); if (!n || n.up || !n.from || !n.to) return null;
  n.starts = (Number(n.starts) || 0) + 1; if (n.starts <= TRIES) { writeNote(root, n); return null; }
  try {
    if (git('rev-parse', 'HEAD') !== n.to) { writeNote(root, { ...n, up: true }); return null; } // somebody has been here since
    const lock = () => { try { return fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'); } catch { return ''; } }; const before = lock();
    git('reset', '--keep', n.from); if (lock() !== before && fs.existsSync(path.join(root, 'node_modules'))) packages(root); // --keep: never over changes of the owner's
    const back = { ...n, up: true, back: true, backAt: new Date().toISOString(), bad: [...new Set([...(n.bad || []), n.to])].slice(-20) }; writeNote(root, back); say(`the new version did not start ${TRIES} times; back to ${n.from.slice(0, 7)}`); return back;
  } catch (e) { say(`could not go back to the last version: ${String(e.message).split('\n')[0]}`); return null; }
}
function npmCi(root) {
  const dir = path.dirname(process.execPath); const cli = [path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((f) => fs.existsSync(f)); if (!cli) return;
  try { execFileSync(process.execPath, [cli, 'ci', '--omit=dev', '--no-fund', '--no-audit'], { cwd: root, windowsHide: true, timeout: 300000, stdio: 'ignore' }); } catch { /* the packages of the newer version may still do */ }
}
