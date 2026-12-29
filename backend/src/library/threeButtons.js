// "New customer: 3 buttons". Every question shows at most three buttons in the chat, no list to open.
// category -> service -> need -> budget -> when to start -> name -> lead, answers, team.
// To change a question or a button, edit the table below (or the flow in the Automations page).
// WhatsApp shows at most 3 buttons in a message and 20 letters on a button.
const { JOBS } = require('./newCustomer');

const PEOPLE = ['How many people will use it?', ['1 to 5 people', '6 to 25 people', 'More than 25'], 'Users'];
const BUDGETS = {
  project: ['What is your budget?', ['Below ₹25,000', '₹25,000 to ₹1 lakh', 'Above ₹1 lakh'], 'Budget'],
  large: ['What is your budget?', ['Below ₹50,000', '₹50,000 to ₹3 lakh', 'Above ₹3 lakh'], 'Budget'],
  monthly: ['What is your budget for each month?', ['Below ₹10,000', '₹10,000 to ₹50,000', 'Above ₹50,000'], 'Monthly budget'],
};
const PURPOSE = ['What should it do for you?', [{ title: 'Show my business', words: 'show, information' }, { title: 'Sell products online', words: 'sell, store, shop, ecommerce' }, { title: 'Take bookings', words: 'booking, bookings, appointment, appointments' }]];

// found: words in the first message that already say the category, so the first question is not needed.
const CATEGORIES = [
  { key: 'web', title: 'Website and app', words: 'website, web site, web, app, apps, application, ecommerce', tag: 'Website',
    found: 'website, websites, web site, webpage, web page, web development, web design, web developer, landing page, online store, online shop, ecommerce, e commerce, shopify, wordpress, app, apps, web app, mobile app, application development, android, ios, iphone',
    ask: 'What do you want us to build?',
    services: [
      { title: 'Website', words: 'web site, web, online store, landing page', need: PURPOSE, budget: 'project' },
      { title: 'Mobile app', words: 'app, android, ios, iphone', need: PURPOSE, budget: 'large' },
      { title: 'Website and app', words: 'both', need: PURPOSE, budget: 'large' }] },
  { key: 'mkt', title: 'Marketing', words: 'digital marketing, ads, seo, social media, content, reels, branding, design, logo, promotion', tag: 'Marketing',
    found: 'marketing, digital marketing, seo, ads, ad campaign, advertising, advertisement, advertise, google ads, facebook ads, instagram ads, meta ads, social media, instagram page, facebook page, page management, followers, lead generation, promotion, promote, content creation, content creator, reels, video editing, logo, branding, brochure, poster, posters, banner, graphic design',
    ask: 'Which marketing service do you need?',
    services: [
      { title: 'Ads and SEO', words: 'ads, seo, leads', need: ['Which one do you need most?', [{ title: 'Google ads', words: 'google' }, { title: 'Facebook/Insta ads', words: 'facebook, instagram, insta, meta' }, { title: 'SEO ranking', words: 'seo' }]], budget: 'monthly' },
      { title: 'Social media', words: 'instagram, facebook, page', need: ['What do you need most?', [{ title: 'Posts and designs', words: 'posts, post' }, { title: 'Reels and videos', words: 'reels, videos, video' }, { title: 'Full management', words: 'all, everything, management' }]], budget: 'monthly' },
      { title: 'Content and design', words: 'content, design, logo, branding', need: ['What do you need most?', [{ title: 'Content creation', words: 'content' }, { title: 'Reels and videos', words: 'reels, videos, video' }, { title: 'Logo and branding', words: 'logo, branding' }]], budget: 'project' }] },
  { key: 'crm', title: 'CRM and software', words: 'crm, software, automation, chatbot, erp, system', tag: 'CRM',
    found: 'crm, crms, lead management, customer management, lead tracking, manage leads, automation, whatsapp automation, chatbot, chat bot, software, erp, billing system, management system, booking system, inventory, stock management',
    ask: 'What do you need?',
    services: [
      { title: 'CRM for leads', words: 'crm, leads', need: PEOPLE, budget: 'large' },
      { title: 'WhatsApp automation', words: 'whatsapp, automation, chatbot', need: PEOPLE, budget: 'large' },
      { title: 'Custom software', words: 'software, erp, billing, system', need: PEOPLE, budget: 'large' }] },
];
const COLUMNS = [['Category', 'category'], ['Service', 'service'], ['Need', 'need'], ['Budget', 'budget'], ['Start', 'start'], ['Also needs', 'also_needs']];

/** start: 'new' = first message of a new customer; 'hi' = anyone who sends hi. tags = tag names that exist in this business. */
function buildThreeButtons({ tags = [], sheet, start = 'new' } = {}) {
  const nodes = []; const edges = [];
  const tag = (name) => tags.find(t => t.toLowerCase() === name.toLowerCase());
  const opts = (list) => list.map((o, i) => (typeof o === 'string' ? { id: `o${i + 1}`, title: o } : { id: `o${i + 1}`, title: o.title, ...(o.words ? { words: o.words } : {}) }));
  const add = (id, x, y, n) => { nodes.push({ id, x: 80 + x * 290, y: 60 + y * 190, ...n }); return id; };
  const link = (from, to, fromHandle = 'default') => edges.push({ from, to, fromHandle });
  const pick = (id, x, y, saveAs, label, question, options, extra = {}) => add(id, x, y, { type: 'choice', title: `Ask: ${label}`, sub: 'Customer taps a button', question, options: opts(options), showAs: 'buttons', saveAs, label, keepTyped: true, ...extra });
  const ask = (id, x, y, answerType, saveAs, label, question, extra = {}) => add(id, x, y, { type: 'ask', title: `Ask: ${label}`, sub: 'Checks the answer', answerType, saveAs, label, question, ...extra });
  const words = (id, x, y, title, list, tagName) => add(id, x, y, { type: 'condition', title, sub: 'Looks at the ad and the words used', matchMode: 'any',
    rules: [{ source: 'system', field: 'everything_said', op: 'has any word', value: list }, ...(tagName && tag(tagName) ? [{ source: 'tags', field: tag(tagName), op: 'has tag', value: '' }] : [])] });
  const team = (id, x, y) => add(id, x, y, { type: 'handoff', title: 'Talk to Support', sub: 'First team member to accept gets the chat', assignMode: 'first_accept', assigned: [], priority: 'high' });
  const say = (id, x, y, body) => add(id, x, y, { type: 'message', title: 'Message', sub: 'Thank the customer', messageMode: 'direct', directType: 'text', templateId: '', bindings: {}, directData: { body } });
  const all = (id, to) => { nodes.find(n => n.id === id).options.forEach(o => link(id, to, `opt_${o.id}`)); link(id, to, 'other'); };
  const next = (id, to) => { link(id, to); link(id, to, 'other'); };
  const [web, mkt, crm] = CATEGORIES;

  const isNew = start !== 'hi'; const T = isNew ? 6 : 1; // the row of the first question
  if (isNew) {
    add('start', 4, 0, { type: 'trigger', triggerKind: 'newContact', title: 'Trigger: New Contact', sub: 'First message from a new customer', onlyFirstEver: true, skipIfInFlow: true, runLimit: 'once', keyword: '', matchType: 'exact' });
    words('is_job', 4, 1, 'Asking about a job?', `${JOBS}, freelancer, freelance, any opportunities, opportunities for me`, 'Hiring');
    words('job_site', 2.5, 1.5, 'Wants a job website?', 'website, web site, portal, app, software, web development'); // a customer, not a job seeker
    words('is_web', 4, 2, 'Website or app?', web.found, 'Website'); words('also_mkt', 2.5, 2.6, 'Marketing too?', mkt.found, 'Marketing');
    add('both', 1.2, 3.4, { type: 'action', title: 'Also needs marketing', sub: 'Remember it for the team', actions: [{ kind: 'Save Answer', value: 'Also needs = Marketing' }, ...(tag('Marketing') ? [{ kind: 'Add Tag', value: tag('Marketing') }] : [])] });
    words('is_crm', 4, 3, 'CRM or software?', crm.found); words('is_mkt', 4, 4, 'Marketing?', mkt.found, 'Marketing');
    link('start', 'is_job'); link('is_job', 'job_site', 'yes'); link('job_site', 'is_web', 'yes'); link('job_site', 'job_name', 'no'); link('is_job', 'is_web', 'no');
    link('is_web', 'also_mkt', 'yes'); link('also_mkt', 'both', 'yes'); link('both', 'set_web'); link('also_mkt', 'set_web', 'no');
    link('is_web', 'is_crm', 'no'); link('is_crm', 'set_crm', 'yes'); link('is_crm', 'is_mkt', 'no'); link('is_mkt', 'set_mkt', 'yes'); link('is_mkt', 'category', 'no');
    ask('job_name', -1, 2, 'name', 'full_name', 'Name', 'Thanks for your interest in working with Rarevo! What is your full name?');
    ask('job_role', -1, 3, 'text', 'position', 'Position', 'Which position are you interested in, and how many years of experience do you have?');
    ask('job_cv', -1, 4, 'file', 'resume', 'Resume', 'Please send your resume here as a PDF, document or photo.', { optional: true });
    add('job_save', -1, 5, { type: 'save', title: 'Save answers', sub: 'Keep in "Job applications"', formName: 'Job applications' });
    say('job_thanks', -1, 6, 'Thank you {{first_name}}! We have your application. Our team will contact you if you are shortlisted.');
    next('job_name', 'job_role'); next('job_role', 'job_cv'); next('job_cv', 'job_save'); link('job_save', 'job_thanks');
  } else {
    add('start', 4, 0, { type: 'trigger', triggerKind: 'keyword', title: 'Trigger: "hi"', sub: 'Anyone who sends hi', keyword: 'hi, hii, hiii, hi test', matchType: 'exact', runLimit: 'always' });
    link('start', 'category');
  }

  pick('category', 4, T, 'category', 'Category', 'Hi! Welcome to Rarevo 👋 What do you need?', CATEGORIES, { keepTyped: false });
  link('category', 'help', 'other'); team('help', 9, T);
  CATEGORIES.forEach((c, i) => {
    const x = 1 + i * 3; link('category', `set_${c.key}`, `opt_o${i + 1}`);
    add(`set_${c.key}`, x, T + 1, { type: 'action', title: `Category: ${c.title}`, sub: 'Remember it and tag the customer', actions: [{ kind: 'Save Answer', value: `Category = ${c.title}` }, ...(tag(c.tag) ? [{ kind: 'Add Tag', value: tag(c.tag) }] : [])] });
    pick(`${c.key}_service`, x, T + 2, 'service', 'Service', c.ask, c.services); link(`set_${c.key}`, `${c.key}_service`);
    c.services.forEach((s, n) => {
      const id = `${c.key}_need${n + 1}`;
      pick(id, x - 1 + n, T + 3, 'need', s.need[2] || 'Need', s.need[0], s.need[1]); link(`${c.key}_service`, id, `opt_o${n + 1}`); all(id, `budget_${s.budget}`);
    });
    link(`${c.key}_service`, `${c.key}_need1`, 'other'); // typed their own words: kept, and the flow goes on
  });
  const E = T + 4.3;
  Object.entries(BUDGETS).forEach(([k, b], i) => { pick(`budget_${k}`, 1 + i * 3, E, 'budget', b[2], b[0], b[1]); all(`budget_${k}`, 'begin'); });
  pick('begin', 4, E + 1, 'start', 'Start', 'When do you want to start?', [{ title: 'Right away', words: 'now, today, immediately, asap, urgent' }, { title: 'Within a month', words: 'this month, next month, few weeks, next week' }, { title: 'Just looking', words: 'later, exploring, just checking' }]);
  ask('name', 4, E + 2, 'name', 'full_name', 'Name', 'Last one! What is your name?');
  add('lead', 4, E + 3, { type: 'action', title: 'Create lead', sub: 'Save as a lead', actions: [{ kind: 'Create Lead', value: 'WhatsApp' }] });
  add('save', 4, E + 4, { type: 'save', title: 'Save answers', sub: 'Keep in "New customers"', formName: 'New customers' });
  all('begin', 'name'); next('name', 'lead'); link('lead', 'save');
  let last = 'save';
  if (sheet) {
    add('sheet', 4, E + 5, { type: 'sheet', title: 'Save to Google Sheet', sub: 'Add the answers as a new row', googleAccountId: Number(sheet.googleAccountId), spreadsheetId: String(sheet.spreadsheetId),
      spreadsheetName: String(sheet.spreadsheetName || ''), sheetName: String(sheet.sheetName), columns: ['{{date}}', '{{name}}', '{{phone}}', ...COLUMNS.map(c => `{{${c[1]}}}`)] });
    link('save', 'sheet'); last = 'sheet';
  }
  say('thanks', 4, E + 6, 'Thank you {{first_name}}! We have your details. Our team will message you here soon.');
  team('to_team', 4, E + 7); link(last, 'thanks'); link('thanks', 'to_team');
  const left = Math.min(...nodes.map(n => n.x)); nodes.forEach(n => { n.x += 80 - left; });
  return { nodes, edges };
}

module.exports = { buildThreeButtons, CATEGORIES, COLUMNS };
