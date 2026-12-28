import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';
import BusinessLogo from '../components/BusinessLogo.jsx';

/** A person who belongs to several businesses chooses one. Shows only their own.
 *  `embedded`: shown inside the login page, right after the ID and password. */
export default function BusinessPicker({ onOpen, embedded = false }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    api.businesses.list({ page, pageSize: 50, slim: true })
      .then(r => { if (!off) setData(p => (page === 1 ? r : { ...r, items: [...(p?.items || []), ...r.items] })); })
      .catch(e => { if (!off) setErr(e.message); });
    return () => { off = true; };
  }, [page]);
  return (
    <div style={{ width: '100%', maxWidth: 620, margin: '0 auto', padding: embedded ? 0 : '40px 20px', boxSizing: 'border-box', fontFamily: FONT }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, color: C.text, margin: '0 0 6px' }}>Choose your business</h1>
      <p style={{ fontSize: 14, color: C.textSecondary, margin: '0 0 20px' }}>You can switch later from the top of the page.</p>
      {err && <p role="alert" style={{ color: '#B91C1C', fontSize: 14 }}>{err}</p>}
      {!data && !err && <p style={{ color: C.textSecondary, fontSize: 14 }}>Loading…</p>}
      {data && !data.items.length && <p style={{ color: C.text, fontSize: 14 }}>No business is linked to your login yet. Ask your Rarevo admin to add you.</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {(data?.items || []).map(b => (
          <button key={b.id} onClick={() => onOpen(b.id)} style={{
            display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '14px 16px', textAlign: 'left', cursor: 'pointer',
            background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 10, fontFamily: FONT, color: C.text,
          }}>
            <BusinessLogo name={b.name} logoUrl={b.logoUrl} size={42} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 16, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.name}</span>
              {(b.industry || b.status === 'paused') && <span style={{ fontSize: 13, color: C.textSecondary }}>{[b.industry, b.status === 'paused' && 'Paused'].filter(Boolean).join(' · ')}</span>}
            </span>
            <ChevronRight size={18} color={C.textMuted} />
          </button>
        ))}
      </div>
      {data && data.items.length < data.total && <button onClick={() => setPage(p => p + 1)} style={{ marginTop: 14, height: 38, padding: '0 16px', borderRadius: 6, border: `1.5px solid ${C.border}`, background: C.cardBg, color: C.text, fontFamily: FONT, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Show more</button>}
    </div>
  );
}
