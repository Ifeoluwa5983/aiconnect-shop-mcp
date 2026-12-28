import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { getProduct, listFacets, searchProducts } from '../src/catalog.ts';
import { getOrderStatus } from '../src/orders.ts';
import { freshDatabase } from './helpers.ts';

let db: pg.Pool;
before(async () => { db = await freshDatabase(); });
after(async () => { await db.end(); });

describe('catalog', () => {
  it('lists the filters the catalog actually has', async () => {
    const facets = await listFacets(db);
    assert.deepEqual(facets.categories, ['accessories', 'hoodies', 't-shirts', 'trousers']);
    assert.ok(facets.sizes.includes('M'));
    assert.deepEqual(facets.priceRange, { min: '15.00', max: '65.00' });
  });

  it('finds blue hoodies and reports only the sizes in stock', async () => {
    const found = await searchProducts(db, { category: 'hoodies', colour: 'blue' });
    assert.ok('products' in found);
    assert.equal(found.products.length, 1);
    assert.equal(found.products[0].slug, 'everyday-hoodie');
    assert.deepEqual(found.products[0].inStock, [{ size: 'L', colour: 'blue' }, { size: 'S', colour: 'blue' }]);
  });

  it('accepts filter values in any case', async () => {
    const found = await searchProducts(db, { category: 'Hoodies', size: 'm', colour: 'BLACK' });
    assert.ok('products' in found);
    assert.deepEqual(found.products.map((p) => p.slug), ['everyday-hoodie']);
  });

  it('filters by maximum price in dollars', async () => {
    const found = await searchProducts(db, { category: 't-shirts', maxPrice: 19 });
    assert.ok('products' in found);
    assert.deepEqual(found.products.map((p) => p.slug), ['classic-tee']);
  });

  it('leaves out products with nothing in stock when asked', async () => {
    const found = await searchProducts(db, { category: 'trousers', size: 'L', inStockOnly: true });
    assert.ok('products' in found);
    assert.equal(found.products.length, 0);
  });

  it('answers an unknown filter value with the valid values, so the model can retry', async () => {
    const found = await searchProducts(db, { colour: 'navy' });
    assert.ok('error' in found);
    assert.match(found.error, /Unknown colour "navy"\. Use one of: .*blue/);
  });

  it('treats % and _ in search words literally', async () => {
    const found = await searchProducts(db, { query: '%' });
    assert.ok('products' in found);
    assert.equal(found.products.length, 0);
  });

  it('returns stock per variant for one product', async () => {
    const product = await getProduct(db, 'everyday-hoodie');
    assert.ok(product);
    const medBlue = product.variants.find((v) => v.size === 'M' && v.colour === 'blue');
    assert.equal(medBlue?.stock, 0);
    assert.equal(product.price, '45.00');
  });

  it('returns null for an unknown product', async () => {
    assert.equal(await getProduct(db, 'no-such-thing'), null);
  });
});

describe('orders', () => {
  it('finds an order by number and email, ignoring case and a leading #', async () => {
    const order = await getOrderStatus(db, '#1042', 'ADA@example.com');
    assert.ok(order);
    assert.equal(order.status, 'shipped');
    assert.equal(order.tracking, 'DHL-5540211');
    assert.equal(order.total, '60.00');
    assert.equal(order.items.length, 2);
  });

  it('gives nothing for a real order number with the wrong email', async () => {
    assert.equal(await getOrderStatus(db, '1042', 'tunde@example.com'), null);
  });

  it('gives nothing for an order number that does not exist', async () => {
    assert.equal(await getOrderStatus(db, '9999', 'ada@example.com'), null);
  });
});
