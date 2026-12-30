import { useState, useEffect } from 'react';
import { api } from '../../api.js';
import { C, FONT } from '../../constants.js';
import { OtpOverview, OtpCodes, OtpConnect, OtpUsage, ACCENT } from '../otp/OtpSections.jsx';

const TABS = [['overview', 'Overview'], ['codes', 'Codes'], ['connect', 'Websites and apps'], ['usage', 'Cost and usage']];
/** Integrations → WhatsApp login codes (OTP), for a business that also uses the rest of Rarevo. */
export default function OtpTab() {
  const [tab, setTab] = useState('overview'); const [canLimit, setCanLimit] = useState(false);
  useEffect(() => { api.myPermissions().then(p => setCanLimit((p?.actions || []).includes('limits.edit'))).catch(() => {}); }, []);
  return <div style={{ padding: 'clamp(16px, 3vw, 32px)', fontFamily: FONT, color: C.text, maxWidth: 1080, boxSizing: 'border-box' }}>
    <nav aria-label="Login codes" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>{TABS.map(([k, t]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)} style={{ minHeight: 40, padding: '0 14px', borderRadius: 8, border: `1.5px solid ${tab === k ? ACCENT : C.border}`, background: '#fff', color: tab === k ? ACCENT : C.text, fontFamily: FONT, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>{t}</button>)}</nav>
    {tab === 'overview' ? <OtpOverview canManage go={setTab} /> : tab === 'codes' ? <OtpCodes /> : tab === 'connect' ? <OtpConnect canManage /> : <OtpUsage canLimit={canLimit} />}
  </div>;
}
