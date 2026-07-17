#!/usr/bin/env bash
# Starts everything Receipts needs: the Supermemory Local server + the app's
# dev server. Run this with:  ./start.sh
set -e
cd "$(dirname "$0")"

echo "Checking Supermemory Local..."
if lsof -i :6767 >/dev/null 2>&1; then
  echo "  already running on port 6767"
else
  echo "  starting..."
  set -a; source .env; set +a
  nohup ~/.supermemory/bin/supermemory-server > /tmp/supermemory-server.log 2>&1 &
  sleep 3
  if lsof -i :6767 >/dev/null 2>&1; then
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
