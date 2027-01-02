import { getBusinessId } from './tenant.js';
async function req(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
  if (!res.ok) {
    // Show the server's readable message (e.g. Meta's reason) instead of raw "400 {json}".
    const text = await res.text().catch(() => '');
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    const err = new Error((body && (body.error || body.message)) || text || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = body?.code;
    err.body = body;
    throw err;
  }
  return res.json();
}

const forBusiness = (id) => (id ? { headers: { 'Content-Type': 'application/json', 'X-Business-Id': String(id) } } : {});

async function postForm(path, fields, file) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  form.append('file', file);
  const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'include', body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

export const api = {
  auth: {
    me: () => req('/auth/me'),
    status: () => req('/auth/status'),
    setup: (email, password, displayName) =>
      req('/auth/setup', { method: 'POST', body: JSON.stringify({ email, password, displayName }) }),
    login: (email, password, as, business) =>
      req('/auth/login', { method: 'POST', body: JSON.stringify({ email, password, as, business }) }),
    business: (slug, byName = false) => req(`/auth/business/${encodeURIComponent(slug)}${byName ? '?name=1' : ''}`), // name and logo for its login page
    logout: () => req('/auth/logout', { method: 'POST' }),
    changePassword: (currentPassword, newPassword) =>
      req('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  },
  // New business accounts: asked for on the home page, guided by the Rarevo team, approved by the super admin.
  accountRequests: {
    send: (data) => req('/public/account-requests', { method: 'POST', body: JSON.stringify(data) }),
    list: (status = '', kind = '') => req(`/account-requests?status=${status}&kind=${kind}`),
    counts: () => req('/account-requests?counts=1'),
    add: (data) => req('/account-requests', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/account-requests/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => req(`/account-requests/${id}`, { method: 'DELETE' }),
  },
  // Role presets + the full list of permission actions (for the Team page).
  permissionCatalog: () => req('/permissions/catalog'),
  // What the signed-in user may do in the currently selected business.
  myPermissions: () => req('/me/permissions'),
  supportDesk: () => req('/support-desk'),
  optionStatus: () => req('/option-status'), // which options work now, why not, what to do
  whatsappBilling: () => req('/whatsapp-billing'),
  health: {
    overview: () => req('/health/overview'),
    issues: (businessId, { source = '', status = 'open', q = '' } = {}) =>
      req(`/health/businesses/${businessId}/issues?status=${encodeURIComponent(status)}${source ? `&source=${encodeURIComponent(source)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    platformErrors: () => req('/health/platform-errors'),
    clearPlatformError: (id) => req(`/health/platform-errors/${id}`, { method: 'DELETE' }),
    resolve: (businessId, data) => req(`/health/businesses/${businessId}/issues/resolve`, { method: 'POST', body: JSON.stringify(data) }),
    activity: (businessId, { source = '', state = 'all', days = 7, q = '' } = {}) =>
      req(`/health/businesses/${businessId}/activity?state=${state}&days=${days}${source ? `&source=${encodeURIComponent(source)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  },
  dashboard: (range = '7d') => req(`/dashboard?range=${encodeURIComponent(range)}`),
  dashboardDetails: (metric, range = '7d') =>
    req(`/dashboard/details?metric=${encodeURIComponent(metric)}&range=${encodeURIComponent(range)}`),
  numbers: () => req('/numbers'),
  navCounts: () => req('/nav-counts'),
  // Answers collected by automations (applications, bookings, enquiries).
  submissions: {
    list: (params) => req(`/submissions?${new URLSearchParams(params)}`),
    setStatus: (id, status) => req(`/submissions/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    remove: (id) => req(`/submissions/${id}`, { method: 'DELETE' }),
  },
  // Ready-made automations and message templates.
  library: {
    automations: () => req('/automation-library'),
    createAutomation: (data) => req('/automation-library', { method: 'POST', body: JSON.stringify(data) }),
    templates: () => req('/template-library'),
    addTemplates: (data) => req('/template-library', { method: 'POST', body: JSON.stringify(data) }),
  },
  // WhatsApp login codes for the business's own website.
  otp: {
    overview: () => req('/otp-panel/overview'),
    codes: (params) => req(`/otp-panel/codes?${new URLSearchParams(params)}`),
    addApp: (data) => req('/otp-panel/apps', { method: 'POST', body: JSON.stringify(data) }),
    setApp: (id, isActive) => req(`/otp-panel/apps/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    newKey: (id) => req(`/otp-panel/apps/${id}/key`, { method: 'POST' }),
    removeApp: (id) => req(`/otp-panel/apps/${id}`, { method: 'DELETE' }),
    cost: (params) => req(`/otp-panel/cost?${new URLSearchParams(params)}`),
    setPrice: (price) => req('/otp-panel/price', { method: 'PUT', body: JSON.stringify({ price }) }),
    submitTemplate: () => req('/otp-panel/template', { method: 'POST' }),
    test: (phone) => req('/otp-panel/test', { method: 'POST', body: JSON.stringify({ phone }) }),
    usage: () => req('/otp-usage'),
    setLimit: (data) => req('/otp-connection/limit', { method: 'PUT', body: JSON.stringify(data) }),
  },
  // Old WhatsApp chats, by date.
  chatImport: {
    status: () => req('/chat-import/status'),
    request: (waNumber) => req('/chat-import/request', { method: 'POST', body: JSON.stringify({ waNumber }) }),
    preview: (params) => req(`/chat-import/preview?${new URLSearchParams(params)}`),
    add: (data) => req('/chat-import/add', { method: 'POST', body: JSON.stringify(data) }),
    checkFile: (file) => postForm('/chat-import/file', { mode: 'check' }, file),
    addFile: (file, data) => postForm('/chat-import/file', { mode: 'add', ...data }, file),
  },
  contacts: (waNumber, timeRange) =>
    req(`/contacts?waNumber=${encodeURIComponent(waNumber)}&timeRange=${timeRange}`),
  messages: (params) => {
    const qs = new URLSearchParams(params);
    return req(`/messages?${qs}`);
  },
  contactNames: (waNumber) =>
    req(`/contact-names?waNumber=${encodeURIComponent(waNumber)}`),
  contact: (waNumber, contactNumber) =>
    req(`/contact?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`),
  saveContact: (waNumber, contactNumber, name, tags = [], customFields, assignedUserId) =>
    req('/contacts/save', {
      method: 'POST',
      body: JSON.stringify({
        waNumber, contactNumber, name, tags,
        ...(customFields !== undefined ? { customFields } : {}),
        ...(assignedUserId !== undefined ? { assignedUserId } : {}),
      }),
    }),
  savedContacts: (waNumber) =>
    req(`/saved-contacts?waNumber=${encodeURIComponent(waNumber)}`),
  deleteContact: (waNumber, contactNumber) =>
    req(`/contact?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`, { method: 'DELETE' }),
  // Change a contact's phone number — migrates the conversation + history across
  // every table keyed on (wa_number, contact_number), transactionally.
  changeContactNumber: (waNumber, oldNumber, newNumber) =>
    req('/contacts/change-number', { method: 'POST', body: JSON.stringify({ waNumber, oldNumber, newNumber }) }),
  // Same-origin download URL for the sample import sheet — the auth cookie rides
  // along on a plain anchor navigation.
  importContactsTemplateUrl: () => '/api/contacts/import/template',
  // Save pasted numbers (one per line, optional "Name, number") into a list.
  pasteContacts: (waNumber, text, listName, defaultCountryCode = '91') =>
    req('/contacts/paste', { method: 'POST', body: JSON.stringify({ waNumber, text, listName, defaultCountryCode }) }),
  // Download contacts (optionally one list/tag) as xlsx or csv.
  contactsExportUrl: (waNumber, tagId = '', format = 'xlsx') =>
    `/api/contacts/export?waNumber=${encodeURIComponent(waNumber)}&format=${format}${tagId ? `&tagId=${encodeURIComponent(tagId)}` : ''}&businessId=${encodeURIComponent(getBusinessId() || '')}`,
  // Bulk-import contacts from a .csv/.xlsx file. Uses raw fetch + FormData so the
  // browser sets the multipart boundary (the shared req() helper forces JSON).
  importContacts: (waNumber, file, listName) => {
    const form = new FormData();
    form.append('waNumber', waNumber);
    if (listName) form.append('listName', listName);
    form.append('file', file);
    return fetch('/api/contacts/import', { method: 'POST', credentials: 'include', body: form })
      .then(async res => {
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          let msg = text;
          try { msg = JSON.parse(text).error || text; } catch { /* keep raw */ }
          throw new Error(msg || `${res.status}`);
        }
        return res.json();
      });
  },
  categories: {
    list: () => req('/categories'),
    create: (data) => req('/categories', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/categories/${id}`, { method: 'DELETE' }),
  },
  tags: {
    list: () => req('/tags'),
    create: (data) => req('/tags', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/tags/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/tags/${id}`, { method: 'DELETE' }),
    suggest: (waNumber, contactNumber) => req(`/tags/suggest?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`),
  },
  // Custom contact field definitions (Settings → Fields). Values per contact
  // are saved via saveContact(..., customFields) and read back on api.contact.
  contactFields: {
    list: () => req('/contact-fields'),
    create: (data) => req('/contact-fields', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/contact-fields/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/contact-fields/${id}`, { method: 'DELETE' }),
  },
  // Admin-only user management (multi-user RBAC: admin + sales).
  // ── Multi-business platform (agency team) ──
  businesses: {
    // Paged + searchable: { items, total, page, pageSize, counts }
    list: ({ page = 1, pageSize = 24, q = '', status = '', slim = false, slug = '', category = '' } = {}) => {
      const p = new URLSearchParams({ page, pageSize });
      if (q) p.set('q', q);
      if (status && status !== 'all') p.set('status', status);
      if (slim) p.set('slim', '1');
      if (slug) p.set('slug', slug);
      if (category) p.set('category', category);
      return req(`/businesses?${p}`);
    },
    bulkImport: (rows) => req('/businesses/bulk', { method: 'POST', body: JSON.stringify({ rows }) }),
    overview: () => req('/businesses/overview'),
    get: (id) => req(`/businesses/${id}`),
    create: (data) => req('/businesses', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/businesses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    setStatus: (id, status) => req(`/businesses/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    archive: (id, slug) => req(`/businesses/${id}?confirm=${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    testWhatsapp: (phoneNumberId, accessToken) =>
      req('/businesses/test-whatsapp', { method: 'POST', body: JSON.stringify({ phoneNumberId, accessToken }) }),
    connectWhatsapp: (id, data) => req(`/businesses/${id}/whatsapp`, { method: 'POST', body: JSON.stringify(data) }),
    removeWhatsapp: (id, accId) => req(`/businesses/${id}/whatsapp/${accId}`, { method: 'DELETE' }),
    restore: (id) => req(`/businesses/${id}/restore`, { method: 'POST' }),
    deletePermanent: (id, slug) => req(`/businesses/${id}/permanent?confirm=${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    checkWhatsapp: (id, accId) => req(`/businesses/${id}/whatsapp/${accId}/check`, { method: 'POST' }),
    embeddedSignupConfig: () => req('/meta/embedded-signup/config'),
    saveMetaSettings: (data) => req('/meta/embedded-signup/settings', { method: 'PUT', body: JSON.stringify(data) }),
    connectWhatsappEmbedded: (id, data) => req(`/businesses/${id}/whatsapp/embedded`, { method: 'POST', body: JSON.stringify(data) }),
    crmConnection: (id) => req(`/businesses/${id}/crm-connection`),
    connectCrm: (id) => req(`/businesses/${id}/crm-connection`, { method: 'POST' }),
    disconnectCrm: (id) => req(`/businesses/${id}/crm-connection`, { method: 'DELETE' }),
    addAutomation: (id, data) => req(`/businesses/${id}/automations`, { method: 'POST', body: JSON.stringify(data) }),
    members: (id) => req(`/businesses/${id}/members`),
    setMembers: (id, members) => req(`/businesses/${id}/members`, { method: 'PUT', body: JSON.stringify({ members }) }),
    auditLog: (id) => req(`/businesses/${id}/audit-log`),
    automationTemplates: () => req('/automation-templates'),
  },
  businessTeam: {
    // businessId: for the Super Admin working on a business that is not the open one
    list: (businessId) => req('/business-team', forBusiness(businessId)),
    create: (body, businessId) => req('/business-team', { method: 'POST', body: JSON.stringify(body), ...forBusiness(businessId) }),
    update: (id, body) => req(`/business-team/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    setActive: (id, active, businessId) => req(`/business-team/${id}/status`, { method: 'POST', body: JSON.stringify({ active }), ...forBusiness(businessId) }),
    resetPassword: (id, password, businessId) => req(`/business-team/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ password: password || undefined }), ...forBusiness(businessId) }),
    remove: (id) => req(`/business-team/${id}`, { method: 'DELETE' }),
    activity: (id) => req(`/business-team/${id}/activity`),
    invites: () => req('/business-team/invites'),
    invite: (body) => req('/business-team/invites', { method: 'POST', body: JSON.stringify(body) }),
    revokeInvite: (id) => req(`/business-team/invites/${id}`, { method: 'DELETE' }),
    auditLog: (params = {}) => req(`/business-audit-log?${new URLSearchParams(params)}`),
  },
  leads: {
    meta: () => req('/leads/meta'),
    list: (params = {}) => req(`/leads?${new URLSearchParams(params)}`),
    create: (body) => req('/leads', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => req(`/leads/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: (id) => req(`/leads/${id}`, { method: 'DELETE' }),
  },
  imports: {
    upload: async (file) => {
      const form = new FormData(); form.append('file', file);
      const res = await fetch('/api/imports', { method: 'POST', credentials: 'include', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(body.error || `Upload failed (${res.status})`); e.status = res.status; throw e; }
      return body;
    },
    validate: (id, body) => req(`/imports/${id}/validate`, { method: 'POST', body: JSON.stringify(body) }),
    commit: (id, body) => req(`/imports/${id}/commit`, { method: 'POST', body: JSON.stringify(body) }),
    list: () => req('/imports'),
    // Plain link (download): the business travels as ?businessId= like EventSource does.
    reportUrl: (id) => `/api/imports/${id}/error-report?businessId=${encodeURIComponent(getBusinessId())}`,
  },
  leadForms: {
    list: () => req('/lead-forms'),
    create: (body) => req('/lead-forms', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => req(`/lead-forms/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    rotateKey: (id) => req(`/lead-forms/${id}/rotate-key`, { method: 'POST' }),
    remove: (id) => req(`/lead-forms/${id}`, { method: 'DELETE' }),
  },
  invites: {
    get: (token) => req(`/invites/${encodeURIComponent(token)}`),
    accept: (token, body) => req(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST', body: JSON.stringify(body) }),
  },
  storage: {
    mine: () => req('/storage'),
    overview: () => req('/admin/storage'),
    cards: (params = {}) => req(`/admin/business-cards?${new URLSearchParams(params)}`),
    setLimit: (id, body) => req(`/businesses/${id}/storage`, { method: 'PUT', body: JSON.stringify(body) }),
    reconcile: (id) => req(`/businesses/${id}/storage/reconcile`, { method: 'POST' }),
    reconcileAll: () => req('/admin/storage/reconcile', { method: 'POST' }),
  },
  records: (params = {}) => req(`/records?${new URLSearchParams(params)}`),
  team: {
    list: () => req('/team'),
    create: (data) => req('/team', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/team/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => req(`/team/${id}`, { method: 'DELETE' }),
  },
  users: {
    list: () => req('/users'),
    get: (id) => req(`/users/${id}`),
    create: (data) => req('/users', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id) => req(`/users/${id}`, { method: 'DELETE' }),
    resetPassword: (id, password) => req(`/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {}),
    }),
  },
  templates: {
    list: ({ accountId, status, q } = {}) => {
      const qs = new URLSearchParams();
      if (accountId) qs.set('accountId', accountId);
      if (status) qs.set('status', status);
      if (q) qs.set('q', q);
      const s = qs.toString();
      return req(`/templates${s ? `?${s}` : ''}`);
    },
    get: (id) => req(`/templates/${id}`),
    create: (data) => req('/templates', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/templates/${id}`, { method: 'DELETE' }),
    submit: (id) => req(`/templates/${id}/submit`, { method: 'POST' }),
    sync: (id) => req(`/templates/${id}/sync`, { method: 'POST' }),
    duplicate: (id) => req(`/templates/${id}/duplicate`, { method: 'POST' }),
    payload: (id) => req(`/templates/${id}/payload`),
  },
  broadcasts: {
    list: (status) => req(`/broadcasts${status && status !== 'all' ? `?status=${status}` : ''}`),
    get: (id) => req(`/broadcasts/${id}`),
    create: (data) => req('/broadcasts', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/broadcasts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/broadcasts/${id}`, { method: 'DELETE' }),
    send: (id, repeat = false) => req(`/broadcasts/${id}/send`, { method: 'POST', body: JSON.stringify({ repeat }) }),
    retryFailed: (id) => req(`/broadcasts/${id}/retry-failed`, { method: 'POST' }),
    schedule: (id, data) => req(`/broadcasts/${id}/schedule`, { method: 'POST', body: JSON.stringify(data) }),
    unschedule: (id) => req(`/broadcasts/${id}/unschedule`, { method: 'POST' }),
    categoryAudience: (fromNumber, tagIds) => req(`/broadcasts/category-audience?fromNumber=${encodeURIComponent(fromNumber)}&tagIds=${encodeURIComponent((tagIds || []).join(','))}`),
    test: (id, testNumber) => req(`/broadcasts/${id}/test`, { method: 'POST', body: JSON.stringify({ test_number: testNumber }) }),
  },
  // Marketing page: repeated messages, categories, Meta ads, numbers.
  marketing: {
    summary: (days = 30) => req(`/marketing/summary?days=${days}`),
    formats: (days = 30, min = 3, threshold = 0.8) => req(`/marketing/formats?days=${days}&min=${min}&threshold=${threshold}`),
    categories: (days = 30) => req(`/marketing/categories?days=${days}`),
    createCategory: (data) => req('/marketing/categories', { method: 'POST', body: JSON.stringify(data) }),
    updateCategory: (id, data) => req(`/marketing/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteCategory: (id) => req(`/marketing/categories/${id}`, { method: 'DELETE' }),
    rescan: (days = 30) => req('/marketing/categories/rescan', { method: 'POST', body: JSON.stringify({ days }) }),
    testMessage: (text) => req('/marketing/categories/test', { method: 'POST', body: JSON.stringify({ text }) }),
    categoryContacts: (id, days = 30) => req(`/marketing/categories/${id}/contacts?days=${days}`),
    sortAds: () => req('/marketing/ads/sort', { method: 'POST' }),
    ads: (days = 30) => req(`/marketing/ads?days=${days}`),
    renameAd: (adId, data) => req(`/marketing/ads/${encodeURIComponent(adId)}`, { method: 'PUT', body: JSON.stringify(data) }),
    numbers: (params) => req(`/marketing/numbers?${new URLSearchParams(params)}`),
    // Plain link (download): the business travels as ?businessId= like other exports.
    numbersCsvUrl: (params) => `/api/marketing/numbers.csv?${new URLSearchParams({ ...params, businessId: getBusinessId() })}`,
  },
  chatbots: {
    list: () => req('/chatbots'),
    get: (id) => req(`/chatbots/${id}`),
    create: (data) => req('/chatbots', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/chatbots/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    duplicate: (id) => req(`/chatbots/${id}/duplicate`, { method: 'POST' }),
    delete: (id) => req(`/chatbots/${id}`, { method: 'DELETE' }),
    exportOne: (id) => req(`/chatbots/${id}/export`),
    import: (payload) => req('/chatbots/import', { method: 'POST', body: JSON.stringify(payload) }),
    statsAll: (days = 7) => req(`/chatbot-stats?days=${days}`),
    stats: (id, days = 30) => req(`/chatbots/${id}/stats?days=${days}`),
    adStats: (days = 30) => req(`/ad-stats?days=${days}`),
    setAdCategory: (adId, tagId) => req('/ad-category', { method: 'PUT', body: JSON.stringify({ adId, tagId: tagId || null }) }),
    activity: (filter = 'all', limit = 50) => req(`/automation-activity?filter=${filter}&limit=${limit}`),
    executions: (id, { page = 1, limit = 20, status = 'all', startDate = '', endDate = '', messageStatus = 'all' } = {}) => {
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (status && status !== 'all') qs.set('status', status);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (messageStatus && messageStatus !== 'all') qs.set('messageStatus', messageStatus);
      return req(`/chatbots/${id}/executions?${qs}`);
    },
  },
  executions: {
    get: (id) => req(`/executions/${id}`),
    cancel: (id) => req(`/executions/${id}/cancel`, { method: 'POST' }),
    retry: (id) => req(`/executions/${id}/retry`, { method: 'POST' }),
  },
  automationVersions: {
    validate: (config, id) => req('/chatbots/validate', { method: 'POST', body: JSON.stringify({ config, id }) }),
    list: (id) => req(`/chatbots/${id}/versions`),
    get: (id, v) => req(`/chatbots/${id}/versions/${v}`),
    restore: (id, v) => req(`/chatbots/${id}/versions/${v}/restore`, { method: 'POST' }),
  },
  chatRequests: {
    list: () => req('/chat-requests'),
    accept: (id) => req(`/chat-requests/${id}/accept`, { method: 'POST' }),
    create: (data) => req('/chat-requests', { method: 'POST', body: JSON.stringify(data) }),
    handled: (id) => req(`/chat-requests/${id}/handled`, { method: 'POST' }),
    chatHandled: (waNumber, contactNumber) => req('/chat-handled', { method: 'POST', body: JSON.stringify({ waNumber, contactNumber }) }),
  },
  myWork: () => req('/my-work'),
  quickReplies: {
    list: () => req('/quick-replies'),
    create: (data) => req('/quick-replies', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/quick-replies/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/quick-replies/${id}`, { method: 'DELETE' }),
  },
  contactNotes: {
    list: (waNumber, contactNumber) => req(`/contact-notes?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`),
    create: (data) => req('/contact-notes', { method: 'POST', body: JSON.stringify(data) }),
    delete: (id) => req(`/contact-notes/${id}`, { method: 'DELETE' }),
  },
  supportSettings: {
    get: () => req('/support-settings'),
    save: (data) => req('/support-settings', { method: 'PUT', body: JSON.stringify(data) }),
  },
  chatTemplates: (waNumber) => req(`/chat-templates?waNumber=${encodeURIComponent(waNumber || '')}`),
  sendChatTemplate: (data) => req('/messages/send-template', { method: 'POST', body: JSON.stringify(data) }),
  teamReport: (days = 7) => req(`/reports/team?days=${days}`),
  notifications: {
    list: (business) => req(`/notifications${business ? `?business=${business}` : ''}`), // no business = the all-businesses side
    read: (body) => req('/notifications/read', { method: 'POST', body: JSON.stringify(body) }),
    settings: () => req('/me/notification-settings'),
    saveSettings: (body) => req('/me/notification-settings', { method: 'PUT', body: JSON.stringify(body) }),
    testEmail: () => req('/notifications/test-email', { method: 'POST' }),
  },
  customers: {
    get: (phone) => req(`/customers/${encodeURIComponent(phone)}`),
    addNote: (phone, body) => req(`/customers/${encodeURIComponent(phone)}/notes`, { method: 'POST', body: JSON.stringify({ body }) }),
    deleteNote: (phone, id) => req(`/customers/${encodeURIComponent(phone)}/notes/${id}`, { method: 'DELETE' }),
  },
  exports: {
    start: (body) => req('/exports', { method: 'POST', body: JSON.stringify(body) }),
    list: () => req('/exports'),
    get: (id) => req(`/exports/${id}`),
    remove: (id) => req(`/exports/${id}`, { method: 'DELETE' }),
    downloadUrl: (id) => `/api/exports/${id}/download?businessId=${encodeURIComponent(getBusinessId())}`,
  },
  usage: { messages: () => req('/usage/messages') },
  reports: {
    business: (params) => req(`/reports?${new URLSearchParams(params)}`),
    platform: (params) => req(`/admin/reports?${new URLSearchParams(params)}`),
    exportUrl: (params, platform) => platform ? `/api/admin/reports/export?${new URLSearchParams(params)}` : `/api/reports/export?${new URLSearchParams({ ...params, businessId: getBusinessId() })}`,
  },
  followUps: {
    list: () => req('/follow-ups'),
    create: (body) => req('/follow-ups', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => req(`/follow-ups/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: (id) => req(`/follow-ups/${id}`, { method: 'DELETE' }),
    enrollments: (id, status = '') => req(`/follow-ups/${id}/enrollments${status ? `?status=${status}` : ''}`),
    enroll: (id, body) => req(`/follow-ups/${id}/enroll`, { method: 'POST', body: JSON.stringify(body) }),
    stop: (enrollmentId) => req(`/follow-up-enrollments/${enrollmentId}/stop`, { method: 'POST' }),
    runNow: () => req('/follow-ups/run-now', { method: 'POST' }),
  },
  whatsappAccounts: {
    list: (activeOnly = false) => req(`/whatsapp-accounts${activeOnly ? '?activeOnly=true' : ''}`),
    get: (id) => req(`/whatsapp-accounts/${id}`),
    create: (data) => req('/whatsapp-accounts', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/whatsapp-accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/whatsapp-accounts/${id}`, { method: 'DELETE' }),
  },
  // Google integrations (v1: Google Sheets only; Gmail + Calendar in a later
  // release reuse the same /google-integrations table and OAuth flow).
  googleIntegrations: {
    status: () => req('/google-integrations/status'),
    // Admin-only: the workspace Google OAuth app credentials (Client ID /
    // Secret / Redirect URI). getCredentials never returns the secret.
    getCredentials: (reveal = false) => req(`/google-integrations/credentials${reveal ? '?reveal=1' : ''}`),
    saveCredentials: (data) =>
      req('/google-integrations/credentials', { method: 'PUT', body: JSON.stringify(data) }),
    deleteCredentials: () =>
      req('/google-integrations/credentials', { method: 'DELETE' }),
    list: () => req('/google-integrations'),
    authorize: () => req('/google-integrations/authorize', { method: 'POST' }),
    disconnect: (id) => req(`/google-integrations/${id}`, { method: 'DELETE' }),
    listSpreadsheets: (id, q = '') =>
      req(`/google-integrations/${id}/spreadsheets${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    listTabs: (id, spreadsheetId) =>
      req(`/google-integrations/${id}/spreadsheets/${encodeURIComponent(spreadsheetId)}/tabs`),
  },
  // AI Models registry — workspace-wide LLM provider credentials (Admin
  // Settings → Integrations → AI Models). Agents reference a row by id; the key
  // is encrypted server-side and only revealed to admins via ?reveal=1.
  aiModels: {
    list: () => req('/ai-models'),
    get: (id, reveal = false) => req(`/ai-models/${id}${reveal ? '?reveal=1' : ''}`),
    create: (data) => req('/ai-models', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/ai-models/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/ai-models/${id}`, { method: 'DELETE' }),
  },
  // AI Agents — standalone LLM-driven chat handlers bound to a WhatsApp account.
  agents: {
    list: () => req('/agents'),
    get: (id, reveal = false) => req(`/agents/${id}${reveal ? '?reveal=1' : ''}`),
    create: (data) => req('/agents', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/agents/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/agents/${id}`, { method: 'DELETE' }),
    exportOne: (id) => req(`/agents/${id}/export`),
    import: (payload) => req('/agents/import', { method: 'POST', body: JSON.stringify(payload) }),
    runs: (id, limit = 50) => req(`/agents/${id}/runs?limit=${limit}`),
    run: (id, runId) => req(`/agents/${id}/runs/${runId}`),
    addTool: (id, data) => req(`/agents/${id}/tools`, { method: 'POST', body: JSON.stringify(data) }),
    updateTool: (id, toolId, data) =>
      req(`/agents/${id}/tools/${toolId}`, { method: 'PUT', body: JSON.stringify(data) }),
    removeTool: (id, toolId) => req(`/agents/${id}/tools/${toolId}`, { method: 'DELETE' }),
    // Dry-run an agent without sending the reply to WhatsApp — used by the
    // "Test chat" panel inside the agent editor.
    test: (id, messages) => req(`/agents/${id}/test`, {
      method: 'POST', body: JSON.stringify({ messages }),
    }),
    // Transcribe a voice note recorded in the test chat (mic button).
    testTranscribe: (id, audioBlob, filename = 'voice.webm') => {
      const form = new FormData();
      form.append('audio', audioBlob, filename);
      return fetch(`/api/agents/${id}/test/transcribe`, {
        method: 'POST', credentials: 'include', body: form,
      }).then(async res => {
        if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`${res.status} ${t}`); }
        return res.json();
      });
    },
  },
  // Messages asked for by the business's own website or backend.
  appMessages: {
    overview: () => req('/app-messages/overview'),
    addType: (data) => req('/app-messages/types', { method: 'POST', body: JSON.stringify(data) }),
    saveType: (id, data) => req(`/app-messages/types/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    removeType: (id) => req(`/app-messages/types/${id}`, { method: 'DELETE' }),
    test: (id, phone) => req(`/app-messages/types/${id}/test`, { method: 'POST', body: JSON.stringify({ phone }) }),
    addApp: (name) => req('/app-messages/apps', { method: 'POST', body: JSON.stringify({ name }) }),
    saveApp: (id, isActive) => req(`/app-messages/apps/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    removeApp: (id) => req(`/app-messages/apps/${id}`, { method: 'DELETE' }),
    sent: (q) => req(`/app-messages/sent?${new URLSearchParams(q)}`),
  },
  // A business asks the Rarevo team for a new service.
  services: { list: () => req('/service-requests'), ask: (data) => req('/service-requests', { method: 'POST', body: JSON.stringify(data) }) },
  // Automations stay silent in chats our team started: the setting, and one chat.
  teamChats: {
    settings: () => req('/automation-settings'),
    saveSettings: (on) => req('/automation-settings', { method: 'PUT', body: JSON.stringify({ quietInTeamChats: on }) }),
    chat: (waNumber, contactNumber) => req(`/chat-automation?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`),
    setChat: (waNumber, contactNumber, mode) => req('/chat-automation', { method: 'PUT', body: JSON.stringify({ waNumber, contactNumber, mode }) }),
  },
  // Per-conversation bot control (Chats header 🤖 toggle).
  agentConversation: {
    status: (waNumber, contactNumber) =>
      req(`/agent-conversation?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`),
    pause: (waNumber, contactNumber) =>
      req('/agent-conversation/pause', { method: 'POST', body: JSON.stringify({ waNumber, contactNumber }) }),
    resume: (waNumber, contactNumber) =>
      req('/agent-conversation/resume', { method: 'POST', body: JSON.stringify({ waNumber, contactNumber }) }),
  },
  // External MCP access — admin management of keys + capability toggles.
  mcp: {
    getSettings: () => req('/mcp/settings'),
    updateSettings: (data) => req('/mcp/settings', { method: 'PUT', body: JSON.stringify(data) }),
    listKeys: () => req('/mcp/keys'),
    createKey: (label) => req('/mcp/keys', { method: 'POST', body: JSON.stringify({ label }) }),
    updateKey: (id, data) => req(`/mcp/keys/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteKey: (id) => req(`/mcp/keys/${id}`, { method: 'DELETE' }),
    install: () => req('/mcp/install'),
  },
  pipelines: {
    list: () => req('/pipelines'),
    create: (name) => req('/pipelines', { method: 'POST', body: JSON.stringify({ name }) }),
    update: (id, name) => req(`/pipelines/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }),
    delete: (id) => req(`/pipelines/${id}`, { method: 'DELETE' }),
    addStage: (pipelineId, data) => req(`/pipelines/${pipelineId}/stages`, { method: 'POST', body: JSON.stringify(data) }),
    updateStage: (stageId, data) => req(`/stages/${stageId}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteStage: (stageId) => req(`/stages/${stageId}`, { method: 'DELETE' }),
  },
  deals: {
    list: (pipelineId) => req(`/deals?pipelineId=${encodeURIComponent(pipelineId)}`),
    metrics: (pipelineId) => req(`/deals/metrics?pipelineId=${encodeURIComponent(pipelineId)}`),
    create: (data) => req('/deals', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => req(`/deals/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    move: (id, stageId) => req(`/deals/${id}/move`, { method: 'POST', body: JSON.stringify({ stageId }) }),
    delete: (id) => req(`/deals/${id}`, { method: 'DELETE' }),
    contactSearch: (q) => req(`/deals/contact-search?q=${encodeURIComponent(q)}`),
  },
  retryMedia: (messageId) => req(`/media/${encodeURIComponent(messageId)}/retry`, { method: 'POST' }),
  mediaUrl: (messageId) => `/api/media/${encodeURIComponent(messageId)}`,
  windowStatus: (waNumber, contactNumber) =>
    req(`/messages/window-status?waNumber=${encodeURIComponent(waNumber)}&contactNumber=${encodeURIComponent(contactNumber)}`),
  markRead: (waNumber, contactNumber) =>
    req('/messages/mark-read', { method: 'POST', body: JSON.stringify({ waNumber, contactNumber }) }),
  // Emoji reaction to a message (empty emoji removes it).
  react: (fromNumber, toNumber, messageId, emoji) =>
    req('/messages/react', { method: 'POST', body: JSON.stringify({ fromNumber, toNumber, messageId, emoji }) }),
  // Local-only "star" bookmark on a message.
  star: (waNumber, contactNumber, messageId, starred) =>
    req('/messages/star', { method: 'POST', body: JSON.stringify({ waNumber, contactNumber, messageId, starred }) }),
  sendMessage: ({ fromNumber, toNumber, text, contextMessageId }) =>
    req('/messages/send', { method: 'POST', body: JSON.stringify({ fromNumber, toNumber, text, contextMessageId }) }),
  testTemplate: (id, to, sampleValues = {}) =>
    req(`/templates/${id}/test-send`, { method: 'POST', body: JSON.stringify({ to, sampleValues }) }),
  sendMedia: async ({ fromNumber, toNumber, caption, file, contextMessageId }) => {
    const form = new FormData();
    form.append('fromNumber', fromNumber);
    form.append('toNumber', toNumber);
    if (caption) form.append('caption', caption);
    if (contextMessageId) form.append('contextMessageId', contextMessageId);
    form.append('file', file);
    const res = await fetch('/api/messages/send-media', { method: 'POST', credentials: 'include', body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `${res.status}`);
    return json;
  },
  sendLibraryMedia: ({ fromNumber, toNumber, mediaLibraryId, caption, contextMessageId }) =>
    req('/messages/send-library-media', {
      method: 'POST',
      body: JSON.stringify({ fromNumber, toNumber, mediaLibraryId, caption, contextMessageId }),
    }),
  resolveAccountByPhone: (phone) =>
    req(`/whatsapp-accounts/by-phone/${encodeURIComponent(phone)}`),
  sendAudio: async ({ fromNumber, toNumber, file, contextMessageId }) => {
    const form = new FormData();
    form.append('fromNumber', fromNumber);
    form.append('toNumber', toNumber);
    if (contextMessageId) form.append('contextMessageId', contextMessageId);
    form.append('file', file);
    const res = await fetch('/api/messages/send-audio', { method: 'POST', credentials: 'include', body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `${res.status}`);
    return json;
  },
  uploadTemplateMediaHandleFromLibrary: ({ accountId, mediaLibraryId }) =>
    req('/templates/upload-media-handle-from-library', {
      method: 'POST',
      body: JSON.stringify({ accountId, mediaLibraryId }),
    }),
  uploadTemplateMediaHandle: async ({ accountId, file }) => {
    const form = new FormData();
    form.append('accountId', accountId);
    form.append('file', file);
    const res = await fetch('/api/templates/upload-media-handle', { method: 'POST', credentials: 'include', body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `${res.status}`);
    return json;
  },
  syncTemplate: (id) => req(`/templates/${id}/sync`, { method: 'POST' }),
  syncAllTemplates: () => req('/templates/sync-all', { method: 'POST' }),
  duplicateTemplate: (id) => req(`/templates/${id}/duplicate`, { method: 'POST' }),
  bulkSubmitTemplates: (ids) => req('/templates/bulk-submit', { method: 'POST', body: JSON.stringify({ ids }) }),
  mediaLibrary: {
    // accountId scopes media to its owning (connected) WhatsApp account.
    list: (accountId) => req(`/media-library${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
    upload: (file, name, notes, accountId) => {
      const form = new FormData();
      form.append('file', file);
      if (name) form.append('name', name);
      if (notes) form.append('notes', notes);
      if (accountId) form.append('accountId', accountId);
      return fetch('/api/media-library', {
        method: 'POST',
        credentials: 'include',
        body: form,
      }).then(async res => {
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`${res.status} ${text}`);
        }
        return res.json();
      });
    },
    update: (id, data) =>
      req(`/media-library/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => req(`/media-library/${id}`, { method: 'DELETE' }),
    sync: (id, accountId) =>
      req(`/media-library/${id}/sync/${accountId}`, { method: 'POST' }),
    downloadUrl: (id) => `/api/media-library/${id}/download`,
  },
  upload: (file) => {
    const form = new FormData();
    form.append('file', file);
    return fetch('/api/upload', {
      method: 'POST',
      credentials: 'include',
      body: form,
    }).then(async res => {
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`${res.status} ${text}`);
      }
      return res.json();
    });
  },
};
