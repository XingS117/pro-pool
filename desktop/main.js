'use strict';

/**
 * 一杆入袋 · PRO POOL — desktop shell (Electron)
 * ---------------------------------------------------------------------------
 * Loads the bundled single-file web build (web/pro-pool.html) inside a native
 * window. The page itself is the exact same game as https://xingshuwen.com/games/pool/;
 * online play talks to the production WebSocket relay (see preload.js).
 */

const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');

const APP_TITLE = '一杆入袋 · PRO POOL';
const PROD_WS_URL = 'wss://www.xingshuwen.com/pool-ws/';
const WS_URL = process.env.PRO_POOL_WS_URL || PROD_WS_URL;
const GAME_FILE = path.join(__dirname, 'web', 'pro-pool.html');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  /** @type {BrowserWindow | null} */
  let win = null;

  function createWindow() {
    win = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 960,
      minHeight: 600,
      title: APP_TITLE,
      backgroundColor: '#070a08',
      show: false,
      autoHideMenuBar: true,
      icon: process.platform === 'linux' ? path.join(__dirname, 'build', 'icon.png') : undefined,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        additionalArguments: [`--pro-pool-ws=${WS_URL}`],
      },
    });

    win.once('ready-to-show', () => win.show());

    // F11 toggles fullscreen; F12 opens DevTools only when PRO_POOL_DEVTOOLS=1.
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F11') {
        win.setFullScreen(!win.isFullScreen());
        event.preventDefault();
      } else if (input.key === 'F12' && process.env.PRO_POOL_DEVTOOLS === '1') {
        win.webContents.toggleDevTools();
        event.preventDefault();
      }
    });

    // Keep the local game page in the window; open http(s) links in the system browser.
    const openExternal = (url) => {
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url).catch(() => {});
        return true;
      }
      return false;
    };
    win.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (url === win.webContents.getURL()) return;
      if (openExternal(url)) event.preventDefault();
    });

    win.loadFile(GAME_FILE);
    win.on('closed', () => {
      win = null;
    });
  }

  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
