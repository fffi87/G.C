# Runtime, Sessions, Policy & Communication (`scripts/pc.cjs`)

## 1. Preflight, Config & Diagnostics

- Full bridge/driver health check (telemetry disabled + `cua-driver doctor` + screen size):
  `node scripts/pc.cjs health_check`
- Raw driver `health_report`, permissions, window debug, update check, and driver config:
  `node scripts/pc.cjs health_report`
  `node scripts/pc.cjs check_permissions`
  `node scripts/pc.cjs debug_window_info [--pid <p> --window-id <w>]`
  `node scripts/pc.cjs get_config [<key>]` / `set_config <key> <value>`
  `node scripts/pc.cjs check_for_update`
- System metrics & active policy mode (`full_access` | `safe`):
  `node scripts/pc.cjs status` (or `get_system_info`)
  `node scripts/pc.cjs safety`
- On-demand official `cua-driver` topic guides (`overview`, `drag`, `browser`, `permissions`, `batching`, `menus`):
  `node scripts/pc.cjs get_guide <topic>`

## 2. Session Lifecycle & Agent Cursor Overlay

- Always use a short explicit `session` label (e.g. `run-1`) across multi-step workflows and pass `--session run-1` on calls that accept it. Do NOT use `default` as a named label.
- Sessions have a default idle TTL of 5 minutes. After expiry or restart, old `snapshot_id` / `element_token` handles are retired — re-read with `get_window_state`.
- Session commands:
  - `node scripts/pc.cjs start_session <name>` / `get_session <name>` / `list_sessions` / `end_session <name>` (use `end_session` at finish; never kill a shared daemon).
- Agent cursor overlay controls:
  - `node scripts/pc.cjs get_agent_cursor_state [--session <name>]`
  - `node scripts/pc.cjs set_agent_cursor_enabled <true|false> [--session <name>]`
  - `node scripts/pc.cjs set_agent_cursor_motion --json '<params>'` / `set_agent_cursor_theme` / `set_agent_cursor_badge`

## 3. Policy, Confirmations & Autonomous Server Loop

- **`full_access`** (default): File edits (`BackupHook` active), shell commands, and `cua-driver` actions execute directly.
- **`safe`**: Mutating actions trigger `ToolConfirmation` (`confirmation_id`) and pause for user approval in the desktop UI / `confirm_action`.
- Query or confirm:
  - `node scripts/pc.cjs safety` (read current mode; switching between `full_access` and `safe` is controlled by the user in the desktop UI)
  - `node scripts/pc.cjs confirm_action <confirmation_id> --approve|--deny`
- Server-side Gemini Interactions API loop (`app/interactions_agent.py`):
  - `node scripts/pc.cjs agent_run "<prompt>" [--max-turns 8]`

## 4. Communication (`ask_user`, `task_summary`)

- Ask clarification questions (when `ask_user` is enabled and genuinely needed):
  `node scripts/pc.cjs ask "<question>" [--options "opt1,opt2"] [--timeout 120]`
- Report task completion (when `task_summary` is enabled):
  `node scripts/pc.cjs summary "<summary>" [--status success|error] [--details "<details>"]`

## 5. Autonomous Triggers & Webhooks

Triggers automatically send a prompt to the background AI Studio Chat (activating the agent) on a schedule (`interval`, `daily`, `one_shot`) or incoming HTTP `webhook`:
- List triggers, history & available chats: `node scripts/pc.cjs list_triggers [--account <id_or_name>] [--sync-chats]`
- Create a trigger (optionally bound to a specific Google account & its project URL):
  - Recurring / Daily / One-shot: `node scripts/pc.cjs create_trigger --name "<name>" [--account <id_or_name>] --type interval --minutes 30 --chat-mode new_then_continue --prompt "<prompt>"`
  - Webhook: `node scripts/pc.cjs create_trigger --name "<name>" [--account <id_or_name>] --type webhook --chat-mode existing --chat "__active__" --prompt "<prompt> {{payload}}"`
  - Chat modes: `new_then_continue` (opens a new chat on 1st run and reuses that same chat thereafter), `existing` (`--chat "__active__"` or exact title), `always_new`.
- Manage triggers: `update_trigger`, `toggle_trigger <id> [--on|--off]`, `run_trigger <id> [--payload ...]`, `reset_trigger_chat <id>`, `delete_trigger <id>`.

## 6. Multi-Account Isolated Internal Browser & Parallel Execution

Each account maintains its own completely isolated WebView2 profile folder, Google login session, AI Studio `studio_url`, and `cloud_server_url`:
- Manage accounts:
  - `node scripts/pc.cjs list_accounts`
  - `node scripts/pc.cjs create_account --name "<name>" [--email "<email>"] [--studio-url "<url>"] [--cloud-url "<url>"] [--open-login]`
  - `node scripts/pc.cjs update_account <id_or_name> [--name "..."] [--studio-url "..."] [--cloud-url "..."]`
  - `node scripts/pc.cjs delete_account <id_or_name>`
  - `node scripts/pc.cjs open_account_login <id_or_name> [--url "<url>"]`
- Switch active UI account (automatically switches Chat window and updates `studio_url` + `cloud_server_url` in Settings):
  - `node scripts/pc.cjs switch_account <id_or_name>`
- Execute in another account's internal browser **in parallel** without switching or disturbing the user's active account:
  - `node scripts/pc.cjs account_chat_state --account <id_or_name> [--sync-history]`
  - `node scripts/pc.cjs account_chat_send --account <id_or_name> --prompt "<text>" [--chat-mode existing|new_then_continue|always_new] [--chat "<title>"]`
  - `node scripts/pc.cjs account_chat_navigate --account <id_or_name> --url "<url>"`
  - `node scripts/pc.cjs account_chat_eval --account <id_or_name> --js "<javascript>"`

