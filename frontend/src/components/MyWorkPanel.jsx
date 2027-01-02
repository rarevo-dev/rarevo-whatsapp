// "My work" — the team member's own dashboard on Home: customers waiting for
// someone to accept, the chats assigned to me, and who is waiting for my reply.
import { useCallback, useEffect, useState } from 'react';
import { Headset, MessageCircle, Clock, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';
import { getBusinessId } from '../tenant.js';
import { useServerEvents } from '../hooks/useServerEvents.js';

const EVENTS = ['chat-request', 'chat-request-closed'];
const openChat = (wa, contact) => { window.location.hash = `#/chats/${wa}/${contact}`; };

function when(ts) {
  if (!ts) return '';
  const d = new Date(ts); const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return d.toLocaleDateString();
}

const card = { background: C.cardBg || '#fff', border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 };

function Stat({ icon: Icon, label, value, tone }) {
  return (
    <div style={{ ...card, padding: 12, flex: 1, minWidth: 140, display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ width: 34, height: 34, borderRadius: 17, display: 'grid', placeItems: 'center', background: tone.bg, color: tone.fg }}><Icon size={17} /></span>
      <div><div style={{ fontSize: 20, fontWeight: 800, color: C.text }}>{value ?? '–'}</div><div style={{ fontSize: 11.5, color: C.textMuted }}>{label}</div></div>
    </div>
  );
}

export default function MyWorkPanel() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    api.myWork().then(d => { setData(d); setErr(''); }).catch(e => setErr(e.message));
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  useServerEvents(useCallback(() => load(), [load]), EVENTS, getBusinessId());

  const handled = async (r) => { setBusy(r.id); try { await api.chatRequests.handled(r.id); } catch (e) { setErr(e.message); } finally { setBusy(null); load(); } };
  const accept = async (r) => {
    setBusy(r.id);
    try { await api.chatRequests.accept(r.id); openChat(r.waNumber, r.contactNumber); }
    catch (e) { setErr(e.message); load(); }
    finally { setBusy(null); }
  };

  const s = data?.stats || {};
  return (
    <section aria-label="My work" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0, fontSize: 16, color: C.text }}>My work</h2>
        <button onClick={load} style={{ border: `1px solid ${C.border}`, background: 'transparent', borderRadius: 6, height: 28, padding: '0 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: C.textSecondary, fontFamily: FONT }}><RefreshCw size={12} /> Refresh</button>
      </div>
      {err && <div role="alert" style={{ ...card, padding: 10, color: '#991B1B', background: '#FEF2F2', fontSize: 12.5 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Stat icon={Headset} label="Customers waiting for a team member" value={s.pending} tone={{ bg: '#DCFCE7', fg: '#15803D' }} />
        <Stat icon={Clock} label="My chats waiting for my reply" value={s.waitingForReply} tone={{ bg: '#FEF3C7', fg: '#B45309' }} />
        <Stat icon={MessageCircle} label="Chats assigned to me" value={s.assigned_total} tone={{ bg: '#DBEAFE', fg: '#1D4ED8' }} />
        <Stat icon={CheckCircle2} label="Accepted today" value={s.accepted_today} tone={{ bg: '#EDE9FE', fg: '#6D28D9' }} />
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ ...card, flex: 1, minWidth: 'min(300px, 100%)' }}>
          <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 10, color: C.text }}>Waiting to be accepted</div>
          {!data ? <div style={{ fontSize: 12.5, color: C.textMuted }}>Loading…</div>
            : data.pending.length === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted }}>Nobody is waiting. New requests pop up on your screen.</div>
            : data.pending.map(r => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.border}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: C.text }}>{r.contactName || `+${r.contactNumber}`}</div>
                  <div style={{ fontSize: 11.5, color: C.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.reason || 'Asked for a team member'} · {when(r.createdAt)}</div>
                </div>
                <button onClick={() => handled(r)} disabled={busy === r.id} title="Use this when you already spoke to them by call or somewhere else" style={{ height: 30, padding: '0 10px', border: `1px solid ${C.border}`, borderRadius: 6, background: C.cardBg, color: C.text, fontWeight: 600, fontSize: 12.5, cursor: 'pointer', fontFamily: FONT }}>Already handled</button>
                <button onClick={() => accept(r)} disabled={busy === r.id} style={{ height: 30, padding: '0 12px', border: 'none', borderRadius: 6, background: '#16A34A', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: FONT }}>{busy === r.id ? '…' : 'Accept'}</button>
              </div>
            ))}
        </div>
        <div style={{ ...card, flex: 1.4, minWidth: 'min(320px, 100%)' }}>
          <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 10, color: C.text }}>My chats</div>
          {!data ? <div style={{ fontSize: 12.5, color: C.textMuted }}>Loading…</div>
            : data.chats.length === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted }}>No chats assigned to you yet. Accept a waiting customer to start.</div>
            : <div style={{ maxHeight: 320, overflow: 'auto' }}>{data.chats.map(c => (
              <div key={`${c.waNumber}/${c.contactNumber}`} onClick={() => openChat(c.waNumber, c.contactNumber)} role="button" tabIndex={0}
                onKeyDown={e => { if (e.key === 'Enter') openChat(c.waNumber, c.contactNumber); }}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 6px', borderTop: `1px solid ${C.border}`, cursor: 'pointer' }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: c.waitingForReply ? '#F59E0B' : 'transparent', flexShrink: 0 }} title={c.waitingForReply ? 'Waiting for your reply' : ''} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: C.text }}>{c.name || `+${c.contactNumber}`}</div>
                  <div style={{ fontSize: 11.5, color: C.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {c.lastDirection === 'outgoing' ? 'You: ' : ''}{c.lastMessage || '(media)'}
                  </div>
                </div>
                <span style={{ fontSize: 11, color: C.textMuted, flexShrink: 0 }}>{when(c.lastAt)}</span>
              </div>
            ))}</div>}
        </div>
      </div>
    </section>
  );
}
