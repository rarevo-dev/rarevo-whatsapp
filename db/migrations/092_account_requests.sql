-- 092: requests for a new business account, sent from the home page or added by Rarevo's own team. Additive only.
-- new -> contacted (our team is guiding them) -> ready (the super admin is told) -> approved | rejected.
-- Only the super admin approves: approving creates the business with the options chosen for it.
CREATE TABLE IF NOT EXISTS coexistence.account_requests (
  id            BIGSERIAL PRIMARY KEY,
  business_name TEXT NOT NULL,
  contact_name  TEXT NOT NULL,
  phone         TEXT NOT NULL,
  email         TEXT NOT NULL,
  category      TEXT,
  industry      TEXT,
  website       TEXT,
  number_status TEXT NOT NULL DEFAULT 'unsure' CHECK (number_status IN ('new','app','api','unsure')),
  message       TEXT,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','ready','approved','rejected')),
  note          TEXT, -- for our team only
  source        TEXT NOT NULL DEFAULT 'website' CHECK (source IN ('website','team')),
  created_by    BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  handled_by    BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  business_id   BIGINT REFERENCES coexistence.businesses(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_account_requests_status ON coexistence.account_requests (status, created_at DESC);
-- It belongs to Rarevo, not to a business: code that runs inside a business can never read it.
ALTER TABLE coexistence.account_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON coexistence.account_requests FROM forgechat_tenant;
