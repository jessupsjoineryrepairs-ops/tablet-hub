#!/data/data/com.termux/files/usr/bin/bash
# Run by Android's job scheduler every 15 minutes (see start.sh). Starts the hub's start script if it isn't running,
# detached, so it keeps going after this short job ends. Does nothing when the hub is already supervised.
DIR="$HOME/tablet-hub"
date +%s > "$DIR/.job-last" 2>/dev/null   # proves the Android job really runs (start.sh logs how long ago)
PID="$(cat "$DIR/.hub.pid" 2>/dev/null)"
if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null && tr '\0' ' ' < "/proc/$PID/cmdline" 2>/dev/null | grep -q 'start.sh'; then exit 0; fi
echo "$(date) the Android job found the start script not running: starting it" >> "$DIR/hub.log"
termux-wake-lock 2>/dev/null || true
if command -v setsid >/dev/null 2>&1; then
  ( setsid nohup bash "$DIR/start.sh" > /dev/null 2>&1 < /dev/null & )
else
  ( nohup bash "$DIR/start.sh" > /dev/null 2>&1 < /dev/null & )
fi
sleep 3
exit 0
