import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { GameDefinition } from '../../../shared/gamesCatalog';
import { sfx } from '../soundFx';
import { Crosshair, Diamond, Heart, Pickaxe, RotateCcw, Shield, Zap } from 'lucide-react';

interface EngineProps {
  game: GameDefinition;
  onScore: (points: number) => void;
}

/* ==================== 1. GOLD RUSH MINER ENGINE ==================== */
type MinerCellKind = 'empty' | 'rock' | 'gold' | 'diamond' | 'bomb' | 'dug';

interface MinerCell {
  kind: MinerCellKind;
  dug: boolean;
}

function buildMinerGrid(size: number, bombCount: number): MinerCell[] {
  const total = size * size;
  const cells: MinerCell[] = Array.from({ length: total }, () => ({ kind: 'rock', dug: false }));
  cells[0] = { kind: 'empty', dug: true };

  const indices = Array.from({ length: total - 1 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
  let cursor = 0;

  for (let b = 0; b < Math.min(bombCount, total - 6) && cursor < indices.length; b++) {
    cells[indices[cursor++]] = { kind: 'bomb', dug: false };
  }
  const diamondCount = Math.max(3, Math.floor(size * 0.7));
  for (let d = 0; d < diamondCount && cursor < indices.length; d++) {
    cells[indices[cursor++]] = { kind: 'diamond', dug: false };
  }
  const goldCount = Math.max(6, Math.floor(total * 0.28));
  for (let g = 0; g < goldCount && cursor < indices.length; g++) {
    cells[indices[cursor++]] = { kind: 'gold', dug: false };
  }
  return cells;
}

export const MinerGameEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const size = Number(game.variantConfig.size || 6);
  const bombs = Number(game.variantConfig.bombs || 5);
  const target = Number(game.variantConfig.target || 180);

  const [grid, setGrid] = useState<MinerCell[]>(() => buildMinerGrid(size, bombs));
  const [pos, setPos] = useState<[number, number]>([0, 0]);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [status, setStatus] = useState('Click any tile or use Arrow keys / WASD to dig!');
  const [gameOver, setGameOver] = useState(false);

  const reset = useCallback(() => {
    setGrid(buildMinerGrid(size, bombs));
    setPos([0, 0]);
    setScore(0);
    setLives(3);
    setStatus('Fresh mine shaft ready! Dig gold & diamonds, dodge bombs.');
    setGameOver(false);
  }, [size, bombs]);

  const countNearbyGems = useCallback(
    (x: number, y: number, currentGrid: MinerCell[]) => {
      let gems = 0;
      let nearbyBombs = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const c = currentGrid[ny * size + nx];
          if (!c.dug && (c.kind === 'gold' || c.kind === 'diamond')) gems += 1;
          if (!c.dug && c.kind === 'bomb') nearbyBombs += 1;
        }
      }
      return { gems, nearbyBombs };
    },
    [size]
  );

  const moveTo = useCallback(
    (nx: number, ny: number) => {
      if (gameOver || nx < 0 || ny < 0 || nx >= size || ny >= size) return;
      const idx = ny * size + nx;
      const cell = grid[idx];
      const nextGrid = grid.map((c, i) => (i === idx ? { ...c, dug: true } : c));
      setGrid(nextGrid);
      setPos([nx, ny]);

      if (!cell.dug) {
        if (cell.kind === 'diamond') {
          sfx.win();
          const nextScore = score + 60;
          setScore(nextScore);
          onScore(nextScore);
          setStatus(nextScore >= target ? `DIAMOND MOTHERLODE! Reached ${nextScore} pts!` : 'Found a rare Diamond! (+60 pts)');
          if (nextScore >= target) setGameOver(true);
          return;
        }
        if (cell.kind === 'gold') {
          sfx.pad(5);
          const nextScore = score + 25;
          setScore(nextScore);
          onScore(nextScore);
          setStatus(nextScore >= target ? `GOLD RUSH VICTORY! Reached ${nextScore} pts!` : 'Mined pure Gold Nugget! (+25 pts)');
          if (nextScore >= target) setGameOver(true);
          return;
        }
        if (cell.kind === 'bomb') {
          sfx.fail();
          const nextLives = lives - 1;
          setLives(nextLives);
          if (nextLives <= 0) {
            setGameOver(true);
            setStatus(`BOOM! Shaft collapsed. Final Score: ${score}`);
          } else {
            setStatus(`Boom Trap! Lost 1 life (${nextLives} left).`);
          }
          return;
        }
      }
      sfx.move();
      const radar = countNearbyGems(nx, ny, nextGrid);
      setStatus(`Radar: ${radar.gems} gem(s) & ${radar.nearbyBombs} bomb(s) nearby.`);
    },
    [countNearbyGems, gameOver, grid, lives, onScore, score, size, target]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        moveTo(pos[0], pos[1] - 1);
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        moveTo(pos[0], pos[1] + 1);
      } else if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        moveTo(pos[0] - 1, pos[1]);
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        moveTo(pos[0] + 1, pos[1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moveTo, pos]);

  const radar = countNearbyGems(pos[0], pos[1], grid);

  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-xl">
      <div className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3 text-xs font-bold">
          <span className="inline-flex items-center gap-1 text-amber-500 font-mono text-sm">
            <Diamond className="w-4 h-4" />
            {score} / {target}
          </span>
          <span className="inline-flex items-center gap-1 text-rose-500">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Heart key={idx} className={`w-4 h-4 ${idx < lives ? 'fill-rose-500 text-rose-500' : 'text-slate-400 opacity-30'}`} />
            ))}
          </span>
        </div>
        <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
          Radar: {radar.gems} gems · {radar.nearbyBombs} bombs
        </div>
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          New Shaft
        </button>
      </div>

      <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 text-center">{status}</p>

      <div
        className="grid gap-1.5 p-3 rounded-2xl bg-stone-900 border-2 border-amber-500/30 shadow-inner"
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      >
        {grid.map((cell, idx) => {
          const x = idx % size;
          const y = Math.floor(idx / size);
          const isMiner = pos[0] === x && pos[1] === y;
          const isAdj = Math.abs(pos[0] - x) + Math.abs(pos[1] - y) === 1;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => moveTo(x, y)}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center text-xl font-bold transition-transform cursor-pointer ${
                isMiner
                  ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-300 scale-105'
                  : cell.dug
                  ? cell.kind === 'bomb'
                    ? 'bg-rose-950/90 border border-rose-500/50 text-rose-300'
                    : 'bg-stone-800/70 border border-stone-700/40 text-amber-300'
                  : isAdj
                  ? 'bg-stone-700 hover:bg-amber-700/60 border border-amber-400/50 text-stone-200'
                  : 'bg-stone-700/90 hover:bg-stone-600 border border-stone-600/50 text-stone-300'
              }`}
              title={`Dig tile (${x + 1}, ${y + 1})`}
            >
              {isMiner ? (
                <Pickaxe className="w-6 h-6" />
              ) : cell.dug ? (
                cell.kind === 'diamond' ? '💎' : cell.kind === 'gold' ? '🪙' : cell.kind === 'bomb' ? '💥' : '·'
              ) : (
                '🪨'
              )}
            </button>
          );
        })}
      </div>

      {/* Touch / Mobile D-Pad */}
      <div className="grid grid-cols-3 gap-1.5 w-36">
        <div />
        <button type="button" onClick={() => moveTo(pos[0], pos[1] - 1)} className="py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer">▲</button>
        <div />
        <button type="button" onClick={() => moveTo(pos[0] - 1, pos[1])} className="py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer">◀</button>
        <button type="button" onClick={() => moveTo(pos[0], pos[1] + 1)} className="py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer">▼</button>
        <button type="button" onClick={() => moveTo(pos[0] + 1, pos[1])} className="py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer">▶</button>
      </div>
    </div>
  );
};

/* ==================== 2. SKY STRIKER AIRCRAFT ENGINE ==================== */
interface Bullet {
  x: number;
  y: number;
}
interface EnemyPlane {
  x: number;
  y: number;
  speed: number;
  hp: number;
  kind: 'drone' | 'bomber' | 'star';
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

export const AircraftGameEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const totalWaves = Number(game.variantConfig.waves || 8);
  const initialShields = Number(game.variantConfig.shields || 3);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [score, setScore] = useState(0);
  const [shields, setShields] = useState(initialShields);
  const [wave, setWave] = useState(1);
  const [autoFire, setAutoFire] = useState(true);
  const [over, setOver] = useState(false);

  const stateRef = useRef({
    jetX: 210,
    targetX: 210,
    bullets: [] as Bullet[],
    enemies: [] as EnemyPlane[],
    sparks: [] as Spark[],
    keys: { left: false, right: false },
    lastShotAt: 0,
    lastSpawnAt: 0,
    score: 0,
    shields: initialShields,
    kills: 0,
    over: false,
  });

  const reset = useCallback(() => {
    stateRef.current = {
      jetX: 210,
      targetX: 210,
      bullets: [],
      enemies: [],
      sparks: [],
      keys: { left: false, right: false },
      lastShotAt: 0,
      lastSpawnAt: 0,
      score: 0,
      shields: initialShields,
      kills: 0,
      over: false,
    };
    setScore(0);
    setShields(initialShields);
    setWave(1);
    setOver(false);
  }, [initialShields]);

  const fireLaser = useCallback(() => {
    const st = stateRef.current;
    if (st.over) return;
    const now = performance.now();
    if (now - st.lastShotAt < 140) return;
    st.lastShotAt = now;
    st.bullets.push({ x: st.jetX, y: 340 });
    sfx.move();
  }, []);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') stateRef.current.keys.left = true;
      if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') stateRef.current.keys.right = true;
      if (e.key === ' ') {
        e.preventDefault();
        fireLaser();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') stateRef.current.keys.left = false;
      if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') stateRef.current.keys.right = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [fireLaser]);

  useEffect(() => {
    let rafId = 0;
    const width = 420;
    const height = 400;

    const loop = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const st = stateRef.current;
      if (!st.over) {
        if (st.keys.left) st.targetX = Math.max(26, st.targetX - 5.5);
        if (st.keys.right) st.targetX = Math.min(width - 26, st.targetX + 5.5);
        st.jetX += (st.targetX - st.jetX) * 0.28;

        if (autoFire && now - st.lastShotAt > 240) {
          st.lastShotAt = now;
          st.bullets.push({ x: st.jetX, y: 342 });
        }

        const currentWave = Math.min(totalWaves, 1 + Math.floor(st.kills / 5));
        const spawnInterval = Math.max(460, 1150 - currentWave * 85);
        if (now - st.lastSpawnAt > spawnInterval) {
          st.lastSpawnAt = now;
          const roll = Math.random();
          const kind: EnemyPlane['kind'] = roll < 0.14 ? 'star' : roll < 0.36 ? 'bomber' : 'drone';
          st.enemies.push({
            x: 28 + Math.random() * (width - 56),
            y: -20,
            speed: (kind === 'bomber' ? 1.45 : 1.9) + currentWave * 0.16,
            hp: kind === 'bomber' ? 2 : 1,
            kind,
          });
        }

        st.bullets.forEach((b) => {
          b.y -= 8.5;
        });
        st.bullets = st.bullets.filter((b) => b.y > -16);

        for (let ei = st.enemies.length - 1; ei >= 0; ei--) {
          const en = st.enemies[ei];
          en.y += en.speed;

          // Bullet hits
          let destroyed = false;
          for (let bi = st.bullets.length - 1; bi >= 0; bi--) {
            const b = st.bullets[bi];
            if (en.kind !== 'star' && Math.abs(b.x - en.x) < 20 && Math.abs(b.y - en.y) < 18) {
              st.bullets.splice(bi, 1);
              en.hp -= 1;
              if (en.hp <= 0) {
                destroyed = true;
                const pts = en.kind === 'bomber' ? 60 : 35;
                st.score += pts;
                st.kills += 1;
                setScore(st.score);
                setWave(Math.min(totalWaves, 1 + Math.floor(st.kills / 5)));
                onScore(st.score);
                sfx.pad(6);
                for (let k = 0; k < 8; k++) {
                  st.sparks.push({
                    x: en.x,
                    y: en.y,
                    vx: (Math.random() - 0.5) * 5,
                    vy: (Math.random() - 0.5) * 5,
                    life: 16,
                    color: en.kind === 'bomber' ? '#f59e0b' : '#38bdf8',
                  });
                }
              }
              break;
            }
          }
          if (destroyed) {
            st.enemies.splice(ei, 1);
            continue;
          }

          // Jet collision
          if (Math.abs(en.x - st.jetX) < 26 && Math.abs(en.y - 354) < 24) {
            st.enemies.splice(ei, 1);
            if (en.kind === 'star') {
              st.score += 50;
              st.shields = Math.min(5, st.shields + 1);
              setScore(st.score);
              setShields(st.shields);
              onScore(st.score);
              sfx.win();
            } else {
              st.shields -= 1;
              setShields(st.shields);
              sfx.fail();
              if (st.shields <= 0) {
                st.over = true;
                setOver(true);
              }
            }
            continue;
          }

          if (en.y > height + 24) {
            st.enemies.splice(ei, 1);
          }
        }
      }

      st.sparks.forEach((sp) => {
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life -= 1;
      });
      st.sparks = st.sparks.filter((sp) => sp.life > 0);

      // Draw sky arena
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#020617');
      grad.addColorStop(1, '#0f172a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Moving starfield
      ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      for (let i = 0; i < 24; i++) {
        const sx = (i * 73) % width;
        const sy = ((i * 59 + now * 0.08) % height);
        ctx.fillRect(sx, sy, 2, 2);
      }

      // Draw bullets
      ctx.fillStyle = '#34d399';
      st.bullets.forEach((b) => {
        ctx.fillRect(b.x - 2, b.y - 10, 4, 14);
      });

      // Draw enemies & stars
      st.enemies.forEach((en) => {
        ctx.save();
        ctx.translate(en.x, en.y);
        if (en.kind === 'star') {
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(0, 0, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('★', 0, 1);
        } else {
          ctx.fillStyle = en.kind === 'bomber' ? '#f97316' : '#ef4444';
          ctx.beginPath();
          ctx.moveTo(0, 14);
          ctx.lineTo(-15, -10);
          ctx.lineTo(0, -4);
          ctx.lineTo(15, -10);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      });

      // Draw player aircraft jet
      ctx.save();
      ctx.translate(st.jetX, 355);
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.lineTo(18, 14);
      ctx.lineTo(5, 8);
      ctx.lineTo(0, 16);
      ctx.lineTo(-5, 8);
      ctx.lineTo(-18, 14);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#a7f3d0';
      ctx.beginPath();
      ctx.ellipse(0, -4, 4, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Sparks
      st.sparks.forEach((sp) => {
        ctx.fillStyle = sp.color;
        ctx.fillRect(sp.x, sp.y, 3, 3);
      });

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [autoFire, onScore, totalWaves]);

  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 420;
    stateRef.current.targetX = Math.max(24, Math.min(396, x));
  };

  return (
    <div className="flex flex-col items-center gap-3 w-full max-w-lg">
      <div className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold">
        <span className="text-emerald-600 dark:text-emerald-400 font-mono text-sm">
          SCORE: {score}
        </span>
        <span className="inline-flex items-center gap-1 text-sky-500 font-mono">
          WAVE {wave}/{totalWaves}
        </span>
        <span className="inline-flex items-center gap-1 text-amber-500">
          <Shield className="w-4 h-4" />
          ×{shields}
        </span>
        <button
          type="button"
          onClick={() => setAutoFire((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
            autoFire ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          Auto-Fire {autoFire ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="relative w-full max-w-[420px]">
        <canvas
          ref={canvasRef}
          width={420}
          height={400}
          onPointerMove={handlePointer}
          onPointerDown={(e) => {
            handlePointer(e);
            fireLaser();
          }}
          className="w-full rounded-2xl border-2 border-emerald-500/40 bg-slate-950 touch-none cursor-crosshair shadow-xl"
        />
        {over && (
          <div className="absolute inset-0 rounded-2xl bg-slate-950/85 flex flex-col items-center justify-center gap-3 text-white p-4 text-center">
            <div className="text-2xl font-display font-extrabold text-amber-400">MISSION ENDED</div>
            <div className="text-sm font-mono">Final Score: {score} · Wave {wave}</div>
            <button
              type="button"
              onClick={reset}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm cursor-pointer"
            >
              Launch New Sortie
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            stateRef.current.targetX = Math.max(26, stateRef.current.targetX - 55);
          }}
          className="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer"
        >
          ◀ Bank Left
        </button>
        <button
          type="button"
          onClick={fireLaser}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5" />
          Fire Laser
        </button>
        <button
          type="button"
          onClick={() => {
            stateRef.current.targetX = Math.min(394, stateRef.current.targetX + 55);
          }}
          className="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer"
        >
          Bank Right ▶
        </button>
      </div>
    </div>
  );
};
