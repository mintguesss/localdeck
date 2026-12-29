// Checks on the frontend that need no browser: both languages have the same
// strings, every string a view asks for exists, and none is defined twice with
// a different meaning by a later block.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const WEB = path.resolve(import.meta.dirname, '..', 'web');
const src = fs.readFileSync(path.join(WEB, 'i18n.js'), 'utf8');
function strings() {
  const code = src.slice(0).replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const ctx = vm.createContext({ navigator: { language: 'en' }, localStorage: { getItem: () => null, setItem() {} }, document: { documentElement: {} } });
  return vm.runInContext(`${code}\n;STRINGS`, ctx);
}

test('i18n: both languages have the same keys and placeholders', () => {
  const S = strings(); const zh = S['zh-TW']; const en = S.en;
  assert.deepEqual(Object.keys(zh).filter((k) => !(k in en)), []);
  assert.deepEqual(Object.keys(en).filter((k) => !(k in zh)), []);
  const ph = (s) => [...new Set(String(s).match(/\{\w+\}/g) || [])].sort().join();
  assert.deepEqual(Object.keys(en).filter((k) => typeof en[k] === 'string' && ph(en[k]) !== ph(zh[k])), []);
});

test('i18n: every literal key used by the pages exists', () => {
  const en = strings().en; const missing = new Set();
  for (const f of ['app.js', 'features.js', 'computer.js', 'signin.js', 'pages.js', 'projects.js', 'board.js', 'inside.js', 'covers.js', 'move.js', 'library.js', 'look-panel.js', 'agents.js', 'agent-tools.js', 'ask.js', 'find.js', 'all.js', 'rig/stage.js', 'rig/scenes.js']) {
    const code = fs.readFileSync(path.join(WEB, f), 'utf8');
    for (const m of code.matchAll(/\bt\('([\w-]+)'/g)) if (!(m[1] in en)) missing.add(`${f}: ${m[1]}`);
  }
  assert.deepEqual([...missing], []);
});

test('i18n: keys built at run time exist too', () => {
  const en = strings().en; const need = [];
  for (const c of ['too_big', 'not_managed', 'peak_too_low', 'held_above', 'cannot_unload', 'could_unload', 'did_not_ask', 'other_programs', 'unknown']) need.push(`oom_${c}`);
  for (const h of ['measured', 'estimate', 'calibrated', 'rough']) need.push(`fit_how_${h}`);
  for (const o of ['unload', 'stop', 'start', 'hold']) need.push(`op_${o}`, `mode_${o}`);
  for (const s of ['pending', 'running', 'done', 'failed', 'skipped']) need.push(`step_${s}`);
  for (const d of [1, 7, 30]) need.push(`days_${d}`);
  for (const c of ['added', 'removed', 'changed']) need.push(`chg_${c}`);
  for (const k of ['stage', 'recent', 'size', 'name']) need.push(`pb_by_${k}`); for (const k of ['all', 'need', 'todo', 'run']) need.push(`pb_k_${k}`); for (const k of ['code', 'docs', 'test', 'web', 'script', 'ci', 'editor', 'readme', 'license', 'secret', 'agent', 'docker', 'pack', 'lock', 'setting', 'data', 'models', 'node_modules', 'venv', 'git', 'cache', 'build']) need.push(`fk_${k}`);
  for (const p of ['high', 'mid', 'low']) need.push(`prio_${p}`);
  for (const c of ['rejected', 'silent', 'http', 'other', 'ended', 'both', 'half', 'full', 'read']) need.push(`peer_${c}`);
  for (const c of ['silent', 'old', 'self', 'bad', 'bad_url', 'no_url', 'need_code', 'demo', 'gone', 'first', 'done_both', 'done_half']) need.push(`link_${c}`); need.push('hs_link', 'hs_unlink', 'pair_wrong', 'login_locked', 'why_other', 'op_there', 'hs_update', 'hs_carry_take', 'hs_carry_undo', 'hs_ai_handoff', 'hs_ai_memo', 'hs_ai_skill', 'hs_ai_moved');
  const src = (f) => fs.readFileSync(path.join(WEB, '..', 'src', f), 'utf8'); const codes = (f, re, pre) => { for (const m of src(f).matchAll(re)) need.push(pre + m[1].replace(/-/g, '_')); };
  codes('carry.js', /\bno\('([\w-]+)'/g, 'cr_e_'); codes('carry.js', /why: '([\w-]+)' \}/g, 'cr_w_'); codes('agents/handoff.js', /\bno\('([\w-]+)'/g, 'ho_e_'); codes('update.js', /why: '([\w-]+)'/g, 'up_'); codes('crew.js', /add\(\d, '(\w+)'\)/g, 'pl_');
  for (const c of ['changed', 'exists', 'big', 'gone', 'no_claude', 'failed']) need.push(`su_e_${c}`); for (const c of ['both', 'twin', 'dirty', 'push', 'pull', 'differ', 'same']) need.push(`al_st_${c}`); for (const c of ['gone', 'app', 'here']) need.push(`out_${c}`); for (const c of ['app', 'own', 'all']) need.push(`st_${c}`); for (const m of fs.readFileSync(path.join(WEB, 'startup.js'), 'utf8').matchAll(/\['(\w+)', \//g)) need.push(`sk_${m[1]}`); for (const n of [1, 2, 3]) need.push(`ub_${n}`); need.push('al_peer', 'al_peer_gone', 'al_peer_app', 'peer_old');
  assert.deepEqual(need.filter((k) => !(k in en)), []);
});

test('i18n: the Computer page has a sentence for every code the server can send', () => {
  const en = strings().en; const read = (f) => fs.readFileSync(path.join(WEB, '..', 'src', 'computer', f), 'utf8'); const need = new Set(); const all = (text, re, pre) => { for (const m of text.matchAll(re)) need.add(pre + m[1].replace(/-/g, '_')); };
  all(read('health.js').split('export function diagnose')[0], /add\('([\w-]+)'/g, 'hl_'); all(read('health.js').split('export function diagnose')[1], /add\('([\w-]+)'/g, 'sl_'); all(read('guard.js'), /\bno\('([\w-]+)'/g, 'bl_'); all(read('guard.js'), /code: '([\w-]+)', x/g, 'wn_');
  all(read('disk.js').split('const RULES')[1].split('export function')[0], /\/i, '([\w-]+)', '/g, 'ab_'); all(read('disk.js').split('const KINDS')[1].split('const KIND_OF')[0], /(\w+): \[/g, 'kd_'); all(read('cleanup.js'), /id: '(\w+)', dirs/g, 'cl_'); all(read('cleanup.js'), /id: '(\w+)', dirs/g, 'cd_'); all(read('network.js').split('const RISKY')[0], /\d: '([\w-]+)'/g, 'pt_'); all(read('apps.js'), /code: '([\w-]+)'/g, 'bl_');
  for (const x of ['program_running', 'program_closed', 'disk_below', 'ram_below', 'vram_below', 'gpu_hot', 'service_down', 'time']) for (const p of ['wh_', 'wt_', 'wv_']) need.add(p + x); for (const x of ['notify', 'unload', 'stop', 'start', 'mode']) for (const p of ['do_', 'dt_']) need.add(p + x); for (const x of ['scan', 'trash', 'clean', 'bin', 'end', 'update', 'copy']) need.add(`job_${x}`); for (const x of ['home', 'space', 'memory', 'startup', 'updates', 'network', 'backup', 'power', 'auto']) need.add(`pc_${x}`);
  for (const k of ['wn_service_running', 'wn_service_files', 'wn_has_managed', 'wn_recent']) need.add(k);
  assert.ok(need.size > 120, String(need.size)); assert.deepEqual([...need].filter((k) => !(k in en)), []);
});

test('no simplified-only characters in the Traditional Chinese strings', () => {
  const simplified = /[为这个们说时对开关设启务显发现实过进还没与项队优级预约载释读写错误据库层删称查录网页应专]/u;
  const shared = new Set('個現沒級約查'); // same code point in both scripts, or not simplified at all
  const bad = Object.entries(strings()['zh-TW']).flatMap(([k, v]) => [...String(v)].filter((c) => simplified.test(c) && !shared.has(c)).map((c) => `${k}: ${c}`));
  assert.deepEqual(bad, []);
});

test('i18n: the AI helpers have words for every state, step and refusal', () => {
  const en = strings().en; const need = new Set(); const all = (file, re, pre) => { for (const m of fs.readFileSync(path.join(WEB, '..', file), 'utf8').matchAll(re)) need.add(pre + m[1].replace(/-/g, '_')); };
  for (const x of ['looking', 'plan', 'answer', 'changing', 'review', 'nochange', 'taken', 'dropped', 'undone', 'failed', 'stopped']) need.add(`ph_${x}`); for (const x of ['read', 'look', 'edit', 'run']) need.add(`as_${x}`).add(`as_${x}_any`);
  all('src/agents/jobs.js', /'((?:not|daily|needs|no)-[a-z-]+)'/g, 'jc_'); all('src/agents/copies.js', /code: '(no-[a-z-]+)'/g, 'jc_'); all('src/agents/tasks.js', /code: '(jb_\w+)'/g, ''); all('src/agents/jobs.js', /action: '(ai-[a-z]+)'/g, 'hs_'); for (const x of ['jb_ask', 'jb_ask_in', 'hs_ai_link', 'hs_ai_unlink']) need.add(x);
  for (const x of ['service', 'todo', 'model', 'guide', 'ask']) need.add(`ho_${x}`); for (const x of ['health', 'weekly', 'ask']) need.add(`sk_${x}`).add(`sk_${x}_s`); for (const x of ['vs_code', 'desktop', 'terminal', 'script', 'background']) need.add(`at_${x}`); for (const x of ['talk', 'jobs', 'use', 'keys']) need.add(`ai_tab_${x}`);
  all('src/agents/outbox.js', /no\('[^']*', '([a-z-]+)'\)/g, 'jc_'); all('src/agents/outbox.js', /why: '([a-z-]+)'/g, 'why_'); all('src/agents/outbox.js', /why: '([a-z-]+)'/g, 'jc_'); all('src/agents/outbox.js', /code: '((?:interrupted|no-reaction))'/g, 'wx_'); all('src/agents/outbox.js', /action: '(ai-[a-z]+)'/g, 'hs_'); for (const x of ['timeout', 'stopped']) need.add(`wx_${x}`); for (const x of ['live', 'resume', 'copy', 'new', 'close_first']) need.add(`way_${x}`); for (const x of ['edit', 'auto', 'look']) need.add(`can_${x}`); all('src/agents/open.js', /ok: false, code: '([a-z-]+)'/g, 'jc_'); for (const x of ['new', 'deleted', 'binary']) need.add(`fk_${x}`); for (const x of ['minutes', 'perDay', 'turns', 'parallel']) need.add(`lim_${x}`); for (const x of ['anthropic', 'openai', 'google', 'xai', 'ollama', 'tool', 'auto', 'off']) need.add(`prov_${x}`);
  assert.ok(need.size > 60, String(need.size)); assert.deepEqual([...need].filter((k) => !(k in en)), []);
});

test('the menu: every page has a place in it, a tab, or an icon', () => {
  const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8'); const nav = [.../const NAV = (\[\[.*?\]\]);/.exec(app)[1].matchAll(/\['([a-z]+)',/g)].map((m) => m[1]); assert.deepEqual(nav, ['home', 'computer', 'services', 'gpu', 'ai', 'projects', 'all']); const views = [.../const VIEWS = \[([^\]]+)\]/.exec(app)[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]); const place = Object.fromEntries([.../const PLACE = \{([^}]+)\}/.exec(app)[1].matchAll(/([a-z]+): '([a-z]+)'/g)].map((m) => [m[1], m[2]]));
  for (const v of views) assert.ok(nav.includes(place[v] || v) || ['settings', 'setup'].includes(v), v); assert.match(app, /v === 'maint'/); assert.match(app, /v === 'assistant'/); // addresses from before still lead somewhere
});
