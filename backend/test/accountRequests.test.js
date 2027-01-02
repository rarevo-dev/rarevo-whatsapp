const test = require('node:test');
const assert = require('node:assert');
const { checkRequest } = require('../src/routes/accountRequests');
const good = { businessName: ' Asha Clinic ', contactName: 'Asha', phone: '098765 43210', email: ' ASHA@x.in ', category: 'basic', numberStatus: 'app' };

test('a good request is cleaned', () => {
  const { value } = checkRequest(good);
  assert.equal(value.businessName, 'Asha Clinic');
  assert.equal(value.phone, '919876543210');
  assert.equal(value.email, 'asha@x.in');
  assert.equal(value.numberStatus, 'app');
});
test('names the box that is wrong', () => {
  const field = (patch) => checkRequest({ ...good, ...patch }).field;
  assert.equal(field({ businessName: '' }), 'businessName');
  assert.equal(field({ contactName: { a: 1 } }), 'contactName');
  assert.equal(field({ phone: '12345' }), 'phone');
  assert.equal(field({ email: 'nope' }), 'email');
  assert.equal(field({ category: 'superadmin' }), 'category');
});
test('nobody can choose a status or a role in the form', () => {
  const { value } = checkRequest({ ...good, status: 'approved', role: 'admin', numberStatus: 'x' });
  assert.deepEqual([value.status, value.role, value.numberStatus], [undefined, undefined, 'unsure']);
});
