// "New customer: website and marketing". Runs once, only for people who are new to the business.
//   1. Finds the service from the ad tag or the customer's own words; asks only when it is not clear.
//   2. Asks the questions for website / app, marketing, or both.
//   3. Asks about a CRM only when the customer mentions one.
//   4. Saves the answers, creates the lead and offers the chat to the team.
const opts = (list) => list.map((o, i) => (typeof o === 'string' ? { id: `o${i + 1}`, title: o } : { id: `o${i + 1}`, ...o }));

const WEB = 'website, websites, web site, webpage, web page, web development, web design, web developer, landing page, online store, online shop, ecommerce, e commerce, shopify, wordpress, app, apps, mobile app, application development, android, ios, software, web app, portal, erp, billing system, management system, booking system';
const MARKETING = 'marketing, digital marketing, seo, ads, ad campaign, advertising, advertisement, advertise, google ads, facebook ads, instagram ads, meta ads, social media, instagram marketing, lead generation, branding, promotion, promote, reels, followers';
const CRM = 'crm, crms, lead management, customer management, lead tracking, manage leads, manage my leads';
const JOBS = 'vacancy, vacancies, hiring, internship, intern, fresher, my resume, my cv, need a job, need job, want a job, any job, any jobs, looking for job, looking for a job, looking for jobs, job opening, job openings, job vacancy, job interview, apply for a job, apply for job, career opportunities, work with you';

const NOT_SURE = { title: 'Not sure yet', words: 'not sure, no idea, don t know, dont know, not decided' };
const WEB_BUDGET = ['Below ₹25,000', '₹25,000 to ₹50,000', '₹50,000 to ₹1 lakh', 'Above ₹1 lakh', NOT_SURE];
const MONTHLY_BUDGET = ['Below ₹10,000', '₹10,000 to ₹25,000', '₹25,000 to ₹50,000', 'Above ₹50,000', NOT_SURE];
const BUILD_TYPES = [{ title: 'Website', words: 'site, web' }, { title: 'Online store', words: 'store, shop, ecommerce, e commerce' }, { title: 'Mobile app', words: 'app, android, ios' }, { title: 'Software or system', words: 'software, system, erp, portal' }, NOT_SURE];
const MARKETING_SERVICES = ['Instagram and Facebook ads', 'Google ads', 'SEO (Google ranking)', 'Social media posts', 'Branding and videos'];

/** tags = names of tags that exist in this business (the flow uses only those). */
function buildNewCustomer({ tags = [], sheet } = {}) {
  const nodes = []; const edges = [];
  const tag = (name) => tags.find(t => t.toLowerCase() === name.toLowerCase());
  const add = (id, x, y, n) => { nodes.push({ id, x: 80 + x * 290, y: 60 + y * 190, ...n }); return id; };
  const link = (from, to, fromHandle = 'default') => edges.push({ from, to, fromHandle });
  const has = (id, x, y, title, words, tagName) => add(id, x, y, { type: 'condition', title, sub: 'Looks at the ad tag and the words used', matchMode: 'any',
    rules: [{ source: 'system', field: 'everything_said', op: 'has any word', value: words }, ...(tagName && tag(tagName) ? [{ source: 'tags', field: tag(tagName), op: 'has tag', value: '' }] : [])] });
  const ask = (id, x, y, answerType, saveAs, label, question, extra = {}) => add(id, x, y, { type: 'ask', title: `Ask: ${label}`, sub: 'Checks the answer', answerType, saveAs, label, question, ...extra });
  const pick = (id, x, y, saveAs, label, question, options, extra = {}) => add(id, x, y, { type: 'choice', title: `Ask: ${label}`, sub: 'Customer picks one', question, options: opts(options), showAs: 'auto', menuLabel: 'Choose', saveAs, label, ...extra });
  const mark = (id, x, y, service, tagNames) => add(id, x, y, { type: 'action', title: `Service: ${service}`, sub: 'Remember the service and tag the customer',
    actions: [{ kind: 'Save Answer', value: `Service = ${service}` }, ...tagNames.map(tag).filter(Boolean).map(t => ({ kind: 'Add Tag', value: t }))] });
  const team = (id, x, y) => add(id, x, y, { type: 'handoff', title: 'Talk to Support', sub: 'First team member to accept gets the chat', assignMode: 'first_accept', assigned: [], priority: 'high' });
  /** Every option (or the listed ones) leads to `to`; so does an answer that matches nothing. */
  const all = (id, to) => { nodes.find(n => n.id === id).options.forEach(o => link(id, to, `opt_${o.id}`)); link(id, to, 'other'); };
  const next = (id, to) => { link(id, to); link(id, to, 'other'); };

  add('start', 2, 0, { type: 'trigger', triggerKind: 'newContact', title: 'Trigger: New Contact', sub: 'First message from a new customer', onlyFirstEver: true, skipIfInFlow: true, runLimit: 'once', keyword: '', matchType: 'exact' });

  // ── Which service? ──
  has('is_job', 2, 1, 'Asking about a job?', JOBS, 'Hiring');
  has('job_site', 0.5, 1.5, 'Wants a job website?', 'website, web site, portal, app, software, web development'); // "I want a job portal website" is a customer
  has('is_web', 2, 2, 'Website or app?', WEB, 'Website');
  has('is_both', 1, 3, 'Marketing too?', MARKETING, 'Marketing');
  has('is_mkt', 3, 3, 'Marketing?', MARKETING, 'Marketing');
  has('is_crm', 4, 4, 'Only mentions a CRM?', CRM);
  pick('crm_first', 5, 5, 'crm', 'CRM needed', 'Do you need a CRM to manage your leads and customers?', [{ title: 'Yes', words: 'yes, yeah, yep, ya, haan, ok' }, { title: 'No', words: 'no, nope' }]);
  pick('service', 4, 6, 'service', 'Service', 'Hi! Thanks for contacting Rarevo. What can we help you with?', [
    { title: 'Website or app', words: 'website, web site, web, app, software, system' }, { title: 'Marketing', words: 'digital marketing, ads, seo, advertising, promotion' }, { title: 'Both', words: 'both of them, all' }]);
  link('start', 'is_job'); link('is_job', 'job_site', 'yes'); link('job_site', 'is_web', 'yes'); link('job_site', 'job_name', 'no'); link('is_job', 'is_web', 'no');
  link('is_web', 'is_both', 'yes'); link('is_web', 'is_mkt', 'no');
  link('is_both', 'set_both', 'yes'); link('is_both', 'set_web', 'no');
  link('is_mkt', 'set_mkt', 'yes'); link('is_mkt', 'is_crm', 'no');
  link('is_crm', 'crm_first', 'yes'); link('is_crm', 'service', 'no');
  link('crm_first', 'set_crm', 'opt_o1'); link('crm_first', 'service', 'opt_o2'); link('crm_first', 'service', 'other');
  link('service', 'set_web', 'opt_o1'); link('service', 'set_mkt', 'opt_o2'); link('service', 'set_both', 'opt_o3'); link('service', 'help', 'other');
  team('help', 6, 7);

  // ── Website or app ──
  mark('set_web', 0, 7, 'Website or app', ['Website']);
  pick('web_type', 0, 8, 'build_type', 'What to build', 'Great, we can help with that. What would you like us to build?', BUILD_TYPES, { keepTyped: true });
  ask('web_need', 0, 9, 'text', 'requirement', 'Requirement', 'Please tell us about your business and what you need. For example: the pages or features you want, or a website you like.');
  pick('web_budget', 0, 10, 'budget', 'Budget', 'What is your budget for this project?', WEB_BUDGET, { keepTyped: true });
  link('set_web', 'web_type'); all('web_type', 'web_need'); next('web_need', 'web_budget'); all('web_budget', 'said_crm');

  // ── CRM (only when the customer asked for one first) ──
  mark('set_crm', 5, 7, 'CRM', ['CRM']);
  ask('crm_need', 5, 8, 'text', 'requirement', 'Requirement', 'Great. How many people will use the CRM, and what should it do for you?');
  pick('crm_budget', 5, 9, 'budget', 'Budget', 'What is your budget for the CRM?', WEB_BUDGET, { keepTyped: true });
  link('set_crm', 'crm_need'); next('crm_need', 'crm_budget'); all('crm_budget', 'name');

  // ── Marketing ──
  mark('set_mkt', 3, 7, 'Marketing', ['Marketing']);
  ask('mkt_services', 3, 8, 'multi', 'marketing_services', 'Marketing services', 'Great, we can help with that. Which marketing services do you need?', { options: opts(MARKETING_SERVICES) });
  ask('mkt_need', 3, 9, 'text', 'requirement', 'Requirement', 'What is your business, and what result do you want? For example: more leads, more sales or more followers.');
  pick('mkt_budget', 3, 10, 'budget', 'Monthly budget', 'What is your monthly marketing budget?', MONTHLY_BUDGET, { keepTyped: true });
  link('set_mkt', 'mkt_services'); next('mkt_services', 'mkt_need'); next('mkt_need', 'mkt_budget'); all('mkt_budget', 'said_crm');

  // ── Both ──
  mark('set_both', 1.5, 7, 'Website and marketing', ['Website', 'Marketing']);
  pick('both_type', 1.5, 8, 'build_type', 'What to build', 'Great, we can do both for you. First, what would you like us to build?', BUILD_TYPES, { keepTyped: true });
  ask('both_services', 1.5, 9, 'multi', 'marketing_services', 'Marketing services', 'And which marketing services do you need?', { options: opts(MARKETING_SERVICES) });
  ask('both_need', 1.5, 10, 'text', 'requirement', 'Requirement', 'Please tell us about your business, what the website or app should do, and what you want from marketing.');
  pick('both_budget', 1.5, 11, 'budget', 'Budget to build', 'What is your budget to build the website or app?', WEB_BUDGET, { keepTyped: true });
  pick('both_monthly', 1.5, 12, 'monthly_budget', 'Monthly budget', 'And your monthly marketing budget?', MONTHLY_BUDGET, { keepTyped: true });
  link('set_both', 'both_type'); all('both_type', 'both_services'); next('both_services', 'both_need'); next('both_need', 'both_budget'); all('both_budget', 'both_monthly'); all('both_monthly', 'said_crm');

  // ── CRM, only if mentioned and not asked yet ──
  add('said_crm', 2, 13, { type: 'condition', title: 'Mentioned a CRM?', sub: 'Asks only when the customer brought it up', matchMode: 'all',
    rules: [{ source: 'system', field: 'everything_said', op: 'has any word', value: CRM }, { source: 'custom', field: 'crm', op: 'is empty', value: '' }] });
  pick('crm_also', 3, 14, 'crm', 'CRM needed', 'You mentioned a CRM. Do you want a CRM as well, to manage your leads and customers?', [{ title: 'Yes', words: 'yes, yeah, yep, ya, haan, ok' }, { title: 'No', words: 'no, nope' }]);
  link('said_crm', 'crm_also', 'yes'); link('said_crm', 'name', 'no'); all('crm_also', 'name');

  // ── Finish ──
  ask('name', 2, 15, 'name', 'full_name', 'Name', 'Almost done. What is your full name?');
  add('lead', 2, 16, { type: 'action', title: 'Create lead', sub: 'Save as a lead', actions: [{ kind: 'Create Lead', value: 'WhatsApp' }] });
  add('save', 2, 17, { type: 'save', title: 'Save answers', sub: 'Keep in "New customers"', formName: 'New customers' });
  let last = 'save';
  if (sheet) {
    add('sheet', 2, 18, { type: 'sheet', title: 'Save to Google Sheet', sub: 'Add the answers as a new row', googleAccountId: Number(sheet.googleAccountId), spreadsheetId: String(sheet.spreadsheetId),
      spreadsheetName: String(sheet.spreadsheetName || ''), sheetName: String(sheet.sheetName), columns: ['{{date}}', '{{name}}', '{{phone}}', ...COLUMNS.map(c => `{{${c[1]}}}`)] });
    link('save', 'sheet'); last = 'sheet';
  }
  add('thanks', 2, 19, { type: 'message', title: 'Message', sub: 'Thank the customer', messageMode: 'direct', directType: 'text', templateId: '', bindings: {},
    directData: { body: 'Thank you {{first_name}}! We have your details. Our team will reply here soon with the next steps.' } });
  team('to_team', 2, 20);
  next('name', 'lead'); link('lead', 'save'); link(last, 'thanks'); link('thanks', 'to_team');

  // ── Job seekers: a short, separate path, so they are not asked about websites ──
  ask('job_name', -1, 2, 'name', 'full_name', 'Name', 'Thanks for your interest in working with Rarevo! What is your full name?');
  ask('job_role', -1, 3, 'text', 'position', 'Position', 'Which position are you interested in, and how many years of experience do you have?');
  ask('job_cv', -1, 4, 'file', 'resume', 'Resume', 'Please send your resume here as a PDF, document or photo.', { optional: true });
  add('job_save', -1, 5, { type: 'save', title: 'Save answers', sub: 'Keep in "Job applications"', formName: 'Job applications' });
  add('job_thanks', -1, 6, { type: 'message', title: 'Message', sub: 'Thank the applicant', messageMode: 'direct', directType: 'text', templateId: '', bindings: {},
    directData: { body: 'Thank you {{first_name}}! We have your application. Our team will contact you if you are shortlisted.' } });
  next('job_name', 'job_role'); next('job_role', 'job_cv'); next('job_cv', 'job_save'); link('job_save', 'job_thanks');

  const left = Math.min(...nodes.map(n => n.x));
  nodes.forEach(n => { n.x += 80 - left; });
  return { nodes, edges };
}
const COLUMNS = [['Service', 'service'], ['What to build', 'build_type'], ['Marketing services', 'marketing_services'], ['Requirement', 'requirement'], ['Budget', 'budget'], ['Monthly budget', 'monthly_budget'], ['CRM needed', 'crm']];

module.exports = { buildNewCustomer, COLUMNS, JOBS };
