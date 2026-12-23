import type { ToolGroup } from './config.js';
import type { TaskyyMcpPolicy, TaskyyToolDefinition, TaskyyToolsResponse } from './client.js';

export interface NormalizedTool {
  publicName: string;
  canonicalName: string;
  group: ToolGroup;
  description: string;
  requiredScopes: string[];
  isWrite: boolean;
  openWorldHint: boolean;
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    openWorldHint: boolean;
  };
}

export interface NormalizeOptions {
  readOnly?: boolean;
  groups?: Set<string>;
  allowTools?: Set<string>;
  denyTools?: Set<string>;
}

export interface NormalizedCatalog {
  tools: NormalizedTool[];
  byPublicName: Map<string, NormalizedTool>;
  byCanonicalName: Map<string, NormalizedTool>;
  policy: TaskyyMcpPolicy;
  grantedScopes: string[];
  keyPrefix: string;
  totalDiscovered: number;
  totalEnabledByScope: number;
}

export function toPublicToolName(canonicalName: string): string {
  const sanitized = String(canonicalName || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return sanitized.slice(0, 64);
}

export function classifyToolGroup(canonicalName: string): ToolGroup {
  const name = String(canonicalName || '').trim().toLowerCase();
  if (name.startsWith('website.')) return 'website';
  if (name.startsWith('property_manager.')) return 'property';
  if (name.startsWith('lead_market.')) return 'market';
  if (name.startsWith('expense.') || name.startsWith('expense_account.')) return 'expenses';
  if (name.startsWith('invoice.') || name.startsWith('charge.')) return 'invoices';
  if (name.startsWith('mailbox.')) return 'mailbox';
  if (
    name.startsWith('client.') ||
    name.startsWith('lead.') ||
    name.startsWith('task.') ||
    name.startsWith('calendar.') ||
    name.startsWith('sms.') ||
    name.startsWith('user.')
  ) {
    return 'crm';
  }
  return 'other';
}

function buildInputSchema(
  rawSchema: Record<string, unknown> | undefined,
  isWrite: boolean,
  requireToolConfirmation: boolean
): Record<string, unknown> {
  const base: Record<string, unknown> =
    rawSchema && typeof rawSchema === 'object'
      ? (structuredClone(rawSchema) as Record<string, unknown>)
      : { type: 'object', properties: {} };

  if (base.type !== 'object') {
    base.type = 'object';
  }
  if (!base.properties || typeof base.properties !== 'object' || Array.isArray(base.properties)) {
    base.properties = {};
  }

  const properties = base.properties as Record<string, unknown>;
  if (isWrite && !Object.prototype.hasOwnProperty.call(properties, 'confirm')) {
    properties.confirm = {
      type: 'boolean',
      description: requireToolConfirmation
        ? 'Required by account policy: set to true only after the user confirms this write action.'
        : 'Optional write confirmation flag (set to true when required by account policy).',
    };
  }

  return base;
}

function enrichDescription(tool: TaskyyToolDefinition, policy: TaskyyMcpPolicy): string {
  const base = String(tool.description || '').trim();
  const hints: string[] = [];

  if (tool.isWrite && policy.requireToolConfirmation && !/confirm\s*=\s*true/i.test(base)) {
    hints.push('Requires confirm=true after explicit user confirmation.');
  }
  if (tool.isWrite && !policy.allowWriteTools) {
    hints.push('Currently blocked because "Allow write tools" is off in Taskyy Developer Page.');
  }

  return hints.length > 0 ? `${base} ${hints.join(' ')}`.trim() : base;
}

export function normalizeToolCatalog(
  response: TaskyyToolsResponse,
  options: NormalizeOptions = {}
): NormalizedCatalog {
  const readOnly = Boolean(options.readOnly);
  const groups = options.groups && options.groups.size > 0 ? options.groups : null;
  const allowTools = options.allowTools && options.allowTools.size > 0 ? options.allowTools : null;
  const denyTools = options.denyTools && options.denyTools.size > 0 ? options.denyTools : null;

  const enabledTools = response.tools.filter((tool) => tool.enabled !== false);
  const normalized: NormalizedTool[] = [];
  const byPublicName = new Map<string, NormalizedTool>();
  const byCanonicalName = new Map<string, NormalizedTool>();

  for (const tool of enabledTools) {
    const publicName = toPublicToolName(tool.name);
    if (!publicName) continue;
    if (readOnly && tool.isWrite) continue;

    const group = classifyToolGroup(tool.name);
    if (groups && !groups.has(group)) continue;

    const canonicalLower = tool.name.toLowerCase();
    const publicLower = publicName.toLowerCase();
    if (allowTools && !allowTools.has(canonicalLower) && !allowTools.has(publicLower)) continue;
    if (denyTools && (denyTools.has(canonicalLower) || denyTools.has(publicLower))) continue;

    const entry: NormalizedTool = {
      publicName,
      canonicalName: tool.name,
      group,
      description: enrichDescription(tool, response.policy),
      requiredScopes: Array.isArray(tool.requiredScopes) ? tool.requiredScopes : [],
      isWrite: Boolean(tool.isWrite),
      openWorldHint: Boolean(tool.openWorldHint),
      inputSchema: buildInputSchema(
        tool.inputSchema,
        Boolean(tool.isWrite),
        response.policy.requireToolConfirmation
      ),
      annotations: {
        title: publicName,
        readOnlyHint: !tool.isWrite,
        destructiveHint: Boolean(tool.isWrite),
        openWorldHint: Boolean(tool.openWorldHint),
      },
    };

    normalized.push(entry);
    byPublicName.set(publicName, entry);
    byCanonicalName.set(tool.name, entry);
  }

  return {
    tools: normalized,
    byPublicName,
    byCanonicalName,
    policy: response.policy,
    grantedScopes: response.grantedScopes,
    keyPrefix: response.keyPrefix,
    totalDiscovered: response.tools.length,
    totalEnabledByScope: enabledTools.length,
  };
}
