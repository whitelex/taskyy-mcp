import { TaskyyApiError, TaskyyClient } from '../client.js';
import { maskApiKey, type TaskyyConfig } from '../config.js';
import { normalizeToolCatalog } from '../normalizer.js';

export interface DoctorReport {
  ok: boolean;
  apiUrl: string;
  keyPrefix: string;
  mcpEnabled: boolean;
  allowWriteTools: boolean;
  requireToolConfirmation: boolean;
  confirmationMode: string;
  localReadOnly: boolean;
  grantedScopes: string[];
  exposedToolsCount: number;
  toolsByGroup: Record<string, number>;
  warnings: string[];
  error?: {
    code: string;
    message: string;
    remediation?: string;
  };
}

export async function runDoctorCheck(
  config: TaskyyConfig,
  fetchImpl?: typeof fetch
): Promise<DoctorReport> {
  if (!config.apiKey) {
    return {
      ok: false,
      apiUrl: config.apiUrl,
      keyPrefix: '(not set)',
      mcpEnabled: false,
      allowWriteTools: false,
      requireToolConfirmation: true,
      confirmationMode: 'unknown',
      localReadOnly: config.readOnly,
      grantedScopes: [],
      exposedToolsCount: 0,
      toolsByGroup: {},
      warnings: [],
      error: {
        code: 'MISSING_API_KEY',
        message: 'TASKYY_API_KEY environment variable is not set.',
        remediation:
          'Generate an Agent API key in Taskyy -> Developer Page -> Agent API Access and set TASKYY_API_KEY.',
      },
    };
  }

  const client = new TaskyyClient({
    apiUrl: config.apiUrl,
    apiKey: config.apiKey,
    timeoutMs: config.timeoutMs,
    clientName: config.clientName,
    fetchImpl,
  });

  try {
    const response = await client.listTools();
    const catalog = normalizeToolCatalog(response, {
      readOnly: config.readOnly,
      groups: config.groups,
      allowTools: config.allowTools,
      denyTools: config.denyTools,
    });

    const toolsByGroup: Record<string, number> = {};
    for (const tool of catalog.tools) {
      toolsByGroup[tool.group] = (toolsByGroup[tool.group] || 0) + 1;
    }

    const warnings: string[] = [];
    if (!catalog.policy.mcpEnabled) {
      warnings.push(
        'MCP Gateway is currently DISABLED for this Taskyy account. Enable it in Taskyy -> Developer Page -> MCP Gateway.'
      );
    }
    if (catalog.grantedScopes.length === 0) {
      warnings.push('This API key has no scopes assigned. Update key scopes in Taskyy -> Developer Page.');
    }
    if (!catalog.policy.allowWriteTools && !config.readOnly) {
      warnings.push('Account write policy is read-only ("Allow write tools" is off). Write tools will be rejected until enabled.');
    }

    return {
      ok: catalog.policy.mcpEnabled,
      apiUrl: config.apiUrl,
      keyPrefix: catalog.keyPrefix || maskApiKey(config.apiKey),
      mcpEnabled: catalog.policy.mcpEnabled,
      allowWriteTools: catalog.policy.allowWriteTools,
      requireToolConfirmation: catalog.policy.requireToolConfirmation,
      confirmationMode: catalog.policy.confirmationMode,
      localReadOnly: config.readOnly,
      grantedScopes: catalog.grantedScopes,
      exposedToolsCount: catalog.tools.length,
      toolsByGroup,
      warnings,
    };
  } catch (error) {
    const apiErr =
      error instanceof TaskyyApiError
        ? error
        : new TaskyyApiError(error instanceof Error ? error.message : String(error), 500, 'UNKNOWN_ERROR');

    return {
      ok: false,
      apiUrl: config.apiUrl,
      keyPrefix: maskApiKey(config.apiKey),
      mcpEnabled: false,
      allowWriteTools: false,
      requireToolConfirmation: true,
      confirmationMode: 'unknown',
      localReadOnly: config.readOnly,
      grantedScopes: [],
      exposedToolsCount: 0,
      toolsByGroup: {},
      warnings: [],
      error: {
        code: apiErr.code,
        message: apiErr.message,
        remediation: apiErr.remediation,
      },
    };
  }
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [
    'Taskyy MCP Connector Diagnostics',
    '================================',
    `API Base URL:          ${report.apiUrl}`,
    `Key Prefix:            ${report.keyPrefix}`,
    `Status:                ${report.ok ? 'READY' : 'ACTION REQUIRED'}`,
  ];

  if (report.error) {
    lines.push(`Error (${report.error.code}): ${report.error.message}`);
    if (report.error.remediation) {
      lines.push(`Fix:                   ${report.error.remediation}`);
    }
    return lines.join('\n');
  }

  lines.push(
    `MCP Gateway Enabled:   ${report.mcpEnabled ? 'Yes' : 'No'}`,
    `Account Write Tools:   ${report.allowWriteTools ? 'Enabled' : 'Disabled (read-only)'}`,
    `Write Confirmation:    ${report.requireToolConfirmation ? 'Required (confirm=true)' : 'Optional'} (${report.confirmationMode})`,
    `Local Read-Only Flag:  ${report.localReadOnly ? 'Yes' : 'No'}`,
    `Granted Scopes (${report.grantedScopes.length}):   ${report.grantedScopes.join(', ') || 'None'}`,
    `Exposed Tools:         ${report.exposedToolsCount}`
  );

  const groupEntries = Object.entries(report.toolsByGroup).sort(([a], [b]) => a.localeCompare(b));
  if (groupEntries.length > 0) {
    lines.push('Tools by Group:');
    for (const [group, count] of groupEntries) {
      lines.push(`  - ${group}: ${count}`);
    }
  }

  if (report.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const warning of report.warnings) {
      lines.push(`  ! ${warning}`);
    }
  }

  return lines.join('\n');
}
