// The drawing on a project's cover follows from what is said about it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// the page module without the page: only its drawings and its choice are needed
const src = fs.readFileSync(new URL('../web/covers.js', import.meta.url), 'utf8').split('// ---------- the cover itself')[0].replace(/^import .*$/gm, '').replace(/export /g, '');
const { COVERS, coverOf, drawing, seed } = new Function('raw', `${src};return { COVERS, coverOf, drawing, seed }`)((s) => s);

test('covers: chosen by the words, by what it is made with when there are none, and by its owner first', () => {
  for (const [about, want] of [['會自己排的鬧鐘', 'clock'], ['把上課錄音變成逐字稿', 'voice'], ['白天看台股，晚上逛美股', 'market'], ['在自己電腦上運作的 AI 衣櫃', 'wardrobe'], ['A bot that posts the weather', 'weather'], ['Keeps my recipes', 'food'], ['給小店用的預約網站', 'shop']]) assert.equal(coverOf({ about }), want, about);
  assert.equal(coverOf({ name: 'x', stack: ['static'] }), 'window'); assert.equal(coverOf({ name: 'x', stack: ['rust', 'docker'] }), 'code'); assert.equal(coverOf({ name: 'x', stack: ['docker'] }), 'layers'); assert.equal(coverOf({}), 'layers');
  assert.equal(coverOf({ about: '會自己排的鬧鐘', cover: 'game' }), 'game'); assert.equal(coverOf({ about: '會自己排的鬧鐘', cover: 'nope' }), 'clock');
});

test('covers: every drawing is whole, and the same project always looks the same', () => {
  for (const k of COVERS) for (const n of ['a', 'shop', '專案', 'x-y']) { const s = drawing(k, n); assert.ok(!/undefined|NaN|null/.test(s), k); assert.equal((s.match(/<(svg|g|text)\b/g) || []).length, (s.match(/<\/(svg|g|text)>/g) || []).length, k); assert.match(k, /^[a-z]{1,20}$/, 'can be stored'); assert.equal(s, drawing(k, n)); }
  assert.ok(seed('a') !== seed('b')); assert.ok(!drawing('clock', '<b>"').includes('<b>'));
});
