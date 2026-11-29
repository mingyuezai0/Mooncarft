'use strict';
// 全局配置：存放位置、配色主题、托盘/开机自启、手机远程、API/Webhook 等。
const fs = require('fs');
const path = require('path');
const { CONFIG_FILE } = require('./paths');
const { readJSON, writeJSON } = require('./net');

const DEFAULTS = {
  serversDir: null,          // null = 默认 data/servers
  backupsDir: null,
  theme: 'moonforest',       // 配色主题 key
  appearance: 'light',       // light | dark | system
  minimizeToTray: false,
  closeToTray: true,
  startOnBoot: false,
  remoteAccess: { enabled: false, password: '' },
  api: { enabled: true, token: '' },
  webhook: { enabled: false, url: '', events: ['start', 'stop', 'crash', 'player_join', 'player_leave'] },
  crashBanner: true,
};

function load() {
  const c = readJSON(CONFIG_FILE, {});
  return deepMerge(structuredClone(DEFAULTS), c || {});
}
function deepMerge(a, b) {
  for (const k of Object.keys(b || {})) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = deepMerge(a[k] || {}, b[k]);
    else a[k] = b[k];
  }
  return a;
}
let current = load();
function save() { writeJSON(CONFIG_FILE, current); }
function publicConfig() { return current; }
function update(patch) { current = deepMerge(current, patch || {}); save(); return current; }

module.exports = { publicConfig, update, DEFAULTS };
