// Minimal `pg` stand-in for an offline test run: each Client is a psql session.
const { spawn } = require('child_process');
const PSQL = ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=0', '-v', 'VERBOSITY=terse', '-h', '/tmp', '-p', process.env.PGPORT || '5499', '-U', 'postgres', '-d', process.env.PGDB || 't'];
let seq = 0;
function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (Buffer.isBuffer(v)) return `'\\x${v.toString('hex')}'::bytea`;
  if (Array.isArray(v)) return q('{' + v.map(x => x === null ? 'NULL' : '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + '}');
  if (typeof v === 'object') return q(JSON.stringify(v));
  return q(String(v));
}
const q = s => "'" + s.replace(/'/g, "''") + "'";
function bind(sql, params) {
  if (!params || !params.length) return sql;
  return sql.replace(/\$(\d+)/g, (m, n) => lit(params[Number(n) - 1]));
}
class Client {
  constructor() { this._p = null; this._buf = ''; this._waiters = []; this._chain = Promise.resolve(); }
  _start() {
    if (this._p) return;
    this._p = spawn('psql', PSQL, { stdio: ['pipe', 'pipe', 'pipe'] });
    const onData = d => { this._buf += d.toString(); this._drain(); };
    this._p.stdout.on('data', onData); this._p.stderr.on('data', onData);
  }
  _drain() {
    const w = this._waiters[0]; if (!w) return;
    const i = this._buf.indexOf(w.marker); if (i < 0) return;
    const out = this._buf.slice(0, i); this._buf = this._buf.slice(i + w.marker.length + 1);
    this._waiters.shift(); w.resolve(out); this._drain();
  }
  _raw(sql) {
    this._start();
    const marker = `__END_${++seq}__`;
    return new Promise(resolve => {
      this._waiters.push({ marker, resolve });
      this._p.stdin.write(sql.replace(/;\s*$/, '') + '\n;\n\\echo ' + marker + '\n');
    });
  }
  async connect() { this._start(); }
  on() { return this; }
  query(text, values, cb) {
    if (typeof text === 'object' && text.text) { values = text.values; text = text.text; }
    if (typeof values === 'function') { cb = values; values = []; }
    const run = async () => {
      let sql = bind(String(text), values).trim().replace(/;\s*$/, '');
      const single = !/;/.test(sql.replace(/'[^']*'/g, '').replace(/\$\$[\s\S]*?\$\$/g, ''));
      let mode = 'plain';
      if (single && /^(select|with)\b/i.test(sql) && !/^with[\s\S]*\b(insert|update|delete)\b/i.test(sql)) { sql = `SELECT coalesce(json_agg(row_to_json(__t)),'[]') FROM (${sql}) __t`; mode = 'rows'; }
      else if (single && /^(insert|update|delete)\b/i.test(sql)) {
        if (/\breturning\b/i.test(sql)) { sql = `WITH __t AS (${sql}) SELECT coalesce(json_agg(row_to_json(__t)),'[]') FROM __t`; mode = 'rows'; }
        else { sql = `WITH __t AS (${sql} RETURNING 1) SELECT count(*) FROM __t`; mode = 'count'; }
      }
      const out = await this._raw(sql);
      const err = out.split('\n').find(l => /ERROR:/.test(l));
      if (err) { const e = new Error(err.replace(/^.*ERROR:\s*/, '')); e.sql = sql.slice(0, 400); throw e; }
      const lines = out.split('\n').filter(Boolean);
      if (mode === 'rows') {
        const rows = JSON.parse(lines[lines.length - 1] || '[]');
        for (const r of rows) for (const k of Object.keys(r)) if (typeof r[k] === 'string' && /^\\x[0-9a-f]*$/.test(r[k])) r[k] = Buffer.from(r[k].slice(2), 'hex'); // bytea like node-postgres
        return { rows, rowCount: rows.length };
      }
      if (mode === 'count') return { rows: [], rowCount: parseInt(lines[lines.length - 1] || '0', 10) };
      return { rows: [], rowCount: 0 };
    };
    const p = this._chain.then(run, run); this._chain = p.catch(() => {});
    if (cb) { p.then(r => cb(null, r), e => cb(e)); return; }
    return p;
  }
  release(destroy) { this._out = false; if (this._pool) this._pool._free.push(this); else this.end(); }
  async end() { if (this._p) { this._p.stdin.end(); this._p = null; } }
}
class Pool {
  constructor() { this._free = []; this._all = []; this._shared = null; }
  on() { return this; }
  async connect(cb) {
    let c = this._free.pop();
    if (!c) { c = new Client(); c._pool = this; this._all.push(c); }
    c.release = Client.prototype.release; // like pg-pool: a fresh release() for every checkout
    c._out = true; c._stack = new Error().stack.split('\n').slice(2, 9).join(' | ');
    if (process.env.PG_TRACE && this._all.filter(x => x._out).length > 30) { console.error('PG LEAK? out:', this._all.filter(x => x._out).length); this._all.filter(x => x._out).slice(0, 40).forEach(x => console.error('  ', x._stack.replace(/\/home\/claude\/v19\/Rarevo-WhatsApp-Automation-Platform\/backend\//g, ''))); process.exit(3); }
    if (cb) return cb(null, c, () => c.release());
    return c;
  }
  query(t, v, cb) { if (!this._shared) this._shared = new Client(); return this._shared.query(t, v, cb); }
  async end() { for (const c of this._all) await c.end(); if (this._shared) await this._shared.end(); }
}
module.exports = { Pool, Client, types: { setTypeParser() {} } };
