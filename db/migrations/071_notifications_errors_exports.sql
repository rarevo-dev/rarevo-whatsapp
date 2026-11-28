-- 071: notifications, stored error log, message-usage alerts, background exports,
--      customer notes, broadcast retry. Additive only.

-- ── Notifications (per user; business_id NULL = platform-level) ─────────────────
CREATE TABLE IF NOT EXISTS coexistence.notifications (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  user_id     BIGINT NOT NULL REFERENCES coexistence.forgecrm_users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,                 -- storage | usage | lead_assigned | handoff | whatsapp | automation | export | error | email
  severity    TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  title       TEXT NOT NULL,
  body        TEXT,
  link        TEXT,                          -- app page, e.g. "leads" or "customer/919876543210"
  dedupe_key  TEXT,                          -- same key for the same user is stored once
  read_at     TIMESTAMPTZ,
  emailed_at  TIMESTAMPTZ,
  email_error TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedupe ON coexistence.notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user ON coexistence.notifications (user_id, read_at, created_at DESC);

ALTER TABLE coexistence.forgecrm_users ADD COLUMN IF NOT EXISTS email_notifications BOOLEAN NOT NULL DEFAULT TRUE;

-- ── Stored error log for problems no other table records ────────────────────────
CREATE TABLE IF NOT EXISTS coexistence.system_error_logs (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  source      TEXT NOT NULL,                 -- api | webhook | follow_up | email | export | scheduler | import
  message     TEXT NOT NULL,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  fingerprint TEXT NOT NULL,                 -- same problem → one row with a count
  count       INT NOT NULL DEFAULT 1,
  first_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_system_errors_fp ON coexistence.system_error_logs (COALESCE(business_id, 0), fingerprint);
CREATE INDEX IF NOT EXISTS idx_system_errors_biz ON coexistence.system_error_logs (business_id, last_at DESC);

-- ── Message-usage alerts: one row per business, period and level (sent once) ─────
CREATE TABLE IF NOT EXISTS coexistence.usage_alerts (
  business_id BIGINT NOT NULL REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  period_key  TEXT NOT NULL,                 -- daily:2026-11-28 | monthly:2026-11
  level       INT NOT NULL,                  -- 70 | 85 | 95 | 100
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, period_key, level)
);
ALTER TABLE coexistence.businesses ADD COLUMN IF NOT EXISTS usage_warn_pcts INT[] NOT NULL DEFAULT '{70,85,95,100}';

-- ── Background exports ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coexistence.export_jobs (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  user_id     BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL,                 -- records | contacts | leads | report
  params      JSONB NOT NULL DEFAULT '{}'::jsonb,
  format      TEXT NOT NULL DEFAULT 'xlsx' CHECK (format IN ('xlsx','csv')),
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  progress    INT NOT NULL DEFAULT 0,        -- 0..100
  rows        INT,
  filename    TEXT,
  mime        TEXT,
  size_bytes  BIGINT,
  file        BYTEA,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at  TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  expires_at  TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days'
);
CREATE INDEX IF NOT EXISTS idx_export_jobs_biz ON coexistence.export_jobs (business_id, created_at DESC);
ALTER TABLE coexistence.export_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.export_jobs;
CREATE POLICY tenant_isolation ON coexistence.export_jobs TO forgechat_tenant
  USING (business_id = coexistence.current_business_id()) WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.export_jobs TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.export_jobs_id_seq TO forgechat_tenant;

-- ── Customer notes (timeline on the customer page) ───────────────────────────────
CREATE TABLE IF NOT EXISTS coexistence.customer_notes (
  id             BIGSERIAL PRIMARY KEY,
  business_id    BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  contact_number TEXT NOT NULL,
  body           TEXT NOT NULL,
  created_by     BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_customer_notes ON coexistence.customer_notes (business_id, contact_number, created_at DESC);
ALTER TABLE coexistence.customer_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.customer_notes;
CREATE POLICY tenant_isolation ON coexistence.customer_notes TO forgechat_tenant
  USING (business_id = coexistence.current_business_id()) WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.customer_notes TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.customer_notes_id_seq TO forgechat_tenant;

-- ── Broadcast retry: an old failed row that was re-sent keeps its history ─────────
ALTER TABLE coexistence.broadcast_logs ADD COLUMN IF NOT EXISTS retried_at TIMESTAMPTZ;
ALTER TABLE coexistence.broadcast_logs ADD COLUMN IF NOT EXISTS retry_of BIGINT;
