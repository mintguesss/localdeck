// A cover for every project, so one is told from another without reading. The
// picture of its website where the portfolio has one; otherwise a drawing of what
// the project is for, chosen by the words that describe it. Its owner may pick another.
import { html, raw } from './app.js';
import { ROOT } from './base.js';

// ---------- the pen: shapes in four shades (0 the paper … 3 the brightest), on 320 × 200 ----------
const R = (x, y, w, h, r, k, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" class="f${k}" ${o}/>`;
const C = (x, y, r, k, o = '') => `<circle cx="${x}" cy="${y}" r="${r}" class="f${k}" ${o}/>`;
const P = (d, k, o = '') => `<path d="${d}" class="f${k}" ${o}/>`;
const L = (d, k, w = 6, o = '') => `<path d="${d}" class="l${k}" stroke-width="${w}" ${o}/>`;
const turn = (a, x, y) => `transform="rotate(${a} ${x} ${y})"`; const each = (l, f) => l.map(f).join('');

const DRAW = {
  clock: () => C(118, 56, 19, 2) + C(202, 56, 19, 2) + L('M126 154l-13 15M194 154l13 15', 2, 9) + C(160, 108, 62, 2) + C(160, 108, 48, 0) + each([0, 90, 180, 270], (a) => R(158, 66, 4, 9, 2, 2, turn(a, 160, 108))) + L('M160 108V80M160 108l19 12', 3, 7) + C(160, 108, 5, 3) + L('M84 92c-6 12-6 26 0 38M236 92c6 12 6 26 0 38', 1, 6),
  wardrobe: () => L('M58 44H262', 1, 7) + each([[-58, -5, 1], [58, 5, 1], [0, 0, 2]], ([x, a, k]) => `<g transform="translate(${x} 0) rotate(${a} 160 44)">${L('M160 62V52c0-9 13-9 13-17', k === 2 ? 3 : 1, 5)}${P('M138 62l-44 24 15 32 17-8v58q0 6 6 6h56q6 0 6-6v-58l17 8 15-32-44-24c-6 14-38 14-44 0Z', k)}${k === 2 ? R(172, 104, 15, 18, 3, 3) : ''}</g>`),
  market: () => each([[62, 112, 152, 98, 162, 2], [92, 96, 134, 82, 146, 2], [122, 104, 140, 90, 152, 1], [152, 74, 118, 60, 130, 2], [182, 84, 108, 70, 120, 1], [212, 50, 92, 38, 106, 2], [242, 36, 68, 24, 84, 2]], ([x, a, b, h, l, k]) => L(`M${x + 8} ${h}V${l}`, k, 4) + R(x, a, 16, b - a, 4, k)) + L('M50 150C96 140 116 122 152 116S216 90 268 48', 3, 5) + C(268, 48, 8, 3),
  voice: () => C(160, 100, 72, 1, 'opacity=".6"') + each([10, 22, 14, 34, 52, 30, 66, 92, 58, 104, 76, 42, 84, 48, 26, 56, 32, 16, 24, 10], (h, i) => R(52 + i * 11, 100 - h / 2, 6, h, 3, i > 5 && i < 13 ? 3 : 2)),
  money: () => P('M232 100A56 56 0 1 1 176 44V100Z', 1) + P('M186 34A56 56 0 0 1 242 90H186Z', 3) + each([[70, 5], [112, 3]], ([x, n]) => each([...Array(n).keys()], (i) => `<ellipse cx="${x + 14}" cy="${160 - i * 15}" rx="27" ry="10" class="f${i % 2 ? 3 : 2}"/><path d="M${x - 13} ${160 - i * 15}v-6a27 10 0 0 0 54 0v6a27 10 0 0 1-54 0Z" class="f2"/>`)),
  cards: () => each([[-14, 1], [-2, 2], [10, 3]], ([a, k], i) => `<g ${turn(a, 160, 210)}>${R(92, 56 + i * 6, 136, 86, 12, k)}${i === 2 ? R(92, 84, 136, 14, 0, 2) + R(106, 116, 44, 8, 4, 0, 'opacity=".55"') + C(206, 126, 10, 2) : ''}</g>`),
  scan: () => each([...'0000000', ...'0111100', ...'0000100', ...'0011000', ...'0000100', ...'0111100', ...'0000000'], (v, i) => R(104 + (i % 7) * 16, 44 + Math.floor(i / 7) * 16, 13, 13, 3, v === '1' ? 3 : 1)) + L('M84 60V34q0-8 8-8h26M236 60V34q0-8-8-8h-26M84 140v26q0 8 8 8h26M236 140v26q0 8-8 8h-26', 2, 6) + R(76, 98, 168, 4, 2, 2),
  door: () => P('M196 170 268 186H136l-8-16Z', 1) + R(100, 26, 96, 146, 8, 1) + R(110, 36, 76, 136, 4, 3, 'opacity=".9"') + P('M110 36 160 50V184l-50-12Z', 2) + C(150, 116, 5, 3) + L('M216 84c10 9 10 23 0 32M232 72c18 17 18 39 0 56', 2, 6),
  stage: () => P('M60 18 128 172H20Z', 1, 'opacity=".7"') + P('M260 18 300 172H192Z', 1, 'opacity=".7"') + P('M160 14 220 172H100Z', 2, 'opacity=".45"') + P('M160 60l11 24 26 3-19 18 5 26-23-13-23 13 5-26-19-18 26-3Z', 3) + each([24, 58, 92, 126, 160, 194, 228, 262, 296], (x, i) => C(x, 178 + (i % 2) * 6, 19, i % 3 ? 2 : 1)),
  gallery: () => R(60, 40, 112, 84, 8, 1) + R(118, 66, 146, 102, 10, 3) + R(127, 75, 128, 84, 5, 0) + C(222, 98, 10, 3) + P('M127 159v-22l32-34 27 30 16-16 53 42Z', 2) + R(204, 34, 44, 22, 6, 2) + R(60, 134, 48, 34, 7, 2),
  gauge: () => L('M84 142a76 76 0 0 1 152 0', 1, 20) + L('M84 142a76 76 0 0 1 114-66', 2, 20) + L('M160 142l30-46', 3, 8) + C(160, 142, 12, 3) + each([0, 1, 2, 3, 4, 5], (i) => R(110 + i * 17.4, 168, 12, 6, 3, i < 4 ? 2 : 1)),
  route: () => P('M46 52 112 32l96 20 66-20v116l-66 20-96-20-66 20Z', 1) + P('M112 32l96 20v116l-96-20Z', 2, 'opacity=".45"') + L('M78 134c20-34 46 10 66-22s30-44 72-28', 3, 5, 'stroke-dasharray="1 11"') + C(78, 134, 8, 3) + P('M226 98c-16-20-24-28-24-40a24 24 0 0 1 48 0c0 12-8 20-24 40Z', 2) + C(226, 58, 9, 3),
  lab: () => P('M142 34v48L98 154q-8 16 10 16h104q18 0 10-16L178 82V34Z', 1) + P('M124 112h72l26 42q8 16-10 16H108q-18 0-10-16Z', 2) + R(132, 26, 56, 12, 6, 3) + C(146, 142, 9, 3) + C(174, 128, 6, 3) + C(182, 152, 5, 0) + C(214, 60, 9, 2) + C(236, 38, 5, 3),
  food: () => L('M130 62c-10-14 10-20 0-36M160 58c-10-14 10-20 0-36M190 62c-10-14 10-20 0-36', 1, 6) + C(136, 90, 20, 3) + C(172, 84, 24, 1) + C(202, 94, 15, 2) + P('M80 94h160c0 44-28 70-56 74h-48c-28-4-56-30-56-74Z', 2) + R(122, 164, 76, 10, 5, 3),
  game: () => P('M106 58h108c36 0 54 34 60 78 4 28-26 38-46 14l-12-14H104l-12 14c-20 24-50 14-46-14 6-44 24-78 60-78Z', 2) + R(94, 90, 40, 13, 4, 3) + R(107.5, 76.5, 13, 40, 4, 3) + C(206, 80, 8, 3) + C(206, 114, 8, 3) + C(189, 97, 8, 3) + C(223, 97, 8, 3) + R(148, 76, 24, 7, 3.5, 0),
  notes: () => R(90, 34, 116, 142, 10, 1) + R(104, 26, 116, 142, 10, 3) + each([52, 72, 92, 112, 132], (y, i) => R(126, y, [76, 62, 76, 48, 30][i], 7, 3.5, i === 1 ? 2 : 0, i === 1 ? '' : 'opacity=".4"')) + each([46, 74, 102, 130], (y) => R(96, y, 18, 8, 4, 2)) + `<g ${turn(38, 226, 110)}>${R(218, 62, 16, 80, 4, 2)}${P('M218 142h16l-8 20Z', 3)}</g>`,
  calendar: () => R(82, 40, 156, 132, 14, 1) + P('M96 40h128q14 0 14 14v20H82V54q0-14 14-14Z', 2) + R(112, 28, 10, 26, 5, 3) + R(198, 28, 10, 26, 5, 3) + each([...Array(15).keys()], (i) => R(98 + (i % 5) * 26, 88 + Math.floor(i / 5) * 26, 18, 18, 5, i === 8 ? 3 : 2, i === 8 ? '' : 'opacity=".5"')) + L('M181 122l5 6 9-11', 0, 4),
  nodes: () => L('M96 62C130 62 124 100 156 100M96 142C130 142 124 100 156 100M176 100c30 0 24-44 54-44M176 100c30 0 24 44 54 44', 1, 6) + R(56, 42, 56, 40, 10, 2) + R(56, 122, 56, 40, 10, 2) + R(134, 76, 56, 48, 12, 3) + R(212, 38, 52, 36, 10, 1) + R(212, 126, 52, 36, 10, 1) + each([[230, 56], [246, 56], [230, 144], [246, 144]], ([x, y]) => C(x, y, 4, 3)) + P('M154 90l18 10-18 10Z', 0),
  chat: () => P('M76 34h112q16 0 16 16v44q0 16-16 16h-74l-26 22v-22H76q-16 0-16-16V50q0-16 16-16Z', 2) + P('M146 84h98q16 0 16 16v40q0 16-16 16h-8v20l-24-20h-66q-16 0-16-16v-40q0-16 16-16Z', 3) + each([170, 195, 220], (x) => C(x, 120, 7, 0)) + R(80, 54, 84, 8, 4, 0, 'opacity=".5"') + R(80, 72, 40, 8, 4, 0, 'opacity=".5"'),
  terminal: () => R(64, 36, 192, 130, 14, 1) + P('M78 36h164q14 0 14 14v14H64V50q0-14 14-14Z', 2) + each([82, 98, 114], (x) => C(x, 50, 4.5, 0)) + L('M90 90l18 16-18 16', 3, 8) + R(122, 114, 52, 9, 4.5, 2) + R(90, 138, 96, 7, 3.5, 2, 'opacity=".5"'),
  shop: () => R(86, 84, 148, 88, 6, 1) + R(100, 104, 58, 42, 5, 3) + R(174, 104, 40, 68, 5, 2) + C(206, 140, 3.5, 3) + P('M88 36h144l18 44H70Z', 2) + each([0, 1, 2, 3, 4], (i) => P(`M${70 + i * 36} 80h36a18 18 0 0 1-36 0Z`, i % 2 ? 2 : 3)) + each([1, 3], (i) => P(`M${88 + i * 28.8} 36h28.8l${[0, -3.6, 0, 10.8][i]} 44h-36Z`, 3, 'opacity=".35"')),
  person: () => R(66, 40, 188, 124, 14, 1) + C(120, 88, 20, 3) + P('M86 146c0-44 68-44 68 0Z', 3) + R(172, 72, 62, 9, 4.5, 2) + R(172, 94, 48, 7, 3.5, 2, 'opacity=".6"') + R(172, 112, 56, 7, 3.5, 2, 'opacity=".6"') + R(172, 134, 30, 12, 6, 2),
  camera: () => R(70, 56, 180, 112, 18, 1) + P('M124 56l10-18h52l10 18Z', 2) + C(160, 112, 44, 2) + C(160, 112, 30, 0) + C(160, 112, 17, 3) + C(152, 104, 5, 0) + C(228, 78, 6, 3),
  alarm: () => P('M160 26l74 26v46c0 40-30 62-74 80-44-18-74-40-74-80V52Z', 1) + P('M160 48l54 19v32c0 28-20 44-54 58-34-14-54-30-54-58V67Z', 2) + L('M136 100l18 18 32-36', 3, 10),
  weather: () => C(196, 78, 34, 3) + each([0, 45, 90, 135, 180, 225, 270, 315], (a) => R(193, 26, 6, 14, 3, 3, turn(a, 196, 78))) + P('M104 150a32 32 0 0 1 2-64 44 44 0 0 1 84-4 34 34 0 0 1 14 68Z', 2) + L('M112 166l-6 14M146 166l-6 14M180 166l-6 14', 1, 6),
  window: (n) => R(56, 32, 208, 140, 14, 1) + P('M70 32h180q14 0 14 14v14H56V46q0-14 14-14Z', 2) + each([74, 90, 106], (x) => C(x, 46, 4.5, 0)) + (n % 2 ? R(72, 76, 86, 80, 7, 3) + R(170, 76, 78, 10, 5, 2) + R(170, 96, 60, 8, 4, 2, 'opacity=".6"') + R(170, 130, 46, 20, 10, 3) : R(72, 76, 176, 34, 7, 2) + R(72, 120, 52, 36, 7, 3) + R(134, 120, 52, 36, 7, 2, 'opacity=".6"') + R(196, 120, 52, 36, 7, 3)),
  code: (n) => L('M116 60 70 100l46 40', 2, 15) + L('M204 60l46 40-46 40', 2, 15) + L('M178 44l-36 112', 3, 13) + (n % 2 ? C(270, 48, 8, 1) + C(48, 150, 12, 1) : C(48, 48, 9, 1) + C(274, 150, 13, 1)),
  layers: () => P('M160 92 256 134l-96 42-96-42Z', 1) + P('M160 62l96 42-96 42-96-42Z', 2) + P('M160 30l96 42-96 42-96-42Z', 3),
};

// ---------- which one ----------
const WORDS = [
  ['clock', /鬧鐘|時鐘|倒數|排程|alarm|clock|timer|countdown|cron\b/i], ['wardrobe', /衣櫃|衣服|穿搭|試穿|時尚|wardrobe|clothes|outfit|fashion/i], ['market', /股|看盤|期貨|加密貨幣|交易|stock|trading|crypto|invest/i], ['voice', /轉錄|逐字稿|錄音|語音|音檔|podcast|transcri|speech|audio|voice|record/i],
  ['money', /財務|記帳|預算|帳單|花費|budget|financ|expense|money|billing/i], ['cards', /會員|集點|優惠券|member|loyalty|coupon|flash ?card/i], ['scan', /手寫|辨識|偵測|分類器|mnist|ocr|recogni|classif|detect|computer vision/i], ['door', /開門|門鎖|鑰匙|門禁|智慧家庭|\bdoor|smart home|\bkeys?\b|knob/i],
  ['stage', /粉絲|演唱|音樂|歌|明星|music|concert|\bfan|song|band\b/i], ['gallery', /作品集|相簿|照片|產圖|圖庫|portfolio|photo|gallery|image gen/i], ['gauge', /儀表|用量|額度|監控|電腦上跑|monitor|dashboard|quota|limits?\b|usage|metrics/i], ['route', /規劃|修業|選課|課程地圖|路線|旅|地圖|roadmap|course plan|travel|\btrip|\bmap\b/i],
  ['lab', /實驗|研究|\blab\b|laborator|research|science/i], ['food', /食材|餐|料理|食譜|咖啡|food|recipe|restaurant|kitchen|coffee/i], ['game', /遊戲|手遊|\bgames?\b|azur|minecraft|\bfgo\b|gacha/i], ['weather', /天氣|氣溫|溫度|降雨|weather|temperature|forecast/i], ['notes', /筆記|論文|文件|日記|部落格|知識|\bnotes?\b|\bthesis\b|docs?\b|markdown|journal|blog|wiki/i], ['calendar', /預約|行事曆|訂位|掛號|booking|calendar|appointment|reserv/i],
  ['nodes', /節點|流程|引擎|模擬|自動化|代理|agent|workflow|pipeline|engine|simulat|automat|graph/i], ['chat', /聊天|問答|對話|客服|\bchat|assistant|\bllm\b|discord|telegram/i], ['terminal', /shell|快捷鍵|編輯器|命令列|dotfiles|\bcli\b|terminal|command line/i], ['shop', /小店|商店|購物|電商|shop|store\b|e-?commerce/i], ['person', /自我介紹|履歷|個人檔案|profile|resume|\bcv\b/i], ['camera', /攝影|陌生人|人臉|鏡頭|camera|\bface\b|stranger|webcam/i], ['alarm', /資安|防護|密碼|弱點|security|password|vulnerab|firewall/i],
];
export const COVERS = Object.keys(DRAW);
// the drawing with the most words in what is said about it; of two alike, the one named first
export function coverOf({ name = '', about = '', stack = [], cover = '' }) {
  if (DRAW[cover]) return cover; let best = null; const s = `${about} ${String(name).replace(/[-_.]+/g, ' ')}`;
  for (const [k, re] of WORDS) { const l = [...s.matchAll(new RegExp(re.source, 'gi'))]; if (l.length && (!best || l.length > best.n || (l.length === best.n && l[0].index < best.at))) best = { k, n: l.length, at: l[0].index }; }
  if (best) return best.k; if (stack.some((x) => ['static', 'node', 'php', 'ruby', 'deno'].includes(x))) return 'window'; return stack.some((x) => x !== 'docker') ? 'code' : 'layers';
}
export const seed = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
// behind the drawing, a little different for each project
const BACK = [(n) => C(60 + (n % 5) * 50, 40 + (n % 3) * 50, 92, 1, 'opacity=".28"'), (n) => each([0, 1, 2, 3], (i) => L(`M${-40 + i * 90 + (n % 4) * 14} 220 ${100 + i * 90 + (n % 4) * 14} -20`, 1, 26, 'opacity=".2"')), () => each([...Array(45).keys()], (i) => C(16 + (i % 9) * 36, 20 + Math.floor(i / 9) * 40, 2.2, 1)), (n) => each([44, 78, 112, 146], (r) => `<circle cx="${n % 2 ? 300 : 20}" cy="${n % 3 ? 190 : 10}" r="${r}" class="l1" stroke-width="3" opacity=".45"/>`)];
export function drawing(kind, name) { const n = seed(name); return raw(`<svg class="cvr-a" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${BACK[n % BACK.length](n >>> 3)}<g transform="translate(160 100) scale(1.12) translate(-160 -100)">${(DRAW[kind] || DRAW.code)(n >>> 5)}</g></svg>`); }

// ---------- the cover itself ----------
const gone = new Set(); document.addEventListener('error', (e) => { const i = e.target; if (i?.dataset?.cv) { gone.add(i.dataset.cv); i.remove(); } }, true);
// w: its work in the portfolio, when that has a picture; the drawing lies below it and stays when the picture does not come
export function cover({ id, name, about, stack, pick, w }, cls = '') {
  const k = coverOf({ name, about, stack, cover: pick }); const pic = !pick && w?.picture && !gone.has(w.id);
  return html`<span class="cvr ${cls}" data-h="${seed(id || name) % 4}" data-k="${k}">${drawing(k, name)}${pic ? html`<img src="${ROOT}/api/repofolio/picture?id=${encodeURIComponent(w.id)}" data-cv="${w.id}" alt="" decoding="async" loading="lazy">` : ''}</span>`;
}
