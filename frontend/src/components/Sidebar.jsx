import {
  Home, Zap, LayoutTemplate, MessageCircle, Users,
  Megaphone, Target, Image as ImageIcon, Info, KanbanSquare, Bot,
  ChevronLeft, ChevronRight, Building2, ArrowLeft, ClipboardList, HardDrive, Shield, Inbox, ListChecks, BarChart3, AlertTriangle,
} from 'lucide-react';
import { C, FONT } from '../constants.js';

// `need`: business actions (any of) that make a page useful. Platform admins see everything.
export const NAV_ITEMS = [
  { id: 'home', label: 'Home', Icon: Home, need: ['dashboard.view'] },
  { id: 'chatbot-builder', label: 'Automations', Icon: Zap, need: ['automations.view'] },
  { id: 'ai-agent-builder', label: 'AI Agents', Icon: Bot, need: ['agents.view'] },
  { id: 'template-builder', label: 'Template Builder', Icon: LayoutTemplate, need: ['campaigns.view', 'campaigns.create', 'settings.edit'] },
  { id: 'media-library', label: 'Media', Icon: ImageIcon, need: ['campaigns.create', 'automations.edit', 'settings.edit'] },
  { id: 'chats', label: 'Chats', Icon: MessageCircle, need: ['chats.view'] },
  { id: 'records', label: 'Records', Icon: ClipboardList, need: ['customers.view'] },
  { id: 'leads', label: 'Leads', Icon: Inbox, need: ['customers.view'] },
  { id: 'follow-ups', label: 'Follow-ups', Icon: ListChecks, need: ['automations.view', 'customers.view'] },
  { id: 'contacts', label: 'Contacts', Icon: Users, need: ['customers.view'] },
  { id: 'pipelines', label: 'Pipelines', Icon: KanbanSquare, need: ['customers.view'] },
  { id: 'marketing', label: 'Marketing', Icon: Target, need: ['automations.view', 'campaigns.view'] },
  { id: 'bulk-message', label: 'Bulk Message', Icon: Megaphone, need: ['campaigns.view'] },
  { id: 'reports', label: 'Reports', Icon: BarChart3, need: ['reports.view', 'analytics.view'] },
  { id: 'health', label: 'Errors', Icon: AlertTriangle, need: ['errors.view'] },
  { id: 'business-team', label: 'Team', Icon: Shield, need: ['team.view', 'team.manage', 'audit.view'] },
  { id: 'business-storage', label: 'Storage', Icon: HardDrive, need: ['usage.view', 'settings.view', 'dashboard.view'] },
  { id: 'about', label: 'About Us', Icon: Info },
];

export default function Sidebar({ activePage, onPageChange, collapsed, setCollapsed, user, business, bizActions, onAllBusinesses }) {
  // Platform admins see every page. Other members see the pages their role in THIS business
  // allows (bizActions from /me/permissions). Before that loads, fall back to user.pages.
  const visibleItems = user?.role === 'admin'
    ? NAV_ITEMS
    : Array.isArray(bizActions)
      ? NAV_ITEMS.filter(item => !item.need || item.need.some(a => bizActions.includes(a)))
      : (!Array.isArray(user?.pages) ? NAV_ITEMS : NAV_ITEMS.filter(item => user.pages.includes(item.id)));
  return (
    <div style={{
      width: collapsed ? 68 : 224,
      minHeight: '100%',
      background: C.sidebarBg,
      borderRight: `1px solid ${C.sidebarBorder}`,
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
      transition: 'width .25s ease',
      overflow: 'hidden',
      position: 'relative',
    }}>
      {/* Current business + back to the platform dashboard */}
      <div
        onClick={onAllBusinesses || undefined}
        title={onAllBusinesses ? 'Back to all businesses' : business?.name}
        style={{
          margin: collapsed ? '10px 8px 0' : '12px 10px 0', padding: collapsed ? '9px 0' : '9px 12px', borderRadius: 3,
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

      {/* Nav items */}
      <div style={{ padding: collapsed ? '10px 8px' : '14px 10px', flex: 1 }}>
        {visibleItems.map(item => {
          const active = activePage === item.id;
          return (
            <div
              key={item.id}
              onClick={() => onPageChange(item.id)}
              title={collapsed ? item.label : ''}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: collapsed ? 0 : 11,
                padding: collapsed ? '11px 0' : '10px 12px',
                borderRadius: 3,
                cursor: 'pointer',
                transition: 'all .15s',
                marginBottom: 2,
                background: active ? C.primary : 'transparent',
                color: active ? '#fff' : '#111',
                justifyContent: collapsed ? 'center' : 'flex-start',
                fontFamily: FONT,
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                userSelect: 'none',
              }}
              onMouseEnter={e => {
                if (!active) {
                  e.currentTarget.style.background = '#EFEEE6';
                  e.currentTarget.style.color = '#111';
                }
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = active ? C.primary : 'transparent';
                e.currentTarget.style.color = active ? '#fff' : '#111';
              }}
            >
              <span style={{
                width: 20,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                opacity: active ? 1 : 0.75,
              }}>
                <item.Icon size={16} />
              </span>
              {!collapsed && <span style={{ letterSpacing: '-.01em' }}>{item.label}</span>}
            </div>
          );
        })}
      </div>

      {/* Collapse button + watermark */}
      <div style={{ borderTop: `1px solid #F0F0EA` }}>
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
