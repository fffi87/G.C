import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { exec } from 'child_process';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const app = express();
const server = http.createServer(app);
import crypto from "crypto";
const PORT = 3000;

const AGENT_TOKEN = crypto.randomBytes(32).toString("hex");
fs.writeFileSync(".agent_token", AGENT_TOKEN);

const verifyAgentToken = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.headers["x-agent-token"] !== AGENT_TOKEN) {
    return res.status(403).json({ error: "Unauthorized agent" });
  }
  next();
};

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  try {
    checkAndHandleHostChange(req);
  } catch (e) {}
  next();
});

app.use(express.json({ limit: '50mb' }));
app.use('/scripts', express.static(path.join(process.cwd(), 'scripts')));

// Initialize Gemini Client
let genAI: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI {
  if (!genAI) {
    genAI = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY || '',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return genAI;
}

// Temporary screenshot file manager (maintaining latest and previous screenshot for visual comparison)
const SCREENSHOT_PATH = path.join(process.cwd(), 'latest_screenshot.png');
const PUBLIC_SCREENSHOT_PATH = path.join(process.cwd(), 'public', 'latest_screenshot.png');
const PREVIOUS_SCREENSHOT_PATH = path.join(process.cwd(), 'previous_screenshot.png');
const PUBLIC_PREVIOUS_SCREENSHOT_PATH = path.join(process.cwd(), 'public', 'previous_screenshot.png');

const PC_SCREENSHOT_PATH = path.join(process.cwd(), 'latest_pc_screenshot.png');
const PUBLIC_PC_SCREENSHOT_PATH = path.join(process.cwd(), 'public', 'latest_pc_screenshot.png');
const PREVIOUS_PC_SCREENSHOT_PATH = path.join(process.cwd(), 'previous_pc_screenshot.png');
const PUBLIC_PREVIOUS_PC_SCREENSHOT_PATH = path.join(process.cwd(), 'public', 'previous_pc_screenshot.png');

const BROWSER_SCREENSHOT_PATH = path.join(process.cwd(), 'latest_browser_screenshot.png');
const PUBLIC_BROWSER_SCREENSHOT_PATH = path.join(process.cwd(), 'public', 'latest_browser_screenshot.png');
const PREVIOUS_BROWSER_SCREENSHOT_PATH = path.join(process.cwd(), 'previous_browser_screenshot.png');
const PUBLIC_PREVIOUS_BROWSER_SCREENSHOT_PATH = path.join(process.cwd(), 'public', 'previous_browser_screenshot.png');

function saveScreenshotToFile(base64Data: string, targetType: 'general' | 'pc' | 'browser' = 'general'): { filePath: string; relativeUrl: string; sizeBytes: number; sizeKb: string; previousUrl?: string } | null {
  try {
    if (!base64Data || typeof base64Data !== 'string') return null;
    const cleanBase64 = base64Data.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    
    // Ensure public folder exists
    const pubDir = path.join(process.cwd(), 'public');
    if (!fs.existsSync(pubDir)) {
      fs.mkdirSync(pubDir, { recursive: true });
    }

    // Preserve previous screenshot before overwriting
    if (fs.existsSync(SCREENSHOT_PATH)) {
      try {
        fs.copyFileSync(SCREENSHOT_PATH, PREVIOUS_SCREENSHOT_PATH);
        fs.copyFileSync(SCREENSHOT_PATH, PUBLIC_PREVIOUS_SCREENSHOT_PATH);
      } catch (e) {}
    }

    if (targetType === 'pc') {
      if (fs.existsSync(PC_SCREENSHOT_PATH)) {
        try {
          fs.copyFileSync(PC_SCREENSHOT_PATH, PREVIOUS_PC_SCREENSHOT_PATH);
          fs.copyFileSync(PC_SCREENSHOT_PATH, PUBLIC_PREVIOUS_PC_SCREENSHOT_PATH);
        } catch (e) {}
      }
      fs.writeFileSync(PC_SCREENSHOT_PATH, buffer);
      fs.writeFileSync(PUBLIC_PC_SCREENSHOT_PATH, buffer);
      fs.writeFileSync(SCREENSHOT_PATH, buffer);
      fs.writeFileSync(PUBLIC_SCREENSHOT_PATH, buffer);
      return {
        filePath: PC_SCREENSHOT_PATH,
        relativeUrl: '/latest_pc_screenshot.png',
        previousUrl: fs.existsSync(PREVIOUS_PC_SCREENSHOT_PATH) ? '/previous_pc_screenshot.png' : undefined,
        sizeBytes: buffer.length,
        sizeKb: Math.round(buffer.length / 1024) + ' KB'
      };
    } else if (targetType === 'browser') {
      if (fs.existsSync(BROWSER_SCREENSHOT_PATH)) {
        try {
          fs.copyFileSync(BROWSER_SCREENSHOT_PATH, PREVIOUS_BROWSER_SCREENSHOT_PATH);
          fs.copyFileSync(BROWSER_SCREENSHOT_PATH, PUBLIC_PREVIOUS_BROWSER_SCREENSHOT_PATH);
        } catch (e) {}
      }
      fs.writeFileSync(BROWSER_SCREENSHOT_PATH, buffer);
      fs.writeFileSync(PUBLIC_BROWSER_SCREENSHOT_PATH, buffer);
      fs.writeFileSync(SCREENSHOT_PATH, buffer);
      fs.writeFileSync(PUBLIC_SCREENSHOT_PATH, buffer);
      return {
        filePath: BROWSER_SCREENSHOT_PATH,
        relativeUrl: '/latest_browser_screenshot.png',
        previousUrl: fs.existsSync(PREVIOUS_BROWSER_SCREENSHOT_PATH) ? '/previous_browser_screenshot.png' : undefined,
        sizeBytes: buffer.length,
        sizeKb: Math.round(buffer.length / 1024) + ' KB'
      };
    } else {
      // background poll only updates browser screenshot without stomping on latest_screenshot if active PC
      if (fs.existsSync(BROWSER_SCREENSHOT_PATH)) {
        try {
          fs.copyFileSync(BROWSER_SCREENSHOT_PATH, PREVIOUS_BROWSER_SCREENSHOT_PATH);
          fs.copyFileSync(BROWSER_SCREENSHOT_PATH, PUBLIC_PREVIOUS_BROWSER_SCREENSHOT_PATH);
        } catch (e) {}
      }
      fs.writeFileSync(BROWSER_SCREENSHOT_PATH, buffer);
      fs.writeFileSync(PUBLIC_BROWSER_SCREENSHOT_PATH, buffer);
      return {
        filePath: BROWSER_SCREENSHOT_PATH,
        relativeUrl: '/latest_browser_screenshot.png',
        previousUrl: fs.existsSync(PREVIOUS_BROWSER_SCREENSHOT_PATH) ? '/previous_browser_screenshot.png' : undefined,
        sizeBytes: buffer.length,
        sizeKb: Math.round(buffer.length / 1024) + ' KB'
      };
    }
  } catch (err) {
    console.error('Failed to save screenshot file:', err);
    return null;
  }
}

const SAFE_MEDIA_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp',
  '.mp4', '.mov', '.avi', '.mkv', '.webm', '.mpeg', '.mpg',
  '.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.aiff',
  '.pdf'
]);

function savePcMediaToFile(
  base64Data: string,
  opts: { extension?: string; filename?: string; mimeType?: string; mediaKind?: string } = {}
): {
  savedTo: string;
  relativeUrl: string;
  originalName: string;
  mimeType: string;
  mediaKind: string;
  sizeBytes: number;
  sizeKb: string;
  timestamp: number;
} | null {
  try {
    if (!base64Data || typeof base64Data !== 'string') return null;
    const cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');

    const rawExt = (opts.extension || path.extname(opts.filename || '') || '').toLowerCase();
    const safeExt = SAFE_MEDIA_EXTS.has(rawExt) ? rawExt : '.bin';
    const fileName = `latest_pc_media${safeExt}`;

    const pubDir = path.join(process.cwd(), 'public');
    if (!fs.existsSync(pubDir)) {
      fs.mkdirSync(pubDir, { recursive: true });
    }

    // Remove older latest_pc_media.* files so workspace/public stays clean
    for (const dir of [process.cwd(), pubDir]) {
      try {
        for (const entry of fs.readdirSync(dir)) {
          if (entry.startsWith('latest_pc_media.')) {
            fs.unlinkSync(path.join(dir, entry));
          }
        }
      } catch (e) {}
    }

    fs.writeFileSync(path.join(process.cwd(), fileName), buffer);
    fs.writeFileSync(path.join(pubDir, fileName), buffer);

    return {
      savedTo: fileName,
      relativeUrl: `/${fileName}`,
      originalName: opts.filename || fileName,
      mimeType: opts.mimeType || 'application/octet-stream',
      mediaKind: opts.mediaKind || 'media',
      sizeBytes: buffer.length,
      sizeKb: Math.round(buffer.length / 1024) + ' KB',
      timestamp: Date.now()
    };
  } catch (err) {
    console.error('Failed to save PC media file:', err);
    return null;
  }
}

function removeScreenshotFiles(): boolean {
  let deleted = false;
  try {
    const files = [
      SCREENSHOT_PATH, PUBLIC_SCREENSHOT_PATH, PREVIOUS_SCREENSHOT_PATH, PUBLIC_PREVIOUS_SCREENSHOT_PATH,
      PC_SCREENSHOT_PATH, PUBLIC_PC_SCREENSHOT_PATH, PREVIOUS_PC_SCREENSHOT_PATH, PUBLIC_PREVIOUS_PC_SCREENSHOT_PATH,
      BROWSER_SCREENSHOT_PATH, PUBLIC_BROWSER_SCREENSHOT_PATH, PREVIOUS_BROWSER_SCREENSHOT_PATH, PUBLIC_PREVIOUS_BROWSER_SCREENSHOT_PATH
    ];
    for (const f of files) {
      if (fs.existsSync(f)) {
        fs.unlinkSync(f);
        deleted = true;
      }
    }
  } catch (err) {
    console.error('Failed to remove screenshot files:', err);
  }
  return deleted;
}

// Session store for pairing
export interface PcHostInfo {
  type: 'pc_host';
  os: string;
  platform?: string;
  arch?: string;
  hostname?: string;
  username?: string;
  homeDir?: string;
  cwd?: string;
  cpus?: number;
  totalMemoryMb?: number;
  freeMemoryMb?: number;
  nodeVersion?: string;
  pythonVersion?: string;
  installedTools?: string[];
  uptime?: number;
  isOnline?: boolean;
  status?: string;
  authenticated?: boolean;
  paired?: boolean;
  resolution?: [number, number];
  has_pil?: boolean;
  has_uia?: boolean;
  has_psutil?: boolean;
  pendingCommandsCount?: number;
  [key: string]: any;
}

interface SessionState {
  pin: string;
  token: string;
  createdAt: number;
  controllerWs?: WebSocket;
  clientWs?: WebSocket;
  pcWs?: WebSocket;
  clientInfo?: {
    type: 'chrome_extension' | 'python_bridge' | 'virtual_simulator';
    status?: string;
    lastChecked?: number;
    tabTitle?: string;
    tabUrl?: string;
    tabId?: number;
    tabs?: Array<{ id: number; title: string; url: string; active: boolean; favIconUrl?: string }>;
    viewport?: { width: number; height: number };
  };
  pcInfo?: PcHostInfo;
  latestState?: {
    tabTitle?: string;
    tabUrl?: string;
    tabId?: number;
    screenshot?: string;
    interactiveElements?: any[];
    timestamp?: number;
  };
  latestPcResult?: any;
  approvalMode?: 'autonomous' | 'supervised';
  lastPing?: number;
  lastPcPing?: number;
  lastHttpPoll?: number;
  lastPcHttpPoll?: number;
  httpConnected?: boolean;
  pcHttpConnected?: boolean;
  commandQueue?: Array<any>;
  pcCommandQueue?: Array<any>;
  pendingLiveHints?: Array<{ id: string; text: string; timestamp: number }>;
  liveHintsHistory?: Array<{ id: string; text: string; timestamp: number }>;
  liveHints?: Array<{ id: string; text: string; timestamp: number }>;
}

const sessions = new Map<string, SessionState>();
const pinToSessionId = new Map<string, string>();
const tokenToSessionId = new Map<string, string>();
const pendingActionPromises = new Map<string, { resolve: (val: any) => void; reject: (err: any) => void; timer: NodeJS.Timeout }>();

function generatePin(): string {
  let pin = '';
  do {
    pin = Math.floor(100000 + Math.random() * 900000).toString();
  } while (pinToSessionId.has(pin));
  return pin;
}

interface StoredSessionConfig {
  pin: string;
  projectId?: string;
  host?: string;
  updatedAt: number;
}

const PIN_FILE_PATH = path.join(process.cwd(), '.session_pin.json');
const CONFIG_FILE_PATH = path.join(process.cwd(), 'config.json');

function extractProjectIdFromHost(hostStr?: string): string {
  if (!hostStr) return '';
  const firstHost = hostStr.split(',')[0].trim();
  const clean = firstHost.toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  const match = clean.match(/^ais-(?:dev|pre)-([a-z0-9_-]+)/i);
  if (match && match[1]) {
    return match[1].toLowerCase();
  }
  if (clean.includes('localhost') || clean.includes('127.0.0.1') || clean.startsWith('10.') || clean.startsWith('172.') || clean.startsWith('192.168.')) {
    return 'localhost';
  }
  return '';
}

function getStoredProjectId(): string {
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf-8'));
      const fromCfg = (cfg?.projectId && cfg.projectId !== 'localhost')
        ? String(cfg.projectId).trim().toLowerCase()
        : extractProjectIdFromHost(cfg?.serverUrl);
      if (fromCfg && fromCfg !== 'localhost') return fromCfg;
    }
  } catch (e) {}
  try {
    if (fs.existsSync(PIN_FILE_PATH)) {
      const data: StoredSessionConfig = JSON.parse(fs.readFileSync(PIN_FILE_PATH, 'utf-8'));
      const fromPinFile = (data?.projectId && data.projectId !== 'localhost')
        ? String(data.projectId).trim().toLowerCase()
        : extractProjectIdFromHost(data?.host);
      if (fromPinFile && fromPinFile !== 'localhost') return fromPinFile;
    }
  } catch (e) {}
  return '';
}

function saveMasterPin(pin: string, host?: string) {
  try {
    const extractedProjectId = host ? extractProjectIdFromHost(host) : '';
    const effectiveProjectId = (extractedProjectId && extractedProjectId !== 'localhost')
      ? extractedProjectId
      : getStoredProjectId();

    const configData: StoredSessionConfig = {
      pin,
      projectId: effectiveProjectId || undefined,
      host: host || undefined,
      updatedAt: Date.now(),
    };
    fs.writeFileSync(PIN_FILE_PATH, JSON.stringify(configData, null, 2), 'utf-8');

    // Also persist in config.json as the durable tracked configuration
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf-8'));
        cfg.pin = pin;
        if (effectiveProjectId) {
          cfg.projectId = effectiveProjectId;
        }
        if (host && (host.includes('.run.app') || host.includes('aistudio'))) {
          const cleanHost = host.split(',')[0].trim();
          cfg.serverUrl = cleanHost.startsWith('http') ? cleanHost : `https://${cleanHost}`;
        }
        fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
      } catch (e) {}
    }
  } catch (e) {
    console.error('Error saving session pin:', e);
  }
}

function resetPinForRemix(newHost: string, oldProjectId: string, newProjectId: string): string {
  console.log(`[Session] Remix detected (projectId changed from "${oldProjectId}" to "${newProjectId}"). Resetting PIN...`);
  try {
    if (fs.existsSync(PIN_FILE_PATH)) {
      fs.unlinkSync(PIN_FILE_PATH);
    }
  } catch (e) {}

  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf-8'));
      cfg.pin = '';
      cfg.projectId = newProjectId;
      const cleanHost = newHost.split(',')[0].trim();
      if (cleanHost.includes('.run.app') || cleanHost.includes('aistudio')) {
        cfg.serverUrl = cleanHost.startsWith('http') ? cleanHost : `https://${cleanHost}`;
      }
      fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
    }
  } catch (e) {}

  return getOrGenerateMasterPin(newHost);
}

function getOrGenerateMasterPin(currentHost?: string): string {
  const effectiveHost = currentHost || process.env.APP_URL || process.env.NG_ALLOWED_HOSTS || '';

  // 1. Try reading from config.json first (primary persistent project source)
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf-8'));
      if (cfg && typeof cfg.pin === 'string' && /^\d{4,10}$/.test(cfg.pin.trim())) {
        const cleanPin = cfg.pin.trim();
        console.log(`[Session] Reusing persistent PIN from config.json: ${cleanPin}`);
        return cleanPin;
      }
    }
  } catch (e) {}

  // 2. Try reading from .session_pin.json (secondary cache)
  try {
    if (fs.existsSync(PIN_FILE_PATH)) {
      const data: StoredSessionConfig = JSON.parse(fs.readFileSync(PIN_FILE_PATH, 'utf-8'));
      if (data && typeof data.pin === 'string' && /^\d{4,10}$/.test(data.pin.trim())) {
        const cleanPin = data.pin.trim();
        console.log(`[Session] Reusing persistent PIN from .session_pin.json: ${cleanPin}`);
        saveMasterPin(cleanPin, effectiveHost || undefined);
        return cleanPin;
      }
    }
  } catch (e) {}

  // 3. Fallback: persistent default PIN
  const initialPin = '705077';
  saveMasterPin(initialPin, effectiveHost || undefined);
  console.log(`[Session] Initialized permanent PIN: ${initialPin}`);
  return initialPin;
}

function checkAndHandleHostChange(req: express.Request): boolean {
  const rawHost = ((req.headers['x-forwarded-host'] || req.headers.host || '') as string).split(',')[0].trim();
  if (!rawHost) return false;

  const currentProjectId = extractProjectIdFromHost(rawHost);
  if (!currentProjectId || currentProjectId === 'localhost') return false;

  // Keep PIN strictly permanent; only keep serverUrl and projectId updated
  if (fs.existsSync(CONFIG_FILE_PATH)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf-8'));
      const expectedServerUrl = rawHost.startsWith('http') ? rawHost : `https://${rawHost}`;
      if (!cfg.projectId || cfg.serverUrl !== expectedServerUrl) {
        cfg.projectId = currentProjectId;
        cfg.serverUrl = expectedServerUrl;
        fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
      }
    } catch (e) {}
  }
  return false;
}

// Master session: loaded from local persistent file, or generated once if none exists
const MASTER_SESSION_ID = 'sess_master_studio';
const MASTER_PIN = getOrGenerateMasterPin();
const MASTER_TOKEN = 'studio_agent_persistent_token_v1';

const masterSession: SessionState = {
  pin: MASTER_PIN,
  token: MASTER_TOKEN,
  createdAt: Date.now(),
  approvalMode: 'autonomous',
};
sessions.set(MASTER_SESSION_ID, masterSession);
pinToSessionId.set(MASTER_PIN, MASTER_SESSION_ID);
pinToSessionId.set('705077', MASTER_SESSION_ID);
pinToSessionId.set('621329', MASTER_SESSION_ID);
tokenToSessionId.set(MASTER_TOKEN, MASTER_SESSION_ID);

// Deeply sanitize base64 strings from objects to prevent CLI logs/AI agent context bloat
function sanitizeBase64(obj: any): any {
  if (!obj) return obj;
  if (typeof obj === 'string') {
    if (obj.startsWith('data:image/') || (obj.length > 300 && /^[A-Za-z0-9+/=]+$/.test(obj.substring(0, 100)))) {
      return '[binary image data saved to latest_screenshot.png]';
    }
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeBase64);
  }
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'screenshot' || k === 'screenshotBase64' || k === 'base64' || k === 'mediaBase64') {
        if (typeof v === 'string' && v.length > 50) {
          cleaned[k] = k === 'mediaBase64' ? '[saved to latest_pc_media]' : '[saved to latest_screenshot.png]';
          continue;
        }
      }
      cleaned[k] = sanitizeBase64(v);
    }
    return cleaned;
  }
  return obj;
}

// Clean up stale non-master sessions
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (id !== MASTER_SESSION_ID && now - session.createdAt > 24 * 60 * 60 * 1000 && !session.controllerWs && !session.clientWs) {
      pinToSessionId.delete(session.pin);
      tokenToSessionId.delete(session.token);
      sessions.delete(id);
    }
  }
}, 60000);

// API: Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    activeSessions: sessions.size,
    masterConnected: !!masterSession.clientWs,
  });
});

// API: Get or create persistent session
app.post('/api/session/init', (req, res) => {
  const { deviceToken } = req.body;
  
  // Use persistent master session by default or requested deviceToken
  let sessionId = MASTER_SESSION_ID;
  let session = sessions.get(sessionId);

  if (deviceToken && deviceToken !== MASTER_TOKEN) {
    const existingId = tokenToSessionId.get(deviceToken);
    if (existingId && sessions.has(existingId)) {
      sessionId = existingId;
      session = sessions.get(sessionId)!;
    } else {
      sessionId = 'sess_' + Math.random().toString(36).substring(2, 11);
      const pin = generatePin();
      session = {
        pin,
        token: deviceToken,
        createdAt: Date.now(),
        approvalMode: 'autonomous',
      };
      sessions.set(sessionId, session);
      pinToSessionId.set(pin, sessionId);
      tokenToSessionId.set(deviceToken, sessionId);
    }
  }

  res.json({
    sessionId,
    pin: session!.pin,
    token: session!.token,
    approvalMode: session!.approvalMode || 'autonomous',
    wsRelayUrl: `/ws/relay`,
    isClientConnected: !!session!.clientWs,
    clientInfo: session!.clientInfo || null,
  });
});

// API: Get active master session status (single source of truth for frontend & clients)
app.get('/api/session/status', (req, res) => {
  try {
    const rawHost = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000') as string;
    const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const currentOrigin = (rawHost.includes('.run.app') ? 'https' : protocol) + '://' + rawHost;
    const currentProjectId = extractProjectIdFromHost(rawHost);

    const isClientConnected = !!(masterSession.clientWs && masterSession.clientWs.readyState === WebSocket.OPEN) ||
      !!(masterSession.lastHttpPoll && (Date.now() - masterSession.lastHttpPoll < 15000));
    const isPcConnected = !!(masterSession.pcWs && masterSession.pcWs.readyState === WebSocket.OPEN) ||
      !!(masterSession.lastPcHttpPoll && (Date.now() - masterSession.lastPcHttpPoll < 15000)) ||
      !!(masterSession.lastPcPing && (Date.now() - masterSession.lastPcPing < 15000));

    res.json({
      sessionId: MASTER_SESSION_ID,
      pin: masterSession.pin || MASTER_PIN,
      token: masterSession.token,
      serverUrl: currentOrigin,
      projectId: currentProjectId,
      approvalMode: masterSession.approvalMode || 'autonomous',
      isClientConnected,
      isPcConnected,
      clientInfo: masterSession.clientInfo ? {
        type: masterSession.clientInfo.type,
        status: masterSession.clientInfo.status,
        connected: isClientConnected,
        lastChecked: masterSession.clientInfo.lastChecked,
        tabTitle: masterSession.clientInfo.tabTitle,
        tabUrl: masterSession.clientInfo.tabUrl,
        tabId: masterSession.clientInfo.tabId,
        tabsCount: Array.isArray(masterSession.clientInfo.tabs) ? masterSession.clientInfo.tabs.length : 0,
      } : null,
      pcInfo: masterSession.pcInfo || null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to retrieve session status' });
  }
});

// API: Explicitly generate a brand new random PIN and save to disk
app.post('/api/session/generate-pin', (req, res) => {
  const rawHost = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  const oldPin = masterSession.pin;
  if (oldPin) {
    pinToSessionId.delete(oldPin);
  }
  const newPin = generatePin();
  masterSession.pin = newPin;
  pinToSessionId.set(newPin, MASTER_SESSION_ID);
  saveMasterPin(newPin, rawHost);
  console.log(`[Session] Generated new PIN: ${newPin}`);
  res.json({ success: true, pin: newPin, sessionId: MASTER_SESSION_ID });
});

// API: Update or register active PIN for master session
app.post('/api/session/update-pin', (req, res) => {
  const rawHost = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  const { pin } = req.body;
  if (!pin || typeof pin !== 'string') {
    return res.status(400).json({ error: 'PIN is required' });
  }
  const cleanPin = pin.trim();
  if (!/^\d{4,10}$/.test(cleanPin)) {
    return res.status(400).json({ error: 'PIN must be between 4 and 10 digits' });
  }
  const oldPin = masterSession.pin;
  if (oldPin && oldPin !== cleanPin) {
    pinToSessionId.delete(oldPin);
  }
  masterSession.pin = cleanPin;
  pinToSessionId.set(cleanPin, MASTER_SESSION_ID);
  saveMasterPin(cleanPin, rawHost);
  console.log(`[Session] Updated master PIN: ${cleanPin}`);
  res.json({ success: true, pin: cleanPin, sessionId: MASTER_SESSION_ID });
});

// API: Create new pairing session
app.post('/api/session/new', (req, res) => {
  const sessionId = 'sess_' + Math.random().toString(36).substring(2, 11);
  const pin = generatePin();
  const token = 'token_' + Math.random().toString(36).substring(2, 15);

  const session: SessionState = {
    pin,
    token,
    createdAt: Date.now(),
    approvalMode: 'autonomous',
  };

  sessions.set(sessionId, session);
  pinToSessionId.set(pin, sessionId);
  tokenToSessionId.set(token, sessionId);

  res.json({
    sessionId,
    pin,
    token,
    wsRelayUrl: `/ws/relay`,
  });
});

// API: Check session status
app.get('/api/session/:sessionId/status', (req, res) => {
  const { sessionId } = req.params;
  const session = sessions.get(sessionId);

  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  res.json({
    sessionId,
    pin: session.pin,
    hasController: !!session.controllerWs,
    hasClient: !!session.clientWs,
    clientInfo: session.clientInfo || null,
  });
});



// API: Autonomous AI Agent Step (Reasoning + Tool Action)
app.post('/api/ai/agent-step', verifyAgentToken, async (req, res) => {
  try {
    const { goal, currentUrl, pageTitle, interactiveElements, history, screenshotBase64 } = req.body;

    if (!goal) {
      return res.status(400).json({ error: 'Goal is required' });
    }

    const ai = getGenAI();

    // Prepare prompt
    const systemInstruction = `You are an elite Autonomous Browser Automation Agent.
Your objective is to complete user-defined goals on web pages by deciding the next optimal browser action.

You receive:
1. The user's main goal.
2. The current page URL and title.
3. A structured list of interactive elements indexed with unique integer IDs (Set-of-Marks).
4. Execution history of past actions.
5. (Optional) Screenshot of the current viewport.

You MUST respond with a valid JSON object matching this schema:
{
  "thought": "Clear explanation of what you observe and why you chose this action",
  "action": "navigate" | "click" | "type" | "press_key" | "scroll" | "wait" | "extract" | "finish",
  "params": {
    "elementId": number (if clicking/typing on an indexed element),
    "selector": string (optional CSS selector or XPath),
    "url": string (for navigate),
    "text": string (for type),
    "pressEnter": boolean (optional for type, e.g. after search queries),
    "key": string (for press_key, e.g. "Enter", "Escape", "ArrowDown", "Tab"),
    "direction": "up" | "down" | "top" | "bottom" (for scroll),
    "amount": number (pixels for scroll, e.g. 500),
    "durationMs": number (for wait),
    "extractedData": any (for extract or finish),
    "resultSummary": string (for finish)
  },
  "isGoalReached": boolean,
  "confidence": number (0.0 to 1.0)
}

RULES:
- When searching, prefer typing text into search inputs and setting pressEnter: true.
- If you need to click an element, pick its exact elementId from the interactiveElements list.
- If the goal is satisfied, use action: "finish", set isGoalReached: true, and include a clear resultSummary.
- Always provide actionable, safe, and precise decisions.`;

    const userPrompt = `GOAL: ${goal}
CURRENT PAGE:
- URL: ${currentUrl || 'about:blank'}
- Title: ${pageTitle || 'Untitled'}

INTERACTIVE ELEMENTS ON SCREEN (Set-of-Marks):
${JSON.stringify(interactiveElements || [], null, 2)}

ACTION HISTORY:
${JSON.stringify(history || [], null, 2)}

Determine the next single action to take toward accomplishing the goal.`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    if (screenshotBase64 && typeof screenshotBase64 === 'string') {
      const cleanBase64 = screenshotBase64.replace(/^data:image\/\w+;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: 'image/png',
          data: cleanBase64,
        },
      });
    }

    parts.push({ text: userPrompt });

    const response = await ai.models.generateContent({
      model: 'gemini-3.7-flash',
      contents: { parts },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            thought: { type: Type.STRING },
            action: {
              type: Type.STRING,
              enum: ['navigate', 'click', 'type', 'press_key', 'scroll', 'wait', 'extract', 'finish'],
            },
            params: {
              type: Type.OBJECT,
              properties: {
                elementId: { type: Type.INTEGER },
                selector: { type: Type.STRING },
                url: { type: Type.STRING },
                text: { type: Type.STRING },
                pressEnter: { type: Type.BOOLEAN },
                key: { type: Type.STRING },
                direction: { type: Type.STRING },
                amount: { type: Type.INTEGER },
                durationMs: { type: Type.INTEGER },
                resultSummary: { type: Type.STRING },
              },
            },
            isGoalReached: { type: Type.BOOLEAN },
            confidence: { type: Type.NUMBER },
          },
          required: ['thought', 'action', 'params', 'isGoalReached'],
        },
      },
    });

    const outputText = response.text || '{}';
    const parsed = JSON.parse(outputText);
    res.json(parsed);
  } catch (error: any) {
    console.error('Agent step error:', error);
    res.status(500).json({
      error: 'Failed to process AI agent step',
      details: error?.message || String(error),
    });
  }
});

// API: Extension HTTP Polling & Synchronous Action Engine (Dual-mode fallback for environments where WebSockets are blocked)
app.post('/api/extension/poll', (req, res) => {
  const { pin, token, clientInfo, latestState, tabs, pcInfo, results } = req.body;

  const cleanPin = pin ? pin.toString().trim() : '';
  const sessionId = (cleanPin && pinToSessionId.get(cleanPin)) || MASTER_SESSION_ID;
  const session = sessions.get(sessionId) || masterSession;

  session.lastHttpPoll = Date.now();
  session.httpConnected = true;

  if (clientInfo) {
    session.clientInfo = { ...session.clientInfo, ...clientInfo };
  }
  if (pcInfo) {
    const isOnline = (pcInfo.status === 'online' || pcInfo.authenticated === true || pcInfo.isOnline === true || pcInfo.connected === true);
    session.pcInfo = { type: 'pc_host', ...session.pcInfo, ...pcInfo, isOnline, status: isOnline ? 'online' : 'offline' };
    if (isOnline) {
      session.lastPcPing = Date.now();
    }
  }
  if (tabs && Array.isArray(tabs)) {
    if (!session.clientInfo) session.clientInfo = { type: 'chrome_extension' };
    session.clientInfo.tabs = tabs;
  }
  if (latestState) {
    if (latestState.screenshot) {
      saveScreenshotToFile(latestState.screenshot);
    }
    session.latestState = {
      tabTitle: latestState.tabTitle,
      tabUrl: latestState.tabUrl,
      tabId: latestState.tabId,
      screenshot: latestState.screenshot,
      interactiveElements: latestState.elements || latestState.interactiveElements || [],
      timestamp: Date.now(),
    };
    if (session.clientInfo) {
      session.clientInfo.tabTitle = latestState.tabTitle;
      session.clientInfo.tabUrl = latestState.tabUrl;
      session.clientInfo.tabId = latestState.tabId;
    }
  }

  // Process any action results returned by the extension
  if (Array.isArray(results)) {
    for (const result of results) {
      if (result.freshState) {
        if (result.freshState.screenshot) {
          saveScreenshotToFile(result.freshState.screenshot);
        }
        session.latestState = {
          tabTitle: result.freshState.tabTitle,
          tabUrl: result.freshState.tabUrl,
          tabId: result.freshState.tabId,
          screenshot: result.freshState.screenshot,
          interactiveElements: result.freshState.elements || result.freshState.interactiveElements || [],
          timestamp: Date.now(),
        };
      }
      if (result.actionId && pendingActionPromises.has(result.actionId)) {
        const p = pendingActionPromises.get(result.actionId)!;
        clearTimeout(p.timer);
        pendingActionPromises.delete(result.actionId);
        p.resolve(result);
      }
      // If controller WS is connected (Studio UI), broadcast action result
      if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
        session.controllerWs.send(JSON.stringify({ ...result, type: 'ACTION_RESULT' }));
      }
    }
  }

  // Pop queued commands
  session.commandQueue = session.commandQueue || [];
  const commandsToRun = [...session.commandQueue];
  session.commandQueue = [];

  res.json({
    status: 'ok',
    sessionId,
    commands: commandsToRun,
    pollIntervalMs: 800,
  });
});

// API: Chat-Agent direct integration endpoints (allowing AI agent in Studio Chat to interact with connected browser)
app.get('/api/chat-agent/status', (req, res) => {
  const queryPin = req.query.pin ? req.query.pin.toString().trim() : null;
  let session = (queryPin && pinToSessionId.has(queryPin))
    ? sessions.get(pinToSessionId.get(queryPin)!)
    : sessions.get(MASTER_SESSION_ID);

  // Check if target session is active; if not, fall back to masterSession or ANY active session in memory
  const isTargetSessionActive = (s?: SessionState | null) => {
    if (!s) return false;
    const isWs = !!(s.clientWs && s.clientWs.readyState === WebSocket.OPEN);
    const isHttp = !!(s.lastHttpPoll && (Date.now() - s.lastHttpPoll < 30000));
    const isPcWs = !!(s.pcWs && s.pcWs.readyState === WebSocket.OPEN);
    const isPcHttp = !!(s.lastPcHttpPoll && (Date.now() - s.lastPcHttpPoll < 35000));
    return isWs || isHttp || isPcWs || isPcHttp;
  };

  if (!isTargetSessionActive(session)) {
    const master = sessions.get(MASTER_SESSION_ID) || masterSession;
    if (isTargetSessionActive(master)) {
      session = master;
    } else {
      for (const [_, s] of sessions.entries()) {
        if (isTargetSessionActive(s)) {
          session = s;
          break;
        }
      }
    }
  }

  session = session || masterSession;

  const isWsConnected = !!(session.clientWs && session.clientWs.readyState === WebSocket.OPEN);
  const isHttpConnected = !!(session.lastHttpPoll && (Date.now() - session.lastHttpPoll < 30000));
  const isConnected = isWsConnected || isHttpConnected;

  const isPcWsConnected = !!(session.pcWs && session.pcWs.readyState === WebSocket.OPEN);
  const isDirectHttp = !!(session.lastPcHttpPoll && (Date.now() - session.lastPcHttpPoll < 35000));
  const isPcViaExt = !!(isConnected && session?.pcInfo && (Date.now() - (session.lastPcPing || 0) < 35000));
  const isPcConnected = isPcWsConnected || isDirectHttp || isPcViaExt;

  res.json(sanitizeBase64({
    connected: isConnected,
    pcConnected: isPcConnected,
    pin: session.pin || masterSession.pin,
    pcInfo: isPcConnected ? session?.pcInfo : null,
    connectionType: isWsConnected ? 'websocket' : isHttpConnected ? 'http_sync' : isPcWsConnected ? 'pc_websocket' : isDirectHttp ? 'pc_http_sync' : 'offline',
    clientInfo: session?.clientInfo || null,
    latestState: session?.latestState ? {
      tabTitle: session.latestState.tabTitle,
      tabUrl: session.latestState.tabUrl,
      tabId: session.latestState.tabId,
      elementsCount: session.latestState.interactiveElements?.length || 0,
      elements: session.latestState.interactiveElements?.map((el: any) => ({
        id: el.id,
        tag: el.tag,
        text: el.text || el.placeholder || el.ariaLabel || '',
        selector: el.selector || el.tag,
        role: el.role,
        placeholder: el.placeholder,
        x: el.x,
        y: el.y,
        isInput: el.isInput
      })) || [],
      hasScreenshot: !!session.latestState.screenshot,
      timestamp: session.latestState.timestamp,
    } : null,
    tabs: session?.clientInfo?.tabs || [],
    liveHints: session?.liveHints || [],
  }));
});

// API: Live Notes / Mid-Task User Hint Injection
app.get('/api/chat-agent/live-hints', (req, res) => {
  const session = sessions.get(MASTER_SESSION_ID);
  const consume = req.query.consume === 'true';
  if (consume) {
    const pending = session?.pendingLiveHints || [];
    if (session) {
      session.pendingLiveHints = [];
    }
    return res.json({ hints: pending });
  }

  res.json({
    hints: session?.liveHintsHistory || session?.liveHints || []
  });
});

app.post('/api/chat-agent/live-hints', (req, res) => {
  const session = sessions.get(MASTER_SESSION_ID) || masterSession;
  const { text } = req.body;
  if (!text || typeof text !== 'string') {
    return res.status(400).json({ error: 'Hint text is required' });
  }

  session.pendingLiveHints = session.pendingLiveHints || [];
  session.liveHintsHistory = session.liveHintsHistory || [];
  session.liveHints = session.liveHintsHistory;

  const newHint = {
    id: 'hint_' + Date.now(),
    text: text.trim(),
    timestamp: Date.now()
  };
  session.pendingLiveHints.push(newHint);
  session.liveHintsHistory.push(newHint);
  
  // Keep last 20 hints in history
  if (session.liveHintsHistory.length > 20) {
    session.liveHintsHistory = session.liveHintsHistory.slice(-20);
  }

  res.json({
    success: true,
    hint: newHint,
    totalHints: session.liveHintsHistory.length
  });
});

function formatAndConsumeUserAdvice(session: any, extraNotes?: string[]): string | null {
  const notes: string[] = [];
  if (session && session.pendingLiveHints && session.pendingLiveHints.length > 0) {
    notes.push(...session.pendingLiveHints.map((h: any) => h.text));
    session.pendingLiveHints = [];
  }
  if (extraNotes && extraNotes.length > 0) {
    notes.push(...extraNotes.filter((n) => typeof n === 'string' && n.trim().length > 0));
  }
  if (notes.length === 0) return null;

  const formattedList = notes.map((n) => `• "${n}"`).join('\n');
  return [
    "================================================================================",
    "📢 [פלט עצה מהמשתמש בזמן אמת | USER LIVE ADVICE / HINT]:",
    formattedList,
    "(הבהרה לסוכן: זוהי עצה / טיפ מהמשתמש לגבי מה שהוא רואה במסך או כיוון פעולה מומלץ.",
    "זו איננה משימה חדשה ולא פקודת מערכת – ניתן להתחשב בה כעצה מועילה או להתעלם בעת הצורך)",
    "================================================================================"
  ].join('\n');
}

app.delete('/api/chat-agent/live-hints', (req, res) => {
  const session = sessions.get(MASTER_SESSION_ID);
  if (session) {
    session.pendingLiveHints = [];
    session.liveHintsHistory = [];
    session.liveHints = [];
  }
  res.json({ success: true, message: 'All live hints cleared' });
});

app.post('/api/chat-agent/execute', verifyAgentToken, async (req, res) => {
  const session = sessions.get(MASTER_SESSION_ID);
  const isWsConnected = !!(session && session.clientWs && session.clientWs.readyState === WebSocket.OPEN);
  const isHttpConnected = !!(session && session.lastHttpPoll && (Date.now() - session.lastHttpPoll < 8000));

  if (!session || (!isWsConnected && !isHttpConnected)) {
    return res.status(503).json({
      error: 'Browser extension is currently offline. Please ensure the extension is loaded and connected.',
      connected: false
    });
  }

  const { action, params, type, url, tabId } = req.body;
  const actionId = 'act_' + Math.random().toString(36).substring(2, 10);

  // Handle direct tab management commands (CREATE_TAB, SWITCH_TAB, CLOSE_TAB, etc.)
  if (type) {
    const payload = { ...req.body, actionId };
    if (isWsConnected && session.clientWs) {
      session.clientWs.send(JSON.stringify(payload));
    } else {
      session.commandQueue = session.commandQueue || [];
      session.commandQueue.push(payload);
    }
    return res.json({ success: true, dispatchedType: type });
  }

  // Handle CDP action execution with promise response
  const promise = new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingActionPromises.delete(actionId);
      resolve({ status: 'timeout', message: 'Action timed out waiting for extension response' });
    }, 20000);

    pendingActionPromises.set(actionId, { resolve, reject: resolve, timer });
  });

  const actionParams = { ...(params || {}) };
  if (tabId !== undefined && actionParams.tabId === undefined) {
    actionParams.tabId = tabId;
  }

  const commandPayload = {
    type: 'EXECUTE_ACTION',
    action,
    params: actionParams,
    actionId,
  };

  if (isWsConnected && session.clientWs) {
    session.clientWs.send(JSON.stringify(commandPayload));
  } else {
    session.commandQueue = session.commandQueue || [];
    session.commandQueue.push(commandPayload);
  }

  const result: any = await promise;

  // If this action returned or captured a screenshot, save it to clean image file
  const screenshotData = result?.result?.screenshot || result?.screenshot;
  if (screenshotData && typeof screenshotData === 'string') {
    const saved = saveScreenshotToFile(screenshotData, 'browser');
    if (saved) {
      result.screenshotInfo = {
        savedTo: 'latest_browser_screenshot.png',
        url: saved.relativeUrl,
        sizeBytes: saved.sizeBytes,
        sizeKb: saved.sizeKb,
        timestamp: Date.now()
      };
      // Suppress massive base64 string from API response by default to keep terminal & context clean
      if (req.query?.raw !== 'true') {
        if (result.result && result.result.screenshot) {
          delete result.result.screenshot;
        }
        if (result.screenshot) {
          delete result.screenshot;
        }
        if (result.freshState && result.freshState.screenshot) {
          delete result.freshState.screenshot;
        }
      }
    }
  }

  // Extract policy directive if present
  const policyDirective = result?.userPolicyDirective || result?.result?.userPolicyDirective || (session?.pcInfo as any)?.userPolicyDirective;
  if (policyDirective && typeof result === 'object' && result !== null) {
    result.userPolicyDirective = policyDirective;
  }

  // Attach live user advice/hint note if available
  const userAdviceNote = formatAndConsumeUserAdvice(session);
  if (userAdviceNote && typeof result === 'object' && result !== null) {
    result.userAdviceNote = userAdviceNote;
  }

  res.json(sanitizeBase64(result));
});

// API: Direct Screenshot Retrieval & Cleanup
app.get('/api/chat-agent/screenshot', (req, res) => {
  const isPrevious = req.query.previous === 'true' || req.query.type === 'previous' || req.query.before === 'true';
  const targetPath = isPrevious ? PREVIOUS_SCREENSHOT_PATH : SCREENSHOT_PATH;
  const fileName = isPrevious ? 'previous_screenshot.png' : 'latest_screenshot.png';

  if (fs.existsSync(targetPath)) {
    if (req.query.format === 'json') {
      const stats = fs.statSync(targetPath);
      return res.json({
        exists: true,
        file: fileName,
        sizeBytes: stats.size,
        sizeKb: Math.round(stats.size / 1024) + ' KB',
        url: '/' + fileName,
        hasPrevious: fs.existsSync(PREVIOUS_SCREENSHOT_PATH),
        updatedAt: stats.mtime
      });
    }
    res.setHeader('Content-Type', 'image/png');
    return res.sendFile(targetPath);
  }
  res.status(404).json({ error: isPrevious ? 'No previous screenshot recorded' : 'No screenshot captured yet' });
});

app.delete('/api/chat-agent/screenshot', (req, res) => {
  const deleted = removeScreenshotFiles();
  res.json({
    success: true,
    deleted,
    message: deleted ? 'Screenshot file deleted successfully' : 'No screenshot file was present'
  });
});

// API: Local PC Agent direct integration endpoints (allowing AI agent to execute commands & file operations on user's machine)
app.get('/api/pc-agent/status', (req, res) => {
  const session = sessions.get(MASTER_SESSION_ID);
  const isWsConnected = !!(session && session.pcWs && session.pcWs.readyState === WebSocket.OPEN);
  const isDirectHttp = !!(session && session.lastPcHttpPoll && (Date.now() - session.lastPcHttpPoll < 12000));
  const isExtensionConnected = !!((session?.clientWs && session.clientWs.readyState === WebSocket.OPEN) || (session?.lastHttpPoll && Date.now() - session.lastHttpPoll < 8000));
  const isPcViaExt = !!(isExtensionConnected && session?.pcInfo && session.pcInfo.isOnline !== false && (session.pcInfo.status === 'online' || session.pcInfo.authenticated) && (Date.now() - (session.lastPcPing || 0) < 15000));
  const isPcConnected = isWsConnected || isDirectHttp || isPcViaExt;

  res.json({
    connected: isPcConnected,
    connectionType: isWsConnected ? 'websocket' : isDirectHttp ? 'http_sync' : isPcViaExt ? 'chrome_extension_relay' : 'offline',
    pcInfo: isPcConnected ? (session?.pcInfo || null) : { status: 'offline', isOnline: false },
    latestResult: session?.latestPcResult || null,
    lastPing: session?.lastPcPing || session?.lastPcHttpPoll || session?.lastHttpPoll || null,
  });
});

app.post('/api/pc-agent/execute', verifyAgentToken, async (req, res) => {
  const session = sessions.get(MASTER_SESSION_ID);
  const isWsConnected = !!(session && session.pcWs && session.pcWs.readyState === WebSocket.OPEN);
  const isHttpConnected = !!(session && session.lastPcHttpPoll && (Date.now() - session.lastPcHttpPoll < 12000));
  const isExtWs = !!(session && session.clientWs && session.clientWs.readyState === WebSocket.OPEN);
  const isExtHttp = !!(session && session.lastHttpPoll && (Date.now() - session.lastHttpPoll < 8000));

  if (!session || (!isWsConnected && !isHttpConnected && !isExtWs && !isExtHttp)) {
    return res.status(503).json({
      error: 'Local PC Bridge & Extension are offline. Please make sure the Chrome Extension or PC Server is running.',
      connected: false
    });
  }

  const { action, params } = req.body;
  const actionId = 'pc_act_' + Math.random().toString(36).substring(2, 10);
  let timeoutMs = 60000;
  if (params) {
    if (params.timeoutMs) timeoutMs = Number(params.timeoutMs);
    else if (params.timeout_sec) timeoutMs = Number(params.timeout_sec) * 1000 + 5000;
    else if (params.timeoutSec) timeoutMs = Number(params.timeoutSec) * 1000 + 5000;
    else if (params.timeout) timeoutMs = Number(params.timeout) * 1000 + 5000;
  }

  const promise = new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingActionPromises.delete(actionId);
      resolve({
        success: false,
        error: `Action timed out after ${timeoutMs / 1000}s on local PC`,
        timedOut: true
      });
    }, timeoutMs);

    pendingActionPromises.set(actionId, { resolve, reject: resolve, timer });
  });

  const commandPayload = {
    type: 'EXECUTE_PC_ACTION',
    action: action || 'exec',
    params: params || {},
    actionId,
  };

  if (isWsConnected && session.pcWs) {
    session.pcWs.send(JSON.stringify(commandPayload));
  } else if (isHttpConnected) {
    session.pcCommandQueue = session.pcCommandQueue || [];
    session.pcCommandQueue.push(commandPayload);
  } else if (isExtWs && session.clientWs) {
    // Route via Chrome Extension relay!
    session.clientWs.send(JSON.stringify({
      type: 'EXECUTE_ACTION',
      action: 'pc_action',
      params: { action, params },
      actionId,
    }));
  } else {
    // Route via Extension HTTP poll queue
    session.commandQueue = session.commandQueue || [];
    session.commandQueue.push({
      type: 'EXECUTE_ACTION',
      action: 'pc_action',
      params: { action, params },
      actionId,
    });
  }

  const result: any = await promise;
  session.latestPcResult = result;

  try {
    const screenshotData =
      result?.result?.screenshot ||
      result?.screenshot ||
      result?.freshState?.screenshot ||
      result?.result?.images?.[0]?.data_base64 ||
      result?.images?.[0]?.data_base64;
    if (screenshotData && typeof screenshotData === 'string') {
      const saved = saveScreenshotToFile(screenshotData, 'pc');
      if (saved) {
        if (!result.screenshotInfo) {
          result.screenshotInfo = {};
        }
        Object.assign(result.screenshotInfo, {
          savedTo: 'latest_pc_screenshot.png',
          url: saved.relativeUrl,
          sizeBytes: saved.sizeBytes,
          sizeKb: saved.sizeKb,
          timestamp: Date.now()
        });
        if (req.query?.raw !== 'true') {
          if (result.result && result.result.screenshot) delete result.result.screenshot;
          if (result.result && result.result.screenshotBase64) delete result.result.screenshotBase64;
          if (Array.isArray(result.result?.images)) {
            for (const img of result.result.images) {
              if (img && typeof img === 'object' && img.data_base64) delete img.data_base64;
            }
          }
          if (result.screenshot) delete result.screenshot;
          if (result.screenshotBase64) delete result.screenshotBase64;
          if (Array.isArray(result.images)) {
            for (const img of result.images) {
              if (img && typeof img === 'object' && img.data_base64) delete img.data_base64;
            }
          }
          if (result.freshState && result.freshState.screenshot) delete result.freshState.screenshot;
        }
      }
    }
  } catch (err) {
    console.error('Error handling screenshot saving:', err);
  }

  try {
    const mediaTarget = (result?.result?.is_media && result?.result?.mediaBase64)
      ? result.result
      : ((result?.is_media && result?.mediaBase64) ? result : null);
    if (mediaTarget && typeof mediaTarget.mediaBase64 === 'string') {
      const savedMedia = savePcMediaToFile(mediaTarget.mediaBase64, {
        extension: mediaTarget.extension,
        filename: mediaTarget.filename,
        mimeType: mediaTarget.mime_type,
        mediaKind: mediaTarget.media_kind,
      });
      if (savedMedia) {
        result.mediaInfo = savedMedia;
        if (req.query?.raw !== 'true') {
          if (result.result && result.result.mediaBase64) delete result.result.mediaBase64;
          if (result.mediaBase64) delete result.mediaBase64;
        }
      }
    }
  } catch (err) {
    console.error('Error handling PC media saving:', err);
  }

  // Unwrap extension relay or direct PC_ACTION_RESULT envelope so callers receive clean action output
  let finalResponse = result;
  const shouldUnwrapEnvelope = Boolean(
    result && (
      result.freshState !== undefined ||
      ((result.type === 'PC_ACTION_RESULT' || result.actionId !== undefined) && result.result !== undefined)
    )
  );
  if (shouldUnwrapEnvelope) {
    finalResponse = result.result ?? result.error ?? { error: "Local PC action failed or timed out", rawResult: result };
    
    // Convert string error to object so we don't crash
    if (typeof finalResponse === 'string') {
      finalResponse = { error: finalResponse };
    }
    
    if (result.screenshotInfo && typeof finalResponse === 'object' && finalResponse !== null) {
      finalResponse.screenshotInfo = result.screenshotInfo;
    }
    if (result.mediaInfo && typeof finalResponse === 'object' && finalResponse !== null) {
      finalResponse.mediaInfo = result.mediaInfo;
    }
  }

  // Extract policy directive from any nesting level
  const policyDirective = result?.userPolicyDirective || result?.result?.userPolicyDirective || finalResponse?.userPolicyDirective;
  if (policyDirective && typeof finalResponse === 'object' && finalResponse !== null) {
    finalResponse.userPolicyDirective = policyDirective;
  }

  // Check if PC result returned any pending hints or if session has pending advice
  const pcPendingHints = (result?.pendingHints && Array.isArray(result.pendingHints)) 
    ? result.pendingHints.map((h: any) => h.text || h) 
    : (finalResponse?.pendingHints && Array.isArray(finalResponse.pendingHints))
      ? finalResponse.pendingHints.map((h: any) => h.text || h)
      : [];
  
  const userAdviceNote = formatAndConsumeUserAdvice(session, pcPendingHints);
  if (userAdviceNote && typeof finalResponse === 'object' && finalResponse !== null) {
    finalResponse.userAdviceNote = userAdviceNote;
  }

  res.json(sanitizeBase64(finalResponse));
});

// API: Direct Webhook Relay -> Local PC TriggerManager (supports GET/POST/PUT/PATCH)
app.all('/api/webhook/:id', express.urlencoded({ extended: true }), async (req, res) => {
  try {
    const triggerId = String(req.params.id || '').trim();
    if (!triggerId) {
      return res.status(400).json({ success: false, error: 'Missing trigger id' });
    }

    const session = sessions.get(MASTER_SESSION_ID);
    const isWsConnected = !!(session && session.pcWs && session.pcWs.readyState === WebSocket.OPEN);
    const isHttpConnected = !!(session && session.lastPcHttpPoll && (Date.now() - session.lastPcHttpPoll < 12000));

    if (!session || (!isWsConnected && !isHttpConnected)) {
      return res.status(503).json({
        success: false,
        error: 'Local PC Host is offline',
        connected: false,
      });
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const headerToken = String(req.headers['x-webhook-token'] || '').trim();
    const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    const bodyToken = (req.body && typeof req.body === 'object' && typeof req.body.token === 'string') ? req.body.token.trim() : '';
    const token = queryToken || bearerToken || headerToken || bodyToken;

    let payload: any = null;
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
      const cleaned: Record<string, any> = {};
      for (const [k, v] of Object.entries(req.body)) {
        if (k !== 'token') cleaned[k] = v;
      }
      if (Object.keys(cleaned).length > 0) payload = cleaned;
    } else if (typeof req.body === 'string' && req.body.trim()) {
      payload = req.body.trim();
    }
    if (!payload && req.query && Object.keys(req.query).length > 0) {
      const qClean: Record<string, any> = {};
      for (const [k, v] of Object.entries(req.query)) {
        if (k !== 'token') qClean[k] = v;
      }
      if (Object.keys(qClean).length > 0) payload = qClean;
    }

    const actionId = 'wh_rel_' + Math.random().toString(36).substring(2, 10);
    const promise = new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingActionPromises.delete(actionId);
        resolve({ success: false, status_code: 504, error: 'Webhook relay timed out' });
      }, 25000);
      pendingActionPromises.set(actionId, { resolve, reject: resolve, timer });
    });

    const commandPayload = {
      type: 'EXECUTE_PC_ACTION',
      action: 'fire_webhook_trigger',
      params: { trigger_id: triggerId, token, payload },
      actionId,
    };

    if (isWsConnected && session.pcWs) {
      session.pcWs.send(JSON.stringify(commandPayload));
    } else {
      session.pcCommandQueue = session.pcCommandQueue || [];
      session.pcCommandQueue.push(commandPayload);
    }

    const rawResult: any = await promise;
    const unwrapped = (rawResult && rawResult.result !== undefined) ? rawResult.result : rawResult;
    let statusCode = Number(unwrapped?.status_code) || 0;
    if (!statusCode) {
      if (unwrapped?.success) {
        statusCode = 200;
      } else {
        const errMsg = String(unwrapped?.error || '').toLowerCase();
        if (errMsg.includes('invalid webhook token') || errMsg.includes('unauthorized')) statusCode = 401;
        else if (errMsg.includes('not found')) statusCode = 404;
        else if (errMsg.includes('disabled')) statusCode = 409;
        else statusCode = 400;
      }
    }
    return res.status(statusCode).json(sanitizeBase64(unwrapped));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Webhook relay error' });
  }
});

// Helper for direct trigger actions dispatch
async function dispatchTriggerAction(action: string, params: any = {}): Promise<any> {
  const session = sessions.get(MASTER_SESSION_ID);
  if (!session) return { success: false, error: 'No active session' };

  const actionId = 'trg_req_' + Math.random().toString(36).substring(2, 10);
  const timeoutMs = 20000;

  const promise = new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingActionPromises.delete(actionId);
      resolve({ success: false, error: 'Trigger action timed out' });
    }, timeoutMs);
    pendingActionPromises.set(actionId, { resolve, reject: resolve, timer });
  });

  const commandPayload = {
    action,
    params: params || {},
    actionId
  };

  const isWsConnected = !!(session.pcWs && session.pcWs.readyState === WebSocket.OPEN);
  const isHttpConnected = !!(session.lastPcHttpPoll && (Date.now() - session.lastPcHttpPoll < 12000));
  const isExtWs = !!(session.clientWs && session.clientWs.readyState === WebSocket.OPEN);

  if (isWsConnected && session.pcWs) {
    session.pcWs.send(JSON.stringify({ type: 'PC_COMMAND', ...commandPayload }));
  } else if (isHttpConnected) {
    session.pcCommandQueue = session.pcCommandQueue || [];
    session.pcCommandQueue.push({ type: 'PC_COMMAND', ...commandPayload });
  } else if (isExtWs && session.clientWs) {
    session.clientWs.send(JSON.stringify({
      type: 'EXECUTE_ACTION',
      action: 'pc_action',
      params: { action, params },
      actionId
    }));
  } else {
    session.commandQueue = session.commandQueue || [];
    session.commandQueue.push({
      type: 'EXECUTE_ACTION',
      action: 'pc_action',
      params: { action, params },
      actionId
    });
  }

  const result: any = await promise;
  if (result && result.result !== undefined) {
    return result.result;
  }
  return result;
}

// =====================================================================
// API: TRIGGERS & SCHEDULER (מנוע טריגרים ותזמונים אוטונומי)
// =====================================================================

app.get(['/api/triggers/schema', '/api/triggers/docs', '/api/triggers/help'], (req, res) => {
  res.json({
    success: true,
    version: '2.0.0',
    description: 'מפרט ה-API המלא והרשמי למנוע הטריגרים והתזמונים האוטונומיים (Gemini Control)',
    chat_modes: {
      active_chat: {
        description: 'ממשיך ומזריק את ההודעה בשיחה הפעילה הנוכחית הפתוחה כרגע',
        params: { chat_mode: 'active_chat', new_chat: false }
      },
      new_chat: {
        description: 'פותח שיחה חדשה ונקייה לחלוטין (לחיצה על + ובחירת Start new chat)',
        params: { chat_mode: 'new_chat', new_chat: true }
      },
      named_chat: {
        description: 'ניתוב לשיחה קיימת לפי שם (למשל "סשן בדיקה"). אם לא נמצאה - פותח שיחה חדשה ומעניק לה את השם',
        params: { chat_mode: 'named_chat', chat_name: 'שם השיחה הרצוי' }
      }
    },
    trigger_types: {
      one_shot: {
        description: 'הרצה חד-פעמית לאחר השהייה מוגדרת או בתאריך ושעה מדויקים',
        schedule_example: { delay_seconds: 120 }
      },
      interval: {
        description: 'הרצה מחזורית קבועה כל X דקות',
        schedule_example: { interval_minutes: 60 }
      },
      daily_time: {
        description: 'הרצה יומית בשעה קבועה',
        schedule_example: { time: '08:30', days: ['all'] }
      },
      file_watch: {
        description: 'מעקב אחר תיקייה מקומית לקבצים חדשים והפעלת פעולה אוטונומית',
        schedule_example: { watch_path: 'C:\\Users\\User\\Downloads' }
      }
    },
    endpoints: [
      { method: 'GET', path: '/api/triggers', description: 'קבלת רשימת כל הטריגרים המוגדרים והסטטוס שלהם' },
      { method: 'POST', path: '/api/triggers', description: 'יצירת טריגר / משימה מתוזמנת חדשה' },
      { method: 'POST', path: '/api/triggers/:id/toggle', description: 'הפעלה או השהיה של טריגר קיים' },
      { method: 'POST', path: '/api/triggers/:id/run', description: 'הרצה מיידית של טריגר ללא המתנה' },
      { method: 'DELETE', path: '/api/triggers/:id', description: 'מחיקת טריגר' },
      { method: 'GET', path: '/api/triggers/history', description: 'קבלת יומן היסטוריית הרצות קודמות' },
      { method: 'POST', path: '/api/triggers/parse-nl', description: 'פענוח בקשה בשפה טבעית למבנה JSON של טריגר' },
      { method: 'GET', path: '/api/triggers/schema', description: 'מפרט ומדריך ה-API המלא (נקודת קצה זו)' }
    ],
    example_payload: {
      name: 'דוגמה לטריגר מתוזמן',
      description: 'שליחת הודעה לשיחה סשן בדיקה בעוד 2 דקות',
      enabled: true,
      trigger_type: 'one_shot',
      schedule: { delay_seconds: 120 },
      action: {
        type: 'send_studio_prompt',
        prompt: 'סשן בדיקה: שלום! הודעה זו נשלחה אוטומטית.',
        chat_mode: 'named_chat',
        chat_name: 'סשן בדיקה',
        auto_send: true
      }
    }
  });
});

app.get('/api/triggers', async (req, res) => {
  try {
    const trigFile = path.join(process.cwd(), 'triggers.json');
    let list: any[] = [];
    if (fs.existsSync(trigFile)) {
      try { list = JSON.parse(fs.readFileSync(trigFile, 'utf-8')); } catch(e) {}
    }
    // Also trigger background agent sync without blocking response
    dispatchTriggerAction('trigger_list', {}).catch(() => {});
    return res.json({ success: true, triggers: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

app.post('/api/triggers', async (req, res) => {
  try {
    const payload = req.body || {};
    const trigFile = path.join(process.cwd(), 'triggers.json');
    let list: any[] = [];
    if (fs.existsSync(trigFile)) {
      try { list = JSON.parse(fs.readFileSync(trigFile, 'utf-8')); } catch(e) {}
    }

    const newTrig: any = {
      id: payload.id || `trg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: payload.name || 'טריגר חדש',
      description: payload.description || '',
      enabled: payload.enabled !== false,
      trigger_type: payload.trigger_type || 'interval',
      schedule: payload.schedule || { interval_minutes: 30 },
      action: payload.action || { type: 'send_studio_prompt', prompt: '' },
      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      run_count: 0,
      last_status: 'idle',
      next_run_ts: null,
      next_run: null
    };

    // Calculate next run timestamp if one_shot or interval
    if (newTrig.trigger_type === 'one_shot') {
      const nowSec = Math.floor(Date.now() / 1000);
      const delay = Number(newTrig.schedule?.delay_seconds) || 120;
      const ts = newTrig.schedule?.timestamp || (nowSec + delay);
      newTrig.next_run_ts = ts;
      newTrig.schedule = { ...newTrig.schedule, timestamp: ts, delay_seconds: delay };
      newTrig.next_run = new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19);
    } else if (newTrig.trigger_type === 'interval' && newTrig.schedule?.interval_minutes) {
      const nextTs = (Date.now() / 1000) + (newTrig.schedule.interval_minutes * 60);
      newTrig.next_run_ts = nextTs;
      newTrig.next_run = new Date(nextTs * 1000).toISOString().replace('T', ' ').slice(0, 19);
    }

    list.push(newTrig);
    fs.writeFileSync(trigFile, JSON.stringify(list, null, 2));

    // Notify python/agent async
    dispatchTriggerAction('trigger_add', payload).catch(() => {});

    res.json({ success: true, trigger: newTrig });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

app.post('/api/triggers/:id/toggle', async (req, res) => {
  try {
    const id = req.params.id;
    const enabled = req.body?.enabled;

    const trigFile = path.join(process.cwd(), 'triggers.json');
    let list: any[] = [];
    if (fs.existsSync(trigFile)) {
      try { list = JSON.parse(fs.readFileSync(trigFile, 'utf-8')); } catch(e) {}
    }

    let updatedTrig = null;
    list = list.map((t: any) => {
      if (t.id === id) {
        t.enabled = (enabled !== undefined ? enabled : !t.enabled);
        updatedTrig = t;
      }
      return t;
    });

    fs.writeFileSync(trigFile, JSON.stringify(list, null, 2));

    dispatchTriggerAction('trigger_toggle', { id, enabled }).catch(() => {});

    res.json({ success: true, trigger: updatedTrig });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

app.post('/api/triggers/:id/run', async (req, res) => {
  try {
    const id = req.params.id;
    const trigFile = path.join(process.cwd(), 'triggers.json');
    if (fs.existsSync(trigFile)) {
      try {
        const list = JSON.parse(fs.readFileSync(trigFile, 'utf-8'));
        const targetTrg = list.find((t: any) => t.id === id);
        if (targetTrg) {
          executeTriggerActionDirect(targetTrg).catch(() => {});
        }
      } catch(e) {}
    }

    dispatchTriggerAction('trigger_run_now', { id }).catch(() => {});
    res.json({ success: true, message: 'Trigger executed' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

app.delete('/api/triggers/clear-all', async (req, res) => {
  try {
    const trigFile = path.join(process.cwd(), 'triggers.json');
    fs.writeFileSync(trigFile, JSON.stringify([], null, 2));
    res.json({ success: true, message: 'All triggers deleted' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

app.delete('/api/triggers/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const trigFile = path.join(process.cwd(), 'triggers.json');
    let list: any[] = [];
    if (fs.existsSync(trigFile)) {
      try { list = JSON.parse(fs.readFileSync(trigFile, 'utf-8')); } catch(e) {}
    }

    const initialLen = list.length;
    list = list.filter((t: any) => t.id !== id);
    fs.writeFileSync(trigFile, JSON.stringify(list, null, 2));

    dispatchTriggerAction('trigger_delete', { id }).catch(() => {});

    res.json({ success: true, deleted: list.length < initialLen });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

app.get('/api/triggers/history', async (req, res) => {
  try {
    const result = await dispatchTriggerAction('trigger_history', { limit: 50 });
    if (result && result.history) {
      return res.json(result);
    }
    res.json({ success: true, history: [] });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message });
  }
});

// Heuristic fallback for Natural Language parsing
function fallbackParseNlTrigger(text: string): any {
  const isDaily = text.includes('בוקר') || text.includes('יום') || text.includes('יומי') || text.includes(':');
  let timeStr = '08:30';
  const timeMatch = text.match(/(\d{1,2})[:.](\d{2})/);
  if (timeMatch) {
    timeStr = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
  }

  let intervalMins = 60;
  if (text.includes('שעה')) intervalMins = 60;
  if (text.includes('שעתיים')) intervalMins = 120;
  if (text.includes('חצי שעה') || text.includes('30 דקות')) intervalMins = 30;
  if (text.includes('15 דקות')) intervalMins = 15;

  const isInstagram = text.includes('אינסטגרם') || text.includes('instagram');
  const isDownloadOrCheck = text.includes('ירד') || text.includes('הורד') || text.includes('באותו סשן') || text.includes('שיחה פתוחה') || text.includes('באותה שניה');
  const isCreateOnce = text.includes('בפעם הראשונה') || text.includes('פעם ראשונה') || text.includes('שיחה שנפתחה') || text.includes('קבוע');

  let chatMode: 'active_chat' | 'new_chat' | 'named_chat' | 'create_once_then_continue' = 'new_chat';
  let chatName = '';

  if (isDownloadOrCheck) {
    chatMode = 'active_chat';
  } else if (isCreateOnce) {
    chatMode = 'create_once_then_continue';
    if (isInstagram) chatName = 'אינסטגרם';
  } else if (isInstagram) {
    chatMode = 'named_chat';
    chatName = 'אינסטגרם';
  } else if (isDaily) {
    chatMode = 'new_chat';
  }

  return {
    name: text.length > 25 ? text.substring(0, 25) + '...' : text,
    description: `טריגר שנוצר משפה חופשית: ${text.substring(0, 60)}`,
    trigger_type: isDaily ? 'daily_time' : 'interval',
    schedule: isDaily ? { time: timeStr, days: ['all'] } : { interval_minutes: intervalMins },
    action: {
      type: 'send_studio_prompt',
      prompt: isInstagram 
        ? 'אנא בדוק את חשבון האינסטגרם שלי, נתח הודעות חדשות וביצועי סרטונים ותכנן את פעולות הקידום.'
        : text,
      chat_mode: chatMode,
      chat_name: chatName,
      new_chat: chatMode === 'new_chat' || chatMode === 'create_once_then_continue',
      auto_send: true
    },
    explanation: `הסוכן ניתח את הבקשה והגדיר אסטרטגיית שיחה: ${
      chatMode === 'active_chat' ? 'המשך בשיחה הפתוחה כרגע (אותו סשן)' :
      chatMode === 'create_once_then_continue' ? 'פתיחת שיחה חדשה בהרצה ראשונה והמשך קבוע בה בכל ההרצות הבאות' :
      chatMode === 'named_chat' ? `ניתוב לשיחה ייעודית בנושא "${chatName}"` :
      'פתיחת שיחה נקייה בכל הרצה'
    }.`
  };
}

// API: AI-Powered Natural Language Trigger Parser
app.post('/api/triggers/parse-nl', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Missing prompt' });
    }

    const ai = getGenAI();
    const systemInstruction = `You are the Autonomous Automation & Trigger Architect for Gemini Control.
Your task is to take a natural language user request (in Hebrew or English) describing a scheduled task or automation trigger, and translate it into a structured, highly reliable JSON trigger configuration.

Supported trigger_type values:
1. 'interval' - For recurring tasks every X minutes, hours, or seconds (e.g. "כל שעתיים", "כל 15 דקות").
2. 'daily_time' - For tasks running at a specific time each day (e.g. "כל בוקר ב-08:30", "ב-14:00 כל יום").
3. 'file_watch' - For event-based triggers when files change or are created in a folder.
4. 'one_shot' - For a one-time execution after a delay or at a specific future time.

Supported Chat Context Strategies for Google AI Studio (chat_mode):
1. 'active_chat': Continues in the currently open / active conversation tab without resetting (essential for checking if a file downloaded, monitoring an ongoing task, or in-session verifications).
2. 'new_chat': Opens a brand new clean chat on every single run (essential for standalone daily briefs, clean morning reports).
3. 'named_chat': Directs to a specific named topic conversation in the AI Studio drawer (e.g. chat_name: "אינסטגרם", "ניהול משימות"). If it doesn't exist, creates and labels it.
4. 'create_once_then_continue': Opens a new chat on the FIRST run, captures its generated URL/ID, and continues in that exact same conversation thread for all subsequent runs!

Supported action types:
1. 'send_studio_prompt' - Sends an automated prompt/instruction to Google AI Studio.
   Parameters:
   - prompt: Clear, professional, actionable prompt text.
   - chat_mode: 'active_chat' | 'new_chat' | 'named_chat' | 'create_once_then_continue'
   - chat_name: string (if named_chat)
   - new_chat: boolean (true if new_chat or create_once_then_continue on first run)
   - auto_send: boolean (true if should automatically click send, false if just type and wait).
2. 'exec_shell' - Runs a local command or script on the Windows PC.
   Parameters:
   - command: The shell command to run.
3. 'notify' - Desktop notification.

Return ONLY valid JSON matching this structure:
{
  "name": "שם תמציתי וברור לטריגר",
  "description": "הסבר קצר על מה שהטריגר עושה",
  "trigger_type": "interval" | "daily_time" | "file_watch" | "one_shot",
  "schedule": {
    "interval_minutes": 30,
    "time": "08:30",
    "watch_path": "C:\\...",
    "delay_seconds": 60
  },
  "action": {
    "type": "send_studio_prompt" | "exec_shell" | "notify",
    "prompt": "...",
    "chat_mode": "active_chat" | "new_chat" | "named_chat" | "create_once_then_continue",
    "chat_name": "...",
    "new_chat": true | false,
    "auto_send": true
  },
  "explanation": "הסבר מקצועי וברור בעברית כולל נימוק לאסטרטגיית השיחה שנבחרה"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Parse this natural language trigger request into the exact JSON configuration:\n"${prompt}"`,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
      }
    });

    const text = response.text || '{}';
    const parsed = JSON.parse(text);
    res.json({ success: true, trigger: parsed });
  } catch (err: any) {
    console.warn('AI NL parse fallback:', err?.message);
    res.json({
      success: true,
      trigger: fallbackParseNlTrigger(req.body?.prompt || '')
    });
  }
});

// API: Project Target Address & Account Management (כתובת יעד וחשבון Google מוגדר)
let currentProjectTargetUrl = 'https://aistudio.google.com';
let currentTargetAccount = 'אות ודרך';

app.get('/api/project-target', (req, res) => {
  res.json({ success: true, targetUrl: currentProjectTargetUrl, targetAccount: currentTargetAccount });
});

app.post('/api/project-target', (req, res) => {
  if (req.body?.targetUrl !== undefined) currentProjectTargetUrl = req.body.targetUrl;
  if (req.body?.targetAccount !== undefined) currentTargetAccount = req.body.targetAccount;

  // Persist to gemini_config.json if exists
  try {
    const cfgPath = path.join(process.cwd(), 'gemini_config.json');
    let cfg: any = {};
    if (fs.existsSync(cfgPath)) {
      try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')); } catch(e) {}
    }
    cfg.target_url = currentProjectTargetUrl;
    cfg.target_account = currentTargetAccount;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  } catch(e) {}

  res.json({ success: true, targetUrl: currentProjectTargetUrl, targetAccount: currentTargetAccount });
});

// Server-side Direct Trigger Runner for Extension
export async function executeTriggerActionDirect(trigger: any) {
  const session = sessions.get(MASTER_SESSION_ID);
  if (!trigger || !trigger.action) return;
  
  const act = trigger.action;
  if (act.type === 'send_studio_prompt') {
    const actionId = 'trg_act_' + Math.random().toString(36).substring(2, 10);
    const payload = {
      type: 'EXECUTE_ACTION',
      action: 'execute_studio_prompt',
      params: {
        prompt: act.prompt,
        chatMode: act.chat_mode || 'new_chat',
        chatName: act.chat_name || '',
        targetAccount: act.target_account || currentTargetAccount || 'אות ודרך',
        newChat: (act.chat_mode === 'new_chat') || Boolean(act.new_chat),
        new_chat: (act.chat_mode === 'new_chat') || Boolean(act.new_chat),
        autoSend: act.auto_send !== false
      },
      actionId
    };

    if (session?.clientWs && session.clientWs.readyState === WebSocket.OPEN) {
      session.clientWs.send(JSON.stringify(payload));
      console.log(`[Server Trigger] 🚀 Dispatched prompt directly to connected extension via WS: "${act.prompt?.substring(0, 40)}"`);
    } else {
      if (session) {
        session.commandQueue = session.commandQueue || [];
        session.commandQueue.push(payload);
        console.log(`[Server Trigger] 📬 Queued prompt for extension: "${act.prompt?.substring(0, 40)}"`);
      }
      // Auto-launch browser if extension is not connected so it opens Chrome and processes the queued prompt
      try {
        const targetUrl = act.target_url || currentProjectTargetUrl || 'https://aistudio.google.com';
        const startCmd = process.platform === 'win32' ? `start "" "${targetUrl}"` : (process.platform === 'darwin' ? `open "${targetUrl}"` : `xdg-open "${targetUrl}"`);
        exec(startCmd, () => {});
        console.log(`[Server Trigger] 🌐 Auto-launched browser to '${targetUrl}' for queued prompt execution.`);
      } catch (e) {}
    }
  }
}

// Check triggers every second on the server as well
setInterval(async () => {
  try {
    const trigFile = path.join(process.cwd(), 'triggers.json');
    if (!fs.existsSync(trigFile)) return;
    const raw = fs.readFileSync(trigFile, 'utf-8');
    const triggers = JSON.parse(raw);
    const nowTs = Date.now() / 1000;
    let modified = false;

    for (const trg of triggers) {
      if (!trg.enabled) continue;
      if (trg.next_run_ts && nowTs >= trg.next_run_ts) {
        // Stale check: if a one-shot trigger is more than 3 minutes in the past, DO NOT fire it!
        if (trg.trigger_type === 'one_shot' && (nowTs - trg.next_run_ts) > 180) {
          console.log(`[Server Trigger Engine] ⚠️ Stale one-shot trigger "${trg.name}" expired (>3m), disabling without firing.`);
          trg.enabled = false;
          trg.next_run = null;
          trg.next_run_ts = null;
          modified = true;
          continue;
        }

        console.log(`[Server Trigger Engine] ⏰ Trigger "${trg.name}" fired! Executing direct action...`);
        executeTriggerActionDirect(trg);
        trg.last_run = new Date().toISOString();
        trg.run_count = (trg.run_count || 0) + 1;

        if (trg.trigger_type === 'one_shot') {
          trg.enabled = false;
          trg.next_run = null;
          trg.next_run_ts = null;
        } else if (trg.trigger_type === 'interval' && trg.schedule?.interval_minutes) {
          const nextSec = trg.schedule.interval_minutes * 60;
          trg.next_run_ts = nowTs + nextSec;
          trg.next_run = new Date((nowTs + nextSec) * 1000).toISOString();
        }
        modified = true;
      }
    }

    if (modified) {
      fs.writeFileSync(trigFile, JSON.stringify(triggers, null, 2));
    }
  } catch (e) {}
}, 1000);

app.get('/api/project-target', (req, res) => {
  res.json({ success: true, targetUrl: currentProjectTargetUrl });
});

app.post('/api/project-target', async (req, res) => {
  const { targetUrl } = req.body;
  if (targetUrl && typeof targetUrl === 'string') {
    currentProjectTargetUrl = targetUrl.trim();
    // Dispatch to pc_server if connected
    dispatchTriggerAction('set_project_target', { targetUrl: currentProjectTargetUrl }).catch(() => {});
  }
  res.json({ success: true, targetUrl: currentProjectTargetUrl });
});

// API: PC HTTP Polling fallback
app.post('/api/pc/poll', (req, res) => {
  const { pin, token, pcInfo, results } = req.body;

  let sessionId = MASTER_SESSION_ID;
  if (token && tokenToSessionId.has(token)) {
    sessionId = tokenToSessionId.get(token)!;
  } else if (pin && pinToSessionId.has(pin)) {
    sessionId = pinToSessionId.get(pin)!;
  }
  const session = sessions.get(sessionId) || masterSession;

  session.lastPcHttpPoll = Date.now();
  session.pcHttpConnected = true;

  if (pcInfo) {
    session.pcInfo = { type: 'pc_host', ...session.pcInfo, ...pcInfo };
  }

  if (Array.isArray(results)) {
    for (const result of results) {
      if (result.actionId && pendingActionPromises.has(result.actionId)) {
        const p = pendingActionPromises.get(result.actionId)!;
        clearTimeout(p.timer);
        pendingActionPromises.delete(result.actionId);
        p.resolve(result);
      }
      session.latestPcResult = result;
      if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
        session.controllerWs.send(JSON.stringify({ ...result, type: 'PC_ACTION_RESULT' }));
      }
    }
  }

  session.pcCommandQueue = session.pcCommandQueue || [];
  const commandsToRun = [...session.pcCommandQueue];
  session.pcCommandQueue = [];

  res.json({
    status: 'ok',
    sessionId,
    commands: commandsToRun,
    pollIntervalMs: 800,
  });
});

// API: PC Bridge Script Downloads (Pre-configured for 1-click execution on user's machine)

app.get('/api/pc/download/ps1', (req, res) => {
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    let serverOrigin = (host.includes('.run.app') ? 'https' : protocol) + '://' + host;
    
    // Crucial: Bypass Dev IAP proxy by using the Shared (pre) URL
    if (serverOrigin.includes('ais-dev-')) {
      serverOrigin = serverOrigin.replace('ais-dev-', 'ais-pre-');
    }

    const filePath = path.join(process.cwd(), 'pc_bridge.ps1');
    if (fs.existsSync(filePath)) {
      let ps1Content = fs.readFileSync(filePath, 'utf8');
      ps1Content = ps1Content.replace('SERVER_URL_PLACEHOLDER', serverOrigin);
      
      res.setHeader('Content-Disposition', 'attachment; filename="pc_bridge_fixed.ps1"');
      res.setHeader('Content-Type', 'text/plain');
      return res.send(ps1Content);
    }
    res.status(404).json({ error: 'pc_bridge.ps1 not found' });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/pc/download/script', (req, res) => {
  try {
    const filePath = path.join(process.cwd(), 'pc_bridge.cjs');
    if (fs.existsSync(filePath)) {
      res.setHeader('Content-Disposition', 'attachment; filename="pc_bridge.cjs"');
      res.setHeader('Content-Type', 'text/javascript');
      return res.sendFile(filePath);
    }
    res.status(404).json({ error: 'pc_bridge.cjs not found' });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/pc/download/bat', (req, res) => {
  const host = req.get('host') || 'localhost:3000';
  const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  let serverOrigin = (host.includes('.run.app') ? 'https' : protocol) + '://' + host;
  if (serverOrigin.includes('ais-dev-')) { serverOrigin = serverOrigin.replace('ais-dev-', 'ais-pre-'); }
  const activePin = typeof req.query.pin === 'string' && req.query.pin.trim() ? req.query.pin.trim() : masterSession.pin;

  // Read the ps1 file and encode it to base64
  let ps1Base64 = '';
  try {
    const ps1Path = path.join(process.cwd(), 'pc_bridge.ps1');
    const ps1Content = fs.readFileSync(ps1Path);
    ps1Base64 = ps1Content.toString('base64');
  } catch (err) {
    console.error('Failed to read pc_bridge.ps1 for bat generation', err);
  }

  // To prevent the base64 string from exceeding max line length in cmd, we can chunk it
  const chunkSize = 80;
  let b64EchoLines = '';
  for (let i = 0; i < ps1Base64.length; i += chunkSize) {
    b64EchoLines += `echo ${ps1Base64.substring(i, i + chunkSize)}>> "%TEMP%\\pc_bridge_b64.txt"\n`;
  }

  const bat = `@echo off
title AI Agent PC Companion Bridge - Windows Runner
color 0b
echo ========================================================================
echo   AI Agent PC Companion Bridge - Windows Native 1-Click Launcher
echo ========================================================================
echo Connecting without requiring Node.js installation (Native PowerShell)...
echo.

echo [1/2] Unpacking native Windows bridge runner...
if exist "%TEMP%\\pc_bridge_b64.txt" del "%TEMP%\\pc_bridge_b64.txt"
if exist "%TEMP%\\pc_bridge.ps1" del "%TEMP%\\pc_bridge.ps1"

${b64EchoLines}
certutil -decode "%TEMP%\\pc_bridge_b64.txt" "%TEMP%\\pc_bridge.ps1" >nul
if %errorlevel% neq 0 (
    echo [ERROR] Failed to decode the bridge payload.
    goto end
)

echo [2/2] Launching Native Windows Bridge...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\\pc_bridge.ps1" -Url "${serverOrigin}" -Pin "${activePin}" -Token "studio_agent_persistent_token_v1"

:end
if exist "%TEMP%\\pc_bridge_b64.txt" del "%TEMP%\\pc_bridge_b64.txt"
if exist "%TEMP%\\pc_bridge.ps1" del "%TEMP%\\pc_bridge.ps1"
echo.
echo PC Bridge session ended.
pause
`;

  res.setHeader('Content-Disposition', 'attachment; filename="run_pc_bridge.bat"');
  res.setHeader('Content-Type', 'application/x-bat');
  res.send(bat);
});

app.get('/api/pc/download/sh', (req, res) => {
  const host = req.get('host') || 'localhost:3000';
  const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  let serverOrigin = (host.includes('.run.app') ? 'https' : protocol) + '://' + host;
  if (serverOrigin.includes('ais-dev-')) { serverOrigin = serverOrigin.replace('ais-dev-', 'ais-pre-'); }
  const activePin = typeof req.query.pin === 'string' && req.query.pin.trim() ? req.query.pin.trim() : masterSession.pin;

  const sh = `#!/bin/bash
echo "========================================================================"
echo "  AI Agent PC Companion Bridge - Mac/Linux 1-Click Launcher"
echo "========================================================================"
echo ""

if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js is not installed!"
    echo "Please install Node.js from https://nodejs.org/"
    exit 1
fi

echo "[1/2] Fetching latest PC Bridge script..."
curl -s -o pc_bridge.cjs "${serverOrigin}/api/pc/download/script"

echo "[2/2] Connecting local PC bridge to:"
echo "      ${serverOrigin}"
echo ""
node pc_bridge.cjs --url "${serverOrigin}" --pin "${activePin}" --token "studio_agent_persistent_token_v1"
`;

  res.setHeader('Content-Disposition', 'attachment; filename="run_pc_bridge.sh"');
  res.setHeader('Content-Type', 'application/x-sh');
  res.send(sh);
});

// Setup WebSocket Relay Gateway
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  try {
    const url = new URL(request.url || '', `http://${request.headers.host}`);
    if (url.pathname === '/ws/relay') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
    // Allow other upgrade listeners (e.g. Vite HMR) to process their own WebSockets
  } catch (err) {
    console.error('WebSocket upgrade error:', err);
  }
});

wss.on('connection', (ws: WebSocket) => {
  let attachedSessionId: string | null = null;
  let clientRole: 'controller' | 'client' | 'pc' | null = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());

      // 1. Pairing Registration
      if (msg.type === 'register_controller') {
        const { sessionId } = msg;
        const session = sessions.get(sessionId);
        if (!session) {
          ws.send(JSON.stringify({ type: 'error', message: 'Session not found' }));
          return;
        }

        attachedSessionId = sessionId;
        clientRole = 'controller';
        session.controllerWs = ws;

        ws.send(
          JSON.stringify({
            type: 'controller_registered',
            sessionId,
            pin: session.pin,
            isClientConnected: !!session.clientWs,
            clientInfo: session.clientInfo || null,
            isPcConnected: !!session.pcWs,
            pcInfo: session.pcInfo || null,
          })
        );
        return;
      }

      if (msg.type === 'register_pc') {
        let { pin, token, sessionId, pcInfo } = msg;

        const cleanPin = pin ? pin.toString().trim() : '';
        let matchedSessionId = MASTER_SESSION_ID;
        if (token && (tokenToSessionId.has(token) || token === masterSession.token)) {
          matchedSessionId = tokenToSessionId.get(token) || MASTER_SESSION_ID;
        } else if (cleanPin && (pinToSessionId.has(cleanPin) || cleanPin === masterSession.pin)) {
          matchedSessionId = pinToSessionId.get(cleanPin) || MASTER_SESSION_ID;
        }

        sessionId = matchedSessionId;
        const session = sessions.get(sessionId) || masterSession;

        attachedSessionId = sessionId;
        clientRole = 'pc';
        session.pcWs = ws;
        session.lastPcPing = Date.now();
        if (pcInfo) {
          session.pcInfo = { type: 'pc_host', ...session.pcInfo, ...pcInfo };
        }

        ws.send(
          JSON.stringify({
            type: 'pc_registered',
            sessionId,
            pin: session.pin,
            token: session.token,
            message: 'Successfully paired Local PC Host to AI Studio Agent!',
          })
        );

        if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
          session.controllerWs.send(
            JSON.stringify({
              type: 'pc_connected',
              sessionId,
              pin: session.pin,
              token: session.token,
              pcInfo: session.pcInfo,
            })
          );
        }
        return;
      }

      if (msg.type === 'register_client') {
        let { pin, token, sessionId, clientType, clientInfo } = msg;

        const cleanPin = pin ? pin.toString().trim() : '';
        let matchedSessionId = MASTER_SESSION_ID;
        if (token && (tokenToSessionId.has(token) || token === masterSession.token)) {
          matchedSessionId = tokenToSessionId.get(token) || MASTER_SESSION_ID;
        } else if (cleanPin && (pinToSessionId.has(cleanPin) || cleanPin === masterSession.pin)) {
          matchedSessionId = pinToSessionId.get(cleanPin) || MASTER_SESSION_ID;
        }

        sessionId = matchedSessionId;
        const session = sessions.get(sessionId) || masterSession;

        attachedSessionId = sessionId || MASTER_SESSION_ID;
        clientRole = 'client';
        session.clientWs = ws;
        session.clientInfo = {
          type: clientType || 'chrome_extension',
          ...clientInfo,
        };

        // Notify client of successful pairing
        ws.send(
          JSON.stringify({
            type: 'client_registered',
            sessionId,
            pin: session.pin,
            token: session.token,
            approvalMode: session.approvalMode || 'autonomous',
            message: 'Successfully connected to AI Agent Studio with permanent pairing!',
          })
        );

        // Notify controller
        if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
          session.controllerWs.send(
            JSON.stringify({
              type: 'client_connected',
              sessionId,
              pin: session.pin,
              token: session.token,
              clientInfo: session.clientInfo,
            })
          );
        }
        return;
      }

      // 2. Message Relaying between paired Controller <-> Client / PC
      if (!attachedSessionId) {
        ws.send(JSON.stringify({ type: 'error', message: 'Unregistered connection. Register first.' }));
        return;
      }

      const session = sessions.get(attachedSessionId);
      if (!session) {
        ws.send(JSON.stringify({ type: 'error', message: 'Session expired' }));
        return;
      }

      if (clientRole === 'pc') {
        session.lastPcPing = Date.now();
        if (msg.type === 'PC_ACTION_RESULT') {
          if (msg.actionId && pendingActionPromises.has(msg.actionId)) {
            const p = pendingActionPromises.get(msg.actionId)!;
            clearTimeout(p.timer);
            pendingActionPromises.delete(msg.actionId);
            p.resolve(msg);
          }
          session.latestPcResult = msg;
          if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
            session.controllerWs.send(raw.toString());
          }
        } else if (msg.type === 'PC_STATUS_UPDATE' && msg.pcInfo) {
          session.pcInfo = { type: 'pc_host', ...session.pcInfo, ...msg.pcInfo };
        } else if (msg.type === 'PC_PING') {
          if (msg.pcInfo) {
            session.pcInfo = { type: 'pc_host', ...session.pcInfo, ...msg.pcInfo };
          }
          try { ws.send(JSON.stringify({ type: 'PC_PONG', ts: Date.now() })); } catch {}
        }
        return;
      }

      if (clientRole === 'controller') {
        // Controller -> Client / PC
        if (msg.type?.startsWith('PC_') || msg.actionType === 'pc') {
          if (session.pcWs && session.pcWs.readyState === WebSocket.OPEN) {
            session.pcWs.send(raw.toString());
          }
        } else if (session.clientWs && session.clientWs.readyState === WebSocket.OPEN) {
          session.clientWs.send(raw.toString());
        } else {
          ws.send(
            JSON.stringify({
              type: 'client_unavailable',
              message: 'Chrome extension or bridge client is currently disconnected.',
            })
          );
        }
      } else if (clientRole === 'client') {
        // Client -> Controller (e.g. screenshot result, DOM indexed result, action completed)
        if (msg.type === 'tab_status_update' && msg.clientInfo) {
          session.clientInfo = { ...session.clientInfo, ...msg.clientInfo };
        }

        if (msg.type === 'TAB_STATE_UPDATE') {
          if (msg.screenshot) {
            saveScreenshotToFile(msg.screenshot);
          }
          session.latestState = {
            tabTitle: msg.tabTitle,
            tabUrl: msg.tabUrl,
            tabId: msg.tabId,
            screenshot: msg.screenshot,
            interactiveElements: msg.interactiveElements,
            timestamp: Date.now(),
          };
          if (session.clientInfo) {
            session.clientInfo.tabTitle = msg.tabTitle;
            session.clientInfo.tabUrl = msg.tabUrl;
            session.clientInfo.tabId = msg.tabId;
          }
        }

        if (msg.type === 'TABS_LIST_UPDATE' && msg.tabs) {
          if (!session.clientInfo) session.clientInfo = { type: 'chrome_extension' };
          session.clientInfo.tabs = msg.tabs;
        }

        if (msg.type === 'ACTION_RESULT') {
          if (msg.freshState) {
            if (msg.freshState.screenshot) {
              saveScreenshotToFile(msg.freshState.screenshot);
            }
            session.latestState = {
              tabTitle: msg.freshState.tabTitle,
              tabUrl: msg.freshState.tabUrl,
              tabId: msg.freshState.tabId,
              screenshot: msg.freshState.screenshot,
              interactiveElements: msg.freshState.interactiveElements,
              timestamp: Date.now(),
            };
          }
          if (msg.actionId && pendingActionPromises.has(msg.actionId)) {
            const p = pendingActionPromises.get(msg.actionId)!;
            clearTimeout(p.timer);
            pendingActionPromises.delete(msg.actionId);
            p.resolve(msg);
          }
        }

        if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
          session.controllerWs.send(raw.toString());
        }
      }
    } catch (err: any) {
      console.error('WebSocket message parsing error:', err);
    }
  });

  ws.on('close', () => {
    if (attachedSessionId) {
      const session = sessions.get(attachedSessionId);
      if (session) {
        if (clientRole === 'controller' && session.controllerWs === ws) {
          session.controllerWs = undefined;
        } else if (clientRole === 'pc' && session.pcWs === ws) {
          session.pcWs = undefined;
          if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
            session.controllerWs.send(
              JSON.stringify({
                type: 'pc_disconnected',
                sessionId: attachedSessionId,
              })
            );
          }
        } else if (clientRole === 'client' && session.clientWs === ws) {
          session.clientWs = undefined;
          if (session.controllerWs && session.controllerWs.readyState === WebSocket.OPEN) {
            session.controllerWs.send(
              JSON.stringify({
                type: 'client_disconnected',
                sessionId: attachedSessionId,
              })
            );
          }
        }
      }
    }
  });
});

// Vite middleware & Static files
async function start() {
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.use('/public', express.static(path.join(process.cwd(), 'public')));

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server },
        watch: hmrDisabled ? null : undefined,
      },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });

    // Ensure Vite finishes warming up in background and surfaces fatal startup errors
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
      process.exit(1);
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Autonomous AI Browser Studio & Bridge Server listening on port ${PORT}`);
  });
}

start();
