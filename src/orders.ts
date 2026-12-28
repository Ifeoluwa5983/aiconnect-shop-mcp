import type { Queryable } from './db.ts';
import { CURRENCY, formatCents } from './money.ts';

export interface OrderStatus {
  number: string;
  status: string;
  placedAt: string;
  updatedAt: string;
  carrier: string | null;
  tracking: string | null;
  total: string;
  currency: string;
  items: { name: string; size: string; colour: string; quantity: number }[];
}

export async function getOrderStatus(db: Queryable, number: string, email: string): Promise<OrderStatus | null> {
  const { rows } = await db.query(`
    SELECT o.number, o.status, o.created_at, o.updated_at, o.carrier, o.tracking,
           sum(i.price_cents * i.quantity)::int AS total_cents,
           json_agg(json_build_object('name', p.name, 'size', v.size, 'colour', v.colour, 'quantity', i.quantity)
                    ORDER BY p.name) AS items
    FROM orders o
    JOIN order_items i ON i.order_id = o.id
    JOIN variants v ON v.id = i.variant_id
    JOIN products p ON p.id = v.product_id
    WHERE o.number = $1 AND lower(o.email) = lower($2)
    GROUP BY o.id`, [number.trim().replace(/^#/, ''), email.trim()]);
  const row = rows[0];
  if (!row) return null;
  return {
    number: row.number,
    status: row.status,
    placedAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    carrier: row.carrier,
    tracking: row.tracking,
    total: formatCents(row.total_cents),
    currency: CURRENCY,
    items: row.items,
  };
}
