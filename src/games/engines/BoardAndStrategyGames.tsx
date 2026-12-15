import React, { useState, useEffect, useCallback } from 'react';
import type { GameDefinition } from '../../../shared/gamesCatalog';
import { sfx } from '../soundFx';
import { Flag, RotateCcw } from 'lucide-react';

interface EngineProps {
  game: GameDefinition;
  onScore: (score: number) => void;
}

/* ==================== 1. TIC TAC TOE ENGINE ==================== */
function getLines(size: number, winLen: number): number[][] {
  const lines: number[][] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      // Horizontal
      if (c + winLen <= size) {
        lines.push(Array.from({ length: winLen }, (_, k) => r * size + (c + k)));
      }
      // Vertical
      if (r + winLen <= size) {
        lines.push(Array.from({ length: winLen }, (_, k) => (r + k) * size + c));
      }
      // Diag down-right
      if (r + winLen <= size && c + winLen <= size) {
        lines.push(Array.from({ length: winLen }, (_, k) => (r + k) * size + (c + k)));
      }
      // Diag down-left
      if (r + winLen <= size && c - winLen + 1 >= 0) {
        lines.push(Array.from({ length: winLen }, (_, k) => (r + k) * size + (c - k)));
      }
    }
  }
  return lines;
}

export const TicTacToeEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const size = Number(game.variantConfig.size || 3);
  const winLen = Number(game.variantConfig.winLen || size);
  const misere = Boolean(game.variantConfig.misere);
  const smartAi = Boolean(game.variantConfig.smartAi);
  const lines = getLines(size, winLen);

  const [board, setBoard] = useState<Array<'X' | 'O' | null>>(() => Array(size * size).fill(null));
  const [status, setStatus] = useState<'playing' | 'won' | 'lost' | 'draw'>('playing');
  const [botThinking, setBotThinking] = useState(false);
  const [wins, setWins] = useState(0);

  const evaluate = useCallback(
    (b: Array<'X' | 'O' | null>): 'X' | 'O' | 'DRAW' | null => {
      for (const line of lines) {
        const first = b[line[0]];
        if (first && line.every((idx) => b[idx] === first)) {
          return first;
        }
      }
      return b.every(Boolean) ? 'DRAW' : null;
    },
    [lines]
  );

  const reset = () => {
    setBoard(Array(size * size).fill(null));
    setStatus('playing');
    setBotThinking(false);
  };

  const finishWithRawWinner = useCallback(
    (raw: 'X' | 'O' | 'DRAW') => {
      if (raw === 'DRAW') {
        setStatus('draw');
        sfx.move();
        return;
      }
      const playerWon = misere ? raw === 'O' : raw === 'X';
      if (playerWon) {
        setStatus('won');
        setWins((w) => {
          const next = w + 1;
          onScore(next * 100);
          return next;
        });
        sfx.win();
      } else {
        setStatus('lost');
        sfx.fail();
      }
    },
    [misere, onScore]
  );

  const handleCellClick = (idx: number) => {
    if (status !== 'playing' || botThinking || board[idx] !== null) return;
    const next = [...board];
    next[idx] = 'X';
    setBoard(next);
    sfx.move();

    const raw = evaluate(next);
    if (raw) {
      finishWithRawWinner(raw);
      return;
    }

    setBotThinking(true);
    setTimeout(() => {
      const empties = next.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
      if (empties.length === 0) {
        setBotThinking(false);
        return;
      }
      let pick = empties[Math.floor(Math.random() * empties.length)];
      if (smartAi) {
        // Try winning or blocking move (inverted if misere)
        for (const candidate of empties) {
          const testO = [...next];
          testO[candidate] = 'O';
          const resO = evaluate(testO);
          if (!misere && resO === 'O') {
            pick = candidate;
            break;
          }
          const testX = [...next];
          testX[candidate] = 'X';
          const resX = evaluate(testX);
          if (!misere && resX === 'X') {
            pick = candidate;
          }
        }
        if (misere) {
          const safe = empties.filter((c) => {
            const testO = [...next];
            testO[c] = 'O';
            return evaluate(testO) !== 'O';
          });
          if (safe.length > 0) {
            pick = safe[Math.floor(Math.random() * safe.length)];
          }
        }
      }
      next[pick] = 'O';
      setBoard(next);
      setBotThinking(false);
      sfx.move();
      const after = evaluate(next);
      if (after) {
        finishWithRawWinner(after);
      }
    }, 360);
  };

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-300 tabular-nums">
        <span>You: <strong className="text-emerald-600 dark:text-emerald-400">X</strong></span>
        <span aria-hidden="true">·</span>
        <span>Bot: <strong className="text-amber-600 dark:text-amber-400">O</strong></span>
        <span aria-hidden="true">·</span>
        <span>{misere ? `Avoid ${winLen} in a row` : `Connect ${winLen} in a row`}</span>
        <span aria-hidden="true">·</span>
        <span>Streak Wins: <strong>{wins}</strong></span>
      </div>

      <div
        className="grid gap-2.5"
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      >
        {board.map((cell, i) => (
          <button
            key={i}
            type="button"
            onClick={() => handleCellClick(i)}
            disabled={Boolean(cell) || status !== 'playing' || botThinking}
            className={`w-16 h-16 sm:w-20 sm:h-20 rounded-xl border text-2xl font-display font-bold transition-colors flex items-center justify-center ${
              cell === 'X'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                : cell === 'O'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 cursor-pointer'
            }`}
          >
            {cell}
          </button>
        ))}
      </div>

      <div className="h-8 flex items-center gap-4">
        {status === 'playing' ? (
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {botThinking ? 'Bot is calculating move...' : 'Your turn — select an open square'}
          </span>
        ) : (
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {status === 'won' ? 'Victory! You outsmarted the bot.' : status === 'lost' ? 'Bot took this round.' : 'Draw — evenly matched.'}
            </span>
            <button
              type="button"
              onClick={reset}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Play Again
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/* ==================== 2. MINESWEEPER ENGINE ==================== */
interface MineCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
}

function buildMineBoard(size: number, mineCount: number, safeIdx: number): MineCell[] {
  const total = size * size;
  const cells: MineCell[] = Array.from({ length: total }, () => ({
    mine: false,
    revealed: false,
    flagged: false,
    adjacent: 0,
  }));

  const candidates = Array.from({ length: total }, (_, i) => i).filter((i) => i !== safeIdx);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  for (let k = 0; k < Math.min(mineCount, candidates.length); k++) {
    cells[candidates[k]].mine = true;
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let adj = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && cells[nr * size + nc].mine) {
            adj++;
          }
        }
      }
      cells[r * size + c].adjacent = adj;
    }
  }
  return cells;
}

export const MinesweeperEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const size = Number(game.variantConfig.size || 8);
  const mines = Number(game.variantConfig.mines || 10);

  const [cells, setCells] = useState<MineCell[] | null>(null);
  const [flagMode, setFlagMode] = useState(false);
  const [outcome, setOutcome] = useState<'playing' | 'won' | 'lost'>('playing');

  const reset = () => {
    setCells(null);
    setOutcome('playing');
    setFlagMode(false);
  };

  const revealCell = (idx: number) => {
    if (outcome !== 'playing') return;
    let board = cells ? cells.map((c) => ({ ...c })) : buildMineBoard(size, mines, idx);

    if (flagMode) {
      if (!board[idx].revealed) {
        board[idx].flagged = !board[idx].flagged;
        setCells(board);
        sfx.move();
      }
      return;
    }

    if (board[idx].flagged || board[idx].revealed) return;

    if (board[idx].mine) {
      board.forEach((c) => {
        if (c.mine) c.revealed = true;
      });
      setCells(board);
      setOutcome('lost');
      sfx.fail();
      return;
    }

    const queue = [idx];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (board[cur].revealed || board[cur].flagged) continue;
      board[cur].revealed = true;
      if (board[cur].adjacent === 0) {
        const r = Math.floor(cur / size);
        const c = cur % size;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
              const ni = nr * size + nc;
              if (!board[ni].revealed && !board[ni].mine) queue.push(ni);
            }
          }
        }
      }
    }

    const safeRevealed = board.filter((c) => !c.mine && c.revealed).length;
    const totalSafe = size * size - mines;
    setCells(board);
    sfx.move();

    if (safeRevealed >= totalSafe) {
      setOutcome('won');
      onScore(size * mines * 10);
      sfx.win();
    }
  };

  const displayCells =
    cells ||
    Array.from({ length: size * size }, () => ({
      mine: false,
      revealed: false,
      flagged: false,
      adjacent: 0,
    }));

  const flagsUsed = displayCells.filter((c) => c.flagged).length;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          Mines: {mines} · Flags: {flagsUsed}
        </span>
        <button
          type="button"
          onClick={() => setFlagMode((f) => !f)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            flagMode
              ? 'bg-amber-500/20 border-amber-500 text-amber-600 dark:text-amber-300'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          <Flag className="w-3.5 h-3.5" />
          {flagMode ? 'Flag Mode: ON' : 'Flag Mode: OFF'}
        </button>
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      <div
        className="grid gap-1 p-2 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-300 dark:border-slate-800"
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      >
        {displayCells.map((cell, i) => (
          <button
            key={i}
            type="button"
            onClick={() => revealCell(i)}
            onContextMenu={(e) => {
              e.preventDefault();
              if (!cells) return;
              if (!cell.revealed && outcome === 'playing') {
                const copy = cells.map((c) => ({ ...c }));
                copy[i].flagged = !copy[i].flagged;
                setCells(copy);
              }
            }}
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-md text-xs font-mono font-bold transition-colors flex items-center justify-center ${
              cell.revealed
                ? cell.mine
                  ? 'bg-red-600 text-white'
                  : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                : cell.flagged
                ? 'bg-amber-500/25 border border-amber-500 text-amber-600 dark:text-amber-300'
                : 'bg-slate-300 dark:bg-slate-700 hover:bg-slate-400/60 dark:hover:bg-slate-600 cursor-pointer'
            }`}
          >
            {cell.revealed
              ? cell.mine
                ? '*'
                : cell.adjacent > 0
                ? cell.adjacent
                : ''
              : cell.flagged
              ? 'F'
              : ''}
          </button>
        ))}
      </div>

      {outcome !== 'playing' && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {outcome === 'won' ? 'Sector cleared! All safe cells uncovered.' : 'Mine triggered!'}
          </span>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
          >
            Play Again
          </button>
        </div>
      )}
    </div>
  );
};

/* ==================== 3. RPS & TRIAD DUEL ENGINE ==================== */
const RPS_SETS: Record<string, { moves: string[]; beats: Record<string, string[]> }> = {
  classic: {
    moves: ['Rock', 'Paper', 'Scissors'],
    beats: { Rock: ['Scissors'], Paper: ['Rock'], Scissors: ['Paper'] },
  },
  spock: {
    moves: ['Rock', 'Paper', 'Scissors', 'Lizard', 'Spock'],
    beats: {
      Rock: ['Scissors', 'Lizard'],
      Paper: ['Rock', 'Spock'],
      Scissors: ['Paper', 'Lizard'],
      Lizard: ['Spock', 'Paper'],
      Spock: ['Scissors', 'Rock'],
    },
  },
  elements: {
    moves: ['Fire', 'Water', 'Grass'],
    beats: { Fire: ['Grass'], Water: ['Fire'], Grass: ['Water'] },
  },
  rpg: {
    moves: ['Knight', 'Archer', 'Mage'],
    beats: { Knight: ['Archer'], Archer: ['Mage'], Mage: ['Knight'] },
  },
  cyber: {
    moves: ['Firewall', 'Exploit', 'Patch'],
    beats: { Firewall: ['Exploit'], Exploit: ['Patch'], Patch: ['Firewall'] },
  },
  celestial: {
    moves: ['Sun', 'Moon', 'Eclipse'],
    beats: { Sun: ['Moon'], Moon: ['Eclipse'], Eclipse: ['Sun'] },
  },
};

export const RpsEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const modeKey = String(game.variantConfig.mode || 'classic');
  const targetWins = Number(game.variantConfig.targetWins || 3);
  const rules = RPS_SETS[modeKey] || RPS_SETS.classic;

  const [playerWins, setPlayerWins] = useState(0);
  const [botWins, setBotWins] = useState(0);
  const [roundResult, setRoundResult] = useState<string>('Choose your move to start the match.');
  const [matchOver, setMatchOver] = useState(false);

  const playMove = (move: string) => {
    if (matchOver) return;
    const botMove = rules.moves[Math.floor(Math.random() * rules.moves.length)];
    if (move === botMove) {
      setRoundResult(`Both picked ${move} — Draw round.`);
      sfx.move();
      return;
    }
    const pWin = rules.beats[move]?.includes(botMove);
    if (pWin) {
      const nextP = playerWins + 1;
      setPlayerWins(nextP);
      setRoundResult(`${move} defeats ${botMove} — You take the point.`);
      sfx.win();
      if (nextP >= targetWins) {
        setMatchOver(true);
        onScore(nextP * 100 - botWins * 20);
      }
    } else {
      const nextB = botWins + 1;
      setBotWins(nextB);
      setRoundResult(`${botMove} defeats ${move} — Bot takes the point.`);
      sfx.fail();
      if (nextB >= targetWins) {
        setMatchOver(true);
      }
    }
  };

  const reset = () => {
    setPlayerWins(0);
    setBotWins(0);
    setRoundResult('Choose your move to start the match.');
    setMatchOver(false);
  };

  return (
    <div className="flex flex-col items-center gap-6 max-w-lg w-full">
      <div className="flex items-center justify-center gap-8 text-center tabular-nums">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">You</div>
          <div className="text-3xl font-display font-bold text-emerald-600 dark:text-emerald-400">{playerWins}</div>
        </div>
        <div className="text-xs text-slate-400 font-mono">First to {targetWins}</div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Bot</div>
          <div className="text-3xl font-display font-bold text-amber-600 dark:text-amber-400">{botWins}</div>
        </div>
      </div>

      <p className="text-sm text-slate-700 dark:text-slate-200 text-center min-h-[24px]">{roundResult}</p>

      <div className="flex flex-wrap justify-center gap-2.5">
        {rules.moves.map((m) => (
          <button
            key={m}
            type="button"
            disabled={matchOver}
            onClick={() => playMove(m)}
            className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors disabled:opacity-40 cursor-pointer"
          >
            {m}
          </button>
        ))}
      </div>

      {matchOver && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {playerWins >= targetWins ? 'Match Victory!' : 'Bot Won the Match'}
          </span>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
          >
            Play Again
          </button>
        </div>
      )}
    </div>
  );
};

/* ==================== 4. FOOTBALL PENALTY SHOOTOUT ENGINE (30s CLOCK) ==================== */
const GOAL_ZONES = [
  { id: 1, label: 'Top-Left', short: '1 · TL' },
  { id: 2, label: 'Top-Center', short: '2 · TC' },
  { id: 3, label: 'Top-Right', short: '3 · TR' },
  { id: 4, label: 'Bottom-Left', short: '4 · BL' },
  { id: 5, label: 'Bottom-Right', short: '5 · BR' },
];

export const FootballEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const totalRounds = Number(game.variantConfig.rounds || 5);
  const keeperSkill = Number(game.variantConfig.keeperSkill || 0.45);
  const [round, setRound] = useState(1);
  const [goals, setGoals] = useState(0);
  const [saves, setSaves] = useState(0);
  const [keeperPos, setKeeperPos] = useState<number>(2);
  const [ballPos, setBallPos] = useState<number | null>(null);
  const [resultText, setResultText] = useState('Pick a corner (1–5) to take your penalty kick!');
  const [finished, setFinished] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(30);

  const shootCorner = useCallback(
    (zoneId: number) => {
      if (finished) return;
      const smartDive = Math.random() < keeperSkill ? zoneId : Math.floor(Math.random() * 5) + 1;
      setKeeperPos(smartDive);
      setBallPos(zoneId);
      setSecondsLeft(30);

      const scored = zoneId !== smartDive;
      const nextGoals = scored ? goals + 1 : goals;
      const nextSaves = scored ? saves : saves + 1;
      if (scored) {
        setGoals(nextGoals);
        sfx.win();
        onScore(nextGoals * 120);
        setResultText(`GOOOAL! You buried corner #${zoneId}, keeper dove #${smartDive}!`);
      } else {
        setSaves(nextSaves);
        sfx.fail();
        setResultText(`SAVED! Keeper dove right to corner #${smartDive}!`);
      }

      if (round >= totalRounds) {
        setFinished(true);
      } else {
        setRound((r) => r + 1);
      }
    },
    [finished, goals, keeperSkill, onScore, round, saves, totalRounds]
  );

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          const autoZone = Math.floor(Math.random() * 5) + 1;
          shootCorner(autoZone);
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [finished, shootCorner]);

  const reset = () => {
    setRound(1);
    setGoals(0);
    setSaves(0);
    setKeeperPos(2);
    setBallPos(null);
    setFinished(false);
    setSecondsLeft(30);
    setResultText('Pick a corner (1–5) to take your penalty kick!');
  };

  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-lg">
      <div className="w-full flex items-center justify-between text-xs font-mono tabular-nums">
        <span className="text-slate-700 dark:text-slate-200 font-semibold">
          Kick {Math.min(round, totalRounds)}/{totalRounds} · Goals: <strong className="text-emerald-500">{goals}</strong> · Saves: <strong className="text-rose-500">{saves}</strong>
        </span>
        <span className={`px-2.5 py-1 rounded-lg font-bold border ${secondsLeft <= 8 ? 'bg-rose-500/15 border-rose-500/40 text-rose-500' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'}`}>
          {secondsLeft}s Shot Clock
        </span>
      </div>

      <div className="w-full rounded-2xl border-4 border-white/80 bg-gradient-to-b from-emerald-800 to-emerald-950 p-4 shadow-inner">
        <div className="grid grid-cols-3 gap-2">
          {GOAL_ZONES.slice(0, 3).map((z) => {
            const hasKeeper = keeperPos === z.id;
            const hasBall = ballPos === z.id;
            return (
              <button
                key={z.id}
                type="button"
                disabled={finished}
                onClick={() => shootCorner(z.id)}
                className={`h-16 rounded-xl border-2 font-display font-bold text-xs flex flex-col items-center justify-center transition-all cursor-pointer ${
                  hasBall
                    ? 'bg-amber-400/25 border-amber-300 text-white'
                    : 'bg-emerald-900/60 border-white/30 hover:border-amber-400 text-white'
                }`}
              >
                <span>{z.short}</span>
                <span className="text-base">{hasKeeper ? '🧤' : ''}{hasBall ? '⚽' : ''}</span>
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          {GOAL_ZONES.slice(3).map((z) => {
            const hasKeeper = keeperPos === z.id;
            const hasBall = ballPos === z.id;
            return (
              <button
                key={z.id}
                type="button"
                disabled={finished}
                onClick={() => shootCorner(z.id)}
                className={`h-16 rounded-xl border-2 font-display font-bold text-xs flex flex-col items-center justify-center transition-all cursor-pointer ${
                  hasBall
                    ? 'bg-amber-400/25 border-amber-300 text-white'
                    : 'bg-emerald-900/60 border-white/30 hover:border-amber-400 text-white'
                }`}
              >
                <span>{z.short}</span>
                <span className="text-base">{hasKeeper ? '🧤' : ''}{hasBall ? '⚽' : ''}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-sm font-medium text-slate-700 dark:text-slate-200 text-center">{resultText}</p>

      {finished && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-emerald-500">
            Final Shootout: {goals} Goals in {totalRounds} Kicks!
          </span>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
          >
            Play Again
          </button>
        </div>
      )}
    </div>
  );
};

/* ==================== 5. DICE CASINO ENGINE (30s CLOCK) ==================== */
export const DiceCasinoEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const startChips = Number(game.variantConfig.startChips || 500);
  const minBet = Number(game.variantConfig.minBet || 50);

  const [chips, setChips] = useState(startChips);
  const [wager, setWager] = useState(minBet);
  const [dice, setDice] = useState<[number, number]>([3, 4]);
  const [banner, setBanner] = useState('Place a bet (Low, Lucky 7, High, or Doubles) and roll!');
  const [secondsLeft, setSecondsLeft] = useState(30);

  const rollBet = useCallback(
    (betType: 'low' | '7' | 'high' | 'doubles') => {
      const stake = Math.min(wager, chips);
      if (stake <= 0) return;
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      const total = d1 + d2;
      setDice([d1, d2]);
      setSecondsLeft(30);

      let multiplier = 0;
      if (betType === 'low' && total >= 2 && total <= 6) multiplier = 2;
      if (betType === '7' && total === 7) multiplier = 4;
      if (betType === 'high' && total >= 8 && total <= 12) multiplier = 2;
      if (betType === 'doubles' && d1 === d2) multiplier = 5;

      const delta = multiplier > 0 ? stake * (multiplier - 1) : -stake;
      const nextChips = Math.max(0, chips + delta);
      setChips(nextChips);

      if (multiplier > 0) {
        sfx.win();
        onScore(nextChips);
        setBanner(`Rolled ${d1} + ${d2} = ${total}! ${betType.toUpperCase()} hits ${multiplier}x (+${delta} chips)!`);
      } else {
        sfx.fail();
        setBanner(`Rolled ${d1} + ${d2} = ${total}. House takes ${stake} chips.`);
      }
    },
    [chips, onScore, wager]
  );

  useEffect(() => {
    if (chips <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          rollBet('7');
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [chips, rollBet]);

  const resetTable = () => {
    setChips(startChips);
    setWager(minBet);
    setDice([3, 4]);
    setSecondsLeft(30);
    setBanner('Fresh chips stacked — place your bet!');
  };

  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-lg">
      <div className="w-full flex items-center justify-between text-xs font-mono tabular-nums">
        <span className="text-slate-700 dark:text-slate-200 font-semibold">
          Bankroll: <strong className="text-amber-500">{chips} chips</strong> · Bet: {Math.min(wager, chips)}
        </span>
        <span className={`px-2.5 py-1 rounded-lg font-bold border ${secondsLeft <= 8 ? 'bg-rose-500/15 border-rose-500/40 text-rose-500' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'}`}>
          {secondsLeft}s Spin Clock
        </span>
      </div>

      <div className="w-full rounded-2xl border-4 border-amber-500/40 bg-emerald-950 p-6 flex items-center justify-center gap-6 shadow-inner">
        {dice.map((val, i) => (
          <div
            key={i}
            className="w-20 h-20 rounded-2xl bg-white text-slate-900 border-2 border-slate-300 shadow-lg flex items-center justify-center font-display font-extrabold text-4xl tabular-nums"
          >
            {val}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 text-xs">
        <span className="text-slate-500 dark:text-slate-400">Wager:</span>
        {[minBet, minBet * 2, minBet * 4].map((amt) => (
          <button
            key={amt}
            type="button"
            onClick={() => setWager(amt)}
            className={`px-3 py-1 rounded-lg font-mono font-semibold border cursor-pointer ${
              wager === amt
                ? 'bg-amber-500 border-amber-500 text-slate-950'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {amt}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
        <button type="button" disabled={chips <= 0} onClick={() => rollBet('low')} className="px-3 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer">
          LOW (2–6) · 2x
        </button>
        <button type="button" disabled={chips <= 0} onClick={() => rollBet('7')} className="px-3 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer">
          LUCKY 7 · 4x
        </button>
        <button type="button" disabled={chips <= 0} onClick={() => rollBet('high')} className="px-3 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer">
          HIGH (8–12) · 2x
        </button>
        <button type="button" disabled={chips <= 0} onClick={() => rollBet('doubles')} className="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer">
          DOUBLES · 5x
        </button>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-300 text-center">{banner}</p>

      {chips <= 0 && (
        <button type="button" onClick={resetTable} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
          Rebuy {startChips} Chips
        </button>
      )}
    </div>
  );
};

