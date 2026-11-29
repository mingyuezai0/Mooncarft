'use strict';
// 极简 Minecraft RCON 客户端（Source RCON 协议），用于：
//   - 读取玩家列表 / 世界与服务器状态（/list /tps /seed 等）
//   - 发送控制台命令、优雅停服（/stop）
//   - 读取 server.properties 里未开 RCON 时回退到日志解析
const net = require('net');
const crypto = require('crypto');

const TYPE = { AUTH: 3, AUTH_RESPONSE: 2, EXEC: 2, RESPONSE: 0 };

class Rcon {
  constructor(host = '127.0.0.1', port = 25575, password = '') {
    this.host = host; this.port = port; this.password = password;
    this.socket = null; this.connected = false; this.authed = false;
    this._buf = Buffer.alloc(0); this._queue = []; this._pending = null;
    this.timeout = 6000;
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.socket = net.createConnection({ host: this.host, port: this.port }, () => {});
      this.socket.setTimeout(this.timeout);
      let settled = false;
      const done = (err) => { if (settled) return; settled = true; err ? reject(err) : resolve(); };
      this.socket.on('connect', () => {
        this.connected = true;
        this._send(TYPE.AUTH, this.password).then(() => done()).catch(done);
      });
      this.socket.on('data', (d) => this._onData(d));
      this.socket.on('error', (e) => { done(e); this._rejectPending(e); });
      this.socket.on('timeout', () => { this._rejectPending(new Error('RCON 超时')); try { this.socket.destroy(); } catch {} });
      this.socket.on('close', () => { this.connected = false; this._rejectPending(new Error('RCON 已断开')); });
    });
  }
  _packet(id, type, body) {
    const b = Buffer.from(body, 'utf8');
    const len = 4 + 4 + b.length + 2;
    const buf = Buffer.alloc(len + 4);
    buf.writeInt32LE(len, 0);
    buf.writeInt32LE(id, 4);
    buf.writeInt32LE(type, 8);
    b.copy(buf, 12);
    buf.writeInt16LE(0, 12 + b.length);
    return buf;
  }
  _send(type, body) {
    return new Promise((resolve, reject) => {
      this._pending = { resolve, reject, type };
      this.socket.write(this._packet(1, type, body));
    });
  }
  _onData(d) {
    this._buf = Buffer.concat([this._buf, d]);
    while (this._buf.length >= 4) {
      const len = this._buf.readInt32LE(0);
      if (this._buf.length < len + 4) break;
      const id = this._buf.readInt32LE(4);
      const type = this._buf.readInt32LE(8);
      const body = this._buf.slice(12, 4 + len - 2).toString('utf8');
      this._buf = this._buf.slice(4 + len);
      if (type === TYPE.AUTH_RESPONSE) {
        this.authed = id !== -1;
        const p = this._pending; this._pending = null;
        if (this.authed) p ? p.resolve() : null;
        else p ? p.reject(new Error('RCON 密码错误')) : null;
      } else if (this._pending) {
        const p = this._pending; this._pending = null;
        p.resolve(body);
      }
    }
  }
  _rejectPending(e) { if (this._pending) { this._pending.reject(e); this._pending = null; } }
  command(cmd) {
    return new Promise((resolve, reject) => {
      if (!this.connected) return reject(new Error('RCON 未连接'));
      this._pending = { resolve, reject };
      this.socket.write(this._packet(2, TYPE.EXEC, cmd));
    });
  }
  close() { try { this.socket && this.socket.destroy(); } catch {} this.connected = false; }
}

// 一次性执行一条命令（用完即关）
async function rconOnce(opts, cmd) {
  const r = new Rcon(opts.host, opts.port, opts.password);
  try { await r.connect(); return await r.command(cmd); }
  finally { r.close(); }
}

module.exports = { Rcon, rconOnce };
