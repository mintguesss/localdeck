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
