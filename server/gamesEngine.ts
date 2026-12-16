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

interface MinerCell {
  kind: 'empty' | 'rock' | 'gold' | 'diamond' | 'bomb';
  dug: boolean;
}

interface AircraftEnemy {
  lane: number;
  row: number;
  kind: 'drone' | 'bomber' | 'star';
  hp: number;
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
  mode: 'solo' | 'multiplayer';
  status: 'lobby' | 'playing' | 'finished';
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
  minerGrid?: MinerCell[];
  minerSize?: number;
  minerPos?: [number, number];
  minerScore?: number;
  minerTarget?: number;
  minerLives?: number;
  // Sky Striker Aircraft
  airLanes?: number;
  airJetLane?: number;
  airEnemies?: AircraftEnemy[];
  airScore?: number;
  airShields?: number;
  airWave?: number;
  airMaxWaves?: number;
  airKills?: number;
  difficulty?: GameLevel;
  lastMessage?: string;
  wordleHistoryRaw?: Array<{ word: string; states: Array<'hit' | 'near' | 'miss'> }>;
  mathPrompt?: string;
  footballLastZone?: number;
  footballKeeperZone?: number;
  spellingScrambled?: string;
  statusBanner?: string;
}

export interface ChatSessionVisualSnapshot {
  chatId: string;
  title: string;
  slug: string;
  engine: ChatSessionState['engine'];
  status: 'lobby' | 'playing' | 'finished';
  mode: 'solo' | 'multiplayer';
  difficulty: GameLevel;
  score: number;
  players: MultiplayerPlayer[];
  turnIndex: number;
  timerEnabled: boolean;
  secondsRemaining: number | null;
  statusBanner?: string;
  tttBoard?: string[];
  tttSize?: number;
  snakeBody?: Array<[number, number]>;
  snakeFood?: [number, number];
  snakeGrid?: number;
  snakeSnackMode?: boolean;
  snakeSnackIcon?: string;
  grid2048?: number[];
  size2048?: number;
  minerGrid?: MinerCell[];
  minerSize?: number;
  minerPos?: [number, number];
  minerTarget?: number;
  minerLives?: number;
  airLanes?: number;
  airJetLane?: number;
  airEnemies?: AircraftEnemy[];
  airWave?: number;
  airMaxWaves?: number;
  airShields?: number;
  mineCells?: MineCell[] | null;
  mineSize?: number;
  mineCount?: number;
  footballRound?: number;
  footballMaxRounds?: number;
  footballGoals?: number;
  footballSaves?: number;
  footballLastZone?: number;
  footballKeeperZone?: number;
  casinoChips?: number;
  casinoLastRoll?: [number, number];
  wordleLen?: number;
  wordleHistoryRaw?: Array<{ word: string; states: Array<'hit' | 'near' | 'miss'> }>;
  hangWord?: string;
  hangGuessed?: string[];
  hangLives?: number;
  crossPuzzle?: CrosswordPuzzle;
  crossSolvedAcross?: boolean;
  crossSolvedDown?: boolean;
  spellingLang?: string;
  spellingScrambled?: string;
  spellingHint?: string;
  spellingLen?: number;
  spellingRound?: number;
  spellingMaxRounds?: number;
  triviaQuestion?: { q: string; options: string[] };
  triviaIdx?: number;
  triviaTotal?: number;
  mathPrompt?: string;
  mathRound?: number;
  mathMaxRounds?: number;
  memCards?: Array<{ val: string; matched: boolean }>;
  rpsMoves?: string[];
  rpsPlayerWins?: number;
  rpsBotWins?: number;
  rpsTarget?: number;
  simonSeq?: number[];
  simonReverse?: boolean;
  reactPrompt?: string;
  reactRound?: number;
  wcgLastChar?: string;
  wcgUsed?: string[];
  guessTries?: number;
}

let gameTimerEnabled = true;
let gameTimerSeconds = 30;
let lobbyCountdownEnabled = true;
let lobbyCountdownSeconds = 40;

function getTurnTimeoutMs(): number {
  return gameTimerSeconds * 1000;
}

function getShortClockBadge(): string {
  return gameTimerEnabled ? `⏱️ ${gameTimerSeconds}s` : '♾️ No Timer';
}

function getBoardClockNote(): string {
  return gameTimerEnabled
    ? `⏱️ *${gameTimerSeconds}s Quick-Play Clock*`
    : `♾️ *Unlimited Time (Timer OFF)*`;
}

function parseGameTimerDuration(raw: string): number | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  const hm = clean.match(/^(\d+)\s*m(?:in(?:ute)?s?)?(?:\s*(\d+)\s*s?)?$/);
  if (hm) {
    const mins = Number(hm[1]);
    const secs = Number(hm[2] || 0);
    return Math.max(5, Math.min(3600, mins * 60 + secs));
  }
  const num = clean.match(/^(\d+)\s*(?:s|sec|secs|second|seconds)?$/);
  if (num) {
    return Math.max(5, Math.min(3600, Number(num[1])));
  }
  return null;
}

function refreshAllActiveTurnTimers(prefix: string): void {
  for (const s of chatSessions.values()) {
    if (s.status === 'playing') {
      armTurnTimeout(s, prefix);
    }
  }
}

function armLobbyCountdown(session: ChatSessionState, prefix: string): void {
  if (session.lobbyTimer) {
    clearTimeout(session.lobbyTimer);
    session.lobbyTimer = null;
  }
  if (!lobbyCountdownEnabled || session.status !== 'lobby') {
    session.expiresAt = null;
    return;
  }
  const ms = lobbyCountdownSeconds * 1000;
  session.expiresAt = Date.now() + ms;
  const { chatId, roomId } = session;
  session.lobbyTimer = setTimeout(() => {
    if (!lobbyCountdownEnabled) return;
    const current = chatSessions.get(chatId);
    if (!current || current.roomId !== roomId || current.status !== 'lobby') return;
    const msg = launchLobbyNow(chatId, prefix);
    notifyChatAndClients(chatId, msg, current);
  }, ms);
}

function refreshAllOpenLobbyCountdowns(prefix: string): void {
  for (const s of chatSessions.values()) {
    if (s.status === 'lobby') {
      armLobbyCountdown(s, prefix);
    }
  }
}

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
const lastFinishedVisualByChat = new Map<string, { snap: ChatSessionVisualSnapshot; savedAt: number }>();
const lastGamePrefsByChat = new Map<string, { catalogIndex: number; slug: string; mode: 'solo' | 'multiplayer'; level: GameLevel }>();

function computeVisualScore(s: ChatSessionState): number {
  const playerTop = s.players.reduce((m, p) => Math.max(m, p.score), 0);
  if (s.engine === 'snake') return s.snakeScore ?? playerTop;
  if (s.engine === '2048') return s.score2048 ?? playerTop;
  if (s.engine === 'miner') return s.minerScore ?? playerTop;
  if (s.engine === 'aircraft') return s.airScore ?? playerTop;
  if (s.engine === 'dicecasino') return s.casinoChips ?? 500;
  if (s.engine === 'football') return Math.max(playerTop, (s.footballGoals ?? 0) * 100);
  if (s.engine === 'wordcross') return s.crossScore ?? playerTop;
  if (s.engine === 'spelling') return s.spellingScore ?? playerTop;
  if (s.engine === 'trivia') return s.triviaScore ?? playerTop;
  if (s.engine === 'math') return s.mathScore ?? playerTop;
  if (s.engine === 'reaction') return s.reactScore ?? playerTop;
  return playerTop;
}

function toVisualSnapshot(s: ChatSessionState, forcedStatus?: 'lobby' | 'playing' | 'finished'): ChatSessionVisualSnapshot {
  const st = forcedStatus || s.status;
  let secondsRemaining: number | null = null;
  if (st === 'lobby' && s.expiresAt) {
    secondsRemaining = Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 1000));
  } else if (st === 'playing' && gameTimerEnabled && s.turnExpiresAt) {
    secondsRemaining = Math.max(0, Math.ceil((s.turnExpiresAt - Date.now()) / 1000));
  } else if (st === 'playing' && gameTimerEnabled) {
    secondsRemaining = gameTimerSeconds;
  }
  const activeQ = s.triviaQuestions && s.triviaIdx !== undefined ? s.triviaQuestions[s.triviaIdx] : undefined;
  return {
    chatId: s.chatId,
    title: s.title,
    slug: s.slug,
    engine: s.engine,
    status: st,
    mode: s.mode,
    difficulty: s.difficulty || 'Mid',
    score: computeVisualScore(s),
    players: s.players.map((p) => ({ ...p })),
    turnIndex: s.turnIndex,
    timerEnabled: st === 'lobby' ? lobbyCountdownEnabled : gameTimerEnabled,
    secondsRemaining,
    statusBanner: s.statusBanner,
    tttBoard: s.tttBoard ? [...s.tttBoard] : undefined,
    tttSize: s.tttSize,
    snakeBody: s.snakeBody ? s.snakeBody.map(([x, y]) => [x, y]) : undefined,
    snakeFood: s.snakeFood ? [s.snakeFood[0], s.snakeFood[1]] : undefined,
    snakeGrid: s.snakeGrid,
    snakeSnackMode: s.snakeSnackMode,
    snakeSnackIcon: s.snakeSnackIcon,
    grid2048: s.grid2048 ? [...s.grid2048] : undefined,
    size2048: s.size2048,
    minerGrid: s.minerGrid ? s.minerGrid.map((c) => ({ ...c })) : undefined,
    minerSize: s.minerSize,
    minerPos: s.minerPos ? [s.minerPos[0], s.minerPos[1]] : undefined,
    minerTarget: s.minerTarget,
    minerLives: s.minerLives,
    airLanes: s.airLanes,
    airJetLane: s.airJetLane,
    airEnemies: s.airEnemies ? s.airEnemies.map((e) => ({ ...e })) : undefined,
    airWave: s.airWave,
    airMaxWaves: s.airMaxWaves,
    airShields: s.airShields,
    mineCells: s.mineCells ? s.mineCells.map((c) => ({ ...c })) : null,
    mineSize: s.mineSize,
    mineCount: s.mineCount,
    footballRound: s.footballRound,
    footballMaxRounds: s.footballMaxRounds,
    footballGoals: s.footballGoals,
    footballSaves: s.footballSaves,
    footballLastZone: s.footballLastZone,
    footballKeeperZone: s.footballKeeperZone,
    casinoChips: s.casinoChips,
    casinoLastRoll: s.casinoLastRoll ? [s.casinoLastRoll[0], s.casinoLastRoll[1]] : undefined,
    wordleLen: s.wordleLen,
    wordleHistoryRaw: s.wordleHistoryRaw ? s.wordleHistoryRaw.map((h) => ({ ...h, states: [...h.states] })) : undefined,
    hangWord: s.hangWord,
    hangGuessed: s.hangGuessed ? [...s.hangGuessed] : undefined,
    hangLives: s.hangLives,
    crossPuzzle: s.crossPuzzle,
    crossSolvedAcross: s.crossSolvedAcross,
    crossSolvedDown: s.crossSolvedDown,
    spellingLang: s.spellingLang,
    spellingScrambled: s.spellingScrambled,
    spellingHint: s.spellingEntry?.hint,
    spellingLen: s.spellingEntry?.word.length,
    spellingRound: s.spellingRound,
    spellingMaxRounds: s.spellingMaxRounds,
    triviaQuestion: activeQ ? { q: activeQ.q, options: [...activeQ.options] } : undefined,
    triviaIdx: s.triviaIdx,
    triviaTotal: s.triviaQuestions?.length,
    mathPrompt: s.mathPrompt,
    mathRound: s.mathRound,
    mathMaxRounds: s.mathMaxRounds,
    memCards: s.memCards ? s.memCards.map((c) => ({ ...c })) : undefined,
    rpsMoves: s.rpsMoves ? [...s.rpsMoves] : undefined,
    rpsPlayerWins: s.rpsPlayerWins,
    rpsBotWins: s.rpsBotWins,
    rpsTarget: s.rpsTarget,
    simonSeq: s.simonSeq ? [...s.simonSeq] : undefined,
    simonReverse: s.simonReverse,
    reactPrompt: s.reactPrompt,
    reactRound: s.reactRound,
    wcgLastChar: s.wcgLastChar,
    wcgUsed: s.wcgUsed ? [...s.wcgUsed] : undefined,
    guessTries: s.guessTries,
  };
}

export function getChatSessionVisualSnapshot(
  chatId: string,
  includeRecentFinished = true
): ChatSessionVisualSnapshot | null {
  const active = chatSessions.get(chatId);
  if (active) return toVisualSnapshot(active);
  if (includeRecentFinished) {
    const rec = lastFinishedVisualByChat.get(chatId);
    if (rec && Date.now() - rec.savedAt < 15_000) {
      return rec.snap;
    }
  }
  return null;
}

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

function endChatSession(chatId: string, banner?: string): void {
  const existing = chatSessions.get(chatId);
  if (existing) {
    existing.statusBanner = banner || existing.statusBanner || `${existing.title} · Match Finished`;
    lastFinishedVisualByChat.set(chatId, {
      snap: toVisualSnapshot(existing, 'finished'),
      savedAt: Date.now(),
    });
    clearSessionTimers(existing);
  }
  chatSessions.delete(chatId);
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

function renderSnakeBoard(
  body: Array<[number, number]>,
  food: [number, number],
  grid: number,
  snackIcon = '🍎'
): string {
  const size = Math.min(grid, 10);
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      if (body[0][0] === x && body[0][1] === y) line += '🐲';
      else if (body.some(([bx, by], i) => i > 0 && bx === x && by === y)) line += '🟢';
      else if (food[0] === x && food[1] === y) line += snackIcon;
      else line += '⬛';
    }
    rows.push(line);
  }
  return rows.join('\n');
}

function parseDirectionSteps(rawInput: string): Array<[number, number]> | null {
  const dirMap: Record<string, [number, number]> = {
    up: [0, -1], u: [0, -1], w: [0, -1],
    down: [0, 1], d: [0, 1], s: [0, 1],
    left: [-1, 0], l: [-1, 0], a: [-1, 0],
    right: [1, 0], r: [1, 0],
  };
  const compact = rawInput
    .trim()
    .toLowerCase()
    .replace(/\s*(?:×|x|\*)\s*/g, '×');
  if (!compact) return null;
  const tokens = compact.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const steps: Array<[number, number]> = [];
  for (const tok of tokens) {
    const m = tok.match(/^(up|u|w|down|d|s|left|l|a|right|r)(?:×?(\d+))?$/i);
    if (!m) return null;
    const delta = dirMap[m[1].toLowerCase()];
    if (!delta) return null;
    const count = Math.min(12, Math.max(1, m[2] ? Number(m[2]) : 1));
    for (let i = 0; i < count; i++) {
      steps.push(delta);
      if (steps.length >= 16) break;
    }
    if (steps.length >= 16) break;
  }
  return steps.length > 0 ? steps : null;
}

function buildMinerCells(size: number, bombs: number): MinerCell[] {
  const total = size * size;
  const cells: MinerCell[] = Array.from({ length: total }, () => ({ kind: 'rock', dug: false }));
  cells[0] = { kind: 'empty', dug: true };
  const indices = Array.from({ length: total - 1 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
  let cursor = 0;
  for (let b = 0; b < Math.min(bombs, total - 5) && cursor < indices.length; b++) {
    cells[indices[cursor++]] = { kind: 'bomb', dug: false };
  }
  const diamonds = Math.max(2, Math.floor(size * 0.6));
  for (let d = 0; d < diamonds && cursor < indices.length; d++) {
    cells[indices[cursor++]] = { kind: 'diamond', dug: false };
  }
  const golds = Math.max(5, Math.floor(total * 0.28));
  for (let g = 0; g < golds && cursor < indices.length; g++) {
    cells[indices[cursor++]] = { kind: 'gold', dug: false };
  }
  return cells;
}

function renderMinerBoard(grid: MinerCell[], size: number, pos: [number, number]): string {
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let line = '';
    for (let x = 0; x < size; x++) {
      if (pos[0] === x && pos[1] === y) {
        line += '⛏️';
      } else {
        const cell = grid[y * size + x];
        if (!cell.dug) line += '🪨';
        else if (cell.kind === 'diamond') line += '💎';
        else if (cell.kind === 'gold') line += '🪙';
        else if (cell.kind === 'bomb') line += '💥';
        else line += '⬜';
      }
    }
    rows.push(line);
  }
  return rows.join('\n');
}

function spawnAircraftEnemy(lanes: number, wave: number): AircraftEnemy {
  const roll = Math.random();
  const kind: AircraftEnemy['kind'] = roll < 0.16 ? 'star' : roll < 0.4 ? 'bomber' : 'drone';
  return {
    lane: Math.floor(Math.random() * lanes),
    row: 0,
    kind,
    hp: kind === 'bomber' && wave >= 3 ? 2 : 1,
  };
}

function renderAircraftBoard(lanes: number, jetLane: number, enemies: AircraftEnemy[]): string {
  const rowsCount = 6;
  const header = Array.from({ length: lanes }, (_, i) => emojiNum(i + 1)).join('');
  const lines: string[] = [header];
  for (let r = 0; r < rowsCount; r++) {
    let rowStr = '';
    for (let l = 0; l < lanes; l++) {
      if (r === rowsCount - 1 && l === jetLane) {
        rowStr += '🚀';
      } else {
        const en = enemies.find((e) => e.row === r && e.lane === l);
        if (en) {
          rowStr += en.kind === 'star' ? '⭐' : en.kind === 'bomber' ? '💣' : '🛸';
        } else {
          rowStr += '🌌';
        }
      }
    }
    lines.push(rowStr);
  }
  return lines.join('\n');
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
  const norm = q.replace(/[\s_-]+/g, '');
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
        g.title.toLowerCase().replace(/[\s_-]+/g, '').includes(norm)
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
): { player: MultiplayerPlayer; isNew: boolean } {
  const existing = session.players.find((p) => p.id === senderId);
  if (existing) {
    return { player: existing, isNew: false };
  }
  const baseName = senderName.trim() || `Player ${session.players.length + 1}`;
  const hasSameName = session.players.some((p) => p.name.toLowerCase() === baseName.toLowerCase());
  const finalName = hasSameName ? `${baseName} #${session.players.length + 1}` : baseName;
  const symbol = PLAYER_SYMBOLS[session.players.length % PLAYER_SYMBOLS.length];
  const created: MultiplayerPlayer = { id: senderId, name: finalName, score: 0, symbol };
  session.players.push(created);
  return { player: created, isNew: true };
}

function armTurnTimeout(session: ChatSessionState, prefix: string): void {
  if (session.turnTimer) {
    clearTimeout(session.turnTimer);
    session.turnTimer = null;
  }
  if (!gameTimerEnabled || session.status !== 'playing') {
    session.turnExpiresAt = null;
    return;
  }
  const timeoutMs = getTurnTimeoutMs();
  const secsLabel = `${gameTimerSeconds}s`;
  session.turnExpiresAt = Date.now() + timeoutMs;
  const { chatId, roomId } = session;

  session.turnTimer = setTimeout(() => {
    if (!gameTimerEnabled) return;
    const cur = chatSessions.get(chatId);
    if (!cur || cur.roomId !== roomId || cur.status !== 'playing') return;

    cur.turnTimeoutsCount = (cur.turnTimeoutsCount || 0) + 1;

    // Auto-advance round-based games if rounds remain
    if (cur.engine === 'spelling' && (cur.spellingRound ?? 1) < (cur.spellingMaxRounds ?? 5)) {
      cur.spellingRound = (cur.spellingRound ?? 1) + 1;
      const words = getWordsForLanguage(cur.spellingLang || 'world');
      cur.spellingEntry = words[Math.floor(Math.random() * words.length)];
      cur.spellingScrambled = scrambleWord(cur.spellingEntry.word);
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *${secsLabel} Quick-Play Time Up!* Skipped to Round ${cur.spellingRound}/${cur.spellingMaxRounds}\n🌐 *${cur.spellingEntry.language}*\n🔤 *Letters:* \`${cur.spellingScrambled}\`\n💡 *Hint:* ${cur.spellingEntry.hint}`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    if (cur.engine === 'football' && (cur.footballRound ?? 1) < (cur.footballMaxRounds ?? 5)) {
      cur.footballRound = (cur.footballRound ?? 1) + 1;
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *${secsLabel} Shot Clock Expired!* Keeper takes the ball!\n⚽ Kick *${cur.footballRound}/${cur.footballMaxRounds}* — Reply *1-5* right now!`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    if (cur.engine === 'trivia' && (cur.triviaIdx ?? 0) + 1 < (cur.triviaQuestions?.length || 1)) {
      cur.triviaIdx = (cur.triviaIdx ?? 0) + 1;
      const nextQ = cur.triviaQuestions![cur.triviaIdx];
      const opts = nextQ.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n');
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *${secsLabel} Time Up!* Moving to Question ${cur.triviaIdx + 1}/${cur.triviaQuestions!.length}:\n${nextQ.q}\n\n${opts}`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    if (cur.mode === 'multiplayer' && cur.players.length >= 2 && cur.turnTimeoutsCount < 3) {
      cur.turnIndex = (cur.turnIndex + 1) % cur.players.length;
      const nextP = cur.players[cur.turnIndex];
      armTurnTimeout(cur, prefix);
      const msg = `⏱️ *${secsLabel} Turn Timeout!* Next turn: ${nextP.symbol} *${nextP.name}*`;
      cur.lastMessage = msg;
      notifyChatAndClients(chatId, msg, cur);
      return;
    }

    // Close idle session cleanly after timeout
    const lb = cur.mode === 'multiplayer' && cur.players.length > 0 ? `\n\n🏆 *Standings:*\n${formatLeaderboard(cur.players)}` : '';
    const endMsg = `⏱️ *${secsLabel} Quick-Play Time Up!* Match *${cur.title}* ended.${lb}\n\nPlay again: \`${prefix}start ${cur.slug}\``;
    endChatSession(chatId);
    notifyChatAndClients(chatId, endMsg);
  }, timeoutMs);
}

function buildPlayingBoardMessage(session: ChatSessionState, prefix: string): string {
  const isMp = session.mode === 'multiplayer';
  const roster = isMp
    ? `\n👥 *Players (${session.players.length}):* ${session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ')}`
    : '';
  const clockNote = getBoardClockNote();

  if (session.engine === 'tictactoe') {
    const size = session.tttSize!;
    const current = session.players[session.turnIndex] || session.players[0];
    const hasHumanOpponent = isMp && session.players.length >= 2;
    return `🎮 *${session.title}* (#${session.gameDef?.id || 1})${isMp ? ' · *MULTIPLAYER*' : ''}${roster}\n${
      hasHumanOpponent
        ? `👉 Turn: ${current.symbol} *${current.name}*`
        : isMp
        ? `You are ❌ · Waiting for opponent (currently vs Bot — another player can still type \`${prefix}enter\` to join!)`
        : 'You are ❌ · Bot is ⭕'
    } · ${clockNote}\n\n${renderTttBoard(session.tttBoard!, size)}\n\nReply with a square number (*1-${size * size}*) or \`${prefix}stop\`.`;
  }

  if (session.engine === 'wordle') {
    return `🟩 *${session.title}* (#${session.gameDef?.id || 1})${roster}\nGuess the hidden *${session.wordleLen}-letter* word! · ${clockNote}\n🟩 Exact · 🟨 Wrong Spot · ⬛ Miss\n\nReply directly with a *${session.wordleLen}-letter* word!`;
  }

  if (session.engine === 'trivia') {
    const first = session.triviaQuestions![session.triviaIdx || 0];
    const opts = first.options.map((o, i) => `${emojiNum(i + 1)} *${o}*`).join('\n');
    return `🧠 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n${clockNote}\n\n*Question 1/${session.triviaQuestions!.length}:*\n${first.q}\n\n${opts}\n\nReply *1-4*!`;
  }

  if (session.engine === 'math') {
    const q = makeMathQ(session.mathMode || 'arithmetic');
    session.mathAnswer = q.answer;
    session.mathPrompt = q.prompt;
    return `⚡ *${session.title}* (#${session.gameDef?.id || 1})${roster}\nRound 1/${session.mathMaxRounds} · ${clockNote}: ${q.prompt}\n\nReply with the answer!`;
  }

  if (session.engine === 'hangman') {
    const word = session.hangWord!;
    const masked = word.split('').map(() => '⬜').join(' ');
    const hearts = '❤️'.repeat(Math.max(1, session.hangLives || 6));
    return `🔤 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n${hearts} (${session.hangLives} lives) · ${clockNote}\n*${masked}* (${word.length} letters)\n\nReply with a single letter *A-Z*!`;
  }

  if (session.engine === 'rps') {
    const slug = String(session.gameDef?.variantConfig?.mode || 'classic');
    const ruleSet = RPS_SETS[slug] || RPS_SETS.classic;
    const list = ruleSet.moves.map((m, i) => `${emojiNum(i + 1)} ${ruleSet.emojis[m] || '🎯'} *${m}*`).join('  ');
    return `⚔️ *${session.title}* (#${session.gameDef?.id || 1})${roster}\nFirst to *${session.rpsTarget}* wins! · ${clockNote}\n${list}\n\nReply with your move name or number!`;
  }

  if (session.engine === 'snake') {
    const icon = session.snakeSnackIcon || '🍎';
    const label = session.snakeSnackMode ? '🍔 *SNACK DASH*' : '🐲 *SERPENT*';
    return `${label} — *${session.title}*${roster}\n🐲 Head · 🟢 Body · ${icon} Snack · *Score: ${session.snakeScore}* · ${clockNote}\n\n${renderSnakeBoard(session.snakeBody!, session.snakeFood!, session.snakeGrid!, icon)}\n\nReply \`up\`, \`down\`, \`left\`, \`right\` — or multi-step like \`up×3\`, \`right×4\`, \`up×2 right×3\`.`;
  }

  if (session.engine === 'miner') {
    return `⛏️ *${session.title}* (#${session.gameDef?.id || 1})${roster}\n💎 Target: *${session.minerTarget} pts* · Score: *${session.minerScore}* · ❤️ Lives: *${session.minerLives}* · ${clockNote}\n\n${renderMinerBoard(session.minerGrid!, session.minerSize!, session.minerPos!)}\n\nReply \`up/down/left/right\`, multi-step like \`right×2 down×2\`, or \`row col\`.`;
  }

  if (session.engine === 'aircraft') {
    return `✈️ *${session.title}* (#${session.gameDef?.id || 1})${roster}\n🚀 Wave *${session.airWave}/${session.airMaxWaves}* · Score: *${session.airScore}* · 🛡️ Shields: *${session.airShields}* · ${clockNote}\n\n${renderAircraftBoard(session.airLanes!, session.airJetLane!, session.airEnemies!)}\n\nReply \`left\`, \`right\`, \`fire\`, or lane *1-${session.airLanes}*!`;
  }

  if (session.engine === 'football') {
    const zones = FOOTBALL_ZONES.map((z, i) => `${emojiNum(i + 1)} *${z}*`).join(' · ');
    return `⚽ *${session.title}* (#${session.gameDef?.id || 1})${roster}\n🥅 *3D PENALTY SHOOTOUT* · ${clockNote}\nKick *1/${session.footballMaxRounds}* · Score: *0 Goals*\n\n🎯 *Pick Target Corner:*\n${zones}\n\nReply *1-5* (or \`left\`, \`center\`, \`right\`) to shoot!`;
  }

  if (session.engine === 'dicecasino') {
    return `🎰 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n🎲 *3D DICE CASINO* · Bankroll: *💰 ${session.casinoChips} chips* · ${clockNote}\n\n🎯 *Place Your Bet:*\n1️⃣ *low* (Sum 2-6 · 2x)\n2️⃣ *7* (Lucky 7 · 4x)\n3️⃣ *high* (Sum 8-12 · 2x)\n4️⃣ *doubles* (Same faces · 5x)\n\nReply \`low\`, \`7\`, \`high\`, or \`doubles\` (optional bet e.g. \`high 100\`)!`;
  }

  if (session.engine === 'wordcross') {
    const puz = session.crossPuzzle!;
    return `🧩 *${session.title}* (${puz.language})${roster}\n✨ *3D WORDS CROSS* · ${clockNote}\n\n${renderCrosswordBoard(puz, Boolean(session.crossSolvedAcross), Boolean(session.crossSolvedDown))}\n\n➡️ *ACROSS:* ${puz.across.clue}\n⬇️ *DOWN:* ${puz.down.clue}\n\nReply with either word (or \`across WORD\` / \`down WORD\`)!`;
  }

  if (session.engine === 'spelling') {
    const entry = session.spellingEntry!;
    const scrambled = session.spellingScrambled || scrambleWord(entry.word);
    session.spellingScrambled = scrambled;
    return `🐝 *${session.title}* (${entry.language})${roster}\nRound *${session.spellingRound}/${session.spellingMaxRounds}* · ${clockNote}\n\n🔤 *Unscramble & Spell:* \`${scrambled}\`\n💡 *Meaning / Clue:* ${entry.hint}\n📏 *Length:* ${entry.word.length} letters\n\nReply with the correctly spelled word!`;
  }

  if (session.engine === '2048') {
    return `🧩 *${session.title}* (#${session.gameDef?.id || 1})${roster}\n🎯 Target: *${session.target2048}* · *Score: ${session.score2048}* · ${clockNote}\n\n${render2048(session.grid2048!, session.size2048!)}\n\nReply \`up\`, \`down\`, \`left\`, \`right\` (or \`w/a/s/d\`).`;
  }

  if (session.engine === 'minesweeper') {
    return `💣 *${session.title}* (#${session.gameDef?.id || 1})${roster}\nGrid *${session.mineSize}x${session.mineSize}* · *${session.mineCount} mines* · ${clockNote}\n\n${renderMineBoard(session.mineCells || null, session.mineSize!)}\n\nReply \`row col\` (e.g. \`2 3\`) to open or \`f 2 3\` to 🚩 flag.`;
  }

  if (session.engine === 'memory') {
    return `🃏 *${session.title}* (#${session.gameDef?.id || 1})${roster}\nMatch all pairs! · ${clockNote}\n\n${renderMemoryBoard(session.memCards!)}\n\nReply two slot numbers (e.g. \`1 4\`) to flip!`;
  }

  if (session.engine === 'simon') {
    const padEmojis = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];
    const seqDisplay = session.simonSeq!.map((d) => `${padEmojis[(d - 1) % padEmojis.length]}${emojiNum(d)}`).join(' ');
    return `🎛️ *${session.title}* (#${session.gameDef?.id || 1})${roster}\nSequence: ${seqDisplay} · ${clockNote}\nReply digits ${session.simonReverse ? 'in *REVERSE*' : 'in order'} (e.g. \`${(session.simonReverse ? [...session.simonSeq!].reverse() : session.simonSeq!).join('')}\`).`;
  }

  if (session.engine === 'wcg') {
    return `🔗 *Word Chain Game*${roster} · ${clockNote}\nStarting word: *BOT* ➜ Reply a word starting with *T*!`;
  }

  if (session.engine === 'guess') {
    return `🎯 *Number Guess (1-100)*${roster} · ${clockNote}\nReply directly with your guess!`;
  }

  return `⚡ *${session.title}* (#${session.gameDef?.id || 1})${roster} · ${clockNote}\n${session.reactPrompt}\n\n(Send \`${prefix}stop\` anytime to end.)`;
}

function initializeGameState(
  chatId: string,
  game: GameDefinition | null,
  customEngine: 'wcg' | 'guess' | null,
  mode: 'solo' | 'multiplayer',
  status: 'lobby' | 'playing',
  hostId: string,
  hostName: string,
  langOverride?: string
): ChatSessionState {
  const existing = chatSessions.get(chatId);
  if (existing) clearSessionTimers(existing);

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
    difficulty: game ? normalizeGameLevel(game.difficulty) : 'Mid',
    mode,
    status,
    hostId,
    hostName,
    players: [{ id: hostId, name: hostName, score: 0, symbol: PLAYER_SYMBOLS[0] }],
    turnIndex: 0,
    expiresAt: status === 'lobby' && lobbyCountdownEnabled ? Date.now() + lobbyCountdownSeconds * 1000 : null,
    lobbyTimer: null,
    turnTimer: null,
    turnExpiresAt: null,
    turnTimeoutsCount: 0,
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
    session.wordleHistoryRaw = [];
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
    session.mathPrompt = q.prompt;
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
    session.snakeSnackMode = Boolean(cfg.snackMode);
    session.snakeSnackIcon = cfg.snackMode
      ? SNACK_ICONS[Math.floor(Math.random() * SNACK_ICONS.length)]
      : '🍎';
  } else if (engine === 'miner') {
    const size = Math.min(7, Math.max(5, Number(cfg.size || 6)));
    const bombs = Number(cfg.bombs || 5);
    session.minerSize = size;
    session.minerGrid = buildMinerCells(size, bombs);
    session.minerPos = [0, 0];
    session.minerScore = 0;
    session.minerTarget = Number(cfg.target || 150);
    session.minerLives = 3;
  } else if (engine === 'aircraft') {
    const lanes = Math.min(7, Math.max(5, Number(cfg.lanes || 7)));
    session.airLanes = lanes;
    session.airJetLane = Math.floor(lanes / 2);
    session.airWave = 1;
    session.airMaxWaves = Number(cfg.waves || 6);
    session.airShields = Number(cfg.shields || 3);
    session.airScore = 0;
    session.airKills = 0;
    session.airEnemies = [spawnAircraftEnemy(lanes, 1), spawnAircraftEnemy(lanes, 1)];
    if (session.airEnemies[1].lane === session.airEnemies[0].lane) {
      session.airEnemies[1].lane = (session.airEnemies[0].lane + 2) % lanes;
    }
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
    const lang = langOverride || String(cfg.lang || 'world');
    session.crossPuzzle = pickCrosswordForLanguage(lang);
    session.crossSolvedAcross = false;
    session.crossSolvedDown = false;
    session.crossScore = 0;
  } else if (engine === 'spelling') {
    const lang = langOverride || String(cfg.lang || 'world');
    const bank = getWordsForLanguage(lang);
    session.spellingLang = lang;
    session.spellingEntry = bank[Math.floor(Math.random() * bank.length)];
    session.spellingScrambled = scrambleWord(session.spellingEntry.word);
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
  armTurnTimeout(session, prefix);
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
  senderName: string,
  langOverride?: string,
  skipLobbyCountdown = false
): string {
  const mode = multiplayer ? 'multiplayer' : 'solo';
  const initialStatus = multiplayer && !skipLobbyCountdown ? 'lobby' : 'playing';
  lastFinishedVisualByChat.delete(chatId);
  if (game) {
    const idx = GAMES_CATALOG.findIndex((g) => g.slug === game.slug);
    lastGamePrefsByChat.set(chatId, {
      catalogIndex: idx >= 0 ? idx : 0,
      slug: game.slug,
      mode,
      level: normalizeGameLevel(game.difficulty),
    });
  }
  const session = initializeGameState(
    chatId,
    game,
    customEngine,
    mode,
    initialStatus,
    senderId,
    senderName,
    langOverride
  );

  if (!multiplayer || skipLobbyCountdown) {
    const msg = buildPlayingBoardMessage(session, prefix);
    armTurnTimeout(session, prefix);
    session.lastMessage = msg;
    return `${msg}\n\n👥 _Prefer friends instead of Bot? Start unlimited multiplayer with \`${prefix}mp ${session.slug}\`!_`;
  }

  armLobbyCountdown(session, prefix);

  const countdownLine = lobbyCountdownEnabled
    ? `*${lobbyCountdownSeconds} seconds*`
    : `*OFF (Manual Start with \`${prefix}go\`)*`;

  const openMsg = `🎮 *MULTIPLAYER LOBBY OPEN!*
🏆 *Game:* *${session.title}* (${session.difficulty || 'Mid'})
👑 *Host:* *${senderName}*
👥 *Player Limit:* ♾️ *Unlimited*
⏳ *Countdown:* ${countdownLine} · *Turn Timer:* *${gameTimerEnabled ? `${gameTimerSeconds}s` : 'OFF'}*

👉 *Other players: type \`${prefix}enter\` (or \`enter\`) right now to join!*
⚡ *Players joined (1):* ${session.players[0].symbol} *${senderName}*

_(Host can type \`${prefix}go\` to start immediately once everyone enters.)_`;
  session.lastMessage = openMsg;
  return openMsg;
}

export function hasActiveChatGame(chatId: string): boolean {
  return chatSessions.has(chatId);
}

export function hasActiveMultiplayerGame(chatId: string): boolean {
  const s = chatSessions.get(chatId);
  return Boolean(s && s.mode === 'multiplayer' && (s.status === 'lobby' || s.status === 'playing'));
}

export function handleActiveGameReply(
  chatId: string,
  rawInput: string,
  prefix: string,
  senderId = 'player',
  senderName = 'Player',
  allowStop = true
): string | null {
  const session = chatSessions.get(chatId);
  if (!session) return null;

  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  if (allowStop && (lower === 'stop' || lower === 'quit' || lower === 'end' || lower === 'exit')) {
    const lb = session.mode === 'multiplayer' && session.players.length > 0 ? `\n\n🏆 *Final Standings:*\n${formatLeaderboard(session.players)}` : '';
    endChatSession(chatId);
    return `🛑 Ended *${session.title}*.${lb}\n\nSend \`${prefix}start\` or \`${prefix}mp <game>\` to play again.`;
  }

  // While lobby is counting down, accept enter / go cleanly even without prefix
  if (session.status === 'lobby') {
    if (lower === 'enter' || lower === 'join') {
      const { player, isNew } = ensurePlayerInSession(session, senderId, senderName);
      const countdownStatus = session.expiresAt
        ? `*${Math.max(1, Math.ceil((session.expiresAt - Date.now()) / 1000))}s* (or \`${prefix}go\` to launch now)`
        : `*OFF* (waiting for host \`${prefix}go\`)`;
      const roster = session.players.map((p) => `${p.symbol} *${p.name}*`).join(', ');
      const headline = isNew
        ? `✅ ${player.symbol} *${player.name} joined the match!*`
        : `ℹ️ ${player.symbol} *${player.name}* is already in the lobby!`;
      const msg = `${headline}\n👥 *Players (${session.players.length} / ♾️):* ${roster}\n⏳ *Starts in:* ${countdownStatus}`;
      session.lastMessage = msg;
      notifyChatAndClients(chatId, '', session);
      return msg;
    }
    if (allowStop && (lower === 'go' || lower === 'begin')) {
      const msg = launchLobbyNow(chatId, prefix);
      notifyChatAndClients(chatId, '', session);
      return msg;
    }
    return null;
  }

  // In multiplayer, make sure active participants are tracked on leaderboard strictly by senderId
  const actor =
    session.mode === 'multiplayer'
      ? ensurePlayerInSession(session, senderId, senderName).player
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
      if (actor.id !== expected.id) {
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
      return `${renderTttBoard(board, size)}\n\n${expected.symbol} *${expected.name}* played *${pos + 1}*.\n👉 Next turn: ${nextP.symbol} *${nextP.name}* (${getShortClockBadge()})`;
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
    const states = word
      .split('')
      .map((ch, idx): 'hit' | 'near' | 'miss' => (target[idx] === ch ? 'hit' : target.includes(ch) ? 'near' : 'miss'));
    const tiles = states.map((s) => (s === 'hit' ? '🟩' : s === 'near' ? '🟨' : '⬛')).join('');
    const letters = word.split('').map((c) => `*${c}*`).join(' ');
    session.wordleHistory!.push(`${tiles}  ${letters}`);
    if (!session.wordleHistoryRaw) session.wordleHistoryRaw = [];
    session.wordleHistoryRaw.push({ word, states });
    if (word === target) {
      actor.score += 100;
      const tries = session.wordleHistory!.length;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId, `Solved ${target}!`);
      return `${session.wordleHistory!.join('\n')}\n\n🎉 *${actor.name}* solved *${target}* in ${tries}/6!${lb}`;
    }
    if (session.wordleHistory!.length >= 6) {
      endChatSession(chatId, `Word was ${target}`);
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
    return `${feedback}\n\n🧠 *Question ${session.triviaIdx + 1}/${qs.length}:* (${getShortClockBadge()})\n${nextQ.q}\n\n${opts}`;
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
    session.mathPrompt = nextQ.prompt;
    return `${msg}\nRound ${session.mathRound}/${session.mathMaxRounds} (${getShortClockBadge()}): ${nextQ.prompt}`;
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
    const steps = parseDirectionSteps(trimmed);
    if (!steps) return null;
    const grid = session.snakeGrid!;
    const body = session.snakeBody!;
    let ateCount = 0;

    for (const delta of steps) {
      let nx = body[0][0] + delta[0];
      let ny = body[0][1] + delta[1];
      if (session.snakeWrap) {
        nx = (nx + grid) % grid;
        ny = (ny + grid) % grid;
      } else if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) {
        const score = session.snakeScore ?? 0;
        const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
        endChatSession(chatId);
        return `💥 Hit the wall! *Game Over* · Final Score: *${score}*${lb}`;
      }
      if (body.some(([bx, by]) => bx === nx && by === ny)) {
        const score = session.snakeScore ?? 0;
        const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
        endChatSession(chatId);
        return `💥 Ran into tail! *Game Over* · Final Score: *${score}*${lb}`;
      }
      body.unshift([nx, ny]);
      const food = session.snakeFood!;
      if (nx === food[0] && ny === food[1]) {
        session.snakeScore = (session.snakeScore ?? 0) + 10;
        actor.score += 10;
        ateCount += 1;
        session.snakeFood = [Math.floor(Math.random() * grid), Math.floor(Math.random() * grid)];
        if (session.snakeSnackMode) {
          session.snakeSnackIcon = SNACK_ICONS[Math.floor(Math.random() * SNACK_ICONS.length)];
        }
      } else {
        body.pop();
      }
    }

    const icon = session.snakeSnackIcon || '🍎';
    const eatNote = ateCount > 0 ? ` · 🍽️ *+${ateCount * 10} pts!*` : '';
    return `${session.snakeSnackMode ? '🍔' : '🐲'} *Score: ${session.snakeScore}* (${steps.length} step${steps.length > 1 ? 's' : ''} by *${actor.name}*${eatNote} · ${getShortClockBadge()})\n${renderSnakeBoard(body, session.snakeFood!, grid, icon)}\nReply \`up\`, \`down\`, \`left\`, \`right\` or \`up×3\`, \`right×4\`.`;
  }

  if (session.engine === 'miner') {
    const size = session.minerSize!;
    const grid = session.minerGrid!;
    const pos = session.minerPos!;
    let steps = parseDirectionSteps(trimmed);
    const coordMatch = trimmed.match(/^(\d+)\s+(\d+)$/);
    if (!steps && coordMatch) {
      const tx = Number(coordMatch[2]) - 1;
      const ty = Number(coordMatch[1]) - 1;
      if (tx >= 0 && tx < size && ty >= 0 && ty < size) {
        pos[0] = tx;
        pos[1] = ty;
        steps = [[0, 0]];
      }
    }
    if (!steps) return null;

    const events: string[] = [];
    for (const delta of steps) {
      const nx = Math.max(0, Math.min(size - 1, pos[0] + delta[0]));
      const ny = Math.max(0, Math.min(size - 1, pos[1] + delta[1]));
      pos[0] = nx;
      pos[1] = ny;
      const cell = grid[ny * size + nx];
      if (!cell.dug) {
        cell.dug = true;
        if (cell.kind === 'diamond') {
          session.minerScore = (session.minerScore ?? 0) + 60;
          actor.score += 60;
          events.push('💎 Diamond (+60)');
        } else if (cell.kind === 'gold') {
          session.minerScore = (session.minerScore ?? 0) + 25;
          actor.score += 25;
          events.push('🪙 Gold (+25)');
        } else if (cell.kind === 'bomb') {
          session.minerLives = (session.minerLives ?? 3) - 1;
          events.push('💥 Bomb! (-1 ❤️)');
          if ((session.minerLives ?? 0) <= 0) {
            const finalScore = session.minerScore ?? 0;
            const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
            endChatSession(chatId);
            return `${renderMinerBoard(grid, size, pos)}\n\n💥 *SHAFT COLLAPSED!* Final Score: *${finalScore}*${lb}`;
          }
        }
        if ((session.minerScore ?? 0) >= (session.minerTarget ?? 150)) {
          const finalScore = session.minerScore ?? 0;
          const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
          endChatSession(chatId);
          return `${renderMinerBoard(grid, size, pos)}\n\n🏆 *MOTHERLODE VICTORY!* *${actor.name}* hit *${finalScore}* pts!${lb}`;
        }
      }
    }

    return `⛏️ *Score: ${session.minerScore}/${session.minerTarget}* · ❤️ *${session.minerLives}*\n${
      events.length > 0 ? `✨ ${events.join(' · ')}\n` : ''
    }${renderMinerBoard(grid, size, pos)}\n\nReply \`up/down/left/right\`, \`right×2\`, or \`row col\`.`;
  }

  if (session.engine === 'aircraft') {
    const lanes = session.airLanes!;
    let jetLane = session.airJetLane!;
    const enemies = session.airEnemies!;
    let acted = false;
    let shotFired = false;

    const tokens = lower.replace(/×/g, ' ').split(/[\s,]+/).filter(Boolean);
    if (/^[1-9]$/.test(trimmed)) {
      const targetLane = Number(trimmed) - 1;
      if (targetLane >= 0 && targetLane < lanes) {
        jetLane = targetLane;
        shotFired = true;
        acted = true;
      }
    } else {
      for (const tok of tokens) {
        if (tok === 'left' || tok === 'l' || tok === 'a') {
          jetLane = Math.max(0, jetLane - 1);
          acted = true;
        } else if (tok === 'right' || tok === 'r' || tok === 'd') {
          jetLane = Math.min(lanes - 1, jetLane + 1);
          acted = true;
        } else if (tok === 'fire' || tok === 'shoot' || tok === 'f' || tok === 'up' || tok === 'w' || tok === 'space') {
          shotFired = true;
          acted = true;
        } else if (tok === 'center' || tok === 'mid' || tok === 'c') {
          jetLane = Math.floor(lanes / 2);
          shotFired = true;
          acted = true;
        }
      }
    }
    if (!acted) return null;
    session.airJetLane = jetLane;

    const notes: string[] = [];
    if (shotFired) {
      const targetIdx = enemies
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.lane === jetLane && e.kind !== 'star')
        .sort((a, b) => b.e.row - a.e.row)[0]?.i;
      if (targetIdx !== undefined) {
        const hit = enemies[targetIdx];
        hit.hp -= 1;
        if (hit.hp <= 0) {
          const pts = hit.kind === 'bomber' ? 60 : 35;
          session.airScore = (session.airScore ?? 0) + pts;
          session.airKills = (session.airKills ?? 0) + 1;
          actor.score += pts;
          enemies.splice(targetIdx, 1);
          notes.push(`🎯 Destroyed ${hit.kind === 'bomber' ? '💣 Bomber' : '🛸 Drone'} (+${pts})`);
        } else {
          notes.push('💥 Hit bomber armor!');
        }
      } else {
        notes.push('🔫 Laser fired!');
      }
    }

    // Advance enemies 1 row & resolve bottom row
    for (let i = enemies.length - 1; i >= 0; i--) {
      enemies[i].row += 1;
      if (enemies[i].row >= 5) {
        const en = enemies[i];
        enemies.splice(i, 1);
        if (en.lane === jetLane) {
          if (en.kind === 'star') {
            session.airScore = (session.airScore ?? 0) + 50;
            session.airShields = Math.min(5, (session.airShields ?? 3) + 1);
            actor.score += 50;
            notes.push('⭐ Star Shield +1!');
          } else {
            session.airShields = (session.airShields ?? 3) - 1;
            notes.push('💥 Hull Hit! (-1 🛡️)');
            if ((session.airShields ?? 0) <= 0) {
              const finalScore = session.airScore ?? 0;
              const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
              endChatSession(chatId);
              return `${renderAircraftBoard(lanes, jetLane, enemies)}\n\n💥 *MAYDAY — JET DOWN!* Final Score: *${finalScore}*${lb}`;
            }
          }
        }
      }
    }

    const nextWave = Math.min(session.airMaxWaves ?? 6, 1 + Math.floor((session.airKills ?? 0) / 3));
    session.airWave = nextWave;
    if ((session.airKills ?? 0) >= (session.airMaxWaves ?? 6) * 3) {
      const finalScore = session.airScore ?? 0;
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      endChatSession(chatId);
      return `${renderAircraftBoard(lanes, jetLane, enemies)}\n\n🏆 *SKY SECTOR CLEARED!* Final Score: *${finalScore}*${lb}`;
    }

    if (enemies.length < 4) {
      enemies.push(spawnAircraftEnemy(lanes, nextWave));
    }

    return `✈️ *Wave ${session.airWave}/${session.airMaxWaves}* · Score: *${session.airScore}* · 🛡️ *${session.airShields}*\n${
      notes.length > 0 ? `${notes.join(' · ')}\n` : ''
    }${renderAircraftBoard(lanes, jetLane, enemies)}\n\nReply \`left\`, \`right\`, \`fire\`, or lane *1-${lanes}*.`;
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
    session.footballLastZone = zoneIdx;
    session.footballKeeperZone = keeperZone;
    const round = session.footballRound ?? 1;
    const maxRounds = session.footballMaxRounds ?? 5;
    const shotLine = goal
      ? `⚽🔥 *GOAL!* *${actor.name}* fired into *${FOOTBALL_ZONES[zoneIdx]}* past the keeper diving *${FOOTBALL_ZONES[keeperZone]}*! (+100 pts)`
      : `🧤 *SAVED!* Keeper guessed *${FOOTBALL_ZONES[keeperZone]}* and blocked *${actor.name}*!`;

    if (round >= maxRounds) {
      const lb = session.mode === 'multiplayer' ? `\n\n${formatLeaderboard(session.players)}` : '';
      const totalGoals = session.footballGoals ?? 0;
      const totalSaves = session.footballSaves ?? 0;
      endChatSession(chatId, `Full Time ${totalGoals}-${totalSaves}`);
      return `${shotLine}\n\n🏟️ *FULL TIME!* You: *${totalGoals}* vs Keeper: *${totalSaves}*${lb}\n\nPlay again: \`${prefix}football\``;
    }
    session.footballRound = round + 1;
    const zones = FOOTBALL_ZONES.map((z, i) => `${emojiNum(i + 1)} *${z}*`).join(' · ');
    return `${shotLine}\n\nKick *${session.footballRound}/${maxRounds}* · Goals: *${session.footballGoals}* (${getShortClockBadge()})\n${zones}`;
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

    return `${diceDisplay}\n${outcome}\n\nPlace next bet (${getShortClockBadge()}): \`low\`, \`7\`, \`high\`, or \`doubles\``;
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
      return `❌ *${cleanGuess}* did not match the unsolved Across/Down clues. Try again (${getShortClockBadge()})!`;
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
    session.spellingScrambled = scrambleWord(nextEntry.word);
    return `${feedback}\n\n🐝 *Round ${session.spellingRound}/${maxRounds}* · 🌐 *${nextEntry.language}* (${getShortClockBadge()})\n🔤 *Letters:* \`${session.spellingScrambled}\`\n💡 *Hint:* ${nextEntry.hint}`;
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

  if (cleanCmd === 'offgametimer' || cleanCmd === 'timeroff' || cleanCmd === 'gametimeroff') {
    gameTimerEnabled = false;
    refreshAllActiveTurnTimers(prefix);
    return `⏸️ *Game Timer Turned OFF (.offgametimer)*\n• Games now run with *no time limit* (auto-timeout & round skip disabled).\n• Turn back on anytime with \`${prefix}ongametimer\` or \`${prefix}setgametimer 30\`.`;
  }

  if (cleanCmd === 'ongametimer' || cleanCmd === 'timeron' || cleanCmd === 'gametimeron') {
    gameTimerEnabled = true;
    refreshAllActiveTurnTimers(prefix);
    return `⏱️ *Game Timer Turned ON (.ongametimer)*\n• Turn clock is now active at *${gameTimerSeconds}s*.\n• Adjust duration anytime with \`${prefix}setgametimer <seconds>\` or turn off with \`${prefix}offgametimer\`.`;
  }

  if (cleanCmd === 'setgametimer' || cleanCmd === 'gametimer') {
    if (!trimmed) {
      return `⏱️ *Game Timer Settings*\n• *Status:* ${gameTimerEnabled ? 'ON' : 'OFF'}\n• *Turn Duration:* *${gameTimerSeconds}s*\n\n*Commands:*\n• \`${prefix}setgametimer 45\` (or \`60s\`, \`2m\`) — Set turn timer (5s–3600s)\n• \`${prefix}offgametimer\` — Disable game turn timeouts\n• \`${prefix}ongametimer\` — Re-enable game turn timeouts`;
    }
    const low = trimmed.toLowerCase();
    if (low === 'off' || low === '0' || low === 'disable') {
      gameTimerEnabled = false;
      refreshAllActiveTurnTimers(prefix);
      return `⏸️ *Game Timer Turned OFF (.offgametimer)*\n• Games now run with *no time limit*.\n• Re-enable with \`${prefix}ongametimer\` or \`${prefix}setgametimer 30\`.`;
    }
    if (low === 'on' || low === 'default' || low === 'reset') {
      if (low === 'default' || low === 'reset') gameTimerSeconds = 30;
      gameTimerEnabled = true;
      refreshAllActiveTurnTimers(prefix);
      return `⏱️ *Game Timer Turned ON (.ongametimer)*\n• Turn clock set to *${gameTimerSeconds}s*.`;
    }
    const parsed = parseGameTimerDuration(trimmed);
    if (!parsed) {
      return `Usage: \`${prefix}setgametimer <seconds>\` (e.g. \`${prefix}setgametimer 45\`, \`${prefix}setgametimer 2m\`, \`${prefix}offgametimer\`, \`${prefix}ongametimer\`).`;
    }
    gameTimerSeconds = parsed;
    gameTimerEnabled = true;
    refreshAllActiveTurnTimers(prefix);
    return `⏱️ *Game Timer Updated (.setgametimer)*\n• Turn timeout set to *${gameTimerSeconds}s* (Timer: *ON*).\n• Disable anytime with \`${prefix}offgametimer\`.`;
  }

  if (cleanCmd === 'offcountdown' || cleanCmd === 'countdownoff') {
    lobbyCountdownEnabled = false;
    refreshAllOpenLobbyCountdowns(prefix);
    return `⏸️ *Lobby Countdown Turned OFF (.offcountdown)*\n• Multiplayer lobbies stay open with *no auto-start countdown* until the host types \`${prefix}go\`.\n• Turn back on anytime with \`${prefix}oncountdown\` or \`${prefix}setcountdown 40\`.`;
  }

  if (cleanCmd === 'oncountdown' || cleanCmd === 'countdownon') {
    lobbyCountdownEnabled = true;
    refreshAllOpenLobbyCountdowns(prefix);
    return `⏳ *Lobby Countdown Turned ON (.oncountdown)*\n• Multiplayer join countdown is now active at *${lobbyCountdownSeconds}s*.\n• Adjust duration anytime with \`${prefix}setcountdown <seconds>\` or turn off with \`${prefix}offcountdown\`.`;
  }

  if (cleanCmd === 'setcountdown' || cleanCmd === 'countdown') {
    if (!trimmed) {
      return `⏳ *Lobby Countdown Settings*\n• *Status:* ${lobbyCountdownEnabled ? 'ON' : 'OFF'}\n• *Duration:* *${lobbyCountdownSeconds}s*\n\n*Commands:*\n• \`${prefix}setcountdown 20\` (or \`60s\`, \`2m\`) — Set lobby wait countdown (5s–3600s)\n• \`${prefix}offcountdown\` — Wait indefinitely until host sends \`${prefix}go\`\n• \`${prefix}oncountdown\` — Re-enable lobby auto-start countdown`;
    }
    const low = trimmed.toLowerCase();
    if (low === 'off' || low === '0' || low === 'disable') {
      lobbyCountdownEnabled = false;
      refreshAllOpenLobbyCountdowns(prefix);
      return `⏸️ *Lobby Countdown Turned OFF (.offcountdown)*\n• Lobbies stay open until host sends \`${prefix}go\`.`;
    }
    if (low === 'on' || low === 'default' || low === 'reset') {
      if (low === 'default' || low === 'reset') lobbyCountdownSeconds = 40;
      lobbyCountdownEnabled = true;
      refreshAllOpenLobbyCountdowns(prefix);
      return `⏳ *Lobby Countdown Turned ON (.oncountdown)*\n• Lobby countdown set to *${lobbyCountdownSeconds}s*.`;
    }
    const parsed = parseGameTimerDuration(trimmed);
    if (!parsed) {
      return `Usage: \`${prefix}setcountdown <seconds>\` (e.g. \`${prefix}setcountdown 25\`, \`${prefix}setcountdown 1m\`, \`${prefix}offcountdown\`, \`${prefix}oncountdown\`).`;
    }
    lobbyCountdownSeconds = parsed;
    lobbyCountdownEnabled = true;
    refreshAllOpenLobbyCountdowns(prefix);
    return `⏳ *Lobby Countdown Updated (.setcountdown)*\n• Multiplayer countdown set to *${lobbyCountdownSeconds}s* (Status: *ON*).\n• Turn off anytime with \`${prefix}offcountdown\`.`;
  }

  if (cleanCmd === 'stop' || cleanCmd === 'quit') {
    const existing = chatSessions.get(chatId);
    if (!existing) return 'No active game or lobby in this chat.';
    const lb = existing.mode === 'multiplayer' ? `\n\n${formatLeaderboard(existing.players)}` : '';
    endChatSession(chatId);
    return `🛑 Stopped *${existing.title}*.${lb}`;
  }

  if (cleanCmd === 'enter' || cleanCmd === 'join') {
    const existing = chatSessions.get(chatId);
    if (!existing) {
      return `No multiplayer lobby is open right now.\nStart one with \`${prefix}mp <game>\` (e.g. \`${prefix}mp football\`)!`;
    }
    const { player, isNew } = ensurePlayerInSession(existing, senderId, senderName);
    const roster = existing.players.map((p) => `${p.symbol} *${p.name}*`).join(', ');
    if (existing.status === 'lobby') {
      const countdownStatus = existing.expiresAt
        ? `*${Math.max(1, Math.ceil((existing.expiresAt - Date.now()) / 1000))}s* remaining`
        : `*OFF* (waiting for host \`${prefix}go\`)`;
      notifyChatAndClients(chatId, '', existing);
      const headline = isNew
        ? `✅ ${player.symbol} *${player.name} joined the match!*`
        : `ℹ️ ${player.symbol} *${player.name}* is already in the lobby!`;
      return `${headline}\n👥 *Players (${existing.players.length} / ♾️):* ${roster}\n⏳ *Countdown:* ${countdownStatus}`;
    }
    notifyChatAndClients(chatId, '', existing);
    return isNew
      ? `✅ ${player.symbol} *${player.name}* joined the ongoing *${existing.title}* match!\n👥 *Players (${existing.players.length}):* ${roster}`
      : `ℹ️ ${player.symbol} *${player.name}* is already playing in *${existing.title}* (${existing.players.length} players active).`;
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

  if (cleanCmd === 'board' || cleanCmd === 'showboard' || cleanCmd === 'redraw') {
    const existing = chatSessions.get(chatId);
    if (!existing) return `No active game right now. Send \`${prefix}random\` or \`${prefix}games\` to start!`;
    return existing.status === 'lobby'
      ? (existing.lastMessage || `Lobby open for *${existing.title}*! Reply \`skip\` to start.`)
      : buildPlayingBoardMessage(existing, prefix);
  }

  if (cleanCmd === 'hint' || cleanCmd === 'clue') {
    const existing = chatSessions.get(chatId);
    if (!existing || existing.status !== 'playing') {
      return `No active match in progress. Start one with \`${prefix}random\` or \`${prefix}games\`!`;
    }
    if (existing.engine === 'spelling' && existing.spellingEntry) {
      const w = existing.spellingEntry.word;
      return `💡 *Spelling Hint:* Starts with *${w.slice(0, 2)}* (${w.length} letters) — _${existing.spellingEntry.hint}_`;
    }
    if (existing.engine === 'wordcross' && existing.crossPuzzle) {
      const puz = existing.crossPuzzle;
      const parts: string[] = [];
      if (!existing.crossSolvedAcross) parts.push(`➡️ *Across:* ${puz.across.word[0]}…${puz.across.word.slice(-1)} (${puz.across.word.length} letters)`);
      if (!existing.crossSolvedDown) parts.push(`⬇️ *Down:* ${puz.down.word[0]}…${puz.down.word.slice(-1)} (${puz.down.word.length} letters)`);
      return `💡 *Crossword Hint:*\n${parts.join('\n')}`;
    }
    if (existing.engine === 'hangman' && existing.hangWord) {
      const unguessed = existing.hangWord.split('').filter((ch) => !existing.hangGuessed?.includes(ch));
      const pick = unguessed[0] || existing.hangWord[0];
      return `💡 *Hangman Hint:* Try letter *${pick}*!`;
    }
    if (existing.engine === 'wordle' && existing.wordleTarget) {
      return `💡 *Wordle Hint:* Contains letter *${existing.wordleTarget[0]}* at position 1.`;
    }
    if (existing.engine === 'trivia' && existing.triviaQuestions && existing.triviaIdx !== undefined) {
      const q = existing.triviaQuestions[existing.triviaIdx];
      const wrongIdx = [0, 1, 2, 3].find((i) => i !== q.a) ?? 0;
      return `💡 *Trivia Hint:* Option ${emojiNum(wrongIdx + 1)} (${q.options[wrongIdx]}) is NOT the answer.`;
    }
    if (existing.engine === 'snake' && existing.snakeBody && existing.snakeFood) {
      const [hx, hy] = existing.snakeBody[0];
      const [fx, fy] = existing.snakeFood;
      const dx = fx - hx;
      const dy = fy - hy;
      const steps: string[] = [];
      if (dx !== 0) steps.push(`${dx > 0 ? 'right' : 'left'}×${Math.abs(dx)}`);
      if (dy !== 0) steps.push(`${dy > 0 ? 'down' : 'up'}×${Math.abs(dy)}`);
      return `💡 *Snake Hint:* Try \`${steps.join(' ') || 'up'}\` to reach the snack!`;
    }
    if (existing.engine === 'guess' && existing.guessTarget !== undefined) {
      const lowB = Math.max(1, existing.guessTarget - 12);
      const highB = Math.min(100, existing.guessTarget + 12);
      return `💡 *Hint:* The hidden number is between *${lowB}* and *${highB}*.`;
    }
    return `💡 Keep going in *${existing.title}*! Send \`${prefix}board\` to view the live 3D board or \`${prefix}nextgame\` to switch games.`;
  }

  if (cleanCmd === 'games' || cleanCmd === 'gamelist' || cleanCmd === 'arcade') {
    const query = trimmed.toLowerCase();
    const pageSize = 15;
    const totalPages = Math.ceil(GAMES_CATALOG.length / pageSize);

    if (query === 'all' || query === 'full') {
      const grouped = new Map<string, typeof GAMES_CATALOG>();
      for (const g of GAMES_CATALOG) {
        const list = grouped.get(g.category) || [];
        list.push(g);
        grouped.set(g.category, list);
      }
      const sections: string[] = [];
      for (const [cat, items] of grouped.entries()) {
        const lines = items
          .map((g) => `#${g.id} *${g.title}* ➜ \`${prefix}start ${g.slug}\``)
          .join('\n');
        sections.push(`*📂 ${cat} (${items.length})*\n${lines}`);
      }
      return `🎮 *ALL ${GAMES_CATALOG.length} WASBOT.io GAMES (WhatsApp & 3D)*\n\n${sections.join('\n\n')}\n\n• Play Solo: \`${prefix}start <slug|#>\`\n• Unlimited Multiplayer (40s \`${prefix}enter\`): \`${prefix}mp <slug|#>\``;
    }

    if (/^\d+$/.test(query)) {
      const page = Math.max(1, Math.min(totalPages, Number(query)));
      const startIdx = (page - 1) * pageSize;
      const slice = GAMES_CATALOG.slice(startIdx, startIdx + pageSize);
      const list = slice
        .map((g) => `${emojiNum(g.id)} *${g.title}* _[${g.category}]_ ➜ \`${prefix}start ${g.slug}\` · \`${prefix}mp ${g.slug}\``)
        .join('\n');
      return `🎮 *WASBOT.io Arcade — Page ${page}/${totalPages} (${GAMES_CATALOG.length} Games)*\n\n${list}\n\n• Next Page: \`${prefix}games ${page < totalPages ? page + 1 : 1}\`\n• View All ${GAMES_CATALOG.length} at once: \`${prefix}games all\``;
    }

    if (query) {
      const filtered = GAMES_CATALOG.filter(
        (g) =>
          g.title.toLowerCase().includes(query) ||
          g.slug.toLowerCase().includes(query) ||
          g.category.toLowerCase().includes(query) ||
          g.engine.toLowerCase().includes(query) ||
          g.description.toLowerCase().includes(query)
      );
      if (filtered.length === 0) {
        return `No games matched *"${trimmed}"*. Try \`${prefix}games all\`, \`${prefix}games sports\`, \`${prefix}games word\`, \`${prefix}games snack\`, \`${prefix}games yoruba\`, or \`${prefix}games 1\`..${totalPages}.`;
      }
      const list = filtered
        .slice(0, 35)
        .map((g) => `${emojiNum(g.id)} *${g.title}* ➜ \`${prefix}start ${g.slug}\` (MP: \`${prefix}mp ${g.slug}\`)`)
        .join('\n');
      const moreNote = filtered.length > 35 ? `\n_Showing first 35 of ${filtered.length} matches._` : '';
      return `🎮 *Games matching "${trimmed}" (${filtered.length})*\n\n${list}${moreNote}\n\n• See all ${GAMES_CATALOG.length}: \`${prefix}games all\``;
    }

    const spotlightSlugs = [
      'miner-gold',
      'aircraft-ace',
      'football-striker',
      'dice-casino',
      'snake-snack',
      'snake-nigerian-feast',
      'snake-classic',
      'spelling-world',
      'spelling-yoruba',
      'spelling-igbo',
      'spelling-hausa',
      'spelling-pidgin',
      'wordcross-nigeria',
      'wordcross-world',
      'wordle-classic',
      'hang-classic',
      '2048-classic',
      'math-blitz',
      'trivia-general',
      'mine-classic',
      'mem-symbols',
      'simon-classic',
      'react-whack',
      'rps-classic',
      'ttt-classic',
    ];
    const spotlight = spotlightSlugs
      .map((slug) => GAMES_CATALOG.find((g) => g.slug === slug))
      .filter((g): g is NonNullable<typeof g> => Boolean(g));

    const engineCounts = new Map<string, number>();
    for (const g of GAMES_CATALOG) {
      engineCounts.set(g.category, (engineCounts.get(g.category) || 0) + 1);
    }
    const catSummary = Array.from(engineCounts.entries())
      .map(([cat, count]) => `• *${cat}* (${count})`)
      .join('  ');

    const spotlightList = spotlight
      .map((g) => `${emojiNum(g.id)} *${g.title}* ➜ \`${prefix}start ${g.slug}\` · \`${prefix}mp ${g.slug}\``)
      .join('\n');

    return `🎮 *WASBOT.io 3D & WhatsApp Arcade (${GAMES_CATALOG.length} Games · 18 Engines)*
${catSummary}

*🌟 Top Picks Across Every Game Type:*
${spotlightList}
• 🎲 *Random Game:* \`${prefix}random\` · ✨ *Auto-Generate Game:* \`${prefix}autogen\`
• 🔗 *Word Chain Game* ➜ \`${prefix}wcg\` · 🎯 *Guess 1–100* ➜ \`${prefix}guess\`

*Browse ALL ${GAMES_CATALOG.length} Games on WhatsApp:*
• \`${prefix}games all\` — List all ${GAMES_CATALOG.length} games in one message
• \`${prefix}games 1\` .. \`${prefix}games ${totalPages}\` — Browse page by page
• \`${prefix}games <category|easy|mid|hard>\` — Filter (\`miner\`, \`aircraft\`, \`sports\`, \`casino\`, \`snack\`, \`spelling\`, \`nigeria\`, \`word\`)`;
  }

  const parseLaunchFlags = (rawTokens: string[]) => {
    let isMp = false;
    let isSkip = false;
    let level: GameLevel | null = null;
    const kept: string[] = [];
    for (const tok of rawTokens) {
      const low = tok.toLowerCase();
      if (low === 'mp' || low === 'multi' || low === 'multiplayer') {
        isMp = true;
      } else if (low === 'skip' || low === 'now' || low === 'direct' || low === 'instant') {
        isSkip = true;
      } else {
        const lv = parseGameLevelInput(low);
        if (lv && !level) {
          level = lv;
        } else {
          kept.push(tok);
        }
      }
    }
    return { isMp, isSkip, level, kept };
  };

  if (
    cleanCmd === 'nextgame' ||
    cleanCmd === 'next' ||
    cleanCmd === 'switchgame' ||
    cleanCmd === 'anothergame' ||
    cleanCmd === 'changegame' ||
    cleanCmd === 'prevgame' ||
    cleanCmd === 'prev'
  ) {
    const { isMp: flagMp, isSkip, level: flagLevel, kept } = parseLaunchFlags(trimmed ? trimmed.split(/\s+/) : []);
    const active = chatSessions.get(chatId);
    const prefs = lastGamePrefsByChat.get(chatId);
    const useMp = flagMp || active?.mode === 'multiplayer' || prefs?.mode === 'multiplayer';
    const useLevel = flagLevel || active?.difficulty || prefs?.level;

    let targetGame: GameDefinition | null = null;
    const queryStr = kept.join(' ').trim();
    if (queryStr) {
      targetGame = findGame(queryStr);
    }
    if (!targetGame) {
      const curIdx = active?.gameDef
        ? GAMES_CATALOG.findIndex((g) => g.slug === active.gameDef!.slug)
        : prefs?.catalogIndex ?? -1;
      const step = cleanCmd === 'prevgame' || cleanCmd === 'prev' ? -1 : 1;
      const nextIdx = (curIdx + step + GAMES_CATALOG.length) % GAMES_CATALOG.length;
      targetGame = GAMES_CATALOG[nextIdx] || GAMES_CATALOG[0];
    }
    const tuned = useLevel
      ? { ...targetGame, variantConfig: applyDifficultyToConfig(targetGame.engine, targetGame.variantConfig, useLevel) }
      : targetGame;
    return `⏭️ *Switched to Next Game:* *${tuned.title}* (#${tuned.id})\n\n${startGameSession(
      chatId,
      tuned,
      null,
      prefix,
      useMp,
      senderId,
      senderName,
      undefined,
      isSkip || !useMp
    )}`;
  }

  if (cleanCmd === 'restart' || cleanCmd === 'rematch' || cleanCmd === 'replay' || cleanCmd === 'restartgame' || cleanCmd === 'playagain') {
    const active = chatSessions.get(chatId);
    const prefs = lastGamePrefsByChat.get(chatId);
    const targetSlug = active?.slug || prefs?.slug || 'ttt-classic';
    const found = findGame(targetSlug) || GAMES_CATALOG[0];
    const { isMp: flagMp, isSkip, level: flagLevel } = parseLaunchFlags(trimmed ? trimmed.split(/\s+/) : []);
    const useMp = flagMp || active?.mode === 'multiplayer' || prefs?.mode === 'multiplayer';
    const useLevel = flagLevel || active?.difficulty || prefs?.level;
    const tuned = useLevel
      ? { ...found, variantConfig: applyDifficultyToConfig(found.engine, found.variantConfig, useLevel) }
      : found;
    return `🔄 *Restarted:* *${tuned.title}*\n\n${startGameSession(
      chatId,
      tuned,
      null,
      prefix,
      useMp,
      senderId,
      senderName,
      undefined,
      isSkip || !useMp
    )}`;
  }

  if (cleanCmd === 'random' || cleanCmd === 'randomgame' || cleanCmd === 'randgame') {
    const { isMp, isSkip, level } = parseLaunchFlags(trimmed ? trimmed.split(/\s+/) : []);
    const pool = level
      ? GAMES_CATALOG.filter((g) => normalizeGameLevel(g.difficulty) === level)
      : GAMES_CATALOG;
    const pick = pool[Math.floor(Math.random() * pool.length)] || GAMES_CATALOG[0];
    const configuredPick = level
      ? { ...pick, variantConfig: applyDifficultyToConfig(pick.engine, pick.variantConfig, level) }
      : pick;
    return `🎲 *Random Pick:* *${configuredPick.title}*\n\n${startGameSession(
      chatId,
      configuredPick,
      null,
      prefix,
      isMp,
      senderId,
      senderName,
      undefined,
      isSkip
    )}`;
  }

  if (cleanCmd === 'autogen' || cleanCmd === 'autogame' || cleanCmd === 'generate' || cleanCmd === 'creategame') {
    const { isMp, isSkip, level, kept } = parseLaunchFlags(trimmed ? trimmed.split(/\s+/) : []);
    const engMatch = kept[0] ? findGame(kept[0])?.engine : null;
    const autoGame = generateAutoGame({ level, engine: (engMatch || null) as GameEngineType | null });
    return `✨ *Auto-Generated Game:* *${autoGame.title}*\n\n${startGameSession(
      chatId,
      autoGame,
      null,
      prefix,
      isMp,
      senderId,
      senderName,
      undefined,
      isSkip
    )}`;
  }

  if (cleanCmd === 'mp' || cleanCmd === 'multi' || cleanCmd === 'lobby') {
    if (!trimmed) {
      return `👥 *Unlimited Multiplayer Mode (Countdown: ${lobbyCountdownEnabled ? `${lobbyCountdownSeconds}s` : 'OFF'} · Turn Timer: ${gameTimerEnabled ? `${gameTimerSeconds}s` : 'OFF'})*\nNo player limit — anyone can join with \`${prefix}enter\`!\n\nStart any game:\n• \`${prefix}mp miner\` (⛏️ Gold Rush Miner)\n• \`${prefix}mp aircraft\` (✈️ Sky Striker Jet)\n• \`${prefix}mp football\` (⚽ 3D Penalty Shootout)\n• \`${prefix}mp dicecasino\` (🎲 3D Dice Casino)\n• \`${prefix}mp spelling yoruba\` (🐝 Nigerian & World Spelling)\n• \`${prefix}mp snack\` (🍔 Snack Dash)`;
    }
    const { isSkip, level, kept } = parseLaunchFlags(trimmed.split(/\s+/));
    const queryStr = kept.join(' ');
    if (kept[0]?.toLowerCase() === 'wcg') return startGameSession(chatId, null, 'wcg', prefix, true, senderId, senderName, undefined, isSkip);
    if (kept[0]?.toLowerCase() === 'guess') return startGameSession(chatId, null, 'guess', prefix, true, senderId, senderName, undefined, isSkip);
    if (kept[0]?.toLowerCase() === 'spelling' || kept[0]?.toLowerCase() === 'spell') {
      const lang = kept[1] || 'world';
      const found = findGame(`spelling-${lang}`) || findGame('spelling-world')!;
      return startGameSession(chatId, found, null, prefix, true, senderId, senderName, lang, isSkip);
    }
    if (kept[0]?.toLowerCase() === 'wordcross' || kept[0]?.toLowerCase() === 'crossword') {
      const lang = kept[1] || 'world';
      const found = findGame(`wordcross-${lang}`) || findGame('wordcross-world')!;
      return startGameSession(chatId, found, null, prefix, true, senderId, senderName, lang, isSkip);
    }
    const found = findGame(queryStr);
    if (!found) return `Game "${queryStr || trimmed}" not found. Send \`${prefix}games\` to browse all ${GAMES_CATALOG.length}.`;
    const tuned = level
      ? { ...found, variantConfig: applyDifficultyToConfig(found.engine, found.variantConfig, level) }
      : found;
    return startGameSession(chatId, tuned, null, prefix, true, senderId, senderName, undefined, isSkip);
  }

  if (cleanCmd === 'start' || cleanCmd === 'play') {
    if (!trimmed) {
      return `🎮 *Start Any of ${GAMES_CATALOG.length} Games!* (${getBoardClockNote()})
• Solo vs Bot: \`${prefix}start <game> [easy|mid|hard] [skip]\`
• *Unlimited Multiplayer (40s \`${prefix}enter\`):* \`${prefix}mp <game>\` or \`${prefix}start <game> mp\`
• Random / Auto-Gen: \`${prefix}random\` · \`${prefix}autogen\`
• Timer Controls: \`${prefix}setgametimer <sec>\` · \`${prefix}offgametimer\` · \`${prefix}ongametimer\`

*Featured Games:*
• \`${prefix}start miner\` · \`${prefix}start aircraft\` (⛏️ Gold Miner & ✈️ Sky Jet)
• \`${prefix}start football\` · \`${prefix}mp football\` (⚽ Penalty Shootout)
• \`${prefix}start dicecasino\` · \`${prefix}mp dicecasino\` (🎰 3D Dice Casino)
• \`${prefix}start snack\` · \`${prefix}start snake-nigerian-feast\` (🍔 Snack Feast)
• \`${prefix}start wordcross nigeria\` (🧩 Naija & World Words Cross)
• \`${prefix}start spelling yoruba|igbo|hausa|pidgin|world\` (🐝 All-Language Spelling)

Browse all ${GAMES_CATALOG.length}: \`${prefix}games\``;
    }

    const { isMp, isSkip, level, kept } = parseLaunchFlags(trimmed.split(/\s+/));
    const gameQuery = kept.join(' ');
    if (!gameQuery) return `Specify a game after \`${prefix}start\` (e.g. \`${prefix}start football mp\`).`;

    const first = kept[0]?.toLowerCase();
    if (first === 'random' || first === 'any' || gameQuery.toLowerCase() === 'random game') {
      const pool = level
        ? GAMES_CATALOG.filter((g) => normalizeGameLevel(g.difficulty) === level)
        : GAMES_CATALOG;
      const pick = pool[Math.floor(Math.random() * pool.length)] || GAMES_CATALOG[0];
      const configuredPick = level
        ? { ...pick, variantConfig: applyDifficultyToConfig(pick.engine, pick.variantConfig, level) }
        : pick;
      return `🎲 *Random Pick:* *${configuredPick.title}*\n\n${startGameSession(
        chatId,
        configuredPick,
        null,
        prefix,
        isMp,
        senderId,
        senderName,
        undefined,
        isSkip
      )}`;
    }
    if (first === 'autogen' || first === 'auto' || first === 'generate') {
      const autoGame = generateAutoGame({ level });
      return `✨ *Auto-Generated Game:* *${autoGame.title}*\n\n${startGameSession(
        chatId,
        autoGame,
        null,
        prefix,
        isMp,
        senderId,
        senderName,
        undefined,
        isSkip
      )}`;
    }
    if (first === 'spelling' || first === 'spell') {
      const lang = kept[1] || 'world';
      const found = findGame(`spelling-${lang}`) || findGame('spelling-world')!;
      return startGameSession(chatId, found, null, prefix, isMp, senderId, senderName, lang, isSkip);
    }
    if (first === 'wordcross' || first === 'crossword') {
      const lang = kept[1] || 'world';
      const found = findGame(`wordcross-${lang}`) || findGame('wordcross-world')!;
      return startGameSession(chatId, found, null, prefix, isMp, senderId, senderName, lang, isSkip);
    }
    const found = findGame(gameQuery);
    if (!found) {
      return `Game "${gameQuery}" not found. Send \`${prefix}games\` to list all ${GAMES_CATALOG.length} games.`;
    }
    const tuned = level
      ? { ...found, variantConfig: applyDifficultyToConfig(found.engine, found.variantConfig, level) }
      : found;
    return startGameSession(chatId, tuned, null, prefix, isMp, senderId, senderName, undefined, isSkip);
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
    miner: 'miner-gold',
    goldminer: 'miner-gold',
    aircraft: 'aircraft-ace',
    jet: 'aircraft-ace',
    plane: 'aircraft-ace',
    fighter: 'aircraft-ace',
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
    const tokens = trimmed ? trimmed.split(/\s+/) : [];
    const { isMp, isSkip, level, kept } = parseLaunchFlags(tokens);
    const remaining = kept.join(' ');

    if (!isMp && remaining && chatSessions.get(chatId)?.engine === findGame(shortcutSlugs[cleanCmd])?.engine) {
      const moveRes = handleActiveGameReply(chatId, remaining, prefix, senderId, senderName);
      if (moveRes) return moveRes;
    }
    const langArg =
      (cleanCmd === 'spelling' || cleanCmd === 'spell' || cleanCmd === 'wordcross' || cleanCmd === 'crossword') && remaining
        ? remaining.toLowerCase()
        : undefined;
    const game = findGame(shortcutSlugs[cleanCmd])!;
    const tuned = level
      ? { ...game, variantConfig: applyDifficultyToConfig(game.engine, game.variantConfig, level) }
      : game;
    return startGameSession(chatId, tuned, null, prefix, isMp, senderId, senderName, langArg, isSkip);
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
    difficulty: s.difficulty || 'Mid',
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
    boardSummary: buildPlayingBoardMessage(s, '.'),
    lastMessage: s.lastMessage || '',
    customGame: s.gameDef?.generated ? s.gameDef : undefined,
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
  const baseGame = options?.customGame || findGame(gameSlug);
  if (!baseGame) throw new Error('Game not found');
  const difficulty = options?.difficulty || normalizeGameLevel(baseGame.difficulty);
  const tunedGame: GameDefinition = {
    ...baseGame,
    variantConfig: applyDifficultyToConfig(baseGame.engine, baseGame.variantConfig, difficulty),
  };

  const roomKey = `web-room-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const cleanHost = hostName.trim() || 'Host';
  const skipCountdown = mode === 'solo' || Boolean(options?.skipSetup);
  startGameSession(
    roomKey,
    tunedGame,
    null,
    '.',
    mode === 'multiplayer',
    `web-${cleanHost.toLowerCase()}`,
    cleanHost,
    undefined,
    skipCountdown
  );
  const created = chatSessions.get(roomKey)!;
  created.difficulty = difficulty;
  if (options?.playerNames && options.playerNames.length > 0) {
    for (const pName of options.playerNames) {
      const cleanP = pName.trim();
      if (cleanP) {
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
