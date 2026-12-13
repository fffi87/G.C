# macOS Specifics (`scripts/pc.cjs` -> `cua-driver`)

Use alongside [AGENTS.md](../AGENTS.md) and [WORKFLOW.md](WORKFLOW.md) when controlling a macOS host.

## 1. Strict No-Foreground Contract

Background window actions must preserve the user's frontmost application, cursor, and active Space. Never run commands that activate or steal focus unless foreground takeover was explicitly authorized:
- **NEVER use `open -a`, `open -b`, `open <file>`, or `open <url>`** via shell `exec` (LaunchServices unhides and foregrounds the app). Instead, launch silently via `node scripts/pc.cjs launch_app "<CFBundleIdentifier_or_name>"`.
- **NEVER run `osascript ... activate`** or AppleScript mutating `frontmost`.
- **NEVER invoke `cliclick`** or HID cursor-warping tools.
- Avoid shortcuts that semantically seize focus unless foregrounded (e.g. `Cmd+L` in browsers, `Cmd+Shift+G` in Finder).

## 2. Permissions (Accessibility & Screen Recording)

- Check permissions first with `node scripts/pc.cjs check_permissions` and `node scripts/pc.cjs health_check`.
- On macOS, Cua Driver requires **Accessibility** and **Screen Recording** grants. System permission prompts belong to the user/host owner unless the user explicitly authorized approving Cua Driver's own permission prompt in that session.
- Remember: `get_window_state` on macOS retains the pixel frame of its last screenshot while window size is unchanged (`include_screenshot: false` is safe for fast tree diffs), and `--since latest` also reports the focused element.

## 3. Apple Editors, Menus & Background Hover

- For Apple apps (TextEdit, Numbers, Preview, Finder, LibreOffice), prefer `get_window_state` + `element_token` + `set_value` + `invoke_menu` for reliable background execution without raising the window.
- Background `move_cursor` attempts native non-activating hover routes (e.g. `ax_alternate_ui`) without moving the physical pointer; inspect the result to see whether hover took effect.
- Screen video recording on macOS uses `ScreenCaptureKit` / `SCRecordingOutput` (macOS 15+) under the driver's grant; see [RECORDING.md](RECORDING.md).
