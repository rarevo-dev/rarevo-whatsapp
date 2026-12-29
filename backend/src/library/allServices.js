// "New customer: all services". The customer taps every answer and types only their name.
// service -> type -> what they need most -> budget -> when to start -> name -> lead, answers, team.
// To change a question or an option, edit the table below (or the flow in the Automations page).
// WhatsApp shows at most 24 letters per list option and 20 per button (3 options or fewer).
const { JOBS } = require('./newCustomer');

const NOT_SURE = { title: 'Not sure yet', words: 'not sure, no idea, don t know, dont know, not decided' };
const OTHER = 'Something else';
const PEOPLE = ['1 to 5 people', '6 to 25 people', 'More than 25'];

const WEB_TYPES = [{ title: 'Business website', words: 'company website, business site' }, { title: 'Online store', words: 'store, shop, shopping, ecommerce, e commerce' }, { title: 'Landing page', words: 'one page, single page' },
  { title: 'Portfolio website', words: 'portfolio' }, { title: 'Web application', words: 'web app, portal' }, { title: 'Redesign my website', words: 'redesign, update, old website' }, NOT_SURE];
const MARKETING_TYPES = [{ title: 'Instagram/Facebook ads', words: 'instagram ads, facebook ads, meta ads' }, { title: 'Google ads', words: 'google ad, adwords' }, { title: 'SEO (Google ranking)', words: 'seo, ranking' },
  { title: 'Content creation', words: 'content', then: 'content' }, { title: 'Reels and videos', words: 'reels, reel, video, videos', then: 'videos' }, { title: 'Lead generation', words: 'leads' },
  { title: 'Brand promotion', words: 'branding, promotion' }, { title: 'Full marketing', words: 'everything, all, complete' }, NOT_SURE];

const BUDGETS = {
  project: { question: 'What is your budget?', options: ['Below ₹10,000', '₹10,000 to ₹25,000', '₹25,000 to ₹50,000', '₹50,000 to ₹1 lakh', 'Above ₹1 lakh', NOT_SURE] },
  large: { question: 'What is your budget?', options: ['Below ₹25,000', '₹25,000 to ₹50,000', '₹50,000 to ₹1 lakh', '₹1 lakh to ₹3 lakh', 'Above ₹3 lakh', NOT_SURE] },
  monthly: { question: 'What is your budget for each month?', options: ['Below ₹10,000', '₹10,000 to ₹25,000', '₹25,000 to ₹50,000', '₹50,000 to ₹1 lakh', 'Above ₹1 lakh', NOT_SURE] },
};

// found: words in the first message that already say which service it is, so the menu is not needed.
const SERVICES = [
  { key: 'web', title: 'Website', words: 'website, web site, web, site', tags: ['Website'], budget: 'project',
    found: 'website, websites, web site, webpage, web page, web development, web design, web developer, landing page, online store, online shop, ecommerce, e commerce, shopify, wordpress, web app, portal',
    type: ['What kind of website do you need?', WEB_TYPES],
    need: ['What should the website do for you?', ['Show my business', 'Sell products online', 'Take bookings', 'Get more enquiries', 'Customer login', OTHER]] },
  { key: 'app', title: 'Mobile app', words: 'app, apps, application, android, ios', tags: ['App', 'Website'], budget: 'large',
    found: 'app, apps, mobile app, mobile application, application development, app development, android, ios, iphone',
    type: ['Which app do you need?', [{ title: 'Android app', words: 'android' }, { title: 'iPhone app', words: 'ios, iphone, apple' }, { title: 'Android and iPhone', words: 'both, all' }, { title: 'Update my app', words: 'update, existing app' }, NOT_SURE]],
    need: ['What should the app do?', ['Sell products online', 'Take bookings', 'Manage my business', 'Delivery or location', OTHER]] },
  { key: 'mkt', title: 'Digital marketing', words: 'marketing, ads, seo, advertising, promotion, content, reels', tags: ['Marketing'], budget: 'monthly',
    found: 'marketing, digital marketing, seo, ads, ad campaign, advertising, advertisement, advertise, google ads, facebook ads, instagram ads, meta ads, lead generation, promotion, promote, content creation, content creator, reels, video editing',
    type: ['Which marketing service do you need?', MARKETING_TYPES],
    need: ['What result do you want most?', ['More leads', 'More sales', 'More website visits', 'Make my brand known', OTHER]],
    also: { content: ['What content do you need?', ['Posts and designs', 'Reels and videos', 'Product photos', 'Captions and writing', 'Full monthly content']],
      videos: ['How many videos do you need each month?', ['1 to 5 videos', '6 to 15 videos', 'More than 15']] } },
  { key: 'both', title: 'Website + marketing', words: 'website and marketing, marketing and website, both', tags: ['Website', 'Marketing'], budget: 'project',
    type: ['We can do both for you. What kind of website do you need?', WEB_TYPES],
    need: ['And which marketing service do you need?', MARKETING_TYPES] },
  { key: 'social', title: 'Social media', words: 'instagram, facebook, page management', tags: ['Marketing'], budget: 'monthly',
    found: 'social media, instagram page, facebook page, page management, instagram handling, youtube channel, followers',
    type: ['Which page should we manage?', [{ title: 'Instagram', words: 'insta' }, { title: 'Facebook', words: 'fb' }, { title: 'YouTube', words: 'you tube' }, 'LinkedIn', { title: 'All of them', words: 'all, everything' }]],
    need: ['What do you need most?', ['Posts and designs', 'Reels and videos', 'Content creation', 'Full page management', OTHER]] },
  { key: 'crm', title: 'CRM and automation', words: 'crm, automation, chatbot', tags: ['CRM'], budget: 'large',
    found: 'crm, crms, lead management, customer management, lead tracking, manage leads, automation, whatsapp automation, chatbot, chat bot',
    type: ['What do you want to automate?', [{ title: 'CRM for leads', words: 'crm, leads' }, { title: 'WhatsApp automation', words: 'whatsapp' }, { title: 'Sales follow-ups', words: 'follow up, sales' }, { title: 'Staff management', words: 'staff, employee, employees' }, { title: 'Reports dashboard', words: 'reports, dashboard' }, NOT_SURE]],
    need: ['How many people will use it?', PEOPLE, 'Users'] },
  { key: 'soft', title: 'Software', words: 'software, erp, system', tags: ['Software'], budget: 'large',
    found: 'software, erp, billing system, management system, booking system, inventory, stock management',
    type: ['Which software do you need?', [{ title: 'Billing software', words: 'billing, invoice' }, { title: 'Stock management', words: 'stock, inventory' }, { title: 'School or college', words: 'school, college' }, { title: 'Staff management', words: 'staff, employee' }, { title: 'Custom software', words: 'custom' }, NOT_SURE]],
    need: ['How many people will use it?', PEOPLE, 'Users'] },
  { key: 'design', title: 'Design and branding', words: 'design, logo, branding, poster', tags: ['Design'], budget: 'project',
    found: 'logo, branding, brochure, visiting card, visiting cards, business card, business cards, poster, posters, banner, graphic design, packaging',
    type: ['What do you want us to design?', [{ title: 'Logo', words: 'logo' }, { title: 'Full branding', words: 'branding, brand' }, { title: 'Social media designs', words: 'posts, poster, posters' }, { title: 'Brochure or cards', words: 'brochure, card, cards' }, { title: 'App or web design', words: 'ui, ux' }, OTHER]],
    need: ['Do you already have a logo or brand?', [{ title: 'Yes', words: 'yes, yeah, yep, ya, haan' }, { title: 'No', words: 'no, nope' }], 'Has a brand'] },
  { key: 'team', title: 'Talk to our team', words: 'talk, call, person, human, team', tags: [] },
];

const COLUMNS = [['Service', 'service'], ['Type', 'type'], ['Need', 'need'], ['Budget', 'budget'], ['Start', 'start']];

/** tags = names of tags that exist in this business (only those are used). */
function buildAllServices({ tags = [], sheet } = {}) {
  const nodes = []; const edges = [];
  const tag = (name) => tags.find(t => t.toLowerCase() === name.toLowerCase());
  const opts = (list) => list.map((o, i) => (typeof o === 'string' ? { id: `o${i + 1}`, title: o } : { id: `o${i + 1}`, title: o.title, ...(o.words ? { words: o.words } : {}) }));
  const add = (id, x, y, n) => { nodes.push({ id, x: 80 + x * 290, y: 60 + y * 190, ...n }); return id; };
  const link = (from, to, fromHandle = 'default') => edges.push({ from, to, fromHandle });
  const pick = (id, x, y, saveAs, label, question, options, extra = {}) => add(id, x, y, { type: 'choice', title: `Ask: ${label}`, sub: 'Customer taps one', question, options: opts(options), showAs: 'auto', menuLabel: 'Choose', saveAs, label, keepTyped: true, ...extra });
  const ask = (id, x, y, answerType, saveAs, label, question, extra = {}) => add(id, x, y, { type: 'ask', title: `Ask: ${label}`, sub: 'Checks the answer', answerType, saveAs, label, question, ...extra });
  const words = (id, x, y, title, list, tagName) => add(id, x, y, { type: 'condition', title, sub: 'Looks at the ad and the words used', matchMode: 'any',
    rules: [{ source: 'system', field: 'everything_said', op: 'has any word', value: list }, ...(tagName && tag(tagName) ? [{ source: 'tags', field: tag(tagName), op: 'has tag', value: '' }] : [])] });
  const team = (id, x, y) => add(id, x, y, { type: 'handoff', title: 'Talk to Support', sub: 'First team member to accept gets the chat', assignMode: 'first_accept', assigned: [], priority: 'high' });
  const say = (id, x, y, body) => add(id, x, y, { type: 'message', title: 'Message', sub: 'Thank the customer', messageMode: 'direct', directType: 'text', templateId: '', bindings: {}, directData: { body } });
  /** Every option leads to `to`, and so does an answer they typed themselves. `except` = { optionNumber: otherNode } */
  const all = (id, to, except = {}) => { nodes.find(n => n.id === id).options.forEach((o, i) => link(id, except[i + 1] || to, `opt_${o.id}`)); link(id, to, 'other'); };
  const next = (id, to) => { link(id, to); link(id, to, 'other'); };
  const by = Object.fromEntries(SERVICES.map(s => [s.key, s]));

  add('start', 4, 0, { type: 'trigger', triggerKind: 'newContact', title: 'Trigger: New Contact', sub: 'First message from a new customer', onlyFirstEver: true, skipIfInFlow: true, runLimit: 'once', keyword: '', matchType: 'exact' });

  // ── Job seekers and freelancers go their own way; someone who wants a job website is a customer ──
  words('is_job', 4, 1, 'Asking about a job?', `${JOBS}, freelancer, freelance, any opportunities, opportunities for me`, 'Hiring');
  words('job_site', 2.5, 1.5, 'Wants a job website?', 'website, web site, portal, app, software, web development');
  link('start', 'is_job'); link('is_job', 'job_site', 'yes'); link('job_site', 'is_web', 'yes'); link('job_site', 'job_name', 'no'); link('is_job', 'is_web', 'no');

  // ── The ad or their first message may already say the service: then the menu is skipped ──
  words('is_web', 4, 2, 'Website?', by.web.found, 'Website');
  words('is_both', 2.5, 2.7, 'Marketing too?', `${by.mkt.found}, ${by.social.found}`, 'Marketing');
  link('is_web', 'is_both', 'yes'); link('is_both', 'set_both', 'yes'); link('is_both', 'set_web', 'no');
  let from = 'is_web'; let y = 3;
  for (const key of ['app', 'social', 'crm', 'soft', 'design', 'mkt']) { // marketing last: its tag also comes from the ad
    const id = `is_${key}`;
    words(id, 4, y, `${by[key].title}?`, by[key].found, key === 'mkt' ? 'Marketing' : null);
    link(from, id, 'no'); link(id, `set_${key}`, 'yes'); from = id; y += 0.8;
  }
  pick('service', 4, y, 'service', 'Service', 'Hi! Welcome to Rarevo 👋 What are you looking for?', SERVICES, { keepTyped: false });
  link(from, 'service', 'no'); link('service', 'help', 'other'); team('help', 9, y);
  const T = y + 1.2;

  // ── One column for each service ──
  SERVICES.forEach((s, x) => {
    link('service', `set_${s.key}`, `opt_o${x + 1}`);
    add(`set_${s.key}`, x, T, { type: 'action', title: `Service: ${s.title}`, sub: 'Remember the service and tag the customer',
      actions: [{ kind: 'Save Answer', value: `Service = ${s.title}` }, ...[s.tags.map(tag).filter(Boolean)].flatMap(l => (s.key === 'both' ? l : l.slice(0, 1))).map(t => ({ kind: 'Add Tag', value: t }))] });
    if (!s.type) { link(`set_${s.key}`, 'name'); return; }
    const budget = `budget_${s.budget}`;
    pick(`${s.key}_type`, x, T + 1, 'type', 'Type', s.type[0], s.type[1]);
    pick(`${s.key}_need`, x, T + 2, 'need', s.need[2] || (s.key === 'both' ? 'Marketing service' : 'Need'), s.need[0], s.need[1]);
    link(`set_${s.key}`, `${s.key}_type`); all(`${s.key}_need`, budget);
    const except = {};
    Object.entries(s.also || {}).forEach(([k, q], i) => {
      pick(`${s.key}_${k}`, x, T + 2.8 + i * 0.8, 'need', k === 'videos' ? 'Videos a month' : 'Content needed', q[0], q[1]); all(`${s.key}_${k}`, budget);
      s.type[1].forEach((o, n) => { if (o.then === k) except[n + 1] = `${s.key}_${k}`; });
    });
    all(`${s.key}_type`, `${s.key}_need`, except);
  });

  // ── Budget, start and name are shared by all services ──
  const E = T + 5;
  Object.entries(BUDGETS).forEach(([k, b], i) => { pick(`budget_${k}`, 1 + i * 3, E, 'budget', k === 'monthly' ? 'Monthly budget' : 'Budget', b.question, b.options); all(`budget_${k}`, 'begin'); });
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

  // ── Job path ──
  ask('job_name', 0, 2, 'name', 'full_name', 'Name', 'Thanks for your interest in working with Rarevo! What is your full name?');
  ask('job_role', 0, 3, 'text', 'position', 'Position', 'Which position are you interested in, and how many years of experience do you have?');
  ask('job_cv', 0, 4, 'file', 'resume', 'Resume', 'Please send your resume here as a PDF, document or photo.', { optional: true });
  add('job_save', 0, 5, { type: 'save', title: 'Save answers', sub: 'Keep in "Job applications"', formName: 'Job applications' });
  say('job_thanks', 0, 6, 'Thank you {{first_name}}! We have your application. Our team will contact you if you are shortlisted.');
  next('job_name', 'job_role'); next('job_role', 'job_cv'); next('job_cv', 'job_save'); link('job_save', 'job_thanks');
  return { nodes, edges };
}

module.exports = { buildAllServices, SERVICES, BUDGETS, COLUMNS };
