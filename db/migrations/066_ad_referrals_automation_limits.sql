-- 066: Meta Click-to-WhatsApp ad tracking + indexes for automation run limits / stats.
-- Every inbound message that Meta tags with an ad `referral` is stored here, so the
-- app can count how many people came from each ad (whether or not an automation ran).
CREATE TABLE IF NOT EXISTS coexistence.ad_referrals (
  id             BIGSERIAL PRIMARY KEY,
  business_id    BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                   REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  wa_number      TEXT,
  contact_number TEXT,
  message_id     TEXT UNIQUE,
  source_id      TEXT,          -- Meta ad ID
  source_type    TEXT,          -- ad | post
  source_url     TEXT,
  headline       TEXT,
  body           TEXT,
  media_type     TEXT,
  ctwa_clid      TEXT,
  message_body   TEXT,          -- the (prefilled) text the customer sent
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ad_referrals_business_time ON coexistence.ad_referrals (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_referrals_source ON coexistence.ad_referrals (business_id, source_id);

ALTER TABLE coexistence.ad_referrals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.ad_referrals;
CREATE POLICY tenant_isolation ON coexistence.ad_referrals TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.ad_referrals TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.ad_referrals_id_seq TO forgechat_tenant;

-- Run limits ("once per contact", cooldown, daily cap) and per-automation stats.
CREATE INDEX IF NOT EXISTS idx_executions_limit_lookup
  ON coexistence.automation_executions (automation_id, contact_number, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_history_context_msg
  ON coexistence.chat_history (context_message_id) WHERE context_message_id IS NOT NULL;

-- Keep the optimistic local id after Meta returns the real wamid, so automation
-- steps (which log the local id) can be linked to delivery/read receipts.
ALTER TABLE coexistence.chat_history ADD COLUMN IF NOT EXISTS local_message_id TEXT;
CREATE INDEX IF NOT EXISTS idx_chat_history_local_msg
  ON coexistence.chat_history (local_message_id) WHERE local_message_id IS NOT NULL;

-- Message timeline (processing delay shown in Automations → Live activity / stats).
ALTER TABLE coexistence.chat_history
  ADD COLUMN IF NOT EXISTS sent_at            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS read_at            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed_at          TIMESTAMPTZ,
  -- For incoming messages: what the automations did with it.
  --   replied | no_match | limit | in_flow | duplicate | paused_business
  ADD COLUMN IF NOT EXISTS auto_outcome       TEXT,
  ADD COLUMN IF NOT EXISTS auto_automation_id BIGINT,
  ADD COLUMN IF NOT EXISTS auto_execution_id  BIGINT,
  ADD COLUMN IF NOT EXISTS auto_processed_at  TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_chat_history_auto_outcome
  ON coexistence.chat_history (auto_processed_at DESC) WHERE auto_outcome IS NOT NULL;
