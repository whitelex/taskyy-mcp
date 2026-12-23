import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { PACKAGE_NAME, PACKAGE_VERSION, redactSecrets, type TaskyyConfig } from '../config.js';
import { createTaskyyServer } from '../server.js';

function extractRequestApiKey(req: IncomingMessage, fallbackApiKey: string): string {
  const headerKey = req.headers['x-taskyy-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }

  return fallbackApiKey;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 2 * 1024 * 1024;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new Error('Request payload exceeds 2 MB limit.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
}

export interface StartedHttpServer {
  server: http.Server;
  url: string;
  close: () => Promise<void>;
}

export async function startHttpServer(
  config: TaskyyConfig,
  fetchImpl?: typeof fetch
): Promise<StartedHttpServer> {
  const httpServer = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          server: PACKAGE_NAME,
          version: PACKAGE_VERSION,
          apiUrl: config.apiUrl,
        })
      );
      return;
    }

    if (urlPath !== '/mcp' && urlPath !== '/') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found. Use POST /mcp or GET /health.' }));
      return;
    }

    if (req.method === 'GET' || req.method === 'DELETE') {
      res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Method not allowed. Use POST /mcp.' },
          id: null,
        })
      );
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' });
      res.end();
      return;
    }

    const effectiveApiKey = extractRequestApiKey(req, config.apiKey);
    if (!effectiveApiKey) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: 'Missing Taskyy API key. Supply X-Taskyy-Api-Key, Authorization: Bearer <key>, or TASKYY_API_KEY.',
          },
        })
      );
      return;
    }

    let parsedBody: unknown;
    try {
      parsedBody = await readJsonBody(req);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Invalid JSON request body.' },
        })
      );
      return;
    }

    const mcpServer = createTaskyyServer({
      config: { ...config, apiKey: effectiveApiKey },
      fetchImpl,
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      void transport.close().catch(() => {});
      void mcpServer.close().catch(() => {});
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (error) {
      if (!res.headersSent) {
        const message = redactSecrets(error instanceof Error ? error.message : String(error), [
          effectiveApiKey,
        ]);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32603, message },
          })
        );
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(config.httpPort, config.httpHost, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const address = httpServer.address();
  const actualPort = typeof address === 'object' && address ? address.port : config.httpPort;
  const hostDisplay = config.httpHost === '0.0.0.0' ? '127.0.0.1' : config.httpHost;
  const url = `http://${hostDisplay}:${actualPort}/mcp`;

  return {
    server: httpServer,
    url,
    close: () =>
      new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
