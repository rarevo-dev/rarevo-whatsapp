-- 069: Leads, file imports (history + error reports) and website lead forms.
-- Additive only.

CREATE TABLE IF NOT EXISTS coexistence.leads (
  id               BIGSERIAL PRIMARY KEY,
  business_id      BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  name             TEXT,
  phone            TEXT,                 -- digits with country code, e.g. 919876543210
  email            TEXT,
  enquiry_at       TIMESTAMPTZ,          -- ORIGINAL enquiry date/time (never the import time)
  enquiry_raw      TEXT,                 -- the date/time exactly as written in the source
  source           TEXT,                 -- Instagram, Website, Walk-in, Google Ads, ...
  category         TEXT,
  product          TEXT,
  requirement      TEXT,
  status           TEXT NOT NULL DEFAULT 'new'
                     CHECK (status IN ('new','contacted','qualified','proposal','won','lost')),
  assigned_user_id BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  tags             TEXT[] NOT NULL DEFAULT '{}',
  notes            TEXT,
  custom           JSONB NOT NULL DEFAULT '{}'::jsonb,
  import_id        BIGINT,
  form_id          BIGINT,
  created_by       BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_leads_business_phone ON coexistence.leads (business_id, phone);
CREATE INDEX IF NOT EXISTS idx_leads_business_enquiry ON coexistence.leads (business_id, enquiry_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_leads_business_status ON coexistence.leads (business_id, status);
CREATE INDEX IF NOT EXISTS idx_leads_assigned ON coexistence.leads (business_id, assigned_user_id);

CREATE TABLE IF NOT EXISTS coexistence.imports (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  target        TEXT NOT NULL DEFAULT 'leads',
  filename      TEXT NOT NULL,
  file_type     TEXT,
  size_bytes    BIGINT NOT NULL DEFAULT 0,
  storage_key   TEXT,                   -- bytes kept in media_objects (counted in storage)
  headers       JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_count     INT NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded','completed','failed','cancelled')),
  mapping       JSONB,
  options       JSONB,
  created       INT NOT NULL DEFAULT 0,
  updated       INT NOT NULL DEFAULT 0,
  merged        INT NOT NULL DEFAULT 0,
  skipped       INT NOT NULL DEFAULT 0,
  rejected      INT NOT NULL DEFAULT 0,
  issues        JSONB NOT NULL DEFAULT '[]'::jsonb,   -- rejected/skipped rows with reasons (error report)
  error_message TEXT,
  created_by    BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_imports_business ON coexistence.imports (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS coexistence.lead_forms (
  id               BIGSERIAL PRIMARY KEY,
  business_id      BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  public_id        TEXT NOT NULL UNIQUE,         -- used in the form URL
  secret_hash      TEXT NOT NULL,                -- sha256 of the server-to-server key
  allowed_origins  TEXT[] NOT NULL DEFAULT '{}', -- websites allowed to post from a browser
  default_source   TEXT NOT NULL DEFAULT 'Website',
  dedupe_hours     INT NOT NULL DEFAULT 24,
  assign_mode      TEXT NOT NULL DEFAULT 'none' CHECK (assign_mode IN ('none','user','round_robin')),
  assign_user_id   BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  assign_roles     TEXT[] NOT NULL DEFAULT '{sales_agent,support_agent}',
  rr_cursor        INT NOT NULL DEFAULT 0,
  welcome_template TEXT,                         -- approved WhatsApp template name (optional)
  welcome_language TEXT NOT NULL DEFAULT 'en',
  daily_limit      INT NOT NULL DEFAULT 1000,
  active           BOOLEAN NOT NULL DEFAULT TRUE,
  submissions      INT NOT NULL DEFAULT 0,
  last_submit_at   TIMESTAMPTZ,
  created_by       BIGINT REFERENCES coexistence.forgecrm_users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_forms_business ON coexistence.lead_forms (business_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','imports','lead_forms'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant
                      USING (business_id = coexistence.current_business_id())
                      WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE coexistence.%I TO forgechat_tenant', t || '_id_seq');
  END LOOP;
END $$;

-- Import files are counted in the business's storage (category excel/csv, source import).
CREATE OR REPLACE FUNCTION coexistence.trg_storage_imports() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = coexistence, public AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.storage_key IS NULL THEN
    PERFORM coexistence.storage_remove('import', COALESCE(OLD.id, NEW.id)::text);
    RETURN COALESCE(NEW, OLD);
  END IF;
  PERFORM coexistence.storage_upsert(NEW.business_id, 'import', NEW.id::text, NEW.filename,
    CASE NEW.file_type WHEN 'xlsx' THEN 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                       WHEN 'tsv' THEN 'text/tab-separated-values' ELSE 'text/csv' END,
    NEW.size_bytes, 'postgres:' || NEW.storage_key);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS storage_imports ON coexistence.imports;
CREATE TRIGGER storage_imports AFTER INSERT OR DELETE OR UPDATE OF storage_key, size_bytes ON coexistence.imports
  FOR EACH ROW EXECUTE FUNCTION coexistence.trg_storage_imports();

-- New permissions are added to the role presets in code (leads.*, imports.run, forms.manage).
