import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Copy, RefreshCw } from 'lucide-react';

interface PcInfo {
  hostname?: string;
  os?: string;
  platform?: string;
  safety_mode?: string;
  execution_state?: string;
}

interface PcAgentStatusResponse {
  connected: boolean;
  connectionType?: string;
  pcInfo?: PcInfo | null;
  lastPing?: number | null;
}

export default function App() {
  const [serverUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [status, setStatus] = useState<PcAgentStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [robotImgFailed, setRobotImgFailed] = useState<boolean>(false);

  const isSharedPreview =
    typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('ais-pre-') ||
      window.location.hostname.includes('-pre-'));

  const fetchBridgeStatus = useCallback(async (manual = false) => {
    if (manual) setIsRefreshing(true);
    try {
      const res = await fetch(`/api/pc-agent/status?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: PcAgentStatusResponse = await res.json();
      setStatus(data);
      setHasError(false);
    } catch {
      setHasError(true);
      setStatus(null);
    } finally {
      setIsLoading(false);
      setLastCheckedAt(
        new Date().toLocaleTimeString('he-IL', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
      if (manual) {
        setTimeout(() => setIsRefreshing(false), 180);
      }
    }
  }, []);

  useEffect(() => {
    if (isSharedPreview) {
      setIsLoading(false);
      return;
    }
    fetchBridgeStatus(false);
    const timer = setInterval(() => fetchBridgeStatus(false), 2000);
    return () => clearInterval(timer);
  }, [fetchBridgeStatus, isSharedPreview]);

  const handleCopyUrl = async () => {
    if (!serverUrl) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(serverUrl);
      } else {
        const el = document.createElement('textarea');
        el.value = serverUrl;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.focus();
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const urlNode = document.getElementById('cloud-server-url');
      if (urlNode && window.getSelection) {
        const range = document.createRange();
        range.selectNodeContents(urlNode);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
  };

  if (isSharedPreview) {
    return (
      <div
        className="min-h-screen w-full bg-[#F4F4F5] text-[#18181B] flex flex-col"
        dir="rtl"
      >
        <main className="flex-1 w-full flex flex-col items-center justify-center p-6 sm:p-10 text-center gap-6">
          <div className="w-24 h-24 rounded-3xl bg-white border border-zinc-200/80 shadow-xs flex items-center justify-center overflow-hidden">
            {!robotImgFailed ? (
              <img
                src="/gemini_robot.png"
                alt="Gemini Control"
                referrerPolicy="no-referrer"
                onError={() => setRobotImgFailed(true)}
                className="w-20 h-20 object-contain"
              />
            ) : (
              <Bot size={42} className="text-zinc-700" />
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#18181B]">
            לחץ על רימקס להפעלת ג&apos;ימיני קונטרול
          </h1>
        </main>
      </div>
    );
  }

  const isConnected = Boolean(status?.connected);
  const connectionType = status?.connectionType || 'offline';
  const pcInfo = status?.pcInfo || null;
  const execState = pcInfo?.execution_state || 'running';
  const safetyMode = pcInfo?.safety_mode;

  const transportLabel = (() => {
    if (!isConnected) return 'לא מחובר';
    if (connectionType === 'websocket') return 'WebSocket ישיר';
    if (connectionType === 'http_sync') return 'סנכרון HTTP';
    return 'מחובר';
  })();

  const activityLabel = (() => {
    if (isLoading) return 'בודק חיבור...';
    if (hasError) return 'שגיאה בבדיקת השרת';
    if (!isConnected) return 'ממתין לחיבור מתוכנת הדסקטופ';
    if (execState === 'paused') return 'מושהה זמנית';
    if (execState === 'stopped') return 'עצור';
    return 'פעיל ומוכן';
  })();

  const safetyLabel =
    isConnected && safetyMode
      ? safetyMode === 'safe'
        ? 'מצב בטוח'
        : 'גישה מלאה'
      : '—';

  return (
    <div
      className="min-h-screen w-full bg-[#F4F4F5] text-[#18181B] flex flex-col"
      dir="rtl"
    >
      {/* Full-Width Top Bar matching desktop window chrome */}
      <header className="w-full bg-white border-b border-zinc-200/80">
        <div className="w-full px-6 sm:px-10 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#F4F4F5] border border-zinc-200/80 flex items-center justify-center shrink-0 overflow-hidden">
              {!robotImgFailed ? (
                <img
                  src="/gemini_robot.png"
                  alt="Gemini Control"
                  referrerPolicy="no-referrer"
                  onError={() => setRobotImgFailed(true)}
                  className="w-8 h-8 object-contain"
                />
              ) : (
                <Bot size={20} className="text-zinc-700" />
              )}
            </div>
            <span className="text-lg font-bold tracking-tight text-[#18181B] whitespace-nowrap shrink-0">
              Gemini Control – גשר ענן
            </span>
          </div>

          <button
            type="button"
            onClick={() => fetchBridgeStatus(true)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-200 bg-[#F4F4F5] hover:bg-zinc-200/70 text-xs font-semibold text-[#18181B] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            title="רענן מצב חיבור"
          >
            <RefreshCw
              size={14}
              className={isRefreshing ? 'animate-spin' : ''}
            />
            <span>רענן סטטוס</span>
          </button>
        </div>
      </header>

      {/* Full-Viewport Main Content */}
      <main className="flex-1 w-full px-6 sm:px-10 py-8 flex flex-col gap-6">
        {/* Hero Overview Band */}
        <section className="w-full bg-white border border-zinc-200/80 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="flex items-center gap-5 min-w-0">
            <div className="w-20 h-20 rounded-2xl bg-[#F4F4F5] border border-zinc-200/80 flex items-center justify-center shrink-0 overflow-hidden">
              {!robotImgFailed ? (
                <img
                  src="/gemini_robot.png"
                  alt="Gemini Robot"
                  referrerPolicy="no-referrer"
                  onError={() => setRobotImgFailed(true)}
                  className="w-16 h-16 object-contain"
                />
              ) : (
                <Bot size={36} className="text-zinc-700" />
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#18181B]">
                גשר תקשורת בזמן אמת
              </h1>
              <p className="text-sm sm:text-base text-[#52525B] mt-1">
                שרת תיווך ישיר בין סביבת Google AI Studio לתוכנת הדסקטופ במחשב
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              aria-hidden="true"
              className={`inline-block w-3 h-3 rounded-full shrink-0 ${
                isConnected
                  ? 'bg-[#16A34A] animate-pulse'
                  : hasError
                    ? 'bg-[#DC2626]'
                    : 'bg-[#D97706]'
              }`}
            />
            <span
              className={`text-base font-semibold whitespace-nowrap ${
                isConnected
                  ? 'text-[#15803D]'
                  : hasError
                    ? 'text-[#B91C1C]'
                    : 'text-[#B45309]'
              }`}
            >
              {isLoading
                ? 'בודק חיבור...'
                : isConnected
                  ? 'מחובר לדסקטופ'
                  : 'מנותק — ממתין לדסקטופ'}
            </span>
          </div>
        </section>

        {/* Full-Width 2-Column Live Telemetry Grid */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: WebSocket / Server Connection */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
            <div>
              <div className="text-xs font-medium text-[#71717A] mb-2">
                מצב חיבור השרת / WebSocket מול תוכנת הדסקטופ
              </div>
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${
                    isConnected
                      ? 'bg-[#16A34A] animate-pulse'
                      : hasError
                        ? 'bg-[#DC2626]'
                        : 'bg-[#D97706]'
                  }`}
                />
                <span className="text-lg font-semibold text-[#18181B]">
                  {isLoading
                    ? 'בודק חיבור...'
                    : isConnected
                      ? 'מחובר לתוכנת הדסקטופ'
                      : 'ממתין לחיבור מתוכנת הדסקטופ'}
                </span>
              </div>
            </div>

            <div className="pt-4 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3 text-sm text-[#52525B]">
              <div>
                <span className="text-[#71717A]">ערוץ חיבור: </span>
                <span className="font-semibold text-[#18181B]">{transportLabel}</span>
              </div>
              <div className="font-mono-tabular text-xs text-[#52525B]" dir="ltr">
                {isConnected && pcInfo?.hostname ? pcInfo.hostname : 'No active host'}
              </div>
            </div>
          </div>

          {/* Card 2: Activity & Operational State */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
            <div>
              <div className="text-xs font-medium text-[#71717A] mb-2">
                אינדיקציית פעילות
              </div>
              <div className="text-lg font-semibold text-[#18181B]">
                {activityLabel}
              </div>
            </div>

            <div className="pt-4 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3 text-sm text-[#52525B]">
              <div>
                <span className="text-[#71717A]">מצב הרשאות: </span>
                <span className="font-semibold text-[#18181B]">{safetyLabel}</span>
              </div>
              <div className="font-mono-tabular text-xs text-[#71717A]">
                {lastCheckedAt ? `עודכן ב-${lastCheckedAt}` : '—'}
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Cloud Server URL Section (window.location.origin) */}
        <section className="flex-1 bg-white border border-zinc-200/80 rounded-2xl p-6 sm:p-8 flex flex-col justify-center gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label
                htmlFor="cloud-server-url"
                className="text-base font-semibold text-[#18181B] block"
              >
                כתובת שרת הענן
              </label>
              <p className="text-sm text-[#52525B] mt-0.5">
                כתובת היעד לחיבור מתוכנת הדסקטופ ולזיהוי אוטומטי באשף ה-Remix
              </p>
            </div>
            <span className="text-xs text-[#71717A] font-mono-tabular">
              window.location.origin
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div
              onClick={handleCopyUrl}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCopyUrl();
                }
              }}
              title="לחץ להעתקת כתובת שרת הענן"
              className="flex-1 min-w-0 px-4 py-3.5 rounded-xl bg-[#F4F4F5] border border-zinc-200 hover:border-zinc-300 transition-colors cursor-pointer flex items-center overflow-x-auto"
            >
              <code
                id="cloud-server-url"
                data-cloud-url={serverUrl}
                dir="ltr"
                className="font-mono-tabular text-sm sm:text-base text-[#18181B] whitespace-nowrap select-all w-full text-left"
              >
                {serverUrl}
              </code>
            </div>

            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#18181B] hover:bg-zinc-800 active:scale-[0.99] text-white text-sm font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check size={16} className="text-emerald-400" />
                  <span>הועתק</span>
                </>
              ) : (
                <>
                  <Copy size={16} />
                  <span>העתק כתובת</span>
                </>
              )}
            </button>
          </div>
        </section>
      </main>

      {/* Full-Width Quiet Footer */}
      <footer className="w-full bg-white border-t border-zinc-200/80">
        <div className="w-full px-6 sm:px-10 py-3.5 flex items-center justify-between gap-4 text-xs text-[#71717A]">
          <span>Gemini Control</span>
          <span>חיבור ענן מאובטח בחשבון Google</span>
        </div>
      </footer>
    </div>
  );
}
