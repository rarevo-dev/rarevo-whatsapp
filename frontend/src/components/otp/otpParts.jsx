import { useState } from 'react';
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

/** Their backend makes the code and checks it; Rarevo only delivers it. */
export const OWN_CODE = {
  'Node.js': (base) => `// On your server. Keep the key in an environment variable, never in the web page.
// Your backend made the code and saved it. This sends it to the customer's WhatsApp.
async function sendOtp(phone, code) {
  const r = await fetch("${base}/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.RAREVO_OTP_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code: String(code) }), // phone with country code: 919876543210
  });
  return r.json(); // { ok: true, id: 51 }  or  { error: "..." }
}

await sendOtp("919876543210", "482913");`,
  PHP: (base) => `<?php
// On your server. Keep the key in a private config file, never in the web page.
// Your backend made the code and saved it. This sends it to the customer's WhatsApp.
function send_otp($phone, $code) {
  $ch = curl_init("${base}/send");
  curl_setopt_array($ch, [
    CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15,
    CURLOPT_HTTPHEADER => ["Authorization: Bearer " . getenv("RAREVO_OTP_KEY"), "Content-Type: application/json"],
    CURLOPT_POSTFIELDS => json_encode(["phone" => $phone, "code" => (string) $code]),
  ]);
  $answer = json_decode(curl_exec($ch), true) ?: [];
  curl_close($ch);
  return $answer; // ["ok" => true, "id" => 51]  or  ["error" => "..."]
}

send_otp("919876543210", "482913");`,
  Python: (base) => `# On your server. Keep the key in an environment variable, never in the web page.
# Your backend made the code and saved it. This sends it to the customer's WhatsApp.
import os, requests

def send_otp(phone, code):
    return requests.post("${base}/send", json={"phone": phone, "code": str(code)}, timeout=15,
                         headers={"Authorization": "Bearer " + os.environ["RAREVO_OTP_KEY"]}).json()

send_otp("919876543210", "482913")  # {"ok": True, "id": 51}  or  {"error": "..."}`,
  'Any backend': (base) => `POST ${base}/send
Authorization: Bearer YOUR_KEY
Content-Type: application/json

{ "phone": "919876543210", "code": "482913" }

Answer:                { "ok": true, "id": 51 }

Did it arrive?
GET  ${base}/codes/51  { "id": 51, "state": "delivered" }

state is sending, sent, delivered, read, failed or unknown`,
};

/** Rarevo makes and checks the code: ready-made code for the developer of the website or app. */
export const CODE = {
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
  Python: (base) => `# On your server. Keep the key in an environment variable, never in the web page.
import os, requests

def call(path, body):
    return requests.post("${base}" + path, json=body, timeout=15,
                         headers={"Authorization": "Bearer " + os.environ["RAREVO_OTP_KEY"]}).json()

# 1. The visitor typed a phone number (with country code) and pressed "Send code"
sent = call("/send", {"phone": "919876543210"})

# 2. The visitor typed the code
if call("/verify", {"phone": "919876543210", "code": "123456"}).get("verified"):
    print("Logged in")`,
  'Any backend': (base) => `POST ${base}/send      { "phone": "919876543210" }
POST ${base}/verify    { "phone": "919876543210", "code": "123456" }
GET  ${base}/codes/ID  did the code reach WhatsApp?
GET  ${base}/usage     this month's numbers

Header on every call:  Authorization: Bearer YOUR_KEY
Code sent:             { "ok": true, "id": 51, "expiresInSeconds": 300 }
Correct code:          { "ok": true, "verified": true }
Reached WhatsApp:      { "id": 51, "state": "delivered", "used": false }`,
};

/** This month's codes, the free number and earlier months. */
export function Usage({ u, canLimit, onSaved }) {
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
