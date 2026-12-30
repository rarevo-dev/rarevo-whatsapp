// The frame around every page: the side bar (business at the top, pages, notifications, the person at the
// bottom) and, on phones, a small top bar that opens it. Used by App.jsx and pages/OtpWorkspace.jsx.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronsUpDown, PanelLeftClose, PanelLeftOpen, Check, KeyRound, LogOut, AlertTriangle, Menu, Search, Settings, X } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, appRect } from '../constants.js';
import { useIsPhone } from '../hooks/useIsPhone.js';
import BusinessLogo from './BusinessLogo.jsx';
import RarevoMark from './RarevoMark.jsx';
import NotificationBell from './NotificationBell.jsx';

const INK = '#27272A'; const SOFT = '#52525B';
const show = (n) => (n > 99 ? '99+' : String(n));
const SMALL_KEY = 'rarevo.menuSmall'; const CLOSED_KEY = 'rarevo.menuClosed';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } };
const panel = { position: 'absolute', zIndex: 300, background: '#fff', color: C.text, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: '0 14px 40px rgba(0,0,0,.16)', padding: 6, fontFamily: FONT };
const menuRow = { display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 40, padding: '0 12px', border: 'none', borderRadius: 8, background: 'none', color: INK, fontFamily: FONT, fontSize: 14, fontWeight: 600, textAlign: 'left', cursor: 'pointer' };

/** Closes a small window on a click outside it, or on Escape. */
function useAway(open, close) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open, close]);
  return ref;
}

const focusIt = (el) => el?.focus({ preventScroll: true });
function BusinessList({ current, onSelect, onAll, style }) {
  const [q, setQ] = useState(''); const [list, setList] = useState(null);
  useEffect(() => { const t = setTimeout(() => api.businesses.list({ pageSize: 30, q, slim: true }).then(r => setList(r.items || [])).catch(() => setList([])), 200); return () => clearTimeout(t); }, [q]);
  return <div role="dialog" aria-label="Change business" style={{ ...panel, width: 280, ...style }}>
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, height: 38, padding: '0 10px', border: `1px solid ${C.border}`, borderRadius: 8, margin: 2 }}><Search size={15} /><input ref={focusIt} aria-label="Search businesses" value={q} onChange={e => setQ(e.target.value)} placeholder="Search businesses" style={{ border: 'none', outline: 'none', flex: 1, minWidth: 0, fontFamily: FONT, fontSize: 14, background: 'none' }} /></label>
    <div style={{ maxHeight: 280, overflowY: 'auto', margin: '6px 0' }}>
      {list?.length === 0 && <div style={{ padding: 12, fontSize: 14, color: SOFT }}>No business found</div>}
      {(list || []).map(b => <button key={b.id} type="button" className="rv-side" style={menuRow} onClick={() => onSelect(b.id)}><BusinessLogo name={b.name} logoUrl={b.logoUrl} size={26} /><span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</span>{Number(current) === Number(b.id) && <Check size={16} />}</button>)}
    </div>
    <button type="button" className="rv-side" style={{ ...menuRow, borderTop: `1px solid ${C.border}`, borderRadius: 0 }} onClick={onAll}>All businesses</button>
  </div>;
}

function SideBar({ phone, small, onSmall, canSmall, onClose, brand, switcher, groups, bottom, active, onPick, accent, tint, user, userMenu, onOpenLink, business }) {
  const root = useRef(null);
  const [tip, setTip] = useState(null); const [pop, setPop] = useState(null); // pop: 'business' | 'user'
  const [closed, setClosed] = useState(() => new Set(read(CLOSED_KEY, [])));
  const close = useRef(() => setPop(null)).current; const away = useAway(!!pop, close);
  const toggle = (name) => setClosed(old => { const next = new Set(old); if (next.has(name)) next.delete(name); else next.add(name); keep(CLOSED_KEY, [...next]); return next; });
  // Small menu: the name of an icon appears beside it, on hover and on keyboard focus.
  const hint = (label) => (small ? { onMouseEnter: (e) => { const a = appRect(e.currentTarget); const r = appRect(root.current); setTip({ label, top: a.top - r.top + a.height / 2 }); }, onMouseLeave: () => setTip(null), onFocus: (e) => { const a = appRect(e.currentTarget); const r = appRect(root.current); setTip({ label, top: a.top - r.top + a.height / 2 }); }, onBlur: () => setTip(null) } : {});
  const pick = (key) => { setTip(null); setPop(null); onPick(key); };

  const item = (it) => {
    const on = it.key === active; const n = it.badge > 0 ? show(it.badge) : null; const dot = !n && it.dot; const says = n ? `${it.label}, ${n} ${it.badgeText || 'new'}` : dot ? `${it.label}, ${it.dotLabel}` : it.label;
    return <button key={it.key} type="button" className="rv-side" aria-current={on ? 'page' : undefined} aria-label={small ? says : undefined} onClick={() => pick(it.key)} {...hint(says)} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12, width: '100%', height: phone ? 46 : 40, padding: small ? 0 : '0 12px', justifyContent: small ? 'center' : 'flex-start', marginBottom: 2, border: 'none', borderRadius: 10, background: on ? tint : 'transparent', color: on ? accent : INK, fontFamily: FONT, fontSize: phone ? 15.5 : 14.5, fontWeight: on ? 700 : 500, textAlign: 'left', whiteSpace: 'nowrap', cursor: 'pointer' }}>
      <it.Icon size={19} strokeWidth={on ? 2.3 : 1.9} style={{ flexShrink: 0 }} />
      {!small && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.label}</span>}
      {n && <span aria-label={small ? undefined : `${n} ${it.badgeText || 'new'}`} style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: accent, color: '#fff', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', ...(small ? { position: 'absolute', top: 1, right: 2, minWidth: 18, height: 18, padding: '0 4px', fontSize: 11, border: '2px solid #fff', boxSizing: 'content-box' } : {}) }}>{n}</span>}
      {dot && <span role={small ? undefined : 'img'} aria-label={small ? undefined : it.dotLabel} title={small ? undefined : it.dotLabel} style={{ width: 8, height: 8, borderRadius: '50%', background: it.dot, flexShrink: 0, ...(small ? { position: 'absolute', top: 7, right: 11 } : {}) }} />}
    </button>;
  };
  const line = <div style={{ height: 1, background: '#ECECE8', margin: small ? '10px 8px' : '12px 12px' }} />;
  const letter = (user.displayName || user.email || '?').charAt(0).toUpperCase();
  const logo = brand.name ? <BusinessLogo name={brand.name} logoUrl={brand.logoUrl} size={40} /> : <RarevoMark size={40} />;

  return <aside ref={root} aria-label="Side bar" style={{ position: phone ? 'absolute' : 'relative', top: 0, bottom: 0, left: 0, zIndex: phone ? 160 : 110, width: phone ? 'min(300px, 86vw)' : small ? 76 : 256, height: '100%', flexShrink: 0, display: 'flex', flexDirection: 'column', background: '#fff', borderRight: `1px solid ${C.sidebarBorder}`, fontFamily: FONT, transition: 'width .18s ease', boxShadow: phone ? C.shadowLg : 'none' }}>
    {/* Which business this is, and changing it */}
    <div ref={pop === 'business' ? away : undefined} style={{ position: 'relative', padding: small ? '14px 12px 10px' : '14px 12px 10px', display: 'flex', alignItems: 'center', gap: 4 }}>
      <button type="button" className={switcher ? 'rv-side' : undefined} disabled={!switcher} aria-expanded={switcher ? pop === 'business' : undefined} aria-label={switcher ? `${brand.name || 'All businesses'}, change business` : undefined} onClick={() => setPop(pop === 'business' ? null : 'business')} {...hint(brand.name || 'All businesses')} style={{ display: 'flex', alignItems: 'center', gap: 11, flex: 1, minWidth: 0, minHeight: 52, padding: small ? 6 : '6px 8px', justifyContent: small ? 'center' : 'flex-start', border: 'none', borderRadius: 12, background: 'none', color: C.text, fontFamily: FONT, textAlign: 'left', cursor: switcher ? 'pointer' : 'default' }}>
        {logo}
        {!small && <><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{brand.name || 'Rarevo'}</b><span style={{ display: 'block', fontSize: 13, color: SOFT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{brand.sub}</span></span>{switcher && <ChevronsUpDown size={16} color={SOFT} style={{ flexShrink: 0 }} />}</>}
      </button>
      {phone && <button type="button" aria-label="Close menu" onClick={onClose} style={{ width: 40, height: 40, border: 'none', background: 'none', cursor: 'pointer', color: SOFT, display: 'grid', placeItems: 'center', flexShrink: 0 }}><X size={20} /></button>}
      {pop === 'business' && <BusinessList current={switcher.current} onSelect={(id) => { setPop(null); switcher.onSelect(id); }} onAll={() => { setPop(null); switcher.onAll(); }} style={small ? { left: 70, top: 12 } : { left: 12, top: 70 }} />}
    </div>

    <nav aria-label="Main menu" onScroll={() => tip && setTip(null)} style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 12px 8px' }}>
      {groups.map((g, i) => {
        const hasActive = g.items.some(x => x.key === active); const shut = !small && g.name && closed.has(g.name) && !hasActive; const waiting = g.items.reduce((s, x) => s + (x.badge || 0), 0);
        return <div key={g.name || i}>
          {i > 0 && (small || !g.name) && line}
          {!small && g.name && <button type="button" aria-expanded={!shut} disabled={hasActive} onClick={() => toggle(g.name)} style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', border: 'none', background: 'none', padding: i ? '16px 12px 7px' : '6px 12px 7px', cursor: hasActive ? 'default' : 'pointer', fontFamily: FONT, fontSize: 13, fontWeight: 600, color: SOFT, textAlign: 'left' }}><span style={{ flex: 1 }}>{g.name}</span>{shut && waiting > 0 && <span aria-label={`${waiting} waiting`} style={{ minWidth: 20, height: 18, padding: '0 6px', borderRadius: 9, background: accent, color: '#fff', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{show(waiting)}</span>}{!hasActive && <ChevronDown size={15} style={{ transform: shut ? 'rotate(-90deg)' : 'none' }} />}</button>}
          {!shut && g.items.map(item)}
        </div>;
      })}
    </nav>

    <div style={{ padding: '0 12px 12px', flexShrink: 0 }}>
      {line}
      <div {...hint('Notifications')}><NotificationBell business={business} onOpenLink={onOpenLink} side={{ small, phone, accent }} /></div>
      {bottom.map(item)}
      {canSmall && <button type="button" className="rv-side" aria-label={small ? 'Open the menu' : undefined} onClick={() => { setTip(null); onSmall(); }} {...hint('Open the menu')} style={{ ...menuRow, gap: 12, height: 40, borderRadius: 10, fontSize: 14.5, fontWeight: 500, padding: small ? 0 : '0 12px', justifyContent: small ? 'center' : 'flex-start' }}>{small ? <PanelLeftOpen size={19} strokeWidth={1.9} /> : <><PanelLeftClose size={19} strokeWidth={1.9} /> Make menu small</>}</button>}
      {line}
      {/* Who is signed in */}
      <div ref={pop === 'user' ? away : undefined} style={{ position: 'relative' }}>
        <button type="button" className="rv-side" aria-label="Your account" aria-expanded={pop === 'user'} onClick={() => { setTip(null); setPop(pop === 'user' ? null : 'user'); }} {...hint(user.displayName || user.email)} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', minHeight: 52, padding: small ? 0 : '6px 8px', justifyContent: small ? 'center' : 'flex-start', border: 'none', borderRadius: 12, background: 'none', color: C.text, fontFamily: FONT, textAlign: 'left', cursor: 'pointer' }}>
          <span aria-hidden style={{ width: 38, height: 38, borderRadius: '50%', background: '#4F46A5', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 16, fontWeight: 700, flexShrink: 0 }}>{letter}</span>
          {!small && <><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.displayName || user.email}</b><span style={{ display: 'block', fontSize: 13, color: SOFT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{userMenu.label}</span></span><Settings size={17} color={SOFT} style={{ flexShrink: 0 }} /></>}
        </button>
        {pop === 'user' && <div role="menu" style={{ ...panel, bottom: small ? 0 : 58, left: small ? 62 : 0, width: 232 }}>
          <div style={{ padding: '8px 12px 10px', fontSize: 13, color: SOFT, overflowWrap: 'anywhere' }}>{user.email}</div>
          {[[userMenu.onErrors, AlertTriangle, 'Errors and problems'], [userMenu.onPassword, KeyRound, 'Change password'], [userMenu.onLogout, LogOut, 'Sign out']].filter(([f]) => f).map(([f, Icon, t]) => <button key={t} role="menuitem" type="button" className="rv-side" style={menuRow} onClick={() => { setPop(null); f(); }}><Icon size={17} /> {t}</button>)}
        </div>}
      </div>
    </div>
    {small && tip && !pop && <div role="tooltip" style={{ position: 'absolute', left: 70, top: tip.top, transform: 'translateY(-50%)', zIndex: 320, background: '#18181B', color: '#fff', borderRadius: 8, padding: '8px 12px', fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', pointerEvents: 'none', boxShadow: C.shadowMd }}>{tip.label}</div>}
  </aside>;
}

/**
 * brand { name, logoUrl, sub }   switcher { current, onSelect, onAll } or null
 * groups [{ name, items: [{ key, label, Icon, badge, badgeText, dot, dotLabel }] }]   bottom: items under the line
 * business { id, name }: the open business (its notifications only); null on the all-businesses side.
 * wide: the page needs room, so the menu starts small there (it can still be opened).
 */
export default function AppFrame({ brand, switcher, groups, bottom = [], active, onPick, accent = C.primary, tint = C.primaryLight, user, userMenu, onOpenLink, business = null, wide = false, top = null, onPhoneMenu, children }) {
  const phone = useIsPhone(); const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(() => read(SMALL_KEY, false) === true); const [openedHere, setOpenedHere] = useState(false);
  useEffect(() => { setOpenedHere(false); }, [wide]);
  useEffect(() => { onPhoneMenu?.(phone && open); }, [phone, open, onPhoneMenu]);
  const isSmall = !phone && (wide ? !openedHere : small);
  const flip = () => { if (wide) setOpenedHere(o => !o); else setSmall(s => { keep(SMALL_KEY, !s); return !s; }); };
  const waiting = groups.flatMap(g => g.items).reduce((n, x) => n + (x.badge || 0), 0);
  const side = <SideBar phone={phone} small={isSmall} canSmall={!phone} onSmall={flip} onClose={() => setOpen(false)} brand={brand} switcher={switcher && { ...switcher, onSelect: (id) => { setOpen(false); switcher.onSelect(id); }, onAll: () => { setOpen(false); switcher.onAll(); } }} groups={groups} bottom={bottom} active={active} onPick={(k) => { setOpen(false); onPick(k); }} accent={accent} tint={tint} user={user} userMenu={userMenu} business={business} onOpenLink={(...a) => { setOpen(false); onOpenLink?.(...a); }} />;
  return <div style={{ display: 'flex', height: '100%', fontFamily: FONT, background: C.pageBg, position: 'relative', overflow: 'clip' }}>
    {!phone && side}
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%' }}>
      {phone && <header style={{ height: 56, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px 0 6px', background: '#fff', borderBottom: `1px solid ${C.border}`, position: 'relative', zIndex: 100 }}>
        <button type="button" onClick={() => setOpen(true)} aria-label={waiting ? `Menu, ${waiting} waiting` : 'Menu'} style={{ position: 'relative', width: 44, height: 44, border: 'none', background: 'none', display: 'grid', placeItems: 'center', color: C.text, cursor: 'pointer', flexShrink: 0 }}><Menu size={23} />{waiting > 0 && <span style={{ position: 'absolute', top: 3, right: 0, minWidth: 18, height: 18, padding: '0 4px', borderRadius: 9, background: accent, color: '#fff', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{show(waiting)}</span>}</button>
        <b style={{ flex: 1, minWidth: 0, fontSize: 16.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: C.text }}>{brand.name || 'Rarevo'}</b>
        <NotificationBell business={business} onOpenLink={onOpenLink} />
      </header>}
      {top}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>{children}</div>
    </div>
    {phone && open && <><div onClick={() => setOpen(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 150 }} />{side}</>}
  </div>;
}
