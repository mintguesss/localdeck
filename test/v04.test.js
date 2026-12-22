// Tests for 0.4: project detection across layouts and stacks, project sources
// (editors, AI tools, suggested folders, hand-added, hidden), refresh rates,
// GPU sampling and the Windows counter fallback, discovery and model folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';

import { classifyProject, scanRoot, discoverProjects } from '../src/collectors/projects.js';
import { codeStorageFolders, jetbrainsRecent, claudeCodeProjects, codexProjects, suggestRoots, editorRecents } from '../src/collectors/sources.js';
import { refreshOf, validate, merge, DEFAULTS } from '../src/config.js';
import { UtilSampler, gpusFromWindowsCounters } from '../src/collectors/gpu.js';
import { nameMatcher, candidatesFromSnapshot } from '../src/discover.js';
import { modelRoots, appModelDirs } from '../src/models.js';
import { createServer } from '../src/server/http.js';

const made = []; process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-v04-')); made.push(d); return d; };
const touch = (p, text = '') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

// A folder of projects laid out the ways people actually keep them.
function layout() {
  const root = tmp();
  touch(path.join(root, 'web-app', 'package.json'), '{"name":"web-app"}');
  touch(path.join(root, 'mono', 'package.json'), '{"workspaces":["packages/*"]}');
  touch(path.join(root, 'mono', 'packages', 'ui', 'package.json'), '{}');
  touch(path.join(root, 'engine', 'Cargo.toml'), '[workspace]\nmembers = ["a"]');
  touch(path.join(root, 'api', 'go.mod'), 'module api');
  touch(path.join(root, 'api', 'Dockerfile'), 'FROM scratch');
  touch(path.join(root, 'game', 'project.godot'), '');
  touch(path.join(root, 'desktop', 'App.sln'), '');
  touch(path.join(root, 'site', 'index.html'), '<p>');
  // github.com/org/repo style nesting
  touch(path.join(root, 'github.com', 'someorg', 'lib', 'pyproject.toml'), '');
  // a course folder with only a README that holds projects becomes a group
  touch(path.join(root, 'course', 'README.md'), '# course');
  touch(path.join(root, 'course', 'week1', 'requirements.txt'), '');
  touch(path.join(root, 'course', 'week2', 'analysis.ipynb'), '{}');
  // never descended into
  touch(path.join(root, 'web-app', 'node_modules', 'dep', 'package.json'), '{}');
  touch(path.join(root, 'node_modules', 'x', 'package.json'), '{}');
  touch(path.join(root, '_archive', 'old', 'package.json'), '{}');
  return root;
}

test('classifyProject: stacks, monorepos, weak markers', () => {
  const root = layout();
  assert.deepEqual(classifyProject(path.join(root, 'web-app')), { strong: true, stack: ['node'], monorepo: false });
  assert.equal(classifyProject(path.join(root, 'mono')).monorepo, true);
  assert.equal(classifyProject(path.join(root, 'engine')).monorepo, true);
  assert.deepEqual(classifyProject(path.join(root, 'api')).stack, ['go', 'docker']);
  assert.deepEqual(classifyProject(path.join(root, 'game')).stack, ['godot']);
  assert.deepEqual(classifyProject(path.join(root, 'desktop')).stack, ['dotnet']);
  assert.deepEqual(classifyProject(path.join(root, 'site')), { strong: false, stack: ['static'], monorepo: false });
  assert.deepEqual(classifyProject(path.join(root, 'course', 'week2')).stack, ['notebook']);
  assert.equal(classifyProject(path.join(root, 'github.com')), null);
});

test('scanRoot: nested layouts, groups, depth, skipped folders', () => {
  const root = layout();
  const found = scanRoot(root, { depth: 3 });
  const by = Object.fromEntries(found.map((p) => [path.relative(root, p.path).replace(/\\/g, '/'), p]));
  assert.deepEqual(Object.keys(by).sort(), ['api', 'course/week1', 'course/week2', 'desktop', 'engine', 'game', 'github.com/someorg/lib', 'mono', 'site', 'web-app']);
  assert.equal(by['github.com/someorg/lib'].group, 'github.com/someorg');
  assert.equal(by['course/week1'].group, 'course');
  assert.equal(by['web-app'].group, null);
  // a project stops the walk: the monorepo's packages are part of it
  assert.ok(!Object.keys(by).some((k) => k.startsWith('mono/')));
  // depth limits how far down it looks
  assert.ok(!scanRoot(root, { depth: 2 }).some((p) => p.path.endsWith('lib')));
  // a root that is itself a project is the one project
  assert.equal(scanRoot(path.join(root, 'web-app')).length, 1);
});

test('discoverProjects: manual, roots, services, editors; hidden; automatic roots', () => {
  const root = layout(); const other = tmp();
  touch(path.join(other, 'tool', 'pyproject.toml'));
  touch(path.join(other, 'notes', 'README.md'));
  const cfg = {
    projectRoots: [{ path: root, depth: 3 }], projects: [{ path: path.join(root, 'site'), name: 'My site' }],
    ignoreProjects: [path.join(root, 'game')], services: [{ id: 's', project: path.join(other, 'tool') }],
  };
  const recents = [{ path: path.join(root, 'api'), tool: 'VS Code' }, { path: path.join(other, 'notes'), tool: 'Cursor' }];
  const list = discoverProjects(cfg, { recents });
  const src = Object.fromEntries(list.map((p) => [p.name, p.source]));
  assert.equal(src['My site'], 'manual');
  assert.equal(src.api, 'folder');            // the folder scan found it first
  assert.equal(src.tool, 'service');
  assert.equal(src.notes, undefined);         // a README alone from an editor is not enough
  assert.equal(src.game, undefined);          // hidden
  assert.equal(list.filter((p) => p.name === 'site' || p.name === 'My site').length, 1);
  // sources can be turned off
  assert.equal(discoverProjects({ ...cfg, projectSources: { services: false } }, { recents }).some((p) => p.source === 'service'), false);
  // with no roots, suggested folders are scanned instead
  const auto = discoverProjects({ projectRoots: [], services: [] }, { autoRoots: [{ path: other }] });
  assert.deepEqual(auto.map((p) => p.name).sort(), ['notes', 'tool']);
  // a hand-added project owns the folders inside it
  const course = discoverProjects({ projectRoots: [root], projects: [{ path: path.join(root, 'course') }] });
  assert.deepEqual(course.filter((p) => p.path.includes('course')).map((p) => [p.name, p.source]), [['course', 'manual']]);
  // a disabled root is skipped
  assert.equal(discoverProjects({ projectRoots: [{ path: root, enabled: false }] }).length, 0);
});

test('editor and AI tool recents: VS Code family, JetBrains, Claude Code, Codex', async () => {
  const u = (name) => pathToFileURL(path.join(os.tmpdir(), name)).href;
  assert.deepEqual(codeStorageFolders({ profileAssociations: { workspaces: { [u('a')]: 'x', 'vscode-remote://wsl/b': 'y' } }, backupWorkspaces: { folders: [{ folderUri: u('c') }] }, windowsState: { lastActiveWindow: { folder: u('a') } } }).map((p) => path.basename(p)), ['a', 'c', 'a']);
  assert.deepEqual(jetbrainsRecent('<entry key="$USER_HOME$/code/x"><value/></entry><entry key="D:/y">', '/home/u').map((p) => p.replace(/\\/g, '/')), ['/home/u/code/x', 'D:/y']);
  assert.deepEqual(claudeCodeProjects({ projects: { 'D:/p/one': {}, '/home/u/two': {} } }), ['D:/p/one', '/home/u/two']);
  assert.deepEqual(codexProjects('[projects."/home/u/a"]\ntrust_level = "trusted"\n[projects."C:\\\\code\\\\b"]\n'), ['/home/u/a', 'C:\\code\\b']);
  // end to end on a fake home: only folders that exist, no temp or app-data noise
  const home = tmp(); const proj = path.join(home, 'work', 'svc'); touch(path.join(proj, 'go.mod'));
  const appdata = path.join(home, 'AppData', 'Roaming');
  touch(path.join(appdata, 'Code', 'User', 'globalStorage', 'storage.json'), JSON.stringify({ backupWorkspaces: { folders: [{ folderUri: pathToFileURL(proj).href }, { folderUri: 'file:///nope/missing' }] } }));
  touch(path.join(home, '.claude.json'), JSON.stringify({ projects: { [proj]: {}, [path.join(home, 'AppData', 'Local', 'Temp', 'x')]: {} } }));
  const r = await editorRecents({ env: { APPDATA: appdata, XDG_CONFIG_HOME: appdata }, platform: process.platform === 'darwin' ? 'linux' : process.platform, home });
  assert.deepEqual(r.map((x) => x.tool), ['VS Code']);
  assert.equal(r[0].path.toLowerCase(), path.resolve(proj).toLowerCase());
});

test('suggestRoots: common folders and where recent projects live, never twice', () => {
  const home = tmp();
  touch(path.join(home, 'code', 'a', 'package.json'), '{}');
  touch(path.join(home, 'code', 'b', 'go.mod'));
  touch(path.join(home, 'Documents', 'GitHub', 'c', '.git', 'HEAD'));
  touch(path.join(home, 'dev', 'empty.txt'));
  const elsewhere = tmp(); touch(path.join(elsewhere, 'x', 'Cargo.toml')); touch(path.join(elsewhere, 'y', 'mix.exs'));
  const recents = [{ path: path.join(elsewhere, 'x'), tool: 'Cursor' }, { path: path.join(elsewhere, 'y'), tool: 'Claude Code' }];
  const s = suggestRoots({ home, recents });
  const names = s.map((x) => [path.relative(home, x.path) || x.path, x.count, x.why]);
  assert.deepEqual(names.find((n) => n[0] === 'code'), ['code', 2, 'common']);
  assert.ok(names.some((n) => n[0] === path.join('Documents', 'GitHub')));
  assert.ok(!names.some((n) => n[0] === 'dev'));               // no projects in it
  assert.ok(s.some((x) => x.path === path.resolve(elsewhere) && x.why === 'recent'));
  // folders already scanned are not suggested again
  assert.ok(!suggestRoots({ home, recents, configured: [path.join(home, 'code')] }).some((x) => x.path.endsWith('code')));
});

test('refresh rates: defaults, older keys, limits, validation', () => {
  const d = refreshOf(merge(DEFAULTS, {}));
  assert.equal(d.tickSec, 8); assert.equal(d.projectsMin, 5); assert.equal(d.sizesHours, 24); assert.equal(d.gpuSampleMs, 1000);
  const legacy = refreshOf(merge(DEFAULTS, { tickSeconds: 4, maintenance: { sizeScanHours: 6 }, models: { scanHours: 3 } }));
  assert.equal(legacy.tickSec, 4); assert.equal(legacy.sizesHours, 6); assert.equal(legacy.modelsHours, 3);
  const r = refreshOf(merge(DEFAULTS, { tickSeconds: 4, refresh: { tickSec: 0.1, peersSec: 99999, projectsMin: 2 } }));
  assert.equal(r.tickSec, 2); assert.equal(r.peersSec, 3600); assert.equal(r.projectsMin, 2);
  assert.match(validate(merge(DEFAULTS, { refresh: { tickSec: -1 } })).join(), /refresh\.tickSec/);
  assert.match(validate(merge(DEFAULTS, { projectRoots: [{ path: 'x', depth: 9 }] })).join(), /depth/);
  assert.deepEqual(validate(merge(DEFAULTS, { projectRoots: ['D:/code', { path: 'E:/x', depth: 2 }] })), []);
});

test('GPU: averaged utilization and the Windows counter fallback', () => {
  const s = new UtilSampler();
  const now = 1_000_000;
  for (const [dt, u] of [[-9000, 90], [-3000, 0], [-2000, 100], [-1000, 20], [0, 0]]) s.add(`0, ${u}`, now + dt);
  s.add('garbage', now);
  assert.deepEqual(s.stats(0, 8000, now), { avg: 30, peak: 100, n: 4 });
  assert.equal(s.stats(1, 8000, now), null);
  const gpus = gpusFromWindowsCounters({
    adapters: [{ name: 'Intel(R) UHD Graphics 770', memMB: 2048 }, { name: 'AMD Radeon RX 7900 XTX', memMB: 24560 }, { name: 'Microsoft Basic Render Driver', memMB: 0 }],
    usage: [{ luid: 'a', dedicatedMB: 0, utilPct: 3 }, { luid: 'b', dedicatedMB: 5120, utilPct: 61 }, { luid: 'c', dedicatedMB: 0, utilPct: 0 }],
  });
  assert.deepEqual(gpus.map((g) => [g.vendor, g.totalMB, g.usedMB, g.utilPct]), [['amd', 24560, 5120, 61], ['intel', 2048, 0, 3]]);
});

test('discovery: extra process names to skip or treat as services', () => {
  const m = nameMatcher(['myserver', '/worker-\\d+/']);
  assert.ok(m.test('myserver.exe') && m.test('worker-12') && !m.test('worker-x'));
  assert.equal(nameMatcher([]), null);
  const snap = { processes: [{ pid: 10, ppid: 1, name: 'myserver.exe', cmd: 'myserver --port 7000' }, { pid: 11, ppid: 1, name: 'noisy.exe', cmd: 'noisy' }], listen: [{ port: 7000, pid: 10 }, { port: 7100, pid: 11 }], gpuProcesses: [] };
  const base = { snap, services: [], projects: [] };
  assert.equal(candidatesFromSnapshot(base).length, 0);
  const found = candidatesFromSnapshot({ ...base, discover: { runtimes: ['myserver', 'noisy'], ignoreProcesses: ['noisy'] } });
  assert.deepEqual(found.map((c) => c.service.ports), [[7000]]);
});

test('model folders: desktop apps, folders added by hand, models inside projects', () => {
  const home = tmp(); const gpt = path.join(home, 'AppData', 'Local', 'nomic.ai', 'GPT4All'); fs.mkdirSync(gpt, { recursive: true });
  const dirs = appModelDirs({ LOCALAPPDATA: path.join(home, 'AppData', 'Local'), APPDATA: path.join(home, 'AppData', 'Roaming') }, 'win32', home);
  assert.ok(dirs.some(([d, l]) => d === gpt && l === 'GPT4All'));
  assert.ok(dirs.some(([, l]) => l === 'Jan') && dirs.some(([, l]) => l === 'llama.cpp'));
  const mine = tmp(); const inProject = tmp();
  const roots = modelRoots({ models: { dirs: [mine] } }, {}, [{ dir: inProject, label: 'proj' }]);
  assert.equal(roots.find((r) => r.dir === mine).auto, false);
  assert.equal(roots.find((r) => r.dir === inProject).auto, true);
  assert.ok(!modelRoots({ models: { dirs: [], projectDirs: false } }, {}, [{ dir: inProject, label: 'proj' }]).some((r) => r.dir === inProject));
});

test('project sources API: folders must exist, hidden list, refresh limits', async () => {
  const root = layout();
  const hub = new EventEmitter();
  hub.projects = []; hub.lastRun = {}; hub.state = {}; hub.audit = () => {};
  hub.runJob = async () => {}; hub.startTimers = () => { hub.restarted = true; };
  hub.projectSourcesInfo = () => ({ roots: config.projectRoots, hidden: config.ignoreProjects });
  hub.refreshInfo = () => ({ values: refreshOf(config) });
  hub.jobs = () => ({ projects: {} });
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'config.json'), '{"auth":{"token":"t"}}');
  const config = merge(DEFAULTS, { auth: { token: 't' } }); config.__file = path.join(dir, 'config.json'); config.stateDir = dir;
  const server = createServer({ hub, config, logger: { warn() {} } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json', 'x-localdeck': '1' }, body: JSON.stringify(body) });
  try {
    const bad = await post('/api/projects/sources', { roots: [{ path: path.join(root, 'nope') }] });
    assert.equal(bad.status, 400); assert.match((await bad.json()).error, /not a folder/);
    const ok = await post('/api/projects/sources', { roots: [{ path: root, depth: 9 }], hidden: [path.join(root, 'api'), path.join(root, 'api')] });
    assert.equal(ok.status, 200);
    const saved = JSON.parse(fs.readFileSync(config.__file, 'utf8'));
    assert.deepEqual(saved.projectRoots, [{ path: path.resolve(root), depth: 6 }]);
    assert.equal(saved.ignoreProjects.length, 1);
    const h = await post('/api/projects/hide', { path: path.join(root, 'api'), hidden: false });
    assert.equal(h.status, 200); assert.deepEqual(JSON.parse(fs.readFileSync(config.__file, 'utf8')).ignoreProjects, []);
    const rf = await post('/api/refresh', { values: { tickSec: 1, projectsMin: 30, peersSec: '' } });
    assert.equal(rf.status, 200); assert.ok(hub.restarted);
    assert.deepEqual(JSON.parse(fs.readFileSync(config.__file, 'utf8')).refresh, { tickSec: 2, projectsMin: 30 });
    assert.equal((await post('/api/refresh', { values: { tickSec: -5 } })).status, 400);
    assert.equal((await post('/api/refresh/run', { job: 'rm -rf' })).status, 400);
  } finally { server.close(); }
});
