import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type pg from 'pg';
import { createApp } from '../src/app.ts';
import { freshDatabase } from './helpers.ts';

let db: pg.Pool;
let http: Server;
let base: string;

before(async () => {
  db = await freshDatabase();
  http = createApp(db, { requestsPerMinute: 25 }).listen(0);
  await new Promise((resolve) => http.once('listening', resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
after(async () => {
  http.close();
  await db.end();
});

async function connect() {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`)));
  return client;
}

const text = (result: Awaited<ReturnType<Client['callTool']>>) =>
  (result.content as { type: string; text: string }[]).map((part) => part.text).join('\n');

describe('MCP endpoint', () => {
  it('lists five tools, with place_order the only one not read-only', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(),
      ['get_order_status', 'get_product', 'list_filters', 'place_order', 'search_products']);
    for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, tool.name !== 'place_order', tool.name);
    await client.close();
  });

  it('places an order through a tool call and refuses a malformed one', async () => {
    const client = await connect();
    const placed = await client.callTool({ name: 'place_order',
      arguments: { email: 'buyer@example.com', items: [{ sku: 'CANVASTOTE-NAT-ONE', quantity: 1 }] } });
    assert.equal(placed.isError, undefined, text(placed));
    assert.equal(JSON.parse(text(placed)).total, '15.00');

    const tooMany = await client.callTool({ name: 'place_order',
      arguments: { email: 'buyer@example.com', items: [{ sku: 'CANVASTOTE-NAT-ONE', quantity: 500 }] } });
    assert.equal(tooMany.isError, true);
    await client.close();
  });

  it('searches the catalog through a tool call', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'search_products', arguments: { category: 'hoodies', maxPrice: '50' } });
    assert.equal(result.isError, undefined);
    assert.deepEqual(JSON.parse(text(result)).map((p: { slug: string }) => p.slug), ['everyday-hoodie']);
    await client.close();
  });

  it('rejects arguments outside the schema before any query runs', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'get_product', arguments: { slug: "x'; DROP TABLE products; --" } });
    assert.equal(result.isError, true);
    const { rows } = await db.query('SELECT count(*)::int AS n FROM products');
    assert.equal(rows[0].n, 6);
    await client.close();
  });

  it('gives the same answer for a wrong email and a missing order', async () => {
    const client = await connect();
    const wrongEmail = await client.callTool({ name: 'get_order_status', arguments: { orderNumber: '1042', email: 'tunde@example.com' } });
    const missing = await client.callTool({ name: 'get_order_status', arguments: { orderNumber: '9999', email: 'ada@example.com' } });
    assert.equal(wrongEmail.isError, true);
    assert.equal(text(wrongEmail), text(missing));
    await client.close();
  });

  it('answers GET and DELETE with 405, as a stateless server does', async () => {
    for (const method of ['GET', 'DELETE']) {
      const response = await fetch(`${base}/api/mcp`, { method });
      assert.equal(response.status, 405);
      assert.equal(response.headers.get('allow'), 'POST');
    }
  });

  it('slows a burst of requests with 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 30; i++) {
      const response = await fetch(`${base}/api/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'ping' }),
      });
      statuses.push(response.status);
      await response.body?.cancel();
    }
    assert.ok(statuses.includes(429), `expected a 429 among ${statuses.join(',')}`);
  });
});
