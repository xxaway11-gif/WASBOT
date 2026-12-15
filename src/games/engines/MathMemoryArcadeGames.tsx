import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { GameDefinition } from '../../../shared/gamesCatalog';
import { sfx } from '../soundFx';

interface EngineProps {
  game: GameDefinition;
  onScore: (score: number) => void;
}

/* ==================== 7. MEMORY PAIRS ENGINE ==================== */
const MEMORY_DECKS: Record<string, string[]> = {
  symbols: ['◆', '★', '▲', '●', '■', '✦', '✚', '❖', '⬢', '☀', '☾', '⚡'],
  tech: ['JS', 'TS', 'WS', 'DB', 'AI', 'IO', 'QR', 'VM', 'IP', 'UI', 'OS', 'GO'],
  animals: ['FOX', 'OWL', 'CAT', 'BEE', 'ELK', 'KOI', 'BAT', 'ANT', 'YAK', 'EMU', 'JAY', 'RAM'],
  space: ['SUN', 'MARS', 'MOON', 'STAR', 'NOVA', 'COMET', 'ORBIT', 'RINGS', 'PULSAR', 'QUARK', 'VOID', 'ROVER'],
  food: ['FIG', 'TEA', 'PIE', 'JAM', 'OAT', 'NUT', 'PLUM', 'PEAR', 'KIWI', 'LIME', 'CORN', 'RICE'],
  flags: ['US', 'UK', 'JP', 'DE', 'FR', 'BR', 'CA', 'IN', 'KR', 'AU', 'IT', 'ES'],
  colors: ['#10B981', '#F59E0B', '#3B82F6', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316', '#6366F1', '#84CC16', '#06B6D4', '#EAB308'],
  zen: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
};

export const MemoryEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const pairs = Number(game.variantConfig.pairs || 6);
  const theme = String(game.variantConfig.theme || 'symbols');
  const deckSource = MEMORY_DECKS[theme] || MEMORY_DECKS.symbols;

  const createDeck = useCallback(() => {
    const items = deckSource.slice(0, pairs);
    const doubled = [...items, ...items].map((val, idx) => ({ id: idx, val, matched: false }));
    for (let i = doubled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [doubled[i], doubled[j]] = [doubled[j], doubled[i]];
    }
    return doubled;
  }, [deckSource, pairs]);

  const [cards, setCards] = useState(createDeck);
  const [flipped, setFlipped] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [locked, setLocked] = useState(false);

  const flipCard = (idx: number) => {
    if (locked || flipped.includes(idx) || cards[idx].matched) return;
    const nextFlipped = [...flipped, idx];
    setFlipped(nextFlipped);
    sfx.move();

    if (nextFlipped.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = nextFlipped;
      if (cards[a].val === cards[b].val) {
        const updated = cards.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c));
        setCards(updated);
        setFlipped([]);
        sfx.win();
        if (updated.every((c) => c.matched)) {
          onScore(Math.max(100, pairs * 120 - moves * 10));
        }
      } else {
        setLocked(true);
        setTimeout(() => {
          setFlipped([]);
          setLocked(false);
        }, 650);
      }
    }
  };

  const reset = () => {
    setCards(createDeck());
    setFlipped([]);
    setMoves(0);
    setLocked(false);
  };

  const done = cards.every((c) => c.matched);
  const cols = pairs <= 6 ? 4 : pairs <= 8 ? 4 : 6;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <span>Moves: {moves}</span>
        <span>Matched: {cards.filter((c) => c.matched).length / 2} / {pairs}</span>
        <button type="button" onClick={reset} className="text-emerald-600 dark:text-emerald-400 underline cursor-pointer">
          Shuffle
        </button>
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {cards.map((card, i) => {
          const open = flipped.includes(i) || card.matched;
          const isHex = theme === 'colors';
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => flipCard(i)}
              className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl border text-sm font-bold transition-all cursor-pointer flex items-center justify-center ${
                open
                  ? card.matched
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-600 dark:text-emerald-300'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white'
                  : 'bg-slate-200 dark:bg-slate-900 border-slate-300 dark:border-slate-800 hover:border-emerald-500/60 text-slate-400'
              }`}
              style={open && isHex ? { backgroundColor: card.val, color: '#fff' } : undefined}
            >
              {open ? (isHex ? '' : card.val) : '?'}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            Cleared in {moves} moves!
          </span>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
          >
            Play Again
          </button>
        </div>
      )}
    </div>
  );
};

/* ==================== 8. MATH LOGIC ENGINE ==================== */
function makeMathQuestion(mode: string): { prompt: string; answer: number; options: number[] } {
  let prompt = '';
  let answer = 0;

  if (mode === 'multiply') {
    const a = Math.floor(Math.random() * 14) + 3;
    const b = Math.floor(Math.random() * 12) + 3;
    prompt = `${a} × ${b} = ?`;
    answer = a * b;
  } else if (mode === 'algebra') {
    const x = Math.floor(Math.random() * 15) + 2;
    const a = Math.floor(Math.random() * 6) + 2;
    const c = Math.floor(Math.random() * 10) + 1;
    const rhs = a * x + c;
    prompt = `${a}x + ${c} = ${rhs} · Find x`;
    answer = x;
  } else if (mode === 'prime') {
    const primes = [11, 13, 17, 19, 23, 29, 31, 37, 41, 43];
    const comps = [12, 15, 21, 25, 27, 33, 35, 39, 45, 49];
    const isP = Math.random() > 0.5;
    const n = isP ? primes[Math.floor(Math.random() * primes.length)] : comps[Math.floor(Math.random() * comps.length)];
    return { prompt: `Is ${n} a prime number? (1 = Yes, 0 = No)`, answer: isP ? 1 : 0, options: [1, 0] };
  } else if (mode === 'binary') {
    const n = Math.floor(Math.random() * 28) + 4;
    prompt = `Binary ${n.toString(2)} in decimal?`;
    answer = n;
  } else if (mode === 'modulo') {
    const a = Math.floor(Math.random() * 50) + 15;
    const b = Math.floor(Math.random() * 7) + 3;
    prompt = `${a} mod ${b} = ?`;
    answer = a % b;
  } else if (mode === 'sequence') {
    const start = Math.floor(Math.random() * 10) + 2;
    const step = Math.floor(Math.random() * 7) + 3;
    prompt = `${start}, ${start + step}, ${start + step * 2}, ${start + step * 3}, ?`;
    answer = start + step * 4;
  } else if (mode === 'percent') {
    const pcts = [10, 20, 25, 50];
    const pct = pcts[Math.floor(Math.random() * pcts.length)];
    const base = (Math.floor(Math.random() * 10) + 2) * 20;
    prompt = `${pct}% of ${base} = ?`;
    answer = Math.round((pct / 100) * base);
  } else {
    const a = Math.floor(Math.random() * 45) + 12;
    const b = Math.floor(Math.random() * 35) + 8;
    const add = Math.random() > 0.4;
    prompt = add ? `${a} + ${b} = ?` : `${a + b} - ${b} = ?`;
    answer = add ? a + b : a;
  }

  const opts = new Set<number>([answer]);
  while (opts.size < 4) {
    const delta = Math.floor(Math.random() * 9) - 4;
    if (delta !== 0 && answer + delta >= 0) opts.add(answer + delta);
  }
  return { prompt, answer, options: Array.from(opts).sort((x, y) => x - y) };
}

export const MathEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const mode = String(game.variantConfig.mode || 'arithmetic');
  const rounds = Number(game.variantConfig.rounds || 8);

  const [step, setStep] = useState(1);
  const [score, setScore] = useState(0);
  const [question, setQuestion] = useState(() => makeMathQuestion(mode));
  const [done, setDone] = useState(false);

  const pick = (val: number) => {
    if (done) return;
    const correct = val === question.answer;
    const nextScore = score + (correct ? 50 : 0);
    if (correct) {
      setScore(nextScore);
      sfx.win();
    } else {
      sfx.fail();
    }
    if (step >= rounds) {
      setDone(true);
      onScore(nextScore);
    } else {
      setStep((s) => s + 1);
      setQuestion(makeMathQuestion(mode));
    }
  };

  const reset = () => {
    setStep(1);
    setScore(0);
    setQuestion(makeMathQuestion(mode));
    setDone(false);
  };

  if (done) {
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="text-3xl font-display font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
          {score} pts
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">Completed {rounds} rounds!</p>
        <button type="button" onClick={reset} className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">
          Play Again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-5 max-w-md w-full">
      <div className="flex items-center justify-between w-full text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <span>Round {step} / {rounds}</span>
        <span>Score: {score}</span>
      </div>
      <div className="text-2xl font-display font-bold text-slate-900 dark:text-white text-center">
        {question.prompt}
      </div>
      <div className="grid grid-cols-2 gap-3 w-full">
        {question.options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => pick(opt)}
            className="py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-lg font-mono font-bold text-slate-900 dark:text-white cursor-pointer transition-colors"
          >
            {mode === 'prime' ? (opt === 1 ? 'Prime' : 'Composite') : opt}
          </button>
        ))}
      </div>
    </div>
  );
};

/* ==================== 9. SNAKE ENGINE ==================== */
function parseStepMoves(raw: string): Array<[number, number]> {
  const tokens = raw
    .trim()
    .toLowerCase()
    .replace(/×/g, 'x')
    .split(/[\s,;]+/)
    .filter(Boolean);
  const dirs: Record<string, [number, number]> = {
    u: [0, -1], up: [0, -1], north: [0, -1], n: [0, -1], w: [0, -1],
    d: [0, 1], down: [0, 1], south: [0, 1], s: [0, 1],
    l: [-1, 0], left: [-1, 0], west: [-1, 0], a: [-1, 0],
    r: [1, 0], right: [1, 0], east: [1, 0],
  };
  const out: Array<[number, number]> = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const m = t.match(/^([a-z]+)(?:[x*](\d+))?$/);
    if (!m) continue;
    const vec = dirs[m[1]];
    if (!vec) continue;
    let count = m[2] ? Number(m[2]) : 1;
    if (!m[2] && i + 1 < tokens.length && /^\d+$/.test(tokens[i + 1])) {
      count = Number(tokens[i + 1]);
      i++;
    }
    const clamped = Math.max(1, Math.min(20, count));
    for (let k = 0; k < clamped; k++) out.push(vec);
  }
  return out;
}

export const SnakeEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const grid = Number(game.variantConfig.grid || 14);
  const speedMs = Number(game.variantConfig.speedMs || 140);
  const wrap = Boolean(game.variantConfig.wrap);

  const [snake, setSnake] = useState<Array<[number, number]>>([[5, 5], [4, 5], [3, 5]]);
  const [food, setFood] = useState<[number, number]>([Math.min(grid - 2, 10), Math.min(grid - 2, 8)]);
  const [dir, setDir] = useState<[number, number]>([1, 0]);
  const dirRef = useRef<[number, number]>([1, 0]);
  const [running, setRunning] = useState(true);
  const [gameOver, setGameOver] = useState(false);
  const [score, setScore] = useState(0);
  const [stepCount, setStepCount] = useState(3);
  const [cmdInput, setCmdInput] = useState('');

  const applySteps = useCallback(
    (steps: Array<[number, number]>) => {
      if (steps.length === 0 || gameOver) return;
      setSnake((prev) => {
        let curSnake = prev;
        let curFood = food;
        let curScore = score;
        let crashed = false;
        let lastDir = dirRef.current;

        for (const [dx, dy] of steps) {
          if (lastDir[0] + dx === 0 && lastDir[1] + dy === 0 && curSnake.length > 1) {
            continue;
          }
          lastDir = [dx, dy];
          let nx = curSnake[0][0] + dx;
          let ny = curSnake[0][1] + dy;
          if (wrap) {
            nx = (nx + grid) % grid;
            ny = (ny + grid) % grid;
          } else if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) {
            crashed = true;
            break;
          }
          if (curSnake.some(([sx, sy]) => sx === nx && sy === ny)) {
            crashed = true;
            break;
          }
          const nextSnake: Array<[number, number]> = [[nx, ny], ...curSnake];
          if (nx === curFood[0] && ny === curFood[1]) {
            curScore += 10;
            curFood = [Math.floor(Math.random() * grid), Math.floor(Math.random() * grid)];
          } else {
            nextSnake.pop();
          }
          curSnake = nextSnake;
        }

        dirRef.current = lastDir;
        setDir(lastDir);
        if (curFood[0] !== food[0] || curFood[1] !== food[1]) {
          setFood(curFood);
        }
        if (curScore !== score) {
          sfx.win();
          setScore(curScore);
          onScore(curScore);
        } else if (!crashed) {
          sfx.move();
        }
        if (crashed) {
          setGameOver(true);
          sfx.fail();
        }
        return curSnake;
      });
    },
    [food, gameOver, grid, onScore, score, wrap]
  );

  const changeDir = useCallback(
    (nx: number, ny: number, repeat = 1) => {
      if (repeat > 1) {
        const list: Array<[number, number]> = [];
        for (let i = 0; i < repeat; i++) list.push([nx, ny]);
        applySteps(list);
        return;
      }
      const [cx, cy] = dirRef.current;
      if (cx + nx === 0 && cy + ny === 0) return;
      dirRef.current = [nx, ny];
      setDir([nx, ny]);
    },
    [applySteps]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); changeDir(0, -1, 1); }
      if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); changeDir(0, 1, 1); }
      if (e.key === 'ArrowLeft' || e.key === 'a') { e.preventDefault(); changeDir(-1, 0, 1); }
      if (e.key === 'ArrowRight' || e.key === 'd') { e.preventDefault(); changeDir(1, 0, 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeDir]);

  useEffect(() => {
    if (!running || gameOver) return;
    const timer = setInterval(() => {
      applySteps([dirRef.current]);
    }, speedMs);
    return () => clearInterval(timer);
  }, [applySteps, gameOver, running, speedMs]);

  const reset = () => {
    setSnake([[5, 5], [4, 5], [3, 5]]);
    dirRef.current = [1, 0];
    setDir([1, 0]);
    setFood([Math.floor(grid / 2), Math.floor(grid / 2)]);
    setScore(0);
    setGameOver(false);
    setRunning(true);
  };

  const handleCmdSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const steps = parseStepMoves(cmdInput);
    if (steps.length > 0) {
      applySteps(steps);
      setCmdInput('');
    }
  };

  return (
    <div className="flex flex-col items-center gap-3 w-full max-w-md">
      <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
        <span>Score: <strong className="text-emerald-500">{score}</strong></span>
        <span>Grid: {grid}×{grid}</span>
        <span>Mode: {wrap ? 'Portal Wrap' : 'Solid Walls'}</span>
        <span>Dir: {dir[0] === 1 ? 'Right' : dir[0] === -1 ? 'Left' : dir[1] === 1 ? 'Down' : 'Up'}</span>
        <button
          type="button"
          onClick={() => setRunning((r) => !r)}
          className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-bold text-slate-800 dark:text-white cursor-pointer"
        >
          {running ? 'Pause Auto' : 'Resume Auto'}
        </button>
      </div>

      <div
        className="grid bg-slate-900 border-2 border-emerald-500/40 rounded-xl p-1.5 shadow-lg"
        style={{
          gridTemplateColumns: `repeat(${grid}, minmax(0, 1fr))`,
          width: 'min(420px, 88vw)',
          height: 'min(420px, 88vw)',
        }}
      >
        {Array.from({ length: grid * grid }, (_, idx) => {
          const x = idx % grid;
          const y = Math.floor(idx / grid);
          const isHead = snake[0][0] === x && snake[0][1] === y;
          const isBody = snake.some(([sx, sy], i) => i > 0 && sx === x && sy === y);
          const isFood = food[0] === x && food[1] === y;
          return (
            <div
              key={idx}
              className={`rounded-[2px] ${
                isHead
                  ? 'bg-emerald-400'
                  : isBody
                  ? 'bg-emerald-600/80'
                  : isFood
                  ? 'bg-amber-400'
                  : (x + y) % 2 === 0
                  ? 'bg-slate-900'
                  : 'bg-slate-950'
              }`}
            />
          );
        })}
      </div>

      {/* Multi-Step Selector + Direction Controls (up×3 etc.) */}
      <div className="flex flex-col items-center gap-2 w-full">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Step Boost:</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setStepCount(n)}
              className={`px-2.5 py-1 rounded-md font-mono font-bold cursor-pointer ${
                stepCount === n
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              ×{n}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <div />
          <button type="button" onClick={() => changeDir(0, -1, stepCount)} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer">
            UP{stepCount > 1 ? ` ×${stepCount}` : ''}
          </button>
          <div />
          <button type="button" onClick={() => changeDir(-1, 0, stepCount)} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer">
            LEFT{stepCount > 1 ? ` ×${stepCount}` : ''}
          </button>
          <button type="button" onClick={() => changeDir(0, 1, stepCount)} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer">
            DOWN{stepCount > 1 ? ` ×${stepCount}` : ''}
          </button>
          <button type="button" onClick={() => changeDir(1, 0, stepCount)} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer">
            RIGHT{stepCount > 1 ? ` ×${stepCount}` : ''}
          </button>
        </div>

        <form onSubmit={handleCmdSubmit} className="flex items-center gap-2 w-full">
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder="WhatsApp move: up×3, down×2, right×4..."
            className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            Run Move
          </button>
        </form>
      </div>

      {gameOver && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-slate-900 dark:text-white">Game Over · Score {score}</span>
          <button type="button" onClick={reset} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer">
            Play Again
          </button>
        </div>
      )}
    </div>
  );
};

/* ==================== 10. 2048 MERGE ENGINE ==================== */
export const Engine2048: React.FC<EngineProps> = ({ game, onScore }) => {
  const size = Number(game.variantConfig.size || 4);
  const base = Number(game.variantConfig.base || 2);
  const target = Number(game.variantConfig.target || 2048);

  const spawnTile = useCallback(
    (grid: number[]) => {
      const empties = grid.map((v, i) => (v === 0 ? i : -1)).filter((i) => i !== -1);
      if (empties.length === 0) return grid;
      const idx = empties[Math.floor(Math.random() * empties.length)];
      const next = [...grid];
      next[idx] = Math.random() < 0.9 ? base : base * base;
      return next;
    },
    [base]
  );

  const initGrid = useCallback(() => {
    const empty = Array(size * size).fill(0);
    return spawnTile(spawnTile(empty));
  }, [size, spawnTile]);

  const [grid, setGrid] = useState<number[]>(initGrid);
  const [score, setScore] = useState(0);

  const slideRow = (row: number[]) => {
    const filtered = row.filter((v) => v !== 0);
    const merged: number[] = [];
    let gained = 0;
    for (let i = 0; i < filtered.length; i++) {
      if (i + 1 < filtered.length && filtered[i] === filtered[i + 1]) {
        const val = filtered[i] * (base === 2 ? 2 : base === 3 ? 3 : 5);
        merged.push(val);
        gained += val;
        i++;
      } else {
        merged.push(filtered[i]);
      }
    }
    while (merged.length < size) merged.push(0);
    return { merged, gained };
  };

  const move = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      let moved = false;
      let totalGain = 0;
      const next = [...grid];

      for (let i = 0; i < size; i++) {
        const line: number[] = [];
        for (let j = 0; j < size; j++) {
          const idx =
            dir === 'left'
              ? i * size + j
              : dir === 'right'
              ? i * size + (size - 1 - j)
              : dir === 'up'
              ? j * size + i
              : (size - 1 - j) * size + i;
          line.push(grid[idx]);
        }
        const { merged, gained } = slideRow(line);
        totalGain += gained;
        for (let j = 0; j < size; j++) {
          const idx =
            dir === 'left'
              ? i * size + j
              : dir === 'right'
              ? i * size + (size - 1 - j)
              : dir === 'up'
              ? j * size + i
              : (size - 1 - j) * size + i;
          if (next[idx] !== merged[j]) moved = true;
          next[idx] = merged[j];
        }
      }

      if (moved) {
        const spawned = spawnTile(next);
        setGrid(spawned);
        sfx.move();
        if (totalGain > 0) {
          setScore((s) => {
            const ns = s + totalGain;
            onScore(ns);
            return ns;
          });
        }
      }
    },
    [grid, onScore, size, spawnTile]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); move('left'); }
      if (e.key === 'ArrowRight') { e.preventDefault(); move('right'); }
      if (e.key === 'ArrowUp') { e.preventDefault(); move('up'); }
      if (e.key === 'ArrowDown') { e.preventDefault(); move('down'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move]);

  const won = grid.some((v) => v >= target);

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <span>Score: <strong className="text-emerald-500">{score}</strong></span>
        <span>Target: {target}</span>
        <button
          type="button"
          onClick={() => { setGrid(initGrid()); setScore(0); }}
          className="text-emerald-600 dark:text-emerald-400 underline cursor-pointer"
        >
          New Board
        </button>
      </div>

      <div
        className="grid gap-2 p-2.5 rounded-xl bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-800"
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      >
        {grid.map((val, i) => (
          <div
            key={i}
            className={`w-14 h-14 sm:w-16 sm:h-16 rounded-lg font-mono font-bold text-base flex items-center justify-center ${
              val === 0
                ? 'bg-slate-300/60 dark:bg-slate-800 text-transparent'
                : val >= 128
                ? 'bg-emerald-600 text-white'
                : val >= 16
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
            }`}
          >
            {val || '.'}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => move('left')} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer">Left</button>
        <button type="button" onClick={() => move('up')} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer">Up</button>
        <button type="button" onClick={() => move('down')} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer">Down</button>
        <button type="button" onClick={() => move('right')} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer">Right</button>
      </div>

      {won && <p className="text-sm font-semibold text-emerald-500">Target {target} reached! Keep merging or start a new board.</p>}
    </div>
  );
};

/* ==================== 11. SIMON ECHO ENGINE ==================== */
const PAD_COLORS = [
  'bg-emerald-500',
  'bg-amber-500',
  'bg-sky-500',
  'bg-rose-500',
  'bg-violet-500',
  'bg-teal-500',
  'bg-orange-500',
  'bg-indigo-500',
  'bg-lime-500',
];

export const SimonEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const pads = Number(game.variantConfig.pads || 4);
  const reverse = Boolean(game.variantConfig.reverse);
  const tempo = Number(game.variantConfig.tempo || 500);

  const [sequence, setSequence] = useState<number[]>([]);
  const [userIdx, setUserIdx] = useState(0);
  const [activePad, setActivePad] = useState<number | null>(null);
  const [phase, setPhase] = useState<'idle' | 'showing' | 'input' | 'lost'>('idle');

  const playSequence = useCallback(
    (seq: number[]) => {
      setPhase('showing');
      seq.forEach((pad, idx) => {
        setTimeout(() => {
          setActivePad(pad);
          sfx.pad(pad);
          setTimeout(() => setActivePad(null), tempo * 0.65);
        }, idx * tempo);
      });
      setTimeout(() => {
        setPhase('input');
        setUserIdx(0);
      }, seq.length * tempo + 80);
    },
    [tempo]
  );

  const startGame = () => {
    const first = [Math.floor(Math.random() * pads)];
    setSequence(first);
    playSequence(first);
  };

  const pressPad = (pad: number) => {
    if (phase !== 'input') return;
    setActivePad(pad);
    sfx.pad(pad);
    setTimeout(() => setActivePad(null), 180);

    const expected = reverse ? sequence[sequence.length - 1 - userIdx] : sequence[userIdx];
    if (pad !== expected) {
      setPhase('lost');
      sfx.fail();
      return;
    }

    if (userIdx + 1 >= sequence.length) {
      const score = sequence.length * 100;
      onScore(score);
      const nextSeq = [...sequence, Math.floor(Math.random() * pads)];
      setSequence(nextSeq);
      setTimeout(() => playSequence(nextSeq), 450);
    } else {
      setUserIdx((i) => i + 1);
    }
  };

  const cols = pads === 9 ? 3 : pads === 6 ? 3 : 2;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
        Level: <strong>{sequence.length}</strong> · {reverse ? 'Repeat in REVERSE order' : 'Repeat in exact order'}
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: pads }, (_, i) => (
          <button
            key={i}
            type="button"
            disabled={phase !== 'input'}
            onClick={() => pressPad(i)}
            className={`w-20 h-20 rounded-2xl transition-all cursor-pointer ${PAD_COLORS[i % PAD_COLORS.length]} ${
              activePad === i ? 'opacity-100 scale-95 ring-4 ring-white/70' : 'opacity-55 hover:opacity-80'
            }`}
            aria-label={`Signal pad ${i + 1}`}
          />
        ))}
      </div>

      {phase === 'idle' && (
        <button type="button" onClick={startGame} className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold cursor-pointer">
          Start Sequence
        </button>
      )}
      {phase === 'showing' && <span className="text-xs text-slate-500">Watch the pattern...</span>}
      {phase === 'input' && <span className="text-xs text-emerald-500 font-medium">Your turn ({userIdx + 1}/{sequence.length})</span>}
      {phase === 'lost' && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-red-500">Sequence missed at level {sequence.length}.</span>
          <button type="button" onClick={startGame} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
            Retry
          </button>
        </div>
      )}
    </div>
  );
};

/* ==================== 12. REACTION & REFLEX MULTI-ENGINE ==================== */
export const ReactionEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const mode = String(game.variantConfig.mode || 'reflex');

  // Mode: reflex
  const [reflexState, setReflexState] = useState<'idle' | 'wait' | 'go' | 'done'>('idle');
  const [reflexMs, setReflexMs] = useState<number | null>(null);
  const startRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mode: whack / order / odd / stroop / typing / timing
  const [hits, setHits] = useState(0);
  const [activeCell, setActiveCell] = useState(0);
  const [nextNum, setNextNum] = useState(1);
  const [orderBoard, setOrderBoard] = useState<number[]>([]);
  const [barPos, setBarPos] = useState(0);
  const [barRunning, setBarRunning] = useState(false);
  const [typed, setTyped] = useState('');
  const [round, setRound] = useState(1);

  const count = Number(game.variantConfig.count || 16);
  const grid = Number(game.variantConfig.grid || 9);

  useEffect(() => {
    if (mode === 'order') {
      const nums = Array.from({ length: count }, (_, i) => i + 1);
      for (let i = nums.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [nums[i], nums[j]] = [nums[j], nums[i]];
      }
      setOrderBoard(nums);
      setNextNum(1);
      startRef.current = Date.now();
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [count, mode]);

  useEffect(() => {
    if (mode !== 'timing' || !barRunning) return;
    const iv = setInterval(() => {
      setBarPos((p) => (p + 3) % 100);
    }, 20);
    return () => clearInterval(iv);
  }, [barRunning, mode]);

  if (mode === 'reflex') {
    const startReflex = () => {
      setReflexState('wait');
      setReflexMs(null);
      const delay = 1400 + Math.random() * 2200;
      timerRef.current = setTimeout(() => {
        startRef.current = performance.now();
        setReflexState('go');
        sfx.pad(0);
      }, delay);
    };

    const tapBox = () => {
      if (reflexState === 'wait') {
        if (timerRef.current) clearTimeout(timerRef.current);
        setReflexState('idle');
        sfx.fail();
      } else if (reflexState === 'go') {
        const ms = Math.round(performance.now() - startRef.current);
        setReflexMs(ms);
        setReflexState('done');
        onScore(Math.max(100, 800 - ms));
        sfx.win();
      }
    };

    return (
      <div className="flex flex-col items-center gap-4 w-full max-w-md">
        <button
          type="button"
          onClick={reflexState === 'idle' || reflexState === 'done' ? startReflex : tapBox}
          className={`w-full h-48 rounded-2xl border font-display text-xl font-bold transition-colors cursor-pointer ${
            reflexState === 'go'
              ? 'bg-emerald-500 border-emerald-400 text-slate-950'
              : reflexState === 'wait'
              ? 'bg-amber-500/20 border-amber-500 text-amber-400'
              : 'bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white'
          }`}
        >
          {reflexState === 'idle' && 'Click to Start Reflex Test'}
          {reflexState === 'wait' && 'Hold... Wait for Emerald'}
          {reflexState === 'go' && 'CLICK NOW!'}
          {reflexState === 'done' && `${reflexMs} ms — Click to Retry`}
        </button>
      </div>
    );
  }

  if (mode === 'order') {
    const cols = count === 25 ? 5 : 4;
    const tapNum = (n: number) => {
      if (n !== nextNum) {
        sfx.fail();
        return;
      }
      sfx.move();
      if (n === count) {
        const elapsed = ((Date.now() - startRef.current) / 1000).toFixed(1);
        onScore(Math.max(100, Math.round(2000 - Number(elapsed) * 40)));
        sfx.win();
      }
      setNextNum(n + 1);
    };
    return (
      <div className="flex flex-col items-center gap-3">
        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {nextNum > count ? 'Complete! All numbers cleared.' : `Next Target: ${nextNum}`}
        </div>
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {orderBoard.map((n) => (
            <button
              key={n}
              type="button"
              disabled={n < nextNum}
              onClick={() => tapNum(n)}
              className={`w-12 h-12 rounded-lg font-mono font-bold text-sm cursor-pointer transition-colors ${
                n < nextNum
                  ? 'bg-emerald-600/20 text-emerald-500 border border-emerald-500/30'
                  : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-slate-900 dark:text-white'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'whack') {
    const cols = grid === 16 ? 4 : 3;
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          Nodes Hit: <strong className="text-emerald-500">{hits}</strong>
        </div>
        <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: grid }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (i === activeCell) {
                  const next = hits + 1;
                  setHits(next);
                  onScore(next * 25);
                  setActiveCell(Math.floor(Math.random() * grid));
                  sfx.move();
                }
              }}
              className={`w-16 h-16 rounded-xl border transition-colors cursor-pointer font-mono text-xs font-bold ${
                i === activeCell
                  ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              {i === activeCell ? 'TAP' : ''}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'stroop') {
    const palette = [
      { name: 'RED', hex: '#ef4444' },
      { name: 'BLUE', hex: '#3b82f6' },
      { name: 'GREEN', hex: '#10b981' },
      { name: 'AMBER', hex: '#f59e0b' },
    ];
    const wordIdx = (round * 3) % 4;
    const colorIdx = (round * 5 + 1) % 4;
    return (
      <div className="flex flex-col items-center gap-5">
        <div className="text-xs font-mono tabular-nums text-slate-500">Pick the INK COLOR · Score: {hits * 50}</div>
        <div className="text-4xl font-display font-bold" style={{ color: palette[colorIdx].hex }}>
          {palette[wordIdx].name}
        </div>
        <div className="flex flex-wrap gap-2">
          {palette.map((p, i) => (
            <button
              key={p.name}
              type="button"
              onClick={() => {
                if (i === colorIdx) {
                  const nh = hits + 1;
                  setHits(nh);
                  onScore(nh * 50);
                  sfx.win();
                } else {
                  sfx.fail();
                }
                setRound((r) => r + 1);
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'odd') {
    const oddIdx = (round * 7) % 16;
    return (
      <div className="flex flex-col items-center gap-3">
        <div className="text-xs font-mono tabular-nums text-slate-500">Spot the slightly brighter tile · Score: {hits * 40}</div>
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 16 }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (i === oddIdx) {
                  const nh = hits + 1;
                  setHits(nh);
                  onScore(nh * 40);
                  sfx.win();
                } else {
                  sfx.fail();
                }
                setRound((r) => r + 1);
              }}
              className="w-14 h-14 rounded-lg cursor-pointer"
              style={{ backgroundColor: i === oddIdx ? '#34d399' : '#059669' }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'typing') {
    const cmds = ['.menu', '.gemini', '.ping', '.alive', '.play ttt-classic', '.antilink on', '.wcg', '.trt es'];
    const targetCmd = cmds[(round - 1) % cmds.length];
    return (
      <div className="flex flex-col items-center gap-4 w-full max-w-sm">
        <div className="text-xs font-mono text-slate-500">Type the bot command accurately · Completed: {hits}</div>
        <div className="px-4 py-2.5 rounded-xl bg-slate-900 text-emerald-400 font-mono text-lg">{targetCmd}</div>
        <input
          type="text"
          value={typed}
          onChange={(e) => {
            const v = e.target.value;
            setTyped(v);
            if (v === targetCmd) {
              const nh = hits + 1;
              setHits(nh);
              onScore(nh * 80);
              setTyped('');
              setRound((r) => r + 1);
              sfx.win();
            }
          }}
          placeholder="Type command here..."
          className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm"
        />
      </div>
    );
  }

  // Timing bar stop
  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-md">
      <div className="text-xs font-mono text-slate-500">Stop the bar inside the center emerald zone · Hits: {hits}</div>
      <div className="relative w-full h-8 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden border border-slate-300 dark:border-slate-700">
        <div className="absolute inset-y-0 left-[42%] w-[16%] bg-emerald-500/35" />
        <div className="absolute inset-y-0 w-2 bg-amber-400" style={{ left: `${barPos}%` }} />
      </div>
      <button
        type="button"
        onClick={() => {
          if (!barRunning) {
            setBarRunning(true);
          } else {
            setBarRunning(false);
            if (barPos >= 40 && barPos <= 58) {
              const nh = hits + 1;
              setHits(nh);
              onScore(nh * 100);
              sfx.win();
            } else {
              sfx.fail();
            }
          }
        }}
        className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
      >
        {barRunning ? 'STOP NOW' : 'Start Bar'}
      </button>
    </div>
  );
};
