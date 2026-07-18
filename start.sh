#!/usr/bin/env bash
# Starts everything Receipts needs: the Supermemory Local server + the app's
# dev server. Run this with:  ./start.sh
set -e
cd "$(dirname "$0")"

echo "Checking Supermemory Local..."
if curl -sf http://localhost:6767/v3/health >/dev/null 2>&1; then
  echo "  already running on port 6767"
else
  echo "  starting..."
  set -a; source .env; set +a
  nohup ~/.supermemory/bin/supermemory-server > /tmp/supermemory-server.log 2>&1 &
  # Boot time varies (2-9s depending on whether it needs to reload the local
  # embeddings model) — poll its actual health endpoint instead of guessing
  # a fixed sleep, which was giving false "FAILED to start" negatives.
  started=false
  for i in $(seq 1 30); do
    if curl -sf http://localhost:6767/v3/health >/dev/null 2>&1; then
      started=true
      break
    fi
    sleep 1
  done
  if [ "$started" = true ]; then
    echo "  started"
  else
    echo "  FAILED to start — check /tmp/supermemory-server.log"
    exit 1
  fi
fi

echo ""
echo "Starting the app (https, so mic access works on other devices too)..."
echo "  (leave this running — press Ctrl+C here to stop everything when you're done)"
echo ""
echo "  On the 'Network' address below, anyone joining will see a browser"
echo "  security warning (self-signed certificate) — that's expected. They"
echo "  need to tap 'Advanced' / 'Show Details' then 'proceed anyway' once."
echo ""

npm run dev -- --host
