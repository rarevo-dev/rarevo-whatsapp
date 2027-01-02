// "Create account" as a chat: one question at a time. It sends a request; the account itself is opened by the super admin.
import { useState } from 'react';
import { Send, MessageCircle } from 'lucide-react';
import { api } from '../../api.js';
import { SplitPage, ChatWindow, Bubble, Options, NEEDS, NUMBERS, supportLink } from './ui.jsx';

const START = { category: '', businessName: '', industry: '', website: '', contactName: '', phone: '', email: '', numberStatus: '', message: '', companyFax: '' };
const SAVED = 'rarevo.accountRequest'; // a refresh keeps what was filled in
const read = () => { try { return { ...START, ...JSON.parse(sessionStorage.getItem(SAVED) || '{}') }; } catch { return START; } };
const phoneOk = (p) => { const d = p.replace(/\D/g, '').replace(/^0+/, ''); return d.length >= 10 && d.length <= 15; };
const STEP_OF = { businessName: 1, contactName: 2, phone: 2, email: 2, category: 0 };

export default function CreateAccount({ go }) {
  const [v, setV] = useState(read); const [at, setAt] = useState(0); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  const put = (patch) => { const next = { ...v, ...patch }; setV(next); setErr(null); try { sessionStorage.setItem(SAVED, JSON.stringify(next)); } catch { /* storage blocked */ } };
  const open = (i) => { setErr(null); setAt(i); };
  const input = (key, label, extra = {}) => <label className="pub-field">{label}<input value={v[key]} onChange={e => put({ [key]: e.target.value })} aria-invalid={err?.field === key || undefined} {...extra} /></label>;
  const need = (key, text) => ({ field: key, error: text });
  const check = [
    () => null,
    () => v.businessName.trim().length < 2 && need('businessName', 'Please type your business name.'),
    () => (v.contactName.trim().length < 2 ? need('contactName', 'Please type your name.') : !phoneOk(v.phone) ? need('phone', 'Please type a phone number with 10 digits.') : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()) ? need('email', 'Please type a valid email.') : null),
  ];
  const next = (e) => { e?.preventDefault(); const bad = check[at]?.(); if (bad) return setErr(bad); return open(at + 1); };
  const send = async () => {
    setBusy(true); setErr(null);
    try { const r = await api.accountRequests.send({ ...v, category: v.category === 'unsure' ? '' : v.category }); setDone(r); try { sessionStorage.removeItem(SAVED); } catch { /* storage blocked */ } }
    catch (e) { const field = e.body?.field; setErr({ field, error: e.message }); if (field in STEP_OF) setAt(STEP_OF[field]); }
    finally { setBusy(false); }
  };
  const needs = [...NEEDS, { key: 'unsure', label: 'Not sure yet', hint: 'Our team helps you choose' }];
  const bar = (label) => <button type="submit" className="pub-btn" style={{ width: '100%' }}>{label}</button>;

  const asked = [
    ['What do you need WhatsApp for?', needs.find(x => x.key === v.category)?.label],
    ['Which business is it for?', [v.businessName, v.industry, v.website].filter(Boolean).join(', ')],
    ['Who should we contact?', [v.contactName, v.phone, v.email].filter(Boolean).join(', ')],
    ['Which number do you want to use?', NUMBERS.find(x => x.key === v.numberStatus)?.label],
    ['Anything else we should know?', v.message || 'Nothing more'],
  ];
  const replies = [
    <Options key="0" label="What do you need?" items={needs} value={v.category} onPick={(k) => { put({ category: k }); open(1); }} />,
    <form key="1" onSubmit={next} style={{ display: 'grid', gap: 12 }}>{input('businessName', 'Business name', { autoFocus: true, autoComplete: 'organization', maxLength: 120 })}{input('industry', 'What you do (optional)', { placeholder: 'Example: clinic, shop, school', maxLength: 80 })}{input('website', 'Website (optional)', { inputMode: 'url', maxLength: 200 })}{bar('Next')}</form>,
    <form key="2" onSubmit={next} noValidate style={{ display: 'grid', gap: 12 }}>{input('contactName', 'Your name', { autoFocus: true, autoComplete: 'name', maxLength: 120 })}{input('phone', 'Phone number', { type: 'tel', autoComplete: 'tel', placeholder: '98765 43210', maxLength: 24 })}{input('email', 'Email (this becomes your login ID)', { type: 'email', autoComplete: 'email', maxLength: 200 })}{bar('Next')}</form>,
    <Options key="3" label="Which number?" items={NUMBERS} value={v.numberStatus} onPick={(k) => { put({ numberStatus: k }); open(4); }} />,
    <form key="4" onSubmit={next} style={{ display: 'grid', gap: 12 }}><label className="pub-field">Your message (optional)<textarea rows={3} maxLength={1000} autoFocus value={v.message} onChange={e => put({ message: e.target.value })} /></label>{bar('Next')}</form>,
    <div key="5" style={{ display: 'grid', gap: 10 }}><input tabIndex={-1} aria-hidden autoComplete="off" name="company_fax" value={v.companyFax} onChange={e => put({ companyFax: e.target.value })} style={{ position: 'absolute', left: -9999, width: 1, height: 1 }} />
      <button type="button" className="pub-btn" disabled={busy} onClick={send}><Send size={18} />{busy ? 'Sending…' : 'Send my request'}</button><p style={{ fontSize: 15, color: 'var(--soft)', textAlign: 'center' }}>We use these details only to contact you about your account. <a href="/privacy-policy.html" target="_blank" rel="noreferrer">Privacy policy</a></p></div>,
  ];
  const shown = asked.slice(0, done ? asked.length : at);

  return <SplitPage go={go} title="Create account" heading="Get your business on WhatsApp" text="Answer a few questions. Our support team then guides you, and your account is opened for you.">
    <ChatWindow title="Create your account" sub={done ? 'Request sent' : `Step ${Math.min(at + 1, 6)} of 6`} step={done ? 6 : at + 1} steps={6} onBack={() => (done || !at ? go('') : open(at - 1))}
      reply={done ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}><a className="pub-btn" style={{ flex: '1 1 200px' }} target="_blank" rel="noreferrer" href={supportLink(`Hi, I asked for a Rarevo account for ${v.businessName}.`)}><MessageCircle size={18} /> Message support</a><button type="button" className="pub-btn line" style={{ flex: '1 1 160px' }} onClick={() => go('connect-guide')}>See the guide</button></div> : replies[at]}>
      <Bubble>Hi! Let's set up your account. You can change any answer.</Bubble>
      {shown.map(([q, a], i) => <div key={q} style={{ display: 'grid', gap: 10 }}><Bubble>{q}</Bubble><Bubble out onChange={done ? undefined : () => open(i)}>{a}</Bubble></div>)}
      {!done && at < 5 && <Bubble>{asked[at][0]}</Bubble>}
      {!done && at === 5 && <Bubble>That's all. Check your answers above, then send them to us.</Bubble>}
      {err && <Bubble bad>{err.error}</Bubble>}
      {done && <Bubble><b>{done.already ? 'We already have your request.' : 'Thank you! We have your request.'}</b><br />Next: our support team contacts you and guides you. When your account is approved, you get your own login page, login ID and password.</Bubble>}
    </ChatWindow></SplitPage>;
}
