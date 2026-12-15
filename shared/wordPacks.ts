export interface WordEntry {
  word: string;
  hint: string;
  language: string;
}

export interface LanguageOption {
  id: string;
  label: string;
  region: string;
}

export const WORLD_LANGUAGES: LanguageOption[] = [
  { id: 'world', label: 'All Languages (World Mix)', region: 'Global' },
  { id: 'yoruba', label: 'Yoruba', region: 'Nigeria' },
  { id: 'igbo', label: 'Igbo', region: 'Nigeria' },
  { id: 'hausa', label: 'Hausa', region: 'Nigeria' },
  { id: 'pidgin', label: 'Nigerian Pidgin', region: 'Nigeria' },
  { id: 'english', label: 'English', region: 'Global' },
  { id: 'french', label: 'French', region: 'Europe / Africa' },
  { id: 'spanish', label: 'Spanish', region: 'Americas / Europe' },
  { id: 'swahili', label: 'Swahili', region: 'East Africa' },
  { id: 'arabic', label: 'Arabic (Romanized)', region: 'MENA' },
  { id: 'portuguese', label: 'Portuguese', region: 'Lusophone' },
  { id: 'japanese', label: 'Japanese (Romaji)', region: 'East Asia' },
  { id: 'hindi', label: 'Hindi (Romanized)', region: 'South Asia' },
  { id: 'german', label: 'German', region: 'Europe' },
];

export const MULTILINGUAL_WORD_BANK: Record<string, WordEntry[]> = {
  yoruba: [
    { word: 'ALAFIA', hint: 'Peace and good health', language: 'Yoruba (Nigeria)' },
    { word: 'IMOLE', hint: 'Bright light / illumination', language: 'Yoruba (Nigeria)' },
    { word: 'AGBARA', hint: 'Power / strength', language: 'Yoruba (Nigeria)' },
    { word: 'OUNJE', hint: 'Food / meal', language: 'Yoruba (Nigeria)' },
    { word: 'OLUWA', hint: 'Lord / Sovereign', language: 'Yoruba (Nigeria)' },
    { word: 'OMODE', hint: 'Young child', language: 'Yoruba (Nigeria)' },
    { word: 'ADURA', hint: 'Prayer / blessing', language: 'Yoruba (Nigeria)' },
    { word: 'ISINMI', hint: 'Rest / holiday', language: 'Yoruba (Nigeria)' },
    { word: 'ABULE', hint: 'Village / settlement', language: 'Yoruba (Nigeria)' },
    { word: 'IRETI', hint: 'Hope / expectation', language: 'Yoruba (Nigeria)' },
    { word: 'AMALA', hint: 'Classic Yoruba yam flour meal', language: 'Yoruba (Nigeria)' },
    { word: 'ORIKI', hint: 'Praise poetry / lineage name', language: 'Yoruba (Nigeria)' },
  ],
  igbo: [
    { word: 'CHUKWU', hint: 'Supreme God / Creator', language: 'Igbo (Nigeria)' },
    { word: 'MMIRI', hint: 'Water', language: 'Igbo (Nigeria)' },
    { word: 'AKWUKWO', hint: 'Book / paper / leaf', language: 'Igbo (Nigeria)' },
    { word: 'MMADU', hint: 'Human being / person', language: 'Igbo (Nigeria)' },
    { word: 'OMALICHA', hint: 'Beautiful / lovely one', language: 'Igbo (Nigeria)' },
    { word: 'AMARA', hint: 'Grace / favor', language: 'Igbo (Nigeria)' },
    { word: 'AKUKO', hint: 'Story / history', language: 'Igbo (Nigeria)' },
    { word: 'IHUNANYA', hint: 'Love / affection', language: 'Igbo (Nigeria)' },
    { word: 'OTUTO', hint: 'Praise / honor', language: 'Igbo (Nigeria)' },
    { word: 'UGWU', hint: 'Mountain / dignity', language: 'Igbo (Nigeria)' },
    { word: 'OFU', hint: 'One / unity', language: 'Igbo (Nigeria)' },
    { word: 'NDIDI', hint: 'Patience / endurance', language: 'Igbo (Nigeria)' },
  ],
  hausa: [
    { word: 'LAFIYA', hint: 'Health / peace / fine', language: 'Hausa (Nigeria)' },
    { word: 'NAGODE', hint: 'Thank you', language: 'Hausa (Nigeria)' },
    { word: 'ABINCI', hint: 'Food / dish', language: 'Hausa (Nigeria)' },
    { word: 'SARKI', hint: 'King / Emir / Ruler', language: 'Hausa (Nigeria)' },
    { word: 'DUNIYA', hint: 'The world / universe', language: 'Hausa (Nigeria)' },
    { word: 'KASUWA', hint: 'Market / trading hub', language: 'Hausa (Nigeria)' },
    { word: 'LABARI', hint: 'News / story', language: 'Hausa (Nigeria)' },
    { word: 'ABOKI', hint: 'Close friend', language: 'Hausa (Nigeria)' },
    { word: 'AMANA', hint: 'Trust / honesty', language: 'Hausa (Nigeria)' },
    { word: 'RUWA', hint: 'Water', language: 'Hausa (Nigeria)' },
    { word: 'GIDA', hint: 'Home / compound', language: 'Hausa (Nigeria)' },
    { word: 'ZAKI', hint: 'Lion / strength', language: 'Hausa (Nigeria)' },
  ],
  pidgin: [
    { word: 'WAHALA', hint: 'Trouble / stress / hustle', language: 'Nigerian Pidgin' },
    { word: 'SABI', hint: 'To know / understand well', language: 'Nigerian Pidgin' },
    { word: 'JAPA', hint: 'Escape quickly / relocate', language: 'Nigerian Pidgin' },
    { word: 'PALAVA', hint: 'Argument / heated drama', language: 'Nigerian Pidgin' },
    { word: 'JOLLOF', hint: 'Famous smoky party rice', language: 'Nigerian Pidgin' },
    { word: 'KASALA', hint: 'Big unexpected commotion', language: 'Nigerian Pidgin' },
    { word: 'GIST', hint: 'Chat / juicy story', language: 'Nigerian Pidgin' },
    { word: 'CHOP', hint: 'Eat food / enjoy', language: 'Nigerian Pidgin' },
    { word: 'WAKA', hint: 'Walk / travel / movement', language: 'Nigerian Pidgin' },
    { word: 'SUYA', hint: 'Spicy roasted skewer beef', language: 'Nigerian Pidgin' },
    { word: 'GBEGE', hint: 'Serious trouble', language: 'Nigerian Pidgin' },
    { word: 'TORI', hint: 'Story / update', language: 'Nigerian Pidgin' },
  ],
  english: [
    { word: 'CHAMPION', hint: 'Winner of a tournament', language: 'English' },
    { word: 'SPELLING', hint: 'Forming words correctly with letters', language: 'English' },
    { word: 'GALAXY', hint: 'Vast system of stars and planets', language: 'English' },
    { word: 'THUNDER', hint: 'Booming sound after lightning', language: 'English' },
    { word: 'HORIZON', hint: 'Line where sky meets Earth', language: 'English' },
    { word: 'VICTORY', hint: 'Winning a match or challenge', language: 'English' },
    { word: 'DIAMOND', hint: 'Hardest natural gemstone', language: 'English' },
    { word: 'LANTERN', hint: 'Portable enclosed lamp', language: 'English' },
    { word: 'STRIKER', hint: 'Goal-scoring football forward', language: 'English' },
    { word: 'CASINO', hint: 'Dice and chip gaming hall', language: 'English' },
  ],
  french: [
    { word: 'BONJOUR', hint: 'Hello / Good day', language: 'French' },
    { word: 'LUMIERE', hint: 'Light / brightness', language: 'French' },
    { word: 'SOLEIL', hint: 'The sun', language: 'French' },
    { word: 'ETOILE', hint: 'Star in the sky', language: 'French' },
    { word: 'MAISON', hint: 'House / home', language: 'French' },
    { word: 'MUSIQUE', hint: 'Music / melody', language: 'French' },
    { word: 'LIBERTE', hint: 'Freedom', language: 'French' },
    { word: 'FROMAGE', hint: 'Cheese', language: 'French' },
  ],
  spanish: [
    { word: 'AMIGO', hint: 'Friend', language: 'Spanish' },
    { word: 'CORAZON', hint: 'Heart', language: 'Spanish' },
    { word: 'ESTRELLA', hint: 'Star', language: 'Spanish' },
    { word: 'MUNDO', hint: 'World', language: 'Spanish' },
    { word: 'FIESTA', hint: 'Celebration / party', language: 'Spanish' },
    { word: 'ALEGRIA', hint: 'Joy / happiness', language: 'Spanish' },
    { word: 'TIEMPO', hint: 'Time / weather', language: 'Spanish' },
    { word: 'FUERZA', hint: 'Strength / force', language: 'Spanish' },
  ],
  swahili: [
    { word: 'JAMBO', hint: 'Hello / greeting', language: 'Swahili' },
    { word: 'ASANTE', hint: 'Thank you', language: 'Swahili' },
    { word: 'RAFIKI', hint: 'Friend', language: 'Swahili' },
    { word: 'SIMBA', hint: 'Lion', language: 'Swahili' },
    { word: 'UPENDO', hint: 'Love', language: 'Swahili' },
    { word: 'AMANI', hint: 'Peace', language: 'Swahili' },
    { word: 'SAFARI', hint: 'Journey / expedition', language: 'Swahili' },
    { word: 'NYUMBA', hint: 'House', language: 'Swahili' },
  ],
  arabic: [
    { word: 'SALAM', hint: 'Peace', language: 'Arabic' },
    { word: 'SHUKRAN', hint: 'Thank you', language: 'Arabic' },
    { word: 'HABIBI', hint: 'My dear / beloved friend', language: 'Arabic' },
    { word: 'MARHABA', hint: 'Welcome / hello', language: 'Arabic' },
    { word: 'KAREEM', hint: 'Generous / noble', language: 'Arabic' },
    { word: 'DUNYA', hint: 'The earthly world', language: 'Arabic' },
    { word: 'SABAH', hint: 'Morning', language: 'Arabic' },
    { word: 'NOOR', hint: 'Divine light', language: 'Arabic' },
  ],
  portuguese: [
    { word: 'OBRIGADO', hint: 'Thank you', language: 'Portuguese' },
    { word: 'SAUDADE', hint: 'Deep longing / nostalgia', language: 'Portuguese' },
    { word: 'ALEGRIA', hint: 'Joy / cheer', language: 'Portuguese' },
    { word: 'CORACAO', hint: 'Heart', language: 'Portuguese' },
    { word: 'PRAIA', hint: 'Beach / coast', language: 'Portuguese' },
    { word: 'MUNDO', hint: 'World', language: 'Portuguese' },
  ],
  japanese: [
    { word: 'SAKURA', hint: 'Cherry blossom', language: 'Japanese' },
    { word: 'ARIGATO', hint: 'Thank you', language: 'Japanese' },
    { word: 'KAWAII', hint: 'Cute / charming', language: 'Japanese' },
    { word: 'HIKARI', hint: 'Light / radiance', language: 'Japanese' },
    { word: 'KOKORO', hint: 'Heart / spirit', language: 'Japanese' },
    { word: 'TSUKI', hint: 'Moon', language: 'Japanese' },
    { word: 'GENKI', hint: 'Healthy / energetic', language: 'Japanese' },
  ],
  hindi: [
    { word: 'NAMASTE', hint: 'Respectful greeting', language: 'Hindi' },
    { word: 'SHANTI', hint: 'Inner peace', language: 'Hindi' },
    { word: 'KHUSHI', hint: 'Happiness', language: 'Hindi' },
    { word: 'SAPNA', hint: 'Dream', language: 'Hindi' },
    { word: 'SURAJ', hint: 'The Sun', language: 'Hindi' },
    { word: 'DOST', hint: 'Friend', language: 'Hindi' },
  ],
  german: [
    { word: 'DANKE', hint: 'Thank you', language: 'German' },
    { word: 'FREUND', hint: 'Friend', language: 'German' },
    { word: 'SONNE', hint: 'Sun', language: 'German' },
    { word: 'TRAUM', hint: 'Dream', language: 'German' },
    { word: 'MUSIK', hint: 'Music', language: 'German' },
    { word: 'STERN', hint: 'Star', language: 'German' },
  ],
};

export function getWordsForLanguage(langId: string): WordEntry[] {
  const clean = langId.trim().toLowerCase();
  if (!clean || clean === 'world' || clean === 'all') {
    return Object.values(MULTILINGUAL_WORD_BANK).flat();
  }
  if (clean === 'nigeria' || clean === 'nigerian' || clean === 'naija') {
    return [
      ...MULTILINGUAL_WORD_BANK.yoruba,
      ...MULTILINGUAL_WORD_BANK.igbo,
      ...MULTILINGUAL_WORD_BANK.hausa,
      ...MULTILINGUAL_WORD_BANK.pidgin,
    ];
  }
  return MULTILINGUAL_WORD_BANK[clean] || Object.values(MULTILINGUAL_WORD_BANK).flat();
}

export interface CrosswordPuzzle {
  title: string;
  language: string;
  across: { word: string; clue: string; row: number; col: number };
  down: { word: string; clue: string; row: number; col: number };
}

export const CROSSWORD_PUZZLES: Record<string, CrosswordPuzzle[]> = {
  world: [
    {
      title: 'Naija Peace & Wisdom',
      language: 'Yoruba & Pidgin (Nigeria)',
      across: { word: 'ALAFIA', clue: 'Yoruba word for peace & health (6)', row: 1, col: 0 },
      down: { word: 'WAHALA', clue: 'Nigerian Pidgin word for trouble/stress (6)', row: 0, col: 2 },
    },
    {
      title: 'Igbo & Hausa Heritage',
      language: 'Igbo & Hausa (Nigeria)',
      across: { word: 'LAFIYA', clue: 'Hausa greeting meaning fine/health (6)', row: 2, col: 0 },
      down: { word: 'AMARA', clue: 'Igbo word for grace & favor (5)', row: 0, col: 1 },
    },
    {
      title: 'Global Greetings',
      language: 'Swahili & Arabic',
      across: { word: 'ASANTE', clue: 'Swahili word for thank you (6)', row: 1, col: 0 },
      down: { word: 'SALAM', clue: 'Arabic word for peace (5)', row: 0, col: 1 },
    },
    {
      title: 'World Lights',
      language: 'French & Japanese',
      across: { word: 'SOLEIL', clue: 'French word for the sun (6)', row: 2, col: 0 },
      down: { word: 'SAKURA', clue: 'Japanese cherry blossom (6)', row: 1, col: 0 },
    },
    {
      title: 'Arcade Arena',
      language: 'English',
      across: { word: 'STRIKER', clue: 'Football goal scorer (7)', row: 1, col: 0 },
      down: { word: 'CASINO', clue: 'Dice & chip hall (6)', row: 0, col: 3 },
    },
  ],
  nigeria: [
    {
      title: 'Naija Vibes Cross',
      language: 'Yoruba & Pidgin (Nigeria)',
      across: { word: 'ALAFIA', clue: 'Yoruba: Peace & well-being (6)', row: 1, col: 0 },
      down: { word: 'WAHALA', clue: 'Pidgin: Trouble or hustle (6)', row: 0, col: 2 },
    },
    {
      title: 'Igbo & Hausa Cross',
      language: 'Igbo & Hausa (Nigeria)',
      across: { word: 'LAFIYA', clue: 'Hausa: Health & peace (6)', row: 2, col: 0 },
      down: { word: 'AMARA', clue: 'Igbo: Grace & favor (5)', row: 0, col: 1 },
    },
    {
      title: 'Lagos Kitchen Cross',
      language: 'Yoruba & Pidgin (Nigeria)',
      across: { word: 'JOLLOF', clue: 'Iconic smoky party rice (6)', row: 1, col: 0 },
      down: { word: 'OUNJE', clue: 'Yoruba word for food (5)', row: 1, col: 1 },
    },
  ],
};

export function pickCrosswordForLanguage(lang: string): CrosswordPuzzle {
  const clean = lang.trim().toLowerCase();
  if (clean === 'nigeria' || clean === 'yoruba' || clean === 'igbo' || clean === 'hausa' || clean === 'pidgin') {
    const bank = CROSSWORD_PUZZLES.nigeria;
    return bank[Math.floor(Math.random() * bank.length)];
  }
  const bank = CROSSWORD_PUZZLES.world;
  return bank[Math.floor(Math.random() * bank.length)];
}
