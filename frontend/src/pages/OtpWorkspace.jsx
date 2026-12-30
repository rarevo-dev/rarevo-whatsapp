import { useState } from 'react';
import { KeyRound, ArrowLeft, LogOut, Lock } from 'lucide-react';
import { C, FONT } from '../constants.js';
import { OtpOverview, OtpCodes, OtpConnect, OtpUsage } from '../components/otp/OtpSections.jsx';
import BusinessTeamPage from './BusinessTeamPage.jsx';

/** The whole screen for a business that only sends login codes: no chats, leads or automations. */
export default function OtpWorkspace({ business, user, bizActions, section, navigate, onBack, onLogout, onChangePassword }) {
  const can = (a) => user?.role === 'admin' || bizActions.includes(a); const [open, setOpen] = useState(false);
  const tabs = [['overview', 'Overview'], ['codes', 'Codes'], ['connect', 'Connect'], ['usage', 'Usage'], ...(can('team.view') || can('team.manage') ? [['team', 'Team']] : [])];
  const now = tabs.some(([k]) => k === section) ? section : 'overview'; const go = (k) => navigate('otp', k); const number = business.accounts?.[0]?.displayPhoneNumber;
  const plain = { display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 40, padding: '0 12px', border: 'none', background: 'none', color: 'inherit', fontFamily: FONT, fontSize: 14, fontWeight: 600, cursor: 'pointer' };
  return <div style={{ height: '100%', overflowY: 'auto', background: '#F4F6F5', fontFamily: FONT, color: C.text }}>
    <header style={{ background: '#10302A', color: '#fff' }}><div style={{ maxWidth: 1120, margin: '0 auto', padding: '14px clamp(14px, 3vw, 26px) 0', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 40, height: 40, borderRadius: 10, background: '#fff', color: '#10302A', display: 'grid', placeItems: 'center', flexShrink: 0 }}><KeyRound size={21} /></span>
        <div style={{ flex: '1 1 180px', minWidth: 0 }}><div style={{ fontSize: 18, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>{business.name}</div><div style={{ fontSize: 13.5, color: '#CFE3DC' }}>WhatsApp login codes{number ? `, from +${number}` : ''}</div></div>
        {onBack && <button style={plain} onClick={onBack}><ArrowLeft size={16} /> All businesses</button>}
        <div style={{ position: 'relative' }}><button aria-expanded={open} aria-label="Your account" style={{ ...plain, width: 40, padding: 0, justifyContent: 'center', borderRadius: '50%', background: '#2A5A4F', fontWeight: 700 }} onClick={() => setOpen(!open)}>{(user.displayName || user.email || '?').charAt(0).toUpperCase()}</button>
          {open && <div style={{ position: 'absolute', right: 0, top: 46, zIndex: 20, minWidth: 210, background: '#fff', color: C.text, border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: C.shadowMd, padding: 6 }}><div style={{ padding: '8px 12px', fontSize: 13.5, overflowWrap: 'anywhere', color: '#4B5563' }}>{user.email}</div><button style={plain} onClick={() => { setOpen(false); onChangePassword(); }}><Lock size={15} /> Change password</button><button style={plain} onClick={onLogout}><LogOut size={15} /> Sign out</button></div>}</div>
      </div>
      <nav aria-label="Main menu" style={{ display: 'flex', gap: 2, overflowX: 'auto', marginTop: 12 }}>{tabs.map(([k, t]) => <button key={k} aria-current={now === k ? 'page' : undefined} onClick={() => go(k)} style={{ ...plain, minHeight: 46, padding: '0 clamp(9px, 2.6vw, 14px)', whiteSpace: 'nowrap', flexShrink: 0, color: now === k ? '#fff' : '#CFE3DC', borderBottom: `3px solid ${now === k ? '#5FD3A9' : 'transparent'}` }}>{t}</button>)}</nav>
    </div></header>
    {business.status === 'paused' && <p role="status" style={{ margin: 0, padding: '10px 20px', textAlign: 'center', background: '#FEF3C7', color: '#92400E', fontSize: 14.5, fontWeight: 600 }}>This business is paused. No codes are sent.</p>}
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: '22px clamp(14px, 3vw, 26px) 50px', boxSizing: 'border-box' }}>
      {now === 'overview' ? <OtpOverview canManage={can('integrations.manage')} go={go} /> : now === 'codes' ? <OtpCodes /> : now === 'connect' ? <OtpConnect canManage={can('integrations.manage')} /> : now === 'usage' ? <OtpUsage canLimit={can('limits.edit')} /> : <BusinessTeamPage slug={business.slug} user={user} bizActions={bizActions} />}
    </main>
  </div>;
}
