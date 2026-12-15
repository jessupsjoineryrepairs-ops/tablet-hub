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

CRASHES=0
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
      # Running well for a minute: remember this version as a good one to go back to.
      if [ "$(( $(date +%s) - START ))" -gt 60 ]; then git rev-parse HEAD > "$DIR/.good-sha" 2>/dev/null; fi
    elif [ $(( $(date +%s) - START )) -gt 60 ]; then
      FAILS=$((FAILS + 1))
      if [ "$FAILS" -ge 3 ]; then echo "$(date) hub stopped answering, restarting it" >> "$LOG"; kill -9 "$NODE" 2>/dev/null; fi
    fi
  done
  wait "$NODE" 2>/dev/null
  RAN=$(( $(date +%s) - START ))
  echo "$(date) hub stopped after ${RAN}s, restarting" >> "$LOG"
  # An update restarts it on purpose: come straight back. A crash right after starting waits a few seconds so it can't spin.
  if [ "$RAN" -lt 20 ]; then
    CRASHES=$((CRASHES + 1))
    # Three quick crashes in a row after an update: that version is broken. Go back to the last good one and don't take it again.
    if [ "$CRASHES" -ge 3 ] && [ -f "$DIR/.good-sha" ]; then
      GOOD="$(cat "$DIR/.good-sha")"; NOW="$(git rev-parse HEAD 2>/dev/null)"
      if [ -n "$GOOD" ] && [ "$GOOD" != "$NOW" ]; then
        echo "$(date) this version keeps crashing, going back to the last good one" >> "$LOG"
        echo "$NOW" > "$DIR/.bad-sha"
        git reset --hard "$GOOD" >> "$LOG" 2>&1
        CRASHES=0
      fi
    fi
    sleep 3
  else
    CRASHES=0; sleep 1
  fi
done
