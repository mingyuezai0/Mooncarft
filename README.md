# Mooncarft 🌙

> Minecraft Java 版**一键开服控制台**。选核心、选版本，点一下就把服务器建好、启动、并看住它。
> 配色与布局仿照参考截图（暖米色底 + 森林绿 + 白色卡片），所有图标均取自 **Minecraft 游戏内贴图**。

---

## 快速开始

```powershell
# 方式一：双击
"启动 Mooncarft.cmd"

# 方式二：命令行
cd Mooncarft
npm install          # 首次运行需要
npm start            # 然后浏览器打开 http://127.0.0.1:45810
```

要求：Windows + Node.js 18+。Java 不用自己装——Mooncarft 会按游戏版本自动挑选系统里已有的 Java，没有就下载一份**只给 Mooncarft 用**的 JRE，不改系统设置、不影响你已装的 Java。

> 首次运行时若本机开了系统代理（如 Clash `127.0.0.1:7897`），Mooncarft 会自动读取并使用它——因为 NeoForge 等下载站直连容易超时。

---

## 界面预览

| 服务器列表 | 新建向导（12 核心） |
| --- | --- |
| ![服务器列表](docs/screenshots/01-servers.png) | ![新建向导](docs/screenshots/08-new-wizard.png) |
| **概览** | **实时控制台** |
| ![概览](docs/screenshots/02-overview.png) | ![控制台](docs/screenshots/03-console.png) |
| **服务器设置** | **世界与备份** |
| ![设置](docs/screenshots/05-settings.png) | ![备份](docs/screenshots/06-backups.png) |
| **全局设置 / 主题** | **深色模式** |
| ![全局设置](docs/screenshots/07-global-settings.png) | ![深色](docs/screenshots/10-dark-theme.png) |

> 以上截图均为真机实拍：Paper / Vanilla / Velocity 三台同时在线的真实面板。

---

## 功能一览

### 开服
- **12 种服务端核心**：原版；插件服 `Paper` `Purpur` `Leaves` `Folia`；模组服 `Fabric` `Forge` `NeoForge`；模组+插件混合的 `Mohist` `Taiyitist`；群组代理 `Velocity` `Waterfall`。
- **版本列表来自官方清单**：Mojang 版本清单 / PaperMC Fill v3 / Purpur / Leaves / Fabric Meta / Forge promos / NeoForge Maven / MohistMC / GitHub Releases。以后出的新版本（含 `26.x` 这种按年份编号的）会自动出现在列表里。
- **一键创建**：选核心 → 选版本 → 配置内存/端口/正版/MOTD → 确认，自动下载核心、校验文件、准备 Java。
- **多源重试**：下载失败自动换源（含 BMCLAPI 国内镜像），最多 3 轮；Forge / NeoForge 安装器走镜像且失败自动重试最多 3 次。
- **自带 Java 管理**：按版本选 Java（8 / 16 / 17 / 21 / 25…），系统有合适的直接复用，没有就下载 Temurin JRE 到 `data/java/`。每台服务器都能在「设置 → 启动与内存」里单独换 Java。

### 管理
- **一键复制服务器 IP**：每台服务器的简介行右侧有「复制 IP」按钮，点击即把 `局域网IP:端口` 复制到剪贴板，直接粘贴给玩家进服。
- **紧凑的管理界面**：详情页各标签（概览 / 控制台 / 玩家 / 设置 / 世界与备份）采用紧凑双列布局，信息密度更高、层次清晰；配置项、下拉选项全部中文化（如游戏模式显示「生存 / 创造 / 冒险 / 旁观」，难度显示「和平 / 简单 / 普通 / 困难」）。
- **实时控制台**：日志实时推送，警告/错误着色，可过滤只看警告/错误；命令输入框支持历史记录（↑/↓）和 Tab 补全（命令 + 在线玩家名）；可在 GBK / UTF-8 间切换（老整合包乱码用）。
- **玩家**：在线玩家列表；点开看详情（坐标、维度、血量、饥饿、等级、游戏模式、UUID）；一键 OP/取消 OP/切换游戏模式/加白名单/踢出/封禁。服务器关着时，白名单/OP/封禁改的是名单文件本身。
- **改配置不用翻文件**：`server.properties` 分「基础 / 游戏规则 / 玩家与名单 / 网络」等组，每项有中文名，需重启才生效的会标出来；「全部配置」可搜索所有键值。
- **世界与备份**：服务器开着也能备份（先 `save-all flush` 再打包，自动跳过被独占的 `session.lock`），默认保留 10 份；还原前自动给当前世界留恢复点。
- **启动与内存**：内存、Java、自动重启（崩溃后 10s→30s→60s，连续 3 次起不来则停止）、开机自启。
- **后台任务**：新建服务器/备份/还原等耗时操作进后台任务页，切页面或刷新回来还在。
- **启动保护**：老版本自动加 log4shell 缓解参数（`-Dlog4j2.formatMsgNoLookups=true`）；启动前清掉 `JAVA_HOME` 等环境变量，免得用到别的 Java；关闭 Mooncarft 时所有服务器一起停，不留后台 Java 进程。
- **端口自动分配**：自动挑空闲的游戏端口与 RCON 端口，端口被占用会给出明确提示而不是崩在 `BindException`。

### 联机 / 设置
- 内网穿透页（OpenFrp / 樱花 / 自建 frps 的界面与说明）。
- 全局设置：**7 套配色** × 浅色/深色/跟随系统；存放位置；托盘/开机自启；手机远程管理；本地 HTTP API。

---

## 目录结构

```
Mooncarft/
├── 启动 Mooncarft.cmd        ← 双击启动
├── package.json
├── server/                   ← Node 后端
│   ├── index.js              ← Express 服务 + REST API + SSE
│   ├── instances.js          ← 服务器实例：创建/启动/停止/日志/玩家/名单/配置
│   ├── cores.js              ← 12 种核心定义、版本清单、下载解析
│   ├── java.js               ← Java 探测与下载（Temurin JRE）
│   ├── rcon.js               ← RCON 协议客户端
│   ├── props.js              ← server.properties 读写
│   ├── net.js                ← 带代理/重试/校验的下载与抓取
│   ├── tasks.js              ← 后台任务
│   ├── config.js             ← 全局配置
│   └── paths.js
├── web/                      ← 前端（原生 JS，无需构建）
│   ├── index.html
│   ├── css/app.css
│   ├── js/util.js
│   ├── js/app.js
│   └── assets/
│       ├── logo.png
│       └── icons/*.png       ← Minecraft 游戏内贴图（29 张，均已处理成完整图标）
├── scripts/
│   └── build-release.ps1     ← 打包 dist/Mooncarft-<ver>.zip（Release 用）
├── docs/screenshots/         ← 界面截图
└── data/                     ← 运行时数据（自动生成，不提交）
    ├── servers/<id>/         ← 每台服务器的文件
    ├── java/                 ← Mooncarft 专用 JRE
    ├── backups/              ← 世界备份
    ├── cache/                ← 核心/元数据缓存
    ├── config.json
    └── tasks.json
```

### 打包发布

```powershell
# 生成 dist/Mooncarft-1.0.0.zip（不含 node_modules / data，解压后双击启动即自动装依赖）
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1 -Version 1.0.0
```

---

## 关于图标

`web/assets/icons/` 下的所有贴图都从本机 Minecraft 客户端 jar
（`D:\Game\pcl2\.minecraft\versions\1.20.1\1.20.1.jar` 的 `assets/minecraft/textures/`）里提取，
是 Minecraft 游戏内原版贴图（钻石、绿宝石、工作台、草方块、末影珍珠、信标……），
按 `image-rendering: pixelated` 放大显示，保持像素风。玩家头像也是按 Minecraft 皮肤布局（8×8 脸部）生成的像素脸。

> **图标说明**：游戏内很多"方块"其实是多面/多帧贴图（实体 UV 展开图、动画帧条），直接拿来会糊成一片。Mooncarft 对这些做了处理：
> - **箱子 / 僵尸 / 命令方块**：分别从实体贴图的箱体/箱盖、僵尸头部（含帽子叠加层）、命令方块正面动画首帧重新拼出完整可辨识的图标；
> - **铁砧 / 侦测器 / 信标 / 红石块**：把方块的正/侧/顶三面用仿射变换合成为等距立体图标，看起来是完整的 3D 方块；
> - 其余物品类图标直接用游戏内物品正面贴图。
>
> 只用到的图标才会保留（当前 29 个），无关贴图已清理。

---

## 核心与下载来源

| 核心 | 类型 | 版本来源 | 下载方式 |
| --- | --- | --- | --- |
| Vanilla | 原版 | Mojang version_manifest | piston-data server.jar（+ BMCLAPI 镜像）|
| Paper / Folia | 插件服 | PaperMC Fill v3 | Fill v3 构建 jar（校验 sha256）|
| Purpur | 插件服 | Purpur API | Purpur 构建 jar（校验 md5）|
| Leaves | 插件服 | Leaves API | 构建 jar（校验 sha256）|
| Fabric | 模组服 | Fabric Meta | `fabric-server-launch.jar` 直连 |
| Forge | 模组服 | Forge promotions | 安装器 `--installServer`（校验+重试 3 次）|
| NeoForge | 模组服 | NeoForge Maven | 安装器 `--installServer`（需系统代理）|
| Mohist | 混合服 | api.mohistmc.com | 构建 jar（校验 sha256）|
| Taiyitist | 混合服 | GitHub Releases | release jar |
| Velocity / Waterfall | 群组代理 | PaperMC Fill v3 | 构建 jar；自动生成 `velocity.toml` / `config.yml` |

---

## HTTP API（本地，`http://127.0.0.1:45810`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/meta` | 应用信息、核心列表、配置 |
| GET | `/api/cores/:id/versions` | 某核心可用版本（`?snapshots=1` 含快照）|
| GET | `/api/servers` | 服务器列表 |
| POST | `/api/servers` | 新建（返回 taskId）|
| POST | `/api/servers/:id/start`·`/stop`·`/restart`·`/kill` | 启停 |
| GET | `/api/servers/:id/logs` | 日志（`?since=时间戳`）|
| POST | `/api/servers/:id/command` | 发命令 `{command}` |
| GET | `/api/servers/:id/players` | 在线玩家（`?refresh=1`）|
| GET | `/api/servers/:id/players/:name` | 玩家详情 |
| POST | `/api/servers/:id/players/:name/:action` | op/deop/kick/ban/whitelist_add/… |
| GET/PUT | `/api/servers/:id/properties` | server.properties |
| GET/POST | `/api/servers/:id/backups` | 备份列表 / 创建备份 |
| GET | `/api/events` | SSE：实时日志与事件流 |

---

## 已知限制

- **NeoForge** 的 Maven 站（`maven.neoforged.net`）在部分网络下直连会超时，需系统代理；Mooncarft 会自动读取 Windows 代理设置。
- **Mohist** 的可用构建较少，个别版本可能因上游暂无构建而安装失败（版本列表只列出确有构建的版本）。
- **Taiyitist** 官方站点已下线，改用其 GitHub Releases（`Teneted/Taiyitist`）。
- 群组代理（Velocity/Waterfall）不产生世界与玩家 RCON 数据，其详情页以代理配置为主。
- 本工具面向 Windows。

---

## 技术栈

Node.js + Express（后端，无框架前端）。HTTP 使用 npm `undici`（支持系统代理），下载带换源/重试/哈希校验，`adm-zip` 打包备份，`iconv-lite` 处理 GBK 日志。前端为原生 JS + CSS，SSE 做实时推送。

---

## 实测验证（真机跑过）

本工具在本机做过端到端验证，不是纸面功能：

- **核心下载 + 启动**：`Paper 1.20.1`、`Vanilla 1.21.10`、`Fabric 1.20.1`（直连 launch jar）、`Velocity 3.5.1`（自动生成 `velocity.toml`）均真实下载、安装、启动到 `Done (...)`，日志/进度实时推送。
- **12 种核心版本清单**：全部能读取（Vanilla 103 / Paper 55 / Forge 72 / NeoForge 16 / Purpur 41 / Leaves 18 / Folia 13 / Fabric 48 / Mohist / Taiyitist / Velocity 13 / Waterfall 11），含 `26.x` 这类按年份编号的版本。
- **RCON**：`/list`、`/tps`、`/gamemode`、白名单增删、优雅 `/stop` 均验证通过；TPS 解析正确。
- **玩家详情解析**：用模拟 RCON 返回真实风格响应，坐标/维度/血量/饥饿/等级/游戏模式全部解析正确。
- **备份 / 还原**：运行中备份（先 `save-all flush`、跳过 `session.lock`）生成 6.9MB、含 `level.dat` 与 region 的合法 zip；还原前自动留恢复点，还原成功。
- **UI**：用 Edge 无头浏览器在 1440×900 下实拍所有页面，无任何 JS 报错；新建向导四步交互（12 核心 → 版本列表 → 配置 → 确认）在真实浏览器中点击验证通过。
- **离线 UUID**：生成算法与 Java `UUID.nameUUIDFromBytes("OfflinePlayer:"+name)` 一致（如 Notch = `b50ad385-829d-3141-a216-7e7d7539ba7f`）。
- **Java 自动下载**：Temurin JRE 下载 + 解压 + 识别 `java.exe` 全流程验证通过（`data/java/jre-21`）。

> 注：`Mohist` / `Taiyitist` / `Forge` / `NeoForge` 的下载与安装器参数均按官方接口与字节码核对实现；由于部分上游站点在网络环境下的可用性限制（需代理/构建缺失），其"完整安装到启动"取决于当时网络，代码路径与其余核心一致。
