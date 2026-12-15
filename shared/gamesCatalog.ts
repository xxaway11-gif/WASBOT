export type GameEngineType =
  | 'tictactoe'
  | 'memory'
  | 'wordle'
  | 'trivia'
  | 'math'
  | 'snake'
  | '2048'
  | 'hangman'
  | 'minesweeper'
  | 'rps'
  | 'simon'
  | 'reaction'
  | 'football'
  | 'dicecasino'
  | 'wordcross'
  | 'spelling'
  | 'miner'
  | 'aircraft';

export type GameCategory =
  | 'Board & Strategy'
  | 'Word & Language'
  | 'Trivia & Quiz'
  | 'Math & Logic'
  | 'Memory & Pattern'
  | 'Arcade & Reflex'
  | 'Sports & Casino';

export type GameLevel = 'Easy' | 'Mid' | 'Hard';

export interface GameDefinition {
  id: number;
  slug: string;
  title: string;
  category: GameCategory;
  engine: GameEngineType;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  description: string;
  variantConfig: Record<string, string | number | boolean>;
  generated?: boolean;
}

export function normalizeGameLevel(diff: string | undefined | null): GameLevel {
  const low = String(diff || '').trim().toLowerCase();
  if (low === 'hard' || low === 'pro' || low === 'expert') return 'Hard';
  if (low === 'mid' || low === 'medium' || low === 'normal') return 'Mid';
  return 'Easy';
}

export function parseGameLevelInput(token: string | undefined | null): GameLevel | null {
  const low = String(token || '').trim().toLowerCase();
  if (low === 'easy' || low === 'ez' || low === 'beginner') return 'Easy';
  if (low === 'mid' || low === 'medium' || low === 'med' || low === 'normal') return 'Mid';
  if (low === 'hard' || low === 'pro' || low === 'expert' || low === 'insane') return 'Hard';
  return null;
}

export function levelToCatalogDifficulty(level: GameLevel): 'Easy' | 'Medium' | 'Hard' {
  if (level === 'Mid') return 'Medium';
  return level;
}

export function applyDifficultyToConfig(
  engine: GameEngineType,
  baseConfig: Record<string, string | number | boolean>,
  level: GameLevel
): Record<string, string | number | boolean> {
  const cfg = { ...baseConfig };
  if (engine === 'snake') {
    if (level === 'Easy') {
      cfg.grid = Math.max(12, Number(cfg.grid || 12));
      cfg.wrap = true;
      cfg.speedMs = 175;
    } else if (level === 'Mid') {
      cfg.grid = Math.max(12, Number(cfg.grid || 12));
      cfg.wrap = false;
      cfg.speedMs = 130;
    } else {
      cfg.grid = Math.max(14, Number(cfg.grid || 14));
      cfg.wrap = false;
      cfg.speedMs = 90;
    }
  } else if (engine === 'tictactoe') {
    cfg.smartAi = level !== 'Easy';
    if (level === 'Hard' && Number(cfg.size || 3) < 4) {
      cfg.size = 4;
      cfg.winLen = 4;
    } else if (level === 'Easy') {
      cfg.size = Number(baseConfig.size || 3);
      cfg.winLen = Number(baseConfig.winLen || cfg.size);
    }
  } else if (engine === 'hangman') {
    cfg.lives = level === 'Easy' ? 8 : level === 'Mid' ? 6 : 4;
  } else if (engine === 'minesweeper') {
    const baseSize = Number(baseConfig.size || 8);
    cfg.size = level === 'Easy' ? Math.max(6, Math.min(8, baseSize)) : level === 'Mid' ? Math.max(8, baseSize) : Math.max(9, baseSize);
    cfg.mines = level === 'Easy' ? 6 : level === 'Mid' ? 12 : 18;
  } else if (engine === 'football') {
    cfg.keeperSkill = level === 'Easy' ? 0.25 : level === 'Mid' ? 0.52 : 0.76;
    cfg.rounds = level === 'Easy' ? 5 : level === 'Mid' ? 6 : 7;
  } else if (engine === 'dicecasino') {
    cfg.startChips = level === 'Easy' ? 1200 : level === 'Mid' ? 800 : 400;
    cfg.minBet = level === 'Easy' ? 50 : level === 'Mid' ? 100 : 150;
  } else if (engine === '2048') {
    cfg.target = level === 'Easy' ? 512 : level === 'Mid' ? 2048 : 4096;
  } else if (engine === 'math' || engine === 'trivia') {
    cfg.rounds = level === 'Easy' ? 5 : level === 'Mid' ? 8 : 12;
  } else if (engine === 'rps') {
    cfg.targetWins = level === 'Easy' ? 2 : level === 'Mid' ? 3 : 5;
  } else if (engine === 'simon') {
    cfg.tempo = level === 'Easy' ? 620 : level === 'Mid' ? 460 : 300;
    if (level === 'Hard') cfg.pads = Math.max(6, Number(cfg.pads || 4));
  } else if (engine === 'miner') {
    cfg.size = level === 'Easy' ? 6 : level === 'Mid' ? 6 : 7;
    cfg.bombs = level === 'Easy' ? 4 : level === 'Mid' ? 7 : 10;
    cfg.target = level === 'Easy' ? 150 : level === 'Mid' ? 240 : 350;
  } else if (engine === 'aircraft') {
    cfg.lanes = 7;
    cfg.waves = level === 'Easy' ? 6 : level === 'Mid' ? 8 : 10;
    cfg.shields = level === 'Easy' ? 4 : level === 'Mid' ? 3 : 2;
  }
  return cfg;
}

interface VariantSeed {
  slug: string;
  title: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  description: string;
  variantConfig: Record<string, string | number | boolean>;
}

const ENGINE_GROUPS: Array<{
  engine: GameEngineType;
  category: GameCategory;
  variants: VariantSeed[];
}> = [
  {
    engine: 'tictactoe',
    category: 'Board & Strategy',
    variants: [
      { slug: 'ttt-classic', title: 'Tic Tac Toe Classic', difficulty: 'Easy', description: 'Classic 3x3 grid duel against the tactical bot.', variantConfig: { size: 3, misere: false, smartAi: true } },
      { slug: 'ttt-misere', title: 'Misere Tic Tac Toe', difficulty: 'Medium', description: 'Force the bot into making three in a row to win.', variantConfig: { size: 3, misere: true, smartAi: true } },
      { slug: 'ttt-4x4', title: 'Grid 4x4 Tactics', difficulty: 'Medium', description: 'Expanded 4x4 board requiring four marks in a line.', variantConfig: { size: 4, misere: false, smartAi: true } },
      { slug: 'ttt-blitz', title: 'Blitz Marks 3x3', difficulty: 'Easy', description: 'Fast-paced 3x3 match with instant bot counter-moves.', variantConfig: { size: 3, misere: false, smartAi: false } },
      { slug: 'ttt-grandmaster', title: 'Grandmaster Grid', difficulty: 'Hard', description: 'Unbeatable minimax bot on a 3x3 arena.', variantConfig: { size: 3, misere: false, smartAi: true } },
      { slug: 'ttt-reverse-4', title: 'Reverse 4x4 Duel', difficulty: 'Hard', description: 'Avoid completing four in a row across 16 cells.', variantConfig: { size: 4, misere: true, smartAi: true } },
      { slug: 'ttt-corner-clash', title: 'Corner Clash', difficulty: 'Medium', description: 'Control the edges and diagonals on a 3x3 board.', variantConfig: { size: 3, misere: false, smartAi: true } },
      { slug: 'ttt-arena-5', title: 'Five-Square Arena', difficulty: 'Hard', description: '5x5 strategic grid where four in a line wins.', variantConfig: { size: 5, winLen: 4, smartAi: true } },
      { slug: 'ttt-pocket', title: 'Pocket X & O', difficulty: 'Easy', description: 'Lightweight warm-up round with forgiving AI.', variantConfig: { size: 3, misere: false, smartAi: false } },
    ],
  },
  {
    engine: 'memory',
    category: 'Memory & Pattern',
    variants: [
      { slug: 'mem-symbols', title: 'Symbol Vault', difficulty: 'Easy', description: 'Flip and match pairs of geometric bot glyphs.', variantConfig: { pairs: 6, theme: 'symbols' } },
      { slug: 'mem-binary', title: 'Binary Matrix', difficulty: 'Medium', description: 'Memorize and pair 8 tech code tokens.', variantConfig: { pairs: 8, theme: 'tech' } },
      { slug: 'mem-animals', title: 'Wild Safari Pairs', difficulty: 'Easy', description: 'Match wildlife cards in as few flips as possible.', variantConfig: { pairs: 6, theme: 'animals' } },
      { slug: 'mem-cosmos', title: 'Cosmos Deck', difficulty: 'Medium', description: 'Deep-space icons across a 16-card grid.', variantConfig: { pairs: 8, theme: 'space' } },
      { slug: 'mem-master-12', title: 'Grand Memory 24', difficulty: 'Hard', description: '24-card endurance board for sharp recall.', variantConfig: { pairs: 12, theme: 'symbols' } },
      { slug: 'mem-fruits', title: 'Orchard Flip', difficulty: 'Easy', description: 'Bright fruit card pairs with clean flip motion.', variantConfig: { pairs: 6, theme: 'food' } },
      { slug: 'mem-flags', title: 'Signal Codes', difficulty: 'Medium', description: 'Match international signal markers quickly.', variantConfig: { pairs: 8, theme: 'flags' } },
      { slug: 'mem-hex', title: 'Hex Color Match', difficulty: 'Hard', description: '10 pairs of distinct hex swatch cards.', variantConfig: { pairs: 10, theme: 'colors' } },
      { slug: 'mem-zen', title: 'Zen Tile Pairs', difficulty: 'Easy', description: 'Relaxed 12-tile pattern pairing session.', variantConfig: { pairs: 6, theme: 'zen' } },
    ],
  },
  {
    engine: 'wordle',
    category: 'Word & Language',
    variants: [
      { slug: 'wordle-classic', title: 'WordGuess Classic', difficulty: 'Medium', description: 'Guess the hidden 5-letter word in 6 tries.', variantConfig: { pack: 'classic', length: 5 } },
      { slug: 'wordle-tech', title: 'Dev WordGuess', difficulty: 'Medium', description: '5-letter programming and server terms.', variantConfig: { pack: 'tech', length: 5 } },
      { slug: 'wordle-sprint', title: '4-Letter Sprint', difficulty: 'Easy', description: 'Snappy 4-letter word deduction puzzle.', variantConfig: { pack: 'short', length: 4 } },
      { slug: 'wordle-pro', title: '6-Letter Master', difficulty: 'Hard', description: 'Challenging 6-letter vocabulary vault.', variantConfig: { pack: 'long', length: 6 } },
      { slug: 'wordle-nature', title: 'Earth & Flora', difficulty: 'Easy', description: '5-letter nature, weather, and animal words.', variantConfig: { pack: 'nature', length: 5 } },
      { slug: 'wordle-space', title: 'Orbital Lexicon', difficulty: 'Medium', description: 'Astronomy and spaceflight 5-letter words.', variantConfig: { pack: 'space', length: 5 } },
      { slug: 'wordle-culinary', title: 'Chef WordGuess', difficulty: 'Easy', description: 'Guess tasty 5-letter kitchen ingredients.', variantConfig: { pack: 'food', length: 5 } },
      { slug: 'wordle-cyber', title: 'Cipher Lexicon', difficulty: 'Hard', description: 'Cryptography and security 5-letter terms.', variantConfig: { pack: 'cyber', length: 5 } },
      { slug: 'wordle-daily', title: 'Daily Bot Word', difficulty: 'Medium', description: 'Curated daily word challenge for chat groups.', variantConfig: { pack: 'classic', length: 5 } },
    ],
  },
  {
    engine: 'trivia',
    category: 'Trivia & Quiz',
    variants: [
      { slug: 'trivia-general', title: 'World Trivia', difficulty: 'Easy', description: 'Mixed general knowledge multiple-choice sprint.', variantConfig: { topic: 'general' } },
      { slug: 'trivia-tech', title: 'Tech & AI Quiz', difficulty: 'Medium', description: 'Software, hardware, and AI milestones.', variantConfig: { topic: 'tech' } },
      { slug: 'trivia-science', title: 'Science Lab Quiz', difficulty: 'Medium', description: 'Physics, chemistry, and biology questions.', variantConfig: { topic: 'science' } },
      { slug: 'trivia-geo', title: 'Atlas Capitals', difficulty: 'Easy', description: 'Countries, capitals, and landmarks trivia.', variantConfig: { topic: 'geography' } },
      { slug: 'trivia-gaming', title: 'Arcade Lore', difficulty: 'Easy', description: 'Classic consoles, mechanics, and esports.', variantConfig: { topic: 'gaming' } },
      { slug: 'trivia-space', title: 'Deep Space Quiz', difficulty: 'Hard', description: 'Planets, missions, and astrophysics facts.', variantConfig: { topic: 'space' } },
      { slug: 'trivia-history', title: 'Timeline Challenge', difficulty: 'Medium', description: 'World history turning points and inventors.', variantConfig: { topic: 'history' } },
      { slug: 'trivia-cyber', title: 'NetSec Trivia', difficulty: 'Hard', description: 'Protocols, ports, and security concepts.', variantConfig: { topic: 'cyber' } },
      { slug: 'trivia-music', title: 'Sound & Cinema', difficulty: 'Easy', description: 'Iconic films, instruments, and rhythm trivia.', variantConfig: { topic: 'culture' } },
    ],
  },
  {
    engine: 'math',
    category: 'Math & Logic',
    variants: [
      { slug: 'math-blitz', title: 'Arithmetic Blitz', difficulty: 'Easy', description: 'Solve rapid addition and subtraction chains.', variantConfig: { mode: 'arithmetic', rounds: 10 } },
      { slug: 'math-multiply', title: 'Times Table Rush', difficulty: 'Medium', description: 'High-speed multiplication accuracy test.', variantConfig: { mode: 'multiply', rounds: 10 } },
      { slug: 'math-algebra', title: 'Solve for X', difficulty: 'Medium', description: 'Find the missing integer in linear equations.', variantConfig: { mode: 'algebra', rounds: 8 } },
      { slug: 'math-prime', title: 'Prime Hunter', difficulty: 'Hard', description: 'Spot whether each number is prime or composite.', variantConfig: { mode: 'prime', rounds: 10 } },
      { slug: 'math-binary', title: 'Binary Decoder', difficulty: 'Hard', description: 'Convert 5-bit binary numbers to decimal fast.', variantConfig: { mode: 'binary', rounds: 8 } },
      { slug: 'math-modulo', title: 'Modulo Duel', difficulty: 'Medium', description: 'Compute remainders under time pressure.', variantConfig: { mode: 'modulo', rounds: 8 } },
      { slug: 'math-sequence', title: 'Pattern Sequence', difficulty: 'Medium', description: 'Predict the next number in the progression.', variantConfig: { mode: 'sequence', rounds: 8 } },
      { slug: 'math-percent', title: 'Percent Sprint', difficulty: 'Easy', description: 'Mental percentage calculations made quick.', variantConfig: { mode: 'percent', rounds: 8 } },
      { slug: 'math-hardcore', title: 'Grand Calc Pro', difficulty: 'Hard', description: 'Mixed multi-operator mental math endurance.', variantConfig: { mode: 'mixed', rounds: 12 } },
    ],
  },
  {
    engine: 'snake',
    category: 'Arcade & Reflex',
    variants: [
      { slug: 'snake-classic', title: 'Neon Serpent', difficulty: 'Easy', description: 'Classic grid snake with smooth keyboard & swipe play.', variantConfig: { speedMs: 135, wrap: false, grid: 16 } },
      { slug: 'snake-turbo', title: 'Turbo Viper', difficulty: 'Hard', description: 'High-velocity snake arena for sharp reflexes.', variantConfig: { speedMs: 85, wrap: false, grid: 16 } },
      { slug: 'snake-zen', title: 'Portal Wrap Snake', difficulty: 'Easy', description: 'Edges wrap seamlessly around the opposite side.', variantConfig: { speedMs: 140, wrap: true, grid: 16 } },
      { slug: 'snake-compact', title: 'Micro Grid Snake', difficulty: 'Medium', description: 'Tight 12x12 chamber with fast tail growth.', variantConfig: { speedMs: 120, wrap: false, grid: 12 } },
      { slug: 'snake-wide', title: 'Open Field Python', difficulty: 'Easy', description: 'Spacious 20x20 grid for long combo runs.', variantConfig: { speedMs: 125, wrap: true, grid: 20 } },
      { slug: 'snake-sprint', title: 'Speed Coil', difficulty: 'Hard', description: 'Fast wrap-around arena with rapid pacing.', variantConfig: { speedMs: 90, wrap: true, grid: 16 } },
      { slug: 'snake-tactical', title: 'Slow Precision', difficulty: 'Easy', description: 'Deliberate pacing to fill the entire grid.', variantConfig: { speedMs: 170, wrap: false, grid: 14 } },
      { slug: 'snake-overdrive', title: 'Overdrive Adder', difficulty: 'Hard', description: 'Tight 14x14 chamber at breakneck tick speed.', variantConfig: { speedMs: 80, wrap: false, grid: 14 } },
      { slug: 'snake-emerald', title: 'Emerald Loop', difficulty: 'Medium', description: 'Balanced standard arena for high score chases.', variantConfig: { speedMs: 115, wrap: false, grid: 18 } },
      { slug: 'snake-snack', title: 'Snack Game Dash', difficulty: 'Easy', description: 'Gobble burgers, pizzas, and snacks with 30s quick-play energy.', variantConfig: { speedMs: 120, wrap: true, grid: 12, snackMode: true } },
      { slug: 'snake-nigerian-feast', title: 'Naija Snack Feast', difficulty: 'Medium', description: 'Catch smoky jollof, suya, and puff-puff snacks across the 3D arena.', variantConfig: { speedMs: 105, wrap: true, grid: 14, snackMode: true, theme: 'naija' } },
      { slug: 'snake-burger-rush', title: 'Midnight Snack Rush', difficulty: 'Hard', description: 'Turbo snack chase through warp walls in 30s rounds.', variantConfig: { speedMs: 85, wrap: true, grid: 12, snackMode: true } },
    ],
  },
  {
    engine: '2048',
    category: 'Math & Logic',
    variants: [
      { slug: '2048-classic', title: '2048 Classic', difficulty: 'Medium', description: 'Slide and merge matching powers of 2.', variantConfig: { size: 4, target: 2048, base: 2 } },
      { slug: '2048-1024', title: '1024 Sprint', difficulty: 'Easy', description: 'Reach the 1024 tile in a quicker run.', variantConfig: { size: 4, target: 1024, base: 2 } },
      { slug: '2048-4096', title: '4096 Endurance', difficulty: 'Hard', description: 'Push past 2048 to forge the 4096 tile.', variantConfig: { size: 4, target: 4096, base: 2 } },
      { slug: '2048-mini', title: 'Mini 3x3 Merge', difficulty: 'Hard', description: 'Compact 3x3 board with tight tile economy.', variantConfig: { size: 3, target: 512, base: 2 } },
      { slug: '2048-giant', title: '5x5 Mega Merge', difficulty: 'Easy', description: 'Expanded 5x5 board for massive tile chains.', variantConfig: { size: 5, target: 4096, base: 2 } },
      { slug: '2048-powers3', title: 'Powers of 3', difficulty: 'Medium', description: 'Merge 3, 9, 27, 81 up to 2187.', variantConfig: { size: 4, target: 2187, base: 3 } },
      { slug: '2048-powers5', title: 'Powers of 5', difficulty: 'Medium', description: 'Multiply fives into massive decimal tiles.', variantConfig: { size: 4, target: 3125, base: 5 } },
      { slug: '2048-zen', title: 'Zen Tile Slide', difficulty: 'Easy', description: 'Low-pressure 5x5 merge sandbox.', variantConfig: { size: 5, target: 2048, base: 2 } },
      { slug: '2048-blitz', title: '512 Quick Match', difficulty: 'Easy', description: 'Fast 4x4 race to the 512 milestone.', variantConfig: { size: 4, target: 512, base: 2 } },
    ],
  },
  {
    engine: 'hangman',
    category: 'Word & Language',
    variants: [
      { slug: 'hang-classic', title: 'Hangman Classic', difficulty: 'Easy', description: 'Uncover the secret word before 6 misses.', variantConfig: { pack: 'classic', lives: 6 } },
      { slug: 'hang-tech', title: 'Stack Overflowed', difficulty: 'Medium', description: 'Programming languages, protocols, and tools.', variantConfig: { pack: 'tech', lives: 6 } },
      { slug: 'hang-animals', title: 'Creature Guess', difficulty: 'Easy', description: 'Guess wildlife species letter by letter.', variantConfig: { pack: 'animals', lives: 6 } },
      { slug: 'hang-countries', title: 'Nation Explorer', difficulty: 'Medium', description: 'World countries with 6 lives.', variantConfig: { pack: 'countries', lives: 6 } },
      { slug: 'hang-space', title: 'Starlight Hangman', difficulty: 'Medium', description: 'Nebulae, moons, and spacecraft vocabulary.', variantConfig: { pack: 'space', lives: 6 } },
      { slug: 'hang-hardcore', title: '4-Life Gauntlet', difficulty: 'Hard', description: 'Longer words with only 4 allowed mistakes.', variantConfig: { pack: 'hard', lives: 4 } },
      { slug: 'hang-food', title: 'Bistro Words', difficulty: 'Easy', description: 'Dishes, spices, and global cuisine.', variantConfig: { pack: 'food', lives: 6 } },
      { slug: 'hang-sports', title: 'Stadium Lexicon', difficulty: 'Easy', description: 'Sports equipment, leagues, and actions.', variantConfig: { pack: 'sports', lives: 6 } },
      { slug: 'hang-myth', title: 'Mythic Vault', difficulty: 'Hard', description: 'Ancient legends, beasts, and artifacts.', variantConfig: { pack: 'myth', lives: 5 } },
    ],
  },
  {
    engine: 'minesweeper',
    category: 'Board & Strategy',
    variants: [
      { slug: 'mine-mini', title: 'Pocket Sweep 6x6', difficulty: 'Easy', description: 'Quick 6x6 minefield with 5 hidden hazards.', variantConfig: { size: 6, mines: 5 } },
      { slug: 'mine-classic', title: 'Classic Sweep 8x8', difficulty: 'Easy', description: 'Balanced 8x8 grid with 10 mines.', variantConfig: { size: 8, mines: 10 } },
      { slug: 'mine-tactical', title: 'Tactical 9x9', difficulty: 'Medium', description: '9x9 grid concealing 14 mines.', variantConfig: { size: 9, mines: 14 } },
      { slug: 'mine-dense', title: 'Dense Sector 8x8', difficulty: 'Hard', description: '16 mines packed into an 8x8 perimeter.', variantConfig: { size: 8, mines: 16 } },
      { slug: 'mine-sector10', title: 'Sector 10x10', difficulty: 'Medium', description: 'Wide 10x10 board with 18 mines.', variantConfig: { size: 10, mines: 18 } },
      { slug: 'mine-expert', title: 'Expert Grid 10x10', difficulty: 'Hard', description: '24 mines across 100 cells for pros.', variantConfig: { size: 10, mines: 24 } },
      { slug: 'mine-sprint', title: '3-Mine Warmup', difficulty: 'Easy', description: 'Breezy 6x6 sweep to practice flagging.', variantConfig: { size: 6, mines: 3 } },
      { slug: 'mine-perimeter', title: 'Perimeter Sweep', difficulty: 'Medium', description: '9x9 tactical sweep with 12 mines.', variantConfig: { size: 9, mines: 12 } },
      { slug: 'mine-hazard', title: 'Hazard Zone 7x7', difficulty: 'Medium', description: 'Compact 7x7 minefield with 10 mines.', variantConfig: { size: 7, mines: 10 } },
    ],
  },
  {
    engine: 'rps',
    category: 'Board & Strategy',
    variants: [
      { slug: 'rps-classic', title: 'Rock Paper Scissors', difficulty: 'Easy', description: 'Classic 3-move duel against the bot.', variantConfig: { mode: 'classic', targetWins: 3 } },
      { slug: 'rps-5', title: 'RPS-Lizard-Spock', difficulty: 'Medium', description: '5-weapon tactical standoff with expanded counters.', variantConfig: { mode: 'spock', targetWins: 3 } },
      { slug: 'rps-elements', title: 'Elemental Clash', difficulty: 'Easy', description: 'Fire, Water, and Grass battle loop.', variantConfig: { mode: 'elements', targetWins: 3 } },
      { slug: 'rps-rpg', title: 'Knight Archer Mage', difficulty: 'Easy', description: 'Medieval triangle duel to 5 victories.', variantConfig: { mode: 'rpg', targetWins: 5 } },
      { slug: 'rps-cyber', title: 'Firewall Exploit Patch', difficulty: 'Medium', description: 'Cybersecurity themed 3-way showdown.', variantConfig: { mode: 'cyber', targetWins: 3 } },
      { slug: 'rps-endurance', title: 'First to 7 Duel', difficulty: 'Medium', description: 'Longer match testing pattern reads.', variantConfig: { mode: 'classic', targetWins: 7 } },
      { slug: 'rps-sudden', title: 'One-Shot Showdown', difficulty: 'Hard', description: 'Single decisive round takes all.', variantConfig: { mode: 'classic', targetWins: 1 } },
      { slug: 'rps-spock-5', title: 'Grand 5-Move First to 5', difficulty: 'Hard', description: 'Extended RPS-Lizard-Spock championship.', variantConfig: { mode: 'spock', targetWins: 5 } },
      { slug: 'rps-alchemy', title: 'Sun Moon Eclipse', difficulty: 'Easy', description: 'Celestial triad duel with crisp odds.', variantConfig: { mode: 'celestial', targetWins: 3 } },
    ],
  },
  {
    engine: 'simon',
    category: 'Memory & Pattern',
    variants: [
      { slug: 'simon-classic', title: 'Signal Echo 4-Pad', difficulty: 'Easy', description: 'Repeat the growing 4-color light & audio pattern.', variantConfig: { pads: 4, reverse: false, tempo: 520 } },
      { slug: 'simon-turbo', title: 'Turbo Pulse', difficulty: 'Hard', description: 'High-tempo 4-pad pattern memory.', variantConfig: { pads: 4, reverse: false, tempo: 300 } },
      { slug: 'simon-reverse', title: 'Reverse Echo', difficulty: 'Hard', description: 'Repeat the bot sequence in backwards order.', variantConfig: { pads: 4, reverse: true, tempo: 520 } },
      { slug: 'simon-6pad', title: 'Hexa Pad Echo', difficulty: 'Medium', description: 'Six distinct signal nodes to track.', variantConfig: { pads: 6, reverse: false, tempo: 480 } },
      { slug: 'simon-zen', title: 'Calm Pulse', difficulty: 'Easy', description: 'Unhurried visual rhythm memory exercise.', variantConfig: { pads: 4, reverse: false, tempo: 680 } },
      { slug: 'simon-6turbo', title: 'Hexa Overdrive', difficulty: 'Hard', description: 'Six signal pads at rapid playback tempo.', variantConfig: { pads: 6, reverse: false, tempo: 320 } },
      { slug: 'simon-6reverse', title: 'Hexa Mirror', difficulty: 'Hard', description: 'Six pads played back in reverse sequence.', variantConfig: { pads: 6, reverse: true, tempo: 500 } },
      { slug: 'simon-9pad', title: 'Matrix 3x3 Echo', difficulty: 'Hard', description: 'Nine-node grid signal repetition.', variantConfig: { pads: 9, reverse: false, tempo: 460 } },
      { slug: 'simon-sprint', title: 'Quick Beat 4', difficulty: 'Medium', description: 'Snappy 4-pad sequence builder.', variantConfig: { pads: 4, reverse: false, tempo: 400 } },
    ],
  },
  {
    engine: 'reaction',
    category: 'Arcade & Reflex',
    variants: [
      { slug: 'react-reflex', title: 'Millisecond Reflex', difficulty: 'Easy', description: 'Click the instant the signal flips from amber to emerald.', variantConfig: { mode: 'reflex' } },
      { slug: 'react-whack', title: 'Whack-a-Node', difficulty: 'Easy', description: 'Tap active bot nodes across a 3x3 grid for 20s.', variantConfig: { mode: 'whack', grid: 9, duration: 20 } },
      { slug: 'react-whack16', title: '4x4 Node Blitz', difficulty: 'Hard', description: 'Rapid-fire 16-node reflex grid for 20s.', variantConfig: { mode: 'whack', grid: 16, duration: 20 } },
      { slug: 'react-sequence', title: 'Order 1 to 16', difficulty: 'Medium', description: 'Click numbers 1 through 16 in ascending order.', variantConfig: { mode: 'order', count: 16 } },
      { slug: 'react-sequence25', title: 'Schulte Grid 1-25', difficulty: 'Hard', description: 'Classic 5x5 Schulte attention sprint.', variantConfig: { mode: 'order', count: 25 } },
      { slug: 'react-stroop', title: 'Color Word Clash', difficulty: 'Medium', description: 'Pick the ink color, not the written word.', variantConfig: { mode: 'stroop', rounds: 12 } },
      { slug: 'react-odd', title: 'Odd Tile Hunter', difficulty: 'Easy', description: 'Spot the slightly different shade in the grid.', variantConfig: { mode: 'odd', rounds: 10 } },
      { slug: 'react-typing', title: 'Bot Command Type', difficulty: 'Medium', description: 'Type 8 bot commands as fast as possible.', variantConfig: { mode: 'typing', rounds: 8 } },
      { slug: 'react-timing', title: 'Precision Bar Stop', difficulty: 'Medium', description: 'Stop the oscillating marker inside the target zone.', variantConfig: { mode: 'timing', rounds: 5 } },
    ],
  },
  {
    engine: 'football',
    category: 'Sports & Casino',
    variants: [
      { slug: 'football-striker', title: '3D Striker Penalty', difficulty: 'Easy', description: 'Aim left, center, or top corners past a diving 3D goalkeeper in 30s.', variantConfig: { rounds: 5, keeperSkill: 0.45 } },
      { slug: 'football-worldcup', title: 'World Cup Shootout', difficulty: 'Medium', description: 'Five high-stakes penalty kicks under bright 3D stadium floodlights.', variantConfig: { rounds: 5, keeperSkill: 0.6 } },
      { slug: 'football-sudden', title: 'Super Eagles Shootout', difficulty: 'Hard', description: 'Rapid-fire championship penalties against an elite keeper.', variantConfig: { rounds: 7, keeperSkill: 0.7 } },
    ],
  },
  {
    engine: 'dicecasino',
    category: 'Sports & Casino',
    variants: [
      { slug: 'dice-casino', title: 'Dice Casino Royale', difficulty: 'Easy', description: 'Roll twin 3D dice on the emerald table: bet Low, Lucky 7, High, or Doubles.', variantConfig: { startChips: 500, minBet: 50 } },
      { slug: 'dice-lucky7', title: 'Lucky 7 High-Roller', difficulty: 'Medium', description: 'Chase 4x payouts on Lucky 7 and 5x on Doubles before the 30s clock runs out.', variantConfig: { startChips: 1000, minBet: 100 } },
      { slug: 'dice-doubles', title: 'VIP Doubles Table', difficulty: 'Hard', description: 'High-limit twin dice showdown playable solo or in WhatsApp multiplayer.', variantConfig: { startChips: 1500, minBet: 150 } },
    ],
  },
  {
    engine: 'wordcross',
    category: 'Word & Language',
    variants: [
      { slug: 'wordcross-world', title: 'World Words Cross', difficulty: 'Medium', description: 'Intersecting 3D crossword grid featuring global & African vocabulary.', variantConfig: { lang: 'world' } },
      { slug: 'wordcross-nigeria', title: 'Naija Words Cross', difficulty: 'Easy', description: 'Solve intersecting Yoruba, Igbo, Hausa, and Nigerian Pidgin clues.', variantConfig: { lang: 'nigeria' } },
      { slug: 'wordcross-global', title: 'Lagos & Global Cross', difficulty: 'Medium', description: 'Fast 30s-per-turn crossword puzzle with shared intersection cubes.', variantConfig: { lang: 'world' } },
    ],
  },
  {
    engine: 'spelling',
    category: 'Word & Language',
    variants: [
      { slug: 'spelling-world', title: 'World & Nigerian Spelling', difficulty: 'Easy', description: 'Spell words across ALL languages including Yoruba, Igbo, Hausa, Pidgin & global.', variantConfig: { lang: 'world' } },
      { slug: 'spelling-yoruba', title: 'Yoruba Spelling Bee', difficulty: 'Easy', description: 'Spell authentic Yoruba words (Alafia, Imole, Adura, Amala) in 3D & WhatsApp.', variantConfig: { lang: 'yoruba' } },
      { slug: 'spelling-igbo', title: 'Igbo Spelling Bee', difficulty: 'Easy', description: 'Spell Igbo vocabulary (Chukwu, Amara, Mmiri, Omalicha) against the 30s clock.', variantConfig: { lang: 'igbo' } },
      { slug: 'spelling-hausa', title: 'Hausa Spelling Bee', difficulty: 'Easy', description: 'Master Hausa spellings (Lafiya, Nagode, Sarki, Kasuwa) in 3D & chat.', variantConfig: { lang: 'hausa' } },
      { slug: 'spelling-pidgin', title: 'Nigerian Pidgin Spelling', difficulty: 'Easy', description: 'Spell iconic Naija Pidgin classics (Wahala, Jollof, Sabi, Japa, Suya).', variantConfig: { lang: 'pidgin' } },
      { slug: 'spelling-euro', title: 'French & Spanish Spelling', difficulty: 'Medium', description: 'Spell European romance words with live 30-second countdown rounds.', variantConfig: { lang: 'french' } },
      { slug: 'spelling-africa', title: 'Swahili & Arabic Spelling', difficulty: 'Medium', description: 'Spell Swahili and Arabic words (Asante, Safari, Salam, Habibi).', variantConfig: { lang: 'swahili' } },
    ],
  },
  {
    engine: 'miner',
    category: 'Arcade & Reflex',
    variants: [
      { slug: 'miner-gold', title: 'Gold Rush Miner', difficulty: 'Easy', description: 'Dig through rock shafts with arrows or up/down/left/right to collect gold & diamonds while dodging hidden bombs.', variantConfig: { size: 6, bombs: 4, target: 150 } },
      { slug: 'miner-crystal', title: 'Crystal Cavern Miner', difficulty: 'Medium', description: 'Deep underground mining expedition packed with rare diamonds and sneaky blast traps.', variantConfig: { size: 6, bombs: 7, target: 240 } },
      { slug: 'miner-deep', title: 'Obsidian Deep Miner', difficulty: 'Hard', description: 'High-risk 7×7 deep core excavation—outsmart 10 hidden mines to hit 350 pts.', variantConfig: { size: 7, bombs: 10, target: 350 } },
    ],
  },
  {
    engine: 'aircraft',
    category: 'Arcade & Reflex',
    variants: [
      { slug: 'aircraft-ace', title: 'Sky Striker Aircraft', difficulty: 'Easy', description: 'Pilot your fighter jet across 7 sky lanes, fire lasers, dodge enemy drones, and grab star shields.', variantConfig: { lanes: 7, waves: 6, shields: 4 } },
      { slug: 'aircraft-interceptor', title: 'Jet Interceptor Squadron', difficulty: 'Medium', description: 'Fast aerial dogfight across descending alien bomber formations in 2D, 3D, and WhatsApp chat.', variantConfig: { lanes: 7, waves: 8, shields: 3 } },
      { slug: 'aircraft-galaxy', title: 'Galaxy Wing Commander', difficulty: 'Hard', description: 'Extreme supersonic air combat with rapid enemy waves and limited hull shields.', variantConfig: { lanes: 7, waves: 10, shields: 2 } },
    ],
  },
];

export const GAMES_CATALOG: GameDefinition[] = (() => {
  const list: GameDefinition[] = [];
  let id = 1;
  for (const group of ENGINE_GROUPS) {
    for (const v of group.variants) {
      list.push({
        id: id++,
        slug: v.slug,
        title: v.title,
        category: group.category,
        engine: group.engine,
        difficulty: v.difficulty,
        description: v.description,
        variantConfig: v.variantConfig,
      });
    }
  }
  return list;
})();

export const GAME_CATEGORIES: GameCategory[] = [
  'Board & Strategy',
  'Word & Language',
  'Sports & Casino',
  'Trivia & Quiz',
  'Math & Logic',
  'Memory & Pattern',
  'Arcade & Reflex',
];

const AUTO_ADJECTIVES = ['Hyper', 'Turbo', 'Neon', 'Apex', 'Grand', 'Quantum', 'Lagos', 'Solar', 'Cyber', 'Royal'];
const AUTO_NOUNS = ['Arena', 'Blitz', 'Dash', 'Showdown', 'Challenge', 'Clash', 'Matrix', 'Strike', 'Quest', 'Royale'];

export function generateAutoGame(options?: {
  level?: GameLevel | null;
  engine?: GameEngineType | null;
}): GameDefinition {
  const levels: GameLevel[] = ['Easy', 'Mid', 'Hard'];
  const chosenLevel: GameLevel = options?.level || levels[Math.floor(Math.random() * levels.length)];
  const pool = options?.engine
    ? GAMES_CATALOG.filter((g) => g.engine === options.engine)
    : GAMES_CATALOG;
  const template = pool[Math.floor(Math.random() * pool.length)] || GAMES_CATALOG[0];

  const adj = AUTO_ADJECTIVES[Math.floor(Math.random() * AUTO_ADJECTIVES.length)];
  const noun = AUTO_NOUNS[Math.floor(Math.random() * AUTO_NOUNS.length)];
  const code = Math.floor(100 + Math.random() * 899);

  const variantConfig = applyDifficultyToConfig(template.engine, template.variantConfig, chosenLevel);
  if (template.engine === 'snake') {
    const sizes = chosenLevel === 'Easy' ? [12, 14] : chosenLevel === 'Mid' ? [12, 14] : [14, 16];
    variantConfig.grid = sizes[Math.floor(Math.random() * sizes.length)];
    variantConfig.snackMode = Math.random() > 0.45;
  }

  const levelTag = chosenLevel.toUpperCase();
  const baseShort = template.title.split(' ').slice(0, 2).join(' ');

  return {
    id: 900 + (code % 99),
    slug: `auto-${template.engine}-${code}`,
    title: `${adj} ${baseShort} ${noun} [${levelTag}]`,
    category: template.category,
    engine: template.engine,
    difficulty: levelToCatalogDifficulty(chosenLevel),
    description: `Auto-generated ${levelTag} ${template.category} edition with custom rules & live multi-step controls.`,
    variantConfig,
    generated: true,
  };
}
