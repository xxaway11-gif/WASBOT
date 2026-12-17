/*
 * server/rpgPlugin.ts — RPG World for WASBOT.io (ported from Levanter rpg.js)
 * ---------------------------------------------------------------------------
 * .rpg [menu|profile|hunt|daily|story|fight|heal|shop|buy|upgrade|gamble|attack|lb|help]
 *
 * Storage : <WASBOT data root>/rpg.json + /mnt/data/rpg.json (backup, written on every save)
 * Memory  : globalThis.rpg = loadDB() (saveDB writes both files and refreshes globalThis.rpg)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { WAMessage, WASocket } from '@whiskeysockets/baileys';
import type { RpgSceneKind, RpgViewMode, RpgVisualScene } from './rpgBoardRenderer.ts';

// ═══════════════════════════════ PATHS ═══════════════════════════════
const customAuthDir = (process.env.WA_AUTH_DIR || '').trim();
const isProdOrRender = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
const dataRoot = customAuthDir
  ? path.dirname(path.resolve(customAuthDir))
  : isProdOrRender
    ? path.join(process.cwd(), '.wasbot-data')
    : path.join(os.tmpdir(), 'wasbot-data');

const DB_PATH = path.join(dataRoot, 'rpg.json');
const BACKUP_PATH =
  isProdOrRender || fs.existsSync('/mnt/data')
    ? '/mnt/data/rpg.json'
    : path.join(dataRoot, 'rpg.bak.json');
const LEGACY_LEVANTER_DB_PATH = path.join(process.cwd(), 'lib', 'db', 'rpg.json');

// ═══════════════════════════════ CONFIG ══════════════════════════════
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MONEY_CAP = 1e15;
const XP_CAP = 1e12;
const BOSS_CAP = 1e6;
const UPG_CAP = 1e6;
const TIME_CAP = 8.64e15;
const DB_VERSION = 3; // v2 = quests/titles/boss-hp rebalance (v1 files are backed up as *.pre-v2.bak before migrating)
const BOSS_VER = 3; // saved boss HP from before the x3 HP buff is scaled once

type ButtonMode = 'native' | 'list' | 'buttons' | 'off';

const CFG = {
  baseHp: 100, // Lv1 max HP
  hpPerLevel: 10, // +max HP per level
  baseHit: 10, // fight dmg = ATK + 10 + petDmg
  xpStep: 50, // XP needed to reach Lv L = 50 * L * (L-1)
  flood: 1000, // ms between commands per player
  hunt: { cdMin: 10 * SEC, cdMax: 60 * SEC, min: 5, max: 15, dailyLimit: 150, xpMin: 5, xpMax: 10 },
  daily: { reward: 150, cd: DAY },
  fight: { cdMin: 10, cdMax: 60, winXp: 40, winXpPerBoss: 10 }, // cooldown seconds (random 10-60s)
  bossHpMult: 2, // boss HP = base x this (was 3, nerfed)
  bossDmgMult: 0.8, // boss damage = base x this (nerfed)
  heal: { fee: 50 }, // money < fee = free heal, otherwise costs fee
  pet: { crit: 0.2, guardPerTier: 0.03, guardMax: 0.3 }, // pets strike every fight; crit = double bite; guard = block half a hit
  bank: { rate: 0.05, lock: DAY, maxDays: 7, min: 100, maxDeposit: 500000 }, // 5%/day simple interest, 24h lock
  lottery: { ticket: 100, every: DAY, bonus: 0.1 }, // everyone pays $100, one winner takes the pot +10%
  cf: { min: 10, max: 100000, ttl: 2 * MIN, cd: 20 * SEC },
  trade: { ttl: 5 * MIN },
  bounty: { min: 100, max: 1000000, ttl: 3 * DAY, window: 7 * DAY, maxEntries: 10 },
  golden: { chance: 0.01, window: 30 * SEC, reward: 500 },
  deals: { count: 4 },
  buttons: { mode: 'off' as ButtonMode }, // 'native' | 'list' | 'buttons' | 'off' — switch live with .rpg buttonmode <mode> (owner only)
  upgrade: { base: 500, step: 300, atk: 5, def: 3, hp: 10 }, // each upgrade: +5 ATK +3 DEF +10 max HP
  gamble: { min: 10, max: 5000, cd: 2 * MIN, winMult: 1.8 },
  attack: {
    minMoney: 50,
    pct: 0.05,
    minChance: 0.05,
    maxChance: 0.95,
    powerExp: 2,
    targetCdMin: 10 * MIN,
    targetCdMax: 20 * MIN,
    shieldMin: HOUR,
    shieldMax: 5 * HOUR,
  },
};

// ═══════════════════════════════ TYPES ═══════════════════════════════
export interface RpgBounty {
  by: string;
  amt: number;
  exp: number;
}

export interface RpgPlayer {
  id: string;
  jid: string;
  name: string;
  created: number;
  money: number;
  xp: number;
  boss: number;
  bossHp: number;
  bv: number;
  fights: number;
  dailies: number;
  qd: Record<string, number>;
  cards: Record<number, number>;
  bank: { principal: number; since: number };
  gPlays: number;
  gWon: number;
  gLost: number;
  robbedBy: Record<string, number>;
  bounty: RpgBounty[];
  notices: string[];
  dealBuys: { day: string; ids: string[] };
  buffHunt: number;
  hp: number;
  upgrades: number;
  owned: string[];
  pet: string | null;
  hunts: number;
  huntsToday: number;
  huntStart: number;
  shield: number;
  cd: Record<string, number>;
  atkCd: Record<string, number>;
  gWins: number;
  aWins: number;
  ach: string[];
  title: string | null;
  viewMode?: RpgViewMode;
  [extra: string]: unknown;
}

export interface RpgLottery {
  endsAt: number;
  entries: string[];
  pot: number;
  last: {
    key: string;
    name: string;
    prize: number;
    n: number;
    t: number;
  } | null;
}

export interface RpgDeals {
  day: string;
  left: Record<string, number>;
}

export interface RpgDb {
  _meta: {
    version: number;
    rev: number;
    created: number;
    updated: number;
    buttonMode?: ButtonMode;
  };
  players: Record<string, RpgPlayer>;
  lottery?: RpgLottery | null;
  deals?: RpgDeals | null;
}

export interface RpgMessageContext {
  jid: string;
  participant: string;
  sender: string;
  pushName: string;
  fromMe: boolean;
  prefix: string;
  mention: string[];
  mentionedJid: string[];
  reply_message?: {
    jid?: string;
    sender?: string;
    participant?: string;
  } | null;
}

export interface RpgResult {
  body: string;
  mentions?: string[];
  noFooter?: boolean;
  buttons?: boolean;
  visual?: RpgVisualScene;
}

export interface RpgContext {
  m: RpgMessageContext;
  key: string;
  t: number;
  db: RpgDb;
  dirty: boolean;
  P: string;
  p: RpgPlayer;
}

export interface RpgExecInput {
  chatJid: string;
  senderJid: string;
  pushName?: string | null;
  fromMe?: boolean;
  prefix?: string;
  match?: string;
  mentionedJids?: string[];
  replyParticipant?: string | null;
}

declare global {
  // eslint-disable-next-line no-var
  var rpg: RpgDb | undefined;
}

// ═══════════════════════════════ DATA ════════════════════════════════
const BOSSES = [
  { hp: 50, dmg: 5, reward: 30, name: 'Slime' },
  { hp: 80, dmg: 8, reward: 35, name: 'Goblin' },
  { hp: 120, dmg: 12, reward: 40, name: 'Wolf' },
  { hp: 200, dmg: 18, reward: 50, name: 'Orc' },
  { hp: 300, dmg: 25, reward: 60, name: 'Troll' },
  { hp: 500, dmg: 35, reward: 80, name: 'Ogre' },
  { hp: 750, dmg: 45, reward: 100, name: 'Dragon Whelp' },
  { hp: 1000, dmg: 55, reward: 130, name: 'Dragon' },
  { hp: 1500, dmg: 70, reward: 170, name: 'Demon' },
  { hp: 2000, dmg: 90, reward: 220, name: 'Demon Lord' },
];
const BOSS_ICONS = ['🟢', '👺', '🐺', '👹', '🗿', '🦍', '🐲', '🐉', '😈', '👿'];
const ENDLESS = ['Abyss Lord', 'Void Titan', 'Chaos Wyrm', 'Elder Horror', 'Star Devourer', 'Doom Colossus'];

function getBoss(n: number) {
  const idx = Math.max(1, Math.floor(Number(n)) || 1);
  if (idx <= 10) {
    return {
      ...BOSSES[idx - 1],
      hp: BOSSES[idx - 1].hp * CFG.bossHpMult,
      dmg: Math.max(1, Math.round(BOSSES[idx - 1].dmg * CFG.bossDmgMult)),
      n: idx,
      icon: BOSS_ICONS[idx - 1],
    };
  }
  const k = idx - 10;
  const last = BOSSES[9];
  return {
    n: idx,
    icon: '☠️',
    name: `${ENDLESS[(k - 1) % ENDLESS.length]} #${idx}`,
    hp: (last.hp + 250 * k) * CFG.bossHpMult,
    dmg: Math.max(1, Math.round((last.dmg + 3 * k) * CFG.bossDmgMult)),
    reward: last.reward + 10 * k,
  };
}

// weapons: one-time purchase each, ATK stacks
const WEAPONS = [
  { id: 'stick', name: 'Stick', icon: '🪵', price: 100, atk: 5 },
  { id: 'sword', name: 'Sword', icon: '🗡️', price: 500, atk: 15 },
  { id: 'excalibur', name: 'Excalibur', icon: '⚔️', price: 5000, atk: 80 },
  { id: 'flamebrand', name: 'Flamebrand', icon: '🔥', price: 10000, atk: 130 },
  { id: 'thunderfang', name: 'Thunderfang', icon: '⚡', price: 20000, atk: 220 },
  { id: 'voidreaper', name: 'Voidreaper', icon: '🌀', price: 35000, atk: 340 },
  { id: 'godblade', name: 'Godblade', icon: '🔱', price: 50000, atk: 500 },
  { id: 'dragonslayer', name: 'Dragonslayer', icon: '🐉', price: 100000, atk: 800 },
  { id: 'starfall', name: 'Starfall', icon: '☄️', price: 250000, atk: 1300 },
  { id: 'eclipse', name: 'Eclipse', icon: '🌑', price: 600000, atk: 2100 },
  { id: 'worldender', name: 'Worldender', icon: '🌍', price: 1500000, atk: 3500 },
  { id: 'omnislayer', name: 'Omnislayer', icon: '♾️', price: 5000000, atk: 6000 },
];

// pets: one active pet, buy a higher tier to replace it. bonus = $/hunt, dmg = fight dmg
const PETS = [
  { id: 'chick', name: 'Chick', icon: '🐥', price: 1000, bonus: 2, dmg: 1 },
  { id: 'wolf', name: 'Wolf', icon: '🐺', price: 5000, bonus: 5, dmg: 5 },
  { id: 'fox', name: 'Fox', icon: '🦊', price: 15000, bonus: 8, dmg: 10 },
  { id: 'panther', name: 'Panther', icon: '🐆', price: 40000, bonus: 12, dmg: 18 },
  { id: 'bear', name: 'Bear', icon: '🐻', price: 100000, bonus: 18, dmg: 30 },
  { id: 'griffin', name: 'Griffin', icon: '🦅', price: 200000, bonus: 25, dmg: 45 },
  { id: 'phoenix', name: 'Phoenix', icon: '🔥', price: 350000, bonus: 32, dmg: 60 },
  { id: 'unicorn', name: 'Unicorn', icon: '🦄', price: 600000, bonus: 40, dmg: 80 },
  { id: 'dragon', name: 'Dragon', icon: '🐉', price: 1000000, bonus: 50, dmg: 100 },
  { id: 'god', name: 'Godbeast', icon: '👑', price: 10000000, bonus: 100, dmg: 300 },
];

const tierOf = (p: RpgPlayer) => PETS.findIndex((x) => x.id === p.pet) + 1;
const slug = (x: string) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');

function roman(n: number): string {
  let r = '';
  let rem = n;
  for (const [v, c] of [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ] as const) {
    while (rem >= v) {
      r += c;
      rem -= v;
    }
  }
  return r;
}

const ACH_KEYS: Record<string, (p: RpgPlayer) => number> = {
  b: (p) => p.boss - 1,
  h: (p) => p.hunts,
  l: (p) => levelOf(p.xp),
  m: (p) => p.money,
  g: (p) => p.gWins,
  a: (p) => p.aWins,
  u: (p) => p.upgrades,
  w: (p) => p.owned.length,
  t: tierOf,
  f: (p) => p.fights,
  d: (p) => p.dailies,
};

type AchRow = [string, string, string, string, keyof typeof ACH_KEYS, number, number, string, string?];

const ACH_ROWS: AchRow[] = [
  ['first_blood', '🩸', 'First Blood', 'Defeat a boss', 'b', 1, 50, 'Blooded'],
  ['slayer5', '🗡️', 'Boss Slayer', 'Defeat 5 bosses', 'b', 5, 250, 'Monster Hunter'],
  ['b8', '🐲', 'Dragonbane', 'Defeat 8 bosses', 'b', 8, 600, 'Dragonbane'],
  ['demon_lord', '👿', 'Demon Lord Down', 'Defeat 10 bosses', 'b', 10, 1500, 'Demon Slayer'],
  ['b15', '⚔️', 'Warlord', 'Defeat 15 bosses', 'b', 15, 3000, 'Warlord'],
  ['b20', '🛡️', 'Champion', 'Defeat 20 bosses', 'b', 20, 6000, 'Champion'],
  ['endless', '☠️', 'Endless', 'Defeat 25 bosses', 'b', 25, 10000, 'Endless Conqueror', 'conqueror'],
  ['b40', '🌋', 'Titan Breaker', 'Defeat 40 bosses', 'b', 40, 20000, 'Titan Breaker'],
  ['b50', '👑', 'Boss King', 'Defeat 50 bosses', 'b', 50, 35000, 'Boss King'],
  ['b75', '🌌', 'Void Walker', 'Defeat 75 bosses', 'b', 75, 60000, 'Void Walker'],
  ['b100', '💀', 'Centurion', 'Defeat 100 bosses', 'b', 100, 100000, 'Centurion'],
  ['b250', '🔥', 'Apocalypse', 'Defeat 250 bosses', 'b', 250, 250000, 'Apocalypse'],
  ['b500', '⭐', 'Immortal', 'Defeat 500 bosses', 'b', 500, 600000, 'Immortal'],
  ['b1000', '🏆', 'Boss Eternal', 'Defeat 1,000 bosses', 'b', 1000, 2000000, 'Eternal Slayer'],
  ['hunter1', '🏹', 'Hunter I', 'Complete 10 hunts', 'h', 10, 50, 'Rookie Hunter'],
  ['hunter2', '🏹', 'Hunter II', 'Complete 100 hunts', 'h', 100, 300, 'Hunter'],
  ['h500', '🐾', 'Tracker', 'Complete 500 hunts', 'h', 500, 1000, 'Tracker'],
  ['hunter3', '🎯', 'Hunter III', 'Complete 1,000 hunts', 'h', 1000, 2000, 'Master Hunter'],
  ['h2500', '🦁', 'Apex Predator', 'Complete 2,500 hunts', 'h', 2500, 6000, 'Apex Predator'],
  ['h5000', '🐺', 'Beast Master', 'Complete 5,000 hunts', 'h', 5000, 15000, 'Beast Master'],
  ['h10000', '🌲', 'Wild Legend', 'Complete 10,000 hunts', 'h', 10000, 40000, 'Wild Legend'],
  ['lv5', '🎖️', 'Rising Star', 'Reach Lv 5', 'l', 5, 100, 'Rising Star'],
  ['lv10', '🎖️', 'Veteran', 'Reach Lv 10', 'l', 10, 500, 'Veteran'],
  ['lv15', '🏅', 'Elite', 'Reach Lv 15', 'l', 15, 1000, 'Elite'],
  ['lv25', '🌟', 'Legend', 'Reach Lv 25', 'l', 25, 3000, 'Legend'],
  ['lv40', '💫', 'Mythic', 'Reach Lv 40', 'l', 40, 10000, 'Mythic'],
  ['lv50', '✨', 'Ascended', 'Reach Lv 50', 'l', 50, 20000, 'Ascended'],
  ['lv75', '🔆', 'Transcendent', 'Reach Lv 75', 'l', 75, 60000, 'Transcendent'],
  ['lv100', '🌠', 'Eternal One', 'Reach Lv 100', 'l', 100, 150000, 'Eternal One'],
  ['armed', '🪵', 'Armed', 'Buy your first weapon', 'w', 1, 50, 'Armed'],
  ['duelist', '🗡️', 'Duelist', 'Own 2 weapons', 'w', 2, 150, 'Duelist'],
  ['knight', '⚔️', 'Knight', 'Own 3 weapons', 'w', 3, 800, 'Knight'],
  ['arsenal', '🔱', 'Arsenal', 'Own 4 weapons', 'w', 4, 5000, 'Weaponmaster'],
  ['armory', '🏛️', 'Armory', 'Own all 12 weapons', 'w', 12, 100000, 'Armory Lord'],
  ['smith5', '🔨', 'Apprentice Smith', 'Upgrade 5 times', 'u', 5, 200, 'Apprentice Smith'],
  ['smith', '🔧', 'Blacksmith', 'Upgrade 10 times', 'u', 10, 500, 'Blacksmith'],
  ['smith25', '⚒️', 'Forgemaster', 'Upgrade 25 times', 'u', 25, 2000, 'Forgemaster'],
  ['smith50', '🛠️', 'Master Smith', 'Upgrade 50 times', 'u', 50, 8000, 'Master Smith'],
  ['smith100', '🔥', 'Legendary Smith', 'Upgrade 100 times', 'u', 100, 30000, 'Legendary Smith'],
  ['tamer', '🐥', 'Tamer', 'Adopt a pet', 't', 1, 100, 'Tamer'],
  ['pet3', '🦊', 'Pack Leader', 'Own the Fox pet or better', 't', 3, 500, 'Pack Leader'],
  ['pet5', '🐻', 'Beastlord', 'Own the Bear pet or better', 't', 5, 3000, 'Beastlord'],
  ['pet7', '🔥', 'Myth Keeper', 'Own the Phoenix pet or better', 't', 7, 10000, 'Myth Keeper'],
  ['dragon_tamer', '🐉', 'Dragon Tamer', 'Own the Dragon pet', 't', 9, 20000, 'Dragon Tamer'],
  ['godbeast', '👑', 'Godbeast Master', 'Own the Godbeast pet', 't', 10, 50000, 'Godlike'],
  ['gambler', '🎰', 'Gambler', 'Win 10 gambles', 'g', 10, 200, 'Gambler'],
  ['g25', '🍀', 'Lucky', 'Win 25 gambles', 'g', 25, 500, 'Lucky'],
  ['high_roller', '🎲', 'High Roller', 'Win 100 gambles', 'g', 100, 2000, 'High Roller'],
  ['g250', '🃏', 'Card Shark', 'Win 250 gambles', 'g', 250, 6000, 'Card Shark'],
  ['g500', '💎', 'Casino King', 'Win 500 gambles', 'g', 500, 15000, 'Casino King'],
  ['g1000', '🎇', 'Jackpot Legend', 'Win 1,000 gambles', 'g', 1000, 40000, 'Jackpot Legend'],
  ['bandit', '🥷', 'Bandit', 'Win a PvP attack', 'a', 1, 100, 'Bandit'],
  ['a5', '🧤', 'Pickpocket', 'Win 5 PvP attacks', 'a', 5, 500, 'Pickpocket'],
  ['outlaw', '🏴‍☠️', 'Outlaw', 'Win 10 PvP attacks', 'a', 10, 1500, 'Outlaw'],
  ['a25', '🗡️', 'Raider', 'Win 25 PvP attacks', 'a', 25, 4000, 'Raider'],
  ['a50', '🕶️', 'Crime Lord', 'Win 50 PvP attacks', 'a', 50, 10000, 'Crime Lord'],
  ['a100', '🌑', 'Shadow Boss', 'Win 100 PvP attacks', 'a', 100, 30000, 'Shadow Boss'],
  ['rich1', '💵', 'Stacked', 'Hold $10,000', 'm', 10000, 500, 'Stacked'],
  ['rich2', '💰', 'Wealthy', 'Hold $100,000', 'm', 100000, 5000, 'Wealthy'],
  ['m500k', '🤑', 'Baron', 'Hold $500,000', 'm', 500000, 15000, 'Baron'],
  ['rich3', '🏦', 'Tycoon', 'Hold $1,000,000', 'm', 1000000, 25000, 'Tycoon'],
  ['m10m', '🏰', 'Magnate', 'Hold $10,000,000', 'm', 10000000, 100000, 'Magnate'],
  ['m100m', '🌆', 'Mogul', 'Hold $100,000,000', 'm', 100000000, 500000, 'Mogul'],
  ['m1b', '💠', 'Billionaire', 'Hold $1,000,000,000', 'm', 1000000000, 2000000, 'Billionaire'],
  ['f100', '🥊', 'Brawler', 'Fight bosses 100 times', 'f', 100, 500, 'Brawler'],
  ['f500', '🛡️', 'Gladiator', 'Fight bosses 500 times', 'f', 500, 3000, 'Gladiator'],
  ['f2000', '⚙️', 'War Machine', 'Fight bosses 2,000 times', 'f', 2000, 15000, 'War Machine'],
  ['d7', '📅', 'Regular', 'Claim daily 7 times', 'd', 7, 200, 'Regular'],
  ['d30', '🗓️', 'Loyal', 'Claim daily 30 times', 'd', 30, 1500, 'Loyal'],
  ['d100', '💯', 'Devoted', 'Claim daily 100 times', 'd', 100, 8000, 'Devoted'],
  ['d365', '🎄', 'Evergreen', 'Claim daily 365 times', 'd', 365, 40000, 'Evergreen'],
];

const ACHS = ACH_ROWS.map(([id, icon, name, desc, key, goal, reward, title, tid]) => ({
  id,
  icon,
  name,
  desc,
  goal,
  reward,
  val: ACH_KEYS[key],
  title,
  tid: tid || slug(title),
}));

const TITLES: Array<{ id: string; icon: string; name: string; ach: string | null }> = [
  { id: 'newbie', icon: '🌱', name: 'Newbie', ach: null },
  ...ACHS.map((a) => ({ id: a.tid, icon: a.icon, name: a.title, ach: a.id })),
];

const titleUnlocked = (p: RpgPlayer, t: { ach: string | null }) => !t.ach || p.ach.includes(t.ach);

interface QuestLine {
  key: string;
  icon: string;
  name: string;
  val: (p: RpgPlayer) => number;
  text: (n: number) => string;
  tiers: Array<[number, number]>;
}

const QL: QuestLine[] = [
  {
    key: 'hunt',
    icon: '🏹',
    name: 'Hunting',
    val: (p) => p.hunts,
    text: (n) => `Complete ${fmt(n)} hunt${n > 1 ? 's' : ''}`,
    tiers: [
      [1, 20], [5, 30], [10, 50], [25, 80], [50, 120], [100, 200], [150, 300], [250, 450],
      [400, 700], [600, 1000], [800, 1400], [1000, 2000], [1500, 3000], [2000, 4500], [3000, 7000], [5000, 12000],
    ],
  },
  {
    key: 'fight',
    icon: '⚔️',
    name: 'Combat',
    val: (p) => p.fights,
    text: (n) => `Fight bosses ${fmt(n)} time${n > 1 ? 's' : ''}`,
    tiers: [
      [1, 20], [5, 30], [10, 50], [25, 90], [50, 150], [100, 300], [200, 500], [350, 800],
      [500, 1200], [750, 1800], [1000, 2800], [1500, 4500], [2500, 8000], [4000, 15000],
    ],
  },
  {
    key: 'boss',
    icon: '👹',
    name: 'Boss Hunt',
    val: (p) => p.boss - 1,
    text: (n) => `Defeat ${fmt(n)} boss${n > 1 ? 'es' : ''}`,
    tiers: [
      [1, 40], [2, 60], [3, 90], [4, 130], [5, 180], [6, 250], [7, 350], [8, 500],
      [9, 700], [10, 1000], [12, 1300], [15, 2000], [20, 3500], [25, 5500], [30, 8000],
      [40, 14000], [50, 22000], [75, 45000], [100, 80000], [200, 200000], [500, 600000], [1000, 2000000],
    ],
  },
  {
    key: 'level',
    icon: '🎖️',
    name: 'Leveling',
    val: (p) => levelOf(p.xp),
    text: (n) => `Reach level ${n}`,
    tiers: [
      [2, 30], [3, 50], [4, 80], [5, 120], [7, 250], [10, 500], [15, 1000], [20, 2000],
      [25, 3500], [30, 5500], [40, 10000], [50, 20000], [75, 50000], [100, 120000],
    ],
  },
  {
    key: 'money',
    icon: '💰',
    name: 'Wealth',
    val: (p) => p.money,
    text: (n) => `Hold $${fmt(n)}`,
    tiers: [
      [100, 20], [500, 50], [1000, 100], [2500, 200], [5000, 350], [10000, 700], [25000, 1500],
      [50000, 3000], [100000, 6000], [250000, 12000], [500000, 25000], [1000000, 50000], [5000000, 150000], [10000000, 400000],
    ],
  },
  {
    key: 'gamble',
    icon: '🎰',
    name: 'Luck',
    val: (p) => p.gWins,
    text: (n) => `Win ${fmt(n)} gamble${n > 1 ? 's' : ''}`,
    tiers: [
      [1, 30], [3, 50], [5, 80], [10, 150], [25, 350], [50, 700], [100, 1500], [250, 4000], [500, 9000], [1000, 20000],
    ],
  },
  {
    key: 'pvp',
    icon: '🥷',
    name: 'Raiding',
    val: (p) => p.aWins,
    text: (n) => `Win ${fmt(n)} PvP attack${n > 1 ? 's' : ''}`,
    tiers: [
      [1, 80], [3, 150], [5, 250], [10, 500], [25, 1200], [50, 2800], [100, 6500], [250, 18000],
    ],
  },
  {
    key: 'forge',
    icon: '🔧',
    name: 'Forging',
    val: (p) => p.upgrades,
    text: (n) => `Upgrade ${fmt(n)} time${n > 1 ? 's' : ''}`,
    tiers: [
      [1, 40], [2, 70], [3, 110], [5, 200], [7, 320], [10, 550], [15, 1000], [20, 1800], [30, 4000], [50, 10000],
    ],
  },
  {
    key: 'daily',
    icon: '🎁',
    name: 'Daily Grind',
    val: (p) => p.dailies,
    text: (n) => `Claim daily ${fmt(n)} time${n > 1 ? 's' : ''}`,
    tiers: [
      [1, 30], [3, 60], [7, 120], [14, 250], [30, 600], [60, 1300], [100, 2500], [200, 6000], [365, 15000],
    ],
  },
];

const QUEST_TOTAL = QL.reduce((n, L) => n + L.tiers.length, 0);

const BTN_SECTIONS = [
  {
    title: '💰 Earn',
    rows: [
      ['hunt', '🏹 Hunt', 'Earn money (10-60s cooldown)'],
      ['daily', '🎁 Daily reward', '+$150 every 24h'],
      ['gamble 100', '🎰 Gamble $100', 'Random win rate'],
      ['gamble 500', '🎰 Gamble $500', 'Random win rate'],
      ['gamble 1000', '🎰 Gamble $1,000', 'Random win rate'],
    ],
  },
  {
    title: '👹 Bosses',
    rows: [
      ['story', '📖 Story', 'Boss HP / DMG / reward'],
      ['fight', '⚔️ Fight', 'Hit the boss (10-60s cooldown)'],
      ['heal', '💖 Heal', 'Free under $50, otherwise $50'],
    ],
  },
  {
    title: '🛒 Shop',
    rows: [
      ['shop', '🛒 Shop', 'Weapons & pets'],
      ['upgrade', '🔧 Upgrade', '+5 ATK +3 DEF +10 HP'],
    ],
  },
  {
    title: '📜 Progress',
    rows: [
      ['profile', '👤 Profile', 'Your stats'],
      ['quests', '📜 Quests', 'Quest board'],
      ['claim', '🎁 Claim quests', 'Collect finished quests'],
      ['achievements', '🏅 Achievements', 'Badges & rewards'],
      ['titles', '🏷️ Titles', 'Unlock & wear titles'],
    ],
  },
  {
    title: '🏆 More',
    rows: [
      ['lb', '🏆 Leaderboard', 'Top 10 richest'],
      ['menu', '📋 Menu', 'Show the menu again'],
      ['help', '❓ Help', 'Rules & limits'],
    ],
  },
];

const QUICK: Record<string, string> = {
  1: 'hunt',
  2: 'fight',
  3: 'heal',
  4: 'daily',
  5: 'story',
  6: 'shop',
  7: 'quests',
  8: 'claim',
  9: 'lb',
  10: 'menu',
};
const QUICK_LINE = (P: string) =>
  `${P}rpg  *1* hunt • *2* fight • *3* heal • *4* daily • *5* story • *6* shop • *7* quests • *8* claim • *9* lb • *10* menu`;
const BTN_ALLOWED = new Set(BTN_SECTIONS.flatMap((x) => x.rows.map((r) => r[0])));

// ---- anime cards (dropped by bosses). tiers: common -> god ----
const CARD_TIERS = [
  { id: 'common', icon: '⚪', name: 'Common', w: 55, k: 0 },
  { id: 'uncommon', icon: '🟢', name: 'Uncommon', w: 25, k: 0.02 },
  { id: 'rare', icon: '🔵', name: 'Rare', w: 12, k: 0.05 },
  { id: 'epic', icon: '🟣', name: 'Epic', w: 5, k: 0.1 },
  { id: 'legendary', icon: '🟡', name: 'Legendary', w: 2, k: 0.2 },
  { id: 'mythic', icon: '🔴', name: 'Mythic', w: 0.8, k: 0.4 },
  { id: 'god', icon: '🌌', name: 'God', w: 0.2, k: 0.8 },
];

const CARD_SRC = [
  ['Konohamaru (Naruto)', 'Usopp (One Piece)', 'Krillin (Dragon Ball)', 'Yamcha (Dragon Ball)', 'Tenten (Naruto)', 'Chopper (One Piece)', 'Armin Arlert (Attack on Titan)', 'Kon (Bleach)', 'Shoyo Hinata (Haikyuu)', 'Inosuke Hashibira (Demon Slayer)', 'Deku (My Hero Academia)', 'Gon Freecss (Hunter x Hunter)'],
  ['Sanji (One Piece)', 'Nami (One Piece)', 'Sakura Haruno (Naruto)', 'Killua Zoldyck (Hunter x Hunter)', 'Zenitsu Agatsuma (Demon Slayer)', 'Ochaco Uraraka (My Hero Academia)', 'Eren Yeager (Attack on Titan)', 'Mikasa Ackerman (Attack on Titan)', 'Edward Elric (Fullmetal Alchemist)', 'Light Yagami (Death Note)', 'L Lawliet (Death Note)', 'Asta (Black Clover)'],
  ['Roronoa Zoro (One Piece)', 'Kakashi Hatake (Naruto)', 'Sasuke Uchiha (Naruto)', 'Tanjiro Kamado (Demon Slayer)', 'Nezuko Kamado (Demon Slayer)', 'Yuji Itadori (Jujutsu Kaisen)', 'Megumi Fushiguro (Jujutsu Kaisen)', 'Shoto Todoroki (My Hero Academia)', 'Katsuki Bakugo (My Hero Academia)', 'Levi Ackerman (Attack on Titan)', 'Spike Spiegel (Cowboy Bebop)', 'Rem (Re:Zero)'],
  ['Naruto Uzumaki (Naruto)', 'Monkey D. Luffy (One Piece)', 'Vegeta (Dragon Ball)', 'Itachi Uchiha (Naruto)', 'Satoru Gojo (Jujutsu Kaisen)', 'Kyojuro Rengoku (Demon Slayer)', 'Erza Scarlet (Fairy Tail)', 'Natsu Dragneel (Fairy Tail)', 'Ichigo Kurosaki (Bleach)', 'Giyu Tomioka (Demon Slayer)'],
  ['Goku (Dragon Ball)', 'Madara Uchiha (Naruto)', 'Ryomen Sukuna (Jujutsu Kaisen)', 'Sosuke Aizen (Bleach)', 'Dio Brando (JoJo)', 'Jotaro Kujo (JoJo)', 'Meruem (Hunter x Hunter)', 'All Might (My Hero Academia)'],
  ['Saitama (One Punch Man)', 'Whitebeard (One Piece)', 'Rimuru Tempest (Slime Isekai)', 'Escanor (Seven Deadly Sins)', 'Ainz Ooal Gown (Overlord)', 'Yhwach (Bleach)'],
  ['Goku Ultra Instinct (Dragon Ball)', 'Zeno (Dragon Ball)', 'Anos Voldigoad (Misfit of Demon King Academy)', 'Giorno Giovanna Requiem (JoJo)'],
];

interface RpgCard {
  id: number;
  name: string;
  tier: number;
}
const CARDS: RpgCard[] = [];
CARD_SRC.forEach((names, tier) => names.forEach((name) => CARDS.push({ id: CARDS.length + 1, name, tier })));

function drawCard(bossN: number, minTier: number): RpgCard {
  const ws = CARD_TIERS.map((T, i) => (i < minTier ? 0 : T.w * (1 + bossN * T.k)));
  let r = rand() * ws.reduce((a, b) => a + b, 0);
  let tier = ws.length - 1;
  for (let i = 0; i < ws.length; i++) {
    if (r < ws[i]) {
      tier = i;
      break;
    }
    r -= ws[i];
  }
  const pool = CARDS.filter((c) => c.tier === tier);
  return pool[randInt(0, pool.length - 1)];
}

const cardLabel = (c: RpgCard) => `${CARD_TIERS[c.tier].icon} *${c.name}* — ${CARD_TIERS[c.tier].name}`;

function giveCard(p: RpgPlayer, c: RpgCard): boolean {
  const had = p.cards[c.id] || 0;
  p.cards[c.id] = Math.min(1e6, had + 1);
  return had === 0;
}

// ---- daily rotating limited shop ----
const DEAL_POOL = [
  { id: 'cardpack', icon: '🃏', name: 'Card Pack', price: 2500, desc: '1 random anime card', stock: [5, 12] },
  { id: 'rarepack', icon: '💎', name: 'Rare Pack', price: 15000, desc: '1 guaranteed Rare+ card', stock: [2, 6] },
  { id: 'tome', icon: '📘', name: 'XP Tome', price: 1500, desc: '+500 XP', stock: [5, 12] },
  { id: 'megatome', icon: '📕', name: 'Mega Tome', price: 12000, desc: '+5,000 XP', stock: [2, 5] },
  { id: 'scroll', icon: '🛡️', name: 'Shield Scroll', price: 3000, desc: '3h PvP shield', stock: [4, 10] },
  { id: 'elixir', icon: '🧪', name: 'Hunter Elixir', price: 2000, desc: 'next 10 hunts pay double', stock: [4, 10] },
] as const;

const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

function seededRand(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rollDeals(day: string): RpgDeals {
  const r = seededRand(`deals:${day}`);
  const pool = DEAL_POOL.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const left: Record<string, number> = {};
  for (const d of pool.slice(0, CFG.deals.count)) {
    left[d.id] = d.stock[0] + Math.floor(r() * (d.stock[1] - d.stock[0] + 1));
  }
  return { day, left };
}

const PREY: Array<[string, string]> = [
  ['🐗', 'Wild Boar'],
  ['🦌', 'Stag'],
  ['🐇', 'Giant Hare'],
  ['🦊', 'Silver Fox'],
  ['🐍', 'Venom Viper'],
  ['🦅', 'Storm Hawk'],
  ['🐻', 'Cave Bear'],
  ['🐊', 'Swamp Gator'],
  ['🦂', 'Sand Scorpion'],
  ['🦇', 'Night Bat'],
];

// ═══════════════════════════════ UTILS ═══════════════════════════════
const INVIS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const has = (o: object, k: string | number) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const now = () => Date.now();
const fmt = (n: number) => Number(n).toLocaleString('en-US');

const toInt = (v: unknown, min: number, max: number, dflt: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.floor(n)));
};

const RMAX = 2 ** 40;
const rand = () => (typeof crypto.randomInt === 'function' ? crypto.randomInt(RMAX) / RMAX : Math.random());
const randInt = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

function fmtTime(ms: number): string {
  let s = Math.max(1, Math.ceil(ms / SEC));
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const mi = Math.floor(s / 60);
  s -= mi * 60;
  const o: string[] = [];
  if (d) o.push(`${d}d`);
  if (h) o.push(`${h}h`);
  if (mi) o.push(`${mi}m`);
  if (s && !d && !h) o.push(`${s}s`);
  return o.join(' ') || '1s';
}

function bar(cur: number, max: number, len = 10): string {
  if (!(max > 0)) return '░'.repeat(len);
  let f = Math.round((Math.min(max, Math.max(0, cur)) / max) * len);
  if (cur > 0 && f === 0) f = 1;
  if (cur < max && f >= len) f = len - 1;
  return '█'.repeat(f) + '░'.repeat(len - f);
}

function normKey(jid: string | number | null | undefined): string {
  if (!jid) return '';
  const k = String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
  return k.length >= 5 && k.length <= 20 ? k : '';
}

function cleanName(s: string | null | undefined): string {
  if (!s) return '';
  const t = String(s)
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(INVIS_RE, '')
    .replace(/[*_~`@#<>\\|[\]{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(t).slice(0, 16).join('');
}

// ═══════════════════════ PLAYER / STAT HELPERS ═══════════════════════
const CD_KEYS = ['hunt', 'daily', 'fight', 'gamble', 'attack', 'cf'] as const;
const xpFor = (lv: number) => CFG.xpStep * lv * (lv - 1);

function levelOf(xp: number): number {
  let lv = Math.max(1, Math.floor(0.5 + Math.sqrt(0.25 + xp / CFG.xpStep)));
  while (xpFor(lv + 1) <= xp) lv++;
  while (lv > 1 && xpFor(lv) > xp) lv--;
  return lv;
}

const maxHpOf = (p: RpgPlayer) => CFG.baseHp + (levelOf(p.xp) - 1) * CFG.hpPerLevel + (p.upgrades || 0) * CFG.upgrade.hp;
const petOf = (p: RpgPlayer) => PETS.find((x) => x.id === p.pet) || null;
const titleTag = (p: RpgPlayer) => {
  const t = TITLES.find((x) => x.id === p.title);
  return t ? `〔${t.icon} ${t.name}〕` : '';
};
const displayName = (p: RpgPlayer) => p.name || `Player ${String(p.id).slice(-4)}`;

function statsOf(p: RpgPlayer) {
  const lv = levelOf(p.xp);
  const maxhp = maxHpOf(p);
  const weaponAtk = p.owned.reduce((s, id) => s + (WEAPONS.find((w) => w.id === id)?.atk || 0), 0);
  const atk = weaponAtk + p.upgrades * CFG.upgrade.atk;
  const def = p.upgrades * CFG.upgrade.def;
  const pet = petOf(p);
  const petDmg = pet ? pet.dmg : 0;
  const petBonus = pet ? pet.bonus : 0;
  return { lv, maxhp, atk, def, pet, petDmg, petBonus, hit: atk + CFG.baseHit + petDmg };
}

function newPlayer(key: string, jid: string, name?: string | null): RpgPlayer {
  return {
    id: key,
    jid: String(jid || ''),
    name: cleanName(name),
    created: now(),
    money: 0,
    xp: 0,
    boss: 1,
    bossHp: getBoss(1).hp,
    bv: BOSS_VER,
    fights: 0,
    dailies: 0,
    qd: {},
    cards: {},
    bank: { principal: 0, since: 0 },
    gPlays: 0,
    gWon: 0,
    gLost: 0,
    robbedBy: {},
    bounty: [],
    notices: [],
    dealBuys: { day: '', ids: [] },
    buffHunt: 0,
    hp: CFG.baseHp,
    upgrades: 0,
    owned: [],
    pet: null,
    hunts: 0,
    huntsToday: 0,
    huntStart: 0,
    shield: 0,
    cd: {},
    atkCd: {},
    gWins: 0,
    aWins: 0,
    ach: [],
    title: null,
    viewMode: '3d',
  };
}

function fixPlayer(p: RpgPlayer): RpgPlayer {
  p.money = toInt(p.money, 0, MONEY_CAP, 0);
  p.xp = toInt(p.xp, 0, XP_CAP, 0);
  p.boss = toInt(p.boss, 1, BOSS_CAP, 1);
  p.upgrades = toInt(p.upgrades, 0, UPG_CAP, 0);
  p.hunts = toInt(p.hunts, 0, 1e12, 0);
  p.huntsToday = toInt(p.huntsToday, 0, 1e6, 0);
  p.huntStart = toInt(p.huntStart, 0, TIME_CAP, 0);
  p.shield = toInt(p.shield, 0, TIME_CAP, 0);
  p.owned = Array.isArray(p.owned) ? [...new Set(p.owned.filter((id) => WEAPONS.some((w) => w.id === id)))] : [];
  p.pet = PETS.some((x) => x.id === p.pet) ? p.pet : null;
  p.gWins = toInt(p.gWins, 0, 1e12, 0);
  p.aWins = toInt(p.aWins, 0, 1e12, 0);
  p.ach = Array.isArray(p.ach) ? [...new Set(p.ach.filter((id) => ACHS.some((a) => a.id === id)))] : [];
  const tt = TITLES.find((x) => x.id === p.title);
  p.title = tt && titleUnlocked(p, tt) ? tt.id : null;

  const cd: Record<string, number> = {};
  for (const k of CD_KEYS) cd[k] = toInt(isObj(p.cd) ? p.cd[k] : 0, 0, TIME_CAP, 0);
  p.cd = cd;

  const atkCd: Record<string, number> = {};
  if (isObj(p.atkCd)) {
    for (const k of Object.keys(p.atkCd).slice(0, 500)) {
      const v = toInt(p.atkCd[k], 0, TIME_CAP, 0);
      if (/^\d{5,20}$/.test(k) && v > 0) atkCd[k] = v;
    }
  }
  p.atkCd = atkCd;

  p.fights = toInt(p.fights, 0, 1e12, 0);
  p.dailies = toInt(p.dailies, 0, 1e12, 0);

  const qd: Record<string, number> = {};
  for (const L of QL) qd[L.key] = toInt(isObj(p.qd) ? p.qd[L.key] : 0, 0, L.tiers.length, 0);
  p.qd = qd;

  const cards: Record<number, number> = {};
  if (isObj(p.cards)) {
    const rawCards = p.cards as Record<string, unknown>;
    for (const k of Object.keys(rawCards)) {
      const id = Number(k);
      const n = toInt(rawCards[k], 0, 1e6, 0);
      if (Number.isInteger(id) && id >= 1 && id <= CARDS.length && n > 0) cards[id] = n;
    }
  }
  p.cards = cards;

  const bk = (isObj(p.bank) ? p.bank : {}) as Record<string, unknown>;
  p.bank = { principal: toInt(bk.principal, 0, MONEY_CAP, 0), since: toInt(bk.since, 0, TIME_CAP, 0) };
  p.gPlays = toInt(p.gPlays, 0, 1e12, 0);
  p.gWon = toInt(p.gWon, 0, MONEY_CAP, 0);
  p.gLost = toInt(p.gLost, 0, MONEY_CAP, 0);
  if (p.gPlays < p.gWins) p.gPlays = p.gWins;

  const rb: Record<string, number> = {};
  if (isObj(p.robbedBy)) {
    for (const k of Object.keys(p.robbedBy).slice(0, 40)) {
      const v = toInt(p.robbedBy[k], 0, TIME_CAP, 0);
      if (/^\d{5,20}$/.test(k) && v > 0) rb[k] = v;
    }
  }
  p.robbedBy = rb;

  const rawBounty: unknown[] = Array.isArray(p.bounty) ? p.bounty : [];
  p.bounty = rawBounty
    .filter((b): b is Record<string, unknown> => isObj(b) && /^\d{5,20}$/.test(String(b.by)))
    .slice(0, CFG.bounty.maxEntries)
    .map((b) => ({
      by: String(b.by),
      amt: toInt(b.amt, 1, MONEY_CAP, 1),
      exp: toInt(b.exp, 0, TIME_CAP, 0),
    }));

  p.notices = (Array.isArray(p.notices) ? p.notices : [])
    .filter((x): x is string => typeof x === 'string')
    .slice(-3)
    .map((x) => x.slice(0, 200));

  const db2 = (isObj(p.dealBuys) ? p.dealBuys : {}) as Record<string, unknown>;
  const rawDealIds: unknown[] = Array.isArray(db2.ids) ? db2.ids : [];
  p.dealBuys = {
    day: typeof db2.day === 'string' ? db2.day.slice(0, 10) : '',
    ids: rawDealIds.filter(
      (x): x is string => typeof x === 'string' && DEAL_POOL.some((d) => d.id === x)
    ),
  };

  p.buffHunt = toInt(p.buffHunt, 0, 1000, 0);
  const mh = maxHpOf(p);
  p.hp = toInt(p.hp, 0, mh, mh);
  p.bv = toInt(p.bv, 0, 99, 0);
  if (p.bv < BOSS_VER) {
    const from = p.bv < 2 ? 1 : 3;
    p.bossHp = Math.round((toInt(p.bossHp, 0, 1e15, 0) * CFG.bossHpMult) / from);
    p.bv = BOSS_VER;
  }
  const boss = getBoss(p.boss);
  p.bossHp = toInt(p.bossHp, 0, boss.hp, boss.hp);
  if (p.bossHp <= 0) p.bossHp = boss.hp;

  p.name = cleanName(p.name);
  p.jid = typeof p.jid === 'string' ? p.jid.slice(0, 80) : '';
  p.created = toInt(p.created, 0, TIME_CAP, now());
  p.viewMode = p.viewMode === '2d' || p.viewMode === 'text' ? p.viewMode : '3d';
  return p;
}

const addMoney = (p: RpgPlayer, n: number) => {
  p.money = Math.min(MONEY_CAP, Math.max(0, p.money + Math.floor(n)));
};

function addXp(p: RpgPlayer, amt: number) {
  const before = levelOf(p.xp);
  p.xp = Math.min(XP_CAP, p.xp + Math.floor(amt));
  return { before, after: levelOf(p.xp) };
}

function cdLeft(p: RpgPlayer, name: string, t: number, maxMs: number): number {
  const left = (p.cd[name] || 0) - t;
  if (left <= 0) return 0;
  if (left > maxMs) {
    p.cd[name] = t + maxMs;
    return maxMs;
  }
  return left;
}

function huntState(p: RpgPlayer, t: number) {
  if (!p.huntStart || t - p.huntStart >= DAY || p.huntStart > t) return { count: 0 };
  return { count: p.huntsToday };
}

// ═══════════════════════════ DATABASE (PERMANENT) ═══════════════════════════
const emptyDB = (): RpgDb => ({
  _meta: { version: DB_VERSION, rev: 0, created: now(), updated: now() },
  players: {},
});

function readJSON(file: string): { missing?: boolean; empty?: boolean; corrupt?: boolean; data?: unknown } {
  let raw: string;
  try {
    if (!fs.existsSync(file)) return { missing: true };
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { corrupt: true };
  }
  if (!raw || !raw.trim()) return { empty: true };
  try {
    return { data: JSON.parse(raw) };
  } catch {
    return { corrupt: true };
  }
}

const quarantined = new Set<string>();
function quarantine(file: string) {
  if (quarantined.has(file)) return;
  quarantined.add(file);
  try {
    fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`);
  } catch {
    // Ignore
  }
}

function cleanLottery(x: unknown): RpgLottery | null {
  if (!isObj(x)) return null;
  const entries = [
    ...new Set((Array.isArray(x.entries) ? x.entries : []).map(String).filter((k) => /^\d{5,20}$/.test(k))),
  ].slice(0, 5000);
  const l = isObj(x.last) ? x.last : null;
  return {
    endsAt: toInt(x.endsAt, 0, TIME_CAP, 0),
    entries,
    pot: entries.length * CFG.lottery.ticket,
    last: l
      ? {
          key: String(l.key || '').replace(/\D/g, '').slice(0, 20),
          name: cleanName(String(l.name || '')) || 'Player',
          prize: toInt(l.prize, 0, MONEY_CAP, 0),
          n: toInt(l.n, 0, 1e6, 0),
          t: toInt(l.t, 0, TIME_CAP, 0),
        }
      : null,
  };
}

function cleanDeals(x: unknown): RpgDeals | null {
  if (!isObj(x) || typeof x.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.day)) return null;
  const left: Record<string, number> = {};
  if (isObj(x.left)) {
    for (const d of DEAL_POOL) {
      if (has(x.left, d.id)) left[d.id] = toInt(x.left[d.id], 0, 9999, 0);
    }
  }
  return { day: x.day, left };
}

function normalizeDB(raw: unknown): RpgDb {
  const db = emptyDB();
  if (!isObj(raw)) return db;
  const meta = isObj(raw._meta) ? raw._meta : {};
  db._meta.rev = toInt(meta.rev, 0, 1e15, 0);
  db._meta.created = toInt(meta.created, 0, TIME_CAP, db._meta.created);
  db._meta.updated = toInt(meta.updated, 0, TIME_CAP, 0);
  if (typeof meta.buttonMode === 'string' && ['native', 'list', 'buttons', 'off'].includes(meta.buttonMode)) {
    db._meta.buttonMode = meta.buttonMode as ButtonMode;
  }
  const src = isObj(raw.players) ? raw.players : raw;
  for (const k of Object.keys(src)) {
    if (k === '_meta' || k === 'players') continue;
    const v = src[k];
    const key = normKey(k);
    if (!key || !isObj(v)) continue;
    const p = newPlayer(key, typeof v.jid === 'string' ? v.jid : k, typeof v.name === 'string' ? v.name : '');
    for (const f of Object.keys(v)) {
      if (f !== '__proto__' && f !== 'constructor' && f !== 'prototype') p[f] = v[f];
    }
    if (!has(v, 'bv')) p.bv = 0;
    fixPlayer(p);
    if (!has(db.players, key) || p.money > db.players[key].money) db.players[key] = p;
  }
  db.lottery = cleanLottery(raw.lottery);
  db.deals = cleanDeals(raw.deals);
  return db;
}

const warned = new Set<string>();
function atomicWrite(file: string, data: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // Ignore
    }
    fs.writeFileSync(file, data);
  }
}

function saveDB(dbInput?: RpgDb): boolean {
  const db = dbInput || globalThis.rpg;
  if (!db || !isObj(db.players)) return false;
  if (!isObj(db._meta)) db._meta = emptyDB()._meta;
  db._meta.rev = toInt(db._meta.rev, 0, 1e15, 0) + 1;
  db._meta.updated = now();
  globalThis.rpg = db;
  const data = JSON.stringify(db);
  let ok = 0;
  const targets = [...new Set([DB_PATH, BACKUP_PATH])];
  for (const file of targets) {
    try {
      atomicWrite(file, data);
      ok++;
    } catch (e) {
      if (!warned.has(file)) {
        warned.add(file);
        console.error(`[RPG] cannot write ${file}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return ok > 0;
}

export function loadDB(): RpgDb {
  const primary = readJSON(DB_PATH);
  const backup = BACKUP_PATH !== DB_PATH ? readJSON(BACKUP_PATH) : { missing: true };
  const legacy =
    LEGACY_LEVANTER_DB_PATH !== DB_PATH &&
    LEGACY_LEVANTER_DB_PATH !== BACKUP_PATH &&
    fs.existsSync(LEGACY_LEVANTER_DB_PATH)
      ? readJSON(LEGACY_LEVANTER_DB_PATH)
      : { missing: true };

  const cands: Array<{ file: string; db: RpgDb }> = [];
  let migrated = false;

  const sources: Array<[string, ReturnType<typeof readJSON>]> = [
    [DB_PATH, primary],
    ...(BACKUP_PATH !== DB_PATH ? ([[BACKUP_PATH, backup]] as Array<[string, ReturnType<typeof readJSON>]>) : []),
    ...(!legacy.missing ? ([[LEGACY_LEVANTER_DB_PATH, legacy]] as Array<[string, ReturnType<typeof readJSON>]>) : []),
  ];

  for (const [file, r] of sources) {
    if (r.data !== undefined) {
      const ver = toInt(isObj(r.data) && isObj(r.data._meta) ? r.data._meta.version : 0, 0, 99, 0);
      if (ver < DB_VERSION) {
        migrated = true;
        try {
          const bak = `${file}.pre-v${DB_VERSION}.bak`;
          if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
        } catch {
          // Ignore
        }
      }
      cands.push({ file, db: normalizeDB(r.data) });
    } else if (r.corrupt) {
      quarantine(file);
    }
  }

  const mem = globalThis.rpg;
  if (mem && isObj(mem._meta) && isObj(mem.players)) cands.push({ file: 'memory', db: mem });

  let best: { file: string; db: RpgDb } | null = null;
  for (const c of cands) {
    if (!best || c.db._meta.rev > best.db._meta.rev) best = c;
  }

  let merged = false;
  if (best) {
    for (const c of cands) {
      if (c === best) continue;
      for (const k of Object.keys(c.db.players)) {
        if (!has(best.db.players, k)) {
          best.db.players[k] = c.db.players[k];
          merged = true;
        }
      }
    }
  }

  const db = best ? best.db : emptyDB();
  globalThis.rpg = db;
  const primaryRev =
    primary.data !== undefined && isObj(primary.data) && isObj(primary.data._meta)
      ? toInt(primary.data._meta.rev, 0, 1e15, 0)
      : -1;
  if (!best || merged || migrated || primaryRev < db._meta.rev) saveDB(db);
  return db;
}

function getDB(): RpgDb {
  const g = globalThis.rpg;
  return g && isObj(g._meta) && isObj(g.players) ? g : loadDB();
}

// ═══════════════════════════ UI HELPERS ═══════════════════════════
const box = (title: string, lines: string[]) =>
  [`╭━━〔 ${title} 〕━━`, ...lines.map((l) => (l ? `┃ ${l}` : '┃')), '╰━━━━━━━━━━━━━━'].join('\n');
const out = (body: string, extra?: Omit<RpgResult, 'body'>): RpgResult => ({ body, ...(extra || {}) });
const cool = (icon: string, title: string, left: number) =>
  out(box(`${icon} *${title}*`, ['⏳ *Cooldown active*', `⌛ Ready in *${fmtTime(left)}*`]));
const hpLine = (p: RpgPlayer) => {
  const mh = maxHpOf(p);
  return `❤️ *HP* ${p.hp}/${mh}  ${bar(p.hp, mh, 10)}`;
};
const prefixOf = (m: RpgMessageContext) =>
  typeof m.prefix === 'string' && /^[^\w\s]{1,2}$/u.test(m.prefix) ? m.prefix : '.';

function buildScene(
  p: RpgPlayer,
  t: number,
  kind: RpgSceneKind,
  title: string,
  extra: Partial<RpgVisualScene> = {}
): RpgVisualScene | undefined {
  if (p.viewMode === 'text') return undefined;
  const s = statsOf(p);
  const boss = getBoss(p.boss);
  const bk = bankInfo(p, t);
  const mode: '3d' | '2d' = p.viewMode === '2d' ? '2d' : '3d';
  return {
    kind,
    viewMode: mode,
    title,
    playerName: displayName(p),
    level: s.lv,
    xp: p.xp,
    nextXp: xpFor(s.lv + 1),
    hp: p.hp,
    maxHp: s.maxhp,
    money: p.money,
    bank: bk.total,
    atk: s.atk,
    def: s.def,
    hit: s.hit,
    bossNum: boss.n,
    bossName: boss.name,
    bossHp: p.bossHp,
    bossMaxHp: boss.hp,
    bossDmg: boss.dmg,
    petName: s.pet ? `${s.pet.icon} ${s.pet.name}` : null,
    weaponsOwned: p.owned.length,
    weaponsTotal: WEAPONS.length,
    upgrades: p.upgrades,
    cardsUnique: Object.keys(p.cards).length,
    cardsTotal: CARDS.length,
    ...extra,
  };
}

// ═══════════════════════════ COMMANDS ═══════════════════════════
const questsDone = (p: RpgPlayer) => QL.reduce((n, L) => n + (p.qd[L.key] || 0), 0);

function questsReady(p: RpgPlayer): number {
  let n = 0;
  for (const L of QL) {
    const cur = L.val(p);
    for (let i = p.qd[L.key] || 0; i < L.tiers.length && cur >= L.tiers[i][0]; i++) n++;
  }
  return n;
}

function addictionOf(p: RpgPlayer) {
  const L: Array<[number, string]> = [
    [0, 'Clean 😇'],
    [1, 'Curious 🙂'],
    [10, 'Casual 🎲'],
    [50, 'Hooked 😬'],
    [150, 'Addicted 🥴'],
    [500, 'Degenerate 💀'],
    [1500, 'Terminal ☠️'],
  ];
  let lv = 0;
  for (let i = 0; i < L.length; i++) if (p.gPlays >= L[i][0]) lv = i;
  return { lv, max: L.length - 1, label: L[lv][1] };
}

function cmdProfile(ctx: RpgContext, withMenu: boolean, rawText?: string): RpgResult {
  let p = ctx.p;
  let other = false;
  const { t, P } = ctx;
  if (!withMenu && rawText) {
    const tkey = getTargetKey(ctx.m, rawText);
    if (tkey && tkey !== ctx.key) {
      const tp = has(ctx.db.players, tkey) && isObj(ctx.db.players[tkey]) ? fixPlayer(ctx.db.players[tkey]) : null;
      if (!tp) return out(box('👤 *PLAYER PROFILE*', ['❌ That player has not started the RPG yet.']));
      p = tp;
      other = true;
    }
  }
  const s = statsOf(p);
  const boss = getBoss(p.boss);
  const hs = huntState(p, t);
  const ready = other ? 0 : questsReady(p);
  const bk = bankInfo(p, t);
  const ad = addictionOf(p);
  const net = p.gWon - p.gLost;
  const bounty = p.bounty.filter((b) => b.exp > t).reduce((n, b) => n + b.amt, 0);
  const uniq = Object.keys(p.cards).length;

  const lines = [
    `👤 *${displayName(p)}*`,
    `🏷️ Title: ${titleTag(p) ? `*${titleTag(p).slice(1, -1)}*` : 'none'}`,
    `🎖️ Lv *${s.lv}*   ✨ XP ${fmt(p.xp)}/${fmt(xpFor(s.lv + 1))}`,
    `${boss.icon} Boss *#${boss.n}* — ${boss.name}`,
    `💰 Money *$${fmt(p.money)}*${bk.principal ? `   🏦 Bank *$${fmt(bk.total)}*` : ''}`,
    `❤️ HP *${p.hp}/${s.maxhp}*  ${bar(p.hp, s.maxhp)}`,
    `⚔️ ATK *${fmt(s.atk)}*   🛡️ DEF *${fmt(s.def)}*   💥 Hit *${fmt(s.hit)}*`,
    `🏹 Hunts *${hs.count}/${CFG.hunt.dailyLimit}* today  (total ${fmt(p.hunts)})`,
    `🐾 Pet: ${s.pet ? `${s.pet.icon} ${s.pet.name} (+$${s.pet.bonus}/hunt, +${s.pet.dmg} dmg)` : 'none'}`,
    `🎒 Gear: ${p.owned.length ? `${p.owned.length}/${WEAPONS.length} weapons` : 'none'}  •  🔧 Upgrades: ${p.upgrades}`,
    `🃏 Cards *${uniq}/${CARDS.length}*  (${fmt(Object.values(p.cards).reduce((a, b) => a + b, 0))} total)`,
    `🏅 Achievements *${p.ach.length}/${ACHS.length}*  •  📜 Quests *${questsDone(p)}/${QUEST_TOTAL}*`,
    `🎰 Gambling addiction: *${ad.label}* (Lv ${ad.lv}/${ad.max})`,
    `     ${fmt(p.gPlays)} bets • net ${net >= 0 ? '+' : '-'}$${fmt(Math.abs(net))}`,
  ];
  if (bounty) lines.push(`🎯 Bounty on their head: *$${fmt(bounty)}*`);
  if (ready) lines.push(`🎁 *${ready}* quest${ready > 1 ? 's' : ''} ready — *${P}rpg claim*`);
  if (p.shield > t) lines.push(`🛡️ PvP shield: *${fmtTime(p.shield - t)}*`);

  let body = box(other ? '👤 *PLAYER PROFILE*' : '⚔️ *RPG PROFILE*', lines);
  if (withMenu) {
    const A = CFG.attack;
    const c = (cmd: string, desc: string) => `*${P}rpg ${cmd}* — ${desc}`;
    body +=
      '\n\n' +
      box('📜 *ALL COMMANDS*', [
        '⚡ *QUICK NUMBERS* (type the number)',
        QUICK_LINE(P),
        '',
        '👤 *PROFILE*',
        c('menu', 'this menu'),
        c('profile [@user]', 'your stats, or look up a player  _(also: stats, me)_'),
        c('help', 'rules, cooldowns & limits'),
        '',
        '💰 *EARN*',
        c('hunt', `$${CFG.hunt.min}-${CFG.hunt.max} + pet bonus • random 10-60s cd • ${CFG.hunt.dailyLimit}/day • 1% golden animal`),
        c('hit', `grab $${CFG.golden.reward} when a golden animal appears (30s)`),
        c('daily', `+$${CFG.daily.reward} every 24h`),
        c('gamble <amt>', `bet $${CFG.gamble.min}-$${fmt(CFG.gamble.max)} • random win rate • 2m cd  _(also: bet; all/max, 1k)_`),
        c('bank', `deposit/withdraw • ${Math.round(CFG.bank.rate * 100)}%/day interest • 24h lock  _(bank deposit 1000)_`),
        '',
        '👹 *BOSSES* (infinite, drop anime cards!)',
        c('story', 'current boss HP / DMG / reward + win check'),
        c('fight', 'hit the boss • random 10-60s cd • your pet fights too'),
        c('heal', `restore full HP • free under $${CFG.heal.fee}, otherwise $${CFG.heal.fee}`),
        '',
        '🛒 *SHOP & GEAR*',
        c('shop', `${WEAPONS.length} weapons + 10 pets  _(also: store, pets)_`),
        c('deals', 'limited daily shop (rotates every day)'),
        c('buy <id>', 'weapon, pet or daily deal'),
        c('upgrade', `+${CFG.upgrade.atk} ATK +${CFG.upgrade.def} DEF +${CFG.upgrade.hp} HP • cost rises $${CFG.upgrade.step} each`),
        '',
        '🃏 *CARDS*',
        c('collection [tier|@user]', `${CARDS.length} cards, common → god  _(also: cards, col)_`),
        c('trade @user <card#> <card# or $money>', 'swap cards or buy/sell for money'),
        c('accept / decline', 'answer a trade or coinflip offer'),
        '',
        '📜 *PROGRESS*',
        c('quests', `${QUEST_TOTAL} quests  _(also: quest, q)_`),
        c('claim', 'collect every finished quest'),
        c('achievements [page]', `${ACHS.length} badges with money rewards  _(also: ach, badges)_`),
        c('titles [page]', `${TITLES.length} titles to unlock`),
        c('title <id>', 'wear a title  _(title none = remove)_'),
        '',
        '⚔️ *PVP*',
        c('attack @user', `strength decides • winner takes ${Math.round(A.pct * 100)}% of the loser's money • random 10-20m cd per target • needs $${A.minMoney}+  _(also: rob)_`),
        c('cf @user <amt>', 'coinflip vs a player, winner takes all  _(the other types accept)_'),
        c('bounty @user <amt>', 'put a bounty on someone who robbed you'),
        c('bounties', 'active bounties anyone can claim by beating the target'),
        '',
        '🎟️ *EVENTS*',
        c('lottery [join]', `$${CFG.lottery.ticket} entry, one winner takes the pot +10%, draw every 24h`),
        '',
        '🏆 *RANKING*',
        c('lb', 'top 10 richest (wallet + bank), permanent  _(also: top, leaderboard)_'),
        '',
        '🎮 *GRAPHICS MODE*',
        c('3d', '3D Isometric Arena & Boss visuals (default)'),
        c('2d', '2D Classic Tilemap & Sprite visuals'),
        c('view <3d|2d|text>', 'switch graphics or text-only mode'),
      ]);
  }
  const visual = buildScene(
    p,
    t,
    withMenu ? 'menu' : 'profile',
    withMenu ? 'RPG WORLD MENU' : 'HERO PROFILE',
    {
      banner: `${P}rpg 1-10 · ${P}rpg ${p.viewMode === '2d' ? '3d' : '2d'} to switch graphics`,
    }
  );
  return out(body, { ...(other ? {} : { noFooter: true }), visual });
}

function cmdHunt(ctx: RpgContext): RpgResult {
  const { p, t } = ctx;
  const left = cdLeft(p, 'hunt', t, CFG.hunt.cdMax);
  if (left) return cool('🏹', 'HUNT', left);
  if (!p.huntStart || t - p.huntStart >= DAY || p.huntStart > t) {
    p.huntStart = t;
    p.huntsToday = 0;
    ctx.dirty = true;
  }
  if (p.huntsToday >= CFG.hunt.dailyLimit) {
    return out(
      box('🏹 *HUNT*', [
        '🚫 Daily hunt limit reached',
        `🎯 *${p.huntsToday}/${CFG.hunt.dailyLimit}* hunts today`,
        `🔄 Resets in *${fmtTime(p.huntStart + DAY - t)}*`,
      ])
    );
  }
  const s = statsOf(p);
  const base = randInt(CFG.hunt.min, CFG.hunt.max);
  let gain = base + s.petBonus;
  const boosted = p.buffHunt > 0;
  if (boosted) {
    gain *= 2;
    p.buffHunt -= 1;
  }
  const xpGain = randInt(CFG.hunt.xpMin, CFG.hunt.xpMax);
  addMoney(p, gain);
  const lv = addXp(p, xpGain);
  p.hunts += 1;
  p.huntsToday += 1;
  const cdMs = randInt(CFG.hunt.cdMin / SEC, CFG.hunt.cdMax / SEC) * SEC;
  p.cd.hunt = t + cdMs;
  ctx.dirty = true;
  const [icon, name] = PREY[randInt(0, PREY.length - 1)];
  const lines = [
    `${icon} You hunted a *${name}*!`,
    `💰 *+$${gain}*${s.petBonus ? `  (${base} + ${s.petBonus} pet)` : ''}`,
    `✨ +${xpGain} XP`,
    `🎯 Hunts today: *${p.huntsToday}/${CFG.hunt.dailyLimit}*`,
  ];
  if (lv.after > lv.before) lines.push(`🎉 *LEVEL UP!* Lv *${lv.after}* • Max HP *${maxHpOf(p)}*`);
  if (boosted) lines.push(`🧪 Elixir: double pay! (${p.buffHunt} left)`);
  lines.push(`⏳ Next hunt in *${fmtTime(cdMs)}*`);
  let goldenEv: string | undefined;
  if (rand() < CFG.golden.chance) {
    const gname = `Golden ${name}`;
    goldenEv = gname;
    for (const [k, v] of golden) if (v.until < t) golden.delete(k);
    golden.set(ctx.m.jid, { until: t + CFG.golden.window, hit: new Set(), animal: gname });
    lines.push(
      '',
      `🌟 *A ${gname.toUpperCase()} APPEARED!*`,
      `👊 Everyone type *${ctx.P}rpg hit* within *${CFG.golden.window / SEC}s* → +$${CFG.golden.reward} each!`
    );
  }
  return out(box('🏹 *HUNT*', lines), {
    visual: buildScene(p, t, 'hunt', 'WILDERNESS HUNT', {
      huntPrey: name,
      huntGain: gain,
      huntXp: xpGain,
      huntCount: p.huntsToday,
      huntLimit: CFG.hunt.dailyLimit,
      goldenEvent: goldenEv,
      accent: goldenEv ? '#fbbf24' : '#10b981',
      banner: goldenEv
        ? `GOLDEN ${name.toUpperCase()}! Type ${ctx.P}rpg hit now!`
        : `Captured ${name} (+$${gain}, +${xpGain} XP) · Cooldown ${fmtTime(cdMs)}`,
    }),
  });
}

function cmdDaily(ctx: RpgContext): RpgResult {
  const { p, t } = ctx;
  const left = cdLeft(p, 'daily', t, CFG.daily.cd);
  if (left) return cool('🎁', 'DAILY REWARD', left);
  addMoney(p, CFG.daily.reward);
  p.dailies += 1;
  p.cd.daily = t + CFG.daily.cd;
  ctx.dirty = true;
  return out(
    box('🎁 *DAILY REWARD*', [
      `💰 *+$${CFG.daily.reward}*`,
      `🏦 Balance: *$${fmt(p.money)}*`,
      '⏳ Next reward in *24h*',
    ]),
    {
      visual: buildScene(p, t, 'status', 'DAILY REWARD', {
        subtitle: `Claimed +$${CFG.daily.reward}!`,
        accent: '#10b981',
        statusLines: [
          `Reward Collected: +$${CFG.daily.reward}`,
          `Wallet Balance: $${fmt(p.money)}`,
          `Total Dailies Claimed: ${p.dailies}`,
          'Next Reward Ready In: 24 Hours',
        ],
      }),
    }
  );
}

function cmdStory(ctx: RpgContext): RpgResult {
  const { p } = ctx;
  const s = statsOf(p);
  const b = getBoss(p.boss);
  const nx = getBoss(p.boss + 1);
  const bossHit = Math.max(1, b.dmg - s.def);
  const hits = Math.ceil(p.bossHp / s.hit);
  let verdict: string;
  if (hits <= 1) verdict = '✅ You can finish it in *1 hit*!';
  else if (bossHit >= s.maxhp) verdict = '❌ It hits harder than your max HP — raise Lv, ATK or DEF!';
  else {
    const safe = Math.ceil(p.hp / bossHit) - 1;
    verdict = safe >= hits - 1 ? `✅ You can win in *${hits}* hits` : `⚠️ ~${hits} hits needed — heal when HP ≤ ${bossHit}`;
  }
  return out(
    box('📖 *STORY MODE*', [
      `${b.icon} *${b.name}*  (Boss #${b.n})`,
      `❤️ Boss HP: *${p.bossHp}/${b.hp}*  ${bar(p.bossHp, b.hp)}`,
      `💢 Damage: *${b.dmg}*  (you take *${bossHit}* after DEF)`,
      `🎁 Reward: *$${fmt(b.reward)}*`,
      '',
      `💥 Your hit: *${s.hit}*`,
      verdict,
      '',
      `⏭️ Next: ${nx.icon} ${nx.name} — HP ${fmt(nx.hp)} • DMG ${nx.dmg}`,
    ]),
    {
      visual: buildScene(p, ctx.t, 'story', 'STORY MODE', {
        subtitle: verdict,
        accent: '#f59e0b',
        banner: `Boss #${b.n} ${b.name} · Reward $${fmt(b.reward)} · Type ${ctx.P}rpg fight`,
      }),
    }
  );
}

function cmdFight(ctx: RpgContext): RpgResult {
  const { p, t, P } = ctx;
  const s = statsOf(p);
  if (p.hp <= 0) {
    return out(box('💀 *YOU ARE DEAD*', ['You cannot fight right now.', `Use *${P}rpg heal* to revive.`]), {
      visual: buildScene(p, t, 'fight', 'BOSS ARENA', {
        fightOutcome: 'dead',
        subtitle: `You fell in battle — use ${P}rpg heal to revive`,
        accent: '#ef4444',
      }),
    });
  }
  const left = cdLeft(p, 'fight', t, CFG.fight.cdMax * SEC);
  if (left) return cool('⚔️', 'BOSS FIGHT', left);
  const boss = getBoss(p.boss);
  let bossHit = Math.max(1, boss.dmg - s.def);
  const cdMs = randInt(CFG.fight.cdMin, CFG.fight.cdMax) * SEC;
  p.cd.fight = t + cdMs;
  p.fights += 1;
  ctx.dirty = true;
  const mine = s.atk + CFG.baseHit;
  const lines = [`${boss.icon} *${boss.name}*  (Boss #${boss.n})`, `🗡️ You hit for *${mine}*`];
  let petHit = 0;
  let petCrit = false;
  if (s.pet) {
    petCrit = rand() < CFG.pet.crit;
    petHit = s.pet.dmg * (petCrit ? 2 : 1);
    lines.push(`${s.pet.icon} ${s.pet.name} ${petCrit ? '*CRITS*' : 'strikes'} for *${petHit}*`);
  }
  p.bossHp -= mine + petHit;
  if (p.bossHp <= 0) {
    addMoney(p, boss.reward);
    const xpGain = CFG.fight.winXp + CFG.fight.winXpPerBoss * boss.n;
    const lv = addXp(p, xpGain);
    const card = drawCard(boss.n, 0);
    const isNew = giveCard(p, card);
    p.boss = Math.min(BOSS_CAP, p.boss + 1);
    const nb = getBoss(p.boss);
    p.bossHp = nb.hp;
    p.hp = maxHpOf(p);
    lines.push(
      `🏆 *VICTORY!* ${boss.name} has fallen!`,
      `💰 Reward: *+$${fmt(boss.reward)}*`,
      `✨ +${xpGain} XP`,
      `🃏 *CARD DROP!* ${cardLabel(card)}${isNew ? '  ✨ NEW' : `  (x${p.cards[card.id]})`}`,
      '💖 Fully healed'
    );
    if (lv.after > lv.before) lines.push(`🎉 *LEVEL UP!* Lv *${lv.after}* • Max HP *${maxHpOf(p)}*`);
    lines.push(`⏭️ Next: ${nb.icon} *${nb.name}* — HP ${fmt(nb.hp)} • DMG ${nb.dmg}`, `⏳ Next fight in *${fmtTime(cdMs)}*`);
    return out(box('⚔️ *BOSS FIGHT*', lines), {
      visual: buildScene(p, t, 'fight', 'BOSS VICTORY', {
        fightOutcome: 'victory',
        fightPlayerDmg: mine,
        fightPetDmg: petHit,
        fightPetCrit: petCrit,
        cardDropName: card.name,
        cardDropTier: CARD_TIERS[card.tier].name.toUpperCase(),
        accent: '#10b981',
        banner: `Defeated ${boss.name}! +$${fmt(boss.reward)} & +${xpGain} XP`,
      }),
    });
  }
  lines.push(`❤️ Boss HP: *${fmt(p.bossHp)}/${fmt(boss.hp)}*  ${bar(p.bossHp, boss.hp)}`);
  let guarded = false;
  if (s.pet && rand() < Math.min(CFG.pet.guardMax, tierOf(p) * CFG.pet.guardPerTier)) {
    bossHit = Math.max(1, Math.ceil(bossHit / 2));
    guarded = true;
    lines.push(`🛡️ ${s.pet.name} blocked half the damage!`);
  }
  p.hp -= bossHit;
  lines.push(`💢 ${boss.name} hits you for *${bossHit}*`);
  if (p.hp <= 0) {
    p.hp = 0;
    p.bossHp = boss.hp;
    lines.push('💀 *YOU DIED!*', '🩹 The boss regenerated to full HP', `Use *${P}rpg heal* to revive.`);
    return out(box('⚔️ *BOSS FIGHT*', lines), {
      visual: buildScene(p, t, 'fight', 'DEFEATED IN BATTLE', {
        fightOutcome: 'defeat',
        fightPlayerDmg: mine,
        fightPetDmg: petHit,
        fightPetCrit: petCrit,
        fightBossDmg: bossHit,
        fightGuarded: guarded,
        subtitle: `Killed by ${boss.name} — type ${P}rpg heal to revive`,
        accent: '#ef4444',
      }),
    });
  }
  lines.push(`⏳ Next fight in *${fmtTime(cdMs)}*`);
  if (p.hp <= bossHit) lines.push(`⚠️ *Low HP!* The next hit can kill you — *${P}rpg heal*`);
  return out(box('⚔️ *BOSS FIGHT*', lines), {
    visual: buildScene(p, t, 'fight', 'BOSS ARENA', {
      fightOutcome: 'hit',
      fightPlayerDmg: mine,
      fightPetDmg: petHit,
      fightPetCrit: petCrit,
      fightBossDmg: bossHit,
      fightGuarded: guarded,
      subtitle: `${boss.name} has ${fmt(p.bossHp)}/${fmt(boss.hp)} HP left`,
      accent: '#f59e0b',
      banner: `Cooldown ${fmtTime(cdMs)} · ${p.hp <= bossHit ? `LOW HP! Type ${P}rpg heal` : `Type ${P}rpg fight again soon`}`,
    }),
  });
}

function cmdHeal(ctx: RpgContext): RpgResult {
  const { p } = ctx;
  const mh = maxHpOf(p);
  if (p.hp >= mh) return out(box('💖 *HEAL*', ['You are already at full health.', '🆓 No charge.']));
  const fee = p.money >= CFG.heal.fee ? CFG.heal.fee : 0;
  const was = p.hp;
  p.money -= fee;
  p.hp = mh;
  ctx.dirty = true;
  return out(
    box('💖 *HEAL*', [
      was <= 0 ? '✨ You have been revived!' : '✨ Wounds restored!',
      `❤️ ${was} → *${mh}*`,
      fee ? `💸 Fee: *$${fee}*` : `🆓 Free — you have under $${CFG.heal.fee}`,
      `💰 Balance: *$${fmt(p.money)}*`,
    ]),
    {
      visual: buildScene(p, ctx.t, 'status', 'SANCTUARY HEAL', {
        subtitle: was <= 0 ? 'Hero Revived!' : 'Full Health Restored!',
        accent: '#ec4899',
        statusLines: [
          `HP Restored: ${was} -> ${mh}`,
          fee ? `Healer Fee: $${fee}` : `Free Heal (Wallet under $${CFG.heal.fee})`,
          `Wallet Balance: $${fmt(p.money)}`,
          `Ready to Fight Boss #${p.boss}!`,
        ],
      }),
    }
  );
}

function cmdShop(ctx: RpgContext): RpgResult {
  const { p, P, t } = ctx;
  const curPet = PETS.findIndex((x) => x.id === p.pet);
  const U = CFG.upgrade;
  const lines = ['⚔️ *WEAPONS*  _(buy once, ATK stacks)_'];
  for (const w of WEAPONS) {
    lines.push(`${w.icon} *${w.id}* — $${fmt(w.price)} • +${fmt(w.atk)} ATK${p.owned.includes(w.id) ? ' ✅' : ''}`);
  }
  lines.push('', '🐾 *PETS*  _(1 active fighter — higher tier replaces)_');
  PETS.forEach((x, i) =>
    lines.push(`${x.icon} *${x.id}* — $${fmt(x.price)} • +$${x.bonus}/hunt • +${x.dmg} dmg${i === curPet ? ' ⭐' : ''}`)
  );
  lines.push(
    '',
    `🔧 Upgrade: *$${fmt(U.base + p.upgrades * U.step)}*  (+${U.atk} ATK +${U.def} DEF +${U.hp} HP)`,
    `🎁 Limited daily deals: *${P}rpg deals*`,
    `💰 You have: *$${fmt(p.money)}*`,
    `🛒 *${P}rpg buy <id>*`
  );
  const nextWeapons = WEAPONS.filter((w) => !p.owned.includes(w.id)).slice(0, 4).map((w) => ({
    id: w.id,
    label: w.name,
    price: w.price,
    owned: false,
    badge: `+${fmt(w.atk)} ATK`,
  }));
  const nextPets = PETS.slice(Math.max(0, curPet), Math.max(0, curPet) + 4).map((pt, i) => ({
    id: pt.id,
    label: pt.name,
    price: pt.price,
    owned: i === 0 && curPet >= 0,
    badge: `+${pt.dmg} DMG`,
  }));
  return out(box('🛒 *SHOP*', lines), {
    visual: buildScene(p, t, 'shop', 'ARMORY & PET SHOP', {
      shopItems: [...nextWeapons, ...nextPets].slice(0, 8),
      accent: '#f59e0b',
      banner: `Buy with ${P}rpg buy <id> · Daily deals: ${P}rpg deals`,
    }),
  });
}

function cmdDeals(ctx: RpgContext): RpgResult {
  const { p, db, t, P } = ctx;
  const day = dayKey(t);
  const bought = p.dealBuys.day === day ? p.dealBuys.ids : [];
  const resetIn = Date.parse(`${day}T00:00:00Z`) + DAY - t;
  const dealsLeft = db.deals?.left || {};
  const lines = [`🔄 New deals in *${fmtTime(resetIn)}*  •  1 of each per player`, ''];
  const shopItems: Array<{ id: string; label: string; price: number; owned?: boolean; badge?: string }> = [];
  for (const d of DEAL_POOL) {
    if (!has(dealsLeft, d.id)) continue;
    const left = dealsLeft[d.id];
    lines.push(
      `${d.icon} *${d.id}* — $${fmt(d.price)} • ${d.desc} • ${left > 0 ? `${left} left` : '*SOLD OUT*'}${bought.includes(d.id) ? ' ✅ bought' : ''}`
    );
    shopItems.push({
      id: d.id,
      label: d.name,
      price: d.price,
      owned: bought.includes(d.id),
      badge: left > 0 ? `${left} left` : 'SOLD OUT',
    });
  }
  lines.push('', `💰 You have: *$${fmt(p.money)}*`, `🛒 *${P}rpg buy <id>*`);
  return out(box('🎁 *DAILY DEALS*', lines), {
    visual: buildScene(p, t, 'deals', 'DAILY LIMITED DEALS', {
      shopItems,
      accent: '#a855f7',
      banner: `Resets in ${fmtTime(resetIn)} · Buy with ${P}rpg buy <id>`,
    }),
  });
}

function buyDeal(ctx: RpgContext, d: (typeof DEAL_POOL)[number]): RpgResult {
  const { p, db, t } = ctx;
  const head = `${d.icon} *DEAL*`;
  const day = dayKey(t);
  const deals = db.deals;
  if (!deals || !has(deals.left, d.id)) {
    return out(box(head, ["❌ That deal is not in today's shop.", `See: *${ctx.P}rpg deals*`]));
  }
  if (p.dealBuys.day !== day) p.dealBuys = { day, ids: [] };
  if (p.dealBuys.ids.includes(d.id)) return out(box(head, ['You already bought this one today.']));
  if (deals.left[d.id] <= 0) return out(box(head, ['❌ SOLD OUT. New deals at midnight UTC.']));
  if (p.money < d.price) {
    return out(box(head, ['❌ Not enough money.', `💸 Price: *$${fmt(d.price)}*`, `💰 You have: *$${fmt(p.money)}*`]));
  }
  p.money -= d.price;
  deals.left[d.id] -= 1;
  p.dealBuys.ids.push(d.id);
  ctx.dirty = true;
  const lines = [`✅ Bought ${d.icon} *${d.name}* for *$${fmt(d.price)}*`];
  if (d.id === 'cardpack' || d.id === 'rarepack') {
    const card = drawCard(p.boss, d.id === 'rarepack' ? 2 : 0);
    const isNew = giveCard(p, card);
    lines.push(`🃏 ${cardLabel(card)}${isNew ? '  ✨ NEW' : `  (x${p.cards[card.id]})`}`);
  } else if (d.id === 'tome' || d.id === 'megatome') {
    const xp = d.id === 'tome' ? 500 : 5000;
    const lv = addXp(p, xp);
    lines.push(`✨ +${fmt(xp)} XP`);
    if (lv.after > lv.before) lines.push(`🎉 *LEVEL UP!* Lv *${lv.after}* • Max HP *${maxHpOf(p)}*`);
  } else if (d.id === 'scroll') {
    p.shield = Math.max(p.shield, t + 3 * HOUR);
    lines.push('🛡️ You are shielded from PvP for *3h*');
  } else if (d.id === 'elixir') {
    p.buffHunt = Math.min(1000, p.buffHunt + 10);
    lines.push(`🧪 Next *${p.buffHunt}* hunts pay double`);
  }
  lines.push(`💰 Balance: *$${fmt(p.money)}*`);
  return out(box(head, lines));
}

function cmdBuy(ctx: RpgContext, args: string[]): RpgResult {
  const { p } = ctx;
  const id = String(args[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!id) return cmdShop(ctx);
  const w = WEAPONS.find((x) => x.id === id);
  if (w) {
    if (p.owned.includes(w.id)) return out(box('🛒 *SHOP*', [`You already own the ${w.icon} *${w.name}*.`]));
    if (p.money < w.price) {
      return out(
        box('🛒 *SHOP*', [
          '❌ Not enough money.',
          `${w.icon} ${w.name}: *$${fmt(w.price)}*`,
          `💰 You have: *$${fmt(p.money)}*`,
        ])
      );
    }
    p.money -= w.price;
    p.owned.push(w.id);
    ctx.dirty = true;
    const s = statsOf(p);
    return out(
      box('🛒 *PURCHASE*', [
        `✅ Bought ${w.icon} *${w.name}* for *$${fmt(w.price)}*`,
        `⚔️ ATK +${w.atk} → *${s.atk}*`,
        `💥 Hit now: *${s.hit}*`,
        `💰 Balance: *$${fmt(p.money)}*`,
      ]),
      {
        visual: buildScene(p, ctx.t, 'status', 'WEAPON EQUIPPED', {
          subtitle: `${w.name} (+${fmt(w.atk)} ATK)`,
          accent: '#f59e0b',
          statusLines: [
            `Purchased: ${w.name} ($${fmt(w.price)})`,
            `Attack Power: ${s.atk}`,
            `Hit Damage: ${s.hit}`,
            `Wallet Balance: $${fmt(p.money)}`,
          ],
        }),
      }
    );
  }
  const pet = PETS.find((x) => x.id === id);
  if (pet) {
    const cur = PETS.findIndex((x) => x.id === p.pet);
    if (PETS.indexOf(pet) <= cur) {
      return out(box('🛒 *SHOP*', [`You already have ${PETS[cur].icon} *${PETS[cur].name}* (same or better tier).`]));
    }
    if (p.money < pet.price) {
      return out(
        box('🛒 *SHOP*', [
          '❌ Not enough money.',
          `${pet.icon} ${pet.name}: *$${fmt(pet.price)}*`,
          `💰 You have: *$${fmt(p.money)}*`,
        ])
      );
    }
    p.money -= pet.price;
    p.pet = pet.id;
    ctx.dirty = true;
    return out(
      box('🐾 *PET ADOPTED*', [
        `✅ ${pet.icon} *${pet.name}* joined you for *$${fmt(pet.price)}*`,
        `💰 +$${pet.bonus} per hunt`,
        `💥 +${pet.dmg} fight damage`,
        `🏦 Balance: *$${fmt(p.money)}*`,
      ]),
      {
        visual: buildScene(p, ctx.t, 'status', 'PET ADOPTED', {
          subtitle: `${pet.name} Companion Joined!`,
          accent: '#10b981',
          statusLines: [
            `Adopted: ${pet.name} ($${fmt(pet.price)})`,
            `Hunt Bonus: +$${pet.bonus}/hunt`,
            `Battle Damage: +${pet.dmg} DMG`,
            `Wallet Balance: $${fmt(p.money)}`,
          ],
        }),
      }
    );
  }
  const deal = DEAL_POOL.find((x) => x.id === id);
  if (deal) return buyDeal(ctx, deal);
  return out(box('🛒 *SHOP*', ['❓ Unknown item.', `See the list: *${ctx.P}rpg shop*`]));
}

function cmdUpgrade(ctx: RpgContext): RpgResult {
  const { p } = ctx;
  const U = CFG.upgrade;
  if (p.upgrades >= UPG_CAP) return out(box('🔧 *UPGRADE*', ['Maximum upgrades reached.']));
  const cost = U.base + p.upgrades * U.step;
  if (p.money < cost) {
    return out(box('🔧 *UPGRADE*', ['❌ Not enough money.', `💸 Cost: *$${fmt(cost)}*`, `💰 You have: *$${fmt(p.money)}*`]));
  }
  p.money -= cost;
  p.upgrades += 1;
  ctx.dirty = true;
  const s = statsOf(p);
  return out(
    box('🔧 *UPGRADE*', [
      `✅ Upgrade #${p.upgrades} complete!`,
      `⚔️ ATK +${U.atk} → *${s.atk}*   🛡️ DEF +${U.def} → *${s.def}*`,
      `❤️ Max HP +${U.hp} → *${s.maxhp}*`,
      `💸 Paid: *$${fmt(cost)}*`,
      `💰 Balance: *$${fmt(p.money)}*`,
      `🔜 Next upgrade: *$${fmt(U.base + p.upgrades * U.step)}*`,
    ]),
    {
      visual: buildScene(p, ctx.t, 'status', `FORGE UPGRADE #${p.upgrades}`, {
        subtitle: `+${U.atk} ATK · +${U.def} DEF · +${U.hp} MAX HP`,
        accent: '#38bdf8',
        statusLines: [
          `Upgrade #${p.upgrades} Complete ($${fmt(cost)})`,
          `ATK: ${s.atk}   DEF: ${s.def}   Max HP: ${s.maxhp}`,
          `Wallet Balance: $${fmt(p.money)}`,
          `Next Upgrade Cost: $${fmt(U.base + p.upgrades * U.step)}`,
        ],
      }),
    }
  );
}

function parseBet(arg: string | undefined, money: number): { err?: string; bet?: number } {
  const s = String(arg || '').toLowerCase().replace(/[$,_\s]/g, '');
  if (!s) return { err: 'usage' };
  if (s === 'all' || s === 'max') return { bet: Math.min(money, CFG.gamble.max) };
  const mt = /^(\d{1,15})(?:\.(\d{1,3}))?([km])?$/.exec(s);
  if (!mt || (mt[2] && !mt[3])) return { err: 'invalid' };
  const mult = mt[3] === 'k' ? 1e3 : mt[3] === 'm' ? 1e6 : 1;
  const n = Math.floor(Number(mt[1] + (mt[2] ? `.${mt[2]}` : '')) * mult + 1e-9);
  if (!Number.isSafeInteger(n) || n <= 0) return { err: 'invalid' };
  return { bet: n };
}

function cmdGamble(ctx: RpgContext, args: string[]): RpgResult {
  const { p, t, P } = ctx;
  const g = CFG.gamble;
  const usage = `Usage: *${P}rpg gamble <amount>*  (min $${g.min}, max $${fmt(g.max)})`;
  const pb = parseBet(args[0], p.money);
  if (pb.err === 'usage') return out(box('🎰 *GAMBLE*', [usage, `💰 You have: *$${fmt(p.money)}*`]));
  if (pb.err || pb.bet === undefined) return out(box('🎰 *GAMBLE*', ['❌ Invalid amount.', usage]));
  const left = cdLeft(p, 'gamble', t, g.cd);
  if (left) return cool('🎰', 'GAMBLE', left);
  const bet = pb.bet;
  if (bet < g.min) return out(box('🎰 *GAMBLE*', [`❌ Minimum bet is *$${g.min}*.`, `💰 You have: *$${fmt(p.money)}*`]));
  if (bet > g.max) return out(box('🎰 *GAMBLE*', [`❌ Maximum bet is *$${fmt(g.max)}*.`]));
  if (bet > p.money) return out(box('🎰 *GAMBLE*', ['❌ Not enough money.', `💰 You have: *$${fmt(p.money)}*`]));
  const rate = Math.floor(rand() * 81) + 20; // 20-100 %
  const roll = rand() * 100;
  const win = roll <= rate;
  const shown = (win ? Math.floor(roll * 100) / 100 : Math.ceil(roll * 100) / 100).toFixed(2);
  p.cd.gamble = t + g.cd;
  ctx.dirty = true;
  const lines = [`💵 Bet: *$${fmt(bet)}*`, `🎯 Rate: *${rate}%*`, `🎲 Roll: *${shown}*`];
  let prize = 0;
  if (win) {
    prize = Math.floor(bet * g.winMult + 1e-9);
    addMoney(p, prize);
    p.gWins += 1;
    p.gPlays += 1;
    p.gWon += prize;
    lines.push('✅ *YOU WIN!*  (roll ≤ rate)', `💰 *+$${fmt(prize)}*`);
  } else {
    p.money -= bet;
    p.gPlays += 1;
    p.gLost += bet;
    lines.push('❌ *YOU LOSE!*  (roll > rate)', `💸 *-$${fmt(bet)}*`);
  }
  lines.push(`🏦 Balance: *$${fmt(p.money)}*`, `⏳ Next gamble in *${fmtTime(g.cd)}*`);
  return out(box('🎰 *GAMBLE*', lines), {
    visual: buildScene(p, t, 'gamble', 'RPG CASINO', {
      gambleBet: bet,
      gambleRate: rate,
      gambleRoll: shown,
      gambleWin: win,
      gamblePrize: prize,
      accent: win ? '#10b981' : '#f43f5e',
      banner: win ? `Won +$${fmt(prize)}! Next bet in ${fmtTime(g.cd)}` : `Lost -$${fmt(bet)} · Next bet in ${fmtTime(g.cd)}`,
    }),
  });
}

function getTargetKey(m: RpgMessageContext, text?: string): string {
  const found: string[] = [];
  const push = (v: unknown) => {
    if (!v || String(v).endsWith('@g.us')) return;
    const k = normKey(String(v));
    if (k && !found.includes(k)) found.push(k);
  };
  const take = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(take);
    else if (isObj(v)) push(v.id || v.jid || v.user);
    else if (v) push(v);
  };
  try {
    take(m.mention);
  } catch {
    // Ignore
  }
  try {
    take(m.mentionedJid);
  } catch {
    // Ignore
  }
  const txt = String(text || '');
  if (!found.length) for (const mt of txt.matchAll(/@\+?(\d{5,20})/g)) push(mt[1]);
  if (!found.length) {
    try {
      const r = m.reply_message;
      if (r) {
        push(r.jid);
        push(r.sender);
        push(r.participant);
      }
    } catch {
      // Ignore
    }
  }
  if (!found.length) for (const mt of txt.matchAll(/(?:^|\s)\+?(\d{9,15})(?=\s|$)/g)) push(mt[1]);
  return found[0] || '';
}

function powerOf(p: RpgPlayer): number {
  const st = statsOf(p);
  return Math.max(1, st.hit + st.def * 3 + Math.floor(st.maxhp / 5));
}

function cmdAttack(ctx: RpgContext, rawText: string): RpgResult {
  const { p, db, t, P, key } = ctx;
  const A = CFG.attack;
  const head = '🥷 *ATTACK*';
  const tkey = getTargetKey(ctx.m, rawText);
  if (!tkey) {
    return out(
      box(head, [
        `Mention a player: *${P}rpg attack @user*`,
        'or reply to their message with *' + P + 'rpg attack*',
      ])
    );
  }
  if (tkey === key) return out(box(head, ['❌ You cannot attack yourself.']));
  const tgt = has(db.players, tkey) && isObj(db.players[tkey]) ? fixPlayer(db.players[tkey]) : null;
  if (!tgt) {
    return out(box(head, ['❌ That player has not started the RPG yet.', `They must type *${P}rpg* once first.`]));
  }
  if (p.money < A.minMoney) {
    return out(box(head, [`❌ You need at least *$${A.minMoney}* to attack.`, `💰 You have: *$${fmt(p.money)}*`]));
  }
  const tjid = tgt.jid || `${tkey}@s.whatsapp.net`;
  let tl = (p.atkCd[tkey] || 0) - t;
  if (tl > A.targetCdMax) {
    p.atkCd[tkey] = t + A.targetCdMax;
    tl = A.targetCdMax;
  }
  if (tl > 0) {
    return out(
      box(head, [
        '⏳ You already attacked this player recently.',
        `⌛ You can hit @${tkey} again in *${fmtTime(tl)}*`,
        '💡 Other players are fair game right now.',
      ]),
      { mentions: [tjid] }
    );
  }
  if (tgt.shield > t) {
    return out(
      box(head, [`🛡️ @${tkey} is shielded for *${fmtTime(Math.min(tgt.shield - t, A.shieldMax))}*`]),
      { mentions: [tjid] }
    );
  }
  if (tgt.money < A.minMoney) {
    return out(box(head, [`❌ Target needs at least *$${A.minMoney}* to be attacked.`]));
  }

  const cdMs = randInt(A.targetCdMin / SEC, A.targetCdMax / SEC) * SEC;
  p.atkCd[tkey] = t + cdMs;
  for (const k of Object.keys(p.atkCd)) if (p.atkCd[k] <= t) delete p.atkCd[k];
  ctx.dirty = true;

  const powA = powerOf(p);
  const powD = powerOf(tgt);
  const ratio = Math.pow(powA / powD, A.powerExp);
  const chance = Math.min(A.maxChance, Math.max(A.minChance, ratio / (1 + ratio)));
  const attackerWins = rand() < chance;
  const powTxt = `📊 Power: you *${fmt(powA)}* vs them *${fmt(powD)}*  (${Math.round(chance * 100)}% win chance)`;
  const winner = attackerWins ? p : tgt;
  const loser = attackerWins ? tgt : p;
  const amount = Math.max(1, Math.min(Math.floor(loser.money * A.pct), MONEY_CAP - winner.money));
  loser.money -= amount;
  winner.money += amount;
  const pctTxt = `${Math.round(A.pct * 100)}%`;

  if (attackerWins) {
    p.aWins += 1;
    const shieldMs = randInt(A.shieldMin / MIN, A.shieldMax / MIN) * MIN;
    tgt.shield = t + shieldMs;
    tgt.robbedBy[key] = t;
    for (const k of Object.keys(tgt.robbedBy)) {
      if (t - tgt.robbedBy[k] > CFG.bounty.window) delete tgt.robbedBy[k];
    }
    settleBounties(db, tgt, t);
    const claim = tgt.bounty.filter((b) => b.exp > t && b.by !== key);
    const bounty = claim.reduce((n, b) => n + b.amt, 0);
    if (bounty) {
      tgt.bounty = tgt.bounty.filter((b) => !(b.exp > t && b.by !== key));
      addMoney(p, bounty);
    }
    const lines = [
      `✅ *VICTORY!* You beat @${tkey}`,
      powTxt,
      `💰 You took *$${fmt(amount)}*  (${pctTxt} of their money)`,
      `🛡️ @${tkey} is shielded for *${fmtTime(shieldMs)}*`,
    ];
    if (bounty) lines.push(`🎯 *BOUNTY CLAIMED!* +*$${fmt(bounty)}*`);
    lines.push(`🏦 Balance: *$${fmt(p.money)}*`, `⏳ Hit @${tkey} again in *${fmtTime(cdMs)}*  (others: now)`);
    return out(box(head, lines), {
      mentions: [tjid],
      visual: buildScene(p, t, 'attack', 'PVP DUEL', {
        pvpTargetName: displayName(tgt),
        pvpYourPower: powA,
        pvpTargetPower: powD,
        pvpChance: Math.round(chance * 100),
        pvpWin: true,
        pvpLoot: amount,
        accent: '#10b981',
        banner: `Beat ${displayName(tgt)} and took $${fmt(amount)}!`,
      }),
    });
  }

  return out(
    box(head, [
      `❌ *DEFEATED!* @${tkey} beat you`,
      powTxt,
      `💸 They took *$${fmt(amount)}*  (${pctTxt} of your money)`,
      `🏦 Balance: *$${fmt(p.money)}*`,
      `⏳ Hit @${tkey} again in *${fmtTime(cdMs)}*  (others: now)`,
    ]),
    {
      mentions: [tjid],
      visual: buildScene(p, t, 'attack', 'PVP DUEL', {
        pvpTargetName: displayName(tgt),
        pvpYourPower: powA,
        pvpTargetPower: powD,
        pvpChance: Math.round(chance * 100),
        pvpWin: false,
        pvpLoot: amount,
        accent: '#f43f5e',
        banner: `${displayName(tgt)} defended and took $${fmt(amount)}!`,
      }),
    }
  );
}

function checkAch(p: RpgPlayer) {
  const fresh: typeof ACHS = [];
  for (const a of ACHS) {
    if (p.ach.includes(a.id) || a.val(p) < a.goal) continue;
    p.ach.push(a.id);
    addMoney(p, a.reward);
    fresh.push(a);
  }
  return fresh;
}

const achBanner = (list: typeof ACHS) => {
  const lines: string[] = [];
  list.slice(0, 5).forEach((a, i) => {
    if (i) lines.push('');
    lines.push(
      `${a.icon} *${a.name}* — ${a.desc}`,
      `💰 Reward: +*$${fmt(a.reward)}*`,
      `🏷️ Title unlocked: *${a.title}*  (title ${a.tid})`
    );
  });
  if (list.length > 5) {
    lines.push('', `…and *${list.length - 5}* more (total +*$${fmt(list.slice(5).reduce((n, a) => n + a.reward, 0))}*)`);
  }
  return box('🏅 *ACHIEVEMENT UNLOCKED*', lines);
};

function cmdAch(ctx: RpgContext, args: string[]): RpgResult {
  const { p, P } = ctx;
  const fresh = checkAch(p);
  if (fresh.length) ctx.dirty = true;
  const per = 12;
  const pages = Math.ceil(ACHS.length / per);
  const page = toInt(args && args[0], 1, pages, 1);
  const done = ACHS.filter((a) => p.ach.includes(a.id));
  const lines = [
    `🏅 Unlocked *${done.length}/${ACHS.length}*  •  Earned *$${fmt(done.reduce((n, a) => n + a.reward, 0))}*`,
    `📄 Page *${page}/${pages}*`,
    '',
  ];
  for (const a of ACHS.slice((page - 1) * per, page * per)) {
    if (p.ach.includes(a.id)) lines.push(`✅ ${a.icon} *${a.name}* — ${a.desc}`);
    else lines.push(`🔒 ${a.icon} ${a.name} — ${a.desc}  (${fmt(Math.min(a.val(p), a.goal))}/${fmt(a.goal)}) • +$${fmt(a.reward)}`);
  }
  lines.push('', `More pages: *${P}rpg ach <1-${pages}>*`);
  const body = box('🏅 *ACHIEVEMENTS*', lines);
  return out(fresh.length ? `${achBanner(fresh)}\n\n${body}` : body);
}

function cmdTitle(ctx: RpgContext, args: string[]): RpgResult {
  const { p, P } = ctx;
  const fresh = checkAch(p);
  if (fresh.length) ctx.dirty = true;
  const pre = fresh.length ? `${achBanner(fresh)}\n\n` : '';
  const arg = String((args && args[0]) || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (arg && !/^\d+$/.test(arg)) {
    if (['none', 'off', 'remove', 'clear'].includes(arg)) {
      p.title = null;
      ctx.dirty = true;
      return out(pre + box('🏷️ *TITLE*', ['Title removed.']));
    }
    const t = TITLES.find((x) => x.id === arg);
    if (!t) return out(pre + box('🏷️ *TITLE*', ['❓ Unknown title.', `See the list: *${P}rpg titles*`]));
    if (!titleUnlocked(p, t)) {
      const a = ACHS.find((x) => x.id === t.ach);
      return out(
        pre +
          box('🏷️ *TITLE*', [
            `🔒 *${t.name}* is locked.`,
            a ? `Unlock it with the *${a.name}* achievement: ${a.desc}.` : 'Unlock its achievement first.',
          ])
      );
    }
    p.title = t.id;
    ctx.dirty = true;
    return out(
      pre +
        box('🏷️ *TITLE*', [
          `✅ You are now ${t.icon} *${t.name}*`,
          'It shows on your profile and the leaderboard.',
        ])
    );
  }
  const per = 15;
  const pages = Math.ceil(TITLES.length / per);
  const page = toInt(arg, 1, pages, 1);
  const owned = TITLES.filter((t) => titleUnlocked(p, t)).length;
  const lines = [
    `🏷️ Equipped: *${titleTag(p) ? titleTag(p).slice(1, -1) : 'none'}*`,
    `🔓 Unlocked *${owned}/${TITLES.length}*  •  📄 Page *${page}/${pages}*`,
    '',
  ];
  for (const t of TITLES.slice((page - 1) * per, page * per)) {
    if (titleUnlocked(p, t)) {
      lines.push(`${t.id === p.title ? '⭐' : '✅'} ${t.icon} *${t.name}* — ${P}rpg title ${t.id}`);
    } else {
      const ach = ACHS.find((a) => a.id === t.ach);
      lines.push(`🔒 ${t.icon} ${t.name} — ${ach ? ach.desc : ''}`);
    }
  }
  lines.push('', `More pages: *${P}rpg titles <1-${pages}>*`, `Remove: *${P}rpg title none*`);
  return out(pre + box('🏷️ *TITLES*', lines));
}

function cmdQuests(ctx: RpgContext): RpgResult {
  const { p, P } = ctx;
  const ready = questsReady(p);
  const lines = [`📜 Completed *${questsDone(p)}/${QUEST_TOTAL}*  •  🎁 Ready to claim: *${ready}*`, ''];
  for (const L of QL) {
    const i = p.qd[L.key] || 0;
    if (i >= L.tiers.length) {
      lines.push(`🏆 ${L.icon} *${L.name}* — all ${L.tiers.length} done!`);
      continue;
    }
    const [goal, reward] = L.tiers[i];
    const cur = L.val(p);
    lines.push(
      `${cur >= goal ? '✅ *READY*' : '🔹'} ${L.icon} *${L.name} ${roman(i + 1)}* — ${L.text(goal)}  (${fmt(Math.min(cur, goal))}/${fmt(goal)}) • +$${fmt(reward)}`
    );
  }
  lines.push('', ready ? `🎁 Collect with *${P}rpg claim*` : `Finish a quest, then use *${P}rpg claim*`);
  return out(box('📜 *QUEST BOARD*', lines));
}

function cmdClaim(ctx: RpgContext): RpgResult {
  const { p } = ctx;
  const got: string[] = [];
  let total = 0;
  for (const L of QL) {
    const cur = L.val(p);
    let i = p.qd[L.key] || 0;
    while (i < L.tiers.length && cur >= L.tiers[i][0]) {
      got.push(`${L.icon} ${L.name} ${roman(i + 1)}  +$${fmt(L.tiers[i][1])}`);
      total += L.tiers[i][1];
      i++;
    }
    p.qd[L.key] = i;
  }
  if (!got.length) {
    return out(box('🎁 *CLAIM QUESTS*', ['No finished quests yet.', `See the board: *${ctx.P}rpg quests*`]));
  }
  addMoney(p, total);
  ctx.dirty = true;
  const lines = got.slice(0, 10);
  if (got.length > 10) lines.push(`…and *${got.length - 10}* more`);
  lines.push('', `✅ Claimed *${got.length}* quest${got.length > 1 ? 's' : ''}`, `💰 Reward: +*$${fmt(total)}*`, `🏦 Balance: *$${fmt(p.money)}*`);
  return out(box('🎁 *QUESTS CLAIMED*', lines));
}

// ═══════════ CARDS / TRADES / COINFLIP / BOUNTY / LOTTERY / BANK / GOLDEN ═══════════
interface GoldenSpawn {
  until: number;
  hit: Set<string>;
  animal: string;
}

type ItemRef = { money: number; card?: undefined } | { card: number; money?: undefined };

type Offer =
  | { type: 'trade'; from: string; to: string; give: ItemRef; take: ItemRef; exp: number; at: number }
  | { type: 'cf'; from: string; to: string; amt: number; exp: number; at: number };

const golden = new Map<string, GoldenSpawn>();
const offers = new Map<string, Offer>();
const noAt = (args: string[]) => args.filter((a) => !a.startsWith('@'));

function parseAmt(arg: string | undefined, allValue: number): { err?: string; n?: number } {
  const x = String(arg || '').toLowerCase().replace(/[$,_\s]/g, '');
  if (!x) return { err: 'usage' };
  if (x === 'all' || x === 'max') return { n: allValue };
  const mt = /^(\d{1,15})(?:\.(\d{1,3}))?([km])?$/.exec(x);
  if (!mt || (mt[2] && !mt[3])) return { err: 'invalid' };
  const mult = mt[3] === 'k' ? 1e3 : mt[3] === 'm' ? 1e6 : 1;
  const n = Math.floor(Number(mt[1] + (mt[2] ? `.${mt[2]}` : '')) * mult + 1e-9);
  if (!Number.isSafeInteger(n) || n <= 0) return { err: 'invalid' };
  return { n };
}

type TargetLookup =
  | { err: 'none' | 'self' | 'unknown'; tkey?: undefined; tgt?: undefined; jid?: undefined }
  | { err?: undefined; tkey: string; tgt: RpgPlayer; jid: string };

function findTarget(ctx: RpgContext, rawText: string): TargetLookup {
  const tkey = getTargetKey(ctx.m, rawText);
  if (!tkey) return { err: 'none' };
  if (tkey === ctx.key) return { err: 'self' };
  const tgt = has(ctx.db.players, tkey) && isObj(ctx.db.players[tkey]) ? fixPlayer(ctx.db.players[tkey]) : null;
  if (!tgt) return { err: 'unknown' };
  return { tkey, tgt, jid: tgt.jid || `${tkey}@s.whatsapp.net` };
}

const targetErr = (head: string, err: 'none' | 'self' | 'unknown', usage: string) =>
  out(box(head, [err === 'none' ? usage : err === 'self' ? '❌ You cannot target yourself.' : '❌ That player has not started the RPG yet.']));

let lastSweep = 0;
function tickGlobal(ctx: RpgContext) {
  try {
    const { db, t } = ctx;
    if (!isObj(db.lottery)) {
      db.lottery = { endsAt: t + CFG.lottery.every, entries: [], pot: 0, last: null };
      ctx.dirty = true;
    }
    const L = db.lottery;
    if (t >= L.endsAt) {
      ctx.dirty = true;
      if (L.entries.length >= 2) {
        const wk = L.entries[randInt(0, L.entries.length - 1)];
        const prize = Math.floor(L.entries.length * CFG.lottery.ticket * (1 + CFG.lottery.bonus));
        const w = has(db.players, wk) && isObj(db.players[wk]) ? fixPlayer(db.players[wk]) : null;
        if (w) {
          addMoney(w, prize);
          w.notices.push(`🎟️ You WON the lottery! +$${fmt(prize)}`);
          w.notices = w.notices.slice(-3);
        }
        L.last = { key: wk, name: w ? displayName(w) : 'Player', prize, n: L.entries.length, t };
        L.entries = [];
        L.pot = 0;
      }
      L.endsAt = t + CFG.lottery.every;
    }
    if (t - lastSweep > 60 * SEC) {
      lastSweep = t;
      for (const k of Object.keys(db.players)) {
        const x = db.players[k];
        if (isObj(x) && Array.isArray(x.bounty) && x.bounty.length && settleBounties(db, x, t)) ctx.dirty = true;
      }
    }
    const day = dayKey(t);
    if (!isObj(db.deals) || db.deals.day !== day) {
      db.deals = rollDeals(day);
      ctx.dirty = true;
    }
  } catch (e) {
    console.error('[RPG] tick error:', e);
  }
}

function cmdHit(ctx: RpgContext): RpgResult {
  const { p, t, key } = ctx;
  const head = '🌟 *GOLDEN ANIMAL*';
  const ev = golden.get(ctx.m.jid);
  if (!ev || t > ev.until) {
    return out(box(head, ['No golden animal here right now.', 'Keep hunting — 1% of hunts spawn one!']));
  }
  if (ev.hit.has(key)) return out(box(head, ['You already hit this one!']));
  ev.hit.add(key);
  addMoney(p, CFG.golden.reward);
  ctx.dirty = true;
  return out(
    box(head, [
      `💥 You hit the *${ev.animal}*!`,
      `💰 +*$${CFG.golden.reward}*`,
      `👥 Hits so far: *${ev.hit.size}*`,
      `⏳ *${fmtTime(ev.until - t)}* left`,
    ])
  );
}

function cmdCollection(ctx: RpgContext, args: string[], rawText: string): RpgResult {
  const { P } = ctx;
  const f = findTarget(ctx, rawText);
  let who = ctx.p;
  if (f.err === 'unknown') return out(box('🃏 *COLLECTION*', ['❌ That player has not started the RPG yet.']));
  if (!f.err && f.tgt) who = f.tgt;
  const toks = noAt(args).map((x) => x.toLowerCase());
  const ti = CARD_TIERS.findIndex((T) => T.id === toks[0] || T.name.toLowerCase() === toks[0]);
  const own = who.cards;
  const total = Object.values(own).reduce((a, b) => a + b, 0);
  const uniq = Object.keys(own).length;
  const owner = who === ctx.p ? 'Your' : `${displayName(who)}'s`;

  if (ti >= 0) {
    const T = CARD_TIERS[ti];
    const list = CARDS.filter((c) => c.tier === ti);
    const lines = [`${T.icon} *${T.name}*  —  ${list.filter((c) => own[c.id]).length}/${list.length} collected`, ''];
    for (const c of list) {
      lines.push(own[c.id] ? `✅ #${c.id} ${c.name}${own[c.id] > 1 ? ` ×${own[c.id]}` : ''}` : `🔒 #${c.id} ${c.name}`);
    }
    return out(box(`🃏 *${owner.toUpperCase()} ${T.name.toUpperCase()} CARDS*`, lines));
  }

  const score = CARDS.reduce((n, c) => n + (own[c.id] || 0) * (c.tier + 1) * (c.tier + 1), 0);
  const lines = [
    `🃏 Unique *${uniq}/${CARDS.length}* (${Math.floor((uniq / CARDS.length) * 100)}%)  •  Total *${fmt(total)}*`,
    `⭐ Collection score: *${fmt(score)}*`,
    '',
  ];
  CARD_TIERS.forEach((T, i) => {
    const list = CARDS.filter((c) => c.tier === i);
    lines.push(`${T.icon} ${T.name}: *${list.filter((c) => own[c.id]).length}/${list.length}*`);
  });
  const best = CARDS.filter((c) => own[c.id])
    .sort((a, b) => b.tier - a.tier || a.id - b.id)
    .slice(0, 5);
  if (best.length) {
    lines.push('', '🔥 *Best pulls*', ...best.map((c) => `${CARD_TIERS[c.tier].icon} ${c.name}${own[c.id] > 1 ? ` ×${own[c.id]}` : ''}`));
  } else {
    lines.push('', 'No cards yet — beat a boss to get one!');
  }
  lines.push('', `Tier list: *${P}rpg collection <common|uncommon|rare|epic|legendary|mythic|god>*`);
  const tierColors = ['#94a3b8', '#34d399', '#38bdf8', '#c084fc', '#fbbf24', '#f43f5e', '#22d3ee'];
  return out(box(`🃏 *${owner.toUpperCase()} COLLECTION*`, lines), {
    visual: buildScene(ctx.p, ctx.t, 'collection', 'CARD COLLECTION', {
      cardTiers: CARD_TIERS.map((T, i) => {
        const tierCards = CARDS.filter((c) => c.tier === i);
        return {
          name: T.name,
          count: tierCards.filter((c) => own[c.id]).length,
          total: tierCards.length,
          color: tierColors[i] || '#94a3b8',
        };
      }),
      cardBest: best.map((c) => ({
        name: c.name,
        tier: CARD_TIERS[c.tier].name,
        qty: own[c.id] || 1,
      })),
      accent: '#c084fc',
      banner: `${uniq}/${CARDS.length} unique cards · Score ${fmt(score)}`,
    }),
  });
}

function parseItem(tok?: string): ItemRef | null {
  let m = /^\$(\d{1,12})$/.exec(tok || '');
  if (m && Number(m[1]) > 0) return { money: Number(m[1]) };
  m = /^#?(\d{1,3})$/.exec(tok || '');
  if (m) {
    const id = Number(m[1]);
    if (id >= 1 && id <= CARDS.length) return { card: id };
  }
  return null;
}

const itemTxt = (it: ItemRef) => (it.card ? cardLabel(CARDS[it.card - 1]) : `*$${fmt(it.money || 0)}*`);
const holds = (pl: RpgPlayer, it: ItemRef) => (it.card ? (pl.cards[it.card] || 0) >= 1 : pl.money >= (it.money || 0));

function moveItem(src: RpgPlayer, dst: RpgPlayer, it: ItemRef) {
  if (it.card) {
    src.cards[it.card] -= 1;
    if (src.cards[it.card] <= 0) delete src.cards[it.card];
    dst.cards[it.card] = Math.min(1e6, (dst.cards[it.card] || 0) + 1);
  } else if (it.money) {
    src.money -= it.money;
    dst.money = Math.min(MONEY_CAP, dst.money + it.money);
  }
}

function cmdTrade(ctx: RpgContext, args: string[], rawText: string): RpgResult {
  const { p, t, P, key } = ctx;
  const head = '🔁 *TRADE*';
  const usage = `*${P}rpg trade @user <your card#> <their card# or $money>*  (or *$money* for their card)`;
  const f = findTarget(ctx, rawText);
  if (f.err) return targetErr(head, f.err, usage);
  const toks = noAt(args);
  const give = parseItem(toks[0]);
  const take = parseItem(toks[1]);
  if (!give || !take || (give.money && take.money)) {
    return out(box(head, ['❌ Invalid trade.', usage, `Card numbers are in *${P}rpg collection <tier>*`]));
  }
  if (!holds(p, give)) return out(box(head, ['❌ You do not have that to give.']));
  if (!holds(f.tgt, take)) return out(box(head, ['❌ They do not have that to give.']));
  offers.set(key, { type: 'trade', from: key, to: f.tkey, give, take, exp: t + CFG.trade.ttl, at: t });
  return out(
    box(head, [
      `📨 Offer sent to @${f.tkey}`,
      `🎁 You give: ${itemTxt(give)}`,
      `🎯 You get: ${itemTxt(take)}`,
      `⏳ They have *${fmtTime(CFG.trade.ttl)}* — *${P}rpg accept*`,
    ]),
    { mentions: [f.jid] }
  );
}

function pendingFor(key: string, t: number): Offer | null {
  let best: Offer | null = null;
  for (const [k, o] of offers) {
    if (o.exp <= t) {
      offers.delete(k);
      continue;
    }
    if (o.to === key && (!best || o.at > best.at)) best = o;
  }
  return best;
}

function cmdAccept(ctx: RpgContext): RpgResult {
  const { p, db, t, key } = ctx;
  const o = pendingFor(key, t);
  if (!o) return out(box('📨 *OFFERS*', ['No pending offers for you.']));
  const from = has(db.players, o.from) && isObj(db.players[o.from]) ? fixPlayer(db.players[o.from]) : null;
  offers.delete(o.from);
  if (!from) return out(box('📨 *OFFERS*', ['❌ That player is gone. Offer cancelled.']));
  const mentions = [from.jid || `${o.from}@s.whatsapp.net`];

  if (o.type === 'cf') {
    const head = '🪙 *COINFLIP*';
    if (from.money < o.amt || p.money < o.amt) {
      return out(box(head, ['❌ One of you no longer has enough money. Cancelled.']), { mentions });
    }
    const fromWins = rand() < 0.5;
    const w = fromWins ? from : p;
    const l = fromWins ? p : from;
    const amt = Math.min(o.amt, MONEY_CAP - w.money);
    l.money -= amt;
    w.money += amt;
    w.gPlays += 1;
    l.gPlays += 1;
    w.gWon += amt;
    l.gLost += amt;
    ctx.dirty = true;
    return out(
      box(head, [
        `🪙 @${o.from} vs you for *$${fmt(o.amt)}*`,
        `🏆 Winner: *${displayName(w)}*`,
        `💰 Takes *$${fmt(amt)}*`,
        `🏦 Your balance: *$${fmt(p.money)}*`,
      ]),
      { mentions }
    );
  }

  const head = '🔁 *TRADE*';
  if (!holds(from, o.give) || !holds(p, o.take)) {
    return out(box(head, ['❌ Someone no longer has the items. Trade cancelled.']), { mentions });
  }
  moveItem(from, p, o.give);
  moveItem(p, from, o.take);
  ctx.dirty = true;
  return out(
    box(head, [`✅ Trade complete with @${o.from}`, `📥 You got: ${itemTxt(o.give)}`, `📤 You gave: ${itemTxt(o.take)}`]),
    { mentions }
  );
}

function cmdDecline(ctx: RpgContext): RpgResult {
  const o = pendingFor(ctx.key, ctx.t);
  if (!o) return out(box('📨 *OFFERS*', ['No pending offers for you.']));
  offers.delete(o.from);
  return out(
    box('📨 *OFFERS*', [`❌ You declined the ${o.type === 'cf' ? 'coinflip' : 'trade'} from @${o.from}.`]),
    { mentions: [`${o.from}@s.whatsapp.net`] }
  );
}

function cmdCf(ctx: RpgContext, args: string[], rawText: string): RpgResult {
  const { p, t, P, key } = ctx;
  const head = '🪙 *COINFLIP*';
  const sub = String(args[0] || '').toLowerCase();
  if (sub === 'accept') return cmdAccept(ctx);
  if (sub === 'decline') return cmdDecline(ctx);
  const usage = `*${P}rpg cf @user <amount>*  ($${CFG.cf.min}-$${fmt(CFG.cf.max)})`;
  const f = findTarget(ctx, rawText);
  if (f.err) return targetErr(head, f.err, usage);
  const pa = parseAmt(noAt(args)[0], 0);
  if (pa.err || !pa.n) return out(box(head, ['❌ Invalid amount.', usage]));
  const amt = pa.n;
  if (amt < CFG.cf.min || amt > CFG.cf.max) {
    return out(box(head, [`❌ Bet between *$${CFG.cf.min}* and *$${fmt(CFG.cf.max)}*.`]));
  }
  const left = cdLeft(p, 'cf', t, CFG.cf.cd);
  if (left) return cool('🪙', 'COINFLIP', left);
  if (p.money < amt) return out(box(head, ['❌ Not enough money.', `💰 You have: *$${fmt(p.money)}*`]));
  if (f.tgt.money < amt) {
    return out(box(head, [`❌ @${f.tkey} does not have *$${fmt(amt)}*.`]), { mentions: [f.jid] });
  }
  p.cd.cf = t + CFG.cf.cd;
  ctx.dirty = true;
  offers.set(key, { type: 'cf', from: key, to: f.tkey, amt, exp: t + CFG.cf.ttl, at: t });
  return out(
    box(head, [
      `🪙 You challenged @${f.tkey} for *$${fmt(amt)}*`,
      'Winner takes all (50/50).',
      `⏳ They have *${fmtTime(CFG.cf.ttl)}* — *${P}rpg accept*`,
    ]),
    { mentions: [f.jid] }
  );
}

function settleBounties(db: RpgDb, tgt: RpgPlayer, t: number): boolean {
  const keep: RpgBounty[] = [];
  let changed = false;
  for (const b of tgt.bounty) {
    if (b.exp > t) keep.push(b);
    else {
      const pl = has(db.players, b.by) && isObj(db.players[b.by]) ? db.players[b.by] : null;
      if (pl) addMoney(pl, b.amt);
      changed = true;
    }
  }
  if (changed) tgt.bounty = keep;
  return changed;
}

function cmdBounty(ctx: RpgContext, args: string[], rawText: string): RpgResult {
  const { p, db, t, P, key } = ctx;
  const head = '🎯 *BOUNTY*';
  const usage = `*${P}rpg bounty @user <amount>*  — only on someone who robbed you in the last 7 days`;
  const f = findTarget(ctx, rawText);
  if (f.err) return targetErr(head, f.err, usage);
  const robbedAt = p.robbedBy[f.tkey] || 0;
  if (!robbedAt || t - robbedAt > CFG.bounty.window) {
    return out(box(head, ['❌ You can only put a bounty on someone who robbed you in the last 7 days.']));
  }
  const pa = parseAmt(noAt(args)[0], 0);
  if (pa.err || !pa.n) return out(box(head, ['❌ Invalid amount.', usage]));
  const amt = pa.n;
  if (amt < CFG.bounty.min || amt > CFG.bounty.max) {
    return out(box(head, [`❌ Bounty must be *$${CFG.bounty.min}* - *$${fmt(CFG.bounty.max)}*.`]));
  }
  if (p.money < amt) return out(box(head, ['❌ Not enough money.', `💰 You have: *$${fmt(p.money)}*`]));
  if (settleBounties(db, f.tgt, t)) ctx.dirty = true;
  if (f.tgt.bounty.length >= CFG.bounty.maxEntries) {
    return out(box(head, ['❌ This player already has the maximum number of bounties.']));
  }
  p.money -= amt;
  f.tgt.bounty.push({ by: key, amt, exp: t + CFG.bounty.ttl });
  ctx.dirty = true;
  const total = f.tgt.bounty.filter((b) => b.exp > t).reduce((n, b) => n + b.amt, 0);
  return out(
    box(head, [
      `🎯 Bounty placed on @${f.tkey}: *$${fmt(amt)}*`,
      `💰 Total on their head: *$${fmt(total)}*`,
      'Anyone who beats them with an attack claims it.',
      `⏳ Unclaimed bounties are refunded after *${fmtTime(CFG.bounty.ttl)}*.`,
    ]),
    { mentions: [f.jid] }
  );
}

function cmdBounties(ctx: RpgContext): RpgResult {
  const { db, t, P } = ctx;
  const rows: Array<{ name: string; tail: string; amt: number; exp: number }> = [];
  for (const k of Object.keys(db.players)) {
    const x = db.players[k];
    if (!isObj(x) || !Array.isArray(x.bounty) || !x.bounty.length) continue;
    const act = x.bounty.filter((b) => b.exp > t);
    if (!act.length) continue;
    rows.push({
      name: displayName(x),
      tail: String(k).slice(-4),
      amt: act.reduce((n, b) => n + b.amt, 0),
      exp: Math.max(...act.map((b) => b.exp)),
    });
  }
  rows.sort((a, b) => b.amt - a.amt);
  if (!rows.length) {
    return out(box('🎯 *BOUNTIES*', ['No active bounties.', `Get robbed? Use *${P}rpg bounty @user <amt>*.`]));
  }
  const lines = rows
    .slice(0, 10)
    .map((r, i) => `*${i + 1}.* ${r.name} (…${r.tail}) — *$${fmt(r.amt)}*  _(${fmtTime(r.exp - t)} left)_`);
  lines.push('', `Beat them with *${P}rpg attack @user* to claim it.`);
  return out(box('🎯 *ACTIVE BOUNTIES*', lines));
}

function cmdLottery(ctx: RpgContext, args: string[]): RpgResult {
  const { p, db, t, P, key } = ctx;
  const L = db.lottery!;
  const C = CFG.lottery;
  const head = '🎟️ *LOTTERY*';
  const prize = (n: number) => Math.floor(n * C.ticket * (1 + C.bonus));
  if (String(args[0] || '').toLowerCase() === 'join') {
    if (L.entries.includes(key)) {
      return out(box(head, ['You are already in this round.', `⏳ Draw in *${fmtTime(L.endsAt - t)}*`]));
    }
    if (p.money < C.ticket) {
      return out(box(head, [`❌ Entry costs *$${C.ticket}*.`, `💰 You have: *$${fmt(p.money)}*`]));
    }
    p.money -= C.ticket;
    L.entries.push(key);
    L.pot = L.entries.length * C.ticket;
    ctx.dirty = true;
    return out(
      box(head, [
        `✅ You joined for *$${C.ticket}*`,
        `👥 Players: *${L.entries.length}*  •  Prize: *$${fmt(prize(L.entries.length))}*`,
        `⏳ Draw in *${fmtTime(L.endsAt - t)}*`,
      ])
    );
  }
  const lines = [
    `💰 Prize pot: *$${fmt(prize(L.entries.length))}*  (+${Math.round(C.bonus * 100)}% bonus)`,
    `👥 Players: *${L.entries.length}*${L.entries.includes(key) ? '  (you are in ✅)' : ''}`,
    `⏳ Draw in *${fmtTime(L.endsAt - t)}*  (needs 2+ players)`,
    `🎫 Join: *${P}rpg lottery join*  ($${C.ticket})`,
  ];
  if (L.last) lines.push('', `🏆 Last winner: *${L.last.name}* — $${fmt(L.last.prize)}  (${L.last.n} players)`);
  return out(box(head, lines), {
    visual: buildScene(p, t, 'lottery', 'GRAND LOTTERY', {
      subtitle: `Draw in ${fmtTime(L.endsAt - t)}`,
      accent: '#fbbf24',
      statusLines: [
        `Prize Pot: $${fmt(prize(L.entries.length))} (+${Math.round(C.bonus * 100)}% bonus)`,
        `Players Entered: ${L.entries.length} ${L.entries.includes(key) ? '(YOU ARE IN)' : ''}`,
        `Ticket Price: $${C.ticket} (.rpg lottery join)`,
        L.last ? `Last Winner: ${L.last.name} — $${fmt(L.last.prize)}` : 'Be the first winner!',
      ],
    }),
  });
}

function bankInfo(p: RpgPlayer, t: number) {
  const b = p.bank;
  const days = b.principal > 0 ? Math.min(CFG.bank.maxDays, Math.floor(Math.max(0, t - b.since) / DAY)) : 0;
  const interest = Math.floor(b.principal * CFG.bank.rate * days);
  return {
    principal: b.principal,
    days,
    interest,
    total: b.principal + interest,
    unlockIn: b.principal > 0 ? Math.max(0, b.since + CFG.bank.lock - t) : 0,
  };
}

function cmdBank(ctx: RpgContext, args: string[]): RpgResult {
  const { p, t, P } = ctx;
  const B = CFG.bank;
  const head = '🏦 *BANK*';
  const sub = String(args[0] || '').toLowerCase();
  const info = bankInfo(p, t);
  if (sub === 'deposit' || sub === 'dep') {
    const pa = parseAmt(args[1], p.money);
    if (pa.err || !pa.n) {
      return out(box(head, ['❌ Invalid amount.', `Usage: *${P}rpg bank deposit <amount>*  (min $${B.min})`]));
    }
    if (pa.n < B.min) return out(box(head, [`❌ Minimum deposit is *$${B.min}*.`]));
    if (pa.n > p.money) return out(box(head, ['❌ Not enough money.', `💰 You have: *$${fmt(p.money)}*`]));
    if (info.total + pa.n > B.maxDeposit) {
      return out(
        box(head, [
          `❌ The bank holds at most *$${fmt(B.maxDeposit)}* per player.`,
          `Room left: *$${fmt(Math.max(0, B.maxDeposit - info.total))}*`,
        ])
      );
    }
    p.money -= pa.n;
    p.bank.principal = info.total + pa.n;
    p.bank.since = t;
    ctx.dirty = true;
    return out(
      box(head, [
        `✅ Deposited *$${fmt(pa.n)}*`,
        `🏦 Balance: *$${fmt(p.bank.principal)}*`,
        `📈 ${Math.round(B.rate * 100)}% per day (max ${B.maxDays} days)`,
        `🔒 Locked for *${fmtTime(B.lock)}*`,
        `💰 Wallet: *$${fmt(p.money)}*`,
      ])
    );
  }
  if (sub === 'withdraw' || sub === 'wd') {
    if (!info.principal) return out(box(head, ['Your bank account is empty.']));
    if (info.unlockIn > 0) {
      return out(box(head, ['🔒 Your money is still locked.', `⌛ Unlocks in *${fmtTime(info.unlockIn)}*`]));
    }
    const pa = parseAmt(args[1], info.total);
    if (pa.err || !pa.n) return out(box(head, ['❌ Invalid amount.', `Usage: *${P}rpg bank withdraw <amount|all>*`]));
    if (pa.n > info.total) return out(box(head, [`❌ You only have *$${fmt(info.total)}* in the bank.`]));
    p.bank.principal = info.total - pa.n;
    p.bank.since = p.bank.principal > 0 ? t : 0;
    addMoney(p, pa.n);
    ctx.dirty = true;
    return out(
      box(head, [
        `✅ Withdrew *$${fmt(pa.n)}*  (incl. $${fmt(info.interest)} interest)`,
        `🏦 Left in bank: *$${fmt(p.bank.principal)}*`,
        `💰 Wallet: *$${fmt(p.money)}*`,
      ])
    );
  }
  const lines = [
    `🏦 Balance: *$${fmt(info.principal)}*`,
    `📈 Interest earned: *$${fmt(info.interest)}*  (${info.days} day${info.days === 1 ? '' : 's'})`,
    `💎 Total: *$${fmt(info.total)}*`,
    info.principal
      ? info.unlockIn > 0
        ? `🔒 Unlocks in *${fmtTime(info.unlockIn)}*`
        : '🔓 Unlocked — you can withdraw'
      : 'Nothing deposited yet.',
    '',
    `Deposit: *${P}rpg bank deposit <amt>*`,
    `Withdraw: *${P}rpg bank withdraw <amt|all>*`,
    `${Math.round(B.rate * 100)}% per day • 24h lock • max $${fmt(B.maxDeposit)}`,
    '🛡️ Bank money cannot be robbed',
  ];
  return out(box(head, lines), {
    visual: buildScene(p, t, 'bank', 'ROYAL RPG VAULT', {
      subtitle: info.unlockIn > 0 ? `Locked (${fmtTime(info.unlockIn)})` : 'Unlocked Vault',
      accent: '#22d3ee',
      statusLines: [
        `Principal Stored: $${fmt(info.principal)}`,
        `Interest Earned (${info.days}d @ ${Math.round(B.rate * 100)}%/d): $${fmt(info.interest)}`,
        `Total Vault Value: $${fmt(info.total)}`,
        info.principal
          ? info.unlockIn > 0
            ? `Lock Remaining: ${fmtTime(info.unlockIn)}`
            : 'Status: Unlocked (.rpg bank withdraw <amt|all>)'
          : `Use ${P}rpg bank deposit <amt> (robbery-proof!)`,
      ],
    }),
  });
}

function cmdDebug(ctx: RpgContext, rawText: string): RpgResult {
  const m = ctx.m;
  if (!m.fromMe) return out(box('🛠️ *DEBUG*', ['Only the bot owner can use this.']));
  const key = getTargetKey(m, rawText.replace(/^\s*debug\s*/i, ''));
  const j = (v: unknown) => {
    try {
      const s = JSON.stringify(v);
      return s === undefined ? '-' : String(s).slice(0, 70);
    } catch {
      return '?';
    }
  };
  const rm = m.reply_message;
  return out(
    box('🛠️ *DEBUG*', [
      `you: *${ctx.key}*`,
      `chat: ${String(m.jid || '-').slice(0, 40)}`,
      `participant: ${String(m.participant || '-').slice(0, 40)}`,
      `m.mention: ${j(m.mention)}`,
      `reply: ${rm ? j(rm.jid || rm.sender || rm.participant) : '-'}`,
      `target found: *${key || 'none'}*`,
      `target registered: *${key && has(ctx.db.players, key) ? 'yes' : 'no'}*`,
      `players: *${Object.keys(ctx.db.players).length}*`,
    ])
  );
}

function commit(ctx: RpgContext) {
  if (ctx.dirty) {
    saveDB(ctx.db);
    ctx.dirty = false;
  }
}

function cmdLb(ctx: RpgContext): RpgResult {
  commit(ctx);
  const db = loadDB();
  const worth = (x: RpgPlayer) => x.money + (x.bank ? x.bank.principal : 0);
  const list = Object.keys(db.players)
    .map((k) => ({ k, p: db.players[k] }))
    .filter((x) => isObj(x.p) && worth(x.p) > 0)
    .sort((a, b) => worth(b.p) - worth(a.p) || b.p.xp - a.p.xp || a.p.created - b.p.created);
  if (db.players[ctx.key]) ctx.p = db.players[ctx.key];
  if (!list.length) {
    return out(box('🏆 *LEADERBOARD*', ['No one has any money yet.', `Start with *${ctx.P}rpg daily*!`]));
  }
  const medals = ['🥇', '🥈', '🥉'];
  const lines = list.slice(0, 10).map((x, i) => {
    const st = statsOf(x.p);
    return `${medals[i] || `*${i + 1}.*`} *${displayName(x.p)}*${titleTag(x.p)} — $${fmt(worth(x.p))}  (Lv ${st.lv} • Boss ${x.p.boss})${x.k === ctx.key ? ' 👈' : ''}`;
  });
  const me = list.findIndex((x) => x.k === ctx.key);
  lines.push(
    '',
    me >= 0 ? `📍 Your rank: *#${me + 1}* of ${list.length}` : '📍 Earn some money to get ranked!',
    '💼 Wallet + bank  •  ♾️ Permanent — never resets'
  );
  return out(box('🏆 *LEADERBOARD — TOP 10*', lines), {
    visual: buildScene(ctx.p, ctx.t, 'lb', 'LEADERBOARD', {
      lbRows: list.slice(0, 8).map((x, idx) => ({
        rank: idx + 1,
        name: displayName(x.p),
        worth: worth(x.p),
        lv: statsOf(x.p).lv,
        boss: x.p.boss,
        isSelf: x.k === ctx.key,
      })),
      accent: '#fbbf24',
      banner: me >= 0 ? `Your Rank: #${me + 1} of ${list.length} players` : 'Earn money to climb the rankings!',
    }),
  });
}

function cmdHelp(ctx: RpgContext): RpgResult {
  const P = ctx.P;
  const A = CFG.attack;
  return out(
    box('📜 *RPG HELP*', [
      `⚡ Shortcuts: ${QUICK_LINE(P)}`,
      '',
      `*${P}rpg menu* — profile & all commands`,
      `*${P}rpg profile @user* — look at another player`,
      `*${P}rpg hunt* — $${CFG.hunt.min}-${CFG.hunt.max} (+pet) • random 10-60s cd • ${CFG.hunt.dailyLimit}/day • 1% golden animal → *${P}rpg hit*`,
      `*${P}rpg daily* — +$${CFG.daily.reward} every 24h`,
      `*${P}rpg fight* — random 10-60s cd • bosses are infinite & drop anime cards`,
      `*${P}rpg heal* — full HP • free under $${CFG.heal.fee}, otherwise $${CFG.heal.fee}`,
      `*${P}rpg shop* / *deals* / *buy <id>* — gear, pets & limited daily deals`,
      `*${P}rpg upgrade* — +${CFG.upgrade.atk} ATK +${CFG.upgrade.def} DEF +${CFG.upgrade.hp} HP`,
      `*${P}rpg gamble <amt>* — $${CFG.gamble.min}-$${fmt(CFG.gamble.max)} • 2m cd`,
      `*${P}rpg bank* — ${Math.round(CFG.bank.rate * 100)}%/day interest, 24h lock, cannot be robbed`,
      `*${P}rpg collection* / *trade* / *accept* — anime cards (common → god)`,
      `*${P}rpg cf @user <amt>* — coinflip vs a player, winner takes all`,
      `*${P}rpg attack @user* — stronger fighter wins more • winner takes ${Math.round(A.pct * 100)}% of the loser's money • needs $${A.minMoney}+ both sides • random 10-20m cd per target • robbed victims shielded 1-5h`,
      `*${P}rpg bounty @user <amt>* / *bounties* — revenge on robbers`,
      `*${P}rpg lottery join* — $${CFG.lottery.ticket}, one winner takes the pot +10%`,
      `*${P}rpg quests* / *claim* / *achievements* / *titles* — progression`,
      `*${P}rpg lb* — top 10 richest`,
      `*${P}rpg 3d* / *${P}rpg 2d* / *${P}rpg view text* — switch 3D, 2D, or text-only graphics`,
      '',
      '💀 Die → boss regenerates. Heal before the boss can one-shot you!',
    ])
  );
}

function cmdViewMode(ctx: RpgContext, targetMode: RpgViewMode | undefined, args: string[]): RpgResult {
  const { p, t, P } = ctx;
  const candidate = (targetMode || String(args[0] || '').toLowerCase()) as RpgViewMode;
  if (candidate === '3d' || candidate === '2d' || candidate === 'text') {
    p.viewMode = candidate;
    ctx.dirty = true;
    const label =
      candidate === '3d'
        ? '3D Isometric Arena & Boss visuals'
        : candidate === '2d'
        ? '2D Classic Tilemap & Sprite visuals'
        : 'Text-only RPG mode';
    return out(
      box('🎮 *RPG GRAPHICS MODE*', [
        `✅ Switched to *${candidate.toUpperCase()}* (${label})`,
        `Try *${P}rpg menu*, *${P}rpg fight*, or *${P}rpg hunt* now!`,
      ]),
      {
        visual:
          candidate === 'text'
            ? undefined
            : buildScene(p, t, 'profile', `${candidate.toUpperCase()} GRAPHICS ACTIVE`, {
                banner: `RPG graphics switched to ${candidate.toUpperCase()} mode!`,
                accent: candidate === '2d' ? '#34d399' : '#38bdf8',
              }),
      }
    );
  }
  const cur = p.viewMode || '3d';
  return out(
    box('🎮 *RPG GRAPHICS MODE*', [
      `Current graphics mode: *${cur.toUpperCase()}*`,
      `• *${P}rpg 3d* — 3D Isometric Dungeon & Arena`,
      `• *${P}rpg 2d* — 2D Top-Down Tilemap & Sprites`,
      `• *${P}rpg view text* — Fast text boxes only`,
    ]),
    {
      visual: buildScene(p, t, 'profile', `CURRENT: ${cur.toUpperCase()}`, {
        banner: `Use ${P}rpg 3d or ${P}rpg 2d anytime to switch views`,
      }),
    }
  );
}

// ═══════════════════════════ DISPATCH ═══════════════════════════
const lastCmd = new Map<string, number>();
function shouldIgnore(key: string, t: number): boolean {
  if (t - (lastCmd.get(key) || 0) < CFG.flood) return true;
  lastCmd.set(key, t);
  if (lastCmd.size > 5000) for (const [k, v] of lastCmd) if (t - v > MIN) lastCmd.delete(k);
  return false;
}

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([promise, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export async function sendRpgMenuButtons(
  sock: WASocket,
  chatJid: string,
  prefix: string
): Promise<string | undefined> {
  const mode = (globalThis.rpg && globalThis.rpg._meta && globalThis.rpg._meta.buttonMode) || CFG.buttons.mode;
  if (mode === 'off' || !sock) return undefined;
  const text = '👇 *Tap the button* to pick a command  (typing still works)';
  const footer = 'RPG World';
  const id = (c: string) => `${prefix}rpg ${c}`;
  const sections = BTN_SECTIONS.map((x) => ({
    title: x.title,
    rows: x.rows.map((r) => ({ title: r[1], description: r[2], rowId: id(r[0]) })),
  }));

  if (mode === 'list') {
    const sent = await withTimeout(
      sock.sendMessage(chatJid, {
        text,
        footer,
        title: '⚔️ RPG MENU',
        buttonText: '📜 Choose command',
        sections,
      } as Parameters<WASocket['sendMessage']>[1]),
      10000
    );
    return sent?.key?.id || undefined;
  }

  if (mode === 'buttons') {
    const quick = [
      ['hunt', '🏹 Hunt'],
      ['fight', '⚔️ Fight'],
      ['profile', '👤 Profile'],
    ];
    const sent = await withTimeout(
      sock.sendMessage(chatJid, {
        text,
        footer,
        buttons: quick.map(([c, label]) => ({
          buttonId: id(c),
          buttonText: { displayText: label },
          type: 1,
        })),
        headerType: 1,
      } as Parameters<WASocket['sendMessage']>[1]),
      10000
    );
    return sent?.key?.id || undefined;
  }

  if (mode === 'native') {
    const rows = sections.map((x) => ({
      title: x.title,
      rows: x.rows.map((r) => ({ id: r.rowId, title: r.title, description: r.description })),
    }));
    const qr = (c: string, label: string) => ({
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({ display_text: label, id: id(c) }),
    });
    const content = {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: {
            header: { title: '⚔️ RPG MENU', hasMediaAttachment: false },
            body: { text },
            footer: { text: footer },
            nativeFlowMessage: {
              buttons: [
                qr('hunt', '🏹 Hunt'),
                qr('fight', '⚔️ Fight'),
                {
                  name: 'single_select',
                  buttonParamsJson: JSON.stringify({ title: '📜 All commands', sections: rows }),
                },
              ],
            },
          },
        },
      },
    };
    const nodes: Array<{ tag: string; attrs: Record<string, string>; content?: unknown[] }> = [
      {
        tag: 'biz',
        attrs: {},
        content: [
          {
            tag: 'interactive',
            attrs: { type: 'native_flow', v: '1' },
            content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
          },
        ],
      },
    ];
    if (!String(chatJid).endsWith('@g.us')) nodes.push({ tag: 'bot', attrs: { biz_bot: '1' } });
    const msgId = await withTimeout(
      sock.relayMessage(chatJid, content as Parameters<WASocket['relayMessage']>[1], {
        additionalNodes: nodes as never,
      }),
      10000
    );
    return msgId || undefined;
  }

  return undefined;
}

export function extractRpgButtonCmd(msg?: WAMessage | null): string | null {
  if (!msg?.message || typeof msg.message !== 'object') return null;
  const rawBase = msg.message as Record<string, unknown>;
  const candidates: Array<Record<string, unknown>> = [rawBase];
  const ephem = (rawBase.ephemeralMessage as { message?: Record<string, unknown> } | undefined)?.message;
  if (ephem && typeof ephem === 'object') candidates.push(ephem);
  const vo = (rawBase.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message;
  if (vo && typeof vo === 'object') candidates.push(vo);

  for (const raw of candidates) {
    let id: unknown =
      (raw.buttonsResponseMessage as { selectedButtonId?: string } | undefined)?.selectedButtonId ||
      (raw.templateButtonReplyMessage as { selectedId?: string } | undefined)?.selectedId ||
      (raw.listResponseMessage as { singleSelectReply?: { selectedRowId?: string } } | undefined)?.singleSelectReply
        ?.selectedRowId;
    if (!id) {
      const pj = (
        raw.interactiveResponseMessage as
          | { nativeFlowResponseMessage?: { paramsJson?: string } }
          | undefined
      )?.nativeFlowResponseMessage?.paramsJson;
      if (pj) {
        try {
          id = (JSON.parse(pj) as { id?: string }).id;
        } catch {
          // Ignore malformed JSON
        }
      }
    }
    if (typeof id !== 'string' || id.length > 60) continue;
    const mt = /^[^\w\s]{1,2}rpg ([a-z0-9 ]{2,20})$/.exec(id.trim());
    if (mt && BTN_ALLOWED.has(mt[1])) return mt[1];
  }
  return null;
}

function cmdButtonMode(ctx: RpgContext, args: string[]): RpgResult {
  const modes: ButtonMode[] = ['native', 'list', 'buttons', 'off'];
  const cur = (ctx.db._meta && ctx.db._meta.buttonMode) || CFG.buttons.mode;
  if (!ctx.m.fromMe) return out(box('🔘 *BUTTONS*', ['Only the bot owner can change this.']));
  const arg = String(args[0] || '').toLowerCase() as ButtonMode;
  if (!modes.includes(arg)) {
    return out(
      box('🔘 *BUTTONS*', [
        `Current mode: *${cur}*`,
        `Try one: ${modes.map((x) => `*${x}*`).join(', ')}`,
        `Then run *${ctx.P}rpg menu* to test.`,
        `Usage: *${ctx.P}rpg buttonmode <mode>*`,
      ])
    );
  }
  ctx.db._meta.buttonMode = arg;
  ctx.dirty = true;
  return out(box('🔘 *BUTTONS*', [`✅ Mode set to *${arg}*`, `Now run *${ctx.P}rpg menu* to test it.`]));
}

export function initRpgDb(): RpgDb {
  try {
    return loadDB();
  } catch (e) {
    console.error('[RPG] initial load failed:', e);
    return emptyDB();
  }
}

export function executeRpgCommand(input: RpgExecInput): RpgResult | null {
  const t = now();
  const m: RpgMessageContext = {
    jid: input.chatJid,
    participant: input.senderJid,
    sender: input.senderJid,
    pushName: input.pushName || '',
    fromMe: Boolean(input.fromMe),
    prefix: input.prefix || '.',
    mention: input.mentionedJids || [],
    mentionedJid: input.mentionedJids || [],
    reply_message: input.replyParticipant
      ? {
          jid: input.replyParticipant,
          sender: input.replyParticipant,
          participant: input.replyParticipant,
        }
      : null,
  };

  let jid = m.participant || m.jid;
  if (String(jid || '').endsWith('@g.us') && m.sender) jid = m.sender;
  const key = normKey(jid);
  if (!key || String(jid).endsWith('@g.us')) {
    return out('⚠️ Could not identify you. Try again.');
  }
  if (shouldIgnore(key, t)) return null;

  const db = getDB();
  let p = has(db.players, key) && isObj(db.players[key]) ? db.players[key] : null;
  let dirty = false;
  if (!p) {
    p = newPlayer(key, jid, m.pushName);
    db.players[key] = p;
    dirty = true;
  }
  fixPlayer(p);
  const nm = cleanName(m.pushName);
  if (nm && p.name !== nm) {
    p.name = nm;
    dirty = true;
  }
  if (String(jid) !== p.jid) {
    p.jid = String(jid).slice(0, 80);
    dirty = true;
  }

  const ctx: RpgContext = { m, key, t, db, dirty, P: prefixOf(m), p };
  const snap = JSON.stringify(p);
  tickGlobal(ctx);
  const notes = p.notices.splice(0);
  if (notes.length) ctx.dirty = true;

  const rawText = String(input.match || '').replace(INVIS_RE, '').slice(0, 200);
  const args = rawText.trim().split(/\s+/).filter(Boolean);
  let cmd = (args.shift() || 'menu').toLowerCase();
  if (QUICK[cmd]) cmd = QUICK[cmd];

  let res: RpgResult;
  try {
    switch (cmd) {
      case 'menu':
        res = { ...cmdProfile(ctx, true), buttons: true };
        break;
      case 'profile':
      case 'stats':
      case 'me':
        res = cmdProfile(ctx, false, rawText);
        break;
      case 'hunt':
        res = cmdHunt(ctx);
        break;
      case 'daily':
        res = cmdDaily(ctx);
        break;
      case 'story':
        res = cmdStory(ctx);
        break;
      case 'fight':
        res = cmdFight(ctx);
        break;
      case 'heal':
        res = cmdHeal(ctx);
        break;
      case 'shop':
      case 'store':
      case 'pets':
        res = cmdShop(ctx);
        break;
      case 'buy':
        res = cmdBuy(ctx, args);
        break;
      case 'upgrade':
        res = cmdUpgrade(ctx);
        break;
      case 'gamble':
      case 'bet':
        res = cmdGamble(ctx, args);
        break;
      case 'attack':
      case 'rob':
        res = cmdAttack(ctx, rawText);
        break;
      case 'lb':
      case 'top':
      case 'leaderboard':
        res = cmdLb(ctx);
        break;
      case 'achievements':
      case 'ach':
      case 'badges':
        res = cmdAch(ctx, args);
        break;
      case 'quests':
      case 'quest':
      case 'q':
        res = cmdQuests(ctx);
        break;
      case 'claim':
        res = cmdClaim(ctx);
        break;
      case 'deals':
      case 'deal':
        res = cmdDeals(ctx);
        break;
      case 'collection':
      case 'cards':
      case 'col':
        res = cmdCollection(ctx, args, rawText);
        break;
      case 'trade':
        res = cmdTrade(ctx, args, rawText);
        break;
      case 'accept':
        res = cmdAccept(ctx);
        break;
      case 'decline':
      case 'deny':
        res = cmdDecline(ctx);
        break;
      case 'cf':
      case 'coinflip':
        res = cmdCf(ctx, args, rawText);
        break;
      case 'bounty':
        res = cmdBounty(ctx, args, rawText);
        break;
      case 'bounties':
        res = cmdBounties(ctx);
        break;
      case 'lottery':
      case 'lotto':
        res = cmdLottery(ctx, args);
        break;
      case 'bank':
        res = cmdBank(ctx, args);
        break;
      case 'hit':
        res = cmdHit(ctx);
        break;
      case 'debug':
        res = cmdDebug(ctx, rawText);
        break;
      case 'buttonmode':
        res = cmdButtonMode(ctx, args);
        break;
      case 'title':
      case 'titles':
        res = cmdTitle(ctx, args);
        break;
      case '3d':
        res = cmdViewMode(ctx, '3d', args);
        break;
      case '2d':
        res = cmdViewMode(ctx, '2d', args);
        break;
      case 'view':
      case 'mode':
      case 'graphics':
        res = cmdViewMode(ctx, undefined, args);
        break;
      case 'help':
        res = cmdHelp(ctx);
        break;
      default:
        res = out(box('❓ *UNKNOWN COMMAND*', [`Try *${ctx.P}rpg help*`]));
    }

    if (globalThis.rpg === ctx.db && ctx.db.players[key] === ctx.p) {
      const fresh = checkAch(ctx.p);
      if (fresh.length) {
        ctx.dirty = true;
        res = { ...res, body: `${res.body}\n\n${achBanner(fresh)}` };
      }
    }
    if (notes.length) {
      res = { ...res, body: `${res.body}\n\n${box('📢 *NOTICES*', notes)}` };
    }
    commit(ctx);
  } catch (e) {
    console.error('[RPG] command error:', e);
    if (has(db.players, key)) db.players[key] = fixPlayer(JSON.parse(snap) as RpgPlayer);
    ctx.p = db.players[key];
    ctx.dirty = false;
    res = out(box('⚠️ *ERROR*', ['Something went wrong — nothing was changed.']));
  }

  let body = res.body;
  if (!res.noFooter && ctx.p) body += `\n\n${hpLine(ctx.p)}`;

  let visual = res.visual;
  if (!visual && ctx.p && (ctx.p.viewMode || '3d') !== 'text' && cmd !== 'help' && cmd !== 'debug' && cmd !== 'buttonmode') {
    const cleanLines = res.body
      .split('\n')
      .map((s) => s.replace(/[*`│╭╰─═┌└├┤┬┴┼]/g, '').trim())
      .filter((s) => s.length > 0)
      .slice(0, 7);
    visual = buildScene(ctx.p, ctx.t, 'status', `RPG ${cmd.toUpperCase()}`, {
      accent: '#38bdf8',
      statusLines: cleanLines,
    });
  }

  return {
    body,
    mentions: res.mentions,
    noFooter: res.noFooter,
    buttons: res.buttons,
    visual,
  };
}

// Permanent memory loaded at module import
initRpgDb();
