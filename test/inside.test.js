// What is inside a project: folders, README, languages, and nothing from outside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { folderOf, insideOf, kindOf, madeWith, placeIn, readmes, written } from '../src/inside.js';
import { aboutProject, firstLine } from '../src/about.js';
import { measure } from '../src/collectors/projects.js';
import { loadConfig } from '../src/config.js';
import { createServer } from '../src/server/http.js';
import { md, tidy } from '../web/md.js';

const temp = (files) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-inside-')); for (const [f, s] of Object.entries(files)) { const p = path.join(d, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); } return d; };
const gone = (d) => fs.rmSync(d, { recursive: true, force: true });
const FILES = { 'package.json': JSON.stringify({ version: '1.2.0', license: 'MIT', scripts: { start: 'node a.js', build: 'vite build' }, dependencies: { zod: '1' }, devDependencies: { vite: '1' } }), 'README.md': '# Shop\n\nA shop for hats.', 'README.zh-TW.md': '# Shop\n\n賣帽子的小店網站。', 'src/a.js': 'x'.repeat(900), 'src/deep/b.py': 'y'.repeat(100), 'node_modules/zod/index.js': 'z'.repeat(5000), '.env': 'KEY=1', '.gitignore': 'node_modules\n.env\n' };

test('a folder: its own first, what each is for, and never outside the project', async () => {
  const d = temp(FILES); const other = temp({ 'secret.txt': 'no' }); try {
    const f = await folderOf(d, '', { sizes: { src: 1000 } }); const by = Object.fromEntries(f.list.map((x) => [x.name, x])); assert.deepEqual(f.list.map((x) => x.dir).lastIndexOf(true), 1, 'folders come first');
    assert.equal(by.src.kind, 'code'); assert.equal(by.src.bytes, 1000); assert.equal(by.src.n, 2); assert.equal(by['.env'].kind, 'secret'); assert.equal(by['README.md'].bytes, FILES['README.md'].length); assert.equal(kindOf('.env.example', false), ''); assert.equal(kindOf('node_modules', true), 'node_modules');
    assert.deepEqual((await folderOf(d, 'src/deep')).list.map((x) => x.name), ['b.py']); assert.ok(!JSON.stringify(f).includes('KEY=1'), 'names only');
    for (const at of ['..', '../', 'src/../..', 'src\\..\\..', other, '/etc', 'C:\\Windows', 'c:', 'src\0', 'README.md', 'nope']) { assert.equal(placeIn(d, at), null, at); assert.equal(await folderOf(d, at), null, at); }
    fs.symlinkSync(other, path.join(d, 'way-out'), 'junction'); assert.equal(await folderOf(d, 'way-out'), null, 'a link does not lead out'); assert.equal((await folderOf(d)).list.find((x) => x.name === 'way-out').link, true);
  } finally { gone(d); gone(other); }
});

test('what it is written in, its commands, packages, README and past', async () => {
  const d = temp(FILES); try {
    const w = await written(d); assert.deepEqual(w.langs.map((x) => [x.name, Math.round(x.share * 100)]), [['JavaScript', 90], ['Python', 10]], 'installed packages do not count'); const m = madeWith(d); assert.deepEqual([m.version, m.license, m.packages, m.dev], ['1.2.0', 'MIT', ['zod'], 1]); assert.deepEqual(m.commands.map((x) => x.run), ['npm start', 'npm run build']);
    const r = readmes(d); assert.equal(r.zh.file, 'README.zh-TW.md'); assert.equal(r.en.file, 'README.md'); assert.equal(readmes(os.tmpdir() + '/nowhere'), null); assert.equal((await insideOf({ path: d })).git, null);
    const g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' }); g('init', '-q', '-b', 'main'); g('add', '.'); g('commit', '-q', '-m', 'one'); g('tag', 'v1');
    const x = await insideOf({ path: d, git: { head: 'a' } }); assert.equal(x.git.commits, 1); assert.deepEqual(x.git.branches, ['main']); assert.equal(x.git.tag, 'v1'); assert.ok(Date.now() - Date.parse(x.git.since) < 60000); assert.deepEqual(x.folder.list.filter((y) => y.ignored).map((y) => y.name).sort(), ['.env', '.git', 'node_modules']);
    assert.equal((await measure(d)).top.src, 1000);
  } finally { gone(d); }
  const py = temp({ 'requirements.txt': '# x\nfastapi>=0.1\nuvicorn[standard]\n-r other.txt\n', 'pyproject.toml': '[project]\nname = "a"\nversion = "0.2"\ndescription = "Counts the birds in the garden"\ndependencies = [\n  "numpy>=1",\n]\n' }); try { assert.deepEqual(madeWith(py).packages, ['numpy', 'fastapi', 'uvicorn']); assert.equal(aboutProject(py).en, 'Counts the birds in the garden'); } finally { gone(py); }
});

test('one line on a project: no language switchers or bare names, and a page says it in its head', () => {
  assert.equal(firstLine('| English | [简体中文](a.md) | [日本語](b.md) |\n\nA bot that waters the plants.'), 'A bot that waters the plants'); assert.equal(firstLine('**[English](a) · 繁體中文**\n\nHats 帽子\n\n在家裡用的帽子清單。'), '在家裡用的帽子清單');
  const d = temp({ 'index.html': '<title>Hats</title><meta name="description" content="All my hats &amp; caps, with pictures">' }); try { assert.equal(aboutProject(d).zh, 'All my hats & caps, with pictures'); } finally { gone(d); }
});

test('a README is made readable: no pictures or HTML, links keep their words, tables become lists', () => {
  const s = tidy('<h1 align="center">x</h1>\n# Shop\n\n[![ci](a)](b)\n<img src="x.png" onerror="alert(1)">\n\nSee [the docs](https://example.com).\n\n| Key | Does |\n|---|---|\n| a | one |\n\n```\n| kept | as is |\n```', 'x'); assert.ok(!/<|!\[|example\.com|\|---/.test(s), s); assert.match(s, /See the docs\./); assert.match(s, /- \*\*a\*\* · one/); assert.match(s, /\| kept \| as is \|/);
  assert.equal(tidy('# Shop\n\nHats.', 'shop'), 'Hats.'); assert.equal(tidy('<h1>Shop</h1>\n\nTry it ·\n', 'shop'), 'Try it'); assert.ok(!/<script/i.test(md(tidy('<script>alert(1)</script> `<script>` <scr<b>ipt>'))));
});

test('inside a project, over the API: signed in only, known projects only, own words are kept', async () => {
  const d = temp(FILES); const file = path.join(d, 'c.json'); fs.writeFileSync(file, JSON.stringify({ auth: { token: 't' } })); const config = loadConfig(file, {});
  const pr = { id: 'shop', name: 'Shop', path: d, git: { isRepo: false } }; const hub = { on() {}, audit() {}, services: [], projects: [pr], state: { statuses: {} }, aboutOf: (p) => (config.projectAbout?.[p.path] ? { zh: config.projectAbout[p.path], own: true } : { zh: 'found' }) }; const server = createServer({ hub, config, logger: { warn() {}, error() {}, log() {} } }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (p, body, headers = { authorization: 'Bearer t' }) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-localdeck': '1', 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
  try {
    for (const [p, b] of [['/api/projects/inside?id=shop'], ['/api/projects/folder?id=shop'], ['/api/projects/about', { id: 'shop', text: 'x' }]]) assert.equal((await call(p, b, {})).s, 401, p);
    assert.equal((await call('/api/projects/inside?id=shop')).j.version, '1.2.0'); assert.equal((await call('/api/projects/inside?id=zz')).s, 404); assert.equal((await call('/api/projects/folder?id=shop&at=src')).j.list.length, 2); assert.equal((await call(`/api/projects/folder?id=shop&at=${encodeURIComponent('../..')}`)).s, 404);
    assert.deepEqual((await call('/api/projects/about', { id: 'shop', text: '  my   hats ' })).j.about, { zh: 'my hats', own: true }); assert.equal(pr.about.zh, 'my hats'); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).projectAbout[d], 'my hats'); assert.equal((await call('/api/projects/about', { id: 'shop', cover: 'shop' })).s, 200); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).projectCover[d], 'shop'); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).projectAbout[d], 'my hats', 'the words stay'); assert.equal((await call('/api/projects/about', { id: 'shop', cover: '"><b>' })).s, 400); assert.equal((await call('/api/projects/about', { id: 'shop', cover: '' })).s, 200); assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).projectCover || {}, {}); assert.equal((await call('/api/projects/about', { id: 'shop', text: '' })).j.about.zh, 'found'); assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).projectAbout || {}, {});
  } finally { server.closeAllConnections?.(); server.close(); gone(d); }
});
