// The list of the owner's repositories on GitHub: private ones in it, no token
// asked for, and never on its way to the portfolio.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Repos, ownRepos } from '../src/repos.js';
import { demoRepos, demoWorks } from '../src/demo-folio.js';

const node = (n, o = {}) => ({ nameWithOwner: `Me/${n}`, name: n, isPrivate: false, isFork: false, isArchived: false, description: null, pushedAt: '2026-12-01T00:00:00Z', primaryLanguage: null, ...o });
const page = (nodes, next = '') => ({ ok: true, code: 0, stderr: '', stdout: JSON.stringify({ data: { viewer: { login: 'Me', repositories: { pageInfo: { hasNextPage: Boolean(next), endCursor: next }, nodes } } } }) });

test('all pages of the list, and what each entry says', async () => {
  const asked = []; const r = await ownRepos({ exec: async (cmd, args) => { asked.push(args); return asked.length === 1 ? page([node('a', { isPrivate: true, primaryLanguage: { name: 'Go' } })], 'X1') : page([node('b', { description: 'B' }), null]); } });
  assert.deepEqual([r.ok, r.login, r.repos.map((x) => x.name)], [true, 'Me', ['a', 'b']]); assert.deepEqual(r.repos[0], { fullName: 'Me/a', name: 'a', private: true, fork: false, archived: false, about: '', pushedAt: '2026-12-01T00:00:00Z', lang: 'Go' }); assert.ok(asked[1].includes('c=X1')); assert.ok(!asked[0].some((x) => x.startsWith('c='))); assert.match(asked[0].join(' '), /ownerAffiliations:OWNER/);
});

test('without the tool, a sign-in or a network it says which', async () => {
  const say = async (r) => (await ownRepos({ exec: async () => ({ ok: false, stdout: '', stderr: '', ...r }) })).code;
  assert.equal(await say({ code: 'ENOENT' }), 'no-gh'); assert.equal(await say({ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' }), 'signed-out'); assert.equal(await say({ code: 1, stdout: '{"message":"Bad credentials","status":"401"}' }), 'signed-out'); assert.equal(await say({ code: 1, stderr: 'dial tcp: lookup api.github.com: no such host' }), 'offline');
});

test('kept for a while, and lent by a linked computer that has a sign-in', async () => {
  let now = 1e12; let n = 0; let answer = { ok: true, login: 'me', repos: [] }; const a = new Repos({ read: async () => { n++; return answer; }, now: () => now });
  await Promise.all([a.list(), a.list()]); await a.list(); assert.equal(n, 1); now += 20000; await a.list({ force: true }); assert.equal(n, 2); now += 11 * 60000; answer = { ok: false, code: 'offline' }; assert.equal((await a.list()).ok, true, 'the last list still counts while GitHub is away'); assert.equal(n, 3);
  const calls = []; const b = new Repos({ read: async () => ({ ok: false, code: 'no-gh' }), linked: () => [{ name: 'off' }, { name: 'lab' }], call: async (p, q) => { calls.push(`${p.name} ${q}`); return p.name === 'lab' ? { data: { ok: true, login: 'me', at: 5, repos: [{ fullName: 'me/x', name: 'x', private: true, extra: 1 }] } } : {}; }, now: () => now });
  const r = await b.list(); assert.deepEqual([r.from, r.at, r.repos[0].private, r.repos[0].extra], ['lab', 5, true, undefined]); assert.deepEqual(calls, ['off /api/repos?own=1', 'lab /api/repos?own=1']); calls.length = 0; assert.equal((await b.list({ alone: true })).code, 'no-gh'); assert.equal(calls.length, 0, 'asked for itself, it asks nobody else');
});

test('private names stay out of the portfolio and the export', () => {
  const r = demoRepos(); const hidden = r.repos.filter((x) => x.private).map((x) => x.name); assert.ok(hidden.length >= 3); assert.ok(!demoWorks().some((w) => hidden.includes(w.name))); assert.ok(!/repos\.js|hub\.repos|ownRepos/.test(fs.readFileSync(new URL('../src/repofolio.js', import.meta.url), 'utf8')), 'the export does not know the list');
});

test('projects: of two looks at the same time, the older one does not put back what it saw first', async () => {
  const { Hub } = await import('../src/hub.js'); const os = await import('node:os'); const path = await import('node:path'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-turn-'));
  try {
    fs.mkdirSync(path.join(dir, 'thing')); fs.writeFileSync(path.join(dir, 'thing', 'go.mod'), 'module thing'); const go = [];
    const h = { config: { projectRoots: [] }, projects: [], sizes: {}, weeks: {}, emit() {}, aboutOf() {}, projectInputs: () => new Promise((r) => go.push(() => r({}))) }; const look = () => Hub.prototype.refreshProjects.call(h);
    const first = look(); h.config = { projectRoots: [dir] }; const second = look(); go[1](); await second; assert.deepEqual(h.projects.map((p) => p.name), ['thing']); go[0](); await first; assert.deepEqual(h.projects.map((p) => p.name), ['thing']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
