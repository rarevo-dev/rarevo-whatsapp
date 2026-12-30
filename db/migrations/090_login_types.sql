-- 090: who works for Rarevo itself, and who belongs to a business. Additive only.
-- Super admin = role 'admin'. Rarevo team = is_staff. Everyone else signs in on their business's own page.
ALTER TABLE coexistence.forgecrm_users ADD COLUMN IF NOT EXISTS is_staff BOOLEAN NOT NULL DEFAULT FALSE;
-- The role this Rarevo team member has in every business. NULL = only the businesses ticked for them.
ALTER TABLE coexistence.forgecrm_users ADD COLUMN IF NOT EXISTS staff_role TEXT;

-- Who may open which business. A row in business_members always wins, also when it is switched off.
CREATE OR REPLACE VIEW coexistence.business_access AS
  SELECT m.business_id, m.user_id, m.role, m.permissions, (m.is_active IS NOT FALSE) AS is_active, FALSE AS as_staff
    FROM coexistence.business_members m
  UNION ALL
  SELECT b.id, u.id, u.staff_role, '{}'::jsonb, TRUE, TRUE
    FROM coexistence.forgecrm_users u CROSS JOIN coexistence.businesses b
   WHERE u.is_staff AND u.staff_role IS NOT NULL AND u.role <> 'admin' AND u.is_active IS NOT FALSE AND b.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM coexistence.business_members m WHERE m.business_id = b.id AND m.user_id = u.id);
