import { GAMES_CATALOG } from '../shared/gamesCatalog.ts';

interface ChatSessionState {
  type: 'ttt' | 'wcg' | 'trivia' | 'hangman' | 'math' | 'guess' | 'wordle';
  board?: string[];
  word?: string;
  guessed?: string[];
  lives?: number;
  wcgLastChar?: string;
  wcgUsed?: string[];
  triviaAnswer?: number;
  mathAnswer?: number;
  guessTarget?: number;
  guessTries?: number;
  wordleTarget?: string;
  wordleTries?: number;
}

const chatSessions = new Map<string, ChatSessionState>();

const WORDS_5 = [
  'STACK', 'CLOUD', 'NODES', 'PROXY', 'TOKEN', 'CRYPT', 'QUERY', 'REACT',
  'PULSE', 'NEXUS', 'SPARK', 'FRAME', 'LOGIC', 'PIXEL', 'ROUTE', 'CACHE',
  'TIGER', 'OCEAN', 'FLAME', 'STONE', 'CROWN', 'CHESS', 'ROBOT', 'LIGHT',
];

const HANGMAN_WORDS = [
  'WHATSAPP', 'JAVASCRIPT', 'TYPESCRIPT', 'ALGORITHM', 'DATABASE', 'TERMINAL',
  'ELEPHANT', 'ASTEROID', 'QUANTUM', 'GALAXY', 'SYMPHONY', 'DIAMOND',
];

const TRIVIA_BANK = [
  {
    q: 'Which protocol powers real-time bidirectional communication on the web?',
    options: ['FTP', 'WebSocket', 'SMTP', 'SNMP'],
    answer: 1,
  },
  {
    q: 'What is the time complexity of binary search on a sorted array?',
    options: ['O(n)', 'O(log n)', 'O(n^2)', 'O(1)'],
    answer: 1,
  },
  {
    q: 'Which planet has the most confirmed moons in our solar system?',
    options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'],
    answer: 1,
  },
  {
    q: 'In Node.js, which port is commonly used when PORT env var is set by Render?',
    options: ['process.env.PORT', 'Hardcoded 80', 'Port 21', 'Port 25'],
    answer: 0,
  },
  {
    q: 'What does HTTP status code 200 represent?',
    options: ['Created', 'OK', 'Accepted', 'No Content'],
    answer: 1,
  },
];

function renderTttBoard(board: string[]): string {
  const cell = (i: number) => (board[i] === ' ' ? String(i + 1) : board[i]);
  return [
    `${cell(0)} | ${cell(1)} | ${cell(2)}`,
    `---------`,
    `${cell(3)} | ${cell(4)} | ${cell(5)}`,
    `---------`,
    `${cell(6)} | ${cell(7)} | ${cell(8)}`,
  ].join('\n');
}

function checkTttWinner(b: string[]): string | null {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ];
  for (const [a, c, d] of lines) {
    if (b[a] !== ' ' && b[a] === b[c] && b[a] === b[d]) return b[a];
  }
  return b.includes(' ') ? null : 'DRAW';
}

export function handleChatGameCommand(
  chatId: string,
  cmd: string,
  args: string,
  prefix: string
): string | null {
  const cleanCmd = cmd.toLowerCase();
  const trimmed = args.trim();

  if (cleanCmd === 'games') {
    const query = trimmed.toLowerCase();
    const filtered = query
      ? GAMES_CATALOG.filter(
          (g) =>
            g.title.toLowerCase().includes(query) ||
            g.slug.toLowerCase().includes(query) ||
            g.category.toLowerCase().includes(query)
        )
      : GAMES_CATALOG.slice(0, 15);
    const list = filtered
      .slice(0, 15)
      .map((g) => `${g.id}. *${g.title}* (${g.category}) -> \`${prefix}play ${g.slug}\``)
      .join('\n');
    return `*WASBOT.io Arcade (${GAMES_CATALOG.length} Games)*\n\n${list}\n\nSearch: \`${prefix}games puzzle\` · Play: \`${prefix}play ttt-classic\``;
  }

  if (cleanCmd === 'play') {
    const slug = trimmed.toLowerCase();
    if (!slug) {
      return `Specify a game slug, e.g. \`${prefix}play ttt-classic\`, \`${prefix}play trivia-tech\`, \`${prefix}play hang-classic\`, or list games with \`${prefix}games\`.`;
    }
    const game = GAMES_CATALOG.find((g) => g.slug === slug || String(g.id) === slug);
    if (!game) {
      return `Game "${trimmed}" not found. Try \`${prefix}games\` to browse all ${GAMES_CATALOG.length} games.`;
    }
    if (game.engine === 'tictactoe') return handleChatGameCommand(chatId, 'ttt', '', prefix);
    if (game.engine === 'trivia') return handleChatGameCommand(chatId, 'trivia', '', prefix);
    if (game.engine === 'hangman') return handleChatGameCommand(chatId, 'hangman', '', prefix);
    if (game.engine === 'math') return handleChatGameCommand(chatId, 'math', '', prefix);
    if (game.engine === 'rps') return handleChatGameCommand(chatId, 'rps', 'rock', prefix);
    if (game.engine === 'wordle') return handleChatGameCommand(chatId, 'wordle', '', prefix);
    return `*${game.title}* (#${game.id} · ${game.category})\n${game.description}\n\nOpen the *Games* tab in WASBOT.io to play the full interactive ${game.engine.toUpperCase()} board, or start a chat round with \`${prefix}ttt\`, \`${prefix}wcg\`, \`${prefix}trivia\`, \`${prefix}hangman\`, \`${prefix}math\`, or \`${prefix}wordle\`.`;
  }

  if (cleanCmd === 'ttt' || cleanCmd === 'tictactoe') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'ttt') {
      const board = Array(9).fill(' ');
      chatSessions.set(chatId, { type: 'ttt', board });
      return `*Tic Tac Toe Started!*\nYou are *X*, Bot is *O*.\n\n${renderTttBoard(board)}\n\nReply \`${prefix}ttt <1-9>\` to place your mark.`;
    }
    const pos = Number(trimmed) - 1;
    const board = session.board!;
    if (!Number.isInteger(pos) || pos < 0 || pos > 8 || board[pos] !== ' ') {
      return `Invalid move. Pick an empty square (1-9):\n\n${renderTttBoard(board)}`;
    }
    board[pos] = 'X';
    let outcome = checkTttWinner(board);
    if (outcome) {
      chatSessions.delete(chatId);
      return `${renderTttBoard(board)}\n\n${outcome === 'X' ? 'You win!' : 'Draw game!'}`;
    }
    const emptyIndices = board
      .map((v, idx) => (v === ' ' ? idx : -1))
      .filter((idx) => idx !== -1);
    const botPick = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
    board[botPick] = 'O';
    outcome = checkTttWinner(board);
    if (outcome) {
      chatSessions.delete(chatId);
      return `${renderTttBoard(board)}\n\n${outcome === 'O' ? 'Bot wins!' : 'Draw game!'}`;
    }
    return `${renderTttBoard(board)}\n\nBot played ${botPick + 1}. Your turn: \`${prefix}ttt <1-9>\``;
  }

  if (cleanCmd === 'wcg') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'wcg') {
      const starter = 'BOT';
      chatSessions.set(chatId, { type: 'wcg', wcgLastChar: 'T', wcgUsed: [starter] });
      return `*Word Chain Game Started!*\nStarting word: *${starter}*\nReply with \`${prefix}wcg <word>\` starting with *T*.`;
    }
    const word = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (word.length < 2) return `Enter a valid word (at least 2 letters).`;
    if (word[0] !== session.wcgLastChar) {
      return `Word must start with *${session.wcgLastChar}*!`;
    }
    if (session.wcgUsed!.includes(word)) {
      return `*${word}* was already used! Pick another word starting with *${session.wcgLastChar}*.`;
    }
    session.wcgUsed!.push(word);
    const nextChar = word[word.length - 1];
    session.wcgLastChar = nextChar;
    return `Accepted *${word}* (${session.wcgUsed!.length} words in chain).\nNext word must start with *${nextChar}* -> \`${prefix}wcg <word>\``;
  }

  if (cleanCmd === 'trivia') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'trivia') {
      const q = TRIVIA_BANK[Math.floor(Math.random() * TRIVIA_BANK.length)];
      chatSessions.set(chatId, { type: 'trivia', triviaAnswer: q.answer });
      const opts = q.options.map((o, i) => `${i + 1}. ${o}`).join('\n');
      return `*Trivia Challenge*\n${q.q}\n\n${opts}\n\nReply \`${prefix}trivia <1-4>\``;
    }
    const pick = Number(trimmed) - 1;
    const correct = session.triviaAnswer!;
    chatSessions.delete(chatId);
    if (pick === correct) {
      return `Correct! Nicely done. Start another with \`${prefix}trivia\`.`;
    }
    return `Not quite! The correct option was #${correct + 1}. Try again with \`${prefix}trivia\`.`;
  }

  if (cleanCmd === 'math') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'math') {
      const a = Math.floor(Math.random() * 40) + 10;
      const b = Math.floor(Math.random() * 25) + 5;
      const ans = a + b;
      chatSessions.set(chatId, { type: 'math', mathAnswer: ans });
      return `*Quick Math*\nWhat is *${a} + ${b}*?\nReply \`${prefix}math <answer>\``;
    }
    const ans = Number(trimmed);
    const expected = session.mathAnswer!;
    chatSessions.delete(chatId);
    return ans === expected
      ? `Correct! ${expected} is right. Play again: \`${prefix}math\``
      : `Wrong — the answer was *${expected}*. Try another: \`${prefix}math\``;
  }

  if (cleanCmd === 'hangman') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'hangman') {
      const word = HANGMAN_WORDS[Math.floor(Math.random() * HANGMAN_WORDS.length)];
      chatSessions.set(chatId, { type: 'hangman', word, guessed: [], lives: 6 });
      const masked = word.split('').map(() => '_').join(' ');
      return `*Hangman Started!* (${word.length} letters · 6 lives)\n\`${masked}\`\nGuess a letter: \`${prefix}hangman <letter>\``;
    }
    const letter = trimmed[0].toUpperCase();
    if (!/[A-Z]/.test(letter)) return `Send a single letter A-Z.`;
    const word = session.word!;
    const guessed = session.guessed!;
    if (!guessed.includes(letter)) {
      guessed.push(letter);
      if (!word.includes(letter)) {
        session.lives = (session.lives ?? 6) - 1;
      }
    }
    const masked = word
      .split('')
      .map((ch) => (guessed.includes(ch) ? ch : '_'))
      .join(' ');
    if (!masked.includes('_')) {
      chatSessions.delete(chatId);
      return `You solved it! Word: *${word}*`;
    }
    if ((session.lives ?? 0) <= 0) {
      chatSessions.delete(chatId);
      return `Game over! The word was *${word}*.`;
    }
    return `\`${masked}\`\nLives left: ${session.lives} · Guessed: ${guessed.join(', ')}\nNext: \`${prefix}hangman <letter>\``;
  }

  if (cleanCmd === 'wordle') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'wordle') {
      const target = WORDS_5[Math.floor(Math.random() * WORDS_5.length)];
      chatSessions.set(chatId, { type: 'wordle', wordleTarget: target, wordleTries: 0 });
      return `*WordGuess (5-Letter) Started!*\nGuess a 5-letter word: \`${prefix}wordle CRANE\``;
    }
    const guess = trimmed.toUpperCase().replace(/[^A-Z]/g, '');
    if (guess.length !== 5) return `Guess must be exactly 5 letters.`;
    const target = session.wordleTarget!;
    session.wordleTries = (session.wordleTries ?? 0) + 1;
    const feedback = guess
      .split('')
      .map((ch, idx) => {
        if (target[idx] === ch) return `[${ch}]`;
        if (target.includes(ch)) return `(${ch})`;
        return `${ch}`;
      })
      .join(' ');
    if (guess === target) {
      const tries = session.wordleTries;
      chatSessions.delete(chatId);
      return `${feedback}\nSolved in ${tries} tries!`;
    }
    if (session.wordleTries >= 6) {
      chatSessions.delete(chatId);
      return `${feedback}\nOut of tries! Word was *${target}*.`;
    }
    return `Attempt ${session.wordleTries}/6: ${feedback}\n[X]=exact · (X)=wrong spot`;
  }

  if (cleanCmd === 'rps') {
    const choices = ['rock', 'paper', 'scissors'] as const;
    const pick = trimmed.toLowerCase();
    if (!choices.includes(pick as (typeof choices)[number])) {
      return `Usage: \`${prefix}rps rock\`, \`${prefix}rps paper\`, or \`${prefix}rps scissors\``;
    }
    const bot = choices[Math.floor(Math.random() * 3)];
    if (pick === bot) return `You: *${pick}* vs Bot: *${bot}* -> Draw!`;
    const win =
      (pick === 'rock' && bot === 'scissors') ||
      (pick === 'paper' && bot === 'rock') ||
      (pick === 'scissors' && bot === 'paper');
    return `You: *${pick}* vs Bot: *${bot}* -> ${win ? 'You win!' : 'Bot wins!'}`;
  }

  if (cleanCmd === 'guess') {
    let session = chatSessions.get(chatId);
    if (!trimmed || !session || session.type !== 'guess') {
      const target = Math.floor(Math.random() * 100) + 1;
      chatSessions.set(chatId, { type: 'guess', guessTarget: target, guessTries: 0 });
      return `*Number Guess (1-100)*\nI picked a number between 1 and 100.\nReply \`${prefix}guess <number>\``;
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return `Enter a number between 1 and 100.`;
    session.guessTries = (session.guessTries ?? 0) + 1;
    if (n === session.guessTarget) {
      const tries = session.guessTries;
      chatSessions.delete(chatId);
      return `Spot on! *${n}* in ${tries} guesses.`;
    }
    return n < session.guessTarget!
      ? `Higher than ${n}! (Attempt ${session.guessTries})`
      : `Lower than ${n}! (Attempt ${session.guessTries})`;
  }

  return null;
}
