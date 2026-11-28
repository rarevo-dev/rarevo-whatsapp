-- 064: Platform-wide Meta (Facebook) app settings for WhatsApp Embedded Signup, editable in
-- the UI instead of only via .env. One row (id = 1). The app secret is stored encrypted.
-- Platform level only: no business_id and no tenant access (businesses never read this).
CREATE TABLE IF NOT EXISTS coexistence.meta_app_settings (
  id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_id                TEXT,
  config_id             TEXT,
  app_secret_encrypted  TEXT,
  webhook_verify_token  TEXT,
  updated_by            BIGINT,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON coexistence.meta_app_settings FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'forgechat_tenant') THEN
    EXECUTE 'REVOKE ALL ON coexistence.meta_app_settings FROM forgechat_tenant';
  END IF;
END $$;
