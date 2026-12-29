-- 089: Shop. Connects a business's own website or shop to its chats: shop links, orders, UPI payment QR,
-- automatic order messages and offers. Additive only. Nothing is sent until the business sets it up.
CREATE TABLE IF NOT EXISTS coexistence.shop_connections (
  business_id       BIGINT PRIMARY KEY DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  public_id         TEXT NOT NULL UNIQUE,
  enabled           BOOLEAN NOT NULL DEFAULT FALSE, -- the business switches it on in Settings, after the Super Admin approved the option
  ask_address       BOOLEAN NOT NULL DEFAULT TRUE,
  shop_name         TEXT,
  site_url          TEXT,
  country_code      TEXT NOT NULL DEFAULT '91',
  upi_id            TEXT,
  upi_name          TEXT,
  auto_qr           BOOLEAN NOT NULL DEFAULT TRUE,
  messages          JSONB NOT NULL DEFAULT '{}'::jsonb,
  cart_minutes      INTEGER NOT NULL DEFAULT 60 CHECK (cart_minutes BETWEEN 15 AND 1380),
  offers_on         BOOLEAN NOT NULL DEFAULT FALSE,
  offer_template_id BIGINT,
  key_hash          TEXT UNIQUE,
  key_last4         TEXT,
  key_used_at       TIMESTAMPTZ,
  shopify_secret    TEXT,
  woo_secret        TEXT,
  callback_url      TEXT,
  callback_secret   TEXT,
  callback_error    TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- status 'cart' = not ordered yet. payment 'claimed' = the customer says they paid; a person must check.
CREATE TABLE IF NOT EXISTS coexistence.shop_orders (
  id             BIGSERIAL PRIMARY KEY,
  business_id    BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  external_id    TEXT NOT NULL,
  source         TEXT NOT NULL DEFAULT 'api',
  wa_number      TEXT,
  contact_number TEXT,
  name           TEXT,
  items          JSONB NOT NULL DEFAULT '[]'::jsonb,
  amount         NUMERIC(12,2),
  currency       TEXT NOT NULL DEFAULT 'INR',
  status         TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('cart','new','confirmed','packed','shipped','delivered','cancelled')),
  payment        TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment IN ('unpaid','claimed','paid','cod','refunded')),
  pay_token      TEXT NOT NULL UNIQUE,
  payment_url    TEXT,
  checkout_url   TEXT,
  tracking_url   TEXT,
  proof_message_id TEXT,
  address        TEXT,
  awaiting       TEXT,
  paid_by        BIGINT,
  paid_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_shop_orders_list ON coexistence.shop_orders (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shop_orders_contact ON coexistence.shop_orders (business_id, contact_number, created_at DESC);

-- Products the business adds itself. The photo is a link; no file is stored here.
CREATE TABLE IF NOT EXISTS coexistence.shop_products (
  id          BIGSERIAL PRIMARY KEY,
  business_id BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  sku         TEXT,
  name        TEXT NOT NULL,
  description TEXT,
  price       NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  image_url   TEXT,
  page_url    TEXT,
  in_stock    BOOLEAN NOT NULL DEFAULT TRUE,
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, sku)
);

-- One row for each automatic message, so nobody gets the same one twice.
CREATE TABLE IF NOT EXISTS coexistence.shop_messages (
  id               BIGSERIAL PRIMARY KEY,
  business_id      BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  ref              TEXT NOT NULL,
  event            TEXT NOT NULL,
  contact_number   TEXT,
  status           TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','sent','skipped','failed')),
  note             TEXT,
  local_message_id TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, ref, event)
);
CREATE INDEX IF NOT EXISTS idx_shop_messages_contact ON coexistence.shop_messages (business_id, contact_number, event, created_at DESC);

-- A private link for one customer: the website gets the token, never the phone number.
CREATE TABLE IF NOT EXISTS coexistence.shop_links (
  token          TEXT PRIMARY KEY,
  business_id    BIGINT NOT NULL DEFAULT coexistence.current_business_id() REFERENCES coexistence.businesses(id) ON DELETE CASCADE,
  wa_number      TEXT,
  contact_number TEXT NOT NULL,
  path           TEXT,
  clicks         INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_shop_links_created ON coexistence.shop_links (business_id, created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shop_connections','shop_orders','shop_messages','shop_links','shop_products'] LOOP
    EXECUTE format('ALTER TABLE coexistence.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON coexistence.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON coexistence.%I TO forgechat_tenant
      USING (business_id = coexistence.current_business_id())
      WITH CHECK (business_id = coexistence.current_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON coexistence.%I TO forgechat_tenant', t);
  END LOOP;
END $$;
GRANT USAGE, SELECT ON SEQUENCE coexistence.shop_orders_id_seq, coexistence.shop_messages_id_seq, coexistence.shop_products_id_seq TO forgechat_tenant;
