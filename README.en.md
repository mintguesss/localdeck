<p align="center"><img src="web/icon.svg" width="88" alt=""></p>
<h1 align="center">LocalDeck</h1>
<p align="center"><b>Everything that runs on your own computers, on one page.</b><br>Services, graphics memory, projects, your AI tools, and your other computers.</p>
<p align="center">
  <a href="https://github.com/mintguesss/localdeck/actions/workflows/test.yml"><img src="https://github.com/mintguesss/localdeck/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <img src="https://img.shields.io/github/package-json/v/mintguesss/localdeck?label=version&color=8b6fd6" alt="Release">
  <img src="https://img.shields.io/badge/node-20%2B-8b6fd6" alt="Node 20+">
  <img src="https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-3a3450" alt="Windows, Linux, macOS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3a3450" alt="MIT"></a>
</p>
<p align="center"><a href="README.md">繁體中文</a> · <b>English</b> · <a href="#install">Install</a> · <a href="docs/reference.md">Reference</a></p>

<p align="center"><a href="https://cdn.jsdelivr.net/gh/mintguesss/localdeck@media/film-en.mp4"><img src="https://raw.githubusercontent.com/mintguesss/localdeck/media/film-en.webp" width="100%" alt="A piece of the film: the computer comes apart and names who uses each part; one program leaves the graphics memory so another can run; three computers each get a job"></a><br><sub><a href="https://cdn.jsdelivr.net/gh/mintguesss/localdeck@media/film-en.mp4">Watch the whole film (1 minute, 1080p, with sound)</a></sub></p>

## What it does for you

### See what is going on

Processor, graphics card, memory and drives: how much is used, and by whom, is written next to the part, with the temperature of the processor and the graphics card. (Windows tells no program the processor's; with the free [LibreHardwareMonitor](docs/reference.md#computer) running it shows up too.) Click one and the camera goes up to it, with the last hour and what you can do about it. When the computer is slow, one button finds out why. When a drive is nearly full, it lists what can be cleaned, shows how far it is, and can be stopped halfway.

![A computer taken apart on a dark stage: its lit parts show how full memory, drives and the graphics card are, with who uses them beside it](docs/screenshots/rig.jpg)

### No more `CUDA out of memory`

Two local models that load at the same time knock each other out. LocalDeck gives every service a priority and makes room before the important one starts: it unloads the models of the others, without closing the programs, waits for a render to finish, and puts everything back afterwards. It works with ComfyUI, Stable Diffusion WebUI, Ollama, vLLM, LM Studio, llama-swap and text-generation-webui, and with your own programs through a [small API](docs/reference.md#leases-from-any-language).

![The camera has gone up to the graphics card; beside it who uses the memory, the last hour, and buttons](docs/screenshots/rig-part.jpg)

### Who uses this service?

Open a service and it lists the programs connected to it and when each one last was, and says so when another device did. For Ollama it also names the projects that have it in their code. Worth a look before you stop one.

![Ollama opened in the rack; beside it the program connected right now and the ones that used it before](docs/screenshots/users.jpg)

### Several computers, side by side

![Three linked computers side by side, each showing its own state](docs/screenshots/rig-all.jpg)

<table>
  <tr>
    <td width="33%" align="center" valign="top"><img src="docs/films/link.svg" alt=""><br><b>Link them with one code</b><br>then click a name to switch</td>
    <td width="33%" align="center" valign="top"><img src="docs/films/files.svg" alt=""><br><b>Drag a file in</b><br>and find it on the other desktop</td>
    <td width="33%" align="center" valign="top"><img src="docs/films/update.svg" alt=""><br><b>Update all of them</b><br>with one press</td>
  </tr>
</table>

Nothing goes through a cloud; they talk over your own network or tailnet. [More about linking](docs/reference.md#other-machines)

### AI does the work, you decide

It uses the AI tools you are already signed in to (Claude Code, Codex, Grok, Antigravity, Gemini CLI), so there is no extra API bill.

- **Queue it** when your limit is used up. It is sent as soon as there is room again.
- **Hand over a list.** Each piece goes to a computer that has the project, is idle and still has quota.
- **You agree twice:** first to the plan, then to the changes, which are made in a copy of the project.
- **Jump back** into any open conversation, in the desktop app, a terminal or an editor.

![How much of the limit is left, the open conversations, and what waits to be sent](docs/screenshots/talk.jpg)

### Ask the assistant to tidy up

`Ctrl+J` opens it on any page. Say "Tidy up this computer", or "It feels slow, find out why".

- **It looks, then lists what can be done:** caches to clean, programs to close, what need not start with the computer, updates and backups.
- **You decide.** Each has a button that first shows what would happen; it starts once you confirm.
- **What has to stay, stays.** Windows itself and files in use are left alone, and your own files go to the recycle bin.

![The assistant beside the home page: 19.8 GB of caches, a program to close, and what need not start with the computer, each with a button](docs/screenshots/assistant.jpg)

### Projects you can pick up again

What is next, what is not pushed yet, whether the website works. Push, update, open it in your editor, or run it on this computer to have a look.

Your [repofolio](https://github.com/mintguesss/repofolio) portfolio is a page of its own: a big picture of each work, whether its website answers, and the way back to its folder on this computer.

This computer, GitHub and the portfolio are three tabs. Private repos are listed too, and what has no second copy stands out.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/projects.jpg" alt="A project with its to-dos, commits and sync state"></td>
    <td width="50%"><img src="docs/screenshots/folio.jpg" alt="The portfolio: one work large, the others below it"></td>
  </tr>
</table>

### It shows you how

Nineteen short films, and a tour on the real screen: one thing lights up, a card says what it is for. Every page has a *How does this work?* that explains the tab you are on, and every step can end the tour.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/tour.jpg" alt="The page is dark except for one card, which is explained"></td>
    <td width="50%"><img src="docs/screenshots/guide.jpg" alt="The guide: a small film for each feature"></td>
  </tr>
</table>

### Yours to look at

A gaming rig drawn in plain WebGL2, or quiet glass without any 3D. Colours, background, corners and font are yours to change, and text stays readable whatever you pick.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/look-glass.jpg" alt="Glass"></td>
    <td width="33%"><img src="docs/screenshots/look-paper.jpg" alt="Light paper"></td>
    <td width="33%"><img src="docs/screenshots/look-white.jpg" alt="White rig"></td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/mobile.jpg" width="240" alt="Home on a phone"> &nbsp; <img src="docs/screenshots/mobile-files.jpg" width="240" alt="Sending files from a phone"> &nbsp; <img src="docs/screenshots/mobile-tour.jpg" width="240" alt="The tour on a phone"></p>

### Also inside

<table>
  <tr><td nowrap><b>Services</b></td><td>Start, stop, logs, uptime, start with the computer, dependencies, restart after a crash, one-click deploy. Task Scheduler, pm2, Docker, systemd, launchd or a plain command</td></tr>
  <tr><td nowrap><b>Computer</b></td><td>What takes up the disk, what is safe to clean, startup programs, updates, open ports, backups, simple "when this, do that" rules</td></tr>
  <tr><td nowrap><b>Models</b></td><td>Every model on disk, which project uses it, whether it fits right now</td></tr>
  <tr><td nowrap><b>Connections</b></td><td>MCP server, Prometheus, Homepage, Homarr, Uptime Kuma, a Windows tray icon, plugins, and <a href="https://github.com/mintguesss/repofolio">repofolio</a> for your portfolio</td></tr>
</table>

The complete list, with every setting, is in the [reference](docs/reference.md).

## Install

You need [Node.js](https://nodejs.org) 20 or newer and [Git](https://git-scm.com).

```bash
git clone https://github.com/mintguesss/localdeck && cd localdeck
node bin/localdeck.js serve
```

The first run writes a config and prints your login token. Open http://127.0.0.1:8800 and sign in; three short steps set up the graphics card, your project folders and the services it found. There is no database and no build step.

**Start it with the computer** (end the one in the terminal with Ctrl+C first; its settings and token are kept)

<table>
  <tr><td nowrap>Windows</td><td><code>powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1</code></td></tr>
  <tr><td nowrap>Linux, macOS</td><td><code>sh scripts/install-unix.sh</code></td></tr>
  <tr><td nowrap>Docker (Linux)</td><td><code>docker compose up -d</code>, then find the token in <code>docker compose logs localdeck</code></td></tr>
</table>

Add `-Tailscale` or `--tailscale` to reach it from your phone and other computers, over your own tailnet only.

**Another device:** Settings → *Sign in another device* shows a QR code for a phone and a short code for a computer.

## Safe by default

- It listens on this computer only, until you publish it to your tailnet. It is never public.
- Deleting always asks first, and your own files go to the recycle bin. Stopping a service, ending a program and restarting the computer ask first too.
- Keys stay on this computer and are never sent back to the browser. It never opens a real `.env`.
- It has no telemetry, and every action is written to a log you can read.

[Security in detail](docs/reference.md#security)

## Good to know

Windows with NVIDIA is what it is used on every day. Every push also runs on real Linux and macOS machines. AMD cards, several cards and Apple graphics are tested with stand-ins or sample output, not yet on real hardware; [reports and fixes are welcome](https://github.com/mintguesss/localdeck/issues). See [platform support](docs/reference.md#platform-support).

- [Reference](docs/reference.md): every feature, setting and API
- [Architecture](docs/architecture.md): how it is built, and why

`npm test` runs the unit tests; `npm run e2e` starts a real LocalDeck in a temporary folder and walks through it. CI runs both on Windows, Linux and macOS.

## License

[MIT](LICENSE)
