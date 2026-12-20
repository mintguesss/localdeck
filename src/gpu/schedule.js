// Reservation windows ("keep VRAM free for nobook on Tue 09:00-12:00") and
// inferring them from a history of sessions.
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function minutes(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
export function hhmm(min) { const m = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }

export function dayIndex(d) {
  if (typeof d === 'number') return d;
  const i = DAY_NAMES.indexOf(String(d).slice(0, 3).toLowerCase());
  if (i < 0) throw new Error(`bad day ${d}`);
  return i;
}

// A window may carry `leadMin`: it starts that many minutes early so models
// can be unloaded before the reserved workload needs the memory.
export function activeWindows(windows, now = new Date()) {
  const out = [];
  for (const w of windows || []) {
    if (w.enabled === false) continue;
    const days = new Set((w.days || [0, 1, 2, 3, 4, 5, 6]).map(dayIndex));
    let end = minutes(w.end); const start = minutes(w.start);
    if (end <= start) end += 1440; // crosses midnight
    // check the window instance that started today and the one from yesterday
    for (const back of [0, 1]) {
      const base = new Date(now); base.setHours(0, 0, 0, 0); base.setDate(base.getDate() - back);
      if (!days.has(base.getDay())) continue;
      const from = base.getTime() + (start - (w.leadMin ?? 10)) * 60000;
      const to = base.getTime() + end * 60000;
      if (now.getTime() >= from && now.getTime() < to) { out.push(w); break; }
    }
  }
  return out;
}

// sessions: [{ course_id, started_at, ended_at|duration_s }]
// Returns windows for slots seen at least `minCount` times in the last `days` days.
// A recording someone forgot to stop should not stretch the window: use the 75th percentile end.
function typicalEnd(slot) {
  const e = [...slot.ends].sort((a, b) => a - b);
  return Math.max(slot.startMin + 30, e[Math.min(e.length - 1, Math.floor(e.length * 0.75))]);
}

export function inferWindows(sessions, { now = new Date(), days = 120, minCount = 3, roundMin = 30, forService = 'nobook', label = (k) => k } = {}) {
  const since = now.getTime() - days * 86400000;
  const slots = new Map();
  for (const s of sessions || []) {
    const t = Date.parse(s.started_at); if (!Number.isFinite(t) || t < since) continue;
    const d = new Date(t);
    const startMin = Math.floor((d.getHours() * 60 + d.getMinutes()) / roundMin) * roundMin;
    const dur = s.duration_s ?? ((Date.parse(s.ended_at) - t) / 1000);
    if (!Number.isFinite(dur) || dur < 15 * 60) continue; // ignore short test recordings
    const key = `${s.course_id || 'session'}|${d.getDay()}|${startMin}`;
    const slot = slots.get(key) || { course: s.course_id || 'session', day: d.getDay(), startMin, count: 0, maxEndMin: 0, ends: [], last: 0 };
    slot.count++; slot.last = Math.max(slot.last, t);
    const endMin = startMin + Math.ceil((d.getMinutes() % roundMin + dur / 60) / roundMin) * roundMin;
    slot.maxEndMin = Math.max(slot.maxEndMin, endMin); slot.ends.push(endMin);
    slots.set(key, slot);
  }
  // The same class drifts a little between weeks (09:00 one week, 09:30 the next): merge
  // overlapping or touching slots of one course on one day before counting.
  const merged = [];
  for (const x of [...slots.values()].sort((a, b) => a.course.localeCompare(b.course) || a.day - b.day || a.startMin - b.startMin)) {
    const prev = merged.at(-1);
    if (prev && prev.course === x.course && prev.day === x.day && x.startMin <= prev.maxEndMin) {
      prev.count += x.count; prev.maxEndMin = Math.max(prev.maxEndMin, x.maxEndMin); prev.ends.push(...x.ends); prev.last = Math.max(prev.last, x.last);
    } else merged.push({ ...x, ends: [...x.ends] });
  }
  return merged.filter((s) => s.count >= minCount).sort((a, b) => a.day - b.day || a.startMin - b.startMin).map((s) => ({
    for: forService, days: [DAY_NAMES[s.day]], start: hhmm(s.startMin), end: hhmm(Math.min(typicalEnd(s), 1439)),
    label: label(s.course), seen: s.count, lastSeen: new Date(s.last).toISOString(), leadMin: 10,
  }));
}
