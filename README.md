# Omni AI Personal Assistant Studio (WhatsApp • Messenger • Instagram • X • Imo • Telegram)

A portable, self-hosted **All-Platform AI Auto-Reply & Personal Assistant** with a native Desktop App (`.exe` / Linux GUI), Terminal CLI, and Web Dashboard — powered by **Google Gemini**.

Connects **WhatsApp, Facebook Messenger, Instagram DM, X (Twitter) DM, Imo, Telegram, and SMS** under one unified AI Brain, Memory, and বাংলা Summary CRM!

Works on **Windows, Android (Termux), Linux, macOS, and Docker**!

---

## Supported Platforms & How They Connect

- **WhatsApp:** Built-in Linked Devices QR Scanner (Multi-Account switcher included — zero API token needed).
- **Imo + Personal Messenger, Personal Instagram, Personal X & SMS (100% Ban-Free Universal Phone Bridge):**
  - Open the **All Platforms** tab in the software and copy your auto-detected **Phone Bridge URL** (e.g. `http://192.168.0.x:3456/api/bridge/incoming`).
  - On your Android phone (connected to the same Wi-Fi), install **Notification AutoResponder** or **MacroDroid**, select **Imo, Messenger, Instagram, X**, and paste the Bridge URL as the Web Server webhook.
  - Personal messages get ultra-short human-like replies automatically; group notifications are **100% Read-Only** (summarized in **বাংলা**, never replied to!).
- **Official Direct Cloud APIs (Optional — No Phone Needed):**
  - **Facebook Messenger Page:** Official Meta Graph API (`Page Access Token` + Webhook `/webhooks/meta` + built-in Local Auto-Poller).
  - **Instagram Creator/Business:** Official Instagram Graph API (`Access Token` + Webhook + built-in Local Auto-Poller).
  - **X (Twitter) DM:** Official X API v2 Direct Messages (`OAuth 2.0 User Access Token`).
  - **Telegram Bot:** Official `@BotFather` token with instant built-in polling.

---

## Key Features

- **Desktop-like Web Dashboard (`http://localhost:3456`):** Manage everything from your browser — no code editing required.
- **Smart Language & Tone Auto-Match:** Automatically replies in **বাংলা (Bangla)**, **Banglish**, or **English** matching the other person's exact tone (`apni` / `tumi` / `tui`, formal or casual).
- **Continuous Natural Chat:** Remembers recent messages and chats naturally like you with a configurable smart delay (default **5 seconds**).
- **Daily Updates (1, 2, 3, 4, 5...):** Add what you ate, where you are, and what you're doing today so the bot answers accurately when someone asks.
- **Teach Bot + WhatsApp Chat Import (`.txt`):**
  - Teach custom rules (*When X happens → Say Y*).
  - Upload an **Exported WhatsApp Chat (`.txt`)** for any specific person so the AI learns your exact relationship, nicknames, and texting style with them!
- **Time-Segmented Bangla Summaries:** Automatically creates separate session summaries (e.g. `8:40 PM – 9:27 PM`) in **বাংলা** for every conversation, with one-click delete options.
- **Group Summaries (100% Read-Only):** Reads and summarizes WhatsApp group chats in **বাংলা**, while **NEVER replying** to any group message.
- **Missed Call Rule (>3 Calls):** Never answers WhatsApp calls. Only if someone calls **more than 3 times** (4th+ missed call), sends a polite message asking them to text instead. Also politely declines if someone asks to call in text.
- **AI Self-Upgrade:** Observes your real manual WhatsApp replies and continuously upgrades its speaking style and memory.
- **Multi-Account Switcher & In-App API Key:** Add, login, logout, and switch between multiple WhatsApp accounts and manage your Gemini API key directly inside the software.

---

## Folder Structure

```text
whatsapp-ai-bot/
├── Windows/
│   ├── start-windows.bat          # Windows quick launcher (browser dashboard)
│   └── build-exe.bat              # Builds standalone WhatsApp-AI-Studio-Windows.exe
├── Linux/
│   ├── start-linux-gui.sh         # Linux Desktop GUI App (no browser needed)
│   ├── start-linux-cli.sh         # Linux Terminal CLI Mode (no GUI/browser needed)
│   └── start-linux.sh             # Linux Web Dashboard launcher
├── Android-Termux/
│   └── start-android-termux.sh    # Android Termux launcher
├── Mac/
│   └── start-mac.command          # macOS launcher
├── Docker/
│   └── Dockerfile                 # 24/7 Docker server image
├── desktop/
│   └── main.cjs                   # Electron native desktop window wrapper
├── public/                        # Dashboard UI (HTML/CSS/JS)
├── index.js                       # Main bot + Express API + CLI mode (--cli)
├── package.json
└── .env.example
```

---

## Step-by-Step Setup & Connection Guide

### Prerequisite: Free Gemini API Key
1. Go to [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Click **Create API key** and copy the key (`AIzaSy...`).
3. You will paste this key inside the software's **Accounts & API Key** tab (no `.env` editing needed!).

---

### 1. Windows (Standalone `.exe` Desktop App OR Quick Script)

- **Option A — Standalone `.exe` Desktop App (No Browser Needed!):**
  1. Run `Windows\build-exe.bat` (or `npm install && npm run build:win`).
  2. It creates **`dist\WhatsApp-AI-Studio-Windows.exe`** — a real portable Windows desktop app! Double-click it on any Windows PC (no Chrome/browser or Node.js needed).
- **Option B — Quick Script:**
  1. Install **Node.js LTS** from [https://nodejs.org/](https://nodejs.org/) (or `winget install OpenJS.NodeJS.LTS`).
  2. Clone this repo (`git clone https://github.com/Blancho-nokrek/whatsapp-ai-bot.git`) and double-click **`Windows\start-windows.bat`**.

---

### 2. Android (Termux) — Step-by-Step

1. **Install Termux:**
   - Download **Termux** from [F-Droid](https://f-droid.org/packages/com.termux/) or GitHub Releases *(do NOT use the outdated Google Play Store version)*.
2. **Update packages & install Git + Node.js:**
   Open Termux and run:
   ```bash
   pkg update -y && pkg upgrade -y
   pkg install -y git nodejs-lts
   ```
3. **Clone & Run:**
   ```bash
   git clone https://github.com/Blancho-nokrek/whatsapp-ai-bot.git
   cd whatsapp-ai-bot
   chmod +x Android-Termux/start-android-termux.sh
   bash Android-Termux/start-android-termux.sh
   ```
4. **Open Dashboard on Phone:**
   - Open Chrome on your Android phone and go to **`http://localhost:3456`**.
   - Scan the QR code from another phone's screen (or take a photo of the QR on another device and scan with **WhatsApp → Linked Devices**).

---

### 3. Linux — Both GUI Desktop App & CLI Terminal Mode

1. **Install Git & Node.js 18+ (if not installed):**
   - Ubuntu / Debian:
     ```bash
     sudo apt update && sudo apt install -y git curl
     curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
     sudo apt install -y nodejs
     ```
   - Fedora: `sudo dnf install -y git nodejs npm`
   - Arch: `sudo pacman -S --noconfirm git nodejs npm`
2. **Clone:**
   ```bash
   git clone https://github.com/Blancho-nokrek/whatsapp-ai-bot.git
   cd whatsapp-ai-bot
   ```
3. **Choose GUI or CLI:**
   - **Linux GUI Desktop App (Native Window, no browser):**
     ```bash
     chmod +x Linux/start-linux-gui.sh
     ./Linux/start-linux-gui.sh
     ```
     *(To build standalone Linux installers `.AppImage` & `.deb`: run `npm run build:linux`)*
   - **Linux CLI Mode (Pure Terminal — great for VPS/SSH, zero GUI):**
     ```bash
     chmod +x Linux/start-linux-cli.sh
     ./Linux/start-linux-cli.sh
     ```
     CLI commands: `/status`, `/pause`, `/resume`, `/contacts`, `/groups`, `/daily <text>`, `/apikey <key>`, `/help`, `/quit`.

---

### 4. macOS (Mac) — Step-by-Step

1. **Install Node.js LTS** from [https://nodejs.org/](https://nodejs.org/) (or `brew install node`).
2. **Clone & Run:**
   ```bash
   git clone https://github.com/Blancho-nokrek/whatsapp-ai-bot.git
   cd whatsapp-ai-bot
   chmod +x Mac/start-mac.command
   ./Mac/start-mac.command
   ```
   *(After `chmod +x`, you can also double-click `Mac/start-mac.command` anytime!)*
3. The dashboard opens automatically at **`http://localhost:3456`**.

---

### 5. Docker (24/7 Cloud / Server) — Step-by-Step

```bash
git clone https://github.com/Blancho-nokrek/whatsapp-ai-bot.git
cd whatsapp-ai-bot
docker build -f Docker/Dockerfile -t whatsapp-ai-bot .
docker run -d --name whatsapp-ai-bot --restart unless-stopped \
  -p 3456:3456 \
  -v $(pwd)/auth_accounts:/app/auth_accounts \
  -v $(pwd)/data:/app/data \
  whatsapp-ai-bot
```
Then open **`http://<your-server-ip>:3456`** to add your Gemini API key and scan the WhatsApp QR code.

---

## How to Connect & Use Inside the Software (`http://localhost:3456`)

1. **Add Gemini API Key:**
   - Click **Accounts & API Key** in the left sidebar.
   - Paste your Gemini API key (`AIzaSy...`), click **Save API Key**, and click **Test API Key** to verify.
2. **Connect WhatsApp:**
   - Go to **Dashboard & QR** (or **Accounts & API Key**).
   - On your phone, open **WhatsApp → 3 Dots / Settings → Linked Devices → Link a Device** and scan the QR code.
   - Once connected, the sidebar shows **WhatsApp Connected** and **Auto-Reply: ON**.
3. **Customize Your Bot:**
   - **My Info & Style:** Add your name, personal/business info, speaking style, reply delay (5s default), and missed-call message.
   - **Daily Updates:** Add numbered updates (`1, 2, 3...`) for what you ate, where you are, and what you're doing today.
   - **Teach Bot:** Add custom `When → Reply` rules, or upload an **Exported WhatsApp Chat (`.txt`)** for specific contacts so the bot mirrors your exact relationship and tone with them.
   - **Contacts & Summary / Group Summaries:** View Bangla time-segmented conversation summaries and delete contacts, groups, or individual sessions anytime.
   - **AI Self-Upgrade:** Track how the bot learns from your real manual WhatsApp replies, or click **Upgrade Now**.

---

## Privacy & Safety Notes

- Your API keys, personal info, chat summaries (`data/`), and WhatsApp login sessions (`auth_accounts/`) are stored **100% locally** on your device and are excluded via `.gitignore`.
- Never share your `data/` or `auth_accounts/` folders publicly.
- This project uses `@whiskeysockets/baileys` (unofficial WhatsApp Linked Devices library). Use responsibly for personal auto-replies — never for spam or bulk messaging.
