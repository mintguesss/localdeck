// What is inside a project, on its page: a few numbers, its folders to fold open
// one after the other, its README, what it is written in and its commands.
import { $, S, api, bytes, dialog, html, raw, toast } from './app.js';
import { getLang, t } from './i18n.js';
import { icon } from './icons.js';
import { md, tidy } from './md.js';
import { ghOf } from './github.js';
import { projects, repoFor } from './projects.js';

const I = { ask: {}, d: {}, dir: {}, open: {}, read: {}, all: {}, more: {} }; const ROWS = 22; const HAN = /[\u4e00-\u9fff]/;
const STACK = { node: 'Node.js', deno: 'Deno', python: 'Python', notebook: 'Jupyter', rust: 'Rust', go: 'Go', java: 'Java', dotnet: '.NET', php: 'PHP', ruby: 'Ruby', elixir: 'Elixir', dart: 'Dart', cpp: 'C++', swift: 'Swift', godot: 'Godot', unreal: 'Unreal', nix: 'Nix', docker: 'Docker', static: 'HTML' };
export const stackOf = (p) => (p.stack || []).map((x) => STACK[x] || x);
const github = (p) => (p.git?.remote || '').match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/i)?.[1];

// One line on what it is: the owner's own words, the portfolio, what the project says about itself, GitHub
export function aboutP(p) {
  const a = p.about; if (a?.own) return a.zh; const sum = repoFor(p)?.summary || ''; const gh = ghOf(p)?.about || '';
  const en = getLang() === 'en'; const l = (en ? [a?.en, gh, sum] : [sum, a?.zh, gh]).filter(Boolean); return l.find((x) => HAN.test(x) !== en) || l[0] || '';
}
export const aboutText = (p) => aboutP(p) || (p.stack?.length ? t('in_made', { x: stackOf(p).slice(0, 2).join('、') }) : t('no_summary'));

// asked for when a project is opened, and once more when the address was opened before the list of projects was here
export const insideAsked = (p) => Boolean(I.ask[p.id]);
export async function insideLoad(p) {
  I.ask[p.id] = true; const r = await api(`/api/projects/inside?id=${encodeURIComponent(p.id)}`); if (!r.ok) { I.d[p.id] ||= { folder: null, langs: [], commands: [], packages: [] }; return projects(); }
  I.d[p.id] = r.data; I.dir[p.id] = { ...I.dir[p.id], '': r.data.folder }; projects(); for (const at of I.open[p.id] || []) folder(p, at);
}
async function folder(p, at) { const r = await api(`/api/projects/folder?id=${encodeURIComponent(p.id)}&at=${encodeURIComponent(at)}`); (I.dir[p.id] ||= {})[at] = r.ok ? r.data : { list: [], more: 0, bad: true }; projects(); hold(); }
// the page is drawn anew while a folder opens: the keyboard stays on it
const hold = () => { if (I.on != null && [document.body, null].includes(document.activeElement)) [...document.querySelectorAll('#pjTree [data-fdir]')].find((x) => x.dataset.fdir === I.on)?.focus({ preventScroll: true }); };

// ---------- a few numbers ----------
export function numbers(p) {
  const d = I.d[p.id]; const g = p.git || {}; const c = d?.git; const cell = (k, v, s = '') => (v ? html`<div><dt>${k}</dt><dd>${v}${s ? html` <small>${s}</small>` : ''}</dd></div>` : ''); const month = (x) => new Date(x).toLocaleDateString(document.documentElement.lang, { year: 'numeric', month: 'short' });
  return html`<dl class="in-n">${cell(t('in_lang'), d?.langs?.[0]?.name || stackOf(p)[0])}${cell(t('size'), p.size ? bytes(p.size.total) : '')}${cell(t('in_files'), d?.files ? `${d.files.toLocaleString()}${d.more ? '+' : ''}` : '')}${cell(t('in_commits'), c?.commits ? c.commits.toLocaleString() : '')}${cell(t('in_since'), c?.since ? month(c.since) : '')}${cell(t('in_branch'), g.branch, c?.branches?.length > 1 ? t('in_more', { n: c.branches.length - 1 }) : '')}${cell(t('in_version'), d?.version || c?.tag)}${cell(t('in_license'), d?.license)}</dl>`;
}

// ---------- folders ----------
const rank = (x) => (x.dir ? 0 : 2) + (x.ignored ? 1 : 0); const KIND = ['code', 'docs', 'test', 'web', 'script', 'ci', 'editor', 'readme', 'license', 'secret', 'agent', 'docker', 'pack', 'lock', 'setting', 'data', 'models', 'node_modules', 'venv', 'git', 'cache', 'build'];
function rows(p, at, files, depth = 0) {
  const f = I.dir[p.id]?.[at]; if (!f) return html`<li class="in-w" style="--d:${depth}"><span class="spin"></span></li>`; const all = at || I.all[p.id]; const l = [...f.list].sort((a, b) => rank(a) - rank(b)); const show = all ? l : l.slice(0, l.length > ROWS + 3 ? ROWS : l.length); const full = github(p); const root = p.path.replace(/\\/g, '/').replace(/^\//, '');
  if (!l.length) return html`<li class="in-w" style="--d:${depth}">${t(f.bad ? 'in_gone' : 'in_empty')}</li>`;
  return html`${show.map((x) => {
    const path = at ? `${at}/${x.name}` : x.name; const open = x.dir && I.open[p.id]?.has(path); const hit = files.filter((c) => c.path === path || c.path.startsWith(`${path}/`)).length; const what = KIND.includes(x.kind) ? t(`fk_${x.kind}`) : '';
    const body = html`<i class="in-c" aria-hidden="true"></i>${icon(x.dir ? 'folder' : 'file')}<b class="ellipsis">${x.name}</b>${hit ? html`<em title="${t('in_changed')}">${x.dir ? hit : '●'}</em>` : ''}<span class="ellipsis">${x.link ? t('in_link') : what}</span><small>${x.dir ? (x.bytes > 1e6 ? bytes(x.bytes) : x.n != null ? t('in_n', { n: x.n }) : '') : x.bytes == null ? '' : x.bytes < 1000 ? `${x.bytes} B` : bytes(x.bytes)}</small>`; const cls = `in-r ${x.dir ? 'dir' : ''} ${x.ignored ? 'off' : ''} ${open ? 'open' : ''}`; const st = raw(`style="--d:${depth}"`);
    const href = x.dir ? '' : S.here ? encodeURI(`vscode://file/${root}/${path}`) : full && !x.ignored && p.git?.branch ? `https://github.com/${full}/blob/${encodeURIComponent(p.git.branch)}/${path.split('/').map(encodeURIComponent).join('/')}` : '';
    return html`<li>${x.dir && !x.link ? html`<button type="button" class="${cls}" ${st} data-fdir="${path}" data-p="${p.id}" aria-expanded="${open}">${body}</button>` : href ? html`<a class="${cls}" ${st} href="${href}" ${S.here ? '' : raw('target="_blank" rel="noopener"')} title="${t(S.here ? 'in_code' : 'in_hub')}">${body}</a>` : html`<div class="${cls}" ${st}>${body}</div>`}${open ? html`<ul>${rows(p, path, files, depth + 1)}</ul>` : ''}</li>`;
  })}${show.length < l.length ? html`<li><button type="button" class="linkbtn in-m" data-fall="${p.id}">${t('in_rest', { n: l.length - show.length })}</button></li>` : ''}${f.more ? html`<li class="in-w" style="--d:${depth}">${t('and_more', { n: f.more })}</li>` : ''}`;
}
export const folders = (p, files = []) => html`<section class="d-s" id="pjTree"><h3>${t('in_folders')}</h3>${!I.d[p.id] ? html`<div class="load" style="min-height:14rem"></div>` : I.d[p.id].folder ? html`<ul class="in-t">${rows(p, '', files)}</ul>` : html`<p class="muted">${t('in_gone')}</p>`}</section>`;

// ---------- README ----------
export function readme(p) {
  const r = I.d[p.id]?.readme?.[getLang() === 'en' ? 'en' : 'zh']; if (!r) return ''; const open = I.read[p.id]; const s = tidy(r.text, p.name); if (!s) return ''; const long = s.length > 420 || s.split('\n').length > 10;
  return html`<section class="d-s" id="pjRead"><h3>${t('in_readme')} <span>${r.file}</span></h3><div class="md in-md ${long && !open ? 'shut' : ''}">${raw(md(s))}${r.cut && open ? html`<p class="faint">${t('in_cut')}</p>` : ''}</div>${long ? html`<button type="button" class="linkbtn" data-read="${p.id}" aria-expanded="${Boolean(open)}">${t(open ? 'in_less' : 'in_all')}</button>` : ''}</section>`;
}

// ---------- made with ----------
export function madeOf(p) {
  const d = I.d[p.id]; if (!d) return ''; const l = d.langs || []; const pc = (x) => `${Math.max(1, Math.round(x * 100))}%`; const rest = 1 - l.slice(0, 3).reduce((a, x) => a + x.share, 0); const all = I.more[p.id]; const pk = d.packages || []; const cut = all || pk.length <= 10 ? pk : pk.slice(0, 8);
  return html`${l.length ? html`<section class="d-s"><h3>${t('in_langs')}</h3><div class="mono">${l.slice(0, 3).map((x, i) => html`<i class="t${i}" style="flex:${x.share}"></i>`)}${rest > 0.005 ? html`<i class="tr" style="flex:${rest}"></i>` : ''}</div><ul class="in-l">${l.slice(0, 5).map((x, i) => html`<li><i class="${i < 3 ? `t${i}` : 'tr'}"></i>${x.name}<span>${pc(x.share)}</span></li>`)}</ul></section>` : ''}
    ${d.commands?.length ? html`<section class="d-s"><h3>${t('in_cmds')}</h3><ul class="in-k">${d.commands.slice(0, all ? 24 : 6).map((x) => html`<li><button type="button" data-ccopy="${x.run}" title="${x.does ? `${x.does}\n` : ''}${t('in_copy')}"><code>${x.run}</code></button></li>`)}</ul></section>` : ''}
    ${pk.length ? html`<section class="d-s"><h3>${t('in_pack')} <span>${pk.length}${d.dev ? ` + ${t('in_dev', { n: d.dev })}` : ''}</span></h3><p class="in-p">${cut.map((x) => html`<span>${x}</span>`)}</p></section>` : ''}${!all && (cut.length < pk.length || d.commands?.length > 6) ? html`<button type="button" class="linkbtn mt-xs" data-pall="${p.id}">${t('in_everything')}</button>` : ''}`;
}

// ---------- clicks; true when it was one of these ----------
export function insideClick(d) {
  const find = (id) => S.projects.find((x) => x.id === id);
  if (d.fdir != null) {
    const p = find(d.p); const o = (I.open[p.id] ||= new Set()); if (o.has(d.fdir)) o.delete(d.fdir); else { o.add(d.fdir); folder(p, d.fdir); } I.on = d.fdir; projects(); hold(); return true;
  }
  if (d.fall) { I.all[d.fall] = true; projects(); return true; } if (d.pall) { I.more[d.pall] = true; projects(); return true; }
  if (d.read) { const was = I.read[d.read]; I.read[d.read] = !was; projects(); if (was) $('#pjRead')?.scrollIntoView({ block: 'nearest' }); return true; }
  if (d.ccopy) { (navigator.clipboard?.writeText(d.ccopy) || Promise.reject(new Error('no clipboard'))).then(() => toast(t('copied')), () => toast(d.ccopy, 6000)); return true; }
  if (d.about) { say(find(d.about)); return true; } return false;
}
async function say(p) {
  let v = p.about?.own ? p.about.zh : aboutP(p) || ''; const said = dialog(html`<h3>${t('in_say_t', { x: p.name })}</h3><p class="muted">${t('in_say_s')}</p><input id="pjSay" maxlength="200" value="${v}" placeholder="${t('in_say_ph')}" aria-label="${t('in_say')}" autocomplete="off">`, [{ label: t('cancel'), value: '' }, ...(p.about?.own ? [{ label: t('in_say_back'), value: 'back' }] : []), { label: t('save'), value: 'ok', cls: 'primary' }]);
  const i = $('#pjSay'); i.oninput = () => { v = i.value; }; i.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); [...document.querySelectorAll('#dlg [data-i]')].at(-1).click(); } }; i.focus(); const k = await said; if (!k) return;
  const r = await api('/api/projects/about', { method: 'POST', body: { id: p.id, text: k === 'back' ? '' : v } }); if (!r.ok) return toast(`✕ ${r.data.error}`, 5000); const cur = S.projects.find((x) => x.id === p.id); if (cur) cur.about = r.data.about; toast(t('saved')); projects();
}
