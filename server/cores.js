'use strict';
// 服务端核心定义、版本清单读取、核心 jar/安装器 解析与下载。
// 版本列表全部来自各官方清单（Mojang / Paper / Purpur / Leaves / Fabric / Forge / NeoForge ...），
// 以后出的新版本会自动出现在列表里。
const path = require('path');
const fs = require('fs');
const { CACHE } = require('./paths');
const { fetchJSON, fetchText, readJSON, writeJSON, sleep } = require('./net');

// 12 种核心。icon 对应 web/assets/icons 下的贴图名。
// kind: 'jar' 直接下载服务器 jar；'fabric' 用 Fabric 安装器；'forge'/'neoforge' 用加载器安装器；群组代理走 jar。
const CORE_DEFS = {
  vanilla:   { id: 'vanilla',   name: '原版 Vanilla', group: '原版',     kind: 'vanilla',   icon: 'grass_block',    accent: '#5fa33a', desc: 'Mojang 官方原版服务端' },
  paper:     { id: 'paper',     name: 'Paper',        group: '插件服',   kind: 'paper',     icon: 'paper',          accent: '#e0a63a', desc: '最流行的插件服务端，性能优化' },
  purpur:    { id: 'purpur',    name: 'Purpur',       group: '插件服',   kind: 'purpur',    icon: 'amethyst_shard', accent: '#9b6fd4', desc: 'Paper 的强化分支，更多可配置项' },
  leaves:    { id: 'leaves',    name: 'Leaves',       group: '插件服',   kind: 'leaves',    icon: 'oak_sapling',    accent: '#4fae55', desc: '轻量 Paper 分支，贴近原版行为' },
  folia:     { id: 'folia',     name: 'Folia',        group: '插件服',   kind: 'folia',     icon: 'redstone',       accent: '#d0574f', desc: 'Paper 的多线程分支，适合大型服务器' },
  fabric:    { id: 'fabric',    name: 'Fabric',       group: '模组服',   kind: 'fabric',    icon: 'writable_book',  accent: '#cbb07a', desc: '轻量模组加载器' },
  forge:     { id: 'forge',     name: 'Forge',        group: '模组服',   kind: 'forge',     icon: 'anvil',          accent: '#c07a3a', desc: '历史悠久的模组加载器' },
  neoforge:  { id: 'neoforge',  name: 'NeoForge',     group: '模组服',   kind: 'neoforge',  icon: 'observer',       accent: '#d98a3a', desc: 'Forge 的社区续作，1.20.2+' },
  mohist:    { id: 'mohist',    name: 'Mohist',       group: '混合服',   kind: 'mohist',    icon: 'crafting_table', accent: '#8a6f4a', desc: 'Forge + 插件，模组插件一起用' },
  taiyitist: { id: 'taiyitist', name: 'Taiyitist',    group: '混合服',   kind: 'taiyitist', icon: 'beacon',         accent: '#3aa7a0', desc: '原 Banner，Mohist 分支' },
  velocity:  { id: 'velocity',  name: 'Velocity',     group: '群组代理', kind: 'velocity',  icon: 'ender_pearl',    accent: '#3fa3c7', desc: '高性能群组代理' },
  waterfall: { id: 'waterfall', name: 'Waterfall',    group: '群组代理', kind: 'waterfall', icon: 'water_bucket',   accent: '#3f7ac7', desc: 'BungeeCord 的 Paper 分支' },
};

const CACHE_TTL = 30 * 60 * 1000;
async function cached(key, ttl, fn) {
  const file = path.join(CACHE, 'meta', key + '.json');
  const hit = readJSON(file, null);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn();
  try { writeJSON(file, { t: Date.now(), v }); } catch {}
  return v;
}

// ---------- Mojang 官方版本清单 ----------
async function mojangManifest() {
  return cached('mojang-manifest', CACHE_TTL, async () => {
    const m = await fetchJSON('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
    return { latest: m.latest, versions: m.versions.map((v) => ({ id: v.id, type: v.type, url: v.url })) };
  });
}
async function mojangOrder() {
  const m = await mojangManifest();
  const map = {};
  m.versions.forEach((v, i) => (map[v.id] = i));
  return map;
}
async function mojangReleases() {
  const m = await mojangManifest();
  return m.versions.filter((v) => v.type === 'release');
}
async function mojangVersionInfo(id) {
  const m = await mojangManifest();
  const v = m.versions.find((x) => x.id === id);
  if (!v) return null;
  return cached('vjson-' + id, 7 * 24 * 3600 * 1000, async () => fetchJSON(v.url));
}

async function javaMajorFor(mcVersion) {
  try {
    const info = await mojangVersionInfo(mcVersion);
    if (info && info.javaVersion && info.javaVersion.majorVersion) return info.javaVersion.majorVersion;
  } catch {}
  return guessJavaMajor(mcVersion);
}
function guessJavaMajor(mcVersion) {
  const v = String(mcVersion);
  if (/^1\.(7|8|9|10|11|12)/.test(v)) return 8;
  if (/^1\.1[3-6]/.test(v)) return 8;
  if (/^1\.17/.test(v)) return 16;
  if (/^1\.1[89]/.test(v) || /^1\.20(\.[0-4])?$/.test(v)) return 17;
  if (/^1\.20\.[5-9]/.test(v) || /^1\.21/.test(v)) return 21;
  if (/^2[6-9]\./.test(v)) return 21;
  return 21;
}

// ---------- 各核心支持的版本集合 ----------
async function paperProjectVersions(project) {
  return cached('fill-' + project, CACHE_TTL, async () => {
    const data = await fetchJSON(`https://fill.papermc.io/v3/projects/${project}`);
    const set = new Set();
    for (const arr of Object.values(data.versions || {})) arr.forEach((v) => set.add(v));
    return [...set];
  });
}
async function purpurVersions() {
  return cached('purpur', CACHE_TTL, async () => {
    const d = await fetchJSON('https://api.purpurmc.org/v2/purpur');
    return d.versions || [];
  });
}
async function leavesVersions() {
  return cached('leaves', CACHE_TTL, async () => {
    const d = await fetchJSON('https://api.leavesmc.org/v2/projects/leaves');
    return d.versions || [];
  });
}
async function fabricGameVersions() {
  return cached('fabric-game', CACHE_TTL, async () => {
    const d = await fetchJSON('https://meta.fabricmc.net/v2/versions/game');
    return d.map((x) => x.version);
  });
}
async function forgeSupportedMc() {
  return cached('forge-promos', CACHE_TTL, async () => {
    const d = await fetchJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
    const set = new Set();
    for (const k of Object.keys(d.promos || {})) {
      const mc = k.replace(/-(latest|recommended)$/, '');
      if (/^\d/.test(mc)) set.add(mc);
    }
    return [...set];
  });
}
async function neoforgeAllVersions() {
  return cached('neoforge-all', CACHE_TTL, async () => {
    try {
      const d = await fetchJSON('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge', { timeout: 60000 });
      return d.versions || [];
    } catch {
      const xml = await fetchText('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml', { timeout: 60000 });
      return [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
    }
  });
}
function neoforgeToMc(ver) {
  const s = String(ver);
  const m = s.match(/^(\d+)\.(\d+)\./);
  if (!m) return null;
  const minor = +m[1], patch = +m[2];
  if (minor >= 20) return `1.${minor}.${patch}`;
  return null;
}
async function neoforgeSupportedMc() {
  const versions = await neoforgeAllVersions();
  const set = new Set();
  for (const v of versions) {
    const mc = neoforgeToMc(v);
    if (mc) set.add(mc);
  }
  return [...set];
}
async function neoforgeVersionFor(mc) {
  const versions = await neoforgeAllVersions();
  const want = String(mc);
  const cands = versions.filter((v) => neoforgeToMc(v) === want && !/-beta|-alpha|snapshot/i.test(v));
  if (!cands.length) return null;
  cands.sort(compareVer);
  return cands[cands.length - 1];
}
function compareVer(a, b) {
  const pa = String(a).split(/[.\-+]/).map((x) => (/^\d+$/.test(x) ? +x : x));
  const pb = String(b).split(/[.\-+]/).map((x) => (/^\d+$/.test(x) ? +x : x));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === 'number' && typeof y === 'number') { if (x !== y) return x - y; }
    else { const s = String(x).localeCompare(String(y)); if (s) return s; }
  }
  return 0;
}
async function forgeVersionFor(mc) {
  const d = await fetchJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
  return d.promos[`${mc}-recommended`] || d.promos[`${mc}-latest`] || null;
}

async function listCores() {
  return Object.values(CORE_DEFS).map((c) => ({
    id: c.id, name: c.name, group: c.group, kind: c.kind, icon: c.icon, accent: c.accent, desc: c.desc,
    isProxy: ['velocity', 'waterfall'].includes(c.id),
  }));
}

async function listVersions(coreId, { includeSnapshots = false } = {}) {
  const core = CORE_DEFS[coreId];
  if (!core) throw new Error('未知核心: ' + coreId);
  const order = await mojangOrder();
  const sortByMojang = (arr) => {
    const uniq = [...new Set(arr)];
    uniq.sort((a, b) => {
      const ia = order[a] ?? 1e9, ib = order[b] ?? 1e9;
      if (ia !== ib) return ia - ib;
      return compareVer(b, a);
    });
    return uniq;
  };

  if (coreId === 'velocity') {
    const v = (await paperProjectVersions('velocity')).filter((x) => !/snapshot|-SNAPSHOT/i.test(x));
    v.sort((a, b) => compareVer(b, a));
    return v.map((ver) => ({ id: ver, java: 17, label: ver, proxy: true }));
  }
  if (coreId === 'waterfall') {
    const v = (await paperProjectVersions('waterfall')).filter((x) => !/snapshot|-SNAPSHOT/i.test(x));
    v.sort((a, b) => compareVer(b, a));
    return v.map((ver) => ({ id: ver, java: 11, label: ver, proxy: true }));
  }

  let ids = [];
  if (coreId === 'vanilla') {
    if (includeSnapshots) { const m = await mojangManifest(); ids = m.versions.map((v) => v.id); }
    else ids = (await mojangReleases()).map((v) => v.id);
  } else if (coreId === 'paper' || coreId === 'folia') {
    ids = (await paperProjectVersions(coreId)).filter((x) => !/snapshot|-rc|-pre/i.test(x));
  } else if (coreId === 'purpur') {
    ids = await purpurVersions();
  } else if (coreId === 'leaves') {
    ids = await leavesVersions();
  } else if (coreId === 'fabric') {
    ids = await fabricGameVersions();
  } else if (coreId === 'forge') {
    ids = await forgeSupportedMc();
  } else if (coreId === 'neoforge') {
    ids = await neoforgeSupportedMc();
  } else if (coreId === 'mohist') {
    ids = await mohistVersions();
  } else if (coreId === 'taiyitist') {
    ids = await taiyitistVersions();
  }

  const relSet = new Set((await mojangReleases()).map((v) => v.id));
  let filtered = includeSnapshots ? ids : ids.filter((id) => relSet.has(id));
  const sorted = sortByMojang(filtered);
  return sorted.map((id) => ({ id, java: guessJavaMajor(id), label: id }));
}

// ---------- Mohist / Taiyitist（MohistMC 系） ----------
// Mohist：使用 api.mohistmc.com 新版接口（/project/<proj>/...）。
// Taiyitist：MohistMC 不再提供构建，改用 GitHub Releases（Teneted/Taiyitist），tag 形如 1.20.1-release。
async function mohistVersions() {
  return cached('mohist-versions', CACHE_TTL, async () => {
    try {
      const d = await fetchJSON('https://api.mohistmc.com/project/mohist/versions', { timeout: 20000 });
      const list = (Array.isArray(d) ? d : []).map((x) => (typeof x === 'string' ? x : x.name)).filter(Boolean);
      // 只保留确有构建的版本
      const ok = [];
      for (const v of list) {
        try {
          const b = await fetchJSON(`https://api.mohistmc.com/project/mohist/${v}/builds`, { timeout: 15000 });
          if (Array.isArray(b) && b.length) ok.push(v);
        } catch {}
      }
      if (ok.length) return ok;
    } catch {}
    return ['1.20.1', '1.19.4', '1.19.2', '1.18.2', '1.16.5', '1.12.2'];
  });
}
async function taiyitistVersions() {
  return cached('taiyitist-versions', CACHE_TTL, async () => {
    try {
      const rels = await fetchJSON('https://api.github.com/repos/Teneted/Taiyitist/releases', { timeout: 20000 });
      const list = (Array.isArray(rels) ? rels : [])
        .map((r) => (r.tag_name || '').replace(/-release$/, ''))
        .filter((v) => /^\d/.test(v));
      if (list.length) return list;
    } catch {}
    return ['1.21.8', '1.21.1', '1.20.1'];
  });
}

// ---------- 解析：给定核心+版本 -> 服务器安装方案 ----------
async function resolveServer(coreId, mcVersion, opts = {}) {
  const core = CORE_DEFS[coreId];
  if (!core) throw new Error('未知核心: ' + coreId);

  if (coreId === 'vanilla') {
    const info = await mojangVersionInfo(mcVersion);
    if (!info || !info.downloads || !info.downloads.server)
      throw new Error(`原版 ${mcVersion} 没有服务端下载（可能太老）`);
    const s = info.downloads.server;
    return {
      kind: 'jar', jarName: 'server.jar',
      sources: [{ url: s.url }, ...mirrorOf(s.url)],
      verify: { sha1: s.sha1, size: s.size },
      launch: { jar: 'server.jar', nogui: true },
      java: info.javaVersion && info.javaVersion.majorVersion,
    };
  }

  if (coreId === 'paper' || coreId === 'folia') {
    const proj = coreId;
    let build;
    try {
      build = await fetchJSON(`https://fill.papermc.io/v3/projects/${proj}/versions/${mcVersion}/builds/latest`, { timeout: 30000 });
    } catch { throw new Error(`${core.name} 没有 ${mcVersion} 的构建`); }
    const dl = build.downloads['server:default'] || Object.values(build.downloads)[0];
    return {
      kind: 'jar', jarName: `${proj}-${mcVersion}.jar`,
      sources: [{ url: dl.url }, ...paperMirror(dl.url)],
      verify: { sha256: dl.checksums && dl.checksums.sha256, size: dl.size },
      launch: { jar: `${proj}-${mcVersion}.jar`, nogui: true },
    };
  }

  if (coreId === 'purpur') {
    const latest = await fetchJSON(`https://api.purpurmc.org/v2/purpur/${mcVersion}/latest`);
    const url = `https://api.purpurmc.org/v2/purpur/${mcVersion}/${latest.build}/download`;
    return {
      kind: 'jar', jarName: `purpur-${mcVersion}.jar`, sources: [{ url }],
      verify: { md5: latest.md5 }, launch: { jar: `purpur-${mcVersion}.jar`, nogui: true },
    };
  }

  if (coreId === 'leaves') {
    const latest = await fetchJSON(`https://api.leavesmc.org/v2/projects/leaves/versions/${mcVersion}/builds/latest`);
    const build = latest.build;
    const dl = latest.downloads.application;
    const url = `https://api.leavesmc.org/v2/projects/leaves/versions/${mcVersion}/builds/${build}/downloads/application`;
    return {
      kind: 'jar', jarName: `leaves-${mcVersion}.jar`, sources: [{ url }],
      verify: { sha256: dl.sha256 }, launch: { jar: `leaves-${mcVersion}.jar`, nogui: true },
    };
  }

  if (coreId === 'fabric') {
    // Fabric 有直连 server jar：/v2/versions/loader/<mc>/<loader>/<installer>/server/jar
    const loaders = await fetchJSON(`https://meta.fabricmc.net/v2/versions/loader/${mcVersion}`);
    if (!Array.isArray(loaders) || !loaders.length) throw new Error(`Fabric 不支持 ${mcVersion}`);
    const loader = (loaders.find((l) => l.loader && l.loader.stable) || loaders[0]).loader.version;
    const installer = await fabricInstallerInfo();
    const url = `https://meta.fabricmc.net/v2/versions/loader/${mcVersion}/${loader}/${installer.version}/server/jar`;
    return {
      kind: 'jar', jarName: 'fabric-server-launch.jar',
      sources: [{ url }],
      verify: {}, // Fabric launcher 无公开哈希，下载后校验 jar 结构
      launch: { jar: 'fabric-server-launch.jar', nogui: true },
      fabricLoader: loader,
    };
  }

  if (coreId === 'forge') {
    const fv = await forgeVersionFor(mcVersion);
    if (!fv) throw new Error(`Forge 没有 ${mcVersion} 的版本`);
    const full = `${mcVersion}-${fv}`;
    // 1.12.2 及更老的 installer 需要目录参数；更新的 --installServer 无参（当前目录）
    const legacy = isForgeLegacy(mcVersion);
    return {
      kind: 'forge', mcVersion, loader: fv, full, legacy,
      installer: { url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${full}/forge-${full}-installer.jar` },
      nogui: true,
    };
  }

  if (coreId === 'neoforge') {
    const nv = await neoforgeVersionFor(mcVersion);
    if (!nv) throw new Error(`NeoForge 没有 ${mcVersion} 的版本`);
    return {
      kind: 'neoforge', mcVersion, loader: nv,
      installer: { url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${nv}/neoforge-${nv}-installer.jar` },
      nogui: true,
    };
  }

  if (coreId === 'mohist' || coreId === 'taiyitist') {
    const info = await resolveMohistJar(coreId, mcVersion);
    return {
      kind: 'jar', jarName: `${coreId}.jar`, sources: info.sources,
      verify: info.verify || {}, launch: { jar: `${coreId}.jar`, nogui: true },
    };
  }

  if (coreId === 'velocity') {
    const build = await fetchJSON(`https://fill.papermc.io/v3/projects/velocity/versions/${mcVersion}/builds/latest`);
    const dl = build.downloads['server:default'] || Object.values(build.downloads)[0];
    return {
      kind: 'jar', jarName: 'velocity.jar', sources: [{ url: dl.url }, ...paperMirror(dl.url)],
      verify: { sha256: dl.checksums && dl.checksums.sha256, size: dl.size },
      launch: { jar: 'velocity.jar', nogui: false }, proxy: true,
    };
  }
  if (coreId === 'waterfall') {
    const build = await fetchJSON(`https://fill.papermc.io/v3/projects/waterfall/versions/${mcVersion}/builds/latest`);
    const dl = build.downloads['server:default'] || Object.values(build.downloads)[0];
    return {
      kind: 'jar', jarName: 'waterfall.jar', sources: [{ url: dl.url }, ...paperMirror(dl.url)],
      verify: { sha256: dl.checksums && dl.checksums.sha256, size: dl.size },
      launch: { jar: 'waterfall.jar', nogui: false }, proxy: true,
    };
  }
  throw new Error('未实现的核心: ' + coreId);
}

function mirrorOf(url) {
  const m = url.match(/piston-data\.mojang\.com\/v1\/objects\/([0-9a-f]+)\/(.+)$/);
  if (m) return [{ url: `https://bmclapi2.bangbang93.com/objects/${m[1]}/${m[2]}` }];
  return [];
}
function paperMirror(url) {
  const m = url.match(/fill-data\.papermc\.io\/v1\/objects\/([0-9a-f]+)\/(.+)$/);
  if (m) return [{ url: `https://bmclapi2.bangbang93.com/objects/${m[1]}/${m[2]}` }];
  return [];
}
// Forge 1.12.2 及更早，installer 需要「目录」参数
function isForgeLegacy(mc) {
  const v = String(mc);
  if (/^1\.(7|8|9|10|11|12)\./.test(v)) return true;
  return false;
}

async function resolveMohistJar(coreId, mcVersion) {
  if (coreId === 'mohist') {
    const builds = await fetchJSON(`https://api.mohistmc.com/project/mohist/${mcVersion}/builds`, { timeout: 20000 });
    if (!Array.isArray(builds) || !builds.length) throw new Error(`Mohist 没有 ${mcVersion} 的构建`);
    const b = builds[0]; // 新的在前
    return {
      sources: [
        { url: `https://api.mohistmc.com/project/mohist/${mcVersion}/builds/${b.id}/download` },
        { url: `https://mohistmc.com/builds-raw/Mohist-${mcVersion}/Mohist-${mcVersion}-${b.id}.jar` },
      ],
      verify: { sha256: b.file_sha256 },
    };
  }
  if (coreId === 'taiyitist') {
    const rels = await fetchJSON('https://api.github.com/repos/Teneted/Taiyitist/releases', { timeout: 20000 });
    const rel = (Array.isArray(rels) ? rels : []).find((r) => r.tag_name === `${mcVersion}-release`);
    if (!rel) throw new Error(`Taiyitist 没有 ${mcVersion} 的版本`);
    const asset = (rel.assets || []).find((a) => a.name.startsWith('taiyitist-server-'));
    if (!asset) throw new Error(`Taiyitist ${mcVersion} 没有服务端 jar`);
    return { sources: [{ url: asset.browser_download_url }] };
  }
  throw new Error('未知混合核心: ' + coreId);
}

async function fabricInstallerInfo() {
  return cached('fabric-installer', 7 * 24 * 3600 * 1000, async () => {
    const d = await fetchJSON('https://meta.fabricmc.net/v2/versions/installer');
    const stable = d.find((x) => x.stable) || d[0];
    return { version: stable.version, url: stable.url };
  });
}

module.exports = {
  CORE_DEFS, listCores, listVersions, resolveServer, javaMajorFor, guessJavaMajor,
  fabricInstallerInfo, neoforgeVersionFor, forgeVersionFor,
};
