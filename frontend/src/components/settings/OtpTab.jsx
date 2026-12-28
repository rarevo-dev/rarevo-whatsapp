import { useState, useEffect } from 'react';
import { api } from '../../api.js';
import { C, FONT, MONO } from '../../constants.js';

const field = { display: 'block', width: '100%', boxSizing: 'border-box', height: 38, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '0 10px', fontSize: 14, fontFamily: FONT, background: C.cardBg, color: C.text };
const label = { display: 'block', fontSize: 13, fontWeight: 700, color: C.textSecondary, flex: '1 1 220px', minWidth: 0 };
const button = (primary, off) => ({ height: 38, padding: '0 16px', borderRadius: 6, fontSize: 14, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : 'transparent', color: primary ? '#fff' : C.text });
const text = { fontSize: 14, color: C.textSecondary, lineHeight: 1.55, margin: '0 0 14px' };
const h2 = { fontSize: 16, color: C.text, margin: '30px 0 10px' };
const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 10 };
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const monthName = (m) => new Date(`${m}-15T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

const CODE = {
  'Node.js': (base) => `// On your server. Keep the key in an environment variable, never in the web page.
const call = (path, body) => fetch("${base}" + path, {
  method: "POST",
  headers: { Authorization: "Bearer " + process.env.RAREVO_OTP_KEY, "Content-Type": "application/json" },
  body: JSON.stringify(body),
}).then(async (r) => ({ ok: r.ok, ...(await r.json()) }));

// 1. The visitor typed a phone number and pressed "Send code"
app.post("/login/send-code", async (req, res) => {
  const r = await call("/send", { phone: req.body.phone }); // with country code: 919876543210
  res.status(r.ok ? 200 : 400).json({ message: r.ok ? "Code sent on WhatsApp" : r.error });
});

// 2. The visitor typed the code
app.post("/login/check-code", async (req, res) => {
  const r = await call("/verify", { phone: req.body.phone, code: req.body.code });
  if (!r.verified) return res.status(400).json({ message: "Wrong or expired code" });
  req.session.phone = req.body.phone; // the visitor is now logged in
  res.json({ message: "Logged in" });
});`,
  PHP: (base) => `<?php
// On your server. Keep the key in a private config file, never in the web page.
session_start();
function rarevo_otp($path, $body) {
  $ch = curl_init("${base}" . $path);
  curl_setopt_array($ch, [
    CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15,
    CURLOPT_HTTPHEADER => ["Authorization: Bearer " . getenv("RAREVO_OTP_KEY"), "Content-Type: application/json"],
    CURLOPT_POSTFIELDS => json_encode($body),
  ]);
  $answer = json_decode(curl_exec($ch), true) ?: [];
  curl_close($ch);
  return $answer;
}

// 1. The visitor typed a phone number (with country code) and pressed "Send code"
if (isset($_POST["send"])) {
  $r = rarevo_otp("/send", ["phone" => $_POST["phone"]]);
  echo !empty($r["ok"]) ? "Code sent on WhatsApp" : htmlspecialchars($r["error"] ?? "Please try again");
}

// 2. The visitor typed the code
if (isset($_POST["check"])) {
  $r = rarevo_otp("/verify", ["phone" => $_POST["phone"], "code" => $_POST["code"]]);
  if (!empty($r["verified"])) { session_regenerate_id(true); $_SESSION["phone"] = $_POST["phone"]; echo "Logged in"; }
  else echo "Wrong or expired code";
}`,
  Address: (base) => `POST ${base}/send      { "phone": "919876543210" }
POST ${base}/verify    { "phone": "919876543210", "code": "123456" }
GET  ${base}/usage     this month's numbers

Header on every call:  Authorization: Bearer YOUR_KEY
Correct code:          { "ok": true, "verified": true }`,
};

function Usage({ u, canLimit, onSaved }) {
  const [free, setFree] = useState(u.free ?? '');
  const [atLimit, setAtLimit] = useState(u.atLimit);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const changed = String(free) !== String(u.free ?? '') || atLimit !== u.atLimit;
  const save = async () => {
    setBusy(true); setMsg(null);
    try { onSaved(await api.otp.setLimit({ freePerMonth: free === '' ? null : Number(free), atLimit })); setMsg({ ok: true, t: 'Saved' }); }
    catch (e) { setMsg({ t: e.message }); } finally { setBusy(false); }
  };
  const tiles = [
    ['Sent', num(u.sent), u.failed ? `${num(u.failed)} more could not be delivered` : null],
    ['Logged in', num(u.verified), u.sent ? `${Math.round((u.verified / u.sent) * 100)}% of codes used` : null],
    u.free == null ? ['Free codes', 'No limit', null] : ['Free codes left', num(u.freeLeft), `of ${num(u.free)} this month`],
    ...(u.free == null || u.atLimit === 'stop' ? [] : [['Extra codes', num(u.extra), 'above the free number']]),
  ];
  return (
    <>
      <h2 style={h2}>{monthName(u.month)}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        {tiles.map(([l, v, sub]) => (
          <div key={l} style={{ ...card, padding: '14px 16px' }}>
            <div style={{ fontSize: 13, color: C.textSecondary }}>{l}</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: C.text, margin: '2px 0' }}>{v}</div>
            {sub && <div style={{ fontSize: 13, color: C.textSecondary }}>{sub}</div>}
          </div>
        ))}
      </div>
      {u.free > 0 && (
        <div role="progressbar" aria-label="Free codes used" aria-valuemin={0} aria-valuemax={u.free} aria-valuenow={Math.min(u.sent, u.free)} style={{ height: 8, borderRadius: 6, background: C.hover, overflow: 'hidden', marginTop: 12 }}>
          <div style={{ width: `${Math.min(100, (u.sent / u.free) * 100)}%`, height: '100%', background: u.sent >= u.free ? '#DC2626' : u.sent >= u.free * 0.8 ? '#D97706' : '#16A34A' }} />
        </div>
      )}
      {canLimit && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 16 }}>
            <label style={label}>Free codes each month<input type="number" min="0" step="1" value={free} onChange={e => setFree(e.target.value)} placeholder="Empty means no limit" style={field} /></label>
            <label style={label}>When they are used up<select value={atLimit} onChange={e => setAtLimit(e.target.value)} style={field}><option value="continue">Keep sending, count as extra</option><option value="stop">Stop until next month</option></select></label>
            <button onClick={save} disabled={busy || !changed} style={button(true, busy || !changed)}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
          {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, marginTop: 8, color: msg.ok ? C.green : '#B91C1C' }}>{msg.t}</div>}
          <p style={{ ...text, fontSize: 13, margin: '10px 0 0' }}>This is your own free number for this business. Meta still charges you for the codes it delivers.</p>
        </>
      )}
      {u.months.length > 1 && (
        <div style={{ ...card, marginTop: 16 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, color: C.text }}>
            <thead><tr>{['Month', 'Sent', 'Logged in', 'Not delivered', 'People'].map((t, i) => <th key={t} style={{ textAlign: i ? 'right' : 'left', padding: '10px 14px', fontSize: 13, color: C.textSecondary, borderBottom: `1px solid ${C.border}` }}>{t}</th>)}</tr></thead>
            <tbody>{u.months.map(m => <tr key={m.month}>{[monthName(m.month), num(m.sent), num(m.verified), num(m.failed), num(m.people)].map((v, i) => <td key={i} style={{ textAlign: i ? 'right' : 'left', padding: '10px 14px' }}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Integrations → WhatsApp login codes (OTP) for the business's own website or app. */
export default function OtpTab() {
  const [d, setD] = useState(null);
  const [usage, setUsage] = useState(null);
  const [canLimit, setCanLimit] = useState(false);
  const [template, setTemplate] = useState('');
  const [key, setKey] = useState('');
  const [ask, setAsk] = useState('');
  const [lang, setLang] = useState('Node.js');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = () => Promise.all([
    api.otp.get().then(r => { setD(r); setTemplate(t => t || String(r.connection?.templateId || r.templates.find(x => x.status === 'APPROVED')?.id || '')); }),
    api.otp.usage().then(setUsage),
  ]);
  useEffect(() => { load().catch(e => setErr(e.message)); api.myPermissions().then(p => setCanLimit((p?.actions || []).includes('limits.edit'))).catch(() => {}); }, []);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); setAsk(''); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const create = () => run(async () => { setKey((await api.otp.connect(Number(template))).apiKey); });
  const copy = async (what, value) => { try { await navigator.clipboard.writeText(value); setCopied(what); setTimeout(() => setCopied(''), 2000); } catch { setErr('Could not copy. Select the text and copy it yourself.'); } };
  const approved = (d?.templates || []).filter(t => t.status === 'APPROVED');
  const code = CODE[lang](`${window.location.origin}/api/otp/v1`);
  const mono = { fontFamily: MONO, fontSize: 12.5, color: C.text, whiteSpace: 'pre', overflowX: 'auto', margin: 0, padding: 14, lineHeight: 1.55 };

  return (
    <div style={{ padding: '32px 40px', fontFamily: FONT, maxWidth: 900, boxSizing: 'border-box' }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, color: C.text, margin: '0 0 6px' }}>WhatsApp login codes</h1>
      <p style={text}>Send a 6-digit code on WhatsApp when customers log in to your own website or app.</p>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 14, marginBottom: 12 }}>{err}</div>}
      {!d ? (!err && <p style={text}>Loading…</p>) : !approved.length ? (
        <p style={text}>
          {d.templates.length ? <>The login code template is not approved yet ({d.templates[0].status === 'SUBMITTED' ? 'waiting for Meta' : d.templates[0].status.toLowerCase()}). Check it in <a href="#/template-builder" style={{ color: C.primary }}>Templates</a>.</>
            : <>You need a login code template approved by Meta. Open <a href="#/template-builder" style={{ color: C.primary }}>Templates</a>, choose Ready-made, add Login code (OTP), then submit it to Meta.</>}
        </p>
      ) : (
        <>
          <label style={{ ...label, marginBottom: 14 }}>Template
            <select value={template} onChange={e => setTemplate(e.target.value)} style={field}>{approved.map(t => <option key={t.id} value={t.id}>{t.name} ({t.language})</option>)}</select>
          </label>
          {key && (
            <div style={{ ...card, borderColor: C.green, padding: 14, marginBottom: 14 }}>
              <div style={{ fontWeight: 700, marginBottom: 6, fontSize: 14, color: C.text }}>Copy this key now. It is not shown again.</div>
              <code style={{ fontFamily: MONO, fontSize: 13, overflowWrap: 'anywhere', color: C.text }}>{key}</code>
              <div style={{ marginTop: 10 }}><button onClick={() => copy('key', key)} style={button(false)}>{copied === 'key' ? 'Copied' : 'Copy key'}</button></div>
            </div>
          )}
          {d.connection && !key && <p style={text}>On. Key ending in {d.connection.last4}{d.connection.lastUsedAt ? `, last used ${new Date(d.connection.lastUsedAt).toLocaleString()}` : ', not used yet'}.</p>}
          {!d.connection ? <button onClick={create} disabled={busy || !template} style={button(true, busy || !template)}>Turn on and create key</button>
            : ask ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 14, color: C.text }}>
                {ask === 'new' ? 'The old key stops working at once.' : 'Logins that use these codes stop working at once.'}
                <button disabled={busy} onClick={ask === 'new' ? create : () => run(async () => { await api.otp.disconnect(); setKey(''); })} style={button(true, busy)}>{ask === 'new' ? 'Create new key' : 'Turn off'}</button>
                <button onClick={() => setAsk('')} style={button(false)}>Cancel</button>
              </div>
            ) : <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button onClick={() => setAsk('new')} style={button(false)}>New key</button><button onClick={() => setAsk('off')} style={button(false)}>Turn off</button></div>}
        </>
      )}
      {usage && (d?.connection || usage.months.length > 0) && <Usage key={`${usage.free}-${usage.atLimit}`} u={usage} canLimit={canLimit && !!d?.connection} onSaved={setUsage} />}
      {d && (
        <>
          <h2 style={h2}>Connect your website</h2>
          <p style={text}>Give this to your website developer. It runs on the website&apos;s server, never in the page itself. A code works for 5 minutes and 5 tries. One phone can get one code a minute and 5 an hour.</p>
          <div style={card}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', padding: '10px 12px', borderBottom: `1px solid ${C.border}` }}>
              {Object.keys(CODE).map(k => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} style={{ ...button(false), height: 32, padding: '0 12px', fontSize: 13, ...(lang === k ? { borderColor: C.primary, color: C.primary, background: C.primaryLight } : {}) }}>{k}</button>)}
              <button onClick={() => copy('code', code)} style={{ ...button(false), height: 32, padding: '0 12px', fontSize: 13, marginLeft: 'auto' }}>{copied === 'code' ? 'Copied' : 'Copy code'}</button>
            </div>
            <pre style={mono}>{code}</pre>
          </div>
        </>
      )}
    </div>
  );
}
