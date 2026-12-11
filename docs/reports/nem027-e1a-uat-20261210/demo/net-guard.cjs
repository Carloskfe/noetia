// Loaded before anything else in both demonstration processes. Any connection that would leave this computer is refused
// and written down. Local addresses other than the demonstration's own two ports are refused too.
const net = require('node:net');
const dns = require('node:dns');
const fs = require('node:fs');
const ALLOWED = new Set([3900, 3901]);
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '::ffff:127.0.0.1']);
const refuse = (what) => {
  try { fs.appendFileSync(process.env.UAT_BLOCKED_LOG, `${new Date().toISOString()} ${what}\n`); } catch {}
  return Object.assign(new Error(`refused by the demonstration: ${what}`), { code: 'ECONNREFUSED' });
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guarded(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const o = typeof first === 'object' && first !== null ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
  const host = o.host ?? 'localhost';
  if (o.path || !LOCAL.has(host) || !ALLOWED.has(Number(o.port))) {
    const error = refuse(`connection to ${o.path ?? `${host}:${o.port}`}`);
    process.nextTick(() => this.destroy(error));
    return this;
  }
  return connect.apply(this, args);
};
const lookup = dns.lookup;
dns.lookup = (name, options, done) => {
  const cb = typeof options === 'function' ? options : done;
  if (LOCAL.has(name)) return lookup(name, options, done);
  const error = refuse(`name lookup of ${name}`);
  return process.nextTick(() => cb(error));
};
