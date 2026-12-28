import { useState, useEffect } from 'react';
import { api } from '../../api.js';
import { C, FONT } from '../../constants.js';

const field = { display: 'block', width: '100%', boxSizing: 'border-box', height: 36, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '0 9px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text };
const button = (primary, off) => ({ height: 36, padding: '0 16px', borderRadius: 6, fontSize: 13, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : 'transparent', color: primary ? '#fff' : C.text });
const text = { fontSize: 13, color: C.textSecondary, lineHeight: 1.55, margin: '0 0 14px' };
const code = { background: 'var(--c-surfaceAlt, #F7F7F3)', border: `1px solid ${C.border}`, borderRadius: 6, padding: 12, fontSize: 12, overflowX: 'auto', color: C.text, margin: '0 0 14px' };

/** Integrations → WhatsApp login codes (OTP) for the business's own website or app. */
export default function OtpTab() {
  const [d, setD] = useState(null);
  const [template, setTemplate] = useState('');
  const [key, setKey] = useState('');
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = () => api.otp.get().then(r => { setD(r); setTemplate(t => t || String(r.connection?.templateId || r.templates.find(x => x.status === 'APPROVED')?.id || '')); });
  useEffect(() => { load().catch(e => setErr(e.message)); }, []);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); setAsk(''); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const create = () => run(async () => { setKey((await api.otp.connect(Number(template))).apiKey); });
  const approved = (d?.templates || []).filter(t => t.status === 'APPROVED');
  const base = `${window.location.origin}/api/otp/v1`;

  return (
    <div style={{ padding: '32px 40px', fontFamily: FONT, maxWidth: 720, boxSizing: 'border-box' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: C.text, margin: '0 0 6px' }}>WhatsApp login codes</h1>
      <p style={text}>Send a 6-digit code on WhatsApp when customers log in to your own website or app.</p>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 13, marginBottom: 12 }}>{err}</div>}
      {!d ? (!err && <p style={text}>Loading…</p>) : !approved.length ? (
        <p style={text}>
          {d.templates.length ? `The login code template is not approved yet (${d.templates[0].status.toLowerCase()}). ` : 'You need a login code template approved by Meta. '}
          Open <a href="#/template-builder" style={{ color: C.primary }}>Templates</a>, choose Ready-made, add Login code (OTP), then submit it to Meta.
        </p>
      ) : (
        <>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.textSecondary, marginBottom: 14 }}>Template
            <select value={template} onChange={e => setTemplate(e.target.value)} style={field}>{approved.map(t => <option key={t.id} value={t.id}>{t.name} ({t.language})</option>)}</select>
          </label>
          {key && (
            <div style={{ ...code, borderColor: C.green }}>
              <div style={{ fontFamily: FONT, fontWeight: 700, marginBottom: 6 }}>Copy this key now. It is not shown again.</div>
              <code style={{ overflowWrap: 'anywhere' }}>{key}</code>
              <div style={{ marginTop: 10 }}><button onClick={() => navigator.clipboard?.writeText(key)} style={button(false)}>Copy key</button></div>
            </div>
          )}
          {d.connection && !key && <p style={text}>On. Key ending in {d.connection.last4}{d.connection.lastUsedAt ? `, last used ${new Date(d.connection.lastUsedAt).toLocaleString()}` : ', not used yet'}.</p>}
          {!d.connection ? <button onClick={create} disabled={busy || !template} style={button(true, busy || !template)}>Turn on and create key</button>
            : ask ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, color: C.text }}>
                {ask === 'new' ? 'The old key stops working at once.' : 'Logins that use these codes stop working at once.'}
                <button disabled={busy} onClick={ask === 'new' ? create : () => run(async () => { await api.otp.disconnect(); setKey(''); })} style={button(true, busy)}>{ask === 'new' ? 'Create new key' : 'Turn off'}</button>
                <button onClick={() => setAsk('')} style={button(false)}>Cancel</button>
              </div>
            ) : <div style={{ display: 'flex', gap: 8 }}><button onClick={() => setAsk('new')} style={button(false)}>New key</button><button onClick={() => setAsk('off')} style={button(false)}>Turn off</button></div>}
          <h2 style={{ fontSize: 15, color: C.text, margin: '26px 0 8px' }}>For your website developer</h2>
          <p style={text}>Call these from your server, never from the web page. A code works for 5 minutes and 5 tries. One phone can get one code a minute and 5 an hour.</p>
          <pre style={code}>{`POST ${base}/send
Authorization: Bearer YOUR_KEY
Content-Type: application/json

{ "phone": "919876543210" }`}</pre>
          <pre style={code}>{`POST ${base}/verify
Authorization: Bearer YOUR_KEY
Content-Type: application/json

{ "phone": "919876543210", "code": "123456" }

Correct code:  { "ok": true, "verified": true }`}</pre>
        </>
      )}
    </div>
  );
}
