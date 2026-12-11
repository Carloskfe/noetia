// Loaded before anything else in both demonstration programs. A connection or name lookup that would leave this computer is
// refused and written down. Local addresses other than the demonstration's own two ports are refused too.
// This is protection INSIDE the program: it covers what goes through Node.js. It is not isolation by the operating system.
const net = require('node:net');
const dns = require('node:dns');
const dgram = require('node:dgram');
const child = require('node:child_process');
const fs = require('node:fs');
const ALLOWED = new Set([3900, 3901]);
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '::ffff:127.0.0.1']);
const write = (file, line) => fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
if (!process.env.UAT_BLOCKED_LOG || !process.env.UAT_GUARD_LOG) throw new Error('the guard has nowhere to write');
write(process.env.UAT_GUARD_LOG, `active in ${process.pid}`); // fails at once if it cannot be recorded
// The app does not outlive the program in front of it.
if (process.env.UAT_PARENT) setInterval(() => { if (process.ppid !== Number(process.env.UAT_PARENT)) process.exit(0); }, 1000).unref();
const refuse = (what) => {
  write(process.env.UAT_BLOCKED_LOG, what);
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
const askLater = dns.promises.lookup;
dns.promises.lookup = async (name, options) => { if (LOCAL.has(name)) return askLater(name, options); throw refuse(`name lookup of ${name}`); };
// Direct questions to a name server, and datagrams, are never needed.
for (const owner of [dns, dns.Resolver.prototype]) for (const k of Object.getOwnPropertyNames(owner)) {
  if (/^(resolve|reverse)/.test(k) && typeof owner[k] === 'function') owner[k] = (...a) => { const e = refuse(`name query for ${a[0]}`); process.nextTick(() => a.at(-1)?.(e)); };
}
for (const owner of [dns.promises, dns.promises.Resolver.prototype]) for (const k of Object.getOwnPropertyNames(owner)) {
  if (/^(resolve|reverse)/.test(k) && typeof owner[k] === 'function') owner[k] = async (name) => { throw refuse(`name query for ${name}`); };
}
for (const k of ['send', 'connect', 'bind']) dgram.Socket.prototype[k] = function datagram() { throw refuse('a datagram'); };
// Another program would not be guarded. Only Node.js itself may be started, with this guard (server.mjs does that once).
for (const k of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']) {
  const real = child[k];
  child[k] = (file, args, ...rest) => {
    if (file !== process.execPath || !Array.isArray(args) || args[0] !== '--require' || args[1] !== __filename) throw refuse(`starting the program ${file}`);
    return real(file, args, ...rest);
  };
}
for (const k of ['exec', 'execSync']) child[k] = (command) => { throw refuse(`starting the command ${command}`); };
