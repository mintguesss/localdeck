// Small AI-backed helpers with a non-AI path where one makes sense:
//   explainLog     what went wrong in a service's log, and what to try
//   parseWindow    "Wednesday 2-5pm for nobook" -> a reserved VRAM window
//   buildDigest    the daily summary sent to the notification channels

const DAY_WORDS = [
  [/(週|周|星期|禮拜)(一|1)|\bmon(day)?\b/i, 'mon'], [/(週|周|星期|禮拜)(二|2)|\btue(s|sday)?\b/i, 'tue'],
  [/(週|周|星期|禮拜)(三|3)|\bwed(nesday)?\b/i, 'wed'], [/(週|周|星期|禮拜)(四|4)|\bthu(rs|rsday)?\b/i, 'thu'],
  [/(週|周|星期|禮拜)(五|5)|\bfri(day)?\b/i, 'fri'], [/(週|周|星期|禮拜)(六|6)|\bsat(urday)?\b/i, 'sat'],
  [/(週|周|星期|禮拜)(日|天|7)|\bsun(day)?\b/i, 'sun'],
];
const ZH_NUM = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };

function hourOf(raw, ctx) {
  let h = /^\d+$/.test(raw) ? Number(raw) : ZH_NUM[raw];
  if (h == null) return null;
  if (/下午|晚上|pm|傍晚/i.test(ctx) && h < 12) h += 12;
  if (/中午/.test(ctx) && h < 6) h += 12;
  return h;
}

// Deterministic first: covers "週三下午兩點到五點 nobook", "weekdays 9-11 transcriber", "mon,wed 14:00-16:30".
export function parseWindowText(text, services) {
  const t = String(text || '');
  let days = DAY_WORDS.filter(([re]) => re.test(t)).map(([, d]) => d);
  if (/平日|weekdays?|工作日/i.test(t)) days = ['mon', 'tue', 'wed', 'thu', 'fri'];
  if (/週末|周末|weekends?/i.test(t)) days = [...new Set([...days, 'sat', 'sun'])];
  if (/每天|天天|every ?day|daily/i.test(t)) days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const svc = services.filter((s) => s.gpu).find((s) => t.toLowerCase().includes(s.id) || (s.name && t.toLowerCase().includes(s.name.toLowerCase())));
  // times: "14:00-16:30", "2-5pm", "兩點到五點半"
  let start = null; let end = null;
  const hm = t.match(/(\d{1,2})[:：](\d{2})\s*(?:-|~|～|到|至|to)\s*(\d{1,2})[:：](\d{2})/);
  if (hm) { start = [Number(hm[1]), Number(hm[2])]; end = [Number(hm[3]), Number(hm[4])]; if (/下午|晚上|pm/i.test(t)) { if (start[0] < 12) start[0] += 12; if (end[0] < 12) end[0] += 12; } }
  else {
    const m = t.match(/([0-9]{1,2}|十[一二]?|[零一二兩三四五六七八九十])\s*(?:點|時|:00|am|pm)?\s*(半)?\s*(?:-|~|～|到|至|to)\s*([0-9]{1,2}|十[一二]?|[零一二兩三四五六七八九十])\s*(?:點|時|:00)?\s*(半)?\s*(am|pm)?/i);
    if (m) {
      const ctx = t;
      let a = hourOf(m[1], ctx); let b = hourOf(m[3], ctx);
      if (a != null && b != null) { if (/pm/i.test(m[5] || '') && b < 12) { b += 12; if (a + 12 <= b) a += 12; } if (b <= a && b < 12) b += 12; start = [a, m[2] ? 30 : 0]; end = [b, m[4] ? 30 : 0]; }
    }
  }
  if (!days.length || !start || !end || !svc) return { ok: false, missing: [!svc && 'service', !days.length && 'days', !start && 'time'].filter(Boolean) };
  const f = ([h, mi]) => `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  return { ok: true, window: { for: svc.id, days, start: f(start), end: f(end), label: t.slice(0, 60), leadMin: 10, enabled: true } };
}

export async function parseWindow(text, { services, assistant }) {
  const local = parseWindowText(text, services);
  if (local.ok || !assistant) return local;
  const ids = services.filter((s) => s.gpu).map((s) => `${s.id} (${s.name || s.id})`).join(', ');
  const out = await assistant.complete(
    'You turn a sentence about when a program needs the GPU into JSON. Reply with JSON only, no prose: {"for": "<service id>", "days": ["mon".."sun"], "start": "HH:MM", "end": "HH:MM"}. If something is missing reply {"error": "<what is missing>"}.',
    `Services: ${ids}\nSentence: ${text}`);
  const j = firstJson(out);
  if (!j || j.error) return { ok: false, missing: [j?.error || 'could not read the sentence'] };
  const w = { for: String(j.for), days: [].concat(j.days || []).map(String), start: String(j.start), end: String(j.end), label: String(text).slice(0, 60), leadMin: 10, enabled: true };
  if (!services.some((s) => s.id === w.for) || !/^\d\d:\d\d$/.test(w.start) || !/^\d\d:\d\d$/.test(w.end) || !w.days.length) return { ok: false, missing: ['the model answer was incomplete'] };
  return { ok: true, window: w, viaAi: true };
}

function firstJson(text) { const m = String(text || '').match(/\{[\s\S]*\}/); if (!m) return null; try { return JSON.parse(m[0]); } catch { return null; } }

export async function explainLog({ assistant, service, lines, lang = 'en' }) {
  const tail = lines.slice(-150).join('\n').slice(-12000);
  return assistant.complete(
    `You help someone keep the programs on their own computer running. Read the end of a log and answer in ${lang.startsWith('zh') ? 'Traditional Chinese (繁體中文)' : 'English'}: what went wrong (one or two sentences, quote the key error line), the likely cause, and up to three concrete things to try, most likely first. If the log looks healthy, say so in one line. Keep it under 180 words.`,
    `Service: ${service.name || service.id}\nStart method: ${service.startup?.type || 'none'}\nPorts: ${(service.ports || []).join(', ') || 'none'}\n\nLog tail:\n${tail}`);
}

export function digestFacts(hub, now = new Date()) {
  const st = hub.state; const day = 86400000;
  const svc = hub.services.map((s) => ({ id: s.id, name: s.name || s.id, up: st.statuses?.[s.id]?.up, optional: s.optional, uptime: hub.uptimePct?.(s.id, 24) ?? null, crashes: (hub.crashes?.[s.id] || []).filter((c) => now - new Date(c.at) < day).length }));
  const hist = hub.history.filter((h) => now - h.t < day);
  const peak = hist.reduce((m, h) => Math.max(m, h.used), 0);
  const calls = (hub.calls?.calls || []).filter((c) => now - new Date(c.at) < day);
  return {
    host: st.host, at: now.toISOString(),
    down: svc.filter((s) => !s.up && !s.optional).map((s) => s.name),
    flaky: svc.filter((s) => !s.optional && (s.crashes || (s.uptime != null && s.uptime < 99))).map((s) => `${s.name} ${s.uptime != null ? `${s.uptime}%` : ''}${s.crashes ? `, ${s.crashes} crash(es)` : ''}`),
    vram: st.gpu ? { peakMB: peak, totalMB: st.gpu.totalMB, nowMB: st.gpu.usedMB } : null,
    schedulerActions: (hub.scheduler?.log || []).filter((l) => now - new Date(l.at) < day).length,
    ai: calls.length ? { calls: calls.length, failed: calls.filter((c) => !c.ok).length, models: [...new Set(calls.map((c) => c.model))].slice(0, 5) } : null,
    disks: (st.disks || []).map((d) => ({ name: d.name, freeGB: Math.round(d.freeGB) })),
    alerts: (st.alerts || []).map((a) => a.title),
  };
}

export function digestText(f, lang = 'en') {
  const zh = lang.startsWith('zh');
  const L = [];
  L.push(zh ? `${f.host} 每日摘要` : `${f.host} daily digest`);
  L.push(f.down.length ? (zh ? `沒在跑：${f.down.join('、')}` : `Down: ${f.down.join(', ')}`) : (zh ? '服務全部正常' : 'All services up'));
  if (f.flaky.length) L.push((zh ? '不穩：' : 'Unstable: ') + f.flaky.join(zh ? '、' : '; '));
  if (f.vram) L.push(zh ? `顯存高峰 ${(f.vram.peakMB / 1024).toFixed(1)} / ${(f.vram.totalMB / 1024).toFixed(1)} GB，排程動作 ${f.schedulerActions} 次` : `VRAM peak ${(f.vram.peakMB / 1024).toFixed(1)} / ${(f.vram.totalMB / 1024).toFixed(1)} GB, ${f.schedulerActions} scheduler actions`);
  if (f.ai) L.push(zh ? `AI 呼叫 ${f.ai.calls} 次${f.ai.failed ? `（${f.ai.failed} 次失敗）` : ''}：${f.ai.models.join('、')}` : `AI calls: ${f.ai.calls}${f.ai.failed ? ` (${f.ai.failed} failed)` : ''}: ${f.ai.models.join(', ')}`);
  if (f.disks.length) L.push(zh ? `磁碟剩餘 ${f.disks.map((d) => `${d.name}: ${d.freeGB} GB`).join('、')}` : `Disk free ${f.disks.map((d) => `${d.name}: ${d.freeGB} GB`).join(', ')}`);
  if (f.alerts.length) L.push((zh ? '警報：' : 'Alerts: ') + f.alerts.join(zh ? '、' : '; '));
  return L.join('\n');
}

export async function buildDigest(hub, { assistant, useAi = false, lang = 'en', now = new Date() } = {}) {
  const facts = digestFacts(hub, now);
  let text = digestText(facts, lang);
  let viaAi = false;
  if (useAi && assistant) {
    try {
      text = await assistant.complete(`Write a short morning status note (under 120 words, ${lang.startsWith('zh') ? 'Traditional Chinese (繁體中文)' : 'English'}) about this computer from these facts. Lead with anything that needs attention; if nothing does, say so first. Plain text, no headings.`, JSON.stringify(facts));
      viaAi = true;
    } catch { /* fall back to the template */ }
  }
  return { at: now.toISOString(), text, facts, viaAi };
}
