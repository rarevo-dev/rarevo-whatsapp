-- 086: what Meta itself says about each WhatsApp number (blocked or not, and why). Additive only.
-- meta_status: { level, title, reasons: [{ code, title, fix, link, blocks }] }, written by services/metaStatus.js
ALTER TABLE coexistence.whatsapp_accounts ADD COLUMN IF NOT EXISTS meta_status JSONB;
ALTER TABLE coexistence.whatsapp_accounts ADD COLUMN IF NOT EXISTS meta_checked_at TIMESTAMPTZ;
