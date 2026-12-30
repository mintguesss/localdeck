# LocalDeck reference

[← README](../README.en.md) · [繁體中文](reference.zh-TW.md)

- [Everything it does](#everything-it-does)
- [Quick start](#quick-start)
- [Describing a service](#describing-a-service)
- [How the scheduler decides](#how-the-scheduler-decides)
- [Modes](#modes)
- [When something runs out of memory](#when-something-runs-out-of-memory)
- [Computer](#computer)
- [Leases from any language](#leases-from-any-language)
- [Model proxies (Ollama, llama-swap, llama.cpp)](#model-proxies-ollama-llama-swap-llamacpp)
- [Where projects come from](#where-projects-come-from)
- [Refresh rates](#refresh-rates)
- [Model library](#model-library)
- [Homepage, Homarr, Grafana, Uptime Kuma and phones](#homepage-homarr-grafana-uptime-kuma-and-phones)
- [AI call log](#ai-call-log)
- [Other machines](#other-machines)
- [Signing in on another device](#signing-in-on-another-device)
- [repofolio](#repofolio)
- [AI helpers](#ai-helpers)
- [MCP](#mcp)
- [Assistant](#assistant)
- [Plugins](#plugins)
- [Security](#security)
- [Platform support](#platform-support)

## Everything it does

### Graphics memory

- **VRAM by priority.** Each service gets a place in the order, a peak and a way to make room: unload its models, stop it, or never touch it.
  Drag the services into order on the graphics card page, or type their places (1 comes first). The peak is set in the same row; the most each one used in 30 days is shown beside it, and one click takes it over.
  When something important needs memory, the scheduler unloads Ollama first, then lower-priority work. Afterwards it puts them back.
- **You can see when it acts.** Room is made for reserved hours, for programs that ask first (the API, the Ollama and llama-swap proxies) and for services that report they are busy. The page lists which of these are on. Pressing Start never pushes anything out; it tells you when there is too little room.
- **Unload, not kill.** Built-in presets free VRAM without stopping the app: ComfyUI, Stable Diffusion WebUI (A1111/Forge), text-generation-webui, vLLM (sleep mode), LM Studio, llama-swap and Ollama.
- **Waits for the job to finish.** A ComfyUI or SD WebUI with images in its queue is not unloaded mid-render; the scheduler waits (up to 5 minutes) and a lease answers "wait" meanwhile.
- **Post-mortems for `CUDA out of memory`.** It spots the error in your logs, records who held what at that moment, and says what to change: a peak set too low, a holder that can never be unloaded, a program that didn't ask first. Some fixes are one click.
- **A month of VRAM history.** Who uses the card, when it is busiest, how often it is nearly full, by day and hour, with CSV export. It also tells you when a service used far more than you configured.
- **"Will this model fit right now?"** The model library answers for each one: loads now, after unloading X, or not at all. Sizes are measured the first time a model loads and correct the estimates for the rest.
- **Modes.** One button for "Lecture" or "Image work": free the GPU, stop what is in the way, start what you need in dependency order, and keep VRAM reserved. End it and everything goes back.
- **Several GPUs.** Every card is shown and planned on its own; a service can be pinned to one or left to `auto`.
- **Idle unloading.** "Free ComfyUI's VRAM after 20 minutes of nobody using it": the program keeps running, its models go.
- **Model proxies that ask first.** Point an app at port 11435 instead of Ollama's 11434, or at 8091 instead of llama-swap / llama.cpp's 8080. Before a model loads, the proxy asks the scheduler for VRAM. While the GPU is reserved it waits or answers 503.
- **Model library.** Every model on disk in one list: Ollama, the Hugging Face cache, ComfyUI / SD WebUI model folders, LM Studio, GPT4All, Jan, llama.cpp's cache, and `models` folders inside your projects. Size, whether it is in VRAM, when something last called it, and a delete button for the 60 GB you haven't touched since spring.
- **Reserved time windows.** "Lectures Mon/Wed 09:00–12:00": memory is cleared 10 minutes early. Type it as a sentence ("weekdays 9-11am transcriber") and it becomes a window.

![A month of graphics memory: who used it, and when it was busy](screenshots/report.jpg)

![One model: where it is used and whether it fits](screenshots/models.jpg)

### Services

- **Every service in one place.** Up/down, ports, health, per-process VRAM (it works on Windows, where `nvidia-smi` shows N/A),
  start/stop/restart, a start-at-boot toggle, logs, and **24 h / 7 day uptime**.
  It supports Task Scheduler, the Startup folder, pm2, Docker, systemd `--user`, launchd, or a plain command.
- **Discover and add.** It finds programs that are listening but not listed yet: pm2 apps, Docker containers, scheduled tasks, shortcuts and `.project.yml` files. One click opens them in a prefilled form.
- **Dependencies.** "The web app needs the database": starting one starts the other first and waits until it answers; stopping one that others need asks you first.
- **Shows who uses a service.** Each card lists the programs on this computer that connected to it and when they last did, and says so when another device did. For Ollama it also names the projects that have it in their code. It looks every few seconds, so a connection that is over within seconds can be missed; LocalDeck's own checks are left out.
- **Suggests what to set up.** It watches for two weeks and proposes: restart this one after a crash (it stopped three times), start that one first (they talk to each other), check these for an answer, keep this group as a mode. Each comes with what it saw. Nothing changes until you agree, and a "no" is final.
- **Restart on crash and one-click deploy.** Each service can opt in to restart on crash, capped per hour. A deploy runs `git pull`, your build steps and a restart.
- **Explain this error.** The log viewer has an AI button that reads the last lines and tells you what broke and what to try.
- **Daily digest.** One message a morning: what was down, crashes, VRAM peak, AI calls, disk space.

![Services, each with what it is for, its ports and the last two days](screenshots/services.jpg)

### The computer

- **The whole computer, not just the GPU.** Why is it slow right now, what takes up the disk (named in plain words, both drives in seconds), caches that are safe to clean, who uses the memory, what starts with the computer, software updates, open ports, folder backups, sleep and shutdown from your phone, and simple "when this, do that" rules. See [Computer](#computer).
- **Who uses what.** The overview names the programs behind the processor, the graphics card (on Windows, counted the way Task Manager does), memory and each drive. The Models page groups weight files into models, says what each one does, and shows which project uses it and in which file.
- **A month of processor, temperature and network.** One line a minute on one time axis: the busiest hour and who it was, the hottest moment, how much went through the network each day. CSV export.
- **House rules.** Checks your port registry and Tailscale `serve`/`funnel` setup against what is actually listening, and warns when something is public that shouldn't be.
- **Alerts** to ntfy, Telegram, Discord or any webhook. Whether a program opening a new port is worth one is up to you: **Settings → Notifications**, off by default.

### Several computers

- **Several computers, one place.** Link two LocalDecks with one code, then click the computer name at the top left to switch the whole dashboard to the other one, on the same page, at the same address and already signed in. See [Other machines](#other-machines).
- **Send files to another computer.** Drag them into the window, on any page, and drop them on the computer they should go to; you are asked once before anything is sent, and letting go next to it cancels. They land on its desktop (or its downloads, or a folder you choose), and that computer says so with a button to open them. Large files travel in pieces and continue where a lost connection stopped them. A file never replaces another one with the same name. Nothing goes through a cloud, and it works from a phone.
- **Update them together.** `Check for updates` on any computer looks at all of them. Tick the ones to update and press once: the others go first and this one last. Phones only need a reload.
- **Or let them update themselves.** A switch for each computer, off by default. It looks on GitHub every few hours, installs only versions that passed their tests, and waits while an AI is working. A new version that does not start is taken back.
- **Hand over a whole list of work.** Together, Hand out: write a list, and LocalDeck gives each piece to a computer that has the project, is idle and still has quota. If a computer drops off, what it was still reading moves to another one. The results come together on one page, and no file changes until you agree.

![Files: drop them on a computer, choose where they land, and see what was sent](screenshots/files.jpg)

![A list of work, and where each piece stands](screenshots/batch.jpg)

### Projects

- **All projects on one page.** *All projects*, at the top of the list, shows every project of this computer as a wall of covers, the active ones large. A cover is the picture from your portfolio, or a drawing of what the project is for, chosen by its description; pick another with the pencil on its page. The orange button on a cover is what needs a hand, the ⋯ has everything else. Drag a cover onto another group to move it there (on a phone, hold it first), here or in the list on the left; let go anywhere else and nothing changes, and a move can be undone. Search by name, filter, or order them by latest change, size or name.
- **What is inside a project.** Its folders are drawn as folders to walk through, with a sign for what each is for and an orange number for files changed and not committed; what stays off GitHub is folded away below. The README, the history and what it is made with (languages, commands, packages, models, size) are on tabs. Only names, sizes and the README are read, never another file. The line on what it is comes from the README, `package.json` or the page's own description; write your own with the pencil, it is kept in LocalDeck and changes no file of the project.
- **This computer, GitHub and the portfolio, kept apart.** Each has a tab at the top of the projects. *This computer*: the projects in its folders. *GitHub*: all repos of your account, private ones too. *Portfolio*: a website for others, public work only. The GitHub page has three columns, only on this computer, in both, and only on GitHub, so what has no second copy stands out. Below the title of each project it says where that one lives.
  - The list is read with the sign-in of `gh`, GitHub's own tool: LocalDeck asks for no token and keeps none. One of your linked computers being signed in is enough.
  - The names of private repos stay in memory. They never go to the portfolio or into `localdeck.json`.

![The GitHub page: only on this computer, in both, only on GitHub](screenshots/github.jpg)

- **Finds your projects wherever you keep them.** Folders you choose (any depth: `~/code/github.com/org/repo` works), the folders you recently opened in VS Code, Cursor, Windsurf, JetBrains IDEs, Claude Code or Codex, and your services' folders. It knows 19 stacks (Node, Python, Rust, Go, Java, .NET, Godot, Unreal, Docker…) and monorepos. Suggested folders, hand-added and hidden projects are all in Settings.
- **Projects you can work from.** A to-do list per project, its latest commits, unfinished files and GitHub checks, with buttons to push, update, or open the folder, a terminal or VS Code. The first page collects every open to-do and everything that needs a hand. Pushing shows the commits first; updating only fast-forwards; nothing is ever committed, merged or reset for you.
- **See a project before it is deployed.** "Open it here" finds how a project runs (npm scripts, FastAPI, Flask, Streamlit, Django, or plain pages), starts it on this computer and opens localhost. Other devices on your tailnet get their own address, which works only with the key in the link and closes with the preview. It stops by itself after 4 hours. Keys typed into LocalDeck are not passed on.
- **Projects on disk.** Size by category (venv, node_modules, models, data, .git), git state, and stale caches you can delete.
- **[repofolio](https://github.com/mintguesss/repofolio).** Give it the address of your portfolio in the settings and it gets a page of its own next to your projects: one work at a time with a large picture, all of them below, by kind, with a website, on this computer, or with a website that does not answer. The projects page shows the four that changed last. Linked computers share the address, so you give it once. It also reads repofolio's `inventory.json` and publishes `localdeck.json` (what runs here, uptime, AI used) for repofolio to show back.

### AI

- **Hand work to an AI.** Claude Code, Codex, Grok, Antigravity or Gemini CLI looks at a crash, a to-do or an outdated model and shows you a plan. If you agree, it works in a copy; you see every changed line before it goes into the project, and can take it out again. See [AI helpers](#ai-helpers).
- **Back to a conversation with one click.** Every open AI conversation, busy, idle or waiting for you. A click takes you to it: the Claude desktop app, the right VS Code window, or the terminal tab it runs in; from your phone it opens on claude.ai.
- **A list for when the limit is used up.** Write down what should change, for each conversation. As soon as your 5-hour limit has room again, it is sent, one after the other. See [conversations](#conversations-and-waiting-work).
- **AI at a glance.** Which models each project uses and in which file, Claude, GPT, Gemini and Grok models that are outdated or being retired (from the vendors' public lists), provider status, the AI tools and MCP servers on this computer (names only), and a box to ask two local models the same question.
- **Which AI each project uses.** Found from its SDKs, env var names, model ids and imports, next to the models it actually called recently.
- **An AI call log.** Calls that pass through LocalDeck (the assistant, the Ollama proxy, apps that report in): which program, which model, whether it worked. No prompts or answers are kept.
- **API keys, kept local.** Add, test and remove keys for Anthropic, OpenAI, Gemini, xAI, OpenRouter, Groq, DeepSeek, Mistral and Hugging Face. They are stored on this machine and never sent back to the browser.
- **Ask it.** A built-in assistant (an AI tool you are signed in to, with no API key; the Claude, Gemini, Grok or any OpenAI-compatible API; or whichever model your local Ollama has, which takes a VRAM lease first) reads the same state. Its main job is this computer: cleaning, closing programs, what starts with it, updates, backups, and finding out why it is slow. It only *suggests*: each thing is a button that first shows what would happen, and you confirm. It can also [change files in a project](#assistant). When one cannot answer it says why, and another can take over. It opens at the side of any page (`Ctrl+J`, or type a question into the search box, `Ctrl+K`) and knows what you have open; closed, only an icon is left.
- **MCP server.** `localdeck mcp` gives Claude Code, Codex, Claude Desktop or any MCP client the same tools, including `localdeck_request_vram` and your to-do lists. The AI page connects a tool with one button, after showing what it adds to which file.

![Which project uses which AI](screenshots/ai.jpg)

![The changes of an AI, shown before they go into the project](screenshots/helpers.jpg)

### The page itself

- **A guide inside.** Nineteen short films, one for every page and one for every feature that spans several, and a tour on the real screen: the page goes dark, one thing lights up, a card says what it is for. It turns the pages by itself and never presses a button. **How does this work?** at the end of a page's tab row, or beside the buttons below a model, shows you around that page, or only the tab you are on; every step can end the tour. Everything is at the top of the settings, next to the things it explains, or under Ctrl+K.
- **A gaming rig, out of the box.** Your computers stand on a black stage as 3D models, taken apart, and their lights are the numbers: memory sticks and drives light up as far as they are full, the chips on the graphics card glow in the colour of whoever uses them, a service that stopped is pulled out of its cabinet, and a stick, drive or card that is nearly full turns amber, then red. The other lights keep the colours you chose. Click a part and the camera goes up to it, with who uses it, how it went and what you can do about it beside it. Turn them, put them together, or look at the mesh. Five colour sets, a white one included. All words stay ordinary text beside the picture. Prefer something quieter? Switch to the pale lavender glass style.
- **Make it yours.** Colours, light or dark, five backgrounds or your own picture, glass, corners and typeface, with eight ready-made looks. Text stays readable for any colour you pick. A look can be copied as a short code.
- **Phone-friendly.** English and 繁體中文, a bottom nav on mobile, installable as an app. Reach it over your tailnet; it is never public.
- **See which phone has it open.** A phone or tablet that signed in stands beside the computers in the model on *Together*. Its screen is lit while LocalDeck is open there; afterwards it says when that was, and after a week without use it is gone. Its name is the one it has on Tailscale.
- **Plays well with the rest of your homelab.** `/metrics` for Prometheus and Grafana, a JSON endpoint and an embeddable status card for Homepage, Homarr, Uptime Kuma and phone widgets, all behind a separate read-only token. On Windows, a tray icon shows VRAM next to the clock.
- **Plugins.** Drop a `.mjs` file in a folder to add a notification channel, a way to unload a program, or an alert rule.
- **Undo for settings.** Every change keeps the version before it. Compare, restore, export without secrets.

## Quick start

```bash
npx github:mintguesss/localdeck serve    # first run writes ~/.localdeck/config.json and prints your login token
```

Open http://127.0.0.1:8800, log in, then **Services → Discover**. To keep it around, clone it instead:

```bash
git clone https://github.com/mintguesss/localdeck && cd localdeck
npm install                     # optional: only the assistant's Claude provider uses it
node bin/localdeck.js serve     # same first run; a config.local.json in this folder wins if you make one
```

To run it at login:

- Windows: `scripts/install-windows.ps1` registers a logon task that runs without a window. Add `-OpenAtLogon` to have the LocalDeck window open by itself when you sign in. Installed before 0.25.2 and a terminal window stays open? Run it once more.
- Linux and macOS: `sh scripts/install-unix.sh` adds a systemd user unit or a launchd agent.

Add `-Tailscale` / `--tailscale` to publish it to your tailnet only (`tailscale serve`, never Funnel).

Other commands: `check` (one pass printed as text), `token` (`--read` for the read-only one), `tray` (Windows), `mcp`, `export --out localdeck.json`, `version`.

### Docker (Linux)

```bash
docker compose up -d && docker compose logs localdeck   # the login token is in the log
```

[`docker-compose.yml`](../docker-compose.yml) uses the host's network and process list (so it can see which program holds which VRAM) and the NVIDIA runtime. Without a GPU, delete the `deploy` block. It listens on this computer only; to open it to your network set `LOCALDECK_HOST` to `0.0.0.0` (plain HTTP, so better put a proxy with TLS or Tailscale in front).
Images are published to `ghcr.io/mintguesss/localdeck` for each release. `LOCALDECK_HOST`, `LOCALDECK_PORT`, `LOCALDECK_TOKEN`, `LOCALDECK_READ_TOKEN` and `LOCALDECK_CONFIG` override the config.

## Describing a service

Most services can be added from **Services → Discover** or **Add service**. The same fields in `config.local.json`:

```json
{
  "id": "comfyui",
  "ports": [8188],
  "health": "http://127.0.0.1:8188/",
  "startup": { "type": "scheduled-task", "task": "ComfyUI" },
  "match": ["C:\\code\\ComfyUI"],
  "gpu": { "priority": 50, "peakMB": 6000, "preempt": "unload", "unload": "comfyui" },
  "restart": { "onCrash": true, "maxPerHour": 3 },
  "dependsOn": ["postgres"],
  "deploy": { "steps": [["npm", "ci"], ["npm", "run", "build"]] }
}
```

| field | meaning |
|---|---|
| `ports` | what "up" means: all of these are listening |
| `match` | substrings of the command line or exe path; claims processes (and their children) for VRAM and RAM accounting |
| `startup.type` | `scheduled-task`, `startup-folder`, `pm2`, `docker`, `systemd-user`, `launchd`, `command`, `on-demand`, `none` |
| `gpu.priority` | higher wins, and only which one is higher counts (the pages show it as a place: 1, 2, 3); a service is only ever preempted for something strictly higher |
| `gpu.preempt` | `ollama-unload`, `unload` (with `gpu.unload`), `stop-service`, or `none` (never touched) |
| `gpu.unload` | a preset (`comfyui`, `sd-webui`, `textgen-webui`, `vllm`, `lmstudio`, `ollama`) or `{ "http": { "method", "path", "body" } }` or `{ "argv": [...] }` |
| `gpu.idleUnloadMin` | free its VRAM after this many minutes of no activity (`gpu.idleAction`: `unload`, the default, or `stop`) |
| `gpu.busy` | how to ask it whether a job is running, for programs without a preset: `{ "endpoint": "/status", "path": "jobs", "nonEmpty": true }` |
| `gpu.activeProbe` | JSON path on the health response that means "busy now", e.g. `{ "path": "active_sessions", "nonEmpty": true }` |
| `gpu.device` | which GPU, on machines with several: a number, or `"auto"` to choose when it starts (programs started with `command` get `CUDA_VISIBLE_DEVICES`). Without it: the GPU it already uses, else the default |
| `dependsOn` | ids of services to start first; each must answer before the next one starts (`startTimeoutSec`, 90) |
| `log` | its log file, for the log viewer and for noticing out-of-memory errors |
| `restart.onCrash` | restart it when it goes down without you stopping it (`maxPerHour`, `delaySec`) |
| `deploy.steps` | commands run in the project folder after `git pull --ff-only`, then a restart |

A project can describe itself in a `.project.yml` at its root, and Discover picks it up:

```yaml
localdeck:
  id: notes-api
  ports: [8790]
  health: http://127.0.0.1:8790/health
  startup: { type: pm2, name: notes-api }
  gpu: { priority: 20, peakMB: 3000, preempt: stop-service }
```

## How the scheduler decides

Every tick (8 s) it collects demands: active windows, busy probes and granted leases. Each demand needs `peakMB` minus whatever its service already holds.
If free memory minus a safety margin is short, it picks victims with lower priority, cheapest first. It unloads models before stopping anything.
A victim is restored once nothing above it needs the memory, it has been quiet for `restoreAfterSec`, and its peak fits.
Set `gpu.enforce: false` to make it advise only: it logs what it would do and does nothing.
Details: [architecture.md](architecture.md).

On a machine with several GPUs each card is planned separately: a need on one never unloads work on another. `gpu.device` is the default card and `gpu.exclude` lists cards it should never touch.

## Modes

**Services → Edit modes**, or in the config:

```json
"modes": [{ "id": "lecture", "name": "Lecture", "unload": ["comfyui"], "stop": ["webapp"], "start": ["transcriber"], "holdFor": "transcriber", "holdMin": 180 }]
```

The steps run in that order, and you see them before you confirm. Starting brings dependencies up first. A program that is mid-job is not unloaded. If something fails to start, whatever needs it is skipped and the rest goes on.
Ending a mode releases the reserved VRAM and offers to start again what the mode stopped.

## When something runs out of memory

LocalDeck follows the `log` of each service for PyTorch, llama.cpp, JAX, ROCm and Metal out-of-memory errors and shows them under **VRAM → Out of memory**.
Programs without a log can report one themselves (no token needed on the same machine):

```bash
curl -X POST localhost:8800/api/gpu/oom -H 'content-type: application/json' -d '{"client":"train.py","triedMB":2048}'
```

Usage is sampled, not traced: it knows what each update saw (every 8 s), so a spike in between can be higher than the number shown.

## Computer

| ![Why is it slow](screenshots/computer.jpg) | ![What takes up the space](screenshots/space.jpg) |
|---|---|

- **Health & speed.** "Check now" measures for a few seconds and names the cause: memory, processor, disk, heat, a full system drive. Below it: disk health, failed updates, crashes, blue screens, antivirus and firewall.
- **Space.** The things that hold the space rather than the folders on the way to them, each with what it is and what to do about it, plus what grew since the last scan, duplicates, and folder-by-folder browsing.
- **Record.** Processor, temperature and network for the last hour, day, week or month. The graphics card's temperature is always there. The processor's comes from the system on Linux; Windows and macOS keep it from ordinary programs. On Windows it appears within a minute once [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) runs with *Options → Remote Web Server → Run* on. Whenever it is known, the home page shows it next to the processor's use, and `/metrics` has it as `localdeck_cpu_temperature_celsius`.
- **Memory, Startup, Updates, Network, Backup, Power, Automation.** Each is one page with the few things you would want to change.

**Nothing destructive happens without you.** Deleting, cleaning, ending a program, updating and powering off all take two steps: LocalDeck first shows exactly what would be affected, and only that plan can be confirmed, once, within five minutes. There is no API call that skips the first step. Looking and cleaning show how far they are, one of each kind runs at a time, and a cleaning can be stopped halfway: what is gone stays gone, the rest stays.

- Files go to the recycle bin. Something too large for the bin, which Windows would silently destroy, is stopped and asked about separately. Deleting for good needs an extra tick.
- Windows, installed programs, games, virtual disks, other programs' data, personal top-level folders, keys, whatever is in use and LocalDeck itself can't be deleted from here at all. Unpushed projects and files a service needs come with a warning.
- Everything is checked again right before it is removed; what changed since you looked is left alone.
- Backups only ever add: nothing is deleted from a copy, and replaced versions are kept.
- Rules can notify, free VRAM, start or stop a service, or switch a mode. They can't delete, close programs, install or shut down.
- It runs without administrator rights. A few facts (SSD wear, some temperatures) and startup entries shared by all users need them and are left to Windows.

Set `computer.enabled` to `false` to turn the whole page off. To wake another machine, add its `mac` to its entry in `peers`.

## Leases from any language

```bash
curl -X POST localhost:8800/api/gpu/lease -d '{"client":"me","mb":4000}'
# add "gpu":"auto" to let it pick a card; lease.gpu says which
# 200 {"decision":"grant","lease":{"id":"L…","gpu":0}}   or   202 {"decision":"wait","shortMB":1200,"retryAfterSec":15}
curl -X DELETE localhost:8800/api/gpu/lease/L…
```

```python
from localdeck_gpu import vram
with vram(6000, client="finetune"):
    train()
```

Programs on the same machine need no token. Everything else does.
Clients: [`clients/python/localdeck_gpu.py`](../clients/python/localdeck_gpu.py) and [`clients/node/localdeck-gpu.js`](../clients/node/localdeck-gpu.js). Both have no dependencies, and both fail open if LocalDeck is not running. Both also have a helper that reports an out-of-memory error.

## Model proxies (Ollama, llama-swap, llama.cpp)

```json
"proxy": { "ollama": { "enabled": true, "port": 11435, "upstream": "http://127.0.0.1:11434", "waitSec": 120 } }
```

Set an app's `OLLAMA_HOST` to `http://127.0.0.1:11435`. Requests that load a model (`/api/generate`, `/api/chat`, `/api/embed`, `/v1/chat/completions` and similar) take a VRAM lease sized from the model file first.
Everything else is forwarded untouched. Send `X-LocalDeck-Project: name` to label the call with a project.

For [llama-swap](https://github.com/mostlygeek/llama-swap) (which wraps llama.cpp's `llama-server` and others):

```json
"proxy": { "llamaswap": { "enabled": true, "port": 8091, "upstream": "http://127.0.0.1:8080", "models": { "qwen3-32b": 22000 }, "defaultMB": 6000 } }
```

Point OpenAI-compatible clients at `http://127.0.0.1:8091/v1`. A request for a model that isn't loaded takes a lease first, sized from `models` (or `defaultMB`). To let the scheduler free llama-swap's VRAM, give its service `"gpu": { "preempt": "unload", "unload": "llama-swap" }`.

## Where projects come from

Settings → **Project sources** shows each source and what it found; every one can be turned off.

| source | what it reads |
|---|---|
| folders you choose | `projectRoots`: `"D:/code"` or `{ "path": "~/src", "depth": 4 }`; default depth `projectDepth` (3) |
| suggested folders | `~/code`, `~/src`, `~/source/repos`, `~/Documents/GitHub`, `D:\projects`… and wherever your recent projects live. Offered, not added; with no folders set at all they are scanned until you choose (`projectSources.autoRoots`) |
| editors and AI tools | recent folders of VS Code, Cursor, Windsurf, VSCodium, Trae, Kiro, Positron, JetBrains IDEs, Claude Code and Codex (read-only) |
| services | the folder of each configured service |
| by hand | `projects: [{ "path": "…" }]`; a folder inside a hand-added project is not listed separately |

A folder is a project when it has `.git`, `package.json`, `pyproject.toml`, `requirements.txt`, `Cargo.toml`, `go.mod`, `pom.xml`, `build.gradle`, a `.sln`/`.csproj`, `composer.json`, `Gemfile`, `mix.exs`, `pubspec.yaml`, `deno.json`, `CMakeLists.txt`, `Makefile`, `project.godot`, a `.uproject`, `flake.nix`, a Dockerfile or compose file, notebooks, or `.project.yml`. A folder with only a README or `index.html` is a project unless it holds projects, in which case it becomes a group. The walk stops at a project, so a monorepo's packages stay part of it, and it never enters `node_modules`, virtualenvs, build output or system folders. Hide a project from its row; bring it back in Settings.

## Refresh rates

Settings → **Refresh rates** shows how often each part updates, when it last ran, how long a full update actually takes, and a "run now" button. Defaults:

| what | every | key in `refresh` |
|---|---|---|
| processes, ports, GPU, health checks, VRAM scheduler | 8 s | `tickSec` |
| GPU utilization samples (averaged over each update, with the peak) | 1 s | `gpuSampleMs` |
| other machines | 15 s | `peersSec` |
| Tailscale | 64 s | `tailscaleSec` |
| project list and git state | 5 min | `projectsMin` |
| repofolio | 10 min | `repofolioMin` |
| reservation suggestions | 1 h | `inferMin` |
| AI used per project, model library | 12 h | `aiScanHours`, `modelsHours` |
| project disk usage | 24 h | `sizesHours` |
| computer health | 60 min | `healthMin` |
| available software updates | 24 h | `updatesHours` |
| disk space scan | 7 days | `diskHours` |

## Model library

The **Models** page lists what is on disk: Ollama models (from its API), the Hugging Face cache (`HF_HOME` or `~/.cache/huggingface/hub`), and weight files (`.safetensors`, `.gguf`, `.ckpt` and similar, over 50 MB) in: the `models` folder of each ComfyUI or SD WebUI service, LM Studio, GPT4All, Jan, llama.cpp's cache (`LLAMA_CACHE`), Whisper and PyTorch hub caches, `models` folders the disk scan finds inside projects, and any folder you add in Settings → **Model folders** (`models.dirs`).
It is rescanned every 12 hours. Delete only removes something this scan listed, inside those folders; an Ollama model that is loaded must be unloaded first.

## Homepage, Homarr, Grafana, Uptime Kuma and phones

These use the **read-only token** (`localdeck token --read`, or Settings → Other tools). It can read status and nothing else.

| | |
|---|---|
| Prometheus | `scrape_configs: [{ job_name: localdeck, bearer_token: <read token>, static_configs: [{ targets: ['127.0.0.1:8800'] }] }]`. Metrics include `localdeck_gpu_memory_used_bytes`, `localdeck_service_up`, `localdeck_service_vram_bytes`, `localdeck_service_uptime_ratio`, `localdeck_alerts` |
| Homepage | a `customapi` widget on `http://host:8800/api/widget?key=<read token>` with mappings `vram`, `services`, `alerts` |
| Homarr, Dashy, anything with an iframe | `http://host:8800/widget?key=<read token>` (a compact status card; `&bg=1` for a background, `&lang=zh-TW`) |
| Uptime Kuma | HTTP(s) - Json Query on `/api/widget?key=…`, expression `status`, expected value `ok` |
| Phones | open `/widget?key=…` and add it to the home screen, or point a widget app (Scriptable on iOS, KWGT or HTTP Shortcuts on Android) at `/api/widget` |
| Windows tray | `node bin/localdeck.js tray`. To start it at logon: `scripts\tray-windows.ps1 -Install` |

## AI call log

Every call through LocalDeck's assistant or the Ollama proxy is logged with its time, program, provider, model, project and outcome. Your own apps can add theirs from the same machine, no token needed:

```bash
curl -X POST localhost:8800/api/ai/calls -H 'content-type: application/json' \
  -d '{"model":"claude-sonnet-5-5","project":"my-app","ok":true,"ms":1840}'
```

The log keeps the last 500 calls in `.state/ai-calls.json`. It never stores prompts, answers or keys.

## Other machines

Link two computers and each can switch to the other: click the computer name at the top left. The whole dashboard changes over and stays on the same page. The address stays too, so it also works inside an installed app and on a phone that can only reach one of them.

![The computer name at the top left opens a list to switch](screenshots/switch.jpg)

1. Install LocalDeck on both, with `-Tailscale` / `--tailscale` so they can reach each other on your tailnet.
2. On the other computer open **Settings → Sign in another device** and press **Make a code**.
3. On this one open **Settings → Other machines**, enter the address and the code it shows, and press **Link**.

That sets up both sides. Each computer's name can be changed in the same place. The overview also shows the other one's VRAM, CPU, services and alerts.

**Together.** Everything about several computers has its own entry in the menu, for any number of them: how each one is doing, what needs a hand, the open AI conversations and to-dos.
- *Shared projects*: a project that sits on more than one computer is drawn as a line with one stop per computer, so you see which copy is behind and which has work that is not committed. Open one for every copy side by side, its to-dos and conversations, a button to update the older one, and one that gives the next piece of work to the idlest computer.
- *Files*: drop them on a computer, on any page. They arrive on its desktop; press *Change* below a computer for its downloads or another folder, or set `"share": { "dir": "" }` in its config (`""` is the desktop, `"downloads"`, or a path). The computer that gets them shows a notice with *Open* and *Show in folder*. The record below lists what was sent, and the download button there copies a file to the computer you are sitting at. `share.maxGB` (50) limits one file; `share.enabled: false` turns it off.
- *Updates*: `Check for updates` looks on GitHub for this and every linked computer and shows the changes. Tick which ones to update; the others go first and the one you are on last. It works for a git clone without changes of its own that was started by the installer, and the list says why when a computer cannot be updated from here.
- *Automatic updates*: the switch is below each computer, or at the top of the settings if you have only one. It installs only commits for which no check on GitHub failed and the checks for this computer's system passed; if the newest failed, the one before it that did pass. A check that GitHub cancelled, for example because it had no free macOS machine, does not hold back a Windows or Linux computer. It waits while an AI is working, files are on their way, a project is being tried out, a job holds VRAM, or somebody pressed a button in the last 10 minutes, and says next to the switch what it is waiting for. The restart takes under a minute; the page shows how far it has come, and open pages offer to reload. A version that fails to start three times is taken back, with an alert, and is not installed again. In the configuration it is `update.auto`.
- *When one was gone*: a computer that drops off cannot say so, so the others write down from when to when, and whether the computer or only LocalDeck was gone. Computers without a battery also raise an alert; you can choose per computer.
- *Search*: `Ctrl+K` or `/` finds pages, projects, services, conversations, to-dos and models on all of them.

A computer that is off stays on the page with what it said last. Each one still works on its own.

![All computers on one page](screenshots/all.jpg)

**Taking work along.**
- *Uncommitted changes*: `Take to …` shows the difference first, then puts the changes into the same project on the other computer, still uncommitted. Changes on both sides are merged when they do not touch; otherwise nothing is written. `Take back out` removes them again. Files that look like keys are left behind, and the first computer keeps its changes.
- *Conversations*: `Hand over` lets the AI write down where a conversation stands. You read and change that text, and it starts a new conversation on the other computer, with the AI you pick there. Claude Code, Codex and Grok write it in a read-only copy of the conversation. Antigravity and Gemini CLI can't copy one, so a new read-only run summarises the file the tool keeps; that needs the tool connected to LocalDeck. Tried for real with Claude Code; the other four follow their documentation.
- *One waiting list*: write work down for any computer, or for whichever is idle. Two computers on the same Claude subscription take turns, the oldest first.
- *AI setup compared*: which computer lacks which skill, plugin or MCP tool, and whether `CLAUDE.md` differs. Instructions and skills can be taken over after you have seen them; settings that can hold keys are compared by name only.

**Helping each other.**
- *The idle one*: a question or a waiting item can go to the computer with the most room. It looks at memory, graphics card, processor, whether the copy of the project is up to date, and where the uncommitted work is.
- *Models*: with the Ollama proxy, a request that finds no room here (or no such model) can use the Ollama of a linked computer. Both sides have to switch it on under **Settings → Model proxies**; a lent model only runs while there is free VRAM.
- *Modes and rules* can include another computer: one button prepares both, or a game starting on the laptop frees the card on the desktop. The other computer accepts only what a rule may do: unload, start or stop a service, switch a mode.

**What linking means.** Whoever can use one of the two can use both. Each side holds a key made only for this pair. The key opens the status and a one-time sign-in (one minute, one use), nothing else. When you switch, the computer you are connected to signs in to the other one with it and passes its pages on, so both need to be on. Login tokens are not exchanged, and only a hash of the key is stored on the side that accepts it. Removing a computer from the list ends its key at once. Every link and every switch is in the audit log.

**Status only.** To see a computer without control over it, use **Only show its status** with its read-only token (`localdeck token --read` over there). In the config file:

```json
"peers": [{ "name": "nas", "url": "https://nas.your-tailnet.ts.net:8800", "tokenEnv": "LOCALDECK_NAS_TOKEN" }]
```

## Signing in on another device

On a device that is already signed in, open **Settings → Sign in another device**. A phone scans the QR code; another computer opens the same address and types the 8-character code. A code signs in one device, lasts three minutes, and stops working after 10 wrong tries. Linked computers accept each other's codes.
The QR code uses the address you are on, or the `tailscale serve` address when you are on localhost.

If the login token is refused on another computer, press **Show** first: password managers go by host name and ignore the port, so they may fill in the password of another service on the same machine.
Failed sign-ins are listed on the first tab of **Computer**, under *What happened*, without what was typed.

## repofolio

LocalDeck looks for a project that has `repofolio.config.yml` and reads its `out/inventory.json`. To point at one directly, set `"repofolio": { "inventory": "/path/to/inventory.json" }`.
If repofolio publishes your site, give its address under **Settings → repofolio** (`"site": "https://you.github.io/hub/"` in the file): LocalDeck then takes the status and stars of public repos from its `projects.json` whenever that is newer than the scan. Findings from a scan older than a week are hidden.
The Projects page then shows each repo's stars, latest release, deployments and health issues.
A computer without an address takes it from a linked one that has it; `"site": false` turns that off. The pictures of your works are fetched by LocalDeck itself, kept for a week in `.state/pictures`, and only from public https addresses or your own site, so the page never contacts another website.
The other way, `GET /api/export/localdeck.json` (or `localdeck export`) lists which repos run here, their uptime and the AI they use.
It contains no paths, ports or hostnames, so [repofolio](https://github.com/mintguesss/repofolio) can show it on its private admin page.

If repofolio runs in GitHub Actions from a public repo, don't commit the file. Keep it in an Actions secret instead, refreshed from this machine every 3 hours (needs the GitHub CLI, signed in):

```powershell
scripts\sync-repofolio-secret.ps1 -Repo you/your-hub -Install
```

Then pass `REPOFOLIO_LOCALDECK: ${{ secrets.REPOFOLIO_LOCALDECK }}` to the repofolio step's `env`. On Linux or macOS, a cron line does the same: `localdeck export | gh secret set REPOFOLIO_LOCALDECK --repo you/your-hub`.

## AI helpers

LocalDeck can hand work to the AI coding tools you already have. It starts the program you installed and signed in to, so it uses your own subscription or key; LocalDeck never sees the sign-in and never installs anything for you.

| Tool | Command | Tried with LocalDeck |
|---|---|---|
| Claude Code (also the copy inside the VS Code extension) | `claude` | for real, on Windows |
| Codex (GPT) | `codex` | from its documentation, with a stand-in program |
| Grok Build | `grok` | from its documentation, with a stand-in program |
| Antigravity CLI (Gemini) | `agy` | from its documentation, with a stand-in program |
| Gemini CLI (company accounts and API keys) | `gemini` | from its documentation, with a stand-in program |

If one of the last four behaves differently for you, please open an issue.

**How a job goes**

1. **It looks.** The tool may read the project and the facts LocalDeck gives it, nothing else. You get what it found and a plan. You can read exactly what is sent before you send it; anything that looks like a key or password is blanked out.
2. **You agree**, with notes if you like, and pick who does it (it may be a different AI).
3. **It changes a copy.** The copy has its own git folder, starts from your files as they are now (uncommitted work included, `.env` files left out), and has no way back to the project.
4. **You see every changed line** and decide. "Put it in" writes the files into the project without committing. If you edited the same files in the meantime, both edits are merged, or nothing is written. "Take it out" restores them to the byte.

Jobs start from where the trouble shows: a service that crashed, a to-do, an outdated model, a project without a `CLAUDE.md`, or your own words. **At a set time** they can check the computer (an AI is only called when something is wrong), sum up the week, or ask your own question; these only ever look.

Each job is limited in minutes, steps, jobs per day and jobs at once (AI page, Limits):

```json
"agents": { "minutes": 15, "turns": 40, "perDay": 20, "parallel": 2, "workDir": "" }
```

### Conversations and waiting work

![Open conversations on the left, what is waiting for them on the right](screenshots/talk.jpg)

The AI page lists the conversations that are open, in which project, and which one waits for you, and the ones closed in the last two weeks. Claude Code is asked directly (`claude agents --json`); the others report through a hook that "Connect" adds. Only the tool, folder, title and state are kept, never what was said.

**Opening one.** On the computer itself a click goes to the Claude desktop app, to the VS Code (or Cursor, Windsurf) window with that folder, or brings the terminal window and tab to the front. From another device it opens on claude.ai, if Remote Control is on for that conversation. For the other tools you get the command that continues it.

**Waiting work.** Write something down for a conversation, or for a new one in a project. It is sent by itself once there is room, one piece at a time; or keep it until you press *Send now*. How it gets there depends on the conversation:

| The conversation is | What happens |
|---|---|
| open, and connected to LocalDeck | The text goes into the conversation itself. It works with the permissions it has there and still asks you where it would ask you. Claude is told that the message comes from LocalDeck's list, so it never counts as your answer to a question. |
| closed | It is continued in the background; open it and the result is there. |
| open, but started before you pressed *Connect* | A copy that knows the whole conversation does the work. Restart Claude once, and the original can be reached. |

In the background you choose how far it may go: edit files and run tests, let Claude decide what is safe (auto mode), or look only. Deleting files, `git reset --hard` and forced pushes are refused in every case. If the limit runs out halfway, the same conversation finishes the work later. Nothing is sent twice: what was under way when LocalDeck stopped waits for you.

**How it knows there is room.** Claude Code answers `/usage` without using anything up, and Codex reports its limits through its app server. LocalDeck asks every few minutes, only while something is waiting or the page is open, and shows how full the 5-hour and weekly limits are. You set where it stops (80% by default) to keep the rest for yourself. Grok, Antigravity and Gemini CLI do not say, so LocalDeck tries, and waits when it is refused.

Tried for real: Claude Code on Windows, all three ways, and opening the desktop app, VS Code and Windows Terminal. The other tools, and bringing a terminal to the front on macOS (Terminal, iTerm2) and Linux (`wmctrl`), follow the documentation and have not been run.

## MCP

```json
{ "mcpServers": { "localdeck": { "command": "node", "args": ["/path/to/localdeck/bin/localdeck.js", "mcp"] } } }
```

The read-only tools are always on. `localdeck_service_action` (start/stop/restart) only appears when you set `"mcp": { "allowActions": true }`.

## Assistant

`ai.provider`: `auto` (the default) picks Claude if `ANTHROPIC_API_KEY` is set (from the environment or the AI page), then an OpenAI-compatible endpoint if configured, then local Ollama.
Other values: `anthropic`, `openai`, `google` (Gemini), `xai` (Grok), `ollama`, `off`, or an AI tool you are signed in to: `tool:claude`, `tool:codex`, `tool:grok`, `tool:antigravity`, `tool:gemini`. Those need no API key and use your own plan with that vendor. Pick one in **Settings → Assistant**.
The model can read state and logs and propose actions. Every action is a button you confirm.

**Looking after the computer.** Say it in plain words: "Free some disk space", "What need not start with the computer?" The assistant looks at the drives, programs, startup items, updates and backups, and then proposes:

| It can propose | What the button does |
|---|---|
| Cleaning caches and temporary files | Untick what should stay; the question lists the files of every kind |
| Closing a program | Asks the program to close; it may ask you to save |
| Startup items, on or off | Can be changed back any time; those that need an administrator are not proposed |
| Updating programs, a backup now | Lists the versions, or the files to be copied |
| Moving files to the recycle bin | Only what the last look at the drives has seen and what may be deleted; stops and asks when the bin is too small |
| Emptying the recycle bin | Cannot be undone, so there is a box to tick as well |
| Sleep, restart, shut down | With a countdown you can cancel |

These are the same questions as on the Computer page, so what that page leaves alone (Windows, running services, LocalDeck itself) cannot be touched from here either. Everything that was done is in the activity log.

To answer, the AI you chose receives the state of this computer: the names of programs and startup items, the paths of the largest files and folders, and so on (never what is in the files, nor the commands behind startup items). To keep that on the computer, choose a local Ollama model.

**Changing files.** The assistant can propose a change to one project. Nothing happens until you press one of two buttons. *Show me first* has an [AI tool on this computer](#ai-helpers) make the change in a copy, and shows every changed line next to the conversation; you put it in or throw it away. *Put it straight in* does the same and then puts it into the project by itself, except when a file would be deleted or the work did not get finished: then it stops and asks. Either way it can be taken out again. It is an ordinary job, with the same limits, and it needs a project with git. The tool that answers makes the change; when the answer comes from an API or a local model, the first AI tool that is signed in does.
With a project open, an AI tool that can be held to reading may look in its files to answer.

## Plugins

Put `.mjs` files in `plugins/` next to your config and press **Settings → Plugins → Reload**:

```js
export default {
  name: 'heat',
  alerts: (state) => state.gpus.filter((g) => g.tempC > 85).map((g) => ({ key: `hot-${g.index}`, level: 'warn', title: `${g.name} is at ${g.tempC} °C` })),
  // channels: [{ type, fields, send(channel, message) }]
  // unload: { 'my-app': { label, port, http: { method, path } } }
};
```

There is a fuller example in [`examples/plugins`](../examples/plugins/slack-and-heat.mjs). A plugin runs with LocalDeck's own rights, so only add files you trust; nothing can be installed from the web page.

## Security

- It binds to `127.0.0.1` by default. Phone access goes through `tailscale serve`, so only your devices can reach it.
- Login is a long random token (`localdeck token`), stored as an HMAC session cookie. Login is rate-limited. The config that holds it can be read by your account only (Linux, macOS).
- Programs on this computer may ask for graphics memory without the token; web pages of others that are open in your browser may not, and neither may anything that comes in through a proxy.
- State-changing requests need a custom header. Static pages ship with a strict CSP.
- API keys live in `.state/secrets.json` (mode 600), never in the config, and only their last four characters reach the browser. Environment variables always win.
- The AI scan reads manifests, source and `*.example` env files. It never opens a real `.env`.
- Config backups stay in `.state/backups` and hold the same secrets as the config. Exports leave out tokens, keys and webhook URLs; restoring or importing never changes the login token or address.
- It never kills PID 4 or itself. Every action is written to `.state/audit.log`.
- Found a hole? [SECURITY.md](../SECURITY.md) says how to report it.

## Platform support

| | processes & ports | per-process VRAM | GPU totals | autostart |
|---|---|---|---|---|
| Windows 10/11 | PowerShell (CIM, netstat) | performance counters | `nvidia-smi`; AMD, Intel and others through performance counters | Task Scheduler, Startup folder, pm2, Docker |
| Linux | `ps`, `ss` | `nvidia-smi` | `nvidia-smi`, `rocm-smi`, or the amdgpu driver itself | systemd `--user`, pm2, Docker |
| macOS | `ps`, `lsof` | – | `ioreg` (Apple silicon, unified memory) | launchd, pm2, Docker |

Windows with NVIDIA is the primary, daily-tested target. Every push also runs on real Linux and macOS machines (GitHub's), which check programs, ports, connections, disks, network counters, systemd and launchd services, the trash, ending a program and keep-awake (`test/os-unix.mjs`), and on a Linux machine whose two NVIDIA and two AMD cards are played by stand-ins for `nvidia-smi` and `rocm-smi` (`test/os-gpus.mjs`). Not yet tried: a real AMD card, a real computer with several cards, and a Mac or Linux desktop in daily use. Reports and fixes are welcome. Service discovery can be taught extra process names with `discover.runtimes` and `discover.ignoreProcesses` (names or `/regex/`).
