// Shared parts of the pages people see before they sign in: home, log in, create account, connection guide.
// They look like a chat app: green top bar, chat wallpaper, white and green bubbles with ticks.
import { useEffect } from 'react';
import { ArrowLeft, Check, CheckCheck, Pencil } from 'lucide-react';
import RarevoMark from '../../components/RarevoMark.jsx';
import { FONT } from '../../constants.js';

export const SUPPORT_NUMBER = '919177731239'; // the WhatsApp number of Rarevo's support team
export const supportLink = (text) => `https://wa.me/${SUPPORT_NUMBER}?text=${encodeURIComponent(text)}`;
// Same keys as CATEGORIES in backend/src/features.js, in words for a customer.
export const NEEDS = [
  { key: 'full', label: 'Everything', hint: 'Chats, leads, automations, broadcasts and reports' },
  { key: 'basic', label: 'Reply to customers', hint: 'Answer chats and keep contacts' },
  { key: 'support', label: 'Support team', hint: 'Several people answer on one number' },
  { key: 'marketing', label: 'Ads and offers', hint: 'Send offers and follow up leads from ads' },
  { key: 'otp', label: 'Login codes only', hint: 'Send OTP codes from your website or app' },
];
export const NUMBERS = [
  { key: 'new', label: 'A new number', hint: 'It is not on WhatsApp yet' },
  { key: 'app', label: 'My WhatsApp number', hint: 'I use it in the WhatsApp app today' },
  { key: 'api', label: 'Already on the Meta API', hint: 'Another company connected it before' },
  { key: 'unsure', label: 'Not sure yet', hint: 'Our team helps you choose' },
];

const doodle = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220' fill='none' stroke='#e1dacd' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'><path d='M20 26h34a6 6 0 0 1 6 6v16a6 6 0 0 1-6 6H36l-10 9v-9h-6a6 6 0 0 1-6-6V32a6 6 0 0 1 6-6z'/><path d='M120 22c6-9 20-4 18 7-2 8-12 14-18 19-6-5-16-11-18-19-2-11 12-16 18-7z'/><rect x='176' y='22' width='24' height='42' rx='5'/><path d='M185 57h6'/><path d='M28 104l12-12 12 12M32 100v20h16v-20'/><circle cx='112' cy='108' r='16'/><path d='M112 98v10l7 5'/><path d='M172 98h6l6 20h20l5-14h-28'/><circle cx='187' cy='126' r='2.5'/><circle cx='202' cy='126' r='2.5'/><path d='M22 178l14 14 26-28'/><path d='M98 168h32v24H98zM98 168l16 13 16-13'/><path d='M190 162l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z'/><path d='M76 74l8 8M84 74l-8 8M150 150l6 6M72 142h9M150 72v9'/></svg>`);
export const CSS = `
.pub{--g:#008069;--gd:#075E54;--b:#25D366;--ink:#0B2B24;--soft:#4B5F59;--out:#D9FDD3;--wall:#EFEAE2;--line:#DDE5E1;zoom:calc(1 / var(--app-zoom));height:100%;overflow-y:auto;overflow-x:hidden;background:#fff;color:var(--ink);font-family:${FONT};font-size:17px;line-height:1.55;scroll-behavior:smooth}
.pub *{box-sizing:border-box}.pub h1,.pub h2,.pub h3,.pub p{margin:0}.pub h1,.pub h2{text-wrap:balance;letter-spacing:-.02em;line-height:1.14}
.pub h2{font-size:34px;font-weight:700}.pub h3{font-size:18px;font-weight:700;line-height:1.35}
.pub a{color:inherit}.pub :focus-visible{outline:3px solid #0B2B24;outline-offset:2px}.pub-bar :focus-visible{outline-color:#fff}
.pub-in{width:100%;max-width:1160px;margin:0 auto;padding-left:24px;padding-right:24px}
.pub p,.pub li,.pub h1,.pub h2{overflow-wrap:break-word}.pub-wall{background-size:180px;background-color:var(--wall);background-image:url("data:image/svg+xml,${doodle}")}
.pub-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:50px;padding:0 24px;border-radius:25px;border:none;background:var(--b);color:#06382B;font:700 17px ${FONT};text-decoration:none;cursor:pointer;white-space:nowrap}
.pub-btn:hover{background:#1FC15B}.pub-btn:disabled{opacity:.55;cursor:default}
.pub-btn.line{background:#fff;box-shadow:inset 0 0 0 1.5px var(--g);color:var(--g)}.pub-btn.line:hover{background:#EAF7F1}
.pub-btn.small{min-height:42px;padding:0 18px;font-size:16px}.pub-btn.clear{background:none;color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.65)}.pub-btn.clear:hover{background:rgba(255,255,255,.12)}
.pub-link{background:none;border:none;padding:0;color:var(--g);font:600 inherit;font-family:${FONT};font-size:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.pub-bar{position:sticky;top:0;z-index:20;background:var(--g);color:#fff}.pub-bar .pub-in{display:flex;align-items:center;gap:22px;height:66px}
.pub-nav{display:flex;gap:24px;margin:0 auto 0 14px}.pub-nav button{background:none;border:none;padding:8px 0;color:#fff;font:500 16px ${FONT};cursor:pointer;white-space:nowrap}.pub-nav button:hover{text-decoration:underline;text-underline-offset:5px}
.pub-bub{position:relative;width:fit-content;max-width:min(430px,88%);padding:8px 12px;border-radius:10px;background:#fff;box-shadow:0 1px 1px rgba(11,20,26,.15);font-size:16.5px;line-height:1.45;overflow-wrap:anywhere}
.pub-bub.in{border-top-left-radius:0}.pub-bub.out{margin-left:auto;background:var(--out);border-top-right-radius:0}.pub-bub.bad{background:#FDE8E8;color:#8F1D1D}
.pub-bub.in::before,.pub-bub.out::before{content:'';position:absolute;top:0;width:9px;height:13px;background:inherit}.pub-bub.in::before{left:-8px;clip-path:polygon(0 0,100% 0,100% 100%)}.pub-bub.out::before{right:-8px;clip-path:polygon(0 0,100% 0,0 100%)}
.pub-opt{display:flex;align-items:center;gap:13px;width:100%;padding:12px 14px;border:none;border-bottom:1px solid var(--line);background:#fff;color:var(--ink);font-family:${FONT};text-align:left;cursor:pointer}.pub-opt:last-child{border-bottom:none}.pub-opt:hover,.pub-opt[aria-pressed=true]{background:#EAF7F1}
.pub-opt b{display:block;font-size:17px;font-weight:600;line-height:1.35}.pub-opt small{display:block;font-size:15px;color:var(--soft);line-height:1.4}
.pub-ic{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;flex-shrink:0;color:#fff;background:var(--g)}
.pub-field{display:block;font-size:15px;font-weight:600}.pub-field input,.pub-field textarea{display:block;width:100%;margin-top:5px;min-height:48px;padding:11px 14px;border:1.5px solid #B9C7C1;border-radius:10px;background:#fff;color:var(--ink);font:400 17px ${FONT};outline:none}.pub-field input:not(#_):focus,.pub-field textarea:not(#_):focus{border-color:var(--g)!important;box-shadow:0 0 0 3px rgba(0,128,105,.16)}.pub-field input[aria-invalid=true]{border-color:#B42318}
.pub-chat{display:flex;flex-direction:column;width:100%;max-width:520px;height:min(760px,calc(100% - 48px));border-radius:18px;overflow:hidden;box-shadow:0 20px 50px rgba(7,94,84,.22);background:var(--wall)}
.pub-chathead{display:flex;align-items:center;gap:11px;min-height:66px;padding:8px 14px;background:var(--g);color:#fff;flex-shrink:0}
.pub-say{flex:1;min-height:0;overflow-y:auto;padding:18px 18px 20px;display:flex;flex-direction:column;gap:10px}
.pub-reply{flex-shrink:0;background:#F0F2F1;padding:12px 14px;max-height:66%;overflow-y:auto}
.pub-split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);height:100%}
.pub-side{position:relative;background:var(--gd);color:#fff;overflow:hidden;padding:30px 44px 0;display:flex;flex-direction:column}
.pub-main{display:flex;align-items:center;justify-content:center;min-height:0;padding:0 24px}
.pub-steps{display:flex;gap:4px;margin-top:5px}.pub-steps i{height:4px;flex:1;border-radius:2px;background:rgba(255,255,255,.32)}.pub-steps i.on{background:var(--b)}
@media(max-width:1000px){.pub-nav{display:none}.pub-bar .pub-in{gap:10px}.pub-bar .grow{flex:1}}
@media(max-width:900px){.pub-split{grid-template-columns:minmax(0,1fr)}.pub-side{display:none}.pub-main{padding:0}.pub-chat{max-width:none;height:100%;border-radius:0;box-shadow:none}.pub-say,.pub-reply{padding-left:max(16px,calc(50% - 300px));padding-right:max(16px,calc(50% - 300px))}}
@media(max-width:640px){.pub{font-size:16.5px}.pub h2{font-size:27px}.pub-in{padding-left:16px;padding-right:16px}.pub-bar .pub-in{height:58px}}
@media(max-width:420px){.pub-bar .word{display:none}}
@media(prefers-reduced-motion:reduce){.pub{scroll-behavior:auto}}
`;

export function PublicPage({ children, title }) {
  useEffect(() => { const old = document.title; document.title = title ? `${title} | Rarevo` : 'Rarevo | WhatsApp for your business'; return () => { document.title = old; }; }, [title]);
  return <div className="pub"><style>{CSS}</style>{children}</div>;
}
export function Brand({ onClick, size = 36 }) {
  return <button type="button" onClick={onClick} aria-label="Rarevo home" style={{ display: 'flex', alignItems: 'center', gap: 10, border: 'none', background: 'none', padding: 0, color: 'inherit', cursor: 'pointer', fontFamily: FONT, fontSize: 22, fontWeight: 700, letterSpacing: '-.02em' }}><RarevoMark size={size} /><span className="word">Rarevo</span></button>;
}
export function TopBar({ go, links = [] }) {
  return <header className="pub-bar"><div className="pub-in"><Brand onClick={() => go('')} /><nav className="pub-nav" aria-label="On this page">{links.map(([t, f]) => <button key={t} type="button" onClick={f}>{t}</button>)}</nav><span className="grow" />
    <button type="button" className="pub-btn small clear" onClick={() => go('sign-in')}>Log in</button><button type="button" className="pub-btn small" onClick={() => go('create-account')}>Create account</button></div></header>;
}
export function Footer({ go }) {
  return <footer style={{ background: '#0B2B24', color: '#D7E6E0', fontSize: 16 }}><div className="pub-in" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 28px', alignItems: 'center', paddingTop: 28, paddingBottom: 28 }}>
    <Brand onClick={() => go('')} size={30} /><span style={{ flex: 1 }} />
    <button type="button" className="pub-link" style={{ color: 'inherit' }} onClick={() => go('connect-guide')}>Connect your number</button>
    <a href={supportLink('Hi, I need help with Rarevo.')} target="_blank" rel="noreferrer">Support on WhatsApp</a><a href="/privacy-policy.html">Privacy policy</a>
    <span style={{ flexBasis: '100%', fontSize: 15, color: '#9DB8AE' }}>© {new Date().getFullYear()} Rarevo. WhatsApp is a trademark of Meta. Rarevo is a separate company that works with the WhatsApp Business Platform.</span></div></footer>;
}
export const Ticks = () => <CheckCheck size={17} color="#53BDEB" aria-hidden style={{ float: 'right', margin: '5px 0 0 10px' }} />;
/** One message. `out` is the visitor's own answer; `onChange` lets them go back to it. */
export function Bubble({ out, bad, children, onChange, style }) {
  return <div className={`pub-bub ${out ? 'out' : 'in'}${bad ? ' bad' : ''}`} role={bad ? 'alert' : undefined} style={style}>{out && <Ticks />}{children}{onChange && <button type="button" className="pub-link" onClick={onChange} style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, fontSize: 15 }}><Pencil size={13} />Change</button>}</div>;
}
/** The chat on the login and create-account pages: messages above, the thing to fill in below. */
export function ChatWindow({ title, sub, step, steps, onBack, children, reply, mark }) {
  return <section className="pub-chat" aria-label={title}>
    <div className="pub-chathead"><button type="button" aria-label="Back" onClick={onBack} style={{ width: 40, height: 40, border: 'none', borderRadius: 20, background: 'none', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer' }}><ArrowLeft size={22} /></button>{mark || <RarevoMark size={40} />}
      <div style={{ flex: 1, minWidth: 0 }}><h1 style={{ fontSize: 18, fontWeight: 700, letterSpacing: 0, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h1><div style={{ fontSize: 15, lineHeight: 1.3, opacity: .92 }}>{sub}</div>{steps && <div className="pub-steps" aria-hidden>{Array.from({ length: steps }, (_, i) => <i key={i} className={i < step ? 'on' : ''} />)}</div>}</div></div>
    <div className="pub-say pub-wall" ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>{children}</div>{reply && <div className="pub-reply">{reply}</div>}</section>;
}
export function SplitPage({ title, heading, text, go, children }) {
  return <PublicPage title={title}><div className="pub-split"><aside className="pub-side"><Brand onClick={() => go('')} /><div style={{ marginTop: 'clamp(24px,7vh,72px)', maxWidth: 440, position: 'relative', zIndex: 1 }}><div style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.16, letterSpacing: '-.02em', textWrap: 'balance' }}>{heading}</div><p style={{ marginTop: 12, color: '#D3EAE2' }}>{text}</p></div>
    <div aria-hidden style={{ position: 'relative', flex: 1, minHeight: 0, marginTop: 20 }}><span style={{ position: 'absolute', left: '50%', bottom: 0, transform: 'translate(-50%,42%)', width: 'min(520px,118%)', aspectRatio: 1, borderRadius: '50%', background: '#25D366' }} /><img src="/home/person-with-phone.webp" alt="" style={{ position: 'absolute', left: '50%', bottom: 0, transform: 'translateX(-50%)', height: '100%', maxWidth: '100%', objectFit: 'contain', objectPosition: 'bottom' }} /></div></aside>
    <main className="pub-main pub-wall">{children}</main></div></PublicPage>;
}
/** A list to pick one answer from. */
/** Several answers: tick, then press the button below. */
export const Ticks2 = ({ label, items, value, onToggle }) => <div role="group" aria-label={label} style={{ borderRadius: 12, overflow: 'hidden', background: '#fff' }}>{items.map(o => { const on = value.includes(o.key); return <button key={o.key} type="button" className="pub-opt" aria-pressed={on} onClick={() => onToggle(o.key)}><span style={{ width: 26, height: 26, borderRadius: 7, flexShrink: 0, display: 'grid', placeItems: 'center', background: on ? 'var(--g)' : '#fff', boxShadow: `inset 0 0 0 2px ${on ? 'var(--g)' : '#9DB0A8'}`, color: '#fff' }}>{on && <Check size={18} strokeWidth={3} />}</span><span><b>{o.label}</b><small>{o.hint}</small></span></button>; })}</div>;
export const Options = ({ label, items, value, onPick }) => <div role="group" aria-label={label} style={{ borderRadius: 12, overflow: 'hidden', background: '#fff' }}>{items.map(o => <button key={o.key} type="button" className="pub-opt" aria-pressed={value === undefined ? undefined : value === o.key} onClick={() => onPick(o.key)}>{o.Icon && <span className="pub-ic"><o.Icon size={22} /></span>}<span><b>{o.label}</b><small>{o.hint}</small></span></button>)}</div>;
