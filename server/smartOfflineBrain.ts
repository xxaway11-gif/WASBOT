import crypto from 'node:crypto';
import { ALL_CAPABILITIES, AI_ROLE_MAP } from '../shared/levanterCatalog.ts';
import {
  GAMES_CATALOG,
  parseGameLevelInput,
  type GameDefinition,
  type GameLevel,
} from '../shared/gamesCatalog.ts';

let offlineModeForced = false;

export function isOfflineModeForced(): boolean {
  return offlineModeForced;
}

export function setOfflineModeForced(enabled: boolean): void {
  offlineModeForced = enabled;
}

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim()) && !offlineModeForced;
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

const ADAPTER_CORE_COMMANDS = [
  'menu', 'vv', 'unlock', 'vv2', 'vv3', 'antivv', 'kick', 'add', 'promote', 'demote', 'tagall', 'hidetag',
  'sticker', 'play', 'song', 'music', 'mp3', 'mp4', 'video', 'tiktok', 'instagram', 'ytmp3', 'ytmp4',
  'dl', 'media', 'ai', 'm', 'b', 'ping', 'runtime', 'owner', 'antilink', 'antidelete', 'welcome',
  'group', 'public', 'self', 'restart', 'bc', 'toimg', 'removebg', 'imagine', 'browse', 'open',
  'search', 'mute', 'unmute', 'alive', 'games', 'rpg',
];

const KNOWN_COMMANDS_FOR_FUZZY: string[] = (() => {
  const set = new Set<string>([
    ...ADAPTER_CORE_COMMANDS,
    'help', 'list', 'all', 'find', 'status', 'vars', 'setprefix', 'mode',
    'uptime', 'keepalive', 'backup', 'offline', 'clearchat', 'clear', 'cls', 'wipechat',
    'allgames', 'glist', 'arcade', 'start', 'mp', 'multi', 'lobby', 'enter', 'join',
    'go', 'begin', 'players', 'stop', 'move', 'random', 'randomgame', 'randgame', 'autogen', 'autogame',
    'generate', 'creategame', 'setup', 'skip', 'nextgame', 'next', 'prevgame', 'prev', 'rematch', 'replay', 'hint', 'clue', 'board', 'showboard', 'snake', 'snack', 'ttt', 'football', 'dicecasino',
    'wordcross', 'spelling', '2048', 'mine', 'wcg', 'guess', 'trivia', 'math', 'hangman', 'wordle', 'rps',
    'miner', 'goldminer', 'aircraft', 'jet', 'plane', 'fighter',
    'vb', 'vvunlock', 'unviewonce', 'reveal', 'antivvoicenote', 'antivvideo', 'antiviewdelettext', 'viewdelettext',
    'showdeletedchats', 'shoulddeletedtext', 'restoredelettext', 'antirestordeletedchat',
    'antirestordeletedvoicenote', 'antirestordeletedvideo', 'antirestoredeletedsticker',
    'antiunblockself', 'anticannotblockme', 'antusercannotblockme',
    'antoldchatsync', 'antnewchatsync', 'antsyncandrestorallchatold&new', 'antrestoralldeletedchatandsync',
    'block', 'unblock', 'broadcast', 'forward', 'getjids', 'setabout', 'setstatus',
    'antifake', 'antiedit', 'antiwords', 'antigm', 'antispam', 'greetings',
    'warn', 'resetwarn', 'invite', 'revoke', 'poll', 'afk', 'ison', 'qr', 'trt', 'translate', 'calc', 'pass',
    'uuid', 'time', 'color', 'budget', 'todo', 'note', 'remind', 'weather', 'wiki', 'news', 'tts',
    'browser', 'web', 'website', 'url', 'google', 'ddg', 'lookup', 'define',
    'plan', 'trip', 'travel', 'flight', 'hotel', 'shop', 'buy', 'compare', 'recommend', 'email',
    'joke', 'fact', 'quote', 'riddle', 'truth', 'dare', 'wyr', '8ball', 'flip', 'dice', 'rand', 'pick',
    'ask', 'gpt', 'gemini', 'motivate', 'story', 'poem', 'advice', 'learn', 'download',
  ]);
  for (const cap of ALL_CAPABILITIES) {
    set.add(cap.cmd.toLowerCase());
    for (const al of cap.aliases) {
      if (al.length >= 3) set.add(al.toLowerCase());
    }
  }
  return Array.from(set);
})();

export function findClosestCommand(rawCmd: string): string | null {
  const c = rawCmd.toLowerCase().trim();
  if (!c) return null;

  // High-confidence typo & short corrections for common WhatsApp commands
  const directAliases: Record<string, string> = {
    v: 'vv',
    men: 'menu',
    mneu: 'menu',
    meun: 'menu',
    stiker: 'sticker',
    stikr: 'sticker',
    tagal: 'tagall',
    tagalll: 'tagall',
    ply: 'play',
    sng: 'song',
    vid: 'video',
    vdo: 'video',
    tik: 'tiktok',
    tt: 'tiktok',
    downlod: 'dl',
    dwnload: 'dl',
    brwse: 'browse',
    srch: 'search',
    clearchats: 'clearchat',
    clean: 'clearchat',
    cleanchat: 'clearchat',
    wipe: 'clearchat',
    allgame: 'games',
    allgames: 'games',
    gamemenu: 'games',
    listgames: 'games',
    gamelist: 'games',
    showgames: 'games',
    randm: 'random',
    randome: 'random',
    randomg: 'randomgame',
    autgen: 'autogen',
    autogenerate: 'autogen',
    genrate: 'autogen',
    creategames: 'autogen',
    multiplayer: 'mp',
    multigame: 'mp',
    antviewonce: 'antivv',
    antiviewonce: 'antivv',
    viewonce: 'vv',
    unlok: 'unlock',
    unlcok: 'unlock',
    vvunlock: 'unlock',
    unviewonce: 'unlock',
    vb: 'vv',
    snak: 'snake',
    snakes: 'snake',
    footbal: 'football',
    soccerr: 'football',
    tiktak: 'ttt',
    tictac: 'ttt',
    tictactoe: 'ttt',
    translte: 'trt',
    trans: 'trt',
    cal: 'calc',
    mathcalc: 'calc',
    passwd: 'pass',
    genpass: 'pass',
    passwordgen: 'pass',
    offlinemode: 'offline',
    off: 'offline',
    brain: 'ai',
    smart: 'ai',
    chat: 'ai',
    minr: 'miner',
    goldmine: 'miner',
    aircrft: 'aircraft',
    airoplane: 'aircraft',
    airplane: 'aircraft',
    jetfighter: 'aircraft',
    nextg: 'nextgame',
    anothergame: 'nextgame',
    switchgame: 'nextgame',
    changegame: 'nextgame',
    playnext: 'nextgame',
    skipgame: 'nextgame',
    prevgame: 'prevgame',
    previousgame: 'prevgame',
    restartgame: 'restart',
    playagain: 'restart',
    rematch: 'restart',
    replay: 'restart',
    tryagain: 'restart',
    givehint: 'hint',
    showhint: 'hint',
    showboard: 'board',
    redraw: 'board',
  };
  if (directAliases[c]) return directAliases[c];
  if (KNOWN_COMMANDS_FOR_FUZZY.includes(c)) return c;
  if (c.length < 3) return null;

  const prefixOrFuzzyCore = ADAPTER_CORE_COMMANDS.find(
    (cand) => cand.startsWith(c) || c.startsWith(cand) || levenshtein(c, cand) <= 2
  );
  if (prefixOrFuzzyCore) return prefixOrFuzzyCore;

  let bestCmd: string | null = null;
  let bestDist = Infinity;
  const maxAllowed = c.length <= 4 ? 1 : c.length <= 8 ? 2 : 3;

  for (const candidate of KNOWN_COMMANDS_FOR_FUZZY) {
    if (Math.abs(candidate.length - c.length) > maxAllowed) continue;
    const dist = levenshtein(c, candidate);
    if (dist <= maxAllowed && dist < bestDist) {
      bestDist = dist;
      bestCmd = candidate;
      if (dist === 1) break;
    }
  }
  return bestCmd;
}

const COMPOUND_VOCAB = [
  'multiplayer', 'antiviewonce', 'antivoicenote', 'countdown', 'leaderboard', 'minesweeper',
  'crossword', 'wordcross', 'dicecasino', 'playground', 'calculator', 'translate', 'password',
  'aircraft', 'airplane', 'football', 'spelling', 'hangman', 'reaction', 'unlocking',
  'generate', 'another', 'previous', 'restart', 'rematch', 'refresh', 'recover', 'restore',
  'disable', 'enable', 'deleted', 'messages', 'message', 'command', 'commands', 'players',
  'question', 'switch', 'change', 'replay', 'redraw', 'screen', 'status', 'uptime', 'server',
  'unlock', 'unwrap', 'random', 'sudoku', 'wordle', 'trivia', 'memory', 'soccer', 'snacks',
  'search', 'browse', 'browser', 'website', 'internet', 'google', 'lookup', 'weather', 'define',
  'compare', 'recommend', 'flight', 'hotel', 'travel', 'delete', 'shield', 'medium', 'create',
  'games', 'game', 'next', 'prev', 'back', 'play', 'start', 'stop', 'quit', 'exit', 'skip',
  'hint', 'clue', 'help', 'menu', 'list', 'find', 'show', 'view', 'open', 'make', 'tell',
  'give', 'take', 'turn', 'move', 'jump', 'step', 'swap', 'more', 'less', 'fast', 'slow',
  'hard', 'easy', 'mid', 'mode', 'diff', 'level', 'time', 'timer', 'clock', 'auto', 'gen',
  'new', 'old', 'all', 'add', 'set', 'get', 'off', 'on', 'no', 'to', 'me', 'my', 'a', 'the',
  'chat', 'chats', 'clear', 'clean', 'wipe', 'sync', 'save', 'copy', 'voice', 'note',
  'video', 'photo', 'sticker', 'block', 'unblock', 'snake', 'snack', 'miner', 'gold', 'jet',
  'plane', 'ttt', '2048', 'mine', 'simon', 'rps', 'wcg', 'guess', 'math', 'calc', 'qr',
  'pass', 'uuid', 'joke', 'fact', 'quote', 'flip', 'coin', 'dice', 'roll', 'ping', 'alive',
  'speed', 'board', 'score', 'scores', 'rank', 'vv', 'viewonce', 'once', 'wiki', 'news',
  'web', 'site', 'url', 'trip', 'shop', 'buy', 'plan', 'book', 'write', 'email', 'price',
].sort((a, b) => b.length - a.length);

function splitCommandTokens(rawCmd: string): string[] {
  const spaced = rawCmd
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d+)/g, '$1 $2')
    .replace(/(\d+)([a-zA-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .trim();

  const out: string[] = [];
  for (const part of spaced.split(/\s+/)) {
    let idx = 0;
    while (idx < part.length) {
      let matched: string | null = null;
      for (const word of COMPOUND_VOCAB) {
        if (part.startsWith(word, idx)) {
          matched = word;
          break;
        }
      }
      if (matched) {
        out.push(matched);
        idx += matched.length;
      } else {
        // Collect unknown char run until next known vocab or end
        let end = idx + 1;
        while (end < part.length && !COMPOUND_VOCAB.some((w) => part.startsWith(w, end))) {
          end++;
        }
        out.push(part.slice(idx, end));
        idx = end;
      }
    }
  }
  return out.filter(Boolean);
}

export function resolveSmartRandomCommand(
  rawCmd: string,
  rawArgs: string,
  hasActiveGame: boolean
): InterpretedIntent | null {
  const c = rawCmd.toLowerCase().trim();
  const args = rawArgs.trim();
  if (!c) return null;

  const tokens = splitCommandTokens(c);
  const joined = `${tokens.join(' ')} ${args.toLowerCase()}`.trim();
  const tokSet = new Set(tokens);

  // 1. Next / Previous / Switch / Restart Game intents (e.g. .nextgame, .switchtosnake, .playagain, .restartmatch)
  if ((tokSet.has('next') || tokSet.has('another') || tokSet.has('swap')) && (tokSet.has('game') || tokSet.has('games') || tokSet.has('match') || tokSet.has('round') || tokens.length === 1)) {
    return { cmd: 'nextgame', args };
  }
  if ((tokSet.has('prev') || tokSet.has('previous') || tokSet.has('back')) && (tokSet.has('game') || tokSet.has('match'))) {
    return { cmd: 'prevgame', args };
  }
  if (tokSet.has('restart') || tokSet.has('rematch') || tokSet.has('replay') || (tokSet.has('reset') && tokSet.has('game')) || (tokSet.has('play') && tokSet.has('again'))) {
    return { cmd: 'restart', args };
  }
  if (tokSet.has('hint') || tokSet.has('clue')) {
    return { cmd: 'hint', args };
  }
  if (tokSet.has('board') && (tokSet.has('show') || tokSet.has('view') || tokSet.has('refresh') || tokSet.has('redraw') || tokens.length === 1)) {
    return { cmd: 'board', args: '' };
  }

  // 2. Game switch / launch compounds (e.g. .playsnake, .startaircraft, .switchtominer, .open2048)
  const gameHit = findGameKeywordInPhrase(joined);
  if (gameHit && (tokSet.has('play') || tokSet.has('start') || tokSet.has('launch') || tokSet.has('open') || tokSet.has('switch') || tokSet.has('change') || tokSet.has('next') || tokSet.has('try') || tokens.length <= 2)) {
    return {
      cmd: tokSet.has('mp') || tokSet.has('multiplayer') ? 'mp' : 'start',
      args: [gameHit.slug, args].filter(Boolean).join(' '),
    };
  }

  // 3. Difficulty switch compounds (e.g. .hardmode, .easymode, .midlevel)
  const lvTok = tokens.find((t) => t === 'easy' || t === 'hard' || t === 'mid' || t === 'medium');
  if (lvTok && (tokSet.has('mode') || tokSet.has('level') || tokSet.has('diff') || tokSet.has('game'))) {
    const cleanLv = lvTok === 'medium' ? 'mid' : lvTok;
    return hasActiveGame
      ? { cmd: 'restart', args: cleanLv }
      : { cmd: 'random', args: `${cleanLv} skip` };
  }

  // 4. Timer & Countdown compounds (e.g. .turnofftimer, .moretime, .settimer45, .offclock)
  if (tokSet.has('timer') || tokSet.has('clock') || (tokSet.has('more') && tokSet.has('time'))) {
    if (tokSet.has('off') || tokSet.has('disable') || tokSet.has('stop') || tokSet.has('no')) {
      return { cmd: 'offgametimer', args: '' };
    }
    if (tokSet.has('on') || tokSet.has('enable') || tokSet.has('resume')) {
      return { cmd: 'ongametimer', args: '' };
    }
    const numTok = tokens.find((t) => /^\d+$/.test(t)) || args.match(/\d+/)?.[0];
    return { cmd: 'setgametimer', args: numTok || (tokSet.has('more') ? '60' : '') };
  }
  if (tokSet.has('countdown')) {
    if (tokSet.has('off') || tokSet.has('disable') || tokSet.has('no')) return { cmd: 'offcountdown', args: '' };
    if (tokSet.has('on') || tokSet.has('enable')) return { cmd: 'oncountdown', args: '' };
    const numTok = tokens.find((t) => /^\d+$/.test(t)) || args.match(/\d+/)?.[0];
    return { cmd: 'setcountdown', args: numTok || '' };
  }

  // 5. All Games / Score / Leaderboard compounds
  if ((tokSet.has('all') || tokSet.has('list') || tokSet.has('show') || tokSet.has('view')) && (tokSet.has('game') || tokSet.has('games'))) {
    return { cmd: 'games', args: args || 'all' };
  }
  if (tokSet.has('score') || tokSet.has('scores') || tokSet.has('leaderboard') || (tokSet.has('top') && tokSet.has('players'))) {
    return { cmd: 'players', args: '' };
  }

  // 6. Privacy / Anti-VV / Anti-Delete / ClearChat / Sync compounds
  if ((tokSet.has('vv') || tokSet.has('viewonce') || (tokSet.has('view') && tokSet.has('once'))) && (tokSet.has('unlock') || tokSet.has('open') || tokSet.has('unwrap') || tokSet.has('show') || tokSet.has('get') || tokSet.has('save'))) {
    return { cmd: 'vv', args };
  }
  if ((tokSet.has('clear') || tokSet.has('clean') || tokSet.has('wipe')) && (tokSet.has('chat') || tokSet.has('chats') || tokSet.has('screen') || tokSet.has('messages'))) {
    return { cmd: 'clearchat', args: '' };
  }
  if ((tokSet.has('restore') || tokSet.has('recover') || tokSet.has('show') || tokSet.has('view')) && (tokSet.has('deleted') || tokSet.has('delete'))) {
    if (tokSet.has('voice') || tokSet.has('note')) return { cmd: 'antirestordeletedvoicenote', args: 'restore' };
    if (tokSet.has('video')) return { cmd: 'antirestordeletedvideo', args: 'restore' };
    if (tokSet.has('sticker')) return { cmd: 'antirestordeletedchatsticker', args: 'restore' };
    if (tokSet.has('show') || tokSet.has('view')) return { cmd: 'shoulddeletedtext', args: '' };
    return { cmd: 'antrestoralldeletedchatandsync', args: '' };
  }
  if (tokSet.has('sync') && (tokSet.has('chat') || tokSet.has('chats') || tokSet.has('all'))) {
    return { cmd: 'antsyncandrestorallchatold&new', args: '' };
  }

  // 7. Fun & Utility compounds (e.g. .tellmeajoke, .makeqr, .genpassword, .checkstatus, .showmenu)
  if (tokSet.has('joke')) return { cmd: 'joke', args: '' };
  if (tokSet.has('fact')) return { cmd: 'fact', args: '' };
  if (tokSet.has('quote') || tokSet.has('quotes')) return { cmd: 'quote', args: '' };
  if (tokSet.has('riddle')) return { cmd: 'riddle', args: '' };
  if (tokSet.has('qr')) return { cmd: 'qr', args: args || 'https://wasbot.io' };
  if (tokSet.has('pass') || tokSet.has('password')) return { cmd: 'pass', args: args || '16' };
  if (tokSet.has('uuid')) return { cmd: 'uuid', args: '' };
  if (tokSet.has('flip') || tokSet.has('coin')) return { cmd: 'flip', args: '' };
  if (tokSet.has('dice') || tokSet.has('roll')) return { cmd: 'dice', args: args || '6' };
  if (tokSet.has('ping') || tokSet.has('speed')) return { cmd: 'ping', args: '' };
  if (tokSet.has('alive') || tokSet.has('uptime') || (tokSet.has('status') && (tokSet.has('bot') || tokSet.has('server') || tokSet.has('check')))) {
    return { cmd: 'alive', args: '' };
  }
  if (tokSet.has('menu') || ((tokSet.has('list') || tokSet.has('show') || tokSet.has('all')) && (tokSet.has('command') || tokSet.has('commands') || tokSet.has('help')))) {
    return { cmd: 'menu', args };
  }

  // 8. Live Browser / Search / Weather / Wiki / News / Define compounds
  if (tokSet.has('browse') || tokSet.has('browser') || tokSet.has('website') || (tokSet.has('open') && (tokSet.has('web') || tokSet.has('site') || tokSet.has('url')))) {
    return { cmd: 'browse', args };
  }
  if (tokSet.has('search') || tokSet.has('google') || tokSet.has('lookup') || tokSet.has('internet')) {
    const remainder = tokens.filter((t) => !['search', 'google', 'lookup', 'internet', 'web', 'online', 'for', 'the'].includes(t)).join(' ');
    return { cmd: 'search', args: args || remainder };
  }
  if (tokSet.has('weather')) {
    const cityTok = tokens.filter((t) => !['check', 'get', 'show', 'weather', 'in', 'for'].includes(t)).join(' ');
    return { cmd: 'weather', args: args || cityTok };
  }
  if (tokSet.has('wiki')) {
    const topicTok = tokens.filter((t) => !['wiki', 'search', 'lookup', 'check'].includes(t)).join(' ');
    return { cmd: 'wiki', args: args || topicTok };
  }
  if (tokSet.has('news')) {
    const topicTok = tokens.filter((t) => !['news', 'latest', 'check', 'get', 'show', 'headlines'].includes(t)).join(' ');
    return { cmd: 'news', args: args || topicTok };
  }
  if (tokSet.has('define')) {
    const wordTok = tokens.filter((t) => !['define', 'meaning', 'of'].includes(t)).join(' ');
    return { cmd: 'define', args: args || wordTok };
  }

  return null;
}

export interface InterpretedIntent {
  cmd: string;
  args: string;
}

function findGameKeywordInPhrase(text: string): GameDefinition | null {
  const low = text.toLowerCase();
  const quickMap: Array<[RegExp, string]> = [
    [/\b(snake|serpent|viper|python)\b/, 'snake-classic'],
    [/\b(snack|jollof|suya|burger|naijasnack)\b/, 'snake-snack'],
    [/\b(tic\s*tac\s*toe|ttt|x\s*and\s*o|xo)\b/, 'ttt-classic'],
    [/\b(football|soccer|penalty|shootout)\b/, 'football-striker'],
    [/\b(dice|casino|rolldice|lucky\s*7)\b/, 'dice-casino'],
    [/\b(word\s*cross|crossword)\b/, 'wordcross-world'],
    [/\b(spell|spelling|yoruba|igbo|hausa|pidgin)\b/, 'spelling-world'],
    [/\b(2048|merge)\b/, '2048-classic'],
    [/\b(miner|gold\s*miner|goldmine|treasure\s*dig)\b/, 'miner-gold'],
    [/\b(aircraft|airplane|aeroplane|jet|fighter|plane|sky\s*striker|dogfight)\b/, 'aircraft-ace'],
    [/\b(mine|minesweeper|bomb)\b/, 'mine-classic'],
    [/\b(memory|cards|pairs)\b/, 'mem-symbols'],
    [/\b(wordle|word\s*guess)\b/, 'wordle-classic'],
    [/\b(hangman)\b/, 'hang-classic'],
    [/\b(trivia|quiz)\b/, 'trivia-general'],
    [/\b(math|arithmetic|algebra)\b/, 'math-blitz'],
    [/\b(rps|rock\s*paper\s*scissors)\b/, 'rps-classic'],
    [/\b(simon|echo)\b/, 'simon-classic'],
    [/\b(reaction|reflex|whack)\b/, 'react-reflex'],
  ];
  for (const [re, slug] of quickMap) {
    if (re.test(low)) {
      return GAMES_CATALOG.find((g) => g.slug === slug) || null;
    }
  }
  for (const g of GAMES_CATALOG) {
    if (low.includes(g.slug) || low.includes(g.title.toLowerCase())) {
      return g;
    }
  }
  return null;
}

export interface NaturalIntentContext {
  isReply?: boolean;
  hasLastQuoted?: boolean;
  hasLastUrl?: boolean;
}

export function understandNaturalCommand(
  rawText: string,
  hasActiveGame: boolean,
  ctx?: NaturalIntentContext
): InterpretedIntent | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const low = trimmed.toLowerCase();

  // Clear / Wipe Chat intents
  if (
    /^(?:\.|!|\/|#)?(?:clear\s*chat|clean\s*chat|wipe\s*chat|reset\s*chat|clear\s*screen|clear\s*bot|clearchat)$/i.test(
      low
    )
  ) {
    return { cmd: 'clearchat', args: '' };
  }

  // Smart Pidgin / English Adapter Intents (without needing prefix)
  if (/^(?:menu|help|commands|wetin\s+(?:you|u)\s+fit\s+do|show.*menu)$/i.test(low) || /\b(?:wetin\s+(?:you|u)\s+fit\s+do|show\s+(?:me\s+)?(?:the\s+)?menu)\b/i.test(low)) {
    return { cmd: 'menu', args: '' };
  }
  if (/(?:who\s+is|who\s+be|who'?s)\s+(?:the\s+|your\s+)?(?:owner|admin|boss|creator|maker)\b/i.test(low)) {
    return { cmd: 'owner', args: '' };
  }
  if (/\b(?:ping|are\s+you\s+there|you\s+dey|u\s+dey|bot\s+dey)\b/i.test(low)) {
    return { cmd: 'ping', args: '' };
  }
  if (/^(?:hi|hello|hey|yo|sup|how\s*far|wetin\s*dey|good\s*(?:morning|afternoon|evening|night))\b[!?. ]*$/i.test(low)) {
    return { cmd: 'greet', args: trimmed };
  }
  if (/^(?:thank|thanks|thank\s*you|tnx|thx|oshe|daalu|nagode|ese)\b[!?. ]*$/i.test(low)) {
    return { cmd: 'thanks', args: trimmed };
  }
  if (ctx?.isReply && /(?:delete|del|remove|comot)\s+(?:the\s+|this\s+|that\s+)?(?:message|msg|this|chat)\b/i.test(low)) {
    return { cmd: 'delete_quoted', args: '' };
  }
  if (
    /(?:open|show|read|save|unlock|reveal)\s+(?:the\s+|this\s+|that\s+)?(?:view\s*once|vv|viewonce)\b/i.test(low) ||
    low === 'vv' ||
    ((ctx?.isReply || ctx?.hasLastQuoted) && /^(?:open|show|read|save|unlock)\s+(?:the\s+|this\s+|that\s+)?(?:photo|video|picture|pic|media|it)\b/i.test(low))
  ) {
    return { cmd: 'vv', args: /\b(me|dm|private)\b/i.test(low) ? 'me' : '' };
  }
  if (/(?:kick|remove|comot|throw\s+out)\s+(?:him|her|am|this|that|person|user|@)/i.test(low)) {
    const mention = trimmed.match(/@(\d+)/)?.[1] || '';
    return { cmd: 'kick', args: mention };
  }
  if (/(?:tag|mention)\s+(?:all|everybody|everyone|group|members)\b/i.test(low) || /\btagall\b/i.test(low)) {
    return { cmd: 'tagall', args: '' };
  }
  if (/(?:make|turn|convert|do)\s+(?:this\s+|that\s+|it\s+)?(?:to\s+|into\s+)?(?:a\s+)?(?:sticker|stiker)\b/i.test(low)) {
    return { cmd: 'sticker', args: '' };
  }
  if (/(?:close|lock)\s+(?:the\s+)?(?:group|gc)\b/i.test(low)) {
    return { cmd: 'mute', args: '' };
  }
  if (/(?:open|unlock)\s+(?:the\s+)?(?:group|gc)\b/i.test(low)) {
    return { cmd: 'unmute', args: '' };
  }
  if (/(?:antilink)\s+on\b/i.test(low)) {
    return { cmd: 'antilink', args: 'on' };
  }
  if (/(?:antivv)\s+on\b/i.test(low)) {
    return { cmd: 'antivv', args: 'on' };
  }

  // Video / Music Download Natural Intents (check before generic game "play")
  const videoReqMatch = trimmed.match(
    /^(?:download|get|send|fetch|dl)\s+(?:the\s+|a\s+|me\s+)?(?:video|mp4|tiktok|reel|clip)\b(?:\s+(?:of|for|about|from))?\s*(.*)$/i
  );
  if (videoReqMatch && (videoReqMatch[1] || ctx?.hasLastUrl)) {
    return { cmd: 'video', args: videoReqMatch[1].trim() };
  }

  const musicExplicitMatch = trimmed.match(
    /^(?:play|download|get|send|fetch|dl)\s+(?:the\s+|a\s+|me\s+)?(?:song|music|mp3|track|audio)\b(?:\s+(?:by|of|for))?\s*(.*)$/i
  );
  if (musicExplicitMatch) {
    return { cmd: 'play', args: musicExplicitMatch[1].trim() };
  }

  if (!hasActiveGame && /^play\s+(.+)$/i.test(trimmed)) {
    const playTarget = trimmed.replace(/^play\s+/i, '').trim();
    const gameHit = findGameKeywordInPhrase(playTarget);
    if (!gameHit) {
      return { cmd: 'play', args: playTarget };
    }
  }

  // Any URL or domain inside message (direct link or sentence asking to open/browse & perform a task)
  const rawDomainOrUrl =
    trimmed.match(/(?:https?:\/\/[^\s<>"'`()]+|www\.[^\s<>"'`()]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|ai|ng|co|uk|dev|app|info|edu|gov|tv|me|fm|xyz|gg|ly|be|to|cc)(?:\/[^\s<>"'`]*)?)/i)?.[0];
  const urlInside = rawDomainOrUrl ? rawDomainOrUrl.replace(/[),.;!?]+$/, '') : undefined;
  if (!hasActiveGame && urlInside) {
    if (/tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com|\.(?:mp4|mov|webm)(?:\?|$)/i.test(urlInside) || /\b(?:download|dl|video|mp4|tiktok|reel|clip)\b/i.test(low)) {
      return { cmd: 'video', args: urlInside };
    }
    if (/\.(?:mp3|m4a|ogg|wav)(?:\?|$)/i.test(urlInside) || /\b(?:song|music|mp3|audio)\b/i.test(low)) {
      return { cmd: 'play', args: urlInside };
    }
    const extraFocus = trimmed
      .replace(new RegExp(`\\.?${urlInside.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}`, 'i'), ' ')
      .replace(/^\s*(?:please\s+)?(?:go\s+to|open|browse|browser|visit|navigate\s+to)\s+(?:the\s+)?(?:link|url|site|website|page)?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { cmd: 'browse', args: extraFocus ? `${urlInside} ${extraFocus}` : urlInside };
  }
  if (!hasActiveGame && ctx?.hasLastUrl && /^(?:open|browse|read|check)\s+(?:that\s+|the\s+)?(?:link|url|site|page|it)\b/i.test(low)) {
    return { cmd: 'open_last_url', args: '' };
  }

  // Game timer natural intents (e.g. "set game timer 45", "set timerto30s", "off game timer", "on game timer")
  if (/\b(?:game\s*timer|gametimer|timer\s*to)\b/i.test(low) || /^(?:set|off|on)\s+(?:game\s*)?timer/i.test(low)) {
    if (/\b(?:off|disable|stop|pause)\b/i.test(low)) {
      return { cmd: 'offgametimer', args: '' };
    }
    if (/\b(?:on|enable|resume|start)\b/i.test(low) && !/\d/.test(low)) {
      return { cmd: 'ongametimer', args: '' };
    }
    const durMatch = low.match(/(\d+\s*(?:m(?:in(?:ute)?s?)?(?:\s*\d+\s*s?)?|s(?:ec(?:ond)?s?)?))\b/i) || low.match(/(\d+\s*[ms]?)\s*$/i);
    return { cmd: 'setgametimer', args: durMatch ? durMatch[1].trim() : '' };
  }

  // Lobby countdown natural intents (e.g. "set countdown 20", "off countdown", "on countdown")
  if (/\b(?:countdown|count\s*down)\b/i.test(low) || /^(?:set|off|on)\s+(?:lobby\s*)?countdown/i.test(low)) {
    if (/\b(?:off|disable|stop|pause)\b/i.test(low)) {
      return { cmd: 'offcountdown', args: '' };
    }
    if (/\b(?:on|enable|resume|start)\b/i.test(low) && !/\d/.test(low)) {
      return { cmd: 'oncountdown', args: '' };
    }
    const durMatch = low.match(/(\d+\s*(?:m(?:in(?:ute)?s?)?(?:\s*\d+\s*s?)?|s(?:ec(?:ond)?s?)?))\b/i) || low.match(/(\d+\s*[ms]?)\s*$/i);
    return { cmd: 'setcountdown', args: durMatch ? durMatch[1].trim() : '' };
  }

  // Direct math expressions anywhere (e.g. "25 * 4", "what is 120 + 45?", "calculate 15% of 2000")
  const mathNatural = low.match(/^(?:what\s+is|calculate|compute|solve|eval(?:uate)?|math)?\s*([0-9+\-*/().%^\s]{3,})$/);
  if (mathNatural && /[+\-*/%^]/.test(mathNatural[1]) && /\d/.test(mathNatural[1])) {
    return { cmd: 'calc', args: mathNatural[1].trim() };
  }
  const pctNatural = low.match(/(?:what\s+is|calc(?:ulate)?|find)?\s*(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/i);
  if (pctNatural) {
    return { cmd: 'pct', args: `${pctNatural[1]} ${pctNatural[2]}` };
  }
  const sqrtNatural = low.match(/(?:square\s*root|sqrt)\s*(?:of)?\s*(\d+(?:\.\d+)?)/i);
  if (sqrtNatural) {
    return { cmd: 'sqrt', args: sqrtNatural[1] };
  }
  const primeNatural = low.match(/is\s+(\d+)\s+(?:a\s+)?prime/i);
  if (primeNatural) {
    return { cmd: 'isprime', args: primeNatural[1] };
  }

  // Unit conversion natural phrases
  const unitPhrase = low.match(/(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*(c|celsius|f|fahrenheit|km|mi|miles|kg|lb|lbs|m|ft|feet|cm|in|gb|mb)\s+(?:to|in|into)\s+(c|celsius|f|fahrenheit|km|mi|miles|kg|lb|lbs|m|ft|feet|cm|in|gb|mb)/i);
  if (unitPhrase) {
    const val = unitPhrase[1];
    const from = unitPhrase[2].replace('celsius', 'c').replace('fahrenheit', 'f').replace('miles', 'mi').replace('lbs', 'lb').replace('feet', 'ft');
    const to = unitPhrase[3].replace('celsius', 'c').replace('fahrenheit', 'f').replace('miles', 'mi').replace('lbs', 'lb').replace('feet', 'ft');
    const pairCmd = `${from}2${to}`;
    return { cmd: pairCmd, args: val };
  }

  // Random / Auto-Generated / All Games Natural Intents
  const wantsMp = /\b(mp|multi|multiplayer|multi-user|friends|group|together|with\s+friends)\b/i.test(low);
  const wantsSkip = /\b(skip|now|fast|direct|instant|immediately)\b/i.test(low);
  let foundLevel: GameLevel | null = null;
  for (const tok of low.split(/\s+/)) {
    const lv = parseGameLevelInput(tok);
    if (lv) {
      foundLevel = lv;
      break;
    }
  }
  const flagSuffix = [foundLevel?.toLowerCase(), wantsMp ? 'mp' : '', wantsSkip ? 'skip' : '']
    .filter(Boolean)
    .join(' ');

  if (
    /\b(all\s+games|list\s+(?:all\s+)?games|show\s+(?:all\s+)?games|game\s+list|game\s+menu|what\s+games|games\s+available|108\s+games)\b/i.test(
      low
    )
  ) {
    return { cmd: 'games', args: foundLevel ? foundLevel.toLowerCase() : 'all' };
  }

  if (
    /\b(auto\s*gen(?:erate)?|generate\s+(?:a\s+)?(?:new\s+)?game|create\s+(?:a\s+)?(?:new\s+)?game|make\s+(?:a\s+)?(?:new\s+)?game|build\s+(?:a\s+)?game|invent\s+(?:a\s+)?game)\b/i.test(
      low
    )
  ) {
    const g = findGameKeywordInPhrase(low);
    const extra = [g?.engine || '', flagSuffix].filter(Boolean).join(' ');
    return { cmd: 'autogen', args: extra };
  }

  if (
    /\b(next\s+game|another\s+game|switch\s+game|change\s+game|skip\s+game|play\s+next)\b/i.test(
      low
    )
  ) {
    return { cmd: 'nextgame', args: flagSuffix };
  }

  if (
    /\b(prev(?:ious)?\s+game|last\s+game)\b/i.test(
      low
    )
  ) {
    return { cmd: 'prevgame', args: flagSuffix };
  }

  if (
    /\b(restart\s+(?:the\s+)?game|play\s+again|rematch|replay\s+game|reset\s+game)\b/i.test(
      low
    )
  ) {
    return { cmd: 'restart', args: flagSuffix };
  }

  if (
    hasActiveGame &&
    /\b(give\s+(?:me\s+)?(?:a\s+)?hint|need\s+(?:a\s+)?hint|clue\s+please|show\s+hint)\b/i.test(
      low
    )
  ) {
    return { cmd: 'hint', args: '' };
  }

  if (
    hasActiveGame &&
    /\b(show\s+(?:the\s+)?board|refresh\s+board|redraw\s+board)\b/i.test(
      low
    )
  ) {
    return { cmd: 'board', args: '' };
  }

  if (
    /\b(random\s+game|play\s+something|surprise\s+me|any\s+game|pick\s+(?:a\s+)?game|i\s*'?m\s+bored|im\s+bored|bored|give\s+me\s+(?:a\s+)?game)\b/i.test(
      low
    )
  ) {
    return { cmd: 'random', args: flagSuffix };
  }

  if (
    !hasActiveGame &&
    /\b(play|start|launch|open|let'?s\s+play|want\s+to\s+play)\b/i.test(low)
  ) {
    const gameHit = findGameKeywordInPhrase(low);
    if (gameHit) {
      return {
        cmd: wantsMp ? 'mp' : 'start',
        args: [gameHit.slug, foundLevel?.toLowerCase() || '', wantsSkip ? 'skip' : ''].filter(Boolean).join(' '),
      };
    }
  }

  // Privacy / Anti-VV / Anti-Delete / Sync natural phrases
  if (/\b(show|who|what)\s+.*deleted\s+(?:message|chat|text)/i.test(low)) {
    return { cmd: 'shoulddeletedtext', args: '' };
  }
  if (/\brestore\s+(?:all\s+)?deleted\b/i.test(low)) {
    return { cmd: 'antrestoralldeletedchatandsync', args: '' };
  }
  if (/\bsync\s+(?:all\s+|old\s+and\s+new\s+)?chats?\b/i.test(low)) {
    return { cmd: 'antsyncandrestorallchatold&new', args: '' };
  }

  // Utility natural intents
  if (/\b(strong\s+password|generate\s+(?:a\s+)?password|new\s+password)\b/i.test(low)) {
    return { cmd: 'pass', args: '16' };
  }
  if (/\b(generate\s+uuid|new\s+uuid)\b/i.test(low)) {
    return { cmd: 'uuid', args: '' };
  }
  if (/\b(flip\s+(?:a\s+)?coin|heads\s+or\s+tails)\b/i.test(low)) {
    return { cmd: 'flip', args: '' };
  }
  if (/\b(roll\s+(?:a\s+)?dice|roll\s+d\d+)\b/i.test(low)) {
    const sides = low.match(/d(\d+)/)?.[1] || '6';
    return { cmd: 'dice', args: sides };
  }
  if (/\b(tell\s+(?:me\s+)?(?:a\s+)?joke|make\s+me\s+laugh)\b/i.test(low)) {
    return { cmd: 'joke', args: '' };
  }
  if (/\b(tell\s+(?:me\s+)?(?:a\s+)?fact|fun\s+fact)\b/i.test(low)) {
    return { cmd: 'fact', args: '' };
  }
  if (/\b(what\s+time\s+is\s+it|current\s+time|server\s+time|what\s+day\s+is\s+it)\b/i.test(low)) {
    return { cmd: 'time', args: '' };
  }
  if (/\b(offline\s+mode|go\s+offline|work\s+offline)\b/i.test(low)) {
    return { cmd: 'offline', args: low.includes('off') && !low.includes('offline mode') ? 'off' : 'on' };
  }

  // Live Browser & Optional-Detail Natural Intents
  if (!hasActiveGame && /^(?:https?:\/\/\S+|www\.\S+|(?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|ng|co|uk|dev|app|info|edu|gov|tv|me|fm|xyz|gg|ly|be|to|cc)(?:\/\S*)?)$/i.test(trimmed)) {
    return { cmd: 'browse', args: trimmed };
  }
  const openSiteMatch = trimmed.match(/^(?:browse|visit|open\s+(?:website|site|link|page)?|go\s+to)\s+((?:https?:\/\/|www\.)?\S+\.\S.*)$/i);
  if (!hasActiveGame && openSiteMatch) {
    return { cmd: 'browse', args: openSiteMatch[1].trim() };
  }
  const searchMatch = trimmed.match(/^(?:search(?:\s+the\s+web|\s+online|\s+google)?(?:\s+for)?|google|look\s*up|browse(?:\s+for)?|find\s+(?:info|online|out\s+about))\s*(.*)$/i);
  if (searchMatch) {
    return { cmd: 'search', args: (searchMatch[1] || '').trim() };
  }
  const weatherMatch = trimmed.match(/^(?:what'?s\s+the\s+|check\s+|get\s+)?weather(?:\s+(?:in|for|at))?\s*(.*)$/i);
  if (weatherMatch) {
    return { cmd: 'weather', args: (weatherMatch[1] || '').replace(/[?]+$/, '').trim() };
  }
  const newsMatch = trimmed.match(/^(?:latest|today'?s|check|get|show)?\s*news(?:\s+(?:about|on|for))?\s*(.*)$/i);
  if (newsMatch) {
    return { cmd: 'news', args: (newsMatch[1] || '').replace(/[?]+$/, '').trim() };
  }
  const wikiMatch = trimmed.match(/^(?:wikipedia|wiki|who\s+is|who\s+was)\s+(.+?)[?]*$/i);
  if (wikiMatch) {
    return { cmd: 'wiki', args: wikiMatch[1].trim() };
  }
  const defineMatch = trimmed.match(/^(?:define|definition\s+of|meaning\s+of)\s+(.+?)[?]*$/i);
  if (defineMatch) {
    return { cmd: 'define', args: defineMatch[1].trim() };
  }
  const broadTaskMatch = trimmed.match(/^(?:help\s+me\s+)?(plan\s+(?:a\s+)?trip|book\s+(?:a\s+)?(?:flight|hotel)|compare|shop|buy|recommend)$/i);
  if (!hasActiveGame && broadTaskMatch) {
    const word = broadTaskMatch[1].split(/\s+/)[0].toLowerCase();
    return { cmd: word, args: '' };
  }

  return null;
}

// Offline Multilingual Dictionary (Instant Offline Translation)
const OFFLINE_PHRASES: Record<string, Record<string, string>> = {
  hello: {
    spanish: 'Hola', french: 'Bonjour', yoruba: 'Bawo / E kaaro', igbo: 'Ndewo',
    hausa: 'Sannu', pidgin: 'How far!', arabic: 'Marhaban (مرحبا)', swahili: 'Habari / Jambo',
    german: 'Hallo', portuguese: 'Olá',
  },
  'thank you': {
    spanish: 'Gracias', french: 'Merci', yoruba: 'E se (Ẹ ṣé)', igbo: 'Daalu / Imela',
    hausa: 'Nagode', pidgin: 'I appreciate well well / Thank you', arabic: 'Shukran (شكرا)', swahili: 'Asante',
    german: 'Danke', portuguese: 'Obrigado',
  },
  'good morning': {
    spanish: 'Buenos días', french: 'Bonjour', yoruba: 'E kaaro (Ẹ káàárọ̀)', igbo: 'Ututu oma',
    hausa: 'Ina kwana', pidgin: 'Morning o!', arabic: 'Sabah al-khair', swahili: 'Habari za asubuhi',
    german: 'Guten Morgen', portuguese: 'Bom dia',
  },
  'good night': {
    spanish: 'Buenas noches', french: 'Bonne nuit', yoruba: 'O daaro (Ó dàárọ̀)', igbo: 'Ka chi foo',
    hausa: 'Mu kwana lafiya', pidgin: 'Sleep tight o', arabic: 'Tusbih ala khair', swahili: 'Usiku mwema',
    german: 'Gute Nacht', portuguese: 'Boa noite',
  },
  'how are you': {
    spanish: '¿Cómo estás?', french: 'Comment ça va ?', yoruba: 'Bawo ni? / Se alafia ni?', igbo: 'Kedu ka i mere?',
    hausa: 'Yaya kake?', pidgin: 'How body? / How you dey?', arabic: 'Kaifa haluka?', swahili: 'Habari gani?',
    german: 'Wie geht es dir?', portuguese: 'Tudo bem?',
  },
  peace: {
    spanish: 'Paz', french: 'Paix', yoruba: 'Alafia', igbo: 'Udo',
    hausa: 'Salama / Lafiya', pidgin: 'Peace / Cool', arabic: 'Salam (سلام)', swahili: 'Amani',
    german: 'Frieden', portuguese: 'Paz',
  },
  love: {
    spanish: 'Amor', french: 'Amour', yoruba: 'Ife (Ìfẹ́)', igbo: 'Ihunanya',
    hausa: 'Soyayya', pidgin: 'Love / Feeling', arabic: 'Hubb (حب)', swahili: 'Upendo',
    german: 'Liebe', portuguese: 'Amor',
  },
  friend: {
    spanish: 'Amigo', french: 'Ami', yoruba: 'Ore (Ọ̀rẹ́)', igbo: 'Enyi',
    hausa: 'Aboki', pidgin: 'Padi / Guy', arabic: 'Sadiq', swahili: 'Rafiki',
    german: 'Freund', portuguese: 'Amigo',
  },
  water: {
    spanish: 'Agua', french: 'Eau', yoruba: 'Omi', igbo: 'Mmiri',
    hausa: 'Ruwa', pidgin: 'Wota / Water', arabic: 'Maa', swahili: 'Maji',
    german: 'Wasser', portuguese: 'Água',
  },
  food: {
    spanish: 'Comida', french: 'Nourriture', yoruba: 'Ounje', igbo: 'Nri',
    hausa: 'Abinci', pidgin: 'Chop / Food', arabic: 'Taam', swahili: 'Chakula',
    german: 'Essen', portuguese: 'Comida',
  },
};

export function translateOffline(text: string, targetLang: string): string {
  const clean = text.trim().toLowerCase();
  const lang = targetLang.trim().toLowerCase();
  const exact = OFFLINE_PHRASES[clean];
  if (exact) {
    const hit = Object.entries(exact).find(([k]) => lang.includes(k) || k.includes(lang));
    if (hit) {
      return `🌐 *Offline Translation (${hit[0].toUpperCase()}):*\n*${text}* ➜ *${hit[1]}*`;
    }
  }
  const words = clean.split(/\s+/);
  const wordHits: string[] = [];
  for (const w of words) {
    const entry = OFFLINE_PHRASES[w];
    if (entry) {
      const hit = Object.entries(entry).find(([k]) => lang.includes(k) || k.includes(lang));
      if (hit) wordHits.push(hit[1]);
    }
  }
  if (wordHits.length > 0) {
    return `🌐 *Offline Phrase Match (${targetLang}):*\n*${wordHits.join(' ')}*`;
  }
  return `🌐 *Offline Translator:* Phrase "${text}" saved for *${targetLang}*. (Direct offline phrasebook covers greetings, Yoruba, Igbo, Hausa, Pidgin, Spanish, French, Arabic, Swahili, German & Portuguese — connect internet + Gemini API key for full long-paragraph translation.)`;
}

// Offline Curated Knowledge Base
const OFFLINE_KB: Array<{ keys: RegExp; title: string; body: string }> = [
  {
    keys: /\b(typescript|javascript|node\.?js|express|react|vite)\b/i,
    title: 'TypeScript / Node / React Tip',
    body: '• Keep shared types in `shared/` and use explicit `.ts` imports on Node 22 native TypeScript.\n• Always validate request bodies before passing them to state or DB calls.\n• In React, avoid mutating state arrays directly—use functional updates `setState(prev => ...)`.',
  },
  {
    keys: /\b(render|deploy|hosting|sleep|keep.?alive|server|port)\b/i,
    title: 'Render & Server Deployment Guide',
    body: '• Bind Express to `0.0.0.0` and `Number(process.env.PORT || 3000)`.\n• WASBOT Keep-Alive pings `/health` every 9 minutes automatically so the container stays awake.\n• Use `npm run build` for production bundles and `npm start` (`node server.ts`).',
  },
  {
    keys: /\b(whatsapp|baileys|qr|pair|antivv|antidelete|sync)\b/i,
    title: 'WASBOT WhatsApp Engine Guide',
    body: '• Connect via QR or 8-digit phone pairing in the *Connect* tab.\n• `.antivv`, `.antivvoicenote`, and `.antivvideo` auto-unlock View-Once media immediately.\n• `.antoldchatsync`, `.antnewchatsync`, and `.antrestoralldeletedchatandsync` keep deleted texts, voice notes, videos & stickers synced.',
  },
  {
    keys: /\b(snake|game|games|multiplayer|setup|skip|upx3|up×3)\b/i,
    title: 'WASBOT Games Pro Guide',
    body: '• Send `.games` to list ALL 127 games, or `.random` / `.autogen` to launch instantly.\n• In Setup, reply `easy mp`, `hard skip`, `grid 14`, or `add Alice, Bob`.\n• In Snake, move 1 step (`up`) or multi-step (`up×3`, `down×2`, `right×4`, `up×2 right×3`).',
  },
  {
    keys: /\b(nigeria|lagos|abuja|naija|yoruba|igbo|hausa|pidgin)\b/i,
    title: 'Nigeria & Cultural Highlights',
    body: '• Nigeria features 250+ ethnic groups with Yoruba, Igbo, Hausa & Nigerian Pidgin widely spoken.\n• Lagos is Africa\'s largest tech hub ("Yabacon Valley"), and Abuja is the federal capital.\n• Try `.spelling yoruba`, `.spelling igbo`, `.spelling hausa`, `.spelling pidgin`, or `.wordcross nigeria`!',
  },
  {
    keys: /\b(ai|artificial intelligence|machine learning|llm|gemini)\b/i,
    title: 'AI & Smart Automation Overview',
    body: '• Modern AI systems combine fast deterministic local engines (zero latency, works offline) with large language models when online.\n• WASBOT runs a hybrid brain: local offline intent, fuzzy matching, math/unit solver & knowledge base + Gemini AI when online.',
  },
  {
    keys: /\b(productivity|focus|study|learn|habit|discipline|procrastinat)\b/i,
    title: 'Smart Productivity Strategy',
    body: '1. Pick ONE high-impact task and work a focused 25-minute Pomodoro sprint.\n2. Write down distracting ideas in `.todo add <task>` or `.note save` instead of switching tabs.\n3. Review progress after each block and take a 5-minute break.',
  },
  {
    keys: /\b(business|startup|money|income|marketing|sales|pitch)\b/i,
    title: 'Lean Business & Growth Playbook',
    body: '• Solve one painful, frequent problem for a clear niche before adding extra features.\n• Talk to 5 real users early, measure retention, and automate repetitive onboarding.\n• Track costs cleanly with `.budget add <amount> <note>`.',
  },
  {
    keys: /\b(fitness|workout|health|gym|diet|sleep|water)\b/i,
    title: 'Daily Health & Energy Checklist',
    body: '• Hydrate early (500ml water), aim for 7–8 hours of consistent sleep, and get 20–30 minutes of movement.\n• Combine strength basics (push-ups, squats, planks) with brisk walking.\n• Check your BMI anytime offline with `.bmi <kg> <cm>`.',
  },
];

const MOTIVATIONS = [
  'Stay consistent: small daily upgrades compound faster than occasional bursts of intensity.',
  'Done and shipped beats endlessly planned. Take the next clear step right now.',
  'Clarity comes from action—test one idea, learn from the output, and refine.',
  'Protect your focus like your most valuable asset; one deep hour outperforms four distracted ones.',
];

const STORIES = [
  'At 2:00 AM in Lagos, the server hummed quietly while a solo builder pushed one final patch. By sunrise, thousands of messages synced cleanly without a single dropped frame—proof that steady craftsmanship wins.',
  'Deep inside a neon grid, a tiny serpent learned to leap three tiles at a time (`up×3`). Every corner turned faster, every snack fueled its reach, until the entire arena glowed emerald.',
];

const POEMS = [
  'Silent circuits wake at dawn,\nEvery question answered, doubts withdrawn.\nOnline or off, the signal stays bright,\nTurning raw ideas into instant light.',
];

export function smartOfflineAnswer(
  rawInput: string,
  options?: { senderName?: string; systemInstruction?: string; cmdName?: string; conversational?: boolean }
): string {
  const prompt = rawInput.trim();
  const low = prompt.toLowerCase();
  const cmdName = (options?.cmdName || '').toLowerCase();
  const user = options?.senderName || 'Friend';
  const conversational = Boolean(options?.conversational);

  // 1. Direct command-specific smart offline execution for creative/utility commands
  if (cmdName === 'motivate' || cmdName === 'inspire' || /\b(motivate|motivation|inspire)\b/.test(low)) {
    const pick = MOTIVATIONS[Math.floor(Math.random() * MOTIVATIONS.length)];
    return conversational ? pick : `🔥 *Daily Drive:*\n${pick}`;
  }
  if (cmdName === 'story' || /\bwrite\s+(?:me\s+)?(?:a\s+)?story\b/.test(low)) {
    const pick = STORIES[Math.floor(Math.random() * STORIES.length)];
    return conversational ? pick : `📖 *Short Story:*\n${pick}`;
  }
  if (cmdName === 'poem' || /\bwrite\s+(?:me\s+)?(?:a\s+)?poem\b/.test(low)) {
    return conversational ? POEMS[0] : `✍️ *Short Verse:*\n${POEMS[0]}`;
  }
  if (cmdName === 'workout' || /\b(workout|exercise\s+plan)\b/.test(low)) {
    return `💪 *15-Min No-Equipment Workout:*\n• 3×12 Push-ups\n• 3×15 Bodyweight Squats\n• 3×30s Plank\n• 3×20 Jumping Jacks\n_(Rest 45s between rounds & hydrate!)_`;
  }
  if (cmdName === 'plan' || cmdName === 'roadmap') {
    return `🗺️ *Action Plan${prompt ? ` for "${prompt}"` : ''}:*\n1. *Define Goal:* Write the exact outcome in 1 sentence.\n2. *First Milestone:* Break into a 20-minute deliverable.\n3. *Track:* Use \`.todo add <step>\` and \`.remind <mins> <task>\`.\n4. *Ship & Review:* Test live, gather feedback, iterate.`;
  }
  if (cmdName === 'caption' || cmdName === 'bio') {
    return `✨ *Bio / Caption Ideas:*\n• Building cool things in silence ⚡\n• Zero excuses. Pure execution. 🚀\n• Turning ideas into live systems 💡`;
  }
  if (cmdName === 'debug' || cmdName === 'fix') {
    return `🛠️ *Debug Checklist${prompt ? ` (${prompt})` : ''}:*\n1. Reproduce the exact failing input & check the first error line.\n2. Verify types, imports, and environment variables.\n3. Log boundary inputs/outputs and isolate server vs client.\n4. Re-compile and test the live endpoint directly.`;
  }

  // 2. Greetings & Conversational Self-Awareness
  if (/^(hi|hello|hey|yo|sup|good\s*(morning|afternoon|evening)|howdy|greetings|bawo|ndewo|sannu)\b[!?.]*$/i.test(low)) {
    if (conversational) {
      return `Hey ${user}! How's it going? Ask me anything or tell me what you want me to do.`;
    }
    return `👋 Hey *${user}*! I'm *WASBOT Smart Brain* (Online + 100% Offline Ready).\n\nTry anything naturally:\n• \`games\` — View ALL *${GAMES_CATALOG.length}* games\n• \`play random game\` or \`start snake hard skip\`\n• \`calculate 25% of 4800\` or \`37c to f\`\n• \`clearchat\` · \`antivv\` · \`shoulddeletedtext\`\n• Ask me any coding, productivity, math, or trivia question!`;
  }

  if (/\b(who\s+are\s+you|what\s+are\s+you|your\s+name|who\s+made\s+you|what\s+can\s+you\s+do)\b/i.test(low)) {
    if (conversational) {
      return `I'm your personal WhatsApp assistant! You can chat with me normally using .m, ask questions, or tell me to do things like play games, check the weather, translate text, unlock view-once media, or restore deleted messages.`;
    }
    return `🧠 *I am WASBOT.io Smart Assistant*\n• *Mode:* Hybrid AI (Gemini + 100% Local Offline Brain)\n• *Games:* *${GAMES_CATALOG.length}* interactive games + Unlimited Multi-User + Auto-Gen\n• *Commands:* *${ALL_CAPABILITIES.length}+* built-in tools, math, converters, text styles, Anti-VV, Anti-Delete & Chat Sync\n• *Try:* Send \`.games\`, \`.random\`, \`.menu\`, or ask any question!`;
  }

  if (/^(thanks|thank\s*you|thx|ty|appreciate|daalu|nagode|ese)\b/i.test(low)) {
    return conversational
      ? `Anytime, ${user}! Let me know whenever you need anything else.`
      : `🤝 Anytime, *${user}*! Ready whenever you want to run a command, ask a question, or play a game.`;
  }

  if (/\b(how\s+are\s+you|how\s+you\s+dey|how\s+is\s+it\s+going)\b/i.test(low)) {
    if (conversational) {
      return `I'm doing great, ${user}! What's on your mind?`;
    }
    const upMin = Math.floor(process.uptime() / 60);
    return `⚡ Running fast at 100% efficiency! Uptime: *${upMin}m*, *${GAMES_CATALOG.length}* games loaded, and my offline smart engine is wide awake. How can I help you, *${user}*?`;
  }

  // 3. Decision / Choice helper ("should I X or Y" / "choose between X and Y")
  const orMatch = prompt.match(/(?:choose|pick|between|should\s+i|better:?)\s+(.+?)\s+(?:or|vs\.?)\s+(.+?)[?]*$/i);
  if (orMatch) {
    const optA = orMatch[1].trim();
    const optB = orMatch[2].trim();
    const scoreA = crypto.createHash('md5').update(optA).digest()[0] % 100;
    const winner = scoreA >= 50 ? optA : optB;
    return `⚖️ *Smart Decision Analysis:*\n• Option A: *${optA}*\n• Option B: *${optB}*\n\n💡 *Recommendation:* Go with *${winner}* if speed & clarity matter most right now—test it first in a small step and adjust fast.`;
  }

  // 4. Offline Knowledge Base Matching
  for (const entry of OFFLINE_KB) {
    if (entry.keys.test(low) || (cmdName && entry.keys.test(cmdName))) {
      return conversational ? entry.body : `🧠 *${entry.title}* _(Offline Smart Brain)_\n\n${entry.body}`;
    }
  }

  // 5. Role-specific smart offline answer if an AI specialist command was invoked
  if (cmdName && cmdName in AI_ROLE_MAP) {
    return `🧠 *${cmdName.toUpperCase()} Assistant* _(Offline Mode)_\n\n*Topic:* ${prompt}\n• *Key Principle:* Break "${prompt}" into clear constraints, measurable inputs, and actionable steps.\n• *Next Step:* Use \`.todo add ${prompt.slice(0, 30)}\` to track it or connect Gemini API key for deep long-form generation.`;
  }

  if (conversational) {
    return `I'm currently in offline mode (or GEMINI_API_KEY isn't set on the server yet), so I can't give a full AI reply to "${prompt.slice(0, 120)}" right now. Add GEMINI_API_KEY in your Render environment variables for full natural AI chat — or ask me to run any action like weather, math, search, games, view-once, or deleted messages!`;
  }

  // 6. Smart Fuzzy Suggestion + Context-Aware Offline Synthesis for random commands or questions
  const topicWords = (cmdName ? `${cmdName} ${prompt}` : prompt)
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const tokens = topicWords
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const capMatches = ALL_CAPABILITIES.filter((cap) =>
    tokens.some(
      (t) =>
        cap.cmd.toLowerCase().includes(t) ||
        cap.description.toLowerCase().includes(t) ||
        cap.aliases.some((a) => a.toLowerCase().includes(t))
    )
  ).slice(0, 4);

  const gameMatches = GAMES_CATALOG.filter((g) =>
    tokens.some(
      (t) =>
        g.title.toLowerCase().includes(t) ||
        g.category.toLowerCase().includes(t) ||
        g.engine.toLowerCase().includes(t)
    )
  ).slice(0, 3);

  const lines: string[] = [
    `🧠 *WASBOT Smart Brain* _(100% Offline Ready)_`,
    cmdName
      ? `Understood your request for *${cmdName.replace(/[_-]+/g, ' ')}*${prompt ? ` (*"${prompt}"*)` : ''}:`
      : `Here is a quick smart breakdown for _"${prompt.slice(0, 120)}"_:`,
  ];

  if (gameMatches.length > 0) {
    lines.push(
      `\n🎮 *Matching Games Ready to Play:*\n${gameMatches
        .map((g) => `• *${g.title}* — send \`.start ${g.slug}\` or \`.mp ${g.slug}\``)
        .join('\n')}`
    );
  }

  if (capMatches.length > 0) {
    lines.push(
      `\n⚡ *Smart Actions You Can Run Right Now:*\n${capMatches
        .map((c) => `• \`.${c.usage}\` — ${c.description}`)
        .join('\n')}`
    );
  }

  if (gameMatches.length === 0 && capMatches.length === 0) {
    lines.push(
      `\n• Tell me in plain words what you want (e.g. _"play random game"_, _"show all games"_, _"calculate 18% of 5000"_, _"clear chat"_, or _"generate a password"_).`
    );
    lines.push(`• Send \`.games\` to see ALL *${GAMES_CATALOG.length}* games or \`.menu\` for all *${ALL_CAPABILITIES.length}+* commands.`);
  }

  return lines.join('\n');
}
