// The four logins: admin (super admin), team (Rarevo's own team), business (runs a business), support (a business's team).
// They decide where a person signs in. What a person may do is still decided by their role on every request.
const { effectiveBusinessActions } = require('../permissions');

const TYPES = { admin: 'Super admin', team: 'Rarevo team', business: 'Business admin', support: 'Support team' };

/** user: { role, is_staff }; memberships: [{ slug, name, role, permissions }]. Every login page this person may use. */
function loginsOf(user, memberships = []) {
  if (user.role === 'admin') return [{ type: 'admin', label: TYPES.admin }];
  const list = user.is_staff ? [{ type: 'team', label: TYPES.team }] : [];
  for (const m of memberships) {
    const type = effectiveBusinessActions(m.role, m.permissions).has('settings.edit') ? 'business' : 'support';
    list.push({ type, label: TYPES[type], slug: m.slug, name: m.name });
  }
  return list;
}
const mayUse = (logins, type, slug) => logins.some(l => l.type === type && (l.slug || '') === (slug || ''));

module.exports = { TYPES, loginsOf, mayUse };
