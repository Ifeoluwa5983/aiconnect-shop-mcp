import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Queryable } from './db.ts';
import { getProduct, listFacets, searchProducts } from './catalog.ts';
import { getOrderStatus } from './orders.ts';
import { placeOrder } from './placeOrder.ts';

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const json = (value: unknown): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const toolError = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] });

export function buildShopServer(db: Queryable): McpServer {
  const server = new McpServer({ name: 'aiconnect-shop', version: '0.1.0' });

  server.registerTool('list_filters', {
    title: 'Categories, sizes and colours',
    description: 'The values search_products accepts for category, size and colour, and the price range. '
      + 'Call it before filtering when you are unsure of the exact words the shop uses.',
    inputSchema: {},
    annotations: READ_ONLY,
  }, async () => json(await listFacets(db)));

  server.registerTool('search_products', {
    title: 'Search products',
    description: 'Find products by words, category, size, colour and maximum price. Each result lists the size '
      + 'and colour combinations in stock. With no arguments it lists the catalog. Returns at most 10 products.',
    inputSchema: {
      query: z.string().max(80).optional().describe('Words from the product name or description, such as "hoodie".'),
      category: z.string().max(40).optional().describe('A category from list_filters, such as "hoodies".'),
      size: z.string().max(10).optional().describe('A size from list_filters, such as "M".'),
      colour: z.string().max(20).optional().describe('A colour from list_filters, such as "blue".'),
      maxPrice: z.coerce.number().positive().max(100000).optional().describe('The most the visitor will pay, in USD, such as 50.'),
      inStockOnly: z.boolean().optional().describe('true to leave out products with no stock in the chosen size and colour.'),
    },
    annotations: READ_ONLY,
  }, async (args) => {
    const found = await searchProducts(db, args);
    return 'error' in found ? toolError(found.error) : json(found.products);
  });

  server.registerTool('get_product', {
    title: 'Product details and stock',
    description: 'The description, price and stock of each size and colour of one product, by the slug '
      + 'search_products returned. Use it to answer whether a given size and colour is in stock.',
    inputSchema: {
      slug: z.string().regex(/^[a-z0-9-]{1,60}$/).describe('The product slug, such as "everyday-hoodie".'),
    },
    annotations: READ_ONLY,
  }, async ({ slug }) => {
    const product = await getProduct(db, slug);
    return product ? json(product) : toolError(`No product has the slug "${slug}". Search the catalog for its slug.`);
  });

  server.registerTool('get_order_status', {
    title: 'Track an order',
    description: 'The status, carrier, tracking number and items of an order. The visitor must give both the '
      + 'order number and the email address the order was placed with; ask for whichever is missing. '
      + 'Never guess either one.',
    inputSchema: {
      orderNumber: z.string().regex(/^#?\d{1,10}$/).describe('The order number, such as "1042".'),
      email: z.email().max(254).describe('The email address the order was placed with.'),
    },
    annotations: READ_ONLY,
  }, async ({ orderNumber, email }) => {
    const order = await getOrderStatus(db, orderNumber, email);
    return order ? json(order) : toolError('No order matches that order number and email address together. Ask the visitor to check both.');
  });

  server.registerTool('place_order', {
    title: 'Place an order',
    description: 'Places an order for the visitor and reserves the stock for 30 minutes while they pay. '
      + 'Before calling it, check each item with get_product, take its exact SKU from there, and tell the visitor '
      + 'the items, sizes, colours, quantities and total. Use the email address the visitor gives; never guess it. '
      + 'The visitor approves each order on a card before it runs.',
    inputSchema: {
      email: z.email().max(254).describe('The email address for the order confirmation, as the visitor gave it.'),
      items: z.array(z.object({
        sku: z.string().regex(/^[A-Za-z0-9-]{3,40}$/).describe('The SKU from get_product, such as "EVERYDAYHOODIE-BLK-M".'),
        quantity: z.coerce.number().int().min(1).max(10).describe('How many, from 1 to 10.'),
      })).min(1).max(10).describe('The items of the order, one per SKU.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ email, items }) => {
    const placed = await placeOrder(db, email, items);
    return 'error' in placed ? toolError(placed.error) : json(placed.order);
  });

  return server;
}
