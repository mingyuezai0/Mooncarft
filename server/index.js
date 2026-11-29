'use strict';
// Mooncarft 主服务：静态前端 + REST API + SSE 实时日志/事件。
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

// 取本机局域网 IPv4（供「复制服务器 IP」给朋友用）
function getLocalIP() {
  const ifaces = os.networkInterfaces();
  const cands = [];
  for (const name of Object.keys(ifaces)) {
    for (const ni of ifaces[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) cands.push({ name, address: ni.address });
    }
  }
  // 优先常见私网网段，其次 WLAN/以太网
  const priv = cands.filter(c => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(c.address));
  const pool = priv.length ? priv : cands;
  const pref = pool.find(c => /Wi-?Fi|WLAN|以太网|Ethernet|en/i.test(c.name)) || pool[0];
  return pref ? pref.address : '127.0.0.1';
}

const { ensureDirs, WEB, DATA } = require('./paths');
ensureDirs();

const cores = require('./cores');
const javam = require('./java');
const instances = require('./instances');
const tasks = require('./tasks');
const props = require('./props');
const { readJSON, writeJSON } = require('./net');

const config = require('./config');

const app = express();
app.use(express.json({ limit: '4mb' }));

// ---- 基础元数据 ----
app.get('/api/meta', async (req, res) => {
  try {
    res.json({
      app: 'Mooncarft',
      version: '1.0.0',
      cores: await cores.listCores(),
      config: config.publicConfig(),
      localIP: getLocalIP(),
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 全局配置（设置页）
app.get('/api/config', (req, res) => res.json(config.publicConfig()));
app.put('/api/config', (req, res) => {
  try { res.json(config.update(req.body || {})); } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---- 核心 / 版本 / Java ----
app.get('/api/cores', async (req, res) => {
  try { res.json(await cores.listCores()); } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/cores/:id/versions', async (req, res) => {
  try {
    const v = await cores.listVersions(req.params.id, { includeSnapshots: req.query.snapshots === '1' });
    res.json(v);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/java', (req, res) => {
  try { res.json({ javas: javam.listJavas(), javaDir: require('./paths').JAVA_DIR }); } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/java/:major', async (req, res) => {
  const major = parseInt(req.params.major);
  try {
    const id = await tasks.run(`下载 Java ${major}`, { kind: 'java' }, async (ctx) => {
      const j = await javam.ensureJava(major, (p) => {
        if (p.phase === 'download' && p.total) ctx.progress(Math.round(p.loaded / p.total * 100), `Java ${major} ${Math.round(p.loaded / p.total * 100)}%`);
        else ctx.progress(ctx._p || 0, `Java ${major}: ${p.phase}`);
      });
      return { home: j.home, major: j.major };
    });
    res.json({ taskId: id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 预估该版本需要的 Java
app.get('/api/java/for/:core/:ver', async (req, res) => {
  try {
    const major = await cores.javaMajorFor(req.params.ver);
    const r = javam.resolveJava(major, null);
    res.json({ needMajor: major, ...r });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---- 服务器实例 ----
app.get('/api/servers', (req, res) => res.json(instances.listServers()));
app.get('/api/servers/:id', (req, res) => {
  const s = instances.getServer(req.params.id);
  if (!s) return res.status(404).json({ error: '不存在' });
  res.json(s);
});
app.post('/api/servers', async (req, res) => {
  try {
    const taskId = await instances.createServer(req.body || {});
    res.json({ taskId });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/servers/:id', (req, res) => {
  try {
    const id = req.params.id;
    instances.killServer(id);
    const dir = instances.instanceDir(id);
    const keepFiles = req.query.keep === '1';
    if (!keepFiles) fs.rmSync(dir, { recursive: true, force: true });
    else { try { fs.rmSync(instances.metaFile(id), { force: true }); } catch {} }
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.patch('/api/servers/:id', (req, res) => {
  try {
    const s = instances.getServer(req.params.id);
    if (!s) return res.status(404).json({ error: '不存在' });
    const allowed = ['name', 'memory', 'javaHome', 'javaMajor', 'autoRestart', 'startOnBoot', 'extraArgs', 'motd', 'port', 'onlineMode', 'encoding', 'backupKeep'];
    for (const k of allowed) if (req.body[k] !== undefined) s[k] = req.body[k];
    instances.saveServer(s.id, s);
    res.json(s);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// 启动 / 停止 / 重启
app.post('/api/servers/:id/start', async (req, res) => {
  try { await instances.startServer(req.params.id); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/servers/:id/stop', async (req, res) => {
  try { await instances.stopServer(req.params.id, { force: req.query.force === '1' }); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/servers/:id/kill', (req, res) => {
  try { instances.killServer(req.params.id); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/servers/:id/restart', async (req, res) => {
  try {
    await instances.stopServer(req.params.id);
    setTimeout(() => instances.startServer(req.params.id).catch(() => {}), 1500);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// 日志
app.get('/api/servers/:id/logs', (req, res) => {
  res.json(instances.getLogs(req.params.id, parseInt(req.query.since) || 0));
});
app.delete('/api/servers/:id/logs', (req, res) => { instances.clearLogs(req.params.id); res.json({ ok: true }); });

// 命令
app.post('/api/servers/:id/command', async (req, res) => {
  try { res.json(await instances.sendCommand(req.params.id, req.body.command)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// 玩家
app.get('/api/servers/:id/players', async (req, res) => {
  try {
    if (req.query.refresh === '1') await instances.refreshPlayers(req.params.id);
    const rt = instances.getRuntime(req.params.id);
    res.json({ players: rt ? rt.players : [], online: !!(rt && rt.proc), tps: rt ? rt.tps : null });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/servers/:id/players/:name', async (req, res) => {
  try { res.json(await instances.getPlayerDetail(req.params.id, req.params.name)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/servers/:id/players/:name/:action', async (req, res) => {
  try { res.json(await instances.playerAction(req.params.id, req.params.name, req.params.action, req.body && req.body.extra)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
// 名单文件（离线）
app.get('/api/servers/:id/lists', (req, res) => {
  const dir = instances.instanceDir(req.params.id);
  const rd = (f, d) => readJSON(path.join(dir, f), d);
  res.json({
    whitelist: rd('whitelist.json', []),
    banned: rd('banned-players.json', []),
    ops: rd('ops.json', []),
    props: props.readProperties(path.join(dir, 'server.properties')),
  });
});

// 配置（server.properties）
app.get('/api/servers/:id/properties', (req, res) => {
  const dir = instances.instanceDir(req.params.id);
  res.json(props.readProperties(path.join(dir, 'server.properties')));
});
app.put('/api/servers/:id/properties', (req, res) => {
  try {
    const dir = instances.instanceDir(req.params.id);
    const file = path.join(dir, 'server.properties');
    const cur = props.readProperties(file);
    props.writeProperties(file, { ...cur.values, ...(req.body.values || {}) }, cur.order);
    // 同步 meta 中用于展示的字段（MOTD / 端口 / 正版）
    const s = instances.getServer(req.params.id);
    if (s) {
      const v = req.body.values || {};
      if (v['motd'] !== undefined) s.motd = v['motd'];
      if (v['server-port'] !== undefined) s.port = parseInt(v['server-port']) || s.port;
      if (v['online-mode'] !== undefined) s.onlineMode = String(v['online-mode']).toLowerCase() === 'true';
      instances.saveServer(s.id, s);
    }
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// 备份
app.get('/api/servers/:id/backups', (req, res) => {
  res.json(listBackups(req.params.id));
});
app.post('/api/servers/:id/backups', async (req, res) => {
  try {
    const taskId = await tasks.run(`备份 ${req.params.id}`, { kind: 'backup' }, async (ctx) => {
      const name = await makeBackup(req.params.id, ctx);
      return { name };
    });
    res.json({ taskId });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/servers/:id/backups/:name/restore', async (req, res) => {
  try {
    const taskId = await tasks.run(`还原备份`, { kind: 'restore' }, async (ctx) => {
      await restoreBackup(req.params.id, req.params.name, ctx);
      return { ok: true };
    });
    res.json({ taskId });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/servers/:id/backups/:name', (req, res) => {
  const p = path.join(require('./paths').BACKUPS, req.params.id, req.params.name);
  fs.rmSync(p, { recursive: true, force: true });
  res.json({ ok: true });
});

// 任务
app.get('/api/tasks', (req, res) => res.json(tasks.list()));
app.get('/api/tasks/:id', (req, res) => {
  const t = tasks.get(req.params.id);
  if (!t) return res.status(404).json({ error: '不存在' });
  res.json(t);
});
app.delete('/api/tasks/:id', (req, res) => { tasks.remove(req.params.id); res.json({ ok: true }); });

// ---- 实时事件（SSE）----
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders && res.flushHeaders();
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  send('hello', { t: Date.now() });

  const onLog = (payload) => send('log', payload);
  const onEvent = (payload) => send('server_event', payload);
  const onTask = (t) => send('task', t);
  instances.bus.on('log', onLog);
  instances.bus.on('event', onEvent);
  const offTask = tasks.onChange(onTask);
  const ping = setInterval(() => send('ping', { t: Date.now() }), 20000);
  req.on('close', () => {
    clearInterval(ping);
    instances.bus.off('log', onLog);
    instances.bus.off('event', onEvent);
    offTask();
  });
});

// ---- 备份实现 ----
const AdmZip = require('adm-zip');
const { BACKUPS } = require('./paths');
function listBackups(id) {
  const dir = path.join(BACKUPS, id);
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.zip')).map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
  } catch { return []; }
}
async function makeBackup(id, ctx) {
  const dir = instances.instanceDir(id);
  const meta = instances.getServer(id);
  const rt = instances.getRuntime(id);
  const running = !!(rt && rt.proc && rt.rcon);
  // 服务器开着时：先关自动保存并 flush，尽量拿到一致的世界
  if (running) {
    try { await rt.rcon.command('save-off'); await rt.rcon.command('save-all flush'); ctx.log('已暂停写入并保存世界'); } catch {}
  }
  ctx.log('收集世界文件…');
  const worldDir = path.join(dir, 'world');
  const outDir = path.join(BACKUPS, id);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `${((meta && meta.name) || id).replace(/[\\/:*?"<>|]/g, '_')}-${stamp}.zip`;
  const zip = new AdmZip();
  ctx.progress(20, '打包世界');
  let count = 0;
  const addTree = (root, prefix) => {
    const walk = (d) => {
      let ents = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        const p = path.join(d, e.name);
        // 跳过锁文件（Windows 上被独占，读会 EBUSY）
        if (e.name === 'session.lock' || e.name.endsWith('.lock')) continue;
        let isDir = e.isDirectory();
        if (e.isSymbolicLink()) { try { isDir = fs.statSync(p).isDirectory(); } catch { continue; } }
        if (isDir) walk(p);
        else {
          try { const data = fs.readFileSync(p); zip.addFile(path.posix.join(prefix, path.relative(root, p).replace(/\\/g, '/')), data); count++; }
          catch (err) { if (err.code !== 'EBUSY' && err.code !== 'EPERM') throw err; }
        }
      }
    };
    if (exists(root)) walk(root);
  };
  addTree(worldDir, 'world');
  // 其它世界（nether/end 在多世界结构时可能独立）
  for (const f of fs.readdirSync(dir)) {
    if (/^world_(nether|the_end)$/.test(f)) addTree(path.join(dir, f), f);
  }
  for (const f of ['server.properties', 'whitelist.json', 'ops.json', 'banned-players.json', 'banned-ips.json', 'eula.txt']) {
    const p = path.join(dir, f);
    if (exists(p)) { try { zip.addFile(f, fs.readFileSync(p)); } catch {} }
  }
  ctx.progress(75, `写入压缩包（${count} 个文件）`);
  zip.writeZip(path.join(outDir, name));
  if (running) { try { await rt.rcon.command('save-on'); } catch {} }
  const keep = (meta && meta.backupKeep) || 10;
  const list = listBackups(id);
  for (let i = keep; i < list.length; i++) fs.rmSync(path.join(outDir, list[i].name), { force: true });
  ctx.log('备份完成：' + name + `（${count} 个文件）`);
  return name;
}
async function restoreBackup(id, name, ctx) {
  const dir = instances.instanceDir(id);
  const zipPath = path.join(BACKUPS, id, name);
  if (!exists(zipPath)) throw new Error('备份不存在');
  const rt = instances.getRuntime(id);
  const wasRunning = !!(rt && rt.proc);
  if (wasRunning) { ctx.log('先停止服务器…'); await instances.stopServer(id); }
  ctx.log('先给当前世界留一个恢复点…');
  try { await makeBackup(id, { progress: () => {}, log: (l) => ctx.log(l) }); } catch {}
  ctx.log('解压备份…');
  const zip = new AdmZip(zipPath);
  zip.extractAllTo(dir, true);
  ctx.log('还原完成');
  if (wasRunning) { ctx.log('重新启动…'); await instances.startServer(id); }
  return true;
}
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }

// ---- 静态资源 ----
app.use(express.static(WEB, { extensions: ['html'] }));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not found' });
  res.sendFile(path.join(WEB, 'index.html'));
});

const PORT = parseInt(process.env.MOONCARFT_PORT) || 45810;
http.createServer(app).listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Mooncarft 已启动: http://127.0.0.1:${PORT}\n`);
});

// 退出时把服务器一起停掉，避免留下后台 Java 进程
let _shuttingDown = false;
async function shutdown(signal) {
  if (_shuttingDown) return;
  _shuttingDown = true;
  console.log(`\n[shutdown] 收到 ${signal}，正在停止所有服务器…`);
  try {
    const ids = Object.keys(instances.runtimes);
    await Promise.all(ids.map(async (id) => {
      const rt = instances.runtimes.get(id);
      if (rt && rt.proc) { try { await instances.stopServer(id, { force: true }); } catch {} }
    }));
  } catch {}
  // 兜底强杀所有记录的进程
  for (const id of Object.keys(instances.runtimes)) instances.killServer(id);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGHUP', () => shutdown('SIGHUP'));
// Windows 下窗口关闭
process.on('message', (m) => { if (m === 'shutdown') shutdown('message'); });

process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e && e.message));
