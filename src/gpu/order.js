// Who goes first: the order of the services that use the graphics card, set by
// dragging (a list of ids) or by typing (one number). The scheduler compares
// the numbers, and equal ones never make each other step aside.
export const MAX_PRIORITY = 1000;

// The numbers people chose stay in use: the first place gets the highest one,
// and so on. Equal ones are pulled apart, since a list has no shared places.
export function reorder(services, ids) {
  const using = services.filter((s) => s.gpu);
  if (!Array.isArray(ids) || ids.length !== using.length || new Set(ids).size !== ids.length || !using.every((s) => ids.includes(s.id))) return null;
  const nums = using.map((s) => Number(s.gpu.priority) || 0).sort((a, b) => b - a);
  for (let i = 1; i < nums.length; i++) if (nums[i] >= nums[i - 1]) nums[i] = nums[i - 1] - 1;
  const out = nums.length && nums.at(-1) < 0 ? nums.map((_, i) => (nums.length - i) * 10) : nums;
  return Object.fromEntries(ids.map((id, i) => [id, out[i]]));
}

// What a request changes: { order: [ids] } or { id, priority?, peakMB? }.
// Returns { services, changed } or { error }.
export function changePlan(services, b = {}) {
  let next = {};
  if (b.order) {
    const p = reorder(services, b.order); if (!p) return { error: 'order must name every service that uses the GPU once' };
    next = Object.fromEntries(Object.entries(p).map(([id, priority]) => [id, { priority }]));
  } else {
    const s = services.find((x) => x.id === b.id); if (!s?.gpu) return { error: `${b.id} does not use the GPU` };
    const g = {};
    if ('priority' in b) { if (!Number.isInteger(b.priority) || b.priority < 0 || b.priority > MAX_PRIORITY) return { error: `priority must be a whole number from 0 to ${MAX_PRIORITY}` }; g.priority = b.priority; }
    if ('peakMB' in b) { if (!Number.isInteger(b.peakMB) || b.peakMB < 0 || b.peakMB > 4194304) return { error: 'peakMB must be a whole number of MB' }; g.peakMB = b.peakMB; }
    if (!Object.keys(g).length) return { error: 'nothing to change' };
    next = { [s.id]: g };
  }
  const changed = [];
  const out = services.map((s) => {
    const g = next[s.id]; if (!g || Object.entries(g).every(([k, v]) => s.gpu[k] === v)) return s;
    changed.push({ id: s.id, ...g }); return { ...s, gpu: { ...s.gpu, ...g } };
  });
  return { services: out, changed };
}

// The most each service was seen to use, and the number that would fit it.
export function seenPeaks(rows, services) {
  const top = {};
  for (const r of rows) for (const [id, mb] of Object.entries(r.q || r.o || {})) if (mb > (top[id] || 0)) top[id] = mb;
  return Object.fromEntries(services.filter((s) => s.gpu && top[s.id] >= 200).map((s) => [s.id, { mb: top[s.id], fitMB: Math.ceil(Math.round(top[s.id] * 1.03) / 100) * 100 }]));
}
