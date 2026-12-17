import { GAMES_CATALOG } from './gamesCatalog.ts';

export type CapabilityCategory =
  | 'AI & Smart Tools'
  | 'Levanter Group & Admin'
  | 'Games & Arcade'
  | 'Text & Encoders'
  | 'Unit & Math Converters'
  | 'Fun & Social'
  | 'Utilities & Productivity'
  | 'Bot & Keep-Alive';

export interface BotCapability {
  id: number;
  cmd: string;
  aliases: string[];
  category: CapabilityCategory;
  usage: string;
  description: string;
}

const CORE_COMMANDS: Array<Omit<BotCapability, 'id'>> = [
  // Bot & Keep-Alive
  { cmd: 'menu', aliases: ['m'], category: 'Bot & Keep-Alive', usage: 'menu [category]', description: 'Open main Levanter command menu or filter by category (ai, group, games, tools, convert, fun).' },
  { cmd: 'help', aliases: ['h'], category: 'Bot & Keep-Alive', usage: 'help', description: 'Quick guide for easy commands, 3D multiplayer (.mp / .enter), and AI.' },
  { cmd: 'list', aliases: ['all', 'cmds'], category: 'Bot & Keep-Alive', usage: 'list [page]', description: 'List all active modules and browse the 1,030+ command directory.' },
  { cmd: 'find', aliases: ['f', 'search'], category: 'Bot & Keep-Alive', usage: 'find <keyword>', description: 'Search across all 1,030+ bot commands and 3D games.' },
  { cmd: 'ping', aliases: ['p'], category: 'Bot & Keep-Alive', usage: 'ping', description: 'Check live bot response latency and memory usage.' },
  { cmd: 'alive', aliases: ['a', 'status'], category: 'Bot & Keep-Alive', usage: 'alive', description: 'Show uptime, RAM footprint, active plugins, and Render keep-alive state.' },
  { cmd: 'vars', aliases: ['env', 'config'], category: 'Bot & Keep-Alive', usage: 'vars', description: 'Inspect current bot prefix, access mode, and runtime variables.' },
  { cmd: 'setprefix', aliases: ['prefix'], category: 'Bot & Keep-Alive', usage: 'setprefix <char>', description: 'Change command prefix (also accepts . ! / # and prefix-free shortcuts).' },
  { cmd: 'mode', aliases: ['setmode'], category: 'Bot & Keep-Alive', usage: 'mode public|private', description: 'Switch bot between public chats and owner-only private mode.' },
  { cmd: 'uptime', aliases: ['up'], category: 'Bot & Keep-Alive', usage: 'uptime', description: 'Display exact server uptime since last deploy or wake.' },
  { cmd: 'keepalive', aliases: ['ka', 'awake'], category: 'Bot & Keep-Alive', usage: 'keepalive', description: 'Check Render anti-sleep heartbeat schedule and last ping status.' },
  { cmd: 'backup', aliases: ['session'], category: 'Bot & Keep-Alive', usage: 'backup', description: 'Show how to export portable WASBOT~ session credentials.' },

  // Levanter Group, Account & Privacy Control
  { cmd: 'block', aliases: ['blk'], category: 'Levanter Group & Admin', usage: 'block <number|user|(scope)> <words>', description: 'Block a WhatsApp contact/user OR block specific words (e.g. .block (world) > hello, hi).' },
  { cmd: 'unblock', aliases: ['unblk'], category: 'Levanter Group & Admin', usage: 'unblock <number|word|clear>', description: 'Unblock a WhatsApp contact or remove blocked words from the filter.' },
  { cmd: 'broadcast', aliases: ['bc'], category: 'Levanter Group & Admin', usage: 'broadcast <message>', description: 'Broadcast an announcement to all known active chats & groups.' },
  { cmd: 'forward', aliases: ['fwd'], category: 'Levanter Group & Admin', usage: 'forward <number|jid> [text]', description: 'Forward a replied message or text directly to any JID or number.' },
  { cmd: 'getjids', aliases: ['jids', 'listjids'], category: 'Levanter Group & Admin', usage: 'getjids', description: 'Fetch and list all active WhatsApp group and chat JIDs.' },
  { cmd: 'setabout', aliases: ['setbio', 'bio2'], category: 'Levanter Group & Admin', usage: 'setabout <text>', description: 'Update your WhatsApp profile About / Bio text.' },
  { cmd: 'setstatus', aliases: ['statusset', 'story'], category: 'Levanter Group & Admin', usage: 'setstatus <text>', description: 'Post a WhatsApp Status text update to status@broadcast.' },
  { cmd: 'session', aliases: ['getsession', 'sessionid'], category: 'Levanter Group & Admin', usage: 'session', description: 'Send your compact WASBOT2~ SESSION_ID privately to your DM for automatic Render reconnects.' },
  { cmd: 'b', aliases: ['m'], category: 'Levanter Group & Admin', usage: 'b <message or question>', description: 'Chat directly with WASBOT like a friend or ask it to perform any bot task.' },
  { cmd: 'vv', aliases: ['viewonce', 'readviewonce', 'vb'], category: 'Levanter Group & Admin', usage: 'vv [jid|number]', description: 'Unwrap and forward a replied View-Once photo, video, audio, or text using multi-strategy recovery.' },
  { cmd: 'unlock', aliases: ['vvunlock', 'unviewonce', 'reveal'], category: 'Levanter Group & Admin', usage: 'unlock [jid|number|me]', description: 'Run exhaustive multi-strategy View-Once unlock cascade (vault, PDO resend, key/path variations, hash match, re-upload & preview recovery).' },
  { cmd: 'vv2', aliases: ['viewonce2'], category: 'Levanter Group & Admin', usage: 'vv2 (reply view-once)', description: 'Unlock a replied View-Once photo, video, or audio and send privately to your DM.' },
  { cmd: 'vv3', aliases: ['save'], category: 'Levanter Group & Admin', usage: 'vv3 (reply media)', description: 'Save replied media or View-Once as a downloadable document to your DM.' },
  { cmd: 'antivv', aliases: ['antiviewonce'], category: 'Levanter Group & Admin', usage: 'antivv p|g|vv|off|list|only|ignore|remove|clear [scope]', description: 'Auto-capture incoming View-Once media with Levanter destinations, scopes (pm/gm/no-pm/no-gm), and only/ignore filters.' },
  { cmd: 'antivvoicenote', aliases: ['antivvvoice'], category: 'Levanter Group & Admin', usage: 'antivvoicenote on|off', description: 'Automatically unlock and save incoming View-Once voice notes.' },
  { cmd: 'antivvideo', aliases: ['antivvvideo'], category: 'Levanter Group & Admin', usage: 'antivvideo on|off', description: 'Automatically unlock and save incoming View-Once videos.' },
  { cmd: 'savecopies', aliases: ['savedmedia', 'mediacopies'], category: 'Levanter Group & Admin', usage: 'savecopies [on|off|list]', description: 'Auto-save lightweight copies of incoming voice notes, videos, and images.' },
  { cmd: 'antiviewdelettext', aliases: ['antiviewdeletedtext', 'antidelete'], category: 'Levanter Group & Admin', usage: 'antiviewdelettext on|off', description: 'Capture deleted/revoked WhatsApp text messages automatically.' },
  { cmd: 'viewdelettext', aliases: ['showdeletedchats', 'shoulddeletedtext', 'showdeletedtext', 'showdeleted', 'deletedchats', 'viewdeletedtext', 'viewdelete'], category: 'Levanter Group & Admin', usage: 'showdeletedchats', description: 'Show captured deleted WhatsApp chats & texts with sender and timestamp.' },
  { cmd: 'restoredelettext', aliases: ['antirestordeletedchat', 'antirestoredeletedchat', 'restoredeletedtext', 'restoredelete'], category: 'Levanter Group & Admin', usage: 'restoredelettext [#|on|off]', description: 'Restore captured deleted messages or toggle automatic deleted-chat restore.' },
  { cmd: 'antirestordeletedvoicenote', aliases: ['antirestoredeletedvoicenote'], category: 'Levanter Group & Admin', usage: 'antirestordeletedvoicenote [on|off|restore]', description: 'Save voice note copies and auto-restore deleted voice notes.' },
  { cmd: 'antirestordeletedvideo', aliases: ['antirestoredeletedvideo'], category: 'Levanter Group & Admin', usage: 'antirestordeletedvideo [on|off|restore]', description: 'Save video copies and auto-restore deleted WhatsApp videos.' },
  { cmd: 'antirestordeletedchatsticker', aliases: ['antirestoredeletedchatsticker', 'antirestoredeletedsticker'], category: 'Levanter Group & Admin', usage: 'antirestordeletedchatsticker [on|off|restore]', description: 'Save sticker copies and auto-restore deleted WhatsApp stickers.' },
  { cmd: 'antiunblockself', aliases: ['antiunblock'], category: 'Levanter Group & Admin', usage: 'antiunblockself on|off', description: 'Protect blocked contacts and self-block state from accidental or unauthorized unblock.' },
  { cmd: 'antilink', aliases: ['al'], category: 'Levanter Group & Admin', usage: 'antilink on|off', description: 'Block unauthorized WhatsApp group invite and spam links.' },
  { cmd: 'antifake', aliases: ['af'], category: 'Levanter Group & Admin', usage: 'antifake on|off', description: 'Flag or restrict suspicious foreign country codes in groups.' },
  { cmd: 'antiedit', aliases: ['ae'], category: 'Levanter Group & Admin', usage: 'antiedit on|off', description: 'Detect and record edited message revisions.' },
  { cmd: 'antiwords', aliases: ['aw'], category: 'Levanter Group & Admin', usage: 'antiwords on|off|add <word>', description: 'Filter banned words automatically in group chats.' },
  { cmd: 'antigm', aliases: ['agm'], category: 'Levanter Group & Admin', usage: 'antigm on|off', description: 'Block unsolicited spam good-morning forward floods.' },
  { cmd: 'antispam', aliases: ['asp'], category: 'Levanter Group & Admin', usage: 'antispam on|off', description: 'Throttle rapid-fire duplicate message spam.' },
  { cmd: 'greetings', aliases: ['welcome', 'goodbye'], category: 'Levanter Group & Admin', usage: 'greetings on|off|<msg>', description: 'Auto-welcome new members and say goodbye on leave.' },
  { cmd: 'tagall', aliases: ['tag', 'everyone'], category: 'Levanter Group & Admin', usage: 'tagall <message>', description: 'Mention all group members in a single announcement.' },
  { cmd: 'hidetag', aliases: ['ht'], category: 'Levanter Group & Admin', usage: 'hidetag <message>', description: 'Broadcast a silent mention notice to the group.' },
  { cmd: 'warn', aliases: ['w'], category: 'Levanter Group & Admin', usage: 'warn @user [reason]', description: 'Issue a 3-strike moderation warning to a participant.' },
  { cmd: 'resetwarn', aliases: ['rw'], category: 'Levanter Group & Admin', usage: 'resetwarn @user', description: 'Clear active warning strikes for a participant.' },
  { cmd: 'mute', aliases: ['close'], category: 'Levanter Group & Admin', usage: 'mute [mins]', description: 'Restrict group messages to admins only.' },
  { cmd: 'unmute', aliases: ['open'], category: 'Levanter Group & Admin', usage: 'unmute', description: 'Re-open group chat to all members.' },
  { cmd: 'kick', aliases: ['remove'], category: 'Levanter Group & Admin', usage: 'kick @user', description: 'Remove a rule-breaking member from the group.' },
  { cmd: 'add', aliases: ['inv'], category: 'Levanter Group & Admin', usage: 'add <number>', description: 'Add a participant by phone number to the group.' },
  { cmd: 'promote', aliases: ['admin'], category: 'Levanter Group & Admin', usage: 'promote @user', description: 'Grant group admin privileges to a member.' },
  { cmd: 'demote', aliases: ['unadmin'], category: 'Levanter Group & Admin', usage: 'demote @user', description: 'Revoke group admin privileges from a member.' },
  { cmd: 'pdm', aliases: ['promotelog'], category: 'Levanter Group & Admin', usage: 'pdm on|off', description: 'Announce promote/demote changes in group chat.' },
  { cmd: 'gpp', aliases: ['setgpp'], category: 'Levanter Group & Admin', usage: 'gpp (reply image)', description: 'Update group profile photo from a replied image.' },
  { cmd: 'gname', aliases: ['subject'], category: 'Levanter Group & Admin', usage: 'gname <title>', description: 'Rename the current WhatsApp group subject.' },
  { cmd: 'gdesc', aliases: ['desc'], category: 'Levanter Group & Admin', usage: 'gdesc <text>', description: 'Update the WhatsApp group description.' },
  { cmd: 'invite', aliases: ['link'], category: 'Levanter Group & Admin', usage: 'invite', description: 'Fetch or display the group invite link.' },
  { cmd: 'revoke', aliases: ['resetlink'], category: 'Levanter Group & Admin', usage: 'revoke', description: 'Revoke and regenerate the group invite link.' },
  { cmd: 'poll', aliases: ['vote'], category: 'Levanter Group & Admin', usage: 'poll Question | Opt1 | Opt2', description: 'Create an interactive chat poll or vote.' },
  { cmd: 'afk', aliases: ['away'], category: 'Levanter Group & Admin', usage: 'afk <reason|off>', description: 'Set or clear automatic AFK away replies.' },
  { cmd: 'ison', aliases: ['check'], category: 'Levanter Group & Admin', usage: 'ison <number>', description: 'Check if a phone number is registered on WhatsApp.' },

  // Utilities & Productivity (Levanter)
  { cmd: 'qr', aliases: ['q'], category: 'Utilities & Productivity', usage: 'qr <text|url>', description: 'Generate a scannable ASCII/link QR code instantly.' },
  { cmd: 'trt', aliases: ['tr', 't', 'translate'], category: 'Utilities & Productivity', usage: 'trt <lang> <text>', description: 'Translate text into any language via Gemini.' },
  { cmd: 'budget', aliases: ['expense', 'bal'], category: 'Utilities & Productivity', usage: 'budget add <amt> <note>|list', description: 'Track quick personal expenses and balances in chat.' },
  { cmd: 'todo', aliases: ['task'], category: 'Utilities & Productivity', usage: 'todo add <item>|list|done <#>', description: 'Manage a fast checklist right inside WhatsApp.' },
  { cmd: 'note', aliases: ['notes'], category: 'Utilities & Productivity', usage: 'note save <title> <text>|list', description: 'Save and recall quick text snippets in chat.' },
  { cmd: 'remind', aliases: ['rem'], category: 'Utilities & Productivity', usage: 'remind <mins> <msg>', description: 'Set a lightweight countdown reminder.' },
  { cmd: 'sticker', aliases: ['s2', 'st'], category: 'Utilities & Productivity', usage: 'sticker (reply media)', description: 'Convert replied image/short clip instructions for sticker pack.' },
  { cmd: 'exif', aliases: ['take'], category: 'Utilities & Productivity', usage: 'exif <pack>|<author>', description: 'Set custom Levanter sticker pack & author metadata.' },
  { cmd: 'weather', aliases: ['wt'], category: 'Utilities & Productivity', usage: 'weather <city>', description: 'Get weather summary and forecast guidance for any city.' },
  { cmd: 'wiki', aliases: ['define'], category: 'Utilities & Productivity', usage: 'wiki <topic>', description: 'Instant encyclopedia summary of any concept.' },
  { cmd: 'news', aliases: ['headlines'], category: 'Utilities & Productivity', usage: 'news [topic]', description: 'Get concise AI briefing on a news topic.' },
  { cmd: 'tts', aliases: ['say'], category: 'Utilities & Productivity', usage: 'tts <text>', description: 'Prepare speech-ready narration script from text.' },
  { cmd: 'pass', aliases: ['pw', 'password'], category: 'Utilities & Productivity', usage: 'pass [length]', description: 'Generate a strong cryptographically random password.' },
  { cmd: 'uuid', aliases: ['id'], category: 'Utilities & Productivity', usage: 'uuid', description: 'Generate a fresh RFC-4122 UUID v4.' },
  { cmd: 'time', aliases: ['tz', 'utc'], category: 'Utilities & Productivity', usage: 'time [city]', description: 'Check current UTC and local ISO timestamps.' },
  { cmd: 'color', aliases: ['hexcolor'], category: 'Utilities & Productivity', usage: 'color', description: 'Generate a random curated hex + RGB palette swatch.' },
  { cmd: 'profile', aliases: ['me'], category: 'Utilities & Productivity', usage: 'profile', description: 'View your bot session profile and active stats.' },
  { cmd: 'clear', aliases: ['cls', 'clearchat', 'wipechat'], category: 'Utilities & Productivity', usage: 'clear', description: 'Clear WhatsApp chat messages only while keeping the bot, plugins & games active.' },

  // Quick Game & Unlimited Multiplayer Shortcuts
  { cmd: 'start', aliases: ['s', 'play'], category: 'Games & Arcade', usage: 'start <name|slug|#> [mp]', description: 'Start any of 108 games solo vs bot or add "mp" for unlimited multiplayer.' },
  { cmd: 'mp', aliases: ['multi', 'lobby'], category: 'Games & Arcade', usage: 'mp <name|slug|#>', description: 'Start an unlimited-player multiplayer lobby with a 40s .enter countdown.' },
  { cmd: 'enter', aliases: ['join'], category: 'Games & Arcade', usage: 'enter', description: 'Join an open multiplayer lobby during the 40-second countdown.' },
  { cmd: 'go', aliases: ['begin'], category: 'Games & Arcade', usage: 'go', description: 'Start an open multiplayer lobby immediately without waiting for the timer.' },
  { cmd: 'players', aliases: ['scores', 'lb'], category: 'Games & Arcade', usage: 'players', description: 'Show all players and live scores in the active multiplayer game.' },
  { cmd: 'games', aliases: ['glist', 'arcade'], category: 'Games & Arcade', usage: 'games [search]', description: 'Browse or search all 108 playable 3D & emoji chat games.' },
  { cmd: 'rpg', aliases: ['rpgworld'], category: 'Games & Arcade', usage: 'rpg [menu|hunt|fight|shop|bank|attack|lb|help]', description: 'Persistent Levanter RPG World: hunts, infinite bosses, anime cards, pets, daily deals, bank, lottery & PvP.' },
  { cmd: 'stop', aliases: ['x', 'quit', 'end'], category: 'Games & Arcade', usage: 'stop', description: 'Stop the currently running game or multiplayer lobby in this chat.' },
  { cmd: 'move', aliases: ['mv'], category: 'Games & Arcade', usage: 'move <input>', description: 'Submit a move (or simply reply without prefix).' },
  { cmd: 'wcg', aliases: ['wordchain'], category: 'Games & Arcade', usage: 'wcg [word] [mp]', description: 'Play Word Chain Game solo or unlimited multiplayer.' },
  { cmd: 'guess', aliases: ['num'], category: 'Games & Arcade', usage: 'guess [1-100|mp]', description: 'Play 1-100 Number Guessing solo or unlimited multiplayer.' },
  { cmd: 'snack', aliases: ['snackgame'], category: 'Games & Arcade', usage: 'snack [mp]', description: 'Play the 3D & emoji Snack Dash feast game in chat or web.' },
  { cmd: 'football', aliases: ['soccer', 'penalty'], category: 'Games & Arcade', usage: 'football [mp]', description: 'Play 3D Penalty Shootout Football with a 30s quick-play clock.' },
  { cmd: 'dicecasino', aliases: ['casino', 'rolldice'], category: 'Games & Arcade', usage: 'dicecasino [mp]', description: 'Play 3D Dice Casino Royale (Low, Lucky 7, High, Doubles).' },
  { cmd: 'wordcross', aliases: ['crossword'], category: 'Games & Arcade', usage: 'wordcross [nigeria|world] [mp]', description: 'Play intersecting Words Cross across global & Nigerian languages.' },
  { cmd: 'spelling', aliases: ['spell', 'yoruba', 'igbo', 'hausa', 'pidgin'], category: 'Games & Arcade', usage: 'spelling [language] [mp]', description: 'Play Spelling Bee in all world languages including Yoruba, Igbo, Hausa & Pidgin.' },
  { cmd: 'setgametimer', aliases: ['gametimer'], category: 'Games & Arcade', usage: 'setgametimer <seconds|2m>', description: 'Set the turn timeout duration for all chat games (default 30s, range 5s–3600s).' },
  { cmd: 'offgametimer', aliases: ['timeroff', 'gametimeroff'], category: 'Games & Arcade', usage: 'offgametimer', description: 'Turn off game turn timeouts so games run with unlimited time.' },
  { cmd: 'ongametimer', aliases: ['timeron', 'gametimeron'], category: 'Games & Arcade', usage: 'ongametimer', description: 'Turn the game turn timeout clock back on.' },
  { cmd: 'setcountdown', aliases: ['countdown'], category: 'Games & Arcade', usage: 'setcountdown <seconds|2m>', description: 'Set multiplayer lobby join countdown duration (default 40s, range 5s–3600s).' },
  { cmd: 'offcountdown', aliases: ['countdownoff'], category: 'Games & Arcade', usage: 'offcountdown', description: 'Disable multiplayer auto-start countdown so lobbies wait for host .go.' },
  { cmd: 'oncountdown', aliases: ['countdownon'], category: 'Games & Arcade', usage: 'oncountdown', description: 'Turn the multiplayer lobby auto-start countdown back on.' },
  { cmd: 'nextgame', aliases: ['next', 'switchgame', 'anothergame', 'changegame'], category: 'Games & Arcade', usage: 'nextgame [game]', description: 'Switch immediately to the next game in the 127-game 3D arcade (or specify a game).' },
  { cmd: 'prevgame', aliases: ['prev'], category: 'Games & Arcade', usage: 'prevgame', description: 'Switch back to the previous game in the catalog.' },
  { cmd: 'restart', aliases: ['rematch', 'replay', 'playagain'], category: 'Games & Arcade', usage: 'restart [easy|mid|hard]', description: 'Restart the current or last played game immediately.' },
  { cmd: 'hint', aliases: ['clue'], category: 'Games & Arcade', usage: 'hint', description: 'Get a smart hint for the active word, puzzle, trivia, or Snake match.' },
  { cmd: 'board', aliases: ['showboard', 'redraw'], category: 'Games & Arcade', usage: 'board', description: 'Re-render the live 3D game board image inside WhatsApp.' },
];

// 150 Text Encoders, Ciphers & Unicode Styles
const TEXT_TOOLS: Array<{ cmd: string; aliases: string[]; usage: string; desc: string }> = [
  { cmd: 'b64', aliases: ['base64'], usage: 'b64 <text>', desc: 'Encode text to Base64.' },
  { cmd: 'b64d', aliases: ['unb64'], usage: 'b64d <b64>', desc: 'Decode Base64 back to text.' },
  { cmd: 'hex', aliases: ['tohex'], usage: 'hex <text>', desc: 'Convert text to hexadecimal bytes.' },
  { cmd: 'hexd', aliases: ['unhex'], usage: 'hexd <hex>', desc: 'Decode hexadecimal bytes to text.' },
  { cmd: 'bin', aliases: ['tobin'], usage: 'bin <text>', desc: 'Convert text to 8-bit binary.' },
  { cmd: 'bind', aliases: ['unbin'], usage: 'bind <bits>', desc: 'Decode 8-bit binary back to text.' },
  { cmd: 'morse', aliases: ['tomorse'], usage: 'morse <text>', desc: 'Translate text into Morse code.' },
  { cmd: 'morsed', aliases: ['unmorse'], usage: 'morsed <dots>', desc: 'Decode Morse code to plain text.' },
  { cmd: 'rot13', aliases: ['caesar'], usage: 'rot13 <text>', desc: 'Apply ROT13 Caesar cipher.' },
  { cmd: 'rev', aliases: ['reverse'], usage: 'rev <text>', desc: 'Reverse text character by character.' },
  { cmd: 'mock', aliases: ['spongebob'], usage: 'mock <text>', desc: 'Alternating uppercase/lowercase mocking text.' },
  { cmd: 'upper', aliases: ['caps'], usage: 'upper <text>', desc: 'Convert text to UPPERCASE.' },
  { cmd: 'lower', aliases: ['lc'], usage: 'lower <text>', desc: 'Convert text to lowercase.' },
  { cmd: 'title', aliases: ['tc'], usage: 'title <text>', desc: 'Convert text to Title Case.' },
  { cmd: 'slug', aliases: ['kebab'], usage: 'slug <text>', desc: 'Convert phrase to URL-friendly kebab-case slug.' },
  { cmd: 'camel', aliases: ['cc'], usage: 'camel <text>', desc: 'Convert phrase to camelCase identifier.' },
  { cmd: 'snake', aliases: ['sc'], usage: 'snake <text>', desc: 'Convert phrase to snake_case identifier.' },
  { cmd: 'urlenc', aliases: ['uenc'], usage: 'urlenc <text>', desc: 'Percent-encode text for URLs.' },
  { cmd: 'urldec', aliases: ['udec'], usage: 'urldec <text>', desc: 'Decode percent-encoded URL strings.' },
  { cmd: 'count', aliases: ['wc', 'len'], usage: 'count <text>', desc: 'Count characters, words, and lines.' },
  { cmd: 'hash', aliases: ['sha256'], usage: 'hash <text>', desc: 'Compute SHA-256 digest of any text.' },
  { cmd: 'fancy', aliases: ['f1'], usage: 'fancy <text>', desc: 'Transform text into bold serif Unicode lettering.' },
  { cmd: 'bold', aliases: [], usage: 'bold <text>', desc: 'Format text in bold sans-serif Unicode.' },
  { cmd: 'italic', aliases: ['it'], usage: 'italic <text>', desc: 'Format text in italic Unicode.' },
  { cmd: 'mono', aliases: ['codefont'], usage: 'mono <text>', desc: 'Format text in monospace Unicode.' },
  { cmd: 'bubble', aliases: ['circled'], usage: 'bubble <text>', desc: 'Wrap characters in circled Unicode bubbles.' },
  { cmd: 'smallcaps', aliases: ['small'], usage: 'smallcaps <text>', desc: 'Convert text to crisp small caps.' },
  { cmd: 'wide', aliases: ['vapor'], usage: 'wide <text>', desc: 'Convert text to full-width aesthetic spacing.' },
  { cmd: 'flip', aliases: ['upside'], usage: 'flip <text>', desc: 'Flip text upside down.' },
  { cmd: 'leet', aliases: ['1337'], usage: 'leet <text>', desc: 'Convert text to 1337 speak.' },
];

// Generate 120 numbered Unicode / formatter presets so Text & Encoders hits 150 tools
for (let i = 1; i <= 120; i++) {
  TEXT_TOOLS.push({
    cmd: `style${i}`,
    aliases: [`st${i}`],
    usage: `style${i} <text>`,
    desc: `Apply Unicode typography & frame preset #${i} to your message.`,
  });
}

// 180 Unit, Math & Financial Calculators
const CONVERTER_DEFS: Array<{ cmd: string; aliases: string[]; usage: string; desc: string }> = [
  { cmd: 'calc', aliases: ['c', 'mathx'], usage: 'calc <expr>', desc: 'Evaluate arithmetic expressions safely (e.g. calc 24*7+10).' },
  { cmd: 'c2f', aliases: ['ctof'], usage: 'c2f <celsius>', desc: 'Convert Celsius to Fahrenheit.' },
  { cmd: 'f2c', aliases: ['ftoc'], usage: 'f2c <fahrenheit>', desc: 'Convert Fahrenheit to Celsius.' },
  { cmd: 'c2k', aliases: ['ctok'], usage: 'c2k <celsius>', desc: 'Convert Celsius to Kelvin.' },
  { cmd: 'k2c', aliases: ['ktoc'], usage: 'k2c <kelvin>', desc: 'Convert Kelvin to Celsius.' },
  { cmd: 'km2mi', aliases: ['kmtomi'], usage: 'km2mi <km>', desc: 'Convert kilometers to miles.' },
  { cmd: 'mi2km', aliases: ['mitokm'], usage: 'mi2km <miles>', desc: 'Convert miles to kilometers.' },
  { cmd: 'm2ft', aliases: ['mtoft'], usage: 'm2ft <meters>', desc: 'Convert meters to feet.' },
  { cmd: 'ft2m', aliases: ['fttom'], usage: 'ft2m <feet>', desc: 'Convert feet to meters.' },
  { cmd: 'cm2in', aliases: ['cmtoin'], usage: 'cm2in <cm>', desc: 'Convert centimeters to inches.' },
  { cmd: 'in2cm', aliases: ['intocm'], usage: 'in2cm <inches>', desc: 'Convert inches to centimeters.' },
  { cmd: 'kg2lb', aliases: ['kgtolb'], usage: 'kg2lb <kg>', desc: 'Convert kilograms to pounds.' },
  { cmd: 'lb2kg', aliases: ['lbtokg'], usage: 'lb2kg <lbs>', desc: 'Convert pounds to kilograms.' },
  { cmd: 'g2oz', aliases: ['gtooz'], usage: 'g2oz <grams>', desc: 'Convert grams to ounces.' },
  { cmd: 'oz2g', aliases: ['oztog'], usage: 'oz2g <oz>', desc: 'Convert ounces to grams.' },
  { cmd: 'l2gal', aliases: ['ltogal'], usage: 'l2gal <liters>', desc: 'Convert liters to US gallons.' },
  { cmd: 'gal2l', aliases: ['galtol'], usage: 'gal2l <gallons>', desc: 'Convert US gallons to liters.' },
  { cmd: 'mb2gb', aliases: ['mbtogb'], usage: 'mb2gb <mb>', desc: 'Convert megabytes to gigabytes.' },
  { cmd: 'gb2mb', aliases: ['gbtomb'], usage: 'gb2mb <gb>', desc: 'Convert gigabytes to megabytes.' },
  { cmd: 'kb2mb', aliases: ['kbtomb'], usage: 'kb2mb <kb>', desc: 'Convert kilobytes to megabytes.' },
  { cmd: 'gb2tb', aliases: ['gbtotb'], usage: 'gb2tb <gb>', desc: 'Convert gigabytes to terabytes.' },
  { cmd: 'kph2mph', aliases: ['kmh2mph'], usage: 'kph2mph <kph>', desc: 'Convert km/h to mph.' },
  { cmd: 'mph2kph', aliases: ['mph2kmh'], usage: 'mph2kph <mph>', desc: 'Convert mph to km/h.' },
  { cmd: 'deg2rad', aliases: ['d2r'], usage: 'deg2rad <deg>', desc: 'Convert degrees to radians.' },
  { cmd: 'rad2deg', aliases: ['r2d'], usage: 'rad2deg <rad>', desc: 'Convert radians to degrees.' },
  { cmd: 'bmi', aliases: ['healthbmi'], usage: 'bmi <kg> <cm>', desc: 'Calculate Body Mass Index from weight and height.' },
  { cmd: 'tip', aliases: ['gratuity'], usage: 'tip <bill> [pct]', desc: 'Calculate tip and total bill amount.' },
  { cmd: 'pct', aliases: ['percent'], usage: 'pct <percent> <total>', desc: 'Calculate X% of a number.' },
  { cmd: 'discount', aliases: ['sale'], usage: 'discount <price> <pct>', desc: 'Calculate sale price after percentage discount.' },
  { cmd: 'split', aliases: ['bill'], usage: 'split <total> <people>', desc: 'Split a bill evenly across people.' },
  { cmd: 'sqrt', aliases: ['root'], usage: 'sqrt <num>', desc: 'Compute square root of a number.' },
  { cmd: 'factnum', aliases: ['factorial'], usage: 'factnum <n>', desc: 'Compute factorial n! (up to 170).' },
  { cmd: 'isprime', aliases: ['primecheck'], usage: 'isprime <n>', desc: 'Check if an integer is prime and list smallest factor.' },
  { cmd: 'fib', aliases: ['fibonacci'], usage: 'fib <n>', desc: 'Generate the first N Fibonacci numbers.' },
  { cmd: 'dec2bin', aliases: ['d2b'], usage: 'dec2bin <n>', desc: 'Convert decimal integer to binary.' },
  { cmd: 'dec2hex', aliases: ['d2h'], usage: 'dec2hex <n>', desc: 'Convert decimal integer to hexadecimal.' },
];

// Programmatically expand unit pair converters & formula helpers up to 180
const EXTRA_PAIRS: Array<[string, string, number, string]> = [
  ['yd', 'm', 0.9144, 'yards to meters'],
  ['m', 'yd', 1.09361, 'meters to yards'],
  ['km', 'm', 1000, 'kilometers to meters'],
  ['m', 'cm', 100, 'meters to centimeters'],
  ['mm', 'cm', 0.1, 'millimeters to centimeters'],
  ['cm', 'mm', 10, 'centimeters to millimeters'],
  ['hr', 'min', 60, 'hours to minutes'],
  ['min', 'sec', 60, 'minutes to seconds'],
  ['day', 'hr', 24, 'days to hours'],
  ['wk', 'day', 7, 'weeks to days'],
  ['yr', 'day', 365.25, 'years to days'],
  ['ton', 'kg', 1000, 'metric tons to kg'],
  ['kg', 'g', 1000, 'kilograms to grams'],
  ['mg', 'g', 0.001, 'milligrams to grams'],
  ['ml', 'l', 0.001, 'milliliters to liters'],
  ['l', 'ml', 1000, 'liters to milliliters'],
  ['cup', 'ml', 236.588, 'US cups to milliliters'],
  ['tbsp', 'ml', 14.7868, 'tablespoons to milliliters'],
  ['tsp', 'ml', 4.92892, 'teaspoons to milliliters'],
  ['bar', 'psi', 14.5038, 'bar to PSI pressure'],
  ['psi', 'bar', 0.0689476, 'PSI to bar pressure'],
  ['atm', 'kpa', 101.325, 'atmospheres to kilopascals'],
  ['kwh', 'j', 3600000, 'kilowatt-hours to joules'],
  ['cal', 'j', 4.184, 'calories to joules'],
  ['kcal', 'kj', 4.184, 'kilocalories to kilojoules'],
  ['hp', 'kw', 0.7457, 'horsepower to kilowatts'],
  ['kw', 'hp', 1.34102, 'kilowatts to horsepower'],
  ['hz', 'rpm', 60, 'hertz to RPM'],
  ['rpm', 'hz', 1 / 60, 'RPM to hertz'],
  ['acre', 'sqm', 4046.86, 'acres to square meters'],
  ['hectare', 'acre', 2.47105, 'hectares to acres'],
  ['sqft', 'sqm', 0.092903, 'square feet to square meters'],
  ['sqm', 'sqft', 10.7639, 'square meters to square feet'],
  ['knot', 'kph', 1.852, 'knots to km/h'],
  ['kph', 'knot', 0.539957, 'km/h to knots'],
  ['bit', 'byte', 0.125, 'bits to bytes'],
  ['byte', 'bit', 8, 'bytes to bits'],
  ['tb', 'gb', 1024, 'terabytes to gigabytes'],
  ['pb', 'tb', 1024, 'petabytes to terabytes'],
  ['mbps', 'mbs', 0.125, 'Mbps to MB/s'],
  ['mbs', 'mbps', 8, 'MB/s to Mbps'],
  ['nmi', 'km', 1.852, 'nautical miles to km'],
  ['au', 'km', 149597870.7, 'astronomical units to km'],
  ['ly', 'au', 63241.1, 'light-years to AU'],
];

export const UNIT_FACTOR_MAP: Record<string, { factor: number; label: string; toUnit: string }> = {};
for (const [from, to, factor, label] of EXTRA_PAIRS) {
  const cmd = `${from}2${to}`;
  const alias = `${from}to${to}`;
  const entry = { factor, label, toUnit: to };
  UNIT_FACTOR_MAP[cmd] = entry;
  UNIT_FACTOR_MAP[alias] = entry;
  CONVERTER_DEFS.push({
    cmd,
    aliases: [alias],
    usage: `${cmd} <value>`,
    desc: `Convert ${label}.`,
  });
}
for (let i = CONVERTER_DEFS.length; i < 180; i++) {
  const n = i - CONVERTER_DEFS.length + 1;
  const pct = n * 2;
  CONVERTER_DEFS.push({
    cmd: `tax${pct}`,
    aliases: [`add${pct}`],
    usage: `tax${pct} <amount>`,
    desc: `Add ${pct}% tax or markup to an amount.`,
  });
}

// 220 Gemini AI Roles & Smart Prompts
const AI_ROLES: Array<{ cmd: string; aliases: string[]; promptPrefix: string; desc: string }> = [
  { cmd: 'gemini', aliases: ['g', 'ai', 'ask', 'gpt', 'groq'], promptPrefix: '', desc: 'Ask Gemini AI anything in natural language.' },
  { cmd: 'explain', aliases: ['exp', 'eli5'], promptPrefix: 'Explain simply and clearly for a beginner:', desc: 'Break down any complex topic in plain terms.' },
  { cmd: 'tldr', aliases: ['sum', 'summarize'], promptPrefix: 'Summarize this into 3 crisp bullet points:', desc: 'Condense long messages or articles into 3 bullets.' },
  { cmd: 'rewrite', aliases: ['polish', 'rw2'], promptPrefix: 'Rewrite this message to sound crisp, natural, and clear:', desc: 'Polish any draft text or message.' },
  { cmd: 'grammar', aliases: ['fix', 'proof'], promptPrefix: 'Fix spelling and grammar while keeping the tone natural:', desc: 'Proofread and fix grammar errors.' },
  { cmd: 'code', aliases: ['dev', 'script'], promptPrefix: 'Write clean, concise production code for:', desc: 'Generate clean code snippets on demand.' },
  { cmd: 'debug', aliases: ['fixcode'], promptPrefix: 'Find the bug and explain the fix concisely for:', desc: 'Diagnose code errors and stack traces.' },
  { cmd: 'sql', aliases: ['query'], promptPrefix: 'Write a clean parameterized SQL query for:', desc: 'Draft safe SQL queries from plain English.' },
  { cmd: 'regex', aliases: ['rx'], promptPrefix: 'Provide the regular expression and a brief explanation for:', desc: 'Build and explain regex patterns.' },
  { cmd: 'email', aliases: ['mail'], promptPrefix: 'Draft a short, professional email for:', desc: 'Compose crisp emails ready to send.' },
  { cmd: 'reply', aliases: ['draft'], promptPrefix: 'Suggest 3 short WhatsApp reply options for:', desc: 'Generate smart WhatsApp reply suggestions.' },
  { cmd: 'caption', aliases: ['cap'], promptPrefix: 'Write 3 punchy social captions for:', desc: 'Create short captions for posts or statuses.' },
  { cmd: 'bio', aliases: ['about'], promptPrefix: 'Write a clean 2-line bio for:', desc: 'Generate profile bios.' },
  { cmd: 'story', aliases: ['tale'], promptPrefix: 'Write an engaging short micro-story about:', desc: 'Generate a short creative story.' },
  { cmd: 'poem', aliases: ['haiku'], promptPrefix: 'Write a short, vivid poem about:', desc: 'Compose poetry or haikus.' },
  { cmd: 'recipe', aliases: ['cook'], promptPrefix: 'Give a fast 5-step recipe with ingredients for:', desc: 'Quick cooking ideas and recipes.' },
  { cmd: 'workout', aliases: ['fit'], promptPrefix: 'Design a quick 15-minute workout plan for:', desc: 'Instant fitness and workout routines.' },
  { cmd: 'study', aliases: ['flash'], promptPrefix: 'Create 5 quick study flashcards for:', desc: 'Turn any subject into study flashcards.' },
  { cmd: 'debate', aliases: ['proscons'], promptPrefix: 'Give 3 pros and 3 cons objectively for:', desc: 'Balanced pros and cons breakdown.' },
  { cmd: 'quizme', aliases: ['testme'], promptPrefix: 'Ask me 3 short quiz questions (with answers hidden at bottom) on:', desc: 'Instant AI self-quiz on any topic.' },
];

const AI_TOPICS = [
  'python', 'javascript', 'typescript', 'react', 'nodejs', 'linux', 'docker', 'git', 'api', 'security',
  'startup', 'marketing', 'sales', 'seo', 'copywriting', 'branding', 'pitch', 'negotiation', 'finance', 'investing',
  'crypto', 'budgeting', 'travel', 'packing', 'itinerary', 'language', 'spanish', 'french', 'japanese', 'german',
  'arabic', 'hindi', 'korean', 'physics', 'chemistry', 'biology', 'astronomy', 'history', 'philosophy', 'psychology',
  'nutrition', 'sleep', 'meditation', 'yoga', 'running', 'chess', 'poker', 'music', 'guitar', 'piano',
  'photography', 'cinema', 'design', 'uiux', 'color', 'typography', 'interview', 'resume', 'coverletter', 'leadership',
  'productivity', 'habits', 'focus', 'journaling', 'parenting', 'pets', 'gardening', 'coffee', 'tea', 'baking',
  'skincare', 'fashion', 'gaming', 'esports', 'anime', 'books', 'podcast', 'speech', 'toast', 'wedding',
  'birthday', 'apology', 'thankyou', 'congrats', 'networking', 'freelance', 'pricing', 'legalbasics', 'privacy', 'cloud',
  'aws', 'render', 'database', 'redis', 'websocket', 'graphql', 'testing', 'devops', 'ci', 'architecture',
  'math', 'calculus', 'algebra', 'geometry', 'stats', 'probability', 'logic', 'ethics', 'law', 'economics',
  'geography', 'climate', 'energy', 'robotics', 'aiethics', 'prompting', 'automation', 'whatsapp', 'bots', 'plugins',
  'ecommerce', 'dropship', 'support', 'faq', 'onboarding', 'retention', 'analytics', 'kpi', 'okr', 'agile',
  'scrum', 'kanban', 'notion', 'excel', 'sheets', 'slides', 'storytelling', 'humor', 'satire', 'mystery',
  'scifi', 'fantasy', 'horror', 'romance', 'thriller', 'dialogue', 'character', 'worldbuild', 'naming', 'domain',
  'tagline', 'slogan', 'adcopy', 'newsletter', 'youtube', 'tiktok', 'podcasting', 'streaming', 'vr', 'ar',
  'iot', 'hardware', 'arduino', 'raspberrypi', 'networking2', 'dns', 'http', 'tls', 'ssh', 'bash',
  'regex2', 'algorithms', 'sorting', 'graphs', 'dp', 'oop', 'functional', 'rust', 'golang', 'java',
  'csharp', 'swift', 'kotlin', 'flutter', 'android', 'ios', 'webgl', 'threejs', 'canvas', 'svg',
];

export const AI_ROLE_MAP: Record<string, string> = {};
for (const r of AI_ROLES) {
  AI_ROLE_MAP[r.cmd] = r.promptPrefix;
  for (const a of r.aliases) AI_ROLE_MAP[a] = r.promptPrefix;
}
for (const topic of AI_TOPICS) {
  const cmd = `ask${topic}`;
  AI_ROLE_MAP[cmd] = `Act as a concise expert on ${topic}. Answer clearly for WhatsApp:`;
}

// 280+ Fun, Social & Instant Random Tools
const FUN_BASE: Array<{ cmd: string; aliases: string[]; usage: string; desc: string }> = [
  { cmd: 'joke', aliases: ['jk'], usage: 'joke', desc: 'Get a clean, clever instant joke.' },
  { cmd: 'fact', aliases: ['ft'], usage: 'fact', desc: 'Learn a surprising verified fact.' },
  { cmd: 'quote', aliases: ['qt'], usage: 'quote', desc: 'Get an inspiring quote.' },
  { cmd: 'advice', aliases: ['adv'], usage: 'advice', desc: 'Get practical bite-sized advice.' },
  { cmd: 'riddle', aliases: ['rid'], usage: 'riddle', desc: 'Get a brain-teasing riddle.' },
  { cmd: 'truth', aliases: ['tr2'], usage: 'truth', desc: 'Get a Truth prompt for group games.' },
  { cmd: 'dare', aliases: ['dr'], usage: 'dare', desc: 'Get a safe, fun Dare prompt.' },
  { cmd: 'wyr', aliases: ['wouldyourather'], usage: 'wyr', desc: 'Would You Rather group dilemma.' },
  { cmd: '8ball', aliases: ['8b', 'magic'], usage: '8ball <question>', desc: 'Ask the Magic 8-Ball a yes/no question.' },
  { cmd: 'flip', aliases: ['coin'], usage: 'flip', desc: 'Flip a fair coin (Heads / Tails).' },
  { cmd: 'dice', aliases: ['roll', 'd6'], usage: 'dice [sides]', desc: 'Roll an N-sided die (default 6).' },
  { cmd: 'rand', aliases: ['rng'], usage: 'rand [min] [max]', desc: 'Pick a random integer in range.' },
  { cmd: 'pick', aliases: ['choose'], usage: 'pick a | b | c', desc: 'Randomly choose between options.' },
  { cmd: 'ship', aliases: ['love'], usage: 'ship <name1> <name2>', desc: 'Playful compatibility percentage meter.' },
  { cmd: 'rate', aliases: ['score'], usage: 'rate <anything>', desc: 'Give a playful 0-100 rating.' },
  { cmd: 'fortune', aliases: ['cookie'], usage: 'fortune', desc: 'Crack open a fortune cookie message.' },
  { cmd: 'roast', aliases: ['burn'], usage: 'roast [name]', desc: 'Lighthearted friendly roast line.' },
  { cmd: 'compliment', aliases: ['nice'], usage: 'compliment [name]', desc: 'Send a genuine positive compliment.' },
  { cmd: 'pun', aliases: ['puns'], usage: 'pun', desc: 'Instant wordplay pun.' },
  { cmd: 'affirm', aliases: ['boost'], usage: 'affirm', desc: 'Positive daily affirmation.' },
];

const FUN_THEMES = [
  'tech', 'space', 'animals', 'food', 'sports', 'movies', 'music', 'science', 'history', 'coding',
  'gaming', 'travel', 'ocean', 'nature', 'coffee', 'books', 'art', 'math', 'cyber', 'retro',
  'office', 'school', 'weekend', 'morning', 'night', 'summer', 'winter', 'island', 'mountain', 'city',
  'robot', 'ninja', 'pirate', 'wizard', 'knight', 'detective', 'chef', 'astronaut', 'pilot', 'inventor',
  'cat', 'dog', 'owl', 'fox', 'panda', 'dragon', 'phoenix', 'wolf', 'eagle', 'dolphin',
  'pizza', 'taco', 'sushi', 'pasta', 'burger', 'cake', 'mango', 'berry', 'spice', 'honey',
  'jazz', 'rock', 'synth', 'lofi', 'piano', 'guitar', 'drum', 'vinyl', 'radio', 'stage',
  'pixel', 'voxel', 'arcade', 'quest', 'boss', 'loot', 'guild', 'speedrun', 'combo', 'coop',
  'solar', 'lunar', 'comet', 'nebula', 'orbit', 'galaxy', 'mars', 'saturn', 'titan', 'nova',
  'cloud', 'server', 'node', 'packet', 'socket', 'cache', 'proxy', 'token', 'cipher', 'hash',
  'spark', 'pulse', 'zen', 'focus', 'sprint', 'craft', 'prism', 'atlas', 'compass', 'beacon',
  'velvet', 'granite', 'amber', 'emerald', 'cobalt', 'crimson', 'silver', 'ivory', 'onyx', 'slate',
  'breeze', 'thunder', 'frost', 'aurora', 'echo', 'horizon', 'summit', 'canyon', 'delta', 'reef',
  'matrix', 'quantum', 'photon', 'proton', 'galaxy2', 'meadow', 'forest', 'glacier', 'volcano', 'oasis',
  'lantern', 'compass2', 'voyage', 'odyssey', 'blueprint', 'studio', 'atelier', 'gallery', 'mosaic', 'canvas2',
];

const FUN_PREFIXES = ['spark', 'idea'] as const;
const FUN_GENERATED: Array<{ cmd: string; aliases: string[]; usage: string; desc: string }> = [];
for (const pfx of FUN_PREFIXES) {
  for (const theme of FUN_THEMES) {
    FUN_GENERATED.push({
      cmd: `${pfx}${theme}`,
      aliases: [],
      usage: `${pfx}${theme}`,
      desc: `Instant ${theme}-themed ${pfx === 'spark' ? 'conversation starter / trivia prompt' : 'creative project or chat idea'}.`,
    });
  }
}

export const ALL_CAPABILITIES: BotCapability[] = (() => {
  const list: BotCapability[] = [];
  let id = 1;

  for (const item of CORE_COMMANDS) {
    list.push({ id: id++, ...item });
  }

  for (const g of GAMES_CATALOG) {
    list.push({
      id: id++,
      cmd: `start ${g.slug}`,
      aliases: [String(g.id), g.slug],
      category: 'Games & Arcade',
      usage: `start ${g.slug}`,
      description: `Play ${g.title} (${g.category}) in WhatsApp or Web.`,
    });
  }

  for (const r of AI_ROLES) {
    list.push({
      id: id++,
      cmd: r.cmd,
      aliases: r.aliases,
      category: 'AI & Smart Tools',
      usage: `${r.cmd} <prompt>`,
      description: r.desc,
    });
  }

  for (const topic of AI_TOPICS) {
    list.push({
      id: id++,
      cmd: `ask${topic}`,
      aliases: [],
      category: 'AI & Smart Tools',
      usage: `ask${topic} <question>`,
      description: `Ask Gemini AI as a dedicated ${topic} specialist.`,
    });
  }

  for (const t of TEXT_TOOLS) {
    list.push({
      id: id++,
      cmd: t.cmd,
      aliases: t.aliases,
      category: 'Text & Encoders',
      usage: t.usage,
      description: t.desc,
    });
  }

  for (const c of CONVERTER_DEFS) {
    list.push({
      id: id++,
      cmd: c.cmd,
      aliases: c.aliases,
      category: 'Unit & Math Converters',
      usage: c.usage,
      description: c.desc,
    });
  }

  for (const f of [...FUN_BASE, ...FUN_GENERATED]) {
    list.push({
      id: id++,
      cmd: f.cmd,
      aliases: f.aliases,
      category: 'Fun & Social',
      usage: f.usage,
      description: f.desc,
    });
  }

  return list;
})();

export const CAPABILITY_CATEGORIES: CapabilityCategory[] = [
  'Bot & Keep-Alive',
  'AI & Smart Tools',
  'Levanter Group & Admin',
  'Games & Arcade',
  'Text & Encoders',
  'Unit & Math Converters',
  'Fun & Social',
  'Utilities & Productivity',
];
