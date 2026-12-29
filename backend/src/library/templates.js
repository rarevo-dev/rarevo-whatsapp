// Ready-made message templates. They are added as drafts: Meta must approve each one.
const T = (key, title, category, body, samples, extra = {}) => ({ key, title, category, body, samples: Object.fromEntries(samples.map((s, i) => [String(i + 1), s])), footer: null, buttons: [], ...extra });
const quick = (...t) => t.map(text => ({ type: 'QUICK_REPLY', text }));

const TEMPLATES = [
  T('login_code', 'Login code (OTP)', 'AUTHENTICATION', '{{1}} is your verification code.', ['123456'],
    { security_recommendation: true, code_expiry_minutes: 5, buttons: [{ type: 'OTP', otpType: 'COPY_CODE', text: 'Copy code' }] }),
  T('appointment_confirmed', 'Appointment confirmed', 'UTILITY', 'Hi {{1}}, your appointment is confirmed for {{2}} at {{3}}. Reply here if you need to change it.', ['Asha', '29 Dec 2026', '11 AM'], { buttons: quick('Change time', 'Cancel') }),
  T('appointment_reminder', 'Appointment reminder', 'UTILITY', 'Hi {{1}}, this is a reminder of your appointment on {{2}} at {{3}}. We look forward to seeing you.', ['Asha', '29 Dec 2026', '11 AM'], { buttons: quick('I will come', 'Change time') }),
  T('application_received', 'Application received', 'UTILITY', 'Hi {{1}}, we have received your application for {{2}}. We will contact you about the next step.', ['Asha', 'Sales Executive']),
  T('application_update', 'Application update', 'UTILITY', 'Hi {{1}}, the status of your application for {{2}} is now: {{3}}. Reply here if you have any questions.', ['Asha', 'Sales Executive', 'Shortlisted']),
  T('document_needed', 'Document needed', 'UTILITY', 'Hi {{1}}, we need your {{2}} to continue with your application. Please send it in this chat.', ['Asha', 'resume']),
  T('order_confirmed', 'Order confirmed', 'UTILITY', 'Hi {{1}}, your order {{2}} is confirmed. The expected delivery date is {{3}}. Thank you for your order.', ['Asha', 'RV-1024', '29 Dec 2026']),
  T('payment_reminder', 'Payment reminder', 'UTILITY', 'Hi {{1}}, the payment of Rs {{2}} for {{3}} is due on {{4}}. Please ignore this message if you have already paid.', ['Asha', '2,500', 'invoice 1024', '29 Dec 2026']),
  T('shop_order_received', 'Shop: order received', 'UTILITY', 'Hi {{1}}, we have received your order {{2}}. The total is {{3}}. We will send you an update here.', ['Asha', 'WA-1024', 'Rs 1,499']),
  T('shop_payment_due', 'Shop: payment for an order', 'UTILITY', 'Hi {{1}}, your order {{2}} is waiting for payment. The total is {{3}}. Pay here: {{4}} and reply after you have paid.', ['Asha', 'WA-1024', 'Rs 1,499', 'https://example.com/pay/1024']),
  T('shop_payment_received', 'Shop: payment received', 'UTILITY', 'Hi {{1}}, we have received your payment of {{2}} for order {{3}}. Thank you.', ['Asha', 'Rs 1,499', 'WA-1024']),
  T('shop_order_shipped', 'Shop: order shipped', 'UTILITY', 'Hi {{1}}, your order {{2}} is on the way. You can reply here if you have a question.', ['Asha', 'WA-1024']),
  T('shop_order_delivered', 'Shop: order delivered', 'UTILITY', 'Hi {{1}}, your order {{2}} has been delivered. Reply here if anything is not right.', ['Asha', 'WA-1024']),
  T('shop_cart_reminder', 'Shop: unfinished cart', 'MARKETING', 'Hi {{1}}, you left these in your cart at {{2}}: {{3}}. Reply here to finish your order.', ['Asha', 'our shop', '1 x Brown bag'], { footer: 'Reply STOP to opt out', buttons: quick('Finish order') }),
  T('feedback_request', 'Feedback request', 'MARKETING', 'Hi {{1}}, thank you for choosing us. How was your experience?', ['Asha'], { buttons: quick('Excellent', 'Good', 'Not good') }),
  T('enquiry_follow_up', 'Enquiry follow-up', 'MARKETING', 'Hi {{1}}, you asked us about {{2}}. Would you like more details or a call from our team?', ['Asha', 'website design'], { footer: 'Reply STOP to opt out', buttons: quick('More details', 'Call me') }),
  T('special_offer', 'Special offer', 'MARKETING', 'Hi {{1}}, we have a special offer for you: {{2}}. It is valid until {{3}}. Reply here to know more.', ['Asha', '20% off all services', '31 Dec 2026'], { footer: 'Reply STOP to opt out', buttons: quick('I am interested') }),
];
module.exports = { TEMPLATES };
