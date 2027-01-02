// Everything Rarevo can do for a business. Same keys and names as backend/src/library/services.js (a test checks it).
import { Zap, UserPlus, MessagesSquare, Megaphone, BellRing, KeyRound, AlarmClock, CalendarCheck, Briefcase, Star, Target, Sparkles, Table2, BarChart3, Plug, Wand2 } from 'lucide-react';

export const SERVICES = [
  { key: 'welcome', label: 'Welcome and reply buttons', hint: 'New customers get an answer at once and choose with buttons', Icon: Zap, color: '#008069' },
  { key: 'leads', label: 'Collect leads', hint: 'Asks for need, budget and time, and saves each answer', Icon: UserPlus, color: '#C2410C' },
  { key: 'support', label: 'Shared team chat', hint: 'Your whole team answers from one number', Icon: MessagesSquare, color: '#1D4ED8' },
  { key: 'offers', label: 'Offers to many customers', hint: 'One offer to everyone who agreed to get them', Icon: Megaphone, color: '#BE123C' },
  { key: 'alerts', label: 'Order and payment alerts', hint: 'Your website or backend sends them by itself', Icon: BellRing, color: '#A16207' },
  { key: 'otp', label: 'Login codes', hint: 'OTP codes for your website or app', Icon: KeyRound, color: '#6D28D9' },
  { key: 'reminders', label: 'Reminders and follow-ups', hint: 'Writes again after 1 day, 3 days or any time you set', Icon: AlarmClock, color: '#0F766E' },
  { key: 'booking', label: 'Booking requests', hint: 'Asks for the day and time and tells your team', Icon: CalendarCheck, color: '#1D4ED8' },
  { key: 'hiring', label: 'Job applications', hint: 'Collects name, experience and the resume file', Icon: Briefcase, color: '#334155' },
  { key: 'feedback', label: 'Feedback after a service', hint: 'Asks how it was, with buttons', Icon: Star, color: '#A16207' },
  { key: 'ads', label: 'Leads from Facebook and Instagram ads', hint: 'See which ad brought each customer', Icon: Target, color: '#BE123C' },
  { key: 'ai', label: 'AI answers', hint: 'AI answers questions about your business', Icon: Sparkles, color: '#6D28D9' },
  { key: 'sheets', label: 'Answers in Google Sheets', hint: 'Each answer becomes a new row', Icon: Table2, color: '#15803D' },
  { key: 'reports', label: 'Reports', hint: 'Messages, leads and how fast your team answers', Icon: BarChart3, color: '#334155' },
  { key: 'crm', label: 'Connect your CRM or software', hint: 'We look at your software and connect it with you', Icon: Plug, color: '#0F766E' },
  { key: 'custom', label: 'Something made for you', hint: 'Tell us what you need and we plan it with you', Icon: Wand2, color: '#C2410C' },
];
export const CONNECT = [
  { key: 'yes', label: 'Yes, connect it', hint: 'Our website, app or software should send messages by itself' },
  { key: 'no', label: 'No, not needed', hint: 'We only use WhatsApp' },
  { key: 'unsure', label: 'Not sure yet', hint: 'Our team explains it to you' },
];

/** What each kind of business uses it for, and one message as an example. */
export const USES = [
  { key: 'shop', label: 'Shop and online store', uses: ['Confirm each order from your website', 'Remind people about a payment', 'Answer price questions with buttons', 'Send offers to past buyers', 'Ask for feedback after delivery'], say: 'Hi Asha, your order RV-1024 is confirmed. The expected delivery date is 12 January.' },
  { key: 'clinic', label: 'Clinic and salon', uses: ['Take booking requests day and night', 'Confirm the day and time', 'Remind people before they come', 'Answer questions about services and prices', 'Ask how the visit was'], say: 'Hi Ravi, this is a reminder of your appointment on 12 January at 11 AM.' },
  { key: 'school', label: 'School and coaching', uses: ['Answer admission questions', 'Book a demo class', 'Remind parents about fees', 'Send class and exam updates', 'Collect documents in the chat'], say: 'Hi Meena, the payment of Rs 5,000 for the January fee is due on 10 January.' },
  { key: 'property', label: 'Property', uses: ['Catch every lead from your ads', 'Ask for budget and area with buttons', 'Book a site visit', 'Follow up when people go silent', 'Tell buyers about new projects'], say: 'Thank you! What is your budget? Choose one below.' },
  { key: 'food', label: 'Restaurant and hotel', uses: ['Take table and room requests', 'Send your menu or photos', 'Remind guests of a booking', 'Send weekend offers', 'Ask for feedback'], say: 'Hi Kiran, we have a special offer for you: 20% off on Sunday. Reply here to know more.' },
  { key: 'services', label: 'Services and agencies', uses: ['Ask what each customer needs', 'Save name, budget and start time', 'Hand the chat to the right person', 'Remind about invoices', 'Collect job applications'], say: 'Great! When do you want to start?' },
  { key: 'app', label: 'App and software', uses: ['Send login codes', 'Send account and security alerts', 'Remind users about a plan that ends', 'Help users in a chat', 'Tell users about new features'], say: '482913 is your verification code.' },
];
