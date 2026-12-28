-- 082: bring old WhatsApp chats into Rarevo.
-- Meta sends a connected phone app's old chats only once per connection, so
-- everything it sends is kept in history_messages first. The team then picks
-- the dates to add to Chats (chat_history). Additive only.
CREATE TABLE IF NOT EXISTS coexistence.history_messages (
  id              BIGSERIAL PRIMARY KEY,
  business_id     BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                    REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  message_id      TEXT NOT NULL,
  phone_number_id TEXT,
  wa_number       TEXT NOT NULL,
  contact_number  TEXT NOT NULL,
  to_number       TEXT,
  direction       TEXT NOT NULL CHECK (direction IN ('incoming','outgoing')),
  message_type    TEXT NOT NULL DEFAULT 'text',
  message_body    TEXT,
  media_url       TEXT,
  media_mime_type TEXT,
  media_filename  TEXT,
  status          TEXT NOT NULL,
  timestamp       TIMESTAMPTZ NOT NULL,
  imported_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_history_messages_ts
  ON coexistence.history_messages (business_id, wa_number, timestamp);

-- Names from the phone's address book (Meta contact sync).
CREATE TABLE IF NOT EXISTS coexistence.history_contacts (
  business_id     BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                    REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  wa_number       TEXT NOT NULL,
  contact_number  TEXT NOT NULL,
  name            TEXT NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, wa_number, contact_number)
);

-- One row per number: how far Meta's sync has come.
CREATE TABLE IF NOT EXISTS coexistence.history_syncs (
  business_id     BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                    REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  phone_number_id TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'requested'
                    CHECK (status IN ('requested','receiving','complete','declined','failed')),
  progress        INTEGER NOT NULL DEFAULT 0,
  request_id      TEXT,
  error_message   TEXT,
  requested_at    TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, phone_number_id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['history_messages','history_contacts','history_syncs'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant
      USING (business_id = coexistence.current_business_id())
      WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
  END LOOP;
END $$;
GRANT USAGE, SELECT ON SEQUENCE coexistence.history_messages_id_seq TO forgechat_tenant;
