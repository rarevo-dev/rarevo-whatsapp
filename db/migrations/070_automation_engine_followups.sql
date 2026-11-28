-- 070: Full automation execution (timed delays, retries, versions) + follow-up sequences + opt-out.
-- Additive only.

-- A paused run either waits for the customer's reply ('reply', existing behaviour) or for a
-- time ('delay'). Timed runs are resumed by the scheduler when resume_at passes.
ALTER TABLE coexistence.automation_executions
  ADD COLUMN IF NOT EXISTS pause_kind  TEXT,          -- reply | delay
  ADD COLUMN IF NOT EXISTS resume_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS context     JSONB,         -- variables saved by API/AI steps, for resume/retry
  ADD COLUMN IF NOT EXISTS version     INT,
  ADD COLUMN IF NOT EXISTS parent_execution_id BIGINT,
  ADD COLUMN IF NOT EXISTS retry_of    BIGINT;
CREATE INDEX IF NOT EXISTS idx_executions_due_delay
  ON coexistence.automation_executions (resume_at) WHERE status = 'paused' AND pause_kind = 'delay';
ALTER TABLE coexistence.automation_execution_steps ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 1;

-- Every saved version of an automation.
CREATE TABLE IF NOT EXISTS coexistence.automation_versions (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  automation_id BIGINT NOT NULL REFERENCES coexistence.chatbots(id) ON DELETE CASCADE,
  version       INT NOT NULL,
  config        JSONB NOT NULL,
  note          TEXT,
  saved_by      BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (automation_id, version)
);
ALTER TABLE coexistence.chatbots ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

-- Opt-out: a customer who sends STOP (or is unsubscribed by an action) gets no follow-ups/marketing.
ALTER TABLE coexistence.contacts
  ADD COLUMN IF NOT EXISTS opted_out    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS opted_out_at TIMESTAMPTZ;

-- Follow-up sequences.
CREATE TABLE IF NOT EXISTS coexistence.follow_up_sequences (
  id              BIGSERIAL PRIMARY KEY,
  business_id     BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  trigger         TEXT NOT NULL DEFAULT 'manual' CHECK (trigger IN ('manual','lead_created')),
  trigger_sources TEXT[] NOT NULL DEFAULT '{}',   -- only leads from these sources (empty = any)
  steps           JSONB NOT NULL DEFAULT '[]'::jsonb,
                  -- [{ delayValue, delayUnit: minutes|hours|days, template?, language?, text?, onlyIfStatus?: [..] }]
  stop_on_reply   BOOLEAN NOT NULL DEFAULT TRUE,
  stop_on_status  TEXT[] NOT NULL DEFAULT '{won,lost}',
  working_hours   JSONB NOT NULL DEFAULT '{"enabled":true,"start":"09:00","end":"19:00","days":[1,2,3,4,5,6]}'::jsonb,
  created_by      BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS coexistence.follow_up_enrollments (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  sequence_id   BIGINT NOT NULL REFERENCES coexistence.follow_up_sequences(id) ON DELETE CASCADE,
  lead_id       BIGINT REFERENCES coexistence.leads(id) ON DELETE CASCADE,
  phone         TEXT NOT NULL,
  name          TEXT,
  step_index    INT NOT NULL DEFAULT 0,            -- next step to send
  next_run_at   TIMESTAMPTZ,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','stopped','failed')),
  stop_reason   TEXT,
  history       JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{step, at, result, messageId?, error?}]
  attempts      INT NOT NULL DEFAULT 0,
  enrolled_by   BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_follow_up_active ON coexistence.follow_up_enrollments (sequence_id, phone) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_follow_up_due ON coexistence.follow_up_enrollments (next_run_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_follow_up_phone ON coexistence.follow_up_enrollments (business_id, phone) WHERE status = 'active';

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['automation_versions','follow_up_sequences','follow_up_enrollments'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant
                      USING (business_id = coexistence.current_business_id())
                      WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE coexistence.%I TO forgechat_tenant', t || '_id_seq');
  END LOOP;
END $$;

-- Version 1 for every existing automation, so history starts from today's config.
INSERT INTO coexistence.automation_versions (business_id, automation_id, version, config, note)
SELECT business_id, id, 1, config, 'Initial version (migration 070)' FROM coexistence.chatbots
ON CONFLICT (automation_id, version) DO NOTHING;
