const { app, BrowserWindow, Menu, shell, ipcMain } = require("electron");
const path = require("path");

let mainWindow = null;
let autoUpdater = null;

try {
  ({ autoUpdater } = require("electron-updater"));
} catch (_err) {
  autoUpdater = null;
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:status", payload);
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;

  if (!autoUpdater) {
    sendUpdateStatus({
      state: "error",
      message: "Модуль electron-updater не знайдено. Перезберіть інсталятор."
    });
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    sendUpdateStatus({ state: "checking", message: "Перевірка оновлень..." });
  });

  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({
      state: "available",
      version: info.version,
      message: `Доступне оновлення v${info.version}`
    });
  });

  autoUpdater.on("update-not-available", () => {
    sendUpdateStatus({ state: "latest", message: "Встановлено актуальну версію" });
  });

  autoUpdater.on("download-progress", (progress) => {
    sendUpdateStatus({
      state: "downloading",
      percent: Math.round(progress.percent || 0),
      message: `Завантаження: ${Math.round(progress.percent || 0)}%`
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateStatus({
      state: "downloaded",
      version: info.version,
      message: `Оновлення v${info.version} завантажено`
    });
  });

  autoUpdater.on("error", (err) => {
    sendUpdateStatus({
      state: "error",
      message: `Помилка оновлення: ${err?.message || "невідома"}`
    });
  });

  ipcMain.handle("updater:check", async () => {
    try {
      return await autoUpdater.checkForUpdates();
    } catch (err) {
      sendUpdateStatus({ state: "error", message: err?.message || "Помилка перевірки" });
      return null;
    }
  });

  ipcMain.handle("updater:download", async () => {
    try {
      return await autoUpdater.downloadUpdate();
    } catch (err) {
      sendUpdateStatus({ state: "error", message: err?.message || "Помилка завантаження" });
      return null;
    }
  });

  ipcMain.handle("updater:install", () => {
    autoUpdater.quitAndInstall(false, true);
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 2500);
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#060a13",
    autoHideMenuBar: false,
    title: "Засоби Взводу БпЛА — Система обліку",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js")
    }
  });

  mainWindow = win;
  win.loadFile(path.join(__dirname, "index.html"));

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  const menuTemplate = [
    {
      label: "Програма",
      submenu: [
        { label: "Перезавантажити", role: "reload" },
        {
          label: "Перевірити оновлення",
          click: () => {
            if (!app.isPackaged) {
              sendUpdateStatus({
                state: "error",
                message: "Автооновлення працює лише у зібраному .exe"
              });
              return;
            }
            if (!autoUpdater) {
              sendUpdateStatus({
                state: "error",
                message: "Модуль electron-updater недоступний"
              });
              return;
            }
            autoUpdater.checkForUpdates().catch(() => {});
          }
        },
        { label: "Інструменти розробника", role: "toggleDevTools" },
        { type: "separator" },
        { label: "Вийти", role: "quit" }
      ]
    },
    {
      label: "Вигляд",
      submenu: [
        { label: "На весь екран", role: "togglefullscreen" },
        { label: "Збільшити", role: "zoomIn" },
        { label: "Зменшити", role: "zoomOut" },
        { label: "Скинути масштаб", role: "resetZoom" }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
}

app.whenReady().then(() => {
  createMainWindow();
  setupAutoUpdater();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
