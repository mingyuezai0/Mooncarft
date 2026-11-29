// Mooncarft 前端主程序（自包含：列表 / 详情 / 控制台 / 玩家 / 设置 / 任务 / 联机 / 向导）
(function () {
  const A = window.MC;
  const { api, icon, esc, toast } = A;

  const state = {
    meta: null, servers: [], tasks: [],
    view: { name: 'servers', id: null, tab: 'overview' },
    events: null, logs: {}, live: {}, versionsCache: {},
    selectedPlayer: null, detailTab: 'overview',
  };
  window.MC.state = state;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const main = () => $('#main');
  const coreOf = (id) => (state.meta.cores || []).find(c => c.id === id) || {};

  // 把配置文件里的英文值翻成中文展示（保留原值提交）
  const COPY_OPTION = {
    gamemode: { survival: '生存', creative: '创造', adventure: '冒险', spectator: '旁观' },
    difficulty: { peaceful: '和平', easy: '简单', normal: '普通', hard: '困难' },
  };
  const copyOptionLabel = (key, val) => (COPY_OPTION[key] && COPY_OPTION[key][val]) || val;

  // ==================== 导航 / 路由 ====================
  const NAV = [
    { key: 'servers', label: '服务器', icon: 'grass_block', badge: () => state.servers.length || '' },
    { key: 'new', label: '新建服务器', icon: 'crafting_table' },
    { key: 'tasks', label: '后台任务', icon: 'clock', badge: () => state.tasks.filter(t => t.status === 'running').length || '' },
    { key: 'connect', label: '内网穿透', icon: 'ender_pearl' },
  ];

  function renderSidebar() {
    $('#nav').innerHTML = NAV.map(n => {
      const b = n.badge ? n.badge() : '';
      return `<div class="nav-item ${state.view.name === n.key ? 'active' : ''}" data-nav="${n.key}">
        ${icon(n.icon, 'sm')}<span>${n.label}</span>${b ? `<span class="nav-badge">${b}</span>` : ''}</div>`;
    }).join('');
    $('#nav-foot').innerHTML = `<div class="nav-item ${state.view.name === 'settings' ? 'active' : ''}" data-nav="settings">${icon('comparator', 'sm')}<span>设置</span></div>`;
    $$('.nav-item').forEach(el => el.onclick = () => nav(el.dataset.nav));
  }
  function nav(key) { if (key === 'new') { openNewServer(); return; } location.hash = '#/' + key; }
  function router() {
    const hash = location.hash.replace(/^#\/?/, '') || 'servers';
    const parts = hash.split('/');
    state.view = { name: parts[0], id: parts[1] || null, tab: parts[2] || 'overview' };
    renderSidebar();
    const v = state.view.name;
    if (v === 'server') renderDetail(state.view.id, parts[2] || 'overview');
    else if (v === 'tasks') renderTasks();
    else if (v === 'connect') renderConnect();
    else if (v === 'settings') renderGlobalSettings();
    else renderServers();
  }

  // ==================== 服务器列表 ====================
  async function loadServers() { state.servers = await api('GET', '/servers'); renderSidebar(); if (state.view.name === 'servers') renderServers(); }

  function onlineCountOf(s) { return s.onlinePlayers != null ? s.onlinePlayers : (state.live[s.id] && state.live[s.id].players ? state.live[s.id].players.length : 0); }

  // 服务器连接地址：局域网 IP + 端口；群组代理没有端口概念
  function serverAddress(s) {
    const core = coreOf(s.core);
    if (core.isProxy) return (state.meta.localIP || '127.0.0.1') + ':' + (s.port || '—');
    return (state.meta.localIP || '127.0.0.1') + ':' + (s.port || '25565');
  }
  function copyLabel(s) {
    const core = coreOf(s.core);
    return core.isProxy ? '复制代理地址' : '复制服务器 IP';
  }

  function serverCard(s) {
    const core = coreOf(s.core);
    const running = s.status === 'online' || s.status === 'running';
    const starting = s.status === 'starting';
    const maxp = s.maxPlayers || 20;
    const oc = onlineCountOf(s);
    const isProxy = core.isProxy;
    const segs = []; for (let i = 0; i < 20; i++) segs.push(`<span class="seg ${i < oc ? 'on' : ''}"></span>`);
    let barHtml;
    if (starting) {
      const p = 60;
      barHtml = `<div class="pbar"><span class="pl">${icon('clock', 'sm')}启动中</span><span class="track" style="background:repeating-linear-gradient(90deg,var(--amber) 0 6%,transparent 6% 10%)"></span><span class="rt">…</span></div>`;
    } else if (running) {
      barHtml = `<div class="pbar"><span class="pl">${icon('zombie', 'sm')}<b>${oc}</b>/${maxp}</span><span class="track">${segs.join('')}</span><span class="rt">${A.fmtUptime(s.startedAt)}</span></div>`;
    } else {
      barHtml = `<div class="pbar"><span class="pl">${icon('zombie', 'sm')}玩家</span><span class="track">${segs.join('')}</span><span class="rt">离线</span></div>`;
    }
    const motd = s.motd || core.desc || '';
    return `<div class="server-card" data-sid="${s.id}">
      <div class="sc-top"><div class="sc-icon">${icon(core.icon || 'grass_block')}</div>
        <div class="sc-head"><div class="sc-name">${esc(s.name)}</div><div class="sc-type">${isProxy ? '群组代理' : '游戏服务器'}</div></div>
        ${A.statusChip(s.status)}</div>
      <div class="tags">
        <span class="tag"><span class="sw" style="background:${core.accent || '#888'}"></span>${esc(core.name || s.core)}</span>
        <span class="tag">MC ${esc(s.mcVersion || '')}</span>
        ${s.modLoaderVersion ? `<span class="tag">${esc(s.modLoaderVersion)}</span>` : ''}
        ${isProxy ? `<span class="tag">代理端</span>` : ''}
      </div>
      <div class="meta-row">${isProxy ? '' : `<span><span class="k">端口</span> :${esc(s.port || '—')}</span>`}
        <span><span class="k">内存</span> <b>${A.fmtMem(s.memory)}</b></span>
        <span><span class="k">Java</span> ${esc(s.javaMajor || '—')}</span></div>
      ${barHtml}
      <div class="sc-motd-row">
        <span class="motd-ico">${icon('oak_sign', 'sm')}</span>
        <div class="motd ${starting ? 'amber' : ''}" title="${esc(motd || '')}">${esc(motd || '—')}</div>
        <button class="copy-ip" data-copy="${esc(serverAddress(s))}" title="${copyLabel(s)}" aria-label="${copyLabel(s)}">${icon('paper', 'sm')}<span>复制 IP</span></button>
      </div>
      <div class="sc-actions">
        ${running || starting
          ? `<button class="btn-stop" data-act="stop" data-sid="${s.id}"><span class="ic">■</span> 停止</button>`
          : `<button class="btn-play" data-act="start" data-sid="${s.id}"><span class="ic">▶</span> 启动</button>`}
        <button class="btn-ghost" data-act="manage" data-sid="${s.id}">管理</button>
        <div class="grow"></div>
        <button class="dots-btn" data-act="menu" data-sid="${s.id}">⋯</button>
      </div></div>`;
  }

  function renderServers() {
    const total = state.servers.length;
    const running = state.servers.filter(s => ['online', 'running', 'starting'].includes(s.status)).length;
    const online = state.servers.reduce((a, s) => a + onlineCountOf(s), 0);
    main().innerHTML = `<div class="page">
      <div class="stat-line"><span>${icon('grass_block', 'sm')}</span><span>共 <b>${total}</b> 台</span><span class="sep">·</span><span>运行中 <span class="s-green">${running}</span></span><span class="sep">·</span><span>在线 <b>${online}</b> 人</span></div>
      <div class="header-row"><div><div class="page-title">服务器</div></div><div class="spacer"></div>
        <button class="btn primary" id="btn-new">${icon('crafting_table', 'sm')} 新建服务器</button></div>
      <div class="toolbar"><div class="search-wrap">${icon('compass')}<input class="input" id="srv-search" placeholder="搜索服务器名称" /></div>
        <div class="spacer"></div>
        <select class="select" id="srv-sort"><option value="recent">排序：最近创建</option><option value="name">排序：名称</option><option value="status">排序：运行状态</option></select></div>
      <div id="srv-list"></div></div>`;
    $('#btn-new').onclick = openNewServer;
    let q = '';
    const doFilter = () => {
      const list = state.servers.filter(s => !q || s.name.toLowerCase().includes(q.toLowerCase()));
      $('#srv-list').innerHTML = list.length ? `<div class="server-grid">${list.map(serverCard).join('')}</div>` : emptyServers();
      bindServerCards();
    };
    $('#srv-search').oninput = A.debounce(e => { q = e.target.value; doFilter(); }, 150);
    $('#srv-sort').onchange = e => {
      const v = e.target.value;
      if (v === 'name') state.servers.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
      else if (v === 'status') state.servers.sort((a, b) => (['online', 'starting'].includes(b.status)) - (['online', 'starting'].includes(a.status)));
      else state.servers.sort((a, b) => b.createdAt - a.createdAt);
      doFilter();
    };
    doFilter();
  }
  function emptyServers() {
    return `<div class="card empty">${icon('grass_block')}<h3>还没有服务器</h3><p>点击「新建服务器」，选择核心和版本，一键建好并启动。</p><button class="btn primary" id="btn-new2">${icon('crafting_table', 'sm')} 新建服务器</button></div>`;
  }
  function bindServerCards() {
    $$('[data-act]').forEach(b => {
      b.onclick = async e => {
        e.stopPropagation();
        const act = b.dataset.act, sid = b.dataset.sid;
        if (act === 'start') await doStart(sid);
        else if (act === 'stop') await doStop(sid);
        else if (act === 'manage') location.hash = `#/server/${sid}`;
        else if (act === 'menu') openCardMenu(sid, b);
      };
    });
    $$('.server-card').forEach(c => c.onclick = () => location.hash = `#/server/${c.dataset.sid}`);
    $$('[data-copy]').forEach(b => b.onclick = e => { e.stopPropagation(); A.copyWithFeedback(b.dataset.copy, b); });
    const n2 = $('#btn-new2'); if (n2) n2.onclick = openNewServer;
  }
  async function doStart(sid) {
    try { toast('正在启动服务器…'); await api('POST', `/servers/${sid}/start`); const s = state.servers.find(x => x.id === sid); if (s) s.status = 'starting'; refreshCard(sid); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function doStop(sid) {
    try { toast('正在停止服务器…'); await api('POST', `/servers/${sid}/stop`); } catch (e) { toast(e.message, 'error'); }
  }
  function refreshCard(sid) {
    const s = state.servers.find(x => x.id === sid); if (!s) return;
    api('GET', `/servers/${sid}`).then(fresh => {
      Object.assign(s, fresh);
      if (state.view.name === 'servers') { const c = $(`.server-card[data-sid="${sid}"]`); if (c) { c.replaceWith(A.el(serverCard(s))); bindServerCards(); } }
    });
  }
  function openCardMenu(sid, anchor) {
    showMenu(anchor, [
      { label: '打开管理', icon: 'comparator', fn: () => location.hash = `#/server/${sid}` },
      { label: '重启', icon: 'redstone', fn: async () => { await api('POST', `/servers/${sid}/restart`); toast('正在重启'); } },
      { label: '强制结束进程', icon: 'barrier', fn: async () => { await api('POST', `/servers/${sid}/kill`); refreshCard(sid); } },
      { sep: true },
      { label: '删除服务器', icon: 'lava_bucket', danger: true, fn: () => confirmDelete(sid) },
    ]);
  }
  function confirmDelete(sid) {
    const s = state.servers.find(x => x.id === sid);
    openModal({
      title: '删除服务器', icon: 'lava_bucket',
      body: `<p>确定删除「<b>${esc(s.name)}</b>」吗？</p><label class="flex mt16" style="gap:8px"><input type="checkbox" id="del-files"> 同时删除服务器文件夹（世界、模组等）</label><p class="tiny mt8">不勾选则只从列表移除，文件夹保留，以后可再次接管。</p>`,
      footer: [{ label: '取消', cls: 'ghost' }, { label: '删除', cls: 'danger', fn: async () => { const keep = !$('#del-files').checked; await api('DELETE', `/servers/${sid}?keep=${keep ? 1 : 0}`); await loadServers(); toast('已删除'); } }],
    });
  }

  // ==================== 通用：菜单 / 模态 ====================
  function showMenu(anchor, items) {
    $$('.ctx-menu').forEach(m => m.remove());
    const r = anchor.getBoundingClientRect();
    const menu = A.el(`<div class="ctx-menu"></div>`);
    menu.style.cssText += `position:fixed;z-index:250;top:${r.bottom + 6}px;left:${Math.max(8, r.right - 200)}px;background:var(--card);border:1px solid var(--border-strong);border-radius:11px;box-shadow:var(--shadow-lg);padding:6px;min-width:190px`;
    items.forEach(it => {
      if (it.sep) { menu.appendChild(A.el(`<div style="height:1px;background:var(--border);margin:5px 4px"></div>`)); return; }
      const el = A.el(`<div style="display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:8px;cursor:pointer;font-size:13.5px;font-weight:500;${it.danger ? 'color:var(--red)' : ''}">${it.icon ? icon(it.icon, 'sm') : ''}${esc(it.label)}</div>`);
      el.onmouseenter = () => el.style.background = it.danger ? 'var(--red-soft)' : 'var(--panel)';
      el.onmouseleave = () => el.style.background = 'transparent';
      el.onclick = () => { menu.remove(); it.fn && it.fn(); };
      menu.appendChild(el);
    });
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener('click', function h() { menu.remove(); document.removeEventListener('click', h); }, { once: true }), 0);
  }
  function openModal({ title, icon: ic, body, footer, wide, onMount }) {
    const overlay = A.el(`<div class="overlay"></div>`);
    const modal = A.el(`<div class="modal ${wide ? 'wide' : ''}"><div class="modal-head">${ic ? icon(ic) : ''}<h2>${esc(title)}</h2><button class="close-x">✕</button></div><div class="modal-body">${body}</div>${footer ? `<div class="modal-foot"></div>` : ''}</div>`);
    overlay.appendChild(modal); $('#modal-root').appendChild(overlay);
    const close = () => overlay.remove();
    modal.querySelector('.close-x').onclick = close;
    overlay.onclick = e => { if (e.target === overlay) close(); };
    if (footer) { const foot = modal.querySelector('.modal-foot'); footer.forEach(b => { const btn = A.el(`<button class="btn ${b.cls || ''}">${esc(b.label)}</button>`); btn.onclick = () => { const r = b.fn && b.fn(close); if (b.close !== false && r !== false) close(); }; foot.appendChild(btn); }); }
    if (onMount) onMount(modal, close);
    return { modal, close, overlay };
  }

  // ==================== 新建服务器向导 ====================
  function openNewServer() {
    let step = 1;
    const draft = { name: '', core: null, mcVersion: null, memory: 4096, onlineMode: false, motd: '', javaMajor: null, port: null };
    const cores = state.meta.cores || [];
    const groups = [...new Set(cores.map(c => c.group))];
    const { modal } = openModal({ title: '新建服务器', icon: 'crafting_table', wide: true, body: `<div id="ns-body"></div>`, footer: [] });
    renderStep();

    function stepDots() {
      return `<div class="flex mb16" style="gap:18px;font-size:12px;color:var(--text-3)">${['选择核心', '选择版本', '配置', '确认'].map((t, i) => `<div class="flex" style="gap:6px"><span style="width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;${step > i + 1 ? 'background:var(--green);color:#fff' : step === i + 1 ? 'background:var(--green-soft);color:var(--green-text)' : 'background:var(--panel)'}">${i + 1}</span>${t}</div>`).join('')}</div>`;
    }
    function renderStep() {
      const body = modal.querySelector('#ns-body'); const foot = modal.querySelector('.modal-foot');
      body.innerHTML = stepDots() + `<div id="ns-step"></div>`; foot.innerHTML = '';
      const back = A.el(`<button class="btn ghost">${step > 1 ? '上一步' : '取消'}</button>`);
      back.onclick = () => { if (step === 1) modal.remove(); else { step--; renderStep(); } };
      foot.appendChild(back); foot.appendChild(A.el(`<div style="flex:1"></div>`));
      if (step < 4) {
        const next = A.el(`<button class="btn primary">下一步</button>`);
        next.onclick = () => { if (step === 1 && !draft.core) return toast('请选择核心', 'warn'); if (step === 2 && !draft.mcVersion) return toast('请选择版本', 'warn'); step++; renderStep(); };
        foot.appendChild(next);
      } else {
        const create = A.el(`<button class="btn primary">${icon('crafting_table', 'sm')} 创建并安装</button>`);
        create.onclick = async () => {
          if (!draft.name.trim()) draft.name = (coreOf(draft.core).name || draft.core) + ' ' + draft.mcVersion;
          modal.remove();
          try { const r = await api('POST', '/servers', draft); watchTask(r.taskId, 'create'); }
          catch (e) { toast(e.message, 'error'); }
        };
        foot.appendChild(create);
      }
      const target = body.querySelector('#ns-step');
      if (step === 1) renderCorePick(target);
      else if (step === 2) renderVersionPick(target);
      else if (step === 3) renderConfig(target);
      else renderConfirm(target);
    }
    function renderCorePick(target) {
      target.innerHTML = groups.map(g => {
        const items = cores.filter(c => c.group === g);
        return `<div class="group-label">${g}</div><div class="core-grid">${items.map(c => `<div class="core-opt ${draft.core === c.id ? 'sel' : ''}" data-core="${c.id}">${icon(c.icon)}<div><div class="co-name">${esc(c.name)}</div><div class="co-sub">${esc(c.desc)}</div></div></div>`).join('')}</div>`;
      }).join('');
      $$('.core-opt', target).forEach(el => el.onclick = () => { draft.core = el.dataset.core; draft.mcVersion = null; $$('.core-opt', target).forEach(x => x.classList.toggle('sel', x.dataset.core === draft.core)); });
    }
    async function renderVersionPick(target) {
      const core = coreOf(draft.core);
      target.innerHTML = `<div class="flex mb8"><b>${esc(core.name)}</b><span class="tiny">支持的 Minecraft 版本（来自官方清单）</span><div style="flex:1"></div><label class="flex tiny" style="gap:6px"><input type="checkbox" id="snap"> 显示快照</label></div><input class="input version-search" id="ver-search" placeholder="搜索版本…"><div class="version-list" id="ver-list"><div class="flex" style="padding:20px;justify-content:center"><span class="spin"></span> 读取版本列表…</div></div>`;
      const load = async (snap) => {
        let list;
        try { list = await api('GET', `/cores/${draft.core}/versions${snap ? '?snapshots=1' : ''}`); }
        catch (e) { target.querySelector('#ver-list').innerHTML = `<div style="padding:16px;color:var(--red)">${esc(e.message)}</div>`; return; }
        const draw = q => {
          const filtered = list.filter(v => !q || v.id.toLowerCase().includes(q.toLowerCase())).slice(0, 300);
          target.querySelector('#ver-list').innerHTML = filtered.length ? filtered.map(v => `<div class="version-row ${draft.mcVersion === v.id ? 'sel' : ''}" data-ver="${esc(v.id)}"><span class="vr-id">${esc(v.id)}</span>${v.proxy ? '' : `<span class="vr-java">Java ${v.java}</span>`}</div>`).join('') : `<div style="padding:16px;color:var(--text-3)">没有匹配的版本</div>`;
          $$('.version-row', target).forEach(el => el.onclick = () => { draft.mcVersion = el.dataset.ver; draft.javaMajor = (list.find(v => v.id === draft.mcVersion) || {}).java || null; $$('.version-row', target).forEach(x => x.classList.toggle('sel', x.dataset.ver === draft.mcVersion)); });
        };
        draw('');
        target.querySelector('#ver-search').oninput = A.debounce(e => draw(e.target.value), 120);
      };
      load(false);
      const snap = target.querySelector('#snap'); if (snap) snap.onchange = e => load(e.target.checked);
    }
    function renderConfig(target) {
      const core = coreOf(draft.core);
      target.innerHTML = `<div class="field"><label>服务器名称</label><input class="input" id="cfg-name" placeholder="例如：生存服 · 朋友" value="${esc(draft.name)}"></div>
        <div class="row2"><div class="field"><label>内存分配（MB）</label><input class="input" type="number" id="cfg-mem" value="${draft.memory}" min="512" step="512"></div><div class="field"><label>端口</label><input class="input" type="number" id="cfg-port" placeholder="自动分配" value="${draft.port || ''}"></div></div>
        <div class="field"><label>MOTD（服务器简介）</label><input class="input" id="cfg-motd" placeholder="A Mooncarft Server" value="${esc(draft.motd)}"></div>
        <div class="field"><label>正版验证</label><select class="select" id="cfg-online"><option value="0">离线模式（无需正版，朋友随便进）</option><option value="1">正版验证（仅正版账号）</option></select></div>
        <div class="banner info mt8">${icon('clock')}<div><b>Java 运行环境</b>将自动选择 Java ${draft.javaMajor || core.java || ''}：系统已有合适的就直接用，没有就下载一份只给 Mooncarft 用的。</div></div>`;
      target.querySelector('#cfg-online').value = draft.onlineMode ? '1' : '0';
      target.querySelector('#cfg-name').oninput = e => draft.name = e.target.value;
      target.querySelector('#cfg-mem').oninput = e => draft.memory = parseInt(e.target.value) || 4096;
      target.querySelector('#cfg-port').oninput = e => draft.port = e.target.value ? parseInt(e.target.value) : null;
      target.querySelector('#cfg-motd').oninput = e => draft.motd = e.target.value;
      target.querySelector('#cfg-online').onchange = e => draft.onlineMode = e.target.value === '1';
    }
    function renderConfirm(target) {
      const core = coreOf(draft.core);
      target.innerHTML = `<div class="list-card" style="padding:18px 20px"><div class="flex mb16"><div class="sc-icon">${icon(core.icon || 'grass_block')}</div><div><div style="font-size:18px;font-weight:800">${esc(draft.name || '未命名服务器')}</div><div class="tiny">${esc(core.name)} · MC ${esc(draft.mcVersion)}</div></div></div>
        <div class="kv-grid"><div class="kv"><span class="k">${icon('grass_block', 'sm')}核心</span><span class="v">${esc(core.name)}</span></div><div class="kv"><span class="k">${icon('paper', 'sm')}版本</span><span class="v">MC ${esc(draft.mcVersion)}</span></div><div class="kv"><span class="k">${icon('emerald', 'sm')}内存</span><span class="v">${A.fmtMem(draft.memory)}</span></div><div class="kv"><span class="k">${icon('clock', 'sm')}Java</span><span class="v">${draft.javaMajor || core.java || '自动'}</span></div><div class="kv"><span class="k">${icon('compass', 'sm')}端口</span><span class="v">${draft.port || '自动分配'}</span></div><div class="kv"><span class="k">${icon('name_tag', 'sm')}正版</span><span class="v">${draft.onlineMode ? '需要' : '离线模式'}</span></div></div>
        <div class="banner info">${icon('writable_book')}<div>创建时会自动下载服务端核心并校验文件完整性；一个源失败会换下一个源，最多重试 3 轮。</div></div></div>`;
    }
  }

  // ==================== 任务监视弹窗 ====================
  function watchTask(taskId, kind) {
    const overlay = A.el(`<div class="overlay"></div>`);
    const modal = A.el(`<div class="modal" style="max-width:540px"><div class="modal-head">${icon(kind === 'create' ? 'crafting_table' : 'clock')}<h2>${kind === 'create' ? '正在创建服务器' : '处理中'}</h2></div>
      <div class="modal-body"><div class="flex mb8"><span class="spin" id="wt-spin"></span><span id="wt-detail" style="font-weight:600">准备中…</span></div><div class="progress"><div id="wt-bar" style="width:0%"></div></div><div class="console-log" id="wt-log" style="height:210px;margin-top:14px;border-radius:9px;background:#14140F;padding:10px 12px;font-family:var(--mono);font-size:12px"></div></div>
      <div class="modal-foot"><button class="btn primary" id="wt-done" disabled>完成</button></div></div>`);
    overlay.appendChild(modal); $('#modal-root').appendChild(overlay);
    const doneBtn = modal.querySelector('#wt-done');
    doneBtn.onclick = () => { overlay.remove(); loadServers(); if (kind === 'create') location.hash = '#/servers'; };
    const poll = async () => {
      let t; try { t = await api('GET', `/tasks/${taskId}`); } catch { return; }
      modal.querySelector('#wt-bar').style.width = (t.progress || 0) + '%';
      modal.querySelector('#wt-detail').textContent = t.detail || (t.status === 'done' ? '完成' : '处理中…');
      const logEl = modal.querySelector('#wt-log');
      logEl.innerHTML = (t.logs || []).map(l => `<div style="color:${/错误|失败|error/i.test(l.line) ? '#E86A5A' : '#C8C8B8'}">${esc(l.line)}</div>`).join('');
      logEl.scrollTop = logEl.scrollHeight;
      if (t.status === 'done' || t.status === 'error') {
        clearInterval(iv);
        modal.querySelector('#wt-spin').style.display = 'none';
        doneBtn.disabled = false;
        if (t.status === 'error') { modal.querySelector('#wt-detail').innerHTML = `<span style="color:var(--red)">失败：${esc(t.error || '')}</span>`; doneBtn.className = 'btn'; doneBtn.textContent = '关闭'; }
        else { modal.querySelector('#wt-detail').innerHTML = `<span style="color:var(--green-text)">✓ 完成！</span>`; }
      }
    };
    const iv = setInterval(poll, 900); poll();
  }

  // ==================== 服务器详情 ====================
  let currentDetailTab = 'overview';
  let consolePoller = null;
  async function renderDetail(id, tab) {
    const s = await api('GET', `/servers/${id}`).catch(() => null);
    if (!s) { location.hash = '#/servers'; return; }
    currentDetailTab = tab || 'overview';
    state.detailTab = currentDetailTab;
    if (consolePoller) { clearInterval(consolePoller); consolePoller = null; }
    const core = coreOf(s.core);
    const running = ['online', 'running'].includes(s.status);
    main().innerHTML = `<div class="page">
      <div class="detail-head"><div class="sc-icon">${icon(core.icon || 'grass_block')}</div>
        <div><div class="dh-name">${esc(s.name)}</div><div class="tiny">${esc(core.name)} · MC ${esc(s.mcVersion)} ${s.modLoaderVersion ? '· ' + esc(s.modLoaderVersion) : ''}</div></div>
        <div class="dh-actions">${A.statusChip(s.status)}<button class="btn" id="dh-edit">${icon('comparator', 'sm')} 设置</button>
          ${running ? `<button class="btn-stop" id="dh-toggle"><span class="ic">■</span> 停止</button>` : `<button class="btn-play" id="dh-toggle"><span class="ic">▶</span> 启动</button>`}
          <button class="btn ghost icon" id="dh-menu">⋯</button></div></div>
      <div class="tabs">${[['overview', '概览', 'map'], ['console', '控制台', 'command_block'], ['players', '玩家', 'zombie'], ['settings', '设置', 'comparator'], ['backups', '世界与备份', 'chest']].map(([k, l, ic]) => `<div class="tab ${currentDetailTab === k ? 'active' : ''}" data-tab="${k}">${icon(ic, 'sm')}${l}</div>`).join('')}</div>
      <div id="detail-body"></div></div>`;
    $('#dh-edit').onclick = () => location.hash = `#/server/${id}/settings`;
    $('#dh-toggle').onclick = () => { const isRun = ['online', 'running', 'starting'].includes(s.status); isRun ? doStop(id) : doStart(id); setTimeout(() => renderDetail(id, currentDetailTab), 600); };
    $('#dh-menu').onclick = e => showMenu(e.currentTarget, [
      { label: '重启服务器', icon: 'redstone', fn: async () => { await api('POST', `/servers/${id}/restart`); renderDetail(id, currentDetailTab); } },
      { label: '强制结束', icon: 'barrier', fn: async () => { await api('POST', `/servers/${id}/kill`); renderDetail(id, currentDetailTab); } },
      { sep: true }, { label: '删除服务器', icon: 'lava_bucket', danger: true, fn: () => confirmDeleteInDetail(id) },
    ]);
    $$('.tab').forEach(t => t.onclick = () => { location.hash = `#/server/${id}/${t.dataset.tab}`; });
    const body = $('#detail-body');
    if (currentDetailTab === 'overview' || currentDetailTab === 'tasks') renderOverview(body, s);
    else if (currentDetailTab === 'console') renderConsole(body, s);
    else if (currentDetailTab === 'players') renderPlayers(body, s);
    else if (currentDetailTab === 'settings') renderServerSettings(body, s);
    else if (currentDetailTab === 'backups') renderBackups(body, s);
  }
  function confirmDeleteInDetail(id) {
    const s = state.servers.find(x => x.id === id) || { name: id };
    openModal({ title: '删除服务器', icon: 'lava_bucket', body: `<p>确定删除「<b>${esc(s.name)}</b>」吗？</p><label class="flex mt16" style="gap:8px"><input type="checkbox" id="del-files2"> 同时删除服务器文件夹</label>`, footer: [{ label: '取消', cls: 'ghost' }, { label: '删除', cls: 'danger', fn: async () => { const keep = !$('#del-files2').checked; await api('DELETE', `/servers/${id}?keep=${keep ? 1 : 0}`); location.hash = '#/servers'; } }] });
  }

  async function renderOverview(body, s) {
    const live = state.live[s.id] || {};
    const running = ['online', 'running'].includes(s.status);
    const core = coreOf(s.core);
    const isProxy = core.isProxy;
    const oc = onlineCountOf(s);
    const tps = live.tps;
    const tpsStr = tps ? tps.m1.toFixed(1) : (running ? '—' : '离线');
    const addr = serverAddress(s);
    body.innerHTML = `<div class="stat-cards">
      <div class="stat-card"><div class="sc-label">${icon('zombie', 'sm')}在线玩家</div><div class="sc-val">${oc}<small> / ${s.maxPlayers || 20}</small></div></div>
      <div class="stat-card"><div class="sc-label">${icon('redstone', 'sm')}TPS</div><div class="sc-val" style="color:${tps && tps.m1 >= 18 ? 'var(--green-text)' : tps && tps.m1 < 15 ? 'var(--red)' : 'inherit'}">${tpsStr}</div></div>
      <div class="stat-card"><div class="sc-label">${icon('emerald', 'sm')}内存</div><div class="sc-val">${A.fmtMem(s.memory)}<small> 分配</small></div></div>
      <div class="stat-card"><div class="sc-label">${icon('clock', 'sm')}运行时长</div><div class="sc-val">${running ? A.fmtUptime(s.startedAt) : '未运行'}</div></div></div>

      <div class="info-grid">
        <div class="info-card">
          <div class="info-card-h">${icon('compass', 'sm')}连接信息</div>
          <div class="conn-row"><span class="conn-k">${isProxy ? '代理地址' : '连接地址'}</span><span class="conn-v mono" id="ov-addr">${esc(addr)}</span><button class="btn sm copy-inline" data-copy="${esc(addr)}">${icon('paper', 'sm')} 复制</button></div>
          <div class="kv"><span class="k">端口</span><span class="v mono">${esc(s.port || '—')}</span></div>
          <div class="kv"><span class="k">正版验证</span><span class="v">${s.onlineMode ? '开启' : '离线模式'}</span></div>
          <div class="kv"><span class="k">Java</span><span class="v">Java ${esc(s.javaMajor)}${s.javaHome ? '' : '（自动）'}</span></div>
          <div class="kv"><span class="k">自动重启</span><span class="v">${s.autoRestart ? '开启' : '关闭'}</span></div>
        </div>
        <div class="info-card">
          <div class="info-card-h">${icon('crafting_table', 'sm')}服务器配置</div>
          <div class="kv"><span class="k">核心</span><span class="v">${esc(core.name)}</span></div>
          <div class="kv"><span class="k">版本</span><span class="v">MC ${esc(s.mcVersion)}${s.modLoaderVersion ? ' · ' + esc(s.modLoaderVersion) : ''}</span></div>
          <div class="kv"><span class="k">介绍（MOTD）</span><span class="v conn-motd">${esc(s.motd || '—')}</span></div>
          <div class="kv"><span class="k">日志编码</span><span class="v">${esc((s.encoding || 'utf-8').toUpperCase())}</span></div>
          <div class="kv"><span class="k">启动文件</span><span class="v mono ellipsis" title="${esc((s.launchArgs || []).join(' '))}">${esc((s.launchArgs || []).join(' ') || '—')}</span></div>
        </div>
      </div>

      ${running ? `<div class="section-title" style="margin-top:18px">${icon('command_block', 'sm')}快捷操作</div><div class="flex wrap" style="gap:8px">
        <button class="btn sm" data-cmd="save-all">${icon('writable_book', 'sm')} 保存世界</button>
        <button class="btn sm" data-cmd="say 服务器将在 5 分钟后重启">${icon('bell', 'sm')} 广播通知</button>
        <button class="btn sm" data-cmd="weather clear">${icon('water_bucket', 'sm')} 晴天</button>
        <button class="btn sm" data-cmd="time set day">${icon('clock', 'sm')} 设为白天</button>
        <button class="btn sm" data-cmd="list">${icon('zombie', 'sm')} 玩家列表</button></div>` : `<div class="banner info mt16">${icon('clock')}<div><b>服务器未运行</b>点击右上角「启动」开始，启动后可在此查看实时数据。</div></div>`}`;
    $$('[data-cmd]', body).forEach(b => b.onclick = async () => { try { const r = await api('POST', `/servers/${s.id}/command`, { command: b.dataset.cmd }); toast('已发送：' + b.dataset.cmd); if (r.result) console.log(r.result); } catch (e) { toast(e.message, 'error'); } });
    $$('[data-copy]', body).forEach(b => b.onclick = () => A.copyWithFeedback(b.dataset.copy, b));
  }

  // 控制台
  function renderConsole(body, s) {
    body.innerHTML = `<div class="console-wrap"><div class="console-bar">
        <span class="flex" style="gap:6px">${A.statusChip(s.status)}</span>
        <span class="grow"></span>
        <label class="toggle" id="c-autoscroll">▼ 自动滚动</label>
        <label class="toggle" id="c-errors">只看警告/错误</label>
        <select class="select" id="c-encoding" style="height:26px;font-size:12px;padding:0 8px"><option value="utf-8">UTF-8</option><option value="gbk">GBK</option></select>
        <label class="toggle" id="c-clear">清空</label></div>
      <div class="console-log" id="c-log"></div>
      <div class="console-input"><span class="prompt">/</span><input id="c-cmd" placeholder="输入命令，回车发送…（如 help / list / gamemode creative 名字）" autocomplete="off"><button class="send" id="c-send">发送</button></div></div>`;
    const logEl = $('#c-log');
    const drawLog = (entries) => {
      logEl.innerHTML = entries.map(e => lineHtml(e)).join('');
      logEl.scrollTop = logEl.scrollHeight;
    };
    function lineHtml(e) {
      const t = new Date(e.t); const ts = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
      let cls = 'INFO';
      if (/WARN/i.test(e.line)) cls = 'WARN'; else if (/ERROR|Exception|Caused by/i.test(e.line) || e.stream === 'stderr') cls = 'ERROR';
      if (e.cmd) cls = 'cmd';
      // 服务器日志本身已带时间戳时，不再重复加
      const hasTs = /\[\d{2}:\d{2}:\d{2}/.test(e.line) || /^\d{2}:\d{2}:\d{2}/.test(e.line);
      return `<div class="ln ${cls}">${hasTs ? '' : `<span class="ts">${ts}</span>`}${esc(e.line)}</div>`;
    }
    // 拉取历史
    api('GET', `/servers/${s.id}/logs`).then(entries => {
      state.logs[s.id] = entries;
      applyFilter();
    });
    let onlyErr = false;
    function applyFilter() {
      let entries = state.logs[s.id] || [];
      if (onlyErr) entries = entries.filter(e => /WARN|ERROR|Exception|Caused by/i.test(e.line) || e.stream === 'stderr');
      drawLog(entries);
    }
    $('#c-errors').onclick = (ev) => { onlyErr = !onlyErr; ev.currentTarget.style.color = onlyErr ? '#E0B44A' : ''; applyFilter(); };
    $('#c-clear').onclick = async () => { await api('DELETE', `/servers/${s.id}/logs`); state.logs[s.id] = []; drawLog([]); };
    $('#c-encoding').onchange = async (e) => {
      try { await api('PATCH', `/servers/${s.id}`, { encoding: e.target.value }); toast('编码已切换为 ' + e.target.value.toUpperCase() + '（下次启动生效）'); } catch (err) { toast(err.message, 'error'); }
    };
    const send = async () => {
      const inp = $('#c-cmd'); const cmd = inp.value.trim(); if (!cmd) return; inp.value = '';
      // 本地回显
      (state.logs[s.id] = state.logs[s.id] || []).push({ t: Date.now(), line: '/ ' + cmd, cmd: true });
      applyFilter();
      try { const r = await api('POST', `/servers/${s.id}/command`, { command: cmd }); if (r.result) { (state.logs[s.id]).push({ t: Date.now(), line: String(r.result).trim() }); applyFilter(); } }
      catch (e) { (state.logs[s.id]).push({ t: Date.now(), line: '命令失败：' + e.message, stream: 'stderr' }); applyFilter(); }
    };
    $('#c-send').onclick = send;
    $('#c-cmd').onkeydown = e => { if (e.key === 'Enter') send(); };
    // 命令历史 + Tab 补全
    const history = []; let hi = -1;
    const inp = $('#c-cmd');
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') { if (inp.value.trim()) { history.push(inp.value.trim()); hi = history.length; } send(); }
      else if (e.key === 'ArrowUp') { if (hi > 0) { hi--; inp.value = history[hi]; } e.preventDefault(); }
      else if (e.key === 'ArrowDown') { if (hi < history.length - 1) { hi++; inp.value = history[hi]; } else { hi = history.length; inp.value = ''; } e.preventDefault(); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        const cmds = ['help', 'list', 'say ', 'gamemode ', 'tp ', 'give ', 'op ', 'deop ', 'kick ', 'ban ', 'whitelist ', 'stop', 'save-all', 'time set ', 'weather ', 'tps', 'seed'];
        const players = (state.live[s.id] && state.live[s.id].players) || [];
        const cur = inp.value.replace(/^\//, '');
        const pool = cur.includes(' ') ? players : cmds;
        const m = pool.filter(x => x.startsWith(cur));
        if (m.length === 1) inp.value = m[0];
        else if (m.length > 1) { (state.logs[s.id]).push({ t: Date.now(), line: '补全: ' + m.join('  ') }); applyFilter(); }
      }
    };
    // 实时追加由全局 SSE appendConsoleLine 处理
    A._console = { logEl, applyFilter, lineHtml, get onlyErr() { return onlyErr; } };
  }
  function appendConsoleLine(entry) {
    if (!A._console) return;
    const sid = state.view.id;
    if (A._console.onlyErr && !/WARN|ERROR|Exception|Caused by/i.test(entry.line) && entry.stream !== 'stderr') return;
    const div = A.el(A._console.lineHtml(entry));
    A._console.logEl.appendChild(div);
    A._console.logEl.scrollTop = A._console.logEl.scrollHeight;
  }

  // 玩家
  async function renderPlayers(body, s) {
    body.innerHTML = `<div class="seg-tabs mb16" id="p-tabs"><button data-pt="online" class="active">在线玩家</button><button data-pt="whitelist">白名单</button><button data-pt="ops">OP</button><button data-pt="banned">封禁</button></div><div id="p-panel"></div>`;
    $$('#p-tabs button').forEach(b => b.onclick = () => { $$('#p-tabs button').forEach(x => x.classList.remove('active')); b.classList.add('active'); renderPlayerPanel(s, b.dataset.pt); });
    renderPlayerPanel(s, 'online');
  }
  async function renderPlayerPanel(s, kind) {
    const panel = $('#p-panel'); if (!panel) return;
    if (kind === 'online') {
      panel.innerHTML = `<div class="player-grid"><div><div class="flex mb8"><b style="font-size:15px">在线玩家</b><div style="flex:1"></div><button class="btn sm" id="p-refresh">${icon('compass', 'sm')} 刷新</button></div><div class="player-list" id="p-list"><div class="tiny">加载中…</div></div></div><div id="p-detail"><div class="player-detail"><div class="empty" style="padding:50px 10px">${icon('zombie')}<h3>选择一位玩家</h3><p>点击左侧玩家查看详情</p></div></div></div></div>`;
      $('#p-refresh').onclick = () => loadPlayers(s.id);
      loadPlayers(s.id);
      return;
    }
    // 名单文件视图
    let data; try { data = await api('GET', `/servers/${s.id}/lists`); } catch (e) { panel.innerHTML = `<div class="tiny" style="color:var(--red)">${esc(e.message)}</div>`; return; }
    const map = {
      whitelist: { title: '白名单', icon: 'paper', list: data.whitelist, addLabel: '添加玩家到白名单', action: 'whitelist_add', remove: 'whitelist_remove', empty: '白名单为空。' },
      ops: { title: 'OP 管理员', icon: 'emerald', list: data.ops, addLabel: '添加 OP', action: 'op', remove: 'deop', empty: '还没有管理员。' },
      banned: { title: '封禁名单', icon: 'barrier', list: data.banned, addLabel: '封禁玩家', action: 'ban', remove: 'pardon', empty: '没有封禁记录。' },
    }[kind];
    const online = ['online', 'running'].includes(s.status);
    panel.innerHTML = `<div class="flex mb16"><b style="font-size:15px">${map.title}</b><span class="tiny">${online ? '（服务器运行中，改动即时生效）' : '（服务器关闭，直接改名单文件）'}</span><div style="flex:1"></div><button class="btn primary sm" id="list-add">${icon(map.icon, 'sm')} ${map.addLabel}</button></div><div class="list-card" id="list-body">${(map.list || []).length ? (map.list).map(p => `<div class="backup-row"><img class="avatar" src="${A.playerFace(p.name || p)}" style="width:34px;height:34px;border-radius:7px;image-rendering:pixelated"><div class="grow"><div class="bn">${esc(p.name || p)}</div><div class="bs">${p.uuid ? esc(p.uuid) : (p.reason ? '原因：' + esc(p.reason) : '')}</div></div><button class="btn sm danger" data-rm="${esc(p.name || p)}">移除</button></div>`).join('') : `<div class="empty" style="padding:40px">${icon(map.icon)}<h3>${map.empty}</h3></div>`}</div>`;
    $('#list-add').onclick = () => openModal({ title: map.addLabel, icon: map.icon, body: `<div class="field"><label>玩家名</label><input class="input" id="list-name" placeholder="输入玩家名"></div>`, footer: [{ label: '取消', cls: 'ghost' }, { label: '确定', cls: 'primary', fn: async () => { const name = $('#list-name').value.trim(); if (!name) return toast('请输入玩家名', 'warn'); try { await api('POST', `/servers/${s.id}/players/${encodeURIComponent(name)}/${map.action}`, {}); toast('操作成功'); renderPlayerPanel(s, kind); } catch (e) { toast(e.message, 'error'); } } }] });
    $$('[data-rm]', panel).forEach(b => b.onclick = async () => { try { await api('POST', `/servers/${s.id}/players/${encodeURIComponent(b.dataset.rm)}/${map.remove}`, {}); toast('已移除'); renderPlayerPanel(s, kind); } catch (e) { toast(e.message, 'error'); } });
  }
  async function loadPlayers(sid, keepSel) {
    let data;
    try { data = await api('GET', `/servers/${sid}/players?refresh=1`); } catch (e) { const l = $('#p-list'); if (l) l.innerHTML = `<div class="tiny" style="color:var(--red)">${esc(e.message)}</div>`; return; }
    const list = $('#p-list'); if (!list) return;
    const players = data.players || [];
    if (!data.online) { list.innerHTML = `<div class="tiny" style="padding:12px">服务器未运行，无法读取在线玩家。</div>`; return; }
    if (!players.length) { list.innerHTML = `<div class="tiny" style="padding:12px">当前没有玩家在线。</div>`; return; }
    list.innerHTML = players.map(p => `<div class="player-item ${state.selectedPlayer === p ? 'sel' : ''}" data-p="${esc(p)}"><img class="avatar" src="${A.playerFace(p)}"><div><div class="pi-name">${esc(p)}</div><div class="pi-sub">在线</div></div></div>`).join('');
    $$('.player-item', list).forEach(el => el.onclick = () => { state.selectedPlayer = el.dataset.p; $$('.player-item', list).forEach(x => x.classList.toggle('sel', x.dataset.p === state.selectedPlayer)); showPlayerDetail(sid, el.dataset.p); });
    if ((!state.selectedPlayer || !players.includes(state.selectedPlayer)) && players.length) { state.selectedPlayer = players[0]; showPlayerDetail(sid, players[0]); const first = $('.player-item', list); if (first) first.classList.add('sel'); }
  }
  async function showPlayerDetail(sid, name) {
    const box = $('#p-detail'); if (!box) return;
    box.innerHTML = `<div class="player-detail"><div class="flex" style="padding:20px"><span class="spin"></span> 读取玩家数据…</div></div>`;
    let d; try { d = await api('GET', `/servers/${sid}/players/${encodeURIComponent(name)}`); } catch (e) { box.innerHTML = `<div class="player-detail"><div class="tiny" style="color:var(--red)">${esc(e.message)}</div></div>`; return; }
    const pos = d.pos ? `X ${d.pos.x.toFixed(0)}, Y ${d.pos.y.toFixed(0)}, Z ${d.pos.z.toFixed(0)}` : '—';
    box.innerHTML = `<div class="player-detail">
      <div class="pd-head"><img class="avatar" src="${A.playerFace(name)}"><div><div class="pd-name">${esc(name)}</div>${d.uuid ? `<div class="pd-uuid">${esc(d.uuid)}</div>` : ''}</div></div>
      <div class="kv-grid">
        <div class="kv"><span class="k">${icon('compass', 'sm')}坐标</span><span class="v mono">${esc(pos)}</span></div>
        <div class="kv"><span class="k">${icon('map', 'sm')}维度</span><span class="v">${esc(dimName(d.dimension))}</span></div>
        <div class="kv"><span class="k">${icon('golden_apple', 'sm')}生命值</span><span class="v">${d.health != null ? d.health + ' ❤' : '—'}</span></div>
        <div class="kv"><span class="k">${icon('bread', 'sm')}饥饿值</span><span class="v">${d.food != null ? d.food : '—'}</span></div>
        <div class="kv"><span class="k">${icon('experience_bottle', 'sm')}等级</span><span class="v">${d.xpLevel != null ? d.xpLevel : '—'}</span></div>
        <div class="kv"><span class="k">${icon('diamond_sword', 'sm')}游戏模式</span><span class="v">${esc(d.gameMode || '—')}</span></div>
      </div>
      <div class="section-title" style="margin-top:6px">${icon('command_block', 'sm')}玩家操作</div>
      <div class="action-bar">
        <button class="btn sm" data-pa="op">${icon('emerald', 'sm')} 设为 OP</button>
        <button class="btn sm" data-pa="deop">取消 OP</button>
        <button class="btn sm" data-pa="gamemode" data-ex="creative">${icon('diamond_sword', 'sm')} 创造模式</button>
        <button class="btn sm" data-pa="gamemode" data-ex="survival">生存模式</button>
        <button class="btn sm" data-pa="whitelist_add">${icon('paper', 'sm')} 加入白名单</button>
        <button class="btn sm" data-pa="kick">${icon('oak_door', 'sm')} 踢出</button>
        <button class="btn sm danger" data-pa="ban">${icon('barrier', 'sm')} 封禁</button>
      </div></div>`;
    $$('[data-pa]', box).forEach(b => b.onclick = async () => {
      const act = b.dataset.pa;
      if (act === 'kick' || act === 'ban') {
        openModal({ title: act === 'ban' ? '封禁玩家' : '踢出玩家', icon: 'barrier', body: `<div class="field"><label>原因</label><input class="input" id="pa-reason" placeholder="可选"></div>`, footer: [{ label: '取消', cls: 'ghost' }, { label: '确定', cls: 'danger', fn: async () => { await api('POST', `/servers/${sid}/players/${encodeURIComponent(name)}/${act}`, { extra: $('#pa-reason').value }); toast('已' + (act === 'ban' ? '封禁' : '踢出')); loadPlayers(sid); } }] });
        return;
      }
      try { await api('POST', `/servers/${sid}/players/${encodeURIComponent(name)}/${act}`, { extra: b.dataset.ex }); toast('操作成功'); }
      catch (e) { toast(e.message, 'error'); }
    });
  }
  function dimName(d) { if (!d) return '—'; return ({ 'minecraft:overworld': '主世界', 'minecraft:the_nether': '下界', 'minecraft:the_end': '末地', overworld: '主世界', the_nether: '下界', the_end: '末地' })[d] || d; }

  // 服务器设置（server.properties）
  function renderServerSettings(body, s) {
    const GROUPS = [
      { key: 'basic', name: '基础', icon: 'grass_block', props: [['motd', '服务器介绍'], ['server-port', '端口'], ['online-mode', '正版验证', 'bool'], ['max-players', '最大玩家数'], ['gamemode', '默认游戏模式', 'select', ['survival', 'creative', 'adventure', 'spectator']], ['difficulty', '难度', 'select', ['peaceful', 'easy', 'normal', 'hard']], ['level-name', '世界名称'], ['level-seed', '世界种子'], ['view-distance', '视距'], ['simulation-distance', '模拟距离']] },
      { key: 'game', name: '游戏规则', icon: 'crafting_table', props: [['pvp', '允许 PVP', 'bool'], ['allow-flight', '允许飞行', 'bool'], ['allow-nether', '启用下界', 'bool'], ['spawn-animals', '生成动物', 'bool'], ['spawn-monsters', '生成怪物', 'bool'], ['generate-structures', '生成结构', 'bool'], ['enable-command-block', '启用命令方块', 'bool'], ['spawn-protection', '出生点保护半径'], ['max-world-size', '世界边界']] },
      { key: 'players', name: '玩家与名单', icon: 'zombie', props: [['white-list', '启用白名单', 'bool'], ['enforce-whitelist', '强制白名单', 'bool'], ['broadcast-console-to-ops', '向 OP 广播控制台', 'bool'], ['op-permission-level', 'OP 权限等级'], ['player-idle-timeout', '挂机踢出（分钟）']] },
      { key: 'network', name: '网络', icon: 'ender_pearl', props: [['server-ip', '服务器 IP'], ['network-compression-threshold', '网络压缩阈值'], ['prevent-proxy-connections', '阻止代理连接', 'bool'], ['enable-rcon', '启用 RCON', 'bool'], ['rcon.port', 'RCON 端口'], ['rcon.password', 'RCON 密码']] },
      { key: 'launch', name: '启动与内存', icon: 'emerald', launch: true },
      { key: 'all', name: '全部配置', icon: 'bookshelf', all: true },
    ];
    body.innerHTML = `<div class="settings-cols"><div class="settings-nav">${GROUPS.map((g, i) => `<button data-g="${g.key}" class="${i === 0 ? 'active' : ''}">${icon(g.icon, 'sm')}${g.name}</button>`).join('')}</div><div id="props-panel"></div></div>`;
    const panel = $('#props-panel');
    const load = async (gk) => {
      const all = await api('GET', `/servers/${s.id}/properties`);
      const g = GROUPS.find(x => x.key === gk);
      if (gk === 'launch') return renderLaunchPanel(panel, s);
      if (g.all) return renderAllProps(panel, s, all);
      panel.innerHTML = `<div class="props-grid">` + g.props.map(([k, label, type, opts]) => propRow(all.values, all.order, k, label, type, opts)).join('') + `</div>`;
      bindPropInputs(panel, s, all);
    };
    $$('.settings-nav button', body).forEach(b => b.onclick = () => { $$('.settings-nav button', body).forEach(x => x.classList.remove('active')); b.classList.add('active'); load(b.dataset.g); });
    load('basic');
  }
  function propRow(values, order, key, label, type, opts) {
    const val = values[key] != null ? values[key] : '';
    let ctrl;
    if (type === 'bool') ctrl = `<div class="switch ${String(val).toLowerCase() === 'true' ? 'on' : ''}" data-sw="${key}" data-val="${val}"></div>`;
    else if (type === 'select') ctrl = `<select class="select" data-prop="${key}">${opts.map(o => `<option value="${o}" ${val === o ? 'selected' : ''}>${copyOptionLabel(key, o)}</option>`).join('')}</select>`;
    else ctrl = `<input class="input" data-prop="${key}" value="${esc(val)}">`;
    const restart = ['server-port', 'online-mode', 'level-name', 'level-seed', 'view-distance', 'simulation-distance', 'max-players', 'server-ip', 'enable-rcon', 'rcon.port'].includes(key);
    return `<div class="prop-row"><div class="pr-info"><div class="pr-head"><span class="pr-name">${label}</span>${restart ? '<span class="badge-restart">需重启</span>' : ''}</div><span class="pr-key">${key}</span></div><div class="pr-ctrl">${ctrl}</div></div>`;
  }
  function bindPropInputs(panel, s, all) {
    const save = A.debounce(async () => {
      const values = {};
      $$('[data-prop]', panel).forEach(el => values[el.dataset.prop] = el.value);
      $$('[data-sw]', panel).forEach(el => values[el.dataset.sw] = el.classList.contains('on') ? 'true' : 'false');
      try { await api('PUT', `/servers/${s.id}/properties`, { values }); toast('配置已保存'); } catch (e) { toast(e.message, 'error'); }
    }, 500);
    $$('[data-prop]', panel).forEach(el => { el.oninput = save; el.onchange = save; });
    $$('[data-sw]', panel).forEach(el => el.onclick = () => { el.classList.toggle('on'); save(); });
  }
  function renderAllProps(panel, s, all) {
    panel.innerHTML = `<div class="flex mb8"><div class="search-wrap">${icon('compass')}<input class="input" id="allp-search" placeholder="搜索键或值…" style="width:320px"></div></div><div id="allp-list"></div>`;
    const draw = (q) => {
      const keys = (all.order && all.order.length ? all.order : Object.keys(all.values));
      const filtered = keys.filter(k => !q || k.toLowerCase().includes(q.toLowerCase()) || String(all.values[k]).toLowerCase().includes(q.toLowerCase()));
      $('#allp-list').innerHTML = `<div class="props-grid">${filtered.map(k => `<div class="prop-row"><div class="pr-info"><div class="pr-head"><span class="pr-key pr-key-only">${k}</span></div></div><div class="pr-ctrl"><input class="input" data-prop="${k}" value="${esc(all.values[k])}"></div></div>`).join('') || '<div class="tiny" style="padding:16px">无匹配</div>'}</div>`;
      bindPropInputs($('#allp-list'), s, all);
    };
    draw('');
    $('#allp-search').oninput = A.debounce(e => draw(e.target.value), 120);
  }
  async function renderLaunchPanel(panel, s) {
    const javaData = await api('GET', '/java');
    panel.innerHTML = `<div class="props-grid">
        <div class="prop-row"><div class="pr-info"><div class="pr-head"><span class="pr-name">内存分配（MB）</span><span class="badge-restart">需重启</span></div><span class="pr-key">-Xmx</span></div><div class="pr-ctrl"><input class="input" type="number" id="lp-mem" value="${s.memory}" step="512" min="512"></div></div>
        <div class="prop-row"><div class="pr-info"><div class="pr-head"><span class="pr-name">Java 运行环境</span></div><span class="pr-key">需要 Java ${s.javaMajor}</span></div><div class="pr-ctrl"><select class="select" id="lp-java"><option value="">自动选择（推荐）</option>${javaData.javas.map(j => `<option value="${esc(j.home)}" ${s.javaHome === j.home ? 'selected' : ''}>Java ${j.major} · ${j.source === 'system' ? '系统' : 'Mooncarft'} · ${esc(j.home)}</option>`).join('')}</select></div></div>
        <div class="prop-row"><div class="pr-info"><div class="pr-head"><span class="pr-name">自动重启</span></div><span class="pr-key">崩溃后 10s→30s→60s</span></div><div class="pr-ctrl"><div class="switch ${s.autoRestart ? 'on' : ''}" id="lp-auto"></div></div></div>
        <div class="prop-row"><div class="pr-info"><div class="pr-head"><span class="pr-name">开机自启</span></div><span class="pr-key">随 Mooncarft 一起运行</span></div><div class="pr-ctrl"><div class="switch ${s.startOnBoot ? 'on' : ''}" id="lp-boot"></div></div></div>
      </div>`;
    const save = async () => {
      const patch = { memory: parseInt($('#lp-mem').value) || 4096, javaHome: $('#lp-java').value || null, autoRestart: $('#lp-auto').classList.contains('on'), startOnBoot: $('#lp-boot').classList.contains('on') };
      try { await api('PATCH', `/servers/${s.id}`, patch); toast('已保存'); } catch (e) { toast(e.message, 'error'); }
    };
    $('#lp-mem').onchange = save; $('#lp-java').onchange = save;
    $('#lp-auto').onclick = () => { $('#lp-auto').classList.toggle('on'); save(); };
    $('#lp-boot').onclick = () => { $('#lp-boot').classList.toggle('on'); save(); };
  }

  // 备份
  async function renderBackups(body, s) {
    const list = await api('GET', `/servers/${s.id}/backups`).catch(() => []);
    body.innerHTML = `<div class="flex mb16"><b style="font-size:15px">世界备份</b><span class="tiny">默认每台保留 10 份，服务器开着也能备份</span><div style="flex:1"></div><button class="btn primary sm" id="bk-new">${icon('chest', 'sm')} 立即备份</button></div><div class="list-card" id="bk-list">${list.length ? list.map(b => `<div class="backup-row"><div class="bi">${icon('chest', 'sm')}</div><div class="grow"><div class="bn">${esc(b.name)}</div><div class="bs">${A.fmtBytes(b.size)} · ${A.fmtDate(b.mtime)}</div></div><button class="btn sm" data-restore="${esc(b.name)}">${icon('redstone', 'sm')} 还原</button><button class="btn sm danger" data-del="${esc(b.name)}">删除</button></div>`).join('') : `<div class="empty" style="padding:40px">${icon('chest')}<h3>还没有备份</h3><p>点击「立即备份」打包当前世界。</p></div>`}</div>`;
    $('#bk-new').onclick = async () => { try { const r = await api('POST', `/servers/${s.id}/backups`); watchTask(r.taskId, 'backup'); setTimeout(() => renderBackups(body, s), 800); } catch (e) { toast(e.message, 'error'); } };
    $$('[data-restore]', body).forEach(b => b.onclick = () => openModal({ title: '还原备份', icon: 'redstone', body: `<p>确定用备份「${esc(b.dataset.restore)}」覆盖当前世界吗？</p><p class="tiny mt8">当前世界会先被备份到恢复点。</p>`, footer: [{ label: '取消', cls: 'ghost' }, { label: '还原', cls: 'danger', fn: async () => { const r = await api('POST', `/servers/${s.id}/backups/${encodeURIComponent(b.dataset.restore)}/restore`); watchTask(r.taskId, 'restore'); } }] }));
    $$('[data-del]', body).forEach(b => b.onclick = async () => { await api('DELETE', `/servers/${s.id}/backups/${encodeURIComponent(b.dataset.del)}`); renderBackups(body, s); toast('已删除备份'); });
  }

  // 详情信息（已合并进概览）

  // ==================== 后台任务页 ====================
  function renderTasks() {
    const tasks = state.tasks;
    main().innerHTML = `<div class="page"><div class="header-row"><div><div class="page-title">后台任务</div></div></div><div class="page-sub">新建服务器、导入整合包这类要等一阵的事，切到别的页面或刷新，回来还能在这里找到进度。</div><div class="list-card" id="task-list">${tasks.length ? tasks.map(taskRow).join('') : `<div class="empty" style="padding:50px">${icon('clock')}<h3>没有后台任务</h3><p>新建服务器时会在这里显示进度。</p></div>`}</div></div>`;
    bindTasks();
  }
  function taskRow(t) {
    return `<div class="task-row"><div class="tstatus ${t.status}"></div><div class="grow"><div style="font-weight:600">${esc(t.title)}</div><div class="tiny">${esc(t.detail || '')} ${t.error ? '· <span style="color:var(--red)">' + esc(t.error) + '</span>' : ''}</div>${t.status === 'running' ? `<div class="progress"><div style="width:${t.progress || 0}%"></div></div>` : ''}</div><div class="tiny">${A.fmtAgo(t.updatedAt || t.createdAt)}</div><button class="btn sm ghost" data-deltask="${t.id}">✕</button></div>`;
  }
  function bindTasks() {
    $$('[data-deltask]').forEach(b => b.onclick = async () => { await api('DELETE', `/tasks/${b.dataset.deltask}`); state.tasks = state.tasks.filter(t => t.id !== b.dataset.deltask); renderTasks(); });
  }

  // ==================== 内网穿透 ====================
  function renderConnect() {
    main().innerHTML = `<div class="page"><div class="header-row"><div><div class="page-title">内网穿透</div></div></div><div class="page-sub">把本机服务器通过隧道暴露到公网，让朋友从外网也能连进来。</div>
      <div class="list-card" style="padding:20px 22px"><div class="flex mb16"><div class="sc-icon">${icon('ender_pearl')}</div><div><div style="font-weight:700;font-size:15px">OpenFrp / 樱花穿透 / 自建 frps</div><div class="tiny">隧道可以绑定到某台服务器，跟着它一起启动，公网地址在此复制。</div></div></div>
        <div class="row2"><div class="field"><label>穿透服务商</label><select class="select"><option>OpenFrp</option><option>樱花穿透（SakuraFrp）</option><option>自建 frps</option></select></div><div class="field"><label>绑定服务器</label><select class="select">${state.servers.map(s => `<option>${esc(s.name)}</option>`).join('') || '<option>（暂无服务器）</option>'}</select></div></div>
        <div class="row2"><div class="field"><label>本地端口</label><input class="input" value="${state.servers[0] ? state.servers[0].port : 25565}"></div><div class="field"><label>远程端口</label><input class="input" placeholder="自动分配"></div></div>
        <div class="banner info">${icon('writable_book')}<div>OpenFrp 与自建 frps 用的客户端会自动下载；樱花穿透的客户端需要按提示下载一次。平台账户可在「设置」里连接。</div></div>
        <div class="flex"><button class="btn primary">${icon('ender_pearl', 'sm')} 启动隧道</button><button class="btn">签名到官网</button></div>
      </div></div>`;
  }

  // ==================== 全局设置 ====================
  function renderGlobalSettings() {
    const cfg = state.meta.config || {};
    const themes = [['moonforest', '森林绿'], ['ocean', '海洋蓝'], ['amethyst', '紫水晶'], ['rosewood', '玫瑰木'], ['ashen', '石灰'], ['sunset', '落日橙'], ['teal', '青碧']];
    main().innerHTML = `<div class="page"><div class="header-row"><div><div class="page-title">设置</div></div></div>
      <div class="section-title">${icon('comparator', 'sm')}外观</div>
      <div class="list-card" style="padding:8px 20px">
        <div class="prop-row"><div class="pr-head"><span class="pr-name">配色主题</span></div><div class="pr-ctrl"><div class="flex wrap" style="gap:8px">${themes.map(([k, n]) => `<button class="btn sm ${cfg.theme === k ? 'primary' : ''}" data-theme="${k}">${n}</button>`).join('')}</div></div></div>
        <div class="prop-row"><div class="pr-head"><span class="pr-name">明暗模式</span></div><div class="pr-ctrl"><div class="seg-tabs"><button data-ap="light" class="${cfg.appearance === 'light' ? 'active' : ''}">浅色</button><button data-ap="dark" class="${cfg.appearance === 'dark' ? 'active' : ''}">深色</button></div></div></div>
      </div>
      <div class="section-title">${icon('chest', 'sm')}存放位置</div>
      <div class="list-card" style="padding:8px 20px">
        <div class="prop-row"><div class="pr-head"><span class="pr-name">服务器目录</span><span class="pr-desc">默认存放在 Mooncarft/data/servers</span></div><div class="pr-ctrl"><input class="input" placeholder="默认（工作区内）" style="max-width:400px"></div></div>
        <div class="prop-row"><div class="pr-head"><span class="pr-name">备份目录</span></div><div class="pr-ctrl"><input class="input" placeholder="默认（工作区内）" style="max-width:400px"></div></div>
      </div>
      <div class="section-title">${icon('clock', 'sm')}窗口与启动</div>
      <div class="list-card" style="padding:8px 20px">
        <div class="prop-row"><div class="pr-head"><span class="pr-name">关闭窗口缩到托盘</span><span class="pr-desc">服务器继续运行</span></div><div class="pr-ctrl"><div class="switch ${cfg.closeToTray ? 'on' : ''}" data-cfg="closeToTray"></div></div></div>
        <div class="prop-row"><div class="pr-head"><span class="pr-name">开机自动启动</span></div><div class="pr-ctrl"><div class="switch ${cfg.startOnBoot ? 'on' : ''}" data-cfg="startOnBoot"></div></div></div>
      </div>
      <div class="section-title">${icon('ender_pearl', 'sm')}手机远程管理 & API</div>
      <div class="list-card" style="padding:8px 20px">
        <div class="prop-row"><div class="pr-head"><span class="pr-name">手机远程管理</span><span class="pr-desc">同一局域网手机可打开管理页面</span></div><div class="pr-ctrl"><div class="switch ${cfg.remoteAccess && cfg.remoteAccess.enabled ? 'on' : ''}" data-cfg="remoteAccess"></div></div></div>
        <div class="prop-row"><div class="pr-head"><span class="pr-name">本地 HTTP API</span><span class="pr-desc">供脚本/其它程序调用</span></div><div class="pr-ctrl"><div class="switch ${cfg.api && cfg.api.enabled ? 'on' : ''}" data-cfg="api"></div></div></div>
      </div>
      <div class="tiny mt16">Mooncarft v1.0.0 · 本项目为社区作品 · 使用 Minecraft 官方贴图作为图标</div></div>`;
    $$('[data-theme]').forEach(b => b.onclick = async () => { cfg.theme = b.dataset.theme; await api('PUT', '/config', { theme: b.dataset.theme }); applyAppearance(cfg); renderGlobalSettings(); });
    $$('[data-ap]').forEach(b => b.onclick = async () => { cfg.appearance = b.dataset.ap; await api('PUT', '/config', { appearance: b.dataset.ap }); applyAppearance(cfg); renderGlobalSettings(); });
    $$('[data-cfg]').forEach(sw => sw.onclick = async () => {
      sw.classList.toggle('on'); const on = sw.classList.contains('on'); const key = sw.dataset.cfg;
      const patch = {}; if (key === 'remoteAccess') patch.remoteAccess = { enabled: on }; else if (key === 'api') patch.api = { enabled: on }; else patch[key] = on;
      await api('PUT', '/config', patch); Object.assign(state.meta.config, patch); toast('已保存');
    });
  }

  // ==================== 主题 ====================
  function applyAppearance(cfg) {
    document.documentElement.dataset.appearance = cfg.appearance === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = cfg.theme || 'moonforest';
    const lbl = $('#theme-label'); if (lbl) lbl.textContent = cfg.appearance === 'dark' ? '深色' : '浅色';
  }

  // ==================== 事件 ====================
  async function loadTasks() { try { state.tasks = await api('GET', '/tasks'); renderSidebar(); } catch {} }
  function connectEvents() {
    const es = new EventSource('/api/events');
    es.addEventListener('log', e => {
      const p = JSON.parse(e.data);
      (state.logs[p.serverId] = state.logs[p.serverId] || []).push(p.entry);
      if (state.view.name === 'server' && state.view.id === p.serverId && currentDetailTab === 'console') appendConsoleLine(p.entry);
    });
    es.addEventListener('server_event', e => handleServerEvent(JSON.parse(e.data)));
    es.addEventListener('task', e => {
      const t = JSON.parse(e.data); const i = state.tasks.findIndex(x => x.id === t.id);
      if (i >= 0) state.tasks[i] = t; else state.tasks.unshift(t);
      renderSidebar(); if (state.view.name === 'tasks') renderTasks();
    });
    es.onerror = () => setTimeout(connectEvents, 3000);
    state.events = es;
  }
  function handleServerEvent(p) {
    const sid = p.serverId; state.live[sid] = state.live[sid] || {};
    const s = state.servers.find(x => x.id === sid);
    if (p.type === 'online') { if (s) { s.status = 'online'; s.startedAt = Date.now(); } }
    else if (p.type === 'starting') { if (s) s.status = 'starting'; }
    else if (p.type === 'stopped') { if (s) s.status = 'stopped'; }
    else if (p.type === 'players') { state.live[sid].players = p.data.players; if (s) s.onlinePlayers = p.data.players.length; }
    else if (p.type === 'tps') { state.live[sid].tps = p.data.tps; }
    else if (p.type === 'player_join' || p.type === 'player_leave') { if (state.view.name === 'server' && state.view.id === sid && currentDetailTab === 'players') loadPlayers(sid, true); }
    if (state.view.name === 'servers') { const card = $(`.server-card[data-sid="${sid}"]`); if (card && s) { card.replaceWith(A.el(serverCard(s))); bindServerCards(); } renderServersHeaderStats(); }
    else if (state.view.name === 'server' && state.view.id === sid) {
      if (p.type === 'online' || p.type === 'stopped') renderDetail(sid, currentDetailTab);
      else if (p.type === 'players' && currentDetailTab === 'players') loadPlayers(sid, true);
      else if (p.type === 'tps' && currentDetailTab === 'overview') { /* tps chip update handled next poll */ }
    }
  }
  function renderServersHeaderStats() {
    const line = $('.stat-line'); if (!line) return;
    const total = state.servers.length;
    const running = state.servers.filter(s => ['online', 'running', 'starting'].includes(s.status)).length;
    const online = state.servers.reduce((a, s) => a + onlineCountOf(s), 0);
    line.innerHTML = `<span>${icon('grass_block', 'sm')}</span><span>共 <b>${total}</b> 台</span><span class="sep">·</span><span>运行中 <span class="s-green">${running}</span></span><span class="sep">·</span><span>在线 <b>${online}</b> 人</span>`;
  }

  // ==================== 启动 ====================
  (async function boot() {
    try { state.meta = await api('GET', '/meta'); } catch (e) { document.body.innerHTML = '<div style="padding:40px">无法连接 Mooncarft 后端，请确认服务已启动。</div>'; return; }
    state.servers = await api('GET', '/servers');
    applyAppearance(state.meta.config);
    if (!location.search.includes('nosse')) connectEvents();
    loadTasks();
    window.addEventListener('hashchange', router);
    router();
    // 支持通过 URL 参数直接打开某个弹窗（用于截图/自动化）
    const qp = new URLSearchParams(location.search);
    if (qp.get('modal') === 'new' && state.meta.cores.length) setTimeout(() => openNewServer(), 300);
    // 定时刷新时长
    setInterval(() => {
      if (state.view.name === 'servers') { $$('.server-card').forEach(c => { const s = state.servers.find(x => x.id === c.dataset.sid); if (s && ['online', 'running'].includes(s.status)) { const rt = $('.pbar .rt', c); if (rt) rt.textContent = A.fmtUptime(s.startedAt); } }); }
    }, 1000);
  })();

  window.MC._router = router; window.MC._applyAppearance = applyAppearance; window.MC._loadTasks = loadTasks;
})();
