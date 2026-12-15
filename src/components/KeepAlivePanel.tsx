import React, { useState } from 'react';
import type { KeepAliveStatus, SystemMetrics } from '../types/wasbot';
import { Activity, Check, Copy, Play, Power } from 'lucide-react';

interface KeepAlivePanelProps {
  keepAlive: KeepAliveStatus;
  system: SystemMetrics;
  onUpdateConfig: (opts: {
    enabled?: boolean;
    intervalMinutes?: number;
    customTargetUrl?: string;
  }) => Promise<void>;
  onPingNow: () => Promise<void>;
}

export const KeepAlivePanel: React.FC<KeepAlivePanelProps> = ({
  keepAlive,
  system,
  onUpdateConfig,
  onPingNow,
}) => {
  const [intervalMin, setIntervalMin] = useState(keepAlive.intervalMinutes);
  const [customUrl, setCustomUrl] = useState('');
  const [pingBusy, setPingBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedHealth, setCopiedHealth] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.onrender.com';
  const healthEndpoint = `${origin}/health`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onUpdateConfig({
        intervalMinutes: intervalMin,
        customTargetUrl: customUrl,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save keep-alive settings');
    }
  };

  const handlePingNow = async () => {
    setPingBusy(true);
    setErrorMsg(null);
    try {
      await onPingNow();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ping failed');
    } finally {
      setPingBusy(false);
    }
  };

  const copyHealthUrl = () => {
    void navigator.clipboard?.writeText(healthEndpoint);
    setCopiedHealth(true);
    setTimeout(() => setCopiedHealth(false), 1600);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Render Keep-Alive & Anti-Sleep Engine
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Render Free Plan spins down web services after 15 minutes of inactivity. WASBOT.io runs an active HTTP heartbeat every {keepAlive.intervalMinutes} minutes plus a zero-cache <code className="font-mono">/health</code> monitor endpoint.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={pingBusy}
            onClick={() => void handlePingNow()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {pingBusy ? 'Pinging...' : 'Ping Now'}
          </button>
          <button
            type="button"
            onClick={() => void onUpdateConfig({ enabled: !keepAlive.enabled })}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap ${
              keepAlive.enabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {keepAlive.enabled ? 'Scheduler Active' : 'Scheduler Paused'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Scheduler Settings */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-5"
        >
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-500" />
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Anti-Sleep Configuration
            </h2>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <label htmlFor="ka-interval" className="font-medium text-slate-700 dark:text-slate-300">
                Heartbeat Interval
              </label>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {intervalMin} min (under 15m limit)
              </span>
            </div>
            <input
              id="ka-interval"
              type="range"
              min={1}
              max={14}
              value={intervalMin}
              onChange={(e) => setIntervalMin(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
          </div>

          <div>
            <label htmlFor="ka-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Public Service URL Override (optional)
            </label>
            <input
              id="ka-url"
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder={keepAlive.targetUrl}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Defaults automatically to <code className="font-mono">RENDER_EXTERNAL_URL/health</code> on Render.
            </p>
          </div>

          <button
            type="submit"
            className="px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
          >
            Apply Schedule
          </button>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              External Monitor Backup (Recommended for 24/7)
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add this lightweight endpoint to UptimeRobot or cron-job.org (5m interval) so Render wakes immediately even after a platform restart:
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] truncate text-emerald-600 dark:text-emerald-400">
                {healthEndpoint}
              </code>
              <button
                type="button"
                onClick={copyHealthUrl}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 cursor-pointer"
                aria-label="Copy health check URL"
              >
                {copiedHealth ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </form>

        {/* Live Ping History & Storage Footprint */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Heartbeat Log
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Next ping: {keepAlive.nextPingAt ? new Date(keepAlive.nextPingAt).toLocaleTimeString() : 'Paused'}
              </span>
            </div>

            {keepAlive.history.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No pings recorded yet. Click &ldquo;Ping Now&rdquo; to test the endpoint immediately.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">Time</th>
                      <th className="py-2 pr-3 font-medium">Source</th>
                      <th className="py-2 pr-3 font-medium">Result</th>
                      <th className="py-2 text-right font-medium">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 tabular-nums">
                    {keepAlive.history.slice(0, 10).map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                          {new Date(row.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 capitalize">
                          {row.source}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={row.ok ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-red-500 font-medium'}>
                            {row.ok ? `HTTP ${row.status ?? 200}` : row.error || 'Failed'}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">
                          {row.latencyMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Lite Storage & Render Deploy Ready
              </h2>
              <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                RAM: {system.rssMb} MB · Heap: {system.heapUsedMb} MB
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Unlike traditional Levanter builds that bundle heavy C++ native dependencies (sharp, ffmpeg, sqlite3, pm2), WASBOT.io uses pure TypeScript + Baileys (~15 MB footprint) and includes <code className="font-mono">render.yaml</code> out of the box.
            </p>
            <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <div>Build Command: <span className="text-emerald-600 dark:text-emerald-400">npm install &amp;&amp; npm run build</span></div>
              <div>Start Command: <span className="text-emerald-600 dark:text-emerald-400">npm start</span></div>
              <div>Health Check Path: <span className="text-emerald-600 dark:text-emerald-400">/health</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
