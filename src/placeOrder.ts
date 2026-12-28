import { createHash } from 'node:crypto';
import type pg from 'pg';
import { CURRENCY, formatCents } from './money.ts';

export const DUPLICATE_WINDOW = '1 minute';
export const RESERVATION = '30 minutes';

export interface OrderLine {
  sku: string;
  quantity: number;
}

export interface PlacedOrder {
  number: string;
  status: 'pending';
  reservedUntil: string;
  total: string;
  currency: string;
  items: { sku: string; name: string; size: string; colour: string; quantity: number; price: string }[];
}

export type PlaceOrderResult = { order: PlacedOrder } | { error: string };

export function mergeLines(lines: OrderLine[]): OrderLine[] {
  const bySku = new Map<string, number>();
  for (const { sku, quantity } of lines) {
    const key = sku.trim().toUpperCase();
    bySku.set(key, (bySku.get(key) ?? 0) + quantity);
  }
  return [...bySku].map(([sku, quantity]) => ({ sku, quantity })).sort((a, b) => a.sku.localeCompare(b.sku));
}

export function orderHash(email: string, lines: OrderLine[]): string {
  return createHash('sha256').update(JSON.stringify([email.trim().toLowerCase(), mergeLines(lines)])).digest('hex');
}

export async function releaseExpiredReservations(db: Pick<pg.Pool, 'connect'>): Promise<number> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`
      UPDATE orders SET status = 'cancelled', updated_at = now()
      WHERE status = 'pending' AND reserved_until < now()
      RETURNING id`);
    if (rows.length) {
      await client.query(`
        UPDATE variants v SET stock = v.stock + i.total
        FROM (SELECT variant_id, sum(quantity) AS total FROM order_items WHERE order_id = ANY($1) GROUP BY variant_id) i
        WHERE v.id = i.variant_id`, [rows.map((row) => row.id)]);
    }
    await client.query('COMMIT');
    return rows.length;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function placeOrder(db: Pick<pg.Pool, 'connect'>, email: string, lines: OrderLine[]): Promise<PlaceOrderResult> {
  const merged = mergeLines(lines);
  const normalisedEmail = email.trim().toLowerCase();
  const hash = orderHash(normalisedEmail, merged);

  await releaseExpiredReservations(db);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [normalisedEmail]);

    const duplicate = await client.query(`
      SELECT number FROM orders
      WHERE items_hash = $1 AND status <> 'cancelled' AND created_at > now() - $2::interval`, [hash, DUPLICATE_WINDOW]);
    if (duplicate.rows.length) {
      await client.query('ROLLBACK');
      return { error: `This exact order was already placed a moment ago as order ${duplicate.rows[0].number}. `
        + 'It was not placed again. Ask the visitor whether they really want a second one, and if so to wait a minute.' };
    }

    const { rows: variants } = await client.query(`
      SELECT v.id, v.sku, v.size, v.colour, v.stock, p.name, p.price_cents
      FROM variants v JOIN products p ON p.id = v.product_id
      WHERE v.sku = ANY($1)
      ORDER BY v.id
      FOR UPDATE OF v`, [merged.map((line) => line.sku)]);

    const bySku = new Map(variants.map((row) => [row.sku, row]));
    const unknown = merged.filter((line) => !bySku.has(line.sku)).map((line) => line.sku);
    if (unknown.length) {
      await client.query('ROLLBACK');
      return { error: `Unknown SKU ${unknown.join(', ')}. Take each SKU from get_product.` };
    }
    const short = merged.filter((line) => bySku.get(line.sku).stock < line.quantity);
    if (short.length) {
      await client.query('ROLLBACK');
      return { error: 'Not enough stock, so nothing was ordered: '
        + short.map((line) => `${line.sku} has ${bySku.get(line.sku).stock} left, ${line.quantity} asked`).join('; ') + '.' };
    }

    const { rows: [order] } = await client.query(`
      INSERT INTO orders (number, email, status, items_hash, reserved_until)
      VALUES (nextval('order_number_seq')::text, $1, 'pending', $2, now() + $3::interval)
      RETURNING id, number, reserved_until`, [normalisedEmail, hash, RESERVATION]);

    for (const line of merged) {
      const variant = bySku.get(line.sku);
      await client.query('UPDATE variants SET stock = stock - $1 WHERE id = $2', [line.quantity, variant.id]);
      await client.query('INSERT INTO order_items (order_id, variant_id, quantity, price_cents) VALUES ($1, $2, $3, $4)',
        [order.id, variant.id, line.quantity, variant.price_cents]);
    }
    await client.query('COMMIT');

    const items = merged.map((line) => {
      const variant = bySku.get(line.sku);
      return { sku: line.sku, name: variant.name, size: variant.size, colour: variant.colour, quantity: line.quantity,
        price: formatCents(variant.price_cents) };
    });
    const totalCents = merged.reduce((sum, line) => sum + bySku.get(line.sku).price_cents * line.quantity, 0);
    return { order: { number: order.number, status: 'pending', reservedUntil: order.reserved_until.toISOString(),
      total: formatCents(totalCents), currency: CURRENCY, items } };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
