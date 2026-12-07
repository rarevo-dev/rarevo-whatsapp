-- 074: maximum number of team members per business, set by the platform admin.
-- NULL = unlimited (existing businesses keep working exactly as before).
-- Counted: active members of the business + pending (unexpired, unrevoked) invites.
-- Additive only.
ALTER TABLE coexistence.businesses
  ADD COLUMN IF NOT EXISTS max_team_members INTEGER;

ALTER TABLE coexistence.businesses DROP CONSTRAINT IF EXISTS businesses_max_team_members_check;
ALTER TABLE coexistence.businesses ADD CONSTRAINT businesses_max_team_members_check
  CHECK (max_team_members IS NULL OR max_team_members >= 1);
