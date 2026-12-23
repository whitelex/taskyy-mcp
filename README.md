# Taskyy MCP Connector (`taskyy-mcp`)

Connect **any AI agent or MCP client** (Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Google Antigravity, Gemini CLI, OpenAI Codex, ChatGPT, OpenClaw, Cline, or custom agents) to your **Taskyy** contractor account using your scoped Taskyy Agent API key.

> **Are you an AI agent reading this repository?**
> Follow [`AGENTS.md`](./AGENTS.md) or [`llms.txt`](./llms.txt) for concise, step-by-step self-configuration instructions.

---

## Two Ways to Connect

| Mode | Best For | Setup |
| --- | --- | --- |
| **1. Local MCP Connector (`npx -y taskyy-mcp`)** | Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Antigravity, Gemini CLI, Codex, OpenClaw, Cline | Set `TASKYY_API_KEY` env var and run `npx -y taskyy-mcp` (`stdio`) |
| **2. Direct Remote MCP (`https://api.taskyy.io/api/mcp`)** | Clients with native remote Streamable HTTP MCP support (Claude Code HTTP, ChatGPT Custom MCP, remote agent platforms) | Point client to `https://api.taskyy.io/api/mcp` with `X-Taskyy-Api-Key` or `Authorization: Bearer` |

**Why use `taskyy-mcp` locally?**
- **Dynamic zero-drift discovery**: Automatically fetches the live tool catalog allowed by your API key from Taskyy (`GET /api/mcp/tools`).
- **Universal schema compatibility**: Normalizes all tool names to strict MCP-safe underscores (`^[a-zA-Z0-9_-]{1,64}$`) and exposes `confirm` parameters in write schemas automatically.
- **Built-in diagnostics & workflows**: Includes `taskyy_connection_status`, `taskyy-mcp doctor`, `taskyy-mcp init`, workflow resources (`taskyy://workflows`), and reusable prompts.
- **Extra local guardrails**: Enforce `--read-only` or restrict exposed tool groups (`--groups crm,invoices`) on the client side in addition to Taskyy's server-side policies.
- **Dual transport**: Runs over `stdio` (default) or self-hosted Streamable HTTP (`--transport http`).

---

## Step 1: Get Your Taskyy Agent API Key

1. Sign in to [Taskyy](https://taskyy.io).
2. Open **Profile Settings** and enable **Developer Mode** (refresh the page if newly enabled).
3. Open the **Developer** page.
4. Under **MCP Gateway**:
   - Check **Enable MCP gateway for this account**.
   - Choose your write policy:
     - Leave **Allow write tools** off for read-only testing, or enable it when ready for writes.
     - Keep **Require `confirm=true` argument for write tools** enabled (recommended).
   - Click **Save MCP Settings**.
5. Under **Agent API Access**:
   - Enter an integration name (e.g., `Claude Assistant` or `Cursor Agent`).
   - Select only the **scopes** this agent needs (see [Scopes & Tool Groups](#scopes--tool-groups)).
   - Click **Generate New API Key** and copy the key (`taskyy_...`). It is shown only once.

---

## Step 2: Verify Your Key (Optional, 5 Seconds)

```bash
TASKYY_API_KEY=taskyy_your_key_here npx -y taskyy-mcp doctor
```

On Windows PowerShell:

```powershell
$env:TASKYY_API_KEY="taskyy_your_key_here"; npx -y taskyy-mcp doctor
```

`doctor` verifies connectivity, API key validity, whether **MCP Gateway** is enabled, your granted scopes, write policy, and the exact count of exposed tools per group.

---

## Step 3: Connect Your AI Client

You can also print any client snippet from the CLI:

```bash
npx -y taskyy-mcp init claude-desktop
npx -y taskyy-mcp init claude-code
npx -y taskyy-mcp init cursor
npx -y taskyy-mcp init vscode
npx -y taskyy-mcp init codex
npx -y taskyy-mcp init antigravity
npx -y taskyy-mcp init remote-http
```

### Claude Desktop

Add to `claude_desktop_config.json`:
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "taskyy": {
      "command": "npx",
      "args": ["-y", "taskyy-mcp"],
      "env": {
        "TASKYY_API_KEY": "taskyy_your_key_here"
      }
    }
  }
}
```

### Claude Code

```bash
# Local stdio connector (recommended)
claude mcp add taskyy -e TASKYY_API_KEY=taskyy_your_key_here -- npx -y taskyy-mcp

# Or direct remote Streamable HTTP
claude mcp add --transport http taskyy https://api.taskyy.io/api/mcp \
  --header "X-Taskyy-Api-Key: taskyy_your_key_here"
```

### Cursor

Add to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "taskyy": {
      "command": "npx",
      "args": ["-y", "taskyy-mcp"],
      "env": {
        "TASKYY_API_KEY": "taskyy_your_key_here"
      }
    }
  }
}
```

### VS Code / GitHub Copilot

Add to `.vscode/mcp.json`:

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "taskyy-api-key",
      "description": "Taskyy Agent API Key",
      "password": true
    }
  ],
  "servers": {
    "taskyy": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "taskyy-mcp"],
      "env": {
        "TASKYY_API_KEY": "${input:taskyy-api-key}"
      }
    }
  }
}
```

### Windsurf

Add to `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "taskyy": {
      "command": "npx",
      "args": ["-y", "taskyy-mcp"],
      "env": {
        "TASKYY_API_KEY": "taskyy_your_key_here"
      }
    }
  }
}
```

### Google Antigravity & Gemini CLI

Add to your MCP config (`mcp_config.json` or `~/.gemini/settings.json`):

```json
{
  "mcpServers": {
    "taskyy": {
      "command": "npx",
      "args": ["-y", "taskyy-mcp"],
      "env": {
        "TASKYY_API_KEY": "taskyy_your_key_here"
      }
    }
  }
}
```

### OpenAI Codex CLI

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.taskyy]
command = "npx"
args = ["-y", "taskyy-mcp"]

[mcp_servers.taskyy.env]
TASKYY_API_KEY = "taskyy_your_key_here"
```

### ChatGPT Custom MCP (Direct Remote)

1. In ChatGPT custom MCP connector settings, set the server URL to:
   - `https://api.taskyy.io/api/mcp`
2. Authenticate using OAuth or your Taskyy Agent API key as the bearer token.

### OpenClaw / Cline / Other MCP Clients

Use standard `stdio` MCP configuration:
- **Command**: `npx`
- **Args**: `["-y", "taskyy-mcp"]`
- **Env**: `TASKYY_API_KEY=taskyy_your_key_here`

You can also install [`SKILL.md`](./SKILL.md) into skill-capable agents (Antigravity, Claude Code, OpenClaw, Codex) for Taskyy workflow guardrails.

### Self-Hosted Streamable HTTP / Docker

Run `taskyy-mcp` as an HTTP MCP server (supports either a configured `TASKYY_API_KEY` or per-request `X-Taskyy-Api-Key` / `Authorization: Bearer <key>` headers):

```bash
npx -y taskyy-mcp --transport http --host 127.0.0.1 --port 3100
```

Or with Docker:

```bash
docker build -t taskyy-mcp .
docker run -p 3100:3100 -e TASKYY_API_KEY=taskyy_your_key_here taskyy-mcp
```

MCP endpoint: `POST http://127.0.0.1:3100/mcp` · Health check: `GET http://127.0.0.1:3100/health`

### Run Directly From GitHub (No npm Registry Needed)

```bash
git clone https://github.com/whitelex/taskyy-mcp.git
cd taskyy-mcp
npm install
npm run build
TASKYY_API_KEY=taskyy_your_key_here node dist/index.js doctor
```

---

## Scopes & Tool Groups

Taskyy enforces least-privilege access via Agent API key scopes. Only tools permitted by your key's scopes are exposed.

| Scope | Group | Capabilities |
| --- | --- | --- |
| `agent:receptionist` | `crm` | Search/create/update clients (`client_search`, `client_create`, `client_update`, `client_get`, `client_history`), list/create/update leads (`lead_list`, `lead_create`, `lead_update`), list business SMS numbers (`sms_list_numbers`), send SMS (`sms_send`) |
| `agent:project_manager` | `crm` | List/create/update/delete tasks (`task_list`, `task_create`, `task_update`, `task_delete`), list/add task notes (`task_list_notes`, `task_add_note`), list/create/update/delete calendar events (`calendar_list`, `calendar_create_event`, `calendar_update_event`, `calendar_delete_event`), list team users (`user_list`) |
| `agent:invoice_manager` | `invoices` | List saved charges (`charge_list`), list/read/draft/update invoices (`invoice_list`, `invoice_get`, `invoice_create_draft`, `invoice_update`, `invoice_update_status`), record full/partial invoice payments (`invoice_record_payment`), link installation event to invoice (`calendar_link_invoice`, also requires `agent:project_manager`) |
| `agent:expense_manager` | `expenses` | List/create expense payment accounts (`expense_account_list`, `expense_account_create`), list/update expenses (`expense_list`, `expense_update`), preview and create reviewed expense batches (`expense_batch_preview`, `expense_batch_create`) |
| `agent:mailbox_manager` | `mailbox` | List AI mailbox events (`mailbox_list_events`), mark events processed or skipped (`mailbox_mark_processed`, `mailbox_mark_skipped`) |
| `agent:website_read` | `website` | Read site content & version (`website_get`), browse/describe templates (`website_templates_list`, `website_templates_describe`), validate changes (`website_validate`), list assets/map pins/visitor stats (`website_assets_list`, `website_map_locations_list`, `website_stats_get`) |
| `agent:website_manage` | `website` | Includes `agent:website_read` + apply templates, update public site, prepare/complete/delete image uploads, update map pin visibility |
| `agent:property_read` | `property` | Read Property Manager guide, portfolio overview, records, contractors, activity logs, private attachment metadata & 5-minute signed download URLs |
| `agent:property_manage` | `property` | Includes `agent:property_read` + create/update properties, units, owners, tenants, tenancies, tickets, inspections; lifecycle actions & notes; staged private file uploads |
| `agent:market_read` | `market` | Browse Lead Exchange listings and read accessible leads (`lead_market_list`, `lead_market_get`) |
| `agent:market_manage` | `market` | Save lead drafts, withdraw unclaimed submissions, report claimed leads (`lead_market_save`, `lead_market_withdraw`, `lead_market_report`) |
| `agent:market_consent` | `market` | Send homeowner confirmation email/SMS for an owned draft (`lead_market_request_consent`) |
| `agent:market_claim` | `market` | Spend an earned claim to claim an available lead into your CRM (`lead_market_claim`) |

*Note: Exact tool availability depends on your Taskyy account add-ons and API version; `taskyy-mcp` dynamically discovers all tools available to your key.*

---

## CLI Options & Environment Variables

| Option | Env Var | Default | Description |
| --- | --- | --- | --- |
| `--api-url <url>` | `TASKYY_API_URL` | `https://api.taskyy.io` | Taskyy API base URL (HTTPS required except `localhost`) |
| *(env only)* | `TASKYY_API_KEY` | *(required)* | Scoped Taskyy Agent API key (`taskyy_...`) |
| `--read-only` | `TASKYY_READ_ONLY` | `false` | Hide and block all write tools locally |
| `--groups <csv>` | `TASKYY_GROUPS` | *(all)* | Restrict exposed groups (`crm,invoices,expenses,website,property,market,mailbox`) |
| `--allow-tools <csv>` | `TASKYY_ALLOW_TOOLS` | *(all)* | Expose only specific tool names |
| `--deny-tools <csv>` | `TASKYY_DENY_TOOLS` | *(none)* | Exclude specific tool names |
| `--transport <mode>` | `TASKYY_TRANSPORT` | `stdio` | `stdio` or `http` |
| `--host <host>` | `TASKYY_HTTP_HOST` | `127.0.0.1` | Bind host for `--transport http` |
| `--port <port>` | `TASKYY_HTTP_PORT` | `3100` | Listen port for `--transport http` |
| `--timeout-ms <ms>` | `TASKYY_TIMEOUT_MS` | `30000` | HTTP request timeout in ms |
| `--refresh-seconds <n>` | `TASKYY_REFRESH_SECONDS` | `300` | Tool catalog cache TTL in seconds |

Example read-only setup for safe exploration:

```json
{
  "mcpServers": {
    "taskyy": {
      "command": "npx",
      "args": ["-y", "taskyy-mcp", "--read-only"],
      "env": {
        "TASKYY_API_KEY": "taskyy_your_key_here"
      }
    }
  }
}
```

---

## Write Safety, Execute Request Shape & Rate Limits

Taskyy enforces defense-in-depth server-side controls on every MCP tool call:

1. **Account MCP kill-switch**: Must be turned on in **Developer Page → MCP Gateway**.
2. **Write tool toggle**: Write tools are blocked unless **Allow write tools** is enabled.
3. **Explicit confirmation (`confirm: true`)**: When **Require confirmation for writes** is enabled (default), write calls require `"confirm": true` inside `"arguments"` (for HTTP callers using `POST /api/mcp/execute`, send `{"toolName": "...", "arguments": {..., "confirm": true}}`; legacy `"args"` is also accepted). Agents should summarize the proposed change to the user first and pass `confirm: true` only after explicit approval.
4. **Scoped API keys**: Every tool checks its required scope(s) on every request.
5. **Audit log**: Every call (tool name, client identifier, status code, duration, timestamp) is logged under **Developer Page → Recent MCP Activity**.
6. **Rate limits**: Per-account limits apply separately to tool execution (`POST /api/mcp/execute`: **40/min, 600/hour, 3,000/day**) and read-only discovery (`GET /api/mcp/tools`, `GET /api/mcp/manifest`: **120/min, 1,800/hour, 10,000/day**, separate from the execution budget). Exceeding a limit returns HTTP `429` with a `Retry-After` header (seconds) and error code `RATE_LIMITED`.
7. **Consistent error shape**: Execute failures return `{ code, message, details }` (and `error: { code, message, details }`).

---

## Troubleshooting

| Error / Code | Cause | How to Fix |
| --- | --- | --- |
| `401` / `UNAUTHORIZED` | Missing, mistyped, or revoked API key | Check `TASKYY_API_KEY` and verify the key is Active in **Developer Page → Existing Keys** |
| `MCP_DISABLED` | MCP Gateway toggle is off | Open **Developer Page → MCP Gateway**, enable MCP gateway, and click **Save MCP Settings** |
| `MISSING_SCOPE` | API key lacks the required scope | Create a key with the required scope in **Developer Page → Agent API Access** and update `TASKYY_API_KEY` |
| `WRITE_TOOLS_DISABLED` | Account write policy is read-only | Enable **Allow write tools** in **Developer Page → MCP Gateway** |
| `CONFIRMATION_REQUIRED` | Write tool called without `confirm: true` in `arguments` | Confirm the action with the user, then retry with `"confirm": true` inside `"arguments"` (legacy `"args"` also accepted) |
| `DUPLICATE_CLIENT` (`409`) | Client email already exists on this account | Inspect `details.existingClientId` and reuse or update that client with `client_update` |
| `VERSION_CONFLICT` | Website or Property Manager record was modified concurrently | Re-read the record (`website_get` / `property_manager_records_get`), merge changes, and retry with the new version |
| `RATE_LIMITED` (`429`) | Exceeded MCP execution (40/min) or discovery (120/min) rate limits | Respect the `Retry-After` header (`details.retryAfterSeconds`) before retrying |

---

## Security Best Practices

- Never commit `TASKYY_API_KEY` to git or paste it into public issues/logs.
- Create separate keys per agent/environment with least-privilege scopes so you can revoke one without disrupting others.
- Start with `--read-only` or keep **Allow write tools** off until read workflows are verified.
- Revoke any compromised key immediately in **Taskyy → Developer Page → Existing Keys**.

---

## License

MIT — see [LICENSE](./LICENSE).
