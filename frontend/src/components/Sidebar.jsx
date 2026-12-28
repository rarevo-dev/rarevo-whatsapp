import {
  Home, Zap, LayoutTemplate, MessageCircle, Users,
  Megaphone, Target, Image as ImageIcon, Info, Bot,
  ChevronLeft, ChevronRight, Building2, ArrowLeft, ClipboardList, HardDrive, Shield, Inbox, ListChecks, BarChart3, AlertTriangle, Headset, FileText,
} from 'lucide-react';
import { C, FONT } from '../constants.js';
import { OPTION_LOOK } from './OptionStatus.jsx';

// `need`: business actions (any of) that make a page useful. Platform admins see everything.
export const NAV_ITEMS = [
  // Work: day-to-day conversations and customers
  { id: 'home', label: 'Home', Icon: Home, need: ['dashboard.view'], group: 'Work' },
  { id: 'support-desk', label: 'Support desk', Icon: Headset, need: ['chats.view', 'chats.reply'], group: 'Work' },
  { id: 'chats', label: 'Chats', Icon: MessageCircle, need: ['chats.view'], group: 'Work' },
  { id: 'contacts', label: 'Contacts', Icon: Users, need: ['customers.view'], group: 'Work' },
  { id: 'leads', label: 'Leads', Icon: Inbox, need: ['customers.view'], group: 'Work' },
  { id: 'submissions', label: 'Applications', Icon: FileText, need: ['customers.view'], group: 'Work' },
  { id: 'records', label: 'Records', Icon: ClipboardList, need: ['customers.view'], group: 'Work' },
  { id: 'follow-ups', label: 'Follow-ups', Icon: ListChecks, need: ['automations.view', 'customers.view'], group: 'Work' },
  // Grow: automation and marketing
  { id: 'chatbot-builder', label: 'Automations', Icon: Zap, need: ['automations.view'], group: 'Grow' },
  { id: 'ai-agent-builder', label: 'AI Agents', Icon: Bot, need: ['agents.view'], group: 'Grow' },
  { id: 'marketing', label: 'Marketing', Icon: Target, need: ['automations.view', 'campaigns.view'], group: 'Grow' },
  { id: 'bulk-message', label: 'Broadcasts', Icon: Megaphone, need: ['campaigns.view'], group: 'Grow' },
  { id: 'template-builder', label: 'Templates', Icon: LayoutTemplate, need: ['campaigns.view', 'campaigns.create', 'settings.edit'], group: 'Grow' },
  { id: 'media-library', label: 'Media', Icon: ImageIcon, need: ['campaigns.create', 'automations.edit', 'settings.edit'], group: 'Grow' },
  // Business: reporting and administration
  { id: 'reports', label: 'Reports', Icon: BarChart3, need: ['reports.view', 'analytics.view'], group: 'Business' },
  { id: 'support', label: 'Support', Icon: Headset, need: ['reports.view', 'team.view', 'team.manage', 'settings.edit', 'chats.reply'], group: 'Business' },
  { id: 'business-team', label: 'Team', Icon: Shield, need: ['team.view', 'team.manage', 'audit.view'], group: 'Business' },
  { id: 'business-storage', label: 'Storage', Icon: HardDrive, need: ['usage.view', 'settings.view', 'dashboard.view'], group: 'Business' },
  { id: 'about', label: 'About Us', Icon: Info, group: 'Business' },
];

/** May this person open the page? Their role must allow it and the business must have the option. */
export const canOpen = (item, { admin, actions, features }) => admin || ((!item.need || item.need.some(a => (actions || []).includes(a)))
  && (!features || item.id === 'about' || features.includes(item.id)));

// What each badge counts, for screen readers and the collapsed menu's tooltip.
const BADGE_TEXT = { chats: 'unread', 'support-desk': 'waiting for support', submissions: 'new' };
const show = (n) => (n > 99 ? '99+' : String(n));

export default function Sidebar({ phone = false, counts = {}, activePage, onPageChange, collapsed, setCollapsed, user, business, bizActions, bizFeatures, optionStates = {}, onAllBusinesses }) {
  // Platform admins see every page. Other members see the pages their role in THIS business
  // allows (bizActions from /me/permissions). Before that loads, fall back to user.pages.
  const visibleItems = user?.role === 'admin'
    ? NAV_ITEMS
    : Array.isArray(bizActions)
      ? NAV_ITEMS.filter(item => canOpen(item, { actions: bizActions, features: bizFeatures }))
      : (!Array.isArray(user?.pages) ? NAV_ITEMS : NAV_ITEMS.filter(item => user.pages.includes(item.id)));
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

      {/* Nav items, grouped under small headings (Work / Grow / Business) */}
      <div style={{ padding: collapsed ? '10px 8px' : '10px 10px', flex: 1, overflowY: 'auto' }}>
        {visibleItems.map((item, i) => {
          const active = activePage === item.id;
          const newGroup = item.group && item.group !== visibleItems[i - 1]?.group;
          const badge = counts[item.id] > 0 ? show(counts[item.id]) : null;
          const state = optionStates[item.id]?.state; const look = state && state !== 'ok' && !badge ? OPTION_LOOK[state] : null;
          return (
            <div key={item.id}>
              {newGroup && (collapsed
                ? (i > 0 && <div style={{ height: 1, background: C.sidebarBorder, margin: '8px 6px' }} />)
                : <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textMuted, letterSpacing: '.06em', textTransform: 'uppercase', padding: i === 0 ? '4px 12px 6px' : '14px 12px 6px', fontFamily: FONT }}>{item.group}</div>)}
              <div
                onClick={() => onPageChange(item.id)}
                title={collapsed ? (badge ? `${item.label} (${badge} ${BADGE_TEXT[item.id]})` : item.label) : ''}
                className={active ? 'rv-nav rv-nav-active' : 'rv-nav'}
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: collapsed ? 0 : 10,
                  padding: collapsed ? '10px 0' : phone ? '12px 12px' : '8px 12px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  marginBottom: 1,
                  background: active ? C.primaryLight : 'transparent',
                  color: active ? C.primary : '#3F3F46',
                  justifyContent: collapsed ? 'center' : 'flex-start',
                  fontFamily: FONT,
                  fontSize: phone ? 15 : 13,
                  fontWeight: active ? 700 : 500,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  userSelect: 'none',
                }}
              >
                <span style={{ width: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <item.Icon size={16} strokeWidth={active ? 2.4 : 2} />
                </span>
                {!collapsed && <span style={{ letterSpacing: '-.01em', flex: 1 }}>{item.label}</span>}
                {look && <span role="img" aria-label={look.label} title={look.label} style={{ width: 8, height: 8, borderRadius: '50%', background: look.dot, flexShrink: 0, ...(collapsed ? { position: 'absolute', top: 7, right: 9 } : {}) }} />}
                {badge && (collapsed
                  ? <span aria-label={`${badge} ${BADGE_TEXT[item.id]}`} style={{ position: 'absolute', top: 2, right: 2, minWidth: 18, height: 18, padding: '0 4px', borderRadius: 9, background: C.primary, color: '#fff', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{badge}</span>
                  : <span aria-label={`${badge} ${BADGE_TEXT[item.id]}`} style={{ minWidth: 20, height: 18, padding: '0 6px', borderRadius: 9, background: C.primary, color: '#fff', fontSize: 10.5, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{badge}</span>)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Collapse button + watermark */}
      <div style={{ borderTop: `1px solid #F0F0EA`, display: phone ? 'none' : undefined }}>
        <div
          onClick={() => setCollapsed(p => !p)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: collapsed ? '12px 0' : '11px 14px',
            cursor: 'pointer',
            justifyContent: collapsed ? 'center' : 'flex-start',
            transition: 'background .15s',
          }}
          onMouseEnter={e => e.currentTarget.style.background = '#EFEEE6'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <span style={{ display: 'flex', alignItems: 'center', color: '#888', lineHeight: 1 }}>
            {collapsed ? <ChevronRight size={22} strokeWidth={2.5} /> : <ChevronLeft size={22} strokeWidth={2.5} />}
          </span>
          {!collapsed && (
            <span style={{ fontSize: 15, fontWeight: 600, color: '#888', fontFamily: FONT, lineHeight: 1 }}>
              Collapse
            </span>
          )}
        </div>
        {!collapsed && (
          <div style={{ padding: '0 14px 10px' }}>
            <span style={{
              fontSize: 9,
              fontWeight: 600,
              color: '#ccc',
              fontFamily: FONT,
              letterSpacing: '.06em',
              textTransform: 'uppercase',
            }}>
              Rarevo
            </span>
          </div>
        )}
        {collapsed && (
          <div style={{ padding: '0 0 8px', textAlign: 'center' }}>
            <span style={{
              fontSize: 7,
              fontWeight: 600,
              color: '#ddd',
              fontFamily: FONT,
              letterSpacing: '.04em',
              textTransform: 'uppercase',
            }}>
              RAREVO
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
