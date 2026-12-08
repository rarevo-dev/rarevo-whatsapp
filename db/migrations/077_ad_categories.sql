-- 077: a category (contact tag) per Meta ad. Customers who come from the ad get it automatically.
CREATE TABLE IF NOT EXISTS coexistence.ad_categories (
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id()
                REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  ad_id       TEXT NOT NULL,
  tag_id      TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id, ad_id)
);
ALTER TABLE coexistence.ad_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON coexistence.ad_categories;
CREATE POLICY tenant_isolation ON coexistence.ad_categories TO forgechat_tenant
  USING (business_id = coexistence.current_business_id())
  WITH CHECK (business_id = coexistence.current_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.ad_categories TO forgechat_tenant;
