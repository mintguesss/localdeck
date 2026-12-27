// Made-up AI tools, sessions and jobs for demo mode. Nothing is started: the
// "AI" is a script, and the copy of the project exists only on paper.
import fs from 'node:fs';
import path from 'node:path';
import { Jobs, limitsOf } from './agents/jobs.js';
import { AGENTS } from './agents/tools.js';
import { Outbox } from './agents/outbox.js';

const zh = (l) => /^zh/.test(l || '');
const FOUND = { claude: '2.1.353', codex: '0.98.0', grok: '1.4.2' };
export const demoToolList = (linked) => AGENTS.map((a) => ({ id: a.id, name: a.name, by: a.by, found: Boolean(FOUND[a.id]), from: FOUND[a.id] ? 'path' : null, version: FOUND[a.id] || null, signedIn: a.id === 'grok' ? null : FOUND[a.id] ? true : null, models: a.models, tests: a.tests, install: a.install.other, login: a.login, docs: a.docs, note: a.note || null, linked: linked[a.id] || { mcp: false, hooks: a.id === 'claude' ? null : false } }));

const PATCH = `diff --git a/src/routes/login.ts b/src/routes/login.ts
index 4b1a0c2..9d3e771 100644
--- a/src/routes/login.ts
+++ b/src/routes/login.ts
@@ -18,9 +18,12 @@ export async function login(req, res) {
   const user = await findUser(req.body.email);
   if (!user) return res.status(401).end();

-  const token = sign({ id: user.id });
-  res.cookie('session', token);
+  const token = sign({ id: user.id }, { expiresIn: '7d' });
+  res.cookie('session', token, {
+    httpOnly: true, sameSite: 'lax', secure: isHttps(req),
+  });
   return res.json({ ok: true });
 }
diff --git a/test/login.test.ts b/test/login.test.ts
index 0f3f1aa..77c1b20 100644
--- a/test/login.test.ts
+++ b/test/login.test.ts
@@ -31,3 +31,9 @@ test('wrong password is refused', async () => {
   const r = await post('/login', { email: 'a@b.c', password: 'nope' });
   assert.equal(r.status, 401);
 });
+
+test('the session cookie cannot be read by scripts', async () => {
+  const r = await post('/login', good);
+  assert.match(r.headers['set-cookie'], /HttpOnly/);
+});
`;
const T = {
  plan: { zh: '登入後的 cookie 沒有設定有效期限，也沒有擋住網頁程式讀取。瀏覽器一關就登出，而且比較容易被偷走。\n\n**打算這樣改**\n\n- `src/routes/login.ts`：登入憑證加上 7 天期限，cookie 加上 `httpOnly`、`sameSite` 和 `secure`。\n- `test/login.test.ts`：補一個測試，確認網頁程式讀不到 cookie。\n\n**要留意的**\n\n- 已經登入的人要重新登入一次。\n- 本機用 http 開發時不會加 `secure`，所以照樣能登入。改完登入一次，在瀏覽器的開發工具看 cookie 就能確認。', en: 'The cookie set at sign-in has no lifetime and can be read by scripts. People are signed out when the browser closes, and the cookie is easier to steal.\n\n**The plan**\n\n- `src/routes/login.ts`: give the token 7 days, and set `httpOnly`, `sameSite` and `secure` on the cookie.\n- `test/login.test.ts`: add a test that scripts cannot read it.\n\n**Worth knowing**\n\n- Everyone who is signed in has to do so once more.\n- On plain http, as in development, `secure` is left out, so signing in still works. To check, sign in once and look at the cookie in the browser tools.' },
  done: { zh: '登入的 cookie 現在保留 7 天，網頁程式讀不到，走 https 時只會用加密連線送出。也補了一個測試。\n\n我沒有執行測試，放進專案後請跑一次 `npm test`。', en: 'The sign-in cookie now lasts 7 days, scripts cannot read it, and over https it is only sent encrypted. A test covers it.\n\nI did not run the tests; run `npm test` once it is in the project.' },
  why: { zh: '**ComfyUI 停掉是因為顯存不夠。**\n\n14:02 它要再拿 2.4 GB，當時轉錄服務正在用 7.8 GB，剩下的不夠，程式就結束了。\n\n**先做這個**\n\n- 現在顯存夠了，可以直接啟動 ComfyUI。\n- 常在上課時段發生的話，把 ComfyUI 的峰值調到 9 GB，LocalDeck 就會先擋下來，不會讓它跑到一半才停。', en: '**ComfyUI stopped because the card ran out of memory.**\n\nAt 14:02 it asked for another 2.4 GB while the transcriber was using 7.8 GB. There was not enough left, and the program quit.\n\n**Do this first**\n\n- There is room now, so ComfyUI can simply be started.\n- If this keeps happening during lectures, set its peak to 9 GB. LocalDeck then holds it back instead of letting it fail halfway.' },
};
const WORDS = { todo: ['登入後要記住我，不要每次重開就登出', 'Stay signed in after the browser restarts'] };
const say = (k, lang) => T[k][zh(lang) ? 'zh' : 'en'];
const STEPS = [['look', 'cookie'], ['read', 'src/routes/login.ts'], ['read', 'src/lib/session.ts'], ['look', 'set-cookie'], ['read', 'test/login.test.ts']];

export function demoJobs({ stateDir, hub, onChange }) {
  const copies = { canCopy: async () => ({ ok: true, top: '/demo', head: 'demo' }), makeCopy: async () => ({ ok: true, dir: null, cwd: '/demo', top: '/demo', base: 'demo', carried: false }), changesOf: async (d, b, keep) => { fs.mkdirSync(keep, { recursive: true }); fs.writeFileSync(path.join(keep, 'changes.patch'), PATCH); return { ok: true, patch: PATCH, files: [{ path: 'src/routes/login.ts', plus: 4, minus: 2 }, { path: 'test/login.test.ts', plus: 6, minus: 0 }] }; }, putChanges: async () => ({ ok: true }), removeCopy: async () => ({ ok: true }) };
  const askImpl = ({ mode, prompt, onEvent }) => { let halt = false; const lang = /繁體中文/.test(prompt) ? 'zh-TW' : 'en'; const l = mode === 'change' ? [['read', 'src/routes/login.ts'], ['edit', 'src/routes/login.ts'], ['edit', 'test/login.test.ts']] : STEPS; const t0 = Date.now(); return { stop: () => { halt = true; }, promise: (async () => { for (const [kind, what] of l) { await new Promise((r) => setTimeout(r, 900)); if (halt) return { state: 'stopped', answer: '', error: '', session: null, ms: Date.now() - t0 }; onEvent({ type: 'step', kind, tool: kind, what }); } await new Promise((r) => setTimeout(r, 900)); return { state: 'done', answer: say(mode === 'change' ? 'done' : /<log>/.test(prompt) ? 'why' : 'plan', lang), error: '', session: null, ms: Date.now() - t0 }; })() }; };
  const j = new Jobs({ toolbox: { find: () => ({ file: 'demo', pre: [] }), list: [] }, stateDir, workDir: stateDir, limits: () => limitsOf(hub.config.agents), askImpl, copies, onChange }); const now = Date.now(); const at = (m) => new Date(now - m * 60000).toISOString(); const lang = 'zh-TW';
  const look = (ai, m, k, steps = STEPS) => ({ ai, model: '', state: 'done', at: at(m), ranAt: at(m), endedAt: at(m - 2), ms: 64000, steps: steps.map(([kind, what], i) => ({ kind, tool: kind, what, at: now - m * 60000 + i * 4000 })), answer: say(k, lang), error: '', session: null }); const pr = (name) => { const p = hub.projects.find((x) => x.name === name); return p && { id: p.id, name: p.name, path: p.path }; };
  const add = (o) => { const x = { id: Math.random().toString(16).slice(2, 14).padEnd(12, '0'), ref: null, task: o.title, prompt: o.title, plan: true, canChange: true, lang, from: 'ui', change: null, decision: null, seen: false, rev: 1, ...o }; j.map.set(x.id, x); return x; };
  const wait = setInterval(() => { if (!hub.projects?.length) return; clearInterval(wait);
    add({ words: 'todo', kind: 'todo', code: 'jb_todo', title: WORDS.todo[0], project: pr('side-webapp'), at: at(26), look: look('claude', 26, 'plan') });
    add({ words: 'why', kind: 'service', code: 'jb_service', title: 'ComfyUI', project: null, plan: false, canChange: false, at: at(190), look: look('codex', 190, 'why', [['other', 'localdeck_service_log'], ['other', 'localdeck_gpu']]), seen: true });
    onChange(null); }, 300); wait.unref?.();
  // the prepared jobs follow the language of whoever is looking
  j.speak = (l) => { hub.demoLang = l; hub.outbox.speak?.(); for (const x of j.map.values()) { if (x.words) x.lang = l; if (x.words === 'todo') { x.title = x.task = WORDS.todo[zh(l) ? 0 : 1]; x.look.answer = say('plan', l); if (x.change?.state === 'done') x.change.answer = say('done', l); } if (x.words === 'why') x.look.answer = say('why', l); } };
  return j;
}
// conversations, what waits for them, and a limit that is nearly used up
const TALK = { d1: ['修好匯出按鈕', 'Fix the export button'], d2: ['API 改用新的資料表', 'Move the API to the new table'], d3: ['整理 shell 別名', 'Tidy up the shell aliases'], d4: ['字幕時間軸對不上', 'Subtitles drift out of sync'], d5: ['首頁改版', 'New front page'], d6: ['匯入舊筆記', 'Import the old notes'] };
const WAITING = [
  ['d5', '手機上選單會蓋住標題，改成點了才展開。改完在 375 寬的畫面看一次。', 'On phones the menu covers the title. Open it only on a tap, and check it at 375 wide.', 40],
  ['d5', '頁尾的年份改成自動帶今年。', 'Let the footer show the current year by itself.', 38],
  ['d3', '把沒用到的別名列出來，先不要刪。', 'List the aliases nobody uses. Do not delete them yet.', 12],
];
const SAID = ['時間軸已經對上了。\n\n問題在 `server/export.py`：每段字幕都用四捨五入後的秒數往下加，越後面差越多。現在改成每段都從原始時間算。\n\n補了一個一小時長的測試，最後一句的誤差從 3.8 秒變成 0。', 'The subtitles line up now.\n\nThe cause was in `server/export.py`: every line was added to a rounded time, so the error grew. Each line is now worked out from the original time.\n\nA test with one hour of speech covers it. The last line was 3.8 seconds off and is now exact.'];
const word = (hub, l) => l[zh(hub.demoLang) ? 0 : 1];
export function demoSessionList(hub) {
  const id = (n) => hub.projects?.find((p) => p.name === n)?.id || null; const now = Date.now(); const m = 60000;
  return [['d1', 'claude', 'waiting', 'ok', 'desktop', 3, 'side-webapp'], ['d2', 'claude', 'busy', null, 'terminal', 6, 'notes-api'], ['d5', 'claude', 'idle', null, 'VS Code', 95, 'side-webapp'], ['d3', 'codex', 'idle', null, 'terminal', 900, 'dotfiles']].map(([key, ai, state, needs, where, ago, folder]) => ({ key, ai, title: word(hub, TALK[key]), state, needs, where, since: now - ago * m, startedAt: now - (ago + 50) * m, project: id(folder), folder, job: null, own: false, hand: true, linked: key !== 'd3', go: { how: 'link', app: '#ai', web: null } }));
}
export const demoRecentList = (hub) => [['d4', 200, 'lecture-transcriber'], ['d6', 2900, 'notes-api']].map(([key, ago, folder]) => ({ key, ai: 'claude', title: word(hub, TALK[key]), state: 'closed', needs: null, where: 'desktop', since: Date.now() - ago * 60000, startedAt: null, project: hub.projects?.find((p) => p.name === folder)?.id || null, folder, cwd: '/demo', job: null, go: { how: 'link', app: '#ai', web: null } }));
export function demoQuota(hub) {
  const until = Date.now() + 96 * 60000; const week = Date.now() + 3.4 * 86400000; const v = () => (limitsOf(hub.config.agents).stopAt > 84 ? { state: 'ok' } : { state: 'wait', until, why: '5h' });
  return { verdict: v, check: async () => v(), learn() {}, block() {}, free() {}, all: () => ({ claude: { ...v(), windows: [{ id: '5h', used: 84, resetsAt: until }, { id: 'week', used: 46, resetsAt: week }], at: Date.now() } }) };
}
export function demoOutbox({ stateDir, hub, onChange }) {
  const askImpl = ({ onEvent }) => { let halt = false; return { stop: () => { halt = true; }, promise: (async () => { for (const [kind, what] of [['look', 'menu'], ['read', 'src/ui/menu.ts'], ['edit', 'src/ui/menu.ts']]) { await new Promise((r) => setTimeout(r, 1100)); if (halt) return { state: 'stopped', answer: '', error: '', session: null }; onEvent({ type: 'step', kind, tool: kind, what }); } await new Promise((r) => setTimeout(r, 900)); return { state: 'done', answer: word(hub, ['改好了。這是示範，沒有真的動到任何檔案。', 'Done. This is a demo; no file was touched.']), error: '', session: null }; })() }; };
  const b = new Outbox({ stateDir, workDir: stateDir, toolbox: { find: () => ({ file: 'demo', pre: [] }) }, book: { raw: (k) => demoSessionList(hub).find((s) => s.key === k) || null }, quota: hub.aiQuota, askImpl, exists: () => true, onChange }); b.wayFor = () => ({ way: 'resume' }); b.linkedTo = (k) => k !== 'd3' || null; const now = Date.now();
  const make = (x) => b.items.push({ id: Math.random().toString(16).slice(2, 14).padEnd(12, '0'), ai: 'claude', fresh: false, cwd: '/demo', where: 'desktop', auto: true, can: 'edit', lang: 'en', state: 'waiting', at: new Date(now).toISOString(), ...x });
  for (const [key, a, e, ago] of WAITING) make({ key, words: [a, e], at: new Date(now - ago * 60000).toISOString() }); make({ key: 'd4', words: ['字幕越後面越慢，找出原因修好。', 'The subtitles get later and later. Find out why and fix it.'], state: 'done', way: 'resume', endedAt: now - 170 * 60000, said: SAID });
  b.speak = () => { for (const x of b.items) { if (x.words) x.text = word(hub, x.words); if (x.said) x.answer = word(hub, x.said); if (x.key) x.title = word(hub, TALK[x.key] || [x.title, x.title]); } }; b.speak(); return b;
}
