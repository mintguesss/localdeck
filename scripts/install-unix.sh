#!/bin/sh
# Install LocalDeck on Linux (systemd --user) or macOS (launchd agent).
#   sh scripts/install-unix.sh              install and start at login
#   sh scripts/install-unix.sh --tailscale  also publish to your own tailnet (tailscale serve, never Funnel)
#   sh scripts/install-unix.sh --uninstall  remove the autostart entry
# Nothing here needs root: the service runs as you.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/config.local.json"
# Started by hand before? Then its settings and login token are in the home folder, and LocalDeck goes on using them.
if [ ! -f "$config" ] && [ -f "$HOME/.localdeck/config.json" ]; then config="$HOME/.localdeck/config.json"; fi
node=$(command -v node || true)
say() { printf '[localdeck] %s\n' "$*"; }
[ -n "$node" ] || { say 'node 20+ is required'; exit 1; }

tailscale=0; uninstall=0
for a in "$@"; do
  case "$a" in
    --tailscale) tailscale=1 ;;
    --uninstall) uninstall=1 ;;
    *) say "unknown option $a"; exit 2 ;;
  esac
done

os=$(uname -s)
unit="$HOME/.config/systemd/user/localdeck.service"
plist="$HOME/Library/LaunchAgents/dev.localdeck.plist"

if [ "$uninstall" = 1 ]; then
  if [ "$os" = Darwin ]; then
    launchctl unload -w "$plist" 2>/dev/null || true; rm -f "$plist"; say "removed $plist"
  else
    systemctl --user disable --now localdeck.service 2>/dev/null || true; rm -f "$unit"; systemctl --user daemon-reload; say "removed $unit"
  fi
  say 'config.local.json and .state were left in place'
  exit 0
fi

mkdir -p "$root/.state"
if [ ! -f "$config" ]; then
  say 'writing config.local.json (edit it to describe your services)'
  "$node" "$root/bin/localdeck.js" init --config "$config"
fi
port=$("$node" -e "try{const c=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log(c.server&&c.server.port||8800)}catch{console.log(8800)}" "$config")

if [ "$os" = Darwin ]; then
  mkdir -p "$(dirname "$plist")"
  cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>dev.localdeck</string>
  <key>ProgramArguments</key><array><string>$node</string><string>$root/bin/localdeck.js</string><string>serve</string></array>
  <key>WorkingDirectory</key><string>$root</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$root/.state/autostart.log</string>
  <key>StandardErrorPath</key><string>$root/.state/autostart.log</string>
</dict></plist>
EOF
  launchctl unload "$plist" 2>/dev/null || true
  launchctl load -w "$plist"
  say "launchd agent dev.localdeck loaded"
else
  mkdir -p "$(dirname "$unit")"
  cat > "$unit" <<EOF
[Unit]
Description=LocalDeck dashboard
After=network-online.target

[Service]
WorkingDirectory=$root
ExecStart=$node $root/bin/localdeck.js serve
Restart=always
RestartSec=30

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now localdeck.service
  say 'systemd user unit localdeck.service enabled'
  say "to keep it running while logged out: loginctl enable-linger $(id -un)"
fi

if [ "$tailscale" = 1 ]; then
  ts=$(command -v tailscale || true)
  if [ -z "$ts" ]; then say 'tailscale not found; skipped'
  elif [ "$port" = 443 ]; then say 'refusing to take port 443; pick another server.port'
  elif "$ts" serve status 2>/dev/null | grep -q ":$port\b"; then say "tailscale serve already has :$port; leaving it alone"
  else "$ts" serve --bg --https="$port" "http://127.0.0.1:$port" >/dev/null && say "published to your tailnet on :$port"
  fi
fi
say "open http://127.0.0.1:$port"
say "login token: run 'node bin/localdeck.js token' in $root"
