// Dragging: what is let go beside a target does nothing, and nothing leaves this computer unasked.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// the page modules, run against a small stand-in for the page
const page = (file) => fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
function box() { const on = {}; return { on, add: (k, f) => { (on[k] ||= []).push(f); }, fire: async (k, e) => { const ev = { prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...e }; for (const f of on[k] || []) await f(ev); return ev; } }; }
const node = (o = {}) => ({ className: '', dataset: {}, style: {}, offsetWidth: 100, offsetHeight: 80, classList: { add() {}, remove() {}, toggle() {} }, remove() { this.gone = true; }, append() {}, setAttribute() {}, querySelector: () => node(), addEventListener() {}, matches: () => false, closest: () => null, ...o });

test('a project: put into a group, or let go elsewhere, or taken back with Escape', async () => {
  const w = box(); const moved = []; let under = null; const S = { projects: [{ id: 'shop', name: 'shop' }] };
  const document = { documentElement: node(), body: node(), createElement: () => node(), elementsFromPoint: () => (under ? [node({ closest: () => under })] : []) };
  const make = new Function('S', 'html', 'set', 't', 'coverP', 'ORDER', 'projects', 'stage', 'stageOf', 'document', 'addEventListener', 'removeEventListener', 'setTimeout', 'clearTimeout', 'navigator', 'innerWidth', 'innerHeight', `${page('move.js')};return { moving }`);
  let hold = null; const { moving } = make(S, () => '', () => {}, (k) => k, () => '', ['active', 'done'], () => {}, (p, k) => moved.push([p.id, k]), () => 'active', document, w.add, () => {}, (f) => { hold = f; return 1; }, () => { hold = null; }, {}, 1000, 800);
  const src = node({ getAttribute: () => '#projects/shop' }); const down = (type = 'mouse') => w.fire('pointerdown', { target: node({ closest: () => src }), button: 0, isPrimary: true, pointerType: type, clientX: 10, clientY: 10 }); const go = (x) => w.fire('pointermove', { clientX: x, clientY: 10, buttons: 1 }); const up = () => w.fire('pointerup', { clientX: 90, clientY: 10 }); const zone = (k) => node({ dataset: { zone: k } });
  await down(); await go(13); assert.equal(moving(), false, 'a click with a shaky hand opens it'); await up(); assert.deepEqual(moved, []);
  await down(); await go(60); assert.equal(moving(), true); under = null; await up(); assert.equal(moving(), false); assert.deepEqual(moved, [], 'beside the groups');
  await down(); under = zone('active'); await go(60); await up(); assert.deepEqual(moved, [], 'where it is already');
  await down(); under = zone('done'); await go(60); const esc = await w.fire('keydown', { key: 'Escape' }); assert.ok(esc.prevented); assert.equal(moving(), false); await up(); assert.deepEqual(moved, [], 'taken back');
  await down(); await go(60); await up(); assert.deepEqual(moved, [['shop', 'done']]);
  await down('touch'); await go(60); assert.equal(moving(), false, 'a finger that moves is scrolling'); await up(); await down('touch'); hold(); assert.equal(moving(), true); await up(); assert.equal(moved.length, 2);
});

test('files: a picture of the page is not one, beside a computer sends nothing, on one it asks first', async () => {
  const w = box(); const sent = []; let answer = false; const asked = []; let open = null; let layer = null;
  const src = page('share.js'); const cut = src.slice(src.indexOf('// ---------- dragging into the window'), src.indexOf('// told by the server')); const S = { cfg: {}, demo: false };
  const make = new Function('S', 'W', 'targets', 'learn', 'ask', 'baseOf', 'spotOf', 'set', 'html', 'icon', 'PC_ICON', 't', 'bytes', 'dialog', 'toast', 'sendFiles', '$', 'document', 'addEventListener', `${cut};dropBind()`.replace('AT)', 'false)'));
  make(S, { d: {} }, () => [{ name: 'laptop', ok: true, spot: 'desktop' }], async () => {}, async () => ({}), () => '', () => '', () => {}, () => '', () => '', {}, (k, v) => `${k} ${v?.x || ''}`, () => '', async (c, b) => { asked.push(b.length); return answer; }, () => {}, (f, to) => sent.push([f.length, to]), (q) => (q === '#dropTo' ? layer : null), { querySelector: () => open, querySelectorAll: () => [], createElement: () => node({ remove() { layer = null; } }), body: { append: (x) => { layer = x; } } }, w.add);
  const files = { types: ['Files'], items: [], files: [{ name: 'a.txt', size: 1 }] }; const on = node({ classList: { contains: () => false }, dataset: { dropto: 'laptop' } }); const at = (el) => ({ target: node({ closest: (q) => (q === '[data-dropto]' ? el : null) }), dataTransfer: { ...files } });
  assert.ok((await w.fire('dragstart', { target: node({ matches: () => true }), dataTransfer: files })).prevented, 'a picture stays where it is'); assert.ok((await w.fire('dragstart', { target: node({ querySelector: () => node() }), dataTransfer: { types: [] } })).prevented, 'and so does a cover'); 
  await w.fire('dragenter', at(null)); assert.ok(layer); await w.fire('drop', at(null)); assert.equal(layer, null); assert.deepEqual([sent, asked], [[], []], 'beside it, with only one computer to choose from');
  await w.fire('drop', at(on)); assert.deepEqual([sent, asked], [[], [2]], 'asked, and said no'); answer = true; await w.fire('drop', at(on)); assert.deepEqual(sent, [[1, 'laptop']]);
  open = node(); await w.fire('dragenter', at(null)); assert.equal(layer, null, 'not over a question'); assert.ok((await w.fire('drop', at(null))).prevented, 'and the browser does not open the file instead'); assert.equal(sent.length, 1);
});
