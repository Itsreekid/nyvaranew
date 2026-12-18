-- TEST-ONLY base schema for the isolated local database.
-- INFERRED from the columns the application code references (docs/ai/NYVARA_AI_AUDIT.md §2).
-- It is NOT the production DDL (which lives outside the repository). The incremental
-- repository migrations (scripts/001…003, 010) are applied on top of it by the test runner.
-- Difference from production: products.embedding is text here (pgvector is unavailable in the test PG).

CREATE TABLE categories (
  id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text
);

CREATE TABLE products (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title                   text,
  description             text,
  price                   numeric(12,3),
  final_price             numeric(12,3),
  cost_price              numeric(12,3),
  stock                   integer,
  discount                numeric,
  badge                   text,
  features                text,
  specs                   jsonb,
  rating                  numeric,
  review_count            integer,
  image_url               text,
  created_at              timestamptz DEFAULT now(),
  category_id             uuid REFERENCES categories(id),
  gender                  text,
  brand                   text,
  google_product_category text,
  color_options           jsonb,
  quantity_breaks         jsonb,
  is_active               boolean DEFAULT true,
  allow_unlimited_stock   boolean DEFAULT false,
  custom_label_0          text,
  embedding               text
);

CREATE TABLE product_images (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES products(id) ON DELETE CASCADE,
  image_url  text,
  sort_order integer DEFAULT 0
);

CREATE TABLE orders (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name        text,
  customer_email       text,
  phone                text,
  city                 text,
  postal_code          text,
  country              text,
  address              text,
  total_price          numeric(12,3),
  status               text,
  created_at           timestamptz DEFAULT now(),
  archived             boolean DEFAULT false,
  call_status          text DEFAULT 'pending',
  private_note         text,
  cosmos_barcode       text,
  cosmos_label_url     text,
  cosmos_label_pdf_url text,
  cosmos_status        text,
  last_synced_at       timestamptz
);

CREATE TABLE order_items (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id             uuid REFERENCES orders(id) ON DELETE CASCADE,
  product_id           uuid REFERENCES products(id),
  quantity             integer,
  quantity_break_price numeric(12,3),
  selected_color_name  text,
  selected_color_hex1  text,
  selected_color_hex2  text
);

CREATE TABLE admin_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username      text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL,
  full_name     text,
  created_at    timestamptz DEFAULT now()
);

CREATE TABLE wishlist_items (
  device_id  text NOT NULL,
  product_id uuid NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (device_id, product_id)
);

CREATE TABLE product_daily_stats (
  product_id   uuid NOT NULL,
  date         date NOT NULL DEFAULT current_date,
  views_count  integer DEFAULT 0,
  carts_count  integer DEFAULT 0,
  orders_count integer DEFAULT 0,
  PRIMARY KEY (product_id, date)
);

CREATE FUNCTION increment_product_stat(p_product_id uuid, p_event text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO product_daily_stats (product_id, date, views_count, carts_count, orders_count)
  VALUES (p_product_id, current_date,
          (p_event = 'view')::int, (p_event = 'cart')::int, (p_event = 'order')::int)
  ON CONFLICT (product_id, date) DO UPDATE SET
    views_count  = product_daily_stats.views_count  + (p_event = 'view')::int,
    carts_count  = product_daily_stats.carts_count  + (p_event = 'cart')::int,
    orders_count = product_daily_stats.orders_count + (p_event = 'order')::int;
END $$;
