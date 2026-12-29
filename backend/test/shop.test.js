const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/services/shopRules');
const F = require('../src/features');

test('phone numbers as websites write them', () => {
  for (const p of ['9876543210', '09876543210', '+91 98765 43210', '0091-9876543210', '919876543210']) assert.equal(R.cleanPhone(p), '919876543210', p);
  assert.equal(R.cleanPhone('+1 (415) 555-0100'), '14155550100');
  for (const p of ['', 'abc', '123', null]) assert.equal(R.cleanPhone(p), null);
});
test('the payment link carries the exact amount and cannot be bent by the order number', () => {
  const u = new URL(R.upiLink({ upiId: 'shop.1@okbank', upiName: 'A & B', amount: 1499.5, orderId: '1&am=1' }));
  assert.equal(u.searchParams.get('pa'), 'shop.1@okbank'); assert.equal(u.searchParams.get('pn'), 'A & B'); assert.deepEqual(u.searchParams.getAll('am'), ['1499.50']);
  for (const v of ['x', 'a@b c', 'a@b&am=1', '@bank']) assert.ok(!R.validUpi(v), v);
});
test('one message for one change, and late or repeated notices change nothing back', () => {
  const o = (status, payment) => ({ status, payment });
  assert.equal(R.eventFor(null, o('new', 'unpaid'), { canPay: true }), 'payment_request');
  assert.equal(R.eventFor(null, o('new', 'unpaid')), 'order_received');
  assert.equal(R.eventFor(null, o('new', 'cod'), { canPay: true }), 'order_received');
  assert.equal(R.eventFor(null, o('cart', 'unpaid'), { canPay: true }), null);
  assert.equal(R.eventFor(o('new', 'claimed'), o('new', 'paid')), 'payment_received');
  assert.equal(R.eventFor(o('new', 'paid'), o('shipped', 'paid')), 'shipped');
  assert.equal(R.eventFor(o('shipped', 'paid'), o('shipped', 'paid')), null);
  assert.deepEqual(R.merge(o('shipped', 'paid'), { status: 'new', payment: 'unpaid' }), {});
  assert.deepEqual(R.merge(o('cancelled', 'unpaid'), { status: 'shipped' }), {});
  assert.deepEqual(R.merge(o('new', 'claimed'), { payment: 'paid' }), { payment: 'paid' });
});
test('Shopify and WooCommerce orders', () => {
  const s = R.fromShopify('orders/create', { name: '#1001', phone: null, customer: { first_name: 'Asha', phone: '+919876543210' }, total_price: '1998.00', currency: 'INR', financial_status: 'pending', payment_gateway_names: ['Cash on Delivery (COD)'], line_items: [{ name: 'Bag', quantity: 2, price: '999.00' }], landing_site: '/?wa_ref=abcdefghijklmnopqrstuvwx' });
  assert.deepEqual([s.order_id, s.phone, s.name, s.payment, s.status, s.ref], ['#1001', '+919876543210', 'Asha', 'cod', 'new', 'abcdefghijklmnopqrstuvwx']);
  assert.equal(R.fromShopify('checkouts/create', { token: 't', abandoned_checkout_url: 'https://x' }).status, 'cart');
  assert.equal(R.fromShopify('products/update', {}), null);
  const w = R.fromWoo('order.updated', { id: 5, number: '5', status: 'processing', payment_method: 'razorpay', total: '10', billing: { first_name: 'A', last_name: 'B', phone: '9876543210' } });
  assert.deepEqual([w.order_id, w.payment, w.status, w.name], ['#5', 'paid', 'new', 'A B']);
  assert.equal(R.fromWoo('order.created', { id: 1, status: 'checkout-draft' }), null);
});
test('Shop needs approval, even when a business has no list of options', () => {
  assert.equal(F.approved(null, 'shop'), false); assert.equal(F.routeAllowed('GET', '/shop/orders', null), false);
  assert.equal(F.routeAllowed('GET', '/shop/orders', ['shop']), true); assert.equal(F.routeAllowed('GET', '/shop/orders', ['chats']), false);
  assert.equal(F.routeAllowed('GET', '/chats', null), true); assert.ok(!F.DEFAULT_FEATURES.includes('shop'));
});
