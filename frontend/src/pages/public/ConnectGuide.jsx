// How a business connects its own WhatsApp number through Meta. Open to everyone, also after signing in.
import { Check, MessageCircle, ExternalLink } from 'lucide-react';
import { PublicPage, TopBar, Footer, supportLink } from './ui.jsx';

const Out = ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" style={{ color: 'var(--g)', fontWeight: 600 }}>{children} <ExternalLink size={14} style={{ verticalAlign: -2 }} aria-label="opens in a new tab" /></a>;
const READY = ['A Facebook login that you use yourself', 'Your legal business name, address and website', 'A business document, such as your GST certificate', 'A phone number that can receive an SMS or a call', 'A card or UPI to pay Meta for messages'];
const CASES = [
  ['A new number', 'The easiest choice. Do not open WhatsApp on it. Keep the SIM ready, because Meta sends a code to it.'],
  ['The number you use in the WhatsApp app', 'Ask us before you do anything. Do not delete your WhatsApp account: your chats could be lost. We check which way is safe for your number.'],
  ['A number another company connected', 'It must be moved, not added as new. Keep everything as it is and ask us first.'],
];
const OWN = [
  ['Make a business portfolio', <>Open <Out href="https://business.facebook.com">business.facebook.com</Out> and create a portfolio with your legal business name. Fill in the business details, and start business verification when Meta offers it.</>],
  ['Make an app for WhatsApp', <>Open <Out href="https://developers.facebook.com/apps">developers.facebook.com/apps</Out>, choose Create app, pick the WhatsApp use case and connect it to your portfolio.</>],
  ['Add your number', 'In the app, open WhatsApp, then API Setup. Add your phone number and type the code that Meta sends to it. Write down the Phone Number ID and the WhatsApp Business Account ID shown there.'],
  ['Make a permanent access token', 'In Business settings, open System users and add one with the Admin role. Give it your app and your WhatsApp account with full control. Then generate a token that never expires, with the permissions whatsapp_business_messaging and whatsapp_business_management.'],
  ['Put the details into Rarevo', 'Your Rarevo contact opens Connect WhatsApp for your business, and the two IDs and the token are entered there. Rarevo checks them with Meta at once.'],
  ['Set the webhook', 'In the app, open WhatsApp, then Configuration. Paste the callback address and verify token that Rarevo shows, and subscribe to messages. Now new messages reach Rarevo.'],
  ['Publish the app and add payment', 'Switch the app to Live. In Billing Hub, add a payment method with INR as the currency. Without it, offers and login codes are not sent.'],
];
const CSS = `.gd{max-width:820px!important;padding-top:52px;padding-bottom:64px}.gd h1{font-size:clamp(32px,5vw,46px);font-weight:700}.gd section{margin-top:52px}.gd h2{font-size:28px}.gd ol{list-style:none;padding:0;margin:20px 0 0;display:grid;gap:22px}.gd ol li{display:grid;grid-template-columns:36px minmax(0,1fr);gap:14px}.gd ol li>b{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--g);color:#fff}.gd p{max-width:42em;overflow-wrap:anywhere}`;

export default function ConnectGuide({ go }) {
  const ask = supportLink('Hi, I need help to connect my WhatsApp number.');
  return <PublicPage title="Connect your number"><style>{CSS}</style><TopBar go={go} />
    <div className="pub-wall" style={{ paddingBottom: 36 }}><div className="pub-in gd" style={{ paddingBottom: 0 }}><h1>Connect your WhatsApp number</h1><p style={{ fontSize: 19, marginTop: 14, color: '#30463F' }}>WhatsApp belongs to Meta, so your number is connected through a Meta account in your own name. You stay the owner of the number. Our support team can go through every step with you.</p>
      <a className="pub-btn" style={{ marginTop: 22 }} href={ask} target="_blank" rel="noreferrer"><MessageCircle size={19} /> Do it with support</a></div></div>
    <main className="pub-in gd" style={{ paddingTop: 0 }}>
      <section><h2>Have this ready</h2><ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 0', display: 'grid', gap: 10 }}>{READY.map(t => <li key={t} style={{ display: 'flex', gap: 11 }}><Check size={21} color="#008069" style={{ flexShrink: 0, marginTop: 3 }} />{t}</li>)}</ul></section>
      <section><h2>Which number do you have?</h2><div style={{ marginTop: 8 }}>{CASES.map(([t, d]) => <div key={t} style={{ padding: '16px 0', borderBottom: '1px solid var(--line)' }}><h3>{t}</h3><p style={{ color: 'var(--soft)', marginTop: 3 }}>{d}</p></div>)}</div></section>
      <section><h2>Way 1: log in with Facebook</h2><p style={{ marginTop: 12 }}>This is the short way. When your Rarevo account is open, our team starts Connect WhatsApp with you. You log in with your own Facebook account, choose your business and number, and type the code from Meta. Rarevo fills in the rest. Meta does not offer this for every account yet, so we tell you if you need way 2.</p></section>
      <section><h2>Way 2: set it up in Meta yourself</h2><ol>{OWN.map(([t, d], i) => <li key={t}><b aria-hidden>{i + 1}</b><div><h3>{t}</h3><p style={{ color: 'var(--soft)', marginTop: 3 }}>{d}</p></div></li>)}</ol></section>
      <section><h2>What Meta charges</h2><p style={{ marginTop: 12 }}>Meta sets its own price for each message, and you pay Meta directly. Offers cost more than login codes and updates. We show you today's prices before you start.</p></section>
      <section style={{ background: '#FFF6DB', borderRadius: 14, padding: '20px 22px' }}><h2 style={{ fontSize: 22 }}>Keep your account safe</h2><p style={{ marginTop: 8 }}>Never send a password, an access token or a code from Meta in a chat, not even to us. You type them yourself, on Meta's page or in Rarevo.</p></section>
      <section><button type="button" className="pub-btn" onClick={() => go('create-account')}>Create account</button></section>
    </main><Footer go={go} /></PublicPage>;
}
