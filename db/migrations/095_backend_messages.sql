-- 095: offers and alerts sent by a business's own website or backend, and requests for a new service. Additive only.
-- A message type is one kind of message ("order confirmed"). Their backend names it and gives the number; Rarevo sends its approved template.
CREATE TABLE IF NOT EXISTS coexistence.message_types (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,            -- what their backend sends, for example order_confirmed
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,            -- offer | order | payment | booking | reminder | alert | feedback | other
  template_id BIGINT REFERENCES coexistence.message_templates(id) ON DELETE SET NULL,
  fields      JSONB NOT NULL DEFAULT '{}'::jsonb, -- {"1":"name","2":"order"}: which detail fills which place of the template
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_message_types_key ON coexistence.message_types (business_id, key) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS coexistence.message_apps (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  key_last4    TEXT NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_message_apps_business ON coexistence.message_apps (business_id);
CREATE TABLE IF NOT EXISTS coexistence.app_messages (
  id               BIGSERIAL PRIMARY KEY,
  business_id      BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  app_id           BIGINT REFERENCES coexistence.message_apps(id) ON DELETE SET NULL,
  type_id          BIGINT REFERENCES coexistence.message_types(id) ON DELETE SET NULL,
  phone            TEXT NOT NULL,
  client_id        TEXT,                -- their own id, so a repeated call never sends twice
  is_test          BOOLEAN NOT NULL DEFAULT FALSE,
  local_message_id TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_messages_client ON coexistence.app_messages (business_id, client_id) WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_app_messages_business ON coexistence.app_messages (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_messages_phone ON coexistence.app_messages (business_id, phone, created_at DESC);
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['message_types','message_apps','app_messages'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant USING (business_id = coexistence.current_business_id()) WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE coexistence.%I TO forgechat_tenant', t || '_id_seq');
  END LOOP;
END $$;

-- Requests: 'account' = a new business, 'service' = something new for a business that already uses Rarevo.
ALTER TABLE coexistence.account_requests ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'account' CHECK (kind IN ('account','service'));
ALTER TABLE coexistence.account_requests ADD COLUMN IF NOT EXISTS services JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE coexistence.account_requests ADD COLUMN IF NOT EXISTS connect_backend TEXT CHECK (connect_backend IN ('yes','no','unsure'));
ALTER TABLE coexistence.account_requests ADD COLUMN IF NOT EXISTS for_business_id BIGINT REFERENCES coexistence.businesses(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_account_requests_for ON coexistence.account_requests (for_business_id) WHERE for_business_id IS NOT NULL;
