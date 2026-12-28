// Support (inside a business): how the team handles customers.
// Tabs: Team report · Quick replies · Office hours & alerts.
import { useCallback, useEffect, useState } from 'react';
import { Headset, BarChart3, MessageSquareText, Clock, RefreshCw, Plus, Trash2, Pencil, X, Save } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, PAGE_WIDTH } from '../constants.js';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT };
const btn = (kind = 'ghost') => ({ height: 34, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT,
  display: 'inline-flex', alignItems: 'center', gap: 6, border: kind === 'primary' ? 'none' : `1.5px solid ${kind === 'danger' ? '#FCA5A5' : C.border}`,
  background: kind === 'primary' ? C.primary : C.cardBg, color: kind === 'primary' ? '#fff' : kind === 'danger' ? '#B91C1C' : C.text });
const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '8px 10px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text, boxSizing: 'border-box' };
const lbl = { fontSize: 12, fontWeight: 700, color: C.textSecondary, display: 'block', margin: '12px 0 4px' };
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_ORDER = ['1', '2', '3', '4', '5', '6', '0'];
const ROLE_LABEL = { business_admin: 'Admin', business_manager: 'Manager', supervisor: 'Supervisor', support_agent: 'Support', sales_agent: 'Sales', campaign_manager: 'Campaigns', analyst: 'Analyst', custom: 'Custom' };

export function fmtDuration(secs) {
  if (secs == null) return '—';
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.round(secs / 60)}m`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ${Math.round((secs % 3600) / 60)}m`;
  return `${Math.round(secs / 86400)}d`;
}

function Notice({ kind = 'error', children }) {
  const c = kind === 'error' ? ['#FEF2F2', '#991B1B'] : ['#F0FDF4', '#166534'];
  return <div role={kind === 'error' ? 'alert' : 'status'} style={{ background: c[0], color: c[1], borderRadius: 8, padding: '9px 12px', fontSize: 12.5, margin: '10px 0' }}>{children}</div>;
}

// ── Team report ──────────────────────────────────────────────────────────────
function TeamReport() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { setErr(''); api.teamReport(days).then(setData).catch(e => setErr(e.message)); }, [days]);
  useEffect(() => { load(); }, [load]);
  const members = data?.members || [];
  const total = (k) => members.reduce((s, m) => s + (m[k] || 0), 0);
  const th = { textAlign: 'left', fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.04em', padding: '10px 12px', borderBottom: `1px solid ${C.border}` };
  const td = { padding: '11px 12px', fontSize: 13, color: C.text, borderBottom: `1px solid ${C.border}` };
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        {[1, 7, 30].map(d => (
          <button key={d} onClick={() => setDays(d)} style={{ ...btn(), background: days === d ? '#111' : C.cardBg, color: days === d ? '#fff' : C.text, borderColor: days === d ? '#111' : C.border }}>
            {d === 1 ? 'Today' : `${d} days`}
          </button>
        ))}
        <button onClick={load} style={btn()}><RefreshCw size={13} /> Refresh</button>
      </div>
      {err && <Notice>{err}</Notice>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        {[['Chats accepted', total('accepted')], ['Messages sent by team', total('messages')], ['Customers waiting now', data?.waiting ?? '–'], ['Waiting too long', data?.overdue ?? '–']].map(([l, v], i) => (
          <div key={l} style={{ ...card, padding: '14px 16px', flex: 1, minWidth: 160 }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: i === 3 && v > 0 ? '#B91C1C' : C.text, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
            <div style={{ fontSize: 12, color: C.textMuted }}>{l}</div>
          </div>
        ))}
      </div>
      <div style={{ ...card, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: FONT }}>
          <thead><tr>
            <th style={th}>Team member</th><th style={th}>Accepted</th><th style={th}>Time to accept</th>
            <th style={th}>Messages sent</th><th style={th}>Customers helped</th><th style={th}>Reply speed</th><th style={th}>Not replied</th><th style={th}>Chats now</th>
          </tr></thead>
          <tbody>
            {!data ? <tr><td style={td} colSpan={8}>Loading…</td></tr>
              : members.length === 0 ? <tr><td style={{ ...td, color: C.textMuted }} colSpan={8}>No team members yet. Add them on the Team page.</td></tr>
              : members.map(m => (
                <tr key={m.userId}>
                  <td style={td}><div style={{ fontWeight: 700 }}>{m.name}</div><div style={{ fontSize: 11.5, color: C.textMuted }}>{ROLE_LABEL[m.role] || m.role}</div></td>
                  <td style={td}>{m.accepted}</td>
                  <td style={td}>{fmtDuration(m.medianAcceptSeconds)}</td>
                  <td style={td}>{m.messages}</td>
                  <td style={td}>{m.customers}</td>
                  <td style={{ ...td, color: m.medianReplySeconds > 3600 ? '#B45309' : C.text }}>{fmtDuration(m.medianReplySeconds)}</td>
                  <td style={{ ...td, color: m.unanswered > 0 ? '#B91C1C' : C.text }}>{m.unanswered}</td>
                  <td style={td}>{m.assignedChats}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p style={{ fontSize: 12, color: C.textMuted, marginTop: 10 }}>
        Time to accept and reply speed are the middle (typical) values. "Not replied" counts customer messages in their chats with no reply from them yet.
        Messages count from today onward, when tracking started.
      </p>
    </div>
  );
}

// ── Quick replies ────────────────────────────────────────────────────────────
function QuickReplies() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(null); // { id?, shortcut, body }
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.quickReplies.list().then(d => setItems(d.items)).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      if (edit.id) await api.quickReplies.update(edit.id, edit); else await api.quickReplies.create(edit);
      setEdit(null); load();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const remove = async (q) => {
    if (!window.confirm(`Delete the quick reply "/${q.shortcut}"?`)) return;
    try { await api.quickReplies.delete(q.id); load(); } catch (e) { setErr(e.message); }
  };
  return (
    <div>
      <p style={{ fontSize: 13, color: C.textSecondary, marginTop: 0 }}>
        Saved answers for common questions. In a chat, type <b>/</b> and pick one (or type <b>/price</b>) to fill the message box.
        You can use <code>{'{{name}}'}</code> for the customer's name.
      </p>
      {err && <Notice>{err}</Notice>}
      {edit ? (
        <div style={{ ...card, padding: 16, marginBottom: 14 }}>
          <label style={lbl} htmlFor="qr-short">Shortcut</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontWeight: 800, color: C.textMuted }}>/</span>
            <input id="qr-short" style={{ ...inp, width: 220 }} value={edit.shortcut} maxLength={32} placeholder="price"
              onChange={e => setEdit({ ...edit, shortcut: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} />
          </div>
          <label style={lbl} htmlFor="qr-body">Message</label>
          <textarea id="qr-body" style={{ ...inp, width: '100%', minHeight: 110, resize: 'vertical' }} value={edit.body} maxLength={4096}
            placeholder="Hi {{name}}, our price list is…" onChange={e => setEdit({ ...edit, body: e.target.value })} />
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button style={btn('primary')} disabled={busy || !edit.shortcut || !edit.body.trim()} onClick={save}><Save size={13} /> {busy ? 'Saving…' : 'Save'}</button>
            <button style={btn()} onClick={() => setEdit(null)}><X size={13} /> Cancel</button>
          </div>
        </div>
      ) : (
        <button style={{ ...btn('primary'), marginBottom: 14 }} onClick={() => setEdit({ shortcut: '', body: '' })}><Plus size={14} /> New quick reply</button>
      )}
      <div style={{ ...card }}>
        {!items ? <div style={{ padding: 16, fontSize: 13, color: C.textMuted }}>Loading…</div>
          : items.length === 0 ? <div style={{ padding: 16, fontSize: 13, color: C.textMuted }}>No quick replies yet.</div>
          : items.map((q, i) => (
            <div key={q.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 16px', borderTop: i ? `1px solid ${C.border}` : 'none' }}>
              <code style={{ fontWeight: 800, fontSize: 13, color: C.primary, minWidth: 90 }}>/{q.shortcut}</code>
              <div style={{ flex: 1, fontSize: 13, color: C.text, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{q.body}</div>
              <button aria-label={`Edit /${q.shortcut}`} style={btn()} onClick={() => setEdit({ id: q.id, shortcut: q.shortcut, body: q.body })}><Pencil size={13} /></button>
              <button aria-label={`Delete /${q.shortcut}`} style={btn('danger')} onClick={() => remove(q)}><Trash2 size={13} /></button>
            </div>
          ))}
      </div>
    </div>
  );
}

// ── Office hours & alerts ────────────────────────────────────────────────────
function OfficeHours({ canEdit }) {
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.supportSettings.get().then(setS).catch(e => setErr(e.message)); }, []);
  if (!s) return err ? <Notice>{err}</Notice> : <div style={{ fontSize: 13, color: C.textMuted }}>Loading…</div>;
  const oh = s.officeHours;
  const setOH = (patch) => { setOk(''); setS({ ...s, officeHours: { ...oh, ...patch } }); };
  const setDay = (k, patch) => setOH({ days: { ...oh.days, [k]: { ...oh.days[k], ...patch } } });
  const save = async () => {
    setBusy(true); setErr(''); setOk('');
    try { setS(await api.supportSettings.save({ officeHours: oh, requestTimeoutMinutes: s.requestTimeoutMinutes })); setOk('Saved'); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const dis = !canEdit;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 720 }}>
      <div style={{ ...card, padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 14.5, color: C.text }}>Office hours</div>
            <div style={{ fontSize: 12.5, color: C.textMuted }}>
              {oh.enabled ? (s.openNow ? 'Open now' : `Closed now${s.nextOpen ? ` · opens ${new Date(s.nextOpen).toLocaleString()}` : ''}`) : 'Off: the team is treated as always open'}
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: C.text }}>
            <input type="checkbox" disabled={dis} checked={oh.enabled} onChange={e => setOH({ enabled: e.target.checked })} /> Use office hours
          </label>
        </div>
        {oh.enabled && (
          <>
            <label style={lbl} htmlFor="oh-tz">Time zone</label>
            <input id="oh-tz" disabled={dis} style={{ ...inp, width: 260 }} value={oh.timezone} onChange={e => setOH({ timezone: e.target.value })} placeholder="Asia/Kolkata" />
            <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '120px 70px 1fr', gap: '8px 12px', alignItems: 'center' }}>
              {DAY_ORDER.map(k => (
                <div key={k} style={{ display: 'contents' }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{DAY_NAMES[k]}</span>
                  <label style={{ fontSize: 12.5, display: 'flex', gap: 5, alignItems: 'center' }}>
                    <input type="checkbox" disabled={dis} checked={oh.days[k].on} onChange={e => setDay(k, { on: e.target.checked })} /> Open
                  </label>
                  <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: C.textMuted }}>
                    {oh.days[k].on ? (<>
                      <input aria-label={`${DAY_NAMES[k]} opens`} type="time" disabled={dis} style={inp} value={oh.days[k].open} onChange={e => setDay(k, { open: e.target.value })} />
                      to
                      <input aria-label={`${DAY_NAMES[k]} closes`} type="time" disabled={dis} style={inp} value={oh.days[k].close} onChange={e => setDay(k, { close: e.target.value })} />
                    </>) : 'Closed'}
                  </span>
                </div>
              ))}
            </div>
            <label style={{ ...lbl, display: 'flex', gap: 8, alignItems: 'center', marginTop: 16 }}>
              <input type="checkbox" disabled={dis} checked={oh.sendClosedMessage} onChange={e => setOH({ sendClosedMessage: e.target.checked })} />
              Reply automatically when a customer writes while closed (once per 12 hours)
            </label>
            {oh.sendClosedMessage && (
              <textarea aria-label="Closed message" disabled={dis} style={{ ...inp, width: '100%', minHeight: 70 }} maxLength={1000} value={oh.closedMessage} onChange={e => setOH({ closedMessage: e.target.value })} />
            )}
            <label style={{ ...lbl, display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" disabled={dis} checked={oh.holdRequests} onChange={e => setOH({ holdRequests: e.target.checked })} />
              Hold "talk to support" requests until we open (no popups or e-mails at night)
            </label>
          </>
        )}
      </div>

      <div style={{ ...card, padding: 18 }}>
        <div style={{ fontWeight: 800, fontSize: 14.5, color: C.text }}>Nobody accepted alert</div>
        <div style={{ fontSize: 12.5, color: C.textMuted, marginBottom: 8 }}>
          If a waiting customer is not accepted in time, alert the business admins, managers and supervisors (bell + e-mail).
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" disabled={dis} checked={s.requestTimeoutMinutes != null}
            onChange={e => { setOk(''); setS({ ...s, requestTimeoutMinutes: e.target.checked ? 10 : null }); }} />
          Alert after
          <input aria-label="Alert after minutes" type="number" min={1} max={1440} disabled={dis || s.requestTimeoutMinutes == null} style={{ ...inp, width: 80 }}
            value={s.requestTimeoutMinutes ?? ''} onChange={e => { setOk(''); setS({ ...s, requestTimeoutMinutes: e.target.value === '' ? '' : Number(e.target.value) }); }} />
          minutes
        </label>
      </div>

      {err && <Notice>{err}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      {canEdit
        ? <div><button style={btn('primary')} disabled={busy} onClick={save}><Save size={13} /> {busy ? 'Saving…' : 'Save settings'}</button></div>
        : <div style={{ fontSize: 12.5, color: C.textMuted }}>Only a business admin or manager can change these settings.</div>}
    </div>
  );
}

export default function SupportPage({ user, bizActions = [] }) {
  const admin = user?.role === 'admin';
  const has = (a) => admin || bizActions.includes(a);
  const tabs = [
    (has('reports.view') || has('team.view') || has('team.manage')) && { id: 'report', label: 'Team report', Icon: BarChart3 },
    has('chats.reply') || has('chats.view') ? { id: 'quick', label: 'Quick replies', Icon: MessageSquareText } : null,
    { id: 'hours', label: 'Office hours & alerts', Icon: Clock },
  ].filter(Boolean);
  const [picked, setPicked] = useState(null);
  // Permissions can arrive after the first render: fall back to the first tab this person may see.
  const tab = tabs.some(t => t.id === picked) ? picked : tabs[0].id;
  const setTab = setPicked;
  return (
    <div style={{ padding: '24px 28px', fontFamily: FONT, ...PAGE_WIDTH }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <Headset size={22} color={C.primary} />
        <h1 style={{ margin: 0, fontSize: 22, color: C.text }}>Support tools</h1>
      </div>
      <p style={{ margin: '0 0 16px', fontSize: 13, color: C.textMuted }}>How your team handles customers: performance, saved answers and office hours.</p>
      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${C.border}`, marginBottom: 18 }}>
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} style={{
            border: 'none', background: 'none', cursor: 'pointer', fontFamily: FONT, fontSize: 13.5, fontWeight: 700, padding: '10px 12px',
            color: tab === t.id ? C.primary : C.textSecondary, borderBottom: `2px solid ${tab === t.id ? C.primary : 'transparent'}`, marginBottom: -1,
            display: 'flex', alignItems: 'center', gap: 6,
          }}><t.Icon size={15} />{t.label}</button>
        ))}
      </div>
      {tab === 'report' && <TeamReport />}
      {tab === 'quick' && <QuickReplies />}
      {tab === 'hours' && <OfficeHours canEdit={has('settings.edit')} />}
    </div>
  );
}
