-- 072: Marketing message categories + ad names.
--
-- message_categories: groups of incoming messages that are worded the same
-- (an ad's pre-filled text, a QR / Instagram / website link message) or that
-- contain chosen keywords. The admin creates and edits them; every incoming
-- message is tagged with the category it matches, and an automation can start
-- when a message of a category arrives.
CREATE TABLE IF NOT EXISTS coexistence.message_categories (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                  REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'marketing'
                  CHECK (kind IN ('marketing', 'enquiry', 'support', 'customer', 'other')),
  color         TEXT NOT NULL DEFAULT '#2563eb',
  match_mode    TEXT NOT NULL DEFAULT 'similar' CHECK (match_mode IN ('similar', 'exact', 'keywords')),
  threshold     NUMERIC(3,2) NOT NULL DEFAULT 0.80 CHECK (threshold BETWEEN 0.50 AND 1.00),
  samples       TEXT[] NOT NULL DEFAULT '{}',   -- example messages (similar / exact wording)
  keywords      TEXT[] NOT NULL DEFAULT '{}',   -- any of these words / phrases also matches
  priority      INT NOT NULL DEFAULT 0,         -- higher wins when two categories match equally
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  automation_id BIGINT REFERENCES coexistence.chatbots(id) ON DELETE SET NULL, -- shown as "linked automation"
  notes         TEXT,
  created_by    BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_message_categories_name ON coexistence.message_categories (business_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_message_categories_business ON coexistence.message_categories (business_id, active);

ALTER TABLE coexistence.message_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.message_categories;
CREATE POLICY tenant_isolation ON coexistence.message_categories TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.message_categories TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.message_categories_id_seq TO forgechat_tenant;

-- Every incoming message remembers the category it matched (NULL = none).
ALTER TABLE coexistence.chat_history ADD COLUMN IF NOT EXISTS category_id BIGINT
  REFERENCES coexistence.message_categories(id) ON DELETE SET NULL;
ALTER TABLE coexistence.chat_history ADD COLUMN IF NOT EXISTS category_score REAL;
CREATE INDEX IF NOT EXISTS idx_chat_history_category
  ON coexistence.chat_history (business_id, category_id, timestamp DESC) WHERE category_id IS NOT NULL;

-- Your own names for Meta ads (Meta often sends no headline, e.g. Status ads).
CREATE TABLE IF NOT EXISTS coexistence.ad_names (
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  source_id   TEXT NOT NULL,
  name        TEXT NOT NULL,
  campaign    TEXT,
  notes       TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, source_id)
);
ALTER TABLE coexistence.ad_names ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.ad_names;
CREATE POLICY tenant_isolation ON coexistence.ad_names TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.ad_names TO forgechat_tenant;

-- Faster "numbers" list (distinct customers + message counts per chat).
CREATE INDEX IF NOT EXISTS idx_chat_history_business_contact
  ON coexistence.chat_history (business_id, contact_number, timestamp DESC);
