#!/usr/bin/env node
import {
  DEFAULT_API_URL,
  DEFAULT_HTTP_HOST,
  DEFAULT_HTTP_PORT,
  PACKAGE_NAME,
  PACKAGE_VERSION,
  parseArgs,
  redactSecrets,
} from './config.js';
import { formatDoctorReport, runDoctorCheck } from './commands/doctor.js';
import { renderInitSnippet, SUPPORTED_INIT_CLIENTS } from './commands/init.js';
import { startStdioServer } from './transports/stdio.js';
import { startHttpServer } from './transports/http.js';

function printHelp(): void {
  const help = `${PACKAGE_NAME} v${PACKAGE_VERSION}
Official Model Context Protocol (MCP) connector for Taskyy.

Usage:
  taskyy-mcp [serve] [options]          Start MCP server (default transport: stdio)
  taskyy-mcp doctor [--json]            Verify API key, MCP gateway status, and scopes
  taskyy-mcp init [client]              Print copy-paste config for an MCP client

Clients for "init":
  ${SUPPORTED_INIT_CLIENTS.join(', ')}

Options:
  --api-url <url>             Taskyy API base URL (default: ${DEFAULT_API_URL})
  --read-only                 Hide and block all write tools locally
  --groups <csv>              Only expose tool groups (crm,invoices,expenses,website,property,market,mailbox)
  --allow-tools <csv>         Allow only specific tool names
  --deny-tools <csv>          Exclude specific tool names
  --transport <stdio|http>    Transport mode (default: stdio)
  --host <host>               HTTP bind host when --transport http (default: ${DEFAULT_HTTP_HOST})
  --port <port>               HTTP listen port when --transport http (default: ${DEFAULT_HTTP_PORT})
  --timeout-ms <ms>           HTTP timeout in milliseconds (default: 30000)
  --refresh-seconds <sec>     Tool catalog cache TTL in seconds (default: 300)
  --json                      JSON output for doctor command
  -v, --version               Print version
  -h, --help                  Show this help

Environment variables:
  TASKYY_API_KEY              Your scoped Taskyy Agent API key (required for stdio/doctor)
  TASKYY_API_URL              Optional API base URL override (default: ${DEFAULT_API_URL})
  TASKYY_READ_ONLY            Set to "true" to enforce local read-only mode
  TASKYY_GROUPS               Optional comma-separated tool groups
  TASKYY_TIMEOUT_MS           Optional request timeout in milliseconds
`;
  process.stdout.write(help);
}

async function main(): Promise<void> {
  const config = parseArgs(process.argv.slice(2), process.env);

  if (config.command === 'version') {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }

  if (config.command === 'help') {
    printHelp();
    return;
  }

  if (config.command === 'init') {
    process.stdout.write(`${renderInitSnippet(config.initClient || 'generic', config.apiUrl)}\n`);
    return;
  }

  if (config.command === 'doctor') {
    const report = await runDoctorCheck(config);
    if (config.jsonOutput) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatDoctorReport(report)}\n`);
    }
    process.exitCode = report.ok ? 0 : 1;
    return;
  }

  if (config.transport === 'http') {
    const started = await startHttpServer(config);
    process.stderr.write(
      `[${PACKAGE_NAME}] Streamable HTTP MCP server listening on ${started.url} (Taskyy API: ${config.apiUrl})\n`
    );
    const shutdown = async () => {
      await started.close().catch(() => {});
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  await startStdioServer(config);
}

main().catch((error) => {
  const knownSecrets = process.env.TASKYY_API_KEY ? [process.env.TASKYY_API_KEY] : [];
  const message = redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets);
  process.stderr.write(`[${PACKAGE_NAME}] Error: ${message}\n`);
  process.exit(1);
});
