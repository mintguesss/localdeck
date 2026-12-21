# Architecture

```
bin/localdeck.js         CLI: serve | check | init | mcp | token | demo | export | version
src/hub.js               the tick loop; owns state, history, projects, audit log
src/platform/windows.js  persistent PowerShell worker (processes, per-pid GPU counters, tasks, disks),
                         netstat ports, Task Scheduler / Startup-folder control
src/platform/posix.js    Linux / macOS snapshot: ps, ss or lsof, df, systemctl --user, launchctl
src/collectors/          gpu (nvidia-smi, rocm-smi, ioreg), tailscale serve status, health probes, projects (git + sizes)
src/services.js          process tree -> service attribution, status, start/stop/autostart backends
src/gpu/                 schedule (time windows, inference), scheduler (plan, preempt, restore, leases), ollama,
                         unload (per-app presets that free VRAM without stopping), proxy (lease-first Ollama proxy)
src/discover.js          unlisted listeners, pm2, Docker, scheduled tasks, .project.yml -> service drafts
src/ai/calls.js          AI call log: time, source, provider, model, project, ok (no content, last 500)
src/ai/keys.js           API keys in .state/secrets.json, exported to process.env, never returned whole
src/ai/scan.js           which AI each project uses (manifests, env names, model ids, imports)
src/ai/helpers.js        one-sentence windows, explain-a-log, daily digest
src/peers.js             other LocalDeck machines
src/repofolio.js         read repofolio inventory.json, publish localdeck.json
src/demo.js              demo hub with made-up data (localdeck demo)
src/rules.js             SERVERS.md tables, exposure rules, registry drift, free-port suggestions
src/alerts.js            alert rules + debounce; src/notify/* channel plugins
src/server/http.js       JSON API, SSE, auth, static UI; routes-extra.js adds services CRUD, discovery,
                         AI calls/keys/projects, settings, peers, digest, export
src/ai/assistant.js      chat with read-only tools + action proposals
src/mcp/server.js        stdio MCP server that proxies the HTTP API
web/                     no-build UI (ES modules, one stylesheet)
```

## One tick (every `tickSeconds`, default 8)

1. In parallel: a snapshot from the PowerShell worker (processes, `\GPU Process Memory(*)\Dedicated Usage`, scheduled tasks, Startup folder, disks), plus listening ports from `netstat -ano` and GPU totals from `nvidia-smi`.
   The worker stays alive between ticks. Starting PowerShell costs seconds; a warm snapshot takes about 2.5 s.
2. Every 8 ticks, `tailscale serve status --json`. Health probes run in parallel with a 2.5 s timeout. Ollama `/api/ps` is read when an `ollama-unload` service exists.
3. `resolveStatus` claims processes for services. Port owners are claimed first, then their descendants, then `match` substrings, so a child server on its own port is not counted under its parent.
   A service is up when all of its ports are listening. A service with no ports is up when its scheduled task is running.
4. `GpuScheduler.tick` (below).
5. Rule checks, alerts, and a history point (per-owner VRAM, 450 points ≈ 1 h). The new state is pushed over SSE.

Project discovery runs every 5 minutes. Size scans run 30 s after start and then daily, and are cached in `.state/sizes.json`.

## Scheduler

Inputs: GPU total and used, per-service usage, active windows, probe results, and leases.

- **Demands** come from three sources: a service inside a reserved window, a service whose `activeProbe` says it is busy, and granted leases.
  A demand needs `peakMB − currentUsage`.
- **Plan**: `free = total − used − safetyMB`. If the demands exceed `free`, candidates are services with `priority < demand priority`, a `preempt` other than `none`, and non-zero usage.
  They are sorted by priority ascending, then usage descending. It takes victims until the gap is covered. `ollama-unload` frees memory without stopping anything.
- **Execute** (only when `enforce`): each action has a 60 s cooldown. A preempted service is remembered.
- **Restore**: once nothing above it is demanding, `restoreAfterSec` has passed and `free ≥ 0.8 × peak`, it is started again.
- **Leases**: `requestLease` runs the same plan for a single request. A lease whose owner already holds memory (for example, the model is still loaded) only asks for the difference.
  Unrenewed leases expire after `ttlSec`. Leases that are granted but not yet visible in `used` count as outstanding for 90 s, so two requests can't both take the same free memory.
- **Admission**: starting a service manually is refused (409, can be forced) when a higher-priority reservation holds the memory it would need.

The pure functions `plan()` and `decideLease()` are covered by `test/scheduler.test.js`.

## Security model

- It listens on 127.0.0.1. Remote access is `tailscale serve` (tailnet only).
- Requests need either a session cookie (HMAC of the token) or `Authorization: Bearer <token>`. Writes also need `X-LocalDeck: 1`, which blocks cross-site form posts.
- Lease routes accept unauthenticated calls only from a direct loopback connection: no `X-Forwarded-For` and no `Tailscale-*` headers. Proxied tailnet traffic still needs the token.
- Commands run through `execFile` with argument arrays and no shell. PowerShell scripts take their inputs from environment variables and never from string interpolation.
- `stopService` never touches PID 4 or LocalDeck's own process tree.

## State files (`.state/`)

| file | what |
|---|---|
| `ai-calls.json` | the last 500 AI calls through LocalDeck |
| `secrets.json` | API keys saved from the UI (mode 600) |
| `uptime.json`, `crashes.json` | 48 h of hourly up/total samples per service; crash times |
| `ai-scan.json` | per-project AI scan |
| `digest.json` | the last digest |
| `audit.log` | every action, one JSON line each |

## Extending

- **Notification channel**: a module `{ type, send(channelConfig, msg) }` registered in `src/notify/index.js` or with `registerChannel()`.
- **Startup backend**: add a case to `startService`/`setAutostart`/`autostartState` in `src/services.js`.
- **Platform**: `src/platform/<os>.js` providing the snapshot shape that `resolveStatus` reads (`processes`, `listen`, `gpuProcesses`, `tasks`, `disks`, `startup`).
- **Unload preset**: an entry in `PRESETS` in `src/gpu/unload.js` (an HTTP call or an argv).
- **AI provider for keys**: an entry in `PROVIDERS` in `src/ai/keys.js` with its env name and a cheap test request.

## 0.3 additions

**Busy-aware unloading.** Before `unload` or `stop-service`, the scheduler asks the program whether it has work in flight (`isBusy` in `src/gpu/unload.js`):
ComfyUI's `/queue`, SD WebUI's `/sdapi/v1/progress`, or a `gpu.busy` spec. A busy target is deferred, logged once as `deferred`, and retried each tick without a cooldown.
After `gpu.busyMaxWaitSec` (300) it is unloaded anyway. A lease that would need a busy target answers `wait` instead of granting.

**Idle unloading.** `GpuScheduler.idleCheck` tracks, per service with `gpu.idleUnloadMin`, when it last looked active.
Active means any of: not running, VRAM at or below its idle size, GPU utilization at or above `gpu.idleUtilPct`, being a demand or holding a lease, VRAM moving by more than 256 MB, or reporting busy.
Past the limit it runs the service's unload (or `stop-service` with `idleAction: "stop"`) once; stopped-for-idle services are not restored automatically.

**Model proxies.** `src/gpu/proxy.js` has one proxy with two backends. `ollama` sizes a model from `/api/tags` and knows what is loaded from `/api/ps`.
`llamaswap` takes sizes from `proxy.llamaswap.models` (or `defaultMB`) and reads `/running`. Both take a lease before forwarding a request that would load a model.

**Model library.** `src/models.js` scans Ollama (`/api/tags`, `/api/ps`), the Hugging Face hub cache (`models--org--name`, sized from `blobs`), and weight files of 50 MB or more under each ComfyUI/SD WebUI service's `models` folder, LM Studio's folders and `models.dirs`.
The result is cached in `.state/models.json` and refreshed every `models.scanHours`. `deleteModel` only accepts an id from the last scan, refuses a loaded Ollama model, and refuses any path outside the scanned roots.

**Read-only access.** `auth.readToken` (generated on first start) opens exactly two routes: `/api/widget` (flat JSON for dashboards and phones, CORS `*`) and `/metrics` (Prometheus text).
It is accepted as `Authorization: Bearer` or `?key=`. Every other route still needs the login token. `/widget` is the only page that may be framed (`frame-ancestors *`).

**Containers.** `applyEnv` maps `LOCALDECK_HOST`, `LOCALDECK_PORT`, `LOCALDECK_TOKEN`, `LOCALDECK_READ_TOKEN` and `LOCALDECK_STATE_DIR` onto the config. `serve` with no config anywhere writes one (`~/.localdeck/config.json` or `LOCALDECK_CONFIG`).

## 0.4 additions

- **Project discovery** (`collectors/projects.js`, `collectors/sources.js`). `classifyProject` reads one directory listing: strong markers (manifests of 20-odd stacks, `.git`, Dockerfiles, notebooks) make a project; weak ones (README, `index.html`) only when no project is inside. `scanRoot` walks each root to its depth, stops at a project and skips dependency, build and system folders (capped at 4000 directories per root). Sources are merged in a fixed order (hand-added, roots, services, editor recents) so a folder keeps the first source that found it, and anything inside a hand-added project belongs to it. Editor recents come from VS Code-family `storage.json` / `state.vscdb` (read-only `node:sqlite`), JetBrains `recentProjects.xml`, `~/.claude.json` and `~/.codex/config.toml`; temp and app-data folders are dropped. `suggestRoots` proposes common code folders and parents shared by recent projects; with no roots configured they are scanned automatically.
- **Refresh rates** (`REFRESH` / `refreshOf` in `config.js`). Every periodic job is in `hub.jobs()` and restarted by `startTimers()` when the settings change. Older keys (`tickSeconds`, `maintenance.sizeScanHours`, `models.scanHours`) still apply when `refresh` doesn't set them.
- **GPU utilization** is averaged: one `nvidia-smi --loop-ms` keeps sampling and each tick reports the mean and the peak since the last tick. On Windows without `nvidia-smi` the snapshot reads adapters from the display class registry key and usage from the `GPU Adapter Memory` and `GPU Engine` counters; adapters and counter LUIDs are paired by memory size. `gpu.device` picks the card the scheduler manages.
- **Scheduled tasks** are read through the Task Scheduler COM API (milliseconds) instead of `Get-ScheduledTask` (about a second each), with the cmdlet as the fallback; results are normalized to the cmdlet's shapes. A full Windows snapshot went from about 5.7 s to 1.3 s with six task-backed services.
