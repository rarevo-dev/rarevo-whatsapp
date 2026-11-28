-- 067: Per-business storage management.
--
-- * businesses.storage_limit_bytes  — allocation set by the Super Admin (default 5 GB).
-- * storage_files                   — one row per stored file (exact bytes), the ledger
--                                     that usage is summed from. Kept in step by triggers on
--                                     the tables that own files, inside the same transaction,
--                                     so a file is counted once, re-counted on replacement and
--                                     dropped on delete; failed uploads never insert a row.
-- * Reconciliation (backend/src/services/storage.js) rebuilds the ledger from the owning
--   tables and checks the real objects (Postgres bytes / files on disk).
-- Additive only: no existing table or row is removed.

ALTER TABLE coexistence.businesses
  ADD COLUMN IF NOT EXISTS storage_limit_bytes BIGINT NOT NULL DEFAULT 5368709120,
  ADD COLUMN IF NOT EXISTS storage_warn_pcts   INT[]  NOT NULL DEFAULT '{80,90}',
  ADD COLUMN IF NOT EXISTS storage_reconciled_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS coexistence.storage_files (
  id           BIGSERIAL PRIMARY KEY,
  business_id  BIGINT NOT NULL REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  source       TEXT   NOT NULL,   -- media_library | whatsapp | import | export | attachment | other
  source_ref   TEXT   NOT NULL,   -- id of the row in the owning table
  category     TEXT   NOT NULL,   -- excel | csv | pdf | image | video | audio | document | other
  filename     TEXT,
  mime_type    TEXT,
  size_bytes   BIGINT NOT NULL CHECK (size_bytes >= 0),
  location     TEXT,              -- postgres:<object_key> | disk:<path>
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source, source_ref)
);
CREATE INDEX IF NOT EXISTS idx_storage_files_business ON coexistence.storage_files (business_id, category);
CREATE INDEX IF NOT EXISTS idx_storage_files_size ON coexistence.storage_files (business_id, size_bytes DESC);
CREATE INDEX IF NOT EXISTS idx_storage_files_recent ON coexistence.storage_files (business_id, created_at DESC);

ALTER TABLE coexistence.storage_files ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.storage_files;
CREATE POLICY tenant_isolation ON coexistence.storage_files TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.storage_files TO forgechat_tenant;
GRANT USAGE, SELECT ON SEQUENCE coexistence.storage_files_id_seq TO forgechat_tenant;

-- File category from MIME type / file name.
CREATE OR REPLACE FUNCTION coexistence.storage_category(mime TEXT, fname TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN lower(coalesce(fname,'')) ~ '\.(xlsx|xls|xlsm)$' OR mime ILIKE '%spreadsheet%' OR mime ILIKE '%ms-excel%' THEN 'excel'
    WHEN lower(coalesce(fname,'')) ~ '\.(csv|tsv)$' OR mime ILIKE 'text/csv%' OR mime ILIKE '%tab-separated%' THEN 'csv'
    WHEN lower(coalesce(fname,'')) ~ '\.pdf$' OR mime ILIKE 'application/pdf%' THEN 'pdf'
    WHEN mime ILIKE 'image/%' THEN 'image'
    WHEN mime ILIKE 'video/%' THEN 'video'
    WHEN mime ILIKE 'audio/%' THEN 'audio'
    WHEN mime ILIKE 'application/%' OR mime ILIKE 'text/%' THEN 'document'
    ELSE 'other' END
$$;

-- Ledger write helpers. SECURITY DEFINER so they work from any session role; the
-- business_id always comes from the owning row, never from the caller.
CREATE OR REPLACE FUNCTION coexistence.storage_upsert(p_business BIGINT, p_source TEXT, p_ref TEXT,
  p_fname TEXT, p_mime TEXT, p_size BIGINT, p_location TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = coexistence, public AS $$
BEGIN
  IF p_business IS NULL OR p_size IS NULL OR p_size < 0 THEN RETURN; END IF;
  INSERT INTO coexistence.storage_files (business_id, source, source_ref, category, filename, mime_type, size_bytes, location)
  VALUES (p_business, p_source, p_ref, coexistence.storage_category(p_mime, p_fname), p_fname, p_mime, p_size, p_location)
  ON CONFLICT (source, source_ref) DO UPDATE SET
    business_id = EXCLUDED.business_id, category = EXCLUDED.category, filename = EXCLUDED.filename,
    mime_type = EXCLUDED.mime_type, size_bytes = EXCLUDED.size_bytes, location = EXCLUDED.location, updated_at = NOW();
END $$;

CREATE OR REPLACE FUNCTION coexistence.storage_remove(p_source TEXT, p_ref TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = coexistence, public AS $$
  DELETE FROM coexistence.storage_files WHERE source = p_source AND source_ref = p_ref;
$$;

-- Media Library (bytes in media_objects). Soft delete (deleted_at) frees the space.
CREATE OR REPLACE FUNCTION coexistence.trg_storage_media_library() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = coexistence, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM coexistence.storage_remove('media_library', OLD.id::text); RETURN OLD;
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    PERFORM coexistence.storage_remove('media_library', NEW.id::text);
  ELSE
    PERFORM coexistence.storage_upsert(NEW.business_id, 'media_library', NEW.id::text, NEW.original_name,
      NEW.mime_type, NEW.size_bytes, 'postgres:' || NEW.storage_key);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS storage_media_library ON coexistence.media_library;
CREATE TRIGGER storage_media_library AFTER INSERT OR UPDATE OR DELETE ON coexistence.media_library
  FOR EACH ROW EXECUTE FUNCTION coexistence.trg_storage_media_library();

-- WhatsApp media saved to disk (incoming downloads and outgoing uploads).
CREATE OR REPLACE FUNCTION coexistence.trg_storage_chat_media() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = coexistence, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM coexistence.storage_remove('whatsapp', OLD.id::text); RETURN OLD;
  END IF;
  IF NEW.media_storage_path IS NOT NULL AND coalesce(NEW.media_size_bytes, 0) > 0 THEN
    PERFORM coexistence.storage_upsert(NEW.business_id, 'whatsapp', NEW.id::text,
      coalesce(NEW.media_filename, NEW.message_id), NEW.media_mime_type, NEW.media_size_bytes, 'disk:' || NEW.media_storage_path);
  ELSIF TG_OP = 'UPDATE' AND OLD.media_storage_path IS NOT NULL THEN
    PERFORM coexistence.storage_remove('whatsapp', NEW.id::text);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS storage_chat_media ON coexistence.chat_history;
CREATE TRIGGER storage_chat_media
  AFTER INSERT OR DELETE OR UPDATE OF media_storage_path, media_size_bytes ON coexistence.chat_history
  FOR EACH ROW EXECUTE FUNCTION coexistence.trg_storage_chat_media();

-- Backfill what is already stored.
INSERT INTO coexistence.storage_files (business_id, source, source_ref, category, filename, mime_type, size_bytes, location)
SELECT business_id, 'media_library', id::text, coexistence.storage_category(mime_type, original_name), original_name, mime_type, size_bytes, 'postgres:' || storage_key
  FROM coexistence.media_library WHERE deleted_at IS NULL AND size_bytes IS NOT NULL
ON CONFLICT (source, source_ref) DO NOTHING;
INSERT INTO coexistence.storage_files (business_id, source, source_ref, category, filename, mime_type, size_bytes, location)
SELECT business_id, 'whatsapp', id::text, coexistence.storage_category(media_mime_type, media_filename),
       coalesce(media_filename, message_id), media_mime_type, media_size_bytes, 'disk:' || media_storage_path
  FROM coexistence.chat_history WHERE media_storage_path IS NOT NULL AND coalesce(media_size_bytes, 0) > 0
ON CONFLICT (source, source_ref) DO NOTHING;
