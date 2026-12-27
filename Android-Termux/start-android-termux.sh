#!/data/data/com.termux/files/usr/bin/bash
set -e
cd "$(dirname "$0")/.."

echo "=== WhatsApp AI Personal Assistant (Android Termux) ==="

if ! command -v node >/dev/null 2>&1; then
  pkg update -y
  pkg install -y nodejs-lts git
fi

if [ ! -d "node_modules/express" ]; then
  echo "[INFO] Package install hocche..."
  npm install
fi

echo "[INFO] Bot chalu hocche! Phone-er browser-e open koro: http://localhost:3456"
node index.js
