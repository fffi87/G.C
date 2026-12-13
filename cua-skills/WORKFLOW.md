# Observe, Act, Verify Workflow (`scripts/pc.cjs` -> `cua-driver`)

## 1. Choose the Right Route

1. **Non-GUI Outcome**: If a task only mutates local files or runs builds/tests, use Google ADK tools (`read_file`, `edit_file`, `write_file`, `exec`, `exec_async`, `manage_task`) in [ADK_FILES.md](ADK_FILES.md).
2. **Window Geometry / Native Menus**: Use `set_window_frame` (verify with `list_windows`) or `invoke_menu`.
3. **Browser Pages**: Use [BROWSER.md](BROWSER.md) (`browser_*` via `pc.cjs`).
4. **Native GUI Controls**: `list_windows` -> `get_window_state` -> act with `element_token` (`click`, `type_text`, `set_value`) -> verify (`verify_state` or `get_window_state --since latest`).
5. **Pixel Coordinates (Window or Desktop Fallback)**: Only when semantic tree cannot reach a target (custom canvas/graphics). Capture fresh `get_window_state` (or `zoom` / `get_desktop_state`), read coordinates off `/latest_pc_screenshot.png`, act once, then re-observe.

## 2. Discover Targets

- List open windows: `node scripts/pc.cjs list_windows [--pid <p>] [--all-windows]`
- List running/installed apps: `node scripts/pc.cjs list_apps`
- Launch an app: `node scripts/pc.cjs launch_app "<name_or_path>"` (never invent PIDs; cold launches may need bounded `list_windows` polling before a window appears).
- Target object shape in JSON calls:
  - Window target: `{"kind":"window","pid":844,"window_id":10725}`
  - Desktop target: `{"kind":"desktop","display_id":"primary"}`
  - Never mix `target` object with flat top-level `pid`/`window_id`/`scope` fields.

## 3. Observe (`get_window_state`, `zoom`, `get_desktop_state`)

- Observe a window (returns compact `tree_markdown` with `[N]` rows + `snapshot_id` + screenshot saved to `/latest_pc_screenshot.png`):
  `node scripts/pc.cjs get_window_state --pid <pid> --window-id <wid> [--query "text"] [--max-elements 250] [--max-depth 6] [--format markdown|elements|both] [--since latest] [--no-screenshot] [--no-tree] [--session <name>]`
- **Best practices**:
  - Pass `--query "search"` on large windows instead of reading everything blindly.
  - After the first read, pass `--since latest` to get only `+` added / `~` changed / `-` removed rows with a fresh `snapshot_id`.
  - Use `--no-screenshot` when you only need semantic tree updates; use `--no-tree` when you only need visual refresh without invalidating current `element_token` rows.
- Zoom into a window region at full resolution:
  `node scripts/pc.cjs zoom <window_id> <x1> <y1> <x2> <y2> [--pid <p>] [--session <name>]` -> then `view_file("/latest_pc_screenshot.png")`.
- Full primary display capture (only when window-level capture cannot cover the task):
  `node scripts/pc.cjs get_desktop_state [--session <name>]` -> then `view_file("/latest_pc_screenshot.png")`.

## 4. Act (`click`, `type_text`, `set_value`, `hotkey`, `scroll`, `drag`, `invoke_menu`)

- Click by `element_token` (background by default):
  `node scripts/pc.cjs click --token <snapshot_id:N> --pid <pid> --window-id <wid> [--foreground] [--right|--double] [--session <name>]`
- Click by window-local coordinates (from fresh screenshot):
  `node scripts/pc.cjs click --x <px> --y <py> --pid <pid> --window-id <wid> [--foreground] [--session <name>]`
- Set input value directly (semantic UIA):
  `node scripts/pc.cjs set_value --token <snapshot_id:N> --value "<text>" --pid <pid> --window-id <wid>`
- Type text:
  `node scripts/pc.cjs type_text "<text>" [--token <snapshot_id:N>] [--pid <pid> --window-id <wid>] [--foreground]`
- Keys & shortcuts:
  `node scripts/pc.cjs press_key <key> [--pid <pid> --window-id <wid>]`
  `node scripts/pc.cjs hotkey <mod> <key> [...]` (e.g. `hotkey ctrl c`, `hotkey win d`)
- Scroll / Drag / Menus / Window geometry:
  `node scripts/pc.cjs scroll <up|down|left|right> [amount] [--pid <pid> --window-id <wid>]`
  `node scripts/pc.cjs drag <x1> <y1> <x2> <y2> [--pid <pid> --window-id <wid>]`
  `node scripts/pc.cjs invoke_menu "<menu_path>" --pid <pid> --window-id <wid>`
  `node scripts/pc.cjs bring_to_front --pid <pid> --window-id <wid>`
  `node scripts/pc.cjs set_window_frame --pid <pid> --window-id <wid> --x <x> --y <y> --width <w> --height <h>`
- Clipboard bridge (prefer over manual select+Ctrl+C):
  `node scripts/pc.cjs clipboard_read` / `node scripts/pc.cjs clipboard_write "<text>"`

## 5. Batch & Script Execution (`run_steps`, `run_script`)

- Run a deterministic sequence and observe changes in one call (stops at first failure):
  `node scripts/pc.cjs run_steps --json '{"steps":[{"tool":"...","args":{...}}],"observe":{...}}'`
- Run sandboxed JS over the `cua` API for branching/retries:
  `node scripts/pc.cjs run_script --code "<js>"`

## 6. Verify

- Always verify at checkpoints (`verify_state --pid <p> --window-id <w> --expect "<text>"` or `get_window_state --since latest`). Never replay a partial, canceled, or `suspected_noop` action blindly.
