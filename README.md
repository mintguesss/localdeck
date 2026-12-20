# LocalDeck

**One dashboard for everything you self-host on your own machine, and a VRAM scheduler so your local models stop fighting over one GPU.**

English · [繁體中文](README.zh-TW.md)

You run a transcriber, an image tool, Ollama and a few side projects on one desktop with one 12 GB card.
Every so often two of them load models at the same time and something dies with `CUDA out of memory`, usually the one you needed.
LocalDeck watches all of it and decides who gets the GPU:

- **VRAM by priority.** Each service gets a priority, a peak and a way to make room (`ollama-unload`, `stop-service`, or `none`).
  When something important needs memory, the scheduler unloads Ollama first, then stops lower-priority services. Afterwards it puts them back.
- **Reserved time windows.** "Lectures Mon/Wed 09:00–12:00": memory is cleared 10 minutes early.
  If a service exposes its session history, LocalDeck can infer the windows from it.
- **A lease API for your own scripts.** Ask before you load a model. You get the memory, or a "wait" telling you how much is missing:
  ```python
  from localdeck_gpu import vram
  with vram(6000, client="finetune"):
      train()
  ```
- **Every service in one place.** Up/down, ports, health, per-process VRAM (it works on Windows, where `nvidia-smi` shows N/A),
  start/stop/restart, a start-at-boot toggle, and logs. It supports Task Scheduler, the Startup folder, pm2, systemd `--user` and launchd.
- **Projects on disk.** Size by category (venv, node_modules, models, data, .git), git state, and stale caches you can delete.
- **House rules.** Checks your port registry and Tailscale `serve`/`funnel` setup against what is actually listening, and warns when something is public that shouldn't be.
- **Phone-friendly.** Liquid-glass dark UI with a bottom nav on mobile. Reach it over your tailnet; it is never public.
- **Ask it.** A built-in assistant (Claude, any OpenAI-compatible API, or a local Ollama model that takes a VRAM lease first) reads the same state.
  It can *suggest* a restart, but you click the button.
- **MCP server.** `localdeck mcp` gives Claude Code, Claude Desktop or any MCP client the same tools, including `localdeck_request_vram`.
- **Alerts** to ntfy, Telegram, Discord or any webhook. Channels are plugins.

No database and no build step. One dependency, optional (the Anthropic SDK for the assistant). Node 20+.

## Quick start

```bash
git clone https://github.com/<you>/localdeck && cd localdeck
npm install            # optional: only the assistant's Claude provider uses it
node bin/localdeck.js init      # writes config.local.json and prints your login token
# describe your services in config.local.json (see config.example.json)
node bin/localdeck.js check     # one pass, printed as text
node bin/localdeck.js serve     # http://127.0.0.1:8800
```

On Windows, `scripts/install-windows.ps1` registers a logon task that keeps it running.
Add `-Tailscale` to publish it to your tailnet only (`tailscale serve`, never Funnel).

## Describing a service

```json
{
  "id": "comfyui",
  "ports": [8188],
  "health": "http://127.0.0.1:8188/",
  "startup": { "type": "scheduled-task", "task": "ComfyUI" },
  "match": ["C:\\code\\ComfyUI"],
  "gpu": { "priority": 50, "peakMB": 6000, "idleMB": 2000, "preempt": "stop-service" }
}
```

| field | meaning |
|---|---|
| `ports` | what "up" means: all of these are listening |
| `match` | substrings of the command line or exe path; claims processes (and their children) for VRAM and RAM accounting |
| `startup.type` | `scheduled-task`, `startup-folder`, `pm2`, `systemd-user`, `launchd`, `command`, `on-demand`, `none` |
| `gpu.priority` | higher wins; a service is only ever preempted for something strictly higher |
| `gpu.preempt` | `ollama-unload`, `stop-service`, or `none` (never touched) |
| `gpu.activeProbe` | JSON path on the health response that means "busy now", e.g. `{ "path": "active_sessions", "nonEmpty": true }` |

## How the scheduler decides

Every tick (8 s) it collects demands: active windows, busy probes and granted leases. Each demand needs `peakMB` minus whatever its service already holds.
If free memory minus a safety margin is short, it picks victims with lower priority, cheapest first. It unloads Ollama models before stopping anything.
A victim is restored once nothing above it needs the memory, it has been quiet for `restoreAfterSec`, and its peak fits.
Set `gpu.enforce: false` to make it advise only: it logs what it would do and does nothing.
Details: [docs/architecture.md](docs/architecture.md).

## Leases from any language

```bash
curl -X POST localhost:8800/api/gpu/lease -d '{"client":"me","mb":4000}'
# 200 {"decision":"grant","lease":{"id":"L…"}}   or   202 {"decision":"wait","shortMB":1200,"retryAfterSec":15}
curl -X DELETE localhost:8800/api/gpu/lease/L…
```

Programs on the same machine need no token. Everything else does.
Clients: [`clients/python/localdeck_gpu.py`](clients/python/localdeck_gpu.py) and [`clients/node/localdeck-gpu.js`](clients/node/localdeck-gpu.js). Both have no dependencies, and both fail open if LocalDeck is not running.

## MCP

```json
{ "mcpServers": { "localdeck": { "command": "node", "args": ["/path/to/localdeck/bin/localdeck.js", "mcp"] } } }
```

The read-only tools are always on. `localdeck_service_action` (start/stop/restart) only appears when you set `"mcp": { "allowActions": true }`.

## Assistant

`ai.provider`: `auto` (the default) picks Claude if `ANTHROPIC_API_KEY` is set (or use `ant auth login` with `"provider": "anthropic"`), then an OpenAI-compatible endpoint if configured, then local Ollama.
The model can read state and logs and propose actions. Every action is a button you confirm.

## Security

- It binds to `127.0.0.1` by default. Phone access goes through `tailscale serve`, so only your devices can reach it.
- Login is a long random token (`localdeck token`), stored as an HMAC session cookie. Login is rate-limited.
- State-changing requests need a custom header. Static pages ship with a strict CSP.
- It never kills PID 4 or itself. Every action is written to `.state/audit.log`.

## Platform support

Windows 10/11 is the primary target: per-process VRAM via performance counters, Task Scheduler, and the Startup folder.
On Linux and macOS, systemd `--user`, launchd and pm2 work, and per-process VRAM comes from `nvidia-smi`. Contributions are welcome.

## License

MIT
