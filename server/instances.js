'use strict';
// 服务器实例管理：创建/安装核心、启动/停止、日志流、命令、玩家数据、备份、配置、定时任务、事件推送。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const crypto = require('crypto');

const { SERVERS, DATA, BACKUPS } = require('./paths');
const { readJSON, writeJSON, download, exists, sleep } = require('./net');
const cores = require('./cores');
const javam = require('./java');
const props = require('./props');
const tasks = require('./tasks');
const { Rcon, rconOnce } = require('./rcon');

// 支持 GBK/UTF-8 切换（老整合包常见乱码）
const iconv = (() => { try { return require('iconv-lite'); } catch { return null; } })();
function decodeChunk(buf, enc) {
  if (iconv && enc && enc !== 'utf-8' && enc !== 'utf8') {
    try { return iconv.decode(buf, enc); } catch { return buf.toString('utf8'); }
  }
  return buf.toString('utf8');
}

const bus = new EventEmitter(); // 'event' -> {serverId, type, data}

// 内存中的运行时状态
const runtimes = new Map(); // id -> { proc, logs:[], status, startedAt, rcon, ... }

function instanceDir(id) { return path.join(SERVERS, id); }
function metaFile(id) { return path.join(instanceDir(id), 'mooncarft.json'); }

function listServers() {
  let ids = [];
  try { ids = fs.readdirSync(SERVERS).filter((d) => fs.existsSync(metaFile(d))); } catch {}
  return ids.map((id) => getServer(id)).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
}

function getServer(id) {
  const m = readJSON(metaFile(id), null);
  if (!m) return null;
  const rt = runtimes.get(id);
  return {
    ...m,
    status: rt ? rt.status : 'stopped',
    running: !!(rt && rt.proc),
    onlinePlayers: rt && rt.players ? rt.players.length : 0,
    startedAt: rt ? rt.startedAt : null,
  };
}

function saveServer(id, meta) { writeJSON(metaFile(id), meta); }

function newId(name) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'server';
  return slug + '-' + crypto.randomBytes(3).toString('hex');
}

// 找一个空闲端口（从 25565 起）
function getFreePort(start = 25565) {
  const used = new Set();
  try {
    const { execSync } = require('child_process');
    // 用 netstat 列出监听端口
    const out = execSync('netstat -ano -p tcp', { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/:(\d+)\s+\S+\s+LISTENING/i);
      if (m) used.add(+m[1]);
    }
  } catch {}
  // 也把已存在的实例端口占用算进去
  for (const id of (fs.readdirSync(SERVERS).filter((d) => fs.existsSync(metaFile(d))) || [])) {
    const m = readJSON(metaFile(id), null);
    if (m && m.port) used.add(+m.port);
    if (m && m.rconPort) used.add(+m.rconPort);
  }
  let p = start;
  while (used.has(p)) p++;
  return p;
}

// 读取该实例实际使用的 Java（用户指定优先，否则自动解析）
function javaForInstance(meta) {
  const need = meta.javaMajor || 21;
  const r = javam.resolveJava(need, meta.javaHome);
  if (r.needDownload) return { needDownload: true, major: need, existingClosest: r.existingClosest };
  return r;
}

// ---------------- 创建服务器 ----------------
// opts: { name, core, mcVersion, memory, javaMajor, motd, port, onlineMode, ... }
async function createServer(opts) {
  const title = `新建服务器 · ${opts.name || opts.core}`;
  return tasks.run(title, { kind: 'create', core: opts.core, mcVersion: opts.mcVersion }, async (ctx) => {
    const id = newId(opts.name || opts.core);
    const dir = instanceDir(id);
    fs.mkdirSync(dir, { recursive: true });
    ctx.log(`准备创建服务器：${opts.name}（${opts.core} ${opts.mcVersion}）`);

    const meta = {
      id, name: opts.name || `${opts.core} ${opts.mcVersion}`,
      core: opts.core, mcVersion: opts.mcVersion,
      memory: opts.memory || 4096, port: opts.port || getFreePort(),
      rconPort: opts.rconPort || getFreePort(25575),
      javaMajor: opts.javaMajor || cores.guessJavaMajor(opts.mcVersion),
      javaHome: opts.javaHome || null,
      motd: opts.motd || (opts.name || 'A Mooncarft Server'),
      onlineMode: opts.onlineMode !== false,
      encoding: opts.encoding || 'utf-8',
      createdAt: Date.now(), installed: false,
      autoRestart: false, startOnBoot: false,
      launchJar: null, extraArgs: [], type: opts.core === 'velocity' || opts.core === 'waterfall' ? 'proxy' : 'server',
      backups: [], schedules: [],
    };
    saveServer(id, meta);

    // 1) 安装核心
    await installCore(id, meta, ctx);

    // 2) 准备 Java（如需要）
    ctx.progress(80, '准备 Java 运行环境');
    const needM = meta.javaMajor;
    const jr = javam.resolveJava(needM, meta.javaHome);
    if (jr.needDownload) {
      ctx.log(`系统没有合适的 Java ${needM}，下载一份 Mooncarft 专用 JRE…`);
      await javam.ensureJava(needM, (p) => {
        if (p.phase === 'download' && p.total) ctx.progress(80 + Math.round((p.loaded / p.total) * 15), `下载 Java ${needM} ${Math.round(p.loaded / p.total * 100)}%`);
        else ctx.progress(80, `Java ${needM}: ${p.phase}`);
      });
    } else {
      ctx.log(`使用 Java ${jr.java.major}（${jr.java.home}）`);
    }

    // 3) 写配置
    ctx.progress(96, '写入配置');
    prepareConfigFiles(id, meta, opts);
    meta.installed = true;
    saveServer(id, meta);
    ctx.log('完成，服务器已就绪');
    ctx.progress(100, '完成');
    return { id };
  });
}

// 安装核心：把 jar 或安装器准备好，返回并写入 meta.launchJar 等
async function installCore(id, meta, ctx) {
  const dir = instanceDir(id);
  const plan = await cores.resolveServer(meta.core, meta.mcVersion);
  ctx.log(`核心解析：${meta.core} ${meta.mcVersion} -> ${plan.kind}`);

  if (plan.kind === 'jar') {
    const dest = path.join(dir, plan.jarName);
    if (!(exists(dest) && fs.statSync(dest).size > 1024)) {
      ctx.progress(5, `下载 ${plan.jarName}`);
      await download(plan.sources, dest, {
        verify: plan.verify,
        onProgress: (loaded, total, info) => {
          if (total) ctx.progress(5 + Math.round((loaded / total) * 70), `下载核心 ${Math.round((loaded / total) * 100)}%`);
          else if (info.phase === 'retry') ctx.log(`重试：${info.error}（第 ${info.round} 轮，换源）`);
        },
      });
    }
    meta.launchJar = plan.jarName;
    meta.launchArgs = plan.launch && plan.launch.nogui ? ['-jar', plan.jarName, 'nogui'] : ['-jar', plan.jarName];
    if (plan.fabricLoader) meta.fabricLoader = plan.fabricLoader;
    if (plan.kind === 'jar' && plan.jarName === 'fabric-server-launch.jar') meta.fabricLoader = plan.fabricLoader;
    saveServer(id, meta);
    ctx.progress(78, '核心下载完成');
  } else if (plan.kind === 'fabric') {
    // 直连 fabric-server-launch.jar（包含下载原版逻辑），无需安装器
    const installerPath = path.join(dir, plan.jarName);
    ctx.progress(10, '下载 Fabric 服务端启动器');
    await download(plan.sources, installerPath, {
      round: 3,
      onProgress: (l, t) => t && ctx.progress(10 + Math.round((l / t) * 60), '下载 Fabric 启动器'),
    });
    // 校验是有效 jar
    try { if (fs.statSync(installerPath).size < 1024) throw new Error('文件过小'); } catch (e) { throw new Error('Fabric 启动器下载异常'); }
    meta.launchJar = plan.jarName;
    meta.launchArgs = ['-jar', plan.jarName, 'nogui'];
    meta.fabricLoader = plan.fabricLoader;
    saveServer(id, meta);
    ctx.progress(78, 'Fabric 下载完成');
  } else if (plan.kind === 'forge' || plan.kind === 'neoforge') {
    const installerName = (plan.kind === 'forge' ? `forge-${plan.full}-installer.jar` : `neoforge-${plan.loader}-installer.jar`);
    const installerPath = path.join(dir, installerName);
    ctx.progress(8, `下载 ${plan.kind} 安装器`);
    await download([{ url: plan.installer.url }], installerPath, {
      rounds: 3,
      onProgress: (l, t) => t && ctx.progress(8 + Math.round((l / t) * 20), `下载 ${plan.kind} 安装器`),
    });
    const needM = cores.guessJavaMajor(meta.mcVersion);
    const jr = javam.resolveJava(needM, meta.javaHome);
    let javaExe = jr.needDownload ? (await javam.ensureJava(needM, () => {})).exe : jr.java.exe;
    // 1.12.2 及更老的 Forge 需要目录参数；其余 --installServer 无参（当前目录）
    const installArgs = ['-jar', installerName];
    if (plan.kind === 'forge' && plan.legacy) installArgs.push('--installServer', dir);
    else installArgs.push('--installServer');
    ctx.progress(35, `运行 ${plan.kind} 安装器`);
    let ok = false, lastErr;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        ctx.log(`${plan.kind} 安装器 第 ${attempt} 次尝试…`);
        await runProcess(javaExe, installArgs, dir, (line) => ctx.log(`[${plan.kind}] ` + line));
        ok = true;
      } catch (e) { lastErr = e; ctx.log(`安装器失败：${e.message}，重试…`); await sleep(1500); }
    }
    if (!ok) throw new Error(`${plan.kind} 安装器多次失败：${lastErr && lastErr.message}`);
    // 定位启动文件
    const launcher = findForgeLauncher(dir, plan.kind);
    if (!launcher) throw new Error(`${plan.kind} 安装完成但找不到启动文件（libraries/…/win_args.txt 或 server jar）`);
    meta.launchJar = launcher.jar || null;
    meta.launchArgs = launcher.args;
    meta.modLoaderVersion = plan.loader;
    saveServer(id, meta);
    ctx.progress(78, `${plan.kind} 安装完成`);
  } else {
    throw new Error('未知安装类型: ' + plan.kind);
  }
}

// 找到 Forge/NeoForge 安装后的启动方式
function findForgeLauncher(dir, kind) {
  // 现代 Forge/NeoForge: libraries/net/{minecraftforge,neoforged}/forge|neoforge/<ver>/win_args.txt 或 unix_args.txt
  const libs = path.join(dir, 'libraries');
  if (exists(libs)) {
    const stack = [libs];
    while (stack.length) {
      const d = stack.pop();
      let ents = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.name === 'win_args.txt' || e.name === 'unix_args.txt') {
          const rel = path.relative(dir, p).replace(/\\/g, '/');
          return { jar: null, args: ['@' + rel, 'nogui'] };
        }
      }
    }
  }
  // 旧版 Forge: forge-<ver>.jar 或 minecraft_server.<ver>.jar + forge
  for (const f of fs.readdirSync(dir)) {
    if (/^forge-.*\.jar$/.test(f) && !/installer/.test(f)) return { jar: f, args: ['-jar', f, 'nogui'] };
    if (/^neoforge-.*\.jar$/.test(f) && !/installer/.test(f)) return { jar: f, args: ['-jar', f, 'nogui'] };
  }
  if (exists(path.join(dir, 'run.bat'))) return { jar: null, args: ['nogui'], viaBat: true };
  return null;
}

function prepareConfigFiles(id, meta, opts) {
  const dir = instanceDir(id);

  // 群组代理用各自的配置文件
  if (meta.type === 'proxy') {
    if (meta.core === 'velocity') return writeVelocityToml(dir, meta);
    if (meta.core === 'waterfall') return writeWaterfallYml(dir, meta);
  }

  props.ensureEula(dir);
  const propsFile = path.join(dir, 'server.properties');
  const cur = props.readProperties(propsFile);
  const base = props.defaultProperties({ motd: meta.motd });
  const merged = { ...base, ...cur.values };
  merged['server-port'] = meta.port;
  merged['online-mode'] = meta.onlineMode ? 'true' : 'false';
  merged['motd'] = meta.motd;
  if (opts && opts.levelSeed) merged['level-seed'] = opts.levelSeed;
  if (opts && opts.gamemode) merged['gamemode'] = opts.gamemode;
  if (opts && opts.difficulty) merged['difficulty'] = opts.difficulty;
  // 确保 RCON 开启（Mooncarft 依赖它读取玩家数据/发命令）
  merged['enable-rcon'] = 'true';
  if (!merged['rcon.password']) merged['rcon.password'] = 'mooncarft';
  if (meta.rconPort) merged['rcon.port'] = meta.rconPort;
  else if (!merged['rcon.port'] || isPortInUse(merged['rcon.port'])) {
    const fp = getFreePort(25575);
    meta.rconPort = fp;
    merged['rcon.port'] = fp;
  }
  props.writeProperties(propsFile, merged, cur.order);
}

// 写 Velocity 的 velocity.toml
function writeVelocityToml(dir, meta) {
  const port = meta.port || 25565;
  const toml = `# Velocity 配置（由 Mooncarft 生成）
config-version = "2.6"
bind = "0.0.0.0:${port}"
motd = "${(meta.motd || 'Mooncarft Proxy').replace(/"/g, "'")}"
show-max-players = 500
online-mode = ${meta.onlineMode ? 'true' : 'false'}
force-key-authentication = ${meta.onlineMode ? 'true' : 'false'}
player-info-forwarding-mode = "none"
announce-forge = false
kick-existing-players = false
ping-passthrough = "DISABLED"

[servers]
# 在这里填写后端服务器，例如：
# lobby = "127.0.0.1:25566"
try = []

[forced-hosts]

[advanced]
compression-threshold = 256
compression-level = -1
login-ratelimit = 3000
connection-timeout = 5000
read-timeout = 30000
haproxy-protocol = false
tcp-fast-open = false
bungee-plugin-message-channel = true
show-ping-requests = false
failover-on-unexpected-server-disconnect = true
announce-proxy-commands = true
log-command-executions = false
log-player-connections = true

[query]
enabled = false
port = ${port + 1}
map = "Velocity"

[metrics]
enabled = false
`;
  fs.writeFileSync(path.join(dir, 'velocity.toml'), toml, 'utf8');
}

// 写 Waterfall 的 config.yml
function writeWaterfallYml(dir, meta) {
  const port = meta.port || 25565;
  const yml = `# Waterfall 配置（由 Mooncarft 生成）
server_connect_timeout: 5000
enforce_secure_profile: ${meta.onlineMode ? 'true' : 'false'}
remote_ping_cache: -1
forge_support: false
player_limit: -1
permissions:
  default:
  - bungeecord.command.server
  - bungeecord.command.list
  admin:
  - bungeecord.command.alert
  - bungeecord.command.end
  - bungeecord.command.ip
  - bungeecord.command.reload
timeout: 30000
log_commands: false
network_compression_threshold: 256
online_mode: ${meta.onlineMode ? 'true' : 'false'}
disabled_commands:
- disabledcommandhere
servers:
  lobby:
    motd: '${(meta.motd || 'Mooncarft').replace(/'/g, '')}'
    address: localhost:25566
    restricted: false
listeners:
- query_port: ${port + 1}
  motd: '${(meta.motd || 'Mooncarft Proxy').replace(/'/g, '')}'
  tab_list: GLOBAL_PING
  query_enabled: false
  proxy_protocol: false
  forced_hosts:
    pvp.md-5.net: pvp
  ping_passthrough: false
  priorities:
  - lobby
  bind_local_address: true
  host: 0.0.0.0:${port}
  max_players: 500
  tab_size: 60
  force_default_server: false
ip_forward: false
prevent_client_proxy_connections: false
player_info_forwarding_mode: 0
`;

  fs.writeFileSync(path.join(dir, 'config.yml'), yml, 'utf8');
}

// ---------------- 启动 / 停止 ----------------
function readServerProps(id) {
  return props.readProperties(path.join(instanceDir(id), 'server.properties'));
}
async function startServer(id) {
  const meta = getServer(id);
  if (!meta) throw new Error('服务器不存在');
  const rt = runtimes.get(id);
  if (rt && rt.proc) throw new Error('服务器正在运行');
  if (!meta.launchArgs) throw new Error('服务器尚未安装完成');

  // 解析 Java
  let javaRes = javam.resolveJava(meta.javaMajor || 21, meta.javaHome);
  if (javaRes.needDownload) {
    meta._needJava = true;
    // 异步下载 Java 并再启动
    tasks.run(`下载 Java ${meta.javaMajor}`, { kind: 'java' }, async (ctx) => {
      await javam.ensureJava(meta.javaMajor, (p) => {
        if (p.phase === 'download' && p.total) ctx.progress(Math.round(p.loaded / p.total * 100), `Java ${meta.javaMajor} ${Math.round(p.loaded / p.total * 100)}%`);
      });
    });
    throw new Error(`需要先下载 Java ${meta.javaMajor}，正在后台下载，请稍候重试启动`);
  }
  const java = javaRes.java;

  const dir = instanceDir(id);
  const memory = meta.memory || 4096;
  const sp = readServerProps(id).values;
  const port = sp['server-port'] || meta.port;

  // 端口占用预检（给出清晰报错，而不是让服务器崩在 BindException）
  if (!meta.type || meta.type !== 'proxy') {
    if (isPortInUse(port)) {
      throw new Error(`端口 ${port} 已被占用，请在「设置 → 启动与内存」里改一个空闲端口`);
    }
  }

  // 启动参数：内存 + log4shell 缓解（老版本）+ 关闭颜色?保留
  let args = [];
  args.push(`-Xms${Math.min(1024, memory)}M`, `-Xmx${memory}M`);
  // 较老版本加 log4shell 缓解
  if (isOldLog4j(meta.mcVersion)) {
    args.push('-Dlog4j2.formatMsgNoLookups=true');
  }
  // 关闭 JAVA_HOME 之类干扰：spawn 时给干净 env
  const launch = meta.launchArgs.slice();
  // 对 @args.txt 形式，java 会自己读；对 -jar 形式直接拼
  args = args.concat(launch);

  const cleanEnv = { ...process.env };
  delete cleanEnv.JAVA_HOME; delete cleanEnv.JDK_HOME; delete cleanEnv._JAVA_OPTIONS; delete cleanEnv.JAVA_TOOL_OPTIONS;
  cleanEnv.PATH = java.home + '\\bin;' + (process.env.PATH || '');

  const logBuf = [];
  const state = {
    proc: null, status: 'starting', startedAt: Date.now(), players: [], logs: logBuf,
    rcon: null, port, cpu: 0, mem: 0, lastTickAt: Date.now(),
  };
  runtimes.set(id, state);

  let proc;
  try {
    proc = spawn(java.exe, args, { cwd: dir, env: cleanEnv, windowsHide: true });
  } catch (e) {
    runtimes.delete(id);
    throw new Error('启动失败：' + e.message);
  }
  state.proc = proc;
  emitEvent(id, 'starting', { port });

  const ansiRe = /\x1b\[[0-9;]*m/g;
  let outCarry = '';
  const handleLine = (line, stream) => {
    line = line.replace(ansiRe, '').replace(/\r$/, '');
    if (!line) return;
    const entry = { t: Date.now(), line, stream };
    logBuf.push(entry);
    if (logBuf.length > 5000) logBuf.splice(0, logBuf.length - 5000);
    bus.emit('log', { serverId: id, entry });
    detectLog(line, id, state, meta);
  };
  const mkReader = (stream) => (chunk) => {
    outCarry += decodeChunk(chunk, meta.encoding);
    // 老整合包乱码时可用 GBK 解码，这里先按 UTF-8 处理
    let idx;
    while ((idx = outCarry.search(/\r?\n/)) >= 0) {
      const nl = outCarry[idx] === '\r' ? 2 : 1;
      const line = outCarry.slice(0, idx);
      outCarry = outCarry.slice(idx + nl);
      handleLine(line, stream);
    }
    if (outCarry.length > 100000) { handleLine(outCarry, stream); outCarry = ''; }
  };
  proc.stdout.on('data', mkReader('stdout'));
  proc.stderr.on('data', mkReader('stderr'));

  proc.on('exit', (code, signal) => {
    state.proc = null;
    state.status = 'stopped';
    if (state.rcon) { try { state.rcon.close(); } catch {} state.rcon = null; }
    emitEvent(id, 'stopped', { code, signal });
    // 崩溃自动重启
    if (meta.autoRestart && !state._intentional) {
      attemptAutoRestart(id, code);
    }
  });
  proc.on('error', (e) => { handleLine('进程错误：' + e.message, 'stderr'); state.status = 'stopped'; });

  // 等端口/RCON 就绪后连接 RCON 与状态轮询
  waitReady(id, state, meta);

  return { ok: true };
}

function isOldLog4j(v) {
  const s = String(v);
  return /^1\.(7|8|9|10|11|12|13|14|15|16|17|18)\./.test(s) || /^1\.1[0-8]/.test(s);
}

function isPortInUse(port) {
  try {
    const net = require('net');
    // 同步检测：尝试用 execSync netstat
    const { execSync } = require('child_process');
    const out = execSync('netstat -ano -p tcp', { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    const re = new RegExp(`:${port}\\s+\\S+\\s+LISTENING`, 'i');
    return re.test(out);
  } catch { return false; }
}

// 等待服务器就绪：通过日志 detectLog 已捕获在线状态；这里做超时兜底与端口探测
function waitReady(id, state, meta) {
  let tries = 0;
  const iv = setInterval(() => {
    if (!runtimes.has(id) || !state.proc) { clearInterval(iv); return; }
    if (state.status === 'online') { clearInterval(iv); return; }
    tries++;
    // 万一没抓到 "Done" 日志，超时后强行尝试连 RCON
    if (tries > 90 && state.proc) { clearInterval(iv); if (!state.rcon) connectRcon(id, state, meta); }
  }, 1000);
}

// 从日志行检测状态变化、玩家进出
function detectLog(line, id, state, meta) {
  // Done (x.xxxs)! For help, type "help"
  if (/Done \(|Done in|For help, type "help"/i.test(line)) {
    if (state.status !== 'online') { state.status = 'online'; state.startedAt = state.startedAt || Date.now(); emitEvent(id, 'online', { port: state.port }); connectRcon(id, state, meta); }
  }
  const join = line.match(/\]:?\s*([A-Za-z0-9_]{2,16})\s+joined the game/);
  if (join) { refreshPlayersSoon(id); emitEvent(id, 'player_join', { name: join[1] }); }
  const leave = line.match(/\]:?\s*([A-Za-z0-9_]{2,16})\s+left the game/);
  if (leave) { refreshPlayersSoon(id); emitEvent(id, 'player_leave', { name: leave[1] }); }
  if (/Preparing spawn area/i.test(line)) state.status = 'starting';
  if (/Starting minecraft server|Loading properties|Starting remote control listener/i.test(line)) { if (state.status !== 'online') state.status = 'starting'; }
  if (/ERROR|Exception|Caused by|crash/i.test(line)) emitEvent(id, 'error_line', { line });
}

let _rpTimer = new Map();
function refreshPlayersSoon(id) {
  clearTimeout(_rpTimer.get(id));
  _rpTimer.set(id, setTimeout(() => refreshPlayers(id).catch(() => {}), 800));
}

// RCON 连接
async function connectRcon(id, state, meta) {
  const sp = readServerProps(id).values;
  if (String(sp['enable-rcon']).toLowerCase() !== 'true') return;
  const port = parseInt(sp['rcon.port']) || 25575;
  const pw = sp['rcon.password'] || 'mooncarft';
  const r = new Rcon('127.0.0.1', port, pw);
  try {
    await r.connect();
    state.rcon = r;
    pollStatus(id, state, meta);
  } catch (e) {
    // RCON 没连上，退回日志法
  }
}

// 定时轮询：玩家列表、TPS、内存、CPU
let pollTimers = new Map();
function pollStatus(id, state, meta) {
  stopPoll(id);
  const tick = async () => {
    if (!state.rcon || !state.proc) return;
    try {
      const list = await state.rcon.command('list');
      state.players = parseList(list);
      emitEvent(id, 'players', { players: state.players, raw: list });
      // TPS（Paper/部分核心支持 /tps）
      try {
        const tps = await state.rcon.command('tps');
        state.tps = parseTps(tps);
        emitEvent(id, 'tps', { tps: state.tps });
      } catch {}
      // 内存
      state.mem = procMemory(state.proc.pid);
    } catch (e) {}
  };
  tick();
  pollTimers.set(id, setInterval(tick, 5000));
}
function stopPoll(id) { clearInterval(pollTimers.get(id)); pollTimers.delete(id); }

function parseList(raw) {
  // "There are 2 of a max of 20 players online: Alice, Bob"
  const s = String(raw || '');
  const m = s.match(/players online:?\s*(.*)$/i);
  if (!m) return [];
  const names = m[1].split(/,\s*/).map((x) => x.trim()).filter(Boolean);
  return names;
}
function parseTps(raw) {
  const s = String(raw || '');
  const m = s.match(/TPS from last 1m, 5m, 15m:\s*([\d.,\s]+)/i);
  if (!m) return null;
  const nums = m[1].split(',').map((x) => parseFloat(x.trim())).filter((x) => !isNaN(x));
  return nums.length >= 3 ? { m1: nums[0], m5: nums[1], m15: nums[2] } : null;
}

const _cpuPrev = new Map();
function procMemory(pid) {
  try {
    const r = spawnSync('wmic', ['process', 'where', `ProcessId=${pid}`, 'get', 'WorkingSetSize'], { encoding: 'utf8', windowsHide: true });
    const m = String(r.stdout || '').match(/(\d{4,})/);
    return m ? parseInt(m[1]) : null;
  } catch { return null; }
}

async function refreshPlayers(id) {
  const state = runtimes.get(id);
  if (!state || !state.rcon) return state ? state.players : [];
  try {
    const list = await state.rcon.command('list');
    state.players = parseList(list);
    emitEvent(id, 'players', { players: state.players });
    return state.players;
  } catch { return state.players; }
}

// 玩家详情：通过 RCON 采集（位置/维度/血量用 1.13+ 的 /data 或 /execute，兼容性判断）
async function getPlayerDetail(id, name) {
  const state = runtimes.get(id);
  if (!state || !state.rcon) throw new Error('服务器未运行或 RCON 未连接');
  const detail = { name, online: true };
  try {
    // 坐标与维度（1.13+）
    try {
      const r = await state.rcon.command(`data get entity ${name} Pos`);
      detail.pos = parsePos(r);
    } catch {}
    try {
      const r = await state.rcon.command(`data get entity ${name} Dimension`);
      const m = String(r).match(/"([^"]+)"/); if (m) detail.dimension = m[1];
    } catch {}
    try {
      const r = await state.rcon.command(`data get entity ${name} Health`);
      const m = String(r).match(/([\d.]+)f?/g); if (m) detail.health = parseFloat(m[m.length - 1]);
    } catch {}
    try {
      const r = await state.rcon.command(`data get entity ${name} foodLevel`);
      const m = String(r).match(/(\d+)/); if (m) detail.food = +m[1];
    } catch {}
    try {
      const r = await state.rcon.command(`data get entity ${name} XpLevel`);
      const m = String(r).match(/(\d+)/); if (m) detail.xpLevel = +m[1];
    } catch {}
    try {
      const r = await state.rcon.command(`data get entity ${name} SelectedItem`);
      detail.selectedItem = String(r||'').trim();
    } catch {}
    try {
      const r = await state.rcon.command(`list uuids`);
      const line = String(r).split('\n').find((l) => l.includes(name));
      if (line) { const m = line.match(/([0-9a-f-]{32,36})/i); if (m) detail.uuid = m[1]; }
    } catch {}
    try {
      const r = await state.rcon.command(`data get entity ${name} Score`);
      detail.score = String(r||'').trim();
    } catch {}
    // 游戏模式
    try {
      const r = await state.rcon.command(`data get entity ${name} playerGameType`);
      const m = String(r).match(/(\d+)/); if (m) detail.gameMode = gameModeName(+m[1]);
    } catch {}
  } catch (e) { detail.error = e.message; }
  return detail;
}
function parsePos(raw) {
  const s = String(raw || '');
  const m = s.match(/\[([-\d.]+)d?,\s*([-\d.]+)d?,\s*([-\d.]+)d?\]/);
  if (m) return { x: +m[1], y: +m[2], z: +m[3] };
  return null;
}
function gameModeName(n) { return ['生存', '创造', '冒险', '旁观'][n] || String(n); }

// 给玩家发送操作：kick/ban/op/deop/whitelist/gamemode
async function playerAction(id, name, action, extra) {
  const state = runtimes.get(id);
  const meta = getServer(id);
  const cmds = {
    kick: `kick ${name} ${extra || '被管理员移出'}`,
    ban: `ban ${name} ${extra || '违反服务器规则'}`,
    pardon: `pardon ${name}`,
    op: `op ${name}`,
    deop: `deop ${name}`,
    whitelist_add: `whitelist add ${name}`,
    whitelist_remove: `whitelist remove ${name}`,
    gamemode: `gamemode ${extra} ${name}`,
    kill: `kill ${name}`,
    clear: `clear ${name}`,
    tp: extra,
  };
  const cmd = cmds[action];
  if (!cmd) throw new Error('未知操作');
  if (state && state.rcon) {
    const res = await state.rcon.command(cmd);
    return { ok: true, result: res };
  }
  // 离线：直接改名单文件
  return offlinePlayerAction(id, meta, action, name, extra);
}

// 服务器关闭时改名单文件
function offlinePlayerAction(id, meta, action, name, extra) {
  const dir = instanceDir(id);
  // Java 的离线 UUID：UUID.nameUUIDFromBytes(("OfflinePlayer:"+name).getBytes(UTF_8))
  const offlineUuid = offlineUUID(name);
  if (action === 'whitelist_add' || action === 'whitelist_remove') {
    const wl = readJSON(path.join(dir, 'whitelist.json'), []);
    const set = new Map(wl.map((x) => [String(x.name).toLowerCase(), x]));
    if (action === 'whitelist_add') set.set(name.toLowerCase(), { uuid: offlineUuid, name });
    else set.delete(name.toLowerCase());
    writeJSON(path.join(dir, 'whitelist.json'), [...set.values()]);
    return { ok: true, offline: true, file: 'whitelist.json' };
  }
  if (action === 'ban') {
    const b = readJSON(path.join(dir, 'banned-players.json'), []);
    if (!b.some((x) => String(x.name).toLowerCase() === name.toLowerCase()))
      b.push({ uuid: offlineUuid, name, created: new Date().toISOString(), source: 'Mooncarft', expires: 'forever', reason: extra || '被管理员封禁' });
    writeJSON(path.join(dir, 'banned-players.json'), b);
    return { ok: true, offline: true, file: 'banned-players.json' };
  }
  if (action === 'pardon') {
    const b = readJSON(path.join(dir, 'banned-players.json'), []);
    writeJSON(path.join(dir, 'banned-players.json'), b.filter((x) => String(x.name).toLowerCase() !== name.toLowerCase()));
    return { ok: true, offline: true, file: 'banned-players.json' };
  }
  if (action === 'op') {
    const o = readJSON(path.join(dir, 'ops.json'), []);
    if (!o.some((x) => String(x.name).toLowerCase() === name.toLowerCase()))
      o.push({ uuid: offlineUuid, name, level: 4, bypassesPlayerLimit: false });
    writeJSON(path.join(dir, 'ops.json'), o);
    return { ok: true, offline: true, file: 'ops.json' };
  }
  if (action === 'deop') {
    const o = readJSON(path.join(dir, 'ops.json'), []);
    writeJSON(path.join(dir, 'ops.json'), o.filter((x) => String(x.name).toLowerCase() !== name.toLowerCase()));
    return { ok: true, offline: true, file: 'ops.json' };
  }
  throw new Error('服务器关闭时只能改白名单/封禁/OP 名单文件');
}

// 生成 Java 离线 UUID（等价 UUID.nameUUIDFromBytes）
function offlineUUID(name) {
  const md5 = crypto.createHash('md5').update('OfflinePlayer:' + name, 'utf8').digest();
  md5[6] = (md5[6] & 0x0f) | 0x30; // version 3
  md5[8] = (md5[8] & 0x3f) | 0x80; // variant
  const h = md5.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function sendCommand(id, cmd) {
  const state = runtimes.get(id);
  if (!cmd || !cmd.trim()) throw new Error('命令为空');
  const clean = cmd.replace(/^\//, '');
  if (state && state.rcon) {
    const res = await state.rcon.command(clean);
    return { ok: true, result: res };
  }
  // 没有 RCON：写入进程 stdin（部分核心支持，控制台也会回显）
  if (state && state.proc && state.proc.stdin) {
    state.proc.stdin.write(clean + '\n');
    return { ok: true, viaStdin: true };
  }
  throw new Error('服务器未运行');
}

async function stopServer(id, { force = false } = {}) {
  const state = runtimes.get(id);
  if (!state || !state.proc) return { ok: true, already: true };
  state._intentional = true;
  try {
    if (state.rcon) { await state.rcon.command('stop'); }
    else if (state.proc.stdin) { state.proc.stdin.write('stop\n'); }
  } catch {}
  const proc = state.proc;
  // 优雅停止最多等 30 秒，否则强杀
  const exited = await new Promise((resolve) => {
    const to = setTimeout(() => resolve(false), 30000);
    proc.on('exit', () => { clearTimeout(to); resolve(true); });
    if (force) { try { proc.kill(); } catch {} }
  });
  if (!exited) {
    try { spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }); } catch {}
  }
  state.status = 'stopped';
  stopPoll(id);
  return { ok: true };
}

function killServer(id) {
  const state = runtimes.get(id);
  if (state && state.proc) {
    state._intentional = true;
    try { spawnSync('taskkill', ['/pid', String(state.proc.pid), '/T', '/F'], { windowsHide: true }); } catch {}
  }
}

// 自动重启：10s -> 30s -> 60s，连续 3 次仍起不来则停止
async function attemptAutoRestart(id, code) {
  const meta = getServer(id);
  if (!meta || !meta.autoRestart) return;
  const state = runtimes.get(id);
  state._restartCount = state._restartCount || 0;
  if (state._restartCount >= 3) { emitEvent(id, 'auto_restart_giveup', {}); return; }
  const wait = [10000, 30000, 60000][state._restartCount];
  state._restartCount++;
  emitEvent(id, 'auto_restart', { inMs: wait, attempt: state._restartCount });
  await sleep(wait);
  try { await startServer(id); } catch {}
}

function getRuntime(id) { return runtimes.get(id) || null; }
function getLogs(id, sinceTs = 0) {
  const state = runtimes.get(id);
  if (!state) return [];
  return state.logs.filter((e) => e.t >= sinceTs);
}
function clearLogs(id) { const s = runtimes.get(id); if (s) s.logs = []; }

function emitEvent(serverId, type, data) {
  bus.emit('event', { serverId, type, data, t: Date.now() });
}

module.exports = {
  bus, instanceDir, metaFile, listServers, getServer, saveServer, createServer, installCore,
  startServer, stopServer, killServer, sendCommand, getPlayerDetail, playerAction, refreshPlayers,
  getRuntime, getLogs, clearLogs, javaForInstance, readServerProps, prepareConfigFiles,
  runtimes, emitEvent, findForgeLauncher, getFreePort,
};

// 供安装器/安装命令复用的子进程执行（收集输出）
function runProcess(exe, args, cwd, onLine) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd, windowsHide: true, env: { ...process.env } });
    let buf = '';
    const feed = (d) => {
      buf += d.toString('utf8');
      let idx;
      while ((idx = buf.search(/\r?\n/)) >= 0) {
        const nl = buf[idx] === '\r' ? 2 : 1;
        const line = buf.slice(0, idx); buf = buf.slice(idx + nl);
        if (onLine) onLine(line);
      }
    };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('error', reject);
    p.on('exit', (code) => { if (buf && onLine) onLine(buf); code === 0 ? resolve() : reject(new Error('退出码 ' + code)); });
  });
}
module.exports.runProcess = runProcess;
