#!/data/data/com.termux/files/usr/bin/bash
# Wall Tablet Hub installer for Termux on Android.
# Usage (in Termux):  bash install.sh https://github.com/jessupsjoineryrepairs-ops/tablet-hub.git
set -e

REPO="${1:-$HUB_REPO}"
DIR="$HOME/tablet-hub"

echo "== Wall Tablet Hub installer =="

if [ -z "$PREFIX" ] || [ ! -d "/data/data/com.termux" ]; then
  echo "This script is meant to run inside the Termux app on Android."
  exit 1
fi

echo "-> Installing Node.js, git and ffmpeg (for cameras). This can take a few minutes…"
# Bring all of Termux up to date first. A new git or node next to an old openssl fails with
# 'library "libcrypto.so.N" not found'. Keep existing config files without asking.
pkg update -y
DEBIAN_FRONTEND=noninteractive apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
pkg install -y nodejs-lts git ffmpeg curl || pkg install -y nodejs git ffmpeg curl
for tool in git node npm; do
  if ! "$tool" --version >/dev/null 2>&1; then
    echo "!! $tool won't start. Run:  pkg upgrade -y   then run this installer again."
    exit 1
  fi
done

if [ -d "$DIR/.git" ]; then
  echo "-> Already installed, updating…"
  git -C "$DIR" pull --ff-only
elif [ -f "$DIR/server.js" ]; then
  echo "-> Using the copy already in $DIR"
else
  if [ -z "$REPO" ]; then
    echo "Tell me where to download it from, e.g.:"
    echo "  bash install.sh https://github.com/jessupsjoineryrepairs-ops/tablet-hub.git"
    exit 1
  fi
  git clone "$REPO" "$DIR"
fi

cd "$DIR"
echo "-> Installing packages…"
npm install --omit=dev --no-audit --no-fund

# Offline speech recognition for "Hey <name>" (about 40 MB, downloaded once; it never sends audio anywhere).
MODEL="$DIR/data/models/en-us.tar.gz"
if [ ! -s "$MODEL" ]; then
  echo "-> Downloading the speech model for the voice assistant (about 40 MB)…"
  mkdir -p "$DIR/data/models"
  if curl -fL --retry 3 -o "$MODEL.part" "https://raw.githubusercontent.com/ccoreilly/vosk-browser/gh-pages/models/vosk-model-small-en-us-0.15.tar.gz"; then
    mv "$MODEL.part" "$MODEL"
  else
    rm -f "$MODEL.part"
    echo "   Couldn't download it now. You can do it later in Settings → Assistant."
  fi
fi

# Start script: keeps the hub running and restarts it if it stops (or after "Check for updates").
cat > "$DIR/start.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock 2>/dev/null || true
cd "$HOME/tablet-hub"
while true; do
  # Use the tablet's time zone, so schedules run at the right local time.
  TZ_NOW="$(getprop persist.sys.timezone 2>/dev/null)"
  [ -n "$TZ_NOW" ] && export TZ="$TZ_NOW"
  node server.js >> "$HOME/tablet-hub/hub.log" 2>&1
  echo "$(date) hub stopped, restarting in 3s" >> "$HOME/tablet-hub/hub.log"
  sleep 3
done
EOF
chmod +x "$DIR/start.sh"

# Start automatically when the tablet turns on (needs the Termux:Boot app, opened once).
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/start-hub.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
"$HOME/tablet-hub/start.sh"
EOF
chmod +x "$HOME/.termux/boot/start-hub.sh"

# Start it now, in the background.
if ! pgrep -f "node server.js" > /dev/null; then
  nohup "$DIR/start.sh" > /dev/null 2>&1 &
fi
sleep 3

echo ""
echo "== Done! =="
echo "Open this in the tablet's browser:   http://localhost:8080"
echo "Log file: $DIR/hub.log"
echo "To make it start when the tablet turns on, install Termux:Boot from F-Droid and open it once."
