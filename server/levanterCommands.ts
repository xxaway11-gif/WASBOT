import crypto from 'node:crypto';
import {
  ALL_CAPABILITIES,
  AI_ROLE_MAP,
  UNIT_FACTOR_MAP,
  CAPABILITY_CATEGORIES,
} from '../shared/levanterCatalog.ts';
import { GAMES_CATALOG } from '../shared/gamesCatalog.ts';
import { askGemini } from './geminiService.ts';
import { smartOfflineAnswer } from './smartOfflineBrain.ts';
import {
  browseWebPage,
  browserSearch,
  fetchLiveDictionary,
  fetchLiveNews,
  fetchLiveWeather,
  fetchLiveWiki,
} from './webBrowserService.ts';

interface ChatMemoryStore {
  budgets: Array<{ amount: number; note: string }>;
  todos: Array<{ text: string; done: boolean }>;
  notes: Record<string, string>;
  warnings: Record<string, number>;
  bannedWords: string[];
  groupSettings: {
    antifake: boolean;
    antiedit: boolean;
    antidelete: boolean;
    antiwords: boolean;
    antigm: boolean;
    antispam: boolean;
    greetings: boolean;
    welcomeMsg: string;
    muted: boolean;
    pdm: boolean;
    gname: string;
    gdesc: string;
    exifPack: string;
    exifAuthor: string;
  };
}

const chatStores = new Map<string, ChatMemoryStore>();

function getStore(chatId: string): ChatMemoryStore {
  let s = chatStores.get(chatId);
  if (!s) {
    s = {
      budgets: [],
      todos: [],
      notes: {},
      warnings: {},
      bannedWords: [],
      groupSettings: {
        antifake: false,
        antiedit: true,
        antidelete: true,
        antiwords: false,
        antigm: false,
        antispam: false,
        greetings: true,
        welcomeMsg: 'Welcome to the group!',
        muted: false,
        pdm: true,
        gname: 'WASBOT Group',
        gdesc: 'Powered by WASBOT.io',
        exifPack: 'WASBOT.io',
        exifAuthor: 'Levanter',
      },
    };
    chatStores.set(chatId, s);
  }
  return s;
}

const MORSE_MAP: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..', '0': '-----', '1': '.----', '2': '..---', '3': '...--',
  '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  ' ': '/',
};
const MORSE_REV: Record<string, string> = Object.fromEntries(
  Object.entries(MORSE_MAP).map(([k, v]) => [v, k])
);

function mapAsciiWithOffset(text: string, upperStart: number, lowerStart: number): string {
  return text
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
      return ch;
    })
    .join('');
}

const SMALL_CAPS: Record<string, string> = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ',
  k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ',
  u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};

const FLIP_MAP: Record<string, string> = {
  a: 'ɐ', b: 'q', c: 'ɔ', d: 'p', e: 'ǝ', f: 'ɟ', g: 'ƃ', h: 'ɥ', i: 'ᴉ', j: 'ɾ',
  k: 'ʞ', l: 'l', m: 'ɯ', n: 'u', o: 'o', p: 'd', q: 'b', r: 'ɹ', s: 's', t: 'ʇ',
  u: 'n', v: 'ʌ', w: 'ʍ', x: 'x', y: 'ʎ', z: 'z',
};

const JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'I told my server a joke about UDP, but I am not sure if it got it.',
  'There are 10 kinds of people: those who understand binary and those who do not.',
  'A SQL query walks into a bar, walks up to two tables and asks: Can I join you?',
  'Why did the developer go broke? Because they used up all their cache.',
];

const FACTS = [
  'Octopuses have three hearts and blue copper-based blood.',
  'Honey never spoils — archaeologists have found edible honey in 3,000-year-old tombs.',
  'A day on Venus is longer than a year on Venus.',
  'The first computer bug was an actual moth found inside the Harvard Mark II relay in 1947.',
  'Bananas are berries, while strawberries are not botanically berries.',
];

const QUOTES = [
  'Simplicity is the soul of efficiency. — Austin Freeman',
  'Make it work, make it right, make it fast. — Kent Beck',
  'Action is the foundational key to all success. — Pablo Picasso',
  'Well begun is half done. — Aristotle',
];

const RIDDLES = [
  'What has keys but cannot open locks? (A keyboard / piano)',
  'The more you take away from me, the bigger I get. What am I? (A hole)',
  'What runs all around a backyard yet never moves? (A fence)',
  'What can travel around the world while staying in a corner? (A stamp)',
];

const TRUTHS = [
  'What is the funniest text you accidentally sent to the wrong chat?',
  'Which app on your phone has the most screen time this week?',
  'What is a skill you wish you could learn overnight?',
  'What song do you secretly replay on loop?',
];

const DARES = [
  'Send the 5th emoji in your recently used list with zero explanation.',
  'Type your next message in all backwards letters using .rev!',
  'Share your honest 1-sentence movie review of the last film you watched.',
  'Start a game right now with .start ttt and challenge someone!',
];

const WYRS = [
  'Would you rather have unlimited fast Wi-Fi everywhere or never need sleep?',
  'Would you rather live 100 years in the past or 100 years in the future?',
  'Would you rather speak every language fluently or master every musical instrument?',
];

const EIGHT_BALL = [
  'Yes — definitely.',
  'Outlook looks good.',
  'Without a doubt.',
  'Ask again later.',
  'Cannot predict now.',
  'Better not tell you now.',
  'Very doubtful.',
  'My sources say no.',
];

function safeEvalMath(expr: string): number {
  const cleaned = expr.replace(/\s+/g, '');
  if (!/^[0-9+\-*/().%^]+$/.test(cleaned)) {
    throw new Error('Only numbers and + - * / ( ) % ^ operators are allowed.');
  }
  const jsExpr = cleaned.replace(/\^/g, '**');
  const fn = new Function(`"use strict"; return (${jsExpr});`);
  const res = fn();
  if (typeof res !== 'number' || !Number.isFinite(res)) {
    throw new Error('Invalid math expression.');
  }
  return Math.round(res * 100000) / 100000;
}

export function renderLevanterMenu(prefix: string, filterArg: string): string {
  const q = filterArg.trim().toLowerCase();

  if (!q) {
    return `🚀 *WASBOT.io FULL MENU (${ALL_CAPABILITIES.length.toLocaleString()}+ Commands)*
_Simple typing: use \`${prefix}\`, \`!\`, \`/\`, \`#\`, or skip the prefix!_

⚡ *1. Core Bot, Natural Chat (.m) & Chat Tools*
• \`${prefix}m <anything>\` — Chat naturally or ask the bot to do anything
• \`${prefix}alive\` — Bot status, RAM, uptime, Offline Brain & Keep-Alive
• \`${prefix}offline [on|off]\` — Force 100% local Offline Smart Brain mode
• \`${prefix}clear\` / \`${prefix}clearchat\` — Clear chat messages only (keeps bot & games active)
• \`${prefix}list\` · \`${prefix}help\` · \`${prefix}afk <reason|off>\`

🎮 *2. WASBOT GAMES TAB (${GAMES_CATALOG.length} Live Games)*
• \`${prefix}games [easy|mid|hard]\` — List *ALL ${GAMES_CATALOG.length} Games* Big & Bold
• \`${prefix}start <game> [easy|mid|hard] [skip]\` — Pre-game Setup (or skip straight in)
• \`${prefix}random [easy|mid|hard]\` · \`${prefix}autogen [level]\` — Random or Auto-Generated Game
• \`${prefix}mp <game>\` — *Multi-User Setup & Lobby* (\`${prefix}enter\` · \`${prefix}go\`)
• \`${prefix}setgametimer <sec>\` · \`${prefix}offgametimer\` · \`${prefix}ongametimer\` — Turn timer controls
• \`${prefix}setcountdown <sec>\` · \`${prefix}offcountdown\` · \`${prefix}oncountdown\` — Lobby countdown controls
• _Snake Pro:_ Reply \`up×3\`, \`right×4\`, \`up×2 right×3\`, or \`up\`

🛡️ *3. Privacy, Anti-VV, Anti-Block & Chat Sync*
• \`${prefix}vv\` / \`${prefix}vv2\` / \`${prefix}vv3\` (\`${prefix}save\`) / \`${prefix}antivv on|off\` — Unlock & save View-Once photos, videos & voice notes
• \`${prefix}antiviewdelettext\` / \`${prefix}restoredelettext\` / \`${prefix}antirestordeletedvoicenote\` / \`${prefix}antirestordeletedvideo\` / \`${prefix}antirestordeletedchatsticker\` — Auto-restore deleted texts & media
• \`${prefix}antiunblockself\` / \`${prefix}anticannotblockme\` / \`${prefix}antusercannotblockme\` — Anti-block & self-unblock shield
• \`${prefix}antoldchatsync\` / \`${prefix}antnewchatsync\` / \`${prefix}antsyncandrestorallchatold&new\` / \`${prefix}antrestoralldeletedchatandsync\` — Old & new chat sync
• \`${prefix}block\` / \`${prefix}unblock\` · \`${prefix}getjids\` · \`${prefix}broadcast\` · \`${prefix}forward\`

📂 *4. Browse All Categories*
• \`${prefix}menu ai\` — Smart AI Brain (Online + Offline) & 220 specialists
• \`${prefix}menu group\` — Levanter Admin & Anti-Spam
• \`${prefix}menu games\` — All ${GAMES_CATALOG.length} Playable Chat & 3D Games
• \`${prefix}menu tools\` — 150 Text Styles & Encoders
• \`${prefix}menu convert\` — 180 Unit & Math Calculators
• \`${prefix}menu fun\` — Jokes, Dice, 8-Ball & Social
• \`${prefix}menu util\` — QR, Budget, Todo, Notes, Passwords

💬 _Normal Chat & Tasks:_ Start with \`${prefix}m\` to talk naturally or ask me to do something (e.g. \`${prefix}m how are you?\`, \`${prefix}m play snake\`, \`${prefix}m weather in Lagos\`)!`;
  }

  const aliasCat: Record<string, string> = {
    ai: 'AI & Smart Tools',
    group: 'Levanter Group & Admin',
    admin: 'Levanter Group & Admin',
    games: 'Games & Arcade',
    game: 'Games & Arcade',
    tools: 'Text & Encoders',
    text: 'Text & Encoders',
    convert: 'Unit & Math Converters',
    calc: 'Unit & Math Converters',
    fun: 'Fun & Social',
    util: 'Utilities & Productivity',
    utils: 'Utilities & Productivity',
    bot: 'Bot & Keep-Alive',
  };

  const targetCat = aliasCat[q] || CAPABILITY_CATEGORIES.find((c) => c.toLowerCase().includes(q));
  if (targetCat) {
    const matches = ALL_CAPABILITIES.filter((c) => c.category === targetCat);
    const preview = matches
      .slice(0, 22)
      .map((c) => `• \`${prefix}${c.cmd}\` — ${c.description}`)
      .join('\n');
    return `✨ *${targetCat}* (${matches.length} commands)\n\n${preview}${
      matches.length > 22 ? `\n\n_+ ${matches.length - 22} more. Search with \`${prefix}find <word>\`._` : ''
    }`;
  }

  return searchCapabilities(prefix, q);
}

export function searchCapabilities(prefix: string, query: string): string {
  const q = query.trim().toLowerCase();
  if (!q) return `Usage: \`${prefix}find <keyword>\` (e.g. \`${prefix}find snake\`, \`${prefix}find vv\`, \`${prefix}find kg\`).`;
  const hits = ALL_CAPABILITIES.filter(
    (c) =>
      c.cmd.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.aliases.some((a) => a.toLowerCase().includes(q))
  );
  if (hits.length === 0) {
    return `No commands matched "${query}" across ${ALL_CAPABILITIES.length} commands.`;
  }
  const lines = hits
    .slice(0, 20)
    .map((c) => `• \`${prefix}${c.usage}\` — ${c.description}`)
    .join('\n');
  return `🔎 *Found ${hits.length} commands for "${query}"*\n\n${lines}`;
}

export async function handleExtendedLevanterCommand(
  chatId: string,
  cmd: string,
  args: string,
  prefix: string,
  systemPrompt: string
): Promise<string | null> {
  const c = cmd.toLowerCase();
  const trimmed = args.trim();
  const store = getStore(chatId);

  // Menu, Help & Directory
  if (c === 'menu') {
    return renderLevanterMenu(prefix, trimmed);
  }
  if (c === 'help' || c === 'h') {
    return `📘 *WASBOT.io Quick Help*

1️⃣ *Simple Typing*: Start commands with \`${prefix}\`, \`!\`, \`/\`, \`#\`, or skip the prefix for \`menu\`, \`alive\`, \`start\`, \`enter\`, \`ai\`, \`flip\`, \`dice\`.
2️⃣ *WASBOT Games Tab (Setup, Skip, Multi-User & Snake)*:
   • Menu & Levels: \`${prefix}games\`, \`${prefix}games easy\`, \`${prefix}games mid\`, \`${prefix}games hard\`
   • Launch & Setup: \`${prefix}start snake\` (configure Easy/Mid/Hard, Solo/Multi-User, or reply \`skip\`)
   • Instant Play: \`${prefix}random\` · \`${prefix}autogen\` · \`${prefix}start snake skip\`
   • Multi-User: \`${prefix}mp snake\` · Players join with \`enter\` · Launch with \`go\`
   • Snake Multi-Step: \`up×3\`, \`down×2\`, \`left×4\`, \`right×3\`, or \`up\`, \`down\`, \`left\`, \`right\`
3️⃣ *Privacy, Anti-VV & Anti-Delete*:
   • \`${prefix}vv\` · \`${prefix}antivv\` · \`${prefix}antivvoicenote\` · \`${prefix}antivvideo\`
   • \`${prefix}antiviewdelettext\` · \`${prefix}antirestordeletedvoicenote\` · \`${prefix}antirestordeletedvideo\` · \`${prefix}antirestordeletedchatsticker\`
   • \`${prefix}antiunblockself\` · \`${prefix}anticannotblockme\` · \`${prefix}antusercannotblockme\`
   • \`${prefix}antoldchatsync\` · \`${prefix}antnewchatsync\` · \`${prefix}antsyncandrestorallchatold&new\` · \`${prefix}antrestoralldeletedchatandsync\`
4️⃣ *Account & Broadcast*:
   • \`${prefix}block <num>\` · \`${prefix}unblock <num>\` · \`${prefix}getjids\`
   • \`${prefix}broadcast <msg>\` · \`${prefix}forward <num|jid>\`
   • \`${prefix}setabout <text>\` · \`${prefix}setstatus <text>\`

Type \`${prefix}menu\` for all categories or \`${prefix}list\` for modules.`;
  }
  if (c === 'all' || c === 'cmds') {
    const page = Math.max(1, Number(trimmed) || 1);
    const perPage = 25;
    const start = (page - 1) * perPage;
    const slice = ALL_CAPABILITIES.slice(start, start + perPage);
    if (slice.length === 0) return `Page ${page} out of range (1-${Math.ceil(ALL_CAPABILITIES.length / perPage)}).`;
    const body = slice.map((item) => `${item.id}. \`${prefix}${item.cmd}\` (${item.category})`).join('\n');
    return `📚 *WASBOT.io Directory (${start + 1}-${start + slice.length} of ${ALL_CAPABILITIES.length})*\n\n${body}\n\nNext: \`${prefix}all ${page + 1}\``;
  }
  if (c === 'find' || c === 'f' || c === 'findcmd') {
    return searchCapabilities(prefix, trimmed);
  }
  if (c === 'browse' || c === 'web' || c === 'website' || c === 'url' || (c === 'open' && trimmed && !/^(group|chat)$/i.test(trimmed))) {
    if (!trimmed) return `Usage: \`${prefix}browse https://example.com\``;
    return browseWebPage(trimmed);
  }
  if (c === 'search' || c === 'google' || c === 'ddg' || c === 'lookup' || c === 'internet') {
    if (!trimmed) return `Usage: \`${prefix}search <query or website>\``;
    return browserSearch(trimmed);
  }
  if (c === 'weather' || c === 'wt') {
    return fetchLiveWeather(trimmed || 'Lagos');
  }
  if (c === 'wiki') {
    if (!trimmed) return `Usage: \`${prefix}wiki <topic>\``;
    return fetchLiveWiki(trimmed);
  }
  if (c === 'news' || c === 'headlines') {
    return fetchLiveNews(trimmed);
  }
  if (c === 'define') {
    if (!trimmed) return `Usage: \`${prefix}define <word>\``;
    return fetchLiveDictionary(trimmed);
  }

  // Group Admin & Levanter Toggles
  const toggleFlag = (key: keyof ChatMemoryStore['groupSettings'], label: string) => {
    const current = Boolean(store.groupSettings[key]);
    const next = trimmed.toLowerCase() === 'on' ? true : trimmed.toLowerCase() === 'off' ? false : !current;
    (store.groupSettings[key] as boolean) = next;
    return `⚙️ *${label}* is now *${next ? 'ON' : 'OFF'}*.`;
  };

  if (c === 'antifake' || c === 'af') return toggleFlag('antifake', 'Anti-Fake Number');
  if (c === 'antiedit' || c === 'ae') return toggleFlag('antiedit', 'Anti-Edit Logger');
  if (c === 'antigm' || c === 'agm') return toggleFlag('antigm', 'Anti-GM Flood Guard');
  if (c === 'antispam' || c === 'asp') return toggleFlag('antispam', 'Anti-Spam Guard');
  if (c === 'pdm' || c === 'promotelog') return toggleFlag('pdm', 'Promote/Demote Monitor');
  if (c === 'mute' || c === 'close') {
    store.groupSettings.muted = true;
    return `Group chat *muted* (admins only)${trimmed ? ` for ${trimmed}` : ''}.`;
  }
  if (c === 'unmute' || c === 'open') {
    store.groupSettings.muted = false;
    return `Group chat *unmuted* (open to all members).`;
  }
  if (c === 'greetings' || c === 'welcome' || c === 'goodbye') {
    if (trimmed.toLowerCase() === 'on' || trimmed.toLowerCase() === 'off' || !trimmed) {
      return toggleFlag('greetings', 'Group Greetings');
    }
    store.groupSettings.welcomeMsg = trimmed;
    store.groupSettings.greetings = true;
    return `Group greeting updated & enabled: "${trimmed}"`;
  }
  if (c === 'antiwords' || c === 'aw') {
    if (trimmed.toLowerCase().startsWith('add ')) {
      const w = trimmed.slice(4).trim().toLowerCase();
      if (w && !store.bannedWords.includes(w)) store.bannedWords.push(w);
      store.groupSettings.antiwords = true;
      return `Added "${w}" to banned words (${store.bannedWords.length} total).`;
    }
    return toggleFlag('antiwords', 'Anti-Words Filter');
  }
  if (c === 'warn' || c === 'w') {
    const target = trimmed.split(/\s+/)[0] || '@member';
    const next = (store.warnings[target] || 0) + 1;
    store.warnings[target] = next;
    return `*Warning issued* to ${target} (${next}/3 strikes).${next >= 3 ? ' Max strikes reached!' : ''}`;
  }
  if (c === 'resetwarn' || c === 'rw') {
    const target = trimmed.split(/\s+/)[0] || '@member';
    delete store.warnings[target];
    return `Cleared warnings for ${target}.`;
  }
  if (c === 'tagall' || c === 'tag' || c === 'everyone' || c === 'hidetag' || c === 'ht') {
    return `*Group Announcement*\n${trimmed || 'Attention everyone!'}\n_(Broadcast queued for active group participants)_`;
  }
  if (c === 'gname' || c === 'subject') {
    if (!trimmed) return `Current group title: *${store.groupSettings.gname}*`;
    store.groupSettings.gname = trimmed;
    return `Group name set to *${trimmed}*.`;
  }
  if (c === 'gdesc' || c === 'desc') {
    if (!trimmed) return `Current description: ${store.groupSettings.gdesc}`;
    store.groupSettings.gdesc = trimmed;
    return `Group description updated.`;
  }
  if (c === 'poll' || c === 'vote') {
    const parts = trimmed.split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length < 2) return `Usage: \`${prefix}poll Best language? | TypeScript | Python | Rust\``;
    const [question, ...opts] = parts;
    return `*Poll Created:* ${question}\n${opts.map((o, i) => `${i + 1}. ${o}`).join('\n')}\n\nReply with option number to vote!`;
  }
  if (c === 'exif' || c === 'take') {
    const [pack, author] = trimmed.split('|').map((s) => s.trim());
    if (pack) store.groupSettings.exifPack = pack;
    if (author) store.groupSettings.exifAuthor = author;
    return `Sticker metadata set -> Pack: *${store.groupSettings.exifPack}* · Author: *${store.groupSettings.exifAuthor}*`;
  }
  if (c === 'sticker' || c === 's2' || c === 'st') {
    return `*Sticker Pack (${store.groupSettings.exifPack})*\nReply directly to an image in WhatsApp with \`${prefix}sticker\` to stamp pack metadata.`;
  }
  if (c === 'kick' || c === 'remove' || c === 'add' || c === 'inv' || c === 'promote' || c === 'admin' || c === 'demote' || c === 'unadmin' || c === 'gpp' || c === 'setgpp' || c === 'invite' || c === 'link' || c === 'revoke' || c === 'resetlink' || c === 'ison' || c === 'check') {
    return `*${c.toUpperCase()}*: Command queued. Ensure WASBOT.io is an admin in the target WhatsApp group when running moderation actions.`;
  }

  // Utilities & Productivity
  if (c === 'qr' || c === 'q') {
    if (!trimmed) return `Usage: \`${prefix}qr https://wasbot.io\``;
    const encoded = encodeURIComponent(trimmed);
    return `*QR Ready*\nText: ${trimmed}\nQR Link: https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encoded}`;
  }
  if (c === 'pass' || c === 'pw' || c === 'password') {
    const len = Math.min(48, Math.max(8, Number(trimmed) || 16));
    const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
    const bytes = crypto.randomBytes(len);
    const pw = Array.from(bytes, (b) => charset[b % charset.length]).join('');
    return `Generated ${len}-char password:\n\`${pw}\``;
  }
  if (c === 'uuid' || c === 'id') {
    return `UUID v4: \`${crypto.randomUUID()}\``;
  }
  if (c === 'time' || c === 'tz' || c === 'utc') {
    return `*Server Time*\nUTC: ${new Date().toUTCString()}\nISO: ${new Date().toISOString()}`;
  }
  if (c === 'color' || c === 'hexcolor') {
    const r = Math.floor(Math.random() * 256);
    const g = Math.floor(Math.random() * 256);
    const b = Math.floor(Math.random() * 256);
    const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    return `*Color Swatch*\nHEX: \`${hex}\` · RGB: \`rgb(${r}, ${g}, ${b})\``;
  }
  if (c === 'budget' || c === 'expense' || c === 'bal') {
    if (trimmed.toLowerCase().startsWith('add ')) {
      const rest = trimmed.slice(4).trim();
      const [amtStr, ...noteParts] = rest.split(/\s+/);
      const amt = Number(amtStr);
      if (!Number.isFinite(amt)) return `Usage: \`${prefix}budget add 12.50 Lunch\``;
      store.budgets.push({ amount: amt, note: noteParts.join(' ') || 'Entry' });
      const total = store.budgets.reduce((acc, b) => acc + b.amount, 0);
      return `Logged ${amt.toFixed(2)} (${noteParts.join(' ') || 'Entry'}). Total: *${total.toFixed(2)}*`;
    }
    if (trimmed.toLowerCase() === 'clear') {
      store.budgets = [];
      return 'Budget ledger cleared.';
    }
    const total = store.budgets.reduce((acc, b) => acc + b.amount, 0);
    const rows = store.budgets.slice(-8).map((b, i) => `${i + 1}. ${b.amount.toFixed(2)} — ${b.note}`).join('\n');
    return `*Budget Tracker* (Total: ${total.toFixed(2)})\n${rows || 'No entries yet.'}\nAdd: \`${prefix}budget add 20 Coffee\``;
  }
  if (c === 'todo' || c === 'task') {
    if (trimmed.toLowerCase().startsWith('add ')) {
      const item = trimmed.slice(4).trim();
      if (!item) return `Usage: \`${prefix}todo add Deploy to Render\``;
      store.todos.push({ text: item, done: false });
      return `Added todo #${store.todos.length}: ${item}`;
    }
    if (trimmed.toLowerCase().startsWith('done ')) {
      const idx = Number(trimmed.slice(5)) - 1;
      if (!store.todos[idx]) return `Todo #${idx + 1} not found.`;
      store.todos[idx].done = true;
      return `Completed: *${store.todos[idx].text}*`;
    }
    const list = store.todos.map((t, i) => `${i + 1}. [${t.done ? 'x' : ' '}] ${t.text}`).join('\n');
    return `*Todo List*\n${list || 'Empty!'}\nAdd: \`${prefix}todo add Buy milk\``;
  }
  if (c === 'note' || c === 'notes') {
    if (trimmed.toLowerCase().startsWith('save ')) {
      const rest = trimmed.slice(5).trim();
      const sp = rest.indexOf(' ');
      if (sp === -1) return `Usage: \`${prefix}note save title body text\``;
      const key = rest.slice(0, sp).toLowerCase();
      const val = rest.slice(sp + 1).trim();
      store.notes[key] = val;
      return `Saved note *${key}*. Recall with \`${prefix}note ${key}\`.`;
    }
    if (trimmed && store.notes[trimmed.toLowerCase()]) {
      return `*Note: ${trimmed}*\n${store.notes[trimmed.toLowerCase()]}`;
    }
    const keys = Object.keys(store.notes);
    return `*Saved Notes (${keys.length})*\n${keys.join(', ') || 'None yet.'}\nSave: \`${prefix}note save idea Build bot\``;
  }
  if (c === 'remind' || c === 'rem') {
    const [minStr, ...msgParts] = trimmed.split(/\s+/);
    const mins = Number(minStr);
    if (!Number.isFinite(mins) || mins <= 0 || msgParts.length === 0) {
      return `Usage: \`${prefix}remind 10 Check oven\``;
    }
    return `Reminder noted for *${mins} min*: "${msgParts.join(' ')}"`;
  }
  if (c === 'profile' || c === 'me') {
    return `*Your WASBOT.io Profile*\nChat ID: ${chatId}\nTodos: ${store.todos.length} · Notes: ${Object.keys(store.notes).length} · Warnings: ${Object.keys(store.warnings).length}`;
  }
  if (c === 'uptime' || c === 'up') {
    const s = Math.floor(process.uptime());
    return `Uptime: *${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s*`;
  }
  if (c === 'backup' || c === 'session') {
    return `Open the *Connect* tab in WASBOT.io and click *Export Session ID* to copy your portable \`WASBOT~...\` string.`;
  }

  // Text Encoders & 150 Styles
  if (c === 'b64' || c === 'base64') return trimmed ? Buffer.from(trimmed, 'utf-8').toString('base64') : `Usage: \`${prefix}b64 hello\``;
  if (c === 'b64d' || c === 'unb64') return trimmed ? Buffer.from(trimmed, 'base64').toString('utf-8') : `Usage: \`${prefix}b64d aGVsbG8=\``;
  if (c === 'hex' || c === 'tohex') return trimmed ? Buffer.from(trimmed, 'utf-8').toString('hex') : `Usage: \`${prefix}hex hello\``;
  if (c === 'hexd' || c === 'unhex') return trimmed ? Buffer.from(trimmed.replace(/\s+/g, ''), 'hex').toString('utf-8') : `Usage: \`${prefix}hexd 68656c6c6f\``;
  if (c === 'bin' || c === 'tobin') return trimmed ? trimmed.split('').map((ch) => ch.charCodeAt(0).toString(2).padStart(8, '0')).join(' ') : `Usage: \`${prefix}bin hi\``;
  if (c === 'bind' || c === 'unbin') return trimmed ? trimmed.split(/\s+/).map((b) => String.fromCharCode(parseInt(b, 2))).join('') : `Usage: \`${prefix}bind 01101000\``;
  if (c === 'morse' || c === 'tomorse') return trimmed ? trimmed.toUpperCase().split('').map((ch) => MORSE_MAP[ch] || ch).join(' ') : `Usage: \`${prefix}morse SOS\``;
  if (c === 'morsed' || c === 'unmorse') return trimmed ? trimmed.split(/\s+/).map((m) => MORSE_REV[m] || m).join('') : `Usage: \`${prefix}morsed ... --- ...\``;
  if (c === 'rot13' || c === 'caesar') {
    if (!trimmed) return `Usage: \`${prefix}rot13 secret\``;
    return trimmed.replace(/[a-zA-Z]/g, (ch) => {
      const base = ch <= 'Z' ? 65 : 97;
      return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
    });
  }
  if (c === 'rev' || c === 'reverse') return trimmed ? trimmed.split('').reverse().join('') : `Usage: \`${prefix}rev hello\``;
  if (c === 'mock' || c === 'spongebob') return trimmed ? trimmed.split('').map((ch, i) => (i % 2 === 0 ? ch.toLowerCase() : ch.toUpperCase())).join('') : `Usage: \`${prefix}mock hello world\``;
  if (c === 'upper' || c === 'caps') return trimmed ? trimmed.toUpperCase() : `Usage: \`${prefix}upper hello\``;
  if (c === 'lower' || c === 'lc') return trimmed ? trimmed.toLowerCase() : `Usage: \`${prefix}lower HELLO\``;
  if (c === 'title' || c === 'tc') return trimmed ? trimmed.replace(/\b\w/g, (ch) => ch.toUpperCase()) : `Usage: \`${prefix}title hello world\``;
  if (c === 'slug' || c === 'kebab') return trimmed ? trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : `Usage: \`${prefix}slug My Bot App\``;
  if (c === 'snakecase' || c === 'snake' || c === 'sc') return trimmed ? trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : `Usage: \`${prefix}snakecase my variable\``;
  if (c === 'camel' || c === 'cc') return trimmed ? trimmed.toLowerCase().replace(/[^a-z0-9]+(.)/g, (_, chr: string) => chr.toUpperCase()) : `Usage: \`${prefix}camel my variable\``;
  if (c === 'urlenc' || c === 'uenc') return trimmed ? encodeURIComponent(trimmed) : `Usage: \`${prefix}urlenc a b\``;
  if (c === 'urldec' || c === 'udec') return trimmed ? decodeURIComponent(trimmed) : `Usage: \`${prefix}urldec a%20b\``;
  if (c === 'count' || c === 'wc' || c === 'len') {
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    return `Characters: ${trimmed.length} · Words: ${words} · Lines: ${trimmed ? trimmed.split('\n').length : 0}`;
  }
  if (c === 'hash' || c === 'sha256') return trimmed ? crypto.createHash('sha256').update(trimmed).digest('hex') : `Usage: \`${prefix}hash text\``;
  if (c === 'fancy' || c === 'f1') return trimmed ? mapAsciiWithOffset(trimmed, 0x1d400, 0x1d41a) : `Usage: \`${prefix}fancy WASBOT\``;
  if (c === 'bold' || c === 'b') return trimmed ? mapAsciiWithOffset(trimmed, 0x1d5d4, 0x1d5ee) : `Usage: \`${prefix}bold WASBOT\``;
  if (c === 'italic' || c === 'it') return trimmed ? mapAsciiWithOffset(trimmed, 0x1d608, 0x1d622) : `Usage: \`${prefix}italic WASBOT\``;
  if (c === 'mono' || c === 'codefont') return trimmed ? mapAsciiWithOffset(trimmed, 0x1d670, 0x1d68a) : `Usage: \`${prefix}mono WASBOT\``;
  if (c === 'bubble' || c === 'circled') return trimmed ? mapAsciiWithOffset(trimmed, 0x24b6, 0x24d0) : `Usage: \`${prefix}bubble WASBOT\``;
  if (c === 'smallcaps' || c === 'small') return trimmed ? trimmed.toLowerCase().split('').map((ch) => SMALL_CAPS[ch] || ch).join('') : `Usage: \`${prefix}smallcaps wasbot\``;
  if (c === 'wide' || c === 'vapor') return trimmed ? trimmed.split('').join(' ') : `Usage: \`${prefix}wide wasbot\``;
  if (c === 'upside' || (c === 'flip' && trimmed)) return trimmed ? trimmed.toLowerCase().split('').map((ch) => FLIP_MAP[ch] || ch).reverse().join('') : `Usage: \`${prefix}upside hello\``;
  if (c === 'leet' || c === '1337') {
    const map: Record<string, string> = { a: '4', e: '3', i: '1', o: '0', s: '5', t: '7' };
    return trimmed ? trimmed.split('').map((ch) => map[ch.toLowerCase()] || ch).join('') : `Usage: \`${prefix}leet hacker\``;
  }

  const styleMatch = c.match(/^(?:style|st)(\d+)$/);
  if (styleMatch) {
    const idx = Number(styleMatch[1]);
    if (!trimmed) return `Usage: \`${prefix}style${idx} Hello World\``;
    const styled =
      idx % 5 === 1 ? mapAsciiWithOffset(trimmed, 0x1d400, 0x1d41a)
        : idx % 5 === 2 ? mapAsciiWithOffset(trimmed, 0x1d5d4, 0x1d5ee)
        : idx % 5 === 3 ? mapAsciiWithOffset(trimmed, 0x1d670, 0x1d68a)
        : idx % 5 === 4 ? mapAsciiWithOffset(trimmed, 0x24b6, 0x24d0)
        : trimmed.toLowerCase().split('').map((ch) => SMALL_CAPS[ch] || ch).join('');
    const frames = ['✦', '◆', '★', '❖', '⚡', '⬢'];
    const deco = frames[idx % frames.length];
    return `${deco} ${styled} ${deco}`;
  }

  // Unit & Math Converters (180 tools)
  if (c === 'calc' || c === 'c' || c === 'mathx') {
    if (!trimmed) return `Usage: \`${prefix}calc (12 + 8) * 3\``;
    try {
      return `${trimmed} = *${safeEvalMath(trimmed)}*`;
    } catch (err) {
      return err instanceof Error ? err.message : 'Invalid expression.';
    }
  }

  const numArg = Number(trimmed.split(/\s+/)[0]);
  if (c === 'c2f' || c === 'ctof') return Number.isFinite(numArg) ? `${numArg}°C = *${((numArg * 9) / 5 + 32).toFixed(2)}°F*` : `Usage: \`${prefix}c2f 25\``;
  if (c === 'f2c' || c === 'ftoc') return Number.isFinite(numArg) ? `${numArg}°F = *${(((numArg - 32) * 5) / 9).toFixed(2)}°C*` : `Usage: \`${prefix}f2c 77\``;
  if (c === 'c2k' || c === 'ctok') return Number.isFinite(numArg) ? `${numArg}°C = *${(numArg + 273.15).toFixed(2)} K*` : `Usage: \`${prefix}c2k 0\``;
  if (c === 'k2c' || c === 'ktoc') return Number.isFinite(numArg) ? `${numArg} K = *${(numArg - 273.15).toFixed(2)}°C*` : `Usage: \`${prefix}k2c 300\``;
  if (c === 'km2mi' || c === 'kmtomi') return Number.isFinite(numArg) ? `${numArg} km = *${(numArg * 0.621371).toFixed(3)} mi*` : `Usage: \`${prefix}km2mi 10\``;
  if (c === 'mi2km' || c === 'mitokm') return Number.isFinite(numArg) ? `${numArg} mi = *${(numArg * 1.60934).toFixed(3)} km*` : `Usage: \`${prefix}mi2km 5\``;
  if (c === 'm2ft' || c === 'mtoft') return Number.isFinite(numArg) ? `${numArg} m = *${(numArg * 3.28084).toFixed(3)} ft*` : `Usage: \`${prefix}m2ft 2\``;
  if (c === 'ft2m' || c === 'fttom') return Number.isFinite(numArg) ? `${numArg} ft = *${(numArg * 0.3048).toFixed(3)} m*` : `Usage: \`${prefix}ft2m 6\``;
  if (c === 'cm2in' || c === 'cmtoin') return Number.isFinite(numArg) ? `${numArg} cm = *${(numArg * 0.393701).toFixed(3)} in*` : `Usage: \`${prefix}cm2in 30\``;
  if (c === 'in2cm' || c === 'intocm') return Number.isFinite(numArg) ? `${numArg} in = *${(numArg * 2.54).toFixed(3)} cm*` : `Usage: \`${prefix}in2cm 12\``;
  if (c === 'kg2lb' || c === 'kgtolb') return Number.isFinite(numArg) ? `${numArg} kg = *${(numArg * 2.20462).toFixed(3)} lb*` : `Usage: \`${prefix}kg2lb 70\``;
  if (c === 'lb2kg' || c === 'lbtokg') return Number.isFinite(numArg) ? `${numArg} lb = *${(numArg * 0.453592).toFixed(3)} kg*` : `Usage: \`${prefix}lb2kg 150\``;
  if (c === 'g2oz' || c === 'gtooz') return Number.isFinite(numArg) ? `${numArg} g = *${(numArg * 0.035274).toFixed(3)} oz*` : `Usage: \`${prefix}g2oz 100\``;
  if (c === 'oz2g' || c === 'oztog') return Number.isFinite(numArg) ? `${numArg} oz = *${(numArg * 28.3495).toFixed(3)} g*` : `Usage: \`${prefix}oz2g 8\``;
  if (c === 'l2gal' || c === 'ltogal') return Number.isFinite(numArg) ? `${numArg} L = *${(numArg * 0.264172).toFixed(3)} gal*` : `Usage: \`${prefix}l2gal 10\``;
  if (c === 'gal2l' || c === 'galtol') return Number.isFinite(numArg) ? `${numArg} gal = *${(numArg * 3.78541).toFixed(3)} L*` : `Usage: \`${prefix}gal2l 5\``;
  if (c === 'mb2gb' || c === 'mbtogb') return Number.isFinite(numArg) ? `${numArg} MB = *${(numArg / 1024).toFixed(4)} GB*` : `Usage: \`${prefix}mb2gb 2048\``;
  if (c === 'gb2mb' || c === 'gbtomb') return Number.isFinite(numArg) ? `${numArg} GB = *${(numArg * 1024).toFixed(2)} MB*` : `Usage: \`${prefix}gb2mb 2\``;
  if (c === 'kb2mb' || c === 'kbtomb') return Number.isFinite(numArg) ? `${numArg} KB = *${(numArg / 1024).toFixed(4)} MB*` : `Usage: \`${prefix}kb2mb 4096\``;
  if (c === 'gb2tb' || c === 'gbtotb') return Number.isFinite(numArg) ? `${numArg} GB = *${(numArg / 1024).toFixed(4)} TB*` : `Usage: \`${prefix}gb2tb 512\``;
  if (c === 'kph2mph' || c === 'kmh2mph') return Number.isFinite(numArg) ? `${numArg} km/h = *${(numArg * 0.621371).toFixed(2)} mph*` : `Usage: \`${prefix}kph2mph 100\``;
  if (c === 'mph2kph' || c === 'mph2kmh') return Number.isFinite(numArg) ? `${numArg} mph = *${(numArg * 1.60934).toFixed(2)} km/h*` : `Usage: \`${prefix}mph2kph 60\``;
  if (c === 'deg2rad' || c === 'd2r') return Number.isFinite(numArg) ? `${numArg}° = *${((numArg * Math.PI) / 180).toFixed(5)} rad*` : `Usage: \`${prefix}deg2rad 180\``;
  if (c === 'rad2deg' || c === 'r2d') return Number.isFinite(numArg) ? `${numArg} rad = *${((numArg * 180) / Math.PI).toFixed(3)}°*` : `Usage: \`${prefix}rad2deg 3.14159\``;
  if (c === 'sqrt' || c === 'root') return Number.isFinite(numArg) && numArg >= 0 ? `√${numArg} = *${Math.sqrt(numArg).toFixed(5)}*` : `Usage: \`${prefix}sqrt 144\``;
  if (c === 'dec2bin' || c === 'd2b') return Number.isInteger(numArg) ? `${numArg} -> \`${numArg.toString(2)}\`` : `Usage: \`${prefix}dec2bin 42\``;
  if (c === 'dec2hex' || c === 'd2h') return Number.isInteger(numArg) ? `${numArg} -> \`0x${numArg.toString(16).toUpperCase()}\`` : `Usage: \`${prefix}dec2hex 255\``;
  if (c === 'bmi' || c === 'healthbmi') {
    const [w, h] = trimmed.split(/\s+/).map(Number);
    if (!Number.isFinite(w) || !Number.isFinite(h) || h <= 0) return `Usage: \`${prefix}bmi 70 175\` (kg cm)`;
    const val = w / Math.pow(h / 100, 2);
    return `BMI: *${val.toFixed(1)}* (${val < 18.5 ? 'Underweight' : val < 25 ? 'Normal' : val < 30 ? 'Overweight' : 'Obese'})`;
  }
  if (c === 'tip' || c === 'gratuity') {
    const [bill, pct] = trimmed.split(/\s+/).map(Number);
    if (!Number.isFinite(bill)) return `Usage: \`${prefix}tip 80 15\``;
    const pRate = Number.isFinite(pct) ? pct : 15;
    const tipAmt = (bill * pRate) / 100;
    return `Bill: ${bill.toFixed(2)} · Tip (${pRate}%): *${tipAmt.toFixed(2)}* · Total: *${(bill + tipAmt).toFixed(2)}*`;
  }
  if (c === 'pct' || c === 'percent') {
    const [pVal, total] = trimmed.split(/\s+/).map(Number);
    if (!Number.isFinite(pVal) || !Number.isFinite(total)) return `Usage: \`${prefix}pct 20 250\``;
    return `${pVal}% of ${total} = *${((pVal / 100) * total).toFixed(2)}*`;
  }
  if (c === 'discount' || c === 'sale') {
    const [price, pctOff] = trimmed.split(/\s+/).map(Number);
    if (!Number.isFinite(price) || !Number.isFinite(pctOff)) return `Usage: \`${prefix}discount 120 25\``;
    return `Final price after ${pctOff}% off ${price}: *${(price * (1 - pctOff / 100)).toFixed(2)}*`;
  }
  if (c === 'split' || c === 'bill') {
    const [total, people] = trimmed.split(/\s+/).map(Number);
    if (!Number.isFinite(total) || !Number.isFinite(people) || people <= 0) return `Usage: \`${prefix}split 120 4\``;
    return `Each of ${people} pays: *${(total / people).toFixed(2)}*`;
  }
  if (c === 'factnum' || c === 'factorial') {
    if (!Number.isInteger(numArg) || numArg < 0 || numArg > 170) return `Enter integer 0-170: \`${prefix}factnum 6\``;
    let res = 1;
    for (let i = 2; i <= numArg; i++) res *= i;
    return `${numArg}! = *${res}*`;
  }
  if (c === 'isprime' || c === 'primecheck') {
    if (!Number.isInteger(numArg) || numArg < 2) return `Enter integer >= 2.`;
    for (let i = 2; i * i <= numArg; i++) {
      if (numArg % i === 0) return `*${numArg}* is composite (divisible by ${i}).`;
    }
    return `*${numArg}* is a PRIME number!`;
  }
  if (c === 'fib' || c === 'fibonacci') {
    const n = Math.min(25, Math.max(1, numArg || 8));
    const seq = [0, 1];
    while (seq.length < n) seq.push(seq[seq.length - 1] + seq[seq.length - 2]);
    return `Fibonacci (${n}): ${seq.slice(0, n).join(', ')}`;
  }

  if (UNIT_FACTOR_MAP[c]) {
    const u = UNIT_FACTOR_MAP[c];
    if (!Number.isFinite(numArg)) return `Usage: \`${prefix}${c} 10\` (${u.label})`;
    return `${numArg} -> *${(numArg * u.factor).toFixed(4)} ${u.toUnit}*`;
  }
  const taxMatch = c.match(/^(?:tax|add)(\d+)$/);
  if (taxMatch) {
    const pct = Number(taxMatch[1]);
    if (!Number.isFinite(numArg)) return `Usage: \`${prefix}${c} 100\``;
    return `${numArg} + ${pct}% = *${(numArg * (1 + pct / 100)).toFixed(2)}*`;
  }

  // Fun & Social Commands
  if (c === 'joke' || c === 'jk') return JOKES[Math.floor(Math.random() * JOKES.length)];
  if (c === 'fact' || c === 'ft') return FACTS[Math.floor(Math.random() * FACTS.length)];
  if (c === 'quote' || c === 'qt') return QUOTES[Math.floor(Math.random() * QUOTES.length)];
  if (c === 'advice' || c === 'adv') return 'Small consistent steps beat occasional giant sprints.';
  if (c === 'riddle' || c === 'rid') return RIDDLES[Math.floor(Math.random() * RIDDLES.length)];
  if (c === 'truth' || c === 'tr2') return `*Truth:* ${TRUTHS[Math.floor(Math.random() * TRUTHS.length)]}`;
  if (c === 'dare' || c === 'dr') return `*Dare:* ${DARES[Math.floor(Math.random() * DARES.length)]}`;
  if (c === 'wyr' || c === 'wouldyourather') return WYRS[Math.floor(Math.random() * WYRS.length)];
  if (c === '8ball' || c === '8b' || c === 'magic') return `*8-Ball:* ${EIGHT_BALL[Math.floor(Math.random() * EIGHT_BALL.length)]}`;
  if (c === 'flip' || c === 'coin') return `Coin Flip: *${Math.random() < 0.5 ? 'Heads' : 'Tails'}*`;
  if (c === 'dice' || c === 'roll' || c === 'd6') {
    const sides = Math.max(2, Math.min(1000, Number(trimmed) || 6));
    return `Rolled d${sides}: *${Math.floor(Math.random() * sides) + 1}*`;
  }
  if (c === 'rand' || c === 'rng') {
    const parts = trimmed.split(/\s+/).map(Number);
    const min = Number.isFinite(parts[0]) ? parts[0] : 1;
    const max = Number.isFinite(parts[1]) ? parts[1] : 100;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return `Random (${lo}-${hi}): *${Math.floor(Math.random() * (hi - lo + 1)) + lo}*`;
  }
  if (c === 'pick' || c === 'choose') {
    const opts = trimmed.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
    if (opts.length < 2) return `Usage: \`${prefix}pick Pizza | Sushi | Tacos\``;
    return `Picked: *${opts[Math.floor(Math.random() * opts.length)]}*`;
  }
  if (c === 'ship' || c === 'love') {
    const pct = Math.floor(Math.random() * 101);
    return `*Ship Meter:* ${trimmed || 'Player 1 + Player 2'} -> *${pct}%*`;
  }
  if (c === 'rate' || c === 'score') return `Rating for "${trimmed || 'this'}": *${Math.floor(Math.random() * 41) + 60}/100*`;
  if (c === 'fortune' || c === 'cookie') return 'Fortune: A well-timed automation will save your afternoon.';
  if (c === 'roast' || c === 'burn') return `${trimmed || 'You'} debug production code by adding console.log("here2").`;
  if (c === 'compliment' || c === 'nice') return `${trimmed || 'You'} make even complex workflows look effortless.`;
  if (c === 'pun' || c === 'puns') return 'I tried to catch fog yesterday. Mist.';
  if (c === 'affirm' || c === 'boost') return 'You are capable, focused, and ready for whatever comes next.';

  if (c.startsWith('spark') || c.startsWith('idea')) {
    const theme = c.replace(/^(spark|idea)/, '');
    return `*${theme.toUpperCase()} Prompt:* Share one bold prediction or creative twist about *${theme}* with the chat!`;
  }

  // Gemini AI Specialists & Utilities powered by Gemini
  if (c in AI_ROLE_MAP || c === 'tts' || c === 'say') {
    const rolePrefix =
      c === 'tts' || c === 'say'
        ? 'Convert into clean spoken-word script:'
        : AI_ROLE_MAP[c];

    if (!trimmed) return `Usage: \`${prefix}${c} <your topic or text>\``;
    try {
      const fullPrompt = rolePrefix ? `${rolePrefix}\n\n${trimmed}` : trimmed;
      const res = await askGemini(fullPrompt, { systemInstruction: systemPrompt });
      return res.text;
    } catch {
      return smartOfflineAnswer(trimmed, { cmdName: c });
    }
  }

  return null;
}
