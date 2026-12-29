// What is inside a project, on its page: a few numbers as pictures, its folders
// drawn as folders to walk through, its README, what it is written in and its commands.
import { $, S, api, bytes, dialog, html, raw, toast } from './app.js';
import { getLang, t } from './i18n.js';
import { icon } from './icons.js';
import { COVERS, cover, coverOf } from './covers.js';
import { hill } from './draw.js';
import { folioOf } from './folio.js';
import { md, tidy } from './md.js';
import { ghOf } from './github.js';
import { projects, repoFor } from './projects.js';

const I = { ask: {}, d: {}, dir: {}, at: {}, all: {}, more: {} }; const MOST = 60; const HAN = /[\u4e00-\u9fff]/;
const STACK = { node: 'Node.js', deno: 'Deno', python: 'Python', notebook: 'Jupyter', rust: 'Rust', go: 'Go', java: 'Java', dotnet: '.NET', php: 'PHP', ruby: 'Ruby', elixir: 'Elixir', dart: 'Dart', cpp: 'C++', swift: 'Swift', godot: 'Godot', unreal: 'Unreal', nix: 'Nix', docker: 'Docker', static: 'HTML' };
export const stackOf = (p) => (p.stack || []).map((x) => STACK[x] || x);
const github = (p) => (p.git?.remote || '').match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/i)?.[1];

// One line on what it is: the owner's own words, the portfolio, what the project says about itself, GitHub
export function aboutP(p) {
  const a = p.about; if (a?.own) return a.zh; const sum = repoFor(p)?.summary || ''; const gh = ghOf(p)?.about || '';
  const en = getLang() === 'en'; const l = (en ? [a?.en, gh, sum] : [sum, a?.zh, gh]).filter(Boolean); return l.find((x) => HAN.test(x) !== en) || l[0] || '';
}
export const aboutText = (p) => aboutP(p) || (p.stack?.length ? t('in_made', { x: stackOf(p).slice(0, 2).join('、') }) : t('no_summary'));

// its cover: what to draw comes from every line there is about it
const wordsOf = (p) => (p.about?.own ? p.about.zh : [p.about?.zh, p.about?.en !== p.about?.zh && p.about?.en, repoFor(p)?.summary].filter(Boolean).join(' ')); const coverArgs = (p) => ({ id: p.id, name: p.name, about: wordsOf(p), stack: p.stack || [], pick: p.about?.cover, w: folioOf(p) });
export const coverP = (p, cls = '') => cover(coverArgs(p), cls);

// asked for when a project is opened, and once more when the address was opened before the list of projects was here
export const insideAsked = (p) => Boolean(I.ask[p.id]);
export async function insideLoad(p) {
  I.ask[p.id] = true; const r = await api(`/api/projects/inside?id=${encodeURIComponent(p.id)}`); if (!r.ok) { I.d[p.id] ||= { folder: null, langs: [], commands: [], packages: [] }; return projects(); }
  I.d[p.id] = r.data; I.dir[p.id] = { ...I.dir[p.id], '': r.data.folder }; projects(); if (I.at[p.id]) folder(p, I.at[p.id]);
}
async function folder(p, at) { const r = await api(`/api/projects/folder?id=${encodeURIComponent(p.id)}&at=${encodeURIComponent(at)}`); (I.dir[p.id] ||= {})[at] = r.ok ? r.data : { list: [], more: 0, bad: true }; projects(); hold(); }
// the page is drawn anew while a folder opens: the keyboard stays on it
const hold = () => { if (I.on != null && [document.body, null].includes(document.activeElement)) [...document.querySelectorAll('#pjTree .fld-p [data-fdir]')].find((x) => x.dataset.fdir === I.on)?.focus({ preventScroll: true }); };

// ---------- a few numbers, as pictures ----------
const RING = 2 * Math.PI * 21; const pc = (x) => `${Math.max(1, Math.round(x * 100))}%`;
function ring(parts) { let at = 0; const l = parts.map((v, i) => { const s = `<circle cx="26" cy="26" r="21" class="r${Math.min(i, 3)}" stroke-dasharray="${Math.max(0.5, v * RING - 2).toFixed(1)} ${RING.toFixed(1)}" stroke-dashoffset="${(-at * RING).toFixed(1)}"/>`; at += v; return s; }); return raw(`<svg class="gx-r" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="21" class="rb"/>${l.join('')}</svg>`); }
export function glance(p) {
  const d = I.d[p.id]; const c = d?.git; const l = (d?.langs || []).slice(0, 3); const s = p.size; const big = s ? Object.entries(s.totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]) : []; const top = (d?.langs?.[0]?.name) || stackOf(p)[0]; const it = (pic, b, small) => html`<li>${pic}<div><b>${b}</b>${small ? html`<small>${small}</small>` : ''}</div></li>`; const month = (x) => new Date(x).toLocaleDateString(document.documentElement.lang, { year: 'numeric', month: 'short' });
  return html`<ul class="gx">${top ? it(l.length ? ring(l.map((x) => x.share)) : html`<span class="gx-i">${icon('code')}</span>`, top, l.length ? pc(l[0].share) : '') : ''}${s?.total ? it(ring(big.slice(0, 3).map(([, v]) => v / s.total)), bytes(s.total), big[0] && big[0][1] > s.total * 0.4 ? t('gl_most', { x: t(`cat_${big[0][0]}`) }) : d?.files ? t('gl_files', { n: d.files.toLocaleString() }) : '') : ''}${p.weeks?.some(Boolean) || c?.commits ? it(p.weeks?.some(Boolean) ? raw(`<svg class="gx-w" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true"><path d="${hill(p.weeks, 120, 42, Math.max(4, ...p.weeks))}"/></svg>`) : html`<span class="gx-i">${icon('clock')}</span>`, t('gl_commits', { n: (c?.commits || p.weeks.reduce((a, x) => a + x, 0)).toLocaleString() }), c?.since ? t('gl_since', { x: month(c.since) }) : '') : ''}</ul>`;
}
const facts = (p) => { const d = I.d[p.id]; const n = d?.git?.branches?.length; return [d?.version || d?.git?.tag, d?.license, p.git?.branch && `${p.git.branch}${n > 1 ? ` ${t('in_more', { n: n - 1 })}` : ''}`].filter(Boolean); };

// ---------- folders, drawn as folders ----------
const KIND = ['code', 'docs', 'test', 'web', 'script', 'ci', 'editor', 'readme', 'license', 'secret', 'agent', 'docker', 'pack', 'lock', 'setting', 'data', 'models', 'node_modules', 'venv', 'git', 'cache', 'build']; const kindText = (x) => (x.link ? t('in_link') : KIND.includes(x.kind) ? t(`fk_${x.kind}`) : '');
const SIGN = { code: 'code', docs: 'list', test: 'check', web: 'image', script: 'terminal', ci: 'branch', editor: 'edit', data: 'disk', models: 'chip', node_modules: 'plus', venv: 'plus', git: 'clock', cache: 'broom', build: 'gear' }; const HUE = { web: 1, docs: 1, test: 1, script: 1, data: 1, models: 1 };
const inner = (name) => icon(name).s.replace('<svg class="ico "', '<svg x="35" y="37" width="26" height="26" class="fld-g"');
const folderPic = (x) => raw(`<svg class="fld-f" viewBox="0 0 96 78" aria-hidden="true"><path class="f1" d="M5 15q0-7 7-7h22q4 0 6 3l4 5h40q7 0 7 7v42q0 7-7 7H12q-7 0-7-7Z"/>${x.n === 0 ? '' : `<rect class="f3" x="15" y="${x.n > 3 ? 17 : 21}" width="66" height="30" rx="3" opacity=".55"/>${x.n > 3 ? '<rect class="f3" x="12" y="22" width="72" height="30" rx="3"/>' : ''}`}<path class="f2" d="M5 34q0-6 6-6h74q6 0 6 6v31q0 7-7 7H12q-7 0-7-7Z"/>${SIGN[x.kind] ? inner(SIGN[x.kind]) : ''}</svg>`);
const ext = (n) => { const m = /\.([a-z0-9]{1,5})$/i.exec(n); return m ? m[1].toUpperCase() : ''; };
const filePic = (x) => raw(`<svg class="fld-s" viewBox="0 0 60 78" aria-hidden="true"><path class="f1" d="M5 10q0-6 6-6h28l16 16v48q0 6-6 6H11q-6 0-6-6Z"/><path class="f2" d="M39 4l16 16H43q-4 0-4-4Z"/>${['readme', 'docs', 'license', 'agent'].includes(x.kind) ? '<path class="l2" stroke-width="3.5" d="M15 34h30M15 43h30M15 52h18"/>' : `<text x="30" y="52" text-anchor="middle">${ext(x.name).replace(/[^A-Z0-9]/g, '')}</text>`}</svg>`);
const quiet = (x, at) => x.ignored || (!at && (x.name.startsWith('.') || ['lock', 'setting', 'license'].includes(x.kind)));
export function folders(p, files = []) {
  const d = I.d[p.id]; const at = I.at[p.id] || ''; const f = d && I.dir[p.id]?.[at]; const parts = at.split('/').filter(Boolean); const full = github(p); const root = p.path.replace(/\\/g, '/').replace(/^\//, '');
  const step = (path, name, last) => html`<button type="button" data-fdir="${path}" data-p="${p.id}" ${last ? raw('aria-current="true"') : ''}>${name}</button>`; const head = html`<nav class="fld-p" aria-label="${t('in_folders')}">${step('', html`${icon('folder')}${p.name}`, !at)}${parts.map((x, i) => html`<i aria-hidden="true"></i>${step(parts.slice(0, i + 1).join('/'), x, i === parts.length - 1)}`)}</nav>`;
  if (!d || (d.folder && !f)) return html`<section class="d-s" id="pjTree">${head}<div class="load" style="min-height:16rem"></div></section>`; if (!f || f.bad || !f.list.length) return html`<section class="d-s" id="pjTree">${head}<p class="muted">${t(!f || f.bad ? 'in_gone' : 'in_empty')}</p></section>`;
  const of = (x) => { const path = at ? `${at}/${x.name}` : x.name; return { ...x, path, hit: files.filter((c) => c.path === path || c.path.startsWith(`${path}/`)).length }; }; const l = f.list.map(of); const key = `${p.id}/${at}`; const seen = l.filter((x) => x.hit || !quiet(x, at)); const main = (seen.length ? seen : l).slice(0, MOST); const show = I.all[key] ? [...main, ...l.filter((x) => !main.includes(x))] : main;
  const tile = (x) => {
    const what = kindText(x); const much = x.dir ? (x.bytes > 1e6 ? bytes(x.bytes) : x.n != null ? t('in_n', { n: x.n }) : '') : x.bytes == null ? '' : x.bytes < 1000 ? `${x.bytes} B` : bytes(x.bytes);
    const body = html`<span class="fld-i">${x.dir ? folderPic(x) : filePic(x)}${x.hit ? html`<em title="${t('in_changed')}">${x.dir ? x.hit : ''}</em>` : ''}</span><b>${x.name.split(/(?<=.[._-])/).map((s, i) => html`${i ? raw('<wbr>') : ''}${s}`)}</b>${x.dir && what ? html`<small>${what}</small>` : ''}`; const tip = [x.name, what, much].filter(Boolean).join(' · '); const cls = `fld ${x.dir ? 'dir' : ''} ${x.ignored ? 'off' : ''}`; const hue = x.dir ? HUE[x.kind] || 0 : 0;
    const href = x.dir ? '' : S.here ? encodeURI(`vscode://file/${root}/${x.path}`) : full && !x.ignored && p.git?.branch ? `https://github.com/${full}/blob/${encodeURIComponent(p.git.branch)}/${x.path.split('/').map(encodeURIComponent).join('/')}` : '';
    return html`<li>${x.dir && !x.link ? html`<button type="button" class="${cls}" data-h="${hue}" title="${tip}" data-fdir="${x.path}" data-p="${p.id}">${body}</button>` : href ? html`<a class="${cls}" data-h="${hue}" href="${href}" title="${tip} · ${t(S.here ? 'in_code' : 'in_hub')}" ${S.here ? '' : raw('target="_blank" rel="noopener"')}>${body}</a>` : html`<div class="${cls}" data-h="${hue}" title="${tip}">${body}</div>`}</li>`;
  };
  return html`<section class="d-s" id="pjTree">${head}<ul class="flds">${show.map(tile)}</ul>${show.length < l.length || I.all[key] ? html`<button type="button" class="linkbtn mt-xs" data-fall="${key}">${t(I.all[key] ? 'in_less' : at ? 'in_rest' : 'in_quiet', { n: l.length - show.length })}</button>` : ''}${f.more && I.all[key] ? html`<p class="faint">${t('and_more', { n: f.more })}</p>` : ''}</section>`;
}

// ---------- README ----------
export function readme(p) {
  const r = I.d[p.id]?.readme?.[getLang() === 'en' ? 'en' : 'zh']; const s = r && tidy(r.text, p.name); if (!s) return '';
  return html`<section class="d-s" id="pjRead"><div class="md in-md">${raw(md(s))}${r.cut ? html`<p class="faint">${t('in_cut')}</p>` : ''}</div></section>`;
}

// ---------- made with ----------
export function madeOf(p) {
  const d = I.d[p.id]; if (!d) return ''; const l = d.langs || []; const fa = facts(p); const rest = 1 - l.slice(0, 3).reduce((a, x) => a + x.share, 0); const all = I.more[p.id]; const pk = d.packages || []; const cut = all || pk.length <= 10 ? pk : pk.slice(0, 8);
  return html`${fa.length ? html`<section class="d-s"><h3>${t('in_facts')}</h3><p class="in-p">${fa.map((x) => html`<span>${x}</span>`)}</p></section>` : ''}${l.length ? html`<section class="d-s"><h3>${t('in_langs')}</h3><div class="mono">${l.slice(0, 3).map((x, i) => html`<i class="t${i}" style="flex:${x.share}"></i>`)}${rest > 0.005 ? html`<i class="tr" style="flex:${rest}"></i>` : ''}</div><ul class="in-l">${l.slice(0, 5).map((x, i) => html`<li><i class="${i < 3 ? `t${i}` : 'tr'}"></i>${x.name}<span>${pc(x.share)}</span></li>`)}</ul></section>` : ''}
    ${d.commands?.length ? html`<section class="d-s"><h3>${t('in_cmds')}</h3><ul class="in-k">${d.commands.slice(0, all ? 24 : 6).map((x) => html`<li><button type="button" data-ccopy="${x.run}" title="${x.does ? `${x.does}\n` : ''}${t('in_copy')}"><code>${x.run}</code></button></li>`)}</ul></section>` : ''}
    ${pk.length ? html`<section class="d-s"><h3>${t('in_pack')} <span>${pk.length}${d.dev ? ` + ${t('in_dev', { n: d.dev })}` : ''}</span></h3><p class="in-p">${cut.map((x) => html`<span>${x}</span>`)}</p></section>` : ''}${!all && (cut.length < pk.length || d.commands?.length > 6) ? html`<button type="button" class="linkbtn mt-xs" data-pall="${p.id}">${t('in_everything')}</button>` : ''}`;
}

// ---------- clicks; true when it was one of these ----------
export function insideClick(d) {
  const find = (id) => S.projects.find((x) => x.id === id);
  if (d.fdir != null) {
    const p = find(d.p); I.at[p.id] = I.on = d.fdir; if (d.fdir) folder(p, d.fdir); projects(); hold(); return true;
  }
  if (d.fall) { I.all[d.fall] = !I.all[d.fall]; projects(); return true; } if (d.pall) { I.more[d.pall] = true; projects(); return true; }
  if (d.ccopy) { (navigator.clipboard?.writeText(d.ccopy) || Promise.reject(new Error('no clipboard'))).then(() => toast(t('copied')), () => toast(d.ccopy, 6000)); return true; }
  if (d.about) { say(find(d.about)); return true; } return false;
}
async function say(p) {
  let v = p.about?.own ? p.about.zh : aboutP(p) || ''; const first = v; const had = p.about?.cover || ''; let pick = had; const args = coverArgs(p); const auto = coverOf({ ...args, cover: '' }); const said = dialog(html`<h3>${t('in_say_t', { x: p.name })}</h3><p class="muted">${t('in_say_s')}</p><input id="pjSay" maxlength="200" value="${v}" placeholder="${t('in_say_ph')}" aria-label="${t('in_say')}" autocomplete="off"><h4 class="cvr-t">${t('cv_pick')}</h4><div class="cvr-l" id="pjCover" role="radiogroup" aria-label="${t('cv_pick')}"><button type="button" role="radio" aria-checked="${!had}" data-cover="" title="${t('cv_auto')}">${cover({ ...args, pick: '' })}<span>${t('cv_auto')}</span></button>${COVERS.filter((k) => k !== auto || args.w?.picture).map((k) => html`<button type="button" role="radio" aria-checked="${k === had}" data-cover="${k}" aria-label="${k}">${cover({ ...args, pick: k })}</button>`)}</div>`, [{ label: t('cancel'), value: '' }, ...(p.about?.own ? [{ label: t('in_say_back'), value: 'back' }] : []), { label: t('save'), value: 'ok', cls: 'primary' }]);
  const i = $('#pjSay'); i.oninput = () => { v = i.value; }; i.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); [...document.querySelectorAll('#dlg [data-i]')].at(-1).click(); } }; i.focus(); $('#pjCover').onclick = (e) => { const b = e.target.closest('[data-cover]'); if (!b) return; pick = b.dataset.cover; for (const x of $('#pjCover').children) x.setAttribute('aria-checked', String(x === b)); }; const k = await said; if (!k) return;
  const r = await api('/api/projects/about', { method: 'POST', body: { id: p.id, ...(k === 'back' ? { text: '' } : v !== first ? { text: v } : {}), ...(pick !== had ? { cover: pick } : {}) } }); if (!r.ok) return toast(`✕ ${r.data.error}`, 5000); const cur = S.projects.find((x) => x.id === p.id); if (cur) cur.about = r.data.about; toast(t('saved')); projects();
}
