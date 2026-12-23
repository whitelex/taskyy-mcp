import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyToolGroup, normalizeToolCatalog, toPublicToolName } from '../src/normalizer.js';
import type { TaskyyToolsResponse } from '../src/client.js';

const SAMPLE_RESPONSE: TaskyyToolsResponse = {
  keyPrefix: 'taskyy_abcdef0',
  grantedScopes: ['agent:project_manager', 'agent:expense_manager'],
  policy: {
    mcpEnabled: true,
    allowWriteTools: true,
    requireToolConfirmation: true,
    confirmationMode: 'draft_write_confirm',
  },
  tools: [
    {
      name: 'task.list',
      description: 'List tasks.',
      requiredScopes: ['agent:project_manager'],
      isWrite: false,
      enabled: true,
      inputSchema: { type: 'object', properties: { status: { type: 'string' } } },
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
    {
      name: 'expense.batch_create',
      description: 'Create reviewed expense batch.',
      requiredScopes: ['agent:expense_manager'],
      isWrite: true,
      enabled: true,
      inputSchema: {
        type: 'object',
        properties: {
          confirm: { type: 'boolean', const: true },
          entries: { type: 'array' },
        },
        required: ['confirm', 'entries'],
      },
    },
    {
      name: 'website.get',
      description: 'Read website.',
      requiredScopes: ['agent:website_read'],
      isWrite: false,
      enabled: false,
      inputSchema: { type: 'object', properties: {} },
    },
  ],
};

describe('normalizer', () => {
  it('converts dotted canonical names to strict MCP underscore names', () => {
    assert.equal(toPublicToolName('expense.account.list'), 'expense_account_list');
    assert.equal(toPublicToolName('property_manager.files.upload.prepare'), 'property_manager_files_upload_prepare');
    assert.equal(toPublicToolName('task.create'), 'task_create');
    assert.match(toPublicToolName('expense.batch_create'), /^[a-zA-Z0-9_-]{1,64}$/);
  });

  it('classifies tools into expected groups', () => {
    assert.equal(classifyToolGroup('task.create'), 'crm');
    assert.equal(classifyToolGroup('client.create'), 'crm');
    assert.equal(classifyToolGroup('client.update'), 'crm');
    assert.equal(classifyToolGroup('client.history'), 'crm');
    assert.equal(classifyToolGroup('lead.update'), 'crm');
    assert.equal(classifyToolGroup('invoice.create_draft'), 'invoices');
    assert.equal(classifyToolGroup('charge.list'), 'invoices');
    assert.equal(classifyToolGroup('expense.list'), 'expenses');
    assert.equal(classifyToolGroup('expense_account.list'), 'expenses');
    assert.equal(classifyToolGroup('expense_account.create'), 'expenses');
    assert.equal(classifyToolGroup('website.get'), 'website');
    assert.equal(classifyToolGroup('property_manager.records.list'), 'property');
    assert.equal(classifyToolGroup('lead_market.list'), 'market');
    assert.equal(classifyToolGroup('mailbox.list_events'), 'mailbox');
  });

  it('filters disabled tools and injects confirm into write tool schemas lacking it', () => {
    const catalog = normalizeToolCatalog(SAMPLE_RESPONSE);
    assert.equal(catalog.tools.length, 3);
    assert.equal(catalog.byPublicName.has('website_get'), false);

    const taskCreate = catalog.byPublicName.get('task_create');
    assert.ok(taskCreate);
    assert.equal(taskCreate.canonicalName, 'task.create');
    assert.equal(taskCreate.annotations.readOnlyHint, false);
    assert.equal(taskCreate.annotations.destructiveHint, true);
    const props = taskCreate.inputSchema.properties as Record<string, unknown>;
    assert.ok(props.confirm, 'confirm should be injected for write tools');

    const expenseCreate = catalog.byPublicName.get('expense_batch_create');
    assert.ok(expenseCreate);
    assert.equal(
      ((expenseCreate.inputSchema.properties as Record<string, Record<string, unknown>>).confirm).const,
      true
    );
  });

  it('enforces readOnly and group filters locally', () => {
    const readOnlyCatalog = normalizeToolCatalog(SAMPLE_RESPONSE, { readOnly: true });
    assert.deepEqual(
      readOnlyCatalog.tools.map((t) => t.publicName),
      ['task_list']
    );

    const expensesOnly = normalizeToolCatalog(SAMPLE_RESPONSE, { groups: new Set(['expenses']) });
    assert.deepEqual(
      expensesOnly.tools.map((t) => t.publicName),
      ['expense_batch_create']
    );
  });
});
