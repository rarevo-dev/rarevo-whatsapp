const test = require('node:test');
const assert = require('node:assert');
const { loginsOf, mayUse } = require('../src/services/loginTypes');
const m = (role, slug = 'bags', permissions = null) => ({ slug, name: slug, role, permissions });

test('each kind of person has their own login', () => {
  assert.deepEqual(loginsOf({ role: 'admin', is_staff: true }, [m('business_admin')]).map(l => l.type), ['admin']);
  assert.deepEqual(loginsOf({ role: 'bda_sales', is_staff: true }).map(l => l.type), ['team']);
  for (const [role, type] of [['business_admin', 'business'], ['business_manager', 'business'], ['supervisor', 'support'], ['support_agent', 'support'], ['sales_agent', 'support'], ['analyst', 'support']]) assert.equal(loginsOf({ role: 'bda_sales' }, [m(role)])[0].type, type, role);
  assert.deepEqual(loginsOf({ role: 'bda_sales' }), []);
});
test('a login works only on its own page', () => {
  const l = loginsOf({ role: 'bda_sales' }, [m('support_agent')]);
  assert.ok(mayUse(l, 'support', 'bags'));
  for (const [t, s] of [['business', 'bags'], ['support', 'other'], ['support', ''], ['admin', ''], ['team', ''], ['x', 'bags']]) assert.ok(!mayUse(l, t, s), `${t} ${s}`);
});
