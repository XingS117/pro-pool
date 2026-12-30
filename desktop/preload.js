'use strict';

/**
 * Preload for the PRO POOL desktop shell.
 * Exposes the production online-relay URL to the page (js/net.js reads
 * window.__POOL_WS_URL__); a bundled file:// page would otherwise default to
 * ws://127.0.0.1:8787 (the local dev server).
 */

const { contextBridge } = require('electron');

const DEFAULT_WS = 'wss://www.xingshuwen.com/pool-ws/';
let wsUrl = DEFAULT_WS;
for (const arg of process.argv) {
  if (typeof arg === 'string' && arg.startsWith('--pro-pool-ws=')) {
    const value = arg.slice('--pro-pool-ws='.length);
    if (value) wsUrl = value;
  }
}

contextBridge.exposeInMainWorld('__POOL_WS_URL__', wsUrl);
