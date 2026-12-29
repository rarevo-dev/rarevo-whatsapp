// Ready-made automations. build() returns a normal automation the team can edit.
// Every flow keeps the answers in Rarevo ("Save answers"); a Google Sheet row is
// added too when the team picks a sheet.
const trigger = (keyword) => ({ type: 'trigger', triggerKind: 'keyword', keyword, matchType: 'contains', caseSensitive: false, title: `Trigger: ${keyword.split(',')[0]} keyword`, sub: `When contact sends "${keyword}"` });
const say = (body) => ({ type: 'message', title: 'Message', sub: 'Send text', messageMode: 'direct', directType: 'text', directData: { body }, templateId: '', bindings: {} });
const ask = (answerType, saveAs, label, question, extra = {}) => ({ type: 'ask', title: `Ask: ${label}`, sub: 'Checks the answer', answerType, saveAs, label, question, ...extra });
const opts = (titles) => titles.map((title, i) => ({ id: `o${i + 1}`, title }));
const pick = (saveAs, label, question, titles) => ({ type: 'choice', title: `Ask: ${label}`, sub: 'Customer picks one', question, options: opts(titles), showAs: 'auto', menuLabel: 'Choose', saveAs, label });
const save = (formName) => ({ type: 'save', title: 'Save answers', sub: `Keep in "${formName}"`, formName });
const lead = (source) => ({ type: 'action', title: 'Create lead', sub: 'Save as a lead', actions: [{ kind: 'Create Lead', value: source }] });
const team = () => ({ type: 'handoff', title: 'Talk to Support', sub: 'First team member to accept gets the chat', assignMode: 'first_accept', assigned: [], priority: 'high' });

const { buildNewCustomer, COLUMNS } = require('./newCustomer');
const { buildAllServices, COLUMNS: ALL_COLUMNS } = require('./allServices');
const { buildThreeButtons, COLUMNS: BUTTON_COLUMNS } = require('./threeButtons');

const LIBRARY = [
  {
    key: 'three_buttons', name: 'New customer: 3 buttons', group: 'Sales', start: 'newContact',
    description: 'Every question shows 3 buttons in the chat: website and app, marketing, CRM and software. Only the name is typed.',
    startsText: 'Starts once, on the first message from a new customer. Old contacts, earlier chats and existing leads get nothing.',
    columns: ['Date', 'Name', 'Phone', ...BUTTON_COLUMNS.map(c => c[0])], build: buildThreeButtons,
  },
  {
    key: 'three_buttons_hi', name: '3 buttons: starts on hi', group: 'Sales',
    description: 'The same 3-button questions for anyone, old or new, who sends hi.',
    startsText: 'Starts each time someone sends hi.',
    columns: ['Date', 'Name', 'Phone', ...BUTTON_COLUMNS.map(c => c[0])], build: (o) => buildThreeButtons({ ...o, start: 'hi' }),
  },
  {
    key: 'all_services', name: 'New customer: all services', group: 'Sales', start: 'newContact',
    description: 'The customer taps the service, type, need, budget and start, and types only their name.',
    startsText: 'Starts once, on the first message from a new customer. Old contacts, earlier chats and existing leads get nothing.',
    columns: ['Date', 'Name', 'Phone', ...ALL_COLUMNS.map(c => c[0])], build: buildAllServices,
  },
  {
    key: 'new_customer', name: 'New customer: website and marketing', group: 'Sales', start: 'newContact',
    description: 'New customers only. Finds website, marketing or both, then asks requirement and budget.',
    startsText: 'Starts once, on the first message from a new customer. Old contacts, earlier chats and existing leads get nothing.',
    columns: ['Date', 'Name', 'Phone', ...COLUMNS.map(c => c[0])], build: buildNewCustomer,
  },
  {
    key: 'shop', name: 'Shop: products, order and payment', group: 'Sales',
    description: 'Three buttons: see products, my order, talk to us. Customers order and get the payment QR in the chat. Needs the Shop option.',
    startsText: 'Starts each time someone writes one of the words: shop, buy, products, order.',
    columns: ['Date', 'Name', 'Phone'],
    build: () => ({
      nodes: [
        { id: 'start', x: 380, y: 60, ...trigger('shop, buy, products, product, catalogue, catalog, order'), matchType: 'contains' },
        { id: 'menu', x: 380, y: 250, ...pick('shop_menu', 'Shop menu', 'Welcome to our shop! What would you like to do?', ['See products', 'My order', 'Talk to us']), showAs: 'buttons' },
        { id: 'products', x: 80, y: 450, type: 'shop', title: 'Show products', sub: 'Order and pay in the chat', shopAction: 'products', text: '' },
        { id: 'status', x: 380, y: 450, type: 'shop', title: 'Order status', sub: 'The latest order', shopAction: 'status', text: '' },
        { id: 'help', x: 680, y: 450, ...team() },
      ],
      edges: [['start', 'menu', 'default'], ['menu', 'products', 'opt_o1'], ['menu', 'status', 'opt_o2'], ['menu', 'help', 'opt_o3'], ['menu', 'help', 'other']].map(([from, to, fromHandle]) => ({ from, to, fromHandle })),
    }),
  },
  {
    key: 'enquiry', name: 'New enquiry', group: 'Sales',
    description: 'Asks name, what they need, budget and date, then saves a lead.',
    keyword: 'enquiry, price, quote',
    steps: [
      ask('name', 'full_name', 'Name', 'Thanks for contacting us! May I know your full name?'),
      ask('text', 'requirement', 'Requirement', 'Hi {{first_name}}, what are you looking for?'),
      ask('number', 'budget', 'Budget', 'What is your budget (in rupees)?', { min: 1, optional: true }),
      ask('date', 'needed_by', 'Needed by', 'When do you need it?'),
      lead('WhatsApp enquiry'), save('Enquiries'),
      say('Thank you {{first_name}}! We have your enquiry. Our team will contact you soon.'),
    ],
  },
  {
    key: 'job', name: 'Job application', group: 'Applications',
    description: 'Asks name, email, position, experience, joining date and resume.',
    keyword: 'job, career, resume, vacancy',
    steps: [
      ask('name', 'full_name', 'Name', 'Thanks for your interest in working with us! What is your full name?'),
      ask('email', 'email', 'Email', 'What is your email address?'),
      pick('position', 'Position', 'Which position are you applying for?', ['Sales', 'Marketing', 'Design', 'Customer support', 'Other']),
      ask('number', 'experience', 'Experience (years)', 'How many years of experience do you have? Type 0 if you are a fresher.', { min: 0, max: 60 }),
      ask('date', 'joining_date', 'Joining date', 'From which date can you join?'),
      ask('file', 'resume', 'Resume', 'Please send your resume here as a PDF, document or photo.'),
      save('Job applications'),
      say('Thank you {{first_name}}! We have received your application for {{position}}. Our team will contact you if you are shortlisted.'),
    ],
  },
  {
    key: 'booking', name: 'Appointment booking', group: 'Bookings',
    description: 'Asks name, services, date and time. Your team confirms the slot.',
    keyword: 'appointment, book, booking',
    steps: [
      ask('name', 'full_name', 'Name', 'Let us book your appointment. What is your full name?'),
      ask('multi', 'services', 'Services', 'Which services do you need?', { options: opts(['Consultation', 'New service', 'Follow-up visit', 'Other']) }),
      ask('date', 'appointment_date', 'Date', 'Which day suits you?', { closedDays: [0] }),
      pick('time_slot', 'Time', 'Which time suits you?', ['10 AM - 12 PM', '12 PM - 2 PM', '2 PM - 4 PM', '4 PM - 6 PM']),
      save('Appointments'),
      say('Thank you {{first_name}}! We have your request for {{appointment_date}}, {{time_slot}}. Our team will confirm it shortly.'),
      team(),
    ],
  },
  {
    key: 'application', name: 'General application form', group: 'Applications',
    description: 'For admissions, loans or registrations: details, date of birth and a document.',
    keyword: 'apply, application, admission, register',
    steps: [
      ask('name', 'full_name', 'Name', 'Let us start your application. What is your full name?'),
      ask('phone', 'other_phone', 'Other phone', 'Is there another phone number we can call?', { optional: true }),
      ask('email', 'email', 'Email', 'What is your email address?'),
      ask('date', 'date_of_birth', 'Date of birth', 'What is your date of birth? For example 25/12/2000.', { dateRule: 'past' }),
      ask('text', 'city', 'City', 'Which city do you live in?'),
      ask('file', 'document', 'Document', 'Please send your document here as a PDF or photo.'),
      lead('WhatsApp application'), save('Applications'),
      say('Thank you {{first_name}}! Your application has been received. Our team will contact you about the next step.'),
    ],
  },
  {
    key: 'order', name: 'Order request', group: 'Sales',
    description: 'Asks product, quantity, delivery address and date.',
    keyword: 'order, buy',
    steps: [
      ask('name', 'full_name', 'Name', 'Happy to take your order! What is your full name?'),
      ask('text', 'product', 'Product', 'Which product would you like?'),
      ask('number', 'quantity', 'Quantity', 'How many do you need?', { min: 1, max: 100000 }),
      ask('text', 'address', 'Delivery address', 'Please type the full delivery address with PIN code.'),
      ask('date', 'delivery_date', 'Delivery date', 'Which day would you like it delivered?'),
      lead('WhatsApp order'), save('Orders'),
      say('Thank you {{first_name}}! Order request: {{quantity}} x {{product}}, delivery on {{delivery_date}}. Our team will confirm the price and payment.'),
      team(),
    ],
  },
  {
    key: 'feedback', name: 'Customer feedback', group: 'Support',
    description: 'Asks for a rating and a comment.',
    keyword: 'feedback, review',
    steps: [
      pick('rating', 'Rating', 'How was your experience with us?', ['Excellent', 'Good', 'Average', 'Poor']),
      ask('text', 'comment', 'Comment', 'Please tell us a little more.', { optional: true }),
      save('Feedback'),
      say('Thank you for your feedback!'),
    ],
  },
  {
    key: 'complaint', name: 'Support request', group: 'Support',
    description: 'Collects the problem and a photo, then offers the chat to your team.',
    keyword: 'problem, complaint, issue, support',
    steps: [
      ask('name', 'full_name', 'Name', 'Sorry for the trouble. What is your full name?'),
      ask('text', 'problem', 'Problem', 'Please describe the problem.'),
      ask('file', 'photo', 'Photo', 'If you have a photo or bill, please send it.', { optional: true }),
      save('Support requests'),
      say('Thank you {{first_name}}. We have noted this and a team member will reply here.'),
      team(),
    ],
  },
];

/** Straight-line steps -> automation config. Each option of a choice leads to the next step. */
function build(item, { keyword, sheet, tags } = {}) {
  if (item.build) return item.build({ sheet, tags });
  const steps = [trigger(keyword || item.keyword), ...item.steps.map(s => structuredClone(s))];
  if (sheet) {
    const vars = item.steps.filter(s => s.saveAs && s.saveAs !== 'full_name').map(s => `{{${s.saveAs}}}`);
    steps.splice(steps.findIndex(s => s.type === 'save') + 1, 0, {
      type: 'sheet', title: 'Save to Google Sheet', sub: 'Add the answers as a new row',
      googleAccountId: Number(sheet.googleAccountId), spreadsheetId: String(sheet.spreadsheetId), spreadsheetName: String(sheet.spreadsheetName || ''), sheetName: String(sheet.sheetName),
      columns: ['{{date}}', '{{name}}', '{{phone}}', ...vars],
    });
  }
  const nodes = steps.map((s, i) => ({ id: `n${i + 1}`, x: 80, y: 60 + i * 180, ...s }));
  const edges = [];
  const helpId = `n${nodes.length + 1}`; // a wrong answer three times goes to a person
  nodes.forEach((n, i) => {
    const next = nodes[i + 1];
    if (n.type === 'choice') n.options.forEach(o => edges.push({ from: n.id, to: next.id, fromHandle: `opt_${o.id}` }));
    else if (next) edges.push({ from: n.id, to: next.id, fromHandle: 'default' });
    if (n.type === 'choice' || n.type === 'ask') edges.push({ from: n.id, to: helpId, fromHandle: 'other' });
  });
  nodes.push({ id: helpId, x: 440, y: 420, ...team() });
  return { nodes, edges };
}
const headers = (item) => item.columns || ['Date', 'Name', 'Phone', ...item.steps.filter(s => s.saveAs && s.saveAs !== 'full_name').map(s => s.label)];

module.exports = { LIBRARY, build, headers };
