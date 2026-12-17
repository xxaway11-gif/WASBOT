import React, { useEffect, useState, useCallback } from 'react';
import type {
  ActiveTab,
  BotTemplateType,
  CompanionMode,
  FleetBotPublicState,
  KeepAliveStatus,
  MultiplayerRoomPublic,
  SystemMetrics,
  UserAccount,
  WhatsAppPublicState,
} from './types/wasbot';
import { GAMES_CATALOG } from '../shared/gamesCatalog';
import { HeroAuthPage } from './components/HeroAuthPage';
import { OverviewPanel } from './components/OverviewPanel';
import { ConnectPanel } from './components/ConnectPanel';
import { DeployBotsPanel } from './components/DeployBotsPanel';
import { GamesArcadePanel } from './components/GamesArcadePanel';
import { GeminiBotPanel } from './components/GeminiBotPanel';
import { KeepAlivePanel } from './components/KeepAlivePanel';
import {
  Activity,
  Bot,
  Gamepad2,
  LayoutDashboard,
  LogOut,
  Moon,
  QrCode,
  Server,
  Sun,
} from 'lucide-react';

const INITIAL_WHATSAPP: WhatsAppPublicState = {
  connectionState: 'disconnected',
  mode: null,
  qrDataUrl: null,
  pairingCode: null,
  phoneNumber: null,
  userJid: null,
  userName: null,
  lastError: null,
  prefix: '.',
  botMode: 'private',
  geminiAutoReply: false,
  geminiSystemPrompt:
    'You are WASBOT.io AI, a fast, witty, concise WhatsApp assistant built on Levanter architecture.',
  afkReason: null,
  plugins: [],
  customCommands: [],
  logs: [],
  startedAt: new Date().toISOString(),
  sessionAvailable: false,
};

const INITIAL_KEEPALIVE: KeepAliveStatus = {
  enabled: true,
  intervalMinutes: 9,
  targetUrl: '/health',
  lastPingAt: null,
  nextPingAt: null,
  totalPings: 0,
  successPings: 0,
  history: [],
};

const INITIAL_SYSTEM: SystemMetrics = {
  uptimeSec: 0,
  rssMb: 0,
  heapUsedMb: 0,
  nodeVersion: 'v22',
  gamesCount: GAMES_CATALOG.length,
};

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [darkMode, setDarkMode] = useState(true);
  const [whatsapp, setWhatsapp] = useState<WhatsAppPublicState>(INITIAL_WHATSAPP);
  const [keepAlive, setKeepAlive] = useState<KeepAliveStatus>(INITIAL_KEEPALIVE);
  const [system, setSystem] = useState<SystemMetrics>(INITIAL_SYSTEM);
  const [multiplayerRooms, setMultiplayerRooms] = useState<MultiplayerRoomPublic[]>([]);
  const [fleetBots, setFleetBots] = useState<FleetBotPublicState[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (!res.ok) return;
      const data = (await res.json()) as {
        whatsapp: WhatsAppPublicState;
        keepAlive: KeepAliveStatus;
        system: SystemMetrics;
        fleetBots?: FleetBotPublicState[];
      };
      if (data.whatsapp) setWhatsapp(data.whatsapp);
      if (data.keepAlive) setKeepAlive(data.keepAlive);
      if (data.system) setSystem(data.system);
      if (Array.isArray(data.fleetBots)) setFleetBots(data.fleetBots);
    } catch {
      // Transient startup network error
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { credentials: 'include' })
      .then((res) => res.json())
      .then((data: { connected?: boolean; user?: UserAccount | null }) => {
        if (!active) return;
        if (data.connected && data.user) {
          setCurrentUser(data.user);
        }
      })
      .catch(() => {
        // Ignore startup session check errors
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void fetchStatus();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connectWs = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as { event: string; payload: unknown };
          if (msg.event === 'init') {
            const p = msg.payload as {
              whatsapp: WhatsAppPublicState;
              keepAlive: KeepAliveStatus;
              multiplayerRooms?: MultiplayerRoomPublic[];
              fleetBots?: FleetBotPublicState[];
            };
            setWhatsapp(p.whatsapp);
            setKeepAlive(p.keepAlive);
            if (Array.isArray(p.multiplayerRooms)) {
              setMultiplayerRooms(p.multiplayerRooms);
            }
            if (Array.isArray(p.fleetBots)) {
              setFleetBots(p.fleetBots);
            }
          } else if (msg.event === 'whatsapp:update') {
            setWhatsapp(msg.payload as WhatsAppPublicState);
          } else if (msg.event === 'keepalive:update') {
            setKeepAlive(msg.payload as KeepAliveStatus);
          } else if (msg.event === 'fleet:update') {
            if (Array.isArray(msg.payload)) {
              setFleetBots(msg.payload as FleetBotPublicState[]);
            }
          } else if (msg.event === 'multiplayer:update') {
            const updated = msg.payload as MultiplayerRoomPublic;
            setMultiplayerRooms((prev) => {
              const exists = prev.some((r) => r.roomId === updated.roomId);
              return exists
                ? prev.map((r) => (r.roomId === updated.roomId ? updated : r))
                : [updated, ...prev];
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connectWs, 2500);
        }
      };
    };

    connectWs();
    const pollTimer = setInterval(() => {
      void fetchStatus();
    }, 20000);

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(pollTimer);
      ws?.close();
    };
  }, [fetchStatus]);

  const postJson = async <T,>(url: string, body?: Record<string, unknown>): Promise<T> => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json()) as T & { ok?: boolean; error?: string };
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  };

  const handleTogglePlugin = async (id: string) => {
    const data = await postJson<{ plugins: WhatsAppPublicState['plugins'] }>(`/api/plugins/${id}/toggle`);
    setWhatsapp((prev) => ({ ...prev, plugins: data.plugins }));
  };

  const handleRunCommand = async (command: string): Promise<string> => {
    const data = await postJson<{ reply: string; state: WhatsAppPublicState }>('/api/bot/command', {
      command,
    });
    setWhatsapp(data.state);
    return data.reply;
  };

  const handleConnectQR = async (companionMode: CompanionMode = 'android') => {
    const data = await postJson<{ state: WhatsAppPublicState }>('/api/whatsapp/connect-qr', {
      companionMode,
    });
    setWhatsapp(data.state);
  };

  const handleConnectPhone = async (phoneNumber: string, companionMode: CompanionMode = 'android') => {
    const data = await postJson<{ state: WhatsAppPublicState }>('/api/whatsapp/connect-phone', {
      phoneNumber,
      companionMode,
    });
    setWhatsapp(data.state);
  };

  const handleDisconnect = async () => {
    const data = await postJson<{ state: WhatsAppPublicState }>('/api/whatsapp/disconnect');
    setWhatsapp(data.state);
  };

  const handleUpdateSettings = async (opts: Record<string, unknown>) => {
    const data = await postJson<{ state: WhatsAppPublicState }>('/api/bot/settings', opts);
    setWhatsapp(data.state);
  };

  const handleExportSession = async (): Promise<string> => {
    const res = await fetch('/api/whatsapp/session');
    const data = (await res.json()) as { ok?: boolean; sessionId?: string; error?: string };
    if (!res.ok || !data.ok || !data.sessionId) {
      throw new Error(data.error || 'No active session available');
    }
    return data.sessionId;
  };

  const handleRestoreSession = async (sessionId: string) => {
    const data = await postJson<{ state: WhatsAppPublicState }>('/api/whatsapp/session/restore', {
      sessionId,
    });
    setWhatsapp(data.state);
  };

  const handleKeepAliveConfig = async (opts: {
    enabled?: boolean;
    intervalMinutes?: number;
    customTargetUrl?: string;
  }) => {
    const data = await postJson<{ status: KeepAliveStatus }>('/api/keepalive/config', opts);
    setKeepAlive(data.status);
  };

  const handlePingNow = async () => {
    const data = await postJson<{ status: KeepAliveStatus }>('/api/keepalive/ping');
    setKeepAlive(data.status);
  };

  const handleAuthenticated = useCallback(
    (user: UserAccount, token: string | null) => {
      setCurrentUser(user);
      setAuthToken(token);
      void fetchStatus();
    },
    [fetchStatus]
  );

  const handleLogout = async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    }).catch(() => {});
    setAuthToken(null);
    setCurrentUser(null);
    setActiveTab('overview');
  };

  const handleSaveCustomCommand = async (input: {
    trigger: string;
    response: string;
    mode: 'static' | 'ai';
    description: string;
  }) => {
    const res = await fetch('/api/commands/custom', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      state?: WhatsAppPublicState;
    };
    if (res.status === 401) {
      setAuthToken(null);
      setCurrentUser(null);
      throw new Error(data.error || 'Session expired. Please login again.');
    }
    if (!res.ok || data.ok === false || !data.state) {
      throw new Error(data.error || 'Unable to save custom command');
    }
    setWhatsapp(data.state);
  };

  const handleDeleteCustomCommand = async (trigger: string) => {
    const res = await fetch(`/api/commands/custom/${encodeURIComponent(trigger)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      state?: WhatsAppPublicState;
    };
    if (res.status === 401) {
      setAuthToken(null);
      setCurrentUser(null);
      throw new Error(data.error || 'Session expired. Please login again.');
    }
    if (!res.ok || data.ok === false || !data.state) {
      throw new Error(data.error || 'Unable to delete custom command');
    }
    setWhatsapp(data.state);
  };

  const fleetRequest = async <T,>(
    url: string,
    opts?: { method?: string; body?: Record<string, unknown> }
  ): Promise<T> => {
    const res = await fetch(url, {
      method: opts?.method || 'POST',
      credentials: 'include',
      headers: {
        ...(opts?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: opts?.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = (await res.json()) as T & { ok?: boolean; error?: string; bots?: FleetBotPublicState[] };
    if (res.status === 401) {
      setAuthToken(null);
      setCurrentUser(null);
      throw new Error(data.error || 'Session expired. Please login again.');
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Fleet request failed');
    }
    if (Array.isArray(data.bots)) {
      setFleetBots(data.bots);
    }
    return data;
  };

  const handleDeployBot = async (input: {
    name: string;
    template: BotTemplateType;
    sessionId: string;
    prefix: string;
    botMode: 'public' | 'private';
    companionMode: CompanionMode;
    geminiAutoReply: boolean;
    geminiSystemPrompt: string;
  }): Promise<FleetBotPublicState> => {
    const data = await fleetRequest<{ bot: FleetBotPublicState }>('/api/fleet/deploy', {
      method: 'POST',
      body: input,
    });
    return data.bot;
  };

  const handleStartFleetBot = async (id: string) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}/start`);
  };

  const handleStopFleetBot = async (id: string) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}/stop`);
  };

  const handleConnectFleetQR = async (id: string, companionMode?: CompanionMode) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}/connect-qr`, {
      body: companionMode ? { companionMode } : undefined,
    });
  };

  const handleConnectFleetPhone = async (
    id: string,
    phoneNumber: string,
    companionMode?: CompanionMode
  ) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}/connect-phone`, {
      body: { phoneNumber, ...(companionMode ? { companionMode } : {}) },
    });
  };

  const handleRestoreFleetSession = async (id: string, sessionId: string) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}/session/restore`, {
      body: { sessionId },
    });
  };

  const handleExportFleetSession = async (id: string): Promise<string> => {
    const data = await fleetRequest<{ sessionId: string }>(
      `/api/fleet/${encodeURIComponent(id)}/session`,
      { method: 'GET' }
    );
    return data.sessionId;
  };

  const handleUpdateFleetSettings = async (
    id: string,
    opts: {
      prefix?: string;
      botMode?: 'public' | 'private';
      companionMode?: CompanionMode;
      geminiAutoReply?: boolean;
    }
  ) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}/settings`, {
      body: opts,
    });
  };

  const handleRunFleetCommand = async (id: string, command: string): Promise<string> => {
    const data = await fleetRequest<{ reply: string }>(
      `/api/fleet/${encodeURIComponent(id)}/command`,
      { body: { command } }
    );
    return data.reply;
  };

  const handleDeleteFleetBot = async (id: string) => {
    await fleetRequest(`/api/fleet/${encodeURIComponent(id)}`, { method: 'DELETE' });
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'connect', label: 'Connect', icon: <QrCode className="w-4 h-4" /> },
    { id: 'deploy', label: 'Deploy Bots', icon: <Server className="w-4 h-4" /> },
    { id: 'games', label: 'Games', icon: <Gamepad2 className="w-4 h-4" /> },
    { id: 'gemini', label: 'Gemini AI', icon: <Bot className="w-4 h-4" /> },
    { id: 'keepalive', label: 'Keep-Alive', icon: <Activity className="w-4 h-4" /> },
  ];

  const topNavItems = navItems.slice(0, 5);

  if (!currentUser) {
    return (
      <HeroAuthPage
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-950/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            WASBOT.io
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {topNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  activeTab === item.id
                    ? 'text-emerald-600 dark:text-emerald-400 border-emerald-500'
                    : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('connect')}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pair Device
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Tab Strip */}
      <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 flex items-center gap-1 overflow-x-auto">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === item.id
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Workspace */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex gap-6">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col justify-between gap-6">
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-slate-800'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900/60'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Runtime Summary
            </div>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">User</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                  {currentUser.displayName}
                  {currentUser.authProvider === 'meta' ? ' · Meta' : ''}
                </span>
              </div>
              {currentUser.email && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Email</span>
                  <span className="font-medium truncate">{currentUser.email}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Session</span>
                <span className="font-medium capitalize">{whatsapp.connectionState.replace('_', ' ')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Bot Fleet</span>
                <span className="font-medium">
                  {fleetBots.filter((b) => b.connectionState === 'connected').length}/{fleetBots.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Keep-Alive</span>
                <span className="font-medium">{keepAlive.enabled ? `${keepAlive.intervalMinutes}m` : 'Off'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Games</span>
                <span className="font-medium">{system.gamesCount}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 mt-1">
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {darkMode ? 'Switch to Light' : 'Switch to Dark'}
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          </div>
        </aside>

        {/* Active Viewport */}
        <main className="flex-1 min-w-0">
          {activeTab === 'overview' && (
            <OverviewPanel
              currentUser={currentUser}
              whatsapp={whatsapp}
              keepAlive={keepAlive}
              system={system}
              onNavigate={setActiveTab}
              onTogglePlugin={(id) => void handleTogglePlugin(id)}
              onRunCommand={handleRunCommand}
              onSaveCustomCommand={handleSaveCustomCommand}
              onDeleteCustomCommand={handleDeleteCustomCommand}
            />
          )}
          {activeTab === 'connect' && (
            <ConnectPanel
              whatsapp={whatsapp}
              onConnectQR={handleConnectQR}
              onConnectPhone={handleConnectPhone}
              onDisconnect={handleDisconnect}
              onUpdateSettings={handleUpdateSettings}
              onExportSession={handleExportSession}
              onRestoreSession={handleRestoreSession}
              onOpenDeployBots={() => setActiveTab('deploy')}
            />
          )}
          {activeTab === 'deploy' && (
            <DeployBotsPanel
              bots={fleetBots}
              onDeployBot={handleDeployBot}
              onStartBot={handleStartFleetBot}
              onStopBot={handleStopFleetBot}
              onConnectBotQR={handleConnectFleetQR}
              onConnectBotPhone={handleConnectFleetPhone}
              onRestoreBotSession={handleRestoreFleetSession}
              onExportBotSession={handleExportFleetSession}
              onUpdateBotSettings={handleUpdateFleetSettings}
              onRunBotCommand={handleRunFleetCommand}
              onDeleteBot={handleDeleteFleetBot}
            />
          )}
          {activeTab === 'games' && (
            <GamesArcadePanel
              prefix={whatsapp.prefix}
              multiplayerRooms={multiplayerRooms}
              onRefreshRooms={async () => {
                try {
                  const res = await fetch('/api/multiplayer/rooms');
                  const data = (await res.json()) as { rooms?: MultiplayerRoomPublic[] };
                  if (Array.isArray(data.rooms)) setMultiplayerRooms(data.rooms);
                } catch {
                  // Ignore transient network errors
                }
              }}
            />
          )}
          {activeTab === 'gemini' && (
            <GeminiBotPanel whatsapp={whatsapp} onUpdateSettings={handleUpdateSettings} />
          )}
          {activeTab === 'keepalive' && (
            <KeepAlivePanel
              keepAlive={keepAlive}
              system={system}
              onUpdateConfig={handleKeepAliveConfig}
              onPingNow={handlePingNow}
            />
          )}
        </main>
      </div>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-5 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>WASBOT.io · Lightweight WhatsApp Bot & Arcade Platform</span>
          <span>Render Free Plan Keep-Alive Ready · {GAMES_CATALOG.length} Games · Gemini AI</span>
        </div>
      </footer>
    </div>
  );
}
