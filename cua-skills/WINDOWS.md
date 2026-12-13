# Windows Specifics (`scripts/pc.cjs` -> `cua-driver`)

Use alongside [AGENTS.md](../AGENTS.md) and [WORKFLOW.md](WORKFLOW.md) when controlling a Windows host.

## 1. Background vs. Foreground Delivery (`delivery_mode`)

- All pointer/keyboard window actions (`click`, `double_click`, `right_click`, `drag`, `scroll`, `press_key`, `hotkey`, `type_text`) accept `delivery_mode`:
  - `"background"` (DEFAULT): Never fronts or raises the target window (`cua-driver` uses UIA patterns/hit-testing and background message routes). Keep this as default so the user can keep working uninterrupted.
  - `"foreground"`: Explicitly brings/focuses the window when a background route refuses (`background_unavailable`) or a surface only responds to real foreground input. Use `--foreground` flag only when needed and authorized.
- If a background pixel click refuses with `background_unavailable`, first check `get_window_state` for a semantic `element_token` (`set_value`, `invoke_menu`, or token `click`) before falling back to foreground.

## 2. UIA, Window Pixels, UWP Apps & Elevation

- On Windows, `get_window_state` reads Win32/UIA trees. Prefer `element_token` (`<snapshot_id>:N`) over raw coordinates.
- **Pixel coordinates**: When semantics cannot reach a control, read `x, y` pixels directly off a fresh `get_window_state` (`screenshot_frame`) or `zoom` capture and target that exact window (`target: {"kind":"window","pid":...,"window_id":...}`). Only target `{"kind":"desktop","display_id":"primary"}` when full-display visible control is authorized.
- **UWP / Packaged Apps (AUMID)**: Modern Windows 11 apps (Calculator, Notepad, Settings, Photos, etc.) use an `App UserModel ID` (e.g. `Microsoft.WindowsCalculator_8wekyb3d8bbwe!App`) and are hosted inside `ApplicationFrameHost.exe`. Pass the AUMID or app name to `launch_app` (never spawn `notepad.exe` stub blindly), then pick the live HWND from `list_windows`.
- **Administrator / UAC Programs**: `launch_app` intentionally drops elevation and cannot click UAC secure-desktop prompts. If an elevated app is needed, ask the user first, launch via `Start-Process "<path>" -Verb RunAs` after approval, and note Windows UIPI requires `cua-driver` itself to report `elevated: true` (`check_permissions`) to drive elevated windows.

## 3. Windows Process, Shell & Path Rules

- For local file edits, shell commands, and background servers on Windows, follow [ADK_FILES.md](ADK_FILES.md):
  - Always pass `--cwd` or explicit Windows paths (`C:\Users\...`).
  - Use `exec_async` (not `exec`) for dev servers, watchers, or anything long-running, and stop/inspect with `manage_task`.
  - When passing multi-line or complex JSON arguments from the Linux container to Windows via `scripts/pc.cjs`, prefer `read_file`/`edit_file`/`write_file` or raw JSON payloads (`node scripts/pc.cjs '{"action":...}'`) to avoid `cmd.exe` quoting mangling.
- Windows video recording uses `ffmpeg` (`gdigrab`) inside the interactive desktop session; see [RECORDING.md](RECORDING.md).
