// "What is taking up the space?" A scan keeps every folder and file above a
// size, so the page can drill down without reading the disk again, and compares
// with the scan before it to show what grew.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const MIN_DIR = 20 * 1048576;
export const MIN_FILE = 50 * 1048576;

// Portable scanner. (Windows uses a faster one, see sys.js; both return this shape.)
export async function scanNode(root, { minDir = MIN_DIR, minFile = MIN_FILE, onProgress = () => {}, cancelled = () => false } = {}) {
  const started = Date.now(); const nodes = []; const big = []; const kinds = {};
  let files = 0; let dirs = 0; let denied = 0; let bytes = 0; let tick = 0; const seen = new Set();
  const top = await fsp.lstat(root);
  async function walk(dir) {
    if (cancelled()) throw new Error('cancelled');
    let entries; try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { denied++; return [0, 0, 0]; }
    dirs++; let size = 0; let count = 0; let newest = 0;
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (process.platform !== 'win32') { try { if ((await fsp.lstat(full)).dev !== top.dev) continue; } catch { continue; } } // another disk mounted here
        const [s, c, n] = await walk(full); size += s; count += c; if (n > newest) newest = n;
      } else if (e.isFile()) {
        let st; try { st = await fsp.lstat(full); } catch { denied++; continue; }
        if (st.nlink > 1) { const k = `${st.dev}:${st.ino}`; if (seen.has(k)) continue; seen.add(k); }
        const b = process.platform === 'win32' || st.blocks == null ? st.size : Math.min(st.blocks * 512, Math.max(st.size, st.blocks * 512));
        size += b; bytes += b; count++; files++; if (st.mtimeMs > newest) newest = st.mtimeMs;
        const ext = path.extname(e.name).toLowerCase().slice(0, 12); const k = (kinds[ext] ||= [0, 0]); k[0] += b; k[1]++;
        if (b >= minFile) big.push([full, b, Math.round(st.mtimeMs)]);
        if (Date.now() - tick > 700) { tick = Date.now(); onProgress({ files, bytes, path: dir }); }
      }
    }
    if (size >= minDir || dir === root) nodes.push([dir, size, count, Math.round(newest)]);
    return [size, count, newest];
  }
  const [total] = await walk(root);
  return finish({ root, total, files, dirs, denied, online: 0, ms: Date.now() - started, nodes, big, kinds });
}

export function finish(s, now = new Date()) {
  s.big.sort((a, b) => b[1] - a[1]); s.big.length = Math.min(s.big.length, 3000);
  s.kinds = Object.fromEntries(Object.entries(s.kinds).sort((a, b) => b[1][0] - a[1][0]).slice(0, 60));
  return { ...s, at: now.toISOString() };
}

// Output of the Windows scanner: one tab-separated record per line.
export function parseScanLine(line, acc, onProgress = () => {}) {
  const c = line.split('\t');
  if (c[0] === 'D') acc.nodes.push([c[4], Number(c[1]), Number(c[2]), Number(c[3])]);
  else if (c[0] === 'F') acc.big.push([c[3], Number(c[1]), Number(c[2])]);
  else if (c[0] === 'E') acc.kinds[c[3] || ''] = [Number(c[1]), Number(c[2])];
  else if (c[0] === 'P') onProgress({ files: Number(c[1]), bytes: Number(c[2]), path: c[3] });
  else if (c[0] === 'S') Object.assign(acc, { total: Number(c[1]), files: Number(c[2]), dirs: Number(c[3]), denied: Number(c[4]), online: Number(c[5]), ms: Number(c[6]) });
}

const KINDS = {
  video: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'm4v', 'ts'], image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'raw', 'cr2', 'nef', 'psd', 'tif', 'tiff', 'bmp', 'svg'], audio: ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac', 'opus'],
  model: ['safetensors', 'gguf', 'ggml', 'ckpt', 'pt', 'pth', 'onnx', 'bin', 'h5', 'npz', 'npy'], archive: ['zip', '7z', 'rar', 'gz', 'tar', 'xz', 'iso', 'cab', 'whl', 'jar', 'zst'],
  installer: ['exe', 'msi', 'msix', 'appx', 'dmg', 'pkg', 'deb', 'rpm', 'apk'], vm: ['vhdx', 'vhd', 'vmdk', 'qcow2', 'vdi', 'avhdx', 'img'], library: ['dll', 'so', 'dylib', 'lib', 'pyd', 'sys', 'a'], document: ['pdf', 'docx', 'pptx', 'xlsx', 'doc', 'ppt', 'xls', 'txt', 'md', 'epub', 'csv'], game: ['pak', 'ucas', 'assets', 'bundle', 'vpk', 'rpf', 'wad', 'utoc'],
};
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, l]) => l.map((e) => [`.${e}`, k])));
export function byKind(kinds) {
  const out = {};
  for (const [ext, [b, n]] of Object.entries(kinds || {})) { const k = KIND_OF.get(ext) || 'other'; const o = (out[k] ||= { kind: k, bytes: 0, files: 0 }); o.bytes += b; o.files += n; }
  return Object.values(out).sort((a, b) => b.bytes - a.bytes);
}

// What a well-known folder or file is, and what to do about it.
// how: trash (fine to delete) | clean (use the cleanup page) | app (manage it in its
// own program) | uninstall | system (leave it) | look (yours: decide yourself)
const RULES = [
  [/[\\/]\$recycle\.bin$/i, 'recycle-bin', 'clean', 1], [/^[a-z]:[\\/](hiberfil)\.sys$/i, 'hibernate', 'system', 1], [/^[a-z]:[\\/](pagefile|swapfile)\.sys$/i, 'pagefile', 'system', 1],
  [/^[a-z]:[\\/]windows\.old$/i, 'windows-old', 'system', 1], [/[\\/]windows[\\/]winsxs$/i, 'winsxs', 'system', 1], [/[\\/]windows[\\/]installer$/i, 'win-installer', 'system', 1], [/^[a-z]:[\\/]windows$/i, 'windows', 'system', 1], [/[\\/]system volume information$/i, 'restore-points', 'system', 1],
  [/[\\/]pip[\\/]cache$/i, 'pip-cache', 'clean', 1], [/[\\/]\.cache[\\/]pip$/i, 'pip-cache', 'clean', 1], [/[\\/](npm-cache|\.npm)$/i, 'npm-cache', 'clean', 1], [/[\\/](uv[\\/]cache|\.cache[\\/]uv)$/i, 'uv-cache', 'clean', 1], [/[\\/]yarn[\\/]cache$/i, 'yarn-cache', 'clean', 1], [/[\\/]\.gradle[\\/]caches$/i, 'gradle-cache', 'clean', 1], [/[\\/]\.nuget[\\/]packages$/i, 'nuget', 'look', 1],
  [/[\\/]appdata[\\/]local[\\/]temp$/i, 'temp', 'clean', 1], [/[\\/]nvidia[\\/](dxcache|glcache)$/i, 'shader-cache', 'clean', 1], [/[\\/]crashdumps$/i, 'crash-dumps', 'clean', 1],
  [/[\\/]huggingface([\\/]hub)?$/i, 'hf-models', 'look', 1], [/[\\/]\.ollama[\\/]models$/i, 'ollama-models', 'app', 1], [/[\\/]docker[\\/]wsl/i, 'docker', 'app', 1], [/\.vhdx$/i, 'virtual-disk', 'app', 1], [/[\\/]bluestacks(_nxt)?$/i, 'bluestacks', 'app', 1],
  [/[\\/]steamapps[\\/]common[\\/][^\\/]+$/i, 'steam-game', 'app', 1], [/[\\/]steamapps[\\/](workshop|shadercache)$/i, 'steam-extra', 'app', 1], [/[\\/]epic games[\\/][^\\/]+$/i, 'epic-game', 'app', 1],
  [/[\\/]node_modules$/i, 'node-modules', 'trash', 1], [/[\\/](\.venv|venv)$/i, 'venv', 'trash', 1], [/[\\/]__pycache__$/i, 'py-cache', 'trash', 1], [/[\\/]\.git$/i, 'git-history', 'look', 1],
  [/[\\/](google[\\/]chrome|microsoft[\\/]edge|bravesoftware[\\/]brave-browser|mozilla[\\/]firefox)([\\/]user data)?$/i, 'browser-data', 'app', 1], [/[\\/]program files( \(x86\))?[\\/](?!(steam|epic games)$)[^\\/]+$/i, 'program', 'uninstall', 1], [/[\\/]programdata[\\/]package cache$/i, 'installer-cache', 'system', 1], [/[\\/]programdata[\\/][^\\/]+$/i, 'program-data', 'app', 1],
  [/[\\/]appdata[\\/]local[\\/]programs[\\/][^\\/]+$/i, 'program', 'uninstall', 1],
  // a program's own data: settings, chats, downloads it manages
  [/[\\/]appdata[\\/](local|locallow|roaming)[\\/](?!(google|microsoft|programs|packages|nvidia|temp|pip|npm-cache|uv|yarn|docker|huggingface|crashdumps)$)[^\\/]+$/i, 'app-folder', 'app', 1], [/[\\/]appdata[\\/]local[\\/](microsoft|google|packages)[\\/](?!chrome$|edge$|windows$)[^\\/]+$/i, 'app-folder', 'app', 1],
  [/[\\/]users[\\/][^\\/]+[\\/]\.(?!(cache|ollama|gradle|nuget|npm)$)[^\\/]+$/i, 'app-folder', 'app', 1],
  [/[\\/]downloads$/i, 'downloads', 'look', 0], [/[\\/](videos|movies)$/i, 'videos', 'look', 0], [/[\\/](pictures|photos)$/i, 'pictures', 'look', 0], [/[\\/](models?|weights|checkpoints)$/i, 'models', 'look', 0],
];
export function explain(p) {
  for (const [re, code, how, stop] of RULES) if (re.test(p)) return { code, how, stop: Boolean(stop) };
  return null;
}

// "cache" or "models" says little by itself: put the folder above in front
const VAGUE = /^(cache|caches|models?|common|wsl|disk|data|temp|tmp|bin|lib|files|content|output|outputs|downloads?|build|dist|hub|user data|node_modules|\.?venv|\.git)$/i;
export function nameOf(p, px) { const b = px.basename(p) || p; const up = px.basename(px.dirname(p)); return VAGUE.test(b) && up ? `${up} › ${b}` : b; }

const P = (scan) => (/^[a-z]:[\\/]/i.test(scan.root) ? path.win32 : path.posix);
export function index(scan) {
  if (scan.__idx) return scan.__idx;
  const px = P(scan); const kids = new Map(); const node = new Map();
  for (const n of scan.nodes) { node.set(n[0], n); if (n[0] !== scan.root) { const d = px.dirname(n[0]); if (!kids.has(d)) kids.set(d, []); kids.get(d).push({ path: n[0], bytes: n[1], files: n[2], newest: n[3], dir: true }); } }
  for (const f of scan.big) { const d = px.dirname(f[0]); if (!kids.has(d)) kids.set(d, []); kids.get(d).push({ path: f[0], bytes: f[1], newest: f[2], dir: false }); }
  for (const l of kids.values()) l.sort((a, b) => b.bytes - a.bytes);
  Object.defineProperty(scan, '__idx', { value: { node, kids }, enumerable: false, configurable: true });
  return scan.__idx;
}

// One folder: its big children, and the rest lumped together.
export function folder(scan, p = scan.root) {
  const { node, kids } = index(scan); const n = node.get(p); if (!n) return null;
  const list = (kids.get(p) || []).slice(0, 60).map((c) => ({ ...c, name: P(scan).basename(c.path), about: explain(c.path) }));
  const shown = list.reduce((a, c) => a + c.bytes, 0);
  return { path: p, parent: p === scan.root ? null : P(scan).dirname(p), bytes: n[1], files: n[2], newest: n[3], about: explain(p), children: list, restBytes: Math.max(0, n[1] - shown) };
}

// A handful of parts that say what fills the drive. The top folders, except
// that one holding most of the space is opened, since "Users" explains little.
export function diskParts(scan, { max = 5, share = 0.4 } = {}) {
  const { node, kids } = index(scan); const root = node.get(scan.root); if (!root || !root[1]) return [];
  const px = P(scan); let list = (kids.get(scan.root) || []).slice();
  for (let i = 0; i < 4; i++) {
    const big = list.find((x) => x.dir && !x.rest && x.bytes > root[1] * share && !explain(x.path)?.stop); const ch = big && (kids.get(big.path) || []).filter((c) => c.bytes >= big.bytes * 0.1);
    if (!ch?.length) break;
    const rest = big.bytes - ch.reduce((a, c) => a + c.bytes, 0);
    list = [...list.filter((x) => x !== big), ...ch, ...(rest > 0 ? [{ ...big, bytes: rest, rest: true }] : [])].sort((a, b) => b.bytes - a.bytes);
  }
  return list.sort((a, b) => b.bytes - a.bytes).slice(0, max).map((x) => ({ path: x.path, name: nameOf(x.path, px), gb: Math.round(x.bytes / 1073741824 * 10) / 10 }));
}

// The things that hold the space, not the folders on the way to them: keep
// opening the largest entry until it is something known, a file, or a folder
// whose size is spread over many small parts.
export function biggest(scan, max = 40) {
  const { node, kids } = index(scan); const r = node.get(scan.root); if (!r) return [];
  const open = [{ path: scan.root, bytes: r[1], files: r[2], newest: r[3], dir: true }]; const done = [];
  while (open.length && done.length + open.length < max * 3) {
    open.sort((a, b) => b.bytes - a.bytes); const cur = open.shift(); const about = explain(cur.path);
    const ch = cur.dir ? kids.get(cur.path) || [] : [];
    const parts = ch.filter((c) => c.bytes >= cur.bytes * 0.12);
    if (cur.path !== scan.root && (!cur.dir || about?.stop || !parts.length)) { done.push({ ...cur, about }); if (done.length >= max) break; continue; }
    if (!ch.length) continue;
    // open it; what is too small to stand alone stays as "the rest of this folder"
    open.push(...ch);
    const rest = cur.bytes - ch.reduce((a, c) => a + c.bytes, 0);
    if (rest > scan.total * 0.01 && cur.path !== scan.root) done.push({ path: cur.path, bytes: rest, dir: true, newest: cur.newest, rest: true, about });
  }
  const px = P(scan);
  return [...done, ...open].sort((a, b) => b.bytes - a.bytes).slice(0, max).map((x) => ({ ...x, name: nameOf(x.path, px), about: x.about === undefined ? explain(x.path) : x.about }));
}

// What grew since the previous scan, named at the most specific folder.
export function growth(scan, prev, { min = 300 * 1048576, max = 12 } = {}) {
  if (!prev) return [];
  const before = new Map(prev.nodes.map((n) => [n[0], n[1]])); const oldBig = new Map(prev.big.map((f) => [f[0], f[1]]));
  const { kids } = index(scan); const out = [];
  const diff = (c) => c.bytes - ((c.dir ? before : oldBig).get(c.path) ?? 0);
  const visit = (p, d) => {
    const ch = (kids.get(p) || []).map((c) => ({ ...c, grew: diff(c) })).filter((c) => c.grew >= min);
    const sum = ch.reduce((a, c) => a + c.grew, 0);
    if (p !== scan.root && d - sum >= min) out.push({ path: p, grew: d - sum, dir: true });
    for (const c of ch) { if (c.dir && !explain(c.path)?.stop) visit(c.path, c.grew); else out.push({ path: c.path, grew: c.grew, dir: c.dir }); }
  };
  visit(scan.root, scan.total - prev.total);
  return out.sort((a, b) => b.grew - a.grew).slice(0, max).map((x) => ({ ...x, name: nameOf(x.path, P(scan)), about: explain(x.path) }));
}

// Large files that look like copies of each other, and archives whose unpacked
// folder sits right next to them. sample(path) returns a short fingerprint.
export async function duplicates(scan, sample, { max = 25 } = {}) {
  const px = P(scan); const { node } = index(scan); const out = [];
  const dirs = new Map([...node.values()].map((n) => [n[0].toLowerCase(), n]));
  for (const f of scan.big) {
    const m = f[0].match(/^(.*)\.(zip|7z|rar|tar|tgz|tar\.gz)$/i); const d = m && dirs.get(m[1].toLowerCase());
    if (d && d[1] > f[1] * 0.5) out.push({ code: 'unpacked', bytes: f[1], keep: d[0], extra: [f[0]] });
  }
  const bySize = new Map(); for (const f of scan.big) { if (explain(f[0]) || /[\\/](windows|program files|program files \(x86\)|programdata)[\\/]/i.test(f[0])) continue; const k = bySize.get(f[1]) || []; k.push(f); bySize.set(f[1], k); }
  for (const [bytes, l] of bySize) {
    if (l.length < 2 || !bytes) continue; const by = new Map();
    for (const f of l.slice(0, 12)) { const h = await sample(f[0], bytes).catch(() => null); if (h) by.set(h, [...(by.get(h) || []), f]); }
    for (const g of by.values()) if (g.length > 1) { g.sort((a, b) => a[2] - b[2] || a[0].length - b[0].length); out.push({ code: 'same', bytes: bytes * (g.length - 1), keep: g[0][0], extra: g.slice(1).map((x) => x[0]) }); }
  }
  return out.sort((a, b) => b.bytes - a.bytes).slice(0, max).map((x) => ({ ...x, name: px.basename(x.keep) }));
}

// After something is deleted, take it out of the stored scan instead of rescanning.
export function forget(scan, p) {
  const px = P(scan); const low = (s) => (px === path.win32 ? s.toLowerCase() : s); const key = low(p); const pre = key + px.sep;
  const hit = scan.nodes.find((n) => low(n[0]) === key) || scan.big.find((f) => low(f[0]) === key); if (!hit) return scan;
  const bytes = hit[1]; const files = scan.nodes.includes(hit) ? hit[2] : 1;
  scan.nodes = scan.nodes.filter((n) => low(n[0]) !== key && !low(n[0]).startsWith(pre)); scan.big = scan.big.filter((f) => low(f[0]) !== key && !low(f[0]).startsWith(pre));
  for (const n of scan.nodes) if (key.startsWith(low(n[0]).replace(/[\\/]$/, '') + px.sep)) { n[1] -= bytes; n[2] -= files; }
  scan.total -= bytes; delete scan.__idx;
  return scan;
}
