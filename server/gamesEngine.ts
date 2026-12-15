import { GAMES_CATALOG, type GameDefinition } from '../shared/gamesCatalog.ts';

interface MineCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
}

export interface MultiplayerPlayer {
  id: string;
  name: string;
  score: number;
  symbol: string;
}

export interface MultiplayerRoomPublic {
  roomId: string;
  chatId: string;
  gameSlug: string;
  gameTitle: string;
  engine: string;
  hostName: string;
  status: 'lobby' | 'playing' | 'finished';
  mode: 'multiplayer' | 'solo';
  maxPlayers: null;
  players: MultiplayerPlayer[];
  expiresAt: number | null;
  countdownSeconds: number;
  turnIndex: number;
  boardSummary: string;
  lastMessage: string;
}

interface ChatSessionState {
  roomId: string;
  chatId: string;
  engine: GameDefinition['engine'] | 'wcg' | 'guess';
  gameDef: GameDefinition | null;
  title: string;
  slug: string;
  mode: 'solo' | 'multiplayer';
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  hostName: string;
  players: MultiplayerPlayer[];
  turnIndex: number;
  expiresAt: number | null;
  lobbyTimer: ReturnType<typeof setTimeout> | null;
  rpsRoundChoices: Record<string, string>;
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
  // Reaction
  reactMode?: string;
  reactPrompt?: string;
  reactExpected?: string;
  reactRound?: number;
  reactScore?: number;
  lastMessage?: string;
}

const PLAYER_SYMBOLS = ['❌', '⭕', '🔺', '🔷', '⭐', '💎', '🔥', '🍀', '🎯', '🚀', '⚡', '👑', '🦊', '🐉'];
const KEYCAP_NUMS = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];

function emojiNum(n: number): string {
  return String(n)
    .split('')
    .map((d) => KEYCAP_NUMS[Number(d)] || d)
    .join('');
}

const chatSessions = new Map<string, ChatSessionState>();

type MultiplayerNotifier = (chatId: string, message: string, room?: MultiplayerRoomPublic) => void;
let notifierCallback: MultiplayerNotifier | null = null;

export function setMultiplayerNotifier(cb: MultiplayerNotifier): void {
  notifierCallback = cb;
}

function notifyChatAndClients(chatId: string, message: string, session?: ChatSessionState): void {
  if (notifierCallback) {
    notifierCallback(chatId, message, session ? toPublicRoom(session) : undefined);
  }
}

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
  symbols: ['🦊', '🦉', '🚀', '💎', '⚡', '🌟', '🎮', '🔥', '🍀', '👑', '🎯', '🐉'],
  tech: ['💻', '🤖', '📡', '🔋', '🛰️', '🔐', '⚙️', '🧠', '🕹️', '📱', '⚡', '🌐'],
  animals: ['🦊', '🦉', '🐯', '🐝', '🐬', '🦋', '🦁', '🐼', '🦅', '🐺', '🐙', '🦄'],
  space: ['☀️', '🪐', '🌙', '⭐', '☄️', '🚀', '🛸', '🌌', '🔭', '👨‍🚀', '🌍', '✨'],
  food: ['🍕', '🌮', '🍣', '🍔', '🍩', '🍓', '🥑', '☕', '🥭', '🍪', '🍉', '🥐'],
  flags: ['🇺🇸', '🇬🇧', '🇯🇵', '🇩🇪', '🇫🇷', '🇧🇷', '🇨🇦', '🇮🇳', '🇰🇷', '🇦🇺', '🇮🇹', '🇪🇸'],
  colors: ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠', '⚪', '⚫', '🟤', '💎', '🌸', '🔥'],
  zen: ['🪷', '🎋', '🌊', '⛰️', '🍃', '🕯️', '🪨', '☁️', '☀️', '🌙', '💧', '✨'],
};

const RPS_SETS: Record<string, { moves: string[]; emojis: Record<string, string>; beats: Record<string, string[]> }> = {
  classic: {
    moves: ['Rock', 'Paper', 'Scissors'],
    emojis: { Rock: '🪨', Paper: '📄', Scissors: '✂️' },
    beats: { Rock: ['Scissors'], Paper: ['Rock'], Scissors: ['Paper'] },
  },
  spock: {
    moves: ['Rock', 'Paper', 'Scissors', 'Lizard', 'Spock'],
    emojis: { Rock: '🪨', Paper: '📄', Scissors: '✂️', Lizard: '🦎', Spock: '🖖' },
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
    emojis: { Fire: '🔥', Water: '💧', Grass: '🌿' },
    beats: { Fire: ['Grass'], Water: ['Fire'], Grass: ['Water'] },
  },
  rpg: {
    moves: ['Knight', 'Archer', 'Mage'],
    emojis: { Knight: '⚔️', Archer: '🏹', Mage: '🪄' },
    beats: { Knight: ['Archer'], Archer: ['Mage'], Mage: ['Knight'] },
  },
  cyber: {
    moves: ['Firewall', 'Exploit', 'Patch'],
    emojis: { Firewall: '🛡️', Exploit: '🐞', Patch: '🩹' },
    beats: { Firewall: ['Exploit'], Exploit: ['Patch'], Patch: ['Firewall'] },
  },
  celestial: {
    moves: ['Sun', 'Moon', 'Eclipse'],
    emojis: { Sun: '☀️', Moon: '🌙', Eclipse: '🌑' },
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
      if (board[idx] === ' ') {
        cells.push(size <= 3 ? emojiNum(idx + 1) : `*[${String(idx + 1).padStart(2, '0')}]*`);
      } else {
        cells.push(board[idx]);
      }
    }
    rows.push(cells.join('  '));
  }
  return rows.join('\n');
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
    return { prompt: `🧮 *${a} × ${b} = ?*`, answer: a * b };
  }
  if (mode === 'algebra') {
    const x = Math.floor(Math.random() * 15) + 2;
    const a = Math.floor(Math.random() * 6) + 2;
    const c = Math.floor(Math.random() * 10) + 1;
    return { prompt: `📐 *${a}x + ${c} = ${a * x + c}* ➜ Find *x*`, answer: x };
  }
  if (mode === 'prime') {
    const primes = [11, 13, 17, 19, 23, 29, 31, 37, 41, 43];
    const comps = [12, 15, 21, 25, 27, 33, 35, 39, 45, 49];
    const isP = Math.random() > 0.5;
    const n = isP ? primes[Math.floor(Math.random() * primes.length)] : comps[Math.floor(Math.random() * comps.length)];
    return { prompt: `🔢 Is *${n}* prime? Reply *1* (Yes) or *0* (No)`, answer: isP ? 1 : 0 };
  }
  if (mode === 'binary') {
    const n = Math.floor(Math.random() * 28) + 4;
    return { prompt: `💾 Convert binary *${n.toString(2)}* to decimal`, answer: n };
  }
  if (mode === 'modulo') {
    const a = Math.floor(Math.random() * 50) + 15;
    const b = Math.floor(Math.random() * 7) + 3;
    return { prompt: `➗ *${a} mod ${b} = ?*`, answer: a % b };
  }
  if (mode === 'sequence') {
    const start = Math.floor(Math.random() * 10) + 2;
    const step = Math.floor(Math.random() * 7) + 3;
    return { prompt: `🧩 Next number: *${start}, ${start + step}, ${start + step * 2}, ${start + step * 3}, ❓*`, answer: start + step * 4 };
  }
  if (mode === 'percent') {
    const pcts = [10, 20, 25, 50];
    const pct = pcts[Math.floor(Math.random() * pcts.length)];
    const base = (Math.floor(Math.random() * 10) + 2) * 20;
    return { prompt: `📊 *${pct}% of ${base} = ?*`, answer: Math.round((pct / 100) * base) };
  }
  const a = Math.floor(Math.random() * 45) + 12;
  const b = Math.floor(Math.random() * 35) + 8;
  const add = Math.random() > 0.4;
  return add ? { prompt: `⚡ *${a} + ${b} = ?*`, answer: a + b } : { prompt: `⚡ *${a + b} - ${b} = ?*`, answer: a };
}

function renderSnakeBoard(body: Array<[number, number]>, food: [number, number], grid: number): string {
  const size = Math.min(grid, 10);
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      if (body[0][0] === x && body[0][1] === y) line += '🐲';
      else if (body.some(([bx, by], i) => i > 0 && bx === x && by === y)) line += '🟢';
      else if (food[0] === x && food[1] === y) line += '🍎';
      else line += '⬛';
    }
    rows.push(line);
  }
  return rows.join('\n');
}

function spawn2048(grid: number[], base: number): number[] {
  const empties = grid.map((v, i) => (v === 0 ? i : -1)).filter((i) => i !== -1);
  if (empties.length === 0) return grid;
  const idx = empties[Math.floor(Math.random() * empties.length)];
  const copy = [...grid];
  copy[idx] = Math.random() < 0.9 ? base : base * base;
  return copy;
}

function tile2048Badge(v: number): string {
  if (v === 0) return '⬜';
  if (v === 2) return '2️⃣';
  if (v === 4) return '4️⃣';
  if (v === 8) return '8️⃣';
  if (v === 16) return '🟦';
  if (v === 32) return '🟪';
  if (v === 64) return '🟧';
  if (v === 128) return '🟨';
  if (v === 256) return '🔥';
  if (v === 512) return '💎';
  if (v === 1024) return '⚡';
  if (v >= 2048) return '👑';
  return `*${v}*`;
}

function render2048(grid: number[], size: number): string {
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    const cols: string[] = [];
    for (let c = 0; c < size; c++) {
      const v = grid[r * size + c];
      const badge = tile2048Badge(v);
      cols.push(v >= 16 ? `${badge}*${v}*` : badge);
    }
    rows.push(cols.join('  '));
  }
  return rows.join('\n');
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
  const header = '⚓ ' + Array.from({ length: size }, (_, c) => emojiNum(c + 1)).join('');
  const rows: string[] = [header];
  for (let r = 0; r < size; r++) {
    const line: string[] = [emojiNum(r + 1)];
    for (let c = 0; c < size; c++) {
      const cell = cells ? cells[r * size + c] : null;
      if (!cell || !cell.revealed) {
        line.push(cell?.flagged ? '🚩' : '🟦');
      } else if (cell.mine) {
        line.push('💥');
      } else {
        line.push(cell.adjacent > 0 ? emojiNum(cell.adjacent) : '⬜');
      }
    }
    rows.push(line.join(''));
  }
  return rows.join('\n');
}

function renderMemoryBoard(cards: Array<{ val: string; matched: boolean }>): string {
  const cols = 4;
  const rows: string[] = [];
  for (let i = 0; i < cards.length; i += cols) {
    const row = cards.slice(i, i + cols).map((c, idx) => {
      const slot = i + idx + 1;
      return c.matched ? c.val : `🃏${emojiNum(slot)}`;
    });
    rows.push(row.join(' '));
  }
  return rows.join('\n');
}

function makeReactionChallenge(mode: string, round: number): { prompt: string; expected: string } {
  if (mode === 'stroop') {
    const pairs = [
      { word: '🔴 RED', ink: 'BLUE', dot: '🔵' },
      { word: '🟢 GREEN', ink: 'YELLOW', dot: '🟡' },
      { word: '🔵 BLUE', ink: 'RED', dot: '🔴' },
      { word: '🟡 YELLOW', ink: 'GREEN', dot: '🟢' },
    ];
    const pick = pairs[round % pairs.length];
    return {
      prompt: `🎨 Word says *${pick.word}*, Ink color is ${pick.dot} *${pick.ink}*.\nReply with the *INK COLOR*:`,
      expected: pick.ink,
    };
  }
  if (mode === 'typing') {
    const cmds = ['.menu', '.alive', '.mp', '.enter', '.vv', '.antilink'];
    const target = cmds[round % cmds.length];
    return {
      prompt: `⌨️ Type this exact command fast: \`${target}\``,
      expected: target,
    };
  }
  if (mode === 'odd') {
    const oddIdx = (round * 5 + 3) % 9;
    const grid = Array.from({ length: 9 }, (_, i) => `${emojiNum(i + 1)}${i === oddIdx ? '💎' : '🪨'}`).join(' ');
    return {
      prompt: `🔎 Spot the *💎 Diamond* and reply its slot number (1-9):\n${grid}`,
      expected: String(oddIdx + 1),
    };
  }
  const n1 = ((round * 3) % 7) + 2;
  const n2 = n1 + 4;
  return {
    prompt: `⚡ Quick Target: Reply with *${n1} + ${n2}*`,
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

function formatLeaderboard(players: MultiplayerPlayer[]): string {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  const medals = ['🥇', '🥈', '🥉'];
  return sorted
    .map((p, idx) => `${medals[idx] || '🏅'} *${p.name}* (${p.symbol}) — *${p.score} pts*`)
    .join('\n');
}

function ensurePlayerInSession(
  session: ChatSessionState,
  senderId: string,
  senderName: string
): MultiplayerPlayer {
  let found = session.players.find((p) => p.id === senderId || p.name.toLowerCase() === senderName.toLowerCase());
  if (!found) {
    const symbol = PLAYER_SYMBOLS[session.players.length % PLAYER_SYMBOLS.length];
    found = { id: senderId, name: senderName, score: 0, symbol };
    session.players.push(found);
  }
  return found;
}

function buildPlayingBoardMessage(session: ChatSessionState, prefix: string): string {
  const isMp = session.mode === 'multiplayer';
  const roster = isMp
    ? `\n👥 *Players (${session.players.length}):* ${session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ')}`
    : '';

  if (session.engine === 'tictactoe') {
    const size = session.tttSize!;
    const current = session.players[session.turnIndex] || session.players[0];
    return `🎮 *${session.title}* (#${session.gameDef?.id || 1})${isMp ? ' · *MULTIPLAYER*' : ''}${roster}\n${
      isMp ? `👉 Turn: ${current.symbol} *${current.name}*` : 'You are ❌ · Bot is ⭕'
    }\n\n${renderTttBoard(session.tttBoard!, size)}\n\nReply with a square number (*1-${size * size}*) or \`${prefix}stop\`.`;
  }

  if (session.engine === 'wordle') {
    return `🟩 *${session.title}* (#${session.gameDef?.id || 1})${roster}\nGuess the hidden *${session.wordleLen}-letter* word!\n🟩 Exact · 🟨 Wrong Spot · ⬛ Miss\n\nReply directly with a *${session.wordleLen}-letter* word!`;
  }

  if (session.engine === 'trivia') {
    const first = session.triviaQuestions![session.triviaIdx || 0];
    const opts = first.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n');
    return `🧠 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n\n*Question 1/${session.triviaQuestions!.length}:*\n${first.q}\n\n${opts}\n\nReply *1-4*!`;
  }

  if (session.engine === 'math') {
    const q = makeMathQ(session.mathMode || 'arithmetic');
    session.mathAnswer = q.answer;
    return `⚡ *${session.title}* (#${session.gameDef?.id || 1})${roster}\nRound 1/${session.mathMaxRounds}: ${q.prompt}\n\nReply with the answer!`;
  }

  if (session.engine === 'hangman') {
    const word = session.hangWord!;
    const masked = word.split('').map(() => '⬜').join(' ');
    const hearts = '❤️'.repeat(Math.max(1, session.hangLives || 6));
    return `🔤 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n${hearts} (${session.hangLives} lives)\n*${masked}* (${word.length} letters)\n\nReply with a single letter *A-Z*!`;
  }

  if (session.engine === 'rps') {
    const slug = String(session.gameDef?.variantConfig?.mode || 'classic');
    const ruleSet = RPS_SETS[slug] || RPS_SETS.classic;
    const list = ruleSet.moves.map((m, i) => `${emojiNum(i + 1)} ${ruleSet.emojis[m] || '🎯'} *${m}*`).join('  ');
    return `⚔️ *${session.title}* (#${session.gameDef?.id || 1})${roster}\nFirst to *${session.rpsTarget}* wins!\n${list}\n\nReply with your move name or number!`;
  }

  if (session.engine === 'snake') {
    return `🐲 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n🐲 Head · 🟢 Body · 🍎 Apple · *Score: ${session.snakeScore}*\n\n${renderSnakeBoard(session.snakeBody!, session.snakeFood!, session.snakeGrid!)}\n\nReply \`up\`, \`down\`, \`left\`, \`right\` (or \`w/a/s/d\`).`;
  }

  if (session.engine === '2048') {
    return `🧩 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n🎯 Target: *${session.target2048}* · *Score: ${session.score2048}*\n\n${render2048(session.grid2048!, session.size2048!)}\n\nReply \`up\`, \`down\`, \`left\`, \`right\` (or \`w/a/s/d\`).`;
  }

  if (session.engine === 'minesweeper') {
    return `💣 *${session.title}* (#${session.gameDef?.id || 1})${roster}\nGrid *${session.mineSize}x${session.mineSize}* · *${session.mineCount} mines*\n\n${renderMineBoard(session.mineCells || null, session.mineSize!)}\n\nReply \`row col\` (e.g. \`2 3\`) to open or \`f 2 3\` to 🚩 flag.`;
  }

  if (session.engine === 'memory') {
    return `🃏 *${session.title}* (#${session.gameDef?.id || 1})${roster}\nMatch all pairs!\n\n${renderMemoryBoard(session.memCards!)}\n\nReply two slot numbers (e.g. \`1 4\`) to flip!`;
  }

  if (session.engine === 'simon') {
    const padEmojis = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];
    const seqDisplay = session.simonSeq!.map((d) => `${padEmojis[(d - 1) % padEmojis.length]}${emojiNum(d)}`).join(' ');
    return `🎛️ *${session.title}* (#${session.gameDef?.id || 1})${roster}\nSequence: ${seqDisplay}\nReply digits ${session.simonReverse ? 'in *REVERSE*' : 'in order'} (e.g. \`${(session.simonReverse ? [...session.simonSeq!].reverse() : session.simonSeq!).join('')}\`).`;
  }

  if (session.engine === 'wcg') {
    return `🔗 *Word Chain Game*${roster}\nStarting word: *BOT* ➜ Reply a word starting with *T*!`;
  }

  if (session.engine === 'guess') {
    return `🎯 *Number Guess (1-100)*${roster}\nReply directly with your guess!`;
  }

  return `⚡ *${session.title}* (#${session.gameDef?.id || 1})${roster}\n${session.reactPrompt}\n\n(Send \`${prefix}stop\` anytime to end.)`;
}

function initializeGameState(
  chatId: string,
  game: GameDefinition | null,
  customEngine: 'wcg' | 'guess' | null,
  mode: 'solo' | 'multiplayer',
  status: 'lobby' | 'playing',
  hostId: string,
  hostName: string
): ChatSessionState {
  const existing = chatSessions.get(chatId);
  if (existing?.lobbyTimer) {
    clearTimeout(existing.lobbyTimer);
  }

  const cfg = game?.variantConfig || {};
  const engine = game ? game.engine : customEngine!;
  const title = game ? game.title : customEngine === 'wcg' ? 'Word Chain Game' : 'Number Guess (1-100)';
  const slug = game ? game.slug : customEngine!;

  const session: ChatSessionState = {
    roomId: `${chatId}-${Date.now().toString(36)}`,
    chatId,
    engine,
    gameDef: game,
    title,
    slug,
    mode,
    status,
    hostId,
    hostName,
    players: [{ id: hostId, name: hostName, score: 0, symbol: PLAYER_SYMBOLS[0] }],
    turnIndex: 0,
    expiresAt: status === 'lobby' ? Date.now() + 40_000 : null,
    lobbyTimer: null,
    rpsRoundChoices: {},
  };

  if (engine === 'tictactoe') {
    const size = Number(cfg.size || 3);
    session.tttBoard = Array(size * size).fill(' ');
    session.tttSize = size;
    session.tttWinLen = Number(cfg.winLen || size);
    session.tttMisere = Boolean(cfg.misere);
    session.tttSmartAi = Boolean(cfg.smartAi);
  } else if (engine === 'wordle') {
    const pack = String(cfg.pack || 'classic');
    const words = WORDLE_PACKS[pack] || WORDLE_PACKS.classic;
    session.wordleLen = Number(cfg.length || 5);
    session.wordleTarget = words[Math.floor(Math.random() * words.length)];
    session.wordleHistory = [];
  } else if (engine === 'trivia') {
    const topic = String(cfg.topic || 'general');
    session.triviaQuestions = TRIVIA_TOPICS[topic] || TRIVIA_TOPICS.general;
    session.triviaIdx = 0;
    session.triviaScore = 0;
  } else if (engine === 'math') {
    session.mathMode = String(cfg.mode || 'arithmetic');
    session.mathRound = 1;
    session.mathMaxRounds = Number(cfg.rounds || 8);
    const q = makeMathQ(session.mathMode);
    session.mathAnswer = q.answer;
    session.mathScore = 0;
  } else if (engine === 'hangman') {
    const pack = String(cfg.pack || 'classic');
    const words = HANGMAN_PACKS[pack] || HANGMAN_PACKS.classic;
    session.hangWord = words[Math.floor(Math.random() * words.length)];
    session.hangGuessed = [];
    session.hangLives = Number(cfg.lives || 6);
  } else if (engine === 'rps') {
    const rpsMode = String(cfg.mode || 'classic');
    const rules = RPS_SETS[rpsMode] || RPS_SETS.classic;
    session.rpsMoves = rules.moves;
    session.rpsBeats = rules.beats;
    session.rpsTarget = Number(cfg.targetWins || 3);
    session.rpsPlayerWins = 0;
    session.rpsBotWins = 0;
  } else if (engine === 'snake') {
    session.snakeGrid = Math.min(10, Number(cfg.grid || 10));
    session.snakeWrap = Boolean(cfg.wrap);
    session.snakeBody = [[4, 5], [3, 5], [2, 5]];
    session.snakeFood = [7, 5];
    session.snakeScore = 0;
  } else if (engine === '2048') {
    const size = Number(cfg.size || 4);
    const base = Number(cfg.base || 2);
    session.size2048 = size;
    session.base2048 = base;
    session.target2048 = Number(cfg.target || 2048);
    session.grid2048 = spawn2048(spawn2048(Array(size * size).fill(0), base), base);
    session.score2048 = 0;
  } else if (engine === 'minesweeper') {
    session.mineCells = null;
    session.mineSize = Math.min(9, Number(cfg.size || 8));
    session.mineCount = Number(cfg.mines || 10);
  } else if (engine === 'memory') {
    const pairs = Math.min(8, Number(cfg.pairs || 6));
    const theme = String(cfg.theme || 'symbols');
    const src = MEMORY_DECKS[theme] || MEMORY_DECKS.symbols;
    const items = src.slice(0, pairs);
    const deck = [...items, ...items].map((val) => ({ val, matched: false }));
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    session.memCards = deck;
    session.memMoves = 0;
  } else if (engine === 'simon') {
    const pads = Number(cfg.pads || 4);
    session.simonPads = pads;
    session.simonReverse = Boolean(cfg.reverse);
    session.simonSeq = [
      Math.floor(Math.random() * pads) + 1,
      Math.floor(Math.random() * pads) + 1,
      Math.floor(Math.random() * pads) + 1,
    ];
  } else if (engine === 'reaction') {
    const reactMode = String(cfg.mode || 'reflex');
    const ch = makeReactionChallenge(reactMode, 1);
    session.reactMode = reactMode;
    session.reactPrompt = ch.prompt;
    session.reactExpected = ch.expected;
    session.reactRound = 1;
    session.reactScore = 0;
  } else if (engine === 'wcg') {
    session.wcgLastChar = 'T';
    session.wcgUsed = ['BOT'];
  } else if (engine === 'guess') {
    session.guessTarget = Math.floor(Math.random() * 100) + 1;
    session.guessTries = 0;
  }

  chatSessions.set(chatId, session);
  return session;
}

function launchLobbyNow(chatId: string, prefix: string): string {
  const session = chatSessions.get(chatId);
  if (!session) return 'No active lobby found.';
  if (session.lobbyTimer) {
    clearTimeout(session.lobbyTimer);
    session.lobbyTimer = null;
  }
  session.status = 'playing';
  session.expiresAt = null;
  const boardMsg = buildPlayingBoardMessage(session, prefix);
  session.lastMessage = `🚀 *COUNTDOWN FINISHED — MATCH STARTED!*\n\n${boardMsg}`;
  return session.lastMessage;
}

function startGameSession(
  chatId: string,
  game: GameDefinition | null,
  customEngine: 'wcg' | 'guess' | null,
  prefix: string,
  multiplayer: boolean,
  senderId: string,
  senderName: string
): string {
  const mode = multiplayer ? 'multiplayer' : 'solo';
  const session = initializeGameState(
    chatId,
    game,
    customEngine,
    mode,
    multiplayer ? 'lobby' : 'playing',
    senderId,
    senderName
  );

  if (!multiplayer) {
    const msg = buildPlayingBoardMessage(session, prefix);
    session.lastMessage = msg;
    return `${msg}\n\n👥 _Prefer friends instead of Bot? Start unlimited multiplayer with \`${prefix}mp ${session.slug}\`!_`;
  }

  // Schedule 40-second real countdown
  session.lobbyTimer = setTimeout(() => {
    const current = chatSessions.get(chatId);
    if (!current || current.roomId !== session.roomId || current.status !== 'lobby') return;
    const msg = launchLobbyNow(chatId, prefix);
    notifyChatAndClients(chatId, msg, current);
  }, 40_000);

  const openMsg = `🎮 *MULTIPLAYER LOBBY OPEN!*
🏆 *Game:* *${session.title}*
👑 *Host:* *${senderName}*
👥 *Player Limit:* ♾️ *Unlimited*
⏳ *Countdown:* *40 seconds*

👉 *Other players: type \`${prefix}enter\` (or \`enter\`) right now to join!*
⚡ *Players joined (1):* ${session.players[0].symbol} *${senderName}*

_(Host can type \`${prefix}go\` to start immediately once everyone enters.)_`;
  session.lastMessage = openMsg;
  return openMsg;
}

export function hasActiveChatGame(chatId: string): boolean {
  return chatSessions.has(chatId);
}

export function handleActiveGameReply(
  chatId: string,
  rawInput: string,
  prefix: string,
  senderId = 'player',
  senderName = 'Player'
): string | null {
  const session = chatSessions.get(chatId);
  if (!session) return null;

  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  if (lower === 'stop' || lower === 'quit' || lower === 'end' || lower === 'exit') {
    if (session.lobbyTimer) clearTimeout(session.lobbyTimer);
    const lb = session.mode === 'multiplayer' && session.players.length > 0 ? `\n\n🏆 *Final Standings:*\n${formatLeaderboard(session.players)}` : '';
    chatSessions.delete(chatId);
    return `🛑 Ended *${session.title}*.${lb}\n\nSend \`${prefix}start\` or \`${prefix}mp <game>\` to play again.`;
  }

  // While lobby is counting down, accept enter / go cleanly even without prefix
  if (session.status === 'lobby') {
    if (lower === 'enter' || lower === 'join') {
      const player = ensurePlayerInSession(session, senderId, senderName);
      const secs = Math.max(1, Math.ceil(((session.expiresAt || Date.now()) - Date.now()) / 1000));
      const roster = session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ');
      const msg = `✅ ${player.symbol} *${player.name} entered the match!*\n👥 *Players (${session.players.length} / ♾️):* ${roster}\n⏳ *Starts in:* *${secs}s* (or \`${prefix}go\` to launch now)`;
      session.lastMessage = msg;
      notifyChatAndClients(chatId, '', session);
      return msg;
    }
    if (lower === 'go' || lower === 'begin') {
      const msg = launchLobbyNow(chatId, prefix);
      notifyChatAndClients(chatId, '', session);
      return msg;
    }
    return null;
  }

  // In multiplayer, make sure active participants are tracked on leaderboard
  const actor =
    session.mode === 'multiplayer'
      ? session.players.find((p) => p.id === senderId || p.name.toLowerCase() === senderName.toLowerCase()) ||
        ensurePlayerInSession(session, senderId, senderName)
      : session.players[0];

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

    if (session.mode === 'multiplayer' && session.players.length >= 2) {
      const expected = session.players[session.turnIndex % session.players.length];
      if (actor.id !== expected.id && actor.name.toLowerCase() !== expected.name.toLowerCase()) {
        return `⏳ It is *${expected.symbol} ${expected.name}*'s turn right now!`;
      }
      board[pos] = expected.symbol;
      const raw = evaluateTtt(board, size, winLen);
      if (raw) {
        if (raw !== 'DRAW') expected.score += 100;
        const lb = formatLeaderboard(session.players);
        chatSessions.delete(chatId);
        const resultText =
          raw === 'DRAW'
            ? '🤝 *Draw Game!*'
            : misere
            ? `😅 *${expected.name}* completed ${winLen} in a row — everyone else wins!`
            : `🏆 *${expected.symbol} ${expected.name} WINS!*`;
        return `${renderTttBoard(board, size)}\n\n${resultText}\n\n${lb}\n\nRematch: \`${prefix}mp ${session.slug}\``;
      }
      session.turnIndex = (session.turnIndex + 1) % session.players.length;
      const nextP = session.players[session.turnIndex];
      return `${renderTttBoard(board, size)}\n\n${expected.symbol} *${expected.name}* played *${pos + 1}*.\n👉 Next turn: ${nextP.symbol} *${nextP.name}*`;
    }

    // Solo vs Bot (or single-player fallback)
    board[pos] = '❌';
    let raw = evaluateTtt(board, size, winLen);
    if (raw) {
      chatSessions.delete(chatId);
      const msg =
        raw === 'DRAW'
          ? '🤝 *Draw game!*'
          : (misere ? raw === '⭕' : raw === '❌')
          ? '🏆 *You win!*'
          : '🤖 *Bot wins!*';
      return `${renderTttBoard(board, size)}\n\n${msg} Play again: \`${prefix}start ${session.slug}\``;
    }

    const empties = board.map((v, i) => (v === ' ' ? i : -1)).filter((i) => i !== -1);
    let pick = empties[Math.floor(Math.random() * empties.length)];
    if (smartAi) {
      for (const c of empties) {
        const tO = [...board];
        tO[c] = '⭕';
        if (!misere && evaluateTtt(tO, size, winLen) === '⭕') {
          pick = c;
          break;
        }
        const tX = [...board];
        tX[c] = '❌';
        if (!misere && evaluateTtt(tX, size, winLen) === '❌') {
          pick = c;
        }
      }
    }
    board[pick] = '⭕';
    raw = evaluateTtt(board, size, winLen);
    if (raw) {
      chatSessions.delete(chatId);
      const msg =
        raw === 'DRAW'
          ? '🤝 *Draw game!*'
          : (misere ? raw === '⭕' : raw === '❌')
          ? '🏆 *You win!*'
          : '🤖 *Bot wins!*';
      return `${renderTttBoard(board, size)}\n\n🤖 Bot played *${pick + 1}*. ${msg}`;
    }
    return `${renderTttBoard(board, size)}\n\n🤖 Bot played *${pick + 1}*. Reply *1-${size * size}*.`;
  }

  if (session.engine === 'wordle') {
    const len = session.wordleLen!;
    const word = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (word.length !== len) return null;
    const target = session.wordleTarget!;
    const tiles = word
      .split('')
      .map((ch, idx) => (target[idx] === ch ? '🟩' : target.includes(ch) ? '🟨' : '⬛'))
      .join('');
    const letters = word.split('').map((c) => `*${c}*`).join(' ');
    session.wordleHistory!.push(`${tiles}  ${letters}`);
    if (word === target) {
      actor.score += 100;
      const tries = session.wordleHistory!.length;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      chatSessions.delete(chatId);
      return `${session.wordleHistory!.join('\n')}\n\n🎉 *${actor.name}* solved *${target}* in ${tries}/6!${lb}`;
    }
    if (session.wordleHistory!.length >= 6) {
      chatSessions.delete(chatId);
      return `${session.wordleHistory!.join('\n')}\n\n💔 Out of tries! Word was *${target}*.`;
    }
    return `${session.wordleHistory!.join('\n')}\nAttempt *${session.wordleHistory!.length}/6* · Reply next *${len}-letter* word.`;
  }

  if (session.engine === 'trivia') {
    const pick = Number(trimmed) - 1;
    if (!Number.isInteger(pick) || pick < 0 || pick > 3) return null;
    const qs = session.triviaQuestions!;
    const cur = qs[session.triviaIdx!];
    const correct = pick === cur.a;
    if (correct) {
      session.triviaScore = (session.triviaScore ?? 0) + 100;
      actor.score += 100;
    }
    const feedback = correct
      ? `✅ *${actor.name}* got it! (+100 pts)`
      : `❌ *${actor.name}* missed — answer was *${cur.options[cur.a]}*`;
    session.triviaIdx = (session.triviaIdx ?? 0) + 1;
    if (session.triviaIdx >= qs.length) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : `\n🏆 Final Score: *${session.triviaScore}/${qs.length * 100}*`;
      chatSessions.delete(chatId);
      return `${feedback}\n\n🎉 *Quiz Finished!*${lb}`;
    }
    const nextQ = qs[session.triviaIdx];
    const opts = nextQ.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n');
    return `${feedback}\n\n🧠 *Question ${session.triviaIdx + 1}/${qs.length}:*\n${nextQ.q}\n\n${opts}`;
  }

  if (session.engine === 'math') {
    if (!/^-?\d+$/.test(trimmed)) return null;
    const val = Number(trimmed);
    const correct = val === session.mathAnswer;
    if (correct) {
      session.mathScore = (session.mathScore ?? 0) + 50;
      actor.score += 50;
    }
    const msg = correct ? `✅ *${actor.name}* nailed it! (+50)` : `❌ Wrong — answer was *${session.mathAnswer}*.`;
    if ((session.mathRound ?? 1) >= (session.mathMaxRounds ?? 8)) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : `\n🏆 Score: *${session.mathScore}*`;
      chatSessions.delete(chatId);
      return `${msg}\n\n⚡ *Math Sprint Complete!*${lb}`;
    }
    session.mathRound = (session.mathRound ?? 1) + 1;
    const nextQ = makeMathQ(session.mathMode || 'arithmetic');
    session.mathAnswer = nextQ.answer;
    return `${msg}\nRound ${session.mathRound}/${session.mathMaxRounds}: ${nextQ.prompt}`;
  }

  if (session.engine === 'hangman') {
    if (!/^[a-zA-Z]$/.test(trimmed)) return null;
    const letter = trimmed.toUpperCase();
    const word = session.hangWord!;
    const guessed = session.hangGuessed!;
    if (!guessed.includes(letter)) {
      guessed.push(letter);
      if (word.includes(letter)) {
        actor.score += 20;
      } else {
        session.hangLives = (session.hangLives ?? 6) - 1;
      }
    }
    const masked = word.split('').map((ch) => (guessed.includes(ch) ? `*${ch}*` : '⬜')).join(' ');
    if (!masked.includes('⬜')) {
      actor.score += 60;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      chatSessions.delete(chatId);
      return `🎉 *${actor.name}* solved it! Word: *${word}*${lb}`;
    }
    if ((session.hangLives ?? 0) <= 0) {
      chatSessions.delete(chatId);
      return `💀 Out of lives! Word was *${word}*.`;
    }
    const hearts = '❤️'.repeat(Math.max(1, session.hangLives || 1));
    return `${masked}\n${hearts} (${session.hangLives} lives) · Guessed: *${guessed.join(', ')}*`;
  }

  if (session.engine === 'rps') {
    const moves = session.rpsMoves!;
    const beats = session.rpsBeats!;
    const slug = String(session.gameDef?.variantConfig?.mode || 'classic');
    const emojiMap = (RPS_SETS[slug] || RPS_SETS.classic).emojis;
    let playerMove: string | undefined;
    if (/^\d+$/.test(trimmed)) {
      playerMove = moves[Number(trimmed) - 1];
    } else {
      playerMove = moves.find((m) => m.toLowerCase() === lower);
    }
    if (!playerMove) return null;

    if (session.mode === 'multiplayer' && session.players.length >= 2) {
      session.rpsRoundChoices[actor.id] = playerMove;
      const submittedCount = Object.keys(session.rpsRoundChoices).length;
      if (submittedCount < session.players.length) {
        return `✅ *${actor.name}* locked in ${emojiMap[playerMove] || ''} *${playerMove}*! (${submittedCount}/${session.players.length} players ready)`;
      }
      // Score all players pairwise!
      const summaryLines: string[] = [];
      for (const p of session.players) {
        const pMove = session.rpsRoundChoices[p.id];
        let roundPts = 0;
        for (const opp of session.players) {
          if (opp.id === p.id) continue;
          const oppMove = session.rpsRoundChoices[opp.id];
          if (beats[pMove]?.includes(oppMove)) roundPts += 1;
        }
        p.score += roundPts;
        summaryLines.push(`${p.symbol} *${p.name}*: ${emojiMap[pMove] || ''} *${pMove}* (+${roundPts})`);
      }
      session.rpsRoundChoices = {};
      const top = [...session.players].sort((a, b) => b.score - a.score)[0];
      if (top.score >= (session.rpsTarget ?? 3)) {
        const lb = formatLeaderboard(session.players);
        chatSessions.delete(chatId);
        return `⚔️ *Round Results:*\n${summaryLines.join('\n')}\n\n🏆 *${top.name} WINS THE MATCH!*\n${lb}`;
      }
      return `⚔️ *Round Results:*\n${summaryLines.join('\n')}\n\n📊 *Standings:*\n${formatLeaderboard(session.players)}\n\nSend next move!`;
    }

    const botMove = moves[Math.floor(Math.random() * moves.length)];
    const pEmoji = emojiMap[playerMove] || '';
    const bEmoji = emojiMap[botMove] || '';
    let status = '';
    if (playerMove === botMove) {
      status = `🤝 Both chose ${pEmoji} *${playerMove}* — Draw!`;
    } else if (beats[playerMove]?.includes(botMove)) {
      session.rpsPlayerWins = (session.rpsPlayerWins ?? 0) + 1;
      status = `🔥 ${pEmoji} *${playerMove}* beats ${bEmoji} *${botMove}* — *You win!*`;
    } else {
      session.rpsBotWins = (session.rpsBotWins ?? 0) + 1;
      status = `🤖 ${bEmoji} *${botMove}* beats ${pEmoji} *${playerMove}* — Bot wins round!`;
    }
    const pW = session.rpsPlayerWins ?? 0;
    const bW = session.rpsBotWins ?? 0;
    const target = session.rpsTarget ?? 3;
    if (pW >= target || bW >= target) {
      chatSessions.delete(chatId);
      return `${status}\nScore: You *${pW}* - Bot *${bW}*\n\n${pW >= target ? '🏆 *Match Victory!*' : '🤖 *Bot Won the Match!*'}`;
    }
    return `${status}\nScore: You *${pW}/${target}* · Bot *${bW}/${target}*`;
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
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      chatSessions.delete(chatId);
      return `💥 Hit the wall! *Game Over* · Final Score: *${score}*${lb}`;
    }
    if (body.some(([bx, by]) => bx === nx && by === ny)) {
      const score = session.snakeScore ?? 0;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      chatSessions.delete(chatId);
      return `💥 Ran into tail! *Game Over* · Final Score: *${score}*${lb}`;
    }
    body.unshift([nx, ny]);
    if (nx === food[0] && ny === food[1]) {
      session.snakeScore = (session.snakeScore ?? 0) + 10;
      actor.score += 10;
      session.snakeFood = [Math.floor(Math.random() * grid), Math.floor(Math.random() * grid)];
    } else {
      body.pop();
    }
    return `🐲 *Score: ${session.snakeScore}* (Move by *${actor.name}*)\n${renderSnakeBoard(body, session.snakeFood!, grid)}\nReply \`w/a/s/d\` or \`up/down/left/right\`.`;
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
    actor.score += gained;
    const won = updated.some((v) => v >= (session.target2048 ?? 2048));
    return `🧩 *Score: ${session.score2048}*${won ? ' · 👑 *TARGET REACHED!*' : ''}\n${render2048(updated, size)}\nReply \`w/a/s/d\` or \`up/down/left/right\`.`;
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
      return `Coordinates out of range (*1-${size}*).`;
    }
    const idx = r * size + c;
    if (!session.mineCells) {
      session.mineCells = buildMineBoard(size, mines, idx);
    }
    const board = session.mineCells;
    if (flag) {
      if (!board[idx].revealed) board[idx].flagged = !board[idx].flagged;
      return `${renderMineBoard(board, size)}\n🚩 Toggled flag at (*${r + 1}, ${c + 1}*).`;
    }
    if (board[idx].mine) {
      board.forEach((cell) => {
        if (cell.mine) cell.revealed = true;
      });
      chatSessions.delete(chatId);
      return `${renderMineBoard(board, size)}\n\n💥 *BOOM!* *${actor.name}* hit a mine at (*${r + 1}, ${c + 1}*).`;
    }
    const queue = [idx];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (board[cur].revealed || board[cur].flagged) continue;
      board[cur].revealed = true;
      actor.score += 5;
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
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      chatSessions.delete(chatId);
      return `${renderMineBoard(board, size)}\n\n🏆 *Sector Cleared!* Won *${session.title}*!${lb}`;
    }
    return `${renderMineBoard(board, size)}\n✅ *${actor.name}* opened (*${r + 1}, ${c + 1}*). Reply \`row col\` or \`f row col\`.`;
  }

  if (session.engine === 'memory') {
    const match = trimmed.match(/^(\d+)\s+(\d+)$/);
    if (!match) return null;
    const a = Number(match[1]) - 1;
    const b = Number(match[2]) - 1;
    const cards = session.memCards!;
    if (a < 0 || a >= cards.length || b < 0 || b >= cards.length || a === b) {
      return `Pick two distinct slot numbers between *1* and *${cards.length}*.`;
    }
    session.memMoves = (session.memMoves ?? 0) + 1;
    const cardA = cards[a];
    const cardB = cards[b];
    if (cardA.val === cardB.val) {
      cardA.matched = true;
      cardB.matched = true;
      actor.score += 50;
      if (cards.every((c) => c.matched)) {
        const moves = session.memMoves;
        const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
        chatSessions.delete(chatId);
        return `${renderMemoryBoard(cards)}\n\n🎉 *All pairs matched in ${moves} moves!*${lb}`;
      }
      return `✨ *Match!* *${actor.name}* found ${cardA.val} (+50 pts)\n${renderMemoryBoard(cards)}`;
    }
    return `🃏 No match: ${emojiNum(a + 1)}=${cardA.val} · ${emojiNum(b + 1)}=${cardB.val}\n${renderMemoryBoard(cards)}`;
  }

  if (session.engine === 'simon') {
    if (!/^\d+$/.test(trimmed)) return null;
    const seq = session.simonSeq!;
    const expected = (session.simonReverse ? [...seq].reverse() : seq).join('');
    if (trimmed !== expected) {
      chatSessions.delete(chatId);
      return `❌ *Wrong sequence!* Expected *${expected}*. Reached Level *${seq.length}*.`;
    }
    actor.score += 40;
    const nextPad = Math.floor(Math.random() * (session.simonPads ?? 4)) + 1;
    seq.push(nextPad);
    const padEmojis = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];
    const seqDisplay = seq.map((d) => `${padEmojis[(d - 1) % padEmojis.length]}${emojiNum(d)}`).join(' ');
    return `✅ *${actor.name}* cleared it! Level *${seq.length}*:\n${seqDisplay}\nReply digits ${session.simonReverse ? 'in *REVERSE*' : 'in order'}.`;
  }

  if (session.engine === 'reaction') {
    const correct = trimmed.toUpperCase() === session.reactExpected!.toUpperCase();
    if (correct) {
      session.reactScore = (session.reactScore ?? 0) + 100;
      actor.score += 100;
    }
    const note = correct ? `⚡ *${actor.name}* Hit! (+100)` : `💨 Missed — expected *${session.reactExpected}*.`;
    const round = (session.reactRound ?? 1) + 1;
    if (round > 5) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : `\n🏆 Score: *${session.reactScore}/500*`;
      chatSessions.delete(chatId);
      return `${note}\n\n🏁 *Challenge Complete!*${lb}`;
    }
    session.reactRound = round;
    const nextCh = makeReactionChallenge(session.reactMode || 'reflex', round);
    session.reactExpected = nextCh.expected;
    return `${note}\n\nRound *${round}/5*:\n${nextCh.prompt}`;
  }

  if (session.engine === 'wcg') {
    const word = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (word.length < 2) return null;
    if (word[0] !== session.wcgLastChar) {
      return `⚠️ Word must start with *${session.wcgLastChar}*!`;
    }
    if (session.wcgUsed!.includes(word)) {
      return `⚠️ *${word}* was already used!`;
    }
    session.wcgUsed!.push(word);
    session.wcgLastChar = word[word.length - 1];
    actor.score += word.length * 5;
    return `🔗 *${actor.name}* played *${word}* (+${word.length * 5} pts · ${session.wcgUsed!.length} total)\n👉 Next letter: *${session.wcgLastChar}*`;
  }

  if (session.engine === 'guess') {
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    session.guessTries = (session.guessTries ?? 0) + 1;
    if (n === session.guessTarget) {
      actor.score += 100;
      const tries = session.guessTries;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      chatSessions.delete(chatId);
      return `🎯 *SPOT ON!* *${actor.name}* guessed *${n}* in ${tries} tries!${lb}`;
    }
    return n < session.guessTarget!
      ? `⬆️ Higher than *${n}*! (Attempt ${session.guessTries})`
      : `⬇️ Lower than *${n}*! (Attempt ${session.guessTries})`;
  }

  return null;
}

export function handleChatGameCommand(
  chatId: string,
  cmd: string,
  args: string,
  prefix: string,
  senderId = 'host',
  senderName = 'Player 1'
): string | null {
  const cleanCmd = cmd.toLowerCase();
  const trimmed = args.trim();

  if (cleanCmd === 'stop' || cleanCmd === 'quit') {
    const existing = chatSessions.get(chatId);
    if (!existing) return 'No active game or lobby in this chat.';
    if (existing.lobbyTimer) clearTimeout(existing.lobbyTimer);
    const lb = existing.mode === 'multiplayer' ? `\n\n${formatLeaderboard(existing.players)}` : '';
    chatSessions.delete(chatId);
    return `🛑 Stopped *${existing.title}*.${lb}`;
  }

  if (cleanCmd === 'enter' || cleanCmd === 'join') {
    const existing = chatSessions.get(chatId);
    if (!existing) {
      return `No multiplayer lobby is open right now.\nStart one with \`${prefix}mp <game>\` (e.g. \`${prefix}mp snake\`)!`;
    }
    const player = ensurePlayerInSession(existing, senderId, senderName);
    if (existing.status === 'lobby') {
      const secs = Math.max(1, Math.ceil(((existing.expiresAt || Date.now()) - Date.now()) / 1000));
      const roster = existing.players.map((p) => `${p.symbol} *${p.name}*`).join(', ');
      notifyChatAndClients(chatId, '', existing);
      return `✅ ${player.symbol} *${player.name} entered the match!*\n👥 *Players (${existing.players.length} / ♾️):* ${roster}\n⏳ *Countdown:* *${secs}s* remaining`;
    }
    return `✅ ${player.symbol} *${player.name}* joined the ongoing *${existing.title}* match! (${existing.players.length} players active)`;
  }

  if (cleanCmd === 'go' || cleanCmd === 'begin') {
    const existing = chatSessions.get(chatId);
    if (!existing || existing.status !== 'lobby') return 'No waiting lobby to start.';
    const msg = launchLobbyNow(chatId, prefix);
    notifyChatAndClients(chatId, '', existing);
    return msg;
  }

  if (cleanCmd === 'players' || cleanCmd === 'scores' || cleanCmd === 'lb') {
    const existing = chatSessions.get(chatId);
    if (!existing) return 'No active game or lobby right now.';
    return `👥 *${existing.title} — Players (${existing.players.length})*\n\n${formatLeaderboard(existing.players)}`;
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
      .map((g) => `${emojiNum(g.id)} *${g.title}* ➜ \`${prefix}start ${g.slug}\` (or \`${prefix}mp ${g.slug}\`)`)
      .join('\n');
    return `🎮 *WASBOT.io 3D & Chat Arcade (${GAMES_CATALOG.length} Games)*\n\n${list}\n\n• Solo vs Bot: \`${prefix}start <slug|#>\`\n• Unlimited Multiplayer (40s \`${prefix}enter\`): \`${prefix}mp <slug|#>\``;
  }

  if (cleanCmd === 'mp' || cleanCmd === 'multi' || cleanCmd === 'lobby') {
    if (!trimmed) {
      return `👥 *Unlimited Multiplayer Mode (40s Countdown)*\nNo player limit — anyone can join with \`${prefix}enter\`!\n\nStart any game:\n• \`${prefix}mp ttt-classic\` (Tic Tac Toe)\n• \`${prefix}mp snake-classic\` (Neon Serpent)\n• \`${prefix}mp trivia-tech\` (Trivia Quiz)\n• \`${prefix}mp math-blitz\` (Math Sprint)\n• \`${prefix}mp rps-classic\` (RPS Battle Royale)\n• \`${prefix}mp wordle-classic\` (Wordle)\n• \`${prefix}mp wcg\` (Word Chain)`;
    }
    if (trimmed.toLowerCase() === 'wcg') return startGameSession(chatId, null, 'wcg', prefix, true, senderId, senderName);
    if (trimmed.toLowerCase() === 'guess') return startGameSession(chatId, null, 'guess', prefix, true, senderId, senderName);
    const found = findGame(trimmed);
    if (!found) return `Game "${trimmed}" not found. Send \`${prefix}games\` to browse all ${GAMES_CATALOG.length}.`;
    return startGameSession(chatId, found, null, prefix, true, senderId, senderName);
  }

  if (cleanCmd === 'start' || cleanCmd === 'play') {
    if (!trimmed) {
      return `🎮 *Start Any of ${GAMES_CATALOG.length} Games!*
• Solo vs Bot: \`${prefix}start <game>\`
• *Unlimited Multiplayer (40s \`${prefix}enter\`):* \`${prefix}mp <game>\` or \`${prefix}start <game> mp\`

*Popular Picks:*
• \`${prefix}start ttt-classic\` · \`${prefix}mp ttt-classic\`
• \`${prefix}start snake-classic\` · \`${prefix}mp snake-classic\`
• \`${prefix}start 2048-classic\` · \`${prefix}start mine-classic\`
• \`${prefix}start wordle-classic\` · \`${prefix}start trivia-tech\`
• \`${prefix}start rps-classic\` · \`${prefix}start math-blitz\`

Browse all 108: \`${prefix}games\``;
    }

    const tokens = trimmed.split(/\s+/);
    const lastToken = tokens[tokens.length - 1].toLowerCase();
    const isMp = lastToken === 'mp' || lastToken === 'multi' || lastToken === 'multiplayer';
    const gameQuery = isMp ? tokens.slice(0, -1).join(' ') : trimmed;
    if (!gameQuery) return `Specify a game after \`${prefix}start\` (e.g. \`${prefix}start snake mp\`).`;
    const found = findGame(gameQuery);
    if (!found) {
      return `Game "${gameQuery}" not found. Send \`${prefix}games\` to list all ${GAMES_CATALOG.length} games.`;
    }
    return startGameSession(chatId, found, null, prefix, isMp, senderId, senderName);
  }

  if (cleanCmd === 'move') {
    if (!trimmed) return `Usage: \`${prefix}move <your move>\` (or reply directly without prefix!)`;
    return handleActiveGameReply(chatId, trimmed, prefix, senderId, senderName) || `Invalid move for active game.`;
  }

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
    const isMp = trimmed.toLowerCase() === 'mp' || trimmed.toLowerCase() === 'multi';
    if (!isMp && trimmed && chatSessions.get(chatId)?.engine === findGame(shortcutSlugs[cleanCmd])?.engine) {
      const moveRes = handleActiveGameReply(chatId, trimmed, prefix, senderId, senderName);
      if (moveRes) return moveRes;
    }
    const game = findGame(shortcutSlugs[cleanCmd])!;
    return startGameSession(chatId, game, null, prefix, isMp, senderId, senderName);
  }

  if (cleanCmd === 'wcg') {
    const isMp = trimmed.toLowerCase() === 'mp' || trimmed.toLowerCase() === 'multi';
    if (!isMp && trimmed && chatSessions.get(chatId)?.engine === 'wcg') {
      return handleActiveGameReply(chatId, trimmed, prefix, senderId, senderName) || `Enter a valid word starting with *${chatSessions.get(chatId)!.wcgLastChar}*.`;
    }
    return startGameSession(chatId, null, 'wcg', prefix, isMp, senderId, senderName);
  }

  if (cleanCmd === 'guess') {
    const isMp = trimmed.toLowerCase() === 'mp' || trimmed.toLowerCase() === 'multi';
    if (!isMp && trimmed && chatSessions.get(chatId)?.engine === 'guess') {
      return handleActiveGameReply(chatId, trimmed, prefix, senderId, senderName) || 'Enter a number between 1 and 100.';
    }
    return startGameSession(chatId, null, 'guess', prefix, isMp, senderId, senderName);
  }

  return null;
}

// ============================================================================
// Web Arcade Real-Time Multiplayer Room API (Server-Authoritative via /ws)
// ============================================================================

function toPublicRoom(s: ChatSessionState): MultiplayerRoomPublic {
  const countdownSeconds =
    s.status === 'lobby' && s.expiresAt
      ? Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 1000))
      : 0;
  return {
    roomId: s.roomId,
    chatId: s.chatId,
    gameSlug: s.slug,
    gameTitle: s.title,
    engine: s.engine,
    hostName: s.hostName,
    status: s.status,
    mode: s.mode,
    maxPlayers: null,
    players: s.players.map((p) => ({ ...p })),
    expiresAt: s.expiresAt,
    countdownSeconds,
    turnIndex: s.turnIndex,
    boardSummary: buildPlayingBoardMessage(s, '.'),
    lastMessage: s.lastMessage || '',
  };
}

export function listWebMultiplayerRooms(): MultiplayerRoomPublic[] {
  const list: MultiplayerRoomPublic[] = [];
  for (const s of chatSessions.values()) {
    if (s.chatId.startsWith('web-room-')) {
      list.push(toPublicRoom(s));
    }
  }
  return list;
}

export function createWebMultiplayerRoom(
  gameSlug: string,
  hostName: string,
  mode: 'multiplayer' | 'solo'
): MultiplayerRoomPublic {
  const game = findGame(gameSlug);
  if (!game) throw new Error('Game not found');
  const roomKey = `web-room-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const cleanHost = hostName.trim() || 'Host';
  startGameSession(roomKey, game, null, '.', mode === 'multiplayer', `web-${cleanHost}`, cleanHost);
  const created = chatSessions.get(roomKey)!;
  const pub = toPublicRoom(created);
  notifyChatAndClients(roomKey, '', created);
  return pub;
}

export function joinWebMultiplayerRoom(
  roomIdOrChatId: string,
  playerId: string,
  playerName: string
): MultiplayerRoomPublic {
  const target = Array.from(chatSessions.values()).find(
    (s) => s.roomId === roomIdOrChatId || s.chatId === roomIdOrChatId
  );
  if (!target) throw new Error('Multiplayer room not found or already closed.');
  const cleanName = playerName.trim() || 'Player';
  const msg = handleChatGameCommand(target.chatId, 'enter', '', '.', playerId, cleanName) || 'Joined.';
  target.lastMessage = msg;
  const pub = toPublicRoom(target);
  notifyChatAndClients(target.chatId, '', target);
  return pub;
}

export function launchWebMultiplayerRoom(roomIdOrChatId: string): MultiplayerRoomPublic {
  const target = Array.from(chatSessions.values()).find(
    (s) => s.roomId === roomIdOrChatId || s.chatId === roomIdOrChatId
  );
  if (!target) throw new Error('Multiplayer room not found.');
  launchLobbyNow(target.chatId, '.');
  notifyChatAndClients(target.chatId, '', target);
  return toPublicRoom(target);
}

export function actWebMultiplayerRoom(
  roomIdOrChatId: string,
  playerId: string,
  playerName: string,
  move: string
): { reply: string; room: MultiplayerRoomPublic | null } {
  const target = Array.from(chatSessions.values()).find(
    (s) => s.roomId === roomIdOrChatId || s.chatId === roomIdOrChatId
  );
  if (!target) throw new Error('Multiplayer room not found or finished.');
  const reply =
    handleActiveGameReply(target.chatId, move, '.', playerId, playerName.trim() || 'Player') ||
    'Move not valid for current game state.';
  const updated = chatSessions.get(target.chatId);
  if (updated) {
    updated.lastMessage = reply;
    notifyChatAndClients(updated.chatId, '', updated);
    return { reply, room: toPublicRoom(updated) };
  }
  return { reply, room: null };
}
