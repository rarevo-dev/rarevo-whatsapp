-- 078: schedule a broadcast for later, sent to everyone in chosen categories (contact tags).
-- The audience is worked out when it is sent, so customers who joined the category since are included.
ALTER TABLE coexistence.broadcasts ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE coexistence.broadcasts ADD COLUMN IF NOT EXISTS audience_tag_ids JSONB;
ALTER TABLE coexistence.broadcasts ADD COLUMN IF NOT EXISTS schedule_error TEXT;

DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'coexistence.broadcasts'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE coexistence.broadcasts DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE coexistence.broadcasts ADD CONSTRAINT broadcasts_status_check
  CHECK (status IN ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'FAILED'));
CREATE INDEX IF NOT EXISTS idx_broadcasts_scheduled ON coexistence.broadcasts (scheduled_at) WHERE status = 'SCHEDULED';
