#!/data/data/com.termux/files/usr/bin/bash
# Keeps the hub running, always. Only one copy of this script runs: if it is already running, do nothing.
# (The saved process number must really be this script, because Android can hand an old number to another
# program after Termux is killed.)
DIR="$HOME/tablet-hub"
PIDF="$DIR/.hub.pid"
LOG="$DIR/hub.log"
PORT="${HUB_PORT:-8080}"
TAKEOVER=0; [ "$1" = "takeover" ] && TAKEOVER=1
if [ -f "$PIDF" ]; then
  OLD="$(cat "$PIDF")"
  if [ -n "$OLD" ] && [ "$OLD" != "$$" ] && kill -0 "$OLD" 2>/dev/null && tr '\0' ' ' < "/proc/$OLD/cmdline" 2>/dev/null | grep -q 'start.sh'; then
    if [ "$TAKEOVER" = "1" ]; then
      # The hub switched to a newer start script: stop the old supervisor first, so two never run at once.
      kill "$OLD" 2>/dev/null; sleep 1; kill -9 "$OLD" 2>/dev/null
    else
      exit 0
    fi
  fi
fi
echo $$ > "$PIDF"
termux-wake-lock 2>/dev/null || true   # keeps the CPU and Wi-Fi awake while the screen is off
cd "$DIR"
# GitHub redirects plain http addresses; make sure the hub updates from the https one.
URL="$(git config --get remote.origin.url 2>/dev/null)"
case "$URL" in http://github.com/*) git remote set-url origin "https://${URL#http://}" 2>/dev/null ;; esac

CRASHES=0
while true; do
  # Keep the log from growing forever.
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 3000000 ]; then tail -c 400000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
  # Use the tablet's time zone, so schedules run at the right local time.
  TZ_NOW="$(getprop persist.sys.timezone 2>/dev/null)"
  [ -n "$TZ_NOW" ] && export TZ="$TZ_NOW"

  # A hub left running by an old supervisor would hold the port and make the new one fail: stop any stray copy first.
  if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 || curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/build" >/dev/null 2>&1; then
    echo "$(date) a stray hub is holding port $PORT, stopping it" >> "$LOG"
    pkill -f 'node server.js' 2>/dev/null; sleep 2; pkill -9 -f 'node server.js' 2>/dev/null; sleep 1
  fi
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
    if curl -fsS --max-time 8 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
      FAILS=0
      # Answering /health for 30 seconds: remember this version as a good one to go back to (also on the very first run).
      if [ "$(( $(date +%s) - START ))" -gt 30 ]; then
        NOWSHA="$(git rev-parse HEAD 2>/dev/null)"
        [ -n "$NOWSHA" ] && [ "$NOWSHA" != "$(cat "$DIR/.good-sha" 2>/dev/null)" ] && echo "$NOWSHA" > "$DIR/.good-sha"
      fi
    elif [ $(( $(date +%s) - START )) -gt 60 ]; then
      FAILS=$((FAILS + 1))
      if [ "$FAILS" -ge 3 ]; then echo "$(date) hub stopped answering, restarting it" >> "$LOG"; kill -9 "$NODE" 2>/dev/null; fi
    fi
  done
  wait "$NODE" 2>/dev/null
  RAN=$(( $(date +%s) - START ))
  echo "$(date) hub stopped after ${RAN}s, restarting" >> "$LOG"
  # An update restarts it on purpose: come straight back. A crash right after starting is retried quickly, then a little slower so it can't spin.
  if [ "$RAN" -lt 20 ]; then
    CRASHES=$((CRASHES + 1))
    # Three quick crashes in a row: this version is broken. Go back to the last known good one and don't take it again.
    if [ "$CRASHES" -ge 3 ]; then
      NOW="$(git rev-parse HEAD 2>/dev/null)"
      GOOD="$(cat "$DIR/.good-sha" 2>/dev/null)"
      # Never run yet healthy (first run, or no record)? Use the commit before the current one.
      if [ -z "$GOOD" ] || [ "$GOOD" = "$NOW" ]; then GOOD="$(git rev-parse HEAD@{1} 2>/dev/null)"; fi
      if [ -z "$GOOD" ] || [ "$GOOD" = "$NOW" ]; then GOOD="$(git rev-parse HEAD~1 2>/dev/null)"; fi
      if [ -n "$GOOD" ] && [ "$GOOD" != "$NOW" ]; then
        echo "$(date) this version keeps crashing, going back to $GOOD" >> "$LOG"
        echo "$NOW" > "$DIR/.bad-sha"
        git reset --hard "$GOOD" >> "$LOG" 2>&1
        echo "$GOOD" > "$DIR/.good-sha"
        CRASHES=0
      fi
    fi
    if [ "$CRASHES" -le 1 ]; then sleep 1; elif [ "$CRASHES" -le 3 ]; then sleep 2; else sleep 5; fi
  else
    CRASHES=0; sleep 1
  fi
done
