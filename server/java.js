'use strict';
// Java 运行环境管理：优先复用系统里已有的合适 Java；没有就下载一份只给 Mooncarft 用的 JRE，
// 不改系统设置、不影响已装 Java。每台服务器都可在「设置 → 启动与内存」里单独指定。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { JAVA_DIR } = require('./paths');
const { fetchJSON, download, readJSON, writeJSON, exists } = require('./net');

// 常见扫描位置
function candidateJavaHomes() {
  const homes = new Set();
  if (process.env.JAVA_HOME) homes.add(process.env.JAVA_HOME);
  if (process.env.JDK_HOME) homes.add(process.env.JDK_HOME);
  const bases = [
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Amazon Corretto',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files\\BellSoft',
    'C:\\Program Files\\Semeru',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Eclipse Adoptium'),
    path.join(process.env.USERPROFILE || '', '.jdks'),
  ];
  for (const b of bases) {
    let ents = [];
    try { ents = fs.readdirSync(b); } catch { continue; }
    for (const name of ents) {
      const p = path.join(b, name);
      try { if (fs.statSync(p).isDirectory()) homes.add(p); } catch {}
    }
  }
  // PATH 里的 java
  const pathEnv = process.env.PATH || '';
  for (const p of pathEnv.split(path.delimiter)) {
    if (/jdk|jre|java/i.test(p)) {
      const home = path.dirname(p.replace(/\\bin\\?$/i, ''));
      if (exists(path.join(home, 'bin', 'java.exe'))) homes.add(home);
    }
  }
  return [...homes];
}

function javaMajorOf(home) {
  const exe = path.join(home, 'bin', 'java.exe');
  if (!exists(exe)) return null;
  const r = spawnSync(exe, ['-version'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const txt = (r.stderr || '') + (r.stdout || '');
  return parseJavaVersion(txt);
}
function parseJavaVersion(txt) {
  const s = String(txt || '');
  let m = s.match(/version "1\.(\d+)\./); // 1.8.0_xxx
  if (m) return +m[1];
  m = s.match(/version "(\d+)[."]/); // 17.0.x / 21
  if (m) return +m[1];
  m = s.match(/"(?:openjdk|java)\s+(\d+)/i);
  if (m) return +m[1];
  return null;
}

// 枚举：系统 Java + Mooncarft 自带的 Java
function listJavas() {
  const out = [];
  const seen = new Set();
  const push = (home, source) => {
    const exe = path.join(home, 'bin', 'java.exe');
    if (!exists(exe) || seen.has(exe.toLowerCase())) return;
    seen.add(exe.toLowerCase());
    const major = javaMajorOf(home);
    out.push({ home, exe, major, source });
  };
  // Mooncarft 自带的
  try {
    for (const e of fs.readdirSync(JAVA_DIR, { withFileTypes: true })) {
      if (e.isDirectory()) push(path.join(JAVA_DIR, e.name), 'mooncarft');
    }
  } catch {}
  for (const h of candidateJavaHomes()) push(h, 'system');
  out.sort((a, b) => (b.major || 0) - (a.major || 0) || a.source.localeCompare(b.source));
  return out;
}

// 为指定要求找合适 Java：
// 1. 若 preferHome 指定且可用，直接用
// 2. 系统里有 major>=需要且最接近的
// 3. 已下载的 Mooncarft JRE 里合适的
// 4. 都没有 -> 返回 { needDownload: true, major }
function resolveJava(neededMajor, preferHome) {
  const needs = +neededMajor || 21;
  const javas = listJavas();
  if (preferHome) {
    const j = javas.find((x) => x.home.toLowerCase() === String(preferHome).toLowerCase());
    if (j) return { java: j, reused: true };
  }
  // 可接受范围：精确匹配，或比需要高但不超过 4 个大版本（如 17 的需求可用 21）。
  // 相差太大（如 1.12.2 需要 Java 8 而只有 Java 21）会出错，宁可下载对应 Java。
  const suitable = javas.filter((j) => j.major && j.major >= needs && j.major <= needs + 4);
  if (suitable.length) {
    suitable.sort((a, b) => a.major - b.major || (a.source === 'system' ? -1 : 1));
    const sys = suitable.find((j) => j.source === 'system');
    return { java: sys || suitable[0], reused: true };
  }
  // 没有合适的：需要下载（优先已下载的最近版本）
  const closest = javas.slice().sort((a, b) => Math.abs((a.major || 0) - needs) - Math.abs((b.major || 0) - needs))[0];
  return { needDownload: true, major: needs, existingClosest: closest || null };
}

// 下载并解压一份 Mooncarft 专用 JRE
async function ensureJava(neededMajor, onProgress = () => {}) {
  const major = +neededMajor || 21;
  // 已有？
  const existing = listJavas().find((j) => j.source === 'mooncarft' && j.major === major);
  if (existing) return existing;

  onProgress({ phase: 'resolve', major });
  let assets = [];
  for (const imageType of ['jre', 'jdk']) {
    try {
      assets = await fetchJSON(
        `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=${imageType}&os=windows&vendor=eclipse`,
        { timeout: 30000 }
      );
    } catch { assets = []; }
    if (Array.isArray(assets) && assets.length) break;
  }
  if (!Array.isArray(assets) || !assets.length) throw new Error(`无法获取 Java ${major} 下载`);
  const bin = assets[0].binary;
  const url = bin.package.link;
  const sha256 = bin.package.checksum;
  const size = bin.package.size;

  const zipPath = path.join(JAVA_DIR, `jre-${major}.zip`);
  onProgress({ phase: 'download', major, loaded: 0, total: size });
  await download([{ url }], zipPath, {
    verify: { sha256, size },
    onProgress: (loaded, total, info) => onProgress({ phase: 'download', major, loaded, total, ...info }),
  });

  onProgress({ phase: 'extract', major });
  const dest = path.join(JAVA_DIR, `jre-${major}`);
  fs.mkdirSync(dest, { recursive: true });
  await extractZipFlat(zipPath, dest);
  fs.rmSync(zipPath, { force: true });

  // 记录元数据
  const metaFile = path.join(JAVA_DIR, `jre-${major}`, '.mooncarft-java.json');
  writeJSON(metaFile, { major, source: url, installedAt: Date.now() });

  const found = listJavas().find((j) => j.source === 'mooncarft' && j.major === major);
  if (!found) {
    // 有的发行包内层还有一层 jdk-xx 目录，递归找 java.exe
    const deep = findJavaExeDeep(dest);
    if (!deep) throw new Error('解压后找不到 java.exe');
    return { home: path.dirname(path.dirname(deep)), exe: deep, major, source: 'mooncarft' };
  }
  onProgress({ phase: 'done', major });
  return found;
}

function findJavaExeDeep(dir) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.name.toLowerCase() === 'java.exe') return p;
    }
  }
  return null;
}

// 解压 zip（去掉顶层目录），使用 npm adm-zip
async function extractZipFlat(zipFile, dest) {
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(zipFile);
  const entries = zip.getEntries();
  // 找到共同顶层目录
  let top = null;
  const allUnderOneTop = entries.every((e) => {
    const seg = e.entryName.split('/')[0];
    if (top === null) top = seg;
    return seg === top;
  });
  for (const e of entries) {
    if (e.isDirectory) continue;
    let name = e.entryName;
    if (allUnderOneTop && top) name = name.slice(top.length + 1);
    if (!name) continue;
    const outPath = path.join(dest, name);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, e.getData());
  }
}

module.exports = { listJavas, resolveJava, ensureJava, candidateJavaHomes, javaMajorOf, extractZipFlat, findJavaExeDeep };
