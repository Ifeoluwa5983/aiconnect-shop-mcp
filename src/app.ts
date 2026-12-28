import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Queryable } from './db.ts';
import { buildShopServer } from './mcpServer.ts';
import { rateLimit } from './rateLimit.ts';

export function createApp(db: Queryable, { requestsPerMinute = 60 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === '1');

  const limiter = rateLimit({ windowMs: 60_000, max: requestsPerMinute });

  app.post('/api/mcp', limiter, express.json({ limit: '32kb' }), async (request, response) => {
    const server = buildShopServer(db);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    response.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } catch (error) {
      console.error('MCP request failed:', error);
      if (!response.headersSent) response.status(500).json({ error: 'MCP request failed' });
    }
  });

  const methodNotAllowed = (_request: express.Request, response: express.Response) => {
    response.setHeader('Allow', 'POST').status(405).json({ error: 'Method not allowed' });
  };
  app.get('/api/mcp', methodNotAllowed);
  app.delete('/api/mcp', methodNotAllowed);

  app.use(express.static(new URL('../public', import.meta.url).pathname));
  return app;
}
