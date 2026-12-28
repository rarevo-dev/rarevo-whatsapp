-- 087: this month's limit, free replies and charges as Meta reports them, per number. Additive only.
-- Written by services/metaBilling.js
ALTER TABLE coexistence.whatsapp_accounts ADD COLUMN IF NOT EXISTS meta_billing JSONB;
ALTER TABLE coexistence.whatsapp_accounts ADD COLUMN IF NOT EXISTS meta_billing_at TIMESTAMPTZ;
