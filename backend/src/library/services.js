// Everything a business can ask Rarevo for. Same keys and order as frontend/src/serviceList.js (a test checks it).
const SERVICES = {
  welcome: 'Welcome and reply buttons', leads: 'Collect leads', support: 'Shared team chat', offers: 'Offers to many customers', alerts: 'Order and payment alerts',
  otp: 'Login codes', reminders: 'Reminders and follow-ups', booking: 'Booking requests', hiring: 'Job applications', feedback: 'Feedback after a service',
  ads: 'Leads from Facebook and Instagram ads', ai: 'AI answers', sheets: 'Answers in Google Sheets', reports: 'Reports', crm: 'Connect your CRM or software', custom: 'Something made for you',
};
/** A list from a form, without unknown or repeated names. */
const cleanServices = (list) => [...new Set(Array.isArray(list) ? list : [])].filter(k => typeof k === 'string' && Object.hasOwn(SERVICES, k));
const serviceNames = (list) => cleanServices(list).map(k => SERVICES[k]);
module.exports = { SERVICES, cleanServices, serviceNames };
