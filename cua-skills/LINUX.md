# Linux Specifics (`scripts/pc.cjs` -> `cua-driver`)

Use alongside [AGENTS.md](../AGENTS.md) and [WORKFLOW.md](WORKFLOW.md) when controlling a Linux desktop host.

## 1. Display Server & Discovery

- Start with `node scripts/pc.cjs health_check` (which runs `cua-driver doctor` in the graphical user's session). X11, XWayland, and native Wayland expose different capture and input capabilities.
- Accessibility trees use AT-SPI natively over D-Bus (no extra `pyatspi` runtime needed).
- `set_window_frame` sends EWMH window-manager requests on X11 and should be verified with `list_windows`; on Wayland it may refuse if the compositor does not expose portable top-level geometry control.

## 2. Background Delivery Boundary

- Background window input must not activate or raise the target window. Prefer AT-SPI semantic actions (`element_token`, `set_value`, `invoke_menu`) over raw pointer events.
- `delivery_mode: "foreground"` (`--foreground`) is a visible takeover — never escalate automatically; use only when the background route refuses and foreground control is explicitly authorized.

## 3. Capture Recovery (`surface_identity_unproven`)

`get_window_state` requests both AT-SPI and a window screenshot by default. If `screenshot_error.code` is `surface_identity_unproven` (common on certain Wayland compositors):
1. Check whether `tree_markdown` / `degraded_reason` returned usable semantic controls — you can still act semantically without pixels.
2. Never retry window-pixel clicks without a valid window image, and never crop a desktop image and pretend it is a verified window capture.
3. Only if the task permits full-display capture and visible desktop input, switch to `get_desktop_state` + `target: {"kind":"desktop","display_id":"primary"}`, verify via another `get_desktop_state`, or ask the user to approve pending xdg-desktop-portal dialogs.

## 4. Video Recording

- Linux X11 video uses `ffmpeg` (`x11grab`).
- Native Wayland routes by compositor (GNOME Shell helper, `wf-recorder` on wlroots, or `xdg-desktop-portal` ScreenCast + PipeWire on KDE/KWin with one-time monitor consent).
