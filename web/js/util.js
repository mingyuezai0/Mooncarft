// 通用工具：DOM、API、图标、Toast、格式化
(function () {
  const A = (window.MC = window.MC || {});

  A.api = async function (method, path, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const res = await fetch('/api' + path, opts);
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
    return data;
  };

  A.icon = function (name, cls) {
    return `<img class="mc-icon ${cls || ''}" src="/assets/icons/${name}.png" alt="" draggable="false">`;
  };
  A.el = function (html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  A.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };

  A.toast = function (msg, kind) {
    const box = document.getElementById('toasts');
    const t = A.el(`<div class="toast ${kind || ''}">${A.esc(msg)}</div>`);
    box.appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateX(20px)'; setTimeout(() => t.remove(), 300); }, kind === 'error' ? 5000 : 2800);
  };

  A.fmtBytes = function (b) {
    if (!b && b !== 0) return '—';
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let n = b;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return n.toFixed(n < 10 && i > 0 ? 1 : 0) + u[i];
  };
  A.fmtMem = function (mb) {
    if (!mb) return '—';
    return mb >= 1024 ? (mb / 1024).toFixed(1).replace(/\.0$/, '') + 'G' : mb + 'M';
  };
  A.fmtUptime = function (startedAt) {
    if (!startedAt) return '';
    let s = Math.floor((Date.now() - startedAt) / 1000);
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    if (d) return d + 'd' + h + 'h';
    if (h) return h + 'h' + m + 'm';
    if (m) return m + 'm' + s + 's';
    return s + 's';
  };
  A.fmtDate = function (ms) {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  A.fmtAgo = function (ms) {
    const s = Math.floor((Date.now() - ms) / 1000);
    if (s < 60) return s + ' 秒前';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  };

  // 生成玩家头像（Minecraft 风格像素脸，按名字哈希决定肤色/发色/衣服色）
  const faceCache = {};
  A.playerFace = function (name) {
    if (faceCache[name]) return faceCache[name];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    const skins = ['#F0C8A0', '#E8B888', '#C89A6B', '#A9764E', '#8A5A38', '#F5D0B0'];
    const hairs = ['#3A2A1A', '#5A3A20', '#8A6A3A', '#D8C070', '#1A1A1A', '#6A2A2A'];
    const shirts = ['#3E7AC0', '#C05A3A', '#4AA06A', '#9A5AC0', '#C0A03A', '#3AA0A0'];
    const skin = skins[h % skins.length];
    const hair = hairs[(h >> 3) % hairs.length];
    const shirt = shirts[(h >> 6) % shirts.length];
    const c = document.createElement('canvas'); c.width = 8; c.height = 8;
    const ctx = c.getContext('2d');
    ctx.fillStyle = hair; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = skin; ctx.fillRect(1, 2, 6, 6);
    ctx.fillStyle = hair; ctx.fillRect(1, 1, 6, 1); ctx.fillRect(1, 2, 1, 1); ctx.fillRect(6, 2, 1, 1);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(2, 4, 1, 1); ctx.fillRect(5, 4, 1, 1);
    ctx.fillStyle = '#3333AA'; ctx.fillRect(2, 4, 1, 1); ctx.fillRect(5, 4, 1, 1);
    ctx.fillStyle = '#B06A4A'; ctx.fillRect(3, 6, 2, 1);
    ctx.fillStyle = shirt; ctx.fillRect(0, 7, 8, 1);
    const big = document.createElement('canvas'); big.width = 64; big.height = 64;
    const bx = big.getContext('2d'); bx.imageSmoothingEnabled = false;
    bx.drawImage(c, 0, 0, 64, 64);
    const url = big.toDataURL();
    faceCache[name] = url;
    return url;
  };

  A.debounce = function (fn, ms) {
    let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); };
  };

  // 复制文本到剪贴板（http 非安全上下文用 execCommand 兜底）
  A.copyText = async function (text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      throw new Error('no clipboard api');
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        document.body.appendChild(ta); ta.focus(); ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) { return false; }
    }
  };
  // 复制 + 提示 + 按钮短暂反馈
  A.copyWithFeedback = async function (text, btn) {
    const ok = await A.copyText(text);
    A.toast(ok ? '已复制：' + text : '复制失败，请手动复制：' + text, ok ? '' : 'error');
    if (ok && btn) {
      const old = btn.innerHTML;
      btn.innerHTML = '<span class="ic">✓</span> 已复制';
      btn.classList.add('copied');
      setTimeout(() => { btn.innerHTML = old; btn.classList.remove('copied'); }, 1400);
    }
    return ok;
  };

  A.statusChip = function (status) {
    const map = {
      running: ['running', '运行中'], online: ['running', '运行中'],
      starting: ['starting', '启动中'], stopping: ['starting', '停止中'],
      stopped: ['stopped', '已停止'], crashed: ['crashed', '已崩溃'],
    };
    const [cls, label] = map[status] || ['stopped', '已停止'];
    return `<span class="chip ${cls}"><span class="sq"></span>${label}${status === 'starting' ? '<span class="spin" style="width:9px;height:9px;border-width:1.5px"></span>' : ''}</span>`;
  };
})();
