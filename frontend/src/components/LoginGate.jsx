import { useEffect, useState } from 'react';
import { Lock, LogIn, Eye, EyeOff } from 'lucide-react';
import { api } from '../api.js';
import RarevoMark from './RarevoMark.jsx';
import BusinessLogo from './BusinessLogo.jsx';
import BusinessPicker from '../pages/BusinessPicker.jsx';
import { C, FONT } from '../constants.js';

/** Sign-in page. With `slug` it is one business's own page: its name and logo, and only its people get in. */
export const loginPath = (type, slug) => (type === 'admin' ? 'admin-login' : type === 'team' ? 'team-login' : `login/${slug}${type === 'support' ? '/support' : ''}`);
const TYPES = {
  admin: { label: 'Super admin', hint: 'For the owner of Rarevo. Opens every business.' },
  team: { label: 'Rarevo team', hint: 'For people who work for Rarevo. Opens the businesses they look after.' },
  business: { label: 'Business admin', hint: 'For the owner or manager of this business.' },
  support: { label: 'Support team', hint: 'For the people who answer customers.' },
};

export default function LoginGate({ onLogin, slug = '', type = 'admin' }) {
  const types = slug ? ['business', 'support'] : ['admin', 'team'];
  const [others, setOthers] = useState([]); // the login pages this person can use instead
  const pickType = (t) => { setError(''); setOthers([]); window.location.replace(`#/${loginPath(t, slug)}`); };
  const [biz, setBiz] = useState(null);
  const [badLink, setBadLink] = useState('');
  const [chooser, setChooser] = useState(null); // signed in, still has to choose one of several businesses
  useEffect(() => { if (slug) api.auth.business(slug).then(setBiz).catch(e => setBadLink(e.message)); }, [slug]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const signIn = async (as, forSlug) => {
    if (!email || !password) { setError('Email and password required.'); return; }
    setError(''); setOthers([]);
    setLoading(true);
    try {
      const { user, businessId } = await api.auth.login(email, password, as, forSlug || undefined);
      if (as === 'team' && user.role !== 'admin') {
        const mine = await api.businesses.list({ pageSize: 2, slim: true }).catch(() => null);
        if (mine?.total > 1) { setPassword(''); setChooser(user); return; }
        if (mine?.total === 1) { onLogin(user, mine.items[0].id, loginPath(as)); return; }
      }
      onLogin(user, businessId, loginPath(as, forSlug));
    } catch (err) {
      setError(err.message || 'Invalid credentials'); setOthers(err.body?.logins || []);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => { e.preventDefault(); signIn(type, slug); };

  return (
    <div style={{
      display: 'flex',
      width: '100%',
      height: '100%',
      fontFamily: FONT,
    }}>
      {/* Left brand panel — fills full height */}
      <div className="login-brand-panel" style={{
        flex: 1,
        minWidth: 0,
        background: "#0F0F10",
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '48px 64px',
        position: 'relative',
        overflow: 'hidden',
      }}>
        {/* Subtle radial accent */}
        <div style={{
          position: 'absolute',
          top: '-20%',
          right: '-10%',
          width: '60%',
          height: '60%',
          background: 'radial-gradient(circle, rgba(220,38,38,0.15) 0%, transparent 70%)',
          pointerEvents: 'none',
        }} />
        <div style={{
          position: 'absolute',
          bottom: '-20%',
          left: '-10%',
          width: '50%',
          height: '50%',
          background: 'radial-gradient(circle, rgba(83,74,183,0.12) 0%, transparent 70%)',
          pointerEvents: 'none',
        }} />

        <div style={{ position: 'relative', zIndex: 1, maxWidth: 480 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 40 }}>
            <RarevoMark size={56} />
            <div style={{ lineHeight: 1.15 }}>
              <div style={{
                fontSize: 28,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: '#F5F5F2',
              }}>
                Rare<span style={{ color: C.primary }}>vo</span>
              </div>
              <div style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#A1A1AA',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                marginTop: 4,
              }}>
                WhatsApp Automation Platform
              </div>
            </div>
          </div>

          <h1 style={{
            fontSize: 42,
            fontWeight: 800,
            color: '#F5F5F2',
            letterSpacing: '-0.03em',
            lineHeight: 1.15,
            marginBottom: 20,
          }}>
            Manage conversations at scale
          </h1>
          <p style={{
            fontSize: 16,
            color: '#A1A1AA',
            lineHeight: 1.6,
            marginBottom: 40,
          }}>
            Reply to WhatsApp chats, build templates, send broadcasts, and automate responses — all from one place for your team.
          </p>

        </div>

        <a href="#" onClick={e => e.preventDefault()}
          style={{
            position: 'absolute',
            bottom: 32,
            left: 64,
            fontSize: 10,
            fontWeight: 600,
            color: '#52525b',
            letterSpacing: '.06em',
            textTransform: 'uppercase',
            textDecoration: 'none',
            cursor: 'pointer',
          }}
        >
          RAREVO
        </a>
      </div>

      {/* Right form panel */}
      <div className="login-form-panel" style={{
        width: '100%',
        maxWidth: 540,
        minWidth: 'min(360px, 100%)',
        background: C.pageBg,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'safe center', // a long list of businesses must still scroll from its top
        alignItems: 'center',
        padding: '40px 48px',
        overflowY: 'auto',
      }}>
        <div style={{
          width: '100%',
          maxWidth: 400,
        }}>
          {chooser ? <>
            <BusinessPicker embedded onOpen={(id) => onLogin(chooser, id, loginPath('team'))} />
            <button type="button" onClick={async () => { await api.auth.logout().catch(() => {}); setChooser(null); }}
              style={{ marginTop: 18, padding: 0, border: 'none', background: 'none', color: C.primary, fontFamily: FONT, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              Use another login
            </button>
          </> : <>
          {biz && <div style={{ marginBottom: 18 }}><BusinessLogo name={biz.name} logoUrl={biz.logoUrl} size={64} /></div>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <Lock size={14} color={C.primary} />
            <span style={{
              fontSize: 11,
              fontWeight: 700,
              color: C.primary,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
            }}>
              Sign In
            </span>
          </div>
          <h2 style={{
            fontSize: 24,
            fontWeight: 700,
            color: C.text,
            marginBottom: 28,
            letterSpacing: '-0.02em',
          }}>
            {slug ? (biz ? biz.name : badLink ? 'Login page not found' : 'Loading…') : 'Welcome back'}
          </h2>
          {badLink && <p role="alert" style={{ fontSize: 14, color: C.textSecondary, margin: '-14px 0 24px', lineHeight: 1.5 }}>{badLink}. Check the link with your admin.</p>}

          {!badLink && <form onSubmit={handleSubmit}>
            <div role="group" aria-label="Who is signing in" style={{ display: 'flex', gap: 4, padding: 4, background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: 8 }}>
              {types.map(t => <button key={t} type="button" aria-pressed={type === t} onClick={() => pickType(t)} style={{ flex: 1, minHeight: 40, border: 'none', borderRadius: 6, cursor: 'pointer', fontFamily: FONT, fontSize: 14, fontWeight: 700, background: type === t ? C.cardBg : 'transparent', color: type === t ? C.primary : C.textSecondary, boxShadow: type === t ? C.shadowSm : 'none' }}>{TYPES[t].label}</button>)}
            </div>
            <p style={{ fontSize: 13.5, lineHeight: 1.5, color: C.textSecondary, margin: '0 0 20px' }}>{TYPES[type].hint}</p>
            <label style={{ display: 'block', marginBottom: 18 }}>
              <div style={{
                fontSize: 11,
                fontWeight: 700,
                color: C.textSecondary,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                marginBottom: 6,
              }}>
                Email
              </div>
              <input
                type="email"
                autoComplete="username"
                placeholder={slug ? 'you@business.com' : 'admin@rarevoindia.com'}
                value={email}
                onChange={e => setEmail(e.target.value)}
                autoFocus
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: 6,
                  border: `1.5px solid ${C.border}`,
                  fontSize: 14,
                  fontFamily: FONT,
                  outline: 'none',
                  background: C.cardBg,
                  color: C.text,
                  transition: 'border .15s',
                }}
                onFocus={e => (e.target.style.borderColor = C.purple)}
                onBlur={e => (e.target.style.borderColor = C.border)}
              />
            </label>

            <label style={{ display: 'block', marginBottom: 24 }}>
              <div style={{
                fontSize: 11,
                fontWeight: 700,
                color: C.textSecondary,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                marginBottom: 6,
              }}>
                Password
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '11px 38px 11px 14px',
                    borderRadius: 6,
                    border: `1.5px solid ${C.border}`,
                    fontSize: 14,
                    fontFamily: FONT,
                    outline: 'none',
                    background: C.cardBg,
                    color: C.text,
                    transition: 'border .15s',
                  }}
                  onFocus={e => (e.target.style.borderColor = C.purple)}
                  onBlur={e => (e.target.style.borderColor = C.border)}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(v => !v)}
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: C.textSecondary,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            {error && (
              <div style={{
                background: C.primaryLight,
                color: '#A32D2D',
                borderRadius: 6,
                padding: '10px 14px',
                fontSize: 13,
                marginBottom: 16,
                fontWeight: 500,
              }}>
                {error}
                {others.length > 0 && <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                  {others.map(l => <button key={l.type + (l.slug || '')} type="button" disabled={loading} onClick={() => signIn(l.type, l.slug)} style={{ minHeight: 38, padding: '6px 12px', borderRadius: 6, border: '1px solid #E5B4B4', background: '#fff', color: '#7F1D1D', fontFamily: FONT, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>Sign in as {l.label}{l.name ? `, ${l.name}` : ''}</button>)}
                </div>}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: 6,
                border: 'none',
                background: C.primary,
                color: '#fff',
                fontSize: 14,
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.7 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontFamily: FONT,
                transition: 'opacity .15s, background .15s',
              }}
              onMouseEnter={e => { if (!loading) e.currentTarget.style.background = C.primaryHover; }}
              onMouseLeave={e => { e.currentTarget.style.background = C.primary; }}
            >
              <LogIn size={16} />
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
            {!slug && <p style={{ fontSize: 13, lineHeight: 1.5, color: C.textSecondary, margin: '18px 0 0' }}>Do you belong to a business? Use the login link your admin gave you.</p>}
          </form>}
          </>}
        </div>
      </div>

      {/* Responsive: hide brand panel on small screens */}
      <style>{`
        @media (max-width: 900px) {
          .login-brand-panel { display: none !important; }
        }
        @media (max-width: 900px) {
          .login-form-panel { max-width: 100% !important; padding: 24px !important; }
        }
      `}</style>
    </div>
  );
}
