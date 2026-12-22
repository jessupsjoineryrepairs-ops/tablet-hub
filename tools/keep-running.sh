#!/data/data/com.termux/files/usr/bin/bash
# Keeps the hub running: one start script that won't run twice, a start when the tablet turns on
# (Termux:Boot), and a start whenever Termux is opened. Safe to run again.
DIR="$HOME/tablet-hub"

cp "$DIR/tools/start.sh" "$DIR/start.sh"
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

# Home-screen buttons for the Termux:Widget app (F-Droid): "Restart hub" and "Update hub".
mkdir -p "$HOME/.shortcuts"
for f in "$DIR/tools/shortcuts/"*; do [ -f "$f" ] && cp "$f" "$HOME/.shortcuts/" && chmod +x "$HOME/.shortcuts/$(basename "$f")"; done

# Start it now.
(nohup "$DIR/start.sh" > /dev/null 2>&1 &)
sleep 3
echo ""
echo "== The hub is running. =="
echo "From now on, if it ever says the site can't be reached, just open Termux and go back to the hub."
