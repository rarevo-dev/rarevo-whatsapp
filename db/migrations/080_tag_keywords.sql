-- Words that suggest a contact belongs in a category tag (shown as a suggestion in Chats).
ALTER TABLE coexistence.tags ADD COLUMN IF NOT EXISTS keywords TEXT[] NOT NULL DEFAULT '{}';
UPDATE coexistence.tags SET keywords = ARRAY['bag','bags','handbag','purse','backpack'] WHERE id = 'tag-bags' AND keywords = '{}';
UPDATE coexistence.tags SET keywords = ARRAY['job','jobs','hiring','vacancy','intern','internship','resume','cv','salary','role','apply'] WHERE id = 'tag-hire' AND keywords = '{}';
UPDATE coexistence.tags SET keywords = ARRAY['marketing','promotion','ads','advertising','social media','leads'] WHERE id = 'tag-mkt' AND keywords = '{}';
UPDATE coexistence.tags SET keywords = ARRAY['admission','join','course','enroll','batch','class'] WHERE id = 'tag-4' AND keywords = '{}';
UPDATE coexistence.tags SET keywords = ARRAY['fee','fees','price','cost','payment','discount'] WHERE id = 'tag-3' AND keywords = '{}';
