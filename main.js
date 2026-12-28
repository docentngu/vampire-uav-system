const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const http = require("http");
const fs = require("fs");

let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch (_) {
  autoUpdater = null;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

let mainWindow = null;
let localServer = null;

function startLocalServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const safeRel = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
      let filePath = path.join(rootDir, safeRel === "/" || safeRel === "." ? "index.html" : safeRel);

      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
          "Cache-Control": "no-store"
        });
        res.end(data);
      });
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/index.html` });
    });
  });
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:status", payload);
  }
}

function setupAutoUpdater() {
  if (!autoUpdater || !app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    sendUpdateStatus({ state: "checking" });
  });

  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({ state: "available", version: info && info.version ? info.version : "" });
  });

  autoUpdater.on("update-not-available", (info) => {
    sendUpdateStatus({ state: "up-to-date", version: info && info.version ? info.version : "" });
  });

  autoUpdater.on("download-progress", (progress) => {
    sendUpdateStatus({
      state: "downloading",
      percent: progress && typeof progress.percent === "number" ? Math.round(progress.percent) : 0
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateStatus({ state: "downloaded", version: info && info.version ? info.version : "" });
  });

  autoUpdater.on("error", (err) => {
    sendUpdateStatus({ state: "error", message: err && err.message ? err.message : String(err) });
  });

  autoUpdater.checkForUpdates().catch((err) => {
    sendUpdateStatus({ state: "error", message: err && err.message ? err.message : String(err) });
  });
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: "#06090e",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.once("ready-to-show", () => win.show());

  const appDir = __dirname;
  const indexPath = path.join(appDir, "index.html");

  if (app.isPackaged) {
    try {
      const started = await startLocalServer(appDir);
      localServer = started.server;
      await win.loadURL(started.url);
    } catch (_) {
      await win.loadFile(indexPath);
    }
  } else {
    const devUrl = process.env.PLATOON_WEB_URL;
    if (devUrl) {
      await win.loadURL(devUrl);
    } else {
      await win.loadFile(indexPath);
    }
  }

  return win;
}

ipcMain.handle("updater:check", async () => {
  if (!autoUpdater || !app.isPackaged) {
    return { ok: false, reason: "dev-or-unpacked" };
  }
  try {
    const res = await autoUpdater.checkForUpdates();
    return { ok: true, version: res && res.updateInfo ? res.updateInfo.version : null };
  } catch (err) {
    return { ok: false, reason: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle("updater:install", () => {
  if (!autoUpdater) return { ok: false };
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return { ok: true };
});

app.whenReady().then(async () => {
  mainWindow = await createWindow();
  setupAutoUpdater();

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = await createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
