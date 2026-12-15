import React, { useEffect, useMemo, useState } from 'react';
import {
  GAMES_CATALOG,
  applyDifficultyToConfig,
  levelToCatalogDifficulty,
  type GameDefinition,
  type GameLevel,
} from '../../shared/gamesCatalog';
import type { MultiplayerRoomPublic } from '../types/wasbot';
import { ThreeGameArena } from './ThreeGameArena';
import {
  TicTacToeEngine,
  MinesweeperEngine,
  RpsEngine,
  FootballEngine,
  DiceCasinoEngine,
} from './engines/BoardAndStrategyGames';
import {
  WordleEngine,
  HangmanEngine,
  TriviaEngine,
  SpellingEngine,
  WordCrossEngine,
} from './engines/WordAndTriviaGames';
import {
  MemoryEngine,
  MathEngine,
  SnakeEngine,
  Engine2048,
  SimonEngine,
  ReactionEngine,
} from './engines/MathMemoryArcadeGames';
import {
  MinerGameEngine,
  AircraftGameEngine,
} from './engines/MinerAndAircraftGames';
import { isSoundMuted, setSoundMuted } from './soundFx';
import {
  ArrowLeft,
  Box,
  Check,
  Copy,
  FastForward,
  Grid2X2,
  MessageSquare,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface GameStageProps {
  game: GameDefinition;
  bestScore: number;
  onSaveBestScore: (slug: string, score: number) => void;
  onBack: () => void;
  prefix: string;
  initialMode?: '3d' | '2d' | 'multiplayer';
  initialLevel?: GameLevel;
  initialSkipSetup?: boolean;
  initialRoom?: MultiplayerRoomPublic | null;
  multiplayerRooms: MultiplayerRoomPublic[];
  onRefreshRooms: () => Promise<void>;
}

const LEVELS: GameLevel[] = ['Easy', 'Mid', 'Hard'];

function levelBadgeColor(level: GameLevel): string {
  if (level === 'Easy') return 'bg-emerald-500 text-slate-950';
  if (level === 'Mid') return 'bg-amber-400 text-slate-950';
  return 'bg-rose-500 text-white';
}

export const GameStage: React.FC<GameStageProps> = ({
  game,
  bestScore,
  onSaveBestScore,
  onBack,
  prefix,
  initialMode = '3d',
  initialLevel = 'Mid',
  initialSkipSetup = false,
  initialRoom = null,
  multiplayerRooms,
  onRefreshRooms,
}) => {
  const [muted, setMuted] = useState(isSoundMuted());
  const [copied, setCopied] = useState(false);

  // Pre-Game Setup State (can be skipped immediately)
  const [inSetup, setInSetup] = useState<boolean>(() => !initialSkipSetup && !initialRoom);
  const [selectedLevel, setSelectedLevel] = useState<GameLevel>(initialLevel);
  const [stageMode, setStageMode] = useState<'3d' | '2d' | 'multiplayer'>(initialMode);
  const [playRenderMode, setPlayRenderMode] = useState<'3d' | '2d'>(initialMode === '2d' ? '2d' : '3d');

  // Game-specific Setup Knobs
  const [snakeGrid, setSnakeGrid] = useState<number>(Number(game.variantConfig.grid || 14));
  const [snakeWrap, setSnakeWrap] = useState<boolean>(Boolean(game.variantConfig.wrap));
  const [tttSize, setTttSize] = useState<number>(Number(game.variantConfig.size || 3));

  // Multi-User Setup State
  const [playerName, setPlayerName] = useState('HostPlayer');
  const [multiUserRoster, setMultiUserRoster] = useState<string[]>(['Player2']);
  const [newPlayerDraft, setNewPlayerDraft] = useState('');
  const [joinName, setJoinName] = useState('Player3');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoom?.roomId || null);
  const [moveInput, setMoveInput] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(0);

  const activeRoom = multiplayerRooms.find((r) => r.roomId === activeRoomId) || null;

  const configuredGame = useMemo<GameDefinition>(() => {
    const baseCfg = applyDifficultyToConfig(game.engine, game.variantConfig, selectedLevel);
    const nextCfg: Record<string, string | number | boolean> = { ...baseCfg };
    if (game.engine === 'snake') {
      nextCfg.grid = snakeGrid;
      nextCfg.wrap = snakeWrap;
    } else if (game.engine === 'tictactoe') {
      nextCfg.size = tttSize;
      nextCfg.winLen = tttSize >= 4 ? Math.min(4, tttSize) : 3;
    }
    return {
      ...game,
      difficulty: levelToCatalogDifficulty(selectedLevel),
      variantConfig: nextCfg,
    };
  }, [game, selectedLevel, snakeGrid, snakeWrap, tttSize]);

  const gameInstanceKey = `${configuredGame.slug}-${selectedLevel}-${snakeGrid}-${snakeWrap}-${tttSize}`;

  useEffect(() => {
    if (!activeRoom) {
      setSecondsLeft(0);
      setTurnSecondsLeft(0);
      return;
    }
    const updateTick = () => {
      if (activeRoom.status === 'lobby' && activeRoom.expiresAt) {
        setSecondsLeft(Math.max(0, Math.ceil((activeRoom.expiresAt - Date.now()) / 1000)));
      } else {
        setSecondsLeft(0);
      }
      if (activeRoom.status === 'playing' && activeRoom.turnExpiresAt) {
        setTurnSecondsLeft(Math.max(0, Math.ceil((activeRoom.turnExpiresAt - Date.now()) / 1000)));
      } else {
        setTurnSecondsLeft(0);
      }
    };
    updateTick();
    const timer = setInterval(updateTick, 500);
    return () => clearInterval(timer);
  }, [activeRoom]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const handleScore = (score: number) => {
    onSaveBestScore(game.slug, score);
  };

  const levelFlag = selectedLevel.toLowerCase();
  const cmd =
    stageMode === 'multiplayer'
      ? `${prefix}mp ${game.slug} ${levelFlag}`
      : `${prefix}start ${game.slug} ${levelFlag} skip`;

  const copyCmd = () => {
    void navigator.clipboard?.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const addRosterPlayer = () => {
    const clean = newPlayerDraft.trim();
    if (!clean) return;
    if (!multiUserRoster.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setMultiUserRoster((prev) => [...prev, clean]);
    }
    setNewPlayerDraft('');
  };

  const createRoom = async (skipLobbyCountdown = false) => {
    setRoomError(null);
    try {
      const res = await fetch('/api/multiplayer/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameSlug: configuredGame.slug,
          hostName: playerName.trim() || 'Host',
          mode: 'multiplayer',
          difficulty: selectedLevel,
          skipSetup: skipLobbyCountdown,
          playerNames: multiUserRoster,
          customGame: configuredGame.generated ? configuredGame : undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; room?: MultiplayerRoomPublic; error?: string };
      if (!res.ok || !data.ok || !data.room) throw new Error(data.error || 'Could not create room');
      setActiveRoomId(data.room.roomId);
      setStageMode('multiplayer');
      setInSetup(false);
      await onRefreshRooms();
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Failed creating room');
    }
  };

  const enterRoom = async (nameToEnter: string) => {
    if (!activeRoom) return;
    setRoomError(null);
    const clean = nameToEnter.trim() || `Player${activeRoom.players.length + 1}`;
    try {
      const res = await fetch('/api/multiplayer/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoom.roomId,
          playerId: `web-${clean.toLowerCase()}`,
          playerName: clean,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to enter room');
      await onRefreshRooms();
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Failed entering room');
    }
  };

  const launchRoomNow = async () => {
    if (!activeRoom) return;
    setRoomError(null);
    try {
      const res = await fetch('/api/multiplayer/go', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: activeRoom.roomId }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Launch failed');
      await onRefreshRooms();
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Launch failed');
    }
  };

  const sendRoomMove = async (moveValue: string) => {
    if (!activeRoom || !moveValue.trim()) return;
    setRoomError(null);
    const actor = playerName.trim() || 'Player';
    try {
      const res = await fetch('/api/multiplayer/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoom.roomId,
          playerId: `web-${actor.toLowerCase()}`,
          playerName: actor,
          move: moveValue.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Move rejected');
      setMoveInput('');
      await onRefreshRooms();
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Move failed');
    }
  };

  const handleLaunchFromSetup = async (skipAll: boolean) => {
    if (stageMode === 'multiplayer') {
      await createRoom(skipAll);
      return;
    }
    setStageMode(playRenderMode);
    setInSetup(false);
  };

  const render2DEngine = () => {
    switch (configuredGame.engine) {
      case 'tictactoe':
        return <TicTacToeEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'minesweeper':
        return <MinesweeperEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'rps':
        return <RpsEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'wordle':
        return <WordleEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'hangman':
        return <HangmanEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'trivia':
        return <TriviaEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'memory':
        return <MemoryEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'math':
        return <MathEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'snake':
        return <SnakeEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case '2048':
        return <Engine2048 key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'simon':
        return <SimonEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'reaction':
        return <ReactionEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'football':
        return <FootballEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'dicecasino':
        return <DiceCasinoEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'wordcross':
        return <WordCrossEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'spelling':
        return <SpellingEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'miner':
        return <MinerGameEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
      case 'aircraft':
        return <AircraftGameEngine key={gameInstanceKey} game={configuredGame} onScore={handleScore} />;
    }
  };

  return (
    <div className="rounded-2xl border-2 border-[#075E54]/40 dark:border-emerald-700/40 bg-white dark:bg-[#0B141A] overflow-hidden shadow-xl flex flex-col">
      {/* WhatsApp In-App Game Tab Header */}
      <div className="bg-[#075E54] dark:bg-[#202C33] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-emerald-950/30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-extrabold uppercase cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            All {GAMES_CATALOG.length} Games
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-200">
                <MessageSquare className="w-3 h-3" />
                WhatsApp Game Tab
              </span>
              <span className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase ${levelBadgeColor(selectedLevel)}`}>
                {selectedLevel}
              </span>
              {configuredGame.generated && (
                <span className="px-2 py-0.5 rounded bg-amber-300 text-slate-950 text-[10px] font-extrabold uppercase">
                  Auto-Generated
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-extrabold tracking-tight uppercase mt-0.5">
              {configuredGame.title}
            </h2>
            <div className="flex items-center gap-2 text-xs text-emerald-100/85">
              <span className="font-mono font-bold">#{String(configuredGame.id).padStart(3, '0')}</span>
              <span aria-hidden="true">·</span>
              <span>{configuredGame.category}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-bold">Best: {bestScore}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-lg bg-black/25 border border-white/15">
            <button
              type="button"
              onClick={() => setInSetup(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-extrabold uppercase cursor-pointer ${
                inSetup ? 'bg-amber-400 text-slate-950' : 'text-white/85 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Setup
            </button>
            <button
              type="button"
              onClick={() => {
                setStageMode('3d');
                setPlayRenderMode('3d');
                setInSetup(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-extrabold uppercase cursor-pointer ${
                !inSetup && stageMode === '3d' ? 'bg-emerald-500 text-slate-950' : 'text-white/85 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              3D Game
            </button>
            <button
              type="button"
              onClick={() => {
                setStageMode('2d');
                setPlayRenderMode('2d');
                setInSetup(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-extrabold uppercase cursor-pointer ${
                !inSetup && stageMode === '2d' ? 'bg-white text-slate-950' : 'text-white/85 hover:text-white'
              }`}
            >
              <Grid2X2 className="w-3.5 h-3.5" />
              2D Board
            </button>
            <button
              type="button"
              onClick={() => {
                setStageMode('multiplayer');
                setInSetup(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-extrabold uppercase cursor-pointer ${
                !inSetup && stageMode === 'multiplayer' ? 'bg-indigo-500 text-white' : 'text-white/85 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Multi-User (∞)
            </button>
          </div>

          <button
            type="button"
            onClick={copyCmd}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 font-mono text-xs font-bold text-white cursor-pointer whitespace-nowrap"
            title="Copy WhatsApp bot command"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            {cmd}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label={muted ? 'Unmute game audio' : 'Mute game audio'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-6 flex flex-col gap-5">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 text-center">
          {configuredGame.description}
        </p>

        {/* PRE-GAME SETUP SCREEN (Configurable or Skip Immediately) */}
        {inSetup ? (
          <div className="max-w-3xl w-full mx-auto rounded-2xl border-2 border-emerald-500/35 bg-slate-50 dark:bg-[#111B21] p-6 flex flex-col gap-6 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Pre-Game Setup Tab
                </div>
                <h3 className="text-xl font-display font-extrabold uppercase text-slate-900 dark:text-white">
                  Configure Level, Arena &amp; Multi-User Setup
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void handleLaunchFromSetup(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold uppercase cursor-pointer shadow-sm"
              >
                <FastForward className="w-4 h-4" />
                Skip Setup &amp; Play Now
              </button>
            </div>

            {/* 1. Difficulty Level (Easy / Mid / Hard) */}
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                1. Difficulty Level (All Games)
              </label>
              <div className="grid grid-cols-3 gap-3">
                {LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSelectedLevel(lvl)}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      selectedLevel === lvl
                        ? lvl === 'Easy'
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                          : lvl === 'Mid'
                          ? 'border-amber-400 bg-amber-400/15 text-amber-900 dark:text-amber-200'
                          : 'border-rose-500 bg-rose-500/15 text-rose-900 dark:text-rose-200'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202C33] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-sm font-display font-extrabold uppercase">{lvl}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      {lvl === 'Easy'
                        ? 'Relaxed pace, starter grids & extra lives'
                        : lvl === 'Mid'
                        ? 'Balanced standard competitive rules'
                        : 'Fast speed, larger hazards & smart bot AI'}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Solo vs Multi-User Mode */}
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                2. Play Mode &amp; View
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStageMode('3d');
                    setPlayRenderMode('3d');
                  }}
                  className={`p-3.5 rounded-xl border-2 text-left cursor-pointer ${
                    stageMode !== 'multiplayer' && playRenderMode === '3d'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202C33]'
                  }`}
                >
                  <div className="text-sm font-extrabold uppercase text-slate-900 dark:text-white">Solo · 3D Arena</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Play solo vs Bot in WebGL 3D
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStageMode('2d');
                    setPlayRenderMode('2d');
                  }}
                  className={`p-3.5 rounded-xl border-2 text-left cursor-pointer ${
                    stageMode !== 'multiplayer' && playRenderMode === '2d'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202C33]'
                  }`}
                >
                  <div className="text-sm font-extrabold uppercase text-slate-900 dark:text-white">Solo · Classic 2D</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Big high-contrast 2D tactical grid
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setStageMode('multiplayer')}
                  className={`p-3.5 rounded-xl border-2 text-left cursor-pointer ${
                    stageMode === 'multiplayer'
                      ? 'border-indigo-500 bg-indigo-500/15'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#202C33]'
                  }`}
                >
                  <div className="text-sm font-extrabold uppercase text-indigo-600 dark:text-indigo-300">
                    Multi-User Setup (∞)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Add players &amp; open WhatsApp/Web room
                  </div>
                </button>
              </div>
            </div>

            {/* 3. Multi-User Roster Setup */}
            {stageMode === 'multiplayer' && (
              <div className="p-4 rounded-xl border border-indigo-500/40 bg-indigo-500/5 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                  Multi-User Player Roster (Unlimited Players)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Host Player Name
                    </label>
                    <input
                      type="text"
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202C33] text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Add Extra Player
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newPlayerDraft}
                        onChange={(e) => setNewPlayerDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addRosterPlayer();
                          }
                        }}
                        placeholder="e.g. Alex, Ada..."
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202C33] text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={addRosterPlayer}
                        className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-xs font-bold">
                    Host: {playerName || 'Host'}
                  </span>
                  {multiUserRoster.map((name, idx) => (
                    <span
                      key={`${name}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#202C33] border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100"
                    >
                      {name}
                      <button
                        type="button"
                        onClick={() => setMultiUserRoster((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-500 hover:text-rose-400 cursor-pointer"
                        aria-label={`Remove ${name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Game-Specific Setup Controls (Snake Grid/Wrap, TTT Grid) */}
            {configuredGame.engine === 'snake' && (
              <div className="p-4 rounded-xl border border-emerald-500/30 bg-white dark:bg-[#202C33] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-extrabold uppercase text-slate-900 dark:text-white">
                    Snake Arena Size &amp; Multi-Step Controls
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Supports single steps or multi-step boosts like <code className="font-mono font-bold text-emerald-500">up×3</code>,{' '}
                    <code className="font-mono font-bold text-emerald-500">down×2</code>, <code className="font-mono font-bold text-emerald-500">right×4</code>.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[10, 12, 14, 16].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setSnakeGrid(sz)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-extrabold cursor-pointer border ${
                        snakeGrid === sz
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {sz}×{sz}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setSnakeWrap((w) => !w)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold uppercase cursor-pointer border ${
                      snakeWrap
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    Portal Wrap: {snakeWrap ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            )}

            {configuredGame.engine === 'tictactoe' && (
              <div className="p-4 rounded-xl border border-emerald-500/30 bg-white dark:bg-[#202C33] flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs font-extrabold uppercase text-slate-900 dark:text-white">
                  Board Size
                </div>
                <div className="flex items-center gap-2">
                  {[3, 4, 5].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setTttSize(sz)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-extrabold cursor-pointer border ${
                        tttSize === sz
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {sz}×{sz}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {roomError && <p className="text-xs font-bold text-rose-500">{roomError}</p>}

            {/* Launch Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => void handleLaunchFromSetup(false)}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold uppercase tracking-wide cursor-pointer shadow-md"
              >
                <Play className="w-4 h-4" />
                {stageMode === 'multiplayer' ? 'Open Multi-User Lobby (40s)' : `Start ${selectedLevel} Game`}
              </button>
              {stageMode === 'multiplayer' && (
                <button
                  type="button"
                  onClick={() => void createRoom(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold uppercase tracking-wide cursor-pointer shadow-md"
                >
                  <FastForward className="w-4 h-4" />
                  Skip Lobby &amp; Play Multi-User Now
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {stageMode === '3d' && (
              <ThreeGameArena key={`${gameInstanceKey}-3d`} game={configuredGame} onScore={handleScore} />
            )}

            {stageMode === '2d' && (
              <div className="min-h-[380px] flex items-center justify-center py-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111B21] p-4">
                {render2DEngine()}
              </div>
            )}

            {stageMode === 'multiplayer' && (
              <div className="flex flex-col gap-5 rounded-2xl border-2 border-indigo-500/30 bg-slate-50 dark:bg-[#111B21] p-5">
                {!activeRoom ? (
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="space-y-1">
                      <h4 className="text-base font-display font-extrabold uppercase text-slate-900 dark:text-white">
                        Unlimited Multi-User Room · {selectedLevel}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Host a room with unlimited players. Friends can join via{' '}
                        <code className="font-mono font-bold text-emerald-500">.enter</code> in WhatsApp or right here!
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="text"
                        value={playerName}
                        onChange={(e) => setPlayerName(e.target.value)}
                        placeholder="Host name"
                        className="w-36 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202C33] text-xs font-bold text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void createRoom(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold uppercase cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Open 40s Lobby
                      </button>
                      <button
                        type="button"
                        onClick={() => void createRoom(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold uppercase cursor-pointer"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                        Skip &amp; Play Now
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div>
                        <div className="text-xs font-extrabold text-indigo-500 uppercase tabular-nums">
                          Room {activeRoom.chatId} · {activeRoom.difficulty} ·{' '}
                          {activeRoom.status === 'setup'
                            ? 'Pre-Game Setup'
                            : activeRoom.status === 'lobby'
                            ? `Join Countdown ${secondsLeft}s`
                            : `Match Live · 30s Turn Clock: ${turnSecondsLeft}s`}
                        </div>
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-200 mt-1">
                          Players ({activeRoom.players.length} / Unlimited):{' '}
                          {activeRoom.players.map((p) => `${p.symbol} ${p.name} (${p.score})`).join(' · ')}
                        </div>
                      </div>

                      {(activeRoom.status === 'lobby' || activeRoom.status === 'setup') && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={joinName}
                            onChange={(e) => setJoinName(e.target.value)}
                            placeholder="Player name"
                            className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202C33] text-xs text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => void enterRoom(joinName)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold uppercase cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            .enter Join
                          </button>
                          <button
                            type="button"
                            onClick={() => void launchRoomNow()}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold uppercase cursor-pointer"
                          >
                            .go Start Now
                          </button>
                        </div>
                      )}
                    </div>

                    {/* WhatsApp Chat Bubble Preview of Live Board */}
                    <div className="rounded-xl bg-[#EFEAE2] dark:bg-[#0B141A] border border-slate-300 dark:border-slate-800 p-4">
                      <div className="max-w-2xl rounded-xl bg-white dark:bg-[#202C33] border border-emerald-500/30 p-4 shadow-sm">
                        <pre className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap font-mono leading-relaxed overflow-x-auto">
                          {activeRoom.lastMessage || activeRoom.boardSummary}
                        </pre>
                      </div>
                    </div>

                    {activeRoom.status === 'playing' && (
                      <div className="flex flex-col gap-2">
                        {(configuredGame.engine === 'snake' || configuredGame.engine === 'miner') && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {['up', 'down', 'left', 'right', 'up×2', 'down×2', 'left×2', 'right×2'].map((mv) => (
                              <button
                                key={mv}
                                type="button"
                                onClick={() => void sendRoomMove(mv)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-extrabold uppercase cursor-pointer"
                              >
                                {mv}
                              </button>
                            ))}
                          </div>
                        )}
                        {configuredGame.engine === 'aircraft' && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {['left', 'fire', 'right', '1', '2', '3', '4', '5', '6', '7'].map((mv) => (
                              <button
                                key={mv}
                                type="button"
                                onClick={() => void sendRoomMove(mv)}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-mono font-extrabold uppercase cursor-pointer"
                              >
                                {mv}
                              </button>
                            ))}
                          </div>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void sendRoomMove(moveInput);
                          }}
                          className="flex flex-wrap gap-2"
                        >
                          <input
                            type="text"
                            value={playerName}
                            onChange={(e) => setPlayerName(e.target.value)}
                            placeholder="Acting player"
                            className="w-36 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202C33] text-xs font-bold text-slate-900 dark:text-white"
                          />
                          <input
                            type="text"
                            value={moveInput}
                            onChange={(e) => setMoveInput(e.target.value)}
                            placeholder={
                              configuredGame.engine === 'snake' || configuredGame.engine === 'miner'
                                ? 'Enter move (e.g. up×2, right×3, down)...'
                                : configuredGame.engine === 'aircraft'
                                ? 'Enter move (e.g. fire, left, right, 3 fire)...'
                                : 'Enter move (e.g. 5, rock, 2 3, guess)...'
                            }
                            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#202C33] text-xs text-slate-900 dark:text-white"
                          />
                          <button
                            type="submit"
                            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold uppercase cursor-pointer"
                          >
                            Send Move
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                )}

                {roomError && <p className="text-xs font-bold text-rose-500">{roomError}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
