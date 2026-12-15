import React, { useMemo, useState } from 'react';
import {
  GAMES_CATALOG,
  GAME_CATEGORIES,
  generateAutoGame,
  normalizeGameLevel,
  type GameDefinition,
  type GameLevel,
} from '../../shared/gamesCatalog';
import type { MultiplayerRoomPublic } from '../types/wasbot';
import { GameStage } from '../games/GameStage';
import {
  FastForward,
  Gamepad2,
  MessageSquare,
  Play,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';

interface GamesArcadePanelProps {
  prefix: string;
  multiplayerRooms: MultiplayerRoomPublic[];
  onRefreshRooms: () => Promise<void>;
}

const STORAGE_KEY = 'wasbot_arcade_scores';
const LEVELS: GameLevel[] = ['Easy', 'Mid', 'Hard'];

function loadBestScores(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function levelBadgeClasses(level: GameLevel): string {
  if (level === 'Easy') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40';
  }
  if (level === 'Mid') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40';
  }
  return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40';
}

export const GamesArcadePanel: React.FC<GamesArcadePanelProps> = ({
  prefix,
  multiplayerRooms,
  onRefreshRooms,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [levelFilter, setLevelFilter] = useState<'All' | GameLevel>('All');
  const [tabView, setTabView] = useState<'catalog' | 'rooms' | 'generated'>('catalog');
  const [generatedGames, setGeneratedGames] = useState<GameDefinition[]>([]);
  const [levelOverrides, setLevelOverrides] = useState<Record<string, GameLevel>>({});

  const [activeGame, setActiveGame] = useState<GameDefinition | null>(null);
  const [initialStageMode, setInitialStageMode] = useState<'3d' | '2d' | 'multiplayer'>('3d');
  const [initialLevel, setInitialLevel] = useState<GameLevel>('Mid');
  const [initialSkipSetup, setInitialSkipSetup] = useState<boolean>(false);
  const [initialRoom, setInitialRoom] = useState<MultiplayerRoomPublic | null>(null);
  const [bestScores, setBestScores] = useState<Record<string, number>>(loadBestScores);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [busyAction, setBusyAction] = useState<'random' | 'autogen' | null>(null);

  const saveBestScore = (slug: string, score: number) => {
    setBestScores((prev) => {
      const current = prev[slug] || 0;
      if (score <= current) return prev;
      const updated = { ...prev, [slug]: score };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage quota errors
      }
      return updated;
    });
  };

  const getEffectiveLevel = (game: GameDefinition): GameLevel => {
    return levelOverrides[game.slug] || normalizeGameLevel(game.difficulty);
  };

  const setCardLevel = (slug: string, level: GameLevel) => {
    setLevelOverrides((prev) => ({ ...prev, [slug]: level }));
  };

  const allGamesPool = useMemo(
    () => (tabView === 'generated' ? generatedGames : [...generatedGames, ...GAMES_CATALOG]),
    [generatedGames, tabView]
  );

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allGamesPool.filter((g) => {
      const effectiveLevel = levelOverrides[g.slug] || normalizeGameLevel(g.difficulty);
      const levelMatch = levelFilter === 'All' || effectiveLevel === levelFilter;
      const catMatch = category === 'All' || g.category === category;
      const qMatch =
        !q ||
        g.title.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        g.engine.toLowerCase().includes(q);
      return levelMatch && catMatch && qMatch;
    });
  }, [allGamesPool, category, levelFilter, levelOverrides, search]);

  const launchGame = (
    game: GameDefinition,
    mode: '3d' | '2d' | 'multiplayer',
    options?: {
      skipSetup?: boolean;
      level?: GameLevel;
      room?: MultiplayerRoomPublic | null;
    }
  ) => {
    const level = options?.level || getEffectiveLevel(game);
    setInitialStageMode(mode);
    setInitialLevel(level);
    setInitialSkipSetup(Boolean(options?.skipSetup));
    setInitialRoom(options?.room || null);
    setActiveGame(game);
  };

  const handleRandomGame = async (skipSetup = false) => {
    setBusyAction('random');
    try {
      const targetLevel = levelFilter !== 'All' ? `?level=${encodeURIComponent(levelFilter)}` : '';
      const res = await fetch(`/api/games/random${targetLevel}`);
      if (res.ok) {
        const data = (await res.json()) as { game?: GameDefinition; level?: GameLevel };
        if (data.game) {
          launchGame(data.game, '3d', {
            skipSetup,
            level: levelFilter !== 'All' ? levelFilter : data.level || normalizeGameLevel(data.game.difficulty),
          });
          return;
        }
      }
    } catch {
      // Fallback to local catalog if offline
    } finally {
      setBusyAction(null);
    }
    const pool =
      levelFilter === 'All'
        ? GAMES_CATALOG
        : GAMES_CATALOG.filter((g) => normalizeGameLevel(g.difficulty) === levelFilter);
    const pick = pool[Math.floor(Math.random() * pool.length)] || GAMES_CATALOG[0];
    launchGame(pick, '3d', { skipSetup, level: getEffectiveLevel(pick) });
  };

  const handleAutoGenerateGame = async (skipSetup = false) => {
    setBusyAction('autogen');
    const chosenLevel: GameLevel | undefined = levelFilter !== 'All' ? levelFilter : undefined;
    try {
      const res = await fetch('/api/games/autogen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: chosenLevel }),
      });
      if (res.ok) {
        const data = (await res.json()) as { game?: GameDefinition };
        if (data.game) {
          setGeneratedGames((prev) => [data.game!, ...prev.slice(0, 15)]);
          launchGame(data.game, '3d', {
            skipSetup,
            level: normalizeGameLevel(data.game.difficulty),
          });
          return;
        }
      }
    } catch {
      // Local fallback below
    } finally {
      setBusyAction(null);
    }
    const created = generateAutoGame({ level: chosenLevel });
    setGeneratedGames((prev) => [created, ...prev.slice(0, 15)]);
    launchGame(created, '3d', { skipSetup, level: normalizeGameLevel(created.difficulty) });
  };

  if (activeGame) {
    return (
      <GameStage
        game={activeGame}
        bestScore={bestScores[activeGame.slug] || 0}
        onSaveBestScore={saveBestScore}
        onBack={() => {
          setActiveGame(null);
          setInitialRoom(null);
        }}
        prefix={prefix}
        initialMode={initialStageMode}
        initialLevel={initialLevel}
        initialSkipSetup={initialSkipSetup}
        initialRoom={initialRoom}
        multiplayerRooms={multiplayerRooms}
        onRefreshRooms={onRefreshRooms}
      />
    );
  }

  return (
    <div className="rounded-2xl border-2 border-[#075E54]/40 dark:border-emerald-700/40 bg-slate-100 dark:bg-[#0B141A] overflow-hidden shadow-xl">
      {/* WhatsApp In-App Tab Chrome Header */}
      <div className="bg-[#075E54] dark:bg-[#202C33] text-white px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-emerald-950/30">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
            <Gamepad2 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-200">
              <MessageSquare className="w-3.5 h-3.5" />
              WhatsApp In-Chat Games Tab · Live Arcade
            </div>
            <h1 className="text-xl sm:text-2xl font-display font-extrabold tracking-tight uppercase">
              WASBOT GAMES HUB ({GAMES_CATALOG.length + generatedGames.length})
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRandomGame(false)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold uppercase tracking-wide cursor-pointer whitespace-nowrap shadow-sm"
          >
            <Shuffle className="w-4 h-4" />
            {busyAction === 'random' ? 'Picking...' : 'Random Game'}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleAutoGenerateGame(false)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold uppercase tracking-wide cursor-pointer whitespace-nowrap shadow-sm"
          >
            <Sparkles className="w-4 h-4" />
            {busyAction === 'autogen' ? 'Generating...' : 'Auto-Generate Game'}
          </button>
          <button
            type="button"
            onClick={() => {
              const pick = GAMES_CATALOG.find((g) => g.engine === 'snake') || GAMES_CATALOG[0];
              launchGame(pick, 'multiplayer', { skipSetup: false });
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-extrabold uppercase tracking-wide cursor-pointer whitespace-nowrap shadow-sm"
          >
            <Users className="w-4 h-4" />
            Multi-User Setup
          </button>
        </div>
      </div>

      {/* WhatsApp Inner Sub-Tabs Strip */}
      <div className="bg-[#064E46] dark:bg-[#111B21] px-5 flex items-center justify-between gap-4 border-b border-slate-300 dark:border-slate-800 overflow-x-auto">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTabView('catalog')}
            className={`px-4 py-3 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              tabView === 'catalog'
                ? 'border-emerald-400 text-emerald-300'
                : 'border-transparent text-slate-300 hover:text-white'
            }`}
          >
            All Games ({GAMES_CATALOG.length + generatedGames.length})
          </button>
          <button
            type="button"
            onClick={() => setTabView('rooms')}
            className={`px-4 py-3 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              tabView === 'rooms'
                ? 'border-emerald-400 text-emerald-300'
                : 'border-transparent text-slate-300 hover:text-white'
            }`}
          >
            Multi-User Live ({multiplayerRooms.length})
          </button>
          <button
            type="button"
            onClick={() => setTabView('generated')}
            className={`px-4 py-3 text-xs font-extrabold uppercase tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              tabView === 'generated'
                ? 'border-emerald-400 text-emerald-300'
                : 'border-transparent text-slate-300 hover:text-white'
            }`}
          >
            Auto-Generated ({generatedGames.length})
          </button>
        </div>

        <div className="hidden md:flex items-center gap-3 text-[11px] font-mono text-emerald-200 whitespace-nowrap py-2">
          <span>WA: {prefix}games · {prefix}random · {prefix}autogen · {prefix}mp &lt;game&gt;</span>
        </div>
      </div>

      <div className="p-5 sm:p-6 flex flex-col gap-6">
        {/* Hero Feature Banner inside WhatsApp Tab */}
        <div className="relative rounded-2xl border border-emerald-500/30 overflow-hidden bg-slate-900 min-h-[156px] flex items-end">
          {!bannerFailed && (
            <img
              src="/src/assets/images/wasbot_arcade_banner_1797326182607.jpg"
              alt="WASBOT.io Live Games Arcade"
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-50"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-transparent" />
          <div className="relative z-10 p-5 sm:p-6 flex flex-col md:flex-row md:items-end justify-between gap-4 w-full">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-400">
                Setup Before Play or Skip · Easy / Mid / Hard · Multi-User Ready
              </div>
              <h2 className="text-2xl sm:text-3xl font-display font-extrabold text-white mt-1 uppercase tracking-tight">
                BIGGER BOARDS. BOLD DISPLAYS. SNAKE MULTI-STEP (UP×3).
              </h2>
              <p className="text-xs sm:text-sm text-slate-200 mt-1.5 max-w-2xl">
                Pick <strong className="text-emerald-300">Setup &amp; Play</strong> to tune level &amp; multi-user roster, hit{' '}
                <strong className="text-amber-300">Skip &amp; Play</strong> to jump straight in, or command Snake in WhatsApp with{' '}
                <code className="font-mono font-bold text-emerald-300">up×3</code>,{' '}
                <code className="font-mono font-bold text-emerald-300">right×4</code>,{' '}
                <code className="font-mono font-bold text-emerald-300">up×2 right×3</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRandomGame(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white text-slate-950 hover:bg-emerald-300 text-xs font-extrabold uppercase tracking-wide cursor-pointer whitespace-nowrap self-start md:self-end"
            >
              <FastForward className="w-4 h-4" />
              Skip &amp; Play Random
            </button>
          </div>
        </div>

        {/* Live Unlimited Multi-User Rooms Section */}
        {(multiplayerRooms.length > 0 || tabView === 'rooms') && (
          <div className="p-4 sm:p-5 rounded-2xl border-2 border-indigo-500/35 bg-white dark:bg-[#111B21] flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-display font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                Live Multi-User Rooms ({multiplayerRooms.length})
              </div>
              <button
                type="button"
                onClick={() => {
                  const pick = GAMES_CATALOG[Math.floor(Math.random() * GAMES_CATALOG.length)];
                  launchGame(pick, 'multiplayer', { skipSetup: false });
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold uppercase cursor-pointer"
              >
                + Create Multi-User Room
              </button>
            </div>
            {multiplayerRooms.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                No active multi-user rooms right now. Click Multi-User Setup on any game or send{' '}
                <code className="font-mono font-bold text-emerald-500">{prefix}mp snake</code> in WhatsApp.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {multiplayerRooms.map((room) => {
                  const g =
                    room.customGame ||
                    GAMES_CATALOG.find((item) => item.slug === room.gameSlug) ||
                    GAMES_CATALOG[0];
                  return (
                    <div
                      key={room.roomId}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#202C33] flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-display font-extrabold text-slate-900 dark:text-white uppercase">
                            {room.gameTitle}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase ${levelBadgeClasses(
                              room.difficulty || 'Mid'
                            )}`}
                          >
                            {room.difficulty || 'Mid'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                          Host: <strong>{room.hostName}</strong> · {room.players.length} players (∞) ·{' '}
                          {room.status === 'setup'
                            ? 'In Setup'
                            : room.status === 'lobby'
                            ? `${room.countdownSeconds}s countdown`
                            : 'Live Match'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          launchGame(g, 'multiplayer', {
                            skipSetup: true,
                            level: room.difficulty || 'Mid',
                            room,
                          })
                        }
                        className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold uppercase cursor-pointer shrink-0"
                      >
                        Enter Room
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tabView !== 'rooms' && (
          <>
            {/* Level Filter + Category Strip + Search Bar */}
            <div className="flex flex-col gap-3 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B21]">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Big Bold Level Selector */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                    Level:
                  </span>
                  {(['All', 'Easy', 'Mid', 'Hard'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setLevelFilter(lvl)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold uppercase tracking-wide border transition-colors cursor-pointer ${
                        levelFilter === lvl
                          ? lvl === 'Easy'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : lvl === 'Mid'
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : lvl === 'Hard'
                            ? 'bg-rose-600 text-white border-rose-500'
                            : 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                          : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>

                {/* Search Input */}
                <div className="relative w-full lg:w-80 shrink-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={`Search ${GAMES_CATALOG.length} games (e.g. snake, word, football)...`}
                    className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#202C33] text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Category Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                {['All', ...GAME_CATEGORIES].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      category === cat
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Big, Bold, Professional Game Menu Grid */}
            {tabView === 'generated' && generatedGames.length === 0 ? (
              <div className="p-12 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111B21] text-center flex flex-col items-center gap-3">
                <Sparkles className="w-8 h-8 text-amber-400" />
                <h3 className="text-lg font-display font-extrabold uppercase text-slate-900 dark:text-white">
                  No Auto-Generated Games Yet
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md">
                  Generate a brand-new custom game configuration with custom rules, Easy/Mid/Hard level scaling, and instant WhatsApp + 3D play.
                </p>
                <button
                  type="button"
                  onClick={() => void handleAutoGenerateGame(false)}
                  className="px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold uppercase cursor-pointer"
                >
                  Auto-Generate Game Now
                </button>
              </div>
            ) : filteredGames.length === 0 ? (
              <div className="p-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B21] text-center">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  No games match your current filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setCategory('All');
                    setLevelFilter('All');
                  }}
                  className="mt-3 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-extrabold uppercase cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {filteredGames.map((game) => {
                  const best = bestScores[game.slug] || 0;
                  const level = getEffectiveLevel(game);
                  return (
                    <div
                      key={game.slug}
                      className="p-5 rounded-2xl border-2 border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B21] hover:border-emerald-500/80 transition-all flex flex-col justify-between gap-4 shadow-sm"
                    >
                      <div>
                        {/* Header ID + Category + Bold Level Badge */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                            <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                              #{String(game.id).padStart(3, '0')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="uppercase tracking-wide truncate">{game.category}</span>
                            {game.generated && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-600 dark:text-amber-300 text-[10px] font-extrabold uppercase">
                                AUTO
                              </span>
                            )}
                          </div>

                          <span
                            className={`px-2.5 py-0.5 rounded-md border text-[11px] font-extrabold uppercase tracking-wider shrink-0 ${levelBadgeClasses(
                              level
                            )}`}
                          >
                            {level}
                          </span>
                        </div>

                        {/* Big & Bold Game Title */}
                        <h3 className="mt-2.5 text-xl sm:text-2xl font-display font-extrabold tracking-tight text-slate-900 dark:text-white uppercase leading-tight">
                          {game.title}
                        </h3>

                        <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                          {game.description}
                        </p>

                        {/* Quick E / M / H Level Selector on Each Card */}
                        <div className="mt-3 flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                              Set Level:
                            </span>
                            {LEVELS.map((lvl) => (
                              <button
                                key={lvl}
                                type="button"
                                onClick={() => setCardLevel(game.slug, lvl)}
                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase cursor-pointer border ${
                                  level === lvl
                                    ? lvl === 'Easy'
                                      ? 'bg-emerald-600 text-white border-emerald-500'
                                      : lvl === 'Mid'
                                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                                      : 'bg-rose-600 text-white border-rose-500'
                                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                {lvl}
                              </button>
                            ))}
                          </div>
                          <span className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                            {best > 0 ? `BEST ${best}` : `${prefix}start ${game.slug}`}
                          </span>
                        </div>
                      </div>

                      {/* Setup, Skip & Play, Multi-User Actions */}
                      <div className="grid grid-cols-3 gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => launchGame(game, '3d', { skipSetup: false, level })}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-2.5 rounded-lg border-2 border-emerald-600/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/10 text-xs font-extrabold uppercase cursor-pointer"
                          title="Configure level, board & multi-user roster before play"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                          Setup
                        </button>
                        <button
                          type="button"
                          onClick={() => launchGame(game, '3d', { skipSetup: true, level })}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold uppercase cursor-pointer shadow-sm"
                          title="Skip setup and launch immediately"
                        >
                          <Play className="w-3.5 h-3.5 shrink-0" />
                          Skip &amp; Play
                        </button>
                        <button
                          type="button"
                          onClick={() => launchGame(game, 'multiplayer', { skipSetup: false, level })}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold uppercase cursor-pointer shadow-sm"
                          title="Multi-User Setup & 40s .enter lobby"
                        >
                          <Users className="w-3.5 h-3.5 shrink-0" />
                          Multi
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
