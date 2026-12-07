// Chat add-ons used by ChatWindow:
//   useQuickReplies / QuickReplyMenu  type "/" in the message box to insert a saved answer
//   NotesPanel                        internal team notes on this chat (never sent to the customer)
//   WindowBar                         24-hour reply window: "closing soon" warning + "Send template"
//   TemplateSendModal                 send an approved template when the window is closed
import { useCallback, useEffect, useMemo, useState } from 'react';
import { X, StickyNote, Trash2, Clock, Lock, Send, FileText } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const fill = (body, name) => String(body || '').replace(/\{\{\s*name\s*\}\}/gi, name || 'there');

// ── Quick replies ────────────────────────────────────────────────────────────
export function useQuickReplies(text, contactName, setText) {
  const [items, setItems] = useState(null);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const query = /^\/[a-z0-9_-]*$/i.test(text || '') ? text.slice(1).toLowerCase() : null;
  useEffect(() => { if (query != null && items == null) api.quickReplies.list().then(d => setItems(d.items || [])).catch(() => setItems([])); }, [query, items]);
  useEffect(() => { setActive(0); if (query == null) setDismissed(false); }, [query]);
  const matches = useMemo(() => (query == null || !items ? [] : items
    .filter(q => q.shortcut.startsWith(query) || q.body.toLowerCase().includes(query))
    .sort((a, b) => Number(b.shortcut.startsWith(query)) - Number(a.shortcut.startsWith(query)))
    .slice(0, 8)), [items, query]);
  const open = query != null && !dismissed && items != null;
  const pick = useCallback((q) => { setText(fill(q.body, contactName)); setDismissed(true); }, [contactName, setText]);
  // Returns true when the key was handled by the menu.
  const onKeyDown = (e) => {
    if (!open || !matches.length) { if (open && e.key === 'Escape') { setDismissed(true); return true; } return false; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (a + 1) % matches.length); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (a - 1 + matches.length) % matches.length); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[Math.min(active, matches.length - 1)]); return true; }
    if (e.key === 'Escape') { setDismissed(true); return true; }
    return false;
  };
  return { open, matches, active, pick, onKeyDown, empty: items != null && items.length === 0 };
}

export function QuickReplyMenu({ qr }) {
  if (!qr.open) return null;
  return (
    <div role="listbox" aria-label="Quick replies" style={{
      position: 'absolute', left: 16, right: 16, bottom: '100%', marginBottom: 6, zIndex: 20, background: 'var(--c-cardBg, #fff)',
      border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,.14)', overflow: 'hidden', fontFamily: FONT, maxHeight: 300, overflowY: 'auto',
    }}>
      <div style={{ padding: '7px 12px', fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em', borderBottom: `1px solid ${C.border}` }}>
        Quick replies · ↑↓ to choose · Enter to use
      </div>
      {qr.matches.length === 0 ? (
        <div style={{ padding: '10px 12px', fontSize: 12.5, color: C.textMuted }}>
          {qr.empty ? 'No quick replies yet. Add them on the Support page.' : 'No quick reply matches.'}
        </div>
      ) : qr.matches.map((q, i) => (
        <div key={q.id} role="option" aria-selected={i === qr.active} onMouseDown={e => { e.preventDefault(); qr.pick(q); }}
          style={{ padding: '8px 12px', cursor: 'pointer', display: 'flex', gap: 10, background: i === qr.active ? 'var(--c-hover, #F4F4F0)' : 'transparent' }}>
          <code style={{ fontWeight: 800, color: C.primary, fontSize: 12.5, minWidth: 80 }}>/{q.shortcut}</code>
          <span style={{ fontSize: 12.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.body}</span>
        </div>
      ))}
    </div>
  );
}

// ── Internal notes ───────────────────────────────────────────────────────────
export function NotesPanel({ waNumber, contactNumber, onClose, onCount }) {
  const [items, setItems] = useState(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.contactNotes.list(waNumber, contactNumber)
    .then(d => { setItems(d.items); onCount && onCount(d.items.length); }).catch(e => setErr(e.message)), [waNumber, contactNumber, onCount]);
  useEffect(() => { setItems(null); load(); }, [load]);
  const add = async () => {
    if (!text.trim()) return;
    setBusy(true); setErr('');
    try { await api.contactNotes.create({ waNumber, contactNumber, body: text.trim() }); setText(''); load(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const remove = async (n) => {
    if (!window.confirm('Delete this note?')) return;
    try { await api.contactNotes.delete(n.id); load(); } catch (e) { setErr(e.message); }
  };
  return (
    <aside aria-label="Internal notes" style={{
      position: 'absolute', top: 0, right: 0, bottom: 0, width: 320, maxWidth: '100%', zIndex: 30, background: 'var(--c-cardBg, #fff)',
      borderLeft: `1px solid ${C.border}`, boxShadow: '-8px 0 24px rgba(0,0,0,.08)', display: 'flex', flexDirection: 'column', fontFamily: FONT,
    }}>
      <div style={{ padding: '14px 16px', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 8 }}>
        <StickyNote size={16} color="#B45309" />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: C.text }}>Team notes</div>
          <div style={{ fontSize: 11.5, color: C.textMuted }}>Only your team sees these. Never sent to the customer.</div>
        </div>
        <button aria-label="Close notes" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
      </div>
      <div style={{ padding: 12, borderBottom: `1px solid ${C.border}` }}>
        <textarea aria-label="New note" value={text} maxLength={4000} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(); }}
          placeholder="e.g. Wants the black bag in size M, will pay on Friday"
          style={{ width: '100%', minHeight: 70, boxSizing: 'border-box', border: `1.5px solid ${C.border}`, borderRadius: 8, padding: 8, fontSize: 13, fontFamily: FONT, resize: 'vertical', background: '#FFFBEB', color: C.text }} />
        <button onClick={add} disabled={busy || !text.trim()} style={{
          marginTop: 6, height: 32, padding: '0 12px', border: 'none', borderRadius: 6, background: C.primary, color: '#fff', fontWeight: 700, fontSize: 12.5,
          cursor: busy || !text.trim() ? 'not-allowed' : 'pointer', opacity: busy || !text.trim() ? 0.6 : 1, fontFamily: FONT,
        }}>{busy ? 'Saving…' : 'Add note'}</button>
        {err && <div role="alert" style={{ marginTop: 6, fontSize: 12, color: '#B91C1C' }}>{err}</div>}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {!items ? <div style={{ fontSize: 12.5, color: C.textMuted }}>Loading…</div>
          : items.length === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted }}>No notes yet.</div>
          : items.map(n => (
            <div key={n.id} style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '8px 10px' }}>
              <div style={{ fontSize: 13, color: '#1F2937', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{n.body}</div>
              <div style={{ display: 'flex', alignItems: 'center', marginTop: 6, fontSize: 11, color: '#92400E' }}>
                <span style={{ flex: 1 }}>{n.authorName} · {new Date(n.createdAt).toLocaleString()}</span>
                <button aria-label="Delete note" onClick={() => remove(n)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#B45309', padding: 0 }}><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
      </div>
    </aside>
  );
}

// ── 24-hour window ───────────────────────────────────────────────────────────
export function windowSecondsLeft(ws) {
  if (!ws || ws.lastIncomingSecondsAgo == null) return null;
  return Math.max(0, (ws.windowSeconds || 86400) - ws.lastIncomingSecondsAgo);
}
const hm = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.max(1, Math.floor(s / 60))}m`);

export function WindowBar({ windowStatus: ws, onSendTemplate }) {
  if (!ws) return null;
  const left = windowSecondsLeft(ws);
  if (ws.canSendFreeForm) {
    if (left == null || left > 3 * 3600) return null;
    return (
      <div role="status" style={{ padding: '7px 16px', background: '#FFFBEB', borderBottom: '1px solid #FDE68A', fontSize: 12, color: '#92400E', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 6 }}>
        <Clock size={13} />
        <span style={{ flex: 1 }}>Reply window closes in <b>{hm(left)}</b>. After that you can only send an approved template.</span>
      </div>
    );
  }
  return (
    <div style={{ padding: '8px 16px', background: '#FFF3E0', borderBottom: '1px solid #FFB74D', fontSize: 12, color: '#E65100', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 8 }}>
      <Lock size={13} />
      <span style={{ flex: 1 }}>
        {ws.reason ? <>{ws.reason}. Add or activate this number in Settings → WhatsApp Accounts to send.</>
          : ws.lastIncomingSecondsAgo == null ? <>This customer hasn't messaged yet. Start with an approved template.</>
          : <>The 24-hour reply window is closed (last message {Math.floor(ws.lastIncomingSecondsAgo / 3600)}h ago). Send an approved template to restart the chat.</>}
      </span>
      {!ws.reason && onSendTemplate && (
        <button onClick={onSendTemplate} style={{ height: 28, padding: '0 10px', border: 'none', borderRadius: 6, background: '#E65100', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, fontFamily: FONT, flexShrink: 0 }}>
          <FileText size={13} /> Send template
        </button>
      )}
    </div>
  );
}

export function TemplateSendModal({ waNumber, contactNumber, contactName, onClose, onSent }) {
  const [items, setItems] = useState(null);
  const [sel, setSel] = useState(null);
  const [values, setValues] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.chatTemplates(waNumber).then(d => setItems(d.items || [])).catch(e => setErr(e.message)); }, [waNumber]);
  const choose = (t) => {
    setSel(t); setErr('');
    const v = {};
    t.variables.forEach((k, i) => { v[k] = i === 0 && contactName ? contactName : ''; });
    setValues(v);
  };
  const preview = sel ? String(sel.body || '').replace(/\{\{(\d+)\}\}/g, (m, k) => values[k] || m) : '';
  const missing = sel ? sel.variables.some(k => !String(values[k] || '').trim()) : true;
  const send = async () => {
    setBusy(true); setErr('');
    try { await api.sendChatTemplate({ fromNumber: waNumber, toNumber: contactNumber, templateId: sel.id, values }); onSent && onSent(); onClose(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT }}>
      <div role="dialog" aria-label="Send a template" onClick={e => e.stopPropagation()} style={{ background: 'var(--c-cardBg, #fff)', borderRadius: 12, width: 560, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', padding: '18px 22px', boxShadow: '0 20px 50px rgba(0,0,0,.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
          <h3 style={{ margin: 0, fontSize: 17, flex: 1, color: C.text }}>Send a template</h3>
          <button aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: C.textMuted }}>WhatsApp allows only approved templates after 24 hours. When the customer replies, the chat opens again.</p>
        {!items ? <div style={{ fontSize: 13, color: C.textMuted }}>{err || 'Loading…'}</div>
          : items.length === 0 ? <div style={{ fontSize: 13, color: C.textMuted }}>No approved templates for this number yet. Create one on the Templates page.</div>
          : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto', marginBottom: 12 }}>
              {items.map(t => (
                <button key={t.id} onClick={() => choose(t)} style={{
                  textAlign: 'left', border: `1.5px solid ${sel?.id === t.id ? C.primary : C.border}`, background: sel?.id === t.id ? C.primaryLight : 'transparent',
                  borderRadius: 8, padding: '8px 10px', cursor: 'pointer', fontFamily: FONT,
                }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: C.text }}>{t.name} <span style={{ fontWeight: 500, fontSize: 11, color: C.textMuted }}>· {t.language}{t.category ? ` · ${String(t.category).toLowerCase()}` : ''}</span></div>
                  <div style={{ fontSize: 12, color: C.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.body}</div>
                </button>
              ))}
            </div>
          )}
        {sel && (
          <>
            {sel.variables.map(k => (
              <label key={k} style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.textSecondary, marginBottom: 8 }}>
                Value for {`{{${k}}}`}
                <input value={values[k] || ''} onChange={e => setValues({ ...values, [k]: e.target.value })}
                  style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '7px 9px', fontSize: 13, fontFamily: FONT }} />
              </label>
            ))}
            <div style={{ background: '#DCF8C6', borderRadius: 8, padding: '10px 12px', fontSize: 13, color: '#111', whiteSpace: 'pre-wrap', margin: '6px 0 12px' }}>{preview}</div>
          </>
        )}
        {err && items && <div role="alert" style={{ fontSize: 12.5, color: '#B91C1C', marginBottom: 8 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={{ height: 34, padding: '0 14px', border: `1.5px solid ${C.border}`, borderRadius: 6, background: 'transparent', fontWeight: 700, cursor: 'pointer', fontFamily: FONT, color: C.text }}>Cancel</button>
          <button onClick={send} disabled={!sel || missing || busy} style={{
            height: 34, padding: '0 14px', border: 'none', borderRadius: 6, background: C.primary, color: '#fff', fontWeight: 700, fontFamily: FONT,
            cursor: !sel || missing || busy ? 'not-allowed' : 'pointer', opacity: !sel || missing || busy ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: 6,
          }}><Send size={13} /> {busy ? 'Sending…' : 'Send template'}</button>
        </div>
      </div>
    </div>
  );
}
