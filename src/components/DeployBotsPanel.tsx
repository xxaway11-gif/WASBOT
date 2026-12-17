import React, { useMemo, useState } from 'react';
import type {
  BotTemplateType,
  CompanionMode,
  FleetBotPublicState,
} from '../types/wasbot';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  KeyRound,
  Loader2,
  Play,
  QrCode,
  Search,
  Server,
  Smartphone,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';

interface DeployBotsPanelProps {
  bots: FleetBotPublicState[];
  onDeployBot: (input: {
    name: string;
    template: BotTemplateType;
    sessionId: string;
    prefix: string;
    botMode: 'public' | 'private';
    companionMode: CompanionMode;
    geminiAutoReply: boolean;
    geminiSystemPrompt: string;
  }) => Promise<FleetBotPublicState>;
  onStartBot: (id: string) => Promise<void>;
  onStopBot: (id: string) => Promise<void>;
  onConnectBotQR: (id: string, companionMode?: CompanionMode) => Promise<void>;
  onConnectBotPhone: (id: string, phoneNumber: string, companionMode?: CompanionMode) => Promise<void>;
  onRestoreBotSession: (id: string, sessionId: string) => Promise<void>;
  onExportBotSession: (id: string) => Promise<string>;
  onUpdateBotSettings: (
    id: string,
    opts: {
      prefix?: string;
      botMode?: 'public' | 'private';
      companionMode?: CompanionMode;
      geminiAutoReply?: boolean;
    }
  ) => Promise<void>;
  onRunBotCommand: (id: string, command: string) => Promise<string>;
  onDeleteBot: (id: string) => Promise<void>;
}

const TEMPLATE_OPTIONS: Array<{
  id: BotTemplateType;
  label: string;
  detail: string;
}> = [
  {
    id: 'levanter',
    label: 'Levanter Bot',
    detail: 'Compatible with LEVANTER~ / levanter_ / base64 multi-file session IDs, .vv unlock & media tools.',
  },
  {
    id: 'wasbot',
    label: 'WASBOT Standard',
    detail: 'Full WASBOT2~ / WASBOT~ session engine with 1,100+ commands, 108 games & web task browser.',
  },
  {
    id: 'custom',
    label: 'Custom Session Bot',
    detail: 'Isolated multi-device instance for your own persona, custom prefix & dedicated WhatsApp number.',
  },
];

function formatConnectionLabel(state: FleetBotPublicState['connectionState']): string {
  switch (state) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Connecting';
    case 'qr':
      return 'Awaiting QR Scan';
    case 'pairing_code':
      return 'Awaiting Pair Code';
    case 'error':
      return 'Error';
    default:
      return 'Stopped';
  }
}

export const DeployBotsPanel: React.FC<DeployBotsPanelProps> = ({
  bots,
  onDeployBot,
  onStartBot,
  onStopBot,
  onConnectBotQR,
  onConnectBotPhone,
  onRestoreBotSession,
  onExportBotSession,
  onUpdateBotSettings,
  onRunBotCommand,
  onDeleteBot,
}) => {
  const [name, setName] = useState('');
  const [template, setTemplate] = useState<BotTemplateType>('levanter');
  const [sessionId, setSessionId] = useState('');
  const [prefix, setPrefix] = useState('.');
  const [botMode, setBotMode] = useState<'public' | 'private'>('private');
  const [companionMode, setCompanionMode] = useState<CompanionMode>('android');
  const [geminiAutoReply, setGeminiAutoReply] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('');

  const [deployBusy, setDeployBusy] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [deployNotice, setDeployNotice] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'connected' | 'stopped'>('all');
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);

  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [restoreInput, setRestoreInput] = useState('');
  const [exportedSession, setExportedSession] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [cmdInput, setCmdInput] = useState('.example.com use (pricing) and (support) to check plans');
  const [cmdReply, setCmdReply] = useState<string | null>(null);

  const connectedCount = useMemo(
    () => bots.filter((b) => b.connectionState === 'connected').length,
    [bots]
  );

  const filteredBots = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return bots.filter((b) => {
      if (statusFilter === 'connected' && b.connectionState !== 'connected') return false;
      if (statusFilter === 'stopped' && b.connectionState !== 'disconnected') return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.template.toLowerCase().includes(q) ||
        (b.userJid || '').toLowerCase().includes(q)
      );
    });
  }, [bots, searchTerm, statusFilter]);

  const activeBot = useMemo(() => {
    if (selectedBotId) {
      const hit = bots.find((b) => b.id === selectedBotId);
      if (hit) return hit;
    }
    return filteredBots[0] || bots[0] || null;
  }, [bots, filteredBots, selectedBotId]);

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleDeploySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeployBusy(true);
    setDeployError(null);
    setDeployNotice(null);
    try {
      const created = await onDeployBot({
        name: name.trim() || `${template === 'levanter' ? 'Levanter' : template === 'wasbot' ? 'WASBOT' : 'Custom'} Bot ${bots.length + 1}`,
        template,
        sessionId: sessionId.trim(),
        prefix: prefix.trim() || '.',
        botMode,
        companionMode,
        geminiAutoReply,
        geminiSystemPrompt: systemPrompt.trim(),
      });
      setSelectedBotId(created.id);
      setName('');
      setSessionId('');
      setSystemPrompt('');
      setDeployNotice(
        created.sessionAvailable
          ? `Deployed "${created.name}" and started Session ID connection.`
          : `Deployed "${created.name}". Pair via QR Code, Phone Code, or paste a Session ID below.`
      );
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Unable to deploy bot');
    } finally {
      setDeployBusy(false);
    }
  };

  const runBotAction = async (botId: string, fn: () => Promise<void>) => {
    setActionBusyId(botId);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white text-balance">
            Deploy Bot Fleet
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-2xl">
            Host additional Levanter, WASBOT, or custom multi-device bots directly using a Session ID or live QR/Phone link.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            Deployed <strong className="text-slate-900 dark:text-white font-semibold">{bots.length}</strong> / 12
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Live <strong className="text-emerald-600 dark:text-emerald-400 font-semibold">{connectedCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>Isolated Session Storage</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Deploy New Bot Form */}
        <form
          onSubmit={(e) => void handleDeploySubmit(e)}
          className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Deploy Bot Instance
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Multi-Device</span>
          </div>

          {/* Template Selector */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Bot Runtime Template
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {TEMPLATE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTemplate(opt.id)}
                  className={`px-2.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap truncate ${
                    template === opt.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label.replace(' Bot', '').replace(' Session', '')}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {TEMPLATE_OPTIONS.find((t) => t.id === template)?.detail}
            </p>
          </div>

          <div>
            <label htmlFor="fleet-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Bot Name
            </label>
            <input
              id="fleet-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Levanter Main or Shop Assistant"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label htmlFor="fleet-session" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Session ID (Optional — paste to auto-connect immediately)
            </label>
            <textarea
              id="fleet-session"
              rows={3}
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              placeholder="Paste LEVANTER~..., levanter_..., WASBOT2~..., base64 creds JSON, or raw gist/paste URL"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fleet-prefix" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Prefix
              </label>
              <input
                id="fleet-prefix"
                type="text"
                maxLength={2}
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <div className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Access Mode
              </div>
              <div className="inline-flex w-full p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setBotMode('private')}
                  className={`flex-1 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    botMode === 'private'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Private
                </button>
                <button
                  type="button"
                  onClick={() => setBotMode('public')}
                  className={`flex-1 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    botMode === 'public'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Public
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Linked Device Profile
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCompanionMode('android')}
                className={`py-1.5 px-2 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  companionMode === 'android'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Android (.vv)
              </button>
              <button
                type="button"
                onClick={() => setCompanionMode('smb_android')}
                className={`py-1.5 px-2 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  companionMode === 'smb_android'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                WA Business
              </button>
              <button
                type="button"
                onClick={() => setCompanionMode('web')}
                className={`py-1.5 px-2 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  companionMode === 'web'
                    ? 'bg-slate-900 dark:bg-slate-700 text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Ubuntu Chrome
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="fleet-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Custom AI Role / Instructions (Optional)
            </label>
            <input
              id="fleet-prompt"
              type="text"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Default Levanter + Web Task assistant"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <label className="flex items-center justify-between gap-3 py-1 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
            <span>Enable Gemini AI auto-reply on non-command DMs</span>
            <input
              type="checkbox"
              checked={geminiAutoReply}
              onChange={(e) => setGeminiAutoReply(e.target.checked)}
              className="w-4 h-4 accent-emerald-600"
            />
          </label>

          {deployError && (
            <div className="p-3.5 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-700 dark:text-red-300 flex flex-col gap-2.5">
              <div>{deployError.replace(/^\[REMOTE_LOOKUP_SESSION\]\s*/i, '')}</div>
              {deployError.includes('[REMOTE_LOOKUP_SESSION]') && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={deployBusy}
                    onClick={() => {
                      void (async () => {
                        setDeployBusy(true);
                        setDeployError(null);
                        try {
                          const created = await onDeployBot({
                            name: name.trim() || `${template === 'levanter' ? 'Levanter' : template === 'wasbot' ? 'WASBOT' : 'Custom'} Bot ${bots.length + 1}`,
                            template,
                            sessionId: '',
                            prefix: prefix.trim() || '.',
                            botMode,
                            companionMode,
                            geminiAutoReply,
                            geminiSystemPrompt: systemPrompt.trim(),
                          });
                          setSelectedBotId(created.id);
                          setName('');
                          setSessionId('');
                          setSystemPrompt('');
                          setDeployNotice(`Deployed "${created.name}". Generating live QR code on the right...`);
                          await onConnectBotQR(created.id, companionMode);
                        } catch (err) {
                          setDeployError(err instanceof Error ? err.message : 'Unable to deploy bot');
                        } finally {
                          setDeployBusy(false);
                        }
                      })();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Deploy & Link via QR Code
                  </button>
                  <button
                    type="button"
                    disabled={deployBusy}
                    onClick={() => {
                      void (async () => {
                        setDeployBusy(true);
                        setDeployError(null);
                        try {
                          const created = await onDeployBot({
                            name: name.trim() || `${template === 'levanter' ? 'Levanter' : template === 'wasbot' ? 'WASBOT' : 'Custom'} Bot ${bots.length + 1}`,
                            template,
                            sessionId: '',
                            prefix: prefix.trim() || '.',
                            botMode,
                            companionMode,
                            geminiAutoReply,
                            geminiSystemPrompt: systemPrompt.trim(),
                          });
                          setSelectedBotId(created.id);
                          setName('');
                          setSessionId('');
                          setSystemPrompt('');
                          setDeployNotice(`Deployed "${created.name}". Enter your phone number on the right and click Pair Code.`);
                        } catch (err) {
                          setDeployError(err instanceof Error ? err.message : 'Unable to deploy bot');
                        } finally {
                          setDeployBusy(false);
                        }
                      })();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-emerald-500 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Deploy & Pair by Phone
                  </button>
                </div>
              )}
            </div>
          )}

          {deployNotice && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
              {deployNotice}
            </div>
          )}

          <button
            type="submit"
            disabled={deployBusy}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {deployBusy ? 'Deploying Bot...' : 'Deploy Bot'}
          </button>
        </form>

        {/* Right: Deployed Bot Fleet Table & Live Console */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Hosted Bots
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter bots..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white w-36"
                  />
                </div>

                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  {(['all', 'connected', 'stopped'] as const).map((flt) => (
                    <button
                      key={flt}
                      type="button"
                      onClick={() => setStatusFilter(flt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize cursor-pointer whitespace-nowrap ${
                        statusFilter === flt
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {flt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredBots.length === 0 ? (
              <div className="py-10 text-center border-t border-slate-200 dark:border-slate-800 flex flex-col items-center gap-2">
                <Server className="w-6 h-6 text-slate-400" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {bots.length === 0 ? 'No secondary bots deployed yet' : 'No bots match that filter'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                  {bots.length === 0
                    ? 'Paste a Levanter or WASBOT Session ID in the form on the left to spin up another WhatsApp bot alongside your main session.'
                    : 'Try clearing the search query or switching the status filter to All.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                {filteredBots.map((bot) => {
                  const isSelected = activeBot?.id === bot.id;
                  const stateColor =
                    bot.connectionState === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : bot.connectionState === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400';
                  return (
                    <div
                      key={bot.id}
                      onClick={() => setSelectedBotId(bot.id)}
                      className={`py-3 px-2 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-slate-50 dark:bg-slate-950/70'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-950/40'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {bot.name}
                          </span>
                          <span className={`text-xs font-semibold ${stateColor}`}>
                            {formatConnectionLabel(bot.connectionState)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
                          <span className="capitalize">{bot.template}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">Prefix {bot.prefix}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{bot.botMode}</span>
                          {bot.userJid && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono truncate max-w-[180px]">{bot.userJid}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {bot.connectionState === 'disconnected' || bot.connectionState === 'error' ? (
                          <button
                            type="button"
                            disabled={actionBusyId === bot.id}
                            onClick={() => void runBotAction(bot.id, () => onStartBot(bot.id))}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Play className="w-3 h-3" />
                            Start
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={actionBusyId === bot.id}
                            onClick={() => void runBotAction(bot.id, () => onStopBot(bot.id))}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <Square className="w-3 h-3" />
                            Stop
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={actionBusyId === bot.id}
                          onClick={() => void runBotAction(bot.id, () => onDeleteBot(bot.id))}
                          aria-label={`Delete ${bot.name}`}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {activeBot && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                    {activeBot.name}
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                    <span>{formatConnectionLabel(activeBot.connectionState)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{activeBot.template} Runtime</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeBot.sessionAvailable ? 'Session Saved' : 'Needs Pairing'}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={actionBusyId === activeBot.id}
                    onClick={() =>
                      void runBotAction(activeBot.id, async () => {
                        const sid = await onExportBotSession(activeBot.id);
                        setExportedSession(sid);
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Export Session ID
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runBotAction(activeBot.id, () =>
                        onUpdateBotSettings(activeBot.id, {
                          botMode: activeBot.botMode === 'public' ? 'private' : 'public',
                        })
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Switch to {activeBot.botMode === 'public' ? 'Private' : 'Public'}
                  </button>
                </div>
              </div>

              {(actionError || activeBot.lastError) && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
                  {(actionError || activeBot.lastError || '').replace(/^\[REMOTE_LOOKUP_SESSION\]\s*/i, '')}
                </div>
              )}

              {activeBot.activeTasks && activeBot.activeTasks.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      Live Working Tasks
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {activeBot.activeTasks.length} active
                    </span>
                  </div>
                  <div className="flex flex-col gap-3">
                    {activeBot.activeTasks.map((task) => (
                      <div
                        key={task.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {task.title}
                          </span>
                          <span
                            className={`font-medium shrink-0 ${
                              task.status === 'done'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : task.status === 'error'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {task.status === 'done'
                              ? 'Completed'
                              : task.status === 'error'
                              ? 'Error'
                              : 'Working'}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {task.steps.map((step, sIdx) => (
                            <div key={`${task.id}-${sIdx}`} className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0 text-slate-700 dark:text-slate-300">
                                {step.status === 'done' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : step.status === 'running' ? (
                                  <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin shrink-0" />
                                ) : step.status === 'error' ? (
                                  <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                                ) : (
                                  <Circle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                )}
                                <span className="truncate">{step.label}</span>
                              </div>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 capitalize">
                                {step.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {exportedSession && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <code className="text-xs font-mono truncate text-emerald-600 dark:text-emerald-400">
                    {exportedSession}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy('exported-session', exportedSession)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    {copiedKey === 'exported-session' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === 'exported-session' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              {/* Link / Session Management if disconnected or pairing */}
              {activeBot.connectionState !== 'connected' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Link via QR or Phone Code
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void runBotAction(activeBot.id, () =>
                            onConnectBotQR(activeBot.id, activeBot.companionMode)
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <QrCode className="w-3 h-3" />
                        Generate QR
                      </button>
                    </div>

                    {activeBot.qrDataUrl && (
                      <div className="w-40 h-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-2">
                        <img
                          src={activeBot.qrDataUrl}
                          alt={`${activeBot.name} QR code`}
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}

                    {activeBot.pairingCode && (
                      <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-lg tracking-widest tabular-nums text-slate-900 dark:text-white">
                          {activeBot.pairingCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy('fleet-pair', activeBot.pairingCode!)}
                          className="px-2 py-1 rounded bg-white dark:bg-slate-800 text-xs font-medium cursor-pointer"
                        >
                          {copiedKey === 'fleet-pair' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="Phone w/ country code"
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={!phoneInput.trim() || actionBusyId === activeBot.id}
                        onClick={() =>
                          void runBotAction(activeBot.id, async () => {
                            await onConnectBotPhone(activeBot.id, phoneInput, activeBot.companionMode);
                            setPhoneInput('');
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        Pair Code
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <label htmlFor="bot-restore-sid" className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Swap / Restore Session ID
                    </label>
                    <textarea
                      id="bot-restore-sid"
                      rows={3}
                      value={restoreInput}
                      onChange={(e) => setRestoreInput(e.target.value)}
                      placeholder="Paste LEVANTER~..., levanter_..., or WASBOT2~... Session ID"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs"
                    />
                    <button
                      type="button"
                      disabled={!restoreInput.trim() || actionBusyId === activeBot.id}
                      onClick={() =>
                        void runBotAction(activeBot.id, async () => {
                          await onRestoreBotSession(activeBot.id, restoreInput);
                          setRestoreInput('');
                        })
                      }
                      className="self-start px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      Boot Session ID
                    </button>
                  </div>
                </div>
              )}

              {/* Command & Web-Task Tester for this Bot */}
              <div className="flex flex-col gap-2.5 border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Terminal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Test Bot Command or Web Task</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cmdInput}
                    onChange={(e) => setCmdInput(e.target.value)}
                    placeholder=".menu, .vv, or .example.com use (input1) and (input2) to ..."
                    className="flex-1 min-w-0 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={!cmdInput.trim() || actionBusyId === activeBot.id}
                    onClick={() =>
                      void runBotAction(activeBot.id, async () => {
                        const out = await onRunBotCommand(activeBot.id, cmdInput);
                        setCmdReply(out);
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Run
                  </button>
                </div>
                {cmdReply && (
                  <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-56 overflow-y-auto font-mono">
                    {cmdReply}
                  </pre>
                )}
              </div>

              {/* Recent Logs */}
              <div className="flex flex-col gap-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Bot Activity</span>
                  <span className="text-slate-500 tabular-nums">{activeBot.logs.length} events</span>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {activeBot.logs.map((log) => (
                    <div
                      key={log.id}
                      className="text-xs py-1.5 px-2.5 rounded bg-slate-50 dark:bg-slate-950 flex items-baseline justify-between gap-3"
                    >
                      <span className="text-slate-700 dark:text-slate-300 truncate">
                        <strong className="font-mono text-[11px] text-slate-500 mr-1.5">
                          {log.direction.toUpperCase()}
                        </strong>
                        {log.text}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
