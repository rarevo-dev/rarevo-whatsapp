// What Meta charges per DELIVERED message to a number in India. From Meta's own INR rate card,
// effective 1 October 2026 (developers.facebook.com → WhatsApp → Pricing → "INR list rates").
// Tax is not mentioned on the card. When Meta publishes a new card, change the numbers and the date here.
module.exports = {
  currency: 'INR', market: 'India', dialCode: '91', effective: '2026-10-01',
  source: 'https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing',
  marketing: 0.8631, utility: 0.115, authentication: 0.115, service: 0.115,
  freeReplies: 1000, // replies per number each month; unused ones do not carry over
};
