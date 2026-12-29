// One plain sentence on what a service is, so a name nobody remembers explains
// itself. The owner's own words come first (`about` in the service); otherwise
// what the project says about itself, or a few words for well-known programs.
import fs from 'node:fs';
import path from 'node:path';

const KNOWN = [
  [/ollama/i, '在這台電腦上跑語言模型，給其他程式用', 'Runs language models on this computer for other programs'],
  [/comfy/i, '用節點接流程的 AI 產圖工具', 'Makes images with AI, step by step in a graph'],
  [/open.?webui/i, '跟本機語言模型聊天的網頁', 'A web page to chat with local language models'],
  [/lm.?studio/i, '下載並執行語言模型的程式', 'Downloads and runs language models'],
  [/jellyfin|plex|emby/i, '在家裡播放自己的影片和音樂', 'Plays your own films and music at home'],
  [/home.?assistant/i, '控制家裡的智慧裝置', 'Controls the smart devices at home'],
  [/immich/i, '自己保管的相簿，會備份手機照片', 'Your own photo library, with phone backup'],
  [/syncthing/i, '讓幾台裝置的資料夾保持一樣', 'Keeps folders the same on several devices'],
  [/pi.?hole|adguard/i, '替整個網路擋廣告', 'Blocks ads for the whole network'],
  [/postgres|mysql|mariadb|mongo/i, '存資料用的資料庫，給其他程式用', 'A database other programs keep their data in'],
  [/redis|valkey/i, '放暫存資料的地方，給其他程式用', 'Short-term storage for other programs'],
  [/nginx|caddy|traefik/i, '把網址轉到對應的服務', 'Sends web addresses to the right service'],
  [/^localdeck$/i, '你現在看的這個儀表板', 'The dashboard you are looking at'],
];
const read = (f, n = 6000) => { try { const h = fs.openSync(f, 'r'); try { const b = Buffer.alloc(n); return b.toString('utf8', 0, fs.readSync(h, b, 0, n, 0)); } finally { fs.closeSync(h); } } catch { return ''; } };
export const short = (s, max = 90) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); const one = x.match(/^(?:.{6,}?[。！？]|.{12,}?[.!?](?=\s|$))/)?.[0] || x; return (one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one).replace(/[。.]$/, ''); };
// the first line of a README that is a sentence: no headings, pictures, badges, tables or lists
export function firstLine(text) {
  let code = false; for (const l of String(text).replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (/^\s*```/.test(l)) { code = !code; continue; } if (code || /^\s*(#|!|\||[-*+] |\d+\. |-{3,}|={3,}|\[!|\[?!\[)/.test(l)) continue;
    const x = l.replace(/<[^>]+>/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>]/g, '').trim(); if (x.length < ((x.match(/[\u4e00-\u9fff]/g) || []).length > 3 ? 6 : 12) || /^(english|繁體中文|简体中文|日本語)\b.{0,40}$/i.test(x) || /^[\s·|/•-]*$/.test(x) || /^[\s·|/•-]*((english|繁體中文|繁体中文|简体中文|簡體中文|中文|日本語|한국어|español|français|deutsch|русский|português)[\s·|/•-]*){2,}$/i.test(x)) continue; return short(x);
  } return '';
}
const seen = new Map(); // folder → { at, v }
// a plain web page says it in its head
const headLine = (h) => short((h.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']{4,})/i)?.[1] || h.match(/<title[^>]*>([^<]{3,})/i)?.[1] || '').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' '));
export function aboutProject(dir, now = Date.now()) {
  if (!dir) return null; const old = seen.get(dir); if (old && now - old.at < 30 * 60000) return old.v; let pkg = ''; try { pkg = JSON.parse(read(path.join(dir, 'package.json'), 200000)).description || ''; } catch { /* none, or not JSON */ } pkg ||= read(path.join(dir, 'pyproject.toml'), 20000).match(/^description\s*=\s*["'](.+?)["']\s*$/m)?.[1] || '';
  const zh = ['README.zh-TW.md', 'README.zh.md', 'README_zh.md'].map((f) => firstLine(read(path.join(dir, f)))).find(Boolean) || ''; const main = firstLine(read(path.join(dir, 'README.md'))); const cjk = /[\u4e00-\u9fff]/.test(main);
  const v = { zh: zh || (cjk ? main : '') || short(pkg) || main, en: short(pkg) || main || zh }; if (!v.zh && !v.en) v.zh = v.en = headLine(read(path.join(dir, 'index.html'), 8000)); const out = v.zh || v.en ? v : null; seen.set(dir, { at: now, v: out }); return out;
}
export function aboutOf(s) {
  if (s.about) return { zh: s.about, en: s.aboutEn || s.about }; // aboutEn: the demo speaks both languages
  const k = KNOWN.find(([re]) => re.test(s.id) || re.test(s.name || '')); if (k) return { zh: k[1], en: k[2] }; return aboutProject(s.project);
}
