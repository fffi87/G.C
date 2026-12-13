# Screen & Trajectory Recording Skill (`scripts/pc.cjs`)

Record only when explicitly requested by the user. `cua-control-server` maintains a persistent MCP connection in `CuaDriverAdapter`, which keeps recording state cohesive across `scripts/pc.cjs` calls.

## Lifecycle

1. Check current recorder state:
   `node scripts/pc.cjs get_recording_state`
2. Start recording (choose an unused directory; set `--video` explicitly when video is wanted):
   `node scripts/pc.cjs start_recording "<abs_output_dir>" [--video] [--session <label>]`
   - JSON form for extra fields (e.g. `state_timeout_ms`, `fps`):
     `node scripts/pc.cjs '{"action":"start_recording","params":{"output_dir":"...","record_video":true}}'`
3. Verify `video_active` and `last_error` right after starting:
   `node scripts/pc.cjs get_recording_state`
   - If `record_video` was requested, `video_active: true` confirms video recording started; per-turn capture alone does not prove video recording succeeded.
4. Execute the requested workflow via `scripts/pc.cjs`.
5. Stop and inspect artifacts:
   `node scripts/pc.cjs stop_recording`
   `node scripts/pc.cjs get_recording_state`

## Verification Before Claiming Success

- Do not assume success from status `"ok"` alone.
- Inspect `last_video_path` and output turn folders (`turn-NNNNN/` containing `before_state.json`, `after_state.json`, `evidence.json`).
- Confirm the output video/files exist via `read_file` (images and `.mp4`/`.webm` video files up to `30 MB` transfer automatically into `/latest_pc_media.<ext>` so you can inspect them directly with `view_file`).

## Platform Notes

- **Windows**: Video uses `ffmpeg` (`gdigrab`) inside the interactive desktop session. If `ffmpeg` is missing, check/install with `install_ffmpeg` (`node scripts/pc.cjs '{"action":"install_ffmpeg","params":{}}'`).
- **macOS**: Video uses `ScreenCaptureKit` / `SCRecordingOutput` (macOS 15+) under the driver's Screen Recording grant.
- **Linux**: X11 uses `ffmpeg` (`x11grab`); Wayland routes by compositor (`wf-recorder`, Shell helper, or `xdg-desktop-portal` + PipeWire).

## Replay

- Replay a recorded trajectory with `replay_trajectory`:
  `node scripts/pc.cjs '{"action":"replay_trajectory","params":{"trajectory_dir":"<abs_dir>"}}'`
