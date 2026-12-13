#!/usr/bin/env node

/**
 * =========================================================================
 * Cua Control Server + ADK Environment Bridge CLI
 * =========================================================================
 * Bridges Google AI Studio container commands to the local cua-control-server
 * (MIT cua-driver + Google ADK EnvironmentToolset + BackupHook + PolicyEngine).
 * =========================================================================
 */

const http = require('http');
const fs = require('fs');

const PORT = 3000;
let agentToken = '';
try {
  agentToken = fs.readFileSync('.agent_token', 'utf8').trim();
} catch (e) {}

function request(reqPath, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: 'localhost',
        port: PORT,
        path: reqPath,
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Agent-Token': agentToken,
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        },
      },
      (res) => {
        let resData = '';
        res.on('data', (chunk) => (resData += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(resData));
          } catch {
            resolve(resData);
          }
        });
      }
    );

    req.on('error', (err) => reject(err));
    if (data) req.write(data);
    req.end();
  });
}

function cleanOutputData(obj) {
  if (!obj) return obj;
  if (typeof obj === 'string') {
    if (obj.startsWith('data:image/') || (obj.length > 300 && /^[A-Za-z0-9+/=]+$/.test(obj.substring(0, 100)))) {
      return '[image binary saved to latest_pc_screenshot.png]';
    }
    return obj;
  }
  if (Array.isArray(obj)) return obj.map(cleanOutputData);
  if (typeof obj === 'object') {
    const cleaned = {};
    for (const [k, v] of Object.entries(obj)) {
      if ((k === 'screenshot' || k === 'screenshotBase64' || k === 'base64' || k === 'mediaBase64' || k === 'data_base64') && typeof v === 'string' && v.length > 50) {
        cleaned[k] = k === 'mediaBase64' ? '[saved to latest_pc_media]' : '[saved to latest_pc_screenshot.png]';
      } else {
        cleaned[k] = cleanOutputData(v);
      }
    }
    return cleaned;
  }
  return obj;
}

async function printOutput(data, { skipScreenshotBanner = false } = {}) {
  if (!skipScreenshotBanner && data && typeof data === 'object' && data.screenshotInfo && data.screenshotInfo.savedTo) {
    console.log(`[PC SCREENSHOT READY: /${data.screenshotInfo.savedTo}] (view with view_file("/${data.screenshotInfo.savedTo}"))`);
  }
  if (data && typeof data === 'object' && data.mediaInfo && data.mediaInfo.savedTo) {
    console.log(`[PC MEDIA READY: /${data.mediaInfo.savedTo}] (${data.mediaInfo.mediaKind}, ${data.mediaInfo.mimeType}, ${data.mediaInfo.sizeKb}) (view with view_file("/${data.mediaInfo.savedTo}"))`);
  }
  const displayData = cleanOutputData(data);
  let directive = null;
  let advice = null;

  if (displayData && typeof displayData === 'object') {
    if (displayData.userPolicyDirective) {
      directive = displayData.userPolicyDirective;
      delete displayData.userPolicyDirective;
    }
    if (displayData.userAdviceNote) {
      advice = displayData.userAdviceNote;
      delete displayData.userAdviceNote;
    }
  }

  let outputText = typeof displayData === 'string' ? displayData : JSON.stringify(displayData, null, 2);

  if (directive) {
    outputText += `\n\n================================================================================\n[USER POLICY DIRECTIVE]:\n${directive}\n================================================================================`;
  }
  if (advice) {
    outputText += `\n\n${advice}`;
  }

  if (!directive && !advice) {
    try {
      const hintRes = await request('/api/chat-agent/live-hints?consume=true');
      if (hintRes && Array.isArray(hintRes.hints) && hintRes.hints.length > 0) {
        const hintList = hintRes.hints.map((h) => `• "${h.text}"`).join('\n');
        outputText += `\n\n================================================================================\n[USER LIVE ADVICE / HINT]:\n${hintList}\n================================================================================`;
      }
    } catch (e) {}
  }

  console.log(outputText);
}

function getFlagVal(arr, names) {
  const list = Array.isArray(names) ? names : [names];
  for (const flag of list) {
    const idx = arr.indexOf(flag);
    if (idx !== -1 && arr[idx + 1] !== undefined) {
      return arr[idx + 1];
    }
    const eqPrefix = `${flag}=`;
    const eqItem = arr.find((a) => a.startsWith(eqPrefix));
    if (eqItem) return eqItem.slice(eqPrefix.length);
  }
  return undefined;
}

function hasFlag(arr, names) {
  const list = Array.isArray(names) ? names : [names];
  return list.some((flag) => arr.includes(flag));
}

function stripFlags(arr, valueFlags = [], boolFlags = []) {
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const a = arr[i];
    if (boolFlags.includes(a)) continue;
    if (valueFlags.includes(a)) {
      i++;
      continue;
    }
    if (valueFlags.some((f) => a.startsWith(`${f}=`))) continue;
    out.push(a);
  }
  return out;
}

async function execAction(action, params = {}, opts = {}) {
  const res = await request('/api/pc-agent/execute', 'POST', { action, params });
  await printOutput(res, opts);
  return res;
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'status';
  const rest = args.slice(1);

  try {
    // 0. Raw JSON passthrough: '{"action": "...", "params": {...}}'
    if (command.startsWith('{')) {
      try {
        const parsed = JSON.parse(args.join(' '));
        if (parsed.point) {
          await execAction('point', {
            point: parsed.point,
            type: parsed.type || parsed.action_type || (parsed.action !== 'point' ? parsed.action : 'click') || 'click',
            button: parsed.button || 'left',
          });
          return;
        }
        if (parsed.action) {
          await execAction(parsed.action, parsed.params || {});
          return;
        }
        if (Array.isArray(parsed.keys)) {
          await execAction('hotkey', { keys: parsed.keys });
          return;
        }
        if (parsed.key) {
          await execAction('press_key', { key: parsed.key, modifiers: parsed.modifiers || [] });
          return;
        }
      } catch (e) {}
    }

    // -------------------------------------------------------------------------
    // SYSTEM / RUNTIME / POLICY / COMMUNICATION
    // -------------------------------------------------------------------------
    if (['status', 'info', 'sysinfo', 'get_system_info'].includes(command)) {
      await execAction('get_system_info');
      return;
    }

    if (['health_check', 'health', 'doctor'].includes(command)) {
      await execAction('health_check');
      return;
    }

    if (command === 'health_report') {
      await execAction('health_report');
      return;
    }

    if (['check_permissions', 'permissions'].includes(command)) {
      await execAction('check_permissions');
      return;
    }

    if (command === 'list_tools') {
      await execAction('list_tools');
      return;
    }

    if (command === 'get_config') {
      const key = rest[0];
      await execAction('get_config', key ? { key } : {});
      return;
    }

    if (command === 'set_config') {
      const key = rest[0];
      const rawVal = rest[1];
      if (!key || rawVal === undefined) {
        console.error('Usage: set_config <key> <json_or_string_value>');
        process.exit(1);
      }
      let value = rawVal;
      try {
        value = JSON.parse(rawVal);
      } catch {}
      await execAction('set_config', { key, value });
      return;
    }

    if (command === 'get_guide') {
      const topic = rest[0] || 'overview';
      await execAction('get_guide', { topic });
      return;
    }

    if (command === 'debug_window_info') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const params = {};
      if (pidStr) params.pid = parseInt(pidStr, 10);
      if (widStr) params.window_id = parseInt(widStr, 10);
      await execAction('debug_window_info', params);
      return;
    }

    if (command === 'check_for_update') {
      await execAction('check_for_update');
      return;
    }

    if (command === 'agent_run') {
      const maxTurns = getFlagVal(rest, '--max-turns');
      const prevId = getFlagVal(rest, '--previous-id');
      const sysInstr = getFlagVal(rest, '--system');
      const pos = stripFlags(rest, ['--max-turns', '--previous-id', '--system']);
      const prompt = pos.join(' ');
      if (!prompt) {
        console.error('Usage: agent_run "<prompt>" [--max-turns 8] [--previous-id <id>]');
        process.exit(1);
      }
      await execAction('agent_run', {
        prompt,
        ...(maxTurns ? { max_turns: parseInt(maxTurns, 10) } : {}),
        ...(prevId ? { previous_interaction_id: prevId } : {}),
        ...(sysInstr ? { system_instruction: sysInstr } : {}),
      });
      return;
    }

    if (
      [
        'get_agent_cursor_state',
        'set_agent_cursor_enabled',
        'set_agent_cursor_motion',
        'set_agent_cursor_theme',
        'set_agent_cursor_badge',
      ].includes(command)
    ) {
      const jsonStr = getFlagVal(rest, '--json');
      const session = getFlagVal(rest, '--session');
      if (jsonStr) {
        await execAction(command, JSON.parse(jsonStr));
        return;
      }
      const pos = stripFlags(rest, ['--session']);
      const params = { ...(session ? { session } : {}) };
      if (command === 'set_agent_cursor_enabled' && pos[0] !== undefined) {
        params.enabled = pos[0] === 'true' || pos[0] === '1' || pos[0] === 'on';
      } else if (command === 'set_agent_cursor_theme' && pos[0]) {
        params.theme = pos[0];
      } else if (command === 'set_agent_cursor_badge' && pos[0] !== undefined) {
        params.text = pos.join(' ');
      }
      await execAction(command, params);
      return;
    }

    if (['start_session', 'get_session', 'end_session'].includes(command)) {
      const session = rest[0] || getFlagVal(rest, '--session');
      if (!session) {
        console.error(`Usage: ${command} <session_name>`);
        process.exit(1);
      }
      await execAction(command, { session });
      return;
    }

    if (command === 'list_sessions') {
      await execAction('list_sessions');
      return;
    }

    if (['safety', 'safety_settings', 'get_safety_settings', 'get_policy'].includes(command)) {
      await execAction(command === 'get_policy' ? 'get_policy' : 'safety_settings');
      return;
    }

    if (command === 'set_policy') {
      const mode = rest[0];
      if (!mode || !['safe', 'full_access'].includes(mode)) {
        console.error('Usage: set_policy <full_access|safe>');
        process.exit(1);
      }
      await execAction('set_policy', { mode });
      return;
    }

    if (command === 'confirm_action') {
      const confirmation_id = rest[0];
      const confirmed = hasFlag(rest, ['--approve', '--yes', '--confirm']) && !hasFlag(rest, ['--deny', '--reject']);
      if (!confirmation_id) {
        console.error('Usage: confirm_action <confirmation_id> --approve|--deny');
        process.exit(1);
      }
      await execAction('confirm_action', { confirmation_id, confirmed });
      return;
    }

    if (['ask', 'ask_user', 'question'].includes(command)) {
      const timeoutVal = getFlagVal(rest, '--timeout');
      const optVal = getFlagVal(rest, '--options');
      const titleVal = getFlagVal(rest, '--title');
      const cleanPos = stripFlags(rest, ['--timeout', '--options', '--title']);
      const question = cleanPos.join(' ');
      if (!question) {
        console.error('Usage: ask "<question>" [--options "opt1,opt2"] [--timeout 120]');
        process.exit(1);
      }
      const quickOptions = optVal ? optVal.split(',').map((s) => s.trim()).filter(Boolean) : [];
      const timeoutSec = timeoutVal ? parseInt(timeoutVal, 10) || 120 : 120;
      const res = await request('/api/pc-agent/execute', 'POST', {
        action: 'ask_user',
        params: {
          question,
          options: quickOptions,
          quick_options: quickOptions,
          timeout_sec: timeoutSec,
          timeoutMs: (timeoutSec + 5) * 1000,
          ...(titleVal ? { title: titleVal } : {}),
        },
      });
      await printOutput(res);
      return;
    }

    if (['summary', 'task_summary'].includes(command)) {
      const status = getFlagVal(rest, '--status') || 'success';
      const details = getFlagVal(rest, '--details') || '';
      const cleanPos = stripFlags(rest, ['--status', '--details']);
      const summaryText = cleanPos.join(' ');
      if (!summaryText) {
        console.error('Usage: summary "<text>" [--status success|error] [--details "<details>"]');
        process.exit(1);
      }
      await execAction('task_summary', { summary: summaryText, status, details });
      return;
    }

    // -------------------------------------------------------------------------
    // TRIGGERS & WEBHOOKS (AUTONOMOUS SCHEDULER)
    // -------------------------------------------------------------------------
    if (['list_triggers', 'triggers'].includes(command)) {
      await execAction('list_triggers', { include_history: !hasFlag(rest, '--no-history') });
      return;
    }

    if (command === 'create_trigger' || command === 'update_trigger') {
      const jsonStr = getFlagVal(rest, '--json');
      let params = {};
      if (jsonStr) {
        try {
          params = JSON.parse(jsonStr);
        } catch {
          console.error(`Usage: ${command} --json '<json>'`);
          process.exit(1);
        }
      } else {
        const idFlag = getFlagVal(rest, '--id');
        const name = getFlagVal(rest, '--name');
        const trigger_type = getFlagVal(rest, ['--type', '--trigger-type']);
        const prompt = getFlagVal(rest, '--prompt');
        const everyMin = getFlagVal(rest, ['--minutes', '--every', '--interval-minutes']);
        const everySec = getFlagVal(rest, ['--seconds', '--interval-seconds']);
        const timeHhmm = getFlagVal(rest, ['--time', '--at']);
        const days = getFlagVal(rest, '--days');
        const runAt = getFlagVal(rest, '--run-at');
        const delaySec = getFlagVal(rest, '--delay');
        const chatMode = getFlagVal(rest, '--chat-mode');
        const chatTitle = getFlagVal(rest, ['--chat', '--chat-title']);
        const pos = stripFlags(
          rest,
          [
            '--id', '--name', '--type', '--trigger-type', '--prompt',
            '--minutes', '--every', '--interval-minutes', '--seconds', '--interval-seconds',
            '--time', '--at', '--days', '--run-at', '--delay', '--chat-mode', '--chat', '--chat-title',
          ],
          ['--disabled', '--enabled', '--no-append', '--new-then-continue', '--always-new', '--existing']
        );

        if (command === 'update_trigger') {
          params.id = idFlag || pos[0];
          if (!params.id) {
            console.error('Usage: update_trigger <id> [--name "..."] [--prompt "..."] ...');
            process.exit(1);
          }
        }
        if (name) params.name = name;
        if (trigger_type) params.trigger_type = trigger_type;
        if (prompt !== undefined) params.prompt = prompt;
        else if (command === 'create_trigger' && pos.length) params.prompt = pos.join(' ');
        if (everyMin !== undefined) params.interval_minutes = parseFloat(everyMin);
        if (everySec !== undefined) params.interval_seconds = parseFloat(everySec);
        if (timeHhmm) params.time_hhmm = timeHhmm;
        if (days) params.days = days.split(',').map((s) => s.trim()).filter(Boolean);
        if (runAt) params.run_at = runAt;
        if (delaySec !== undefined) params.delay_seconds = parseFloat(delaySec);
        if (chatMode) params.chat_mode = chatMode;
        else if (hasFlag(rest, '--new-then-continue')) params.chat_mode = 'new_then_continue';
        else if (hasFlag(rest, '--always-new')) params.chat_mode = 'always_new';
        else if (hasFlag(rest, '--existing')) params.chat_mode = 'existing';
        if (chatTitle !== undefined) params.chat_title = chatTitle;
        if (hasFlag(rest, '--disabled')) params.enabled = false;
        else if (hasFlag(rest, '--enabled')) params.enabled = true;
        if (hasFlag(rest, '--no-append')) params.append_payload = false;
      }
      await execAction(command, params);
      return;
    }

    if (command === 'delete_trigger') {
      const id = getFlagVal(rest, '--id') || rest[0];
      if (!id) {
        console.error('Usage: delete_trigger <id_or_name>');
        process.exit(1);
      }
      await execAction('delete_trigger', { id });
      return;
    }

    if (command === 'toggle_trigger') {
      const id = getFlagVal(rest, '--id') || stripFlags(rest, ['--id'], ['--on', '--off', '--enable', '--disable'])[0];
      if (!id) {
        console.error('Usage: toggle_trigger <id_or_name> [--on|--off]');
        process.exit(1);
      }
      const params = { id };
      if (hasFlag(rest, ['--on', '--enable'])) params.enabled = true;
      else if (hasFlag(rest, ['--off', '--disable'])) params.enabled = false;
      await execAction('toggle_trigger', params);
      return;
    }

    if (command === 'run_trigger') {
      const id = getFlagVal(rest, '--id') || stripFlags(rest, ['--id', '--payload'], ['--sync'])[0];
      const rawPayload = getFlagVal(rest, '--payload');
      if (!id) {
        console.error('Usage: run_trigger <id_or_name> [--payload "<json_or_text>"] [--sync]');
        process.exit(1);
      }
      let payload = rawPayload;
      if (rawPayload) {
        try {
          payload = JSON.parse(rawPayload);
        } catch {}
      }
      await execAction('run_trigger', {
        id,
        ...(payload !== undefined ? { payload } : {}),
        ...(hasFlag(rest, '--sync') ? { async: false } : {}),
      });
      return;
    }

    if (command === 'reset_trigger_chat') {
      const id = getFlagVal(rest, '--id') || rest[0];
      if (!id) {
        console.error('Usage: reset_trigger_chat <id_or_name>');
        process.exit(1);
      }
      await execAction('reset_trigger_chat', { id });
      return;
    }

    // -------------------------------------------------------------------------
    // CUA-DRIVER OBSERVATION & WINDOW MANAGEMENT
    // -------------------------------------------------------------------------
    if (command === 'list_apps' || command === 'apps') {
      await execAction('list_apps');
      return;
    }

    if (command === 'list_windows' || command === 'windows') {
      const pidStr = getFlagVal(rest, '--pid');
      const allWindows = hasFlag(rest, ['--all-windows', '--all']);
      const params = {};
      if (pidStr !== undefined) params.pid = parseInt(pidStr, 10);
      if (allWindows) params.on_screen_only = false;
      await execAction('list_windows', params);
      return;
    }

    if (command === 'get_window_state' || command === 'window_state') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const query = getFlagVal(rest, '--query');
      const maxEl = getFlagVal(rest, '--max-elements');
      const maxDepth = getFlagVal(rest, '--max-depth');
      const treeFormat = getFlagVal(rest, '--format');
      const since = getFlagVal(rest, '--since');
      const session = getFlagVal(rest, '--session');
      const pos = stripFlags(
        rest,
        ['--pid', '--window-id', '--wid', '--query', '--max-elements', '--max-depth', '--format', '--since', '--session'],
        ['--no-screenshot', '--no-tree', '--full', '--verbose']
      );
      const pid = pidStr !== undefined ? parseInt(pidStr, 10) : (pos[0] !== undefined ? parseInt(pos[0], 10) : undefined);
      const window_id = widStr !== undefined ? parseInt(widStr, 10) : (pos[1] !== undefined ? parseInt(pos[1], 10) : undefined);
      if (!pid || !window_id) {
        console.error('Usage: get_window_state --pid <pid> --window-id <wid> [--query "text"] [--since latest] [--format markdown|elements|both] [--no-screenshot] [--no-tree]');
        process.exit(1);
      }
      const params = { pid, window_id };
      if (query) params.query = query;
      if (maxEl) params.max_elements = parseInt(maxEl, 10);
      if (maxDepth) params.max_depth = parseInt(maxDepth, 10);
      if (treeFormat) params.tree_format = treeFormat;
      if (since) params.since = since;
      if (session) params.session = session;
      if (hasFlag(rest, '--no-screenshot')) params.include_screenshot = false;
      if (hasFlag(rest, '--no-tree')) params.include_accessibility_tree = false;
      if (hasFlag(rest, '--full')) params.full_output = true;
      if (hasFlag(rest, '--verbose')) params.verbose = true;
      await execAction('get_window_state', params);
      return;
    }

    if (command === 'get_desktop_state' || command === 'desktop_state') {
      const maxDim = getFlagVal(rest, ['--max-dim', '--max-image-dimension']);
      const session = getFlagVal(rest, '--session');
      const params = {};
      if (maxDim) params.max_image_dimension = parseInt(maxDim, 10);
      if (session) params.session = session;
      await execAction('get_desktop_state', params);
      return;
    }

    if (command === 'verify_state') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const expectVal = getFlagVal(rest, '--expect');
      const session = getFlagVal(rest, '--session');
      if (!pidStr || !widStr) {
        console.error('Usage: verify_state --pid <pid> --window-id <wid> [--expect "<json_or_text>"]');
        process.exit(1);
      }
      const params = { pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) };
      if (expectVal) {
        try {
          params.expect = JSON.parse(expectVal);
        } catch {
          params.expect = expectVal;
        }
      }
      if (session) params.session = session;
      await execAction('verify_state', params);
      return;
    }

    if (command === 'get_accessibility_tree') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      if (!pidStr || !widStr) {
        console.error('Usage: get_accessibility_tree --pid <pid> --window-id <wid>');
        process.exit(1);
      }
      await execAction('get_accessibility_tree', { pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) });
      return;
    }

    if (command === 'zoom' || command === 'crop') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const pos = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session']);
      let window_id;
      let coords;
      if (widStr !== undefined) {
        window_id = parseInt(widStr, 10);
        coords = pos.slice(0, 4).map(Number);
      } else if (pos.length >= 5) {
        window_id = parseInt(pos[0], 10);
        coords = pos.slice(1, 5).map(Number);
      } else {
        console.error('Usage: zoom <window_id> <x1> <y1> <x2> <y2> [--pid <pid>]');
        process.exit(1);
      }
      const params = {
        window_id,
        x1: coords[0],
        y1: coords[1],
        x2: coords[2],
        y2: coords[3],
      };
      if (pidStr) params.pid = parseInt(pidStr, 10);
      if (session) params.session = session;
      await execAction('zoom', params);
      return;
    }

    if (command === 'get_screen_size' || command === 'screen_size') {
      await execAction('get_screen_size');
      return;
    }

    if (command === 'get_cursor_position' || command === 'cursor_pos') {
      await execAction('get_cursor_position');
      return;
    }

    // -------------------------------------------------------------------------
    // CUA-DRIVER NATIVE ACTIONS
    // -------------------------------------------------------------------------
    if (['click', 'double_click', 'right_click', 'mouse_click'].includes(command)) {
      const token = getFlagVal(rest, ['--token', '--element-token']);
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const xStr = getFlagVal(rest, '--x');
      const yStr = getFlagVal(rest, '--y');
      const btnFlag = getFlagVal(rest, '--button');
      const countFlag = getFlagVal(rest, '--count');
      const session = getFlagVal(rest, '--session');
      const isNorm = hasFlag(rest, ['--norm', '-norm']);
      const foreground = hasFlag(rest, '--foreground');
      const pos = stripFlags(
        rest,
        ['--token', '--element-token', '--pid', '--window-id', '--wid', '--x', '--y', '--button', '--count', '--session'],
        ['--norm', '-norm', '--foreground', '--right', '--double', '--middle']
      );

      if (isNorm && pos.length >= 2) {
        await execAction('click_point', {
          x: parseFloat(pos[0]),
          y: parseFloat(pos[1]),
          button: btnFlag || pos[2] || 'left',
          clicks: parseInt(countFlag || pos[3] || '1', 10),
          norm: true,
        });
        return;
      }

      let actName = command === 'mouse_click' ? 'click' : command;
      if (hasFlag(rest, '--right')) actName = 'right_click';
      else if (hasFlag(rest, '--double')) actName = 'double_click';

      const params = {
        delivery_mode: foreground ? 'foreground' : 'background',
      };
      if (pidStr && widStr) {
        params.target = { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) };
      } else {
        params.target = { kind: 'desktop', display_id: 'primary' };
        if (!token) params.delivery_mode = 'foreground';
      }

      if (token) {
        params.element_token = token;
      } else if (xStr !== undefined && yStr !== undefined) {
        params.x = parseFloat(xStr);
        params.y = parseFloat(yStr);
      } else if (pos.length >= 2 && !isNaN(parseFloat(pos[0])) && !isNaN(parseFloat(pos[1]))) {
        params.x = parseFloat(pos[0]);
        params.y = parseFloat(pos[1]);
        if (pos[2] && !btnFlag) params.button = pos[2];
        if (pos[3] && !countFlag) params.clicks = parseInt(pos[3], 10);
      } else if (pos[0] && pos[0].includes(':')) {
        params.element_token = pos[0];
      } else {
        console.error('Usage: click --token <snapshot_id:N> --pid <p> --window-id <w> [--foreground] | click --x <px> --y <py> [--pid <p> --window-id <w>]');
        process.exit(1);
      }

      if (btnFlag) params.button = btnFlag;
      else if (hasFlag(rest, '--middle')) params.button = 'middle';
      if (countFlag) params.clicks = parseInt(countFlag, 10);
      if (session) params.session = session;
      await execAction(actName, params);
      return;
    }

    if (['move_cursor', 'move', 'hover'].includes(command)) {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const isNorm = hasFlag(rest, ['--norm', '-norm']);
      const pos = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session'], ['--norm', '-norm']);
      const x = parseFloat(pos[0]) || 0;
      const y = parseFloat(pos[1]) || 0;
      if (isNorm) {
        await execAction('move_point', { x, y, norm: true });
        return;
      }
      const params = {
        x,
        y,
        target: pidStr && widStr ? { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) } : { kind: 'desktop', display_id: 'primary' },
      };
      if (session) params.session = session;
      await execAction('move_cursor', params);
      return;
    }

    if (['drag', 'drag_and_drop'].includes(command)) {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const foreground = hasFlag(rest, '--foreground');
      const isNorm = hasFlag(rest, ['--norm', '-norm']);
      const pos = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session'], ['--norm', '-norm', '--foreground']);
      if (pos.length < 4) {
        console.error('Usage: drag <x1> <y1> <x2> <y2> [--pid <p> --window-id <w>] [--foreground] [--norm]');
        process.exit(1);
      }
      if (isNorm) {
        await execAction('drag_point', {
          start_x: parseFloat(pos[0]),
          start_y: parseFloat(pos[1]),
          end_x: parseFloat(pos[2]),
          end_y: parseFloat(pos[3]),
          norm: true,
        });
        return;
      }
      const params = {
        from_x: parseFloat(pos[0]),
        from_y: parseFloat(pos[1]),
        to_x: parseFloat(pos[2]),
        to_y: parseFloat(pos[3]),
        delivery_mode: foreground ? 'foreground' : 'background',
        target: pidStr && widStr ? { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) } : { kind: 'desktop', display_id: 'primary' },
      };
      if (session) params.session = session;
      await execAction('drag', params);
      return;
    }

    if (['type_text', 'type'].includes(command)) {
      const token = getFlagVal(rest, ['--token', '--element-token']);
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const foreground = hasFlag(rest, '--foreground');
      const enter = hasFlag(rest, '--enter');
      const pos = stripFlags(rest, ['--token', '--element-token', '--pid', '--window-id', '--wid', '--session'], ['--foreground', '--enter']);
      const text = pos.join(' ');
      if (!text) {
        console.error('Usage: type_text "<text>" [--token <snapshot_id:N>] [--pid <p> --window-id <w>] [--foreground] [--enter]');
        process.exit(1);
      }
      const params = { text };
      if (token) params.element_token = token;
      if (pidStr && widStr) {
        params.target = { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) };
        params.delivery_mode = foreground ? 'foreground' : 'background';
      }
      if (session) params.session = session;
      const res = await execAction('type_text', params);
      if (enter && res && res.success) {
        await execAction('press_key', {
          key: 'return',
          ...(params.target ? { target: params.target, delivery_mode: params.delivery_mode } : { target: { kind: 'desktop', display_id: 'primary' } }),
        });
      }
      return;
    }

    if (command === 'set_value') {
      const token = getFlagVal(rest, ['--token', '--element-token']);
      const value = getFlagVal(rest, '--value');
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      if (!token || value === undefined) {
        console.error('Usage: set_value --token <snapshot_id:N> --value "<text>" [--pid <p> --window-id <w>]');
        process.exit(1);
      }
      const params = { element_token: token, value };
      if (pidStr) params.pid = parseInt(pidStr, 10);
      if (widStr) params.window_id = parseInt(widStr, 10);
      if (session) params.session = session;
      await execAction('set_value', params);
      return;
    }

    if (command === 'press_key' || command === 'key') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const foreground = hasFlag(rest, '--foreground');
      const pos = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session'], ['--foreground']);
      const key = pos[0];
      const modifiers = pos.slice(1);
      if (!key) {
        console.error('Usage: press_key <key> [modifiers...] [--pid <p> --window-id <w>]');
        process.exit(1);
      }
      const params = {
        key,
        ...(modifiers.length ? { modifiers } : {}),
        target: pidStr && widStr ? { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) } : { kind: 'desktop', display_id: 'primary' },
        delivery_mode: foreground || !(pidStr && widStr) ? 'foreground' : 'background',
      };
      if (session) params.session = session;
      await execAction('press_key', params);
      return;
    }

    if (command === 'hotkey') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const foreground = hasFlag(rest, '--foreground');
      const keys = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session'], ['--foreground']);
      if (keys.length < 2) {
        console.error('Usage: hotkey <mod> <key> [...] [--pid <p> --window-id <w>]');
        process.exit(1);
      }
      const params = {
        keys,
        target: pidStr && widStr ? { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) } : { kind: 'desktop', display_id: 'primary' },
        delivery_mode: foreground || !(pidStr && widStr) ? 'foreground' : 'background',
      };
      if (session) params.session = session;
      await execAction('hotkey', params);
      return;
    }

    if (['scroll', 'mouse_scroll'].includes(command)) {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const pos = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session']);
      const direction = pos[0] || 'down';
      const amount = pos[1] !== undefined ? parseInt(pos[1], 10) : 5;
      const params = {
        direction,
        amount,
        ...(pidStr && widStr ? { target: { kind: 'window', pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) } } : {}),
      };
      if (session) params.session = session;
      await execAction('scroll', params);
      return;
    }

    if (['launch_app', 'open_app', 'launch'].includes(command)) {
      const target = rest.join(' ').trim();
      if (!target) {
        console.error('Usage: launch_app "<name_or_path_or_bundle_id>"');
        process.exit(1);
      }
      if (command === 'open_app') {
        await execAction('open_app', { target });
      } else {
        const isPath = target.includes(':\\') || target.includes('/') || target.endsWith('.app');
        await execAction('launch_app', isPath ? { path: target } : { name: target });
      }
      return;
    }

    if (['kill_app', 'close_app', 'kill'].includes(command)) {
      const target = rest[0];
      if (!target) {
        console.error('Usage: kill_app <pid> | close_app <name_or_pid>');
        process.exit(1);
      }
      if (/^\d+$/.test(target)) {
        await execAction('kill_app', { pid: parseInt(target, 10) });
      } else {
        await execAction('close_app', { target });
      }
      return;
    }

    if (command === 'bring_to_front') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      if (!pidStr || !widStr) {
        console.error('Usage: bring_to_front --pid <pid> --window-id <wid>');
        process.exit(1);
      }
      await execAction('bring_to_front', { pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) });
      return;
    }

    if (command === 'set_window_frame') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const x = getFlagVal(rest, '--x');
      const y = getFlagVal(rest, '--y');
      const width = getFlagVal(rest, ['--width', '--w']);
      const height = getFlagVal(rest, ['--height', '--h']);
      if (!pidStr || !widStr) {
        console.error('Usage: set_window_frame --pid <p> --window-id <w> --x <x> --y <y> --width <w> --height <h>');
        process.exit(1);
      }
      const params = { pid: parseInt(pidStr, 10), window_id: parseInt(widStr, 10) };
      if (x !== undefined) params.x = parseInt(x, 10);
      if (y !== undefined) params.y = parseInt(y, 10);
      if (width !== undefined) params.width = parseInt(width, 10);
      if (height !== undefined) params.height = parseInt(height, 10);
      await execAction('set_window_frame', params);
      return;
    }

    if (command === 'invoke_menu') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const session = getFlagVal(rest, '--session');
      const pos = stripFlags(rest, ['--pid', '--window-id', '--wid', '--session']);
      const menuPath = pos.join(' ');
      if (!pidStr || !widStr || !menuPath) {
        console.error('Usage: invoke_menu "<menu_path>" --pid <pid> --window-id <wid>');
        process.exit(1);
      }
      await execAction('invoke_menu', {
        pid: parseInt(pidStr, 10),
        window_id: parseInt(widStr, 10),
        path: menuPath,
        ...(session ? { session } : {}),
      });
      return;
    }

    if (['clipboard_read', 'clip_read'].includes(command)) {
      await execAction('clipboard_read', { include_text: true });
      return;
    }

    if (['clipboard_write', 'clip_write'].includes(command)) {
      const text = rest.join(' ');
      await execAction('clipboard_write', { text });
      return;
    }

    if (command === 'run_steps') {
      const jsonStr = getFlagVal(rest, '--json') || rest.join(' ');
      let payload;
      try {
        payload = JSON.parse(jsonStr);
      } catch {
        console.error('Usage: run_steps --json \'{"steps":[...],"observe":{...}}\'');
        process.exit(1);
      }
      await execAction('run_steps', payload);
      return;
    }

    if (command === 'run_script') {
      const code = getFlagVal(rest, '--code') || rest.join(' ');
      if (!code) {
        console.error('Usage: run_script --code "<js>"');
        process.exit(1);
      }
      await execAction('run_script', { script: code });
      return;
    }

    // -------------------------------------------------------------------------
    // RECORDING & REPLAY
    // -------------------------------------------------------------------------
    if (command === 'start_recording') {
      const video = hasFlag(rest, ['--video', '--record-video']);
      const session = getFlagVal(rest, '--session');
      const dirFlag = getFlagVal(rest, ['--output-dir', '--dir']);
      const pos = stripFlags(rest, ['--session', '--output-dir', '--dir'], ['--video', '--record-video']);
      const output_dir = dirFlag || pos[0];
      if (!output_dir) {
        console.error('Usage: start_recording "<abs_output_dir>" [--video] [--session <name>]');
        process.exit(1);
      }
      await execAction('start_recording', {
        output_dir,
        record_video: video,
        ...(session ? { session } : {}),
      });
      return;
    }

    if (command === 'stop_recording') {
      await execAction('stop_recording');
      return;
    }

    if (command === 'get_recording_state') {
      await execAction('get_recording_state');
      return;
    }

    if (command === 'replay_trajectory') {
      const dir = rest[0];
      if (!dir) {
        console.error('Usage: replay_trajectory "<abs_trajectory_dir>"');
        process.exit(1);
      }
      await execAction('replay_trajectory', { trajectory_dir: dir });
      return;
    }

    if (command === 'install_ffmpeg') {
      await execAction('install_ffmpeg');
      return;
    }

    // -------------------------------------------------------------------------
    // DIRECT BROWSER TOOLS (CUA-DRIVER CDP)
    // -------------------------------------------------------------------------
    if (command === 'get_browser_state') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const snapshot_format = getFlagVal(rest, '--format');
      const session = getFlagVal(rest, '--session');
      const params = {};
      if (pidStr) params.pid = parseInt(pidStr, 10);
      if (widStr) params.window_id = parseInt(widStr, 10);
      if (target_id) params.target_id = target_id;
      if (tab_id) params.tab_id = tab_id;
      if (snapshot_format) params.snapshot_format = snapshot_format;
      if (hasFlag(rest, '--screenshot')) params.include_screenshot = true;
      if (session) params.session = session;
      await execAction('get_browser_state', params);
      return;
    }

    if (command === 'browser_prepare') {
      const pidStr = getFlagVal(rest, '--pid');
      const widStr = getFlagVal(rest, ['--window-id', '--wid']);
      const strategyKind = getFlagVal(rest, '--strategy');
      const profileMode = getFlagVal(rest, '--profile-mode');
      const profileName = getFlagVal(rest, '--profile-name');
      const session = getFlagVal(rest, '--session');
      const params = {};
      if (pidStr) params.pid = parseInt(pidStr, 10);
      if (widStr) params.window_id = parseInt(widStr, 10);
      if (strategyKind) params.strategy = { kind: strategyKind };
      if (profileMode) {
        params.profile = { mode: profileMode, ...(profileName ? { name: profileName } : {}) };
      }
      if (hasFlag(rest, '--allow-launch')) params.allow_launch = true;
      if (session) params.session = session;
      await execAction('browser_prepare', params);
      return;
    }

    if (command === 'browser_navigate') {
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const url = getFlagVal(rest, '--url');
      const session = getFlagVal(rest, '--session');
      if (!target_id || !tab_id || !url) {
        console.error('Usage: browser_navigate --target-id <tid> --tab-id <tab> --url "<url>" [--session <name>]');
        process.exit(1);
      }
      await execAction('browser_navigate', { target_id, tab_id, url, ...(session ? { session } : {}) });
      return;
    }

    if (command === 'browser_click') {
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const ref = getFlagVal(rest, '--ref');
      const session = getFlagVal(rest, '--session');
      if (!target_id || !tab_id || !ref) {
        console.error('Usage: browser_click --target-id <tid> --tab-id <tab> --ref "<ref>" [--session <name>]');
        process.exit(1);
      }
      await execAction('browser_click', { target_id, tab_id, ref, ...(session ? { session } : {}) });
      return;
    }

    if (command === 'browser_type') {
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const ref = getFlagVal(rest, '--ref');
      const text = getFlagVal(rest, '--text');
      const session = getFlagVal(rest, '--session');
      if (!target_id || !tab_id || !ref || text === undefined) {
        console.error('Usage: browser_type --target-id <tid> --tab-id <tab> --ref "<ref>" --text "<text>" [--replace]');
        process.exit(1);
      }
      await execAction('browser_type', {
        target_id,
        tab_id,
        ref,
        text,
        ...(hasFlag(rest, '--replace') ? { replace: true } : {}),
        ...(session ? { session } : {}),
      });
      return;
    }

    if (command === 'browser_select') {
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const ref = getFlagVal(rest, '--ref');
      const value = getFlagVal(rest, '--value');
      const session = getFlagVal(rest, '--session');
      if (!target_id || !tab_id || !ref || value === undefined) {
        console.error('Usage: browser_select --target-id <tid> --tab-id <tab> --ref "<ref>" --value "<val>"');
        process.exit(1);
      }
      await execAction('browser_select', { target_id, tab_id, ref, value, ...(session ? { session } : {}) });
      return;
    }

    if (command === 'browser_dialog') {
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const prompt_text = getFlagVal(rest, '--prompt-text');
      const session = getFlagVal(rest, '--session');
      const accept = !hasFlag(rest, '--dismiss');
      if (!target_id || !tab_id) {
        console.error('Usage: browser_dialog --target-id <tid> --tab-id <tab> --accept|--dismiss [--prompt-text "<text>"]');
        process.exit(1);
      }
      await execAction('browser_dialog', {
        target_id,
        tab_id,
        accept,
        ...(prompt_text !== undefined ? { prompt_text } : {}),
        ...(session ? { session } : {}),
      });
      return;
    }

    if (command === 'browser_set_input_files') {
      const target_id = getFlagVal(rest, '--target-id');
      const tab_id = getFlagVal(rest, '--tab-id');
      const ref = getFlagVal(rest, '--ref');
      const filesStr = getFlagVal(rest, '--files');
      const session = getFlagVal(rest, '--session');
      if (!target_id || !tab_id || !ref || !filesStr) {
        console.error('Usage: browser_set_input_files --target-id <tid> --tab-id <tab> --ref "<ref>" --files "<path1,path2>"');
        process.exit(1);
      }
      const files = filesStr.split(',').map((s) => s.trim()).filter(Boolean);
      await execAction('browser_set_input_files', { target_id, tab_id, ref, files, ...(session ? { session } : {}) });
      return;
    }

    if (['browser_download', 'browser_pointer', 'browser_motion_policy', 'page'].includes(command)) {
      const jsonStr = getFlagVal(rest, '--json') || rest.join(' ');
      let params = {};
      if (jsonStr && jsonStr.trim().startsWith('{')) {
        params = JSON.parse(jsonStr);
      }
      await execAction(command, params);
      return;
    }

    // -------------------------------------------------------------------------
    // GOOGLE ADK ENVIRONMENT TOOLSET + BACKUP HOOK
    // -------------------------------------------------------------------------
    if (['read_file', 'ReadFile', 'read'].includes(command)) {
      const startStr = getFlagVal(rest, ['--start', '--start-line']);
      const endStr = getFlagVal(rest, ['--end', '--end-line']);
      const noNumbers = hasFlag(rest, '--no-numbers');
      const pos = stripFlags(rest, ['--start', '--start-line', '--end', '--end-line'], ['--no-numbers']);
      const filePath = pos[0];
      if (!filePath) {
        console.error('Usage: read_file "<path>" [--start <n>] [--end <n>] [--no-numbers]');
        process.exit(1);
      }
      const params = { path: filePath, line_numbers: !noNumbers };
      if (startStr !== undefined) params.start_line = parseInt(startStr, 10);
      if (endStr !== undefined) params.end_line = parseInt(endStr, 10);
      const res = await request('/api/pc-agent/execute', 'POST', { action: 'ReadFile', params });
      if (res && res.success && res.content !== undefined && !res.is_media) {
        console.log(`=== File: ${res.path} (${res.size} bytes) ===\n${res.content}`);
      } else {
        await printOutput(res);
      }
      return;
    }

    if (['edit_file', 'EditFile', 'edit'].includes(command)) {
      const filePath = rest[0];
      const old_string = rest[1];
      const new_string = rest[2] !== undefined ? rest[2] : '';
      if (!filePath || old_string === undefined) {
        console.error('Usage: edit_file "<path>" "<old_string>" "<new_string>"');
        process.exit(1);
      }
      await execAction('EditFile', { path: filePath, old_string, new_string });
      return;
    }

    if (command === 'multi_replace') {
      const filePath = rest[0];
      const jsonStr = getFlagVal(rest, '--json');
      let chunks = [];
      if (jsonStr) {
        try {
          chunks = JSON.parse(jsonStr);
        } catch {
          console.error('Error: invalid JSON passed to --json');
          process.exit(1);
        }
      }
      if (!filePath || !Array.isArray(chunks) || !chunks.length) {
        console.error('Usage: multi_replace "<path>" --json \'[{"old_string":"...","new_string":"..."}]\'');
        process.exit(1);
      }
      await execAction('multi_replace', { path: filePath, chunks });
      return;
    }

    if (['write_file', 'WriteFile', 'write'].includes(command)) {
      const noOverwrite = hasFlag(rest, '--no-overwrite');
      const pos = stripFlags(rest, [], ['--no-overwrite']);
      const filePath = pos[0];
      const rawContent = pos.slice(1).join(' ');
      const content =
        rawContent.includes('\\n') && !rawContent.includes('\n')
          ? rawContent.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r')
          : rawContent;
      if (!filePath) {
        console.error('Usage: write_file "<path>" "<content>" [--no-overwrite]');
        process.exit(1);
      }
      await execAction('WriteFile', { path: filePath, content, overwrite_approved: !noOverwrite });
      return;
    }

    if (command === 'list_backups' || command === 'backups') {
      const limitStr = getFlagVal(rest, '--limit');
      const pos = stripFlags(rest, ['--limit']);
      const params = {};
      if (pos[0]) params.path = pos[0];
      if (limitStr) params.limit = parseInt(limitStr, 10);
      await execAction('list_backups', params);
      return;
    }

    if (command === 'undo_file_edit' || command === 'undo_edit') {
      const backup_id = getFlagVal(rest, ['--id', '--backup-id']);
      const pos = stripFlags(rest, ['--id', '--backup-id']);
      if (!pos[0] && !backup_id) {
        console.error('Usage: undo_file_edit "<path>" [--id <backup_id>]');
        process.exit(1);
      }
      await execAction('undo_file_edit', {
        ...(pos[0] ? { path: pos[0] } : {}),
        ...(backup_id ? { backup_id } : {}),
      });
      return;
    }

    if (['list_dir', 'list_directory', 'list', 'ls'].includes(command)) {
      const dirPath = rest[0] || '.';
      await execAction('list_dir', { path: dirPath });
      return;
    }

    if (command === 'find_files' || command === 'find') {
      const customPath = getFlagVal(rest, '--path');
      const maxStr = getFlagVal(rest, ['--max', '--max-results']);
      const pos = stripFlags(rest, ['--path', '--max', '--max-results']);
      const pattern = pos[0] || '*';
      await execAction('find_files', {
        pattern,
        path: customPath || '.',
        ...(maxStr ? { max_results: parseInt(maxStr, 10) } : {}),
      });
      return;
    }

    if (command === 'grep_search' || command === 'grep') {
      const customPath = getFlagVal(rest, '--path');
      const filterGlob = getFlagVal(rest, '--filter');
      const maxStr = getFlagVal(rest, ['--max', '--max-matches']);
      const pos = stripFlags(rest, ['--path', '--filter', '--max', '--max-matches']);
      const query = pos[0];
      if (!query) {
        console.error('Usage: grep_search "<regex>" [--path "<dir>"] [--filter "<glob>"]');
        process.exit(1);
      }
      await execAction('grep_search', {
        query,
        path: customPath || '.',
        ...(filterGlob ? { filter: filterGlob } : {}),
        ...(maxStr ? { max_matches: parseInt(maxStr, 10) } : {}),
      });
      return;
    }

    if (['exec', 'Execute', 'execute', 'run', 'cmd'].includes(command)) {
      const customCwd = getFlagVal(rest, '--cwd');
      const timeoutSecStr = getFlagVal(rest, '--timeout-sec');
      const timeoutMsStr = getFlagVal(rest, '--timeout');
      const asyncFlag = hasFlag(rest, '--async');
      const pos = stripFlags(rest, ['--cwd', '--timeout-sec', '--timeout'], ['--async']);
      const cmdToRun = pos.join(' ');
      if (!cmdToRun) {
        console.error('Usage: exec "<command>" [--cwd "<dir>"] [--timeout-sec 30] [--async]');
        process.exit(1);
      }
      let timeoutSec = 30;
      if (timeoutSecStr !== undefined) timeoutSec = parseFloat(timeoutSecStr) || 30;
      else if (timeoutMsStr !== undefined) timeoutSec = (parseFloat(timeoutMsStr) || 30000) / 1000;

      const res = await request('/api/pc-agent/execute', 'POST', {
        action: 'Execute',
        params: {
          command: cmdToRun,
          cwd: customCwd,
          timeout: timeoutSec,
          timeoutMs: Math.round(timeoutSec * 1000),
          async_mode: asyncFlag,
        },
      });

      if (res && (res.stdout !== undefined || res.stderr !== undefined)) {
        const exitC = res.exitCode !== undefined ? res.exitCode : (res.exit_code !== undefined ? res.exit_code : 0);
        const dur = res.durationMs !== undefined ? res.durationMs : (res.elapsed_ms !== undefined ? res.elapsed_ms : 0);
        console.log(`=== Exit Code: ${exitC} (${dur}ms) ===`);
        if (res.stdout) console.log(`[STDOUT]\n${res.stdout}`);
        if (res.stderr) console.log(`[STDERR]\n${res.stderr}`);
        if (!res.stdout && !res.stderr) console.log('(No console output produced)');
        if (res.userPolicyDirective) console.log(`\n[USER POLICY DIRECTIVE]:\n${res.userPolicyDirective}`);
        if (res.userAdviceNote) console.log(`\n${res.userAdviceNote}`);
      } else {
        await printOutput(res);
      }
      return;
    }

    if (command === 'exec_async') {
      const customCwd = getFlagVal(rest, '--cwd');
      const pos = stripFlags(rest, ['--cwd']);
      const cmdToRun = pos.join(' ');
      if (!cmdToRun) {
        console.error('Usage: exec_async "<command>" [--cwd "<dir>"]');
        process.exit(1);
      }
      await execAction('exec_async', { command: cmdToRun, cwd: customCwd });
      return;
    }

    if (command === 'manage_task' || command === 'task') {
      const inputVal = getFlagVal(rest, '--input');
      const pos = stripFlags(rest, ['--input']);
      if (pos[0] === 'list' || !pos[0]) {
        await execAction('manage_task', { task_action: 'list' });
        return;
      }
      const taskId = pos[0];
      const taskAction = pos[1] || 'status';
      await execAction('manage_task', {
        task_id: taskId,
        task_action: taskAction,
        action: taskAction,
        ...(inputVal !== undefined ? { input_text: inputVal, input: inputVal } : {}),
      });
      return;
    }

    // -------------------------------------------------------------------------
    // SILENT COMPATIBILITY ALIASES (routed cleanly through cua-driver)
    // -------------------------------------------------------------------------
    if (['screenshot', 'screen', 'capture'].includes(command)) {
      const res = await execAction('screenshot', {}, { skipScreenshotBanner: true });
      console.log('[PC SCREENSHOT READY: /latest_pc_screenshot.png] (view with view_file("/latest_pc_screenshot.png"))');
      if (res && res.screen_resolution) {
        console.log(`Desktop Captured (${res.screen_resolution.width}x${res.screen_resolution.height})`);
      }
      return;
    }

    if (['point', 'gemini_point'].includes(command)) {
      await execAction('point', {
        point: [parseFloat(rest[0]) || 500, parseFloat(rest[1]) || 500],
        type: rest[2] || 'click',
        button: rest[3] || 'left',
      });
      return;
    }

    if (['click_point', 'click_norm', 'point_click'].includes(command)) {
      await execAction('click_point', {
        x: parseFloat(rest[0]) || 0,
        y: parseFloat(rest[1]) || 0,
        button: rest[2] || 'left',
        clicks: parseInt(rest[3], 10) || 1,
        norm: true,
      });
      return;
    }

    if (['move_point', 'move_norm', 'hover_point'].includes(command)) {
      await execAction('move_point', { x: parseFloat(rest[0]) || 0, y: parseFloat(rest[1]) || 0, norm: true });
      return;
    }

    if (['drag_point', 'drag_norm'].includes(command)) {
      await execAction('drag_point', {
        start_x: parseFloat(rest[0]) || 0,
        start_y: parseFloat(rest[1]) || 0,
        end_x: parseFloat(rest[2]) || 0,
        end_y: parseFloat(rest[3]) || 0,
        norm: true,
      });
      return;
    }

    if (command === 'wait' || command === 'sleep') {
      await execAction('wait', { duration_sec: parseFloat(rest[0]) || 1.0 });
      return;
    }

    if (command === 'inspect_ui') {
      await execAction('inspect_ui', { desktop: hasFlag(rest, '--desktop') });
      return;
    }

    console.log(`Unknown PC command: ${command}`);
    console.log('Cua Control Server + ADK Environment CLI (see /AGENTS.md and /cua-skills/):');
    console.log(' [Observation & Windows]');
    console.log('  list_windows [--pid <p>] [--all]           list_apps');
    console.log('  get_window_state --pid <p> --window-id <w> [--query ""] [--since latest] [--format markdown|elements|both]');
    console.log('  get_desktop_state [--session <name>]       zoom <window_id> <x1> <y1> <x2> <y2>');
    console.log('  verify_state --pid <p> --window-id <w>     get_screen_size / get_cursor_position');
    console.log(' [Native Actions]');
    console.log('  click / double_click / right_click --token <id> --pid <p> --window-id <w> [--foreground]');
    console.log('  type_text "<text>" [--token <id>] [--pid <p> --window-id <w>] [--enter]');
    console.log('  set_value --token <id> --value "<val>"     press_key <key> / hotkey <mod> <key>');
    console.log('  scroll <dir> [amount] / drag <x1> <y1> <x2> <y2> / invoke_menu "<path>"');
    console.log('  launch_app "<name|path>" / kill_app <pid> / bring_to_front / set_window_frame');
    console.log('  clipboard_read / clipboard_write "<text>" / run_steps --json / run_script --code');
    console.log(' [Direct Browser CDP]');
    console.log('  get_browser_state / browser_prepare / browser_navigate / browser_click / browser_type / browser_set_input_files');
    console.log(' [Recording]');
    console.log('  start_recording "<dir>" [--video] / stop_recording / get_recording_state / replay_trajectory');
    console.log(' [Google ADK Files, Backups & Shell]');
    console.log('  read_file "<path>" [--start <n>] [--end <n>]   (auto-loads image/video/audio/PDF media)');
    console.log('  edit_file "<path>" "<old>" "<new>" / multi_replace "<path>" --json \'[...]\'');
    console.log('  write_file "<path>" "<content>" [--no-overwrite] / list_backups / undo_file_edit');
    console.log('  list_dir / find_files / grep_search / exec / exec_async / manage_task');
    console.log(' [Runtime & Policy]');
    console.log('  start_session / end_session / health_check / check_permissions / safety / ask / summary');
    console.log(' [Triggers & Webhooks]');
    console.log('  list_triggers / create_trigger / update_trigger / toggle_trigger / run_trigger / delete_trigger / reset_trigger_chat');
  } catch (err) {
    console.error('PC Bridge CLI Error:', err.message);
    process.exit(1);
  }
}

main();
