const { app, BrowserWindow, shell } = require("electron");
const path = require("node:path");
const http = require("node:http");

const PORT = 3456;
let mainWindow = null;

function waitForServer(url, retries = 40) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const check = () => {
      attempts += 1;
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (attempts >= retries) {
          reject(new Error("Local backend did not start in time."));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

async function startBackend() {
  // Store data/ and auth_accounts/ in writable OS userData folder when packaged
  if (app.isPackaged) {
    process.env.WA_BOT_DATA_DIR = app.getPath("userData");
  }
  process.env.PORT = String(PORT);
  const backendPath = path.join(__dirname, "..", "index.js");
  // Load ESM backend inside Electron's Node runtime
  await import(`file://${backendPath.replace(/\\/g, "/")}`);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: "Omni AI Personal Assistant Studio — WhatsApp, Messenger, Instagram, X & Imo",
    backgroundColor: "#0f1419",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadURL(`http://127.0.0.1:${PORT}`);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    await startBackend();
    await waitForServer(`http://127.0.0.1:${PORT}/api/status`);
    createWindow();
  } catch (err) {
    console.error("[DESKTOP] Failed to launch:", err);
    app.quit();
  }
});

app.on("window-all-closed", () => {
  app.quit();
});
