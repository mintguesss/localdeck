// Made-up insides of the demo's projects, in the shape inside.js gives for real ones.
import { kindOf } from './inside.js';

const DAY = 86400000; const ago = (d) => new Date(Date.now() - d * DAY).toISOString(); const GB = 1e9;
export const ABOUT = {
  'lecture-transcriber': ['把上課錄音變成逐字稿和重點，全部在自己的電腦上跑', 'Turns lecture recordings into transcripts and notes, all on your own computer'],
  ComfyUI: ['用節點接流程的 AI 產圖工具', 'Makes images with AI, step by step in a graph'],
  'side-webapp': ['給小店用的預約網站：客人自己選時間，前一天會收到提醒', 'Bookings for small shops: customers pick a time and get a reminder the day before'],
  'notes-api': ['存筆記的地方，網站和手機都從這裡拿', 'Where the notes are kept, for the website and the phone'],
  'old-experiment': ['問自己的筆記：把舊筆記丟進去，用問的找回來', 'Ask your own notes: put the old ones in and find them again by asking'],
  dotfiles: ['換電腦時一次裝好 shell、編輯器和快捷鍵', 'Sets up the shell, the editor and the shortcuts on a new computer'],
};
// a folder is an object, a file its size
const TREE = {
  'lecture-transcriber': { '.git': {}, '.venv': { Lib: {}, Scripts: {}, 'pyvenv.cfg': 180 }, data: { 'week-01.wav': 48e6, 'week-02.wav': 51e6 }, docs: { 'export.md': 3100, 'setup.md': 5200 }, models: { 'whisper-large-v3': {}, 'speaker.onnx': 28e6 }, server: { 'app.py': 9800, 'diarize.py': 7200, 'export.py': 6400, 'summary.py': 5100, notes: { 'outline.py': 3300, 'prompt.md': 1700 } }, tests: { 'test_export.py': 2900, 'test_summary.py': 2100 }, web: { 'index.html': 4100, 'labels.css': 1900, 'player.js': 8700 }, '.env': 210, '.gitignore': 160, Dockerfile: 720, LICENSE: 1070, 'README.md': 6100, 'requirements.txt': 420 },
  'side-webapp': { '.git': {}, '.github': { workflows: { 'ci.yml': 900 } }, app: { booking: { 'page.tsx': 5200, 'times.ts': 2700 }, pricing: { 'page.tsx': 4400 }, 'layout.tsx': 1800, 'page.tsx': 3900 }, components: { 'Calendar.tsx': 6900, 'Footer.tsx': 1400, 'Price.tsx': 2300 }, dist: { 'index.html': 2200, assets: {} }, lib: { 'copy.ts': 2600, 'mail.ts': 3200, 'stripe.ts': 4100 }, node_modules: { react: {}, stripe: {}, vite: {} }, public: { 'favicon.svg': 640, 'shop.jpg': 182000 }, tests: { 'times.test.ts': 2400 }, '.env.example': 240, '.gitignore': 120, 'CLAUDE.md': 2400, 'package-lock.json': 214000, 'package.json': 1300, 'README.md': 3800, 'tsconfig.json': 610 },
  'notes-api': { '.git': {}, api: { 'notes.go': 7100, 'tags.go': 3900 }, store: { 'sqlite.go': 6200, 'schema.sql': 1500 }, '.gitignore': 90, Dockerfile: 480, 'go.mod': 310, 'go.sum': 5200, 'main.go': 2100, 'README.md': 2300 },
};
const WHAT = {
  'lecture-transcriber': { version: '0.9.2', license: 'MIT', files: 148, langs: [['Python', .74], ['JavaScript', .15], ['HTML', .07], ['CSS', .04]], commits: 212, since: 260, branches: ['main', 'speaker-labels'], tag: 'v0.9.2', packages: ['fastapi', 'faster-whisper', 'uvicorn', 'numpy', 'soundfile', 'anthropic'], commands: [['make run', 'uvicorn server.app:app'], ['make test', '']] },
  'side-webapp': { version: '1.4.0', license: 'MIT', files: 96, langs: [['TypeScript', .86], ['CSS', .11], ['HTML', .03]], commits: 134, since: 120, branches: ['main', 'yearly-plan'], tag: 'v1.4.0', packages: ['react', 'react-dom', 'stripe', 'zod', 'date-fns'], dev: 9, commands: [['npm run dev', 'vite'], ['npm run build', 'tsc && vite build'], ['npm test', 'vitest run']] },
  'notes-api': { version: '', license: 'MIT', files: 23, langs: [['Go', .93], ['SQL', .07]], commits: 58, since: 300, branches: ['main'], tag: 'v0.3.1', packages: [], commands: [] },
};
const TOP = { 'lecture-transcriber': { models: 9.8 * GB, '.venv': 3.9 * GB, data: 0.4 * GB }, 'side-webapp': { node_modules: 0.9 * GB, dist: 0.2 * GB } };
const plain = (p) => ({ '.git': {}, src: { [`main.${p.stack?.[0] === 'python' ? 'py' : 'sh'}`]: 3200 }, 'README.md': 900 });
const IGNORED = new Set(['.git', '.venv', 'node_modules', 'dist', 'data', 'models', '.env']);
const README = (p) => { const [zh, en] = ABOUT[p.name] || [p.name, p.name]; const more = p.name === 'side-webapp' ? ['## 怎麼跑\n\n1. `npm install`\n2. 把 `.env.example` 複製成 `.env`，填上測試用的付款設定\n3. `npm run dev`\n\n## 裡面有什麼\n\n- **app**：每個頁面，預約和價目\n- **components**：日曆、頁尾這些共用的部分\n- **lib**：寄信、付款、文案\n\n## 還沒做的\n\n- 年繳方案\n- 店家自己的休假日', '## Running it\n\n1. `npm install`\n2. Copy `.env.example` to `.env` and fill in the test payment settings\n3. `npm run dev`\n\n## What is inside\n\n- **app**: the pages, bookings and prices\n- **components**: the calendar, the footer and other shared parts\n- **lib**: mail, payments, texts\n\n## Not done yet\n\n- The yearly plan\n- Days off set by the shop'] : ['## 怎麼跑\n\n看 `docs` 裡的 `setup.md`。', '## Running it\n\nSee `setup.md` in `docs`.']; return { zh: { file: 'README.zh-TW.md', text: `# ${p.name}\n\n${zh}。\n\n${more[0]}`, cut: false }, en: { file: 'README.md', text: `# ${p.name}\n\n${en}.\n\n${more[1]}`, cut: false } }; };

export function demoFolder(p, at = '') {
  let t = TREE[p.name] || plain(p); for (const k of String(at).split('/').filter(Boolean)) { t = Object.hasOwn(t, k) ? t[k] : null; if (!t || typeof t !== 'object') return null; }
  const list = Object.entries(t).map(([name, v], i) => { const dir = typeof v === 'object'; const x = { name, dir, kind: kindOf(name, dir) }; if (dir) { x.n = Object.keys(v).length || 12; const b = !at && TOP[p.name]?.[name]; if (b) x.bytes = b; } else { x.bytes = v; x.at = ago(1 + i * 2.3); } if (IGNORED.has(name)) x.ignored = true; return x; });
  return { at, list: list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)), more: 0 };
}
export function demoInside(p) {
  const w = WHAT[p.name] || { version: '', license: '', files: 12, langs: [[p.stack?.[0] === 'python' ? 'Python' : 'Shell', 1]], commits: 20, since: 400, branches: ['main'], tag: '', packages: [], commands: [] };
  return { folder: demoFolder(p), readme: README(p), version: w.version, license: w.license, commands: w.commands.map(([run, does]) => ({ run, does })), packages: w.packages, dev: w.dev || 0, files: w.files, more: false, langs: w.langs.map(([name, share]) => ({ name, share })), git: { commits: w.commits, since: ago(w.since), branches: w.branches, tag: w.tag } };
}
