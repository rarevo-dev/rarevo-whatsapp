-- 084: count WhatsApp login codes and set how many are free each month. Additive only.
ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
-- Links a code to its chat message, whose status says whether WhatsApp delivered it.
ALTER TABLE coexistence.otp_codes ADD COLUMN IF NOT EXISTS local_message_id TEXT;
-- free_per_month: NULL = no limit set. at_limit: keep sending and count as extra, or stop.
ALTER TABLE coexistence.otp_connections ADD COLUMN IF NOT EXISTS free_per_month INTEGER CHECK (free_per_month IS NULL OR free_per_month >= 0);
ALTER TABLE coexistence.otp_connections ADD COLUMN IF NOT EXISTS at_limit TEXT NOT NULL DEFAULT 'continue' CHECK (at_limit IN ('continue','stop'));
CREATE INDEX IF NOT EXISTS idx_otp_codes_month ON coexistence.otp_codes (business_id, created_at);
