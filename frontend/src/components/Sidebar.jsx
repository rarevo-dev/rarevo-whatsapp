import {
  Home, Zap, LayoutTemplate, MessageCircle, Users, Megaphone, Target, Image as ImageIcon, Info, Bot,
  ClipboardList, HardDrive, Shield, Inbox, ListChecks, BarChart3, Headset, FileText, Wrench, Webhook, PackagePlus,
} from 'lucide-react';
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
  { id: 'chatbot-builder', label: 'Automations', Icon: Zap, need: ['automations.view'], group: 'Grow' },
  { id: 'ai-agent-builder', label: 'AI Agents', Icon: Bot, need: ['agents.view'], group: 'Grow' },
  { id: 'bulk-message', label: 'Broadcasts', Icon: Megaphone, need: ['campaigns.view'], group: 'Grow' },
  { id: 'app-messages', label: 'Backend messages', Icon: Webhook, need: ['integrations.manage'], group: 'Grow' },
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
  { id: 'services', label: 'New services', Icon: PackagePlus, need: ['settings.edit', 'team.manage', 'automations.edit', 'integrations.manage'], group: 'Manage' },
  { id: 'about', label: 'About Us', Icon: Info, group: 'Manage' },
];

/** May this person open the page? Their role must allow it and the business must have the option. */
export const canOpen = (item, { admin, actions, features }) => admin || ((!item.need || item.need.some(a => (actions || []).includes(a)))
  && (!features || item.id === 'about' || item.id === 'services' /* every business may ask for more */ || features.includes(item.id)));

// What each badge counts, for screen readers and the collapsed menu's tooltip.
const BADGE_TEXT = { chats: 'unread', 'support-desk': 'waiting for support', submissions: 'new' };

/** The pages of a business for the side bar (AppFrame.jsx), in their sections, with numbers and warning dots. */
export function businessPages({ user, bizActions, bizFeatures, counts = {}, optionStates = {} }) {
  // Platform admins see every page. Other members see the pages their role in THIS business
  // allows (bizActions from /me/permissions). Before that loads, fall back to user.pages.
  const items = user?.role === 'admin' ? NAV_ITEMS
    : Array.isArray(bizActions) ? NAV_ITEMS.filter(x => canOpen(x, { actions: bizActions, features: bizFeatures }))
      : (!Array.isArray(user?.pages) ? NAV_ITEMS : NAV_ITEMS.filter(x => user.pages.includes(x.id)));
  const row = (x) => { const state = optionStates[x.id]?.state; const look = state && state !== 'ok' ? OPTION_LOOK[state] : null; return { key: x.id, label: x.label, Icon: x.Icon, badge: counts[x.id] || 0, badgeText: BADGE_TEXT[x.id], dot: look?.dot, dotLabel: look?.label }; };
  const main = items.filter(x => x.id !== 'about');
  return [...new Set(main.map(x => x.group))].map(name => ({ name, items: main.filter(x => x.group === name).map(row) }));
}
