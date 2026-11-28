// Minimal SMTP sender (no extra package): plain → STARTTLS, or implicit TLS on 465.
// Configure with SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (true for 465), SMTP_USER, SMTP_PASS,
// SMTP_FROM ("Rarevo <alerts@example.com>"). Without SMTP_HOST every send returns
// { ok:false, skipped:true } so callers can show "email not configured" — never a fake success.
// Passwords are never logged.
const net = require('net');
const tls = require('tls');
const os = require('os');

const cfg = () => ({
  host: process.env.SMTP_HOST || '',
  port: parseInt(process.env.SMTP_PORT || (String(process.env.SMTP_SECURE) === 'true' ? '465' : '587'), 10),
  secure: String(process.env.SMTP_SECURE) === 'true',
  user: process.env.SMTP_USER || '',
  pass: process.env.SMTP_PASS || '',
  from: process.env.SMTP_FROM || process.env.SMTP_USER || '',
  rejectUnauthorized: String(process.env.SMTP_TLS_REJECT_UNAUTHORIZED) !== 'false',
  timeoutMs: parseInt(process.env.SMTP_TIMEOUT_MS || '20000', 10),
});
const isConfigured = () => !!cfg().host && !!cfg().from;
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const addr = (s) => { const m = String(s || '').match(/<([^>]+)>/); return (m ? m[1] : String(s || '')).trim(); };
const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();       // no header injection
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`);

function buildMessage({ from, to, subject, text, html }) {
  const id = `<${Date.now()}.${Math.random().toString(36).slice(2)}@${addr(from).split('@')[1] || 'localhost'}>`;
  const head = [`From: ${clean(from)}`, `To: ${to.map(clean).join(', ')}`, `Subject: ${encWord(clean(subject))}`,
    `Date: ${new Date().toUTCString()}`, `Message-ID: ${id}`, 'MIME-Version: 1.0'];
  const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');
  let body;
  if (html) {
    const bnd = `b_${Math.random().toString(36).slice(2)}`;
    head.push(`Content-Type: multipart/alternative; boundary="${bnd}"`);
    body = [`--${bnd}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text || ''),
      `--${bnd}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html), `--${bnd}--`].join('\r\n');
  } else {
    head.push('Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
    body = b64(text || '');
  }
  return `${head.join('\r\n')}\r\n\r\n${body}\r\n`;
}

// Reads SMTP replies (multi-line aware) from a socket.
function session(sock, timeoutMs) {
  let buf = ''; const waiters = []; let failed = null;
  const pump = () => {
    while (waiters.length) {
      const lines = buf.split('\r\n'); let end = -1;
      for (let i = 0; i < lines.length - 1; i++) if (/^\d{3} /.test(lines[i])) { end = i; break; }
      if (end < 0) return;
      const reply = lines.slice(0, end + 1); buf = lines.slice(end + 1).join('\r\n');
      waiters.shift().resolve({ code: Number(reply[end].slice(0, 3)), text: reply.map(l => l.slice(4)).join('\n') });
    }
  };
  const onData = (d) => { buf += d.toString('utf8'); pump(); };
  const onErr = (e) => { failed = e; while (waiters.length) waiters.shift().reject(e); };
  sock.on('data', onData); sock.on('error', onErr); sock.on('close', () => onErr(new Error('SMTP connection closed')));
  sock.setTimeout(timeoutMs, () => { onErr(new Error('SMTP timeout')); sock.destroy(); });
  const read = () => new Promise((resolve, reject) => { if (failed) return reject(failed); waiters.push({ resolve, reject }); pump(); });
  const cmd = async (line, expect) => {
    sock.write(line + '\r\n');
    const r = await read();
    if (expect && !expect.includes(r.code)) { const shown = /^AUTH|^[A-Za-z0-9+/=]{8,}$/.test(line) ? '(credentials)' : line.split(' ')[0]; throw new Error(`SMTP ${shown} → ${r.code} ${r.text}`); }
    return r;
  };
  const detach = () => { sock.removeListener('data', onData); sock.removeAllListeners('error'); sock.removeAllListeners('close'); sock.setTimeout(0); };
  return { read, cmd, detach };
}

/** sendMail({to, subject, text, html}) → { ok, messageId?, error?, skipped? } — never throws. */
async function sendMail({ to, subject, text, html }) {
  const c = cfg();
  const rcpts = (Array.isArray(to) ? to : [to]).map(addr).filter(x => EMAIL_RE.test(x));
  if (!rcpts.length) return { ok: false, error: 'No valid email address' };
  if (!isConfigured()) return { ok: false, skipped: true, error: 'Email is not configured (set SMTP_HOST and SMTP_FROM)' };
  let sock;
  try {
    sock = await new Promise((resolve, reject) => {
      const s = c.secure ? tls.connect({ host: c.host, port: c.port, servername: c.host, rejectUnauthorized: c.rejectUnauthorized }, () => resolve(s))
        : net.connect({ host: c.host, port: c.port }, () => resolve(s));
      s.once('error', reject);
    });
    let S = session(sock, c.timeoutMs);
    const greet = await S.read(); if (greet.code !== 220) throw new Error(`SMTP greeting ${greet.code} ${greet.text}`);
    const host = os.hostname() || 'localhost';
    let ehlo = await S.cmd(`EHLO ${host}`, [250]);
    if (!c.secure && /STARTTLS/i.test(ehlo.text) && String(process.env.SMTP_STARTTLS) !== 'false') {
      await S.cmd('STARTTLS', [220]); S.detach();
      sock = await new Promise((resolve, reject) => { const t = tls.connect({ socket: sock, servername: c.host, rejectUnauthorized: c.rejectUnauthorized }, () => resolve(t)); t.once('error', reject); });
      S = session(sock, c.timeoutMs);
      ehlo = await S.cmd(`EHLO ${host}`, [250]);
    }
    if (c.user) {
      if (/AUTH[^\n]*PLAIN/i.test(ehlo.text)) await S.cmd(`AUTH PLAIN ${Buffer.from(`\0${c.user}\0${c.pass}`).toString('base64')}`, [235]);
      else { await S.cmd('AUTH LOGIN', [334]); await S.cmd(Buffer.from(c.user).toString('base64'), [334]); await S.cmd(Buffer.from(c.pass).toString('base64'), [235]); }
    }
    await S.cmd(`MAIL FROM:<${addr(c.from)}>`, [250]);
    for (const r of rcpts) await S.cmd(`RCPT TO:<${r}>`, [250, 251]);
    await S.cmd('DATA', [354]);
    const msg = buildMessage({ from: c.from, to: rcpts, subject, text, html }).replace(/^\./gm, '..');
    const done = await S.cmd(`${msg}\r\n.`, [250]);
    await S.cmd('QUIT').catch(() => {});
    sock.end();
    return { ok: true, messageId: (done.text.match(/[\w.-]+@[\w.-]+|\S+$/) || [])[0] };
  } catch (e) {
    try { sock && sock.destroy(); } catch { /* ignore */ }
    return { ok: false, error: String(e.message || e).slice(0, 300) };
  }
}

module.exports = { sendMail, isConfigured, buildMessage, EMAIL_RE };
