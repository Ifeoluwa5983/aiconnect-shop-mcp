import type { Queryable } from './db.ts';
import { CURRENCY, formatCents, parsePrice } from './money.ts';

export const MAX_RESULTS = 10;

export interface Facets {
  categories: string[];
  sizes: string[];
  colours: string[];
  currency: string;
  priceRange: { min: string; max: string };
}

export async function listFacets(db: Queryable): Promise<Facets> {
  const { rows } = await db.query(`
    SELECT
      (SELECT array_agg(DISTINCT category ORDER BY category) FROM products) AS categories,
      (SELECT array_agg(DISTINCT size ORDER BY size) FROM variants) AS sizes,
      (SELECT array_agg(DISTINCT colour ORDER BY colour) FROM variants) AS colours,
      (SELECT min(price_cents) FROM products) AS min_cents,
      (SELECT max(price_cents) FROM products) AS max_cents`);
  const row = rows[0];
  return {
    categories: row.categories ?? [],
    sizes: row.sizes ?? [],
    colours: row.colours ?? [],
    currency: CURRENCY,
    priceRange: { min: formatCents(row.min_cents ?? 0), max: formatCents(row.max_cents ?? 0) },
  };
}

export interface SearchInput {
  query?: string;
  category?: string;
  size?: string;
  colour?: string;
  maxPrice?: number;
  inStockOnly?: boolean;
}

export interface ProductSummary {
  slug: string;
  name: string;
  category: string;
  price: string;
  currency: string;
  inStock: { size: string; colour: string }[];
}

export async function searchProducts(db: Queryable, input: SearchInput): Promise<{ products: ProductSummary[] } | { error: string }> {
  const facets = await listFacets(db);
  for (const [field, allowed] of [['category', facets.categories], ['size', facets.sizes], ['colour', facets.colours]] as const) {
    const value = input[field];
    if (value !== undefined && !allowed.includes(value.toLowerCase()) && !allowed.includes(value.toUpperCase())) {
      return { error: `Unknown ${field} "${value}". Use one of: ${allowed.join(', ')}.` };
    }
  }

  const params: unknown[] = [];
  const where: string[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (input.query) add(`(p.name ILIKE '%' || ? || '%' OR p.description ILIKE '%' || ? || '%')`, input.query.replace(/[\\%_]/g, (c) => `\\${c}`));
  if (input.category) add('p.category = lower(?)', input.category);
  if (input.size) add('upper(v.size) = upper(?)', input.size);
  if (input.colour) add('v.colour = lower(?)', input.colour);
  if (input.maxPrice !== undefined) add('p.price_cents <= ?', parsePrice(input.maxPrice));
  if (input.inStockOnly) where.push('v.stock > 0');

  const { rows } = await db.query(`
    SELECT p.slug, p.name, p.category, p.price_cents,
           coalesce(json_agg(json_build_object('size', v.size, 'colour', v.colour) ORDER BY v.colour, v.size)
                    FILTER (WHERE v.stock > 0), '[]') AS in_stock
    FROM products p
    JOIN variants v ON v.product_id = p.id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    GROUP BY p.id
    ORDER BY p.name
    LIMIT ${MAX_RESULTS}`, params);

  return {
    products: rows.map((row) => ({
      slug: row.slug,
      name: row.name,
      category: row.category,
      price: formatCents(row.price_cents),
      currency: CURRENCY,
      inStock: row.in_stock,
    })),
  };
}

export interface ProductDetails {
  slug: string;
  name: string;
  category: string;
  description: string;
  price: string;
  currency: string;
  variants: { sku: string; size: string; colour: string; stock: number }[];
}

export async function getProduct(db: Queryable, slug: string): Promise<ProductDetails | null> {
  const { rows } = await db.query(`
    SELECT p.slug, p.name, p.category, p.description, p.price_cents,
           json_agg(json_build_object('sku', v.sku, 'size', v.size, 'colour', v.colour, 'stock', v.stock)
                    ORDER BY v.colour, v.size) AS variants
    FROM products p
    JOIN variants v ON v.product_id = p.id
    WHERE p.slug = $1
    GROUP BY p.id`, [slug]);
  const row = rows[0];
  if (!row) return null;
  return {
    slug: row.slug,
    name: row.name,
    category: row.category,
    description: row.description,
    price: formatCents(row.price_cents),
    currency: CURRENCY,
    variants: row.variants,
  };
}
