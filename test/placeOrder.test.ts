import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import type pg from 'pg';
import { getOrderStatus } from '../src/orders.ts';
import { mergeLines, orderHash, placeOrder, releaseExpiredReservations } from '../src/placeOrder.ts';
import { freshDatabase } from './helpers.ts';

let db: pg.Pool;
beforeEach(async () => {
  await db?.end();
  db = await freshDatabase();
});
after(async () => { await db.end(); });

const stockOf = async (sku: string) => (await db.query('SELECT stock FROM variants WHERE sku = $1', [sku])).rows[0].stock;

describe('placeOrder', () => {
  it('places an order, takes the stock and can be tracked afterwards', async () => {
    const placed = await placeOrder(db, 'Buyer@Example.com', [{ sku: 'EVERYDAYHOODIE-BLK-M', quantity: 2 }]);
    assert.ok('order' in placed, JSON.stringify(placed));
    assert.equal(placed.order.number, '2001');
    assert.equal(placed.order.status, 'pending');
    assert.equal(placed.order.total, '90.00');
    assert.equal(await stockOf('EVERYDAYHOODIE-BLK-M'), 10);

    const tracked = await getOrderStatus(db, '2001', 'buyer@example.com');
    assert.equal(tracked?.status, 'pending');
    assert.equal(tracked?.total, '90.00');
  });

  it('orders nothing when one item is short, so no partial order is left behind', async () => {
    const placed = await placeOrder(db, 'buyer@example.com', [
      { sku: 'CLASSICTEE-WHT-M', quantity: 1 },
      { sku: 'ZIPHOODIE-GRY-L', quantity: 2 },
    ]);
    assert.ok('error' in placed);
    assert.match(placed.error, /ZIPHOODIE-GRY-L has 1 left, 2 asked/);
    assert.equal(await stockOf('CLASSICTEE-WHT-M'), 25);
    assert.equal(await stockOf('ZIPHOODIE-GRY-L'), 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM orders WHERE status = 'pending'")).rows[0].n, 0);
  });

  it('sells the last item once when two buyers order it at the same moment', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      placeOrder(db, `buyer${i}@example.com`, [{ sku: 'ZIPHOODIE-GRY-L', quantity: 1 }])));
    assert.equal(results.filter((r) => 'order' in r).length, 1);
    assert.equal(results.filter((r) => 'error' in r && /has 0 left/.test(r.error)).length, 9);
    assert.equal(await stockOf('ZIPHOODIE-GRY-L'), 0);
  });

  it('refuses the same order sent twice at once, as a double click or a retried request would', async () => {
    const line = [{ sku: 'CLASSICTEE-WHT-M', quantity: 1 }];
    const results = await Promise.all([placeOrder(db, 'buyer@example.com', line), placeOrder(db, 'BUYER@example.com ', line)]);
    assert.equal(results.filter((r) => 'order' in r).length, 1);
    assert.match((results.find((r) => 'error' in r) as { error: string }).error, /already placed a moment ago as order 2001/);
    assert.equal(await stockOf('CLASSICTEE-WHT-M'), 24);
  });

  it('still accepts a different order from the same visitor', async () => {
    assert.ok('order' in await placeOrder(db, 'buyer@example.com', [{ sku: 'CLASSICTEE-WHT-M', quantity: 1 }]));
    assert.ok('order' in await placeOrder(db, 'buyer@example.com', [{ sku: 'CLASSICTEE-WHT-M', quantity: 2 }]));
  });

  it('answers an unknown SKU without ordering anything', async () => {
    const placed = await placeOrder(db, 'buyer@example.com', [{ sku: 'NOPE-123', quantity: 1 }]);
    assert.ok('error' in placed);
    assert.match(placed.error, /Unknown SKU NOPE-123/);
  });

  it('returns the stock of unpaid orders whose reservation ran out', async () => {
    const placed = await placeOrder(db, 'buyer@example.com', [{ sku: 'POCKETTEE-GRN-L', quantity: 2 }]);
    assert.ok('order' in placed);
    assert.equal(await stockOf('POCKETTEE-GRN-L'), 0);
    await db.query("UPDATE orders SET reserved_until = now() - interval '1 second' WHERE number = $1", [placed.order.number]);

    assert.equal(await releaseExpiredReservations(db), 1);
    assert.equal(await stockOf('POCKETTEE-GRN-L'), 2);
    assert.equal((await getOrderStatus(db, placed.order.number, 'buyer@example.com'))?.status, 'cancelled');
    assert.equal(await releaseExpiredReservations(db), 0);
    assert.equal(await stockOf('POCKETTEE-GRN-L'), 2);
  });
});

describe('order identity', () => {
  it('treats the same items in another order, split lines and SKU case as the same order', () => {
    assert.deepEqual(mergeLines([{ sku: 'b-1', quantity: 1 }, { sku: 'A-1', quantity: 1 }, { sku: 'B-1', quantity: 2 }]),
      [{ sku: 'A-1', quantity: 1 }, { sku: 'B-1', quantity: 3 }]);
    assert.equal(orderHash('X@example.com', [{ sku: 'A-1', quantity: 1 }, { sku: 'B-1', quantity: 1 }]),
      orderHash('x@example.com', [{ sku: 'b-1', quantity: 1 }, { sku: 'a-1', quantity: 1 }]));
  });
});
