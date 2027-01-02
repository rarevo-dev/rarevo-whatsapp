// Options the Super Admin approves for a business.
//
// businesses.features is a list of the keys below, or NULL (nothing chosen yet: no limit).
// It is a ceiling on top of roles: a person gets an option only when the business has it AND
// their role allows it. Platform admins are never limited.
//
// Two checks, both on the server (the menu only mirrors them):
//   capActions()   removes role actions that no approved option uses
//   routeAllowed() tells apart options that share an action (Leads and Records both need customers.view)

const CHAT = ['chats.view', 'chats.reply', 'chats.assign', 'chats.close'];
const CUSTOMER = ['customers.view', 'customers.edit', 'customers.archive', 'customers.export'];
const CAMPAIGN = ['campaigns.view', 'campaigns.create', 'campaigns.approve', 'campaigns.send'];
const AUTOMATION = ['automations.view', 'automations.edit', 'automations.toggle'];

// `key` matches the page id in the menu. `needs`: options that must be on as well.
const FEATURES = [
  { key: 'home', group: 'Daily work', label: 'Home', hint: 'Summary numbers and charts', actions: ['dashboard.view', 'analytics.view'] },
  { key: 'chats', group: 'Daily work', label: 'Chats', hint: 'Read and reply to customers', actions: CHAT },
  { key: 'support-desk', group: 'Daily work', label: 'Support desk', hint: 'Customers waiting for a person, with a sound', actions: CHAT, needs: ['chats', 'support', 'business-team'] },
  { key: 'contacts', group: 'Daily work', label: 'Contacts', hint: 'Customer list, import and export', actions: CUSTOMER },
  { key: 'leads', group: 'Daily work', label: 'Leads', hint: 'Leads and website forms', actions: [...CUSTOMER, 'settings.edit'] },
  { key: 'submissions', group: 'Daily work', label: 'Applications', hint: 'Answers collected by automations', actions: CUSTOMER },
  { key: 'records', group: 'Reports', label: 'Records', hint: 'Message history and export', actions: CUSTOMER },
  { key: 'follow-ups', group: 'Daily work', label: 'Follow-ups', hint: 'Timed messages after a lead arrives', actions: [...AUTOMATION, 'customers.view', 'customers.edit'], goesWith: ['leads', 'template-builder'] },
  { key: 'chatbot-builder', group: 'Grow', label: 'Automations', hint: 'Create and change automatic replies', actions: AUTOMATION, goesWith: ['chats', 'submissions'] },
  { key: 'ai-agent-builder', group: 'Grow', label: 'AI Agents', hint: 'AI that answers customers', actions: ['agents.view', 'agents.edit', 'agents.logs'], goesWith: ['chats', 'integrations'] },
  { key: 'marketing', group: 'Grow', label: 'Marketing', hint: 'Ad and message results', actions: ['automations.view', 'automations.edit', ...CAMPAIGN, 'customers.view', 'customers.export'], goesWith: ['contacts', 'chatbot-builder'] },
  { key: 'bulk-message', group: 'Grow', label: 'Broadcasts', hint: 'Message many customers at once (Meta charges for these)', actions: CAMPAIGN, goesWith: ['contacts', 'template-builder', 'media-library'] },
  { key: 'app-messages', group: 'Grow', label: 'Backend messages', hint: 'Offers, order and payment alerts from their website or backend', actions: ['integrations.manage'], goesWith: ['template-builder'] },
  { key: 'template-builder', group: 'Grow', label: 'Templates', hint: 'Messages Meta must approve', actions: ['campaigns.view', 'campaigns.create'] },
  { key: 'media-library', group: 'Grow', label: 'Media', hint: 'Saved photos and files', actions: ['campaigns.create'] },
  { key: 'reports', group: 'Reports', label: 'Reports', hint: 'Business reports and downloads', actions: ['reports.view', 'reports.export', 'analytics.view', 'usage.view'] },
  { key: 'support', group: 'Manage', label: 'Support tools', hint: 'Quick replies, office hours, team report', actions: ['reports.view', 'chats.reply', 'settings.view', 'settings.edit'] },
  { key: 'business-team', group: 'Manage', label: 'Team', hint: 'Add their own staff and see activity', actions: ['team.view', 'team.manage', 'audit.view'] },
  { key: 'business-storage', group: 'Manage', label: 'Storage', hint: 'Storage and message usage', actions: ['usage.view'] },
  { key: 'health', group: 'Manage', label: 'Errors and problems', hint: 'Failed messages and what to do', actions: ['errors.view', 'errors.resolve'] },
  { key: 'otp', group: 'Settings', label: 'Login code panel', hint: 'Codes, status and keys for their websites and apps', actions: ['dashboard.view', 'integrations.manage'], hidden: true }, // comes with the category, not a tick
  { key: 'settings', group: 'Settings', label: 'Tags, categories and fields', hint: 'Only these settings, nothing else', actions: ['settings.view', 'settings.edit'] },
  { key: 'integrations', group: 'Settings', label: 'Integrations', hint: 'Google Sheets, AI keys and website login codes', actions: ['integrations.manage'] },
];
const BY_KEY = new Map(FEATURES.map(f => [f.key, f]));
// Several people sharing the chats. The Super Admin turns these on and off together.
const SUPPORT_TEAM = ['support-desk', 'support', 'business-team'];
// Ready-made choices when creating a business.
const PRESETS = [
  { key: 'basic', label: 'Reply to customers', hint: 'One person answers chats and follows leads', features: ['home', 'chats', 'contacts', 'leads', 'submissions', 'reports'] },
  { key: 'support', label: 'Support team', hint: 'Several people share the chats', features: ['home', 'chats', 'support-desk', 'support', 'business-team', 'contacts', 'leads', 'submissions', 'records', 'reports'] },
  { key: 'marketing', label: 'Ads and offers', hint: 'Automatic replies, broadcasts and ad results', features: ['home', 'chats', 'contacts', 'leads', 'submissions', 'follow-ups', 'chatbot-builder', 'marketing', 'bulk-message', 'app-messages', 'template-builder', 'media-library', 'reports'] },
];
// What a business is for, chosen when it is added. 'otp' has its own panel; the others only start with different options.
const CATEGORIES = [
  { key: 'full', label: 'Full WhatsApp business', hint: 'Chats, leads, automations, broadcasts and reports', features: ['home', 'chats', 'support-desk', 'support', 'business-team', 'contacts', 'leads', 'submissions', 'records', 'follow-ups', 'chatbot-builder', 'marketing', 'bulk-message', 'app-messages', 'template-builder', 'media-library', 'reports'] },
  ...PRESETS.map(p => ({ ...p })),
  { key: 'otp', label: 'OTP only', hint: 'Sends login codes to WhatsApp from their website, app or backend. Its own simple panel', features: ['otp', 'business-team'] },
];
const DEFAULT_FEATURES = ['home', 'chats', 'contacts', 'leads', 'submissions', 'reports'];

/** Stored value → Set, or null for "no limit". */
const featureSet = (stored) => (Array.isArray(stored) ? new Set(stored.filter(k => BY_KEY.has(k))) : null);

/** Check a list sent by the Super Admin. Returns a clean list, or null when it is not a list of known options. */
function cleanFeatures(list) {
  if (!Array.isArray(list) || list.some(k => !BY_KEY.has(k))) return null;
  const on = new Set(list);
  for (const k of list) (BY_KEY.get(k).needs || []).forEach(n => on.add(n));
  return FEATURES.map(f => f.key).filter(k => on.has(k));
}

function capActions(actions, stored) {
  const on = featureSet(stored);
  if (!on) return actions;
  const usable = new Set([...on].flatMap(k => BY_KEY.get(k).actions));
  return new Set([...actions].filter(a => usable.has(a)));
}

// First part of the address → options that may use it. `read`: extra options that may only read
// (true = anyone in the business, because the lists are shared, such as tag names in a chat).
// Anything not listed is decided by actions alone.
const RULES = [
  { at: 'dashboard', any: ['home'] },
  { at: 'support-desk', any: ['support-desk'] },
  { at: 'leads imports lead-forms', any: ['leads'], read: ['follow-ups'] },
  { at: 'submissions', any: ['submissions'] },
  { at: 'records', any: ['records'] },
  { at: 'pipelines stages deals', any: [] }, // Pipelines is no longer offered; saved deals stay in the database
  { at: 'chat-requests my-work', any: ['support-desk'] },
  { at: 'customers', any: ['contacts', 'leads', 'chats', 'submissions', 'records'] },
  { at: 'follow-ups follow-up-enrollments', any: ['follow-ups'], read: ['chatbot-builder'] },
  { at: 'chatbots executions automation-library automation-activity automation-settings chatbot-stats', any: ['chatbot-builder'], read: ['marketing'] },
  { at: 'ad-stats ad-category', any: ['chatbot-builder', 'marketing'] },
  { at: 'marketing', any: ['marketing'], read: ['chatbot-builder'] },
  { at: 'agents', any: ['ai-agent-builder'], read: ['chatbot-builder'] },
  { at: 'broadcasts category-audience whatsapp-billing', any: ['bulk-message'] },
  { at: 'templates template-library', any: ['template-builder'], read: ['bulk-message', 'chatbot-builder', 'follow-ups', 'app-messages'] },
  { at: 'media-library', any: ['media-library', 'template-builder', 'bulk-message', 'chatbot-builder'], read: ['chats', 'contacts'] },
  { at: 'reports/team', any: ['support', 'business-team', 'reports'] },
  { at: 'reports', any: ['reports'] },
  { at: 'business-team business-audit-log', any: ['business-team'] },
  { at: 'storage usage', any: ['business-storage', 'home', 'reports'] },
  { at: 'support-settings', any: ['support'], read: ['chats'] },
  { at: 'tags', any: ['settings', 'chats'], read: true },
  { at: 'categories contact-fields', any: ['settings'], read: true },
  { at: 'google-integrations', any: ['integrations', 'chatbot-builder'] },
  { at: 'ai-models', any: ['integrations'], read: ['ai-agent-builder'] },
  { at: 'app-messages', any: ['app-messages'] },
  { at: 'otp-connection otp-usage otp-panel', any: ['integrations', 'otp'] },
  { at: 'chat-import', any: [] },
].flatMap(r => r.at.split(' ').map(at => ({ ...r, at }))).sort((a, b) => b.at.length - a.at.length);

/** May this address be used with these options? `path` is relative to /api. */
function routeAllowed(method, path, stored) {
  const on = featureSet(stored);
  if (!on) return true;
  // Express matches addresses without regard to case, so this must too.
  const p = String(path || '').toLowerCase().replace(/^\/+/, '');
  const rule = RULES.find(r => p === r.at || p.startsWith(`${r.at}/`));
  if (!rule) return true;
  if (rule.any.some(k => on.has(k))) return true;
  if (method !== 'GET' && method !== 'HEAD') return false;
  return rule.read === true || (rule.read || []).some(k => on.has(k));
}

const featureCatalog = () => FEATURES.filter(f => !f.hidden).map(({ key, group, label, hint, needs, goesWith }) => ({ key, group, label, hint, needs: needs || [], goesWith: goesWith || [], basic: DEFAULT_FEATURES.includes(key) }));

/** Stored value cleaned of options that no longer exist; null stays null (no limit). */
const visibleFeatures = (stored) => { const on = featureSet(stored); return on ? FEATURES.map(f => f.key).filter(k => on.has(k)) : null; };

module.exports = { CATEGORIES, PRESETS, SUPPORT_TEAM, visibleFeatures, FEATURES, DEFAULT_FEATURES, featureSet, cleanFeatures, capActions, routeAllowed, featureCatalog };
