-- Every WhatsApp contact is also a lead on the Leads page. The lead keeps the
-- contact's categories (e.g. "Hiring: HIRING") and the date the contact came in,
-- and stays updated whenever the contact's name or categories change.
CREATE OR REPLACE FUNCTION coexistence.sync_lead_from_contact() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(NEW.contact_number, ''), '\D', '', 'g');
  v_name  TEXT := COALESCE(NULLIF(NEW.name, ''), NULLIF(NEW.profile_name, ''));
  v_cat   TEXT;
  v_tags  TEXT[];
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
    INSERT INTO coexistence.leads (business_id, name, phone, enquiry_at, source, category, tags, custom)
    VALUES (NEW.business_id, v_name, v_phone, NEW.created_at, 'WhatsApp', v_cat, v_tags,
            jsonb_build_object('wa_number', NEW.wa_number));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never block saving a contact because the lead copy failed.
  RAISE WARNING 'sync_lead_from_contact: %', SQLERRM;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_contacts_to_leads ON coexistence.contacts;
CREATE TRIGGER trg_contacts_to_leads
  AFTER INSERT OR UPDATE OF tags, name, profile_name ON coexistence.contacts
  FOR EACH ROW EXECUTE FUNCTION coexistence.sync_lead_from_contact();

-- Copy the contacts that already exist.
UPDATE coexistence.contacts SET tags = tags;
