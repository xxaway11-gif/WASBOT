import React, { useEffect, useState } from 'react';
import { GAMES_CATALOG } from '../../shared/gamesCatalog';
import type { GameDefinition } from '../../shared/gamesCatalog';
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
import { isSoundMuted, setSoundMuted } from './soundFx';
import { ArrowLeft, Box, Check, Copy, Grid2X2, Play, Users, Volume2, VolumeX } from 'lucide-react';

interface GameStageProps {
  game: GameDefinition;
  bestScore: number;
  onSaveBestScore: (slug: string, score: number) => void;
  onBack: () => void;
  prefix: string;
  initialMode?: '3d' | '2d' | 'multiplayer';
  initialRoom?: MultiplayerRoomPublic | null;
  multiplayerRooms: MultiplayerRoomPublic[];
  onRefreshRooms: () => Promise<void>;
}

export const GameStage: React.FC<GameStageProps> = ({
  game,
  bestScore,
  onSaveBestScore,
  onBack,
  prefix,
  initialMode = '3d',
  initialRoom = null,
  multiplayerRooms,
  onRefreshRooms,
}) => {
  const [muted, setMuted] = useState(isSoundMuted());
  const [copied, setCopied] = useState(false);
  const [stageMode, setStageMode] = useState<'3d' | '2d' | 'multiplayer'>(initialMode);
  const [playerName, setPlayerName] = useState('HostPlayer');
  const [joinName, setJoinName] = useState('Player2');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoom?.roomId || null);
  const [moveInput, setMoveInput] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState<number>(0);

  const activeRoom = multiplayerRooms.find((r) => r.roomId === activeRoomId) || null;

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

  const cmd = stageMode === 'multiplayer' ? `${prefix}mp ${game.slug}` : `${prefix}start ${game.slug}`;
  const copyCmd = () => {
    void navigator.clipboard?.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const createRoom = async () => {
    setRoomError(null);
    try {
      const res = await fetch('/api/multiplayer/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameSlug: game.slug,
          hostName: playerName.trim() || 'Host',
          mode: 'multiplayer',
        }),
      });
      const data = (await res.json()) as { ok?: boolean; room?: MultiplayerRoomPublic; error?: string };
      if (!res.ok || !data.ok || !data.room) throw new Error(data.error || 'Could not create room');
      setActiveRoomId(data.room.roomId);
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

  const sendRoomMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !moveInput.trim()) return;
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
          move: moveInput.trim(),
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

  const render2DEngine = () => {
    switch (game.engine) {
      case 'tictactoe':
        return <TicTacToeEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'minesweeper':
        return <MinesweeperEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'rps':
        return <RpsEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'wordle':
        return <WordleEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'hangman':
        return <HangmanEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'trivia':
        return <TriviaEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'memory':
        return <MemoryEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'math':
        return <MathEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'snake':
        return <SnakeEngine key={game.slug} game={game} onScore={handleScore} />;
      case '2048':
        return <Engine2048 key={game.slug} game={game} onScore={handleScore} />;
      case 'simon':
        return <SimonEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'reaction':
        return <ReactionEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'football':
        return <FootballEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'dicecasino':
        return <DiceCasinoEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'wordcross':
        return <WordCrossEngine key={game.slug} game={game} onScore={handleScore} />;
      case 'spelling':
        return <SpellingEngine key={game.slug} game={game} onScore={handleScore} />;
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All {GAMES_CATALOG.length} Games
          </button>
          <div>
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              {game.title}
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>#{game.id}</span>
              <span aria-hidden="true">·</span>
              <span>{game.category}</span>
              <span aria-hidden="true">·</span>
              <span>{game.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Best: {bestScore}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setStageMode('3d')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                stageMode === '3d' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              3D Game
            </button>
            <button
              type="button"
              onClick={() => setStageMode('2d')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                stageMode === '2d' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Grid2X2 className="w-3.5 h-3.5" />
              Classic 2D
            </button>
            <button
              type="button"
              onClick={() => setStageMode('multiplayer')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                stageMode === 'multiplayer' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Multiplayer (∞)
            </button>
          </div>

          <button
            type="button"
            onClick={copyCmd}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-700 dark:text-slate-300 hover:border-emerald-500 cursor-pointer whitespace-nowrap"
            title="Copy WhatsApp bot command"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {cmd}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={muted ? 'Unmute game audio' : 'Mute game audio'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <p className="text-sm text-slate-600 dark:text-slate-300 text-center">{game.description}</p>

      {stageMode === '3d' && <ThreeGameArena key={`${game.slug}-3d`} game={game} onScore={handleScore} />}

      {stageMode === '2d' && (
        <div className="min-h-[340px] flex items-center justify-center py-4">{render2DEngine()}</div>
      )}

      {stageMode === 'multiplayer' && (
        <div className="flex flex-col gap-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-5">
          {!activeRoom ? (
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1">
                <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Unlimited Multiplayer Lobby (40-Second .enter Countdown)
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Play with unlimited human players instead of Bot. Others enter via <code className="font-mono text-emerald-500">.enter</code> in WhatsApp or right here during the 40s countdown.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Your name"
                  className="w-36 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void createRoom()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start MP Lobby (40s)
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-xs font-semibold text-indigo-500 uppercase tabular-nums">
                    Room {activeRoom.chatId} ·{' '}
                    {activeRoom.status === 'lobby'
                      ? `Join Countdown ${secondsLeft}s`
                      : `Match Live · 30s Turn Clock: ${turnSecondsLeft}s`}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Players ({activeRoom.players.length} / Unlimited): {activeRoom.players.map((p) => `${p.symbol} ${p.name} (${p.score})`).join(' · ')}
                  </div>
                </div>

                {activeRoom.status === 'lobby' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={joinName}
                      onChange={(e) => setJoinName(e.target.value)}
                      placeholder="Player name"
                      className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void enterRoom(joinName)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      .enter Join
                    </button>
                    <button
                      type="button"
                      onClick={() => void launchRoomNow()}
                      className="px-3 py-1.5 rounded-lg border border-indigo-500 text-indigo-500 hover:bg-indigo-500/10 text-xs font-semibold cursor-pointer"
                    >
                      .go Start Now
                    </button>
                  </div>
                )}
              </div>

              <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs whitespace-pre-wrap font-mono leading-relaxed overflow-x-auto">
                {activeRoom.lastMessage || activeRoom.boardSummary}
              </pre>

              {activeRoom.status === 'playing' && (
                <form onSubmit={(e) => void sendRoomMove(e)} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder="Acting player"
                    className="w-36 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={moveInput}
                    onChange={(e) => setMoveInput(e.target.value)}
                    placeholder="Enter move (e.g. 5, right, rock, 2 3)..."
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Send Move
                  </button>
                </form>
              )}
            </div>
          )}

          {roomError && <p className="text-xs text-rose-500">{roomError}</p>}
        </div>
      )}
    </div>
  );
};
