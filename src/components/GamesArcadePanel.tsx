import React, { useMemo, useState } from 'react';
import { GAMES_CATALOG, GAME_CATEGORIES, type GameDefinition } from '../../shared/gamesCatalog';
import type { MultiplayerRoomPublic } from '../types/wasbot';
import { GameStage } from '../games/GameStage';
import { Box, Play, Search, Users } from 'lucide-react';

interface GamesArcadePanelProps {
  prefix: string;
  multiplayerRooms: MultiplayerRoomPublic[];
  onRefreshRooms: () => Promise<void>;
}

const STORAGE_KEY = 'wasbot_arcade_scores';

function loadBestScores(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export const GamesArcadePanel: React.FC<GamesArcadePanelProps> = ({
  prefix,
  multiplayerRooms,
  onRefreshRooms,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [activeGame, setActiveGame] = useState<GameDefinition | null>(null);
  const [initialStageMode, setInitialStageMode] = useState<'3d' | '2d' | 'multiplayer'>('3d');
  const [initialRoom, setInitialRoom] = useState<MultiplayerRoomPublic | null>(null);
  const [bestScores, setBestScores] = useState<Record<string, number>>(loadBestScores);
  const [bannerFailed, setBannerFailed] = useState(false);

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

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GAMES_CATALOG.filter((g) => {
      const catMatch = category === 'All' || g.category === category;
      const qMatch =
        !q ||
        g.title.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        g.engine.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [category, search]);

  const launchGame = (game: GameDefinition, mode: '3d' | '2d' | 'multiplayer', room: MultiplayerRoomPublic | null = null) => {
    setInitialStageMode(mode);
    setInitialRoom(room);
    setActiveGame(game);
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
        initialRoom={initialRoom}
        multiplayerRooms={multiplayerRooms}
        onRefreshRooms={onRefreshRooms}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Arcade Header Banner */}
      <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-900 min-h-[168px] flex items-end">
        {!bannerFailed && (
          <img
            src="/src/assets/images/wasbot_arcade_banner_1797326182607.jpg"
            alt="WASBOT.io 108 Games Arcade"
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-transparent" />
        <div className="relative z-10 p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4 w-full">
          <div>
            <div className="text-xs font-medium text-emerald-400">
              {GAMES_CATALOG.length} Interactive 3D &amp; Unlimited Multiplayer Games
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-white mt-1">
              WASBOT.io 3D Game Arcade
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-xl">
              Play in 3D here or start unlimited WhatsApp multiplayer via{' '}
              <code className="font-mono text-emerald-300">{prefix}mp &lt;game&gt;</code> with a 40s{' '}
              <code className="font-mono text-emerald-300">{prefix}enter</code> countdown.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 self-start sm:self-end">
            <button
              type="button"
              onClick={() => {
                const randomGame = GAMES_CATALOG[Math.floor(Math.random() * GAMES_CATALOG.length)];
                launchGame(randomGame, '3d');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Box className="w-3.5 h-3.5" />
              Play Random 3D Game
            </button>
            <button
              type="button"
              onClick={() => {
                const randomGame = GAMES_CATALOG[Math.floor(Math.random() * GAMES_CATALOG.length)];
                launchGame(randomGame, 'multiplayer');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" />
              New Multiplayer Lobby
            </button>
          </div>
        </div>
      </div>

      {/* Live Unlimited Multiplayer Lobbies */}
      {multiplayerRooms.length > 0 && (
        <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-500/5 flex flex-col gap-3">
          <div className="text-xs font-semibold text-indigo-400">
            Active Multiplayer Rooms ({multiplayerRooms.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {multiplayerRooms.map((room) => {
              const g = GAMES_CATALOG.find((item) => item.slug === room.gameSlug) || GAMES_CATALOG[0];
              return (
                <div
                  key={room.roomId}
                  className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {room.gameTitle}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Host: {room.hostName} · {room.players.length} players (∞) ·{' '}
                      {room.status === 'lobby' ? `${room.countdownSeconds}s countdown` : 'Live'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => launchGame(g, 'multiplayer', room)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    .enter Room
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
          {['All', ...GAME_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                category === cat
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${GAMES_CATALOG.length} games...`}
            className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Game Grid */}
      {filteredGames.length === 0 ? (
        <div className="p-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-300">No games match &ldquo;{search}&rdquo;.</p>
          <button
            type="button"
            onClick={() => { setSearch(''); setCategory('All'); }}
            className="mt-3 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
          >
            Show All {GAMES_CATALOG.length} Games
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredGames.map((game) => {
            const best = bestScores[game.slug] || 0;
            return (
              <div
                key={game.slug}
                className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500/60 transition-colors flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">#{String(game.id).padStart(3, '0')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{game.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>3D + MP</span>
                  </div>
                  <h3 className="mt-1.5 text-base font-display font-bold text-slate-900 dark:text-white">
                    {game.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {game.description}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    {best > 0 ? `Best: ${best}` : `${prefix}mp ${game.slug}`}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => launchGame(game, 'multiplayer')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-500/40 text-indigo-500 hover:bg-indigo-500/10 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      title="Start Unlimited Multiplayer (40s .enter countdown)"
                    >
                      <Users className="w-3 h-3" />
                      MP
                    </button>
                    <button
                      type="button"
                      onClick={() => launchGame(game, '3d')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" />
                      Play 3D
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
