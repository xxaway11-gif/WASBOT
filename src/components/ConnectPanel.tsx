import React, { useEffect, useState } from 'react';
import type { CompanionMode, WhatsAppPublicState } from '../types/wasbot';
import { QrCode, Smartphone, Unplug, KeyRound, Copy, Check, RefreshCw, Server } from 'lucide-react';

interface ConnectPanelProps {
  whatsapp: WhatsAppPublicState;
  onConnectQR: (companionMode: CompanionMode) => Promise<void>;
  onConnectPhone: (phone: string, companionMode: CompanionMode) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onUpdateSettings: (opts: { prefix?: string; botMode?: 'public' | 'private'; afkReason?: string | null }) => Promise<void>;
  onExportSession: () => Promise<string>;
  onRestoreSession: (sessionId: string) => Promise<void>;
  onOpenDeployBots?: () => void;
}

export const ConnectPanel: React.FC<ConnectPanelProps> = ({
  whatsapp,
  onConnectQR,
  onConnectPhone,
  onDisconnect,
  onUpdateSettings,
  onExportSession,
  onRestoreSession,
  onOpenDeployBots,
}) => {
  const [method, setMethod] = useState<'qr' | 'phone' | 'session'>('qr');
  const [companionMode, setCompanionMode] = useState<CompanionMode>('android');
  const [phoneInput, setPhoneInput] = useState('');
  const [sessionInput, setSessionInput] = useState('');
  const [exportedSession, setExportedSession] = useState<string | null>(null);
  const [prefixInput, setPrefixInput] = useState(whatsapp.prefix);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setPrefixInput(whatsapp.prefix);
  }, [whatsapp.prefix]);

  const handleStartQR = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConnectQR(companionMode);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate QR code');
    } finally {
      setBusy(false);
    }
  };

  const handleStartPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConnectPhone(phoneInput, companionMode);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to request pairing code');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setErrorMsg(null);
    try {
      const id = await onExportSession();
      setExportedSession(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not export session');
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await onRestoreSession(sessionInput);
      setSessionInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid session ID');
    } finally {
      setBusy(false);
    }
  };

  const copyPairingCode = (val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            WhatsApp Multi-Device Link
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Connect directly using a live Baileys QR code, an 8-digit phone pairing code, or a portable Levanter-style Session ID.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenDeployBots && (
            <button
              type="button"
              onClick={onOpenDeployBots}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Server className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Deploy Another Bot
            </button>
          )}
          {whatsapp.connectionState === 'connected' && (
            <button
              type="button"
              onClick={() => void onDisconnect()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Unplug className="w-4 h-4" />
              Unlink Device
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Pairing Panel */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-5">
          {/* Segmented Method Tabs */}
          <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 self-start">
            <button
              type="button"
              onClick={() => setMethod('qr')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                method === 'qr'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              QR Code
            </button>
            <button
              type="button"
              onClick={() => setMethod('phone')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                method === 'phone'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Phone Number
            </button>
            <button
              type="button"
              onClick={() => setMethod('session')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                method === 'session'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Session ID
            </button>
          </div>

          {(errorMsg || whatsapp.lastError) && (
            <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300 flex flex-col gap-2.5">
              <span>{errorMsg || whatsapp.lastError}</span>
              {method === 'phone' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setMethod('qr');
                      if (!whatsapp.qrDataUrl) void handleStartQR();
                    }}
                    className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    Switch to QR Code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setMethod('session');
                    }}
                    className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-slate-800 dark:text-slate-200 font-semibold cursor-pointer"
                  >
                    Use Session ID
                  </button>
                </div>
              )}
            </div>
          )}

          {whatsapp.connectionState !== 'connected' && (method === 'qr' || method === 'phone') && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
              <div className="text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Device Profile
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {companionMode === 'android'
                    ? 'Android Companion (Levanter .vv profile — full View-Once keys).'
                    : companionMode === 'smb_android'
                    ? 'WhatsApp Business Android Companion (for WA Business .vv).'
                    : 'Ubuntu (Chrome) — fallback if Android is blocked (WhatsApp strips .vv keys).'}
                </div>
              </div>
              <div className="inline-flex flex-wrap p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCompanionMode('android')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    companionMode === 'android'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Android (.vv)
                </button>
                <button
                  type="button"
                  onClick={() => setCompanionMode('smb_android')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    companionMode === 'smb_android'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  WA Business
                </button>
                <button
                  type="button"
                  onClick={() => setCompanionMode('web')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    companionMode === 'web'
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Ubuntu (Chrome)
                </button>
              </div>
            </div>
          )}

          {whatsapp.connectionState === 'connected' ? (
            <div className="p-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Active WhatsApp Session
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-200">
                  {whatsapp.companionMode === 'smb_android'
                    ? 'WA Business (Android)'
                    : whatsapp.companionMode === 'android'
                    ? 'Android Companion'
                    : 'Ubuntu (Chrome)'}
                  {whatsapp.linkedPlatform ? ` · ${whatsapp.linkedPlatform}` : ''}
                </span>
              </div>
              <div className="text-xl font-display font-bold text-slate-900 dark:text-white">
                {whatsapp.userName || 'Linked Account'}
              </div>
              <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                JID: {whatsapp.userJid || 'Authenticated'}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Incoming messages matching prefix <code className="font-mono font-bold">{whatsapp.prefix}</code> are routed live to your enabled plugins, 108 games, and Gemini AI.
              </p>
            </div>
          ) : method === 'qr' ? (
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <div className="w-56 h-56 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center p-3 shrink-0">
                {whatsapp.qrDataUrl ? (
                  <img src={whatsapp.qrDataUrl} alt="WhatsApp Link QR Code" className="w-full h-full object-contain" />
                ) : whatsapp.connectionState === 'connecting' ? (
                  <div className="flex flex-col items-center gap-2 text-slate-500 text-xs text-center">
                    <RefreshCw className="w-5 h-5 animate-spin text-emerald-600" />
                    <span>Handshaking with WhatsApp Web...</span>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 text-center px-4">
                    Click Generate QR to initialize a live multi-device session.
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  Scan with WhatsApp
                </h3>
                <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
                  <li>Open WhatsApp on your phone.</li>
                  <li>Go to Settings or Menu then Linked Devices.</li>
                  <li>Tap Link a Device and point your camera here.</li>
                </ol>
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStartQR()}
                    className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {whatsapp.qrDataUrl ? 'Refresh QR Code' : 'Generate QR Code'}
                  </button>
                </div>
              </div>
            </div>
          ) : method === 'phone' ? (
            <form onSubmit={handleStartPhone} className="flex flex-col gap-4">
              <div>
                <label htmlFor="wa-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Phone Number with Country Code (digits only, no +)
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="wa-phone"
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="e.g. 15551234567 or 447911123456"
                    className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {busy || whatsapp.connectionState === 'connecting' ? 'Requesting...' : 'Get Pairing Code'}
                  </button>
                </div>
              </div>

              {whatsapp.pairingCode && (
                <div className="p-5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      Enter this 8-character code in WhatsApp -&gt; Link with phone number
                    </div>
                    <div className="text-3xl font-mono font-bold tracking-widest text-slate-900 dark:text-white mt-1 tabular-nums">
                      {whatsapp.pairingCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyPairingCode(whatsapp.pairingCode!)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Copied' : 'Copy Code'}
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400">
                On your phone: Linked Devices -&gt; Link a Device -&gt; Tap &ldquo;Link with phone number instead&rdquo; at the bottom. If WhatsApp rate-limits phone pairing on your server IP, use the QR Code tab instead.
              </p>
            </form>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-slate-700 dark:text-slate-200 flex flex-col gap-1.5">
                <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                  {whatsapp.envSessionConfigured
                    ? 'Auto-Sync Enabled (SESSION_ID detected in Environment)'
                    : 'Zero-Reconnect Updates on Render (One-Time Setup)'}
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {whatsapp.envSessionConfigured
                    ? 'Every future code update or Render redeploy will automatically reconnect WhatsApp using your saved SESSION_ID without scanning QR again.'
                    : 'Pair WhatsApp once, export your SESSION_ID below (or send .session in WhatsApp), and add it as SESSION_ID in your Render Environment Variables. Every future update will auto-reconnect automatically.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Portable Session ID (Render Auto-Sync)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Export your linked credentials as a compact string for Render Environment <code className="font-mono">SESSION_ID</code> or manual restore.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Export Session ID
                </button>
              </div>

              {exportedSession && (
                <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <code className="text-xs font-mono truncate text-emerald-600 dark:text-emerald-400">
                    {exportedSession}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyPairingCode(exportedSession)}
                    className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 text-xs font-medium shrink-0 cursor-pointer"
                  >
                    {copiedCode ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              <form onSubmit={handleRestore} className="flex flex-col gap-2">
                <label htmlFor="session-restore" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Restore from Session ID
                </label>
                <div className="flex gap-2">
                  <input
                    id="session-restore"
                    type="text"
                    value={sessionInput}
                    onChange={(e) => setSessionInput(e.target.value)}
                    placeholder="Paste WASBOT2~... or WASBOT~... string"
                    className="flex-1 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={busy || !sessionInput.trim()}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Restore
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Right: Bot Configuration & Live Feed */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4">
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Bot Configuration
            </h2>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="bot-prefix" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Command Prefix
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="bot-prefix"
                    type="text"
                    maxLength={2}
                    value={prefixInput}
                    onChange={(e) => setPrefixInput(e.target.value)}
                    className="w-16 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm text-center"
                  />
                  <button
                    type="button"
                    onClick={() => void onUpdateSettings({ prefix: prefixInput })}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>

              <div>
                <div className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Access Mode
                </div>
                <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => void onUpdateSettings({ botMode: 'public' })}
                    className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                      whatsapp.botMode === 'public'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => void onUpdateSettings({ botMode: 'private' })}
                    className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                      whatsapp.botMode === 'private'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Private
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-3 flex-1">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Session Activity Feed
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">{whatsapp.logs.length} events</span>
            </div>
            <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
              {whatsapp.logs.map((log) => (
                <div
                  key={log.id}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
                    <span>{log.direction.toUpperCase()} · {log.sender}</span>
                    <span className="tabular-nums">{new Date(log.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <div className="text-slate-800 dark:text-slate-200 mt-1 whitespace-pre-wrap break-words">
                    {log.text}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
