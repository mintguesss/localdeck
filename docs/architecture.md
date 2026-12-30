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
src/gpu/usage.js         per-minute VRAM history on disk, reports, peak hints
src/gpu/oom.js           follows logs for out-of-memory errors, works out advice
src/gpu/fit.js           measured model sizes and "does it fit now"
src/modes.js             dependency order and mode plans (pure; the hub runs them)
src/plugins.js           loads *.mjs plugins: channels, unload ways, alert rules
src/backups.js           config backups, diff, redacted export
src/peers.js             other LocalDeck machines: reads their status
src/link.js              two LocalDecks that trust each other: keys and one-time sign-ins
src/server/via.js        shows a linked computer under /at/<name>/
src/fleet.js             all linked computers as one: brief, index, outage log
src/update.js            LocalDeck updating itself from git
src/auto-update.js       doing that unasked, where it was switched on: which commit, and when it would disturb nobody
src/update-guard.js      runs first at every start: takes back a new version that does not start
src/repos.js             the owner's repositories on GitHub, private ones too, read with the sign-in of `gh`
src/carry.js             uncommitted work taken to the same project elsewhere, and back out
src/crew.js              the idle computer, modes and rules elsewhere, borrowed models
src/share.js             files between linked computers: pieces, going on after a break, where they arrive (the desktop, unless changed)
src/batch.js             a list of work spread over the computers: who gets what, handing on, one report
src/about.js             one sentence on what a service is for: own words, known programs, or its project
src/agents/handoff.js    a conversation written down for another computer
src/ai/setup.js          how the AI tools are set up, to compare computers
src/repofolio.js         read repofolio inventory.json and the published site, lend its address to linked computers, publish localdeck.json
src/pictures.js          the pictures of the portfolio: fetched once, kept for a week, public addresses only
src/demo.js              demo hub with made-up data (localdeck demo); demo-folio.js draws its portfolio
src/rules.js             SERVERS.md tables, exposure rules, registry drift, free-port suggestions
src/alerts.js            alert rules + debounce; src/notify/* channel plugins
src/preview.js           "open it here": finds how a project runs, starts and stops it, the tailnet door
src/ai/landscape.js      Claude model states, provider status, AI tools on this computer
src/ai/lifecycle.js      the same for GPT, Gemini and Grok, from the vendors' public pages (lifecycle-data.js: bundled copy)
src/agents/tools.js      one entry per AI tool: where it lives, its flags for looking and changing, its event format
src/agents/run.js        starts one tool for one question; clean environment, time limit, whole process tree
src/agents/jobs.js       look -> plan -> change a copy -> put in / take out; queue, limits, timed jobs
src/agents/copies.js     the copy of a project, and moving changes in and out to the byte
src/agents/tasks.js      what each kind of job tells the AI, with keys blanked out
src/agents/sessions.js   open AI sessions: claude agents --json, hooks for the others; lately closed ones from Claude's files (title, folder)
src/agents/open.js       back to a conversation: links for the apps, bringing a terminal window and tab forward
src/agents/quota.js      is there room: Claude's /usage, Codex's app server, or what a refusal says
src/agents/outbox.js     work that waits for a conversation: when it goes, which way, and never twice
src/mcp/inbox.js         runs inside a conversation (part of `localdeck mcp`) and hands it the waiting text
src/agents/connect.js    adds and removes LocalDeck in a tool's settings; `localdeck hook`
src/look.js              checks a saved look, keeps the background picture (web/look.js works out the colours)
web/rig/                 the rig style: kit.js (modelling), things.js (the models), gl.js (WebGL2: light, haze, mirror, finishes), stage.js (camera, labels, colours, when to draw), scenes.js (which numbers move what), panels.js (what opens beside a part one goes up to), rig.css
src/workbench.js         to-dos, commits, push / fast-forward pull and openers for the Projects page
src/ai/model-use.js      groups weight files into models and finds which project uses each
src/guests.js            the phones and tablets it is open on, by address and tailnet name
src/server/pair.js       one-time codes and QR links that sign in another device
src/server/http.js       JSON API, SSE, auth, static UI; routes-agents.js for AI jobs; routes-extra.js adds services CRUD, discovery,
                         AI calls/keys/projects, settings, peers, digest, export
src/ai/assistant.js      chat with read-only tools + action proposals
src/ai/local.js          picks an installed Ollama model, and says why one cannot answer
src/mcp/server.js        stdio MCP server that proxies the HTTP API
web/                     no-build UI (ES modules, one stylesheet)
web/ask.js               the assistant's panel, on every page
web/opening.js           what is shown until the first true picture is there (drawn in index.html, before any script)
web/github.js            where a project lives: the GitHub page, the map of the three places, the line on each project
web/selfup.js            the switch for automatic updates, and the word that a new version is there
web/board.js             all projects of this computer on one page, with what one can do on each card
web/projects.js          the projects page: the list, what to do now, one project
web/inside.js            what is inside a project: its folders, README, languages and commands (read by src/inside.js)
web/move.js              picking a project up and putting it into another group
web/covers.js            the cover of a project: its picture, or a drawing chosen by what is said about it
web/folio.js             the portfolio: its page, the strip on the projects page, the picture in a project
web/guide.js             the guide: topics.js (what there is and what each step points at), movies.js (the films, drawn in SVG), tour.js (dims the page and lights one element after the other)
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

**Read-only access.** `auth.readToken` (generated on first start) opens exactly two routes: `/api/widget` (flat JSON for dashboards, phones and LocalDeck on another computer, CORS `*`) and `/metrics` (Prometheus text).
It is accepted as `Authorization: Bearer` or `?key=`. Every other route still needs the login token (linked computers: see below). `/widget` is the only page that may be framed (`frame-ancestors *`).

**Linked computers.** `src/link.js`. `POST /api/peers/link` on one side sends its name, address and a new key to `POST /api/peers/accept` on the other, with a pairing code or the login token as proof; the answer carries a key for the way back. Each side stores the other one's key as `token` and a SHA-256 of its own as `linkKey`. A key opens `/api/widget`, `/metrics`, `POST /api/peers/ticket` and `POST /api/peers/code`; the ticket is one that `/api/pair/claim` takes once within a minute, and the code request asks whether a pairing code typed on the other computer was made here (whoever is signed in on one can work on both already). Switching (`POST /api/peers/go`) checks that the other one answers and leads to `/at/<name>/`: `src/server/via.js` keeps a session with the other computer in memory and passes its files, API and live updates on. Page code asks for its API below `ROOT` (`web/base.js`), so the same files work in both places; the switcher asks the computer at the address itself. Only linked computers are shown this way, because their page code then runs at this address.

**Containers.** `applyEnv` maps `LOCALDECK_HOST`, `LOCALDECK_PORT`, `LOCALDECK_TOKEN`, `LOCALDECK_READ_TOKEN` and `LOCALDECK_STATE_DIR` onto the config. `serve` with no config anywhere writes one (`~/.localdeck/config.json` or `LOCALDECK_CONFIG`).

## 0.4 additions

- **Project discovery** (`collectors/projects.js`, `collectors/sources.js`). `classifyProject` reads one directory listing: strong markers (manifests of 19 stacks, `.git`, Dockerfiles, notebooks) make a project; weak ones (README, `index.html`) only when no project is inside. `scanRoot` walks each root to its depth, stops at a project and skips dependency, build and system folders (capped at 4000 directories per root). Sources are merged in a fixed order (hand-added, roots, services, editor recents) so a folder keeps the first source that found it, and anything inside a hand-added project belongs to it. Editor recents come from VS Code-family `storage.json` / `state.vscdb` (read-only `node:sqlite`), JetBrains `recentProjects.xml`, `~/.claude.json` and `~/.codex/config.toml`; temp and app-data folders are dropped. `suggestRoots` proposes common code folders and parents shared by recent projects; with no roots configured they are scanned automatically.
- **Refresh rates** (`REFRESH` / `refreshOf` in `config.js`). Every periodic job is in `hub.jobs()` and restarted by `startTimers()` when the settings change. Older keys (`tickSeconds`, `maintenance.sizeScanHours`, `models.scanHours`) still apply when `refresh` doesn't set them.
- **GPU utilization** is averaged: one `nvidia-smi --loop-ms` keeps sampling and each tick reports the mean and the peak since the last tick. On Windows without `nvidia-smi` the snapshot reads adapters from the display class registry key and usage from the `GPU Adapter Memory` and `GPU Engine` counters; adapters and counter LUIDs are paired by memory size. `gpu.device` is the default card.
- **Scheduled tasks** are read through the Task Scheduler COM API (milliseconds) instead of `Get-ScheduledTask` (about a second each), with the cmdlet as the fallback; results are normalized to the cmdlet's shapes. A full Windows snapshot went from about 5.7 s to 1.3 s with six task-backed services.

## 0.5 additions

- **VRAM history** (`gpu/usage.js`). Ticks are folded into one row per minute and GPU (average, peak, utilization, average and peak per service) and appended to `.state/vram/<day>.jsonl`, kept `history.keepDays` (30). A row cut off by a power loss is skipped; two rows for one minute after a restart are merged. `usageReport` is pure: shares, weekday by hour averages in local time, a downsampled series with gaps kept. `peakHints` compares the configured `peakMB` with what was seen.
- **Out of memory** (`gpu/oom.js`). `LogTail` starts at the end of each log, so old errors stay old, and copes with rotation, half-written lines and UTF-16. The failing program has often let go by the time the line is read, so holders come from the fullest sample of the last 90 s. Repeats within a minute are counted, not listed. Advice is a list of codes; the UI has the sentences.
- **Fit** (`gpu/fit.js`). A size counts as measured when Ollama has exactly one model loaded, fully on the GPU, and its processes hold steady for two ticks. The median ratio of measured to estimated corrects the other LLM estimates. The verdict comes from `GpuScheduler.place`, the same code that answers leases, so the page and the scheduler can't disagree.
- **Several GPUs.** `plan` runs once per card with the usage and demands on that card. On Linux `nvidia-smi` gives memory per process and card. On Windows the counters are keyed by adapter LUID and `nvidia-smi` only lists which card a process is on, so `assignDevices` lets processes that sit on one card vote for its LUID and pairs what is left by total size. `auto` considers cards of the default one's vendor only, so a CUDA model never lands on an integrated GPU. With one GPU nothing changes.
- **Dependencies and modes** (`modes.js`, `hub.runMode`). "Up" for a dependency means its ports accept a connection and its health check passes, checked directly rather than on the next tick. A mode's progress is in `state.mode` and `.state/mode.json`; after a restart of LocalDeck an unfinished mode is marked as such and the rest of its VRAM hold is taken again. Services stopped by a mode or the scheduler don't raise "down" alerts.
- **Config writes.** `saveConfig` treats `null` as "remove, use the default again" and every write first copies the old file to `.state/backups` (30 kept, identical ones skipped). Restore and import keep `auth`, `server` and any secret the file lacks.
- **Windows autostart** has a second trigger every 5 minutes. The wrapper loop restarts a crashed server, but nothing restarted the wrapper when the task itself was ended.

## 0.6: the Computer page

`src/computer/` holds it all; `sys.js` is the only file that touches the machine, so tests and the demo swap that one object.

- **Two steps** (`confirm.js`, `index.js`). `prepare(kind)` builds a plan: a payload that stays on the server and a preview for the page. `run(id)` takes the plan once. Irreversible plans (delete forever, empty the bin, force-end) also need `ack: true`. Each runner checks its targets again: paths are resolved and guarded a second time and must not have grown or changed; process ids must still have the same name and exe.
- **Guard** (`guard.js`). Pure rules for what may be deleted: system folders, program folders, shared and per-user program data, home and its top-level folders, other users, key stores, anything LocalDeck runs from, anything a running process or service lives in, and anything `explain()` says another program manages. Links are resolved before the rules run.
- **Recycle bin.** `SHFileOperation` with "allow undo" destroys what doesn't fit without saying so, so the bin's capacity and the "don't use the bin" setting are read first; drives without a bin are treated as capacity 0.
- **Disk scan** (`disk.js`). On Windows a small C# walker around `FindFirstFileEx` gets sizes with the listing (about 400,000 files in 10 to 20 s); elsewhere a Node walker. Folders over 20 MB and files over 50 MB are kept, which is enough to drill down, compare with the previous scan, and update after a deletion without scanning again. `biggest` keeps opening the largest entry until it reaches something known, a file, or a folder without a dominant child. Cloud-only files count as 0 and links are not followed.
- **Cleanup** (`cleanup.js`). Only caches that rebuild themselves. A target can require that a program is closed, or that nothing touched an entry for some days; entries named on a running command line are kept.
- **Automation** (`automation.js`). The list of actions is the safety boundary: there is no destructive verb to configure. A condition must hold for two looks in a row and fires once until it clears.
- **Backups** (`copies.js`). Copy to a temporary name, move the version being replaced aside, then rename. Nothing is deleted.

## AI jobs

- **Two steps, two sets of rights.** Looking: file reading and search only, enforced by the tool's own switches (Claude Code `--tools Read,Grep,Glob` with `dontAsk`, Codex `--sandbox read-only`, Grok `--tools`, Gemini `--approval-mode plan`). Antigravity has no hard read-only mode, so even its first step runs in a copy. Changing: edits only, in a copy; the project's test commands when the owner ticks the box and the tool can be limited to them. No tool is ever started with a "skip all permissions" switch, and a test checks that.
- **The copy** is a `git clone --shared --no-checkout` without a remote, filled from the working tree (tracked and new files, uncommitted edits, not ignored files, not `.env*`, no links). Attributes switch off line-ending and filter conversion, so its first commit holds the project's bytes.
- **Going back in.** Each changed file is kept as it was and as it is. A file that still has its old bytes is replaced; one edited in the meantime goes through `git merge-file`; one that does not merge stops the whole thing before anything is written. `git apply` is not used: with `core.autocrlf` it rewrites every line ending of a file it touches.
- **State.** Jobs live in `.state/jobs.json`, their changes in `.state/jobs/<id>/`, copies in `~/.localdeck/work`. A copy is removed when its changes are taken or dropped. A restart ends running jobs and stops their programs.
- **Environment.** Keys typed into LocalDeck are not passed on (a key would switch a subscription to paid API use), nor are LocalDeck's own variables.
- **GPU share per program (Windows).** `GPU Engine` counters are running totals; two ticks give each program's share over the whole tick. A program counts with its busiest engine, as in Task Manager. Counters are per adapter, and only the adapter that matches the card is used, or work on built-in graphics would be blamed on the big card.
