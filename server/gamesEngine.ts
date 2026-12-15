import { GAMES_CATALOG, type GameDefinition } from '../shared/gamesCatalog.ts';

interface MineCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
}

interface ChatSessionState {
  engine: GameDefinition['engine'] | 'wcg' | 'guess';
  title: string;
  slug: string;
  // Tic Tac Toe
  tttBoard?: string[];
  tttSize?: number;
  tttWinLen?: number;
  tttMisere?: boolean;
  tttSmartAi?: boolean;
  // WCG
  wcgLastChar?: string;
  wcgUsed?: string[];
  // Trivia
  triviaQuestions?: Array<{ q: string; options: string[]; a: number }>;
  triviaIdx?: number;
  triviaScore?: number;
  // Hangman
  hangWord?: string;
  hangGuessed?: string[];
  hangLives?: number;
  // Math
  mathMode?: string;
  mathRound?: number;
  mathMaxRounds?: number;
  mathAnswer?: number;
  mathScore?: number;
  // Guess
  guessTarget?: number;
  guessTries?: number;
  // Wordle
  wordleTarget?: string;
  wordleLen?: number;
  wordleHistory?: string[];
  // Memory
  memCards?: Array<{ val: string; matched: boolean }>;
  memMoves?: number;
  // Snake
  snakeBody?: Array<[number, number]>;
  snakeFood?: [number, number];
  snakeGrid?: number;
  snakeWrap?: boolean;
  snakeScore?: number;
  // 2048
  grid2048?: number[];
  size2048?: number;
  base2048?: number;
  target2048?: number;
  score2048?: number;
  // Minesweeper
  mineCells?: MineCell[] | null;
  mineSize?: number;
  mineCount?: number;
  // RPS
  rpsMoves?: string[];
  rpsBeats?: Record<string, string[]>;
  rpsTarget?: number;
  rpsPlayerWins?: number;
  rpsBotWins?: number;
  // Simon
  simonSeq?: number[];
  simonPads?: number;
  simonReverse?: boolean;
  // Reaction (Chat Speed Challenge)
  reactMode?: string;
  reactPrompt?: string;
  reactExpected?: string;
  reactRound?: number;
  reactScore?: number;
}

const chatSessions = new Map<string, ChatSessionState>();

const WORDLE_PACKS: Record<string, string[]> = {
  classic: ['CRANE', 'SLATE', 'AUDIO', 'STONE', 'PLANT', 'SHARE', 'TIGER', 'FLAME', 'BRAIN', 'CROWN'],
  tech: ['STACK', 'CLOUD', 'NODES', 'PROXY', 'TOKEN', 'CRYPT', 'QUERY', 'REACT', 'CACHE', 'ROUTE'],
  short: ['CODE', 'NODE', 'BYTE', 'PING', 'SYNC', 'LINK', 'PORT', 'HASH', 'LOOP', 'GAME'],
  long: ['SERVER', 'SOCKET', 'RENDER', 'BUFFER', 'CLIENT', 'SCRIPT', 'DOCKER', 'KERNEL', 'STREAM', 'PUZZLE'],
  nature: ['RIVER', 'STORM', 'CEDAR', 'OCEAN', 'CORAL', 'CLOUD', 'FROST', 'MAPLE', 'EAGLE', 'BLOOM'],
  space: ['ORBIT', 'COMET', 'LUNAR', 'SOLAR', 'PHASE', 'QUARK', 'ROVER', 'LIGHT', 'PULSE', 'ASTRO'],
  food: ['BREAD', 'OLIVE', 'LEMON', 'SPICE', 'ROAST', 'MANGO', 'BASIL', 'CREAM', 'PASTA', 'BERRY'],
  cyber: ['VAULT', 'CRYPT', 'TOKEN', 'GUARD', 'BLOCK', 'PATCH', 'ALERT', 'AUDIT', 'TRUST', 'PROXY'],
};

const HANGMAN_PACKS: Record<string, string[]> = {
  classic: ['BOTTLENECK', 'JAVASCRIPT', 'HORIZON', 'ELEPHANT', 'LANTERN', 'COMPASS'],
  tech: ['WEBSOCKET', 'TYPESCRIPT', 'KUBERNETES', 'MICROSERVICE', 'RENDER', 'BAILEYS'],
  animals: ['CHAMELEON', 'PENGUIN', 'DOLPHIN', 'CHEETAH', 'FLAMINGO', 'PANTHER'],
  countries: ['ARGENTINA', 'PORTUGAL', 'SINGAPORE', 'MOROCCO', 'ICELAND', 'JAPAN'],
  space: ['SUPERNOVA', 'TELESCOPE', 'ANDROMEDA', 'ASTEROID', 'EXOPLANET', 'NEBULA'],
  hard: ['CRYPTOGRAPHY', 'SYNCHRONOUS', 'QUINTESSENCE', 'EQUILIBRIUM', 'ALGORITHM'],
  food: ['CROISSANT', 'AVOCADO', 'CINNAMON', 'PISTACHIO', 'ESPRESSO', 'TIRAMISU'],
  sports: ['BADMINTON', 'MARATHON', 'BASKETBALL', 'TRIATHLON', 'ARCHERY', 'FENCING'],
  myth: ['MINOTAUR', 'VALKYRIE', 'PHOENIX', 'POSEIDON', 'EXCALIBUR', 'CHIMERA'],
};

const TRIVIA_TOPICS: Record<string, Array<{ q: string; options: string[]; a: number }>> = {
  general: [
    { q: 'Which gas makes up roughly 78% of Earth atmosphere?', options: ['Oxygen', 'Nitrogen', 'Carbon Dioxide', 'Argon'], a: 1 },
    { q: 'How many keys are on a standard full-size piano?', options: ['76', '84', '88', '92'], a: 2 },
    { q: 'Which currency is used in Japan?', options: ['Won', 'Yuan', 'Yen', 'Baht'], a: 2 },
    { q: 'What is the hardest naturally occurring mineral?', options: ['Quartz', 'Diamond', 'Topaz', 'Ruby'], a: 1 },
  ],
  tech: [
    { q: 'What does HTTP stand for?', options: ['HyperText Transfer Protocol', 'High Transmission Text Path', 'Host Transfer Transport Port', 'Hyperlink Trace Protocol'], a: 0 },
    { q: 'Which data structure operates on Last-In, First-Out (LIFO)?', options: ['Queue', 'Stack', 'Linked List', 'Heap'], a: 1 },
    { q: 'What port does HTTPS use by default?', options: ['80', '22', '443', '8080'], a: 2 },
  ],
  science: [
    { q: 'What is the chemical symbol for Gold?', options: ['Gd', 'Go', 'Au', 'Ag'], a: 2 },
    { q: 'Which organelle produces ATP in eukaryotic cells?', options: ['Nucleus', 'Mitochondria', 'Ribosome', 'Golgi'], a: 1 },
    { q: 'Water boils at what temperature on the Kelvin scale?', options: ['273.15 K', '373.15 K', '100 K', '212 K'], a: 1 },
  ],
  geography: [
    { q: 'What is the capital city of Australia?', options: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], a: 2 },
    { q: 'Which river flows through Cairo?', options: ['Amazon', 'Nile', 'Danube', 'Mekong'], a: 1 },
    { q: 'Mount Kilimanjaro is located in which country?', options: ['Kenya', 'Tanzania', 'Ethiopia', 'Uganda'], a: 1 },
  ],
  gaming: [
    { q: 'Which puzzle game was created by Alexey Pajitnov in 1985?', options: ['Pac-Man', 'Tetris', 'Snake', 'Breakout'], a: 1 },
    { q: 'In Chess, which piece can jump over other pieces?', options: ['Bishop', 'Rook', 'Knight', 'Queen'], a: 2 },
    { q: 'How many squares are on a standard chessboard?', options: ['49', '64', '81', '100'], a: 1 },
  ],
  space: [
    { q: 'Which planet has the Great Red Spot?', options: ['Mars', 'Jupiter', 'Saturn', 'Venus'], a: 1 },
    { q: 'What is the closest star to Earth after the Sun?', options: ['Sirius', 'Vega', 'Proxima Centauri', 'Betelgeuse'], a: 2 },
    { q: 'Which spacecraft carried humans to the Moon in 1969?', options: ['Apollo 11', 'Voyager 1', 'Gemini 4', 'Sputnik 1'], a: 0 },
  ],
  history: [
    { q: 'In what year did the World Wide Web become publicly accessible?', options: ['1985', '1991', '1998', '2001'], a: 1 },
    { q: 'Who wrote the first algorithm intended for a computing machine?', options: ['Alan Turing', 'Ada Lovelace', 'Grace Hopper', 'Charles Babbage'], a: 1 },
    { q: 'Which empire built Machu Picchu?', options: ['Aztec', 'Maya', 'Inca', 'Olmec'], a: 2 },
  ],
  cyber: [
    { q: 'Which attack tricks users into revealing credentials via fake links?', options: ['DDoS', 'Phishing', 'Buffer Overflow', 'ARP Spoofing'], a: 1 },
    { q: 'What does TLS encrypt?', options: ['Data in transit', 'CPU cache', 'BIOS firmware', 'DNS zone files only'], a: 0 },
    { q: 'Blocking requests to 169.254.169.254 mitigates which risk?', options: ['XSS', 'SSRF', 'Clickjacking', 'CSRF'], a: 1 },
  ],
  culture: [
    { q: 'How many strings does a standard acoustic guitar have?', options: ['4', '5', '6', '8'], a: 2 },
    { q: 'Which studio animated Spirited Away?', options: ['Pixar', 'Studio Ghibli', 'Kyoto Animation', 'DreamWorks'], a: 1 },
    { q: 'Which instrument belongs to the woodwind family?', options: ['Trumpet', 'Clarinet', 'Violin', 'Timpani'], a: 1 },
  ],
};

const MEMORY_DECKS: Record<string, string[]> = {
  symbols: ['◆', '★', '▲', '●', '■', '✦', '✚', '❖', '⬢', '☀', '☾', '⚡'],
  tech: ['JS', 'TS', 'WS', 'DB', 'AI', 'IO', 'QR', 'VM', 'IP', 'UI', 'OS', 'GO'],
  animals: ['FOX', 'OWL', 'CAT', 'BEE', 'ELK', 'KOI', 'BAT', 'ANT', 'YAK', 'EMU', 'JAY', 'RAM'],
  space: ['SUN', 'MARS', 'MOON', 'STAR', 'NOVA', 'COMET', 'ORBIT', 'RINGS', 'PULSAR', 'QUARK', 'VOID', 'ROVER'],
  food: ['FIG', 'TEA', 'PIE', 'JAM', 'OAT', 'NUT', 'PLUM', 'PEAR', 'KIWI', 'LIME', 'CORN', 'RICE'],
  flags: ['US', 'UK', 'JP', 'DE', 'FR', 'BR', 'CA', 'IN', 'KR', 'AU', 'IT', 'ES'],
  colors: ['RED', 'BLU', 'GRN', 'AMB', 'VIO', 'PNK', 'CYN', 'ORG', 'IND', 'LIM', 'TEAL', 'GOLD'],
  zen: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
};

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

function getTttLines(size: number, winLen: number): number[][] {
  const lines: number[][] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (c + winLen <= size) lines.push(Array.from({ length: winLen }, (_, k) => r * size + (c + k)));
      if (r + winLen <= size) lines.push(Array.from({ length: winLen }, (_, k) => (r + k) * size + c));
      if (r + winLen <= size && c + winLen <= size) lines.push(Array.from({ length: winLen }, (_, k) => (r + k) * size + (c + k)));
      if (r + winLen <= size && c - winLen + 1 >= 0) lines.push(Array.from({ length: winLen }, (_, k) => (r + k) * size + (c - k)));
    }
  }
  return lines;
}

function renderTttBoard(board: string[], size: number): string {
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    const cells: string[] = [];
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      const val = board[idx] === ' ' ? String(idx + 1).padStart(size > 3 ? 2 : 1, ' ') : board[idx].padStart(size > 3 ? 2 : 1, ' ');
      cells.push(val);
    }
    rows.push(cells.join(' | '));
  }
  return '```\n' + rows.join('\n') + '\n```';
}

function evaluateTtt(board: string[], size: number, winLen: number): string | null {
  const lines = getTttLines(size, winLen);
  for (const line of lines) {
    const first = board[line[0]];
    if (first !== ' ' && line.every((idx) => board[idx] === first)) {
      return first;
    }
  }
  return board.includes(' ') ? null : 'DRAW';
}

function makeMathQ(mode: string): { prompt: string; answer: number } {
  if (mode === 'multiply') {
    const a = Math.floor(Math.random() * 14) + 3;
    const b = Math.floor(Math.random() * 12) + 3;
    return { prompt: `${a} × ${b} = ?`, answer: a * b };
  }
  if (mode === 'algebra') {
    const x = Math.floor(Math.random() * 15) + 2;
    const a = Math.floor(Math.random() * 6) + 2;
    const c = Math.floor(Math.random() * 10) + 1;
    return { prompt: `${a}x + ${c} = ${a * x + c} -> Find x`, answer: x };
  }
  if (mode === 'prime') {
    const primes = [11, 13, 17, 19, 23, 29, 31, 37, 41, 43];
    const comps = [12, 15, 21, 25, 27, 33, 35, 39, 45, 49];
    const isP = Math.random() > 0.5;
    const n = isP ? primes[Math.floor(Math.random() * primes.length)] : comps[Math.floor(Math.random() * comps.length)];
    return { prompt: `Is ${n} prime? Reply 1 (Yes) or 0 (No)`, answer: isP ? 1 : 0 };
  }
  if (mode === 'binary') {
    const n = Math.floor(Math.random() * 28) + 4;
    return { prompt: `Convert binary ${n.toString(2)} to decimal`, answer: n };
  }
  if (mode === 'modulo') {
    const a = Math.floor(Math.random() * 50) + 15;
    const b = Math.floor(Math.random() * 7) + 3;
    return { prompt: `${a} mod ${b} = ?`, answer: a % b };
  }
  if (mode === 'sequence') {
    const start = Math.floor(Math.random() * 10) + 2;
    const step = Math.floor(Math.random() * 7) + 3;
    return { prompt: `Next number: ${start}, ${start + step}, ${start + step * 2}, ${start + step * 3}, ?`, answer: start + step * 4 };
  }
  if (mode === 'percent') {
    const pcts = [10, 20, 25, 50];
    const pct = pcts[Math.floor(Math.random() * pcts.length)];
    const base = (Math.floor(Math.random() * 10) + 2) * 20;
    return { prompt: `${pct}% of ${base} = ?`, answer: Math.round((pct / 100) * base) };
  }
  const a = Math.floor(Math.random() * 45) + 12;
  const b = Math.floor(Math.random() * 35) + 8;
  const add = Math.random() > 0.4;
  return add ? { prompt: `${a} + ${b} = ?`, answer: a + b } : { prompt: `${a + b} - ${b} = ?`, answer: a };
}

function renderSnakeBoard(body: Array<[number, number]>, food: [number, number], grid: number): string {
  const size = Math.min(grid, 12);
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      if (body[0][0] === x && body[0][1] === y) line += '@';
      else if (body.some(([bx, by], i) => i > 0 && bx === x && by === y)) line += 'o';
      else if (food[0] === x && food[1] === y) line += '*';
      else line += '.';
    }
    rows.push(line);
  }
  return '```\n' + rows.join('\n') + '\n```';
}

function spawn2048(grid: number[], base: number): number[] {
  const empties = grid.map((v, i) => (v === 0 ? i : -1)).filter((i) => i !== -1);
  if (empties.length === 0) return grid;
  const idx = empties[Math.floor(Math.random() * empties.length)];
  const copy = [...grid];
  copy[idx] = Math.random() < 0.9 ? base : base * base;
  return copy;
}

function render2048(grid: number[], size: number): string {
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    const cols: string[] = [];
    for (let c = 0; c < size; c++) {
      const v = grid[r * size + c];
      cols.push((v === 0 ? '.' : String(v)).padStart(4, ' '));
    }
    rows.push(cols.join(' '));
  }
  return '```\n' + rows.join('\n') + '\n```';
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
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && cells[nr * size + nc].mine) adj++;
        }
      }
      cells[r * size + c].adjacent = adj;
    }
  }
  return cells;
}

function renderMineBoard(cells: MineCell[] | null, size: number): string {
  const header = '   ' + Array.from({ length: size }, (_, c) => String(c + 1)).join(' ');
  const rows: string[] = [header];
  for (let r = 0; r < size; r++) {
    const line: string[] = [String(r + 1).padStart(2, ' ')];
    for (let c = 0; c < size; c++) {
      const cell = cells ? cells[r * size + c] : null;
      if (!cell || !cell.revealed) {
        line.push(cell?.flagged ? 'F' : '#');
      } else if (cell.mine) {
        line.push('*');
      } else {
        line.push(cell.adjacent > 0 ? String(cell.adjacent) : '.');
      }
    }
    rows.push(line.join(' '));
  }
  return '```\n' + rows.join('\n') + '\n```';
}

function renderMemoryBoard(cards: Array<{ val: string; matched: boolean }>): string {
  const cols = cards.length <= 12 ? 4 : 4;
  const rows: string[] = [];
  for (let i = 0; i < cards.length; i += cols) {
    const row = cards.slice(i, i + cols).map((c, idx) => {
      const slot = i + idx + 1;
      return c.matched ? `[${c.val}]` : `[${String(slot).padStart(2, '0')}]`;
    });
    rows.push(row.join(' '));
  }
  return '```\n' + rows.join('\n') + '\n```';
}

function makeReactionChallenge(mode: string, round: number): { prompt: string; expected: string } {
  if (mode === 'stroop') {
    const pairs = [
      { word: 'RED', ink: 'BLUE' },
      { word: 'GREEN', ink: 'AMBER' },
      { word: 'BLUE', ink: 'RED' },
      { word: 'AMBER', ink: 'GREEN' },
    ];
    const pick = pairs[round % pairs.length];
    return {
      prompt: `Word says *${pick.word}*, Ink color is *${pick.ink}*.\nReply with the INK COLOR:`,
      expected: pick.ink,
    };
  }
  if (mode === 'typing') {
    const cmds = ['.menu', '.gemini', '.ping', '.alive', '.start', '.antilink'];
    const target = cmds[round % cmds.length];
    return {
      prompt: `Type this exact command back: \`${target}\``,
      expected: target,
    };
  }
  if (mode === 'odd') {
    const letters = ['O', 'O', 'O', '0', 'O', 'O', 'O', 'O', 'O'];
    const oddIdx = (round * 5 + 3) % 9;
    const grid = letters.map((_, i) => `${i + 1}:${i === oddIdx ? 'Q' : 'O'}`).join('  ');
    return {
      prompt: `Spot the odd symbol (Q) and reply its slot number (1-9):\n${grid}`,
      expected: String(oddIdx + 1),
    };
  }
  const n1 = (round * 3) % 7 + 2;
  const n2 = n1 + 4;
  return {
    prompt: `Quick Target: Reply with the sum *${n1} + ${n2}*`,
    expected: String(n1 + n2),
  };
}

function findGame(query: string): GameDefinition | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    GAMES_CATALOG.find((g) => g.slug === q || String(g.id) === q || g.title.toLowerCase() === q) ||
    GAMES_CATALOG.find((g) => g.slug.includes(q) || g.title.toLowerCase().includes(q)) ||
    null
  );
}

function startGameSession(chatId: string, game: GameDefinition, prefix: string): string {
  const cfg = game.variantConfig;

  if (game.engine === 'tictactoe') {
    const size = Number(cfg.size || 3);
    const winLen = Number(cfg.winLen || size);
    const misere = Boolean(cfg.misere);
    const smartAi = Boolean(cfg.smartAi);
    const board = Array(size * size).fill(' ');
    chatSessions.set(chatId, {
      engine: 'tictactoe',
      title: game.title,
      slug: game.slug,
      tttBoard: board,
      tttSize: size,
      tttWinLen: winLen,
      tttMisere: misere,
      tttSmartAi: smartAi,
    });
    return `*${game.title}* (#${game.id}) Started!\nYou are *X*, Bot is *O* (${misere ? `avoid ${winLen} in a row` : `connect ${winLen}`}).\n\n${renderTttBoard(board, size)}\n\nReply with a cell number (1-${size * size}) or \`stop\`.`;
  }

  if (game.engine === 'wordle') {
    const pack = String(cfg.pack || 'classic');
    const len = Number(cfg.length || 5);
    const words = WORDLE_PACKS[pack] || WORDLE_PACKS.classic;
    const target = words[Math.floor(Math.random() * words.length)];
    chatSessions.set(chatId, {
      engine: 'wordle',
      title: game.title,
      slug: game.slug,
      wordleTarget: target,
      wordleLen: len,
      wordleHistory: [],
    });
    return `*${game.title}* (#${game.id}) Started!\nGuess the hidden *${len}-letter* word in 6 tries.\n[X]=exact · (X)=wrong spot\n\nReply directly with a ${len}-letter word!`;
  }

  if (game.engine === 'trivia') {
    const topic = String(cfg.topic || 'general');
    const questions = TRIVIA_TOPICS[topic] || TRIVIA_TOPICS.general;
    chatSessions.set(chatId, {
      engine: 'trivia',
      title: game.title,
      slug: game.slug,
      triviaQuestions: questions,
      triviaIdx: 0,
      triviaScore: 0,
    });
    const first = questions[0];
    const opts = first.options.map((o, i) => `${i + 1}. ${o}`).join('\n');
    return `*${game.title}* (#${game.id}) Started!\nQuestion 1/${questions.length}:\n${first.q}\n\n${opts}\n\nReply with option number (1-4).`;
  }

  if (game.engine === 'math') {
    const mode = String(cfg.mode || 'arithmetic');
    const rounds = Number(cfg.rounds || 8);
    const q = makeMathQ(mode);
    chatSessions.set(chatId, {
      engine: 'math',
      title: game.title,
      slug: game.slug,
      mathMode: mode,
      mathRound: 1,
      mathMaxRounds: rounds,
      mathAnswer: q.answer,
      mathScore: 0,
    });
    return `*${game.title}* (#${game.id}) Started!\nRound 1/${rounds}: *${q.prompt}*\n\nReply with the number!`;
  }

  if (game.engine === 'hangman') {
    const pack = String(cfg.pack || 'classic');
    const lives = Number(cfg.lives || 6);
    const words = HANGMAN_PACKS[pack] || HANGMAN_PACKS.classic;
    const word = words[Math.floor(Math.random() * words.length)];
    chatSessions.set(chatId, {
      engine: 'hangman',
      title: game.title,
      slug: game.slug,
      hangWord: word,
      hangGuessed: [],
      hangLives: lives,
    });
    const masked = word.split('').map(() => '_').join(' ');
    return `*${game.title}* (#${game.id}) Started!\n${word.length} letters · ${lives} lives\n\`${masked}\`\n\nReply with a single letter A-Z.`;
  }

  if (game.engine === 'rps') {
    const mode = String(cfg.mode || 'classic');
    const targetWins = Number(cfg.targetWins || 3);
    const rules = RPS_SETS[mode] || RPS_SETS.classic;
    chatSessions.set(chatId, {
      engine: 'rps',
      title: game.title,
      slug: game.slug,
      rpsMoves: rules.moves,
      rpsBeats: rules.beats,
      rpsTarget: targetWins,
      rpsPlayerWins: 0,
      rpsBotWins: 0,
    });
    const list = rules.moves.map((m, i) => `${i + 1}. ${m}`).join('  ');
    return `*${game.title}* (#${game.id}) Started!\nFirst to ${targetWins} wins.\nMoves: ${list}\n\nReply with a move name or number!`;
  }

  if (game.engine === 'snake') {
    const grid = Math.min(12, Number(cfg.grid || 12));
    const wrap = Boolean(cfg.wrap);
    const body: Array<[number, number]> = [[4, 5], [3, 5], [2, 5]];
    const food: [number, number] = [8, 5];
    chatSessions.set(chatId, {
      engine: 'snake',
      title: game.title,
      slug: game.slug,
      snakeBody: body,
      snakeFood: food,
      snakeGrid: grid,
      snakeWrap: wrap,
      snakeScore: 0,
    });
    return `*${game.title}* (#${game.id}) Started!\n@=Head  o=Body  *=Food · Score: 0\n\n${renderSnakeBoard(body, food, grid)}\n\nReply \`up\`, \`down\`, \`left\`, \`right\` (or \`w/a/s/d\`).`;
  }

  if (game.engine === '2048') {
    const size = Number(cfg.size || 4);
    const base = Number(cfg.base || 2);
    const target = Number(cfg.target || 2048);
    const empty = Array(size * size).fill(0);
    const grid = spawn2048(spawn2048(empty, base), base);
    chatSessions.set(chatId, {
      engine: '2048',
      title: game.title,
      slug: game.slug,
      grid2048: grid,
      size2048: size,
      base2048: base,
      target2048: target,
      score2048: 0,
    });
    return `*${game.title}* (#${game.id}) Started!\nTarget: ${target} · Score: 0\n\n${render2048(grid, size)}\n\nReply \`up\`, \`down\`, \`left\`, \`right\` (or \`w/a/s/d\`).`;
  }

  if (game.engine === 'minesweeper') {
    const size = Math.min(9, Number(cfg.size || 8));
    const mines = Number(cfg.mines || 10);
    chatSessions.set(chatId, {
      engine: 'minesweeper',
      title: game.title,
      slug: game.slug,
      mineCells: null,
      mineSize: size,
      mineCount: mines,
    });
    return `*${game.title}* (#${game.id}) Started!\nGrid ${size}x${size} · ${mines} mines\n\n${renderMineBoard(null, size)}\n\nReply \`row col\` (e.g. \`2 3\`) to open or \`f 2 3\` to flag.`;
  }

  if (game.engine === 'memory') {
    const pairs = Math.min(8, Number(cfg.pairs || 6));
    const theme = String(cfg.theme || 'symbols');
    const src = MEMORY_DECKS[theme] || MEMORY_DECKS.symbols;
    const items = src.slice(0, pairs);
    const deck = [...items, ...items].map((val) => ({ val, matched: false }));
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    chatSessions.set(chatId, {
      engine: 'memory',
      title: game.title,
      slug: game.slug,
      memCards: deck,
      memMoves: 0,
    });
    return `*${game.title}* (#${game.id}) Started!\nMatch all ${pairs} pairs.\n\n${renderMemoryBoard(deck)}\n\nReply two slot numbers (e.g. \`1 4\`) to flip!`;
  }

  if (game.engine === 'simon') {
    const pads = Number(cfg.pads || 4);
    const reverse = Boolean(cfg.reverse);
    const seq = [Math.floor(Math.random() * pads) + 1, Math.floor(Math.random() * pads) + 1, Math.floor(Math.random() * pads) + 1];
    chatSessions.set(chatId, {
      engine: 'simon',
      title: game.title,
      slug: game.slug,
      simonSeq: seq,
      simonPads: pads,
      simonReverse: reverse,
    });
    return `*${game.title}* (#${game.id}) Started!\nSequence (${pads} pads): *${seq.join(' - ')}*\nReply the digits ${reverse ? 'in *REVERSE* order' : 'in order'} (e.g. \`${(reverse ? [...seq].reverse() : seq).join('')}\`).`;
  }

  // reaction
  const reactMode = String(cfg.mode || 'reflex');
  const ch = makeReactionChallenge(reactMode, 1);
  chatSessions.set(chatId, {
    engine: 'reaction',
    title: game.title,
    slug: game.slug,
    reactMode,
    reactPrompt: ch.prompt,
    reactExpected: ch.expected,
    reactRound: 1,
    reactScore: 0,
  });
  return `*${game.title}* (#${game.id}) Started!\n${ch.prompt}\n\n(Send \`${prefix}stop\` anytime to end.)`;
}

export function hasActiveChatGame(chatId: string): boolean {
  return chatSessions.has(chatId);
}

export function handleActiveGameReply(
  chatId: string,
  rawInput: string,
  prefix: string
): string | null {
  const session = chatSessions.get(chatId);
  if (!session) return null;

  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  if (lower === 'stop' || lower === 'quit' || lower === 'end' || lower === 'exit') {
    chatSessions.delete(chatId);
    return `Ended *${session.title}*. Send \`${prefix}start\` to pick another game.`;
  }

  if (session.engine === 'tictactoe') {
    const size = session.tttSize!;
    const winLen = session.tttWinLen!;
    const misere = session.tttMisere!;
    const smartAi = session.tttSmartAi!;
    const board = session.tttBoard!;
    const pos = Number(trimmed) - 1;
    if (!Number.isInteger(pos) || pos < 0 || pos >= size * size || board[pos] !== ' ') {
      return null;
    }
    board[pos] = 'X';
    let raw = evaluateTtt(board, size, winLen);
    if (raw) {
      chatSessions.delete(chatId);
      const msg =
        raw === 'DRAW'
          ? 'Draw game!'
          : (misere ? raw === 'O' : raw === 'X')
          ? 'You win!'
          : 'Bot wins!';
      return `${renderTttBoard(board, size)}\n\n*${msg}* Play again: \`${prefix}start ${session.slug}\``;
    }

    const empties = board.map((v, i) => (v === ' ' ? i : -1)).filter((i) => i !== -1);
    let pick = empties[Math.floor(Math.random() * empties.length)];
    if (smartAi) {
      for (const c of empties) {
        const tO = [...board];
        tO[c] = 'O';
        if (!misere && evaluateTtt(tO, size, winLen) === 'O') {
          pick = c;
          break;
        }
        const tX = [...board];
        tX[c] = 'X';
        if (!misere && evaluateTtt(tX, size, winLen) === 'X') {
          pick = c;
        }
      }
    }
    board[pick] = 'O';
    raw = evaluateTtt(board, size, winLen);
    if (raw) {
      chatSessions.delete(chatId);
      const msg =
        raw === 'DRAW'
          ? 'Draw game!'
          : (misere ? raw === 'O' : raw === 'X')
          ? 'You win!'
          : 'Bot wins!';
      return `${renderTttBoard(board, size)}\n\nBot played ${pick + 1}. *${msg}*`;
    }
    return `${renderTttBoard(board, size)}\n\nBot played ${pick + 1}. Reply 1-${size * size}.`;
  }

  if (session.engine === 'wordle') {
    const len = session.wordleLen!;
    const word = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (word.length !== len) return null;
    const target = session.wordleTarget!;
    const feedback = word
      .split('')
      .map((ch, idx) => (target[idx] === ch ? `[${ch}]` : target.includes(ch) ? `(${ch})` : ch))
      .join(' ');
    session.wordleHistory!.push(feedback);
    if (word === target) {
      const tries = session.wordleHistory!.length;
      chatSessions.delete(chatId);
      return `${session.wordleHistory!.join('\n')}\n\nSolved *${target}* in ${tries}/6!`;
    }
    if (session.wordleHistory!.length >= 6) {
      chatSessions.delete(chatId);
      return `${session.wordleHistory!.join('\n')}\n\nOut of tries! Word was *${target}*.`;
    }
    return `${session.wordleHistory!.join('\n')}\nAttempt ${session.wordleHistory!.length}/6 · Reply next ${len}-letter word.`;
  }

  if (session.engine === 'trivia') {
    const pick = Number(trimmed) - 1;
    if (!Number.isInteger(pick) || pick < 0 || pick > 3) return null;
    const qs = session.triviaQuestions!;
    const cur = qs[session.triviaIdx!];
    const correct = pick === cur.a;
    if (correct) session.triviaScore = (session.triviaScore ?? 0) + 100;
    const feedback = correct ? 'Correct!' : `Wrong — answer was: ${cur.options[cur.a]}`;
    session.triviaIdx = (session.triviaIdx ?? 0) + 1;
    if (session.triviaIdx >= qs.length) {
      const finalScore = session.triviaScore ?? 0;
      chatSessions.delete(chatId);
      return `${feedback}\n\n*Quiz Finished!* Final Score: ${finalScore}/${qs.length * 100}`;
    }
    const nextQ = qs[session.triviaIdx];
    const opts = nextQ.options.map((o, i) => `${i + 1}. ${o}`).join('\n');
    return `${feedback}\n\nQuestion ${session.triviaIdx + 1}/${qs.length}:\n${nextQ.q}\n\n${opts}`;
  }

  if (session.engine === 'math') {
    if (!/^-?\d+$/.test(trimmed)) return null;
    const val = Number(trimmed);
    const correct = val === session.mathAnswer;
    if (correct) session.mathScore = (session.mathScore ?? 0) + 50;
    const msg = correct ? 'Correct! (+50)' : `Wrong — answer was ${session.mathAnswer}.`;
    if ((session.mathRound ?? 1) >= (session.mathMaxRounds ?? 8)) {
      const total = session.mathScore ?? 0;
      chatSessions.delete(chatId);
      return `${msg}\n\n*Math Sprint Complete!* Score: ${total}`;
    }
    session.mathRound = (session.mathRound ?? 1) + 1;
    const nextQ = makeMathQ(session.mathMode || 'arithmetic');
    session.mathAnswer = nextQ.answer;
    return `${msg}\nRound ${session.mathRound}/${session.mathMaxRounds}: *${nextQ.prompt}*`;
  }

  if (session.engine === 'hangman') {
    if (!/^[a-zA-Z]$/.test(trimmed)) return null;
    const letter = trimmed.toUpperCase();
    const word = session.hangWord!;
    const guessed = session.hangGuessed!;
    if (!guessed.includes(letter)) {
      guessed.push(letter);
      if (!word.includes(letter)) {
        session.hangLives = (session.hangLives ?? 6) - 1;
      }
    }
    const masked = word.split('').map((ch) => (guessed.includes(ch) ? ch : '_')).join(' ');
    if (!masked.includes('_')) {
      chatSessions.delete(chatId);
      return `You solved it! Word: *${word}*`;
    }
    if ((session.hangLives ?? 0) <= 0) {
      chatSessions.delete(chatId);
      return `Out of lives! Word was *${word}*.`;
    }
    return `\`${masked}\`\nLives: ${session.hangLives} · Guessed: ${guessed.join(', ')}`;
  }

  if (session.engine === 'rps') {
    const moves = session.rpsMoves!;
    const beats = session.rpsBeats!;
    let playerMove: string | undefined;
    if (/^\d+$/.test(trimmed)) {
      playerMove = moves[Number(trimmed) - 1];
    } else {
      playerMove = moves.find((m) => m.toLowerCase() === lower);
    }
    if (!playerMove) return null;
    const botMove = moves[Math.floor(Math.random() * moves.length)];
    let status = '';
    if (playerMove === botMove) {
      status = `Both chose *${playerMove}* — Draw round!`;
    } else if (beats[playerMove]?.includes(botMove)) {
      session.rpsPlayerWins = (session.rpsPlayerWins ?? 0) + 1;
      status = `*${playerMove}* beats *${botMove}* — You win the round!`;
    } else {
      session.rpsBotWins = (session.rpsBotWins ?? 0) + 1;
      status = `*${botMove}* beats *${playerMove}* — Bot wins the round!`;
    }
    const pW = session.rpsPlayerWins ?? 0;
    const bW = session.rpsBotWins ?? 0;
    const target = session.rpsTarget ?? 3;
    if (pW >= target || bW >= target) {
      chatSessions.delete(chatId);
      return `${status}\nScore: You ${pW} - Bot ${bW}\n\n*${pW >= target ? 'Match Victory!' : 'Bot Won the Match!'}*`;
    }
    return `${status}\nScore: You ${pW}/${target} · Bot ${bW}/${target}`;
  }

  if (session.engine === 'snake') {
    const dirMap: Record<string, [number, number]> = {
      up: [0, -1], u: [0, -1], w: [0, -1],
      down: [0, 1], d: [0, 1], s: [0, 1],
      left: [-1, 0], l: [-1, 0], a: [-1, 0],
      right: [1, 0], r: [1, 0],
    };
    const delta = dirMap[lower];
    if (!delta) return null;
    const grid = session.snakeGrid!;
    const body = session.snakeBody!;
    const food = session.snakeFood!;
    let nx = body[0][0] + delta[0];
    let ny = body[0][1] + delta[1];
    if (session.snakeWrap) {
      nx = (nx + grid) % grid;
      ny = (ny + grid) % grid;
    } else if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) {
      const score = session.snakeScore ?? 0;
      chatSessions.delete(chatId);
      return `Hit the wall! *Game Over* · Final Score: ${score}`;
    }
    if (body.some(([bx, by]) => bx === nx && by === ny)) {
      const score = session.snakeScore ?? 0;
      chatSessions.delete(chatId);
      return `Ran into tail! *Game Over* · Final Score: ${score}`;
    }
    body.unshift([nx, ny]);
    if (nx === food[0] && ny === food[1]) {
      session.snakeScore = (session.snakeScore ?? 0) + 10;
      session.snakeFood = [Math.floor(Math.random() * grid), Math.floor(Math.random() * grid)];
    } else {
      body.pop();
    }
    return `Score: ${session.snakeScore}\n${renderSnakeBoard(body, session.snakeFood!, grid)}\nReply w/a/s/d or up/down/left/right.`;
  }

  if (session.engine === '2048') {
    const dirMap: Record<string, 'up' | 'down' | 'left' | 'right'> = {
      up: 'up', u: 'up', w: 'up',
      down: 'down', d: 'down', s: 'down',
      left: 'left', l: 'left', a: 'left',
      right: 'right', r: 'right',
    };
    const dir = dirMap[lower];
    if (!dir) return null;
    const size = session.size2048!;
    const base = session.base2048!;
    const mult = base === 2 ? 2 : base === 3 ? 3 : 5;
    const grid = [...session.grid2048!];
    let moved = false;
    let gained = 0;

    for (let i = 0; i < size; i++) {
      const line: number[] = [];
      for (let j = 0; j < size; j++) {
        const idx =
          dir === 'left' ? i * size + j
            : dir === 'right' ? i * size + (size - 1 - j)
            : dir === 'up' ? j * size + i
            : (size - 1 - j) * size + i;
        line.push(grid[idx]);
      }
      const filtered = line.filter((v) => v !== 0);
      const merged: number[] = [];
      for (let k = 0; k < filtered.length; k++) {
        if (k + 1 < filtered.length && filtered[k] === filtered[k + 1]) {
          const val = filtered[k] * mult;
          merged.push(val);
          gained += val;
          k++;
        } else {
          merged.push(filtered[k]);
        }
      }
      while (merged.length < size) merged.push(0);
      for (let j = 0; j < size; j++) {
        const idx =
          dir === 'left' ? i * size + j
            : dir === 'right' ? i * size + (size - 1 - j)
            : dir === 'up' ? j * size + i
            : (size - 1 - j) * size + i;
        if (grid[idx] !== merged[j]) moved = true;
        grid[idx] = merged[j];
      }
    }

    const updated = moved ? spawn2048(grid, base) : grid;
    session.grid2048 = updated;
    session.score2048 = (session.score2048 ?? 0) + gained;
    const won = updated.some((v) => v >= (session.target2048 ?? 2048));
    return `Score: ${session.score2048}${won ? ' · TARGET REACHED!' : ''}\n${render2048(updated, size)}\nReply w/a/s/d or up/down/left/right.`;
  }

  if (session.engine === 'minesweeper') {
    const match = lower.match(/^(f\s+)?(\d+)\s+(\d+)$/);
    if (!match) return null;
    const flag = Boolean(match[1]);
    const r = Number(match[2]) - 1;
    const c = Number(match[3]) - 1;
    const size = session.mineSize!;
    const mines = session.mineCount!;
    if (r < 0 || r >= size || c < 0 || c >= size) {
      return `Coordinates out of range (1-${size}).`;
    }
    const idx = r * size + c;
    if (!session.mineCells) {
      session.mineCells = buildMineBoard(size, mines, idx);
    }
    const board = session.mineCells;
    if (flag) {
      if (!board[idx].revealed) board[idx].flagged = !board[idx].flagged;
      return `${renderMineBoard(board, size)}\nToggled flag at (${r + 1}, ${c + 1}).`;
    }
    if (board[idx].mine) {
      board.forEach((cell) => {
        if (cell.mine) cell.revealed = true;
      });
      chatSessions.delete(chatId);
      return `${renderMineBoard(board, size)}\n\n*Boom!* Mine hit at (${r + 1}, ${c + 1}).`;
    }
    const queue = [idx];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (board[cur].revealed || board[cur].flagged) continue;
      board[cur].revealed = true;
      if (board[cur].adjacent === 0) {
        const cr = Math.floor(cur / size);
        const cc = cur % size;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = cr + dr;
            const nc = cc + dc;
            if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
              const ni = nr * size + nc;
              if (!board[ni].revealed && !board[ni].mine) queue.push(ni);
            }
          }
        }
      }
    }
    const safeOpened = board.filter((x) => !x.mine && x.revealed).length;
    if (safeOpened >= size * size - mines) {
      chatSessions.delete(chatId);
      return `${renderMineBoard(board, size)}\n\n*Sector Cleared!* You won ${session.title}!`;
    }
    return `${renderMineBoard(board, size)}\nOpened (${r + 1}, ${c + 1}). Reply \`row col\` or \`f row col\`.`;
  }

  if (session.engine === 'memory') {
    const match = trimmed.match(/^(\d+)\s+(\d+)$/);
    if (!match) return null;
    const a = Number(match[1]) - 1;
    const b = Number(match[2]) - 1;
    const cards = session.memCards!;
    if (a < 0 || a >= cards.length || b < 0 || b >= cards.length || a === b) {
      return `Pick two distinct slot numbers between 1 and ${cards.length}.`;
    }
    session.memMoves = (session.memMoves ?? 0) + 1;
    const cardA = cards[a];
    const cardB = cards[b];
    if (cardA.val === cardB.val) {
      cardA.matched = true;
      cardB.matched = true;
      if (cards.every((c) => c.matched)) {
        const moves = session.memMoves;
        chatSessions.delete(chatId);
        return `${renderMemoryBoard(cards)}\n\n*All pairs matched in ${moves} moves!*`;
      }
      return `Match! Both [${a + 1}] & [${b + 1}] are *${cardA.val}*.\n${renderMemoryBoard(cards)}`;
    }
    return `No match: [${a + 1}]=${cardA.val} · [${b + 1}]=${cardB.val}\n${renderMemoryBoard(cards)}`;
  }

  if (session.engine === 'simon') {
    if (!/^\d+$/.test(trimmed)) return null;
    const seq = session.simonSeq!;
    const expected = (session.simonReverse ? [...seq].reverse() : seq).join('');
    if (trimmed !== expected) {
      chatSessions.delete(chatId);
      return `Wrong sequence! Expected *${expected}*. Reached level ${seq.length}.`;
    }
    const nextPad = Math.floor(Math.random() * (session.simonPads ?? 4)) + 1;
    seq.push(nextPad);
    return `Correct! Next sequence (Level ${seq.length}): *${seq.join(' - ')}*\nReply digits ${session.simonReverse ? 'in REVERSE' : 'in order'}.`;
  }

  if (session.engine === 'reaction') {
    const correct = trimmed.toUpperCase() === session.reactExpected!.toUpperCase();
    if (correct) session.reactScore = (session.reactScore ?? 0) + 100;
    const note = correct ? 'Hit! (+100)' : `Missed — expected ${session.reactExpected}.`;
    const round = (session.reactRound ?? 1) + 1;
    if (round > 5) {
      const total = session.reactScore ?? 0;
      chatSessions.delete(chatId);
      return `${note}\n\n*Challenge Complete!* Score: ${total}/500`;
    }
    session.reactRound = round;
    const nextCh = makeReactionChallenge(session.reactMode || 'reflex', round);
    session.reactExpected = nextCh.expected;
    return `${note}\n\nRound ${round}/5:\n${nextCh.prompt}`;
  }

  if (session.engine === 'wcg') {
    const word = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (word.length < 2) return null;
    if (word[0] !== session.wcgLastChar) {
      return `Word must start with *${session.wcgLastChar}*!`;
    }
    if (session.wcgUsed!.includes(word)) {
      return `*${word}* was already used!`;
    }
    session.wcgUsed!.push(word);
    session.wcgLastChar = word[word.length - 1];
    return `Accepted *${word}* (${session.wcgUsed!.length} in chain). Next letter: *${session.wcgLastChar}*`;
  }

  if (session.engine === 'guess') {
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    session.guessTries = (session.guessTries ?? 0) + 1;
    if (n === session.guessTarget) {
      const tries = session.guessTries;
      chatSessions.delete(chatId);
      return `Spot on! *${n}* in ${tries} tries!`;
    }
    return n < session.guessTarget!
      ? `Higher than ${n}! (Attempt ${session.guessTries})`
      : `Lower than ${n}! (Attempt ${session.guessTries})`;
  }

  return null;
}

export function handleChatGameCommand(
  chatId: string,
  cmd: string,
  args: string,
  prefix: string
): string | null {
  const cleanCmd = cmd.toLowerCase();
  const trimmed = args.trim();

  if (cleanCmd === 'stop' || cleanCmd === 'quit') {
    if (!chatSessions.has(chatId)) return 'No active game in this chat.';
    const s = chatSessions.get(chatId)!;
    chatSessions.delete(chatId);
    return `Stopped *${s.title}*.`;
  }

  if (cleanCmd === 'games') {
    const query = trimmed.toLowerCase();
    const filtered = query
      ? GAMES_CATALOG.filter(
          (g) =>
            g.title.toLowerCase().includes(query) ||
            g.slug.toLowerCase().includes(query) ||
            g.category.toLowerCase().includes(query) ||
            g.engine.toLowerCase().includes(query)
        )
      : GAMES_CATALOG.slice(0, 15);
    const list = filtered
      .slice(0, 15)
      .map((g) => `${g.id}. *${g.title}* -> \`${prefix}start ${g.slug}\``)
      .join('\n');
    return `*WASBOT.io Arcade (${GAMES_CATALOG.length} Games)*\n\n${list}\n\nStart any game by name, slug, or # (e.g. \`${prefix}start snake-classic\` or \`${prefix}start 46\`).`;
  }

  if (cleanCmd === 'start' || cleanCmd === 'play') {
    if (!trimmed) {
      return `*Start Any of ${GAMES_CATALOG.length} Games in WhatsApp!*\nUse \`${prefix}start <name|slug|number>\`\n\nPopular picks:\n• \`${prefix}start ttt-classic\` (Tic Tac Toe)\n• \`${prefix}start snake-classic\` (Snake)\n• \`${prefix}start 2048-classic\` (2048)\n• \`${prefix}start mine-classic\` (Minesweeper)\n• \`${prefix}start wordle-classic\` (Wordle)\n• \`${prefix}start trivia-tech\` (Trivia)\n• \`${prefix}start mem-symbols\` (Memory Pairs)\n• \`${prefix}start simon-classic\` (Simon Echo)\n• \`${prefix}start hang-classic\` (Hangman)\n• \`${prefix}start math-blitz\` (Math)\n• \`${prefix}start rps-classic\` (RPS)\n• \`${prefix}start react-stroop\` (Reaction)\n\nBrowse all 108: \`${prefix}games\``;
    }
    const found = findGame(trimmed);
    if (!found) {
      return `Game "${trimmed}" not found. Send \`${prefix}games\` to list all ${GAMES_CATALOG.length} games.`;
    }
    return startGameSession(chatId, found, prefix);
  }

  if (cleanCmd === 'move') {
    if (!trimmed) return `Usage: \`${prefix}move <your move>\` (or reply directly without prefix!)`;
    return handleActiveGameReply(chatId, trimmed, prefix) || `Invalid move for active game.`;
  }

  // Shortcut commands for individual game families
  const shortcutSlugs: Record<string, string> = {
    ttt: 'ttt-classic',
    tictactoe: 'ttt-classic',
    snake: 'snake-classic',
    '2048': '2048-classic',
    mine: 'mine-classic',
    minesweeper: 'mine-classic',
    memory: 'mem-symbols',
    simon: 'simon-classic',
    trivia: 'trivia-general',
    math: 'math-blitz',
    hangman: 'hang-classic',
    wordle: 'wordle-classic',
    rps: 'rps-classic',
    react: 'react-stroop',
  };

  if (cleanCmd in shortcutSlugs) {
    if (trimmed && chatSessions.get(chatId)?.engine === findGame(shortcutSlugs[cleanCmd])?.engine) {
      const moveRes = handleActiveGameReply(chatId, trimmed, prefix);
      if (moveRes) return moveRes;
    }
    const game = findGame(shortcutSlugs[cleanCmd])!;
    return startGameSession(chatId, game, prefix);
  }

  if (cleanCmd === 'wcg') {
    if (trimmed && chatSessions.get(chatId)?.engine === 'wcg') {
      return handleActiveGameReply(chatId, trimmed, prefix) || `Enter a valid word starting with *${chatSessions.get(chatId)!.wcgLastChar}*.`;
    }
    chatSessions.set(chatId, {
      engine: 'wcg',
      title: 'Word Chain Game',
      slug: 'wcg',
      wcgLastChar: 'T',
      wcgUsed: ['BOT'],
    });
    return `*Word Chain Game Started!*\nStarting word: *BOT*\nReply directly with a word starting with *T*!`;
  }

  if (cleanCmd === 'guess') {
    if (trimmed && chatSessions.get(chatId)?.engine === 'guess') {
      return handleActiveGameReply(chatId, trimmed, prefix) || 'Enter a number between 1 and 100.';
    }
    const target = Math.floor(Math.random() * 100) + 1;
    chatSessions.set(chatId, {
      engine: 'guess',
      title: 'Number Guess (1-100)',
      slug: 'guess',
      guessTarget: target,
      guessTries: 0,
    });
    return `*Number Guess (1-100) Started!*\nReply directly with your guess!`;
  }

  return null;
}
