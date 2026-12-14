#!/data/data/com.termux/files/usr/bin/bash
# Keeps the hub running, always. Only one copy of this script runs: if it is already running, do nothing.
# (The saved process number must really be this script, because Android can hand an old number to another
# program after Termux is killed.)
DIR="$HOME/tablet-hub"
PIDF="$DIR/.hub.pid"
LOG="$DIR/hub.log"
PORT="${HUB_PORT:-8080}"
if [ -f "$PIDF" ]; then
  OLD="$(cat "$PIDF")"
  if [ -n "$OLD" ] && [ "$OLD" != "$$" ] && kill -0 "$OLD" 2>/dev/null && tr '\0' ' ' < "/proc/$OLD/cmdline" 2>/dev/null | grep -q 'start.sh'; then exit 0; fi
fi
echo $$ > "$PIDF"
termux-wake-lock 2>/dev/null || true   # keeps the CPU and Wi-Fi awake while the screen is off
cd "$DIR"

while true; do
  # Keep the log from growing forever.
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 3000000 ]; then tail -c 400000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
  # Use the tablet's time zone, so schedules run at the right local time.
  TZ_NOW="$(getprop persist.sys.timezone 2>/dev/null)"
  [ -n "$TZ_NOW" ] && export TZ="$TZ_NOW"

  START=$(date +%s)
  node server.js >> "$LOG" 2>&1 &
  NODE=$!
  FAILS=0
  TICKS=0
  # Notice at once when it exits (an update restarts it on purpose); every 15 seconds check it still answers,
  # and restart it if it hangs (3 misses in a row).
  while kill -0 "$NODE" 2>/dev/null; do
    sleep 1
    TICKS=$((TICKS + 1))
    [ "$TICKS" -ge 15 ] || continue
    TICKS=0
    if curl -fsS --max-time 8 "http://127.0.0.1:$PORT/api/build" >/dev/null 2>&1; then
      FAILS=0
    elif [ $(( $(date +%s) - START )) -gt 60 ]; then
      FAILS=$((FAILS + 1))
      if [ "$FAILS" -ge 3 ]; then echo "$(date) hub stopped answering, restarting it" >> "$LOG"; kill -9 "$NODE" 2>/dev/null; fi
    fi
  done
  wait "$NODE" 2>/dev/null
  RAN=$(( $(date +%s) - START ))
  echo "$(date) hub stopped after ${RAN}s, restarting" >> "$LOG"
  # An update restarts it on purpose: come straight back. A crash right after starting waits a few seconds so it can't spin.
  if [ "$RAN" -lt 20 ]; then sleep 3; else sleep 1; fi
done
