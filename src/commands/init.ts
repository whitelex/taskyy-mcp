import { DEFAULT_API_URL } from '../config.js';

export const SUPPORTED_INIT_CLIENTS = [
  'claude-desktop',
  'claude-code',
  'cursor',
  'vscode',
  'windsurf',
  'antigravity',
  'gemini-cli',
  'codex',
  'openclaw',
  'remote-http',
  'generic',
] as const;

export type InitClientName = (typeof SUPPORTED_INIT_CLIENTS)[number];

export function renderInitSnippet(client: string = 'generic', apiUrl: string = DEFAULT_API_URL): string {
  const normalized = client.trim().toLowerCase();
  const baseUrl = apiUrl.replace(/\/+$/, '');
  const includeUrlEnv = baseUrl !== DEFAULT_API_URL;
  const envBlock: Record<string, string> = {
    TASKYY_API_KEY: 'YOUR_TASKYY_API_KEY',
    ...(includeUrlEnv ? { TASKYY_API_URL: baseUrl } : {}),
  };

  const stdioServerBlock = {
    command: 'npx',
    args: ['-y', 'taskyy-mcp'],
    env: envBlock,
  };

  switch (normalized) {
    case 'claude-desktop':
      return [
        '# Claude Desktop (claude_desktop_config.json)',
        JSON.stringify({ mcpServers: { taskyy: stdioServerBlock } }, null, 2),
      ].join('\n');

    case 'claude-code':
      return [
        '# Claude Code (CLI)',
        `claude mcp add taskyy -e TASKYY_API_KEY=YOUR_TASKYY_API_KEY${includeUrlEnv ? ` -e TASKYY_API_URL=${baseUrl}` : ''} -- npx -y taskyy-mcp`,
        '',
        '# Or Direct Remote Streamable HTTP:',
        `claude mcp add --transport http taskyy ${baseUrl}/api/mcp --header "X-Taskyy-Api-Key: YOUR_TASKYY_API_KEY"`,
      ].join('\n');

    case 'cursor':
      return [
        '# Cursor (.cursor/mcp.json or ~/.cursor/mcp.json)',
        JSON.stringify({ mcpServers: { taskyy: stdioServerBlock } }, null, 2),
      ].join('\n');

    case 'vscode':
      return [
        '# VS Code / GitHub Copilot (.vscode/mcp.json)',
        JSON.stringify(
          {
            inputs: [
              {
                type: 'promptString',
                id: 'taskyy-api-key',
                description: 'Taskyy Agent API Key',
                password: true,
              },
            ],
            servers: {
              taskyy: {
                type: 'stdio',
                command: 'npx',
                args: ['-y', 'taskyy-mcp'],
                env: {
                  TASKYY_API_KEY: '${input:taskyy-api-key}',
                  ...(includeUrlEnv ? { TASKYY_API_URL: baseUrl } : {}),
                },
              },
            },
          },
          null,
          2
        ),
      ].join('\n');

    case 'windsurf':
      return [
        '# Windsurf (~/.codeium/windsurf/mcp_config.json)',
        JSON.stringify({ mcpServers: { taskyy: stdioServerBlock } }, null, 2),
      ].join('\n');

    case 'antigravity':
    case 'gemini-cli':
      return [
        `# ${normalized === 'antigravity' ? 'Google Antigravity' : 'Gemini CLI'} (mcp_config.json / settings.json)`,
        JSON.stringify({ mcpServers: { taskyy: stdioServerBlock } }, null, 2),
      ].join('\n');

    case 'codex':
      return [
        '# OpenAI Codex CLI (~/.codex/config.toml)',
        '[mcp_servers.taskyy]',
        'command = "npx"',
        'args = ["-y", "taskyy-mcp"]',
        '',
        '[mcp_servers.taskyy.env]',
        'TASKYY_API_KEY = "YOUR_TASKYY_API_KEY"',
        ...(includeUrlEnv ? [`TASKYY_API_URL = "${baseUrl}"`] : []),
      ].join('\n');

    case 'openclaw':
      return [
        '# OpenClaw MCP Server Configuration',
        JSON.stringify({ mcpServers: { taskyy: stdioServerBlock } }, null, 2),
      ].join('\n');

    case 'remote-http':
      return [
        '# Direct Remote Streamable HTTP (no local process needed)',
        `Endpoint URL: ${baseUrl}/api/mcp`,
        'Header:       Authorization: Bearer YOUR_TASKYY_API_KEY',
        'Alt Header:   X-Taskyy-Api-Key: YOUR_TASKYY_API_KEY',
        '',
        '# Example JSON config for remote-capable MCP clients:',
        JSON.stringify(
          {
            mcpServers: {
              taskyy: {
                type: 'http',
                url: `${baseUrl}/api/mcp`,
                headers: {
                  'X-Taskyy-Api-Key': 'YOUR_TASKYY_API_KEY',
                },
              },
            },
          },
          null,
          2
        ),
      ].join('\n');

    case 'generic':
    default:
      return [
        '# Generic MCP Client Config (stdio)',
        JSON.stringify({ mcpServers: { taskyy: stdioServerBlock } }, null, 2),
        '',
        `Supported client presets: ${SUPPORTED_INIT_CLIENTS.join(', ')}`,
      ].join('\n');
  }
}
