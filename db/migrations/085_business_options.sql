-- 085: options (menu pages) the Super Admin approves for each business. Additive only.
-- NULL = nothing chosen yet, so the business keeps everything its people's roles allow (all existing businesses).
ALTER TABLE coexistence.businesses ADD COLUMN IF NOT EXISTS features JSONB;
-- New businesses start with a basic set. Keep in step with DEFAULT_FEATURES in backend/src/features.js.
ALTER TABLE coexistence.businesses ALTER COLUMN features SET DEFAULT '["home","chats","contacts","leads","submissions","reports"]'::jsonb;
