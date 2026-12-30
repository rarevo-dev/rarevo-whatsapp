-- 091: a category for each business, and login codes (OTP) with one key per app. Additive only; existing keys keep working.
-- category: full | basic | support | marketing | otp. 'otp' opens its own panel in place of the normal menu.
ALTER TABLE coexistence.businesses ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'full';

CREATE TABLE IF NOT EXISTS coexistence.otp_apps (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'website' CHECK (kind IN ('website','app','backend')),
  key_hash     TEXT NOT NULL UNIQUE,
  key_last4    TEXT NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ -- kept, so old codes still show which app sent them
);
CREATE INDEX IF NOT EXISTS idx_otp_apps_business ON coexistence.otp_apps (business_id);
ALTER TABLE coexistence.otp_apps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.otp_apps;
CREATE POLICY tenant_isolation ON coexistence.otp_apps TO forgechat_tenant
  USING (business_id = coexistence.current_business_id()) WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.otp_apps TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.otp_apps_id_seq TO forgechat_tenant;

ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS app_id BIGINT REFERENCES coexistence.otp_apps(id) ON DELETE SET NULL;
ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;
-- own_code: the business's backend made the code and checks it itself. Rarevo only delivers it and never keeps it.
ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS own_code BOOLEAN NOT NULL DEFAULT FALSE;
-- The price set by the Super Admin (NULL = Meta's own price), and the price each code was sent at, so a new price never changes old months.
ALTER TABLE coexistence.otp_connections ADD COLUMN IF NOT EXISTS price_per_code NUMERIC(8,4) CHECK (price_per_code IS NULL OR price_per_code >= 0);
ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS price NUMERIC(8,4);
ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS meta_price NUMERIC(8,4);

-- The one key a business had becomes its first app. otp_connections now only holds the template and the monthly limit.
INSERT INTO coexistence.otp_apps (business_id, name, key_hash, key_last4, last_used_at, created_at)
  SELECT business_id, 'Website', key_hash, key_last4, last_used_at, created_at FROM coexistence.otp_connections WHERE key_hash IS NOT NULL
  ON CONFLICT (key_hash) DO NOTHING;
UPDATE coexistence.otp_codes c SET app_id = a.id FROM coexistence.otp_apps a WHERE a.business_id = c.business_id AND c.app_id IS NULL;
ALTER TABLE coexistence.otp_connections ALTER COLUMN key_hash DROP NOT NULL;
ALTER TABLE coexistence.otp_connections ALTER COLUMN key_last4 DROP NOT NULL;
ALTER TABLE coexistence.otp_connections ALTER COLUMN template_id DROP NOT NULL;
