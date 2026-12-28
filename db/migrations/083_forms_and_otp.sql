-- 083: answers collected by automations (applications, bookings, enquiries) and
-- WhatsApp login codes (OTP) for the business's own website or app. Additive only.
CREATE TABLE IF NOT EXISTS coexistence.flow_submissions (
  id             BIGSERIAL PRIMARY KEY,
  business_id    BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                   REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  form_name      TEXT NOT NULL,
  automation_id  BIGINT,
  execution_id   BIGINT,
  wa_number      TEXT,
  contact_number TEXT NOT NULL,
  contact_name   TEXT,
  answers        JSONB NOT NULL DEFAULT '[]'::jsonb,
  status         TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','accepted','rejected','done')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (execution_id, form_name)
);
CREATE INDEX IF NOT EXISTS idx_flow_submissions_list ON coexistence.flow_submissions (business_id, form_name, created_at DESC);

-- One key per business. template_id = approved AUTHENTICATION template used to send codes.
CREATE TABLE IF NOT EXISTS coexistence.otp_connections (
  business_id   BIGINT PRIMARY KEY DEFAULT coexistence.current_business_id()
                  REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  template_id   BIGINT NOT NULL,
  key_hash      TEXT NOT NULL UNIQUE,
  key_last4     TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at  TIMESTAMPTZ
);
-- Codes are stored only as a keyed hash.
CREATE TABLE IF NOT EXISTS coexistence.otp_codes (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  phone       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_codes_phone ON coexistence.otp_codes (business_id, phone, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['flow_submissions','otp_connections','otp_codes'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant
      USING (business_id = coexistence.current_business_id())
      WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
  END LOOP;
END $$;
GRANT USAGE, SELECT ON SEQUENCE coexistence.flow_submissions_id_seq, coexistence.otp_codes_id_seq TO forgechat_tenant;
