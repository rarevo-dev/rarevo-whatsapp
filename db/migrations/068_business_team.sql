-- 068: Business-owned team management (Business Admin manages its own employees).
-- Additive only.

-- Membership details per business. A member can be deactivated in ONE business
-- without touching their account or their access to other businesses.
ALTER TABLE coexistence.business_members
  ADD COLUMN IF NOT EXISTS is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS title             TEXT,          -- job title shown in the team list
  ADD COLUMN IF NOT EXISTS custom_role_name  TEXT,          -- name of a "custom" role, e.g. "Accounts"
  ADD COLUMN IF NOT EXISTS added_by          BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- New roles: Business Admin, Sales Agent, Custom.
ALTER TABLE coexistence.business_members DROP CONSTRAINT IF EXISTS business_members_role_check;
ALTER TABLE coexistence.business_members ADD CONSTRAINT business_members_role_check
  CHECK (role IN ('manager','agent',
                  'business_admin','business_manager','supervisor','support_agent','sales_agent',
                  'campaign_manager','analyst','custom'));

-- Promote existing managers? No: roles are left exactly as they are. The Super Admin
-- (or the business's own admin) chooses who becomes "Business Admin".

-- Invitations: a Business Admin creates a one-time link; the person sets their own password.
CREATE TABLE IF NOT EXISTS coexistence.business_invites (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  name          TEXT,
  role          TEXT NOT NULL,
  permissions   JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_role_name TEXT,
  title         TEXT,
  token_hash    TEXT NOT NULL UNIQUE,         -- sha256 of the token; the token itself is never stored
  invited_by    BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  accepted_at   TIMESTAMPTZ,
  accepted_user_id BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  revoked_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_business_invites_business ON coexistence.business_invites (business_id, created_at DESC);

ALTER TABLE coexistence.business_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.business_invites;
CREATE POLICY tenant_isolation ON coexistence.business_invites TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.business_invites TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.business_invites_id_seq TO forgechat_tenant;

-- Audit: who (and as what), from where, what request, what result.
ALTER TABLE coexistence.business_audit_log
  ADD COLUMN IF NOT EXISTS actor_role  TEXT,     -- super_admin | business role (business_admin, sales_agent, ...)
  ADD COLUMN IF NOT EXISTS ip          TEXT,
  ADD COLUMN IF NOT EXISTS method      TEXT,
  ADD COLUMN IF NOT EXISTS path        TEXT,
  ADD COLUMN IF NOT EXISTS status_code INT;
CREATE INDEX IF NOT EXISTS idx_business_audit_user ON coexistence.business_audit_log (business_id, user_id, created_at DESC);

-- Business audit rows must never be edited or deleted by the app (append-only), and the
-- business role may only read its own business's rows.
ALTER TABLE coexistence.business_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_read ON coexistence.business_audit_log;
CREATE POLICY tenant_read ON coexistence.business_audit_log FOR SELECT TO forgechat_tenant
  USING (business_id = coexistence.current_business_id());
DROP POLICY IF EXISTS tenant_insert ON coexistence.business_audit_log;
CREATE POLICY tenant_insert ON coexistence.business_audit_log FOR INSERT TO forgechat_tenant
  WITH CHECK (business_id = coexistence.current_business_id());
REVOKE UPDATE, DELETE ON coexistence.business_audit_log FROM forgechat_tenant;
GRANT SELECT, INSERT ON coexistence.business_audit_log TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.business_audit_log_id_seq TO forgechat_tenant;
