import React, { useMemo, useState } from 'react';
import type { ActiveTab, KeepAliveStatus, SystemMetrics, WhatsAppPublicState } from '../types/wasbot';
import { ALL_CAPABILITIES, CAPABILITY_CATEGORIES } from '../../shared/levanterCatalog';
import { Search, Send, Terminal } from 'lucide-react';

interface OverviewPanelProps {
  whatsapp: WhatsAppPublicState;
  keepAlive: KeepAliveStatus;
  system: SystemMetrics;
  onNavigate: (tab: ActiveTab) => void;
  onTogglePlugin: (id: string) => void;
  onRunCommand: (cmd: string) => Promise<string>;
}

const QUICK_COMMANDS = [
  'menu',
  'start snake',
  'm group',
  'm convert',
  '.calc 24*7+12',
  '.fancy WASBOT',
  'flip',
  'ai hello',
];

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  whatsapp,
  keepAlive,
  system,
  onNavigate,
  onTogglePlugin,
  onRunCommand,
}) => {
  const [cmdInput, setCmdInput] = useState('');
  const [cmdBusy, setCmdBusy] = useState(false);
  const [lastReply, setLastReply] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [rightTab, setRightTab] = useState<'plugins' | 'commands'>('commands');
  const [cmdSearch, setCmdSearch] = useState('');
  const [cmdCategory, setCmdCategory] = useState<string>('All');

  const activePlugins = whatsapp.plugins.filter((p) => p.enabled).length;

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
    if (!raw) setCmdInput('');
    try {
      const reply = await onRunCommand(text);
      setLastReply(reply);
    } catch (err) {
      setLastReply(err instanceof Error ? err.message : 'Command execution failed');
    } finally {
      setCmdBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-3">
            <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Levanter-Compatible Multi-Device WhatsApp Platform · {ALL_CAPABILITIES.length.toLocaleString()}+ Commands
            </div>
            <h1 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Lightweight WhatsApp automation, 108 games, and Gemini AI in one hub.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Link any WhatsApp account via QR scan or 8-digit phone pairing code, keep Render free-tier instances awake automatically, and run over {ALL_CAPABILITIES.length.toLocaleString()} Levanter commands, games, converters, and Gemini AI tools with simple typing.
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
              onClick={() => onNavigate('games')}
              className="px-5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Open 108-Game Arcade
            </button>
            <button
              type="button"
              onClick={() => onNavigate('keepalive')}
              className="px-4 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              Configure Anti-Sleep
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
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-500" />
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                Bot Command Tester
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Prefix: {whatsapp.prefix} or none
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Simple typing supported: use <code className="font-mono">.</code>, <code className="font-mono">!</code>, <code className="font-mono">/</code>, or type shortcuts like <code className="font-mono">menu</code> or <code className="font-mono">start snake</code> directly.
          </p>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_COMMANDS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void submitCommand(q)}
                className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-400 font-mono text-xs text-slate-700 dark:text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                {q}
              </button>
            ))}
          </div>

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
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder="Type menu, start snake, .calc 12*8, .find qr..."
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

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 min-h-[180px] max-h-[280px] overflow-y-auto font-mono text-xs whitespace-pre-wrap text-slate-800 dark:text-slate-200">
            {cmdBusy
              ? 'Processing command...'
              : lastReply || 'Command output will appear here. Click any command on the right to test it immediately.'}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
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
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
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
                    <button
                      type="button"
                      onClick={() => void submitCommand(`${whatsapp.prefix}${item.cmd}`)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      Test
                    </button>
                  </div>
                ))}
              </div>
            </>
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
