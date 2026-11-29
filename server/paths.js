'use strict';
// 统一的路径与目录管理。所有数据都放在 Mooncarft/data 下，便于整体迁移/备份。
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');           // Mooncarft/
const DATA = process.env.MOONCARFT_DATA
  ? path.resolve(process.env.MOONCARFT_DATA)
  : path.join(ROOT, 'data');
const SERVERS = path.join(DATA, 'servers');
const JAVA_DIR = path.join(DATA, 'java');              // Mooncarft 自带的 Java
const CACHE = path.join(DATA, 'cache');                // 核心 jar / 安装器缓存
const BACKUPS = path.join(DATA, 'backups');
const CONFIG_FILE = path.join(DATA, 'config.json');
const WEB = path.join(ROOT, 'web');

function ensureDirs() {
  for (const d of [DATA, SERVERS, JAVA_DIR, CACHE, BACKUPS]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

module.exports = { ROOT, DATA, SERVERS, JAVA_DIR, CACHE, BACKUPS, CONFIG_FILE, WEB, ensureDirs };
