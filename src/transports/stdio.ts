import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { TaskyyConfig } from '../config.js';
import { createTaskyyServer } from '../server.js';

export async function startStdioServer(config: TaskyyConfig): Promise<void> {
  if (!config.apiKey) {
    throw new Error(
      'TASKYY_API_KEY environment variable is required for stdio mode. ' +
        'Generate an Agent API key in Taskyy -> Developer Page -> Agent API Access.'
    );
  }

  const server = createTaskyyServer({ config });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
