import {
  GAMES_CATALOG,
  applyDifficultyToConfig,
  generateAutoGame,
  normalizeGameLevel,
  parseGameLevelInput,
  type GameDefinition,
  type GameEngineType,
  type GameLevel,
} from '../shared/gamesCatalog.ts';
import {
  getWordsForLanguage,
  pickCrosswordForLanguage,
  type CrosswordPuzzle,
  type WordEntry,
} from '../shared/wordPacks.ts';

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
  difficulty: GameLevel;
  hostName: string;
  status: 'setup' | 'lobby' | 'playing' | 'finished';
  mode: 'multiplayer' | 'solo';
  maxPlayers: null;
  players: MultiplayerPlayer[];
  expiresAt: number | null;
  countdownSeconds: number;
  turnIndex: number;
  turnExpiresAt?: number | null;
  turnCountdownSeconds?: number;
  boardSummary: string;
  lastMessage: string;
  customGame?: GameDefinition;
}

interface ChatSessionState {
  roomId: string;
  chatId: string;
  engine: GameDefinition['engine'] | 'wcg' | 'guess';
  gameDef: GameDefinition | null;
  title: string;
  slug: string;
  difficulty: GameLevel;
  mode: 'solo' | 'multiplayer';
  status: 'setup' | 'lobby' | 'playing' | 'finished';
  hostId: string;
  hostName: string;
  players: MultiplayerPlayer[];
  turnIndex: number;
  expiresAt: number | null;
  lobbyTimer: ReturnType<typeof setTimeout> | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  turnExpiresAt: number | null;
  turnTimeoutsCount: number;
  rpsRoundChoices: Record<string, string>;
  langOverride?: string;
  setupGridOverride?: number;
  setupWrapOverride?: boolean;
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
  // Snake / Snack
  snakeBody?: Array<[number, number]>;
  snakeFood?: [number, number];
  snakeGrid?: number;
  snakeWrap?: boolean;
  snakeScore?: number;
  snakeSnackMode?: boolean;
  snakeSnackIcon?: string;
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
  // Football Penalty
  footballGoals?: number;
  footballSaves?: number;
  footballRound?: number;
  footballMaxRounds?: number;
  footballKeeperSkill?: number;
  // Dice Casino
  casinoChips?: number;
  casinoLastRoll?: [number, number];
  casinoMinBet?: number;
  // Words Cross
  crossPuzzle?: CrosswordPuzzle;
  crossSolvedAcross?: boolean;
  crossSolvedDown?: boolean;
  crossScore?: number;
  // Multilingual Spelling
  spellingLang?: string;
  spellingEntry?: WordEntry;
  spellingRound?: number;
  spellingMaxRounds?: number;
  spellingScore?: number;
  // Gold Rush Miner
  minerSize?: number;
  minerGrid?: Array<'rock' | 'gold' | 'diamond' | 'bomb' | 'empty'>;
  minerDug?: boolean[];
  minerPos?: [number, number];
  minerScore?: number;
  minerLives?: number;
  minerTarget?: number;
  // Sky Striker Aircraft
  airLanes?: number;
  airJetCol?: number;
  airWavesLeft?: number;
  airWave?: number;
  airShields?: number;
  airScore?: number;
  airRows?: Array<Array<'empty' | 'drone' | 'bomber' | 'star'>>;
  lastMessage?: string;
}

const TURN_TIMEOUT_MS = 90_000;
const SNACK_ICONS = ['🍔', '🍕', '🍗', '🍟', '🌮', '🍩', '🍖', '🍪'];
const FOOTBALL_ZONES = ['Top-Left', 'Top-Center', 'Top-Right', 'Bottom-Left', 'Bottom-Right'];
const DICE_FACES = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];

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

function clearSessionTimers(session: ChatSessionState): void {
  if (session.lobbyTimer) {
    clearTimeout(session.lobbyTimer);
    session.lobbyTimer = null;
  }
  if (session.turnTimer) {
    clearTimeout(session.turnTimer);
    session.turnTimer = null;
  }
}

function endChatSession(chatId: string): void {
  const existing = chatSessions.get(chatId);
  if (existing) clearSessionTimers(existing);
  chatSessions.delete(chatId);
}

export function clearChatGameSession(chatId: string): boolean {
  const had = chatSessions.has(chatId);
  endChatSession(chatId);
  return had;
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
  const divider = size === 3 ? '━━━━╋━━━━╋━━━━' : Array(size).fill('━━━━').join('╋');
  for (let r = 0; r < size; r++) {
    const cells: string[] = [];
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      if (board[idx] === ' ') {
        cells.push(size <= 3 ? ` ${emojiNum(idx + 1)} ` : ` *[${String(idx + 1).padStart(2, '0')}]* `);
      } else {
        cells.push(` ${board[idx]} `);
      }
    }
    rows.push(cells.join('┃'));
    if (r < size - 1) rows.push(divider);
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

function levelBadge(level: GameLevel): string {
  if (level === 'Hard') return '🔴 *HARD*';
  if (level === 'Mid') return '🟡 *MID*';
  return '🟢 *EASY*';
}

function formatWhatsAppTabCard(
  headerTitle: string,
  subTitle: string,
  body: string,
  footer?: string
): string {
  const top = `🎮 *WASBOT GAMES TAB*\n┏━━━━━━━━━━━━━━━━━━┓\n┃ *${headerTitle.toUpperCase()}*\n┃ ${subTitle}\n┗━━━━━━━━━━━━━━━━━━┛`;
  return footer
    ? `${top}\n\n${body}\n\n━━━━━━━━━━━━━━━━━━━━\n${footer}`
    : `${top}\n\n${body}`;
}

interface ParsedDirStep {
  label: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
  dx: number;
  dy: number;
  dir2048: 'up' | 'down' | 'left' | 'right';
  count: number;
}

function parseMultiStepDirections(rawInput: string): ParsedDirStep[] | null {
  const cleaned = rawInput
    .trim()
    .toLowerCase()
    .replace(/⬆️/g, ' up ')
    .replace(/⬇️/g, ' down ')
    .replace(/⬅️/g, ' left ')
    .replace(/➡️/g, ' right ')
    .replace(/[×*x]/g, 'x')
    .replace(/,/g, ' ');

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const dirLookup: Record<string, { label: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'; dx: number; dy: number; dir2048: 'up' | 'down' | 'left' | 'right' }> = {
    up: { label: 'UP', dx: 0, dy: -1, dir2048: 'up' },
    u: { label: 'UP', dx: 0, dy: -1, dir2048: 'up' },
    w: { label: 'UP', dx: 0, dy: -1, dir2048: 'up' },
    north: { label: 'UP', dx: 0, dy: -1, dir2048: 'up' },
    down: { label: 'DOWN', dx: 0, dy: 1, dir2048: 'down' },
    d: { label: 'DOWN', dx: 0, dy: 1, dir2048: 'down' },
    s: { label: 'DOWN', dx: 0, dy: 1, dir2048: 'down' },
    south: { label: 'DOWN', dx: 0, dy: 1, dir2048: 'down' },
    left: { label: 'LEFT', dx: -1, dy: 0, dir2048: 'left' },
    l: { label: 'LEFT', dx: -1, dy: 0, dir2048: 'left' },
    a: { label: 'LEFT', dx: -1, dy: 0, dir2048: 'left' },
    west: { label: 'LEFT', dx: -1, dy: 0, dir2048: 'left' },
    right: { label: 'RIGHT', dx: 1, dy: 0, dir2048: 'right' },
    r: { label: 'RIGHT', dx: 1, dy: 0, dir2048: 'right' },
    east: { label: 'RIGHT', dx: 1, dy: 0, dir2048: 'right' },
  };

  const steps: ParsedDirStep[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok in dirLookup) {
      let count = 1;
      const nextTok = tokens[i + 1];
      if (nextTok && /^x?\d+$/.test(nextTok)) {
        count = Math.max(1, Math.min(20, Number(nextTok.replace(/^x/, ''))));
        i += 1;
      }
      steps.push({ ...dirLookup[tok], count });
      continue;
    }

    const m = tok.match(/^(up|down|left|right|north|south|east|west|[udlrwas])x?(\d+)$/);
    if (m && m[1] in dirLookup) {
      const count = Math.max(1, Math.min(20, Number(m[2])));
      steps.push({ ...dirLookup[m[1]], count });
      continue;
    }

    return null;
  }

  return steps.length > 0 ? steps : null;
}

function renderSnakeBoard(
  body: Array<[number, number]>,
  food: [number, number],
  grid: number,
  snackIcon = '🍎'
): string {
  const size = Math.min(Math.max(grid, 12), 16);
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      if (body[0][0] === x && body[0][1] === y) line += '🐲';
      else if (body.some(([bx, by], i) => i > 0 && bx === x && by === y)) line += '🟩';
      else if (food[0] === x && food[1] === y) line += snackIcon;
      else line += '⬛';
    }
    rows.push(line);
  }
  return rows.join('\n');
}

function scrambleWord(word: string): string {
  const letters = word.split('');
  for (let i = letters.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [letters[i], letters[j]] = [letters[j], letters[i]];
  }
  const joined = letters.join(' ');
  return joined.replace(/\s+/g, '') === word && letters.length > 2
    ? [...letters.slice(1), letters[0]].join(' ')
    : joined;
}

function renderCrosswordBoard(puzzle: CrosswordPuzzle, solvedAcross: boolean, solvedDown: boolean): string {
  const maxR = Math.max(puzzle.across.row + 1, puzzle.down.row + puzzle.down.word.length);
  const maxC = Math.max(puzzle.across.col + puzzle.across.word.length, puzzle.down.col + 1);
  const grid: string[][] = Array.from({ length: maxR }, () => Array(maxC).fill('⬛'));

  for (let i = 0; i < puzzle.across.word.length; i++) {
    const r = puzzle.across.row;
    const c = puzzle.across.col + i;
    grid[r][c] = solvedAcross ? `*${puzzle.across.word[i]}*` : '🟦';
  }
  for (let i = 0; i < puzzle.down.word.length; i++) {
    const r = puzzle.down.row + i;
    const c = puzzle.down.col;
    const revealed = solvedDown || (solvedAcross && r === puzzle.across.row && c >= puzzle.across.col && c < puzzle.across.col + puzzle.across.word.length);
    const ch = puzzle.down.word[i];
    if (revealed) grid[r][c] = `*${ch}*`;
    else if (r === puzzle.across.row) grid[r][c] = '🟨';
    else grid[r][c] = '🟪';
  }
  return grid.map((row) => row.join(' ')).join('\n');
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
  const div = Array(size).fill('━━━').join('╋');
  for (let r = 0; r < size; r++) {
    const cols: string[] = [];
    for (let c = 0; c < size; c++) {
      const v = grid[r * size + c];
      const badge = tile2048Badge(v);
      cols.push(v >= 16 ? ` ${badge}*${v}* ` : ` ${badge} `);
    }
    rows.push(cols.join('┃'));
    if (r < size - 1) rows.push(div);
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
      return c.matched ? ` ${c.val} ` : `🃏${emojiNum(slot)}`;
    });
    rows.push(row.join(' ┃ '));
  }
  return rows.join('\n━━━━━━━━━━━━━━━━━━━━\n');
}

function buildMinerShaftGrid(
  size: number,
  bombs: number
): { grid: Array<'rock' | 'gold' | 'diamond' | 'bomb' | 'empty'>; dug: boolean[] } {
  const total = size * size;
  const grid: Array<'rock' | 'gold' | 'diamond' | 'bomb' | 'empty'> = Array(total).fill('rock');
  const dug = Array(total).fill(false);
  grid[0] = 'empty';
  dug[0] = true;

  const candidates = Array.from({ length: total - 1 }, (_, i) => i + 1);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  let ptr = 0;
  const bombCount = Math.min(bombs, Math.floor(total * 0.28));
  for (let i = 0; i < bombCount && ptr < candidates.length; i++, ptr++) {
    grid[candidates[ptr]] = 'bomb';
  }
  const diamondCount = Math.max(2, Math.floor(size / 2));
  for (let i = 0; i < diamondCount && ptr < candidates.length; i++, ptr++) {
    grid[candidates[ptr]] = 'diamond';
  }
  const goldCount = Math.max(7, Math.floor(total * 0.35));
  for (let i = 0; i < goldCount && ptr < candidates.length; i++, ptr++) {
    grid[candidates[ptr]] = 'gold';
  }

  return { grid, dug };
}

function getMinerRadar(session: ChatSessionState): { gems: number; bombs: number } {
  const size = session.minerSize || 6;
  const [px, py] = session.minerPos || [0, 0];
  const grid = session.minerGrid || [];
  const dug = session.minerDug || [];
  let gems = 0;
  let bombs = 0;
  const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  for (const [dx, dy] of dirs) {
    const nx = px + dx;
    const ny = py + dy;
    if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
    const idx = ny * size + nx;
    if (dug[idx]) continue;
    if (grid[idx] === 'gold' || grid[idx] === 'diamond') gems += 1;
    else if (grid[idx] === 'bomb') bombs += 1;
  }
  return { gems, bombs };
}

function renderMinerBoard(session: ChatSessionState, revealAll = false): string {
  const size = session.minerSize || 6;
  const [px, py] = session.minerPos || [0, 0];
  const grid = session.minerGrid || [];
  const dug = session.minerDug || [];
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    let rowStr = '';
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      if (px === c && py === r) {
        rowStr += '👷';
      } else if (dug[idx]) {
        rowStr += '⬛';
      } else if (revealAll) {
        const cell = grid[idx];
        rowStr += cell === 'diamond' ? '💎' : cell === 'gold' ? '🪙' : cell === 'bomb' ? '💣' : '🪨';
      } else {
        rowStr += '🪨';
      }
    }
    rows.push(rowStr);
  }
  return rows.join('\n');
}

function makeAircraftSkyRow(lanes: number, difficulty: GameLevel): Array<'empty' | 'drone' | 'bomber' | 'star'> {
  const row: Array<'empty' | 'drone' | 'bomber' | 'star'> = Array(lanes).fill('empty');
  const enemyTarget = difficulty === 'Hard' ? 3 : difficulty === 'Mid' ? 2 : 1;
  const count = enemyTarget + (Math.random() < 0.45 ? 1 : 0);
  const cols = Array.from({ length: lanes }, (_, i) => i).sort(() => Math.random() - 0.5);
  for (let i = 0; i < Math.min(count, lanes - 1); i++) {
    const bomberChance = difficulty === 'Hard' ? 0.38 : difficulty === 'Mid' ? 0.25 : 0.12;
    row[cols[i]] = Math.random() < bomberChance ? 'bomber' : 'drone';
  }
  if (Math.random() < 0.26) {
    const starCol = cols[Math.min(count, lanes - 1)];
    if (starCol !== undefined) row[starCol] = 'star';
  }
  return row;
}

function renderAircraftBoard(session: ChatSessionState, laserCol?: number): string {
  const lanes = session.airLanes || 7;
  const rows = session.airRows || [];
  const jetCol = session.airJetCol ?? Math.floor(lanes / 2);
  const header = Array.from({ length: lanes }, (_, i) => emojiNum(i + 1)).join('');
  const lines: string[] = [header];
  for (let r = 0; r < rows.length; r++) {
    let rowStr = '';
    for (let c = 0; c < lanes; c++) {
      const cell = rows[r][c];
      if (cell === 'drone') rowStr += '👾';
      else if (cell === 'bomber') rowStr += '🛸';
      else if (cell === 'star') rowStr += '⭐';
      else if (laserCol === c) rowStr += '⚡';
      else rowStr += '🌌';
    }
    lines.push(rowStr);
  }
  let jetRow = '';
  for (let c = 0; c < lanes; c++) {
    jetRow += c === jetCol ? '✈️' : '🌌';
  }
  lines.push(jetRow);
  return lines.join('\n');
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
  const q = query.trim().toLowerCase().replace(/^#/, '');
  if (!q) return null;
  const norm = q.replace(/[\s_-]+/g, '');
  const fuzzyAliases: Record<string, string> = {
    snak: 'snake-classic',
    serpent: 'snake-classic',
    viper: 'snake-turbo',
    python: 'snake-wide',
    tiktak: 'ttt-classic',
    tictac: 'ttt-classic',
    xo: 'ttt-classic',
    footbal: 'football-striker',
    soccer: 'football-striker',
    penalty: 'football-striker',
    casno: 'dice-casino',
    dice: 'dice-casino',
    cross: 'wordcross-world',
    crossword: 'wordcross-world',
    spell: 'spelling-world',
    speling: 'spelling-world',
    mine: 'mine-classic',
    minesweeper: 'mine-classic',
    miner: 'miner-gold',
    goldminer: 'miner-gold',
    goldrush: 'miner-gold',
    aircraft: 'aircraft-ace',
    jet: 'aircraft-ace',
    plane: 'aircraft-ace',
    airplane: 'aircraft-ace',
    aeroplane: 'aircraft-ace',
    fighter: 'aircraft-ace',
    skystriker: 'aircraft-ace',
    word: 'wordle-classic',
    hang: 'hang-classic',
    quiz: 'trivia-general',
  };
  if (fuzzyAliases[norm]) {
    const aliased = GAMES_CATALOG.find((g) => g.slug === fuzzyAliases[norm]);
    if (aliased) return aliased;
  }
  return (
    GAMES_CATALOG.find(
      (g) =>
        g.slug === q ||
        String(g.id) === q ||
        g.title.toLowerCase() === q ||
        g.slug.replace(/[\s_-]+/g, '') === norm
    ) ||
    GAMES_CATALOG.find(
      (g) =>
        g.slug.includes(q) ||
        g.title.toLowerCase().includes(q) ||
        g.slug.replace(/[\s_-]+/g, '').includes(norm) ||
        g.title.toLowerCase().replace(/[\s_-]+/g, '').includes(norm) ||
        g.engine.includes(norm)
    ) ||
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

function armTurnTimeout(session: ChatSessionState, prefix: string): void {
  if (session.turnTimer) {
    clearTimeout(session.turnTimer);
    session.turnTimer = null;
  }
  if (session.status !== 'playing') {
    session.turnExpiresAt = null;
    return;
  }
  session.turnExpiresAt = Date.now() + TURN_TIMEOUT_MS;
  const { chatId, roomId } = session;

  session.turnTimer = setTimeout(() => {
    const cur = chatSessions.get(chatId);
    if (!cur || cur.roomId !== roomId || cur.status !== 'playing') return;

    cur.turnTimeoutsCount = (cur.turnTimeoutsCount || 0) + 1;

    // Auto-advance round-based games if rounds remain
    if (cur.engine === 'spelling' && (cur.spellingRound ?? 1) < (cur.spellingMaxRounds ?? 5)) {
      cur.spellingRound = (cur.spellingRound ?? 1) + 1;
      const words = getWordsForLanguage(cur.spellingLang || 'world');
      cur.spellingEntry = words[Math.floor(Math.random() * words.length)];
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *90s Quick-Play Time Up!* Skipped to Round ${cur.spellingRound}/${cur.spellingMaxRounds}\n🌐 *${cur.spellingEntry.language}*\n🔤 *Letters:* \`${scrambleWord(cur.spellingEntry.word)}\`\n💡 *Hint:* ${cur.spellingEntry.hint}`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    if (cur.engine === 'football' && (cur.footballRound ?? 1) < (cur.footballMaxRounds ?? 5)) {
      cur.footballRound = (cur.footballRound ?? 1) + 1;
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *90s Shot Clock Expired!* Keeper takes the ball!\n⚽ Kick *${cur.footballRound}/${cur.footballMaxRounds}* — Reply *1-5* right now!`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    if (cur.engine === 'trivia' && (cur.triviaIdx ?? 0) + 1 < (cur.triviaQuestions?.length || 1)) {
      cur.triviaIdx = (cur.triviaIdx ?? 0) + 1;
      const nextQ = cur.triviaQuestions![cur.triviaIdx];
      const opts = nextQ.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n');
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *90s Time Up!* Moving to Question ${cur.triviaIdx + 1}/${cur.triviaQuestions!.length}:\n${nextQ.q}\n\n${opts}`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    if (cur.mode === 'multiplayer' && cur.players.length >= 2 && cur.turnTimeoutsCount < 3) {
      cur.turnIndex = (cur.turnIndex + 1) % cur.players.length;
      const nextP = cur.players[cur.turnIndex];
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *90s Turn Timeout!* Next turn: ${nextP.symbol} *${nextP.name}*`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    // Close idle session cleanly after timeout
    const lb = cur.mode === 'multiplayer' && cur.players.length > 0 ? `\n\n🏆 *Standings:*\n${formatLeaderboard(cur.players)}` : '';
    const endMsg = `⏱️ *90s Quick-Play Time Up!* Match *${cur.title}* ended.${lb}\n\nPlay again: \`${prefix}start ${cur.slug}\``;
    endChatSession(chatId);
    notifyChatAndClients(chatId, endMsg);
  }, TURN_TIMEOUT_MS);
}

function buildSetupTabMessage(session: ChatSessionState, prefix: string): string {
  const diffStr = levelBadge(session.difficulty);
  const modeStr = session.mode === 'multiplayer' ? '👥 *MULTI-USER*' : '👤 *SOLO VS BOT*';
  const roster = session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ');
  const extraLines: string[] = [];
  if (session.engine === 'snake') {
    const g = session.setupGridOverride || Math.max(12, Number(session.gameDef?.variantConfig?.grid || 12));
    const wrap = session.setupWrapOverride ?? Boolean(session.gameDef?.variantConfig?.wrap);
    extraLines.push(`📐 *Grid:* *${g}×${g}* · *Walls:* ${wrap ? 'Portal Wrap' : 'Solid Walls'}`);
    extraLines.push(`   _(Change with \`grid 14\` or \`wrap on|off\`)_`);
  }
  if (session.engine === 'spelling' || session.engine === 'wordcross') {
    extraLines.push(`🌐 *Language Pack:* *${(session.langOverride || String(session.gameDef?.variantConfig?.lang || 'world')).toUpperCase()}*`);
  }

  const body = `⚙️ *PRE-GAME SETUP & MULTI-USER LOBBY*
🏆 *Game:* *${session.title}* (${session.gameDef?.generated ? 'AUTO-GENERATED' : `#${session.gameDef?.id || 1}`})
🎚️ *Level:* ${diffStr}  _(Reply \`easy\`, \`mid\`, or \`hard\`)_
🕹️ *Mode:* ${modeStr}  _(Reply \`solo\` or \`mp\`)_
👥 *Players (${session.players.length}):* ${roster}
   _(Friends can reply \`enter\` to join, or \`add Alice, Bob\`)_${extraLines.length ? `\n${extraLines.join('\n')}` : ''}`;

  const footer = `⏭️ Reply *\`skip\`* (or *\`play\`* / *\`go\`*) to start immediately!\n🎲 Or send \`${prefix}random\` · \`${prefix}autogen\` · \`${prefix}stop\``;
  return formatWhatsAppTabCard(session.title, `${diffStr} · *SETUP TAB*`, body, footer);
}

function buildPlayingBoardMessage(session: ChatSessionState, prefix: string): string {
  const isMp = session.mode === 'multiplayer';
  const roster = isMp
    ? `\n👥 *Players (${session.players.length}):* ${session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ')}`
    : '';
  const diffStr = levelBadge(session.difficulty);
  const sub = `${diffStr} · ${isMp ? '👥 *MULTI-USER*' : '👤 *SOLO*'} · ⏱️ *90s Clock*`;

  if (session.engine === 'tictactoe') {
    const size = session.tttSize!;
    const current = session.players[session.turnIndex] || session.players[0];
    const body = `${roster ? `${roster}\n` : ''}${
      isMp ? `👉 *Turn:* ${current.symbol} *${current.name}*` : '❌ *YOU*  🆚  ⭕ *BOT*'
    }\n\n${renderTttBoard(session.tttBoard!, size)}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply a square (*1–${size * size}*) or \`${prefix}stop\``);
  }

  if (session.engine === 'wordle') {
    const blanks = Array(session.wordleLen || 5).fill('⬜').join('  ');
    const body = `${roster ? `${roster}\n` : ''}Guess the hidden *${session.wordleLen}-letter* word!\n\n${blanks}\n\n🟩 Exact · 🟨 Wrong Spot · ⬛ Miss`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply directly with a *${session.wordleLen}-letter* word!`);
  }

  if (session.engine === 'trivia') {
    const first = session.triviaQuestions![session.triviaIdx || 0];
    const opts = first.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n\n');
    const body = `${roster ? `${roster}\n` : ''}🧠 *QUESTION 1/${session.triviaQuestions!.length}:*\n*${first.q}*\n\n${opts}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply *1–4*!`);
  }

  if (session.engine === 'math') {
    const q = makeMathQ(session.mathMode || 'arithmetic');
    session.mathAnswer = q.answer;
    const body = `${roster ? `${roster}\n` : ''}⚡ *ROUND 1/${session.mathMaxRounds}:*\n\n${q.prompt}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply with the numeric answer!`);
  }

  if (session.engine === 'hangman') {
    const word = session.hangWord!;
    const masked = word.split('').map(() => '⬜').join('  ');
    const hearts = '❤️'.repeat(Math.max(1, session.hangLives || 6));
    const body = `${roster ? `${roster}\n` : ''}${hearts} *(${session.hangLives} lives)*\n\n*${masked}*\n_(${word.length} letters)_`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply a single letter *A–Z*!`);
  }

  if (session.engine === 'rps') {
    const slug = String(session.gameDef?.variantConfig?.mode || 'classic');
    const ruleSet = RPS_SETS[slug] || RPS_SETS.classic;
    const list = ruleSet.moves.map((m, i) => `${emojiNum(i + 1)}  ${ruleSet.emojis[m] || '🎯'}  *${m.toUpperCase()}*`).join('\n\n');
    const body = `${roster ? `${roster}\n` : ''}⚔️ *FIRST TO ${session.rpsTarget} WINS!*\n\n${list}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply with move name or number!`);
  }

  if (session.engine === 'snake') {
    const icon = session.snakeSnackIcon || '🍎';
    const grid = session.snakeGrid || 14;
    const body = `${roster ? `${roster}\n` : ''}🐲 Head · 🟩 Body · ${icon} Food\n🏆 *SCORE: ${session.snakeScore}* · 📐 *${grid}×${grid}* · ${session.snakeWrap ? '🌀 Wrap' : '🧱 Walls'}\n\n${renderSnakeBoard(session.snakeBody!, session.snakeFood!, grid, icon)}`;
    return formatWhatsAppTabCard(
      session.title,
      sub,
      body,
      `Move single OR multi-step:\n\`up\`, \`up×3\`, \`down×4\`, \`left×2\`, \`right×5\`, or \`up×2 right×3\``
    );
  }

  if (session.engine === 'football') {
    const zones = FOOTBALL_ZONES.map((z, i) => `${emojiNum(i + 1)}  *${z.toUpperCase()}*`).join('\n');
    const pitch = `┏━━ 🥅 *GOAL POST* ━━┓\n┃ [1️⃣]   [2️⃣]   [3️⃣] ┃\n┃     [4️⃣]   [5️⃣]    ┃\n┗━━━━━━━━━━━━━━━━━━━┛\n🟩🟩🟩🟩🟩⚽🟩🟩🟩🟩🟩`;
    const body = `${roster ? `${roster}\n` : ''}⚽ *KICK 1/${session.footballMaxRounds}* · 🏆 *GOALS: 0*\n\n${pitch}\n\n${zones}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply *1–5* (or \`left\`, \`center\`, \`right\`) to shoot!`);
  }

  if (session.engine === 'dicecasino') {
    const body = `${roster ? `${roster}\n` : ''}💰 *BANKROLL:* *${session.casinoChips} CHIPS*\n🎲 [ ❓ ]   +   🎲 [ ❓ ]\n\n1️⃣  *LOW* (Sum 2–6 · 2x)\n2️⃣  *LUCKY 7* (Sum 7 · 4x)\n3️⃣  *HIGH* (Sum 8–12 · 2x)\n4️⃣  *DOUBLES* (Same faces · 5x)`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply \`low\`, \`7\`, \`high\`, or \`doubles\` (e.g. \`high 100\`)`);
  }

  if (session.engine === 'wordcross') {
    const puz = session.crossPuzzle!;
    const body = `${roster ? `${roster}\n` : ''}🌐 *Pack:* *${puz.language}*\n\n${renderCrosswordBoard(puz, Boolean(session.crossSolvedAcross), Boolean(session.crossSolvedDown))}\n\n➡️ *ACROSS:* ${puz.across.clue}\n⬇️ *DOWN:* ${puz.down.clue}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply either word (or \`across WORD\` / \`down WORD\`)`);
  }

  if (session.engine === 'spelling') {
    const entry = session.spellingEntry!;
    const body = `${roster ? `${roster}\n` : ''}🌐 *${entry.language}* · *Round ${session.spellingRound}/${session.spellingMaxRounds}*\n\n🔤 *Letters:* \`${scrambleWord(entry.word)}\`\n💡 *Clue:* ${entry.hint}\n📏 *Length:* *${entry.word.length} letters*`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply with the correctly spelled word!`);
  }

  if (session.engine === '2048') {
    const body = `${roster ? `${roster}\n` : ''}🎯 *Target:* *${session.target2048}* · *Score: ${session.score2048}*\n\n${render2048(session.grid2048!, session.size2048!)}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply \`up\`, \`down\`, \`left\`, \`right\` (or \`up×2\`, \`left×3\`)`);
  }

  if (session.engine === 'minesweeper') {
    const body = `${roster ? `${roster}\n` : ''}Grid *${session.mineSize}×${session.mineSize}* · *${session.mineCount} Mines*\n\n${renderMineBoard(session.mineCells || null, session.mineSize!)}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply \`row col\` (e.g. \`2 3\`) or \`f 2 3\` to 🚩 flag`);
  }

  if (session.engine === 'memory') {
    const body = `${roster ? `${roster}\n` : ''}Match all card pairs!\n\n${renderMemoryBoard(session.memCards!)}`;
    return formatWhatsAppTabCard(session.title, sub, body, `Reply two slot numbers (e.g. \`1 4\`) to flip!`);
  }

  if (session.engine === 'simon') {
    const padEmojis = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];
    const seqDisplay = session.simonSeq!.map((d) => `${padEmojis[(d - 1) % padEmojis.length]}${emojiNum(d)}`).join(' ');
    const body = `${roster ? `${roster}\n` : ''}*Sequence:* ${seqDisplay}`;
    return formatWhatsAppTabCard(
      session.title,
      sub,
      body,
      `Reply digits ${session.simonReverse ? 'in *REVERSE*' : 'in order'} (e.g. \`${(session.simonReverse ? [...session.simonSeq!].reverse() : session.simonSeq!).join('')}\`)`
    );
  }

  if (session.engine === 'wcg') {
    return formatWhatsAppTabCard(
      'Word Chain Game',
      sub,
      `${roster ? `${roster}\n` : ''}Starting word: *BOT* ➜ Reply any word starting with *T*!`,
      `Send \`${prefix}stop\` anytime to end`
    );
  }

  if (session.engine === 'guess') {
    return formatWhatsAppTabCard(
      'Number Guess (1-100)',
      sub,
      `${roster ? `${roster}\n` : ''}I picked a secret number from *1 to 100*!`,
      `Reply directly with your guess`
    );
  }

  if (session.engine === 'miner') {
    const radar = getMinerRadar(session);
    const hearts = '❤️'.repeat(Math.max(1, session.minerLives || 3));
    const body = `${roster ? `${roster}\n` : ''}🪙 *GOLD:* *${session.minerScore}/${session.minerTarget}* · ${hearts}\n📡 *Nearby Radar:* 💎/🪙 *×${radar.gems}* · 💣 *×${radar.bombs}*\n\n${renderMinerBoard(session)}`;
    return formatWhatsAppTabCard(
      session.title,
      sub,
      body,
      `Dig with \`up\`, \`down\`, \`left\`, \`right\` (or \`right×2\`, \`down×3\`, \`w/a/s/d\`)`
    );
  }

  if (session.engine === 'aircraft') {
    const shields = '🛡️'.repeat(Math.max(1, session.airShields || 3));
    const body = `${roster ? `${roster}\n` : ''}✈️ *WAVE ${session.airWave}* (${session.airWavesLeft} left) · 🏆 *SCORE: ${session.airScore}* · ${shields}\n👾 Drone (+40) · 🛸 Bomber (+70) · ⭐ Shield (+50)\n\n${renderAircraftBoard(session)}`;
    return formatWhatsAppTabCard(
      session.title,
      sub,
      body,
      `Reply \`fire\`, \`left\`, \`right\`, or lane \`1–${session.airLanes}\` (e.g. \`3 fire\`)!`
    );
  }

  return formatWhatsAppTabCard(session.title, sub, `${roster ? `${roster}\n` : ''}${session.reactPrompt}`, `Send \`${prefix}stop\` anytime to end`);
}

function applyEngineConfigToSession(session: ChatSessionState): void {
  const baseCfg = session.gameDef?.variantConfig || {};
  const cfg = applyDifficultyToConfig(
    session.gameDef?.engine || 'tictactoe',
    baseCfg,
    session.difficulty
  );

  if (session.setupGridOverride !== undefined) {
    cfg.grid = session.setupGridOverride;
    cfg.size = session.setupGridOverride;
  }
  if (session.setupWrapOverride !== undefined) {
    cfg.wrap = session.setupWrapOverride;
  }

  const engine = session.engine;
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
    const g = Math.max(12, Math.min(16, Number(cfg.grid || 14)));
    session.snakeGrid = g;
    session.snakeWrap = Boolean(cfg.wrap);
    const midY = Math.floor(g / 2);
    session.snakeBody = [[4, midY], [3, midY], [2, midY]];
    session.snakeFood = [Math.min(g - 2, 9), Math.max(1, midY - 2)];
    session.snakeScore = 0;
    session.snakeSnackMode = Boolean(cfg.snackMode);
    session.snakeSnackIcon = cfg.snackMode
      ? SNACK_ICONS[Math.floor(Math.random() * SNACK_ICONS.length)]
      : '🍎';
  } else if (engine === 'football') {
    session.footballGoals = 0;
    session.footballSaves = 0;
    session.footballRound = 1;
    session.footballMaxRounds = Number(cfg.rounds || 5);
    session.footballKeeperSkill = Number(cfg.keeperSkill || 0.5);
  } else if (engine === 'dicecasino') {
    session.casinoChips = Number(cfg.startChips || 500);
    session.casinoMinBet = Number(cfg.minBet || 50);
    session.casinoLastRoll = [3, 4];
  } else if (engine === 'wordcross') {
    const lang = session.langOverride || String(cfg.lang || 'world');
    session.crossPuzzle = pickCrosswordForLanguage(lang);
    session.crossSolvedAcross = false;
    session.crossSolvedDown = false;
    session.crossScore = 0;
  } else if (engine === 'spelling') {
    const lang = session.langOverride || String(cfg.lang || 'world');
    const bank = getWordsForLanguage(lang);
    session.spellingLang = lang;
    session.spellingEntry = bank[Math.floor(Math.random() * bank.length)];
    session.spellingRound = 1;
    session.spellingMaxRounds = 5;
    session.spellingScore = 0;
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
  } else if (engine === 'miner') {
    const size = Math.min(7, Math.max(5, Number(cfg.size || 6)));
    const bombs = Number(cfg.bombs || 5);
    const target = Number(cfg.target || 200);
    const shaft = buildMinerShaftGrid(size, bombs);
    session.minerSize = size;
    session.minerGrid = shaft.grid;
    session.minerDug = shaft.dug;
    session.minerPos = [0, 0];
    session.minerScore = 0;
    session.minerLives = session.difficulty === 'Easy' ? 4 : session.difficulty === 'Hard' ? 2 : 3;
    session.minerTarget = target;
  } else if (engine === 'aircraft') {
    const lanes = Math.min(7, Math.max(5, Number(cfg.lanes || 7)));
    const waves = Number(cfg.waves || 10);
    const shields = Number(cfg.shields || 3);
    const sky: Array<Array<'empty' | 'drone' | 'bomber' | 'star'>> = [];
    for (let r = 0; r < 6; r++) {
      sky.push(r < 2 ? makeAircraftSkyRow(lanes, session.difficulty) : Array(lanes).fill('empty'));
    }
    session.airLanes = lanes;
    session.airJetCol = Math.floor(lanes / 2);
    session.airWavesLeft = waves;
    session.airWave = 1;
    session.airShields = shields;
    session.airScore = 0;
    session.airRows = sky;
  }
}

function initializeGameState(
  chatId: string,
  game: GameDefinition | null,
  customEngine: 'wcg' | 'guess' | null,
  mode: 'solo' | 'multiplayer',
  status: 'setup' | 'lobby' | 'playing',
  hostId: string,
  hostName: string,
  langOverride?: string,
  difficultyOverride?: GameLevel
): ChatSessionState {
  const existing = chatSessions.get(chatId);
  if (existing) clearSessionTimers(existing);

  const engine = game ? game.engine : customEngine!;
  const title = game ? game.title : customEngine === 'wcg' ? 'Word Chain Game' : 'Number Guess (1-100)';
  const slug = game ? game.slug : customEngine!;
  const difficulty: GameLevel = difficultyOverride || (game ? normalizeGameLevel(game.difficulty) : 'Mid');

  const session: ChatSessionState = {
    roomId: `${chatId}-${Date.now().toString(36)}`,
    chatId,
    engine,
    gameDef: game,
    title,
    slug,
    difficulty,
    mode,
    status,
    hostId,
    hostName,
    players: [{ id: hostId, name: hostName, score: 0, symbol: PLAYER_SYMBOLS[0] }],
    turnIndex: 0,
    expiresAt: status === 'lobby' ? Date.now() + 40_000 : null,
    lobbyTimer: null,
    turnTimer: null,
    turnExpiresAt: null,
    turnTimeoutsCount: 0,
    rpsRoundChoices: {},
    langOverride,
  };

  applyEngineConfigToSession(session);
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
  applyEngineConfigToSession(session);
  session.status = 'playing';
  session.expiresAt = null;
  const boardMsg = buildPlayingBoardMessage(session, prefix);
  armTurnTimeout(session, prefix);
  session.lastMessage = `🚀 *MATCH STARTED!*\n\n${boardMsg}`;
  return session.lastMessage;
}

function openMultiplayerLobby(chatId: string, session: ChatSessionState, prefix: string): string {
  session.mode = 'multiplayer';
  session.status = 'lobby';
  session.expiresAt = Date.now() + 40_000;
  if (session.lobbyTimer) clearTimeout(session.lobbyTimer);
  session.lobbyTimer = setTimeout(() => {
    const current = chatSessions.get(chatId);
    if (!current || current.roomId !== session.roomId || current.status !== 'lobby') return;
    const msg = launchLobbyNow(chatId, prefix);
    notifyChatAndClients(chatId, msg, current);
  }, 40_000);

  const roster = session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ');
  const openMsg = formatWhatsAppTabCard(
    session.title,
    `${levelBadge(session.difficulty)} · 👥 *MULTI-USER LOBBY OPEN*`,
    `👑 *Host:* *${session.hostName}*\n👥 *Players Joined (${session.players.length} / ♾️):* ${roster}\n⏳ *Countdown:* *40 seconds* · *Turn Timer:* *30s*\n\n👉 *Friends: reply \`enter\` or \`${prefix}enter\` to join right now!*`,
    `Host can reply \`${prefix}go\` (or \`go\`) to start immediately!`
  );
  session.lastMessage = openMsg;
  return openMsg;
}

function startGameSession(
  chatId: string,
  game: GameDefinition | null,
  customEngine: 'wcg' | 'guess' | null,
  prefix: string,
  multiplayer: boolean,
  senderId: string,
  senderName: string,
  langOverride?: string,
  options?: { difficulty?: GameLevel; skipSetup?: boolean }
): string {
  const mode = multiplayer ? 'multiplayer' : 'solo';
  const skipSetup = Boolean(options?.skipSetup);
  const initialStatus: 'setup' | 'lobby' | 'playing' = skipSetup
    ? multiplayer
      ? 'lobby'
      : 'playing'
    : 'setup';

  const session = initializeGameState(
    chatId,
    game,
    customEngine,
    mode,
    initialStatus,
    senderId,
    senderName,
    langOverride,
    options?.difficulty
  );

  if (initialStatus === 'setup') {
    const setupMsg = buildSetupTabMessage(session, prefix);
    session.lastMessage = setupMsg;
    notifyChatAndClients(chatId, '', session);
    return setupMsg;
  }

  if (!multiplayer) {
    const msg = buildPlayingBoardMessage(session, prefix);
    armTurnTimeout(session, prefix);
    session.lastMessage = msg;
    notifyChatAndClients(chatId, '', session);
    return msg;
  }

  const openMsg = openMultiplayerLobby(chatId, session, prefix);
  notifyChatAndClients(chatId, '', session);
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
    const lb = session.mode === 'multiplayer' && session.players.length > 0 ? `\n\n🏆 *Final Standings:*\n${formatLeaderboard(session.players)}` : '';
    endChatSession(chatId);
    return `🛑 Ended *${session.title}*.${lb}\n\nSend \`${prefix}start\`, \`${prefix}random\`, or \`${prefix}autogen\` to play again.`;
  }

  // Pre-Game Setup Phase (parses combined inputs like "easy mp", "hard multi skip", "grid 14 wrap on")
  if (session.status === 'setup') {
    const tokens = lower.split(/\s+/).filter(Boolean);
    let updatedSomething = false;
    let shouldOpenLobby = false;
    let shouldSkipOrPlay = false;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const lv = parseGameLevelInput(tok);
      if (lv) {
        session.difficulty = lv;
        updatedSomething = true;
        continue;
      }
      if (tok === 'solo' || tok === 'single') {
        session.mode = 'solo';
        updatedSomething = true;
        continue;
      }
      if (tok === 'mp' || tok === 'multi' || tok === 'multiplayer' || tok === 'multiuser') {
        session.mode = 'multiplayer';
        updatedSomething = true;
        continue;
      }
      if (tok === 'lobby') {
        shouldOpenLobby = true;
        updatedSomething = true;
        continue;
      }
      if (tok === 'enter' || tok === 'join') {
        session.mode = 'multiplayer';
        ensurePlayerInSession(session, senderId, senderName);
        updatedSomething = true;
        continue;
      }
      if (tok === 'grid' && tokens[i + 1] && /^\d+$/.test(tokens[i + 1])) {
        session.setupGridOverride = Math.max(8, Math.min(16, Number(tokens[i + 1])));
        i += 1;
        updatedSomething = true;
        continue;
      }
      if (tok === 'wrap' && tokens[i + 1] && /^(on|off)$/.test(tokens[i + 1])) {
        session.setupWrapOverride = tokens[i + 1] === 'on';
        i += 1;
        updatedSomething = true;
        continue;
      }
      if (tok === 'skip' || tok === 'go' || tok === 'play' || tok === 'begin' || tok === 'start') {
        shouldSkipOrPlay = true;
        updatedSomething = true;
        continue;
      }
    }

    const addPlayersMatch = trimmed.match(/\b(?:add|players)\s+([^.!?\n]+)/i);
    if (addPlayersMatch) {
      session.mode = 'multiplayer';
      const cleanedAdd = addPlayersMatch[1].replace(/\b(skip|play|go|easy|mid|hard|solo|mp)\b/gi, '');
      const names = cleanedAdd.split(/[,|&]+/).map((s) => s.trim()).filter(Boolean);
      for (const n of names.slice(0, 12)) {
        ensurePlayerInSession(session, `setup-${n.toLowerCase()}`, n);
      }
      updatedSomething = true;
    }

    if (!updatedSomething) return null;

    applyEngineConfigToSession(session);

    if (shouldOpenLobby) {
      const msg = openMultiplayerLobby(chatId, session, prefix);
      notifyChatAndClients(chatId, '', session);
      return msg;
    }

    if (shouldSkipOrPlay) {
      if (session.mode === 'multiplayer' && session.players.length < 2 && !tokens.includes('skip')) {
        const msg = openMultiplayerLobby(chatId, session, prefix);
        notifyChatAndClients(chatId, '', session);
        return msg;
      }
      const msg = launchLobbyNow(chatId, prefix);
      notifyChatAndClients(chatId, '', session);
      return msg;
    }

    const msg = buildSetupTabMessage(session, prefix);
    session.lastMessage = msg;
    notifyChatAndClients(chatId, '', session);
    return msg;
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
    if (lower === 'go' || lower === 'begin' || lower === 'skip' || lower === 'play') {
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

  const reply = processEngineMove(chatId, session, actor, trimmed, lower, prefix);
  if (reply && chatSessions.has(chatId)) {
    const cur = chatSessions.get(chatId)!;
    cur.turnTimeoutsCount = 0;
    armTurnTimeout(cur, prefix);
  }
  return reply;
}

function processEngineMove(
  chatId: string,
  session: ChatSessionState,
  actor: MultiplayerPlayer,
  trimmed: string,
  lower: string,
  prefix: string
): string | null {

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
        endChatSession(chatId);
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
      return `${renderTttBoard(board, size)}\n\n${expected.symbol} *${expected.name}* played *${pos + 1}*.\n👉 Next turn: ${nextP.symbol} *${nextP.name}* (⏱️ 30s)`;
    }

    // Solo vs Bot (or single-player fallback)
    board[pos] = '❌';
    let raw = evaluateTtt(board, size, winLen);
    if (raw) {
      endChatSession(chatId);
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
      endChatSession(chatId);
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
      endChatSession(chatId);
      return `${session.wordleHistory!.join('\n')}\n\n🎉 *${actor.name}* solved *${target}* in ${tries}/6!${lb}`;
    }
    if (session.wordleHistory!.length >= 6) {
      endChatSession(chatId);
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
      endChatSession(chatId);
      return `${feedback}\n\n🎉 *Quiz Finished!*${lb}`;
    }
    const nextQ = qs[session.triviaIdx];
    const opts = nextQ.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n');
    return `${feedback}\n\n🧠 *Question ${session.triviaIdx + 1}/${qs.length}:* (⏱️ 30s)\n${nextQ.q}\n\n${opts}`;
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
      endChatSession(chatId);
      return `${msg}\n\n⚡ *Math Sprint Complete!*${lb}`;
    }
    session.mathRound = (session.mathRound ?? 1) + 1;
    const nextQ = makeMathQ(session.mathMode || 'arithmetic');
    session.mathAnswer = nextQ.answer;
    return `${msg}\nRound ${session.mathRound}/${session.mathMaxRounds} (⏱️ 30s): ${nextQ.prompt}`;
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
      endChatSession(chatId);
      return `🎉 *${actor.name}* solved it! Word: *${word}*${lb}`;
    }
    if ((session.hangLives ?? 0) <= 0) {
      endChatSession(chatId);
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
        endChatSession(chatId);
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
      endChatSession(chatId);
      return `${status}\nScore: You *${pW}* - Bot *${bW}*\n\n${pW >= target ? '🏆 *Match Victory!*' : '🤖 *Bot Won the Match!*'}`;
    }
    return `${status}\nScore: You *${pW}/${target}* · Bot *${bW}/${target}*`;
  }

  if (session.engine === 'snake') {
    const steps = parseMultiStepDirections(lower);
    if (!steps) return null;

    const grid = session.snakeGrid!;
    const body = session.snakeBody!;
    let totalStepsExecuted = 0;
    let ateCount = 0;
    const moveSummary: string[] = [];

    for (const st of steps) {
      const count = Math.min(st.count, Math.max(1, 24 - totalStepsExecuted));
      if (count <= 0) break;
      moveSummary.push(count > 1 ? `${st.label}×${count}` : st.label);

      for (let stepIdx = 0; stepIdx < count; stepIdx++) {
        totalStepsExecuted += 1;
        let nx = body[0][0] + st.dx;
        let ny = body[0][1] + st.dy;
        if (session.snakeWrap) {
          nx = (nx + grid) % grid;
          ny = (ny + grid) % grid;
        } else if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) {
          const score = session.snakeScore ?? 0;
          const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
          endChatSession(chatId);
          return formatWhatsAppTabCard(
            session.title,
            `${levelBadge(session.difficulty)} · 💥 *WALL COLLISION*`,
            `💥 Hit the wall on step *${totalStepsExecuted}* (${moveSummary.join(' → ')})!\n🏆 *Final Score:* *${score}*${lb}`,
            `Play again: \`${prefix}start ${session.slug}\` or \`${prefix}random\``
          );
        }

        const food = session.snakeFood!;
        const willEat = nx === food[0] && ny === food[1];
        const bodyToCheck = willEat ? body : body.slice(0, -1);
        if (bodyToCheck.some(([bx, by]) => bx === nx && by === ny)) {
          const score = session.snakeScore ?? 0;
          const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
          endChatSession(chatId);
          return formatWhatsAppTabCard(
            session.title,
            `${levelBadge(session.difficulty)} · 💥 *TAIL COLLISION*`,
            `💥 Ran into tail on step *${totalStepsExecuted}* (${moveSummary.join(' → ')})!\n🏆 *Final Score:* *${score}*${lb}`,
            `Play again: \`${prefix}start ${session.slug}\` or \`${prefix}random\``
          );
        }

        body.unshift([nx, ny]);
        if (willEat) {
          ateCount += 1;
          session.snakeScore = (session.snakeScore ?? 0) + 10;
          actor.score += 10;
          let fx = Math.floor(Math.random() * grid);
          let fy = Math.floor(Math.random() * grid);
          for (let tries = 0; tries < 25; tries++) {
            if (!body.some(([bx, by]) => bx === fx && by === fy)) break;
            fx = Math.floor(Math.random() * grid);
            fy = Math.floor(Math.random() * grid);
          }
          session.snakeFood = [fx, fy];
          if (session.snakeSnackMode) {
            session.snakeSnackIcon = SNACK_ICONS[Math.floor(Math.random() * SNACK_ICONS.length)];
          }
        } else {
          body.pop();
        }
      }
    }

    const icon = session.snakeSnackIcon || '🍎';
    const eatNote = ateCount > 0 ? ` · 😋 *+${ateCount * 10} pts!*` : '';
    const boardBody = `${session.snakeSnackMode ? '🍔' : '🐲'} *Moved ${moveSummary.join(' → ')}* by *${actor.name}*${eatNote}\n🏆 *SCORE:* *${session.snakeScore}* · 📐 *${grid}×${grid}* · ⏱️ *90s*\n\n${renderSnakeBoard(body, session.snakeFood!, grid, icon)}`;
    return formatWhatsAppTabCard(
      session.title,
      `${levelBadge(session.difficulty)} · *ACTIVE MATCH*`,
      boardBody,
      `Reply \`up\`, \`up×3\`, \`down×4\`, \`left×2\`, \`right×5\` (or \`w/a/s/d\`)`
    );
  }

  if (session.engine === 'football') {
    const zoneWords: Record<string, number> = {
      '1': 0, topleft: 0, 'top-left': 0, tl: 0, left: 0, l: 0,
      '2': 1, topcenter: 1, 'top-center': 1, center: 1, mid: 1, c: 1,
      '3': 2, topright: 2, 'top-right': 2, tr: 2, right: 2, r: 2,
      '4': 3, bottomleft: 3, 'bottom-left': 3, bl: 3,
      '5': 4, bottomright: 4, 'bottom-right': 4, br: 4,
    };
    const zoneIdx = zoneWords[lower.replace(/\s+/g, '')];
    if (zoneIdx === undefined) return null;

    const keeperZone = Math.random() < (session.footballKeeperSkill ?? 0.5)
      ? Math.random() < 0.45 ? zoneIdx : Math.floor(Math.random() * 5)
      : Math.floor(Math.random() * 5);
    const goal = zoneIdx !== keeperZone;
    if (goal) {
      session.footballGoals = (session.footballGoals ?? 0) + 1;
      actor.score += 100;
    } else {
      session.footballSaves = (session.footballSaves ?? 0) + 1;
    }
    const round = session.footballRound ?? 1;
    const maxRounds = session.footballMaxRounds ?? 5;
    const shotLine = goal
      ? `⚽🔥 *GOAL!* *${actor.name}* fired into *${FOOTBALL_ZONES[zoneIdx]}* past the keeper diving *${FOOTBALL_ZONES[keeperZone]}*! (+100 pts)`
      : `🧤 *SAVED!* Keeper guessed *${FOOTBALL_ZONES[keeperZone]}* and blocked *${actor.name}*!`;

    if (round >= maxRounds) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      const totalGoals = session.footballGoals ?? 0;
      const totalSaves = session.footballSaves ?? 0;
      endChatSession(chatId);
      return `${shotLine}\n\n🏟️ *FULL TIME!* You: *${totalGoals}* vs Keeper: *${totalSaves}*${lb}\n\nPlay again: \`${prefix}football\``;
    }
    session.footballRound = round + 1;
    const zones = FOOTBALL_ZONES.map((z, i) => `${emojiNum(i + 1)} *${z}*`).join(' · ');
    return `${shotLine}\n\nKick *${session.footballRound}/${maxRounds}* · Goals: *${session.footballGoals}* (⏱️ 90s)\n${zones}`;
  }

  if (session.engine === 'dicecasino') {
    const parts = lower.split(/\s+/);
    const betTypeMap: Record<string, 'low' | '7' | 'high' | 'doubles'> = {
      '1': 'low', low: 'low', l: 'low', small: 'low',
      '2': '7', '7': '7', lucky7: '7', seven: '7',
      '3': 'high', high: 'high', h: 'high', big: 'high',
      '4': 'doubles', doubles: 'doubles', double: 'doubles', dbl: 'doubles',
    };
    const betType = betTypeMap[parts[0]];
    if (!betType) return null;

    const chips = session.casinoChips ?? 500;
    const minBet = session.casinoMinBet ?? 50;
    const wager = Math.min(chips, Math.max(minBet, Number(parts[1]) || minBet));
    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const sum = d1 + d2;
    const isDoubles = d1 === d2;

    let mult = 0;
    if (betType === 'low' && sum >= 2 && sum <= 6) mult = 2;
    else if (betType === '7' && sum === 7) mult = 4;
    else if (betType === 'high' && sum >= 8 && sum <= 12) mult = 2;
    else if (betType === 'doubles' && isDoubles) mult = 5;

    const net = mult > 0 ? wager * (mult - 1) : -wager;
    const nextChips = Math.max(0, chips + net);
    session.casinoChips = nextChips;
    session.casinoLastRoll = [d1, d2];
    if (net > 0) actor.score += net;

    const diceDisplay = `${DICE_FACES[d1 - 1]} + ${DICE_FACES[d2 - 1]} = *${sum}*${isDoubles ? ' ✨ *DOUBLES!*' : ''}`;
    const outcome =
      mult > 0
        ? `🎰 *WINNER (${mult}x)!* *${actor.name}* won *+${net} chips*! 💰 Bankroll: *${nextChips}*`
        : `🎲 *House Wins!* Lost *${wager} chips*. 💰 Bankroll: *${nextChips}*`;

    if (nextChips <= 0) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return `${diceDisplay}\n${outcome}\n\n💸 *Bankroll Empty!* Cash out / restart with \`${prefix}dicecasino\`${lb}`;
    }

    return `${diceDisplay}\n${outcome}\n\nPlace next bet (⏱️ 90s): \`low\`, \`7\`, \`high\`, or \`doubles\``;
  }

  if (session.engine === 'wordcross') {
    const puz = session.crossPuzzle!;
    const cleanGuess = trimmed.toUpperCase().replace(/^(ACROSS|DOWN)\s+/i, '').replace(/[^A-Z]/g, '');
    if (cleanGuess.length < 2) return null;

    let matched = '';
    if (!session.crossSolvedAcross && cleanGuess === puz.across.word) {
      session.crossSolvedAcross = true;
      session.crossScore = (session.crossScore ?? 0) + 100;
      actor.score += 100;
      matched = `➡️ *ACROSS Solved:* *${puz.across.word}*! (+100 pts)`;
    } else if (!session.crossSolvedDown && cleanGuess === puz.down.word) {
      session.crossSolvedDown = true;
      session.crossScore = (session.crossScore ?? 0) + 100;
      actor.score += 100;
      matched = `⬇️ *DOWN Solved:* *${puz.down.word}*! (+100 pts)`;
    } else {
      return `❌ *${cleanGuess}* did not match the unsolved Across/Down clues. Try again (⏱️ 90s)!`;
    }

    const boardStr = renderCrosswordBoard(puz, Boolean(session.crossSolvedAcross), Boolean(session.crossSolvedDown));
    if (session.crossSolvedAcross && session.crossSolvedDown) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return `${matched}\n\n${boardStr}\n\n🏆 *WORDS CROSS COMPLETE!* (${puz.language})${lb}\nPlay next puzzle: \`${prefix}wordcross\``;
    }
    const remClue = session.crossSolvedAcross
      ? `⬇️ *DOWN:* ${puz.down.clue}`
      : `➡️ *ACROSS:* ${puz.across.clue}`;
    return `${matched}\n\n${boardStr}\n\n${remClue}`;
  }

  if (session.engine === 'spelling') {
    const cleanGuess = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (cleanGuess.length < 2) return null;
    const entry = session.spellingEntry!;
    const correct = cleanGuess === entry.word.toUpperCase();
    if (correct) {
      session.spellingScore = (session.spellingScore ?? 0) + 100;
      actor.score += 100;
    }
    const round = session.spellingRound ?? 1;
    const maxRounds = session.spellingMaxRounds ?? 5;
    const feedback = correct
      ? `🐝✅ *EXACT!* *${actor.name}* spelled *${entry.word}* (${entry.language})! (+100 pts)`
      : `❌ Missed! Correct spelling was *${entry.word}* (_${entry.hint}_).`;

    if (round >= maxRounds) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : `\n🏆 Final Score: *${session.spellingScore}/${maxRounds * 100}*`;
      endChatSession(chatId);
      return `${feedback}\n\n🎉 *Spelling Bee Complete!*${lb}\nPlay another language: \`${prefix}spelling yoruba|igbo|hausa|pidgin|world\``;
    }

    session.spellingRound = round + 1;
    const bank = getWordsForLanguage(session.spellingLang || 'world');
    const nextEntry = bank[Math.floor(Math.random() * bank.length)];
    session.spellingEntry = nextEntry;
    return `${feedback}\n\n🐝 *Round ${session.spellingRound}/${maxRounds}* · 🌐 *${nextEntry.language}* (⏱️ 90s)\n🔤 *Letters:* \`${scrambleWord(nextEntry.word)}\`\n💡 *Hint:* ${nextEntry.hint}`;
  }

  if (session.engine === '2048') {
    const steps = parseMultiStepDirections(lower);
    if (!steps) return null;
    const size = session.size2048!;
    const base = session.base2048!;
    const mult = base === 2 ? 2 : base === 3 ? 3 : 5;
    let grid = [...session.grid2048!];
    let totalGained = 0;

    for (const st of steps) {
      const repeat = Math.min(st.count, 8);
      for (let rep = 0; rep < repeat; rep++) {
        const dir = st.dir2048;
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
        if (moved) {
          grid = spawn2048(grid, base);
          totalGained += gained;
        }
      }
    }

    session.grid2048 = grid;
    session.score2048 = (session.score2048 ?? 0) + totalGained;
    actor.score += totalGained;
    const won = grid.some((v) => v >= (session.target2048 ?? 2048));
    return formatWhatsAppTabCard(
      session.title,
      `${levelBadge(session.difficulty)} · *Score: ${session.score2048}*${won ? ' · 👑 *TARGET!*' : ''}`,
      render2048(grid, size),
      `Reply \`up\`, \`down\`, \`left\`, \`right\` (or \`up×2\`, \`left×3\`)`
    );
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
      endChatSession(chatId);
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
      endChatSession(chatId);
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
        endChatSession(chatId);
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
      endChatSession(chatId);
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
      endChatSession(chatId);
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
      endChatSession(chatId);
      return `🎯 *SPOT ON!* *${actor.name}* guessed *${n}* in ${tries} tries!${lb}`;
    }
    return n < session.guessTarget!
      ? `⬆️ Higher than *${n}*! (Attempt ${session.guessTries})`
      : `⬇️ Lower than *${n}*! (Attempt ${session.guessTries})`;
  }

  if (session.engine === 'miner') {
    const steps = parseMultiStepDirections(lower);
    if (!steps) return null;
    const size = session.minerSize || 6;
    const grid = session.minerGrid!;
    const dug = session.minerDug!;
    let [px, py] = session.minerPos || [0, 0];
    const events: string[] = [];

    for (const st of steps) {
      const count = Math.min(st.count, size);
      for (let k = 0; k < count; k++) {
        const nx = Math.max(0, Math.min(size - 1, px + st.dx));
        const ny = Math.max(0, Math.min(size - 1, py + st.dy));
        if (nx === px && ny === py) break;
        px = nx;
        py = ny;
        const idx = py * size + px;
        if (!dug[idx]) {
          dug[idx] = true;
          const item = grid[idx];
          grid[idx] = 'empty';
          if (item === 'gold') {
            session.minerScore = (session.minerScore ?? 0) + 25;
            actor.score += 25;
            events.push('🪙 Gold (+25)');
          } else if (item === 'diamond') {
            session.minerScore = (session.minerScore ?? 0) + 60;
            actor.score += 60;
            events.push('💎 Diamond (+60)');
          } else if (item === 'bomb') {
            session.minerLives = Math.max(0, (session.minerLives ?? 3) - 1);
            events.push('💣 Boom (-1 ❤️)');
          } else if (item === 'rock') {
            session.minerScore = (session.minerScore ?? 0) + 5;
            actor.score += 5;
          }
        }
        session.minerPos = [px, py];
        if ((session.minerLives ?? 0) <= 0 || (session.minerScore ?? 0) >= (session.minerTarget ?? 200)) {
          break;
        }
      }
      if ((session.minerLives ?? 0) <= 0 || (session.minerScore ?? 0) >= (session.minerTarget ?? 200)) {
        break;
      }
    }

    const totalGold = session.minerScore ?? 0;
    const targetGold = session.minerTarget ?? 200;
    const livesLeft = session.minerLives ?? 0;

    if (livesLeft <= 0) {
      const revealed = renderMinerBoard(session, true);
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return formatWhatsAppTabCard(
        session.title,
        `${levelBadge(session.difficulty)} · 💥 *SHAFT COLLAPSED!*`,
        `💥 *${actor.name}* ran out of miner lives!\n🪙 *Final Gold:* *${totalGold}/${targetGold}*${lb}\n\n${revealed}`,
        `Play again: \`${prefix}miner\` or \`${prefix}random\``
      );
    }

    if (totalGold >= targetGold) {
      const revealed = renderMinerBoard(session, true);
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return formatWhatsAppTabCard(
        session.title,
        `${levelBadge(session.difficulty)} · 🏆 *MOTHERLODE CLEARED!*`,
        `🎉 *${actor.name}* hit the Gold Rush quota! (*${totalGold}/${targetGold}*)${lb}\n\n${revealed}`,
        `Play again: \`${prefix}miner\` or \`${prefix}random\``
      );
    }

    const radar = getMinerRadar(session);
    const hearts = '❤️'.repeat(Math.max(1, livesLeft));
    const evtText = events.length > 0 ? events.join(' · ') : '⛏️ Tunneled forward';
    const body = `👷 *${actor.name}:* ${evtText}\n🪙 *GOLD:* *${totalGold}/${targetGold}* · ${hearts}\n📡 *Nearby Radar:* 💎/🪙 *×${radar.gems}* · 💣 *×${radar.bombs}*\n\n${renderMinerBoard(session)}`;
    return formatWhatsAppTabCard(
      session.title,
      `${levelBadge(session.difficulty)} · *ACTIVE SHAFT*`,
      body,
      `Reply \`up\`, \`down\`, \`left\`, \`right\` (or \`right×2\`, \`down×2\`)`
    );
  }

  if (session.engine === 'aircraft') {
    const lanes = session.airLanes || 7;
    const rows = session.airRows!;
    let jetCol = session.airJetCol ?? Math.floor(lanes / 2);
    let didFire = false;
    let recognized = false;

    const tokens = lower.replace(/×/g, 'x').split(/[\s,]+/).filter(Boolean);
    for (const tok of tokens) {
      if (/^[1-9]$/.test(tok)) {
        const targetLane = Number(tok) - 1;
        if (targetLane >= 0 && targetLane < lanes) {
          jetCol = targetLane;
          didFire = true;
          recognized = true;
        }
      } else if (tok === 'fire' || tok === 'shoot' || tok === 'laser' || tok === 'f' || tok === 'pew' || tok === 'attack' || tok === 'space') {
        didFire = true;
        recognized = true;
      } else if (tok === 'stay' || tok === 'hold' || tok === 'wait') {
        recognized = true;
      } else {
        const m = tok.match(/^(left|l|a|west|right|r|d|east)(?:x(\d+))?$/);
        if (m) {
          const step = m[2] ? Math.max(1, Math.min(lanes, Number(m[2]))) : 1;
          const isLeft = m[1] === 'left' || m[1] === 'l' || m[1] === 'a' || m[1] === 'west';
          jetCol = isLeft ? Math.max(0, jetCol - step) : Math.min(lanes - 1, jetCol + step);
          recognized = true;
        }
      }
    }

    if (!recognized) return null;
    session.airJetCol = jetCol;

    const events: string[] = [];
    if (didFire) {
      let hit = false;
      for (let r = rows.length - 1; r >= 0; r--) {
        const target = rows[r][jetCol];
        if (target === 'drone' || target === 'bomber') {
          const pts = target === 'bomber' ? 70 : 40;
          rows[r][jetCol] = 'empty';
          session.airScore = (session.airScore ?? 0) + pts;
          actor.score += pts;
          events.push(`${target === 'bomber' ? '🛸 Bomber' : '👾 Drone'} blasted (+${pts})`);
          hit = true;
          break;
        }
      }
      if (!hit) events.push('⚡ Laser fired');
    } else {
      events.push(`✈️ Banking to Lane ${jetCol + 1}`);
    }

    // Check bottom row collision before shifting sky downward
    const bottomRow = rows[rows.length - 1];
    const incomingAtJet = bottomRow[jetCol];
    if (incomingAtJet === 'drone' || incomingAtJet === 'bomber') {
      session.airShields = Math.max(0, (session.airShields ?? 3) - 1);
      events.push('💥 Collision (-1 🛡️)');
    } else if (incomingAtJet === 'star') {
      session.airScore = (session.airScore ?? 0) + 50;
      actor.score += 50;
      session.airShields = Math.min(4, (session.airShields ?? 3) + 1);
      events.push('⭐ Star (+50 & +1 🛡️)');
    }

    // Shift sky rows downward and spawn next wave at top
    rows.pop();
    if ((session.airWavesLeft ?? 0) > 0) {
      rows.unshift(makeAircraftSkyRow(lanes, session.difficulty));
      session.airWavesLeft = (session.airWavesLeft ?? 1) - 1;
      session.airWave = (session.airWave ?? 1) + 1;
    } else {
      rows.unshift(Array(lanes).fill('empty'));
    }

    const shieldsLeft = session.airShields ?? 0;
    const enemiesRemaining = rows.some((rw) => rw.some((c) => c === 'drone' || c === 'bomber'));

    if (shieldsLeft <= 0) {
      const finalScore = session.airScore ?? 0;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return formatWhatsAppTabCard(
        session.title,
        `${levelBadge(session.difficulty)} · 💥 *JET SHOT DOWN!*`,
        `💥 *${actor.name}*'s shields failed on Wave ${session.airWave}!\n🏆 *Final Score:* *${finalScore}*${lb}\n\n${renderAircraftBoard(session)}`,
        `Fly again: \`${prefix}aircraft\` or \`${prefix}random\``
      );
    }

    if ((session.airWavesLeft ?? 0) <= 0 && !enemiesRemaining) {
      const bonus = shieldsLeft * 100;
      session.airScore = (session.airScore ?? 0) + bonus;
      actor.score += bonus;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return formatWhatsAppTabCard(
        session.title,
        `${levelBadge(session.difficulty)} · 🏆 *SKIES SECURED!*`,
        `🎉 *${actor.name}* cleared every enemy squadron! (+${bonus} shield bonus)\n🏆 *Final Score:* *${session.airScore}*${lb}\n\n${renderAircraftBoard(session, didFire ? jetCol : undefined)}`,
        `Fly again: \`${prefix}aircraft\` or \`${prefix}random\``
      );
    }

    const shieldsUi = '🛡️'.repeat(Math.max(1, shieldsLeft));
    const body = `✈️ *${actor.name}:* ${events.join(' · ')}\n🌊 *WAVE ${session.airWave}* (${session.airWavesLeft} left) · 🏆 *SCORE: ${session.airScore}* · ${shieldsUi}\n\n${renderAircraftBoard(session, didFire ? jetCol : undefined)}`;
    return formatWhatsAppTabCard(
      session.title,
      `${levelBadge(session.difficulty)} · *DOGFIGHT LIVE*`,
      body,
      `Reply \`fire\`, \`left\`, \`right\`, or lane \`1–${lanes}\` (e.g. \`3 fire\`)`
    );
  }

  return null;
}

function parseGameLaunchFlags(rawArgs: string): {
  isMp: boolean;
  skipSetup: boolean;
  difficulty: GameLevel | undefined;
  remainingTokens: string[];
} {
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  let isMp = false;
  let skipSetup = false;
  let difficulty: GameLevel | undefined;
  const remainingTokens: string[] = [];

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (low === 'mp' || low === 'multi' || low === 'multiplayer' || low === 'multiuser') {
      isMp = true;
      continue;
    }
    if (low === 'solo' || low === 'single') {
      isMp = false;
      continue;
    }
    if (low === 'skip' || low === 'fast' || low === 'quick' || low === 'now') {
      skipSetup = true;
      continue;
    }
    const parsedLevel = parseGameLevelInput(low);
    if (parsedLevel) {
      difficulty = parsedLevel;
      continue;
    }
    remainingTokens.push(tok);
  }

  return { isMp, skipSetup, difficulty, remainingTokens };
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
    const lb = existing.mode === 'multiplayer' ? `\n\n${formatLeaderboard(existing.players)}` : '';
    endChatSession(chatId);
    return `🛑 Stopped *${existing.title}*.${lb}`;
  }

  if (cleanCmd === 'skip') {
    const existing = chatSessions.get(chatId);
    if (!existing) return `No active setup or lobby right now. Try \`${prefix}random\` or \`${prefix}autogen\`!`;
    if (existing.status === 'setup' || existing.status === 'lobby') {
      const msg = launchLobbyNow(chatId, prefix);
      notifyChatAndClients(chatId, '', existing);
      return msg;
    }
    return handleActiveGameReply(chatId, 'skip', prefix, senderId, senderName);
  }

  if (cleanCmd === 'setup') {
    const existing = chatSessions.get(chatId);
    if (existing && !trimmed) {
      return buildSetupTabMessage(existing, prefix);
    }
    const targetCmd = trimmed ? `start ${trimmed}` : `start snake`;
    const [sub, ...rest] = targetCmd.split(/\s+/);
    return handleChatGameCommand(chatId, sub, rest.join(' '), prefix, senderId, senderName);
  }

  if (cleanCmd === 'enter' || cleanCmd === 'join') {
    const existing = chatSessions.get(chatId);
    if (!existing) {
      return `No multiplayer lobby is open right now.\nStart one with \`${prefix}mp <game>\` (e.g. \`${prefix}mp snake\`)!`;
    }
    if (existing.status === 'setup') {
      existing.mode = 'multiplayer';
      const player = ensurePlayerInSession(existing, senderId, senderName);
      notifyChatAndClients(chatId, '', existing);
      return `✅ ${player.symbol} *${player.name} joined Multi-User Setup!* (${existing.players.length} players ready)\nHost can reply \`skip\` or \`lobby\` anytime.`;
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
    if (!existing || (existing.status !== 'lobby' && existing.status !== 'setup')) return 'No waiting lobby or setup to start.';
    const msg = launchLobbyNow(chatId, prefix);
    notifyChatAndClients(chatId, '', existing);
    return msg;
  }

  if (cleanCmd === 'players' || cleanCmd === 'scores' || cleanCmd === 'lb') {
    const existing = chatSessions.get(chatId);
    if (!existing) return 'No active game or lobby right now.';
    return formatWhatsAppTabCard(
      existing.title,
      `${levelBadge(existing.difficulty)} · 👥 *PLAYERS (${existing.players.length})*`,
      formatLeaderboard(existing.players)
    );
  }

  if (cleanCmd === 'random' || cleanCmd === 'randomgame' || cleanCmd === 'randgame') {
    const flags = parseGameLaunchFlags(trimmed);
    const pool = flags.difficulty
      ? GAMES_CATALOG.filter((g) => normalizeGameLevel(g.difficulty) === flags.difficulty)
      : GAMES_CATALOG;
    const pick = pool[Math.floor(Math.random() * pool.length)] || GAMES_CATALOG[Math.floor(Math.random() * GAMES_CATALOG.length)];
    return startGameSession(chatId, pick, null, prefix, flags.isMp, senderId, senderName, undefined, {
      difficulty: flags.difficulty || normalizeGameLevel(pick.difficulty),
      skipSetup: flags.skipSetup,
    });
  }

  if (cleanCmd === 'autogen' || cleanCmd === 'autogame' || cleanCmd === 'generate' || cleanCmd === 'creategame') {
    const flags = parseGameLaunchFlags(trimmed);
    const maybeEngine = flags.remainingTokens[0]?.toLowerCase() as GameEngineType | undefined;
    const validEngine = maybeEngine && GAMES_CATALOG.some((g) => g.engine === maybeEngine) ? maybeEngine : null;
    const generated = generateAutoGame({
      level: flags.difficulty || null,
      engine: validEngine,
    });
    return startGameSession(chatId, generated, null, prefix, flags.isMp, senderId, senderName, undefined, {
      difficulty: normalizeGameLevel(generated.difficulty),
      skipSetup: flags.skipSetup,
    });
  }

  if (cleanCmd === 'games' || cleanCmd === 'allgames' || cleanCmd === 'gamelist' || cleanCmd === 'glist' || cleanCmd === 'arcade') {
    const query = trimmed.toLowerCase();
    const levelFilter = parseGameLevelInput(query);
    let filtered = GAMES_CATALOG;
    if (levelFilter) {
      filtered = GAMES_CATALOG.filter((g) => normalizeGameLevel(g.difficulty) === levelFilter);
    } else if (query && query !== 'all' && !/^\d+$/.test(query)) {
      filtered = GAMES_CATALOG.filter(
        (g) =>
          g.title.toLowerCase().includes(query) ||
          g.slug.toLowerCase().includes(query) ||
          g.category.toLowerCase().includes(query) ||
          g.engine.toLowerCase().includes(query)
      );
    }

    const categoriesOrder = Array.from(new Set(filtered.map((g) => g.category)));
    const sections = categoriesOrder.map((cat) => {
      const items = filtered.filter((g) => g.category === cat);
      const rows = items
        .map((g) => {
          const lvl = normalizeGameLevel(g.difficulty);
          const dot = lvl === 'Hard' ? '🔴' : lvl === 'Mid' ? '🟡' : '🟢';
          return `*#${String(g.id).padStart(3, '0')}* *${g.title.toUpperCase()}* ${dot}\n   ↳ \`${prefix}start ${g.slug}\` · \`${prefix}mp ${g.slug}\``;
        })
        .join('\n');
      return `📂 *${cat.toUpperCase()} (${items.length})*\n${rows}`;
    });

    const fullList = sections.join('\n\n');

    return formatWhatsAppTabCard(
      `ALL ${filtered.length} GAMES LISTED`,
      levelFilter ? `FILTER: ${levelBadge(levelFilter)} (${filtered.length})` : `🟢 *EASY* · 🟡 *MID* · 🔴 *HARD* · *${GAMES_CATALOG.length} TOTAL*`,
      fullList || `No games matched "${trimmed}".`,
      `🎲 \`${prefix}random\` · ✨ \`${prefix}autogen\` · Filter: \`${prefix}games easy|mid|hard\``
    );
  }

  if (cleanCmd === 'mp' || cleanCmd === 'multi' || cleanCmd === 'lobby') {
    if (!trimmed) {
      return formatWhatsAppTabCard(
        'MULTI-USER GAME LOBBY',
        `🟢 *EASY* · 🟡 *MID* · 🔴 *HARD* · ♾️ *UNLIMITED PLAYERS*`,
        `Host a setup & 40s \`${prefix}enter\` lobby for any game:\n• \`${prefix}mp snake\` _(supports \`up×3\`, \`right×4\`!)_\n• \`${prefix}mp miner\` _(Gold Rush Miner)_\n• \`${prefix}mp aircraft\` _(Sky Striker Jet)_\n• \`${prefix}mp football\` _(3D Penalty Shootout)_\n• \`${prefix}mp dicecasino\` _(3D Dice Casino)_\n• \`${prefix}mp spelling yoruba\` _(All Languages)_\n• \`${prefix}mp wordcross nigeria\` _(Words Cross)_\n• \`${prefix}mp ttt-classic hard\``,
        `Or try \`${prefix}random mp\` / \`${prefix}autogen mp\`!`
      );
    }
    const flags = parseGameLaunchFlags(trimmed);
    const cleanTokens = flags.remainingTokens;
    const first = cleanTokens[0]?.toLowerCase() || '';
    if (first === 'random') {
      const pick = GAMES_CATALOG[Math.floor(Math.random() * GAMES_CATALOG.length)];
      return startGameSession(chatId, pick, null, prefix, true, senderId, senderName, undefined, {
        difficulty: flags.difficulty,
        skipSetup: flags.skipSetup,
      });
    }
    if (first === 'autogen') {
      const generated = generateAutoGame({ level: flags.difficulty || null });
      return startGameSession(chatId, generated, null, prefix, true, senderId, senderName, undefined, {
        difficulty: normalizeGameLevel(generated.difficulty),
        skipSetup: flags.skipSetup,
      });
    }
    if (first === 'wcg') return startGameSession(chatId, null, 'wcg', prefix, true, senderId, senderName, undefined, { difficulty: flags.difficulty, skipSetup: flags.skipSetup });
    if (first === 'guess') return startGameSession(chatId, null, 'guess', prefix, true, senderId, senderName, undefined, { difficulty: flags.difficulty, skipSetup: flags.skipSetup });
    if (first === 'spelling' || first === 'spell') {
      const lang = cleanTokens[1] || 'world';
      const found = findGame(`spelling-${lang}`) || findGame('spelling-world')!;
      return startGameSession(chatId, found, null, prefix, true, senderId, senderName, lang, { difficulty: flags.difficulty, skipSetup: flags.skipSetup });
    }
    if (first === 'wordcross' || first === 'crossword') {
      const lang = cleanTokens[1] || 'world';
      const found = findGame(`wordcross-${lang}`) || findGame('wordcross-world')!;
      return startGameSession(chatId, found, null, prefix, true, senderId, senderName, lang, { difficulty: flags.difficulty, skipSetup: flags.skipSetup });
    }
    const found = findGame(cleanTokens.join(' '));
    if (!found) return `Game "${cleanTokens.join(' ')}" not found. Send \`${prefix}games\` to browse all ${GAMES_CATALOG.length}.`;
    return startGameSession(chatId, found, null, prefix, true, senderId, senderName, undefined, {
      difficulty: flags.difficulty,
      skipSetup: flags.skipSetup,
    });
  }

  if (cleanCmd === 'start' || cleanCmd === 'play') {
    if (!trimmed) {
      return formatWhatsAppTabCard(
        `PLAY ${GAMES_CATALOG.length} GAMES IN WHATSAPP`,
        `🟢 *EASY* · 🟡 *MID* · 🔴 *HARD* · ⚙️ *SETUP OR SKIP*`,
        `• *Setup before Play:* \`${prefix}start snake\` _(set Easy/Mid/Hard, Solo/Multi-User, or reply \`skip\`)_\n• *Skip Setup Instantly:* \`${prefix}start snake skip\` or \`${prefix}start snake hard skip\`\n• *Random Game:* \`${prefix}random\` · *Auto-Generate Game:* \`${prefix}autogen\`\n• *Multi-User:* \`${prefix}mp football\` · \`${prefix}mp dicecasino\`\n• *Snake Multi-Step:* move with \`up×3\`, \`down×4\`, \`left×2\`, \`right×5\``,
        `Browse all games: \`${prefix}games\``
      );
    }

    const flags = parseGameLaunchFlags(trimmed);
    const cleanTokens = flags.remainingTokens;
    const gameQuery = cleanTokens.join(' ');
    if (!gameQuery) return `Specify a game after \`${prefix}start\` (or use \`${prefix}random\` / \`${prefix}autogen\`).`;

    const first = cleanTokens[0]?.toLowerCase();
    if (first === 'random') {
      const pick = GAMES_CATALOG[Math.floor(Math.random() * GAMES_CATALOG.length)];
      return startGameSession(chatId, pick, null, prefix, flags.isMp, senderId, senderName, undefined, {
        difficulty: flags.difficulty,
        skipSetup: flags.skipSetup,
      });
    }
    if (first === 'autogen') {
      const generated = generateAutoGame({ level: flags.difficulty || null });
      return startGameSession(chatId, generated, null, prefix, flags.isMp, senderId, senderName, undefined, {
        difficulty: normalizeGameLevel(generated.difficulty),
        skipSetup: flags.skipSetup,
      });
    }
    if (first === 'spelling' || first === 'spell') {
      const lang = cleanTokens[1] || 'world';
      const found = findGame(`spelling-${lang}`) || findGame('spelling-world')!;
      return startGameSession(chatId, found, null, prefix, flags.isMp, senderId, senderName, lang, {
        difficulty: flags.difficulty,
        skipSetup: flags.skipSetup,
      });
    }
    if (first === 'wordcross' || first === 'crossword') {
      const lang = cleanTokens[1] || 'world';
      const found = findGame(`wordcross-${lang}`) || findGame('wordcross-world')!;
      return startGameSession(chatId, found, null, prefix, flags.isMp, senderId, senderName, lang, {
        difficulty: flags.difficulty,
        skipSetup: flags.skipSetup,
      });
    }
    const found = findGame(gameQuery);
    if (!found) {
      return `Game "${gameQuery}" not found. Send \`${prefix}games\` to list all ${GAMES_CATALOG.length} games.`;
    }
    return startGameSession(chatId, found, null, prefix, flags.isMp, senderId, senderName, undefined, {
      difficulty: flags.difficulty,
      skipSetup: flags.skipSetup,
    });
  }

  if (cleanCmd === 'move') {
    if (!trimmed) return `Usage: \`${prefix}move <your move>\` (or reply directly without prefix!)`;
    return handleActiveGameReply(chatId, trimmed, prefix, senderId, senderName) || `Invalid move for active game.`;
  }

  const shortcutSlugs: Record<string, string> = {
    ttt: 'ttt-classic',
    tictactoe: 'ttt-classic',
    snake: 'snake-classic',
    snack: 'snake-snack',
    snackgame: 'snake-snack',
    naijasnack: 'snake-nigerian-feast',
    football: 'football-striker',
    soccer: 'football-striker',
    penalty: 'football-striker',
    dicecasino: 'dice-casino',
    casino: 'dice-casino',
    rolldice: 'dice-casino',
    wordcross: 'wordcross-world',
    crossword: 'wordcross-world',
    spelling: 'spelling-world',
    spell: 'spelling-world',
    yoruba: 'spelling-yoruba',
    igbo: 'spelling-igbo',
    hausa: 'spelling-hausa',
    pidgin: 'spelling-pidgin',
    '2048': '2048-classic',
    mine: 'mine-classic',
    minesweeper: 'mine-classic',
    miner: 'miner-gold',
    goldminer: 'miner-gold',
    aircraft: 'aircraft-ace',
    jet: 'aircraft-ace',
    plane: 'aircraft-ace',
    airplane: 'aircraft-ace',
    fighter: 'aircraft-ace',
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
    const flags = parseGameLaunchFlags(trimmed);
    const remaining = flags.remainingTokens.join(' ');

    if (!flags.isMp && remaining && chatSessions.get(chatId)?.engine === findGame(shortcutSlugs[cleanCmd])?.engine) {
      const moveRes = handleActiveGameReply(chatId, remaining, prefix, senderId, senderName);
      if (moveRes) return moveRes;
    }
    const langArg =
      (cleanCmd === 'spelling' || cleanCmd === 'spell' || cleanCmd === 'wordcross' || cleanCmd === 'crossword') && remaining
        ? remaining.toLowerCase()
        : undefined;
    const game = findGame(shortcutSlugs[cleanCmd])!;
    return startGameSession(chatId, game, null, prefix, flags.isMp, senderId, senderName, langArg, {
      difficulty: flags.difficulty,
      skipSetup: flags.skipSetup,
    });
  }

  if (cleanCmd === 'wcg') {
    const flags = parseGameLaunchFlags(trimmed);
    const rem = flags.remainingTokens.join(' ');
    if (!flags.isMp && rem && chatSessions.get(chatId)?.engine === 'wcg') {
      return handleActiveGameReply(chatId, rem, prefix, senderId, senderName) || `Enter a valid word starting with *${chatSessions.get(chatId)!.wcgLastChar}*.`;
    }
    return startGameSession(chatId, null, 'wcg', prefix, flags.isMp, senderId, senderName, undefined, {
      difficulty: flags.difficulty,
      skipSetup: flags.skipSetup,
    });
  }

  if (cleanCmd === 'guess') {
    const flags = parseGameLaunchFlags(trimmed);
    const rem = flags.remainingTokens.join(' ');
    if (!flags.isMp && rem && chatSessions.get(chatId)?.engine === 'guess') {
      return handleActiveGameReply(chatId, rem, prefix, senderId, senderName) || 'Enter a number between 1 and 100.';
    }
    return startGameSession(chatId, null, 'guess', prefix, flags.isMp, senderId, senderName, undefined, {
      difficulty: flags.difficulty,
      skipSetup: flags.skipSetup,
    });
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
  const turnCountdownSeconds =
    s.status === 'playing' && s.turnExpiresAt
      ? Math.max(0, Math.ceil((s.turnExpiresAt - Date.now()) / 1000))
      : 0;
  return {
    roomId: s.roomId,
    chatId: s.chatId,
    gameSlug: s.slug,
    gameTitle: s.title,
    engine: s.engine,
    difficulty: s.difficulty,
    hostName: s.hostName,
    status: s.status,
    mode: s.mode,
    maxPlayers: null,
    players: s.players.map((p) => ({ ...p })),
    expiresAt: s.expiresAt,
    countdownSeconds,
    turnIndex: s.turnIndex,
    turnExpiresAt: s.turnExpiresAt,
    turnCountdownSeconds,
    boardSummary: s.status === 'setup' ? buildSetupTabMessage(s, '.') : buildPlayingBoardMessage(s, '.'),
    lastMessage: s.lastMessage || '',
    customGame: s.gameDef || undefined,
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
  mode: 'multiplayer' | 'solo',
  options?: {
    difficulty?: GameLevel;
    skipSetup?: boolean;
    playerNames?: string[];
    customGame?: GameDefinition;
  }
): MultiplayerRoomPublic {
  const game = options?.customGame || findGame(gameSlug);
  if (!game) throw new Error('Game not found');
  const roomKey = `web-room-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const cleanHost = hostName.trim() || 'Host';
  const skipSetup = options?.skipSetup !== undefined ? options.skipSetup : true;
  startGameSession(roomKey, game, null, '.', mode === 'multiplayer', `web-${cleanHost}`, cleanHost, undefined, {
    difficulty: options?.difficulty,
    skipSetup,
  });
  const created = chatSessions.get(roomKey)!;
  if (Array.isArray(options?.playerNames)) {
    for (const pName of options.playerNames.slice(0, 12)) {
      const cleanP = pName.trim();
      if (cleanP && cleanP.toLowerCase() !== cleanHost.toLowerCase()) {
        ensurePlayerInSession(created, `web-${cleanP.toLowerCase()}`, cleanP);
      }
    }
  }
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
