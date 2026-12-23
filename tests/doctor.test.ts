import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatDoctorReport, runDoctorCheck } from '../src/commands/doctor.js';
import { renderInitSnippet, SUPPORTED_INIT_CLIENTS } from '../src/commands/init.js';
import { parseArgs } from '../src/config.js';

describe('doctor & init commands', () => {
  it('reports missing API key cleanly', async () => {
    const cfg = parseArgs(['doctor'], {});
    const report = await runDoctorCheck(cfg);
    assert.equal(report.ok, false);
    assert.equal(report.error?.code, 'MISSING_API_KEY');
    assert.match(formatDoctorReport(report), /ACTION REQUIRED/);
  });

  it('reports warning when MCP gateway is disabled on the account', async () => {
    const cfg = parseArgs(['doctor'], { TASKYY_API_KEY: 'taskyy_valid_key_12345678' });
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          keyPrefix: 'taskyy_valid_k',
          grantedScopes: ['agent:project_manager'],
          policy: {
            mcpEnabled: false,
            allowWriteTools: false,
            requireToolConfirmation: true,
            confirmationMode: 'draft_write_confirm',
          },
          tools: [
            {
              name: 'task.list',
              description: 'List tasks',
              requiredScopes: ['agent:project_manager'],
              isWrite: false,
              enabled: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const report = await runDoctorCheck(cfg, mockFetch);
    assert.equal(report.ok, false);
    assert.equal(report.mcpEnabled, false);
    assert.equal(report.exposedToolsCount, 1);
    assert.ok(report.warnings.some((w) => /DISABLED/i.test(w)));
  });

  it('renders valid snippets for every supported init client preset', () => {
    for (const client of SUPPORTED_INIT_CLIENTS) {
      const snippet = renderInitSnippet(client);
      assert.ok(snippet.length > 20, `Expected non-empty snippet for ${client}`);
      assert.match(snippet, /YOUR_TASKYY_API_KEY|\$\{input:taskyy-api-key\}/);
    }
  });
});
