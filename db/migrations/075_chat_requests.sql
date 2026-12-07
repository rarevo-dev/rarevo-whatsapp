-- 075: chat requests ("someone needs a human").
-- When the bot/automation hands a conversation to the team, one request is
-- offered to every eligible team member at once. The first to accept gets the
-- chat (atomic UPDATE ... WHERE status = 'pending'); everyone else sees it
-- disappear. Additive only.
CREATE TABLE IF NOT EXISTS coexistence.chat_requests (
  id              BIGSERIAL PRIMARY KEY,
  business_id     BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                    REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  wa_number       TEXT NOT NULL,
  contact_number  TEXT NOT NULL,
  contact_name    TEXT,
  reason          TEXT,
  source          TEXT NOT NULL DEFAULT 'agent',      -- agent | keyword | automation | manual
  candidate_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb, -- empty = everyone who can reply to chats
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','accepted','cancelled','expired')),
  accepted_by     BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  accepted_at     TIMESTAMPTZ,
  closed_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one open request per conversation.
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_requests_pending
  ON coexistence.chat_requests (business_id, wa_number, contact_number) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_chat_requests_business_status
  ON coexistence.chat_requests (business_id, status, created_at DESC);

ALTER TABLE coexistence.chat_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.chat_requests;
CREATE POLICY tenant_isolation ON coexistence.chat_requests TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.chat_requests TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.chat_requests_id_seq TO forgechat_tenant;
