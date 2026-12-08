-- A tag marked auto-set is given to a contact automatically when their message
-- (or the button they tap) has one of the tag's auto-suggest words.
ALTER TABLE coexistence.tags ADD COLUMN IF NOT EXISTS auto_apply BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE coexistence.tags SET auto_apply = TRUE WHERE id IN ('tag-bags', 'tag-hire', 'tag-mkt');
