-- 093: automations stay out of chats that our team started or is talking in. Additive only.
-- The setting of each business, on unless it is switched off.
ALTER TABLE coexistence.businesses ADD COLUMN IF NOT EXISTS quiet_in_team_chats BOOLEAN NOT NULL DEFAULT TRUE;
-- One chat can be set by hand: 'on' = always answer, 'off' = never answer, NULL = follow the setting.
ALTER TABLE coexistence.contacts ADD COLUMN IF NOT EXISTS automation_mode TEXT CHECK (automation_mode IN ('on','off'));
