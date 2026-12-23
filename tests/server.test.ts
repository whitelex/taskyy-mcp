import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createTaskyyServer, CONNECTION_STATUS_TOOL_NAME } from '../src/server.js';
import { startHttpServer } from '../src/transports/http.js';
import { parseArgs } from '../src/config.js';

function createMockTaskyyFetch() {
  const executedCalls: Array<{ toolName: string; args: Record<string, unknown>; apiKey: string }> = [];

  const mockFetch: typeof fetch = async (url, init) => {
    const urlStr = String(url);
    const headers = (init?.headers as Record<string, string>) || {};
    const apiKey = headers['X-Taskyy-Api-Key'] || '';

    if (apiKey !== 'taskyy_valid_secret_key_999999') {
      return new Response(JSON.stringify({ message: 'Invalid or revoked credentials.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (urlStr.endsWith('/api/mcp/tools')) {
      return new Response(
        JSON.stringify({
          keyPrefix: 'taskyy_valid_s',
          grantedScopes: ['agent:project_manager', 'agent:expense_manager'],
          policy: {
            mcpEnabled: true,
            allowWriteTools: true,
            requireToolConfirmation: true,
            confirmationMode: 'draft_write_confirm',
          },
          tools: [
            {
              name: 'expense.list',
              description: 'List expenses.',
              requiredScopes: ['agent:expense_manager'],
              isWrite: false,
              enabled: true,
              inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } },
            },
            {
              name: 'task.create',
              description: 'Create a task.',
              requiredScopes: ['agent:project_manager'],
              isWrite: true,
              enabled: true,
              inputSchema: {
                type: 'object',
                properties: { title: { type: 'string' } },
                required: ['title'],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.endsWith('/api/mcp/execute')) {
      const body = JSON.parse(String(init?.body || '{}')) as {
        toolName: string;
        args: Record<string, unknown>;
      };
      executedCalls.push({ toolName: body.toolName, args: body.args, apiKey });

      if (body.toolName === 'expense.list') {
        return new Response(
          JSON.stringify({
            ok: true,
            tool: 'expense.list',
            result: { expenses: [{ id: 'exp1', amount: 42.5, description: 'Timber' }], count: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (body.toolName === 'task.create') {
        if (body.args?.confirm !== true) {
          return new Response(
            JSON.stringify({
              ok: false,
              tool: 'task.create',
              error: { code: 'CONFIRMATION_REQUIRED', message: 'Write tool requires confirm=true in args.' },
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            tool: 'task.create',
            result: { task: { id: 't1', title: body.args.title, status: 'pending' } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  };

  return { mockFetch, executedCalls };
}

describe('MCP server end-to-end', () => {
  it('discovers normalized tools, executes calls, serves resources & prompts, and never leaks raw key', async () => {
    const { mockFetch, executedCalls } = createMockTaskyyFetch();
    const config = parseArgs([], { TASKYY_API_KEY: 'taskyy_valid_secret_key_999999' });
    const server = createTaskyyServer({ config, fetchImpl: mockFetch });
    const client = new Client({ name: 'test-client', version: '1.0.0' });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name);
      assert.deepEqual(names, [CONNECTION_STATUS_TOOL_NAME, 'expense_list', 'task_create']);

      // Confirm schema injected on task_create
      const taskCreateSchema = listed.tools.find((t) => t.name === 'task_create')?.inputSchema as {
        properties?: Record<string, unknown>;
      };
      assert.ok(taskCreateSchema?.properties?.confirm);

      // Connection status never leaks full key
      const statusResult = await client.callTool({ name: CONNECTION_STATUS_TOOL_NAME, arguments: {} });
      const statusText = (statusResult.content as Array<{ text: string }>)[0].text;
      assert.equal(statusText.includes('taskyy_valid_secret_key_999999'), false);
      assert.match(statusText, /taskyy_valid_s/);

      // Dotted canonical mapping on execute
      const expenseResult = await client.callTool({ name: 'expense_list', arguments: { limit: 10 } });
      assert.equal(expenseResult.isError, false);
      assert.equal(executedCalls[0].toolName, 'expense.list');

      // Missing confirm returns isError with remediation
      const unconfirmed = await client.callTool({ name: 'task_create', arguments: { title: 'Order glass' } });
      assert.equal(unconfirmed.isError, true);
      assert.match((unconfirmed.content as Array<{ text: string }>)[0].text, /CONFIRMATION_REQUIRED/);

      // Confirmed write succeeds
      const confirmed = await client.callTool({
        name: 'task_create',
        arguments: { title: 'Order glass', confirm: true },
      });
      assert.equal(confirmed.isError, false);

      // Resources & prompts
      const resources = await client.listResources();
      assert.equal(resources.resources.length, 2);
      const workflows = await client.readResource({ uri: 'taskyy://workflows' });
      assert.match((workflows.contents[0] as { text: string }).text, /charge_list/);

      const prompts = await client.listPrompts();
      assert.ok(prompts.prompts.some((p) => p.name === 'draft-invoice'));
      const prompt = await client.getPrompt({
        name: 'draft-invoice',
        arguments: { clientName: 'Acme Homes', workSummary: 'Install 4 windows' },
      });
      assert.match((prompt.messages[0].content as { text: string }).text, /Acme Homes/);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('serves Streamable HTTP transport with per-request API key auth and health endpoint', async () => {
    const { mockFetch } = createMockTaskyyFetch();
    const config = parseArgs(['--transport', 'http'], {});
    const httpCfg = { ...config, httpPort: 0 };
    const started = await startHttpServer(httpCfg, mockFetch);

    try {
      const baseOrigin = new URL(started.url).origin;

      const healthRes = await fetch(`${baseOrigin}/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as { status: string };
      assert.equal(healthJson.status, 'ok');

      // GET /mcp returns 405
      const getMcp = await fetch(started.url, { method: 'GET' });
      assert.equal(getMcp.status, 405);

      // Missing key returns 401
      const noKeyRes = await fetch(started.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      assert.equal(noKeyRes.status, 401);

      // Valid per-request key returns tools/list
      const toolsRes = await fetch(started.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'X-Taskyy-Api-Key': 'taskyy_valid_secret_key_999999',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      assert.equal(toolsRes.status, 200);
      const rpcJson = (await toolsRes.json()) as { result: { tools: Array<{ name: string }> } };
      assert.deepEqual(
        rpcJson.result.tools.map((t) => t.name),
        [CONNECTION_STATUS_TOOL_NAME, 'expense_list', 'task_create']
      );
    } finally {
      await started.close();
    }
  });
});
