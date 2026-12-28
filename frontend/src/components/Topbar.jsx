import { useState, useRef, useEffect } from 'react';
import NotificationBell from './NotificationBell.jsx';
import { Menu, Info, LogOut, Settings, AlertTriangle, Building2, ChevronDown, Check, KeyRound } from 'lucide-react';
import { C, FONT } from '../constants.js';
import RarevoMark from './RarevoMark.jsx';
import { api } from '../api.js';

function BusinessSwitcher({ business, onSelect, onAll }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const [sq, setSq] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => {
      api.businesses.list({ pageSize: 30, q: sq, slim: true }).then(r => setList(r.items || [])).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [open, sq]);
  return (
    <div ref={ref} style={{ position: 'relative', marginLeft: 14, minWidth: 0 }}>
      <button onClick={() => setOpen(o => !o)} style={{
        height: 36, borderRadius: 6, padding: '0 12px', background: C.headerSurface, border: `1.5px solid ${C.headerBorder}`,
        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, color: C.headerText, fontFamily: FONT, fontSize: 13, fontWeight: 700,
        maxWidth: 'min(280px, 100%)',
      }}>
        <Building2 size={15} />
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{business ? business.name : 'All businesses'}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 42, left: 0, width: 280, maxHeight: 360, overflowY: 'auto', background: C.cardBg, color: C.text,
          border: `1px solid ${C.border}`, borderRadius: 6, boxShadow: C.shadowMd, padding: 5, zIndex: 300, fontFamily: FONT,
        }}>
          <div onClick={() => { setOpen(false); onAll(); }} style={{ padding: '9px 10px', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
            ← All businesses
          </div>
          <input value={sq} onChange={e => setSq(e.target.value)} placeholder="Search stores…" autoFocus
            style={{ width: '100%', boxSizing: 'border-box', height: 32, margin: '4px 0', padding: '0 9px', border: `1px solid ${C.border}`, borderRadius: 6, fontFamily: FONT, fontSize: 12.5, outline: 'none' }} />
          <div style={{ height: 1, background: C.border, margin: '3px 0' }} />
          {list.length === 0 && <div style={{ padding: '8px 10px', fontSize: 12.5, color: C.textMuted }}>No matches</div>}
          {list.map(b => (
            <div key={b.id} onClick={() => { setOpen(false); onSelect(b.id); }} style={{
              padding: '8px 10px', borderRadius: 6, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8,
              background: business?.id === b.id ? C.hover : 'transparent',
            }}>
              <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600 }}>{b.name}</span>
              {b.status !== 'active' && <span style={{ fontSize: 10.5, color: C.textMuted }}>{b.status}</span>}
              {business?.id === b.id && <Check size={14} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Topbar({ showSettings = true, user, onLogout, onNavigate, business, onSelectBusiness, onAllBusinesses, onChangePassword, onOpenLink, showErrors, onMenu, menuCount = 0 }) {
  const [userOpen, setUserOpen] = useState(false);
  const [unhealthyAccounts, setUnhealthyAccounts] = useState([]);
  const [metaBlocked, setMetaBlocked] = useState(null); // 'blocked' | 'partial' | null, as Meta reports it
  const ref = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setUserOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Poll account health every 60s so the banner appears within a minute
  // of Meta rejecting a token. Cleared instantly when token is updated.
  useEffect(() => {
    setMetaBlocked(null);
    if (!business) { setUnhealthyAccounts([]); return undefined; } // account health is per business
    let cancelled = false;
    const check = () => {
      api.whatsappAccounts.list()
        .then(accs => { if (cancelled) return; const expired = accs.filter(a => a.healthStatus === 'invalid_token'); setUnhealthyAccounts(expired); setMetaBlocked(expired.length ? null : ['blocked', 'partial'].find(l => accs.some(a => a.metaLevel === l)) || null); })
        .catch(() => {});
    };
    check();
    const t = setInterval(check, 60000);
    return () => { cancelled = true; clearInterval(t); };
  }, [business?.id]);

  return (
    <>
    {metaBlocked && (
      <div role="status" style={{ background: '#A32D2D', color: '#fff', padding: '8px 16px', fontSize: 13, fontFamily: FONT, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', fontWeight: 500 }}>
        <span>{metaBlocked === 'blocked' ? 'WhatsApp is blocked by Meta. Messages are not being sent.' : 'Meta is blocking broadcasts and login codes. Replies to customers still work.'}{user?.role === 'admin' ? '' : ' Tell your Rarevo admin.'}</span>
        {user?.role === 'admin' && <button onClick={() => onNavigate('businesses')} style={{ height: 28, padding: '0 12px', borderRadius: 6, border: '1px solid #fff', background: 'transparent', color: '#fff', fontFamily: FONT, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>See why</button>}
      </div>
    )}
    {unhealthyAccounts.length > 0 && (
      <div
        onClick={showSettings ? () => onNavigate('admin-settings') : undefined}
        style={{
          background: '#A32D2D', color: '#fff', padding: '8px 16px',
          fontSize: 12, fontFamily: FONT, display: 'flex', alignItems: 'center',
          justifyContent: 'center', gap: 8, cursor: 'pointer', fontWeight: 500,
        }}
      >
        <AlertTriangle size={14} />
        <span>
          Access token expired for {unhealthyAccounts.map(a => a.displayName).join(', ')}{user?.role === 'admin' ? ' — click to update in Settings → WhatsApp Accounts' : '. Messages cannot be sent. Tell your Rarevo admin.'}
        </span>
      </div>
    )}
    <div style={{
      height: 56,
      background: C.headerBg,
      display: 'flex',
      alignItems: 'center',
      paddingLeft: 0,
      paddingRight: 20,
      borderBottom: `1px solid ${C.headerBorder}`,
      flexShrink: 0,
      zIndex: 100,
      position: 'relative',
    }}>
      {onMenu && (
        <button onClick={onMenu} aria-label={menuCount ? `Menu, ${menuCount} waiting` : 'Menu'} style={{ position: 'relative', width: 44, height: 44, marginLeft: 6, border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.headerText, flexShrink: 0 }}><Menu size={22} />
          {menuCount > 0 && <span style={{ position: 'absolute', top: 3, right: 0, minWidth: 18, height: 18, padding: '0 4px', borderRadius: 9, background: C.primary, color: '#fff', fontSize: 11, fontWeight: 800, fontFamily: FONT, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{menuCount > 99 ? '99+' : menuCount}</span>}
        </button>
      )}
      {/* Logo area: lines up with the sidebar; hidden on phones where the menu button is shown */}
      <button
        onClick={() => onNavigate('businesses')}
        className={onMenu ? 'rv-logo' : undefined}
        aria-label="Rarevo WhatsApp, all businesses"
        style={{
          minWidth: 'min(224px, 14vw)',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          padding: '0 6px 0 15px',
          gap: 8,
          height: '100%',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <RarevoMark size={34} />
        <div className="rv-phone-hide" style={{ lineHeight: 1.1 }}>
          <div style={{
            fontSize: 16,
            fontWeight: 900,
            color: C.headerText,
            fontFamily: FONT,
            letterSpacing: '-0.01em',
            textTransform: 'uppercase',
            lineHeight: 1,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}>
            RAREVO
            <span className="rv-logo-word" style={{
              background: C.primary,
              color: '#fff',
              padding: '2px 7px',
              borderRadius: 6,
              lineHeight: 1.2,
              display: 'inline-block',
            }}>WhatsApp</span>
          </div>
        </div>
      </button>

      {onAllBusinesses ? <BusinessSwitcher business={business} onSelect={onSelectBusiness} onAll={onAllBusinesses} /> : business && (
        // Single-business user: show which business they're in, nothing to switch to.
        <div style={{
          marginLeft: 14, height: 36, borderRadius: 6, padding: '0 12px', background: C.headerSurface, border: `1.5px solid ${C.headerBorder}`,
          display: 'flex', alignItems: 'center', gap: 8, color: C.headerText, fontFamily: FONT, fontSize: 13, fontWeight: 700, maxWidth: 280,
        }}>
          <Building2 size={15} />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{business.name}</span>
        </div>
      )}

      <div style={{ flex: 1 }} />

      {/* Right controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {/* About Us */}
        <button
          className="rv-phone-hide"
          onClick={() => onNavigate('about')}
          title="About Us"
          style={{
            width: 36,
            height: 36,
            borderRadius: 6,
            background: C.headerSurface,
            border: `1.5px solid ${C.headerBorder}`,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Info size={16} color={C.headerText} />
        </button>

        <NotificationBell onOpenLink={onOpenLink} />

        {/* User avatar */}
        <div ref={ref} style={{ position: 'relative' }}>
          <button
            onClick={() => setUserOpen(p => !p)}
            style={{
              width: 36,
              height: 36,
              borderRadius: 6,
              background: 'linear-gradient(135deg, #534AB7, #7B72E0)',
              border: userOpen ? `2px solid ${C.primary}` : `1.5px solid ${C.headerBorder}`,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 15,
              fontWeight: 700,
              color: '#fff',
              fontFamily: FONT,
              transition: 'border .15s',
              padding: 0,
              overflow: 'hidden',
            }}
          >
            {(user.displayName || user.username).charAt(0).toUpperCase()}
          </button>

          {userOpen && (
            <div style={{
              position: 'absolute',
              top: 44,
              right: 0,
              background: C.cardBg,
              border: `1px solid ${C.border}`,
              borderRadius: 6,
              boxShadow: C.shadowMd,
              padding: 6,
              minWidth: 180,
              zIndex: 200,
            }}>
              <div style={{ padding: '8px 12px', borderBottom: `1px solid ${C.border}`, marginBottom: 4 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>
                  {user.displayName || user.username}
                </div>
                <div style={{ fontSize: 11, color: C.textMuted, marginTop: 2 }}>
                  {user.role === 'admin' ? 'Owner' : user.email}
                </div>
              </div>
              {showSettings && (<button
                onClick={() => { setUserOpen(false); onNavigate('admin-settings'); }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: C.text,
                  fontSize: 13,
                  fontWeight: 600,
                  fontFamily: FONT,
                  marginBottom: 4,
                }}
              >
                <Settings size={14} />
                Settings
              </button>)}
              {showErrors && (
                <button
                  onClick={() => { setUserOpen(false); onNavigate('health'); }}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 6,
                    background: 'transparent', border: 'none', cursor: 'pointer', color: C.text, fontSize: 13, fontWeight: 600,
                    fontFamily: FONT, marginBottom: 4,
                  }}
                >
                  <AlertTriangle size={14} />
                  Errors & problems
                </button>
              )}
              {onChangePassword && (
                <button
                  onClick={() => { setUserOpen(false); onChangePassword(); }}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 6,
                    background: 'transparent', border: 'none', cursor: 'pointer', color: C.text, fontSize: 13, fontWeight: 600,
                    fontFamily: FONT, marginBottom: 4,
                  }}
                >
                  <KeyRound size={14} />
                  Change password
                </button>
              )}
              <button
                onClick={() => { setUserOpen(false); onLogout(); }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: C.primary,
                  fontSize: 13,
                  fontWeight: 600,
                  fontFamily: FONT,
                }}
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
    </>
  );
}
