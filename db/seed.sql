INSERT INTO products (slug, name, category, description, price_cents) VALUES
  ('everyday-hoodie', 'Everyday Hoodie', 'hoodies', 'Midweight cotton fleece hoodie with a kangaroo pocket.', 4500),
  ('zip-hoodie', 'Zip Hoodie', 'hoodies', 'Full-zip hoodie in brushed cotton, slightly cropped.', 5200),
  ('classic-tee', 'Classic Tee', 't-shirts', 'Heavyweight 220 gsm cotton t-shirt with a relaxed fit.', 1800),
  ('pocket-tee', 'Pocket Tee', 't-shirts', 'Lightweight cotton t-shirt with a chest pocket.', 2000),
  ('cargo-trousers', 'Cargo Trousers', 'trousers', 'Ripstop cargo trousers with an elastic waist.', 6500),
  ('canvas-tote', 'Canvas Tote', 'accessories', 'Heavy canvas tote bag with an inside pocket.', 1500);

INSERT INTO variants (product_id, sku, size, colour, stock)
SELECT p.id, upper(replace(p.slug, '-', '')) || '-' || v.colour_code || '-' || v.size, v.size, v.colour, v.stock
FROM products p
JOIN (VALUES
  ('everyday-hoodie', 'S', 'blue', 'BLU', 4), ('everyday-hoodie', 'M', 'blue', 'BLU', 0), ('everyday-hoodie', 'L', 'blue', 'BLU', 7),
  ('everyday-hoodie', 'M', 'black', 'BLK', 12), ('everyday-hoodie', 'L', 'black', 'BLK', 3),
  ('zip-hoodie', 'M', 'grey', 'GRY', 6), ('zip-hoodie', 'L', 'grey', 'GRY', 1),
  ('classic-tee', 'S', 'white', 'WHT', 20), ('classic-tee', 'M', 'white', 'WHT', 25), ('classic-tee', 'L', 'white', 'WHT', 0),
  ('classic-tee', 'M', 'black', 'BLK', 9),
  ('pocket-tee', 'M', 'green', 'GRN', 5), ('pocket-tee', 'L', 'green', 'GRN', 2),
  ('cargo-trousers', 'M', 'khaki', 'KHK', 8), ('cargo-trousers', 'L', 'khaki', 'KHK', 0),
  ('canvas-tote', 'ONE', 'natural', 'NAT', 30)
) AS v(slug, size, colour, colour_code, stock) ON v.slug = p.slug;

INSERT INTO orders (number, email, status, carrier, tracking, created_at, updated_at) VALUES
  ('1041', 'ada@example.com', 'delivered', 'DHL', 'DHL-5531920', now() - interval '12 days', now() - interval '8 days'),
  ('1042', 'ada@example.com', 'shipped', 'DHL', 'DHL-5540211', now() - interval '3 days', now() - interval '1 day'),
  ('1043', 'tunde@example.com', 'paid', NULL, NULL, now() - interval '1 day', now() - interval '1 day');

INSERT INTO order_items (order_id, variant_id, quantity, price_cents)
SELECT o.id, v.id, i.quantity, p.price_cents
FROM (VALUES ('1041', 'CLASSICTEE-WHT-M', 2), ('1042', 'EVERYDAYHOODIE-BLK-M', 1), ('1042', 'CANVASTOTE-NAT-ONE', 1),
             ('1043', 'CARGOTROUSERS-KHK-M', 1)) AS i(number, sku, quantity)
JOIN orders o ON o.number = i.number
JOIN variants v ON v.sku = i.sku
JOIN products p ON p.id = v.product_id;
