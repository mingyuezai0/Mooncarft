'use strict';
// 网络请求封装：自动使用系统代理（Windows 注册表 PAC/ProxyServer），
// 因为部分核心的下载站（如 maven.neoforged.net）直连会超时，必须走本机代理。
const fs = require('fs');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
// 统一使用 npm undici 的 fetch + dispatcher（Node 内置 fetch 与外部 undici 的 dispatcher 不兼容）
const undici = require('undici');
const fetch = undici.fetch;

const UA = 'Mooncarft/1.0 (Minecraft server launcher; +https://github.com/)';
let _dispatcher; // 懒加载

function readSystemProxy() {
  if (process.env.MOONCARFT_NO_PROXY) return null;
  const fromEnv = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (fromEnv) return fromEnv;
  try {
    const { execSync } = require('child_process');
    const out = execSync(
      'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyServer',
      { encoding: 'utf8', timeout: 3000, windowsHide: true }
    );
    const m = out.match(/ProxyServer\s+REG_SZ\s+(\S+)/);
    if (m) {
      let s = m[1].trim();
      // 形如 http=127.0.0.1:7897;https=127.0.0.1:7897  或  127.0.0.1:7897
      if (s.includes('=')) {
        const parts = Object.fromEntries(s.split(';').map((p) => p.split('=')));
        s = parts.https || parts.http || Object.values(parts)[0];
      }
      return 'http://' + s.replace(/^https?:\/\//, '');
    }
  } catch {}
  return null;
}

function getDispatcher() {
  if (_dispatcher !== undefined) return _dispatcher;
  _dispatcher = null;
  const proxy = readSystemProxy();
  if (proxy) {
    try {
      const { ProxyAgent } = undici;
      _dispatcher = new ProxyAgent({ uri: proxy });
      console.log('[net] 使用代理:', proxy);
    } catch (e) {
      console.warn('[net] 代理初始化失败:', e.message);
    }
  }
  return _dispatcher;
}

async function rawFetch(url, opts = {}) {
  const dispatcher = getDispatcher();
  const init = {
    headers: { 'User-Agent': UA, ...(opts.headers || {}) },
    signal: AbortSignal.timeout(opts.timeout || 30000),
    redirect: 'follow',
    method: opts.method || 'GET',
  };
  if (dispatcher) init.dispatcher = dispatcher;
  return fetch(url, init);
}

async function fetchText(url, opts = {}) {
  const res = await rawFetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.text();
}
async function fetchJSON(url, opts = {}) {
  return JSON.parse(await fetchText(url, opts));
}

// 带换源 / 重试 / 校验 的下载。sources: [{url}] 或 [url]
// verify: {sha1?, sha256?, md5?, size?}。onProgress(loaded,total,info)。
async function download(sources, destFile, opts = {}) {
  const fsSync = fs;
  fsSync.mkdirSync(require('path').dirname(destFile), { recursive: true });
  const list = (Array.isArray(sources) ? sources : [sources]).map((s) =>
    typeof s === 'string' ? { url: s } : s
  );
  const rounds = opts.rounds || 3;
  const verify = opts.verify || {};
  const onProgress = opts.onProgress || (() => {});
  let lastErr;

  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < list.length; i++) {
      const src = list[i];
      const tmp = destFile + '.part';
      try {
        onProgress(0, 0, { phase: 'connect', source: src.url, sourceIndex: i, round: round + 1 });
        const res = await rawFetch(src.url, { timeout: opts.timeout || 900000 });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const total = Number(res.headers.get('content-length')) || 0;
        let loaded = 0;
        const h1 = crypto.createHash('sha1');
        const h256 = crypto.createHash('sha256');
        const h5 = crypto.createHash('md5');
        const meter = new Transform({
          transform(chunk, enc, cb) {
            loaded += chunk.length;
            h1.update(chunk); h256.update(chunk); h5.update(chunk);
            if (loaded % (256 * 1024) < chunk.length) {
              onProgress(loaded, total, { phase: 'download', source: src.url, sourceIndex: i, round: round + 1 });
            }
            cb(null, chunk);
          },
        });
        await pipeline(Readable.fromWeb(res.body), meter, fsSync.createWriteStream(tmp));

        if (verify.size && loaded !== verify.size) throw new Error(`大小不符 ${loaded}/${verify.size}`);
        if (verify.sha1 && h1.digest('hex') !== verify.sha1.toLowerCase()) throw new Error('sha1 校验失败');
        if (verify.sha256 && h256.digest('hex') !== verify.sha256.toLowerCase()) throw new Error('sha256 校验失败');
        if (verify.md5 && h5.digest('hex') !== verify.md5.toLowerCase()) throw new Error('md5 校验失败');

        fsSync.renameSync(tmp, destFile);
        onProgress(loaded, loaded || total, { phase: 'done', source: src.url });
        return { file: destFile, bytes: loaded, source: src.url };
      } catch (e) {
        lastErr = e;
        try { fsSync.rmSync(tmp, { force: true }); } catch {}
        onProgress(0, 0, { phase: 'retry', source: src.url, sourceIndex: i, round: round + 1, error: e.message });
        if (!(round === rounds - 1 && i === list.length - 1)) await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }
  throw new Error(`下载失败（已重试 ${rounds} 轮）：${lastErr && lastErr.message}`);
}

function hashFile(file, algo = 'sha256') {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash(algo);
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, obj) {
  fs.mkdirSync(require('path').dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

module.exports = { UA, rawFetch, fetchText, fetchJSON, download, hashFile, exists, sleep, readJSON, writeJSON, readSystemProxy, getDispatcher };
