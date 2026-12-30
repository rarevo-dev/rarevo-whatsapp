// "New customer: 3 buttons". Every question shows at most three buttons in the chat, no list to open.
// category -> service -> need (or another service) -> budget -> when to start -> anything else? (again with what is left) -> lead, answers, team -> name.
// A button allows one tap, so "both" is picked by asking "anything else?" with the other options.
// To change a question or a button, edit the table below (or the flow in the Automations page).
// WhatsApp shows at most 3 buttons in a message and 20 letters on a button.
const { JOBS } = require('./newCustomer');

const NO_MORE = { title: 'No, that\'s all', words: 'no, nope, nothing, only this, that s all, thats all' };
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
    services: [{ title: 'Website', words: 'web site, web, online store, landing page' }, { title: 'Mobile app', words: 'app, android, ios, iphone' }, { title: 'Website and app', words: 'both' }],
    need: PURPOSE },
  { key: 'mkt', title: 'Marketing', words: 'digital marketing, ads, seo, social media, content, reels, branding, design, logo, promotion', tag: 'Marketing',
    found: 'marketing, digital marketing, seo, ads, ad campaign, advertising, advertisement, advertise, google ads, facebook ads, instagram ads, meta ads, social media, instagram page, facebook page, page management, followers, lead generation, promotion, promote, content creation, content creator, reels, video editing, logo, branding, brochure, poster, posters, banner, graphic design',
    ask: 'Which marketing service do you need?',
    services: [{ title: 'Ads and SEO', words: 'ads, seo, leads, google' }, { title: 'Social media', words: 'instagram, facebook, page, posts' }, { title: 'Content and design', words: 'content, design, logo, branding, reels, videos' }],
    more: 'Do you also need another marketing service?' },
  { key: 'crm', title: 'CRM and software', words: 'crm, software, automation, chatbot, erp, system', tag: 'CRM',
    found: 'crm, crms, lead management, customer management, lead tracking, manage leads, automation, whatsapp automation, chatbot, chat bot, software, erp, billing system, management system, booking system, inventory, stock management',
    ask: 'What do you need?',
    services: [{ title: 'CRM for leads', words: 'crm, leads' }, { title: 'WhatsApp automation', words: 'whatsapp, automation, chatbot' }, { title: 'Custom software', words: 'software, erp, billing, system' }],
    more: 'Do you also need one of these?' },
];
const COLUMNS = [['Category', 'category'], ['Also needs', 'also_needs'], ['Also needs 2', 'also_needs_2'], ['Website and app', 'web_service'], ['Purpose', 'web_need'], ['Marketing', 'mkt_service'], ['More marketing', 'mkt_more'], ['CRM and software', 'crm_service'], ['More software', 'crm_more'], ['Budget', 'budget'], ['Start', 'start']];

/** Starts for every new customer, and for anyone who sends hi. tags = tag names that exist in this business. */
function buildThreeButtons({ tags = [], sheet } = {}) {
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
  /** Checks an earlier answer. rules: [answer, operator, value] */
  const check = (id, x, y, title, rules, matchMode = 'any') => add(id, x, y, { type: 'condition', title, sub: 'Looks at the earlier answers', matchMode, rules: rules.map(([field, op, value = '']) => ({ source: 'custom', field, op, value })) });

  const T = 7; // the row of the first question
  add('start', 4, 0, { type: 'trigger', triggerKind: 'newContact', title: 'Trigger: New Contact', sub: 'New customers, and anyone who sends hi', alsoWords: 'hi, hii, hiii, hi test', onlyFirstEver: true, skipIfInFlow: true, runLimit: 'once', keyword: '', matchType: 'exact' });
  check('by_word', 5.2, 0.6, 'Old customer who sent hi?', [['started_by_word', 'equals', 'yes']]); // always starts at the first question
  words('is_job', 4, 1, 'Asking about a job?', `${JOBS}, freelancer, freelance, any opportunities, opportunities for me`, 'Hiring');
  words('job_site', 2.5, 1.5, 'Wants a job website?', 'website, web site, portal, app, software, web development'); // a customer, not a job seeker
  words('is_web', 4, 2, 'Website or app?', web.found, 'Website'); words('also_mkt', 2.5, 2.6, 'Marketing too?', mkt.found, 'Marketing');
  add('both', 1.2, 3.4, { type: 'action', title: 'Category: both', sub: 'Remember both and tag the customer', actions: [{ kind: 'Save Answer', value: `Category = ${web.title}` }, { kind: 'Save Answer', value: `Also needs = ${mkt.title}` }, ...(tag('Website') ? [{ kind: 'Add Tag', value: tag('Website') }] : []), ...(tag('Marketing') ? [{ kind: 'Add Tag', value: tag('Marketing') }] : [])] });
  words('is_crm', 4, 3, 'CRM or software?', crm.found); words('is_mkt', 4, 4, 'Marketing?', mkt.found, 'Marketing');
  link('start', 'by_word'); link('by_word', 'category', 'yes'); link('by_word', 'is_job', 'no'); link('is_job', 'job_site', 'yes'); link('job_site', 'is_web', 'yes'); link('job_site', 'job_name', 'no'); link('is_job', 'is_web', 'no');
  link('is_web', 'also_mkt', 'yes'); link('also_mkt', 'both', 'yes'); link('also_mkt', 'set_web', 'no');
  link('is_web', 'is_crm', 'no'); link('is_crm', 'set_crm', 'yes'); link('is_crm', 'is_mkt', 'no'); link('is_mkt', 'set_mkt', 'yes'); link('is_mkt', 'category', 'no');
  ask('job_name', -1, 2, 'name', 'full_name', 'Name', 'Thanks for your interest in working with Rarevo! What is your full name?');
  ask('job_role', -1, 3, 'text', 'position', 'Position', 'Which position are you interested in, and how many years of experience do you have?');
  ask('job_cv', -1, 4, 'file', 'resume', 'Resume', 'Please send your resume here as a PDF, document or photo.', { optional: true });
  add('job_save', -1, 5, { type: 'save', title: 'Save answers', sub: 'Keep in "Job applications"', formName: 'Job applications' });
  say('job_thanks', -1, 6, 'Thank you {{first_name}}! We have your application. Our team will contact you if you are shortlisted.');
  next('job_name', 'job_role'); next('job_role', 'job_cv'); next('job_cv', 'job_save'); link('job_save', 'job_thanks');

  pick('category', 4, T, 'category', 'Category', 'Hi! Welcome to Rarevo 👋 What do you need?', CATEGORIES, { keepTyped: false });
  link('category', 'help', 'other'); team('help', 9, T);
  CATEGORIES.forEach((c, i) => {
    const x = 1 + i * 3;
    link('category', `set_${c.key}`, `opt_o${i + 1}`);
    add(`set_${c.key}`, x, T + 1, { type: 'action', title: `Category: ${c.title}`, sub: 'Remember it and tag the customer', actions: [{ kind: 'Save Answer', value: `Category = ${c.title}` }, ...(tag(c.tag) ? [{ kind: 'Add Tag', value: tag(c.tag) }] : [])] });
    link(`set_${c.key}`, 'needs_web');
  });
  link('both', 'needs_web');

  // ── One block for each category they picked. With two categories the second question of a block is left out. ──
  const B = T + 4;
  CATEGORIES.forEach((c, i) => {
    const y = B + i * 2.6; const after = CATEGORIES[i + 1] ? `needs_${CATEGORIES[i + 1].key}` : 'budget_web';
    check(`needs_${c.key}`, 4, y, `Needs ${c.title.toLowerCase()}?`, [['category', 'equals', c.title], ['also_needs', 'equals', c.title]]);
    pick(`${c.key}_service`, 5.2, y + 0.2, `${c.key}_service`, c.title, c.ask, c.services);
    check(`${c.key}_only`, 6.4, y + 0.4, 'Only this one?', CATEGORIES.filter(o => o !== c).flatMap(o => [['category', 'not equals', o.title], ['also_needs', 'not equals', o.title]]), 'all');
    link(`needs_${c.key}`, `${c.key}_service`, 'yes'); link(`needs_${c.key}`, after, 'no'); all(`${c.key}_service`, `${c.key}_only`); link(`${c.key}_only`, after, 'no');
    if (c.need) { pick(`${c.key}_need`, 7.6, y + 0.6, `${c.key}_need`, 'Purpose', c.need[0], c.need[1]); link(`${c.key}_only`, `${c.key}_need`, 'yes'); all(`${c.key}_need`, after); return; }
    // Another service of the same category: offer only the two they did not pick.
    c.services.forEach((sv, n) => {
      const id = `${c.key}_more${n + 1}`; const rest = c.services.filter(o => o !== sv);
      pick(id, 8.8 + n, y + 1, `${c.key}_more`, `More ${c.key === 'mkt' ? 'marketing' : 'software'}`, c.more, [...rest, NO_MORE]); all(id, after);
      if (n < 2) { check(`${c.key}_is${n + 1}`, 7.6, y + 0.6 + n * 0.8, `Picked ${sv.title}?`, [[`${c.key}_service`, 'equals', sv.title]]); link(`${c.key}_is${n + 1}`, id, 'yes'); }
    });
    link(`${c.key}_only`, `${c.key}_is1`, 'yes'); link(`${c.key}_is1`, `${c.key}_is2`, 'no'); link(`${c.key}_is2`, `${c.key}_more3`, 'no');
  });

  // ── Budget: the ranges fit what they picked ──
  const E = B + 9.6;
  check('budget_web', 4, B + 7.8, 'Building something?', [['web_service', 'is not empty']]); check('budget_site', 2.8, B + 8.4, 'Only a website?', [['web_service', 'equals', 'Website']]); check('budget_soft', 5.2, B + 8.4, 'CRM or software?', [['crm_service', 'is not empty']]);
  link('budget_web', 'budget_site', 'yes'); link('budget_web', 'budget_soft', 'no'); link('budget_site', 'budget_project', 'yes'); link('budget_site', 'budget_large', 'no'); link('budget_soft', 'budget_large', 'yes'); link('budget_soft', 'budget_monthly', 'no');
  Object.entries(BUDGETS).forEach(([k, b], i) => { pick(`budget_${k}`, 1 + i * 3, E, 'budget', b[2], b[0], b[1]); all(`budget_${k}`, 'begin'); });
  pick('begin', 4, E + 1, 'start', 'Start', 'When do you want to start?', [{ title: 'Right away', words: 'now, today, immediately, asap, urgent' }, { title: 'Within a month', words: 'this month, next month, few weeks, next week' }, { title: 'Just looking', words: 'later, exploring, just checking' }]);
  // ── Anything else? Asked at the end, so the first questions are only about what they picked. ──
  // After each pick the ones that are left are shown again, until "No, that's all" or nothing is left.
  check('said_else', 4, E + 2, 'Already said what else?', [['also_needs', 'is not empty']]);
  check('else_web', 1, E + 2, `Picked ${web.title}?`, [['category', 'equals', web.title]]); check('else_mkt', 2.5, E + 2.5, `Picked ${mkt.title}?`, [['category', 'equals', mkt.title]]);
  all('begin', 'said_else'); link('said_else', 'web_left_mkt', 'yes'); link('said_else', 'else_web', 'no'); // both named in the first message: website and marketing
  link('else_web', 'web_else', 'yes'); link('else_web', 'else_mkt', 'no'); link('else_mkt', 'mkt_else', 'yes'); link('else_mkt', 'crm_else', 'no');
  const done = 'lead';
  /** The step after picking `o`: tag the customer when that tag exists. */
  const tagged = (id, o, x, y, to) => { if (!tag(o.tag)) return to; add(id, x, y, { type: 'action', title: `Also: ${o.title}`, sub: 'Tag the customer', actions: [{ kind: 'Add Tag', value: tag(o.tag) }] }); link(id, to); return id; };
  const asOption = (o) => ({ title: o.title, words: o.words });
  CATEGORIES.forEach((c, i) => {
    const x = 1 + i * 3; const others = CATEGORIES.filter(o => o !== c);
    pick(`${c.key}_else`, x, E + 3.3, 'also_needs', 'Also needs', 'Do you need anything else too?', [...others.map(asOption), NO_MORE]);
    others.forEach((o, n) => {
      const left = others.find(q => q !== o); const id = `${c.key}_left_${o.key}`; const px = x - 0.6 + n * 1.2;
      link(`${c.key}_else`, tagged(`${c.key}_and_${o.key}`, o, px, E + 4.3, id), `opt_o${n + 1}`);
      pick(id, px, E + 5.3, 'also_needs_2', 'Also needs 2', 'Added! Do you need anything else?', [asOption(left), NO_MORE]);
      link(id, tagged(`${id}_and`, left, px, E + 6.3, done), 'opt_o1'); link(id, done, 'opt_o2'); link(id, done, 'other');
    });
    link(`${c.key}_else`, done, 'opt_o3'); link(`${c.key}_else`, done, 'other');
  });

  // ── Finished: the team is told at once, then the name is asked. A customer who never types a name is not lost. ──
  const Z = E + 7.4; const makeLead = { type: 'action', title: 'Create lead', sub: 'Save as a lead', actions: [{ kind: 'Create Lead', value: 'WhatsApp' }] }; const keep = { type: 'save', title: 'Save answers', sub: 'Keep in "New customers"', formName: 'New customers' };
  add('lead', 4, Z, { ...makeLead }); add('save', 4, Z + 1, { ...keep }); team('to_team', 4, Z + 2); nodes.at(-1).internalNote = 'Finished the questions';
  ask('name', 4, Z + 3, 'name', 'full_name', 'Name', 'Thank you! Our team will message you here soon. What is your name?');
  add('lead_name', 4, Z + 4, { ...makeLead, title: 'Add the name to the lead' }); add('save_name', 4, Z + 5, { ...keep, title: 'Save answers with the name' });
  link('lead', 'save'); link('save', 'to_team'); link('to_team', 'name'); next('name', 'lead_name'); link('lead_name', 'save_name');
  let last = 'save_name';
  if (sheet) {
    add('sheet', 4, Z + 6, { type: 'sheet', title: 'Save to Google Sheet', sub: 'Add the answers as a new row', googleAccountId: Number(sheet.googleAccountId), spreadsheetId: String(sheet.spreadsheetId),
      spreadsheetName: String(sheet.spreadsheetName || ''), sheetName: String(sheet.sheetName), columns: ['{{date}}', '{{name}}', '{{phone}}', ...COLUMNS.map(c => `{{${c[1]}}}`)] });
    link('save_name', 'sheet'); last = 'sheet';
  }
  say('thanks', 4, Z + 7, 'Thank you {{first_name}}! We have your details.'); link(last, 'thanks');
  const left = Math.min(...nodes.map(n => n.x)); nodes.forEach(n => { n.x += 80 - left; });
  return { nodes, edges };
}

module.exports = { buildThreeButtons, CATEGORIES, COLUMNS };
