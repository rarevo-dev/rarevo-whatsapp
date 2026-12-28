-- 088: leads that came from a Meta ad say so, and new ads get a category by themselves. Additive only.
-- auto = Rarevo chose the category from the ad's own words; tag_id '' = a person chose "No category".
ALTER TABLE coexistence.ad_categories ADD COLUMN IF NOT EXISTS auto BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_ad_referrals_contact ON coexistence.ad_referrals (business_id, contact_number, created_at);

-- Same as 079, plus: a contact whose first message came from an ad is saved with the source "Meta ads".
CREATE OR REPLACE FUNCTION coexistence.sync_lead_from_contact() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(NEW.contact_number, ''), '\D', '', 'g');
  v_name  TEXT := COALESCE(NULLIF(NEW.name, ''), NULLIF(NEW.profile_name, ''));
  v_cat   TEXT;
  v_tags  TEXT[];
  v_ad    BOOLEAN;
BEGIN
  IF v_phone = '' THEN RETURN NEW; END IF;
  SELECT string_agg(COALESCE(c.name || ': ', '') || (t->>'name'), ', ' ORDER BY c.name),
         COALESCE(array_agg(t->>'name') FILTER (WHERE t->>'name' IS NOT NULL), '{}')
    INTO v_cat, v_tags
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.tags) = 'array' THEN NEW.tags ELSE '[]'::jsonb END) t
    LEFT JOIN coexistence.categories c ON c.id = t->>'category_id';
  v_tags := COALESCE(v_tags, '{}');
  UPDATE coexistence.leads
     SET category = v_cat, tags = v_tags, name = COALESCE(NULLIF(name, ''), v_name), updated_at = NOW()
   WHERE business_id = NEW.business_id AND phone = v_phone;
  IF NOT FOUND THEN
    SELECT EXISTS (SELECT 1 FROM coexistence.ad_referrals r WHERE r.business_id = NEW.business_id AND r.contact_number = v_phone
                      AND r.created_at < COALESCE(NEW.created_at, NOW()) + INTERVAL '1 day') INTO v_ad;
    INSERT INTO coexistence.leads (business_id, name, phone, enquiry_at, source, category, tags, custom)
    VALUES (NEW.business_id, v_name, v_phone, NEW.created_at, CASE WHEN v_ad THEN 'Meta ads' ELSE 'WhatsApp' END, v_cat, v_tags,
            jsonb_build_object('wa_number', NEW.wa_number));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sync_lead_from_contact: %', SQLERRM;
  RETURN NEW;
END $$;

-- Leads saved as "WhatsApp" whose enquiry began with an ad. The old source is kept in custom.
UPDATE coexistence.leads l SET source = 'Meta ads', custom = COALESCE(l.custom, '{}'::jsonb) || '{"source_before":"WhatsApp"}'::jsonb
 WHERE l.source = 'WhatsApp' AND EXISTS (
   SELECT 1 FROM coexistence.ad_referrals r WHERE r.business_id = l.business_id AND r.contact_number = l.phone
      AND r.created_at < COALESCE(l.enquiry_at, l.created_at) + INTERVAL '1 day');
