'use strict';
// 后台任务系统：新建服务器 / 导入整合包这类耗时操作放到任务里，
// 切页面或刷新后回来还能看到进度（任务持久化到磁盘）。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA } = require('./paths');
const { readJSON, writeJSON } = require('./net');

const TASKS_FILE = path.join(DATA, 'tasks.json');
let tasks = readJSON(TASKS_FILE, {});
const listeners = new Set();

function save() { try { writeJSON(TASKS_FILE, tasks); } catch {} }
function emit(t) { for (const l of listeners) { try { l(t); } catch {} } }
function onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }

function create(title, meta = {}) {
  const id = crypto.randomBytes(6).toString('hex');
  const t = {
    id, title, status: 'running', progress: 0, detail: '', logs: [],
    createdAt: Date.now(), updatedAt: Date.now(), result: null, error: null, ...meta,
  };
  tasks[id] = t;
  save(); emit(t);
  return id;
}

function update(id, patch) {
  const t = tasks[id];
  if (!t) return;
  Object.assign(t, patch, { updatedAt: Date.now() });
  save(); emit(t);
}

function log(id, line) {
  const t = tasks[id];
  if (!t) return;
  t.logs.push({ t: Date.now(), line: String(line) });
  if (t.logs.length > 400) t.logs = t.logs.slice(-400);
  t.updatedAt = Date.now();
  save(); emit(t);
}

// 用异步函数驱动一个任务。fn(ctx) 中通过 ctx.progress / ctx.log 更新。
async function run(title, meta, fn) {
  const id = create(title, meta);
  const ctx = {
    id,
    progress: (p, detail) => update(id, { progress: Math.max(0, Math.min(100, p)), detail: detail || tasks[id].detail }),
    log: (line) => log(id, line),
    set: (patch) => update(id, patch),
  };
  (async () => {
    try {
      const result = await fn(ctx);
      update(id, { status: 'done', progress: 100, result: result ?? null });
    } catch (e) {
      update(id, { status: 'error', error: e.message || String(e) });
      log(id, '错误: ' + (e.message || e));
    }
  })();
  return id;
}

function get(id) { return tasks[id] || null; }
function list() { return Object.values(tasks).sort((a, b) => b.createdAt - a.createdAt); }
function remove(id) { delete tasks[id]; save(); emit(null); }

module.exports = { create, update, log, run, get, list, remove, onChange, tasks };
