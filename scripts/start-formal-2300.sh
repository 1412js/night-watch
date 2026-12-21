#!/bin/bash
# Night Watch formal run launcher — waits until 23:00 CST (15:00 UTC) on
# 2026-12-21, then starts the 6-hour run (12 cycles x 30 min).
# Runs inside tmux session "nw-formal" (started 2026-12-21 daytime, CST).
source ~/workspace/tools/env-big-disk.sh
export PATH="$HOME/workspace/tools/npm-global/bin:$HOME/.local/bin:$PATH"
cd ~/workspace/night-shift/night-watch || exit 1
TARGET=$(date -d "2026-12-21 15:00:00 UTC" +%s)
NOW=$(date +%s)
if [ "$NOW" -lt "$TARGET" ]; then
  echo "[formal-launcher] waiting $((TARGET-NOW))s until 2026-12-21 23:00 CST"
  sleep $((TARGET-NOW))
fi
echo "[formal-launcher] starting formal run at $(date -Is)"
RUN_ID=2026-12-21-night CYCLES=12 CYCLE_SECONDS=1800 MODEL_CALL_CAP=10 \
  node scripts/night-runner.mjs >> runs/2026-12-21-night/launcher.out 2>&1
echo "[formal-launcher] formal run exited at $(date -Is) with $?"
