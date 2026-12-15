import React, { useState } from 'react';
import type { GameDefinition } from '../../shared/gamesCatalog';
import { TicTacToeEngine, MinesweeperEngine, RpsEngine } from './engines/BoardAndStrategyGames';
import { WordleEngine, HangmanEngine, TriviaEngine } from './engines/WordAndTriviaGames';
import {
  MemoryEngine,
  MathEngine,
  SnakeEngine,
  Engine2048,
  SimonEngine,
  ReactionEngine,
} from './engines/MathMemoryArcadeGames';
import { isSoundMuted, setSoundMuted } from './soundFx';
import { ArrowLeft, Copy, Check, Volume2, VolumeX } from 'lucide-react';

interface GameStageProps {
  game: GameDefinition;
  bestScore: number;
  onSaveBestScore: (slug: string, score: number) => void;
  onBack: () => void;
  prefix: string;
}

export const GameStage: React.FC<GameStageProps> = ({
  game,
  bestScore,
  onSaveBestScore,
  onBack,
  prefix,
}) => {
  const [muted, setMuted] = useState(isSoundMuted());
  const [copied, setCopied] = useState(false);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const handleScore = (score: number) => {
    onSaveBestScore(game.slug, score);
  };

  const cmd = `${prefix}start ${game.slug}`;
  const copyCmd = () => {
    void navigator.clipboard?.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const renderEngine = () => {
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
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All 108 Games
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

        <div className="flex items-center gap-2">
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

      <div className="min-h-[340px] flex items-center justify-center py-4">
        {renderEngine()}
      </div>
    </div>
  );
};
