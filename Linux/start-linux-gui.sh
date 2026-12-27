#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."

echo "=== WhatsApp AI Studio — Linux GUI Desktop App ==="

if ! command -v node >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
    sudo apt-get install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs npm
  elif command -v pacman >/dev/null 2>&1; then
    sudo pacman -S --noconfirm nodejs npm
  else
    echo "[ERROR] Please install Node.js 18+ from https://nodejs.org/"
    exit 1
  fi
fi

if [ ! -d "node_modules/electron" ]; then
  echo "[INFO] Installing Desktop GUI dependencies..."
  npm install
fi

echo "[INFO] Launching WhatsApp AI Studio Desktop Window..."
npm run gui
