// Dependencies between services, and modes: one click that clears the GPU,
// stops what is in the way and starts what a situation needs, in order.
// Everything here is pure; the hub carries the steps out.

// ids plus everything they depend on, dependencies first.
export function startOrder(ids, services) {
  const byId = new Map(services.map((s) => [s.id, s])); const out = [];
  const visit = (id, trail = []) => {
    if (out.includes(id) || trail.includes(id) || !byId.has(id)) return;
    for (const d of byId.get(id).dependsOn || []) visit(d, [...trail, id]);
    out.push(id);
  };
  for (const id of ids) visit(id);
  return out;
}

// Services that (directly or not) need this one.
export function dependents(id, services) {
  const out = new Set(); const queue = [id];
  while (queue.length) { const cur = queue.shift(); for (const s of services) if ((s.dependsOn || []).includes(cur) && s.id !== id && !out.has(s.id)) { out.add(s.id); queue.push(s.id); } }
  return [...out];
}

export const stopOrder = (ids, services) => startOrder(services.map((s) => s.id), services).reverse().filter((id) => ids.includes(id));

// The steps a mode would take given what is running now.
export function planMode(mode, services, statuses = {}) {
  const up = (id) => Boolean(statuses[id]?.up); const self = new Set(services.filter((s) => s.self).map((s) => s.id));
  const start = startOrder(mode.start || [], services).filter((id) => !self.has(id));
  const stop = stopOrder((mode.stop || []).filter((id) => !self.has(id) && !start.includes(id)), services);
  const steps = [];
  for (const id of mode.unload || []) if (up(id) && !stop.includes(id)) steps.push({ op: 'unload', id });
  for (const id of stop) if (up(id)) steps.push({ op: 'stop', id });
  for (const id of start) if (!up(id)) steps.push({ op: 'start', id });
  if (mode.holdFor) steps.push({ op: 'hold', id: mode.holdFor, min: mode.holdMin || 120 });
  // running services left without something they need
  const broken = [...new Set(stop.filter(up).flatMap((id) => dependents(id, services)))].filter((id) => up(id) && !stop.includes(id));
  return { steps, broken };
}
