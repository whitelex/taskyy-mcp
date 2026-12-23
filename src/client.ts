import { PACKAGE_NAME, PACKAGE_VERSION, redactSecrets } from './config.js';

export interface TaskyyMcpPolicy {
  mcpEnabled: boolean;
  chatgptEnabled?: boolean;
  allowWriteTools: boolean;
  requireToolConfirmation: boolean;
  confirmationMode: 'read_only_auto' | 'draft_write_confirm' | 'manual_all_writes' | string;
}

export interface TaskyyToolDefinition {
  name: string;
  description: string;
  requiredScopes: string[];
  isWrite: boolean;
  openWorldHint?: boolean;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  enabled?: boolean;
}

export interface TaskyyToolsResponse {
  tools: TaskyyToolDefinition[];
  policy: TaskyyMcpPolicy;
  grantedScopes: string[];
  keyPrefix: string;
  requestFormat?: Record<string, unknown>;
  rateLimits?: Record<string, unknown>;
}

export interface TaskyyExecuteResponse {
  ok: boolean;
  tool: string;
  result?: unknown;
  code?: string;
  message?: string;
  details?: unknown;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export class TaskyyApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly remediation?: string;
  readonly details?: unknown;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    remediation?: string,
    options?: { details?: unknown; retryAfterSeconds?: number }
  ) {
    super(message);
    this.name = 'TaskyyApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.remediation = remediation;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface TaskyyClientOptions {
  apiUrl: string;
  apiKey: string;
  timeoutMs?: number;
  clientName?: string;
  fetchImpl?: typeof fetch;
}

const REMEDIATION_BY_CODE: Record<string, string> = {
  MCP_DISABLED:
    'Open Taskyy -> Developer Page -> MCP Gateway, check "Enable MCP gateway for this account", and click Save MCP Settings.',
  WRITE_TOOLS_DISABLED:
    'Open Taskyy -> Developer Page -> MCP Gateway and enable "Allow write tools" if you want agents to perform write actions.',
  CONFIRMATION_REQUIRED:
    'Ask the user to confirm this write action, then re-run the tool with confirm: true in the arguments.',
  MISSING_SCOPE:
    'Create or update your Agent API key in Taskyy -> Developer Page -> Agent API Access to include the required scope.',
  VERSION_CONFLICT:
    'The record changed since it was last read. Re-read the latest version and reapply your intended changes.',
  TASKYY_KEY_NOT_CONNECTED:
    'Verify TASKYY_API_KEY is set to a valid, non-revoked Agent API key from Taskyy -> Developer Page.',
  UNAUTHORIZED:
    'Verify TASKYY_API_KEY is set to an active Agent API key from Taskyy -> Developer Page -> Agent API Access.',
  RATE_LIMITED:
    'Taskyy MCP rate limit reached. Wait briefly before retrying.',
};

function getRemediation(code: string, statusCode: number, retryAfterSeconds?: number): string | undefined {
  if ((code === 'RATE_LIMITED' || statusCode === 429) && typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0) {
    return `Taskyy MCP rate limit reached. Wait ${retryAfterSeconds}s (Retry-After) before retrying.`;
  }
  if (REMEDIATION_BY_CODE[code]) return REMEDIATION_BY_CODE[code];
  if (statusCode === 401) return REMEDIATION_BY_CODE.UNAUTHORIZED;
  if (statusCode === 429) return REMEDIATION_BY_CODE.RATE_LIMITED;
  return undefined;
}

function parseRetryAfterSeconds(response: Response, parsed?: Record<string, unknown>): number | undefined {
  const headerVal = response.headers.get('retry-after');
  if (headerVal) {
    const asNumber = Number.parseInt(headerVal.trim(), 10);
    if (Number.isFinite(asNumber) && asNumber > 0) return asNumber;
  }
  const errorObj = (parsed?.error && typeof parsed.error === 'object'
    ? parsed.error
    : {}) as Record<string, unknown>;
  const detailsObj = (errorObj.details && typeof errorObj.details === 'object'
    ? errorObj.details
    : parsed?.details && typeof parsed.details === 'object'
      ? parsed.details
      : {}) as Record<string, unknown>;
  const candidate = Number(detailsObj.retryAfterSeconds ?? parsed?.retryAfterSeconds);
  if (Number.isFinite(candidate) && candidate > 0) return Math.ceil(candidate);
  return undefined;
}

function isRetryableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

export class TaskyyClient {
  readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly clientName: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: TaskyyClientOptions) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey.trim();
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.clientName = options.clientName || `${PACKAGE_NAME}/${PACKAGE_VERSION}`;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async requestJson<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown; retryOnTransient?: boolean }
  ): Promise<T> {
    if (!this.apiKey) {
      throw new TaskyyApiError(
        'TASKYY_API_KEY is not configured.',
        401,
        'UNAUTHORIZED',
        REMEDIATION_BY_CODE.UNAUTHORIZED
      );
    }

    const url = `${this.apiUrl}${path}`;
    const maxAttempts = init.retryOnTransient ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'X-Taskyy-Api-Key': this.apiKey,
          'X-MCP-Client': this.clientName,
        };
        if (init.body !== undefined) {
          headers['Content-Type'] = 'application/json';
        }

        const response = await this.fetchImpl(url, {
          method: init.method,
          headers,
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
          signal: controller.signal,
        });

        const rawText = await response.text();
        let parsed: Record<string, unknown> = {};
        if (rawText.trim()) {
          try {
            parsed = JSON.parse(rawText) as Record<string, unknown>;
          } catch {
            if (!response.ok) {
              if (attempt < maxAttempts && isRetryableStatus(response.status)) {
                await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
                continue;
              }
              throw new TaskyyApiError(
                redactSecrets(`Taskyy API returned HTTP ${response.status}.`, [this.apiKey]),
                response.status,
                response.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR',
                getRemediation('', response.status)
              );
            }
            throw new TaskyyApiError(
              'Taskyy API returned non-JSON response.',
              response.status,
              'INVALID_RESPONSE'
            );
          }
        }

        if (!response.ok) {
          if (attempt < maxAttempts && isRetryableStatus(response.status)) {
            await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
            continue;
          }

          const errorObj = (parsed.error && typeof parsed.error === 'object'
            ? parsed.error
            : {}) as Record<string, unknown>;
          const code = String(
            errorObj.code ||
              parsed.code ||
              (response.status === 401
                ? 'UNAUTHORIZED'
                : response.status === 429
                  ? 'RATE_LIMITED'
                  : 'API_ERROR')
          );
          const rawMessage = String(
            errorObj.message || parsed.message || `Taskyy API request failed with HTTP ${response.status}.`
          );
          const safeMessage = redactSecrets(rawMessage, [this.apiKey]);
          const details = errorObj.details !== undefined ? errorObj.details : parsed.details;
          const retryAfterSeconds = parseRetryAfterSeconds(response, parsed);
          throw new TaskyyApiError(
            safeMessage,
            response.status,
            code,
            getRemediation(code, response.status, retryAfterSeconds),
            { details, retryAfterSeconds }
          );
        }

        return parsed as T;
      } catch (error) {
        if (error instanceof TaskyyApiError) {
          throw error;
        }
        const isAbort = error instanceof Error && error.name === 'AbortError';
        if (attempt < maxAttempts && !isAbort) {
          await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
          continue;
        }
        const message = isAbort
          ? `Request to ${this.apiUrl}${path} timed out after ${this.timeoutMs}ms.`
          : redactSecrets(error instanceof Error ? error.message : String(error), [this.apiKey]);
        throw new TaskyyApiError(message, isAbort ? 504 : 503, isAbort ? 'TIMEOUT' : 'NETWORK_ERROR');
      } finally {
        clearTimeout(timer);
      }
    }

    throw new TaskyyApiError('Unexpected request termination.', 500, 'INTERNAL_ERROR');
  }

  async listTools(): Promise<TaskyyToolsResponse> {
    const data = await this.requestJson<TaskyyToolsResponse>('/api/mcp/tools', {
      method: 'GET',
      retryOnTransient: true,
    });
    return {
      tools: Array.isArray(data.tools) ? data.tools : [],
      policy: {
        mcpEnabled: data.policy?.mcpEnabled === true,
        chatgptEnabled: data.policy?.chatgptEnabled,
        allowWriteTools: data.policy?.allowWriteTools === true,
        requireToolConfirmation: data.policy?.requireToolConfirmation !== false,
        confirmationMode: data.policy?.confirmationMode || 'draft_write_confirm',
      },
      grantedScopes: Array.isArray(data.grantedScopes) ? data.grantedScopes : [],
      keyPrefix: String(data.keyPrefix || ''),
      ...(data.requestFormat ? { requestFormat: data.requestFormat } : {}),
      ...(data.rateLimits ? { rateLimits: data.rateLimits } : {}),
    };
  }

  async executeTool(canonicalToolName: string, args: Record<string, unknown>): Promise<unknown> {
    const data = await this.requestJson<TaskyyExecuteResponse>('/api/mcp/execute', {
      method: 'POST',
      body: {
        toolName: canonicalToolName,
        arguments: args,
        args,
      },
      retryOnTransient: false,
    });

    if (data.ok === false) {
      const code = String(data.error?.code || data.code || 'TOOL_ERROR');
      const message = redactSecrets(
        String(data.error?.message || data.message || `Tool ${canonicalToolName} failed.`),
        [this.apiKey]
      );
      const details = data.error?.details !== undefined ? data.error.details : data.details;
      throw new TaskyyApiError(message, 400, code, getRemediation(code, 400), { details });
    }

    return data.result;
  }
}
