// The computer's own record: processor, temperatures, network
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Computer } from '../src/computer/index.js';
import { HardwareMonitor, NetRate, VitalsLog, hardwareMonitorCpuC, linuxCpuC, vitalsCsv, vitalsReport } from '../src/computer/vitals.js';
import { amdFromDriver } from '../src/collectors/gpu.js';
import { parseNetstatIb, parseProcNet } from '../src/platform/posix.js';

const MIN = 60000; const temp = (fn) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-vit-')); try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

test('record: one line a minute, with who was busy and the hottest moment', () => temp((dir) => {
  const log = new VitalsLog({ stateDir: dir }); const t = new Date(2026, 11, 28, 9, 0).getTime();
  log.add({ t, cpu: 10, by: [{ name: 'A', pct: 6 }], net: { down: 1000, up: 10, downPs: 125, upPs: 1 }, gpus: [{ index: 0, tempC: 50 }, { index: 1, tempC: null }], cpuC: 60 });
  log.add({ t: t + 8000, cpu: 30, by: [{ name: 'A', pct: 20 }, { name: 'B', pct: 1 }], net: { down: 3000, up: 30, downPs: 375, upPs: 4 }, gpus: [{ index: 0, tempC: 61 }], cpuC: 70 }); log.add({ t: t + MIN, cpu: 90 }); log.flush();
  const l = new VitalsLog({ stateDir: dir }).read(t, t + 5 * MIN); assert.deepEqual(l, [{ t, i: 0, c: 20, C: 30, b: { A: 13 }, d: 4000, s: 40, D: 375, S: 4, g: { 0: [56, 61] }, k: [65, 70] }, { t: t + MIN, i: 0, c: 90, C: 90 }]);
  // a restart inside one minute leaves two rows for it
  const two = new VitalsLog({ stateDir: dir }); two.add({ t: t + 30000, cpu: 40, net: { down: 500, up: 5, downPs: 999, upPs: 1 } }); two.flush(); const m = two.read(t, t)[0]; assert.deepEqual([m.c, m.C, m.d, m.D, m.g], [30, 40, 4500, 999, { 0: [56, 61] }]);
  assert.match(vitalsCsv(l), /^time,cpu_pct,cpu_peak_pct,received_bytes,sent_bytes,gpu0_c,gpu0_peak_c,cpu_c,cpu_peak_c\n2026-.*,20,30,4000,40,56,61,65,70\n.*,90,90,,,,,,\n$/);
}));

test('record: the report finds the busiest hour, the hottest card and the days', () => {
  const t0 = new Date(2026, 11, 27, 22, 0).getTime(); const rows = []; for (let i = 0; i < 240; i++) { const late = i >= 120 && i < 180; rows.push({ t: t0 + i * MIN, i: 0, c: late ? 80 : 10, C: late ? 95 : 12, b: late ? { Render: 70, Other: 5 } : { Other: 5 }, d: 6e6, s: 6e5, D: 2e5, S: 2e4, g: { 0: [i === 130 ? 84 : 50, i === 130 ? 88 : 51] } }); }
  const r = vitalsReport(rows, { from: t0, to: t0 + 240 * MIN, points: 60 }); assert.equal(r.minutes, 240); assert.equal(r.stepMs, 4 * MIN); assert.ok(r.series.length <= 61); assert.deepEqual(r.cpu.busy, { t: t0 + 120 * MIN, pct: 80, who: { name: 'Render', pct: 70 } });
  assert.deepEqual([r.temp[0].id, r.temp[0].max, r.temp[0].at], ['0', 88, t0 + 130 * MIN]); assert.equal(r.net.down, 240 * 6e6); assert.deepEqual(r.net.days.map((d) => d.down), [120 * 6e6, 120 * 6e6]); assert.equal(r.series[2].d, 1e5, 'bytes a second');
  const none = vitalsReport([], { from: 0, to: 1000 }); assert.deepEqual([none.cpu, none.net, none.series], [null, null, []]); assert.equal(vitalsReport([{ t: t0, i: 0, c: 5, C: 6 }], { from: t0 - MIN, to: t0 + MIN }).cpu.busy, null, 'one minute is not an hour');
});

test('network: only what grew, never a jump', () => {
  const r = new NetRate(); assert.equal(r.add([{ id: 'a', rx: 100, tx: 10 }], 0), null, 'the first look has nothing to compare with'); assert.deepEqual(r.add([{ id: 'a', rx: 1100, tx: 20 }, { id: 'usb', rx: 9e9, tx: 9e9 }], 10000), { down: 1000, up: 10, downPs: 100, upPs: 1 });
  assert.deepEqual(r.add([{ id: 'a', rx: 5, tx: 5 }, { id: 'usb', rx: 9e9 + 50, tx: 9e9 }], 20000), { down: 50, up: 0, downPs: 5, upPs: 0 }, 'a counter that started over'); assert.equal(r.add([{ id: 'a', rx: 1e9, tx: 5 }], 20000 + 3600000), null, 'the computer slept in between'); assert.equal(r.add(undefined, 1), null); assert.equal(r.add([{ id: 'a', rx: 1, tx: 1 }], 9000), null);
});

test('network: the card that leads out, on Linux and macOS', () => {
  const route = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\neth0\t00000000\t0100000A\t0003\t0\t0\t100\t00000000\t0\t0\t0\neth0\t0000000A\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0\ndocker0\t000011AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0';
  const dev = 'Inter-|   Receive                                                |  Transmit\n face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n    lo: 500 5 0 0 0 0 0 0 500 5 0 0 0 0 0 0\n  eth0: 123456 90 0 0 0 0 0 0 7890 80 0 0 0 0 0 0\ndocker0:9 1 0 0 0 0 0 0 9 1 0 0 0 0 0 0';
  assert.deepEqual(parseProcNet(route, dev), [{ id: 'eth0', rx: 123456, tx: 7890 }]);
  const mac = 'Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll\nen0        1500  <Link#11>   aa:bb:cc:dd:ee:ff  2000     0    3000000     1000     0     400000     0\nen0        1500  192.168.1     192.168.1.5        2000     -    3000000     1000     -     400000     -';
  assert.deepEqual(parseNetstatIb(mac), [{ id: 'en0', rx: 3000000, tx: 400000 }]); assert.deepEqual(parseNetstatIb('Name Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll\nutun3 1380 <Link#20> 5 0 600 7 0 800 0'), [{ id: 'utun3', rx: 600, tx: 800 }], 'a card without an address'); assert.deepEqual(parseNetstatIb(''), []);
});

test('temperature: the processor, where the system tells', () => temp((dir) => {
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), `${v}\n`); }; const at = { root: `${dir}/hwmon`, zones: `${dir}/thermal` };
  assert.equal(linuxCpuC(at), null); put('thermal/thermal_zone0/type', 'acpitz'); put('thermal/thermal_zone0/temp', 27800); assert.equal(linuxCpuC(at), null, 'the board is not the processor'); put('thermal/thermal_zone1/type', 'x86_pkg_temp'); put('thermal/thermal_zone1/temp', 51000); assert.equal(linuxCpuC(at), 51);
  put('hwmon/hwmon0/name', 'nvme'); put('hwmon/hwmon0/temp1_input', 44000); put('hwmon/hwmon3/name', 'k10temp'); put('hwmon/hwmon3/temp1_input', 63250); assert.equal(linuxCpuC(at), 63);
}));

test('temperature: LibreHardwareMonitor on Windows, asked again only now and then', async () => {
  const T = (Text, Value) => ({ Text, Value, Type: 'Temperature', Children: [] }); const tree = { Children: [{ Text: 'PC', Children: [{ Text: 'NVIDIA', HardwareId: '/gpu-nvidia/0', ImageURL: 'images_icon/nvidia.png', Children: [T('GPU Package', '71.0 °C')] }, { Text: 'AMD Ryzen', HardwareId: '/amdcpu/0', ImageURL: 'images_icon/cpu.png', Children: [{ Text: 'Temperatures', Children: [T('CCD1', '49.0 °C'), T('Core (Tctl/Tdie)', '56,4 °C')] }] }] }] };
  assert.equal(hardwareMonitorCpuC(tree), 56); assert.equal(hardwareMonitorCpuC({ hello: 1 }), null); assert.equal(hardwareMonitorCpuC(null), null);
  let now = 0; let asked = 0; let up = false; const h = new HardwareMonitor({ now: () => now, get: async () => { asked++; if (!up) throw new Error('refused'); return { ok: true, json: async () => tree }; } }); assert.equal(await h.read(), null); assert.equal(await h.read(), null); assert.equal(asked, 1); up = true; now = 600001; assert.equal(await h.read(), 56); assert.equal(await h.read(), 56); assert.equal(asked, 3);
});

test('AMD cards on Linux without any tool: what the driver itself says', () => temp((dir) => {
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), `${v}\n`); }; const card = (n, total, used, more = {}) => { put(`card${n}/device/mem_info_vram_total`, total * 1048576); put(`card${n}/device/mem_info_vram_used`, used * 1048576); for (const [k, v] of Object.entries(more)) put(`card${n}/device/${k}`, v); };
  assert.deepEqual(amdFromDriver({ root: path.join(dir, 'none') }), []); card(0, 512, 300); assert.equal(amdFromDriver({ root: dir }).length, 1, 'graphics inside the processor, when there is nothing else'); card(10, 24560, 900); card(2, 16368, 9000, { gpu_busy_percent: 77, 'hwmon/hwmon4/temp1_input': 61000, 'hwmon/hwmon4/power1_average': 180000000, 'hwmon/hwmon4/power1_cap': 263000000, product_name: 'Radeon RX 7800 XT' }); put('card1/device/vendor', '0x10de'); put('card2-DP-1/status', 'connected');
  assert.deepEqual(amdFromDriver({ root: dir }), [{ index: 0, vendor: 'amd', name: 'Radeon RX 7800 XT', totalMB: 16368, usedMB: 9000, utilPct: 77, tempC: 61, powerW: 180, powerLimitW: 263 }, { index: 1, vendor: 'amd', name: 'AMD GPU', totalMB: 24560, usedMB: 900, utilPct: null, tempC: null, powerW: null, powerLimitW: null }]);
}));

test('keep-awake: when the system does not let it, that is said, and tried again later', () => temp((dir) => {
  let now = 1e6; let lost; let asked = 0; let ended = 0; const hub = { config: { stateDir: dir, computer: {} }, loadJson: (f, d) => d, saveJson() {} }; const c = new Computer(hub, { now: () => new Date(now), sys: { platform: 'linux', stayAwake: (f) => { asked++; lost = f; return () => { ended++; }; } } }); const says = () => [Boolean(c.awake), c.awakeNo?.why ?? null];
  c.setAwake(true); assert.deepEqual(says(), [true, null]); lost('Access denied'); assert.deepEqual(says(), [false, 'Access denied']); c.setAwake(true); assert.equal(asked, 1); now += 600001; c.setAwake(true); assert.deepEqual([asked, ...says()], [2, true, null]); const old = lost; c.setAwake(false); assert.deepEqual([ended, ...says()], [1, false, null]); old('late'); assert.deepEqual(says(), [false, null]); c.stop();
}));
