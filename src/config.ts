export type TransportMode = 'stdio' | 'http';

export type ToolGroup =
  | 'crm'
  | 'invoices'
  | 'expenses'
  | 'website'
  | 'property'
  | 'market'
  | 'mailbox'
  | 'other';

export const PACKAGE_NAME = 'taskyy-mcp';
export const PACKAGE_VERSION = '0.1.0';
export const DEFAULT_API_URL = 'https://api.taskyy.io';
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_HTTP_HOST = '127.0.0.1';
export const DEFAULT_HTTP_PORT = 3100;
export const DEFAULT_REFRESH_SECONDS = 300;

export interface TaskyyConfig {
  command: 'serve' | 'doctor' | 'init' | 'help' | 'version';
  initClient?: string;
  apiKey: string;
  apiUrl: string;
  timeoutMs: number;
  readOnly: boolean;
  groups: Set<string>;
  allowTools: Set<string>;
  denyTools: Set<string>;
  transport: TransportMode;
  httpHost: string;
  httpPort: number;
  refreshSeconds: number;
  clientName: string;
  jsonOutput: boolean;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function normalizeApiUrl(rawUrl?: string): string {
  const value = String(rawUrl || DEFAULT_API_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid TASKYY_API_URL: "${value}". Expected an https:// URL such as ${DEFAULT_API_URL}.`);
  }

  const isLocal = LOCAL_HOSTS.has(parsed.hostname.toLowerCase());
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(
      `Insecure TASKYY_API_URL "${parsed.origin}". HTTPS is required for non-localhost endpoints.`
    );
  }

  // Allow users who accidentally paste https://api.taskyy.io/api/mcp or /api
  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname === '/api/mcp' || pathname === '/api/mcp/manifest' || pathname === '/api/mcp/tools') {
    pathname = '';
  } else if (pathname === '/api') {
    pathname = '';
  }

  return `${parsed.origin}${pathname}`;
}

export function parseCsvSet(value?: string): Set<string> {
  if (!value) return new Set();
  return new Set(
    value
      .split(/[,\s]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function parseBooleanEnv(value?: string): boolean {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

export function maskApiKey(apiKey: string): string {
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) return '(not set)';
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}***`;
  return `${trimmed.slice(0, 12)}...${trimmed.slice(-4)}`;
}

export function redactSecrets(input: string, knownSecrets: string[] = []): string {
  let output = String(input || '');
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) {
      output = output.split(secret).join('[REDACTED]');
    }
  }
  output = output.replace(/\btaskyy_[a-zA-Z0-9_-]{8,}\b/g, 'taskyy_[REDACTED]');
  output = output.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  output = output.replace(/(X-Taskyy-Api-Key["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  return output;
}

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): TaskyyConfig {
  let command: TaskyyConfig['command'] = 'serve';
  let initClient: string | undefined;
  let apiUrlRaw = env.TASKYY_API_URL || DEFAULT_API_URL;
  let apiKey = String(env.TASKYY_API_KEY || '').trim();
  let timeoutMs = Number(env.TASKYY_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  let readOnly = parseBooleanEnv(env.TASKYY_READ_ONLY);
  let groups = parseCsvSet(env.TASKYY_GROUPS);
  let allowTools = parseCsvSet(env.TASKYY_ALLOW_TOOLS);
  let denyTools = parseCsvSet(env.TASKYY_DENY_TOOLS);
  let transport: TransportMode =
    String(env.TASKYY_TRANSPORT || 'stdio').trim().toLowerCase() === 'http' ? 'http' : 'stdio';
  let httpHost = String(env.TASKYY_HTTP_HOST || DEFAULT_HTTP_HOST).trim();
  let httpPort = Number(env.TASKYY_HTTP_PORT || DEFAULT_HTTP_PORT);
  let refreshSeconds = Number(env.TASKYY_REFRESH_SECONDS || DEFAULT_REFRESH_SECONDS);
  let clientName = String(env.TASKYY_CLIENT_NAME || `${PACKAGE_NAME}/${PACKAGE_VERSION}`).trim();
  let jsonOutput = false;

  const positional: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      command = 'help';
      continue;
    }
    if (arg === '--version' || arg === '-v') {
      command = 'version';
      continue;
    }
    if (arg === '--read-only') {
      readOnly = true;
      continue;
    }
    if (arg === '--json') {
      jsonOutput = true;
      continue;
    }
    if (arg === '--api-url' && argv[i + 1]) {
      apiUrlRaw = argv[++i];
      continue;
    }
    if (arg === '--transport' && argv[i + 1]) {
      const value = argv[++i].trim().toLowerCase();
      if (value !== 'stdio' && value !== 'http') {
        throw new Error(`Unsupported --transport "${value}". Use "stdio" or "http".`);
      }
      transport = value;
      continue;
    }
    if (arg === '--host' && argv[i + 1]) {
      httpHost = argv[++i].trim();
      continue;
    }
    if (arg === '--port' && argv[i + 1]) {
      httpPort = Number(argv[++i]);
      continue;
    }
    if (arg === '--timeout-ms' && argv[i + 1]) {
      timeoutMs = Number(argv[++i]);
      continue;
    }
    if (arg === '--refresh-seconds' && argv[i + 1]) {
      refreshSeconds = Number(argv[++i]);
      continue;
    }
    if (arg === '--groups' && argv[i + 1]) {
      groups = parseCsvSet(argv[++i]);
      continue;
    }
    if (arg === '--allow-tools' && argv[i + 1]) {
      allowTools = parseCsvSet(argv[++i]);
      continue;
    }
    if (arg === '--deny-tools' && argv[i + 1]) {
      denyTools = parseCsvSet(argv[++i]);
      continue;
    }
    if (arg === '--client-name' && argv[i + 1]) {
      clientName = argv[++i].trim();
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}. Run "taskyy-mcp --help" for usage.`);
    }
    positional.push(arg);
  }

  if (command === 'serve' && positional.length > 0) {
    const sub = positional[0].toLowerCase();
    if (sub === 'serve' || sub === 'doctor' || sub === 'init' || sub === 'help') {
      command = sub;
      if (sub === 'init' && positional[1]) {
        initClient = positional[1].toLowerCase();
      }
    } else {
      throw new Error(`Unknown command: "${positional[0]}". Run "taskyy-mcp --help" for usage.`);
    }
  }

  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300_000) {
    timeoutMs = DEFAULT_TIMEOUT_MS;
  }
  if (!Number.isFinite(httpPort) || httpPort < 1 || httpPort > 65535) {
    throw new Error(`Invalid port: ${httpPort}`);
  }
  if (!Number.isFinite(refreshSeconds) || refreshSeconds < 0) {
    refreshSeconds = DEFAULT_REFRESH_SECONDS;
  }

  const apiUrl = command === 'help' || command === 'version'
    ? DEFAULT_API_URL
    : normalizeApiUrl(apiUrlRaw);

  return {
    command,
    initClient,
    apiKey,
    apiUrl,
    timeoutMs,
    readOnly,
    groups,
    allowTools,
    denyTools,
    transport,
    httpHost,
    httpPort,
    refreshSeconds,
    clientName: clientName || `${PACKAGE_NAME}/${PACKAGE_VERSION}`,
    jsonOutput,
  };
}
