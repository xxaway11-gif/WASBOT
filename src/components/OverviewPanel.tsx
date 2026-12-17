import React, { useMemo, useRef, useState } from 'react';
import type {
  ActiveTab,
  KeepAliveStatus,
  SystemMetrics,
  UserAccount,
  WhatsAppPublicState,
} from '../types/wasbot';
import { ALL_CAPABILITIES, CAPABILITY_CATEGORIES } from '../../shared/levanterCatalog';
import { GAMES_CATALOG } from '../../shared/gamesCatalog';
import { AlertCircle, CheckCircle2, Circle, Loader2, Plus, Search, Send, Terminal, Trash2 } from 'lucide-react';

interface OverviewPanelProps {
  currentUser: UserAccount;
  whatsapp: WhatsAppPublicState;
  keepAlive: KeepAliveStatus;
  system: SystemMetrics;
  onNavigate: (tab: ActiveTab) => void;
  onTogglePlugin: (id: string) => void;
  onRunCommand: (cmd: string) => Promise<string>;
  onSaveCustomCommand: (input: {
    trigger: string;
    response: string;
    mode: 'static' | 'ai';
    description: string;
  }) => Promise<void>;
  onDeleteCustomCommand: (trigger: string) => Promise<void>;
}

const SUGGESTED_COMMANDS = [
  'games',
  'miner',
  'aircraft',
  'random',
  'autogen',
  'mp snake',
  'clearchat',
  'offline on',
  'antivv',
  'antivvoicenote',
  'antivvideo',
  'antirestordeletedvoicenote',
  'antirestordeletedvideo',
  'antirestordeletedchatsticker',
  'antiunblockself',
  'anticannotblockme',
  'antusercannotblockme',
  'antoldchatsync',
  'antnewchatsync',
  'antsyncandrestorallchatold&new',
  'antrestoralldeletedchatandsync',
  'vv',
  'viewdelettext',
  'restoredelettext',
  'alive',
  'menu',
  'enter',
];

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  currentUser,
  whatsapp,
  keepAlive,
  system,
  onNavigate,
  onTogglePlugin,
  onRunCommand,
  onSaveCustomCommand,
  onDeleteCustomCommand,
}) => {
  const [cmdInput, setCmdInput] = useState('');
  const [cmdFocused, setCmdFocused] = useState(false);
  const [cmdBusy, setCmdBusy] = useState(false);
  const [lastReply, setLastReply] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [rightTab, setRightTab] = useState<'plugins' | 'commands' | 'custom'>('commands');
  const [cmdSearch, setCmdSearch] = useState('');
  const [cmdCategory, setCmdCategory] = useState<string>('All');

  // Add Custom Command state
  const [customTrigger, setCustomTrigger] = useState('');
  const [customMode, setCustomMode] = useState<'static' | 'ai'>('static');
  const [customResponse, setCustomResponse] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customBusy, setCustomBusy] = useState(false);
  const [customFeedback, setCustomFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const customSectionRef = useRef<HTMLDivElement | null>(null);

  const activePlugins = whatsapp.plugins.filter((p) => p.enabled).length;

  const liveSuggestions = useMemo(() => {
    const raw = cmdInput.trim().replace(/^[.!/#]+/, '').toLowerCase();
    const customMatches = whatsapp.customCommands
      .filter((c) => !raw || c.trigger.toLowerCase().includes(raw) || c.description.toLowerCase().includes(raw))
      .map((c) => ({
        cmd: c.trigger,
        usage: c.trigger,
        description: c.description,
      }));
    const builtinMatches = ALL_CAPABILITIES.filter((c) => {
      if (!raw) {
        return SUGGESTED_COMMANDS.includes(c.cmd);
      }
      return (
        c.cmd.toLowerCase().includes(raw) ||
        c.aliases.some((a) => a.toLowerCase().includes(raw)) ||
        c.description.toLowerCase().includes(raw)
      );
    }).map((c) => ({
      cmd: c.cmd,
      usage: c.usage,
      description: c.description,
    }));
    const merged = [...customMatches, ...builtinMatches];
    const seen = new Set<string>();
    return merged.filter((item) => {
      if (seen.has(item.cmd)) return false;
      seen.add(item.cmd);
      return true;
    }).slice(0, 8);
  }, [cmdInput, whatsapp.customCommands]);

  const filteredCapabilities = useMemo(() => {
    const q = cmdSearch.trim().toLowerCase();
    return ALL_CAPABILITIES.filter((c) => {
      const catOk = cmdCategory === 'All' || c.category === cmdCategory;
      const qOk =
        !q ||
        c.cmd.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.toLowerCase().includes(q));
      return catOk && qOk;
    }).slice(0, 60);
  }, [cmdCategory, cmdSearch]);

  const submitCommand = async (raw?: string) => {
    const text = (raw ?? cmdInput).trim();
    if (!text || cmdBusy) return;
    setCmdBusy(true);
    setCmdFocused(false);
    setCmdInput('');
    try {
      const reply = await onRunCommand(text);
      setLastReply(reply);
    } catch (err) {
      setLastReply(err instanceof Error ? err.message : 'Command execution failed');
    } finally {
      setCmdBusy(false);
    }
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customBusy) return;
    setCustomBusy(true);
    setCustomFeedback(null);
    try {
      await onSaveCustomCommand({
        trigger: customTrigger,
        response: customResponse,
        mode: customMode,
        description: customDesc,
      });
      const cleanTrig = customTrigger.trim().replace(/^[.!/#]+/, '').toLowerCase();
      setCustomFeedback({
        ok: true,
        text: `Saved ${whatsapp.prefix}${cleanTrig} — ready in WhatsApp and Command Tester.`,
      });
      setCustomTrigger('');
      setCustomResponse('');
      setCustomDesc('');
    } catch (err) {
      setCustomFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to save command',
      });
    } finally {
      setCustomBusy(false);
    }
  };

  const openCustomBuilder = () => {
    setRightTab('custom');
    customSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-3">
            <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Signed in as {currentUser.displayName} · {ALL_CAPABILITIES.length.toLocaleString()}+ Commands Ready
            </div>
            <h1 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Lightweight WhatsApp automation, {GAMES_CATALOG.length} games, and Gemini AI in one hub.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Link any WhatsApp account via QR scan or 8-digit phone pairing code, add custom commands on the fly, and run over {ALL_CAPABILITIES.length.toLocaleString()} Levanter commands, 3D games, and Gemini AI tools.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('connect')}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Connect WhatsApp
            </button>
            <button
              type="button"
              onClick={openCustomBuilder}
              className="px-5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4 text-emerald-500" />
              Add Custom Command
            </button>
            <button
              type="button"
              onClick={() => onNavigate('games')}
              className="px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              Open {GAMES_CATALOG.length}-Game Arcade
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-slate-900">
          {!imgFailed ? (
            <img
              src="/src/assets/images/wasbot_hero_hub_1797326182331.jpg"
              alt="WASBOT.io messaging server hub architecture"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 to-emerald-950 p-6">
              <span className="font-display font-bold text-2xl text-emerald-400">WASBOT.io Core</span>
            </div>
          )}
        </div>
      </section>

      {/* 4-Column Real Metric Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">WhatsApp Session</div>
          <div className="mt-1.5 text-xl font-display font-bold text-slate-900 dark:text-white capitalize">
            {whatsapp.connectionState.replace('_', ' ')}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {whatsapp.userName ? whatsapp.userName : 'QR or phone code ready'}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Keep-Alive Guard</div>
          <div className="mt-1.5 text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
            {keepAlive.enabled ? `Every ${keepAlive.intervalMinutes}m` : 'Paused'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {keepAlive.successPings}/{keepAlive.totalPings} pings OK
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Bot Capabilities</div>
          <div className="mt-1.5 text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
            {ALL_CAPABILITIES.length.toLocaleString()}+
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Includes {system.gamesCount} playable games
          </div>
        </div>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Runtime Footprint</div>
          <div className="mt-1.5 text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
            {system.rssMb} MB RAM
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {activePlugins}/{whatsapp.plugins.length} plugins active
          </div>
        </div>
      </section>

      {/* Live Command Sandbox & 1,000+ Command Directory / Plugins */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-500" />
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                Bot Command Tester
              </h2>
            </div>
            <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
              Auto-Sync · {whatsapp.prefix}
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tap any suggested command below or type a command — it auto-syncs and responds right away without saving.
          </p>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>Suggested Commands (Tap to Run)</span>
              {whatsapp.protection && (
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {whatsapp.protection.syncedChatsCount} chats synced · {whatsapp.protection.viewOnceUnlockedCount} VV
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-[124px] overflow-y-auto pr-1">
              {SUGGESTED_COMMANDS.map((cmdSlug) => {
                const fullCmd = cmdSlug.includes(' ') ? `${whatsapp.prefix}${cmdSlug}` : `${whatsapp.prefix}${cmdSlug}`;
                return (
                  <button
                    key={cmdSlug}
                    type="button"
                    disabled={cmdBusy}
                    onClick={() => void submitCommand(fullCmd)}
                    className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-400 border border-transparent hover:border-emerald-500/30 font-mono text-xs text-slate-700 dark:text-slate-300 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {fullCmd}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitCommand();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={cmdInput}
                onFocus={() => setCmdFocused(true)}
                onBlur={() => setTimeout(() => setCmdFocused(false), 180)}
                onChange={(e) => {
                  setCmdInput(e.target.value);
                  setCmdFocused(true);
                }}
                placeholder="Type .antivv, .antoldchatsync, menu, or tap a suggestion..."
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={cmdBusy}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Run
              </button>
            </form>

            {cmdFocused && liveSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {liveSuggestions.map((s) => (
                  <button
                    key={s.cmd}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void submitCommand(`${whatsapp.prefix}${s.cmd}`);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-emerald-500/10 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                        {whatsapp.prefix}{s.cmd}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {s.description}
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      Tap to run
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {(whatsapp.activeTasks?.length || 0) > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Live Task Progress
                </span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {whatsapp.activeTasks!.length} running
                </span>
              </div>
              {whatsapp.activeTasks!.map((task) => (
                <div
                  key={task.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col gap-1.5"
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
                      {task.status === 'done' ? 'Completed' : task.status === 'error' ? 'Error' : 'Working'}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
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
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 min-h-[180px] max-h-[280px] overflow-y-auto font-mono text-xs whitespace-pre-wrap text-slate-800 dark:text-slate-200">
            {cmdBusy ? (
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                Working on your request...
              </span>
            ) : (
              lastReply || 'Command output will appear here. Tap any suggested command above or on the right to run immediately.'
            )}
          </div>
        </div>

        <div
          ref={customSectionRef}
          className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRightTab('commands')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  rightTab === 'commands'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                All {ALL_CAPABILITIES.length.toLocaleString()}+ Commands
              </button>
              <button
                type="button"
                onClick={() => setRightTab('custom')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  rightTab === 'custom'
                    ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Add Command ({whatsapp.customCommands.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('plugins')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  rightTab === 'plugins'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Levanter Modules ({activePlugins}/{whatsapp.plugins.length})
              </button>
            </div>
          </div>

          {rightTab === 'commands' ? (
            <>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={cmdSearch}
                    onChange={(e) => setCmdSearch(e.target.value)}
                    placeholder={`Search ${ALL_CAPABILITIES.length.toLocaleString()}+ commands (e.g. antilink, c2f, b64, snake, askpython)...`}
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <select
                  value={cmdCategory}
                  onChange={(e) => setCmdCategory(e.target.value)}
                  aria-label="Filter command category"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                >
                  <option value="All">All Categories</option>
                  {CAPABILITY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[340px] overflow-y-auto pr-1">
                {filteredCapabilities.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void submitCommand(`${whatsapp.prefix}${item.cmd}`)}
                    className="w-full py-2.5 px-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                        <code className="font-mono text-emerald-600 dark:text-emerald-400">
                          {whatsapp.prefix}{item.cmd}
                        </code>
                        {item.aliases.length > 0 && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 truncate">
                              {item.aliases.slice(0, 3).join(', ')}
                            </span>
                          </>
                        )}
                        <span className="text-slate-400">·</span>
                        <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 truncate">
                          {item.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {item.description}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 shrink-0 whitespace-nowrap">
                      Tap to Run
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : rightTab === 'custom' ? (
            <div className="flex flex-col gap-4">
              <form
                onSubmit={(e) => void handleSaveCustom(e)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col gap-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={customTrigger}
                    onChange={(e) => setCustomTrigger(e.target.value)}
                    placeholder="Trigger (e.g. rules)"
                    required
                    maxLength={32}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <select
                    value={customMode}
                    onChange={(e) => setCustomMode(e.target.value === 'ai' ? 'ai' : 'static')}
                    aria-label="Custom command mode"
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="static">Static Text Reply</option>
                    <option value="ai">Gemini AI Prompt</option>
                  </select>
                  <input
                    type="text"
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder="Short note (optional)"
                    maxLength={120}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <textarea
                  value={customResponse}
                  onChange={(e) => setCustomResponse(e.target.value)}
                  rows={3}
                  required
                  maxLength={1000}
                  placeholder={
                    customMode === 'ai'
                      ? 'AI Prompt (e.g. Summarize {args} in 3 bullet points for {user})'
                      : 'Reply text (e.g. Welcome {user}! Today is {date}. Args: {args})'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Placeholders: <code className="font-mono">{'{user}'}</code>,{' '}
                    <code className="font-mono">{'{args}'}</code>,{' '}
                    <code className="font-mono">{'{date}'}</code> · Or type{' '}
                    <code className="font-mono">.addcmd name | reply</code>
                  </span>
                  <button
                    type="submit"
                    disabled={customBusy}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {customBusy ? 'Saving...' : 'Save Command'}
                  </button>
                </div>

                {customFeedback && (
                  <div
                    className={`text-xs px-3 py-2 rounded-lg border ${
                      customFeedback.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    {customFeedback.text}
                  </div>
                )}
              </form>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[210px] overflow-y-auto pr-1">
                {whatsapp.customCommands.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No custom commands saved yet. Create one above and test it immediately with or without a prefix.
                  </div>
                ) : (
                  whatsapp.customCommands.map((c) => (
                    <div key={c.trigger} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                          <code className="font-mono text-emerald-600 dark:text-emerald-400">
                            {whatsapp.prefix}{c.trigger}
                          </code>
                          <span className="text-slate-400">·</span>
                          <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {c.mode === 'ai' ? 'Gemini AI' : 'Static Reply'}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 truncate">
                            by {c.createdBy}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {c.response}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void submitCommand(`${whatsapp.prefix}${c.trigger}`)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteCustomCommand(c.trigger)}
                          aria-label={`Delete ${c.trigger}`}
                          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:border-rose-500 text-slate-500 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto pr-1">
              {whatsapp.plugins.map((plugin) => (
                <div
                  key={plugin.id}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <span>{plugin.name}</span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-mono text-xs font-normal text-emerald-600 dark:text-emerald-400 truncate">
                        {plugin.command}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {plugin.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onTogglePlugin(plugin.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                      plugin.enabled
                        ? 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {plugin.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
