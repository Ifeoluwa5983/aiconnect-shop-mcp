DROP TABLE IF EXISTS order_items, orders, variants, products CASCADE;
DROP SEQUENCE IF EXISTS order_number_seq;

CREATE TABLE products (
  id          serial PRIMARY KEY,
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  category    text NOT NULL,
  description text NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents > 0)
);

CREATE TABLE variants (
  id         serial PRIMARY KEY,
  product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku        text NOT NULL UNIQUE,
  size       text NOT NULL,
  colour     text NOT NULL,
  stock      integer NOT NULL CHECK (stock >= 0),
  UNIQUE (product_id, size, colour)
);

CREATE TABLE orders (
  id         serial PRIMARY KEY,
  number     text NOT NULL UNIQUE,
  email      text NOT NULL,
  status     text NOT NULL CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled')),
  carrier    text,
  tracking   text,
  items_hash text,
  reserved_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE order_number_seq START 2001;

CREATE TABLE order_items (
  order_id    integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  variant_id  integer NOT NULL REFERENCES variants(id),
  quantity    integer NOT NULL CHECK (quantity > 0),
  price_cents integer NOT NULL,
  PRIMARY KEY (order_id, variant_id)
);

CREATE INDEX orders_email_idx ON orders (lower(email));
CREATE INDEX orders_reserved_idx ON orders (reserved_until) WHERE status = 'pending';
CREATE INDEX variants_product_idx ON variants (product_id);
