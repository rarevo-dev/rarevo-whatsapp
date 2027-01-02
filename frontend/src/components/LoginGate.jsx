// Signing in, as a chat: who are you, which business, then ID and password. Each answer is part of the address, so
// the Back button works and a business can be given its own link. The server refuses an ID of another category or business.
import { useEffect, useState } from 'react';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { api } from '../api.js';
import BusinessLogo from './BusinessLogo.jsx';
import BusinessPicker from '../pages/BusinessPicker.jsx';
import { SplitPage, ChatWindow, Bubble, Options } from '../pages/public/ui.jsx';
import { LOGINS, loginRoute } from '../pages/public/HomePage.jsx';

export const loginPath = (type, slug) => (slug ? `login/${slug}${type === 'support' ? '/support' : ''}` : loginRoute[type] || 'sign-in');

/** type: '' while nobody has chosen; slug: the business, when it is known. */
export default function LoginGate({ onLogin, go, slug = '', type = '' }) {
  const who = LOGINS.find(l => l.key === type); const ofBusiness = type === 'business' || type === 'support';
  const [biz, setBiz] = useState(null); const [badLink, setBadLink] = useState('');
  const [find, setFind] = useState(''); const [skip, setSkip] = useState(false); // skip: the server finds their business
  const [list, setList] = useState(null); // several businesses for this ID
  const [chooser, setChooser] = useState(null); // Rarevo team: signed in, still has to open one of several businesses
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  useEffect(() => { setBiz(null); setBadLink(''); if (!slug) return undefined; let on = true; api.auth.business(slug).then(b => { if (on) setBiz(b); }).catch(e => { if (on) setBadLink(e.message); }); return () => { on = false; }; }, [slug]);
  useEffect(() => { setError(''); setPassword(''); setList(null); setSkip(false); }, [slug, type]);

  const findBusiness = async (e) => {
    e.preventDefault(); if (!find.trim()) { setError('Type the name of your business.'); return; }
    setError(''); setLoading(true);
    try { const b = await api.auth.business(find.trim(), true); go(loginPath(type, b.slug)); } catch (err) { setError(err.message); } finally { setLoading(false); }
  };
  const signIn = async (forSlug = slug) => {
    if (!email.trim() || !password) { setError('Type your login ID and password.'); return; }
    setError(''); setLoading(true);
    try {
      const { user, businessId, slug: opened } = await api.auth.login(email, password, type, forSlug || undefined);
      if (type === 'team') {
        const mine = await api.businesses.list({ pageSize: 2, slim: true }).catch(() => null);
        if (mine?.total > 1) { setPassword(''); setChooser(user); return; }
        if (mine?.total === 1) { onLogin(user, mine.items[0].id, loginPath(type)); return; }
      }
      onLogin(user, businessId, loginPath(type, forSlug || opened));
    } catch (err) {
      if (err.code === 'CHOOSE_BUSINESS') setList(err.body.businesses);
      else { setError(err.status === 401 ? 'Wrong login ID or password.' : err.message || 'Could not sign in'); if (err.code === 'WRONG_LOGIN') { setPassword(''); setList(null); } }
    } finally { setLoading(false); }
  };

  const needBusiness = ofBusiness && !slug && !skip;
  const back = () => { if (chooser) return; if (slug) go(loginPath(type)); else if (skip) setSkip(false); else if (type) go('sign-in'); else go(''); };
  const types = slug && !type ? LOGINS.slice(0, 2) : LOGINS;
  let reply;
  if (chooser) reply = <><BusinessPicker embedded onOpen={(id) => onLogin(chooser, id, loginPath('team'))} /><button type="button" className="pub-link" style={{ marginTop: 14 }} onClick={async () => { await api.auth.logout().catch(() => {}); setChooser(null); }}>Use another login</button></>;
  else if (badLink) reply = <button type="button" className="pub-btn" style={{ width: '100%' }} onClick={() => go('sign-in')}>Choose again</button>;
  else if (!type) reply = <Options label="Who is signing in?" items={types} onPick={(k) => go(loginPath(k, slug))} />;
  else if (needBusiness) reply = <form onSubmit={findBusiness} style={{ display: 'grid', gap: 12 }}><label className="pub-field">Business name<input autoFocus value={find} onChange={e => setFind(e.target.value)} maxLength={120} /></label><button type="submit" className="pub-btn" disabled={loading}>{loading ? 'Looking…' : 'Next'}</button><button type="button" className="pub-link" onClick={() => { setError(''); setSkip(true); }}>Skip, find it with my login ID</button></form>;
  else if (list) reply = <Options label="Choose your business" items={list.map(b => ({ key: b.slug, label: b.name, hint: who.label }))} onPick={(s) => signIn(s)} />;
  else reply = <form onSubmit={(e) => { e.preventDefault(); signIn(); }} style={{ display: 'grid', gap: 12 }}>
    <label className="pub-field">Login ID or email<input type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus placeholder="Your ID, or you@business.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
    <label className="pub-field">Password<span style={{ position: 'relative', display: 'block' }}><input type={showPw ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} style={{ paddingRight: 50 }} /><button type="button" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(s => !s)} style={{ position: 'absolute', right: 2, top: 2, width: 44, height: 44, border: 'none', background: 'none', color: 'var(--soft)', display: 'grid', placeItems: 'center', cursor: 'pointer' }}>{showPw ? <EyeOff size={19} /> : <Eye size={19} />}</button></span></label>
    <button type="submit" className="pub-btn" disabled={loading}><LogIn size={18} />{loading ? 'Signing in…' : 'Sign in'}</button></form>;

  const name = slug ? (biz ? biz.name : badLink ? 'Login page not found' : 'Loading…') : 'Log in';
  return <SplitPage go={go} title="Log in" heading="Welcome back" text="Choose who you are, then sign in. Your login works only for your own category and your own business.">
    <ChatWindow title={name} sub={who ? `${who.label} login` : 'Rarevo login'} onBack={back} mark={biz ? <BusinessLogo name={biz.name} logoUrl={biz.logoUrl} size={40} /> : undefined} reply={reply}>
      {badLink ? <Bubble bad>{badLink}. Check the link with your admin.</Bubble> : <>
        <Bubble>{chooser ? 'You are signed in. Which business do you want to open?' : 'Hi! Who is signing in?'}</Bubble>
        {who && !chooser && <Bubble out onChange={() => go(...(slug ? ['sign-in', slug] : ['sign-in']))}>{who.label}</Bubble>}
        {ofBusiness && <><Bubble>Which business?</Bubble>{slug && biz && <Bubble out onChange={() => go(loginPath(type))}>{biz.name}</Bubble>}{skip && <Bubble out onChange={() => setSkip(false)}>Find it with my login ID</Bubble>}</>}
        {who && !chooser && !needBusiness && !list && <Bubble>Type your login ID and password.</Bubble>}
        {list && <Bubble>Your ID belongs to more than one business. Which one?</Bubble>}
        {error && <Bubble bad>{error}</Bubble>}</>}
    </ChatWindow></SplitPage>;
}
