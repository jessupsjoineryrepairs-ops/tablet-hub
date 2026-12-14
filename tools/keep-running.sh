#!/data/data/com.termux/files/usr/bin/bash
# Keeps the hub running: one start script that won't run twice, a start when the tablet turns on
# (Termux:Boot), and a start whenever Termux is opened. Safe to run again.
DIR="$HOME/tablet-hub"

cat > "$DIR/start.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
# Only one copy: if the hub's start script is already running, do nothing.
PIDF="$HOME/tablet-hub/.hub.pid"
if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then exit 0; fi
echo $$ > "$PIDF"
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

# When the tablet turns on (needs the Termux:Boot app, opened once).
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/start-hub.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
"$HOME/tablet-hub/start.sh"
EOF
chmod +x "$HOME/.termux/boot/start-hub.sh"

# Whenever Termux is opened: just opening Termux starts the hub again.
touch "$HOME/.bashrc"
if ! grep -q 'tablet-hub autostart' "$HOME/.bashrc"; then
  cat >> "$HOME/.bashrc" <<'EOF'
# tablet-hub autostart: opening Termux starts the hub if it isn't running
if [ -x "$HOME/tablet-hub/start.sh" ]; then
  (nohup "$HOME/tablet-hub/start.sh" > /dev/null 2>&1 &)
  echo "Home hub is running. You can go back to it now."
fi
EOF
fi

# Start it now.
(nohup "$DIR/start.sh" > /dev/null 2>&1 &)
sleep 3
echo ""
echo "== The hub is running. =="
echo "From now on, if it ever says the site can't be reached, just open Termux and go back to the hub."
