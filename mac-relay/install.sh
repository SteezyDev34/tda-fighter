#!/bin/bash
# Installe le relais Claude Code de TDA Fighter sur ce Mac et le lance au démarrage.
# Usage : bash install.sh   (relancer le script met à jour le relais sans changer le secret)
set -euo pipefail

DIR="$HOME/tdaf-relay"
ENV_FILE="$DIR/relay.env"
PLIST="$HOME/Library/LaunchAgents/com.tdafighter.relay.plist"
HERE="$(cd "$(dirname "$0")" && pwd)"

command -v node >/dev/null || { echo "Node.js manquant : installe-le depuis https://nodejs.org puis relance."; exit 1; }
command -v claude >/dev/null || { echo "Claude Code manquant : installe-le (https://code.claude.com) puis relance."; exit 1; }

# launchd doesn't load the Terminal's PATH (nvm, Homebrew): keep the full path of node.
NODE_BIN="$(command -v node)"

mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
cp "$HERE/relay.mjs" "$DIR/relay.mjs"

if [ ! -f "$ENV_FILE" ]; then
  echo "Colle le jeton affiché par « claude setup-token » (il ne s'affiche pas), puis Entrée :"
  read -rs TOKEN
  echo
  [ -n "$TOKEN" ] || { echo "Jeton vide, rien n'est installé."; exit 1; }
  umask 077
  {
    echo "RELAY_SECRET=$(openssl rand -hex 32)"
    echo "CLAUDE_CODE_OAUTH_TOKEN=$TOKEN"
    echo "RELAY_PORT=8787"
    echo "CLAUDE_BIN=$(command -v claude)"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.tdafighter.relay</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string><string>-c</string>
    <string>set -a; source "$ENV_FILE"; set +a; exec "$NODE_BIN" "$DIR/relay.mjs"</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$(dirname "$NODE_BIN"):$(dirname "$(command -v claude)"):/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/tdaf-relay.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/tdaf-relay.log</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/com.tdafighter.relay" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 2

SECRET="$(grep '^RELAY_SECRET=' "$ENV_FILE" | cut -d= -f2)"
if curl -fsS -H "Authorization: Bearer $SECRET" http://127.0.0.1:8787/health >/dev/null; then
  echo "✅ Relais lancé (il redémarre tout seul avec le Mac). Journal : ~/Library/Logs/tdaf-relay.log"
else
  echo "⚠️ Le relais ne répond pas. Regarde ~/Library/Logs/tdaf-relay.log"
  exit 1
fi
printf %s "$SECRET" | pbcopy
echo "🔑 Le secret du relais est copié dans le presse-papiers : colle-le dans Vercel (CLAUDE_CODE_RELAY_SECRET)."
