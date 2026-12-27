// The portfolio page: its pictures come through this computer, its address is
// lent between linked computers, and what is opened too early says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Pictures, mayFetch } from '../src/pictures.js';
import { lentSite, siteRows, worksOf } from '../src/repofolio.js';
import { DemoHub, demoConfig } from '../src/demo.js';
import { validate } from '../src/config.js';
import { createServer } from '../src/server/http.js';

const quiet = { log() {}, info() {}, warn() {}, error() {} }; const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `ld-${n}-`));
const answer = (status, headers, body = '') => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k] ?? null }, body: (async function* () { if (body) yield Buffer.from(body); }()) });

test('pictures: only public https addresses, and the portfolio\'s own site', () => {
  for (const u of ['https://raw.githubusercontent.com/o/r/main/a.png', 'https://example.com/a.png']) assert.ok(mayFetch(u), u);
  for (const u of ['http://example.com/a.png', 'https://localhost/a.png', 'https://127.0.0.1/a.png', 'https://10.0.0.4/a.png', 'https://[::1]/a.png', 'https://nas.local/a.png', 'https://box.tail1.ts.net/a.png', 'https://example.com:8443/a.png', 'https://u:p@example.com/a.png', 'file:///etc/passwd', 'nonsense', '']) assert.ok(!mayFetch(u), u);
  assert.ok(mayFetch('http://localhost:5000/shots/a.png', 'http://localhost:5000/hub/')); assert.ok(!mayFetch('http://localhost:5001/a.png', 'http://localhost:5000/hub/'));
});

test('pictures: fetched once, kept, an old one is better than none, and nothing but a picture', async () => {
  const dir = tmp('pic'); let now = 1e12; let asked = []; let next = () => answer(200, { 'content-type': 'image/png' }, 'PNG1'); const p = new Pictures({ dir, now: () => now, logger: quiet, fetchImpl: async (u) => { asked.push(u); return next(u); } }); const U = 'https://example.com/a.png';
  try {
    const [a, b] = await Promise.all([p.get(U), p.get(U)]); assert.equal(asked.length, 1, 'two pages at once ask once'); assert.equal(a.file, b.file); assert.equal(a.type, 'image/png'); assert.equal(fs.readFileSync(a.file, 'utf8'), 'PNG1');
    await p.get(U); assert.equal(asked.length, 1); now += 8 * 86400000; next = () => { throw new Error('no network'); }; assert.equal(fs.readFileSync((await p.get(U)).file, 'utf8'), 'PNG1'); assert.equal(asked.length, 2); await p.get(U); assert.equal(asked.length, 2, 'does not ask again right away');
    now += 700000; next = () => answer(200, { 'content-type': 'image/webp' }, 'NEW'); assert.equal((await p.get(U)).type, 'image/webp');
    asked = []; next = () => answer(200, { 'content-type': 'image/svg+xml' }, '<svg/>'); assert.equal(await p.get('https://example.com/b.svg'), null); next = () => answer(200, { 'content-type': 'text/html' }, '<p>'); assert.equal(await p.get('https://example.com/c'), null); next = () => answer(404, { 'content-type': 'image/png' }); assert.equal(await p.get('https://example.com/d.png'), null);
    next = (u) => (u.endsWith('e.png') ? answer(302, { location: 'http://192.168.1.1/x.png' }) : answer(200, { 'content-type': 'image/png' }, 'INSIDE')); asked = []; assert.equal(await p.get('https://example.com/e.png'), null); assert.deepEqual(asked, ['https://example.com/e.png'], 'is not led inside');
    next = () => ({ ...answer(200, { 'content-type': 'image/png' }), body: (async function* () { for (let i = 0; i < 9; i++) yield Buffer.alloc(1e6); }()) }); assert.equal(await p.get('https://example.com/f.png'), null, 'too large');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the address of the portfolio: from a linked computer that was given it itself', async () => {
  let kept = null; const saved = []; const go = (answers, names = Object.keys(answers)) => lentSite({ linked: names.map((name) => ({ name })), call: async (p) => { if (answers[p.name] === 'off') throw new Error('off'); return { data: answers[p.name] }; }, load: () => kept, save: (x) => { kept = x; saved.push(x); } });
  assert.equal(await go({}), null); assert.deepEqual(await go({ a: { own: '', site: 'https://lent.example/' }, b: { own: 'https://o.example/hub/' } }), { url: 'https://o.example/hub/', from: 'b' }, 'not what a was lent');
  assert.deepEqual(await go({ a: { own: '' }, b: 'off' }), { url: 'https://o.example/hub/', from: 'b' }, 'the lender is off'); assert.equal(saved.length, 1);
  assert.equal(await go({ a: { own: '' }, b: { own: '' } }), null, 'the lender has none any more'); await go({ b: { own: 'https://o.example/hub/' } }); assert.equal(await go({ a: { own: '' } }), null, 'no longer linked'); assert.equal(await go({ b: { own: 'javascript:alert(1)' } }), null);
  assert.deepEqual(await go({ old: { site: 'https://o.example/hub/' } }), { url: 'https://o.example/hub/', from: 'old' }, 'one that runs an older version');
});

test('works: everything on the site, and which of it is on this computer', () => {
  const site = { url: 'https://o.example/hub/', repos: [{ id: 'a', repo: 'O/A', name: 'A', image: 'https://o.example/a.png', stack: ['Go', 5, 'x'.repeat(80)], brief: { about: 'About a', features: ['one', '', 'two'] } }, { id: 'b', repo: 'O/b', name: 'B', image: 'javascript:1' }] };
  const rows = siteRows({ projects: site.repos }, site.url); const l = worksOf(rows, [{ id: 'here-a', git: { remote: 'git@github.com:o/a.git' } }, { id: 'x', git: {} }]);
  assert.equal(l.length, 2); assert.equal(l[0].local, 'here-a'); assert.equal(l[0].picture, true); assert.deepEqual(l[0].features, ['one', 'two']); assert.deepEqual(l[0].stack, ['Go', 'x'.repeat(30)]); assert.equal(l[1].local, null); assert.equal(l[1].picture, false); assert.ok(!JSON.stringify(l).includes('javascript:')); assert.deepEqual(worksOf(null), []);
});

test('over the wire: the works, their pictures, the address in the settings, and how far a fresh start is', async () => {
  const dir = tmp('folio'); const config = demoConfig(dir); assert.deepEqual(validate(config), [], 'the demo is a valid setup on this system, or it cannot save a setting'); const hub = new DemoHub(config); await hub.refreshProjects(); await hub.tick(); config.auth = { ...config.auth, token: 'T' }; config.demo = false; config.__file = path.join(dir, 'config.json'); config.__dir = dir; fs.writeFileSync(config.__file, JSON.stringify({ auth: { token: 'T' } })); const server = createServer({ hub, config, logger: quiet }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${server.address().port}`; const H = { authorization: 'Bearer T', 'x-localdeck': '1', 'content-type': 'application/json' };
  try {
    const r = await (await fetch(`${U}/api/repofolio`, { headers: H })).json(); assert.equal(r.works.length, 6); assert.ok(r.works.some((w) => w.local === 'side-webapp')); const { projects } = hub; assert.ok(r.works.every((w) => !w.local || projects.some((p) => p.id === w.local)));
    for (const w of r.works) { const p = await fetch(`${U}/api/repofolio/picture?id=${w.id}`, { headers: H }); assert.equal(p.status, 200, w.id); assert.match(p.headers.get('content-security-policy'), /sandbox/); const s = await p.text(); assert.match(s, /^<svg [^>]+>/); assert.ok(!/undefined|NaN/.test(s), w.id); }
    assert.equal((await fetch(`${U}/api/repofolio/picture?id=../../x`, { headers: H })).status, 404); assert.equal((await fetch(`${U}/api/repofolio/picture?id=side-webapp`)).status, 401);
    const set = async (site) => fetch(`${U}/api/settings`, { method: 'POST', headers: H, body: JSON.stringify({ repofolio: { site } }) }); hub.runJob = async () => {}; assert.equal((await set('you.github.io/hub/')).status, 200); assert.equal(config.repofolio.site, 'https://you.github.io/hub/'); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).repofolio.site, 'https://you.github.io/hub/'); assert.equal((await set('http://')).status, 400); assert.equal((await set('')).status, 200); assert.equal(config.repofolio.site, '');
    // the list from GitHub goes only to somebody signed in, and says which linked computers have a copy
    const g = await (await fetch(`${U}/api/repos`, { headers: H })).json(); assert.equal(g.login, 'example'); assert.deepEqual(g.repos.find((x) => x.name === 'notes-api').on, ['laptop', 'nas']); assert.ok(g.repos.some((x) => x.private)); assert.equal((await fetch(`${U}/api/repos`)).status, 401);
    // updating by itself: off until it is switched on, and it stays that way in the file
    const self = async (on) => fetch(`${U}/api/update/self`, { method: 'POST', headers: H, body: JSON.stringify({ on }) }); assert.equal(hub.autoUp.info().on, false); hub.autoUp.step = async () => {}; assert.equal((await self('yes')).status, 400); assert.equal((await (await self(true)).json()).on, true); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).update.auto, true); assert.equal((await (await self(false)).json()).on, false);
    const c = new AbortController(); const es = await fetch(`${U}/api/events`, { headers: H, signal: c.signal }); let got = ''; const read = (async () => { try { for await (const b of es.body) { got += Buffer.from(b); if (got.includes('event: starting')) return; } } catch { /* closed */ } })(); setTimeout(() => hub.emit('starting', 2), 60); await Promise.race([read, new Promise((ok) => { setTimeout(ok, 3000).unref(); })]); c.abort(); assert.match(got, /event: starting\ndata: 2/);
  } finally { server.closeAllConnections?.(); server.close(); hub.stop?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the opening: it is there before any script, and nothing is claimed before the first round is through', () => {
  const web = (f) => fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'); const page = web('index.html'); const app = web('app.js'); assert.ok(page.indexOf('id="splash"') > 0 && page.indexOf('id="splash"') < page.indexOf('src="app.js"')); assert.match(page, /class="op-rig"/); assert.match(page, /class="op-glass"/); assert.ok(!/NaN|undefined/.test(page));
  assert.match(app, /if \(!S\.st\.at\) return;/); assert.ok(!/setTimeout\(ready/.test(app), 'it does not leave just because time went by'); for (const k of ['op_0', 'op_1', 'op_3', 'op_c1', 'op_c2', 'op_c3', 'op_cold', 'op_long', 'op_go', 'op_lost', 'op_lost_s']) assert.equal((web('i18n.js').match(new RegExp(`^  ${k}: `, 'gm')) || []).length, 2, k);
});
