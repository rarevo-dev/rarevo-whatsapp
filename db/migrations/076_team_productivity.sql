-- 076: quick replies, internal chat notes, office hours, chat-request escalation.
-- Additive only.

-- Saved answers the team inserts with "/" in the chat box.
CREATE TABLE IF NOT EXISTS coexistence.quick_replies (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  shortcut    TEXT NOT NULL CHECK (shortcut ~ '^[a-z0-9_-]{1,32}$'),
  body        TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4096),
  created_by  BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_quick_replies_shortcut ON coexistence.quick_replies (business_id, shortcut);

-- Internal notes on a conversation: visible to the team, never sent to the customer.
CREATE TABLE IF NOT EXISTS coexistence.contact_notes (
  id             BIGSERIAL PRIMARY KEY,
  business_id    BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                   REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  wa_number      TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  body           TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  author_id      BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contact_notes_chat ON coexistence.contact_notes (business_id, wa_number, contact_number, created_at DESC);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['quick_replies','contact_notes'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant USING (business_id = coexistence.current_business_id()) WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE coexistence.%I TO forgechat_tenant', t || '_id_seq');
  END LOOP;
END $$;

-- Office hours: {"enabled":bool,"timezone":"Asia/Kolkata","days":{"0":{"on":false,"open":"09:00","close":"18:00"},...},
--                "closedMessage":"...", "holdRequests":bool}
-- request_timeout_minutes: alert the business admins when nobody accepts a waiting chat in time (NULL = off).
ALTER TABLE coexistence.businesses ADD COLUMN IF NOT EXISTS office_hours JSONB;
ALTER TABLE coexistence.businesses ADD COLUMN IF NOT EXISTS request_timeout_minutes INTEGER
  CHECK (request_timeout_minutes IS NULL OR request_timeout_minutes BETWEEN 1 AND 1440);

-- When the "we're closed" reply last went to this customer (sent at most once per closed period).
ALTER TABLE coexistence.contacts ADD COLUMN IF NOT EXISTS closed_reply_at TIMESTAMPTZ;

-- notified_at NULL = held until office hours open. escalated_at = admins were alerted.
ALTER TABLE coexistence.chat_requests ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
ALTER TABLE coexistence.chat_requests ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ;
UPDATE coexistence.chat_requests SET notified_at = created_at WHERE notified_at IS NULL;

-- Who on the team sent an outgoing message by hand (NULL = bot, automation, broadcast).
ALTER TABLE coexistence.chat_history ADD COLUMN IF NOT EXISTS sent_by_user_id BIGINT;
CREATE INDEX IF NOT EXISTS idx_chat_history_sent_by ON coexistence.chat_history (sent_by_user_id, timestamp DESC) WHERE sent_by_user_id IS NOT NULL;
