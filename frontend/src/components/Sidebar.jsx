import { useState } from 'react';
import {
  Home, Zap, LayoutTemplate, MessageCircle, Users,
  Megaphone, Target, Image as ImageIcon, Info, Bot,
  ChevronLeft, ChevronRight, Building2, ArrowLeft, ClipboardList, HardDrive, Shield, Inbox, ListChecks, BarChart3, Headset, FileText, Wrench, ChevronDown, ShoppingBag,
} from 'lucide-react';
import { C, FONT } from '../constants.js';
import { OPTION_LOOK } from './OptionStatus.jsx';

// `need`: business actions (any of) that make a page useful. Platform admins see everything.
export const NAV_ITEMS = [
  // Every day: talk to customers and follow them up
  { id: 'home', label: 'Home', Icon: Home, need: ['dashboard.view'], group: 'Daily work' },
  { id: 'chats', label: 'Chats', Icon: MessageCircle, need: ['chats.view'], group: 'Daily work' },
  { id: 'support-desk', label: 'Support desk', Icon: Headset, need: ['chats.view', 'chats.reply'], group: 'Daily work' },
  { id: 'leads', label: 'Leads', Icon: Inbox, need: ['customers.view'], group: 'Daily work' },
  { id: 'contacts', label: 'Contacts', Icon: Users, need: ['customers.view'], group: 'Daily work' },
  { id: 'submissions', label: 'Applications', Icon: FileText, need: ['customers.view'], group: 'Daily work' },
  { id: 'follow-ups', label: 'Follow-ups', Icon: ListChecks, need: ['automations.view', 'customers.view'], group: 'Daily work' },
  // Grow: answer automatically and reach more people
  { id: 'shop', label: 'Shop', Icon: ShoppingBag, need: ['customers.view'], group: 'Grow' },
  { id: 'chatbot-builder', label: 'Automations', Icon: Zap, need: ['automations.view'], group: 'Grow' },
  { id: 'ai-agent-builder', label: 'AI Agents', Icon: Bot, need: ['agents.view'], group: 'Grow' },
  { id: 'bulk-message', label: 'Broadcasts', Icon: Megaphone, need: ['campaigns.view'], group: 'Grow' },
  { id: 'template-builder', label: 'Templates', Icon: LayoutTemplate, need: ['campaigns.view', 'campaigns.create', 'settings.edit'], group: 'Grow' },
  { id: 'marketing', label: 'Marketing', Icon: Target, need: ['automations.view', 'campaigns.view'], group: 'Grow' },
  { id: 'media-library', label: 'Media', Icon: ImageIcon, need: ['campaigns.create', 'automations.edit', 'settings.edit'], group: 'Grow' },
  // Reports: look back
  { id: 'reports', label: 'Reports', Icon: BarChart3, need: ['reports.view', 'analytics.view'], group: 'Reports' },
  { id: 'records', label: 'Records', Icon: ClipboardList, need: ['customers.view'], group: 'Reports' },
  // Manage: set up once, change now and then
  { id: 'business-team', label: 'Team', Icon: Shield, need: ['team.view', 'team.manage', 'audit.view'], group: 'Manage' },
  { id: 'support', label: 'Support tools', Icon: Wrench, need: ['reports.view', 'team.view', 'team.manage', 'settings.edit', 'chats.reply'], group: 'Manage' },
  { id: 'business-storage', label: 'Storage', Icon: HardDrive, need: ['usage.view', 'settings.view', 'dashboard.view'], group: 'Manage' },
  { id: 'about', label: 'About Us', Icon: Info, group: 'Manage' },
];

/** May this person open the page? Their role must allow it and the business must have the option. */
// Shop stays locked for everyone until the Super Admin approved it and the business switched it on in Settings.
export const canOpen = (item, { admin, actions, features, shopOn }) => (item.id !== 'shop' || !!shopOn) && (admin || ((!item.need || item.need.some(a => (actions || []).includes(a)))
  && (!features || item.id === 'about' || features.includes(item.id))));

// What each badge counts, for screen readers and the collapsed menu's tooltip.
const BADGE_TEXT = { chats: 'unread', 'support-desk': 'waiting for support', submissions: 'new', shop: 'to check' };
const CLOSED_KEY = 'rarevo.menuClosed';
const readClosed = () => { try { return new Set(JSON.parse(localStorage.getItem(CLOSED_KEY)) || []); } catch { return new Set(); } };
const show = (n) => (n > 99 ? '99+' : String(n));

export default function Sidebar({ phone = false, counts = {}, activePage, onPageChange, collapsed, setCollapsed, user, business, bizActions, bizFeatures, shopOn = false, optionStates = {}, onAllBusinesses }) {
  // Platform admins see every page. Other members see the pages their role in THIS business
  // allows (bizActions from /me/permissions). Before that loads, fall back to user.pages.
  const visibleItems = user?.role === 'admin'
    ? NAV_ITEMS.filter(item => canOpen(item, { admin: true, shopOn }))
    : Array.isArray(bizActions)
      ? NAV_ITEMS.filter(item => canOpen(item, { actions: bizActions, features: bizFeatures, shopOn }))
      : NAV_ITEMS.filter(item => item.id !== 'shop' && (!Array.isArray(user?.pages) || user.pages.includes(item.id)));
  // Sections can be closed; the choice is remembered on this device. The section of the open page always shows.
  const [closed, setClosed] = useState(readClosed);
  const toggle = (g) => setClosed(old => {
    const next = new Set(old); if (next.has(g)) next.delete(g); else next.add(g);
    try { localStorage.setItem(CLOSED_KEY, JSON.stringify([...next])); } catch { /* storage blocked */ }
    return next;
  });
  const groups = [...new Set(visibleItems.map(x => x.group))].map(name => ({ name, items: visibleItems.filter(x => x.group === name) }));
  return (
    <div style={{
      ...(phone ? { position: 'absolute', top: 0, bottom: 0, left: 0, zIndex: 160, width: 270, boxShadow: C.shadowLg } : { width: collapsed ? 68 : 224, minHeight: '100%', position: 'relative' }),
      background: C.sidebarBg,
      borderRight: `1px solid ${C.sidebarBorder}`,
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
      transition: 'width .25s ease',
      overflow: 'hidden',
    }}>
      {/* Current business + back to the platform dashboard */}
      <div
        onClick={onAllBusinesses || undefined}
        title={onAllBusinesses ? 'Back to all businesses' : business?.name}
        style={{
          margin: collapsed ? '10px 8px 0' : '12px 10px 0', padding: collapsed ? '9px 0' : '9px 12px', borderRadius: 6,
          background: '#fff', border: `1px solid ${C.sidebarBorder}`, cursor: onAllBusinesses ? 'pointer' : 'default', display: 'flex', alignItems: 'center',
          gap: 9, justifyContent: collapsed ? 'center' : 'flex-start', fontFamily: FONT, overflow: 'hidden',
        }}
      >
        {collapsed ? <Building2 size={16} /> : (
          <>
            {onAllBusinesses ? <ArrowLeft size={14} style={{ flexShrink: 0, color: '#888' }} /> : <Building2 size={14} style={{ flexShrink: 0, color: '#888' }} />}
            <div style={{ minWidth: 0, lineHeight: 1.2 }}>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: '#999', letterSpacing: '.06em', textTransform: 'uppercase' }}>{onAllBusinesses ? 'All businesses' : 'Your business'}</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#111', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{business?.name || 'Select…'}</div>
            </div>
          </>
        )}
      </div>

      <nav aria-label="Main menu" style={{ padding: collapsed ? '6px 8px 10px' : '4px 10px 12px', flex: 1, overflowY: 'auto', fontFamily: FONT }}>
        {groups.map(({ name, items }, gi) => {
          const hasActive = items.some(x => x.id === activePage);
          const isClosed = !collapsed && closed.has(name) && !hasActive;
          const waiting = items.reduce((n, x) => n + (counts[x.id] || 0), 0);
          return (
            <div key={name} style={{ marginTop: gi === 0 ? 4 : 0 }}>
              {collapsed ? (gi > 0 && <div style={{ height: 1, background: C.sidebarBorder, margin: '8px 6px' }} />) : (
                <button type="button" aria-expanded={!isClosed} disabled={hasActive} onClick={() => toggle(name)} style={{
                  display: 'flex', alignItems: 'center', gap: 6, width: '100%', border: 'none', background: 'none', textAlign: 'left',
                  padding: '10px 12px 5px', cursor: hasActive ? 'default' : 'pointer', fontFamily: FONT, fontSize: phone ? 13 : 12, fontWeight: 600, color: C.textSecondary,
                }}>
                  <span style={{ flex: 1 }}>{name}</span>
                  {isClosed && waiting > 0 && <span aria-label={`${waiting} waiting`} style={{ minWidth: 20, height: 18, padding: '0 6px', borderRadius: 9, background: C.primary, color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{show(waiting)}</span>}
                  {!hasActive && <ChevronDown size={14} style={{ transform: isClosed ? 'rotate(-90deg)' : 'none' }} />}
                </button>
              )}
              {!isClosed && items.map(item => {
                const active = activePage === item.id;
                const badge = counts[item.id] > 0 ? show(counts[item.id]) : null;
                const state = optionStates[item.id]?.state; const look = state && state !== 'ok' && !badge ? OPTION_LOOK[state] : null;
                return (
                  <button
                    key={item.id} type="button" onClick={() => onPageChange(item.id)} aria-current={active ? 'page' : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    title={collapsed ? (badge ? `${item.label} (${badge} ${BADGE_TEXT[item.id]})` : look ? `${item.label} (${look.label})` : item.label) : undefined}
                    className={active ? 'rv-nav rv-nav-active' : 'rv-nav'}
                    style={{
                      position: 'relative', display: 'flex', alignItems: 'center', width: '100%', border: 'none', textAlign: 'left',
                      gap: collapsed ? 0 : 10, padding: collapsed ? '9px 0' : phone ? '11px 12px' : '7px 12px', marginBottom: 1,
                      borderRadius: 8, cursor: 'pointer', justifyContent: collapsed ? 'center' : 'flex-start',
                      background: active ? C.primaryLight : 'transparent', color: active ? C.primary : '#3F3F46',
                      fontFamily: FONT, fontSize: phone ? 15 : 13.5, fontWeight: active ? 700 : 500, whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ width: 20, display: 'flex', justifyContent: 'center', flexShrink: 0 }}><item.Icon size={17} strokeWidth={active ? 2.4 : 2} /></span>
                    {!collapsed && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>}
                    {look && <span role="img" aria-label={look.label} title={look.label} style={{ width: 8, height: 8, borderRadius: '50%', background: look.dot, flexShrink: 0, ...(collapsed ? { position: 'absolute', top: 6, right: 9 } : {}) }} />}
                    {badge && <span aria-label={`${badge} ${BADGE_TEXT[item.id]}`} style={{ minWidth: collapsed ? 18 : 20, height: 18, padding: collapsed ? '0 4px' : '0 6px', borderRadius: 9, background: C.primary, color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, ...(collapsed ? { position: 'absolute', top: 1, right: 2 } : {}) }}>{badge}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {!phone && (
        <button type="button" onClick={() => setCollapsed(p => !p)} aria-label={collapsed ? 'Open the menu' : 'Make the menu small'} title={collapsed ? 'Open the menu' : undefined} className="rv-nav" style={{
          display: 'flex', alignItems: 'center', gap: 10, justifyContent: collapsed ? 'center' : 'flex-start', padding: collapsed ? '11px 0' : '10px 22px', flexShrink: 0,
          border: 'none', borderTop: `1px solid ${C.sidebarBorder}`, background: 'transparent', color: C.textSecondary, cursor: 'pointer', fontFamily: FONT, fontSize: 13, fontWeight: 600,
        }}>
          {collapsed ? <ChevronRight size={17} /> : <><ChevronLeft size={17} /> Make menu small</>}
        </button>
      )}
    </div>
  );
}
