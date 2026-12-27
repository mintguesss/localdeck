// LocalDeck keeping itself up to date: only what passed its checks, only when
// nothing is at work, and back again when the new version does not start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Updater } from '../src/update.js';
import { AutoUpdate, atWork, checksOf } from '../src/auto-update.js';
import { guard, readNote } from '../src/update-guard.js';

const g = (d, ...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const put = (d, f, s) => fs.writeFileSync(path.join(d, f), s); const commit = (d, m) => { g(d, 'add', '-A'); g(d, 'commit', '-qm', m); return g(d, 'rev-parse', 'HEAD'); };
const runs = (...l) => l.map((c) => (c === 'running' ? { status: 'in_progress', conclusion: null } : { status: 'completed', conclusion: c })); const answer = (l, status = 200) => ({ ok: status < 300, status, json: async () => ({ check_runs: l }) });
function pair() { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-self-')); const up = path.join(root, 'up'); const me = path.join(root, 'me'); fs.mkdirSync(up); g(up, 'init', '-q', '-b', 'main'); put(up, 'a.js', '1\n'); const one = commit(up, 'one'); execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', up, me]); return { root, up, me, one, end: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }; }

test('checks: none failed, and this system was tried', async () => {
  const ask = (l, s) => checksOf('o/r', 'abc', { fetchImpl: async (u) => { assert.equal(u, 'https://api.github.com/repos/o/r/commits/abc/check-runs?per_page=100'); return answer(l, s); } });
  assert.equal(await ask(runs('success', 'skipped', 'neutral')), 'passed'); assert.equal(await ask(runs('success', 'running')), 'running'); assert.equal(await ask(runs('success', 'cancelled')), 'unrun', 'no name says what was tried'); assert.equal(await ask(runs('cancelled', 'failure')), 'failed'); assert.equal(await ask(runs('timed_out')), 'failed'); assert.equal(await ask(runs('failure', 'running')), 'failed', 'no need to wait for the rest'); assert.equal(await ask([]), 'none'); assert.equal(await ask([], 404), 'none'); assert.equal(await ask([], 403), 'later');
  // as GitHub answers when it has no macOS machine to give
  const real = (w, u, m) => ['container', 'test (windows-latest, 24)', 'test (ubuntu-latest, 20)', 'test (ubuntu-latest, 24)', 'test (macos-latest, 24)'].map((name, i) => ({ ...runs(['success', w, 'success', u, m][i])[0], name })); const on = (platform, ...a) => checksOf('o/r', 'abc', { platform, fetchImpl: async () => answer(real(...a)) });
  assert.equal(await on('win32', 'success', 'success', 'cancelled'), 'passed'); assert.equal(await on('linux', 'success', 'success', 'cancelled'), 'passed'); assert.equal(await on('darwin', 'success', 'success', 'cancelled'), 'unrun', 'a Mac waits for its own'); assert.equal(await on('freebsd', 'success', 'success', 'cancelled'), 'unrun');
  assert.equal(await on('linux', 'success', 'cancelled', 'success'), 'unrun', 'one of two is not enough'); assert.equal(await on('win32', 'cancelled', 'success', 'success'), 'unrun'); assert.equal(await on('win32', 'success', 'failure', 'cancelled'), 'failed', 'a real failure anywhere'); assert.equal(await on('win32', 'success', 'success', 'running'), 'running'); assert.equal(await on('win32', 'success', 'success', 'success'), 'passed');
});

test('at work: whatever a restart would break off', () => {
  const now = 1e12; assert.equal(atWork({}, now), ''); assert.equal(atWork({ aiJobs: { list: () => [{ state: 'done' }] }, outbox: { list: () => [{ state: 'running' }] } }, now), 'ai'); assert.equal(atWork({ previews: { list: () => [{ state: 'up' }] } }, now), 'preview'); assert.equal(atWork({ share: { moving: () => true } }, now), 'files');
  assert.equal(atWork({ scheduler: { leases: new Map([['x', { state: 'granted' }]]) } }, now), 'model'); assert.equal(atWork({ touchedAt: now - 60000 }, now), 'you'); assert.equal(atWork({ touchedAt: now - 3600000 }, now), '');
});

test('by itself: switched on, passed, idle; and the newest that passed', async () => {
  const p = pair(); try {
    let on = false; let busy = ''; let again = true; let restarts = 0; let now = 1e12; const says = new Map(); let asked = 0; const said = [];
    const updater = new Updater({ root: p.me, docker: false }); updater.remote = async () => 'https://github.com/o/r.git'; const a = new AutoUpdate({ updater, on: () => on, busy: () => busy, again: () => again, restart: () => { restarts++; }, audit: (e) => said.push(e), version: '9.9.9', now: () => now, fetchImpl: async (u) => { asked++; return answer(says.get(u.split('/').at(-2)) || []); } });
    const two = (put(p.up, 'a.js', '2\n'), commit(p.up, 'two')); const three = (put(p.up, 'a.js', '3\n'), commit(p.up, 'three')); const here = () => g(p.me, 'rev-parse', 'HEAD');
    assert.equal(await a.step(), 'off'); assert.equal(asked, 0); assert.deepEqual(a.info(), { on: false, state: 'off', why: '', at: null, last: null }); on = true;
    assert.equal(await a.step(), 'checks'); assert.equal(a.why, 'none', 'nobody has tested it'); says.set(three, runs('running')); const before = asked; await a.step(); assert.equal(asked, before, 'not again at once');
    now += 61 * 60000; await a.step(); assert.deepEqual([a.state, a.why], ['checks', 'running']); says.set(three, runs('failure')); now += 11 * 60000; await a.step(); assert.equal(a.why, 'failed'); assert.equal(here(), p.one);
    says.set(two, runs('success')); busy = 'ai'; now += 11 * 60000; await a.step(); assert.equal(a.why, 'failed', 'an hour, after one that failed'); now += 50 * 60000; await a.step(); assert.deepEqual([a.state, a.why, restarts], ['busy', 'ai', 0]); again = false; now += 11 * 60000; await a.step(); assert.deepEqual([a.state, a.why], ['cannot', 'by-hand']); again = true; busy = '';
    assert.equal(await a.step({ now: true }), 'restart'); assert.equal(here(), two, 'not the one that failed'); assert.equal(restarts, 1); assert.deepEqual([said[0].actor, said[0].action, said[0].ok], ['auto', 'update', true]); assert.equal(a.last, null, 'not before it has started');
    a.started(); assert.deepEqual([a.last.version, a.last.auto, a.last.n, a.last.back], ['9.9.9', true, 1, false]); assert.deepEqual(a.alerts(), []); put(p.me, 'a.js', 'mine\n'); await a.step({ now: true }); assert.deepEqual([a.state, a.why], ['cannot', 'own-changes']); assert.equal(fs.readFileSync(path.join(p.me, 'a.js'), 'utf8'), 'mine\n');
  } finally { p.end(); }
});

test('a version that does not start is taken back, and not tried again', async () => {
  const p = pair(); try {
    const quiet = { say: () => {} }; assert.equal(guard(p.me, quiet), null); const two = (put(p.up, 'a.js', 'broken(\n'), commit(p.up, 'two')); const updater = new Updater({ root: p.me, docker: false }); assert.equal((await updater.apply({ auto: true })).n, 1); updater.remote = async () => 'https://github.com/o/r.git';
    put(p.me, 'notes.txt', 'keep'); for (let i = 0; i < 3; i++) assert.equal(guard(p.me, quiet), null); assert.equal(g(p.me, 'rev-parse', 'HEAD'), two); assert.equal(guard(p.me, quiet).back, true); assert.equal(g(p.me, 'rev-parse', 'HEAD'), p.one); assert.equal(fs.readFileSync(path.join(p.me, 'a.js'), 'utf8'), '1\n'); assert.equal(fs.readFileSync(path.join(p.me, 'notes.txt'), 'utf8'), 'keep'); assert.equal(guard(p.me, quiet), null, 'only once');
    const said = []; let restarts = 0; const a = new AutoUpdate({ updater, on: () => true, busy: () => '', again: () => true, restart: () => { restarts++; }, audit: (e) => said.push(e), fetchImpl: async () => answer(runs('success')) }); a.started(); a.started(); assert.deepEqual(said.map((x) => x.action), ['update-back']); assert.equal(a.alerts()[0].key, 'update-back'); await a.step(); assert.deepEqual([a.state, a.why, restarts], ['checks', 'back', 0]);
    const three = (put(p.up, 'a.js', '3\n'), commit(p.up, 'three')); await a.step({ now: true }); assert.equal(restarts, 1); assert.equal(g(p.me, 'rev-parse', 'HEAD'), three); assert.deepEqual(readNote(p.me).bad, [two]); a.started(); assert.deepEqual(a.alerts(), []);
  } finally { p.end(); }
});

test('started by hand in between, or moved on: nothing is taken back', () => {
  const p = pair(); try { put(p.me, 'b.js', '1\n'); const mine = commit(p.me, 'mine'); fs.writeFileSync(path.join(p.me, '.git', 'localdeck-update.json'), JSON.stringify({ from: p.one, to: p.one, starts: 9 })); assert.equal(guard(p.me, { say: () => {} }), null); assert.equal(g(p.me, 'rev-parse', 'HEAD'), mine); assert.equal(readNote(p.me).up, true); } finally { p.end(); }
});
