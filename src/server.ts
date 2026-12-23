import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { TaskyyApiError, TaskyyClient } from './client.js';
import {
  maskApiKey,
  PACKAGE_NAME,
  PACKAGE_VERSION,
  redactSecrets,
  type TaskyyConfig,
} from './config.js';
import {
  normalizeToolCatalog,
  toPublicToolName,
  type NormalizedCatalog,
  type NormalizeOptions,
} from './normalizer.js';
import { TASKYY_PROMPTS, TASKYY_WORKFLOWS_MARKDOWN } from './workflows.js';

export const CONNECTION_STATUS_TOOL_NAME = 'taskyy_connection_status';

export interface CreateTaskyyServerOptions {
  config: Pick<
    TaskyyConfig,
    | 'apiKey'
    | 'apiUrl'
    | 'timeoutMs'
    | 'readOnly'
    | 'groups'
    | 'allowTools'
    | 'denyTools'
    | 'refreshSeconds'
    | 'clientName'
  >;
  fetchImpl?: typeof fetch;
}

export function createTaskyyServer(options: CreateTaskyyServerOptions): Server {
  const { config, fetchImpl } = options;
  const client = new TaskyyClient({
    apiUrl: config.apiUrl,
    apiKey: config.apiKey,
    timeoutMs: config.timeoutMs,
    clientName: config.clientName,
    fetchImpl,
  });

  const normalizeOptions: NormalizeOptions = {
    readOnly: config.readOnly,
    groups: config.groups,
    allowTools: config.allowTools,
    denyTools: config.denyTools,
  };

  let cachedCatalog: NormalizedCatalog | null = null;
  let cachedAt = 0;

  async function loadCatalog(forceRefresh = false): Promise<NormalizedCatalog> {
    const ttlMs = Math.max(0, config.refreshSeconds) * 1000;
    const isFresh = cachedCatalog !== null && (ttlMs === 0 || Date.now() - cachedAt < ttlMs);
    if (!forceRefresh && isFresh && cachedCatalog) {
      return cachedCatalog;
    }

    const response = await client.listTools();
    cachedCatalog = normalizeToolCatalog(response, normalizeOptions);
    cachedAt = Date.now();
    return cachedCatalog;
  }

  function buildStatusPayload(catalog: NormalizedCatalog): Record<string, unknown> {
    const toolsByGroup: Record<string, number> = {};
    for (const tool of catalog.tools) {
      toolsByGroup[tool.group] = (toolsByGroup[tool.group] || 0) + 1;
    }

    const warnings: string[] = [];
    if (!catalog.policy.mcpEnabled) {
      warnings.push(
        'MCP Gateway is disabled in Taskyy. Enable it in Developer Page -> MCP Gateway.'
      );
    }
    if (!catalog.policy.allowWriteTools && !config.readOnly) {
      warnings.push('Account write tools are currently disabled in Taskyy Developer Page.');
    }

    return {
      ok: catalog.policy.mcpEnabled,
      apiUrl: config.apiUrl,
      keyPrefix: catalog.keyPrefix || maskApiKey(config.apiKey),
      policy: catalog.policy,
      localReadOnly: config.readOnly,
      grantedScopes: catalog.grantedScopes,
      exposedToolsCount: catalog.tools.length,
      toolsByGroup,
      warnings,
    };
  }

  const server = new Server(
    {
      name: PACKAGE_NAME,
      version: PACKAGE_VERSION,
    },
    {
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
      instructions: [
        'Taskyy MCP Connector connected via scoped contractor API key.',
        'Call taskyy_connection_status to inspect granted scopes and account write policy.',
        'When requireToolConfirmation is enabled, ask the user to confirm write actions and pass confirm=true.',
        'For invoice drafting without explicit prices, call charge_list first. Read taskyy://workflows for domain best practices.',
      ].join(' '),
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const statusTool = {
      name: CONNECTION_STATUS_TOOL_NAME,
      description:
        'Check Taskyy MCP connection health, masked key prefix, granted scopes, account write policy, and available tool counts.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          refresh: {
            type: 'boolean',
            description: 'Set to true to force-refresh the tool catalog and policy from Taskyy.',
          },
        },
      },
      annotations: {
        title: CONNECTION_STATUS_TOOL_NAME,
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    };

    try {
      const catalog = await loadCatalog(false);
      return {
        tools: [
          statusTool,
          ...catalog.tools.map((tool) => ({
            name: tool.publicName,
            description: tool.description,
            inputSchema: tool.inputSchema as { type: 'object'; properties?: Record<string, object>; required?: string[] },
            annotations: tool.annotations,
          })),
        ],
      };
    } catch {
      // Still expose the diagnostic tool so agents can inspect why discovery failed.
      return {
        tools: [statusTool],
      };
    }
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const requestedName = String(request.params.name || '').trim();
    const rawArgs =
      request.params.arguments && typeof request.params.arguments === 'object'
        ? (request.params.arguments as Record<string, unknown>)
        : {};

    if (requestedName === CONNECTION_STATUS_TOOL_NAME) {
      try {
        const catalog = await loadCatalog(rawArgs.refresh === true);
        const payload = buildStatusPayload(catalog);
        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: false,
        };
      } catch (error) {
        return formatToolError(error, config.apiKey);
      }
    }

    try {
      const catalog = await loadCatalog(false);
      const tool =
        catalog.byPublicName.get(requestedName) ||
        catalog.byCanonicalName.get(requestedName) ||
        catalog.byPublicName.get(toPublicToolName(requestedName));

      if (!tool) {
        throw new TaskyyApiError(
          `Tool "${requestedName}" is not available for this API key or connector configuration.`,
          404,
          'TOOL_NOT_FOUND',
          'Call taskyy_connection_status to inspect granted scopes, or check --read-only / --groups filters.'
        );
      }

      if (config.readOnly && tool.isWrite) {
        throw new TaskyyApiError(
          `Tool "${tool.publicName}" is blocked because this connector is running in --read-only mode.`,
          403,
          'LOCAL_READ_ONLY'
        );
      }

      const result = await client.executeTool(tool.canonicalName, rawArgs);
      const text = JSON.stringify(result ?? {}, null, 2);
      const isPlainObject = result !== null && typeof result === 'object' && !Array.isArray(result);

      return {
        content: [{ type: 'text', text }],
        ...(isPlainObject ? { structuredContent: result as Record<string, unknown> } : {}),
        isError: false,
      };
    } catch (error) {
      return formatToolError(error, config.apiKey);
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: 'taskyy://status',
        name: 'Taskyy Connection Status',
        description: 'Live Taskyy MCP account policy, granted scopes, and exposed tool counts.',
        mimeType: 'application/json',
      },
      {
        uri: 'taskyy://workflows',
        name: 'Taskyy Agent Workflows & Guardrails',
        description: 'Recommended multi-step workflows and safety guardrails for Taskyy MCP tools.',
        mimeType: 'text/markdown',
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const uri = String(request.params.uri || '');
    if (uri === 'taskyy://workflows') {
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: TASKYY_WORKFLOWS_MARKDOWN,
          },
        ],
      };
    }
    if (uri === 'taskyy://status') {
      try {
        const catalog = await loadCatalog(false);
        return {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(buildStatusPayload(catalog), null, 2),
            },
          ],
        };
      } catch (error) {
        const errPayload = {
          ok: false,
          apiUrl: config.apiUrl,
          error: error instanceof TaskyyApiError
            ? { code: error.code, message: error.message, remediation: error.remediation }
            : { code: 'UNKNOWN_ERROR', message: redactSecrets(String(error), [config.apiKey]) },
        };
        return {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(errPayload, null, 2),
            },
          ],
        };
      }
    }

    throw new McpError(ErrorCode.InvalidParams, `Unknown resource URI: ${uri}`);
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: TASKYY_PROMPTS.map((prompt) => ({
      name: prompt.name,
      description: prompt.description,
      arguments: prompt.arguments,
    })),
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const prompt = TASKYY_PROMPTS.find((entry) => entry.name === request.params.name);
    if (!prompt) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown prompt: ${request.params.name}`);
    }
    const args: Record<string, string> = {};
    if (request.params.arguments) {
      for (const [key, value] of Object.entries(request.params.arguments)) {
        if (typeof value === 'string') args[key] = value;
      }
    }
    return {
      description: prompt.description,
      messages: prompt.buildMessages(args),
    };
  });

  return server;
}

function formatToolError(error: unknown, apiKey: string) {
  if (error instanceof TaskyyApiError) {
    const payload = {
      error: {
        code: error.code,
        message: redactSecrets(error.message, [apiKey]),
        ...(error.details !== undefined && error.details !== null ? { details: error.details } : {}),
        ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
        ...(error.remediation ? { remediation: error.remediation } : {}),
      },
    };
    const summary = error.remediation
      ? `${payload.error.code}: ${payload.error.message}\nFix: ${error.remediation}`
      : `${payload.error.code}: ${payload.error.message}`;
    return {
      content: [{ type: 'text' as const, text: summary }],
      structuredContent: payload,
      isError: true,
    };
  }

  const message = redactSecrets(error instanceof Error ? error.message : String(error), [apiKey]);
  return {
    content: [{ type: 'text' as const, text: `INTERNAL_ERROR: ${message}` }],
    structuredContent: { error: { code: 'INTERNAL_ERROR', message } },
    isError: true,
  };
}
