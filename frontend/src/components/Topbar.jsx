import { useState, useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { FONT } from '../constants.js';
import { api } from '../api.js';

/** Red lines above every page: Meta blocks the number, or its access token expired. */
export default function AccountAlerts({ showSettings = true, user, business, onNavigate }) {
  const [unhealthyAccounts, setUnhealthyAccounts] = useState([]);
  const [metaBlocked, setMetaBlocked] = useState(null); // Meta blocks everything; smaller blocks show on the options they affect

  // Poll account health every 60s so the banner appears within a minute
  // of Meta rejecting a token. Cleared instantly when token is updated.
  useEffect(() => {
    setMetaBlocked(null);
    if (!business) { setUnhealthyAccounts([]); return undefined; } // account health is per business
    let cancelled = false;
    const check = () => {
      api.whatsappAccounts.list()
        .then(accs => { if (cancelled) return; const expired = accs.filter(a => a.healthStatus === 'invalid_token'); setUnhealthyAccounts(expired); setMetaBlocked(!expired.length && accs.some(a => a.metaLevel === 'blocked') ? 'blocked' : null); })
        .catch(() => {});
    };
    check();
    const t = setInterval(check, 60000);
    return () => { cancelled = true; clearInterval(t); };
  }, [business?.id]);

  return (
    <>
    {metaBlocked && (
      <div role="status" style={{ background: '#A32D2D', color: '#fff', padding: '8px 16px', fontSize: 13, fontFamily: FONT, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', fontWeight: 500 }}>
        <span>WhatsApp is blocked by Meta. Messages are not being sent.{user?.role === 'admin' ? '' : ' Tell your Rarevo admin.'}</span>
        {user?.role === 'admin' && <button onClick={() => onNavigate('businesses')} style={{ height: 28, padding: '0 12px', borderRadius: 6, border: '1px solid #fff', background: 'transparent', color: '#fff', fontFamily: FONT, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>See why</button>}
      </div>
    )}
    {unhealthyAccounts.length > 0 && (
      <div
        onClick={showSettings ? () => onNavigate('admin-settings') : undefined}
        style={{
          background: '#A32D2D', color: '#fff', padding: '8px 16px',
          fontSize: 12, fontFamily: FONT, display: 'flex', alignItems: 'center',
          justifyContent: 'center', gap: 8, cursor: 'pointer', fontWeight: 500,
        }}
      >
        <AlertTriangle size={14} />
        <span>
          Access token expired for {unhealthyAccounts.map(a => a.displayName).join(', ')}{user?.role === 'admin' ? ' — click to update in Settings → WhatsApp Accounts' : '. Messages cannot be sent. Tell your Rarevo admin.'}
        </span>
      </div>
    )}
    </>
  );
}
