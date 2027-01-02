// What people see before they sign in: what Rarevo does, how an account is made, and the four logins.
import { useRef, useState } from 'react';
import { Check, Database, Server, Building2, Headset, Users, ShieldCheck, ArrowRight, MessageCircle, BookOpen } from 'lucide-react';
import { CardBody, cardFrame, dotStyle, edgePath, handlePos, nodeH, outputHandlesOf } from '../../components/flowCards.jsx';
import { SERVICES, USES } from '../../serviceList.js';
import { PublicPage, TopBar, Footer, Bubble, Ticks, supportLink } from './ui.jsx';

const STEPS = [
  ['You send a request', 'Tell us your business name, what you need and how to reach you. It takes about two minutes.'],
  ['Our support team guides you', 'We contact you, answer your questions and check that your number is ready.'],
  ['We open your account', 'The super admin approves it, switches on the options you need and gives you your own login page.'],
  ['You connect your number', 'We go through the Meta steps with you. Then your first automation can start.'],
];
export const LOGINS = [
  { key: 'business', label: 'Business admin', hint: 'You own or manage a business that uses Rarevo', Icon: Building2 },
  { key: 'support', label: 'Support team', hint: 'You answer customers for a business', Icon: Headset },
  { key: 'team', label: 'Rarevo team', hint: 'You work for Rarevo and look after businesses', Icon: Users },
  { key: 'admin', label: 'Super admin', hint: 'You run Rarevo and approve new accounts', Icon: ShieldCheck },
];
export const loginRoute = { business: 'login', support: 'support-login', team: 'team-login', admin: 'admin-login' };

const FLOW = [
  { id: 'a', type: 'trigger', triggerKind: 'keyword', keyword: 'Hi, Hello, Price', x: 14, y: 72 },
  { id: 'b', type: 'choice', title: 'Ask: Service', question: 'Welcome! What do you need?', options: [{ id: '1', title: 'Website' }, { id: '2', title: 'Marketing' }], x: 400, y: 14 },
  { id: 'c', type: 'message', messageMode: 'direct', directType: 'text', directData: { body: 'Great! When do you want to start?' }, x: 790, y: 14 },
  { id: 'd', type: 'handoff', title: 'Human handoff', internalNote: 'New lead for marketing. Please reply.', x: 790, y: 238 },
];
const LINES = [['a', 'default', 'b'], ['b', 'opt_1', 'c'], ['b', 'opt_2', 'd']];
function FlowPicture() {
  const by = Object.fromEntries(FLOW.map(n => [n.id, n])); const used = new Set(LINES.flatMap(([f, h, t]) => [f + h, t]));
  const dot = (n, p, on, k) => <span key={k} style={{ ...dotStyle(n, on), position: 'absolute', left: p.x, top: p.y, transform: 'translate(-50%,-50%)' }} />;
  const H = Math.max(...FLOW.map(n => n.y + nodeH(n))) + 16;
  return <div className="home-flow" tabIndex={0} role="img" aria-label="An automation: a customer writes Hi, gets a question with buttons, and each button leads to the next step."><div aria-hidden style={{ position: 'relative', width: 1076, height: H, margin: '0 auto' }}>
    <svg width="1076" height={H} style={{ position: 'absolute', inset: 0 }}>{LINES.map(([f, h, t]) => { const a = handlePos(by[f], 'output', h); const b = handlePos(by[t], 'input'); return <path key={f + h} d={edgePath(a.x, a.y, b.x, b.y)} fill="none" stroke="#7C8B86" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 7" />; })}</svg>
    {FLOW.map(n => <div key={n.id} style={{ ...cardFrame(n, false), lineHeight: 1.4 }}><CardBody n={n} /></div>)}
    {FLOW.map(n => [n.type !== 'trigger' && dot(n, handlePos(n, 'input'), used.has(n.id), `${n.id}i`), ...outputHandlesOf(n).map(h => dot(n, handlePos(n, 'output', h), used.has(n.id + h), n.id + h))])}
  </div></div>;
}

/** One kind of business at a time: what it uses Rarevo for, and one message its customer gets. */
function Uses({ go }) {
  const [at, setAt] = useState(USES[0].key); const u = USES.find(x => x.key === at);
  return <><div className="home-tabs" role="group" aria-label="Kind of business">{USES.map(x => <button key={x.key} type="button" aria-pressed={x.key === at} onClick={() => setAt(x.key)}>{x.label}</button>)}</div>
    <div className="home-use"><div><h3 style={{ fontSize: 22 }}>{u.label}</h3><ul>{u.uses.map(t => <li key={t}><Check size={21} color="#008069" />{t}</li>)}</ul><button type="button" className="pub-btn" onClick={() => go('create-account')}>Ask for this <ArrowRight size={19} /></button></div>
      <div className="pub-wall home-say"><Bubble>{u.say}</Bubble><Bubble out>Thank you!</Bubble></div></div></>;
}

const CSS = `
.home-hero{display:grid;grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);gap:28px;align-items:center}
.home-hero h1{font-size:clamp(33px,4.3vw,52px);font-weight:700}
.home-pic{position:relative;height:clamp(440px,46vw,580px);max-width:540px;width:100%;margin:0 auto}
.home-disc{position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:min(440px,88%);height:74%;border-radius:220px 220px 0 0;background:var(--b)}
.home-pic img{position:absolute;left:52%;bottom:0;transform:translateX(-50%);height:96%;width:auto;max-width:none}
.home-b{position:absolute!important;z-index:2;font-size:16px!important;max-width:215px!important}
.home-sec{padding-top:76px;padding-bottom:76px}
.home-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:48px;margin-top:26px}
.home-row{display:flex;gap:15px;align-items:center;padding:16px 0;border-bottom:1px solid var(--line)}
.home-tabs{display:flex;flex-wrap:wrap;gap:9px;margin:26px 0 20px}.home-tabs button{min-height:44px;padding:0 18px;border:none;border-radius:22px;background:#EAF2EE;color:var(--ink);font-family:inherit;font-size:16px;font-weight:600;cursor:pointer}.home-tabs button:hover{background:#DCEBE4}.home-tabs button[aria-pressed=true]{background:var(--g);color:#fff}
.home-use{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border-radius:18px;overflow:hidden;box-shadow:0 0 0 1px var(--line)}.home-use>div:first-child{padding:30px 32px}.home-use ul{list-style:none;margin:16px 0 24px;padding:0;display:grid;gap:11px;min-height:190px;align-content:start}.home-use li{display:flex;gap:11px}.home-use li svg{flex-shrink:0;margin-top:3px}.home-say{padding:30px 32px;display:flex;flex-direction:column;justify-content:center;gap:12px}
.home-svc{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:40px;margin-top:22px}
.home-sys{display:grid;grid-template-columns:1fr auto 1fr auto 1.15fr;gap:16px;align-items:stretch;margin-top:30px}.home-sys>svg{align-self:center}.home-sys>div{padding:20px;border-radius:14px;background:#fff;box-shadow:0 1px 2px rgba(11,20,26,.14)}.home-sys>svg{color:var(--g)}
.home-flow{overflow-x:auto;margin-top:28px;padding:10px 0}
.home-steps{list-style:none;margin:28px 0 0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:26px}
.home-steps li>b{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:var(--g);color:#fff;font-size:18px;margin-bottom:12px}
.home-logins{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:26px}
.home-login{display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:20px;border:none;border-radius:14px;background:#fff;color:var(--ink);font-family:inherit;text-align:left;cursor:pointer;box-shadow:0 1px 2px rgba(11,20,26,.14)}.home-login:hover{box-shadow:0 0 0 2px var(--g)}
.home-help{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:56px}
@media(max-width:1000px){.home-svc{grid-template-columns:repeat(2,minmax(0,1fr))}.home-sys{grid-template-columns:minmax(0,1fr)}.home-sys>svg{transform:rotate(90deg);justify-self:center}.home-steps,.home-logins{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:820px){.home-flow>div{zoom:.72}.home-hero,.home-help{grid-template-columns:minmax(0,1fr)}.home-use{grid-template-columns:minmax(0,1fr)}.home-use>div:first-child,.home-say{padding:22px 20px}.home-use ul{min-height:0}.home-pic{height:470px;max-width:480px}.home-sec{padding-top:52px;padding-bottom:52px}.home-help{gap:36px}}
@media(max-width:560px){.home-svc{grid-template-columns:minmax(0,1fr)}.home-tabs{flex-wrap:nowrap;overflow-x:auto;margin-left:-16px;margin-right:-16px;padding:2px 16px 6px}.home-tabs button{flex-shrink:0}.home-pic{height:400px}.home-pic img{left:54%}.home-b{font-size:14.5px!important;max-width:150px!important}.home-steps{grid-template-columns:minmax(0,1fr)}.home-steps li{display:grid;grid-template-columns:38px 1fr;column-gap:14px}.home-steps li>b{grid-row:span 2;margin:0}.home-logins{grid-template-columns:minmax(0,1fr);gap:10px}.home-login{flex-direction:row;align-items:center;padding:14px}.home-cta{flex-direction:column;align-items:stretch!important}}
`;

export default function HomePage({ go }) {
  const use = useRef(null); const get = useRef(null); const how = useRef(null); const log = useRef(null);
  const to = (r) => () => r.current?.scrollIntoView({ block: 'start' });
  const help = supportLink('Hi, I want to use Rarevo for my business.');
  return <PublicPage><style>{CSS}</style>
    <TopBar go={go} links={[['Uses', to(use)], ['Services', to(get)], ['How it works', to(how)], ['Connect your number', () => go('connect-guide')]]} />
    <main>
      <div className="pub-wall" style={{ overflow: 'hidden' }}><div className="pub-in home-hero" style={{ paddingTop: 34 }}>
        <div style={{ paddingBottom: 34 }}><h1>Answer every customer on WhatsApp, day and night</h1>
          <p style={{ fontSize: 19, marginTop: 18, maxWidth: '34em', color: '#30463F' }}>Rarevo replies with buttons, saves each lead and calls your team when a person is needed. All on your own business number.</p>
          <div className="home-cta" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 28, alignItems: 'center' }}><button type="button" className="pub-btn" onClick={() => go('create-account')}>Create account <ArrowRight size={19} /></button><a className="pub-btn line" href={help} target="_blank" rel="noreferrer"><MessageCircle size={19} /> Talk to support</a></div>
          <p style={{ marginTop: 20 }}>Already have an account? <button type="button" className="pub-link" onClick={to(log)}>Log in</button></p></div>
        <div className="home-pic"><span className="home-disc" /><img src="/home/person-with-phone.webp" alt="A smiling person in a suit holding a phone" width="760" height="1185" />
          <div className="pub-bub in home-b" style={{ left: 0, top: '9%' }}>Hi, I need a website</div>
          <div className="pub-bub out home-b" style={{ right: 0, top: '30%' }}><Ticks />Hi! What should it do for you?</div>
          <div className="home-b" aria-hidden style={{ right: 0, top: 'calc(30% + 76px)', width: 200, display: 'grid', gap: 4 }}>{['Show my business', 'Take bookings'].map(t => <span key={t} style={{ background: '#fff', borderRadius: 10, padding: '7px 8px', textAlign: 'center', color: '#00705C', fontWeight: 600, fontSize: 15, boxShadow: '0 1px 1px rgba(11,20,26,.15)' }}>{t}</span>)}</div>
        </div></div></div>

      <section ref={use} className="pub-in home-sec" style={{ scrollMarginTop: 50 }}><h2>What can you use it for?</h2><p style={{ marginTop: 10, color: 'var(--soft)' }}>Choose your kind of business.</p><Uses go={go} /></section>

      <section ref={get} style={{ background: '#EAF7F1', scrollMarginTop: 50 }}><div className="pub-in home-sec"><h2>Everything Rarevo does</h2><p style={{ marginTop: 10, color: 'var(--soft)' }}>Take one service or many. Our team sets them up with you.</p>
        <div className="home-svc">{SERVICES.map(({ key, label, hint, Icon, color }) => <div key={key} className="home-row"><span className="pub-ic" style={{ background: color }}><Icon size={22} /></span><div><h3>{label}</h3><p style={{ color: 'var(--soft)' }}>{hint}</p></div></div>)}</div>
        <button type="button" className="pub-btn" style={{ marginTop: 30 }} onClick={() => go('create-account')}>Choose your services <ArrowRight size={19} /></button></div></section>

      <section className="pub-wall"><div className="pub-in home-sec"><h2>Connect your website or software</h2><p style={{ marginTop: 10, color: '#30463F', maxWidth: '42em' }}>Your customer numbers stay in your own database. Your system only tells Rarevo who should get which message.</p>
        <div className="home-sys"><div><Database size={28} color="#008069" /><h3 style={{ marginTop: 10 }}>Something happens</h3><p style={{ color: 'var(--soft)' }}>Someone orders, a payment is due, or you start an offer.</p></div><ArrowRight size={28} aria-hidden /><div><Server size={28} color="#008069" /><h3 style={{ marginTop: 10 }}>Your system tells Rarevo</h3><p style={{ color: 'var(--soft)' }}>It sends the number and the kind of message. Your developer gets the code.</p></div><ArrowRight size={28} aria-hidden /><div><h3 style={{ marginBottom: 10 }}>Your customer gets it</h3><Bubble style={{ background: 'var(--out)', maxWidth: '100%' }}>Hi Asha, your order RV-1024 is confirmed. The expected delivery date is 12 January.</Bubble></div></div></div></section>

      <section><div className="pub-in home-sec"><h2>Build a conversation with cards</h2><p style={{ marginTop: 10, color: 'var(--soft)', maxWidth: '40em' }}>Each card is one message or question. Draw a line from a button to what happens next. No coding.</p><FlowPicture /></div></section>

      <section ref={how} style={{ background: '#EAF7F1', scrollMarginTop: 50 }}><div className="pub-in home-sec"><h2>How you get your account</h2>
        <ol className="home-steps">{STEPS.map(([t, d], i) => <li key={t}><b aria-hidden>{i + 1}</b><h3>{t}</h3><p style={{ color: 'var(--soft)', marginTop: 4 }}>{d}</p></li>)}</ol>
        <button type="button" className="pub-btn" style={{ marginTop: 32 }} onClick={() => go('create-account')}>Create account <ArrowRight size={19} /></button></div></section>

      <section ref={log} className="pub-wall" style={{ scrollMarginTop: 50 }}><div className="pub-in home-sec"><h2>Log in</h2><p style={{ marginTop: 10, color: '#30463F' }}>Choose who you are. Each login opens only what belongs to it.</p>
        <div className="home-logins">{LOGINS.map(l => <button key={l.key} type="button" className="home-login" onClick={() => go(loginRoute[l.key])}><span className="pub-ic"><l.Icon size={22} /></span><span><span style={{ display: 'block', fontSize: 18, fontWeight: 700 }}>{l.label}</span><span style={{ color: 'var(--soft)', fontSize: 16 }}>{l.hint}</span></span></button>)}</div></div></section>

      <section className="pub-in home-sec home-help">
        <div><h2>Connect your WhatsApp number</h2><p style={{ margin: '12px 0 20px', color: 'var(--soft)' }}>Meta owns WhatsApp, so your number is connected through a Meta business account in your own name. The guide shows each step, and what to prepare.</p><button type="button" className="pub-btn line" onClick={() => go('connect-guide')}><BookOpen size={19} /> Read the guide</button></div>
        <div><h2>Stuck? Ask us</h2><div className="pub-wall" style={{ marginTop: 14, borderRadius: 14, padding: '18px 20px', display: 'grid', gap: 9 }}><Bubble out>I don't know what a Meta account is</Bubble><Bubble>No problem. We do it together with you, step by step.</Bubble></div><a className="pub-btn" style={{ marginTop: 18 }} href={help} target="_blank" rel="noreferrer"><MessageCircle size={19} /> Message support</a></div>
      </section>
    </main><Footer go={go} /></PublicPage>;
}
