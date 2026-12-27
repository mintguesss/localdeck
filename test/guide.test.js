// What a service is for, the breaks it had, and the guide: every step it names is there in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FILM_IDS, film } from '../web/movies.js';
import { STRINGS } from '../web/i18n.js';
import { GROUPS, TOPICS, onTab, tabOf, topicOf, topicOn } from '../web/topics.js';
import { aboutOf, aboutProject, firstLine, short } from '../src/about.js';

const web = (f) => fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
test('what a service is for: own words first, then known programs, then the project itself', () => {
  assert.deepEqual(aboutOf({ id: 'x', about: 'Records when the internet drops', project: '/nowhere' }), { zh: 'Records when the internet drops', en: 'Records when the internet drops' }); assert.match(aboutOf({ id: 'ollama' }).en, /language models/); assert.match(aboutOf({ id: 'a', name: 'ComfyUI' }).zh, /產圖/); assert.equal(aboutOf({ id: 'mystery' }), null); assert.equal(aboutOf({ id: 'mystery', project: path.join(os.tmpdir(), 'ld-not-there') }), null);
  assert.equal(firstLine('# App\n\n<p align="center"><img src="x.png"></p>\n[![ci](a)](b)\n| a | b |\n\n**Turns lectures into notes.** And more after that.\n'), 'Turns lectures into notes'); assert.equal(firstLine('# 標題\n\n```\nnpm install something here\n```\n把上課錄音變成逐字稿。還有別的。'), '把上課錄音變成逐字稿'); assert.equal(firstLine('# Only a title\n\n- a list item that is long\n'), ''); assert.equal(short('x'.repeat(200)).length, 90);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-about-')); try { fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ description: 'A small tool. It does things.' })); fs.writeFileSync(path.join(d, 'README.zh-TW.md'), '# 工具\n\n一個很小很好用的工具，什麼都能做。\n'); assert.deepEqual(aboutProject(d), { zh: '一個很小很好用的工具，什麼都能做', en: 'A small tool' }); fs.writeFileSync(path.join(d, 'package.json'), '{ broken'); assert.equal(aboutProject(d).en, 'A small tool', 'kept for a while'); assert.equal(aboutProject(d, Date.now() + 3600000).en, '一個很小很好用的工具，什麼都能做'); } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('the guide: every topic has its words in both languages, a film, and points at something that exists', () => {
  const words = web('i18n.js'); const twice = (k) => assert.equal((words.match(new RegExp(`^  ${k}: `, 'gm')) || []).length, 2, k); const all = ['index.html', ...fs.readdirSync(new URL('../web/', import.meta.url)).filter((f) => f.endsWith('.js') && !['guide.js', 'tour.js', 'topics.js', 'movies.js'].includes(f)), ...fs.readdirSync(new URL('../web/rig/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `rig/${f}`)].map(web).join('\n');
  assert.equal(TOPICS.length, 19); assert.deepEqual([...FILM_IDS].sort(), TOPICS.map((x) => x.id).sort()); for (const g of GROUPS) twice(`gd_g_${g}`); assert.ok(TOPICS.every((x) => GROUPS[x.g]));
  for (const x of TOPICS) {
    for (const k of [`gd_${x.id}`, `gd_${x.id}_w`, ...x.tour.map((_, i) => `gd_${x.id}_${i + 1}`), ...Array.from({ length: x.more || 0 }, (_, i) => `gd_${x.id}_x${i + 1}`)]) twice(k); for (const k of [`gd_${x.id}_${x.tour.length + 1}`, `gd_${x.id}_x${(x.more || 0) + 1}`]) assert.ok(!new RegExp(`^  ${k}: `, 'm').test(words), `${k} never shows`);
    for (const l of Object.keys(STRINGS)) x.tour.forEach((_, i) => assert.match(STRINGS[l][`gd_${x.id}_${i + 1}`], /^[^|]{2,60}\|[^|]{4,}$/, `${l} ${x.id} ${i + 1}: a title and a text`));
    // every id, class and data name a step looks for is written somewhere in the page
    for (const [, sel = ''] of x.tour) for (const [, a, b, c] of sel.matchAll(/#([\w-]+)|\.([\w-]+)|\[(data-[\w-]+)/g)) assert.ok(a ? all.includes(`id="${a}"`) || all.includes(`.id = '${a}'`) : all.includes(b || c), `${x.id}: ${a || b || c}`);
  }
  for (const [, id] of all.matchAll(/howBtn\('(\w+)'\)/g)) assert.ok(TOPICS.some((x) => x.id === id), id); for (const [, k] of words.matchAll(/^  (gd_\w+|bq_\w+|sv_\w+|tw_\w+): /gm)) twice(k);
});

test('a guide for every page in the menu, and steps that fit the style and what is there', () => {
  const app = web('app.js'); const pages = [...new Set(TOPICS.filter((x) => x.page).map((x) => x.page))]; assert.deepEqual(pages.sort(), ['ai', 'all', 'computer', 'gpu', 'overview', 'projects', 'services']); for (const p of pages) assert.equal(topicOn(p)?.page, p); assert.equal(topicOn('folio').id, 'p_projects'); assert.equal(topicOn('models').id, 'p_projects'); assert.equal(topicOn('settings'), null); assert.match(app, /id="pgHow"/);
  for (const x of TOPICS) { for (const style of ['rig', 'glass']) if (x.page) assert.ok(x.tour.filter(([, , , when]) => !when || when === 'project' || when === style).length >= 3, `${x.id} ${style}: enough is left without any of the extras`); for (const [page = '', , , when = ''] of x.tour) { assert.ok(['', 'rig', 'glass', 'repo', 'project', 'tab', '?'].includes(when), `${x.id} ${when}`); if (page.startsWith('folio')) assert.equal(when, 'repo'); if (page === 'projects/*') assert.equal(when, 'project'); } }
});

test('a guide opened on a tab is about that tab, and every step has a way out', () => {
  assert.equal(topicOn('all', 'all/files').id, 'files'); assert.equal(topicOn('all', 'all/batch').id, 'batch'); assert.equal(topicOn('all', 'all').id, 'p_all'); assert.equal(topicOn('all').id, 'p_all'); assert.equal(topicOn('computer', 'computer/power').id, 'p_computer');
  assert.ok(onTab('computer/power', 'computer/power')); assert.ok(!onTab('computer/power', 'computer/space')); assert.ok(onTab('', 'all/files')); assert.ok(onTab('projects/*', 'projects/abc')); assert.ok(!onTab('projects/*', 'ai'));
  const pc = topicOf('p_computer'); for (const tab of ['computer/power', 'computer/backup', 'computer/network', 'computer/updates']) { assert.equal(tabOf(pc, tab), tab); assert.ok(pc.tour.some(([page]) => page === tab), `${tab}: has a step of its own`); }
  const tour = web('tour.js'); assert.match(tour, /gd_end/); assert.match(tour, /data-tr="rest"/);
});

test('the logo: the case in one style, the glass one in the other, both there', () => {
  for (const f of ['icon.svg', 'icon-glass.svg']) assert.match(web(f), /<svg[^>]+viewBox/); for (const f of ['app.js', 'signin.js']) assert.match(web(f), /class="lg-r" src="icon\.svg"[^>]*><img class="lg-g" src="icon-glass\.svg"/); assert.match(web('pictures.css'), /data-style="rig"\] \.lg-g/); assert.match(web('index.html'), /icon\.svg/);
});

test('the films: whole drawings, each with names of its own', () => {
  for (const id of FILM_IDS) { const s = film(id); for (const tag of ['g', 'svg', 'rect', 'circle', 'path', 'clipPath', 'linearGradient']) assert.equal((s.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length, (s.match(new RegExp(`</${tag}>|<${tag}\\b[^>]*/>`, 'g')) || []).length, `${id} ${tag}`); assert.ok(!/NaN|undefined|Infinity/.test(s), id); for (const [, v] of s.matchAll(/keyTimes="([^"]+)"/g)) { const l = v.split(';').map(Number); assert.ok(l[0] === 0 && l.at(-1) === 1 && l.every((x, i) => !i || x >= l[i - 1]), `${id}: ${v}`); } }
  const ids = (s) => [...s.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.ok(!ids(film('look')).some((x) => ids(film('look')).includes(x)));
});
