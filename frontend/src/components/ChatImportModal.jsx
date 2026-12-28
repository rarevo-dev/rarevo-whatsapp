import { useState, useEffect, useRef } from 'react';
import { X, Smartphone, FileText, Download } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, maskPhone } from '../constants.js';

const isoDay = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const nice = (d, tz) => new Date(d).toLocaleDateString(undefined, { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

const field = { display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, height: 36, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '0 9px', fontSize: 13, fontFamily: FONT, background: 'var(--c-cardBg, #fff)', color: C.text };
const label = { display: 'block', fontSize: 12, fontWeight: 700, color: C.textSecondary, flex: 1, minWidth: 140 };
const button = (primary, off) => ({
  height: 36, padding: '0 14px', borderRadius: 6, fontWeight: 700, fontSize: 13, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1,
  border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : 'transparent', color: primary ? '#fff' : C.text,
});

const SYNC_TEXT = {
  requested: 'Request sent. Waiting for Meta to start sending chats…',
  receiving: 'Receiving chats from Meta…',
  complete: 'All chats received from Meta.',
};

/** Get old WhatsApp chats into Chats, by date. */
export default function ChatImportModal({ waNumber, onClose, onAdded }) {
  const [tab, setTab] = useState('phone');
  const [info, setInfo] = useState(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const tz = info?.timezone;
  const mine = info?.numbers.find(n => n.waNumber === String(waNumber).replace(/\D/g, ''));

  const load = () => api.chatImport.status().then(setInfo);
  useEffect(() => { load().catch(e => setErr(e.message)); }, []);
  // Default: the last two weeks.
  useEffect(() => {
    if (!tz || from) return;
    setTo(isoDay(Date.now(), tz)); setFrom(isoDay(Date.now() - 13 * 86400000, tz));
  }, [tz, from]);
  // Follow the sync while Meta is still sending.
  const syncing = mine?.status === 'requested' || mine?.status === 'receiving';
  useEffect(() => {
    if (!syncing) return undefined;
    const t = setInterval(() => { load().catch(() => {}); }, 5000);
    return () => clearInterval(t);
  }, [syncing]);

  const run = async (fn) => {
    setBusy(true); setErr(''); setDone('');
    try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const finished = (r) => {
    const skipped = r.skipped ? ` ${plural(r.skipped, 'message')} already in Rarevo.` : '';
    setDone(r.added ? `${plural(r.added, 'message')} added to Chats.${skipped}` : `Nothing new to add.${skipped}`);
    if (r.added) onAdded?.();
  };
  const badDates = !from || !to || from > to;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT }}>
      <div role="dialog" aria-label="Get old chats" onClick={e => e.stopPropagation()} style={{ background: 'var(--c-cardBg, #fff)', borderRadius: 12, width: 600, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', padding: '18px 22px', boxShadow: '0 20px 50px rgba(0,0,0,.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 17, flex: 1, color: C.text }}>Get old chats</h3>
          <button aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
        </div>
        <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {[['phone', Smartphone, 'From WhatsApp'], ['file', FileText, 'From an exported file']].map(([key, Icon, text]) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setErr(''); setDone(''); }}
              style={{ ...button(false), flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, ...(tab === key ? { borderColor: C.primary, color: C.primary, background: C.primaryLight } : {}) }}>
              <Icon size={15} /> {text}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <label style={label}>From<input type="date" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setDone(''); }} style={field} /></label>
          <label style={label}>To<input type="date" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setDone(''); }} style={field} /></label>
        </div>
        {!info ? <div style={{ fontSize: 13, color: C.textMuted }}>{err ? '' : 'Loading…'}</div>
          : tab === 'phone'
            ? <FromMeta {...{ mine, tz, waNumber, from, to, badDates, busy, run, finished, reload: load }} />
            : <FromFile {...{ waNumber, from, to, setFrom, setTo, badDates, busy, run, finished }} />}
        {err && <div role="alert" style={{ fontSize: 13, color: '#B91C1C', marginTop: 12 }}>{err}</div>}
        {done && <div role="status" style={{ fontSize: 13, fontWeight: 700, color: C.green, marginTop: 12 }}>{done}</div>}
      </div>
    </div>
  );
}

function FromMeta({ mine, tz, waNumber, from, to, badDates, busy, run, finished, reload }) {
  const [chats, setChats] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { setChats(null); }, [from, to]);
  const text = { fontSize: 13, color: C.textSecondary, lineHeight: 1.5, margin: '0 0 12px' };
  if (!mine) return <p style={text}>This number is not connected.</p>;

  const show = () => run(async () => {
    const r = await api.chatImport.preview({ waNumber, from, to });
    setChats(r.chats);
    setPicked(new Set(r.chats.filter(c => c.messages > c.already).map(c => c.contact_number)));
  });
  const toggle = (n) => setPicked(p => { const s = new Set(p); if (s.has(n)) s.delete(n); else s.add(n); return s; });
  const fresh = (chats || []).filter(c => c.messages > c.already);

  return (
    <>
      {SYNC_TEXT[mine.status] && <p style={text}>{SYNC_TEXT[mine.status]}{mine.status === 'receiving' ? ` ${mine.progress}%` : ''}</p>}
      {mine.error && <p role="alert" style={{ ...text, color: '#B91C1C' }}>{mine.error}</p>}
      {mine.messages > 0 ? (
        <>
          <p style={text}>Available: {plural(mine.messages, 'message')}, {nice(mine.firstAt, tz)} to {nice(mine.lastAt, tz)}.</p>
          <button onClick={show} disabled={busy || badDates} style={button(!chats, busy || badDates)}>Show chats</button>
          {chats && (chats.length === 0 ? <p style={{ ...text, marginTop: 12 }}>No chats on these dates.</p> : (
            <>
              <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, maxHeight: 240, overflowY: 'auto', margin: '12px 0' }}>
                {chats.map(c => {
                  const left = c.messages - c.already;
                  return (
                    <label key={c.contact_number} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: `1px solid ${C.border}`, fontSize: 13, color: C.text, cursor: left ? 'pointer' : 'default' }}>
                      <input type="checkbox" disabled={!left} checked={picked.has(c.contact_number)} onChange={() => toggle(c.contact_number)} />
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name || `+${maskPhone(c.contact_number)}`}</span>
                      <span style={{ color: C.textMuted, fontSize: 12 }}>{left ? plural(left, 'message') : 'Already added'}</span>
                    </label>
                  );
                })}
              </div>
              {fresh.length > 0 && (
                <button disabled={busy || picked.size === 0} style={button(true, busy || picked.size === 0)}
                  onClick={() => run(async () => { finished(await api.chatImport.add({ waNumber, from, to, contacts: [...picked] })); setChats(null); await reload(); })}>
                  {busy ? 'Adding…' : `Add ${plural(picked.size, 'chat')}`}
                </button>
              )}
            </>
          ))}
        </>
      ) : !['requested', 'receiving'].includes(mine.status) && (
        <>
          <p style={text}>
            Meta sends the phone&apos;s chats (up to 6 months) only once, within 24 hours of connecting the number with chat history sharing turned on.
            If this number was connected earlier, use an exported file instead.
          </p>
          {confirming ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button disabled={busy} style={button(true, busy)} onClick={() => run(async () => { await api.chatImport.request(waNumber); setConfirming(false); await reload(); })}>{busy ? 'Asking Meta…' : 'Yes, request now'}</button>
              <button onClick={() => setConfirming(false)} style={button(false)}>Cancel</button>
            </div>
          ) : <button onClick={() => setConfirming(true)} style={button(true)}>Request chats from Meta</button>}
        </>
      )}
    </>
  );
}

function FromFile({ waNumber, from, to, setFrom, setTo, badDates, busy, run, finished }) {
  const [file, setFile] = useState(null);
  const [chat, setChat] = useState(null);
  const [me, setMe] = useState('');
  const [number, setNumber] = useState('');
  const input = useRef(null);
  const text = { fontSize: 13, color: C.textSecondary, lineHeight: 1.5, margin: '0 0 12px' };

  const choose = (f) => {
    setFile(f || null); setChat(null); setMe(''); setNumber('');
    if (!f) return;
    run(async () => {
      const r = await api.chatImport.checkFile(f);
      setChat(r); setFrom(r.from); setTo(r.to);
      const customer = r.senders.find(s => /^\+?[\d\s()-]{10,}$/.test(s));
      if (customer) { setNumber(customer.replace(/\D/g, '')); setMe(r.senders.find(s => s !== customer) ?? ''); }
      else setMe(null);
    });
  };
  const ready = chat && me !== null && number.replace(/\D/g, '').length >= 10 && !badDates;

  return (
    <>
      <p style={text}>On the phone, open the customer&apos;s chat and choose Export chat, then Without media. Add that file here, one customer at a time.</p>
      <input ref={input} type="file" accept=".txt,.zip,text/plain,application/zip" aria-label="Exported chat file" onChange={e => choose(e.target.files[0])} style={{ fontSize: 13, marginBottom: 12, maxWidth: '100%' }} />
      {chat && (
        <>
          <p style={text}>{plural(chat.messages, 'message')} in this file.</p>
          <fieldset style={{ border: 'none', padding: 0, margin: '0 0 12px' }}>
            <legend style={{ ...label, padding: 0, marginBottom: 6 }}>Which name is your business?</legend>
            {[...chat.senders, ...(chat.senders.length === 1 ? [''] : [])].map(s => (
              <label key={s} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: C.text, marginBottom: 4 }}>
                <input type="radio" name="me" checked={me === s} onChange={() => setMe(s)} /> {s || 'Only the customer wrote'}
              </label>
            ))}
          </fieldset>
          <label style={{ ...label, marginBottom: 12 }}>Customer&apos;s WhatsApp number, with country code
            <input inputMode="tel" value={number} onChange={e => setNumber(e.target.value)} placeholder="919876543210" style={field} />
          </label>
          <button disabled={!ready || busy} style={{ ...button(true, !ready || busy), display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={() => run(async () => {
              finished(await api.chatImport.addFile(file, { waNumber, contactNumber: number, businessSender: me, from, to }));
              setChat(null); setFile(null); if (input.current) input.current.value = '';
            })}>
            <Download size={14} /> {busy ? 'Adding…' : 'Add to Chats'}
          </button>
        </>
      )}
    </>
  );
}
