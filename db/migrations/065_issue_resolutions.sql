-- 065: "Mark as solved" for the Health & Errors page. Problems themselves are read live from
-- the tables that already record them (failed messages, failed automations, etc.); this table
-- only remembers which of them a person marked solved, so counts show open vs solved.
CREATE TABLE IF NOT EXISTS coexistence.issue_resolutions (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  source       TEXT NOT NULL,          -- number | message | automation | broadcast | template | agent
  source_id    TEXT NOT NULL,          -- id of the row in its own table
  resolved_by  BIGINT,
  note         TEXT,
  resolved_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_issue_resolutions_business ON coexistence.issue_resolutions (business_id);

ALTER TABLE coexistence.issue_resolutions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.issue_resolutions;
CREATE POLICY tenant_isolation ON coexistence.issue_resolutions TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.issue_resolutions TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.issue_resolutions_id_seq TO forgechat_tenant;
