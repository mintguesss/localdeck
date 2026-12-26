// Files between computers: where they land, names, pieces, breaks, room, and the
// way through another one. Real folders, real servers, nothing outside a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server/http.js';
import { DEFAULTS, merge } from '../src/config.js';
import { Links } from '../src/link.js';
import { Fleet } from '../src/fleet.js';
import { Via } from '../src/server/via.js';
import { isHere, whereOpen } from '../src/server/pair.js';
import { opener } from '../src/workbench.js';
import { PIECE, SPARE, Share, cleanName, freeName, runs, usualPlaces } from '../src/share.js';

const quiet = { warn() {}, error() {}, log() {} }; const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `ld-share-${n}-`)); const clean = (...l) => l.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); 
// d: a home with a desktop in it
const mk = (d, o = {}) => { let kept = o.kept || null; for (const x of ['Desktop', 'state']) fs.mkdirSync(path.join(d, x), { recursive: true }); const s = new Share({ config: { share: { dir: '', ...o.share } }, stateDir: path.join(d, 'state'), load: () => kept, save: (x) => { kept = JSON.parse(JSON.stringify(x)); }, room: () => 500 * SPARE, places: () => ({ desktop: path.join(d, 'Desktop'), downloads: '', home: d }), logger: quiet, ...o }); s.kept = () => kept; return s; };
const on = (d, ...n) => path.join(d, 'Desktop', ...n);

test('share: a name cannot leave the folder, hide what it is, or upset a system', () => {
  for (const [a, b] of [['a.txt', 'a.txt'], ['../../x.txt', 'x.txt'], ['C:\\Windows\\x.dll', 'x.dll'], ['..', ''], ['', ''], ['con.txt', '_con.txt'], ['a<b>:c?.md', 'a_b__c_.md'], ['x. . ', 'x'], ['報告 2026.pdf', '報告 2026.pdf'], ['photo\u202egpj.exe', 'photogpj.exe'], ['aaaaaaaaaaaa.ldpart', '_aaaaaaaaaaaa.ldpart'], ['a\u0000b', 'ab'], ['.env', '.env']]) assert.equal(cleanName(a), b, a);
  const long = cleanName(`${'很長'.repeat(200)}.tar`); assert.ok(Buffer.byteLength(long) <= 200 && long.endsWith('.tar') && !long.includes('\ufffd'));
  const d = tmp('n'); fs.writeFileSync(path.join(d, 'a.txt'), ''); assert.equal(freeName(d, 'a.txt'), 'a (2).txt'); fs.writeFileSync(path.join(d, 'a (2).txt'), ''); assert.equal(freeName(d, 'a.txt'), 'a (3).txt'); assert.equal(freeName(d, 'b'), 'b'); clean(d);
});

test('share: the desktop is where the system says it is', () => {
  const home = tmp('home'); const real = path.join(home, 'OneDrive', '桌面'); fs.mkdirSync(real, { recursive: true }); fs.mkdirSync(path.join(home, 'Downloads'));
  const say = `\r\nHKEY_CURRENT_USER\\Software\r\n    Desktop    REG_EXPAND_SZ    ${path.join('%USERPROFILE%', 'OneDrive', '桌面')}\r\n    Personal    REG_EXPAND_SZ    %USERPROFILE%\\Documents\r\n`; const win = (ask) => usualPlaces({ home, platform: 'win32', env: { USERPROFILE: home }, ask });
  assert.deepEqual(win(() => say), { desktop: real, downloads: path.join(home, 'Downloads'), home }); assert.deepEqual(win(() => { throw new Error('no reg'); }), { desktop: '', downloads: path.join(home, 'Downloads'), home });
  fs.mkdirSync(path.join(home, '.config')); fs.writeFileSync(path.join(home, '.config', 'user-dirs.dirs'), 'XDG_DESKTOP_DIR="$HOME/OneDrive/桌面"\nXDG_DOWNLOAD_DIR="$HOME/"\n'); assert.deepEqual(usualPlaces({ home, platform: 'linux', env: {} }), { desktop: path.join(home, 'OneDrive/桌面'), downloads: path.join(home, 'Downloads'), home });
  const s = (dir, places) => new Share({ config: { share: { dir } }, places: () => ({ home, ...places }) }); const both = { desktop: real, downloads: path.join(home, 'Downloads') }; assert.deepEqual([s('', both).dir, s('', both).spot()], [real, 'desktop']); assert.deepEqual([s('downloads', both).dir, s('downloads', both).spot()], [both.downloads, 'downloads']); assert.deepEqual([s(home, both).dir, s(home, both).spot()], [home, path.basename(home)]); assert.equal(s('', { desktop: '', downloads: '' }).dir, path.join(home, 'LocalDeck'), 'a computer without a desktop'); clean(home);
});

test('share: a file lands on the desktop in one go; a break goes on where it stopped, nothing is written over', async () => {
  const d = tmp('p'); const came = []; const s = mk(d, { onCome: (f) => came.push(f) }); const data = crypto.randomBytes(5000); const f = { name: 'big.bin', size: 5000, mark: 'big|1', from: 'desk' };
  const a = s.begin(f); assert.equal(a.at, 0); assert.equal((await s.add(a.id, 0, data.subarray(0, 2000))).at, 2000); assert.deepEqual(fs.readdirSync(on(d)), [], 'nothing on the desktop until all of it is there'); assert.deepEqual([s.list().got, s.list().coming[0].at], [[], 2000]);
  assert.deepEqual(await s.add(a.id, 0, data.subarray(0, 2000)).then((r) => [r.code, r.at]), ['place', 2000], 'the same piece twice'); assert.equal((await s.add(a.id, 2000, Buffer.alloc(4000))).code, 'bad', 'more than it said'); assert.equal((await s.add('ffffffffffff', 0, data)).code, 'gone');
  const again = mk(d, { kept: s.kept(), onCome: (f) => came.push(f) }); const b = again.begin(f); assert.deepEqual([b.id, b.at], [a.id, 2000], 'after a restart too'); const two = await Promise.all([again.add(b.id, 2000, data.subarray(2000)), again.add(b.id, 2000, data.subarray(2000))]); assert.deepEqual(two.map((x) => x.code || [x.name, x.spot]), [['big.bin', 'desktop'], 'busy']); assert.deepEqual(came, [{ id: a.id, name: 'big.bin', from: 'desk', size: 5000, spot: 'desktop', runs: false }]);
  assert.ok(fs.readFileSync(on(d, 'big.bin')).equals(data)); const c = again.begin(f); assert.equal(c.at, 0); assert.equal((await again.add(c.id, 0, data)).name, 'big (2).bin'); assert.ok(fs.readFileSync(on(d, 'big.bin')).equals(data)); assert.equal(again.list().got[0].from, 'desk'); assert.equal(again.begin({ name: 'empty', size: 0 }).name, 'empty');
  const x = again.begin({ name: 'x', size: 9, mark: 'x' }); assert.equal(again.drop(x.id).ok, true); assert.deepEqual(fs.readdirSync(path.join(d, 'state', 'incoming')), []); fs.rmSync(on(d), { recursive: true }); assert.equal(again.begin({ name: 'late', size: 0 }).ok, true, 'the folder is made again'); clean(d);
});

test('share: only what came this way can be seen or fetched; room, size, switched off', async () => {
  const d = tmp('r'); let room = 2 * SPARE; const s = mk(d, { room: () => room, share: { maxGB: 1.5 } }); assert.equal(s.begin({ name: 'a', size: SPARE + 1 }).code, 'full'); room = 900 * SPARE; assert.equal(s.begin({ name: 'a', size: 2 * SPARE }).code, 'too-big'); for (const size of [-1, NaN, 1.5, '5x']) assert.equal(s.begin({ name: 'a', size }).code, 'bad'); assert.equal(mk(d, { share: { enabled: false } }).begin({ name: 'a', size: 1 }).code, 'off');
  fs.writeFileSync(on(d, 'private.txt'), 'mine'); const r = s.begin({ name: 'in.txt', size: 6 }); await s.add(r.id, 0, Buffer.from('inside')); assert.deepEqual(s.list().got.map((f) => [f.name, f.there]), [['in.txt', true]], 'the rest of the desktop is nobody else\'s business'); assert.equal(s.file(r.id).path, on(d, 'in.txt')); for (const n of ['private.txt', '../in.txt', on(d, 'private.txt'), '', null, 'in.txt']) assert.equal(s.file(n), null, String(n));
  fs.rmSync(on(d, 'in.txt')); let linked = true; try { fs.symlinkSync(on(d, 'private.txt'), on(d, 'in.txt')); } catch { linked = false; } if (linked) assert.equal(s.file(r.id), null, 'a link put in its place'); assert.equal(s.list().got[0].there, false); assert.equal(s.forget(r.id).ok, true); assert.equal(s.forget(r.id).code, 'gone'); assert.deepEqual(s.list().got, []); assert.ok(fs.existsSync(on(d, 'private.txt')));
  assert.equal(s.folder('relative').code, 'folder'); assert.equal(s.folder(path.parse(d).root).code, 'folder'); assert.equal(s.folder(path.join(d, 'a', 'b')).code, 'folder'); assert.equal(s.folder(path.join(d, 'new')).dir, path.join(d, 'new')); assert.equal(s.folder('desktop').dir, ''); assert.equal(s.folder('downloads').code, 'folder', 'there is none here'); clean(d);
});

test('share: what 0.16 received is still on the list, where it was put then', () => {
  const d = tmp('old'); fs.mkdirSync(path.join(d, 'LocalDeck')); fs.writeFileSync(path.join(d, 'LocalDeck', 'a.docx'), 'abc'); const s = mk(d, { kept: { open: [], notes: { 'a.docx': { from: 'lap', at: 5 }, 'gone.txt': { from: '', at: 9 } } } });
  assert.deepEqual(s.list().got.map((f) => [f.name, f.size, f.from, f.spot, f.there]), [['gone.txt', 0, '', 'LocalDeck', false], ['a.docx', 3, 'lap', 'LocalDeck', true]]); clean(d);
});

test('share: opening is for the computer itself, and never starts a program', () => {
  for (const n of ['a.exe', 'b.LNK', 'c.ps1', 'd.command', 'e.py', 'photo.jpg.scr']) assert.equal(runs(n), true, n); for (const n of ['a.docx', 'b.pdf', 'c.mp4', 'exe', 'd.zip']) assert.equal(runs(n), false, n);
  const f = 'C:\\Users\\x\\Desktop\\a, b & c.pdf'; assert.deepEqual(opener('show', f, 'win32').slice(0, 2), ['explorer.exe', [`/select,"${f}"`]]); assert.deepEqual(opener('file', f, 'win32').slice(0, 2), ['explorer.exe', [`"${f}"`]]); assert.deepEqual(opener('show', '/h/a b', 'darwin'), ['open', ['-R', '/h/a b']]);
});

test('share: which computer the page is open on', async () => {
  const own = () => ({ x: [{ address: '100.1.1.1' }] }); const peers = [{ name: 'lap', url: 'https://lap.example:8800', linkKey: 'k' }, { name: 'nas', url: 'http://100.1.1.9:8800', linkKey: 'k' }, { name: 'only-seen', url: 'http://100.1.1.7:1' }]; let asked = 0; const lookup = async (h) => { asked++; if (h === 'lap.example') return [{ address: '100.1.1.5' }]; throw new Error('unknown'); };
  const from = (ip, xff) => ({ socket: { remoteAddress: ip }, headers: xff ? { 'x-forwarded-for': xff } : {} }); const at = (r) => whereOpen(r, { name: 'desk', peers, own, lookup });
  assert.equal(await at(from('127.0.0.1')), 'desk'); assert.equal(await at(from('127.0.0.1', '100.1.1.1')), 'desk'); assert.equal(await at(from('127.0.0.1', '100.1.1.5')), 'lap'); assert.equal(await at(from('::ffff:100.1.1.9')), 'nas'); assert.equal(await at(from('127.0.0.1', '100.1.1.7')), '', 'not linked'); assert.equal(await at(from('100.1.1.20', '100.1.1.1')), '', 'only the proxy on this computer is believed'); const n = asked; await at(from('127.0.0.1', '100.1.1.5')); assert.equal(asked, n, 'looked up once'); assert.equal(isHere(from('100.1.1.20', '100.1.1.1'), own), false);
});

async function box(name) {
  const dir = tmp(name); const config = merge(DEFAULTS, { auth: { token: `LOGIN-${name}`, readToken: `READ-${name}` }, peers: [], share: { dir: '' } }); const hears = [];
  const hub = { on: (k, f) => hears.push([k, f]), emit: (k, x) => hears.forEach(([n, f]) => n === k && f(x)), audit() {}, services: [], projects: [], config, peers: {}, state: { host: name, statuses: {}, tailscale: { serve: [] } } };
  hub.pollPeers = async () => {}; hub.links = new Links({ config, name: () => name, save: (p) => { config.peers = p; }, poll: hub.pollPeers, audit() {}, wait: 4000 }); hub.via = new Via(); hub.fleet = new Fleet({ hub, via: hub.via }); hub.share = mk(dir);
  const server = createServer({ hub, config, logger: quiet }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}`; const H = { authorization: `Bearer LOGIN-${name}`, 'x-localdeck': '1' };
  const call = async (method, p, body, headers = H) => { const r = await fetch(url + p, { method, redirect: 'manual', headers: { ...(Buffer.isBuffer(body) ? {} : { 'content-type': 'application/json' }), ...headers }, body: Buffer.isBuffer(body) ? body : body ? JSON.stringify(body) : undefined }); const b = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(b); } catch { /* a file */ } return { s: r.status, j, b, h: r.headers }; };
  return { name, dir, hub, url, call, config, close: () => { server.closeAllConnections(); server.close(); clean(dir); } };
}
const pair = async (a, b) => { const { code } = (await b.call('POST', '/api/pair', {})).j; assert.equal((await a.hub.links.link({ url: b.url, code, mine: a.url, actor: 'ui' })).ok, true); };

test('share: from a browser at one computer to the desktop of another', async () => {
  const [a, b] = await Promise.all(['desk', 'laptop'].map(box));
  try {
    await pair(a, b); const data = crypto.randomBytes(PIECE + 70000); const at = '/at/laptop/api/share';
    const g = (await a.call('POST', `${at}/begin`, { name: '影片.mp4', size: data.length, mark: 'm', from: 'phone' })).j; assert.equal(g.at, 0); assert.equal((await a.call('POST', `${at}/add/${g.id}?at=0`, data.subarray(0, PIECE))).j.at, PIECE); assert.equal((await a.call('POST', `${at}/add/${g.id}?at=0`, data.subarray(0, 10))).j.at, PIECE, 'told where to go on'); const end = (await a.call('POST', `${at}/add/${g.id}?at=${PIECE}`, data.subarray(PIECE))).j; assert.deepEqual([end.done, end.name, end.spot], [true, '影片.mp4', 'desktop']);
    assert.ok(fs.readFileSync(on(b.dir, '影片.mp4')).equals(data)); fs.writeFileSync(on(b.dir, 'diary.txt'), 'x'); const l = (await a.call('GET', at)).j; assert.deepEqual([l.name, l.n, l.got[0].from, l.got[0].size, l.got[0].there], ['laptop', 1, 'phone', data.length, true]); const me = (await a.call('GET', '/api/share')).j; assert.deepEqual([me.name, me.you, me.here], ['desk', 'desk', true]);
    const down = await a.call('GET', `${at}/file?id=${g.id}`); assert.ok(down.b.equals(data)); assert.match(down.h.get('content-disposition'), /^attachment; filename\*=UTF-8''%E5%BD%B1/); for (const id of ['diary.txt', '..%2F..%2Fpackage.json', '']) assert.equal((await a.call('GET', `${at}/file?id=${id}`)).s, 404);
    assert.equal((await a.call('POST', '/api/share/open', { id: 'nope', how: 'file' })).j.code, 'gone'); assert.equal((await a.call('POST', '/api/share/open', { id: 'nope' }, { authorization: 'Bearer LOGIN-desk', 'x-localdeck': '1', 'x-forwarded-for': '100.64.0.9' })).s, 403, 'not from somewhere else'); assert.equal((await a.call('POST', `${at}/forget`, { id: g.id })).s, 200); assert.ok(fs.existsSync(on(b.dir, '影片.mp4')), 'taking it off the list leaves the file');
    // only for who is signed in, and only from the page itself
    for (const [box2, p] of [[a, '/api/share'], [a, at], [b, '/api/share/file?id=x']]) assert.equal((await box2.call('GET', p, null, {})).s, 401, p); assert.equal((await b.call('GET', '/api/share', null, { authorization: 'Bearer READ-laptop' })).s, 401); assert.equal((await b.call('POST', '/api/share/begin', { name: 'x', size: 1 }, { authorization: 'Bearer LOGIN-laptop' })).s, 403); assert.equal((await b.call('POST', '/api/share/begin', { name: 'x', size: 1 }, { authorization: `Bearer ${a.config.peers[0].token}`, 'x-localdeck': '1' })).s, 401, 'the key of a linked computer alone is not a login');
  } finally { a.close(); b.close(); }
});
