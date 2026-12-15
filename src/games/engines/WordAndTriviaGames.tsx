import React, { useState, useEffect, useCallback } from 'react';
import type { GameDefinition } from '../../../shared/gamesCatalog';
import { WORLD_LANGUAGES, getWordsForLanguage, pickCrosswordForLanguage } from '../../../shared/wordPacks';
import { sfx } from '../soundFx';

interface EngineProps {
  game: GameDefinition;
  onScore: (score: number) => void;
}

/* ==================== 4. WORDLE / WORDGUESS ENGINE ==================== */
const WORD_PACKS: Record<string, string[]> = {
  classic: ['CRANE', 'SLATE', 'AUDIO', 'STONE', 'PLANT', 'SHARE', 'TIGER', 'FLAME', 'BRAIN', 'CROWN'],
  tech: ['STACK', 'CLOUD', 'NODES', 'PROXY', 'TOKEN', 'CRYPT', 'QUERY', 'REACT', 'CACHE', 'ROUTE'],
  short: ['CODE', 'NODE', 'BYTE', 'PING', 'SYNC', 'LINK', 'PORT', 'HASH', 'LOOP', 'GAME'],
  long: ['SERVER', 'SOCKET', 'RENDER', 'BUFFER', 'CLIENT', 'SCRIPT', 'DOCKER', 'KERNEL', 'STREAM', 'PUZZLE'],
  nature: ['RIVER', 'STORM', 'CEDAR', 'OCEAN', 'CORAL', 'CLOUD', 'FROST', 'MAPLE', 'EAGLE', 'BLOOM'],
  space: ['ORBIT', 'COMET', 'LUNAR', 'SOLAR', 'PHASE', 'QUARK', 'ROVER', 'LIGHT', 'PULSE', 'ASTRO'],
  food: ['BREAD', 'OLIVE', 'LEMON', 'SPICE', 'ROAST', 'MANGO', 'BASIL', 'CREAM', 'PASTA', 'BERRY'],
  cyber: ['VAULT', 'CRYPT', 'TOKEN', 'GUARD', 'BLOCK', 'PATCH', 'ALERT', 'AUDIT', 'TRUST', 'PROXY'],
};

export const WordleEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const packName = String(game.variantConfig.pack || 'classic');
  const len = Number(game.variantConfig.length || 5);
  const bank = WORD_PACKS[packName] || WORD_PACKS.classic;

  const pickWord = useCallback(() => bank[Math.floor(Math.random() * bank.length)], [bank]);
  const [target, setTarget] = useState<string>(() => pickWord());
  const [guesses, setGuesses] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');

  const submitGuess = useCallback(() => {
    if (status !== 'playing') return;
    if (current.length !== len) return;
    const nextGuesses = [...guesses, current];
    setGuesses(nextGuesses);
    setCurrent('');
    if (current === target) {
      setStatus('won');
      onScore((7 - nextGuesses.length) * 100);
      sfx.win();
    } else if (nextGuesses.length >= 6) {
      setStatus('lost');
      sfx.fail();
    } else {
      sfx.move();
    }
  }, [current, guesses, len, onScore, status, target]);

  const handleKey = useCallback(
    (key: string) => {
      if (status !== 'playing') return;
      if (key === 'ENTER') {
        submitGuess();
      } else if (key === 'BACK') {
        setCurrent((c) => c.slice(0, -1));
      } else if (/^[A-Z]$/.test(key) && current.length < len) {
        setCurrent((c) => c + key);
      }
    },
    [current.length, len, status, submitGuess]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter') handleKey('ENTER');
      else if (e.key === 'Backspace') handleKey('BACK');
      else if (/^[a-zA-Z]$/.test(e.key)) handleKey(e.key.toUpperCase());
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKey]);

  const reset = () => {
    setTarget(pickWord());
    setGuesses([]);
    setCurrent('');
    setStatus('playing');
  };

  const rows = Array.from({ length: 6 }, (_, r) => {
    if (r < guesses.length) return guesses[r];
    if (r === guesses.length) return current.padEnd(len, ' ');
    return ' '.repeat(len);
  });

  const keyboardRows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-md">
      <div className="flex flex-col gap-1.5">
        {rows.map((word, rIdx) => {
          const submitted = rIdx < guesses.length;
          return (
            <div key={rIdx} className="flex gap-1.5">
              {word.split('').map((ch, cIdx) => {
                let style = 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white';
                if (submitted) {
                  if (target[cIdx] === ch) style = 'bg-emerald-600 border-emerald-600 text-white';
                  else if (target.includes(ch)) style = 'bg-amber-500 border-amber-500 text-white';
                  else style = 'bg-slate-600 border-slate-600 text-white';
                }
                return (
                  <div
                    key={cIdx}
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-lg border-2 font-display font-bold text-lg flex items-center justify-center ${style}`}
                  >
                    {ch.trim()}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {status !== 'playing' && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {status === 'won' ? `Solved in ${guesses.length}/6!` : `Answer was ${target}`}
          </span>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
          >
            Play Again
          </button>
        </div>
      )}

      <div className="flex flex-col items-center gap-1.5 w-full">
        {keyboardRows.map((row, i) => (
          <div key={i} className="flex gap-1 justify-center flex-wrap">
            {i === 2 && (
              <button
                type="button"
                onClick={() => handleKey('ENTER')}
                className="px-2.5 h-10 rounded-md bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                ENTER
              </button>
            )}
            {row.split('').map((letter) => (
              <button
                key={letter}
                type="button"
                onClick={() => handleKey(letter)}
                className="w-8 h-10 rounded-md bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                {letter}
              </button>
            ))}
            {i === 2 && (
              <button
                type="button"
                onClick={() => handleKey('BACK')}
                className="px-2.5 h-10 rounded-md bg-slate-300 dark:bg-slate-700 text-slate-800 dark:text-white text-xs font-semibold cursor-pointer"
              >
                DEL
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

/* ==================== 5. HANGMAN ENGINE ==================== */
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

export const HangmanEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const pack = String(game.variantConfig.pack || 'classic');
  const maxLives = Number(game.variantConfig.lives || 6);
  const words = HANGMAN_PACKS[pack] || HANGMAN_PACKS.classic;

  const [word, setWord] = useState<string>(() => words[Math.floor(Math.random() * words.length)]);
  const [guessed, setGuessed] = useState<string[]>([]);

  const mistakes = guessed.filter((ch) => !word.includes(ch)).length;
  const livesLeft = Math.max(0, maxLives - mistakes);
  const won = word.split('').every((ch) => guessed.includes(ch));
  const lost = livesLeft === 0;

  const guessLetter = (letter: string) => {
    if (won || lost || guessed.includes(letter)) return;
    const next = [...guessed, letter];
    setGuessed(next);
    if (word.includes(letter)) {
      sfx.move();
      if (word.split('').every((ch) => next.includes(ch))) {
        onScore((maxLives - mistakes) * 50 + word.length * 20);
        sfx.win();
      }
    } else {
      const nextMistakes = mistakes + 1;
      if (nextMistakes >= maxLives) sfx.fail();
      else sfx.move();
    }
  };

  const reset = () => {
    setWord(words[Math.floor(Math.random() * words.length)]);
    setGuessed([]);
  };

  return (
    <div className="flex flex-col items-center gap-5 max-w-lg w-full">
      <div className="flex items-center gap-4 text-sm tabular-nums text-slate-600 dark:text-slate-300">
        <span>Lives Left: <strong className={livesLeft <= 2 ? 'text-red-500' : 'text-emerald-500'}>{livesLeft}/{maxLives}</strong></span>
        <span aria-hidden="true">·</span>
        <span>Letters: {word.length}</span>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {word.split('').map((ch, idx) => (
          <div
            key={idx}
            className="w-10 h-12 border-b-2 border-slate-400 dark:border-slate-600 flex items-center justify-center font-mono text-2xl font-bold text-slate-900 dark:text-white"
          >
            {guessed.includes(ch) || lost ? ch : ''}
          </div>
        ))}
      </div>

      {(won || lost) && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {won ? 'Word uncovered!' : `Out of lives! Word was ${word}`}
          </span>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
          >
            Play Again
          </button>
        </div>
      )}

      <div className="flex flex-wrap justify-center gap-1.5">
        {'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => {
          const used = guessed.includes(ch);
          const hit = used && word.includes(ch);
          return (
            <button
              key={ch}
              type="button"
              disabled={used || won || lost}
              onClick={() => guessLetter(ch)}
              className={`w-9 h-10 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                hit
                  ? 'bg-emerald-600 text-white'
                  : used
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 opacity-50'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-slate-800 dark:text-slate-100'
              }`}
            >
              {ch}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ==================== 6. TRIVIA QUIZ ENGINE ==================== */
interface TriviaQ {
  q: string;
  options: string[];
  a: number;
}

const TRIVIA_TOPICS: Record<string, TriviaQ[]> = {
  general: [
    { q: 'Which gas makes up roughly 78% of Earth’s atmosphere?', options: ['Oxygen', 'Nitrogen', 'Carbon Dioxide', 'Argon'], a: 1 },
    { q: 'How many keys are on a standard full-size piano?', options: ['76', '84', '88', '92'], a: 2 },
    { q: 'Which currency is used in Japan?', options: ['Won', 'Yuan', 'Yen', 'Baht'], a: 2 },
    { q: 'What is the hardest naturally occurring mineral?', options: ['Quartz', 'Diamond', 'Topaz', 'Ruby'], a: 1 },
  ],
  tech: [
    { q: 'What does HTTP stand for?', options: ['HyperText Transfer Protocol', 'High Transmission Text Path', 'Host Transfer Transport Port', 'Hyperlink Trace Protocol'], a: 0 },
    { q: 'Which data structure operates on Last-In, First-Out (LIFO)?', options: ['Queue', 'Stack', 'Linked List', 'Heap'], a: 1 },
    { q: 'Which Node.js tool compiles TypeScript rapidly without bundling?', options: ['tsx', 'gulp', 'grunt', 'bower'], a: 0 },
    { q: 'What port does HTTPS use by default?', options: ['80', '22', '443', '8080'], a: 2 },
  ],
  science: [
    { q: 'What is the chemical symbol for Gold?', options: ['Gd', 'Go', 'Au', 'Ag'], a: 2 },
    { q: 'Which organelle produces ATP in eukaryotic cells?', options: ['Nucleus', 'Mitochondria', 'Ribosome', 'Golgi'], a: 1 },
    { q: 'Speed of light in vacuum is approximately:', options: ['300,000 km/s', '150,000 km/s', '30,000 km/s', '1,000,000 km/s'], a: 0 },
    { q: 'Water boils at what temperature on the Kelvin scale (at 1 atm)?', options: ['273.15 K', '373.15 K', '100 K', '212 K'], a: 1 },
  ],
  geography: [
    { q: 'What is the capital city of Australia?', options: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], a: 2 },
    { q: 'Which river flows through Cairo?', options: ['Amazon', 'Nile', 'Danube', 'Mekong'], a: 1 },
    { q: 'Mount Kilimanjaro is located in which country?', options: ['Kenya', 'Tanzania', 'Ethiopia', 'Uganda'], a: 1 },
    { q: 'Which ocean is the deepest on Earth?', options: ['Atlantic', 'Indian', 'Pacific', 'Arctic'], a: 2 },
  ],
  gaming: [
    { q: 'Which puzzle game was created by Alexey Pajitnov in 1985?', options: ['Pac-Man', 'Tetris', 'Snake', 'Breakout'], a: 1 },
    { q: 'What is the maximum single-turn score in standard 2048 start tiles?', options: ['2 or 4', '8', '16', '1'], a: 0 },
    { q: 'In Chess, which piece can jump over other pieces?', options: ['Bishop', 'Rook', 'Knight', 'Queen'], a: 2 },
    { q: 'How many squares are on a standard chessboard?', options: ['49', '64', '81', '100'], a: 1 },
  ],
  space: [
    { q: 'Which planet has the Great Red Spot?', options: ['Mars', 'Jupiter', 'Saturn', 'Venus'], a: 1 },
    { q: 'What is the closest star to Earth after the Sun?', options: ['Sirius', 'Vega', 'Proxima Centauri', 'Betelgeuse'], a: 2 },
    { q: 'Which spacecraft carried humans to the Moon in 1969?', options: ['Apollo 11', 'Voyager 1', 'Gemini 4', 'Sputnik 1'], a: 0 },
    { q: 'Mars appears red primarily due to:', options: ['Sulfur clouds', 'Iron oxide dust', 'Copper ore', 'Volcanic glass'], a: 1 },
  ],
  history: [
    { q: 'In what year did the World Wide Web become publicly accessible?', options: ['1985', '1991', '1998', '2001'], a: 1 },
    { q: 'Who wrote the first algorithm intended for a computing machine?', options: ['Alan Turing', 'Ada Lovelace', 'Grace Hopper', 'Charles Babbage'], a: 1 },
    { q: 'The Rosetta Stone helped scholars decipher:', options: ['Cuneiform', 'Egyptian Hieroglyphs', 'Linear B', 'Runes'], a: 1 },
    { q: 'Which empire built Machu Picchu?', options: ['Aztec', 'Maya', 'Inca', 'Olmec'], a: 2 },
  ],
  cyber: [
    { q: 'Which attack tricks users into revealing credentials via fake links?', options: ['DDoS', 'Phishing', 'Buffer Overflow', 'ARP Spoofing'], a: 1 },
    { q: 'What does TLS encrypt?', options: ['Data in transit', 'CPU cache', 'BIOS firmware', 'DNS zone files only'], a: 0 },
    { q: 'Which hashing algorithm is designed specifically for passwords?', options: ['MD5', 'CRC32', 'Argon2 / scrypt', 'Base64'], a: 2 },
    { q: 'Blocking requests to 169.254.169.254 mitigates which risk?', options: ['XSS', 'SSRF', 'Clickjacking', 'CSRF'], a: 1 },
  ],
  culture: [
    { q: 'How many strings does a standard acoustic guitar have?', options: ['4', '5', '6', '8'], a: 2 },
    { q: 'Which studio animated Spirited Away?', options: ['Pixar', 'Studio Ghibli', 'Kyoto Animation', 'DreamWorks'], a: 1 },
    { q: 'What tempo marking means "very slow and broad" in music?', options: ['Allegro', 'Presto', 'Largo', 'Staccato'], a: 2 },
    { q: 'Which instrument belongs to the woodwind family?', options: ['Trumpet', 'Clarinet', 'Violin', 'Timpani'], a: 1 },
  ],
};

export const TriviaEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const topic = String(game.variantConfig.topic || 'general');
  const questions = TRIVIA_TOPICS[topic] || TRIVIA_TOPICS.general;

  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);

  const q = questions[index];

  const pickOption = (optIdx: number) => {
    if (selected !== null || finished) return;
    setSelected(optIdx);
    const correct = optIdx === q.a;
    if (correct) {
      setScore((s) => s + 100);
      sfx.win();
    } else {
      sfx.fail();
    }
    setTimeout(() => {
      if (index + 1 >= questions.length) {
        setFinished(true);
        onScore(score + (correct ? 100 : 0));
      } else {
        setIndex((i) => i + 1);
        setSelected(null);
      }
    }, 850);
  };

  const reset = () => {
    setIndex(0);
    setScore(0);
    setSelected(null);
    setFinished(false);
  };

  if (finished) {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="text-3xl font-display font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
          {score} / {questions.length * 100}
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Quiz complete across {questions.length} questions.
        </p>
        <button
          type="button"
          onClick={reset}
          className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
        >
          Play Again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 max-w-lg w-full">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <span>Question {index + 1} / {questions.length}</span>
        <span>Score: {score}</span>
      </div>
      <h4 className="text-lg font-display font-semibold text-slate-900 dark:text-white">{q.q}</h4>
      <div className="grid grid-cols-1 gap-2.5">
        {q.options.map((opt, i) => {
          let cls = 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-slate-800 dark:text-slate-100';
          if (selected !== null) {
            if (i === q.a) cls = 'bg-emerald-600 border-emerald-600 text-white';
            else if (i === selected) cls = 'bg-red-600 border-red-600 text-white';
          }
          return (
            <button
              key={i}
              type="button"
              onClick={() => pickOption(i)}
              className={`px-4 py-3 rounded-xl border text-left text-sm font-medium transition-colors cursor-pointer ${cls}`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ==================== 7. MULTILINGUAL SPELLING ENGINE (30s CLOCK) ==================== */
export const SpellingEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const initialLang = String(game.variantConfig.lang || 'world');
  const [lang, setLang] = useState<string>(initialLang);
  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [guess, setGuess] = useState('');
  const [feedback, setFeedback] = useState<string>('Spell the word before the 30-second timer hits zero!');
  const [secondsLeft, setSecondsLeft] = useState(30);

  const pickEntry = useCallback((selectedLang: string) => {
    const bank = getWordsForLanguage(selectedLang);
    return bank[Math.floor(Math.random() * bank.length)];
  }, []);

  const [entry, setEntry] = useState(() => pickEntry(initialLang));

  const scrambleWord = useCallback((w: string) => {
    const chars = w.split('');
    for (let i = chars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('') === w && chars.length > 1 ? chars.reverse().join('') : chars.join('');
  }, []);

  const [scrambled, setScrambled] = useState(() => scrambleWord(entry.word));

  const nextWord = useCallback(
    (selectedLang: string) => {
      const next = pickEntry(selectedLang);
      setEntry(next);
      setScrambled(scrambleWord(next.word));
      setGuess('');
      setSecondsLeft(30);
    },
    [pickEntry, scrambleWord]
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          sfx.fail();
          setFeedback(`Time up! Word was "${entry.word}" (${entry.language}). New word loaded.`);
          setRound((r) => r + 1);
          const next = pickEntry(lang);
          setEntry(next);
          setScrambled(scrambleWord(next.word));
          setGuess('');
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [entry.language, entry.word, lang, pickEntry, scrambleWord]);

  const handleLangChange = (nextLang: string) => {
    setLang(nextLang);
    setRound(1);
    setFeedback(`Switched language pack to ${WORLD_LANGUAGES.find((l) => l.id === nextLang)?.label || nextLang}.`);
    nextWord(nextLang);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = guess.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (!clean) return;
    if (clean === entry.word) {
      const pts = 100 + secondsLeft * 3;
      const total = score + pts;
      setScore(total);
      onScore(total);
      sfx.win();
      setFeedback(`Correct! "${entry.word}" (${entry.language}) +${pts} pts`);
      setRound((r) => r + 1);
      nextWord(lang);
    } else {
      sfx.fail();
      setGuess('');
      setFeedback(`"${clean}" is not quite right — hint: starts with "${entry.word[0]}", ${entry.word.length} letters.`);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-lg">
      <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
        <span className="text-slate-600 dark:text-slate-300 font-semibold">
          Round {round} · Score {score}
        </span>
        <span
          className={`px-2.5 py-1 rounded-lg font-bold border ${
            secondsLeft <= 8
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
          }`}
        >
          {secondsLeft}s Timeout
        </span>
      </div>

      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${secondsLeft <= 8 ? 'bg-rose-500' : 'bg-emerald-500'}`}
          style={{ width: `${(secondsLeft / 30) * 100}%` }}
        />
      </div>

      <div className="w-full flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300" htmlFor="spelling-lang">
          Language:
        </label>
        <select
          id="spelling-lang"
          value={lang}
          onChange={(e) => handleLangChange(e.target.value)}
          className="flex-1 max-w-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white"
        >
          {WORLD_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label} ({l.region})
            </option>
          ))}
        </select>
      </div>

      <div className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 text-center space-y-2">
        <div className="text-xs uppercase tracking-wider font-semibold text-emerald-600 dark:text-emerald-400">
          {entry.language} · {entry.word.length} Letters
        </div>
        <div className="text-sm text-slate-700 dark:text-slate-200 font-medium">Clue: {entry.hint}</div>
        <div className="flex flex-wrap justify-center gap-1.5 pt-2">
          {scrambled.split('').map((ch, idx) => (
            <button
              key={`${ch}-${idx}`}
              type="button"
              onClick={() => setGuess((g) => g + ch)}
              className="w-10 h-11 rounded-lg bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 hover:border-emerald-500 font-display font-bold text-lg text-slate-900 dark:text-white cursor-pointer"
            >
              {ch}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="w-full flex items-center gap-2">
        <input
          type="text"
          value={guess}
          onChange={(e) => setGuess(e.target.value.toUpperCase())}
          placeholder="Type spelling..."
          className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm font-bold tracking-widest uppercase text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
        />
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
        >
          Spell
        </button>
        <button
          type="button"
          onClick={() => nextWord(lang)}
          className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          Skip
        </button>
      </form>

      <p className="text-xs text-center text-slate-600 dark:text-slate-400">{feedback}</p>
    </div>
  );
};

/* ==================== 8. MULTILINGUAL WORDS CROSS ENGINE (30s CLOCK) ==================== */
export const WordCrossEngine: React.FC<EngineProps> = ({ game, onScore }) => {
  const initialLang = String(game.variantConfig.lang || 'world');
  const [lang, setLang] = useState(initialLang);
  const [puzzle, setPuzzle] = useState(() => pickCrosswordForLanguage(initialLang));
  const [acrossSolved, setAcrossSolved] = useState(false);
  const [downSolved, setDownSolved] = useState(false);
  const [acrossInput, setAcrossInput] = useState('');
  const [downInput, setDownInput] = useState('');
  const [score, setScore] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [statusMsg, setStatusMsg] = useState('Solve both intersecting words before the 30s turn clock!');

  const loadNewPuzzle = useCallback((nextLang: string) => {
    setPuzzle(pickCrosswordForLanguage(nextLang));
    setAcrossSolved(false);
    setDownSolved(false);
    setAcrossInput('');
    setDownInput('');
    setSecondsLeft(30);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          sfx.fail();
          setStatusMsg('30s timeout! Next intersecting Words Cross loaded.');
          loadNewPuzzle(lang);
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lang, loadNewPuzzle]);

  const rows = Math.max(puzzle.across.row + 1, puzzle.down.row + puzzle.down.word.length);
  const cols = Math.max(puzzle.across.col + puzzle.across.word.length, puzzle.down.col + 1);

  const checkWord = (dir: 'across' | 'down', e: React.FormEvent) => {
    e.preventDefault();
    const raw = (dir === 'across' ? acrossInput : downInput).trim().toUpperCase();
    if (!raw) return;
    const target = dir === 'across' ? puzzle.across.word : puzzle.down.word;
    if (raw === target) {
      sfx.win();
      const nextScore = score + 100 + secondsLeft * 2;
      setScore(nextScore);
      onScore(nextScore);
      setSecondsLeft(30);
      const nextAcross = dir === 'across' ? true : acrossSolved;
      const nextDown = dir === 'down' ? true : downSolved;
      setAcrossSolved(nextAcross);
      setDownSolved(nextDown);
      if (nextAcross && nextDown) {
        setStatusMsg(`Crossword "${puzzle.title}" cleared! (+100 bonus)`);
        setTimeout(() => loadNewPuzzle(lang), 900);
      } else {
        setStatusMsg(`${dir.toUpperCase()} word "${target}" unlocked!`);
      }
    } else {
      sfx.fail();
      setStatusMsg(`"${raw}" does not match ${dir.toUpperCase()} (${target.length} letters).`);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 w-full max-w-lg">
      <div className="w-full flex items-center justify-between text-xs font-mono tabular-nums">
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          {puzzle.title} ({puzzle.language}) · Score {score}
        </span>
        <span className={`px-2.5 py-1 rounded-lg font-bold border ${secondsLeft <= 8 ? 'bg-rose-500/15 border-rose-500/40 text-rose-500' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'}`}>
          {secondsLeft}s
        </span>
      </div>

      <div className="flex items-center gap-2 w-full justify-center">
        {(['world', 'nigeria'] as const).map((pack) => (
          <button
            key={pack}
            type="button"
            onClick={() => {
              setLang(pack);
              loadNewPuzzle(pack);
              setStatusMsg(`Switched Words Cross pack to ${pack === 'nigeria' ? 'Nigerian Languages' : 'World Mix'}.`);
            }}
            className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
              lang === pack
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {pack === 'nigeria' ? 'Nigeria Mix (Yoruba/Igbo/Hausa/Pidgin)' : 'World Languages Mix'}
          </button>
        ))}
      </div>

      <div className="grid gap-1.5 p-3 rounded-xl bg-slate-900 border border-slate-700" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: rows * cols }, (_, idx) => {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const onAcross = r === puzzle.across.row && c >= puzzle.across.col && c < puzzle.across.col + puzzle.across.word.length;
          const onDown = c === puzzle.down.col && r >= puzzle.down.row && r < puzzle.down.row + puzzle.down.word.length;
          if (!onAcross && !onDown) {
            return <div key={idx} className="w-9 h-9 sm:w-10 sm:h-10" />;
          }
          const ch = onAcross
            ? puzzle.across.word[c - puzzle.across.col]
            : puzzle.down.word[r - puzzle.down.row];
          const revealed = (onAcross && acrossSolved) || (onDown && downSolved);
          const isIntersection = onAcross && onDown;
          return (
            <div
              key={idx}
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-lg border-2 font-display font-bold text-base flex items-center justify-center ${
                revealed
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : isIntersection
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-slate-800 border-slate-600 text-slate-300'
              }`}
            >
              {revealed ? ch : isIntersection ? '✦' : '·'}
            </div>
          );
        })}
      </div>

      <div className="w-full space-y-2.5">
        <form onSubmit={(e) => checkWord('across', e)} className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="flex-1 text-xs text-slate-700 dark:text-slate-200">
            <strong className="text-emerald-600 dark:text-emerald-400">ACROSS:</strong> {puzzle.across.clue}
          </div>
          {!acrossSolved ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={acrossInput}
                onChange={(e) => setAcrossInput(e.target.value.toUpperCase())}
                placeholder="Across..."
                className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs uppercase text-slate-900 dark:text-white"
              />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                Check
              </button>
            </div>
          ) : (
            <span className="text-xs font-bold text-emerald-500">SOLVED ({puzzle.across.word})</span>
          )}
        </form>

        <form onSubmit={(e) => checkWord('down', e)} className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="flex-1 text-xs text-slate-700 dark:text-slate-200">
            <strong className="text-indigo-500">DOWN:</strong> {puzzle.down.clue}
          </div>
          {!downSolved ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={downInput}
                onChange={(e) => setDownInput(e.target.value.toUpperCase())}
                placeholder="Down..."
                className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs uppercase text-slate-900 dark:text-white"
              />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer">
                Check
              </button>
            </div>
          ) : (
            <span className="text-xs font-bold text-emerald-500">SOLVED ({puzzle.down.word})</span>
          )}
        </form>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-400 text-center">{statusMsg}</p>
    </div>
  );
};

