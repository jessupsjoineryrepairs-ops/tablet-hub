#!/data/data/com.termux/files/usr/bin/bash
# Keeps the hub running, always. Only one copy of this script runs: if it is already running, do nothing.
# (The saved process number must really be this script, because Android can hand an old number to another
# program after Termux is killed.)
DIR="$HOME/tablet-hub"
PIDF="$DIR/.hub.pid"
LOG="$DIR/hub.log"
PUBLIC="${HUB_PUBLIC_PORT:-8080}"   # the address everyone uses (the front door answers here)
INNER="${HUB_INNER_PORT:-8081}"     # where the hub itself listens when the front door is in use
PORT="$INNER"
FRONT=""
stop_front() { [ -n "$FRONT" ] && kill "$FRONT" 2>/dev/null; }
trap stop_front EXIT
trap 'stop_front; [ -n "$NODE" ] && kill "$NODE" 2>/dev/null; exit 0' TERM INT
# Closing or backgrounding the Termux window sends HUP: the supervisor must ignore it and keep the hub running.
trap '' HUP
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
if [ -f "$DIR/.alive" ]; then
  GAP=$(( $(date +%s) - $(cat "$DIR/.alive" 2>/dev/null || echo 0) ))
  echo "$(date) the previous supervisor was last alive $((GAP / 60)) min ago (if that is long, Android killed Termux; it did not stop by itself)" >> "$LOG"
fi
echo $$ > "$PIDF"
echo "$(date) supervisor $$ starting (takeover=$TAKEOVER, tablet $(uptime 2>/dev/null | cut -c1-60), free memory $(grep MemAvailable /proc/meminfo 2>/dev/null | tr -s ' ' | cut -d' ' -f2) kB)" >> "$LOG"
if [ -f "$DIR/.job-last" ]; then echo "$(date) the Android restart job last ran $(( ($(date +%s) - $(cat "$DIR/.job-last" 2>/dev/null || echo 0)) / 60 )) minutes ago" >> "$LOG"; else echo "$(date) the Android restart job has never run yet" >> "$LOG"; fi
termux-wake-lock 2>/dev/null || true   # keeps the CPU and Wi-Fi awake while the screen is off
# Lets the Hub Keeper app (which restarts the hub when Android kills Termux) run commands in Termux.
mkdir -p "$HOME/.termux" 2>/dev/null
if ! grep -qs '^allow-external-apps *= *true' "$HOME/.termux/termux.properties"; then
  echo 'allow-external-apps = true' >> "$HOME/.termux/termux.properties"; termux-reload-settings 2>/dev/null
fi
# If Android kills Termux (and so this script), have Android itself start it again: a repeating job every 15 minutes.
# Needs the Termux:API app and package; without them this does nothing. The guard at the top makes extra runs harmless.
# Runs in the background (installing can take a minute), and logs what happened.
(
  if ! command -v termux-job-scheduler >/dev/null 2>&1; then
    timeout 300 pkg install -y termux-api >> "$LOG" 2>&1
  fi
  if command -v termux-job-scheduler >/dev/null 2>&1; then
    if timeout 20 termux-job-scheduler --script "$DIR/tools/job-kick.sh" --job-id 7 --period-ms 900000 --persisted true --network any >> "$LOG" 2>&1; then
      echo "$(date) Android restart job registered (every 15 minutes)" >> "$LOG"
    else
      echo "$(date) could not register the Android restart job (is the Termux:API app installed?)" >> "$LOG"
    fi
  else
    echo "$(date) termux-api is not installed, so no Android restart job" >> "$LOG"
  fi
) &
cd "$DIR"
# GitHub redirects plain http addresses; make sure the hub updates from the https one.
URL="$(git config --get remote.origin.url 2>/dev/null)"
case "$URL" in http://github.com/*) git remote set-url origin "https://${URL#http://}" 2>/dev/null ;; esac

# When taking over (after a manual run or a script switch), catch up with GitHub first, unless that version is one that crashed here.
if [ "$TAKEOVER" = "1" ]; then
  BR="$(git rev-parse --abbrev-ref HEAD 2>/dev/null)"; [ -z "$BR" ] || [ "$BR" = "HEAD" ] && BR=main
  if timeout 90 git fetch origin "$BR" >> "$LOG" 2>&1; then
    REMOTE="$(git rev-parse FETCH_HEAD 2>/dev/null)"
    if [ -n "$REMOTE" ] && [ "$REMOTE" != "$(git rev-parse HEAD 2>/dev/null)" ] && [ "$REMOTE" != "$(cat "$DIR/.bad-sha" 2>/dev/null)" ]; then
      echo "$(date) takeover: updating to $REMOTE" >> "$LOG"
      git reset --hard "$REMOTE" >> "$LOG" 2>&1
    fi
  fi
fi
# Only one supervisor runs (checked above), so any hub already running is a stray left by an old one: stop it.
pkill -f 'tools/front.js' 2>/dev/null
pkill -f 'node server.js' 2>/dev/null; sleep 1; pkill -9 -f 'node server.js' 2>/dev/null; pkill -9 -f 'tools/front.js' 2>/dev/null
# How much memory the hub may use: kept small on a 2 GB tablet, more room on a bigger one (6 GB on the OPPO Pad Neo).
TOTAL_KB="$(grep MemTotal /proc/meminfo 2>/dev/null | tr -s ' ' | cut -d' ' -f2)"
HEAP=192
[ -n "$TOTAL_KB" ] && [ "$TOTAL_KB" -gt 3500000 ] 2>/dev/null && HEAP=512
echo "$(date) tablet memory $((${TOTAL_KB:-0} / 1024)) MB, hub memory limit $HEAP MB" >> "$LOG"
CRASHES=0
while true; do
  # Keep the log from growing forever.
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 3000000 ]; then tail -c 400000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
  # Use the tablet's time zone, so schedules run at the right local time.
  TZ_NOW="$(getprop persist.sys.timezone 2>/dev/null)"
  [ -n "$TZ_NOW" ] && export TZ="$TZ_NOW"

  # With the front door (tools/front.js), the hub listens on the inside port and the front door answers on the public one, so
  # a restart never shows "can't be reached". An older version without it (after a roll back) listens on the public port itself.
  if [ -f "$DIR/tools/front.js" ] && grep -q PUBLIC_PORT "$DIR/server.js" 2>/dev/null; then
    MODE=front; PORT="$INNER"
    # The front door itself came with an update: start the new one (the loop below does that).
    if [ -n "$FRONT" ] && [ "$(cksum < "$DIR/tools/front.js" 2>/dev/null)" != "$FRONT_SUM" ]; then stop_front; FRONT=""; fi
  else
    MODE=plain; PORT="$PUBLIC"; stop_front; FRONT=""
  fi
  # Something already listening on the port (even one still starting up) would make this copy fail: stop it first.
  curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/health"; if [ "$?" -ne 7 ]; then
    echo "$(date) something is already using port $PORT, stopping it" >> "$LOG"
    pkill -f 'node server.js' 2>/dev/null; sleep 2; pkill -9 -f 'node server.js' 2>/dev/null; sleep 1
  fi
  START=$(date +%s)
  if [ "$MODE" = "front" ]; then
    HUB_PORT="$INNER" HUB_PUBLIC_PORT="$PUBLIC" node --max-old-space-size=$HEAP server.js >> "$LOG" 2>&1 &
  else
    HUB_PORT="$PUBLIC" node --max-old-space-size=$HEAP server.js >> "$LOG" 2>&1 &
  fi
  NODE=$!
  FAILS=0
  TICKS=0
  # Notice at once when it exits (an update restarts it on purpose); every 15 seconds check it still answers,
  # and restart it if it hangs (3 misses in a row).
  while kill -0 "$NODE" 2>/dev/null; do
    sleep 1
    # Keep the front door up: start it, and start it again if it ever stops.
    if [ "$MODE" = "front" ] && { [ -z "$FRONT" ] || ! kill -0 "$FRONT" 2>/dev/null; }; then
      FRONT_SUM="$(cksum < "$DIR/tools/front.js" 2>/dev/null)"
      HUB_FRONT_PORT="$PUBLIC" HUB_PORT="$INNER" node "$DIR/tools/front.js" >> "$LOG" 2>&1 &
      FRONT=$!
    fi
    TICKS=$((TICKS + 1))
    [ $((TICKS % 5)) -eq 0 ] && date +%s > "$DIR/.alive"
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
  if [ "$RAN" -lt 20 ] && tail -n 5 "$LOG" 2>/dev/null | grep -q 'cannot listen'; then
    # Not a broken version: the port was busy. Never roll back for that; clear it and try again.
    pkill -f 'node server.js' 2>/dev/null; sleep 3
  elif [ "$RAN" -lt 20 ]; then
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
