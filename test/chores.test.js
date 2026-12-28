// The assistant looks after the computer: it looks, and proposes; nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DemoHub, demoConfig, demoAssistant } from '../src/demo.js';
import { createAssistant, makeToolRunner } from '../src/ai/assistant.js';
import { CHORES, PARTS, inShort, lookAt } from '../src/ai/chores.js';

const dirs = []; const make = async () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-chores-')); dirs.push(d); const hub = new DemoHub(demoConfig(d)); await hub.refreshProjects(); await hub.tick(); return hub; };
test.after(() => { for (const d of dirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* the system clears it */ } });
const wish = (r, x) => r.run('propose_chore', { targets: [], minutes: 0, why: 'w', ...x });

test('chores: it can look at every side of the computer, and at nothing when that is switched off', async () => {
  const hub = await make(); for (const p of PARTS) { const d = await lookAt(hub, p); assert.ok(!d.error, p); assert.ok(JSON.stringify(d).length > 40, p); } assert.ok((await lookAt(hub, 'passwords')).error);
  const starts = await lookAt(hub, 'startup'); assert.ok(!JSON.stringify(starts).includes('-silent'), 'command lines may hold secrets and are left out');
  const s = await inShort(hub); assert.ok(JSON.stringify(s).length < 5000, 'fits beside the state'); assert.ok(s.canClean.some((x) => x.id === 'pip'));
  assert.ok((await lookAt({ computer: { on: false } }, 'space')).error); assert.equal(await inShort({}), null);
});

test('chores: a proposal carries exactly what the Computer page would be asked for, and runs nothing', async () => {
  const hub = await make(); const r = makeToolRunner(hub); const jobs = hub.computer.jobs.length;
  assert.deepEqual((await wish(r, { do: 'clean', targets: ['pip', 'chrome', 'nope'] })).notPossible, ['chrome', 'nope']); assert.ok((await wish(r, { do: 'close', targets: ['Chatty'] })).ok); assert.ok((await wish(r, { do: 'startup-off', targets: ['Steam'] })).ok); assert.ok((await wish(r, { do: 'empty-bin', targets: ['c:'] })).ok); assert.ok((await wish(r, { do: 'update', targets: ['Git'] })).ok); assert.ok((await wish(r, { do: 'backup', targets: ['photos'] })).ok); assert.ok((await wish(r, { do: 'shutdown', minutes: 30 })).ok);
  assert.deepEqual(r.proposals.map((p) => [p.kind, p.params]), [['clean', { ids: ['pip'] }], ['end', { key: 'chatty' }], ['startup', { id: 'user||Steam', on: false }], ['bin', { drive: 'C' }], ['update', { ids: ['Git.Git'] }], ['copy', { id: 'photos' }], ['power', { action: 'shutdown', delaySec: 1800 }]]);
  await wish(r, { do: 'close', targets: ['chatty'] }); assert.equal(r.proposals.length, 7, 'the same thing is offered once'); assert.equal(hub.computer.jobs.length, jobs); assert.equal(hub.computer.pendingPower, null);
  for (const p of r.proposals) assert.ok(!(await hub.computer.prepare(p.kind, p.params)).error, `the page can plan ${p.chore}`);
});

test('chores: what has to stay is refused, with a reason the assistant can pass on', async () => {
  const hub = await make(); const r = makeToolRunner(hub); const no = async (x, re) => assert.match((await wish(r, x)).error || 'allowed', re, JSON.stringify(x));
  await no({ do: 'format', targets: ['C'] }, /must be one of/); await no({ do: 'clean' }, /empty/); await no({ do: 'clean', targets: ['chrome'] }, /running/); await no({ do: 'close', targets: ['ComfyUI'] }, /service/); await no({ do: 'close', targets: ['Windows'] }, /cannot be closed/); await no({ do: 'close', targets: ['nobody.exe'] }, /no such program/);
  await no({ do: 'startup-off', targets: ['Mesh VPN'] }, /administrator/); await no({ do: 'startup-on', targets: ['Steam'] }, /already on/); await no({ do: 'trash', targets: ['C:\\Windows'] }, /none of these/); await no({ do: 'trash', targets: ['C:\\Users\\demo\\made-up.txt'] }, /not seen/); await no({ do: 'trash', targets: ['..\\..\\x'] }, /not seen/);
  assert.equal(r.proposals.length, 0); assert.ok((await wish(r, { do: 'trash', targets: ['D:\\Games\\Old Launcher'] })).ok); assert.deepEqual(r.proposals[0].params, { paths: ['D:\\Games\\Old Launcher'] });
});

test('chores: an AI tool that answers in text gets the ids along and says what it wants in a line of its own', async () => {
  const hub = await make(); let asked = ''; hub.toolbox = { find: () => ({ path: 'x' }), list: [{ id: 'claude', found: true, signedIn: true }] }; hub.workDir = dirs.at(-1);
  const askImpl = ({ prompt }) => { asked = prompt; return { promise: Promise.resolve({ state: 'done', ms: 1, answer: '19 GB can go.\nCHORE {"do":"clean","targets":["pip","temp"],"minutes":0,"why":"Rebuilt when needed"}\nCHORE {"do":"wipe","targets":["C"]}' }) }; };
  const a = await createAssistant({ config: { ai: { provider: 'tool:claude' } }, hub, askImpl }); const r = await a.chat([{ role: 'user', content: 'tidy up' }]);
  assert.equal(r.reply, '19 GB can go.'); assert.deepEqual(r.proposals.map((p) => [p.chore, p.params.ids]), [['clean', ['pip', 'temp']]]); assert.match(asked, /<computer>/); assert.match(asked, /"id":"pip"/); assert.match(asked, /PM2, Docker/, 'what starts the services is not to be switched off'); for (const c of CHORES) assert.ok(asked.includes(c), c); assert.ok(!/propose_|get_computer/.test(asked), 'no names of tools it does not have');
});

test('chores: the demo tidies up with proposals that work', async () => {
  const hub = await make(); const a = demoAssistant(hub); const r = await a.chat([{ role: 'user', content: '幫我整理這台電腦' }]); assert.deepEqual([...new Set(r.proposals.map((p) => p.chore))], ['clean', 'close', 'startup-off']); assert.match(r.reply, /19\.8 GB/);
  const p = await hub.computer.prepare('clean', r.proposals[0].params); const x = await hub.computer.run(p.id, {}); await hub.computer.jobs.find((j) => j.id === x.job).done; assert.ok((await a.chat([{ role: 'user', content: 'tidy up' }])).proposals.every((q) => q.chore !== 'clean'), 'what was cleaned is not offered again');
});

test('chores: a box that opens as another one closes is not taken for closed', () => {
  // Chromium tells of the closing one frame later, when the next box is open already
  for (const f of ['doing.js', 'computer.js', 'app.js']) { const s = fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'); assert.ok(!/onclose = \(\) => (out|resolve)\(/.test(s), f); }
  const css = fs.readFileSync(new URL('../web/style.css', import.meta.url), 'utf8'); assert.match(css, /\.confirm > \.row:last-child \{ position: sticky/); assert.match(css, /\.ak-do section/);
});
