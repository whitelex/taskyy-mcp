import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TaskyyApiError, TaskyyClient } from '../src/client.js';
import { normalizeApiUrl, parseArgs, redactSecrets } from '../src/config.js';

describe('config & client', () => {
  it('enforces HTTPS for non-localhost URLs and strips /api/mcp suffix', () => {
    assert.equal(normalizeApiUrl('https://api.taskyy.io/api/mcp'), 'https://api.taskyy.io');
    assert.equal(normalizeApiUrl('https://api.taskyy.io/'), 'https://api.taskyy.io');
    assert.equal(normalizeApiUrl('http://localhost:3000/api'), 'http://localhost:3000');
    assert.throws(() => normalizeApiUrl('http://api.taskyy.io'), /HTTPS is required/i);
  });

  it('redacts raw taskyy keys and bearer tokens', () => {
    const secret = 'taskyy_0123456789abcdef0123456789abcdef';
    const text = `Auth failed for ${secret} with Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig`;
    const redacted = redactSecrets(text, [secret]);
    assert.equal(redacted.includes(secret), false);
    assert.equal(redacted.includes('eyJhbGci'), false);
    assert.match(redacted, /\[REDACTED\]/);
  });

  it('sends X-Taskyy-Api-Key and maps Taskyy error codes with remediation', async () => {
    const capturedHeaders: Record<string, string>[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      capturedHeaders.push((init?.headers as Record<string, string>) || {});
      return new Response(
        JSON.stringify({
          ok: false,
          tool: 'task.create',
          error: {
            code: 'CONFIRMATION_REQUIRED',
            message: 'Write tool requires confirm=true in args.',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const client = new TaskyyClient({
      apiUrl: 'https://api.taskyy.io',
      apiKey: 'taskyy_secret_key_value_123456',
      clientName: 'taskyy-mcp/test',
      fetchImpl: mockFetch,
    });

    await assert.rejects(
      () => client.executeTool('task.create', { title: 'Test' }),
      (err: unknown) => {
        assert.ok(err instanceof TaskyyApiError);
        assert.equal(err.code, 'CONFIRMATION_REQUIRED');
        assert.match(err.remediation || '', /confirm: true/i);
        return true;
      }
    );

    assert.equal(capturedHeaders[0]['X-Taskyy-Api-Key'], 'taskyy_secret_key_value_123456');
    assert.equal(capturedHeaders[0]['X-MCP-Client'], 'taskyy-mcp/test');
  });

  it('sends arguments (plus legacy args) on executeTool and parses 429 Retry-After + details', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Rate limit exceeded for mcp_tool_execute.',
          details: { window: 'minute', limit: 40, retryAfterSeconds: 18 },
          error: {
            code: 'RATE_LIMITED',
            message: 'Rate limit exceeded for mcp_tool_execute.',
            details: { window: 'minute', limit: 40, retryAfterSeconds: 18 },
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '18' } }
      );
    };

    const client = new TaskyyClient({
      apiUrl: 'https://api.taskyy.io',
      apiKey: 'taskyy_secret_key_value_123456',
      fetchImpl: mockFetch,
    });

    await assert.rejects(
      () => client.executeTool('client.create', { name: 'Acme', confirm: true }),
      (err: unknown) => {
        assert.ok(err instanceof TaskyyApiError);
        assert.equal(err.statusCode, 429);
        assert.equal(err.code, 'RATE_LIMITED');
        assert.equal(err.retryAfterSeconds, 18);
        assert.deepEqual(err.details, { window: 'minute', limit: 40, retryAfterSeconds: 18 });
        assert.match(err.remediation || '', /Wait 18s/);
        return true;
      }
    );

    assert.deepEqual(capturedBodies[0].arguments, { name: 'Acme', confirm: true });
    assert.deepEqual(capturedBodies[0].args, { name: 'Acme', confirm: true });
  });

  it('retries GET /api/mcp/tools once on 503 but never retries POST executeTool', async () => {
    let getCalls = 0;
    let postCalls = 0;

    const mockFetch: typeof fetch = async (_url, init) => {
      if (init?.method === 'GET') {
        getCalls += 1;
        if (getCalls === 1) {
          return new Response('unavailable', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            tools: [],
            policy: { mcpEnabled: true, allowWriteTools: false, requireToolConfirmation: true, confirmationMode: 'draft_write_confirm' },
            grantedScopes: ['agent:project_manager'],
            keyPrefix: 'taskyy_1234567',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      postCalls += 1;
      return new Response('unavailable', { status: 503 });
    };

    const client = new TaskyyClient({
      apiUrl: 'https://api.taskyy.io',
      apiKey: 'taskyy_1234567890abcdef',
      fetchImpl: mockFetch,
    });

    const list = await client.listTools();
    assert.equal(getCalls, 2);
    assert.equal(list.policy.mcpEnabled, true);

    await assert.rejects(() => client.executeTool('task.create', { title: 'Once' }));
    assert.equal(postCalls, 1);
  });

  it('parses CLI flags and env vars cleanly', () => {
    const cfg = parseArgs(
      ['serve', '--read-only', '--groups', 'crm,invoices', '--transport', 'http', '--port', '4123'],
      { TASKYY_API_KEY: 'taskyy_env_key_12345678' }
    );
    assert.equal(cfg.command, 'serve');
    assert.equal(cfg.readOnly, true);
    assert.equal(cfg.transport, 'http');
    assert.equal(cfg.httpPort, 4123);
    assert.deepEqual(Array.from(cfg.groups).sort(), ['crm', 'invoices']);
  });
});
