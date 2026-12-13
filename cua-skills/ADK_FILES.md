# Google ADK EnvironmentToolset + BackupHook (`scripts/pc.cjs`)

Governs all local file inspection, media loading, surgical editing, file creation, backup recovery, and shell command execution on the user's PC through `cua-control-server` (`app/env_tools.py` + `app/backup_hook.py` + `app/policy.py`).

## 1. File Reading & Automatic Media Transfer (`ReadFile` / `read_file`)

- **CLI**:
  - Full or line-numbered text: `node scripts/pc.cjs read_file "<path>" [--start <n>] [--end <n>] [--no-numbers]`
  - Directory listing shortcut: passing a directory path automatically returns `list_dir`.
  - Raw JSON: `node scripts/pc.cjs '{"action":"ReadFile","params":{"path":"...","start_line":1,"end_line":120}}'`
- **Rules**:
  - Text output is capped at `max_output_chars` (default `30000`). For large files, pass `--start` and `--end` (1-based line numbers) instead of truncating.
  - **ALWAYS read the target section before calling `edit_file`**.
  - **Automatic Media Transfer** (when `start_line` and `end_line` are omitted):
    - Supported media extensions (up to `30 MB`):
      - Images: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`
      - Video: `.mp4`, `.mov`, `.avi`, `.mkv`, `.webm`, `.mpeg`, `.mpg`
      - Audio: `.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.flac`, `.aiff`
      - Documents: `.pdf`
    - Calling `node scripts/pc.cjs read_file "<media_path>"` automatically transfers the binary via the relay and saves it in the container as `/latest_pc_media.<ext>` (printing `[PC MEDIA READY: /latest_pc_media.<ext>]`).
    - Immediately inspect it in context with `view_file("/latest_pc_media.<ext>")`.

## 2. Surgical Editing (`EditFile` / `edit_file` / `multi_replace`)

- **CLI**:
  - Single edit: `node scripts/pc.cjs edit_file "<path>" "<old_string>" "<new_string>"`
  - Multi-chunk edit: `node scripts/pc.cjs multi_replace "<path>" --json '[{"old_string":"...","new_string":"..."}]'`
  - JSON form: `node scripts/pc.cjs '{"action":"EditFile","params":{"path":"...","old_string":"...","new_string":"..."}}'`
- **Semantics & Safety**:
  - `old_string` must be non-empty and match **exactly once** in the file (line endings `\r?\n` are normalized automatically).
  - If `old_string` matches `0` times or `> 1` times, the tool fails safely without modifying the file — re-read and include more surrounding lines.
  - **Automatic Pre-Edit Backup (`BackupHook`)**: Before writing any change, `cua-control-server` copies the exact original file to `<server_dir>/backups/snapshots/<timestamp>__<slug>.bak` and appends SHA-256 metadata to `<server_dir>/backups/backup_index.jsonl`.

## 3. File Creation & Full Rewrites (`WriteFile` / `write_file`)

- **CLI**:
  - Create or overwrite: `node scripts/pc.cjs write_file "<path>" "<content>"`
  - Refuse if file exists: `node scripts/pc.cjs write_file "<path>" "<content>" --no-overwrite`
  - JSON form (best for large multi-line files): `node scripts/pc.cjs '{"action":"WriteFile","params":{"path":"...","content":"...","overwrite_approved":false}}'`
- **Rules**:
  - Use `WriteFile` only for brand-new files or deliberate full rewrites; prefer `EditFile` for existing files.
  - Modifying an existing file via `WriteFile` also triggers `BackupHook` automatically before overwriting.

## 4. Backup Inspection & Undo (`list_backups`, `undo_file_edit`)

- `node scripts/pc.cjs list_backups ["<path>"] [--limit 20]` — Lists timestamped snapshots and `backup_id` values from `backups/backup_index.jsonl`.
- `node scripts/pc.cjs undo_file_edit "<path>" [--id <backup_id>]` — Restores the most recent (or specified) snapshot after saving a `pre_restore_backup` of the current state.

## 5. Discovery Helpers (`list_dir`, `find_files`, `grep_search`)

- `node scripts/pc.cjs list_dir ["<path>"]` — Sorted directory entries with sizes.
- `node scripts/pc.cjs find_files "<glob>" [--path "<dir>"] [--max 200]` — Recursively matches filenames while auto-skipping `.git`, `.venv`, `node_modules`, `__pycache__`, and `backups`.
- `node scripts/pc.cjs grep_search "<regex>" [--path "<dir>"] [--filter "<glob>"] [--max 100]` — Regex line search across text files (skips binary files and ignored dirs).

## 6. Shell Execution & Background Tasks (`Execute` / `exec` / `exec_async` / `manage_task`)

- **Short synchronous command**:
  - `node scripts/pc.cjs exec "<command>" [--cwd "<dir>"] [--timeout-sec 30]` (also accepts legacy `--timeout <ms>`).
  - Returns `exit_code`, `stdout`, `stderr`, `elapsed_ms`, `timed_out`.
- **Long-running background task (servers, watchers, dev builds)**:
  - `node scripts/pc.cjs exec_async "<command>" [--cwd "<dir>"]`
  - Returns `task_id` and `pid`. Never run blocking dev servers with synchronous `exec`.
- **Task management (`manage_task`)**:
  - List all tasks: `node scripts/pc.cjs manage_task list`
  - Inspect status & logs: `node scripts/pc.cjs manage_task <task_id> logs` (or `status`)
  - Send stdin line: `node scripts/pc.cjs manage_task <task_id> send_input --input "<text>"`
  - Terminate process tree cleanly: `node scripts/pc.cjs manage_task <task_id> kill`
