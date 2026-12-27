#!/bin/bash
set -e
cd "$(dirname "$0")/.."

echo "=== WhatsApp AI Personal Assistant (macOS) ==="

if ! command -v node >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    brew install node
  else
    echo "[ERROR] Age Node.js install koro: https://nodejs.org/"
    exit 1
  fi
fi

if [ ! -d "node_modules/express" ]; then
  echo "[INFO] Package install hocche..."
  npm install
fi

echo "[INFO] Dashboard open hocche: http://localhost:3456"
(sleep 2 && open "http://localhost:3456") &
node index.js
