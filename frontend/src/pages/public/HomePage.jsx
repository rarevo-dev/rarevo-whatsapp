// What people see before they sign in: what Rarevo does, how an account is made, and the four logins.
import { useRef } from 'react';
import { Zap, MessagesSquare, Megaphone, UserPlus, KeyRound, BarChart3, Building2, Headset, Users, ShieldCheck, ArrowRight, MessageCircle, BookOpen } from 'lucide-react';
import { CardBody, cardFrame, dotStyle, edgePath, handlePos, nodeH, outputHandlesOf } from '../../components/flowCards.jsx';
import { PublicPage, TopBar, Footer, Bubble, Ticks, supportLink } from './ui.jsx';

const GET = [
  ['Automations', 'Buttons ask the right questions and save every lead', Zap, '#008069'],
  ['Shared chats', 'Your whole team answers from one number', MessagesSquare, '#1D4ED8'],
  ['Leads', 'Who wrote, what they need and who follows up', UserPlus, '#C2410C'],
  ['Broadcasts', 'Send offers to people who agreed to get them', Megaphone, '#BE123C'],
  ['Login codes', 'OTP codes from your website, app or backend', KeyRound, '#6D28D9'],
  ['Reports', 'See messages, replies and team work', BarChart3, '#A16207'],
];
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
.home-flow{overflow-x:auto;margin-top:28px;padding:10px 0}
.home-steps{list-style:none;margin:28px 0 0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:26px}
.home-steps li>b{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:var(--g);color:#fff;font-size:18px;margin-bottom:12px}
.home-logins{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:26px}
.home-login{display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:20px;border:none;border-radius:14px;background:#fff;color:var(--ink);font-family:inherit;text-align:left;cursor:pointer;box-shadow:0 1px 2px rgba(11,20,26,.14)}.home-login:hover{box-shadow:0 0 0 2px var(--g)}
.home-help{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:56px}
@media(max-width:1000px){.home-steps,.home-logins{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:820px){.home-flow>div{zoom:.72}.home-hero,.home-help{grid-template-columns:minmax(0,1fr)}.home-list{grid-template-columns:minmax(0,1fr)}.home-pic{height:470px;max-width:480px}.home-sec{padding-top:52px;padding-bottom:52px}.home-help{gap:36px}}
@media(max-width:560px){.home-pic{height:400px}.home-pic img{left:54%}.home-b{font-size:14.5px!important;max-width:150px!important}.home-steps{grid-template-columns:minmax(0,1fr)}.home-steps li{display:grid;grid-template-columns:38px 1fr;column-gap:14px}.home-steps li>b{grid-row:span 2;margin:0}.home-logins{grid-template-columns:minmax(0,1fr);gap:10px}.home-login{flex-direction:row;align-items:center;padding:14px}.home-cta{flex-direction:column;align-items:stretch!important}}
`;

export default function HomePage({ go }) {
  const get = useRef(null); const how = useRef(null); const log = useRef(null);
  const to = (r) => () => r.current?.scrollIntoView({ block: 'start' });
  const help = supportLink('Hi, I want to use Rarevo for my business.');
  return <PublicPage><style>{CSS}</style>
    <TopBar go={go} links={[['What you get', to(get)], ['How it works', to(how)], ['Connect your number', () => go('connect-guide')]]} />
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

      <section ref={get} className="pub-in home-sec" style={{ scrollMarginTop: 50 }}><h2>What you get</h2>
        <div className="home-list">{GET.map(([t, d, Icon, color]) => <div key={t} className="home-row"><span className="pub-ic" style={{ background: color }}><Icon size={22} /></span><div><h3>{t}</h3><p style={{ color: 'var(--soft)' }}>{d}</p></div></div>)}</div></section>

      <section style={{ background: '#EAF7F1' }}><div className="pub-in home-sec"><h2>Build a conversation with cards</h2><p style={{ marginTop: 10, color: 'var(--soft)', maxWidth: '40em' }}>Each card is one message or question. Draw a line from a button to what happens next. No coding.</p><FlowPicture /></div></section>

      <section ref={how} className="pub-in home-sec" style={{ scrollMarginTop: 50 }}><h2>How you get your account</h2>
        <ol className="home-steps">{STEPS.map(([t, d], i) => <li key={t}><b aria-hidden>{i + 1}</b><h3>{t}</h3><p style={{ color: 'var(--soft)', marginTop: 4 }}>{d}</p></li>)}</ol>
        <button type="button" className="pub-btn" style={{ marginTop: 32 }} onClick={() => go('create-account')}>Create account <ArrowRight size={19} /></button></section>

      <section ref={log} className="pub-wall" style={{ scrollMarginTop: 50 }}><div className="pub-in home-sec"><h2>Log in</h2><p style={{ marginTop: 10, color: '#30463F' }}>Choose who you are. Each login opens only what belongs to it.</p>
        <div className="home-logins">{LOGINS.map(l => <button key={l.key} type="button" className="home-login" onClick={() => go(loginRoute[l.key])}><span className="pub-ic"><l.Icon size={22} /></span><span><span style={{ display: 'block', fontSize: 18, fontWeight: 700 }}>{l.label}</span><span style={{ color: 'var(--soft)', fontSize: 16 }}>{l.hint}</span></span></button>)}</div></div></section>

      <section className="pub-in home-sec home-help">
        <div><h2>Connect your WhatsApp number</h2><p style={{ margin: '12px 0 20px', color: 'var(--soft)' }}>Meta owns WhatsApp, so your number is connected through a Meta business account in your own name. The guide shows each step, and what to prepare.</p><button type="button" className="pub-btn line" onClick={() => go('connect-guide')}><BookOpen size={19} /> Read the guide</button></div>
        <div><h2>Stuck? Ask us</h2><div className="pub-wall" style={{ marginTop: 14, borderRadius: 14, padding: '18px 20px', display: 'grid', gap: 9 }}><Bubble out>I don't know what a Meta account is</Bubble><Bubble>No problem. We do it together with you, step by step.</Bubble></div><a className="pub-btn" style={{ marginTop: 18 }} href={help} target="_blank" rel="noreferrer"><MessageCircle size={19} /> Message support</a></div>
      </section>
    </main><Footer go={go} /></PublicPage>;
}
