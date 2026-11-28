// Public page for an invitation link (#/invite/<token>): shows the business and role,
// lets a new person choose their password, or an existing user confirm theirs.
import { useState, useEffect } from 'react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const inp = { border: `1.5px solid ${C.border}`, borderRadius: 3, padding: '10px 12px', fontSize: 14, fontFamily: FONT, width: '100%', boxSizing: 'border-box', background: '#fff', color: C.text };

export default function InviteAcceptPage({ token, onDone }) {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  useEffect(() => { api.invites.get(token).then(i => { setInfo(i); setName(i.name || ''); }).catch(e => setErr(e.message)); }, [token]);
  const accept = async (e) => {
    e.preventDefault(); setErr('');
    if (!info.existingAccount && pw !== pw2) { setErr('The two passwords do not match'); return; }
    setBusy(true);
    try { setDone(await api.invites.accept(token, { name, password: pw })); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <div style={{ minHeight: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: C.pageBg, fontFamily: FONT, padding: 16 }}>
      <div style={{ background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 3, padding: '26px 28px', width: 420, maxWidth: '100%', boxShadow: C.shadowSm }}>
        <h1 style={{ fontSize: 20, margin: '0 0 6px', color: C.text }}>Join the team</h1>
        {!info && !err && <div style={{ color: C.textMuted, fontSize: 13 }}>Checking your invitation…</div>}
        {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 13, margin: '8px 0' }}>{err}</div>}
        {done ? (<>
          <p style={{ fontSize: 14, color: C.text }}>You're in! You now have access to <b>{done.businessName}</b>.</p>
          <button onClick={onDone} style={{ height: 40, width: '100%', border: 'none', borderRadius: 3, background: C.primary, color: '#fff', fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>Sign in as {done.email}</button>
        </>) : info && (
          <form onSubmit={accept}>
            <p style={{ fontSize: 13.5, color: C.textSecondary, margin: '0 0 14px' }}>
              <b style={{ color: C.text }}>{info.businessName}</b> invited <b style={{ color: C.text }}>{info.email}</b> as <b style={{ color: C.text }}>{info.roleLabel}</b>.
            </p>
            {info.existingAccount ? (<>
              <label style={{ fontSize: 12, fontWeight: 700, color: C.textSecondary }} htmlFor="pw">You already have an account. Enter its password to join:</label>
              <input id="pw" style={{ ...inp, marginTop: 5 }} type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} required />
            </>) : (<>
              <label style={{ fontSize: 12, fontWeight: 700, color: C.textSecondary }} htmlFor="nm">Your name</label>
              <input id="nm" style={{ ...inp, margin: '5px 0 10px' }} value={name} onChange={e => setName(e.target.value)} required />
              <label style={{ fontSize: 12, fontWeight: 700, color: C.textSecondary }} htmlFor="pw">Choose a password (at least 8 characters)</label>
              <input id="pw" style={{ ...inp, margin: '5px 0 10px' }} type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} required minLength={8} />
              <label style={{ fontSize: 12, fontWeight: 700, color: C.textSecondary }} htmlFor="pw2">Repeat password</label>
              <input id="pw2" style={{ ...inp, marginTop: 5 }} type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} required />
            </>)}
            <button type="submit" disabled={busy} style={{ marginTop: 16, height: 40, width: '100%', border: 'none', borderRadius: 3, background: C.primary, color: '#fff', fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>{busy ? 'Joining…' : 'Join'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
