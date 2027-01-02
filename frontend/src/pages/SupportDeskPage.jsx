// Support dashboard: the support team's start page. Alerts first, then the
// chat requests to accept (My work), chats waiting for a reply, chats that need
// a template (24h window closed), my chats, customers' answers from flows and
// website forms, and follow-ups due today. Refreshes every 30 seconds.
import { useCallback, useEffect, useState } from 'react';
import { Headset, Clock, FileText, ListChecks, Globe, MousePointerClick, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { C, FONT, PAGE_WIDTH } from '../constants.js';
import { api } from '../api.js';
import SoundSwitch from '../components/SoundSwitch.jsx';
import MyWorkPanel from '../components/MyWorkPanel.jsx';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 };
const openChat = (wa, contact) => { window.location.hash = `#/chats/${wa}/${contact}`; };
function ago(t) {
  if (!t) return '';
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
const ROLE = { support_agent: 'Support team', sales_agent: 'Sales team', supervisor: 'Supervisor', business_manager: 'Manager', business_admin: 'Admin', admin: 'Admin' };

function Section({ icon: Icon, title, count, tone = '#1D4ED8', children, empty }) {
  return (
    <section style={{ ...card, flex: 1, minWidth: 'min(320px, 100%)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Icon size={15} color={tone} />
        <div style={{ fontWeight: 800, fontSize: 13.5, color: C.text, flex: 1 }}>{title}</div>
        {count != null && <span style={{ fontSize: 12, fontWeight: 800, color: tone }}>{count}</span>}
      </div>
      {count === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted, padding: '6px 0' }}>{empty}</div> : children}
    </section>
  );
}
function Row({ title, sub, right, onClick, action, onHandled }) {
  return (
    <div onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.border}`, cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 13, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
        {sub && <div style={{ fontSize: 11.5, color: C.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>}
      </div>
      {right && <span style={{ fontSize: 11, color: C.textMuted, whiteSpace: 'nowrap' }}>{right}</span>}
      {onHandled && <button onClick={(e) => { e.stopPropagation(); onHandled(); }} title="Use this when you already spoke to them by call or somewhere else" style={{ height: 28, padding: '0 10px', borderRadius: 6, border: 'none', background: 'none', color: C.textSecondary, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: FONT, whiteSpace: 'nowrap' }}>Already handled</button>}
      {action && <button onClick={(e) => { e.stopPropagation(); onClick && onClick(); }} style={{ height: 28, padding: '0 10px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.cardBg, color: C.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>{action}</button>}
    </div>
  );
}
const who = (c) => c.name || `+${c.contactNumber || c.contact_number || c.phone || ''}`;

export default function SupportDeskPage({ user }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { api.supportDesk().then(x => { setD(x); setErr(''); }).catch(e => setErr(e.message)); }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const handled = (c) => api.chatRequests.chatHandled(c.waNumber, c.contactNumber).then(load).catch(e => setErr(e.message));

  const name = d?.me?.name || user?.displayName || user?.username || '';
  const role = ROLE[d?.me?.role] || 'Support team';
  const alerts = d ? [
    d.waiting.length > 0 && { tone: ['#FEF3C7', '#B45309'], icon: Clock, text: `${d.waiting.length} customer${d.waiting.length === 1 ? ' is' : 's are'} waiting for a reply`, go: '#sd-waiting' },
    d.needTemplate.length > 0 && { tone: ['#FEE2E2', '#B91C1C'], icon: AlertTriangle, text: `${d.needTemplate.length} chat${d.needTemplate.length === 1 ? '' : 's'} not answered within 24 hours. Send a template to write to them again`, go: '#sd-template' },
    d.followUps.length > 0 && { tone: ['#EDE9FE', '#6D28D9'], icon: ListChecks, text: `${d.followUps.length} follow-up${d.followUps.length === 1 ? '' : 's'} due today`, go: '#sd-follow' },
    d.formLeads.some(l => l.status === 'new') && { tone: ['#DBEAFE', '#1D4ED8'], icon: Globe, text: `${d.formLeads.filter(l => l.status === 'new').length} new website form lead${d.formLeads.filter(l => l.status === 'new').length === 1 ? '' : 's'}`, go: '#sd-forms' },
  ].filter(Boolean) : [];
  const jump = (sel) => { const el = document.querySelector(sel); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div style={{ padding: '22px 28px', fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 16, ...PAGE_WIDTH }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 42, height: 42, borderRadius: 10, background: '#DCFCE7', color: '#15803D', display: 'grid', placeItems: 'center' }}><Headset size={20} /></span>
        <div style={{ flex: '1 1 220px' }}>
          <h1 style={{ margin: 0, fontSize: 22, color: C.text }}>Hi {name || 'there'} 👋</h1>
          <div style={{ fontSize: 12.5, color: C.textMuted }}>Logged in as <b style={{ color: '#15803D' }}>{role}</b>{d?.me?.seesAll ? ' · you see all chats' : ' · your chats'}</div>
        </div>
        <SoundSwitch />
        <button onClick={load} style={{ border: `1px solid ${C.border}`, background: 'transparent', borderRadius: 6, height: 30, padding: '0 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: C.textSecondary, fontFamily: FONT }}><RefreshCw size={12} /> Refresh</button>
      </div>

      {err && <div role="alert" style={{ ...card, padding: 10, color: '#991B1B', background: '#FEF2F2', fontSize: 12.5 }}>{err}</div>}

      <section aria-label="Alerts" style={{ ...card, padding: '10px 16px' }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: C.text, marginBottom: 2 }}>Alerts</div>
        {!d ? <div style={{ fontSize: 12.5, color: C.textMuted, padding: '6px 0' }}>Loading…</div>
          : alerts.length === 0 ? <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#047857', padding: '6px 0' }}><CheckCircle2 size={15} /> All clear — nothing waiting right now.</div>
          : alerts.map((a, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? `1px solid ${C.border}` : 'none' }}>
              <span style={{ width: 30, height: 30, borderRadius: 8, background: a.tone[0], color: a.tone[1], display: 'grid', placeItems: 'center', flexShrink: 0 }}><a.icon size={15} /></span>
              <span style={{ flex: 1, fontSize: 13, color: C.text }}>{a.text}</span>
              <button onClick={() => jump(a.go)} style={{ height: 30, padding: '0 12px', borderRadius: 8, border: `1px solid ${C.border}`, background: C.cardBg, color: C.text, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>Show</button>
            </div>
          ))}
      </section>

      <MyWorkPanel />

      {d && (<>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div id="sd-waiting" style={{ flex: 1, minWidth: 'min(320px, 100%)', display: 'flex' }}>
            <Section icon={Clock} tone="#B45309" title="Waiting for a reply" count={d.waiting.length} empty="No customer is waiting.">
              {d.waiting.slice(0, 15).map(c => <Row key={c.waNumber + c.contactNumber} title={who(c)} sub={[c.unassigned && 'Unassigned', c.lastMessage || 'Photo or file'].filter(Boolean).join(', ')} right={ago(c.lastAt)} action="Reply" onHandled={() => handled(c)} onClick={() => openChat(c.waNumber, c.contactNumber)} />)}
            </Section>
          </div>
          <div id="sd-template" style={{ flex: 1, minWidth: 'min(320px, 100%)', display: 'flex' }}>
            <Section icon={FileText} tone="#B91C1C" title="Past 24 hours — send a template" count={d.needTemplate.length} empty="Nobody was left without an answer. A customer who waits longer than 24 hours shows here.">
              {d.needTemplate.slice(0, 15).map(c => <Row key={c.waNumber + c.contactNumber} title={who(c)} sub={`Last customer message ${ago(c.lastIn)}`} action="Send template" onHandled={() => handled(c)} onClick={() => openChat(c.waNumber, c.contactNumber)} />)}
            </Section>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div id="sd-follow" style={{ flex: 1, minWidth: 'min(320px, 100%)', display: 'flex' }}>
            <Section icon={ListChecks} tone="#6D28D9" title="Follow-ups due today" count={d.followUps.length} empty="No follow-ups due today.">
              {d.followUps.map(f => <Row key={f.id} title={f.name || `+${f.phone}`} sub={`${f.sequence} · step ${Number(f.step_index) + 1}`} right={new Date(f.next_run_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} />)}
            </Section>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <Section icon={MousePointerClick} tone="#B45309" title="Customers' answers (flow options)" count={d.answers.length} empty="No answers yet. They show here when customers pick an option in an 'Ask: pick an option' box.">
            {d.answers.map(a => <Row key={a.id} title={`${a.name || '+' + a.contact_number} → ${a.picked || 'other answer'}`} sub={`${a.automation || ''}${a.picked ? '' : ` · typed: "${a.reply || ''}"`}`} right={ago(a.created_at)} onClick={() => { const wa = d.myChats.concat(d.waiting).find(c => c.contactNumber === a.contact_number)?.waNumber; if (wa) openChat(wa, a.contact_number); }} />)}
          </Section>
          <div id="sd-forms" style={{ flex: 1, minWidth: 'min(320px, 100%)', display: 'flex' }}>
            <Section icon={Globe} tone="#1D4ED8" title="Website form leads" count={d.formLeads.length} empty="No website form leads in the last 30 days.">
              {d.formLeads.map(l => <Row key={l.id} title={`${l.name || 'No name'} · ${l.phone || ''}`} sub={[l.form, l.product, l.requirement].filter(Boolean).join(' · ')} right={l.status === 'new' ? 'NEW' : ago(l.created_at)} onClick={() => { window.location.hash = '#/leads'; }} />)}
            </Section>
          </div>
        </div>
      </>)}
    </div>
  );
}
