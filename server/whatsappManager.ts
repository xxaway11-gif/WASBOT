import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import pino from 'pino';
import QRCode from 'qrcode';
import { NodeCache } from '@cacheable/node-cache';
import {
  makeWASocket,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  DisconnectReason,
  Browsers,
  downloadMediaMessage,
  downloadContentFromMessage,
  extractMessageContent,
  normalizeMessageContent,
  jidNormalizedUser,
  getContentType,
  type GroupMetadata,
  type WASocket,
  type WAMessage,
  type BaileysEventEmitter,
  type MediaDownloadOptions,
  type PossiblyExtendedCacheStore,
} from 'baileys';
import type { ActiveBotTask, ActiveBotTaskStep } from '../src/types/wasbot.ts';
import { askGemini, translateWithGemini } from './geminiService.ts';
import {
  findClosestCommand,
  isOfflineModeForced,
  resolveSmartRandomCommand,
  setOfflineModeForced,
  smartOfflineAnswer,
  understandNaturalCommand,
} from './smartOfflineBrain.ts';
import {
  getChatSessionVisualSnapshot,
  handleActiveGameReply,
  handleChatGameCommand,
  hasActiveChatGame,
  hasActiveMultiplayerGame,
  setMultiplayerNotifier,
  type MultiplayerRoomPublic,
} from './gamesEngine.ts';
import { renderGameBoardLiveVideo, renderGameBoardPng } from './gameBoardRenderer.ts';
import { handleExtendedLevanterCommand } from './levanterCommands.ts';
import {
  listCustomCommands,
  upsertCustomCommand,
  removeCustomCommand,
  type CustomCommandItem,
} from './userStore.ts';
import { ALL_CAPABILITIES, AI_ROLE_MAP } from '../shared/levanterCatalog.ts';
import { GAMES_CATALOG } from '../shared/gamesCatalog.ts';
import {
  buildOptionalDetailRequest,
  looksLikeUrl,
  openAnyLink,
  type PendingDetailRequest,
} from './webBrowserService.ts';
import {
  downloadMusicFromUrlOrQuery,
  downloadVideoFromUrlOrQuery,
  extractUrlsFromText,
} from './mediaDownloaderService.ts';
import { convertToWhatsAppSticker } from './stickerConverter.ts';
import { executeRpgCommand, extractRpgButtonCmd, sendRpgMenuButtons } from './rpgPlugin.ts';
import {
  renderRpgSceneLiveVideo,
  renderRpgScenePng,
  type RpgVisualScene,
} from './rpgBoardRenderer.ts';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'qr'
  | 'pairing_code'
  | 'connected'
  | 'error';

export interface PluginItem {
  id: string;
  name: string;
  command: string;
  category: 'ai' | 'games' | 'moderation' | 'utility' | 'automation';
  description: string;
  enabled: boolean;
}

export interface BotLogEntry {
  id: string;
  timestamp: string;
  direction: 'in' | 'out' | 'system';
  sender: string;
  text: string;
}

export interface DeletedTextRecord {
  id: number;
  msgId: string;
  chatId: string;
  sender: string;
  text: string;
  deletedAt: string;
}

export interface ProtectionAndSyncState {
  antivv: boolean;
  antivvVoiceNote: boolean;
  antivvVideo: boolean;
  autoRestoreDeletedText: boolean;
  autoRestoreDeletedVoiceNote: boolean;
  autoRestoreDeletedVideo: boolean;
  autoRestoreDeletedSticker: boolean;
  antiUnblockSelf: boolean;
  antiCannotBlockMe: boolean;
  antiUserCannotBlockMe: boolean;
  oldChatSync: boolean;
  newChatSync: boolean;
  syncedChatsCount: number;
  syncedOldMessagesCount: number;
  syncedNewMessagesCount: number;
  deletedCapturedCount: number;
  viewOnceUnlockedCount: number;
  lastSyncAt: string | null;
}

export type CompanionMode = 'android' | 'smb_android' | 'web';

export interface WhatsAppPublicState {
  connectionState: ConnectionState;
  mode: 'qr' | 'phone' | null;
  companionMode: CompanionMode;
  linkedPlatform?: string | null;
  qrDataUrl: string | null;
  pairingCode: string | null;
  phoneNumber: string | null;
  userJid: string | null;
  userName: string | null;
  lastError: string | null;
  prefix: string;
  botMode: 'public' | 'private';
  geminiAutoReply: boolean;
  geminiSystemPrompt: string;
  afkReason: string | null;
  plugins: PluginItem[];
  customCommands: CustomCommandItem[];
  logs: BotLogEntry[];
  startedAt: string;
  sessionAvailable: boolean;
  envSessionConfigured?: boolean;
  protection?: ProtectionAndSyncState;
}

const DEFAULT_PLUGINS: PluginItem[] = [
  { id: 'gemini', name: 'Gemini AI & 220 Specialists', command: '.ai / .g / .explain', category: 'ai', description: 'Ask Gemini AI, summarize, code, debug, or query 220 AI specialist roles.', enabled: true },
  { id: 'trt', name: 'Smart Translator', command: '.trt <lang> <text>', category: 'ai', description: 'Instant multilingual translation powered by Gemini.', enabled: true },
  { id: 'games', name: '108 Games & Unlimited MP', command: '.start / .mp / .enter', category: 'games', description: 'Play 108 3D/emoji games solo or unlimited-player 40s multiplayer.', enabled: true },
  { id: 'rpg', name: 'RPG World (.rpg)', command: '.rpg [menu|hunt|fight|shop|lb]', category: 'games', description: 'Full persistent Levanter RPG: hunts, infinite bosses, anime cards, pets, bank, PvP & lottery.', enabled: true },
  { id: 'antivv', name: 'Anti-ViewOnce Vault (.vv)', command: '.vv / .antivv on|off', category: 'moderation', description: 'Unwrap and auto-save incoming View-Once photos, videos, and audio.', enabled: true },
  { id: 'antivvoicenote', name: 'Anti-VV Voice Note', command: '.antivvoicenote on|off', category: 'moderation', description: 'Auto-unlock and save incoming View-Once voice notes immediately.', enabled: true },
  { id: 'antivvideo', name: 'Anti-VV Video Guard', command: '.antivvideo on|off', category: 'moderation', description: 'Auto-unlock and save incoming View-Once videos immediately.', enabled: true },
  { id: 'antiviewdelettext', name: 'Anti-Delete Text Vault', command: '.antiviewdelettext / .viewdelettext', category: 'moderation', description: 'Capture deleted WhatsApp text messages and restore them with .restoredelettext.', enabled: true },
  { id: 'antirestordeletedvoicenote', name: 'Restore Deleted Voice Notes', command: '.antirestordeletedvoicenote', category: 'moderation', description: 'Save voice note copies and auto-restore deleted voice notes.', enabled: true },
  { id: 'antirestordeletedvideo', name: 'Restore Deleted Videos', command: '.antirestordeletedvideo', category: 'moderation', description: 'Save video copies and auto-restore deleted video messages.', enabled: true },
  { id: 'antirestordeletedchatsticker', name: 'Restore Deleted Stickers', command: '.antirestordeletedchatsticker', category: 'moderation', description: 'Save sticker copies and auto-restore deleted WhatsApp stickers.', enabled: true },
  { id: 'antiunblockself', name: 'Anti-Unblock Self Guard', command: '.antiunblockself on|off', category: 'moderation', description: 'Lock blocklist against unauthorized or self unblock reversals.', enabled: true },
  { id: 'antilink', name: 'Anti-Link Guard', command: '.antilink on|off', category: 'moderation', description: 'Detects and warns on unauthorized WhatsApp invite or spam links.', enabled: true },
  { id: 'antifake', name: 'Anti-Fake Number', command: '.antifake on|off', category: 'moderation', description: 'Flags suspicious foreign country prefixes joining groups.', enabled: false },
  { id: 'antiedit', name: 'Anti-Edit & Anti-Words', command: '.antiedit / .antiwords', category: 'moderation', description: 'Tracks edited messages and blocks banned words in groups.', enabled: true },
  { id: 'greetings', name: 'Group Greetings & PDM', command: '.greetings / .pdm', category: 'automation', description: 'Welcome/goodbye notes and admin promote/demote alerts.', enabled: true },
  { id: 'afk', name: 'AFK Auto-Responder', command: '.afk <reason>', category: 'automation', description: 'Auto-replies with away status when you are offline.', enabled: false },
  { id: 'qr', name: 'QR, Broadcast & Account', command: '.broadcast / .forward / .setabout', category: 'utility', description: 'Broadcast, forward, block/unblock, getjids, setstatus, setabout, and QR tools.', enabled: true },
  { id: 'converters', name: '180 Unit & Math Tools', command: '.calc / .c2f / .km2mi', category: 'utility', description: 'Instant arithmetic, BMI, tips, and 180 unit/science conversions.', enabled: true },
  { id: 'ping', name: 'Latency & Keep-Alive', command: '.ping / .alive / .list', category: 'utility', description: 'Checks response speed, uptime, and full 1,040+ command menu.', enabled: true },
  { id: 'tagall', name: 'Group Admin & Polls', command: '.tagall / .poll / .mute', category: 'moderation', description: 'Tag members, create polls, mute/unmute, kick/add, and promote.', enabled: true },
  { id: 'warn', name: 'Strike Warnings', command: '.warn @user', category: 'moderation', description: 'Tracks 3-strike moderation warnings per group participant.', enabled: true },
];

const PREFIX_FREE_SHORTCUTS = new Set([
  'menu', 'h', 'help', 'list', 'all', 'find', 'f', 'ping', 'p', 'alive', 'a',
  'start', 's', 'play', 'mp', 'multi', 'lobby', 'enter', 'join', 'go', 'begin', 'players',
  'games', 'gamelist', 'arcade', 'stop', 'ttt', 'snake', 'snack', 'snackgame', 'naijasnack', 'football', 'soccer',
  'penalty', 'dicecasino', 'casino', 'rolldice', 'wordcross', 'crossword', 'spelling', 'spell',
  'yoruba', 'igbo', 'hausa', 'pidgin', '2048', 'mine', 'wcg', 'guess', 'ai', 'g', 'ask',
  'trt', 'joke', 'fact', 'quote', 'flip', 'dice', '8ball', 'calc', 'c', 'qr', 'pass',
  'uuid', 'vars', 'b64', 'c2f', 'todo', 'note', 'budget', 'poll', 'tagall', 'hidetag', 'tag',
  'everyone', 'antilink', 'fancy', 'weather', 'wiki', 'afk', 'block', 'unblock', 'broadcast',
  'forward', 'getjids', 'setabout', 'setstatus', 'vv', 'unlock', 'vvunlock', 'unviewonce', 'reveal', 'vb', 'vv2', 'vv3', 'vvdiag', 'readviewonce', 'viewonce2', 'antivv', 'antivvoicenote', 'antivvideo',
  'antiviewdelettext', 'viewdelettext', 'restoredelettext', 'antirestordeletedchat', 'antirestoredeletedchat',
  'antirestordeletedvoicenote', 'antirestoredeletedvoicenote', 'antirestordeletedvideo', 'antirestoredeletedvideo',
  'antirestordeletedchatsticker', 'antirestoredeletedchatsticker', 'antirestoredeletedsticker',
  'antiunblockself', 'anticannotblockme', 'antusercannotblockme', 'antiusercannotblockme',
  'antoldchatsync', 'antnewchatsync', 'antsyncandrestorallchatold&new', 'antrestoralldeletedchatandsync',
  'savecopies', 'savedmedia', 'mediacopies', 'offline', 'clearchat', 'clear', 'cls', 'wipechat',
  'random', 'randomgame', 'randgame', 'autogen', 'autogame', 'miner', 'goldminer', 'aircraft', 'jet', 'plane',
  'showdeletedchats', 'showdeleted', 'deletedchats', 'showdeletedtext', 'shoulddeletedtext',
  'shoulddeletedchats', 'addcmd', 'delcmd', 'removecmd', 'mycmds', 'customcmds',
  'setgametimer', 'offgametimer', 'ongametimer', 'gametimer', 'timeroff', 'timeron',
  'setcountdown', 'offcountdown', 'oncountdown', 'countdown', 'countdownoff', 'countdownon',
  'nextgame', 'next', 'prevgame', 'prev', 'switchgame', 'anothergame', 'changegame',
  'restart', 'rematch', 'replay', 'playagain', 'hint', 'clue', 'board', 'showboard',
  'kick', 'add', 'promote', 'demote', 'mute', 'unmute', 'invite', 'revoke', 'gname', 'gdesc',
  'ison', 'sticker', 'browse', 'browser', 'web', 'website', 'url', 'search', 'google', 'ddg',
  'lookup', 'internet', 'news', 'headlines', 'define', 'shop', 'buy', 'compare', 'flight',
  'hotel', 'trip', 'travel', 'plan', 'recommend', 'email', 'essay', 'recipe', 'rpg', 'rpgworld',
  'tiktok', 'tt', 'ytmp3', 'ytmp4', 'dl', 'download', 'runtime', 'learn', 'learned', 'forget',
]);

interface CachedIncomingMsg {
  chatId: string;
  canonicalChatId?: string;
  sender: string;
  text: string;
  fromMe: boolean;
  msg: WAMessage;
}

export type MediaKind = 'image' | 'video' | 'voicenote' | 'sticker' | 'document';

export interface SavedMediaRecord {
  id: number;
  msgId: string;
  chatId: string;
  sender: string;
  fromMe?: boolean;
  kind: MediaKind;
  isViewOnce: boolean;
  mimetype: string;
  ptt: boolean;
  caption: string;
  buffer: Buffer;
  diskPath?: string;
  savedAt: string;
}

export interface BotInstanceConfig {
  instanceId?: string;
  label?: string;
  authDir?: string;
  mediaDir?: string;
  isPrimary?: boolean;
  defaultPrefix?: string;
  defaultBotMode?: 'public' | 'private';
  defaultCompanionMode?: CompanionMode;
  defaultSystemPrompt?: string;
}

export function parsePortableSessionPayload(rawSessionId: string): {
  credsJson: string;
  extraFiles: Record<string, string>;
} {
  const cleaned = rawSessionId.trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Session ID cannot be empty.');
  }

  let candidateStr = cleaned;
  let hadKnownLookupPrefix = false;
  const knownPrefixes = ['WASBOT2~', 'WASBOT~', 'LEVANTER~', 'ASENA~', 'BAILEYS~'];
  for (const pfx of knownPrefixes) {
    if (candidateStr.toUpperCase().startsWith(pfx)) {
      candidateStr = candidateStr.slice(pfx.length);
      hadKnownLookupPrefix = pfx === 'LEVANTER~' || pfx === 'ASENA~';
      break;
    }
  }
  if (/^levanter[_:-]/i.test(candidateStr)) {
    candidateStr = candidateStr.replace(/^levanter[_:-]/i, '');
    hadKnownLookupPrefix = true;
  }

  let decodedText = '';
  if (candidateStr.startsWith('{')) {
    decodedText = candidateStr;
  } else {
    // Recognize short Levanter/session-server lookup tokens (e.g. levanter_17432ca5c2d92e46f6bab9d66995aacf)
    const looksLikeShortLookupToken =
      (/^[a-f0-9]{16,64}$/i.test(candidateStr) ||
        (hadKnownLookupPrefix && /^[a-zA-Z0-9_-]{6,64}$/.test(candidateStr))) &&
      candidateStr.length <= 64;

    // Normalize URL-safe base64 and missing padding
    let b64 = candidateStr.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0) {
      throw new Error('Invalid Session ID encoding.');
    }
    try {
      decodedText =
        buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b
          ? zlib.gunzipSync(buf).toString('utf-8')
          : buf.toString('utf-8');
    } catch {
      if (looksLikeShortLookupToken) {
        throw new Error(
          `[REMOTE_LOOKUP_SESSION] "${cleaned.slice(0, 26)}..." is a private levanter.site lookup ID (not a portable creds.json bundle). Link this bot via QR Code or Phone Pairing Code instead, or paste a portable WASBOT2~ / base64 creds.json / public raw Gist URL.`
        );
      }
      throw new Error(
        'Invalid Session ID payload. Expected WASBOT2~..., WASBOT~..., LEVANTER~..., base64 creds.json, or a public raw session URL.'
      );
    }

    let quickParsedOk = false;
    try {
      JSON.parse(decodedText);
      quickParsedOk = true;
    } catch {
      quickParsedOk = false;
    }
    if (!quickParsedOk && looksLikeShortLookupToken) {
      throw new Error(
        `[REMOTE_LOOKUP_SESSION] "${cleaned.slice(0, 26)}..." is a private levanter.site lookup ID (not a portable creds.json bundle). Link this bot via QR Code or Phone Pairing Code instead, or paste a portable WASBOT2~ / base64 creds.json / public raw Gist URL.`
      );
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(decodedText) as Record<string, unknown>;
  } catch {
    throw new Error('Session ID did not decode to valid WhatsApp credentials JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Decoded Session ID must be a credentials object.');
  }

  const extraFiles: Record<string, string> = {};
  let credsObj: Record<string, unknown> = parsed;

  // Support multi-file Levanter/Baileys session bundles ({ creds: {...}, keys: { 'filename.json': ... } })
  if (
    parsed.creds &&
    typeof parsed.creds === 'object' &&
    !Array.isArray(parsed.creds)
  ) {
    credsObj = parsed.creds as Record<string, unknown>;
    if (parsed.keys && typeof parsed.keys === 'object' && !Array.isArray(parsed.keys)) {
      for (const [kName, kVal] of Object.entries(parsed.keys as Record<string, unknown>)) {
        const safeName = kName.replace(/[^a-zA-Z0-9._-]/g, '');
        if (!safeName || safeName === 'creds.json' || safeName.startsWith('.')) continue;
        const fileName = safeName.endsWith('.json') ? safeName : `${safeName}.json`;
        extraFiles[fileName] = typeof kVal === 'string' ? kVal : JSON.stringify(kVal);
      }
    }
  }

  if (!('noiseKey' in credsObj) && !('signedIdentityKey' in credsObj) && !('me' in credsObj)) {
    throw new Error('Decoded JSON is missing WhatsApp authentication keys (creds.json).');
  }

  return {
    credsJson: JSON.stringify(credsObj),
    extraFiles,
  };
}

export class WhatsAppBotManager {
  private instanceLabel = 'WASBOT.io';
  private isPrimaryInstance = true;
  private authDir: string;
  private mediaDir: string;
  private sock: WASocket | null = null;
  private connectionState: ConnectionState = 'disconnected';
  private mode: 'qr' | 'phone' | null = null;
  private qrDataUrl: string | null = null;
  private pairingCode: string | null = null;
  private phoneNumber: string | null = null;
  private userJid: string | null = null;
  private userName: string | null = null;
  private lastError: string | null = null;
  private prefix: string;
  private botMode: 'public' | 'private' = 'private';
  private geminiAutoReply = false;
  private geminiSystemPrompt =
    'You are WASBOT.io AI, a fast, witty, concise WhatsApp assistant built on Levanter architecture.';
  private afkReason: string | null = null;
  private plugins: PluginItem[] = DEFAULT_PLUGINS.map((p) => ({ ...p }));
  private logs: BotLogEntry[] = [];
  private activeTasks: ActiveBotTask[] = [];
  private startedAt = new Date().toISOString();
  private onBroadcast: (state: WhatsAppPublicState) => void;
  private onMultiplayerUpdate?: (room: MultiplayerRoomPublic) => void;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isShuttingDown = false;
  private wasAutoBooted = false;
  private welcomeSentForSession = false;
  private sentMessageIds = new Set<string>();

  // Privacy, Anti-Delete, View-Once, Media Vault & Anti-Unblock stores
  private rawMessagesById = new Map<string, WAMessage>();
  private recentMessages = new Map<string, CachedIncomingMsg>();
  private deletedTexts: DeletedTextRecord[] = [];
  private deletedSeq = 1;
  private mediaVault = new Map<string, SavedMediaRecord>();
  private mediaVaultBytes = 0;
  private mediaSeq = 1;
  private deletedMedia: SavedMediaRecord[] = [];
  private autoSaveCopiesToSelf = true;
  private knownChatJids = new Set<string>();
  private antivvGroups = new Set<string>();
  private antivvConfig: {
    mode: 'off' | 'vv' | 'forward';
    dest: string;
    scope: 'pm' | 'gm' | 'no-pm' | 'no-gm' | null;
    only: string[];
    ignore: string[];
  } = {
    mode: 'forward',
    dest: 'p',
    scope: null,
    only: [],
    ignore: [],
  };
  private botMemory: {
    ownerName: string | null;
    botName: string;
    notes: string[];
    learned: Record<string, string>;
    users: Record<string, { name: string; count: number; last: number }>;
  } = {
    ownerName: null,
    botName: 'WASBOT',
    notes: [],
    learned: {},
    users: {},
  };
  private botMemorySaveTimer: ReturnType<typeof setTimeout> | null = null;
  private chatAdapterMemory = new Map<
    string,
    {
      lastQuoted?: {
        stanzaId?: string;
        participant?: string;
        mentionedJid?: string[];
        quotedMessage?: Record<string, unknown>;
      };
      lastSender?: string;
      lastText?: string;
      lastUrl?: string;
    }
  >();
  private companionMode: CompanionMode = 'android';
  private vvDiagLogs: Array<{ time: string; event: string; detail: string }> = [];
  private blockedJids = new Set<string>();
  private ownerIntentionalUnblock = new Map<string, number>();
  private blockedWordRules: Array<{ scope: string; word: string }> = [];
  private autoRestoreDeleted = true;
  private antiCannotBlockMe = true;
  private antiUserCannotBlockMe = true;
  private oldChatSync = false;
  private newChatSync = true;
  private syncedOldMessagesCount = 0;
  private syncedNewMessagesCount = 0;
  private lastSyncAt: string | null = null;
  private aboutText = 'Powered by WASBOT.io · Levanter Lite';
  private statusText = 'WASBOT.io Active 24/7';
  private savedViewOnceCount = 0;
  private savedMediaCopyCount = 0;
  private lastVvDiagnostic: string | null = null;
  private unavailableViewOnceIds = new Set<string>();
  private unavailableViewOnceInfoById = new Map<
    string,
    {
      key: NonNullable<WAMessage['key']>;
      remoteJidAlt?: string;
      participantAlt?: string;
      timestamp: number;
      pdoRequestedAt?: number;
    }
  >();
  private msgStoreSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private emitStateTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionAvailableCached = false;
  private linkedPlatformCached: string | null = null;
  private pendingMediaTasks = new Map<string, Promise<void>>();
  private groupMetadataCache = new Map<string, { data: GroupMetadata; expiresAt: number }>();
  private lastViewOnceByChat = new Map<string, WAMessage>();
  private lastViewOnceGlobal: WAMessage | null = null;
  private lastViewOnceRecordByChat = new Map<string, SavedMediaRecord>();
  private lastViewOnceRecordGlobal: SavedMediaRecord | null = null;
  private lastGameMsgKeyByChat = new Map<string, { key: NonNullable<WAMessage['key']>; timestamp: number }>();
  private gameMessageKeysByChat = new Map<string, Array<{ key: NonNullable<WAMessage['key']>; timestamp: number }>>();
  private botCleanedIds = new Set<string>();
  private sentKeysByChat = new Map<string, Array<{ key: NonNullable<WAMessage['key']>; timestamp: number }>>();
  private pendingDetailByChat = new Map<string, PendingDetailRequest>();
  private lidToPnMap = new Map<string, string>();
  private latestWireJidByChat = new Map<string, string>();
  private mChatHistoryByChat = new Map<string, Array<{ role: 'user' | 'model'; text: string }>>();
  private createNodeCacheStore(stdTTLSeconds: number): PossiblyExtendedCacheStore {
    const cache = new NodeCache({ stdTTL: stdTTLSeconds, useClones: false });
    return {
      get: <T>(key: string): T | undefined => cache.get(key) as T | undefined,
      set: <T>(key: string, value: T): void => {
        cache.set(key, value);
      },
      del: (key: string): void => {
        cache.del(key);
      },
      flushAll: (): void => {
        cache.flushAll();
      },
    };
  }
  private msgRetryCounterCache: PossiblyExtendedCacheStore = this.createNodeCacheStore(60 * 60);
  private userDevicesCache: PossiblyExtendedCacheStore = this.createNodeCacheStore(5 * 60);
  private placeholderResendMap = new Map<string, unknown>();
  private placeholderResendCache = {
    get: <T>(key: string): T | undefined => this.placeholderResendMap.get(key) as T | undefined,
    set: <T>(key: string, value: T): void => {
      this.placeholderResendMap.set(key, value);
      if (this.placeholderResendMap.size > 400) {
        const oldest = this.placeholderResendMap.keys().next().value;
        if (oldest) this.placeholderResendMap.delete(oldest);
      }
    },
    del: (key: string): void => {
      this.placeholderResendMap.delete(key);
    },
    flushAll: (): void => {
      this.placeholderResendMap.clear();
    },
  };

  private extractMsgTimestamp(msg?: WAMessage | null): number {
    const rawTs = msg?.messageTimestamp;
    if (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 0) return rawTs;
    if (rawTs && typeof (rawTs as { toNumber?: () => number }).toNumber === 'function') {
      const n = (rawTs as { toNumber: () => number }).toNumber();
      if (Number.isFinite(n) && n > 0) return n;
    }
    const n = Number(rawTs || 0);
    return Number.isFinite(n) && n > 0 ? n : Math.floor(Date.now() / 1000);
  }

  private isSelfChatJid(activeSock: WASocket, chatId: string, altJid?: string | null): boolean {
    const selfSet = new Set<string>();
    const pushSelf = (jid?: string | null) => {
      if (!jid) return;
      selfSet.add(jid);
      try {
        selfSet.add(jidNormalizedUser(jid));
      } catch {
        // Ignore
      }
    };
    pushSelf(this.getSelfJid());
    pushSelf(activeSock.user?.id);
    pushSelf((activeSock.user as { lid?: string } | undefined)?.lid);
    return this.getChatAliases(chatId, altJid).some((a) => selfSet.has(a));
  }

  private isOwnMessageKey(key?: WAMessage['key'] | null): boolean {
    if (!key) return false;
    if (key.fromMe) return true;
    const participant = key.participant;
    if (!participant) return false;
    const selfSet = new Set<string>();
    const pushSelf = (jid?: string | null) => {
      if (!jid) return;
      selfSet.add(jid);
      try {
        selfSet.add(jidNormalizedUser(jid));
      } catch {
        // Ignore
      }
    };
    pushSelf(this.getSelfJid());
    pushSelf(this.sock?.user?.id);
    pushSelf((this.sock?.user as { lid?: string } | undefined)?.lid);
    return this.getChatAliases(participant).some((a) => selfSet.has(a));
  }

  private markBotCleaned(id?: string | null): void {
    if (!id) return;
    this.botCleanedIds.add(id);
    this.recentMessages.delete(id);
    if (this.botCleanedIds.size > 300) {
      const oldest = this.botCleanedIds.values().next().value;
      if (oldest) this.botCleanedIds.delete(oldest);
    }
  }

  private async deleteMessageCleanly(
    activeSock: WASocket,
    chatId: string,
    entry: { key: NonNullable<WAMessage['key']>; timestamp: number }
  ): Promise<void> {
    if (!entry.key?.id) return;
    this.markBotCleaned(entry.key.id);
    const targetChat = entry.key.remoteJid || chatId;
    const cleanKey: WAMessage['key'] = {
      remoteJid: targetChat,
      id: entry.key.id,
      fromMe: Boolean(entry.key.fromMe),
      ...(entry.key.participant ? { participant: jidNormalizedUser(entry.key.participant) } : {}),
    };
    // Use local deleteForMe ONLY — never send { delete } REVOKE so zero "You deleted this message" tombstones appear
    await activeSock
      .chatModify(
        {
          deleteForMe: {
            deleteMedia: true,
            key: cleanKey,
            timestamp: entry.timestamp || Math.floor(Date.now() / 1000),
          },
        },
        targetChat
      )
      .catch(() => {});
  }

  private trackGameMessage(
    chatId: string,
    key?: WAMessage['key'] | null,
    timestamp?: number
  ): void {
    if (!key?.id || !chatId || chatId.startsWith('web-room-') || chatId === 'console-tester') return;
    const normChat = jidNormalizedUser(chatId) || chatId;
    const list = this.gameMessageKeysByChat.get(normChat) || [];
    if (!list.some((item) => item.key.id === key.id)) {
      list.push({
        key: { ...key, remoteJid: key.remoteJid || chatId },
        timestamp: timestamp || Math.floor(Date.now() / 1000),
      });
      if (list.length > 30) list.shift();
      this.gameMessageKeysByChat.set(normChat, list);
    }
  }

  private async clearChatGameMessages(
    activeSock: WASocket,
    chatId: string,
    extraIncomingMsg?: WAMessage
  ): Promise<void> {
    const toDelete = new Map<string, { key: NonNullable<WAMessage['key']>; timestamp: number }>();

    for (const alias of this.getChatAliases(chatId)) {
      const list = this.gameMessageKeysByChat.get(alias);
      if (list) {
        for (const item of list) {
          if (item.key?.id) toDelete.set(item.key.id, item);
        }
        this.gameMessageKeysByChat.delete(alias);
      }
      const prevBoard = this.lastGameMsgKeyByChat.get(alias);
      if (prevBoard?.key?.id) {
        toDelete.set(prevBoard.key.id, prevBoard);
        this.lastGameMsgKeyByChat.delete(alias);
      }
    }

    if (extraIncomingMsg?.key?.id) {
      toDelete.set(extraIncomingMsg.key.id, {
        key: extraIncomingMsg.key,
        timestamp: this.extractMsgTimestamp(extraIncomingMsg),
      });
    }

    if (toDelete.size > 0) {
      await Promise.race([
        Promise.allSettled(
          Array.from(toDelete.values()).map((entry) =>
            this.deleteMessageCleanly(activeSock, chatId, entry)
          )
        ),
        new Promise((r) => setTimeout(r, 750)),
      ]);
    }
  }

  private async sendGameBoardOrEdit(
    activeSock: WASocket,
    chatId: string,
    text: string,
    stillPlaying: boolean,
    quoteMsg?: WAMessage,
    cleanIncomingMove = false,
    sessionChatId?: string
  ): Promise<WAMessage | undefined> {
    const snap = getChatSessionVisualSnapshot(sessionChatId || chatId, true);
    const shouldRenderVisual = Boolean(snap && !text.startsWith('🛑'));

    // Run message cleanup and live looping animation render concurrently for snappy response times
    const [, liveVideo] = await Promise.all([
      this.clearChatGameMessages(activeSock, chatId, cleanIncomingMove ? quoteMsg : undefined),
      shouldRenderVisual && snap ? renderGameBoardLiveVideo(snap) : Promise.resolve(null),
    ]);

    if (liveVideo && liveVideo.mp4.length > 0) {
      const shortCaption = `🎮 *${snap?.title || 'WASBOT Game'}* · LIVE`;
      const caption = text.length <= 980 ? text : shortCaption;
      const videoPayload = {
        video: liveVideo.mp4,
        gifPlayback: true,
        mimetype: 'video/mp4',
        jpegThumbnail: liveVideo.jpegThumbnail,
        width: liveVideo.width,
        height: liveVideo.height,
        seconds: liveVideo.seconds,
        caption,
      };
      let sentVid: WAMessage | undefined;
      try {
        sentVid = await activeSock.sendMessage(
          chatId,
          videoPayload,
          quoteMsg && !cleanIncomingMove ? { quoted: quoteMsg } : undefined
        );
      } catch (err) {
        this.pushLog(
          'system',
          'Live Game',
          `Live video send failed: ${err instanceof Error ? err.message : 'Error'}`
        );
        sentVid = await activeSock.sendMessage(chatId, videoPayload).catch(() => undefined);
      }
      if (sentVid?.key?.id) {
        const ts = this.extractMsgTimestamp(sentVid);
        this.trackSentMessage(sentVid.key.id, sentVid.key, chatId, sentVid);
        this.trackGameMessage(chatId, sentVid.key, ts);
      }
      if (text.length > 980 && sentVid) {
        const sentExtra = await activeSock.sendMessage(chatId, { text }).catch(() => undefined);
        if (sentExtra?.key?.id) {
          const tsExtra = this.extractMsgTimestamp(sentExtra);
          this.trackSentMessage(sentExtra.key.id, sentExtra.key, chatId, sentExtra);
          this.trackGameMessage(chatId, sentExtra.key, tsExtra);
        }
      }
      this.lastGameMsgKeyByChat.delete(chatId);
      if (sentVid) return sentVid;
    }

    const boardPng = shouldRenderVisual && snap ? renderGameBoardPng(snap) : null;
    if (shouldRenderVisual && !boardPng && !liveVideo) {
      this.pushLog('system', 'Live Game', `Renderer returned null for ${snap?.engine || 'game'} (${chatId})`);
    }

    if (boardPng) {
      let sentImg: WAMessage | undefined;
      try {
        sentImg = await activeSock.sendMessage(
          chatId,
          { image: boardPng, caption: text },
          quoteMsg && !cleanIncomingMove ? { quoted: quoteMsg } : undefined
        );
      } catch (err) {
        this.pushLog(
          'system',
          '3D Board',
          `Image send failed: ${err instanceof Error ? err.message : 'Error'}`
        );
        sentImg = await activeSock
          .sendMessage(chatId, { image: boardPng, caption: text })
          .catch(() => undefined);
      }
      if (sentImg?.key?.id) {
        const ts = this.extractMsgTimestamp(sentImg);
        this.trackSentMessage(sentImg.key.id, sentImg.key, chatId, sentImg);
        this.trackGameMessage(chatId, sentImg.key, ts);
      }
      this.lastGameMsgKeyByChat.delete(chatId);
      if (sentImg) return sentImg;
    }

    let sent: WAMessage | undefined;
    try {
      sent = await activeSock.sendMessage(
        chatId,
        { text },
        quoteMsg && !cleanIncomingMove ? { quoted: quoteMsg } : undefined
      );
    } catch {
      sent = await activeSock.sendMessage(chatId, { text }).catch(() => undefined);
    }
    this.trackSentMessage(sent?.key?.id, sent?.key, chatId, sent);
    if (sent?.key?.id) {
      const ts = this.extractMsgTimestamp(sent);
      this.trackGameMessage(chatId, sent.key, ts);
      if (stillPlaying) {
        this.lastGameMsgKeyByChat.set(chatId, { key: sent.key, timestamp: ts });
      }
    }
    if (!stillPlaying) {
      this.lastGameMsgKeyByChat.delete(chatId);
    }
    return sent;
  }

  private trackSentMessage(
    id?: string | null,
    key?: WAMessage['key'] | null,
    chatId?: string | null,
    sentMsg?: WAMessage | null
  ): void {
    if (!id) return;
    this.sentMessageIds.add(id);
    if (this.sentMessageIds.size > 150) {
      const oldest = this.sentMessageIds.values().next().value;
      if (oldest) this.sentMessageIds.delete(oldest);
    }
    const targetChat = chatId || key?.remoteJid;
    if (key?.id && targetChat && !targetChat.startsWith('web-room-') && targetChat !== 'console-tester') {
      const list = this.sentKeysByChat.get(targetChat) || [];
      list.push({ key, timestamp: this.extractMsgTimestamp(sentMsg) });
      if (list.length > 25) list.shift();
      this.sentKeysByChat.set(targetChat, list);
      if (this.sentKeysByChat.size > 50) {
        const oldestChat = this.sentKeysByChat.keys().next().value;
        if (oldestChat) this.sentKeysByChat.delete(oldestChat);
      }
    }
  }

  constructor(
    onBroadcast: (state: WhatsAppPublicState) => void,
    onMultiplayerUpdate?: (room: MultiplayerRoomPublic) => void,
    instanceConfig?: BotInstanceConfig
  ) {
    this.onBroadcast = onBroadcast;
    this.onMultiplayerUpdate = onMultiplayerUpdate;
    this.isPrimaryInstance = instanceConfig?.isPrimary !== false;
    this.instanceLabel = (instanceConfig?.label || '').trim() || 'WASBOT.io';
    this.prefix = (instanceConfig?.defaultPrefix || process.env.BOT_PREFIX || '.').trim() || '.';
    if (instanceConfig?.defaultBotMode) {
      this.botMode = instanceConfig.defaultBotMode;
    }
    if (instanceConfig?.defaultCompanionMode) {
      this.companionMode = instanceConfig.defaultCompanionMode;
    }
    if (instanceConfig?.defaultSystemPrompt?.trim()) {
      this.geminiSystemPrompt = instanceConfig.defaultSystemPrompt.trim();
    }
    if (instanceConfig?.label?.trim()) {
      this.botMemory.botName = instanceConfig.label.trim();
    }

    const customAuthDir = (instanceConfig?.authDir || process.env.WA_AUTH_DIR || '').trim();
    const isProdOrRender = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
    // In local/dev preview, store runtime auth & media in os.tmpdir() so writing creds.json
    // during WhatsApp pairing never triggers a workspace reload and drops the active pairing code.
    const defaultDataRoot = isProdOrRender
      ? path.join(process.cwd(), '.wasbot-data')
      : path.join(os.tmpdir(), 'wasbot-data');
    let resolvedAuthDir = customAuthDir || path.join(defaultDataRoot, 'wa-auth');
    let resolvedMediaDir =
      (instanceConfig?.mediaDir || '').trim() || path.join(defaultDataRoot, 'wa-media');
    try {
      fs.mkdirSync(resolvedAuthDir, { recursive: true });
      fs.mkdirSync(resolvedMediaDir, { recursive: true });
    } catch {
      const safeSuffix = (instanceConfig?.instanceId || 'primary').replace(/[^a-zA-Z0-9_-]/g, '');
      resolvedAuthDir = path.join(os.tmpdir(), `wasbot-auth-${safeSuffix}`);
      resolvedMediaDir = path.join(os.tmpdir(), `wasbot-media-${safeSuffix}`);
      fs.mkdirSync(resolvedAuthDir, { recursive: true });
      fs.mkdirSync(resolvedMediaDir, { recursive: true });
    }
    this.authDir = resolvedAuthDir;
    this.mediaDir = resolvedMediaDir;
    this.refreshCredsCacheFromDisk();
    this.hydrateMediaVaultFromDisk();
    this.hydrateMsgStoreFromDisk();
    this.hydrateAntiVvConfigFromDisk();
    this.hydrateBotMemoryFromDisk();
    this.pushLog('system', this.instanceLabel, 'Levanter msgstore, RPG 3D/2D & fast command router initialized.');

    if (this.isPrimaryInstance) {
      setMultiplayerNotifier((chatId, message, room) => {
        if (room && this.onMultiplayerUpdate) {
          this.onMultiplayerUpdate(room);
        }
        if (!message) return;
        this.pushLog('out', this.instanceLabel, message);
        if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('web-room-') && chatId !== 'console-tester') {
          const activeSock = this.sock;
          const wireJid = this.latestWireJidByChat.get(chatId) || chatId;
          const stillPlaying = hasActiveChatGame(chatId);
          void this.sendGameBoardOrEdit(activeSock, wireJid, message, stillPlaying, undefined, false, chatId).catch(() => {});
        }
      });
    }
  }

  private pushLog(direction: 'in' | 'out' | 'system', sender: string, text: string): void {
    const entry: BotLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      direction,
      sender,
      text: text.slice(0, 600),
    };
    this.logs = [entry, ...this.logs].slice(0, 40);
    this.emitState();
  }

  private formatWhatsAppTaskSign(title: string, steps: ActiveBotTaskStep[]): string {
    const hasRunning = steps.some((s) => s.status === 'running' || s.status === 'pending');
    const hasError = steps.some((s) => s.status === 'error');
    const header = hasError
      ? `⚠️ *Task Error:* ${title}`
      : hasRunning
      ? `⏳ *Working on:* ${title}`
      : `✅ *Completed:* ${title}`;
    const lines = steps.map((step) => {
      const icon =
        step.status === 'done'
          ? '✅'
          : step.status === 'running'
          ? '⏳'
          : step.status === 'error'
          ? '⚠️'
          : '▫️';
      return `${icon} ${step.label}`;
    });
    return `${header}\n${lines.join('\n')}`;
  }

  private upsertActiveTask(task: ActiveBotTask): void {
    const exists = this.activeTasks.some((t) => t.id === task.id);
    this.activeTasks = exists
      ? this.activeTasks.map((t) => (t.id === task.id ? task : t))
      : [task, ...this.activeTasks].slice(0, 6);
    this.emitState(true);
  }

  private async runTrackedTask<T>(
    chatId: string,
    wireJid: string,
    rawMsg: WAMessage | undefined,
    meta:
      | {
          isGameTurn?: boolean;
          mentions?: string[];
          sendRpgButtons?: boolean;
          rpgVisual?: RpgVisualScene;
          statusMsgKey?: WAMessage['key'];
        }
      | undefined,
    title: string,
    stepLabels: string[],
    executor: (
      advance: (stepIdx: number, customLabel?: string) => Promise<void>
    ) => Promise<{ result: T; markMediaDone?: boolean }>
  ): Promise<T> {
    const taskId = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const cleanLabels = stepLabels.length > 0 ? stepLabels : ['Running task'];
    const steps: ActiveBotTaskStep[] = cleanLabels.map((label, i) => ({
      label,
      status: i === 0 ? 'running' : 'pending',
    }));
    const task: ActiveBotTask = {
      id: taskId,
      chatId,
      title,
      status: 'running',
      steps,
      startedAt: nowIso,
      updatedAt: nowIso,
    };
    this.upsertActiveTask({ ...task, steps: steps.map((s) => ({ ...s })) });

    const isLiveWa =
      Boolean(this.sock) &&
      this.connectionState === 'connected' &&
      !chatId.startsWith('console') &&
      !chatId.startsWith('web-room-');
    let statusMsg: WAMessage | undefined;
    let lastWaEditAt = 0;

    if (isLiveWa && this.sock) {
      void this.sock.sendPresenceUpdate('composing', wireJid).catch(() => {});
      try {
        statusMsg = await this.sock.sendMessage(
          wireJid,
          { text: this.formatWhatsAppTaskSign(title, steps) },
          rawMsg ? { quoted: rawMsg } : undefined
        );
        if (statusMsg?.key) {
          this.trackSentMessage(statusMsg.key.id, statusMsg.key, wireJid, statusMsg);
          if (meta) meta.statusMsgKey = statusMsg.key;
        }
        lastWaEditAt = Date.now();
      } catch {
        // Ignore if status preview could not be posted
      }
    }

    const advance = async (stepIdx: number, customLabel?: string) => {
      for (let i = 0; i < steps.length; i += 1) {
        if (i < stepIdx) steps[i] = { ...steps[i], status: 'done' };
        else if (i === stepIdx)
          steps[i] = { label: customLabel || steps[i].label, status: 'running' };
        else steps[i] = { ...steps[i], status: 'pending' };
      }
      task.updatedAt = new Date().toISOString();
      this.upsertActiveTask({ ...task, steps: steps.map((s) => ({ ...s })) });

      if (isLiveWa && this.sock && statusMsg?.key && Date.now() - lastWaEditAt >= 350) {
        lastWaEditAt = Date.now();
        await this.sock
          .sendMessage(wireJid, {
            text: this.formatWhatsAppTaskSign(title, steps),
            edit: statusMsg.key,
          })
          .catch(() => {});
      }
    };

    try {
      const outcome = await executor(advance);
      for (let i = 0; i < steps.length; i += 1) {
        steps[i] = { ...steps[i], status: 'done' };
      }
      task.status = 'done';
      task.updatedAt = new Date().toISOString();
      this.upsertActiveTask({ ...task, steps: steps.map((s) => ({ ...s })) });

      if (isLiveWa && this.sock && statusMsg?.key && outcome.markMediaDone) {
        await this.sock
          .sendMessage(wireJid, {
            text: this.formatWhatsAppTaskSign(title, steps),
            edit: statusMsg.key,
          })
          .catch(() => {});
      }

      setTimeout(() => {
        this.activeTasks = this.activeTasks.filter((t) => t.id !== taskId);
        this.emitState();
      }, 15_000);

      return outcome.result;
    } catch (err) {
      const runningIdx = steps.findIndex((s) => s.status === 'running');
      if (runningIdx >= 0) {
        steps[runningIdx] = { ...steps[runningIdx], status: 'error' };
      }
      task.status = 'error';
      task.updatedAt = new Date().toISOString();
      this.upsertActiveTask({ ...task, steps: steps.map((s) => ({ ...s })) });

      if (isLiveWa && this.sock && statusMsg?.key) {
        await this.sock
          .sendMessage(wireJid, {
            text: this.formatWhatsAppTaskSign(title, steps),
            edit: statusMsg.key,
          })
          .catch(() => {});
      }

      setTimeout(() => {
        this.activeTasks = this.activeTasks.filter((t) => t.id !== taskId);
        this.emitState();
      }, 15_000);
      throw err;
    }
  }

  private emitState(immediate = false): void {
    if (immediate) {
      if (this.emitStateTimer) {
        clearTimeout(this.emitStateTimer);
        this.emitStateTimer = null;
      }
      this.onBroadcast(this.getPublicState());
      return;
    }
    if (this.emitStateTimer) return;
    this.emitStateTimer = setTimeout(() => {
      this.emitStateTimer = null;
      this.onBroadcast(this.getPublicState());
    }, 150);
  }

  private isCredsPaired(
    creds: { registered?: boolean; account?: unknown; me?: { id?: string } } | null | undefined
  ): boolean {
    if (!creds || typeof creds !== 'object') return false;
    return Boolean(creds.registered || (creds.account && creds.me?.id));
  }

  private refreshCredsCacheFromDisk(): void {
    try {
      const credsPath = path.join(this.authDir, 'creds.json');
      if (!fs.existsSync(credsPath)) {
        this.sessionAvailableCached = false;
        this.linkedPlatformCached = null;
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf-8')) as {
        registered?: boolean;
        account?: unknown;
        me?: { id?: string };
        platform?: unknown;
      };
      this.sessionAvailableCached = this.isCredsPaired(parsed);
      this.linkedPlatformCached =
        typeof parsed?.platform === 'string' && parsed.platform.trim() ? parsed.platform.trim() : null;
    } catch {
      this.sessionAvailableCached = false;
    }
  }

  private hasSavedPairedSessionOnDisk(): boolean {
    this.refreshCredsCacheFromDisk();
    return this.sessionAvailableCached;
  }

  private getLinkedPlatform(): string | null {
    const livePlatform = this.sock?.authState?.creds?.platform;
    if (typeof livePlatform === 'string' && livePlatform.trim()) {
      this.linkedPlatformCached = livePlatform.trim();
      return this.linkedPlatformCached;
    }
    return this.linkedPlatformCached;
  }

  private getBrowserProfile(mode: CompanionMode): [string, string, string] {
    if (mode === 'smb_android') {
      return Browsers.smba('13.0');
    }
    if (mode === 'android') {
      return Browsers.android('13.0');
    }
    return ['Ubuntu', 'Chrome', '20.0.04'];
  }

  private getCompanionLabel(mode: CompanionMode): string {
    if (mode === 'smb_android') return 'WA Business (Android)';
    if (mode === 'android') return 'Android Companion';
    return 'Ubuntu (Chrome)';
  }

  private readSavedCompanionMode(): CompanionMode {
    try {
      const modePath = path.join(this.authDir, 'companion-mode.json');
      if (fs.existsSync(modePath)) {
        const parsed = JSON.parse(fs.readFileSync(modePath, 'utf-8')) as { companionMode?: string };
        if (
          parsed?.companionMode === 'android' ||
          parsed?.companionMode === 'smb_android' ||
          parsed?.companionMode === 'web'
        ) {
          return parsed.companionMode;
        }
      }
    } catch {
      // Fall back below
    }
    this.refreshCredsCacheFromDisk();
    const diskPlatform = this.getLinkedPlatform()?.toLowerCase() || '';
    if (diskPlatform.includes('smba') || diskPlatform.includes('smb')) {
      return 'smb_android';
    }
    if (diskPlatform.includes('android')) {
      return 'android';
    }
    if (
      diskPlatform.includes('web') ||
      diskPlatform.includes('chrome') ||
      diskPlatform.includes('safari') ||
      diskPlatform.includes('ubuntu') ||
      diskPlatform.includes('mac') ||
      diskPlatform.includes('desktop')
    ) {
      return 'web';
    }
    return this.antivvConfig.mode !== 'off' ? 'android' : 'web';
  }

  private writeSavedCompanionMode(mode: CompanionMode): void {
    try {
      const modePath = path.join(this.authDir, 'companion-mode.json');
      fs.writeFileSync(modePath, JSON.stringify({ companionMode: mode }), 'utf-8');
    } catch {
      // Non-fatal
    }
  }

  public getPublicState(): WhatsAppPublicState {
    return {
      connectionState: this.connectionState,
      mode: this.mode,
      companionMode: this.companionMode,
      linkedPlatform: this.getLinkedPlatform(),
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      phoneNumber: this.phoneNumber,
      userJid: this.userJid,
      userName: this.userName,
      lastError: this.lastError,
      prefix: this.prefix,
      botMode: this.botMode,
      geminiAutoReply: this.geminiAutoReply,
      geminiSystemPrompt: this.geminiSystemPrompt,
      afkReason: this.afkReason,
      plugins: this.plugins,
      customCommands: listCustomCommands(),
      logs: this.logs,
      activeTasks: this.activeTasks,
      startedAt: this.startedAt,
      sessionAvailable: this.sock?.authState?.creds
        ? this.isCredsPaired(this.sock.authState.creds) || this.sessionAvailableCached
        : this.sessionAvailableCached,
      envSessionConfigured: Boolean((process.env.SESSION_ID || process.env.WASBOT_SESSION_ID || '').trim()),
      protection: {
        antivv: this.isPluginOn('antivv'),
        antivvVoiceNote: this.isPluginOn('antivvoicenote'),
        antivvVideo: this.isPluginOn('antivvideo'),
        autoRestoreDeletedText: this.isPluginOn('antiviewdelettext'),
        autoRestoreDeletedVoiceNote: this.isPluginOn('antirestordeletedvoicenote'),
        autoRestoreDeletedVideo: this.isPluginOn('antirestordeletedvideo'),
        autoRestoreDeletedSticker: this.isPluginOn('antirestordeletedchatsticker'),
        antiUnblockSelf: this.isPluginOn('antiunblockself'),
        antiCannotBlockMe: this.antiCannotBlockMe,
        antiUserCannotBlockMe: this.antiUserCannotBlockMe,
        oldChatSync: this.oldChatSync,
        newChatSync: this.newChatSync,
        syncedChatsCount: this.knownChatJids.size,
        syncedOldMessagesCount: this.syncedOldMessagesCount,
        syncedNewMessagesCount: this.syncedNewMessagesCount,
        deletedCapturedCount: this.deletedTexts.length + this.deletedMedia.length,
        viewOnceUnlockedCount: this.savedViewOnceCount,
        lastSyncAt: this.lastSyncAt,
      },
    };
  }

  public addCustomCommand(input: {
    trigger: string;
    response: string;
    mode?: 'static' | 'ai';
    description?: string;
    createdBy: string;
  }): CustomCommandItem[] {
    const next = upsertCustomCommand(input);
    const cleanTrigger = input.trigger.trim().replace(/^[.!/#]+/, '').toLowerCase();
    this.pushLog('system', input.createdBy, `Saved custom command ${this.prefix}${cleanTrigger}`);
    return next;
  }

  public deleteCustomCommand(trigger: string): { removed: boolean; commands: CustomCommandItem[] } {
    const res = removeCustomCommand(trigger);
    if (res.removed) {
      const cleanTrigger = trigger.trim().replace(/^[.!/#]+/, '').toLowerCase();
      this.pushLog('system', 'WASBOT.io', `Removed custom command ${this.prefix}${cleanTrigger}`);
    }
    return res;
  }

  public async connectWithQR(companionMode: CompanionMode = 'android'): Promise<WhatsAppPublicState> {
    this.wasAutoBooted = false;
    return this.startSocket('qr', null, true, companionMode);
  }

  public async connectWithPhone(
    rawPhone: string,
    companionMode: CompanionMode = 'android'
  ): Promise<WhatsAppPublicState> {
    const digits = rawPhone.replace(/\D/g, '').replace(/^00+/, '');
    if (digits.length < 7 || digits.length > 15) {
      throw new Error('Enter a valid international phone number with country code (7-15 digits, e.g. 2349049406677).');
    }
    this.wasAutoBooted = false;
    return this.startSocket('phone', digits, true, companionMode);
  }

  public async autoBootSession(): Promise<void> {
    if (this.isShuttingDown || this.connectionState === 'connected' || this.connectionState === 'connecting') {
      return;
    }

    // 1) Try existing persistent auth on disk first — ONLY if pairing actually completed
    // (requestPairingCode writes creds.me.id before pairing completes, so never boot on me.id alone!)
    if (this.hasSavedPairedSessionOnDisk()) {
      this.wasAutoBooted = true;
      const savedCompanion = this.readSavedCompanionMode();
      this.pushLog(
        'system',
        'Auto-Sync',
        `Found saved WhatsApp session on disk (${this.getCompanionLabel(savedCompanion)}). Auto-reconnecting...`
      );
      await this.startSocket('qr', null, false, savedCompanion);
      return;
    }

    // 2) Try SESSION_ID / WASBOT_SESSION_ID environment variable (survives every Render free-tier deploy!)
    const envSession = (process.env.SESSION_ID || process.env.WASBOT_SESSION_ID || '').trim();
    if (envSession) {
      try {
        this.wasAutoBooted = true;
        this.pushLog('system', 'Auto-Sync', 'Found SESSION_ID in environment. Auto-connecting WhatsApp...');
        await this.restoreSessionId(envSession);
      } catch (err) {
        this.wasAutoBooted = false;
        this.lastError = `SESSION_ID auto-boot failed: ${err instanceof Error ? err.message : 'Invalid session'}`;
        this.pushLog('system', 'Auto-Sync', this.lastError);
        this.emitState();
      }
    }
  }

  public async shutdownGracefully(): Promise<void> {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.msgStoreSaveTimer) {
      clearTimeout(this.msgStoreSaveTimer);
      this.msgStoreSaveTimer = null;
    }
    if (this.emitStateTimer) {
      clearTimeout(this.emitStateTimer);
      this.emitStateTimer = null;
    }
    this.saveMsgStoreToDiskNow();
    await this.cleanupSocketOnly();
  }

  private async cleanupSocketOnly(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        this.sock.ev.removeAllListeners('connection.update');
        this.sock.ev.removeAllListeners('creds.update');
        this.sock.ev.removeAllListeners('messages.upsert');
        this.sock.ev.removeAllListeners('messages.update');
        this.sock.ev.removeAllListeners('messaging-history.set');
        this.sock.ev.removeAllListeners('groups.upsert');
        this.sock.ev.removeAllListeners('groups.update');
        this.sock.ev.removeAllListeners('group-participants.update');
        this.sock.ev.removeAllListeners('blocklist.set');
        this.sock.ev.removeAllListeners('blocklist.update');
        this.sock.end(undefined);
      } catch {
        // Ignore socket teardown errors
      }
      this.sock = null;
    }
  }

  public async disconnect(clearAuth = true): Promise<WhatsAppPublicState> {
    await this.cleanupSocketOnly();
    if (clearAuth) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
      if (this.msgStoreSaveTimer) {
        clearTimeout(this.msgStoreSaveTimer);
        this.msgStoreSaveTimer = null;
      }
      this.rawMessagesById.clear();
      this.recentMessages.clear();
      this.sessionAvailableCached = false;
      this.linkedPlatformCached = null;
      try {
        fs.rmSync(path.join(this.mediaDir, 'msgstore.json'), { force: true });
      } catch {
        // Ignore cleanup failure
      }
    }
    this.connectionState = 'disconnected';
    this.mode = null;
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.phoneNumber = null;
    this.userJid = null;
    this.userName = null;
    this.lastError = null;
    this.reconnectAttempts = 0;
    this.welcomeSentForSession = false;
    this.wasAutoBooted = false;
    this.sentMessageIds.clear();
    this.lastGameMsgKeyByChat.clear();
    this.gameMessageKeysByChat.clear();
    this.unavailableViewOnceIds.clear();
    this.unavailableViewOnceInfoById.clear();
    this.botCleanedIds.clear();
    this.sentKeysByChat.clear();
    this.pendingDetailByChat.clear();
    this.pendingMediaTasks.clear();
    this.groupMetadataCache.clear();
    this.lidToPnMap.clear();
    this.latestWireJidByChat.clear();
    this.mChatHistoryByChat.clear();
    this.placeholderResendMap.clear();
    this.pushLog('system', 'WASBOT.io', clearAuth ? 'Session disconnected and local auth cleared.' : 'Socket disconnected.');
    this.emitState(true);
    return this.getPublicState();
  }

  public exportSessionId(): string {
    const credsPath = path.join(this.authDir, 'creds.json');
    if (!fs.existsSync(credsPath) || !this.hasSavedPairedSessionOnDisk()) {
      throw new Error('No active WhatsApp credentials found yet. Pair a device first.');
    }
    const raw = fs.readFileSync(credsPath, 'utf-8');
    // Compact gzipped format fits cleanly in Render env vars & WhatsApp messages
    const compressed = zlib.gzipSync(Buffer.from(raw, 'utf-8'));
    return `WASBOT2~${compressed.toString('base64')}`;
  }

  public async restoreSessionId(
    sessionId: string,
    companionModeOverride?: CompanionMode
  ): Promise<WhatsAppPublicState> {
    const { credsJson, extraFiles } = parsePortableSessionPayload(sessionId);
    // Start with a clean auth dir containing the restored creds.json (+ any Levanter keys) so stale signal keys never cause Bad MAC
    fs.rmSync(this.authDir, { recursive: true, force: true });
    fs.mkdirSync(this.authDir, { recursive: true });
    fs.writeFileSync(path.join(this.authDir, 'creds.json'), credsJson, 'utf-8');
    for (const [fileName, contents] of Object.entries(extraFiles)) {
      const resolved = path.resolve(this.authDir, fileName);
      if (resolved.startsWith(this.authDir + path.sep)) {
        fs.writeFileSync(resolved, contents, 'utf-8');
      }
    }
    this.refreshCredsCacheFromDisk();
    this.pushLog('system', this.instanceLabel, 'Restored credentials from SESSION_ID. Connecting...');
    return this.startSocket('qr', null, false, companionModeOverride || this.companionMode);
  }

  private safeNormalizeJid(jid?: string | null): string {
    if (!jid) return '';
    try {
      return jidNormalizedUser(jid) || jid.replace(/:\d+@/, '@');
    } catch {
      return jid.replace(/:\d+@/, '@');
    }
  }

  private registerLidMapping(jidA?: string | null, jidB?: string | null): void {
    const a = this.safeNormalizeJid(jidA);
    const b = this.safeNormalizeJid(jidB);
    if (!a || !b || a === b) return;
    if (a.endsWith('@lid') && b.endsWith('@s.whatsapp.net')) {
      this.lidToPnMap.set(a, b);
    } else if (b.endsWith('@lid') && a.endsWith('@s.whatsapp.net')) {
      this.lidToPnMap.set(b, a);
    }
    if (this.lidToPnMap.size > 600) {
      const oldest = this.lidToPnMap.keys().next().value;
      if (oldest) this.lidToPnMap.delete(oldest);
    }
  }

  private resolveCanonicalChatId(remoteJid: string, remoteJidAlt?: string | null): string {
    this.registerLidMapping(remoteJid, remoteJidAlt);
    const norm = this.safeNormalizeJid(remoteJid) || remoteJid;
    if (norm.endsWith('@g.us')) return norm;
    const altNorm = this.safeNormalizeJid(remoteJidAlt);
    if (altNorm.endsWith('@s.whatsapp.net')) return altNorm;
    if (norm.endsWith('@lid')) {
      return this.lidToPnMap.get(norm) || norm;
    }
    return norm;
  }

  private getChatAliases(chatId: string, altJid?: string | null): string[] {
    this.registerLidMapping(chatId, altJid);
    const set = new Set<string>();
    const add = (jid?: string | null) => {
      if (!jid) return;
      set.add(jid);
      const norm = this.safeNormalizeJid(jid);
      if (norm) {
        set.add(norm);
        const mappedPn = this.lidToPnMap.get(norm);
        if (mappedPn) set.add(mappedPn);
      }
      const stripped = jid.replace(/:\d+@/, '@');
      if (stripped) set.add(stripped);
    };
    add(chatId);
    add(altJid);
    return Array.from(set);
  }

  private normalizeMediaKey(raw: unknown): Uint8Array | undefined {
    if (!raw) return undefined;
    if (raw instanceof Uint8Array) return raw.length > 0 ? raw : undefined;
    if (typeof raw === 'string' && raw.length > 0) {
      const buf = Buffer.from(raw, 'base64');
      return buf.length > 0 ? buf : undefined;
    }
    if (Array.isArray(raw) && raw.length > 0) {
      return Uint8Array.from(raw.map((v) => Number(v) & 0xff));
    }
    if (typeof raw === 'object') {
      const entries = Object.entries(raw as Record<string, unknown>)
        .filter(([k]) => /^\d+$/.test(k))
        .sort((a, b) => Number(a[0]) - Number(b[0]));
      if (entries.length > 0) {
        return Uint8Array.from(entries.map(([, v]) => Number(v) & 0xff));
      }
    }
    return undefined;
  }

  private hasRichMediaFields(msgContent: Record<string, unknown> | undefined | null): boolean {
    if (!msgContent) return false;
    const details = this.extractMediaDetails(msgContent);
    if (!details) return false;
    const hasKey = Boolean(this.normalizeMediaKey(details.mediaObj.mediaKey));
    const hasPath =
      (typeof details.mediaObj.directPath === 'string' && details.mediaObj.directPath.startsWith('/')) ||
      (typeof details.mediaObj.url === 'string' && details.mediaObj.url.startsWith('https://'));
    return hasKey || hasPath;
  }

  private serializeMsgStoreJson(): string {
    const entries = Array.from(this.rawMessagesById.values()).slice(-300);
    return JSON.stringify(entries, (_k, v) => {
      if (v instanceof Uint8Array || Buffer.isBuffer(v)) {
        return { __u8: Buffer.from(v).toString('base64') };
      }
      return v;
    });
  }

  private saveMsgStoreToDiskNow(): void {
    try {
      const storeFile = path.join(this.mediaDir, 'msgstore.json');
      fs.writeFileSync(storeFile, this.serializeMsgStoreJson(), 'utf-8');
    } catch {
      // Non-fatal if temp disk write fails
    }
  }

  private scheduleSaveMsgStoreToDisk(): void {
    if (this.msgStoreSaveTimer) return;
    this.msgStoreSaveTimer = setTimeout(() => {
      this.msgStoreSaveTimer = null;
      const storeFile = path.join(this.mediaDir, 'msgstore.json');
      try {
        const json = this.serializeMsgStoreJson();
        void fs.promises.writeFile(storeFile, json, 'utf-8').catch(() => {});
      } catch {
        // Non-fatal
      }
    }, 4000);
  }

  private hydrateMsgStoreFromDisk(): void {
    try {
      const storeFile = path.join(this.mediaDir, 'msgstore.json');
      if (!fs.existsSync(storeFile)) return;
      const raw = fs.readFileSync(storeFile, 'utf-8');
      const parsed = JSON.parse(raw, (_k, v) => {
        if (v && typeof v === 'object' && '__u8' in v && typeof (v as { __u8: unknown }).__u8 === 'string') {
          return Uint8Array.from(Buffer.from((v as { __u8: string }).__u8, 'base64'));
        }
        return v;
      }) as WAMessage[];
      if (!Array.isArray(parsed)) return;
      for (const m of parsed) {
        const msgId = m?.key?.id;
        if (!msgId || !m?.message) continue;
        this.rawMessagesById.set(msgId, m);
        const remoteJid = m.key.remoteJid;
        if (!remoteJid || remoteJid === 'status@broadcast') continue;
        const alt = (m.key as { remoteJidAlt?: string }).remoteJidAlt;
        const vo = this.extractViewOncePayload(m.message as Record<string, unknown>);
        if (vo) {
          for (const alias of this.getChatAliases(remoteJid, alt)) {
            this.lastViewOnceByChat.set(alias, m);
          }
          this.lastViewOnceGlobal = m;
        }
      }
      while (this.rawMessagesById.size > 1500) {
        const oldest = this.rawMessagesById.keys().next().value;
        if (!oldest) break;
        this.rawMessagesById.delete(oldest);
      }
    } catch {
      // Ignore corrupt msgstore on boot
    }
  }

  private cacheRawMessage(msg: WAMessage): void {
    const msgId = msg.key?.id;
    if (!msgId || !msg.message) return;
    const existing = this.rawMessagesById.get(msgId);
    if (existing?.message) {
      const existingRich = this.hasRichMediaFields(existing.message as Record<string, unknown>);
      const incomingRich = this.hasRichMediaFields(msg.message as Record<string, unknown>);
      if (existingRich && !incomingRich) {
        // Keep the full payload with mediaKey/CDN path intact
        return;
      }
      this.rawMessagesById.delete(msgId);
    }
    this.rawMessagesById.set(msgId, msg);
    if (this.rawMessagesById.size > 1500) {
      const oldest = this.rawMessagesById.keys().next().value;
      if (oldest) this.rawMessagesById.delete(oldest);
    }
    this.scheduleSaveMsgStoreToDisk();
  }

  private getSelfJid(): string {
    const rawJid = this.sock?.user?.id || (this.phoneNumber ? `${this.phoneNumber}@s.whatsapp.net` : '');
    return rawJid ? rawJid.replace(/:\d+@/, '@') : '';
  }

  private unwrapMessageContent(
    msgContent: Record<string, unknown> | undefined | null
  ): Record<string, unknown> | null {
    if (!msgContent || typeof msgContent !== 'object') return null;
    let cur: Record<string, unknown> | undefined | null = msgContent;
    for (let depth = 0; depth < 10 && cur && typeof cur === 'object'; depth++) {
      const next: Record<string, unknown> | undefined =
        (cur.ephemeralMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.deviceSentMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.documentWithCaptionMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.editedMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.botInvokeMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.associatedChildMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.groupStatusMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.groupStatusMessageV2 as { message?: Record<string, unknown> } | undefined)?.message ||
        ((cur.protocolMessage as { editedMessage?: Record<string, unknown> } | undefined)?.editedMessage);
      if (next && typeof next === 'object') {
        cur = next;
        continue;
      }
      break;
    }
    return cur || null;
  }

  private getQuotedContext(rawMsg: WAMessage | undefined): {
    stanzaId?: string;
    participant?: string;
    mentionedJid?: string[];
    quotedMessage?: Record<string, unknown>;
  } | null {
    const inner = this.unwrapMessageContent(rawMsg?.message as Record<string, unknown> | undefined);
    const normalized = rawMsg?.message
      ? (normalizeMessageContent(rawMsg.message) as Record<string, unknown> | undefined)
      : undefined;
    const priorityKeys = [
      'extendedTextMessage',
      'imageMessage',
      'videoMessage',
      'audioMessage',
      'documentMessage',
      'stickerMessage',
      'ptvMessage',
    ];
    for (const src of [inner, normalized, rawMsg?.message as Record<string, unknown> | undefined]) {
      if (!src || typeof src !== 'object') continue;
      const keysToCheck = [
        ...priorityKeys,
        ...Object.keys(src).filter((k) => !priorityKeys.includes(k)),
      ];
      for (const k of keysToCheck) {
        const part = src[k] as
          | {
              contextInfo?: {
                stanzaId?: string;
                participant?: string;
                mentionedJid?: string[];
                quotedMessage?: Record<string, unknown>;
              };
            }
          | undefined;
        if (part && typeof part === 'object' && part.contextInfo) {
          return part.contextInfo;
        }
      }
    }
    return null;
  }

  private extractViewOncePayload(msgContent: Record<string, unknown> | undefined | null): Record<string, unknown> | null {
    let cur = this.unwrapMessageContent(msgContent);
    for (let depth = 0; depth < 5 && cur && typeof cur === 'object'; depth++) {
      const voWrapper =
        (cur.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined)?.message ||
        (cur.viewOnceMessageV2Extension as { message?: Record<string, unknown> } | undefined)?.message;
      if (voWrapper) {
        cur = this.unwrapMessageContent(voWrapper) || voWrapper;
        // Strip viewOnce flag if still set on inner media object
        for (const k of ['imageMessage', 'videoMessage', 'audioMessage', 'ptvMessage'] as const) {
          const obj = cur[k] as Record<string, unknown> | undefined;
          if (obj && typeof obj === 'object') {
            return { [k === 'ptvMessage' ? 'videoMessage' : k]: { ...obj, viewOnce: false } };
          }
        }
        return cur;
      }
      break;
    }

    if (!cur) return null;
    for (const mediaKey of ['imageMessage', 'videoMessage', 'audioMessage', 'ptvMessage'] as const) {
      const mediaObj = cur[mediaKey] as { viewOnce?: boolean } | undefined;
      if (mediaObj && mediaObj.viewOnce) {
        return { [mediaKey === 'ptvMessage' ? 'videoMessage' : mediaKey]: { ...mediaObj, viewOnce: false } };
      }
    }
    return null;
  }

  private extractPlainText(msgContent: Record<string, unknown> | undefined | null): string {
    const unwrapped = this.unwrapMessageContent(msgContent);
    if (!unwrapped) return '';
    const voInner =
      (unwrapped.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message ||
      (unwrapped.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined)?.message ||
      (unwrapped.viewOnceMessageV2Extension as { message?: Record<string, unknown> } | undefined)?.message;
    const target = voInner || unwrapped;
    const ext = target.extendedTextMessage as { text?: string } | undefined;
    const img = target.imageMessage as { caption?: string } | undefined;
    const vid = target.videoMessage as { caption?: string } | undefined;
    const doc = target.documentMessage as { caption?: string } | undefined;
    const btn = target.buttonsResponseMessage as { selectedButtonId?: string; selectedDisplayText?: string } | undefined;
    const list = target.listResponseMessage as
      | { singleSelectReply?: { selectedRowId?: string }; title?: string }
      | undefined;
    const tpl = target.templateButtonReplyMessage as { selectedId?: string; selectedDisplayText?: string } | undefined;
    const inter = target.interactiveResponseMessage as
      | {
          body?: { text?: string };
          nativeFlowResponseMessage?: { paramsJson?: string };
        }
      | undefined;
    let interactiveId = '';
    if (inter?.nativeFlowResponseMessage?.paramsJson) {
      try {
        const parsed = JSON.parse(inter.nativeFlowResponseMessage.paramsJson) as { id?: string; cmd?: string };
        interactiveId = parsed.id || parsed.cmd || '';
      } catch {
        interactiveId = '';
      }
    }
    const conv = typeof target.conversation === 'string' ? target.conversation : '';
    return (
      conv ||
      ext?.text ||
      img?.caption ||
      vid?.caption ||
      doc?.caption ||
      btn?.selectedButtonId ||
      list?.singleSelectReply?.selectedRowId ||
      tpl?.selectedId ||
      interactiveId ||
      btn?.selectedDisplayText ||
      tpl?.selectedDisplayText ||
      list?.title ||
      inter?.body?.text ||
      ''
    );
  }

  private recordDeletedRecord(msgId: string, cached: CachedIncomingMsg): void {
    if (
      !cached.text ||
      cached.fromMe ||
      this.sentMessageIds.has(msgId) ||
      this.deletedTexts.some((d) => d.msgId === msgId)
    ) {
      return;
    }
    const rec: DeletedTextRecord = {
      id: this.deletedSeq++,
      msgId,
      chatId: cached.chatId,
      sender: cached.sender,
      text: cached.text,
      deletedAt: new Date().toISOString(),
    };
    this.deletedTexts.unshift(rec);
    this.deletedTexts = this.deletedTexts.slice(0, 60);
    this.pushLog('system', 'Anti-Delete', `Captured deleted message from ${cached.sender}: "${cached.text}"`);

    if (this.autoRestoreDeleted && this.isPluginOn('antiviewdelettext') && this.sock && this.connectionState === 'connected') {
      const restoreMsg = `♻️ *Anti-Delete Restored (#${rec.id})*\n👤 *Sender:* *${rec.sender}*\n💬 *Text:* ${rec.text}`;
      const selfJid = this.getSelfJid();
      if (cached.chatId && !cached.chatId.startsWith('console')) {
        void this.sock
          .sendMessage(cached.chatId, { text: restoreMsg })
          .then((sent) => this.trackSentMessage(sent?.key?.id, sent?.key, cached.chatId, sent))
          .catch((err) => {
            this.pushLog(
              'system',
              'Anti-Delete',
              `Restore send to chat failed: ${err instanceof Error ? err.message : String(err)}`
            );
          });
      }
      if (selfJid && !this.isSelfChatJid(this.sock, cached.chatId)) {
        void this.sock
          .sendMessage(selfJid, { text: restoreMsg })
          .then((sent) => this.trackSentMessage(sent?.key?.id, sent?.key, selfJid, sent))
          .catch((err) => {
            this.pushLog(
              'system',
              'Anti-Delete',
              `Restore copy to self failed: ${err instanceof Error ? err.message : String(err)}`
            );
          });
      }
    }
  }

  private extractMediaDetails(msgContent: Record<string, unknown> | undefined | null): {
    payload: Record<string, unknown>;
    innerType: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'stickerMessage' | 'documentMessage';
    kind: MediaKind;
    mediaObj: Record<string, unknown>;
    isViewOnce: boolean;
    isPtv?: boolean;
  } | null {
    if (!msgContent) return null;
    const unwrapped = this.unwrapMessageContent(msgContent);
    const voPayload = this.extractViewOncePayload(msgContent);
    const candidates: Array<{ src: Record<string, unknown>; vo: boolean }> = [];
    if (voPayload) candidates.push({ src: voPayload, vo: true });
    if (unwrapped) candidates.push({ src: unwrapped, vo: false });
    try {
      const normalized = normalizeMessageContent(
        msgContent as Parameters<typeof normalizeMessageContent>[0]
      ) as Record<string, unknown> | undefined;
      if (normalized) candidates.push({ src: normalized, vo: Boolean(voPayload) });
      const extracted = extractMessageContent(
        msgContent as Parameters<typeof extractMessageContent>[0]
      ) as Record<string, unknown> | undefined;
      if (extracted) candidates.push({ src: extracted, vo: Boolean(voPayload) });
    } catch {
      // Ignore protobuf normalization errors
    }

    for (const { src, vo } of candidates) {
      const extraMediaSrcs: Record<string, unknown>[] = [src];
      const interactiveHdr = (src.interactiveMessage as { header?: Record<string, unknown> } | undefined)?.header;
      if (interactiveHdr && typeof interactiveHdr === 'object') extraMediaSrcs.push(interactiveHdr);
      const buttonsObj = src.buttonsMessage as Record<string, unknown> | undefined;
      if (buttonsObj && typeof buttonsObj === 'object') extraMediaSrcs.push(buttonsObj);
      const tplHydrated = (src.templateMessage as { hydratedTemplate?: Record<string, unknown>; hydratedFourRowTemplate?: Record<string, unknown> } | undefined);
      if (tplHydrated?.hydratedTemplate) extraMediaSrcs.push(tplHydrated.hydratedTemplate);
      if (tplHydrated?.hydratedFourRowTemplate) extraMediaSrcs.push(tplHydrated.hydratedFourRowTemplate);

      for (const container of extraMediaSrcs) {
        for (const k of ['imageMessage', 'videoMessage', 'ptvMessage', 'audioMessage', 'stickerMessage', 'documentMessage'] as const) {
          const obj = container[k] as Record<string, unknown> | undefined;
          if (obj && typeof obj === 'object') {
            const normalizedKey: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'stickerMessage' | 'documentMessage' =
              k === 'ptvMessage' ? 'videoMessage' : k;
            const kind: MediaKind =
              k === 'imageMessage'
                ? 'image'
                : k === 'videoMessage' || k === 'ptvMessage'
                ? 'video'
                : k === 'audioMessage'
                ? 'voicenote'
                : k === 'documentMessage'
                ? 'document'
                : 'sticker';
            const isViewOnce = vo || Boolean(obj.viewOnce);
            const cleanObj = isViewOnce ? { ...obj, viewOnce: false } : obj;
            return {
              payload: { [normalizedKey]: cleanObj },
              innerType: normalizedKey,
              kind,
              mediaObj: cleanObj,
              isViewOnce,
              isPtv: k === 'ptvMessage',
            };
          }
        }
      }
    }
    return null;
  }

  private async downloadMediaBufferSafe(
    targetMsg: WAMessage,
    mediaDetails: {
      payload: Record<string, unknown>;
      innerType: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'stickerMessage' | 'documentMessage';
      kind: MediaKind;
      mediaObj: Record<string, unknown>;
      isPtv?: boolean;
    }
  ): Promise<Buffer | null> {
    const msgId = targetMsg.key?.id;
    if (msgId && this.mediaVault.has(msgId)) {
      return this.mediaVault.get(msgId)!.buffer;
    }

    const { payload, innerType, mediaObj, isPtv } = mediaDetails;
    const baseMediaType = innerType.replace('Message', '') as 'image' | 'video' | 'audio' | 'sticker' | 'document';
    const mediaTypesToTry: Array<'image' | 'video' | 'audio' | 'sticker' | 'document' | 'ptv' | 'ptt' | 'gif'> = isPtv
      ? ['ptv', 'video']
      : baseMediaType === 'audio' && mediaObj.ptt
      ? ['audio', 'ptt']
      : baseMediaType === 'video' && mediaObj.gifPlayback
      ? ['video', 'gif']
      : [baseMediaType];
    let mediaKey = this.normalizeMediaKey(mediaObj.mediaKey);
    let directPath =
      typeof mediaObj.directPath === 'string' && mediaObj.directPath.startsWith('/')
        ? mediaObj.directPath
        : undefined;
    let url =
      typeof mediaObj.url === 'string' && mediaObj.url.startsWith('https://')
        ? mediaObj.url
        : undefined;
    const silentLogger = pino({ level: 'silent' });
    const errors: string[] = [];

    if (!mediaKey && !url && !directPath) {
      this.lastVvDiagnostic = 'missing-media-payload';
      return null;
    }

    const sockDownloadMedia =
      (this.sock as unknown as { downloadMediaMessage?: typeof downloadMediaMessage } | null)
        ?.downloadMediaMessage || downloadMediaMessage;
    const sockDownloadStream =
      (this.sock as unknown as { downloadContentFromMessage?: typeof downloadContentFromMessage } | null)
        ?.downloadContentFromMessage || downloadContentFromMessage;

    const fileSha256 = this.normalizeMediaKey(mediaObj.fileSha256);
    const fileEncSha256 = this.normalizeMediaKey(mediaObj.fileEncSha256);

    const tryStreamCandidates = async (
      mk: Uint8Array | undefined,
      dp: string | undefined,
      u: string | undefined
    ): Promise<Buffer | null> => {
      if (!mk || (!dp && !u)) return null;
      const streamCandidates: Array<Parameters<typeof downloadContentFromMessage>[0]> = [];
      const hashFields = {
        ...(fileSha256 ? { fileSha256 } : {}),
        ...(fileEncSha256 ? { fileEncSha256 } : {}),
      };
      if (u) streamCandidates.push({ mediaKey: mk, url: u, ...hashFields });
      if (dp) streamCandidates.push({ mediaKey: mk, directPath: dp, ...hashFields });
      // Also try MAC-only without hash fields in case a phone-forwarded preview carried stale hashes
      if (u) streamCandidates.push({ mediaKey: mk, url: u });
      if (dp) streamCandidates.push({ mediaKey: mk, directPath: dp });
      streamCandidates.push({
        ...mediaObj,
        mediaKey: mk,
        ...hashFields,
        ...(dp ? { directPath: dp } : {}),
        ...(u ? { url: u } : {}),
      } as Parameters<typeof downloadContentFromMessage>[0]);

      const connHostOpts = await this.sock?.getMediaDownloadHosts?.().catch(() => undefined);
      for (const mType of mediaTypesToTry) {
        for (const candidate of streamCandidates) {
          const hostOptsList: Array<MediaDownloadOptions | undefined> = candidate.directPath
            ? connHostOpts?.hosts?.length
              ? [connHostOpts, undefined]
              : [undefined]
            : [undefined];
          for (const hostsOpt of hostOptsList) {
            try {
              const stream = await sockDownloadStream(candidate, mType, hostsOpt);
              const chunks: Buffer[] = [];
              for await (const chunk of stream) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
              }
              const buf = Buffer.concat(chunks);
              if (buf.length > 0) {
                this.lastVvDiagnostic = null;
                return buf;
              }
            } catch (err) {
              errors.push(`stream(${mType}${hostsOpt ? '-cdn' : '-mmg'}):${err instanceof Error ? err.message : String(err)}`);
            }
          }
        }
      }
      return null;
    };

    // 0) If we have mediaKey but missing CDN URL/directPath, ask WhatsApp to re-upload/refresh paths first across key variations
    let workingMsg = targetMsg;
    const refreshMediaPaths = async (): Promise<boolean> => {
      if (!this.sock) return false;
      const baseKey = workingMsg.key || { remoteJid: '', id: `${Date.now()}`, fromMe: false };
      const altRemote =
        baseKey.remoteJid && baseKey.remoteJid.endsWith('@lid')
          ? this.resolveCanonicalChatId(baseKey.remoteJid, (baseKey as { remoteJidAlt?: string }).remoteJidAlt)
          : undefined;
      const keyVariants: WAMessage['key'][] = [
        baseKey,
        { ...baseKey, fromMe: !baseKey.fromMe },
        ...(altRemote && altRemote !== baseKey.remoteJid
          ? [
              { ...baseKey, remoteJid: altRemote },
              { ...baseKey, remoteJid: altRemote, fromMe: !baseKey.fromMe },
            ]
          : []),
      ];

      const attempts: WAMessage[] = [workingMsg];
      if (mediaKey) {
        for (const kv of keyVariants) {
          attempts.push({
            ...workingMsg,
            key: kv,
            message: {
              [innerType]: {
                ...mediaObj,
                mediaKey,
              },
            },
          } as WAMessage);
        }
      }
      for (const candidateMsg of attempts) {
        try {
          const refreshed = await this.sock.updateMediaMessage(candidateMsg);
          if (refreshed?.message) {
            workingMsg = refreshed;
            const refDetails = this.extractMediaDetails(refreshed.message as Record<string, unknown>);
            if (refDetails) {
              mediaKey = this.normalizeMediaKey(refDetails.mediaObj.mediaKey) || mediaKey;
              directPath =
                typeof refDetails.mediaObj.directPath === 'string' && refDetails.mediaObj.directPath.startsWith('/')
                  ? refDetails.mediaObj.directPath
                  : directPath;
              url =
                typeof refDetails.mediaObj.url === 'string' && refDetails.mediaObj.url.startsWith('https://')
                  ? refDetails.mediaObj.url
                  : url;
              if (directPath || url) return true;
            }
          }
        } catch (err) {
          errors.push(`reupload:${err instanceof Error ? err.message : String(err)}`);
        }
      }
      return false;
    };

    if (this.sock && mediaKey && !url && !directPath) {
      await refreshMediaPaths();
    }

    // 1) Fast direct stream decryption (tests signed url alone, directPath alone, MAC-only, and combined)
    const fastStreamBuf = await tryStreamCandidates(mediaKey, directPath, url);
    if (fastStreamBuf) return fastStreamBuf;

    // 2) Try socket-bound downloadMediaMessage on original + clean unwrapped messages
    const resolvedUrl = url || (directPath ? `https://mmg.whatsapp.net${directPath}` : undefined);
    if (this.sock && workingMsg.message) {
      const msgVariants: WAMessage[] = [
        workingMsg,
        {
          ...workingMsg,
          message: {
            [innerType]: {
              ...mediaObj,
              ...(mediaKey ? { mediaKey } : {}),
              ...(fileSha256 ? { fileSha256 } : {}),
              ...(fileEncSha256 ? { fileEncSha256 } : {}),
              ...(resolvedUrl ? { url: resolvedUrl } : {}),
              ...(directPath ? { directPath } : {}),
            },
          },
        } as WAMessage,
        {
          ...workingMsg,
          message: {
            [innerType]: {
              ...(payload[innerType] as Record<string, unknown>),
              ...(mediaKey ? { mediaKey } : {}),
              ...(fileSha256 ? { fileSha256 } : {}),
              ...(fileEncSha256 ? { fileEncSha256 } : {}),
            },
          },
        } as WAMessage,
      ];

      for (const variant of msgVariants) {
        try {
          const buf = await sockDownloadMedia(variant, 'buffer', {}, {
            logger: silentLogger,
            reuploadRequest: this.sock.updateMediaMessage,
          });
          if (Buffer.isBuffer(buf) && buf.length > 0) {
            this.lastVvDiagnostic = null;
            return buf;
          }
        } catch (err) {
          errors.push(`dl:${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    // 3) If initial CDN link was expired (403/404/410), force a media re-upload and retry stream once
    if (this.sock && mediaKey && (url || directPath)) {
      const refreshed = await refreshMediaPaths();
      if (refreshed) {
        const retryBuf = await tryStreamCandidates(mediaKey, directPath, url);
        if (retryBuf) return retryBuf;
      }
    }

    if (errors.length > 0) {
      this.lastVvDiagnostic = errors[0].slice(0, 140);
      this.pushLog('system', 'Media Decrypt', `Decrypt failed (${errors.join(' | ').slice(0, 220)})`);
    }
    return null;
  }

  private storeMediaInVault(rec: Omit<SavedMediaRecord, 'id' | 'savedAt'>): SavedMediaRecord {
    const existing = this.mediaVault.get(rec.msgId);
    if (existing) return existing;

    const ext =
      rec.kind === 'image'
        ? 'jpg'
        : rec.kind === 'video'
        ? 'mp4'
        : rec.kind === 'voicenote'
        ? 'ogg'
        : rec.kind === 'document'
        ? 'bin'
        : 'webp';
    const fileName = `${rec.kind}-${this.mediaSeq}-${Date.now()}.${ext}`;
    const diskPath = path.join(this.mediaDir, fileName);
    try {
      fs.writeFileSync(diskPath, rec.buffer);
    } catch {
      // Non-fatal if temp disk write fails
    }

    const saved: SavedMediaRecord = {
      ...rec,
      id: this.mediaSeq++,
      diskPath,
      savedAt: new Date().toISOString(),
    };

    this.mediaVault.set(rec.msgId, saved);
    this.mediaVaultBytes += rec.buffer.length;
    this.savedMediaCopyCount += 1;

    // Enforce lightweight Render-friendly caps: max 30 entries & max 25 MB RAM
    const maxBytes = 25 * 1024 * 1024;
    while (this.mediaVault.size > 30 || this.mediaVaultBytes > maxBytes) {
      const oldestKey = this.mediaVault.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.mediaVault.get(oldestKey);
      if (oldest) {
        this.mediaVaultBytes = Math.max(0, this.mediaVaultBytes - oldest.buffer.length);
        if (oldest.diskPath) {
          try {
            fs.unlinkSync(oldest.diskPath);
          } catch {
            // Ignore cleanup errors
          }
        }
      }
      this.mediaVault.delete(oldestKey);
    }

    this.saveMediaVaultIndexToDisk();
    return saved;
  }

  private saveMediaVaultIndexToDisk(): void {
    try {
      const indexFile = path.join(this.mediaDir, 'vault-index.json');
      const items = Array.from(this.mediaVault.values()).map((r) => ({
        id: r.id,
        msgId: r.msgId,
        chatId: r.chatId,
        sender: r.sender,
        fromMe: Boolean(r.fromMe),
        kind: r.kind,
        isViewOnce: r.isViewOnce,
        mimetype: r.mimetype,
        ptt: r.ptt,
        caption: r.caption,
        diskFile: r.diskPath ? path.basename(r.diskPath) : '',
        savedAt: r.savedAt,
      }));
      void fs.promises.writeFile(indexFile, JSON.stringify(items), 'utf-8').catch(() => {});
    } catch {
      // Non-fatal
    }
  }

  private hydrateMediaVaultFromDisk(): void {
    try {
      const indexFile = path.join(this.mediaDir, 'vault-index.json');
      if (!fs.existsSync(indexFile)) return;
      const raw = JSON.parse(fs.readFileSync(indexFile, 'utf-8')) as Array<{
        id: number;
        msgId: string;
        chatId: string;
        sender: string;
        fromMe?: boolean;
        kind: MediaKind;
        isViewOnce: boolean;
        mimetype: string;
        ptt: boolean;
        caption: string;
        diskFile: string;
        savedAt: string;
      }>;
      if (!Array.isArray(raw)) return;
      for (const meta of raw) {
        if (!meta?.msgId || !meta?.diskFile) continue;
        const resolved = path.resolve(this.mediaDir, meta.diskFile);
        if (!resolved.startsWith(this.mediaDir + path.sep) || !fs.existsSync(resolved)) continue;
        const buffer = fs.readFileSync(resolved);
        if (buffer.length === 0) continue;
        const rec: SavedMediaRecord = {
          id: meta.id || this.mediaSeq++,
          msgId: meta.msgId,
          chatId: meta.chatId,
          sender: meta.sender,
          fromMe: Boolean(meta.fromMe),
          kind: meta.kind,
          isViewOnce: Boolean(meta.isViewOnce),
          mimetype: meta.mimetype,
          ptt: Boolean(meta.ptt),
          caption: meta.caption || '',
          buffer,
          diskPath: resolved,
          savedAt: meta.savedAt || new Date().toISOString(),
        };
        this.mediaVault.set(rec.msgId, rec);
        this.mediaVaultBytes += buffer.length;
        this.mediaSeq = Math.max(this.mediaSeq, rec.id + 1);
        if (rec.isViewOnce) {
          this.lastViewOnceRecordByChat.set(rec.chatId, rec);
          this.lastViewOnceRecordGlobal = rec;
        }
      }
    } catch {
      // Ignore corrupt index on boot
    }
  }

  private async sendMediaRecord(
    destJid: string,
    rec: SavedMediaRecord,
    captionText: string,
    quotedMsg?: WAMessage,
    options?: { asDocument?: boolean; mentions?: string[] }
  ): Promise<boolean> {
    if (!this.sock || this.connectionState !== 'connected') return false;
    const mentionsOpt =
      options?.mentions && options.mentions.length > 0 ? { mentions: options.mentions } : {};
    const sendWithFallback = async (
      content: Parameters<WASocket['sendMessage']>[1]
    ): Promise<WAMessage | undefined> => {
      if (quotedMsg) {
        try {
          return await this.sock!.sendMessage(destJid, content, { quoted: quotedMsg });
        } catch {
          // Baileys v7 LID/stanza quote mismatch — retry cleanly without quoted context
        }
      }
      return await this.sock!.sendMessage(destJid, content);
    };

    try {
      if (options?.asDocument || rec.kind === 'document') {
        const mime =
          rec.mimetype ||
          (rec.kind === 'image'
            ? 'image/jpeg'
            : rec.kind === 'video'
            ? 'video/mp4'
            : rec.kind === 'voicenote'
            ? 'audio/mp4'
            : rec.kind === 'sticker'
            ? 'image/webp'
            : 'application/octet-stream');
        const ext = mime.includes('png')
          ? 'png'
          : mime.includes('webp')
          ? 'webp'
          : mime.includes('jpeg') || mime.includes('jpg')
          ? 'jpg'
          : mime.includes('mp4') && rec.kind === 'video'
          ? 'mp4'
          : mime.includes('ogg')
          ? 'ogg'
          : mime.includes('audio')
          ? 'mp4'
          : mime.includes('pdf')
          ? 'pdf'
          : 'bin';
        const sent = await sendWithFallback({
          document: rec.buffer,
          mimetype: mime,
          fileName: `vv-media.${ext}`,
          ...(captionText ? { caption: captionText } : {}),
          ...mentionsOpt,
        });
        this.trackSentMessage(sent?.key?.id, sent?.key, destJid, sent);
        return true;
      }
      if (rec.kind === 'image') {
        const sent = await sendWithFallback({
          image: rec.buffer,
          caption: captionText,
          ...mentionsOpt,
        });
        this.trackSentMessage(sent?.key?.id, sent?.key, destJid, sent);
        return true;
      }
      if (rec.kind === 'video') {
        const sent = await sendWithFallback({
          video: rec.buffer,
          caption: captionText,
          ...mentionsOpt,
        });
        this.trackSentMessage(sent?.key?.id, sent?.key, destJid, sent);
        return true;
      }
      if (rec.kind === 'voicenote') {
        const sent = await sendWithFallback({
          audio: rec.buffer,
          mimetype: rec.mimetype || 'audio/mp4',
          ptt: Boolean(rec.ptt),
        });
        this.trackSentMessage(sent?.key?.id, sent?.key, destJid, sent);
        if (captionText) {
          const note = await sendWithFallback({
            text: captionText,
            ...mentionsOpt,
          }).catch(() => undefined);
          this.trackSentMessage(note?.key?.id, note?.key, destJid, note);
        }
        return true;
      }
      if (rec.kind === 'sticker') {
        const sent = await sendWithFallback({ sticker: rec.buffer });
        this.trackSentMessage(sent?.key?.id, sent?.key, destJid, sent);
        if (captionText) {
          const note = await sendWithFallback({
            text: captionText,
            ...mentionsOpt,
          }).catch(() => undefined);
          this.trackSentMessage(note?.key?.id, note?.key, destJid, note);
        }
        return true;
      }
    } catch (err) {
      this.pushLog(
        'system',
        'Media Send',
        `Send failed: ${err instanceof Error ? err.message : 'Error'}`
      );
    }
    return false;
  }

  private async cacheAndProcessIncomingMedia(
    msg: WAMessage,
    remoteJid: string,
    senderLabel: string,
    senderJid?: string,
    canonicalChatId?: string
  ): Promise<void> {
    if (!msg.message) return;
    const details = this.extractMediaDetails(msg.message as Record<string, unknown>);
    if (!details) {
      const topKeys = Object.keys(msg.message as Record<string, unknown>);
      if (topKeys.some((k) => /viewonce|futureproof|ephemeral/i.test(k))) {
        this.recordVvDiag('incoming-unextracted', `keys=${topKeys.join(',')} fromMe=${Boolean(msg.key.fromMe)} stub=${String(msg.messageStubType ?? '')}`);
      }
      return;
    }

    const aliases = this.getChatAliases(
      remoteJid,
      (msg.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt
    );

    if (details.isViewOnce) {
      const mk = this.normalizeMediaKey(details.mediaObj.mediaKey);
      const hasDp = typeof details.mediaObj.directPath === 'string' && details.mediaObj.directPath.length > 0;
      const hasUrl = typeof details.mediaObj.url === 'string' && details.mediaObj.url.length > 0;
      this.recordVvDiag(
        'incoming-vv',
        `id=${msg.key.id} fromMe=${Boolean(msg.key.fromMe)} kind=${details.kind} inner=${details.innerType} topKeys=${Object.keys(msg.message as Record<string, unknown>).join(',')} mk=${mk ? mk.length : 0}B dp=${hasDp} url=${hasUrl} len=${String(details.mediaObj.fileLength ?? 0)}`
      );
      for (const alias of aliases) {
        this.lastViewOnceByChat.set(alias, msg);
      }
      this.lastViewOnceGlobal = msg;
    }

    const fileLen = Number(details.mediaObj.fileLength || 0);
    // Keep hosting lightweight: allow larger View-Once clips up to 28MB, cap regular background copies at 12MB
    const maxCacheLen = details.isViewOnce ? 28 * 1024 * 1024 : 12 * 1024 * 1024;
    if (fileLen > maxCacheLen) return;

    const buffer = await this.downloadMediaBufferSafe(msg, details);
    if (!buffer || buffer.length === 0) {
      if (details.isViewOnce) {
        this.recordVvDiag(
          'incoming-vv-download-failed',
          `id=${msg.key.id} kind=${details.kind} diag=${this.lastVvDiagnostic || 'empty-buffer'}`
        );
        this.pushLog(
          'system',
          'View-Once',
          `Detected incoming View-Once (${details.kind}) from ${senderLabel} — live download unavailable (${this.lastVvDiagnostic || 'awaiting .vv retry'}).`
        );
      }
      return;
    }
    if (details.isViewOnce) {
      this.recordVvDiag('incoming-vv-decrypted', `id=${msg.key.id} kind=${details.kind} bytes=${buffer.length}`);
    }

    const msgId = msg.key.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const saved = this.storeMediaInVault({
      msgId,
      chatId: remoteJid,
      sender: senderLabel,
      fromMe: this.isOwnMessageKey(msg.key),
      kind: details.kind,
      isViewOnce: details.isViewOnce,
      mimetype:
        (typeof details.mediaObj.mimetype === 'string' && details.mediaObj.mimetype) ||
        (details.kind === 'voicenote'
          ? 'audio/mp4'
          : details.kind === 'video'
          ? 'video/mp4'
          : details.kind === 'sticker'
          ? 'image/webp'
          : details.kind === 'document'
          ? 'application/octet-stream'
          : 'image/jpeg'),
      ptt: Boolean(details.mediaObj.ptt ?? details.kind === 'voicenote'),
      caption: typeof details.mediaObj.caption === 'string' ? details.mediaObj.caption : '',
      buffer,
    });

    const selfJid = this.getSelfJid() || remoteJid;

    if (details.isViewOnce) {
      for (const alias of aliases) {
        this.lastViewOnceRecordByChat.set(alias, saved);
      }
      this.lastViewOnceRecordGlobal = saved;

      // Levanter Auto Anti-VV (fromMe: false — ignore own view-once for auto-forward; manual .vv still works)
      if (this.isOwnMessageKey(msg.key)) {
        return;
      }

      const isGroup = remoteJid.endsWith('@g.us');
      const groupLegacyOn =
        isGroup &&
        (this.antivvGroups.has(canonicalChatId || remoteJid) || this.antivvGroups.has(remoteJid));

      const cfg = this.antivvConfig;
      // mode === 'vv' means save silently in vault for manual .vv without auto-forwarding
      if (cfg.mode !== 'forward' && !groupLegacyOn) {
        return;
      }

      if (cfg.mode === 'forward' && !groupLegacyOn) {
        if (cfg.scope === 'pm' && isGroup) return;
        if (cfg.scope === 'gm' && !isGroup) return;
        if (cfg.scope === 'no-pm' && !isGroup) return;
        if (cfg.scope === 'no-gm' && isGroup) return;

        const normalizedChats = Array.from(
          new Set(
            [remoteJid, canonicalChatId, (msg.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt]
              .filter(Boolean)
              .map((j) => this.safeNormalizeJid(j!))
          )
        );
        if (cfg.only.length > 0 && !normalizedChats.some((j) => cfg.only.includes(j))) {
          return;
        }
        if (normalizedChats.some((j) => cfg.ignore.includes(j))) {
          return;
        }
      }

      const target = groupLegacyOn
        ? remoteJid
        : cfg.dest === 'p'
        ? selfJid
        : cfg.dest === 'g'
        ? remoteJid
        : this.normalizeTargetJid(cfg.dest) || selfJid;

      const mentionJid =
        senderJid && (senderJid.endsWith('@s.whatsapp.net') || senderJid.endsWith('@lid'))
          ? senderJid
          : undefined;
      const senderTag = mentionJid ? `@${mentionJid.split('@')[0].split(':')[0]}` : senderLabel;
      const caption = `🚫 *ANTI VIEW ONCE*\n👤 From: ${senderTag}\n📝 Caption: ${saved.caption || 'No caption'}`;
      const ok = await this.sendMediaRecord(
        target,
        saved,
        caption,
        target === remoteJid ? msg : undefined,
        { mentions: mentionJid ? [mentionJid] : undefined }
      );
      if (ok) {
        this.savedViewOnceCount += 1;
        this.pushLog('system', 'Anti-VV', `Auto-unlocked & forwarded View-Once (${details.kind}) from ${senderLabel} -> ${target}`);
      }
      return;
    }

    // Regular voice note, video, image: always save lightweight copy to vault + selfJid backup if incoming from another user
    const shouldCopyToSelf =
      this.autoSaveCopiesToSelf &&
      !msg.key.fromMe &&
      selfJid &&
      !aliases.includes(selfJid) &&
      (details.kind === 'voicenote' || details.kind === 'video' || details.kind === 'image');

    if (shouldCopyToSelf) {
      const tag =
        details.kind === 'voicenote'
          ? '🎙️ Saved Voice Note Copy'
          : details.kind === 'video'
          ? '🎬 Saved Video Copy'
          : '🖼️ Saved Image Copy';
      await this.sendMediaRecord(
        selfJid,
        saved,
        `💾 *${tag} (#${saved.id})*\n👤 *From:* *${senderLabel}*${
          saved.caption ? `\n💬 *Caption:* ${saved.caption}` : ''
        }`
      );
    }
  }

  private async recordAndRestoreDeletedMedia(msgId: string, rec: SavedMediaRecord): Promise<void> {
    if (
      rec.fromMe ||
      this.isOwnMessageKey(this.rawMessagesById.get(msgId)?.key) ||
      this.deletedMedia.some((d) => d.msgId === msgId)
    ) {
      return;
    }
    this.deletedMedia.unshift(rec);
    this.deletedMedia = this.deletedMedia.slice(0, 20);

    const shouldRestore =
      (rec.kind === 'voicenote' && this.isPluginOn('antirestordeletedvoicenote')) ||
      (rec.kind === 'video' && this.isPluginOn('antirestordeletedvideo')) ||
      (rec.kind === 'sticker' && this.isPluginOn('antirestordeletedchatsticker')) ||
      (rec.kind === 'image' && this.isPluginOn('antiviewdelettext'));

    if (!shouldRestore) return;

    const kindLabel =
      rec.kind === 'voicenote'
        ? 'Voice Note'
        : rec.kind === 'video'
        ? 'Video'
        : rec.kind === 'sticker'
        ? 'Sticker'
        : 'Image';
    const notice = `♻️ *Restored Deleted ${kindLabel} (#${rec.id})*\n👤 *Sender:* *${rec.sender}*`;
    this.pushLog('system', 'Anti-Delete Media', `Restored deleted ${kindLabel} from ${rec.sender}`);

    const selfJid = this.getSelfJid();
    if (rec.chatId && !rec.chatId.startsWith('console')) {
      await this.sendMediaRecord(rec.chatId, rec, notice);
    }
    if (selfJid && (!this.sock || !this.isSelfChatJid(this.sock, rec.chatId))) {
      await this.sendMediaRecord(selfJid, rec, notice);
    }
  }

  private async unwrapViewOnce(
    targetMsg: WAMessage,
    destJid: string,
    notePrefix: string,
    quotedReplyMsg?: WAMessage,
    options?: { asDocument?: boolean; mentions?: string[] }
  ): Promise<boolean> {
    if (!this.sock || !targetMsg.message) return false;
    const msgId = targetMsg.key?.id;
    if (msgId && this.mediaVault.has(msgId)) {
      const cachedRec = this.mediaVault.get(msgId)!;
      const cap = cachedRec.caption ? `${notePrefix}\n💬 ${cachedRec.caption}` : notePrefix;
      const ok = await this.sendMediaRecord(destJid, cachedRec, cap, quotedReplyMsg, options);
      if (ok) {
        this.savedViewOnceCount += 1;
        return true;
      }
    }

    const details = this.extractMediaDetails(targetMsg.message as Record<string, unknown>);
    if (!details) return false;

    const buffer = await this.downloadMediaBufferSafe(targetMsg, details);
    if (!buffer || buffer.length === 0) return false;

    const saved = this.storeMediaInVault({
      msgId: msgId || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      chatId: targetMsg.key?.remoteJid || destJid,
      sender: targetMsg.pushName || 'Sender',
      kind: details.kind,
      isViewOnce: details.isViewOnce,
      mimetype:
        (typeof details.mediaObj.mimetype === 'string' && details.mediaObj.mimetype) ||
        (details.kind === 'voicenote'
          ? 'audio/mp4'
          : details.kind === 'video'
          ? 'video/mp4'
          : details.kind === 'sticker'
          ? 'image/webp'
          : details.kind === 'document'
          ? 'application/octet-stream'
          : 'image/jpeg'),
      ptt: Boolean(details.mediaObj.ptt ?? details.kind === 'voicenote'),
      caption: typeof details.mediaObj.caption === 'string' ? details.mediaObj.caption : '',
      buffer,
    });

    const cap = saved.caption ? `${notePrefix}\n💬 ${saved.caption}` : notePrefix;
    const ok = await this.sendMediaRecord(destJid, saved, cap, quotedReplyMsg, options);
    if (ok) {
      this.savedViewOnceCount += 1;
      return true;
    }
    return false;
  }

  private async startSocket(
    mode: 'qr' | 'phone',
    phoneDigits: string | null,
    freshAuth = true,
    companionMode?: CompanionMode
  ): Promise<WhatsAppPublicState> {
    await this.cleanupSocketOnly();
    const defaultNewCompanion: CompanionMode = this.antivvConfig.mode !== 'off' ? 'android' : 'web';
    const activeCompanion: CompanionMode =
      companionMode ?? (freshAuth ? defaultNewCompanion : this.readSavedCompanionMode());
    if (freshAuth) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
      this.welcomeSentForSession = false;
    }
    this.companionMode = activeCompanion;
    this.writeSavedCompanionMode(activeCompanion);

    this.mode = mode;
    this.connectionState = 'connecting';
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.phoneNumber = phoneDigits;
    this.lastError = null;
    this.emitState();

    try {
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);

      const getCachedGroupMetadata = async (jid: string): Promise<GroupMetadata | undefined> => {
        const cached = this.groupMetadataCache.get(jid);
        if (cached && cached.expiresAt > Date.now()) {
          return cached.data;
        }
        if (cached) this.groupMetadataCache.delete(jid);
        return undefined;
      };

      const logger = pino({ level: 'silent' });
      const sock = makeWASocket({
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(state.keys, logger),
        },
        logger,
        printQRInTerminal: false,
        browser: this.getBrowserProfile(activeCompanion),
        connectTimeoutMs: 60_000,
        qrTimeout: mode === 'phone' ? 180_000 : 60_000,
        defaultQueryTimeoutMs: undefined,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        retryRequestDelayMs: 350,
        maxMsgRetryCount: 5,
        handlerConcurrency: 8,
        msgRetryCounterCache: this.msgRetryCounterCache,
        userDevicesCache: this.userDevicesCache,
        shouldSyncHistoryMessage: () => Boolean(this.oldChatSync),
        cachedGroupMetadata: getCachedGroupMetadata,
        placeholderResendCache: this.placeholderResendCache,
        getMessage: async (key) => {
          if (!key?.id) return undefined;
          return (
            this.rawMessagesById.get(key.id)?.message ??
            this.recentMessages.get(key.id)?.msg?.message ??
            undefined
          );
        },
      });

      this.sock = sock;
      const ev = sock.ev as BaileysEventEmitter;
      let pairingRequested = false;
      let credsSaveQueue = Promise.resolve();

      ev.on('creds.update', () => {
        this.sessionAvailableCached = this.isCredsPaired(sock.authState.creds);
        if (typeof sock.authState.creds.platform === 'string' && sock.authState.creds.platform.trim()) {
          this.linkedPlatformCached = sock.authState.creds.platform.trim();
        }
        credsSaveQueue = credsSaveQueue.then(() => saveCreds()).catch(() => {});
      });

      const cacheGroupMeta = (meta: GroupMetadata) => {
        if (!meta?.id) return;
        this.groupMetadataCache.set(meta.id, {
          data: meta,
          expiresAt: Date.now() + 5 * 60_000,
        });
        if (this.groupMetadataCache.size > 300) {
          const oldest = this.groupMetadataCache.keys().next().value;
          if (oldest) this.groupMetadataCache.delete(oldest);
        }
      };

      ev.on('groups.upsert', (groups) => {
        for (const g of groups) cacheGroupMeta(g);
      });
      ev.on('groups.update', (updates) => {
        for (const u of updates) {
          if (u.id) this.groupMetadataCache.delete(u.id);
        }
      });
      ev.on('group-participants.update', ({ id }) => {
        if (id) this.groupMetadataCache.delete(id);
      });

      ev.on('connection.update', async (update) => {
        // Ignore stale events from any previously replaced socket
        if (this.sock !== sock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: { dark: '#0F172A', light: '#FFFFFF' },
            });
            if (mode === 'qr') {
              this.connectionState = 'qr';
              this.lastError = null;
              this.pushLog('system', 'WhatsApp', 'Fresh QR code ready to scan.');
              this.emitState(true);
            }
          } catch (err) {
            if (mode === 'qr') {
              this.lastError = err instanceof Error ? err.message : 'Failed to render QR code.';
              this.connectionState = 'error';
              this.emitState(true);
            }
          }
        }

        if (
          mode === 'phone' &&
          phoneDigits &&
          qr &&
          !pairingRequested &&
          !this.isCredsPaired(sock.authState.creds)
        ) {
          pairingRequested = true;
          // Allow socket handshake to settle briefly before companion_hello RPC
          await new Promise((r) => setTimeout(r, 1200));
          if (this.sock !== sock || this.isCredsPaired(sock.authState.creds)) return;
          try {
            const code = await sock.requestPairingCode(phoneDigits);
            const formatted = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
            this.pairingCode = formatted;
            this.connectionState = 'pairing_code';
            this.lastError = null;
            this.pushLog('system', 'WhatsApp', `Pairing code issued for +${phoneDigits}: ${formatted}`);
            this.emitState(true);
          } catch (err) {
            const rawErr = err instanceof Error ? err.message : 'Unable to request pairing code.';
            const statusCode = (err as { output?: { statusCode?: number }; data?: number } | undefined)
              ?.output?.statusCode ?? (err as { data?: number } | undefined)?.data;
            const isAndroidMode = activeCompanion === 'android' || activeCompanion === 'smb_android';
            if (rawErr.includes('rate-overlimit') || statusCode === 429) {
              this.lastError =
                'WhatsApp rate-limited pairing code requests for this number or Render server IP. Tap "Switch to QR Code" below (already generated) or wait a couple minutes and retry.';
            } else if (
              isAndroidMode &&
              (statusCode === 400 ||
                statusCode === 403 ||
                statusCode === 452 ||
                /bad-request|not-acceptable|forbidden/i.test(rawErr))
            ) {
              this.lastError =
                `WhatsApp blocked Phone Number pairing for ${this.getCompanionLabel(activeCompanion)} (${rawErr}). Tap "Switch to QR Code" below — QR linking uses ${this.getCompanionLabel(activeCompanion)} directly for full .vv support.`;
            } else {
              this.lastError = rawErr;
            }
            this.connectionState = 'error';
            this.pushLog('system', 'WhatsApp', this.lastError);
            this.emitState(true);
          }
        }

        if (connection === 'open') {
          this.connectionState = 'connected';
          this.sessionAvailableCached = true;
          this.linkedPlatformCached = sock.authState?.creds?.platform || this.linkedPlatformCached;
          this.qrDataUrl = null;
          this.pairingCode = null;
          this.lastError = null;
          this.reconnectAttempts = 0;
          this.userJid = sock.user?.id || null;
          this.userName = sock.user?.name || 'WhatsApp Device';
          const sessionLabel =
            this.mode === 'phone'
              ? `Phone Pair (${sock.authState.creds.platform || 'Chrome'})`
              : `QR Linked (${sock.authState.creds.platform || 'Chrome'})`;
          this.pushLog(
            'system',
            'WhatsApp',
            `Connected as ${this.userName} (${this.userJid || 'active'}) · ${sessionLabel}.`
          );
          this.emitState(true);

          if (!this.welcomeSentForSession) {
            this.welcomeSentForSession = true;
            const selfJid = this.getSelfJid();
            if (selfJid) {
              this.knownChatJids.add(selfJid);
              const connectMsg = this.wasAutoBooted
                ? `🔄 *WASBOT.io synced & reconnected automatically!*\nYour latest update is now live — no QR scan needed.`
                : `🚀 *WASBOT.io Connected!*\nYour WhatsApp bot is online with *${ALL_CAPABILITIES.length.toLocaleString()}+ commands*, *${GAMES_CATALOG.length} games*, and *Unlimited Multiplayer*.\n\n*Quick Start:*\n• \`${this.prefix}m <anything>\` — Chat naturally or ask me to do tasks\n• \`${this.prefix}menu\` — Full command menu\n• \`${this.prefix}session\` — Get your one-time Render \`SESSION_ID\` so future updates auto-connect`;
              try {
                const sent = await sock.sendMessage(selfJid, { text: connectMsg });
                this.trackSentMessage(sent?.key?.id);
                this.pushLog('out', 'WASBOT.io', connectMsg);
              } catch (err) {
                const errMsg = err instanceof Error ? err.message : 'Unable to send connected notice';
                this.pushLog('system', 'WhatsApp', `Connected message warning: ${errMsg}`);
              }
            }
          }
        }

        if (connection === 'close') {
          if (this.isShuttingDown) return;
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
            ?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut;
          const replaced = statusCode === DisconnectReason.connectionReplaced;
          const restartRequired = statusCode === DisconnectReason.restartRequired;
          const hasPairedCreds = this.isCredsPaired(sock.authState.creds);

          if (replaced) {
            // Another newly deployed instance (e.g. Render rolling deploy) took over this session cleanly.
            // Do NOT reconnect so old & new containers never fight over the socket.
            await this.cleanupSocketOnly();
            this.connectionState = 'disconnected';
            this.pushLog('system', 'WhatsApp', 'Session handed off to newer deployment instance (440).');
            this.emitState();
          } else if (restartRequired) {
            // Expected immediately after scanning QR or entering pairing code: wait for creds.json flush, then finish connecting!
            await credsSaveQueue;
            await saveCreds().catch(() => {});
            if (this.isShuttingDown || this.sock !== sock) return;
            this.connectionState = 'connecting';
            this.qrDataUrl = null;
            this.pairingCode = null;
            this.lastError = null;
            this.pushLog('system', 'WhatsApp', 'Pairing accepted — completing secure handshake (515)...');
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              if (!this.isShuttingDown) {
                void this.startSocket(mode, phoneDigits, false, activeCompanion);
              }
            }, 400);
          } else if (loggedOut) {
            const wasAndroid = activeCompanion === 'android' || activeCompanion === 'smb_android';
            await this.disconnect(true);
            this.lastError = wasAndroid
              ? `WhatsApp closed the ${this.getCompanionLabel(activeCompanion)} session. If you are on WhatsApp Business, switch Device Profile to "WA Business" (or "Ubuntu (Chrome)" if your IP is restricted).`
              : 'Device logged out from WhatsApp. Link again to reconnect.';
            this.emitState();
          } else if (this.reconnectAttempts < 8 && hasPairedCreds) {
            await credsSaveQueue;
            if (this.isShuttingDown || this.sock !== sock) return;
            this.reconnectAttempts += 1;
            const delayMs = Math.min(15000, 2000 * this.reconnectAttempts);
            this.pushLog(
              'system',
              'WhatsApp',
              `Connection dropped (${statusCode || 'network'}). Reconnecting (${this.reconnectAttempts}/8) in ${Math.round(delayMs / 1000)}s...`
            );
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              if (!this.isShuttingDown) {
                void this.startSocket(mode, phoneDigits, false, activeCompanion);
              }
            }, delayMs);
          } else if (!hasPairedCreds && this.connectionState !== 'error') {
            this.connectionState = 'disconnected';
            this.emitState();
          }
        }
      });

      ev.on('blocklist.set', ({ blocklist }) => {
        for (const jid of blocklist) this.blockedJids.add(jid);
      });

      ev.on('blocklist.update', async ({ blocklist, type }) => {
        if (type === 'add') {
          for (const jid of blocklist) this.blockedJids.add(jid);
          return;
        }
        if (type === 'remove') {
          const antiUnblock = this.isPluginOn('antiunblockself');
          const selfJid = this.getSelfJid();
          for (const jid of blocklist) {
            const intentionalAt = this.ownerIntentionalUnblock.get(jid);
            const isIntentional = typeof intentionalAt === 'number' && Date.now() - intentionalAt < 8000;
            if (antiUnblock && !isIntentional) {
              this.blockedJids.add(jid);
              await sock.updateBlockStatus(jid, 'block').catch(() => {});
              this.pushLog('system', 'Anti-Unblock', `Re-blocked ${jid} automatically (.antiunblockself).`);
              if (selfJid) {
                const alert = await sock
                  .sendMessage(selfJid, {
                    text: `🛡️ *Anti-Unblock Self Guard:* Prevented unblock of \`${jid}\` and re-locked block status. (Disable with \`${this.prefix}antiunblockself off\`)`,
                  })
                  .catch(() => null);
                this.trackSentMessage(alert?.key?.id);
              }
            } else {
              this.blockedJids.delete(jid);
            }
          }
        }
      });

      ev.on('messages.update', async (updates) => {
        for (const item of updates) {
          const msgId = item.key?.id;
          if (!msgId || this.botCleanedIds.has(msgId) || this.sentMessageIds.has(msgId)) continue;
          const upd = item.update as Record<string, unknown>;

          // Keep cached text & full message payload updated when edited or resolved via retry/PDO
          if (upd.message && typeof upd.message === 'object') {
            const editedText = this.extractPlainText(upd.message as Record<string, unknown>);
            const existing = this.recentMessages.get(msgId);
            if (editedText && existing) {
              existing.text = editedText;
            }
            const updMsgObj: WAMessage = {
              key: item.key,
              message: upd.message as WAMessage['message'],
              messageTimestamp:
                typeof upd.messageTimestamp === 'number'
                  ? upd.messageTimestamp
                  : Math.floor(Date.now() / 1000),
            };
            this.cacheRawMessage(updMsgObj);
            const updDetails = this.extractMediaDetails(upd.message as Record<string, unknown>);
            const wasUnavail = this.unavailableViewOnceIds.has(msgId);
            if (updDetails && (wasUnavail || !this.mediaVault.has(msgId))) {
              if (wasUnavail) {
                this.recordVvDiag(
                  'pdo-update-received',
                  `id=${msgId} keys=${Object.keys(upd.message as Record<string, unknown>).join(',')}`
                );
                this.unavailableViewOnceIds.delete(msgId);
                this.unavailableViewOnceInfoById.delete(msgId);
              }
              const updRemoteJid = item.key?.remoteJid || '';
              if (updRemoteJid && updRemoteJid !== 'status@broadcast') {
                const keyExt = item.key as { remoteJidAlt?: string; participantAlt?: string };
                const canonical = this.resolveCanonicalChatId(updRemoteJid, keyExt.remoteJidAlt);
                const senderRaw = keyExt.participantAlt || item.key?.participant || updRemoteJid;
                const senderId = this.resolveCanonicalChatId(senderRaw);
                const senderLabel = senderId.split('@')[0];
                this.queueIncomingMediaProcessing(
                  updMsgObj,
                  updRemoteJid,
                  senderLabel,
                  senderId,
                  canonical,
                  true
                );
              }
            }
          }

          const stub = upd.messageStubType;
          const isRevoke = stub === 1 || stub === 68 || upd.message === null;
          if (!isRevoke) continue;

          let cachedText = this.recentMessages.get(msgId);
          const cachedMedia = this.mediaVault.get(msgId);
          const cachedRaw = this.rawMessagesById.get(msgId);

          if (!cachedText && cachedRaw?.message && cachedRaw.key?.remoteJid) {
            const recoveredPlain = this.extractPlainText(cachedRaw.message as Record<string, unknown>);
            if (recoveredPlain) {
              const sLabel =
                cachedRaw.pushName ||
                (cachedRaw.key.participant || cachedRaw.key.remoteJid).split('@')[0];
              cachedText = {
                chatId: cachedRaw.key.remoteJid,
                sender: sLabel,
                text: recoveredPlain,
                fromMe: Boolean(cachedRaw.key.fromMe),
                msg: cachedRaw,
              };
            }
          }

          const hasKnownCachedOrigin = Boolean(cachedText || cachedRaw || cachedMedia);
          const isOwnDelete =
            Boolean(cachedText?.fromMe) ||
            Boolean(cachedRaw?.key?.fromMe) ||
            Boolean(cachedMedia?.fromMe) ||
            (!hasKnownCachedOrigin && Boolean(item.key?.fromMe));
          if (isOwnDelete) {
            this.recentMessages.delete(msgId);
            continue;
          }

          if (cachedText && this.isPluginOn('antiviewdelettext')) {
            this.recordDeletedRecord(msgId, cachedText);
          }
          if (cachedMedia) {
            await this.recordAndRestoreDeletedMedia(msgId, cachedMedia).catch(() => {});
          }
        }
      });

      ev.on('messaging-history.set', ({ chats, messages }) => {
        let added = 0;
        for (const ch of chats || []) {
          if (ch.id && ch.id !== 'status@broadcast') {
            this.knownChatJids.add(ch.id);
          }
        }
        if (this.oldChatSync && Array.isArray(messages)) {
          for (const m of messages) {
            const jid = m.key?.remoteJid;
            if (!jid || jid === 'status@broadcast' || !m.message) continue;
            const alt = (m.key as { remoteJidAlt?: string }).remoteJidAlt;
            for (const alias of this.getChatAliases(jid, alt)) {
              this.knownChatJids.add(alias);
            }
            this.cacheRawMessage(m);
            this.syncedOldMessagesCount += 1;
            added += 1;
            const histVo = this.extractViewOncePayload(m.message as Record<string, unknown>);
            if (histVo) {
              for (const alias of this.getChatAliases(jid, alt)) {
                this.lastViewOnceByChat.set(alias, m);
              }
              this.lastViewOnceGlobal = m;
            }
            const plain = this.extractPlainText(m.message as Record<string, unknown>);
            if (plain && m.key?.id && !this.recentMessages.has(m.key.id)) {
              const sLabel = m.pushName || (m.key.participant || jid).split('@')[0];
              this.recentMessages.set(m.key.id, {
                chatId: jid,
                canonicalChatId: this.resolveCanonicalChatId(jid, alt),
                sender: sLabel,
                text: plain,
                fromMe: Boolean(m.key.fromMe),
                msg: m,
              });
              if (this.recentMessages.size > 500) {
                const oldest = this.recentMessages.keys().next().value;
                if (oldest) this.recentMessages.delete(oldest);
              }
            }
          }
        }
        if (added > 0 || (chats && chats.length > 0)) {
          this.lastSyncAt = new Date().toISOString();
          this.emitState();
        }
      });

      ev.on('messages.upsert', ({ messages, type }) => {
        if (!Array.isArray(messages) || messages.length === 0) return;
        for (const msg of messages) {
          void this.handleUpsertMessage(sock, msg, type).catch((err) => {
            this.pushLog(
              'system',
              'Upsert',
              `Message dispatch error: ${err instanceof Error ? err.message : 'Unknown error'}`
            );
          });
        }
      });

      return this.getPublicState();
    } catch (err) {
      this.connectionState = 'error';
      this.lastError = err instanceof Error ? err.message : 'Unable to start WhatsApp socket.';
      this.pushLog('system', 'Error', this.lastError);
      return this.getPublicState();
    }
  }

  private queueIncomingMediaProcessing(
    msg: WAMessage,
    remoteJid: string,
    senderLabel: string,
    senderId: string,
    canonicalChatId: string,
    shouldDownload: boolean
  ): void {
    if (!shouldDownload || !msg.message) return;
    const msgId = msg.key?.id;
    const task = this.cacheAndProcessIncomingMedia(
      msg,
      remoteJid,
      senderLabel,
      senderId,
      canonicalChatId
    )
      .catch((err) => {
        this.pushLog(
          'system',
          'Media Cache',
          `Media cache error: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      })
      .finally(() => {
        if (msgId && this.pendingMediaTasks.get(msgId) === task) {
          this.pendingMediaTasks.delete(msgId);
        }
      });
    if (msgId) {
      this.pendingMediaTasks.set(msgId, task);
    }
  }

  private async handleUpsertMessage(
    sock: WASocket,
    msg: WAMessage,
    type: string
  ): Promise<void> {
    if (!msg.message) {
      const isVoStub =
        Boolean((msg.key as { isViewOnce?: boolean } | undefined)?.isViewOnce) ||
        msg.messageStubParameters?.[0] === 'Message absent from node';
      if (isVoStub && msg.key?.id && msg.key?.remoteJid) {
        const canRequestPdo = typeof sock.requestPlaceholderResend === 'function';
        const stubKeyExt = msg.key as { remoteJidAlt?: string; participantAlt?: string };
        this.unavailableViewOnceIds.add(msg.key.id);
        this.unavailableViewOnceInfoById.set(msg.key.id, {
          key: msg.key,
          remoteJidAlt: stubKeyExt.remoteJidAlt,
          participantAlt: stubKeyExt.participantAlt,
          timestamp: this.extractMsgTimestamp(msg),
          ...(canRequestPdo ? { pdoRequestedAt: Date.now() } : {}),
        });
        if (this.unavailableViewOnceIds.size > 120) {
          const oldest = this.unavailableViewOnceIds.values().next().value;
          if (oldest) {
            this.unavailableViewOnceIds.delete(oldest);
            this.unavailableViewOnceInfoById.delete(oldest);
          }
        }
        // Actively request PDO Placeholder Resend from primary phone (Baileys skips view_once_unavailable_fanout by default)
        if (canRequestPdo) {
          const isGroupStub = msg.key.remoteJid.endsWith('@g.us');
          const cleanKey = {
            remoteJid: msg.key.remoteJid,
            fromMe: Boolean(msg.key.fromMe),
            id: msg.key.id,
            ...(!msg.key.fromMe && isGroupStub && msg.key.participant
              ? { participant: msg.key.participant }
              : {}),
          };
          void sock.requestPlaceholderResend(cleanKey, msg as unknown as Record<string, unknown>).catch(() => {});
        }
        this.pushLog(
          'system',
          'View-Once',
          `View-Once stub ${msg.key.id} arrived without fanout keys — requested PDO resend from phone.`
        );
      }
      return;
    }

    if (msg.key.id) {
      const hasContent =
        Boolean(getContentType(msg.message as Parameters<typeof getContentType>[0])) ||
        Boolean(this.extractMediaDetails(msg.message as Record<string, unknown>));
      if (hasContent) {
        if (this.unavailableViewOnceIds.has(msg.key.id)) {
          this.recordVvDiag(
            'pdo-received',
            `id=${msg.key.id} keys=${Object.keys(msg.message as Record<string, unknown>).join(',')}`
          );
        }
        this.unavailableViewOnceIds.delete(msg.key.id);
        this.unavailableViewOnceInfoById.delete(msg.key.id);
      }
    }
    if (msg.key.id && this.sentMessageIds.has(msg.key.id)) return;
    const remoteJid = msg.key.remoteJid;
    if (!remoteJid || remoteJid === 'status@broadcast') return;

    const keyExt = msg.key as { remoteJidAlt?: string; participantAlt?: string };
    const remoteJidAlt = keyExt.remoteJidAlt;
    const participantAlt = keyExt.participantAlt;
    this.registerLidMapping(msg.key.participant, participantAlt);
    const canonicalChatId = this.resolveCanonicalChatId(remoteJid, remoteJidAlt);
    this.latestWireJidByChat.set(canonicalChatId, remoteJid);

    for (const alias of this.getChatAliases(remoteJid, remoteJidAlt)) {
      this.knownChatJids.add(alias);
    }
    // Cache raw message synchronously BEFORE any await so quoted .vv & anti-delete lookups always find it
    this.cacheRawMessage(msg);
    if (this.newChatSync) {
      this.syncedNewMessagesCount += 1;
      this.lastSyncAt = new Date().toISOString();
    }

    const isFromMe = Boolean(msg.key.fromMe);
    const isOwner = isFromMe || this.isOwnMessageKey(msg.key);
    const selfJid = this.getSelfJid() || 'owner@self';
    const participantRaw = participantAlt || msg.key.participant;
    const senderId = isFromMe
      ? selfJid
      : participantRaw
      ? this.resolveCanonicalChatId(participantRaw)
      : canonicalChatId;
    const senderLabel = isFromMe
      ? this.userName || msg.pushName || 'Host'
      : msg.pushName || senderId.split('@')[0];

    const unwrapped = this.unwrapMessageContent(msg.message as Record<string, unknown>);
    const protoMsg =
      msg.message.protocolMessage ||
      (unwrapped?.protocolMessage as typeof msg.message.protocolMessage | undefined);

    // Update cached message text on WhatsApp MESSAGE_EDIT (protocolMessage.type === 14)
    if (protoMsg && protoMsg.type === 14 && protoMsg.key?.id && protoMsg.editedMessage) {
      const editedText = this.extractPlainText(protoMsg.editedMessage as Record<string, unknown>);
      const existing = this.recentMessages.get(protoMsg.key.id);
      if (editedText && existing) {
        existing.text = editedText;
      }
    }

    // Capture Revoke / Deleted Texts & Media
    if (
      (protoMsg && protoMsg.type === 0 && protoMsg.key?.id) ||
      msg.messageStubType === 1 ||
      msg.messageStubType === 68
    ) {
      const targetId = protoMsg?.key?.id || msg.key.id;
      if (targetId && !this.botCleanedIds.has(targetId) && !this.sentMessageIds.has(targetId)) {
        let cachedText = this.recentMessages.get(targetId);
        const cachedMedia = this.mediaVault.get(targetId);
        const cachedRaw = this.rawMessagesById.get(targetId);

        if (!cachedText && cachedRaw?.message && cachedRaw.key?.remoteJid) {
          const recoveredPlain = this.extractPlainText(cachedRaw.message as Record<string, unknown>);
          if (recoveredPlain) {
            const sLabel =
              cachedRaw.pushName ||
              (cachedRaw.key.participant || cachedRaw.key.remoteJid).split('@')[0];
            cachedText = {
              chatId: cachedRaw.key.remoteJid,
              canonicalChatId: this.resolveCanonicalChatId(
                cachedRaw.key.remoteJid,
                (cachedRaw.key as { remoteJidAlt?: string }).remoteJidAlt
              ),
              sender: sLabel,
              text: recoveredPlain,
              fromMe: Boolean(cachedRaw.key.fromMe),
              msg: cachedRaw,
            };
          }
        }

        const isOwnDelete =
          isFromMe ||
          Boolean(cachedText?.fromMe) ||
          Boolean(cachedRaw?.key?.fromMe) ||
          Boolean(cachedMedia?.fromMe);
        if (isOwnDelete) {
          this.recentMessages.delete(targetId);
          return;
        }

        if (cachedText && this.isPluginOn('antiviewdelettext')) {
          this.recordDeletedRecord(targetId, cachedText);
        }
        if (cachedMedia) {
          await this.recordAndRestoreDeletedMedia(targetId, cachedMedia).catch(() => {});
        }
      }
      return;
    }

    // Cache incoming plain text SYNCHRONOUSLY BEFORE any await so rapid deletes are NEVER missed!
    const text = this.extractPlainText(msg.message as Record<string, unknown>);
    if (text && msg.key.id) {
      this.recentMessages.set(msg.key.id, {
        chatId: remoteJid,
        canonicalChatId,
        sender: senderLabel,
        text,
        fromMe: isFromMe,
        msg,
      });
      if (this.recentMessages.size > 500) {
        const oldest = this.recentMessages.keys().next().value;
        if (oldest) this.recentMessages.delete(oldest);
      }
    }

    // Levanter-style non-blocking media capture: NEVER stall text command replies while media downloads/uploads!
    // Only auto-download live notify messages (not bulk append catch-up batches on reconnect).
    this.queueIncomingMediaProcessing(
      msg,
      remoteJid,
      senderLabel,
      senderId,
      canonicalChatId,
      type === 'notify'
    );

    const rpgButtonCmd = !text ? extractRpgButtonCmd(msg) : null;
    const incomingText = text || (rpgButtonCmd ? `${this.prefix}rpg ${rpgButtonCmd}` : '');
    if (!incomingText) return;
    if (type !== 'notify') return;

    if (!isOwner && this.blockedJids.has(senderId)) return;

    // Owner-only private mode: DO NOT respond to other users' commands —
    // ONLY allow joining/playing inside an active .mp multiplayer game in this chat!
    if (this.botMode === 'private' && !isOwner) {
      if (this.isPluginOn('games') && hasActiveMultiplayerGame(canonicalChatId)) {
        const cleanTrim = incomingText.trim();
        const matchedPfx = this.matchCommandPrefix(cleanTrim);
        const stripped = matchedPfx ? cleanTrim.slice(matchedPfx.length).trim() : cleanTrim;
        const firstWord = stripped.toLowerCase().split(/\s+/)[0];
        let guestReply: string | null = null;
        const guestMeta = { isGameTurn: false };

        if (firstWord === 'enter' || firstWord === 'join') {
          guestReply = handleChatGameCommand(
            canonicalChatId,
            'enter',
            '',
            this.prefix,
            senderId,
            senderLabel
          );
          if (guestReply) guestMeta.isGameTurn = true;
        } else if (firstWord === 'players' || firstWord === 'scores' || firstWord === 'lb') {
          guestReply = handleChatGameCommand(
            canonicalChatId,
            firstWord,
            '',
            this.prefix,
            senderId,
            senderLabel
          );
        } else if (!matchedPfx) {
          guestReply = handleActiveGameReply(
            canonicalChatId,
            cleanTrim,
            this.prefix,
            senderId,
            senderLabel,
            false
          );
          if (guestReply) guestMeta.isGameTurn = true;
        }

        if (guestReply) {
          this.pushLog('in', senderLabel, incomingText);
          const hasGameAfter = hasActiveChatGame(canonicalChatId);
          if (guestMeta.isGameTurn) {
            await this.sendGameBoardOrEdit(
              sock,
              remoteJid,
              guestReply,
              hasGameAfter,
              msg,
              true,
              canonicalChatId
            );
          } else {
            let sentMsg: WAMessage | undefined;
            try {
              sentMsg = await sock.sendMessage(remoteJid, { text: guestReply }, { quoted: msg });
            } catch {
              sentMsg = (await sock.sendMessage(remoteJid, { text: guestReply }).catch(() => undefined)) || undefined;
            }
            this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
          }
          this.pushLog('out', 'WASBOT.io', guestReply);
        }
      }
      return;
    }

    this.pushLog('in', senderLabel, incomingText);

    // Enforce live blocked word filter on non-command messages
    const lowerText = incomingText.toLowerCase();
    const pfxHit = Boolean(this.matchCommandPrefix(incomingText.trim()));
    if (!pfxHit && !isOwner && this.blockedWordRules.length > 0) {
      const matchedRule = this.blockedWordRules.find(
        (r) =>
          (r.scope === 'world' || r.scope === 'global' || r.scope === remoteJid || r.scope === canonicalChatId) &&
          lowerText.includes(r.word)
      );
      if (matchedRule) {
        await sock.sendMessage(remoteJid, { delete: msg.key }).catch(() => {});
        const warnSent = await sock
          .sendMessage(remoteJid, {
            text: `🚫 *Blocked Word Removed:* "${matchedRule.word}" is restricted here, *${senderLabel}*.`,
          })
          .catch(() => null);
        this.trackSentMessage(warnSent?.key?.id, warnSent?.key, remoteJid, warnSent);
        return;
      }
    }

    const replyMeta: {
      isGameTurn: boolean;
      mentions?: string[];
      sendRpgButtons?: boolean;
      rpgVisual?: RpgVisualScene;
      statusMsgKey?: WAMessage['key'];
    } = {
      isGameTurn: false,
    };
    const reply = await this.processIncomingText(
      canonicalChatId,
      incomingText,
      senderLabel,
      senderId,
      false,
      msg,
      false,
      replyMeta,
      remoteJid
    );
    if (reply) {
      await sock.sendPresenceUpdate('paused', remoteJid).catch(() => {});
      const hasGameAfter = hasActiveChatGame(canonicalChatId);
      const isGameTurnReply = replyMeta.isGameTurn;

      if (isGameTurnReply) {
        await this.sendGameBoardOrEdit(
          sock,
          remoteJid,
          reply,
          hasGameAfter,
          msg,
          true,
          canonicalChatId
        );
      } else {
        let sentMsg: WAMessage | undefined;
        const mentionsOpt = replyMeta.mentions?.length ? { mentions: replyMeta.mentions } : {};
        let rpgLiveVideo = null;
        if (replyMeta.rpgVisual) {
          try {
            rpgLiveVideo = await renderRpgSceneLiveVideo(replyMeta.rpgVisual);
          } catch (renderErr) {
            this.pushLog(
              'system',
              'RPG Live',
              `Live video fallback: ${renderErr instanceof Error ? renderErr.message : 'Error'}`
            );
          }
        }

        if (rpgLiveVideo && rpgLiveVideo.mp4.length > 0 && replyMeta.rpgVisual) {
          const shortCaption = `⚔️ *${replyMeta.rpgVisual.title}* · ${replyMeta.rpgVisual.viewMode.toUpperCase()} LIVE RPG`;
          if (reply.length <= 980) {
            const vidPayload = {
              video: rpgLiveVideo.mp4,
              gifPlayback: true,
              mimetype: 'video/mp4',
              jpegThumbnail: rpgLiveVideo.jpegThumbnail,
              width: rpgLiveVideo.width,
              height: rpgLiveVideo.height,
              seconds: rpgLiveVideo.seconds,
              caption: reply,
              ...mentionsOpt,
            };
            try {
              sentMsg = await sock.sendMessage(remoteJid, vidPayload, { quoted: msg });
            } catch {
              sentMsg =
                (await sock.sendMessage(remoteJid, vidPayload).catch(() => undefined)) || undefined;
            }
            this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
          } else {
            let vidMsg: WAMessage | undefined;
            const shortVidPayload = {
              video: rpgLiveVideo.mp4,
              gifPlayback: true,
              mimetype: 'video/mp4',
              jpegThumbnail: rpgLiveVideo.jpegThumbnail,
              width: rpgLiveVideo.width,
              height: rpgLiveVideo.height,
              seconds: rpgLiveVideo.seconds,
              caption: shortCaption,
            };
            try {
              vidMsg = await sock.sendMessage(remoteJid, shortVidPayload, { quoted: msg });
            } catch {
              vidMsg =
                (await sock.sendMessage(remoteJid, shortVidPayload).catch(() => undefined)) || undefined;
            }
            this.trackSentMessage(vidMsg?.key?.id, vidMsg?.key, remoteJid, vidMsg);

            const txtPayload = { text: reply, ...mentionsOpt };
            sentMsg =
              (await sock.sendMessage(remoteJid, txtPayload).catch((err) => {
                this.pushLog('system', 'WhatsApp', `Reply send failed: ${err instanceof Error ? err.message : 'Error'}`);
                return undefined;
              })) || undefined;
            this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
          }
        } else {
          let rpgPng: Buffer | null = null;
          if (replyMeta.rpgVisual) {
            try {
              rpgPng = renderRpgScenePng(replyMeta.rpgVisual);
            } catch {
              rpgPng = null;
            }
          }
          if (rpgPng && rpgPng.length > 0 && replyMeta.rpgVisual) {
            const shortCaption = `⚔️ *${replyMeta.rpgVisual.title}* · ${replyMeta.rpgVisual.viewMode.toUpperCase()} RPG`;
            if (reply.length <= 980) {
              const imgPayload = { image: rpgPng, caption: reply, ...mentionsOpt };
              sentMsg =
                (await sock.sendMessage(remoteJid, imgPayload, { quoted: msg }).catch(() => undefined)) ||
                (await sock.sendMessage(remoteJid, imgPayload).catch(() => undefined)) ||
                undefined;
              this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
            } else {
              const imgMsg =
                (await sock
                  .sendMessage(remoteJid, { image: rpgPng, caption: shortCaption }, { quoted: msg })
                  .catch(() => undefined)) || undefined;
              this.trackSentMessage(imgMsg?.key?.id, imgMsg?.key, remoteJid, imgMsg);
              sentMsg =
                (await sock.sendMessage(remoteJid, { text: reply, ...mentionsOpt }).catch(() => undefined)) ||
                undefined;
              this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
            }
          } else {
            const sendPayload = { text: reply, ...mentionsOpt };
            let editedProgress = false;
            if (replyMeta.statusMsgKey && !replyMeta.mentions?.length) {
              try {
                sentMsg = await sock.sendMessage(remoteJid, {
                  text: reply,
                  edit: replyMeta.statusMsgKey,
                });
                editedProgress = Boolean(sentMsg);
              } catch {
                editedProgress = false;
              }
            }
            if (!editedProgress) {
              try {
                sentMsg = await sock.sendMessage(remoteJid, sendPayload, { quoted: msg });
              } catch {
                sentMsg =
                  (await sock.sendMessage(remoteJid, sendPayload).catch((err) => {
                    this.pushLog('system', 'WhatsApp', `Reply send failed: ${err instanceof Error ? err.message : 'Error'}`);
                    return undefined;
                  })) || undefined;
              }
            }
            this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
          }
        }

        if (replyMeta.sendRpgButtons) {
          void sendRpgMenuButtons(sock, remoteJid, this.prefix)
            .then((btnMsgId) => {
              if (btnMsgId) {
                this.trackSentMessage(
                  btnMsgId,
                  { remoteJid, id: btnMsgId, fromMe: true },
                  remoteJid
                );
              }
            })
            .catch((err) => {
              this.pushLog(
                'system',
                'RPG',
                `Menu buttons not sent: ${err instanceof Error ? err.message : 'Error'}`
              );
            });
        }
      }

      this.pushLog('out', 'WASBOT.io', reply);
    }
  }

  public togglePlugin(id: string, enabled?: boolean): PluginItem[] {
    this.plugins = this.plugins.map((p) =>
      p.id === id ? { ...p, enabled: typeof enabled === 'boolean' ? enabled : !p.enabled } : p
    );
    this.emitState();
    return this.plugins;
  }

  public updateSettings(opts: {
    prefix?: string;
    botMode?: 'public' | 'private';
    geminiAutoReply?: boolean;
    geminiSystemPrompt?: string;
    afkReason?: string | null;
  }): WhatsAppPublicState {
    if (typeof opts.prefix === 'string' && opts.prefix.trim()) {
      this.prefix = opts.prefix.trim().slice(0, 2);
    }
    if (opts.botMode === 'public' || opts.botMode === 'private') {
      this.botMode = opts.botMode;
    }
    if (typeof opts.geminiAutoReply === 'boolean') {
      this.geminiAutoReply = opts.geminiAutoReply;
    }
    if (typeof opts.geminiSystemPrompt === 'string' && opts.geminiSystemPrompt.trim()) {
      this.geminiSystemPrompt = opts.geminiSystemPrompt.trim();
    }
    if (opts.afkReason !== undefined) {
      this.afkReason = opts.afkReason;
    }
    this.emitState();
    return this.getPublicState();
  }

  private isPluginOn(id: string): boolean {
    return this.plugins.find((p) => p.id === id)?.enabled ?? true;
  }

  public async executeConsoleCommand(rawText: string): Promise<{ reply: string }> {
    const clean = rawText.trim();
    if (!clean) {
      throw new Error('Enter a command or message to test.');
    }
    this.pushLog('in', 'ConsoleTester', clean);
    const reply = await this.processIncomingText(
      'console-tester',
      clean,
      'ConsoleTester',
      'console-user',
      true
    );
    const finalReply =
      reply ||
      `No command matched. Try \`${this.prefix}menu\`, \`${this.prefix}alive\`, \`${this.prefix}mp snake\`, or \`${this.prefix}ai hello\`.`;
    this.pushLog('out', 'WASBOT.io', finalReply);
    return { reply: finalReply };
  }

  private normalizeTargetJid(raw: string): string | null {
    const clean = raw.trim();
    if (!clean) return null;
    if (clean.includes('@')) return clean;
    const digits = clean.replace(/\D/g, '');
    if (digits.length < 6) return null;
    return `${digits}@s.whatsapp.net`;
  }

  private matchCommandPrefix(trimmed: string): string | undefined {
    const stdPrefixes = Array.from(new Set([this.prefix, '.', '!', '/', '#']));
    const stdHit = stdPrefixes.find((px) => trimmed.startsWith(px));
    if (stdHit) {
      if (stdHit === '.' && /^\.\d+\.\d+$/.test(trimmed)) return undefined;
      return stdHit;
    }
    const extraPrefixes = ['$', '%', '&', '*', '+', '-', '=', '~', '>', '<'];
    for (const px of extraPrefixes) {
      if (!trimmed.startsWith(px) || trimmed.length <= px.length) continue;
      const after = trimmed.slice(px.length);
      if (!/^[a-zA-Z]/.test(after)) continue;
      if ((px === '*' || px === '~') && after.includes(px)) continue;
      return px;
    }
    return undefined;
  }

  private scheduleSaveBotMemory(): void {
    if (this.botMemorySaveTimer) return;
    this.botMemorySaveTimer = setTimeout(() => {
      this.botMemorySaveTimer = null;
      this.saveBotMemoryToDisk();
    }, 8000);
  }

  private isAllowedConversationalChat(
    chatId: string,
    wireJid: string,
    rawMsg?: WAMessage
  ): boolean {
    if (chatId === 'console-tester') return true;
    const altJid = (rawMsg?.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt;
    if (this.sock && this.isSelfChatJid(this.sock, wireJid, altJid)) return true;
    return false;
  }

  private shouldUnderstandConversationally(
    chatId: string,
    wireJid: string,
    _trimmed: string,
    rawMsg: WAMessage | undefined,
    forceAiFallback: boolean
  ): boolean {
    if (forceAiFallback || this.geminiAutoReply) return true;
    // ONLY chat without commands in ConsoleTester or Owner Self-Chat ("Message yourself") — NEVER in other people's chats!
    return this.isAllowedConversationalChat(chatId, wireJid, rawMsg);
  }

  private async processIncomingText(
    chatId: string,
    rawText: string,
    senderName: string,
    senderId: string,
    forceAiFallback = false,
    rawMsg?: WAMessage,
    resolvedTypo = false,
    meta?: {
      isGameTurn?: boolean;
      mentions?: string[];
      sendRpgButtons?: boolean;
      rpgVisual?: RpgVisualScene;
      statusMsgKey?: WAMessage['key'];
    },
    replyJidOverride?: string
  ): Promise<string | null> {
    const wireJid = replyJidOverride || chatId;
    let trimmed = rawText.trim();
    if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
      const unwrapped = trimmed.slice(1, -1).trim();
      if (unwrapped && (this.matchCommandPrefix(unwrapped) || extractUrlsFromText(unwrapped).length > 0)) {
        trimmed = unwrapped;
      }
    }
    const p = this.prefix;
    const matchedPrefix = this.matchCommandPrefix(trimmed);
    const isConsoleOrSelf = this.isAllowedConversationalChat(chatId, wireJid, rawMsg);
    const isOwnerSender =
      chatId === 'console-tester' ||
      Boolean(rawMsg?.key?.fromMe) ||
      this.isOwnMessageKey(rawMsg?.key);

    // Universal Adapter Memory: track user activity, quoted message & last URL per chat
    if (!resolvedTypo && trimmed) {
      const prevUser = this.botMemory.users[senderId] || { name: senderName, count: 0, last: 0 };
      this.botMemory.users[senderId] = {
        name: senderName || prevUser.name || 'User',
        count: prevUser.count + 1,
        last: Date.now(),
      };
      const userKeys = Object.keys(this.botMemory.users);
      if (userKeys.length > 300) {
        delete this.botMemory.users[userKeys[0]];
      }
      this.scheduleSaveBotMemory();

      const chatMem = this.chatAdapterMemory.get(chatId) || {};
      const quotedCtxNow = this.getQuotedContext(rawMsg);
      if (quotedCtxNow?.quotedMessage || quotedCtxNow?.stanzaId) {
        chatMem.lastQuoted = quotedCtxNow;
      }
      const urlsInMsg = extractUrlsFromText(trimmed);
      if (urlsInMsg.length > 0) {
        chatMem.lastUrl = urlsInMsg[0];
      }
      chatMem.lastSender = senderId;
      chatMem.lastText = trimmed.toLowerCase();
      this.chatAdapterMemory.set(chatId, chatMem);
      if (this.chatAdapterMemory.size > 150) {
        const oldest = this.chatAdapterMemory.keys().next().value;
        if (oldest) this.chatAdapterMemory.delete(oldest);
      }
    }

    if (
      this.isPluginOn('antilink') &&
      !matchedPrefix &&
      !isOwnerSender &&
      chatId.endsWith('@g.us') &&
      /(chat\.whatsapp\.com\/|https?:\/\/t\.me\/)/i.test(trimmed)
    ) {
      return `🛡️ *Anti-Link Guard:* Unauthorized invite links are restricted in this chat, *${senderName}*.`;
    }

    if (!matchedPrefix && !isOwnerSender && this.blockedWordRules.length > 0) {
      const lower = trimmed.toLowerCase();
      const hitRule = this.blockedWordRules.find(
        (r) =>
          (r.scope === 'world' || r.scope === 'global' || r.scope === chatId) &&
          lower.includes(r.word)
      );
      if (hitRule) {
        return `🚫 *Blocked Word Intercepted (${hitRule.scope}):* "${hitRule.word}" is restricted, *${senderName}*.`;
      }
    }

    let withoutPrefix = '';
    const skipOptionalDetailsPrompt = resolvedTypo;
    const chatMemSnapshot = this.chatAdapterMemory.get(chatId);
    const currentQuotedCtx = this.getQuotedContext(rawMsg);

    if (matchedPrefix) {
      if (!resolvedTypo) this.pendingDetailByChat.delete(chatId);
      const strippedRaw = trimmed.slice(matchedPrefix.length).trim();
      const firstTokenRaw = strippedRaw.split(/\s+/)[0] || '';
      if (firstTokenRaw && looksLikeUrl(firstTokenRaw)) {
        if (/tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com|\.(?:mp4|mov|webm)(?:\?|$)/i.test(firstTokenRaw)) {
          withoutPrefix = `dl ${strippedRaw}`;
        } else if (/\.(?:mp3|m4a|ogg|wav)(?:\?|$)/i.test(firstTokenRaw)) {
          withoutPrefix = `play ${strippedRaw}`;
        } else {
          withoutPrefix = `browse ${strippedRaw}`;
        }
      } else {
        withoutPrefix = strippedRaw;
      }
    } else {
      if (this.isPluginOn('games') && hasActiveChatGame(chatId)) {
        const gameReply = handleActiveGameReply(chatId, trimmed, p, senderId, senderName);
        if (gameReply) {
          if (meta) meta.isGameTurn = true;
          return gameReply;
        }
      }

      const pending = this.pendingDetailByChat.get(chatId);
      if (pending) {
        if (Date.now() > pending.expiresAt) {
          this.pendingDetailByChat.delete(chatId);
        } else {
          const lowReply = trimmed.toLowerCase();
          if (/^(?:cancel|nevermind|never\s*mind|abort|forget\s*it)$/i.test(lowReply)) {
            this.pendingDetailByChat.delete(chatId);
            return '👌 Cancelled that request.';
          }
          const isSkip = /^(?:skip|go|default|none|no\s*details?|anything|just\s*go)$/i.test(lowReply);
          const resolvedArgs = isSkip
            ? pending.defaultArgs
            : pending.baseArgs
            ? `${pending.baseArgs} ${trimmed}`.trim()
            : trimmed;
          this.pendingDetailByChat.delete(chatId);
          return this.processIncomingText(
            chatId,
            `${p}${pending.cmd}${resolvedArgs ? ` ${resolvedArgs}` : ''}`,
            senderName,
            senderId,
            forceAiFallback,
            rawMsg,
            true,
            meta,
            wireJid
          );
        }
      }

      // In OTHER people's chats (DMs or groups), NEVER chat or run prefix-free triggers unless explicitly commanded!
      if (!isConsoleOrSelf) {
        if (this.isPluginOn('afk') && this.afkReason && !isOwnerSender && !trimmed.toLowerCase().includes('afk')) {
          return `💤 *AFK Auto-Reply:* Currently away — _"${this.afkReason}"_`;
        }
        if (forceAiFallback || this.geminiAutoReply) {
          return this.handleNaturalAssistantCommand(
            chatId,
            wireJid,
            trimmed,
            senderName,
            senderId,
            rawMsg,
            meta,
            'bot'
          );
        }
        return null;
      }

      // Teachable Adapter Brain & conversational shortcuts (Self-chat & ConsoleTester only)
      const learnMatch = trimmed.match(/^learn\s+(.+?)\s*=\s*(.+)$/i);
      if (learnMatch) {
        withoutPrefix = `learn ${learnMatch[1].trim()} = ${learnMatch[2].trim()}`;
      } else {
        const learnedHit = this.botMemory.learned[trimmed.toLowerCase()];
        if (learnedHit) {
          return learnedHit;
        }

        const firstToken = trimmed.split(/\s+/)[0].toLowerCase();
        const isSavedCustomTrigger = listCustomCommands().some((c) => c.trigger === firstToken);
        const naturalIntent =
          !PREFIX_FREE_SHORTCUTS.has(firstToken) && !isSavedCustomTrigger
            ? understandNaturalCommand(trimmed, hasActiveChatGame(chatId), {
                isReply: Boolean(currentQuotedCtx?.quotedMessage || currentQuotedCtx?.stanzaId),
                hasLastQuoted: Boolean(chatMemSnapshot?.lastQuoted),
                hasLastUrl: Boolean(chatMemSnapshot?.lastUrl),
              })
            : null;

        if (PREFIX_FREE_SHORTCUTS.has(firstToken) || isSavedCustomTrigger) {
          withoutPrefix = trimmed;
        } else if (naturalIntent) {
          withoutPrefix = `${naturalIntent.cmd} ${naturalIntent.args}`.trim();
        } else if (this.isPluginOn('afk') && this.afkReason && !trimmed.toLowerCase().includes('afk')) {
          return `💤 *AFK Auto-Reply:* Currently away — _"${this.afkReason}"_`;
        } else if (this.shouldUnderstandConversationally(chatId, wireJid, trimmed, rawMsg, forceAiFallback)) {
          return this.handleNaturalAssistantCommand(
            chatId,
            wireJid,
            trimmed,
            senderName,
            senderId,
            rawMsg,
            meta,
            'bot'
          );
        } else {
          return null;
        }
      }
    }

    const spaceIdx = withoutPrefix.search(/\s/);
    let cmd = (spaceIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, spaceIdx)).toLowerCase();
    let args = spaceIdx === -1 ? '' : withoutPrefix.slice(spaceIdx + 1).trim();

    // Direct URL/domain safety net (e.g., if cmd itself looks like a domain/link)
    if (cmd && looksLikeUrl(cmd)) {
      args = args ? `${cmd} ${args}` : cmd;
      cmd = 'browse';
    }

    // Direct Built-In Bot Chat (`.b <message>`) — works 100% locally without AI key
    if (cmd === 'b') {
      return this.handleBotBuddyChat(chatId, wireJid, args, senderName, senderId, rawMsg, meta);
    }

    // Gemini AI + Smart Assistant (`.m <question or instruction>`)
    if (cmd === 'm') {
      return this.handleNaturalAssistantCommand(
        chatId,
        wireJid,
        args,
        senderName,
        senderId,
        rawMsg,
        meta,
        'assistant'
      );
    }

    // Universal Adapter Smart Handlers: greet, thanks, learn, owner, runtime, delete_quoted, open_last_url
    if (cmd === 'greet') {
      if (this.sock && this.connectionState === 'connected' && rawMsg?.key && !chatId.startsWith('console')) {
        void this.sock.sendMessage(wireJid, { react: { text: '👋', key: rawMsg.key } }).catch(() => {});
      }
      const owner = this.getDisplayOwnerName(senderName);
      const greets = [
        `Yo ${owner}! 👋 What's good?`,
        `Hello ${owner}! How far?`,
        `Hey ${owner}! I dey active 🤖`,
        `Hi ${owner}! Ask me anything, paste any link, or type \`${p}menu\`.`,
      ];
      return greets[Math.floor(Math.random() * greets.length)];
    }

    if (cmd === 'thanks') {
      return `You're welcome 😎 Anytime!`;
    }

    if (cmd === 'learn') {
      const eqIdx = args.indexOf('=');
      if (eqIdx === -1) {
        return `🧠 *Teach Me Anything:*\nSend \`learn phrase = reply\` or \`${p}learn phrase = reply\`.\nExample: \`learn how far = I dey kampe! 😎\``;
      }
      const k = args.slice(0, eqIdx).trim().toLowerCase();
      const v = args.slice(eqIdx + 1).trim();
      if (!k || !v) return `Provide both a trigger and reply: \`learn hello bot = Hey boss!\``;
      this.botMemory.learned[k] = v;
      this.saveBotMemoryToDisk();
      return `🧠 *Learned!* When anyone says _"${k}"_, I'll reply:\n> ${v}`;
    }

    if (cmd === 'learned') {
      const entries = Object.entries(this.botMemory.learned);
      if (entries.length === 0) {
        return `🧠 No custom learned phrases yet. Teach me with \`learn trigger = reply\`.`;
      }
      return `🧠 *Learned Phrases (${entries.length}):*\n\n${entries
        .slice(-25)
        .map(([k, v], i) => `${i + 1}. *${k}* ➜ ${v}`)
        .join('\n')}`;
    }

    if (cmd === 'forget') {
      const key = args.toLowerCase().trim();
      if (!key || !this.botMemory.learned[key]) {
        return `Could not find learned phrase "${args}". Check \`${p}learned\`.`;
      }
      delete this.botMemory.learned[key];
      this.saveBotMemoryToDisk();
      return `🗑️ Forgot _"${key}"_.`;
    }

    if (cmd === 'owner') {
      const ownerDisplay = this.getDisplayOwnerName(senderName);
      const botName = this.botMemory.botName || 'WASBOT';
      const selfDigits = (this.phoneNumber || this.getSelfJid().split('@')[0] || '').replace(/\D/g, '');
      const ownerJid = selfDigits ? `${selfDigits}@s.whatsapp.net` : '';
      if (meta && ownerJid) meta.mentions = [ownerJid];
      return `👑 *${botName} Owner*\n• *Name:* ${ownerDisplay}${selfDigits ? `\n• *Contact:* @${selfDigits} (+${selfDigits})` : ''}\n• *Mode:* ${this.botMode === 'private' ? 'Private (Owner)' : 'Public'}`;
    }

    if (cmd === 'runtime') {
      const s = Math.floor(process.uptime());
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const usersCount = Object.keys(this.botMemory.users).length;
      const learnedCount = Object.keys(this.botMemory.learned).length;
      return `⏱️ *Runtime:* ${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s · *RAM:* ${memMb} MB\n👥 *Users Tracked:* ${usersCount} · 🧠 *Learned:* ${learnedCount}`;
    }

    if (cmd === 'public') {
      return this.processIncomingText(chatId, `${p}mode public`, senderName, senderId, forceAiFallback, rawMsg, true, meta, wireJid);
    }

    if (cmd === 'self') {
      return this.processIncomingText(chatId, `${p}mode private`, senderName, senderId, forceAiFallback, rawMsg, true, meta, wireJid);
    }

    if (cmd === 'delete_quoted') {
      const ctx = this.getQuotedContext(rawMsg);
      if (this.sock && this.connectionState === 'connected' && ctx?.stanzaId) {
        const selfJid = this.getSelfJid();
        const delKey: WAMessage['key'] = {
          remoteJid: wireJid,
          id: ctx.stanzaId,
          fromMe: Boolean(ctx.participant && selfJid && this.safeNormalizeJid(ctx.participant) === selfJid),
          ...(wireJid.endsWith('@g.us') && ctx.participant ? { participant: ctx.participant } : {}),
        };
        try {
          await this.sock.sendMessage(wireJid, { delete: delKey });
          return '🗑️ Message deleted.';
        } catch (err) {
          return `⚠️ Could not delete message: ${err instanceof Error ? err.message : 'Ensure bot is admin'}`;
        }
      }
      return `Reply to the message you want to delete and ask again.`;
    }

    if (cmd === 'open_last_url') {
      const lastUrl = chatMemSnapshot?.lastUrl;
      if (!lastUrl) return `Paste any website or media link and I'll open or download it for you!`;
      return this.processIncomingText(chatId, `${p}browse ${lastUrl}`, senderName, senderId, forceAiFallback, rawMsg, true, meta, wireJid);
    }

    // RPG World (`.rpg ...`)
    if (cmd === 'rpg' || cmd === 'rpgworld') {
      if (!this.isPluginOn('rpg')) {
        return '⚔️ RPG World plugin is currently disabled. Enable it from Dashboard -> Connect or Plugins.';
      }
      const quotedCtx = this.getQuotedContext(rawMsg);
      const mentionedJids = (quotedCtx?.mentionedJid || []).map((j) =>
        this.resolveCanonicalChatId(j)
      );
      const replyParticipant = quotedCtx?.participant
        ? this.resolveCanonicalChatId(quotedCtx.participant)
        : null;
      const rpgSenderJid =
        senderId === 'console-user'
          ? this.getSelfJid() || '10000000000@s.whatsapp.net'
          : senderId;
      const isRpgOwner =
        Boolean(rawMsg?.key?.fromMe) ||
        this.isOwnMessageKey(rawMsg?.key) ||
        chatId === 'console-tester';

      const rpgRes = executeRpgCommand({
        chatJid: wireJid,
        senderJid: rpgSenderJid,
        pushName: senderName,
        fromMe: isRpgOwner,
        prefix: p,
        match: args,
        mentionedJids,
        replyParticipant,
      });
      if (!rpgRes) return null;
      if (meta && rpgRes.mentions?.length) meta.mentions = rpgRes.mentions;
      if (meta && rpgRes.buttons) meta.sendRpgButtons = true;
      if (meta && rpgRes.visual) meta.rpgVisual = rpgRes.visual;
      return rpgRes.body;
    }

    if (!skipOptionalDetailsPrompt) {
      if (cmd !== 'open' || !chatId.endsWith('@g.us')) {
        const detailReq = buildOptionalDetailRequest(cmd, args, p);
        if (detailReq) {
          this.pendingDetailByChat.set(chatId, {
            ...detailReq,
            expiresAt: Date.now() + 5 * 60_000,
          });
          return detailReq.question;
        }
      }
    }

    // Support spaced/natural prefixed game-timer & countdown commands
    if ((cmd === 'set' || cmd === 'off' || cmd === 'on' || cmd === 'game') && /^(?:game\s*)?timer/i.test(args)) {
      const rest = args.replace(/^(?:game\s*)?timer\s*(?:to\s*)?/i, '').trim();
      if (cmd === 'off' || /^off$/i.test(rest)) {
        cmd = 'offgametimer';
        args = '';
      } else if (cmd === 'on' || /^on$/i.test(rest)) {
        cmd = 'ongametimer';
        args = '';
      } else {
        cmd = 'setgametimer';
        args = rest;
      }
    } else if ((cmd === 'set' || cmd === 'off' || cmd === 'on' || cmd === 'game') && /^(?:lobby\s*)?countdown/i.test(args)) {
      const rest = args.replace(/^(?:lobby\s*)?countdown\s*(?:to\s*)?/i, '').trim();
      if (cmd === 'off' || /^off$/i.test(rest)) {
        cmd = 'offcountdown';
        args = '';
      } else if (cmd === 'on' || /^on$/i.test(rest)) {
        cmd = 'oncountdown';
        args = '';
      } else {
        cmd = 'setcountdown';
        args = rest;
      }
    }

    if (cmd === 'offline' || cmd === 'offlinemode') {
      const low = args.toLowerCase();
      const next = low === 'on' ? true : low === 'off' ? false : !isOfflineModeForced();
      setOfflineModeForced(next);
      this.pushLog('system', 'Offline Brain', `Local Offline Brain mode set to ${next ? 'FORCED ON' : 'AUTO HYBRID'}.`);
      this.emitState();
      return `🧠 *Smart Offline Brain* is now *${next ? 'FORCED 100% OFFLINE' : 'HYBRID (Gemini Online + Local Offline)'}*.\nAll ${ALL_CAPABILITIES.length}+ tools, ${GAMES_CATALOG.length} games, math, translator phrasebook & smart intent understanding run with zero internet.`;
    }

    if (cmd === 'clearchat' || cmd === 'clear' || cmd === 'cls' || cmd === 'wipechat') {
      // Clear the WhatsApp chat messages only — NEVER stop or clear the bot, plugins, or games!
      this.lastGameMsgKeyByChat.delete(chatId);

      if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
        const refMsg =
          rawMsg ||
          Array.from(this.rawMessagesById.values())
            .reverse()
            .find((m) => m.key?.remoteJid === wireJid || m.key?.remoteJid === chatId);

        let clearedInWhatsApp = false;
        if (refMsg?.key?.id && refMsg.key?.remoteJid) {
          const rawParticipant =
            refMsg.key.participant ||
            (refMsg as { participant?: string }).participant ||
            (!refMsg.key.fromMe && chatId.endsWith('@g.us') ? senderId : undefined);
          const cleanKey: WAMessage['key'] = {
            remoteJid: refMsg.key.remoteJid,
            id: refMsg.key.id,
            fromMe: Boolean(refMsg.key.fromMe),
            ...(rawParticipant ? { participant: jidNormalizedUser(rawParticipant) } : {}),
          };
          const ts = Number(refMsg.messageTimestamp || Math.floor(Date.now() / 1000));
          try {
            await this.sock.chatModify(
              {
                clear: true,
                lastMessages: [{ key: cleanKey, messageTimestamp: ts }],
              },
              wireJid
            );
            clearedInWhatsApp = true;
          } catch {
            clearedInWhatsApp = false;
          }
        }

        if (!clearedInWhatsApp) {
          const trackedEntries = [
            ...(this.sentKeysByChat.get(wireJid) || []),
            ...(wireJid !== chatId ? this.sentKeysByChat.get(chatId) || [] : []),
          ];
          for (const entry of trackedEntries) {
            await this.deleteMessageCleanly(this.sock, wireJid, entry);
          }
        }
        this.sentKeysByChat.delete(wireJid);
        this.sentKeysByChat.delete(chatId);

        if (clearedInWhatsApp) {
          this.pushLog('system', 'Clear Chat', `Cleared WhatsApp chat ${wireJid} (bot kept active).`);
          return null;
        }
        return `🧹 *Chat cleared.* _(Bot & plugins remain active.)_`;
      }

      return `🧹 *Chat Cleared* (bot stays active — plugins, caches & games preserved).`;
    }

    if (cmd === 'ping' || cmd === 'p') {
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      return `⚡ *Pong!* Latency: < 12ms · RAM: *${memMb} MB* · Commands: *${ALL_CAPABILITIES.length}+*`;
    }

    if (cmd === 'session' || cmd === 'getsession' || cmd === 'sessionid') {
      try {
        const sid = this.exportSessionId();
        const selfJid = this.getSelfJid();
        if (this.sock && this.connectionState === 'connected' && selfJid) {
          const sentId = await this.sock.sendMessage(selfJid, { text: sid });
          this.trackSentMessage(sentId?.key?.id, sentId?.key, selfJid, sentId);
          const guide = `🔑 *Your Permanent WASBOT SESSION_ID (Sent Above)*\n\nTo make *every future update* sync automatically on Render without re-scanning QR:\n1. Copy the \`WASBOT2~...\` message right above.\n2. Open Render → your service → *Environment* → Add \`SESSION_ID\` and paste it.\n3. Save once — every future deploy will auto-connect WhatsApp automatically!`;
          const sentGuide = await this.sock.sendMessage(selfJid, { text: guide });
          this.trackSentMessage(sentGuide?.key?.id, sentGuide?.key, selfJid, sentGuide);
          if (!this.isSelfChatJid(this.sock, wireJid)) {
            return '🔑 Sent your `SESSION_ID` privately to your own DM so it stays secret.';
          }
          return null;
        }
        return sid;
      } catch (err) {
        return `⚠️ ${err instanceof Error ? err.message : 'Unable to export session ID yet.'}`;
      }
    }

    if (cmd === 'alive' || cmd === 'a' || cmd === 'status') {
      const uptimeSec = Math.floor(process.uptime());
      const mins = Math.floor(uptimeSec / 60);
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const activeCount = this.plugins.filter((pl) => pl.enabled).length;
      return `🚀 *WASBOT.io is ALIVE!*
🟢 *Status:* ${this.connectionState === 'connected' ? 'Connected to WhatsApp' : 'Web & Engine Ready'}
🔒 *Access Mode:* ${this.botMode === 'private' ? 'Private (Owner-Only + MP Guests)' : 'Public'}
⏱️ *Uptime:* ${mins}m ${uptimeSec % 60}s · *RAM:* ${memMb} MB
🧩 *Plugins:* ${activeCount}/${this.plugins.length} active · *Commands:* ${ALL_CAPABILITIES.length}+
🎮 *Games:* ${GAMES_CATALOG.length} (Solo + Unlimited MP)
🛡️ *Render Keep-Alive:* Active (9m heartbeat)`;
    }

    if (cmd === 'list') {
      const lines = this.plugins
        .map((pl) => `${pl.enabled ? '🟢' : '⚪'} *${pl.name}* — \`${pl.command}\``)
        .join('\n');
      return `📋 *WASBOT.io Active Modules (${this.plugins.length})*\n\n${lines}\n\n_Browse all ${ALL_CAPABILITIES.length}+ commands in pages with \`${p}all 1\` or \`${p}menu\`._`;
    }

    if (cmd === 'setprefix' || cmd === 'prefix') {
      if (!args) return `Current prefix: \`${this.prefix}\`. Change with \`${p}setprefix !\``;
      this.updateSettings({ prefix: args.slice(0, 2) });
      return `Bot prefix updated to \`${this.prefix}\` (., !, /, # and prefix-free shortcuts remain active).`;
    }

    if (cmd === 'mode' || cmd === 'setmode') {
      const next = args.toLowerCase();
      if (next !== 'public' && next !== 'private') {
        return `Current mode: *${this.botMode}*. Usage: \`${p}mode public\` or \`${p}mode private\``;
      }
      this.updateSettings({ botMode: next });
      return `Bot access mode switched to *${next}*.`;
    }

    if (cmd === 'keepalive' || cmd === 'ka' || cmd === 'awake') {
      return `🛡️ *Render Anti-Sleep Active*\nWASBOT.io runs an internal heartbeat every 9 minutes on \`/health\` to prevent Render Free Plan sleep.`;
    }

    if (cmd === 'afk' || cmd === 'away') {
      if (!args || args.toLowerCase() === 'off') {
        this.afkReason = null;
        this.togglePlugin('afk', false);
        return '✅ AFK mode cleared. Welcome back!';
      }
      this.afkReason = args;
      this.togglePlugin('afk', true);
      return `💤 *AFK Mode Enabled:* "${args}"`;
    }

    // .block / .unblock — supports BOTH user JIDs/numbers AND word blocklists like .block (world) > hello, hi
    if (cmd === 'block' || cmd === 'blk' || cmd === 'unblock' || cmd === 'unblk') {
      const isBlock = cmd === 'block' || cmd === 'blk';
      const ctx = this.getQuotedContext(rawMsg);
      const quotedParticipant = ctx?.participant || ctx?.mentionedJid?.[0] || '';
      const rawArgs = args.trim();

      // Detect word-block syntax: e.g. ".block ( world ) > hello, hi , e.g" or ".block hello, hi" or ".block word spam"
      const hasWordSyntax =
        rawArgs.includes('>') ||
        rawArgs.includes('(') ||
        rawArgs.includes(',') ||
        (/^[a-zA-Z\s|]+$/.test(rawArgs) && rawArgs.toLowerCase() !== 'user' && rawArgs.toLowerCase() !== 'clear');

      if (hasWordSyntax || (!isBlock && rawArgs.toLowerCase() === 'clear')) {
        if (!isBlock && rawArgs.toLowerCase() === 'clear') {
          this.blockedWordRules = [];
          return '✅ Cleared all blocked word rules.';
        }
        let scope = 'world';
        let wordsPart = rawArgs;
        const gtIdx = rawArgs.indexOf('>');
        if (gtIdx !== -1) {
          const scopeRaw = rawArgs.slice(0, gtIdx).replace(/[()]/g, '').trim().toLowerCase();
          if (scopeRaw && scopeRaw !== 'world' && scopeRaw !== 'global' && scopeRaw !== 'all') {
            scope = scopeRaw === 'here' || scopeRaw === 'group' ? chatId : scopeRaw;
          }
          wordsPart = rawArgs.slice(gtIdx + 1);
        } else {
          wordsPart = rawArgs.replace(/^\(\s*([^)]+)\s*\)/, (_, sc: string) => {
            const cleanSc = sc.trim().toLowerCase();
            scope = cleanSc === 'here' || cleanSc === 'group' ? chatId : cleanSc || 'world';
            return '';
          });
        }

        const parsedWords = wordsPart
          .split(/[,|]+/)
          .map((w) => w.replace(/\be\.?g\.?\b/gi, '').trim().toLowerCase())
          .filter((w) => w.length > 0);

        if (parsedWords.length === 0) {
          return `Usage:\n• *Block Words:* \`${p}block (world) > hello, hi\`\n• *Block User:* \`${p}block <number>\` or reply to a user with \`${p}block user\``;
        }

        if (isBlock) {
          for (const word of parsedWords) {
            if (!this.blockedWordRules.some((r) => r.scope === scope && r.word === word)) {
              this.blockedWordRules.push({ scope, word });
            }
          }
          this.togglePlugin('antiedit', true);
          return `🚫 *Blocked Words Added (${scope}):* ${parsedWords.map((w) => `\`${w}\``).join(', ')}\nTotal active word rules: *${this.blockedWordRules.length}*.\nAny matching messages in WhatsApp chats will be auto-deleted & flagged.`;
        }

        const before = this.blockedWordRules.length;
        this.blockedWordRules = this.blockedWordRules.filter((r) => !parsedWords.includes(r.word));
        return `✅ Removed *${before - this.blockedWordRules.length}* word rule(s) (${parsedWords.join(', ')}). Remaining: ${this.blockedWordRules.length}.`;
      }

      let targetJid: string | null = null;
      if (rawArgs.toLowerCase() === 'user' || !rawArgs) {
        if (quotedParticipant) {
          targetJid = quotedParticipant;
        } else if (chatId && !chatId.endsWith('@g.us') && !chatId.startsWith('console')) {
          targetJid = chatId;
        } else {
          // Fallback to most recent other sender in cached messages for this chat
          const entries = Array.from(this.recentMessages.values()).reverse();
          const hit = entries.find((m) => m.chatId === chatId && m.msg.key?.participant && !m.msg.key.fromMe);
          if (hit?.msg.key?.participant) targetJid = hit.msg.key.participant;
        }
      } else {
        targetJid = this.normalizeTargetJid(rawArgs) || quotedParticipant || null;
      }

      if (!targetJid) {
        if (rawArgs.toLowerCase() === 'user') {
          return `🚫 *Block User Ready*\nIn WhatsApp, reply to any person's message with \`${p}block user\` or specify their number (\`${p}block 2348012345678\`).\nCurrent blocked users: *${this.blockedJids.size}* · Blocked words: *${this.blockedWordRules.length}*.`;
        }
        return `Usage:\n• \`${p}${cmd} <phone_number>\` or reply to a user with \`${p}${cmd} user\`\n• \`${p}block (world) > hello, hi\` to block specific words`;
      }

      if (!isBlock && this.isPluginOn('antiunblockself')) {
        const isOwner = Boolean(rawMsg?.key?.fromMe) || chatId === 'console-tester';
        if (!isOwner) {
          return `🛡️ *Anti-Unblock Self Guard* is active — external unblock requests for \`${targetJid}\` are blocked.`;
        }
        this.ownerIntentionalUnblock.set(targetJid, Date.now());
      }

      if (isBlock) this.blockedJids.add(targetJid);
      else this.blockedJids.delete(targetJid);

      if (this.sock && this.connectionState === 'connected') {
        try {
          await this.sock.updateBlockStatus(targetJid, isBlock ? 'block' : 'unblock');
        } catch (err) {
          return `⚠️ WhatsApp ${isBlock ? 'block' : 'unblock'} warning for \`${targetJid}\`: ${err instanceof Error ? err.message : 'Request rejected'} (bot ignore-filter updated).`;
        }
      }
      return `${isBlock ? '🚫 *Blocked User*' : '✅ *Unblocked User*'} \`${targetJid}\` (${this.blockedJids.size} users · ${this.blockedWordRules.length} words blocked).`;
    }

    // .getjids
    if (cmd === 'getjids' || cmd === 'jids' || cmd === 'listjids') {
      const groupLines: string[] = [];
      if (this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const [jid, meta] of Object.entries(groups)) {
            this.knownChatJids.add(jid);
            groupLines.push(`• *${meta.subject || 'Group'}*: \`${jid}\``);
          }
        } catch {
          // Fall back to tracked JIDs
        }
      }
      const otherLines = Array.from(this.knownChatJids)
        .filter((j) => !j.endsWith('@g.us'))
        .slice(0, 20)
        .map((j) => `• \`${j}\``);
      return `📡 *Active JIDs (${groupLines.length} groups · ${otherLines.length} chats)*\n\n${
        [...groupLines.slice(0, 20), ...otherLines].join('\n') || 'No WhatsApp chats recorded yet — pair a device or message the bot.'
      }`;
    }

    // .broadcast
    if (cmd === 'broadcast' || cmd === 'bc') {
      if (!args) return `Usage: \`${p}broadcast <announcement message>\``;
      const targets = Array.from(this.knownChatJids).filter((j) => j !== 'console-tester');
      let delivered = 0;
      if (this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const jid of Object.keys(groups)) this.knownChatJids.add(jid);
        } catch {
          // ignore
        }
        const allTargets = Array.from(this.knownChatJids).filter((j) => j !== 'console-tester');
        for (const jid of allTargets.slice(0, 30)) {
          try {
            const sent = await this.sock.sendMessage(jid, { text: `📢 *Broadcast:*\n${args}` });
            this.trackSentMessage(sent?.key?.id);
            delivered += 1;
          } catch {
            // Skip unreachable chat
          }
        }
        return `📢 *Broadcast Sent!* Delivered to *${delivered}* chat(s).`;
      }
      return `📢 *Broadcast Queued* (${targets.length} cached chats): "${args}"\n_(Connect WhatsApp to deliver live across chats.)_`;
    }

    // .forward
    if (cmd === 'forward' || cmd === 'fwd') {
      const [rawTarget, ...rest] = args.split(/\s+/);
      const targetJid = this.normalizeTargetJid(rawTarget || '');
      const quoted = this.getQuotedContext(rawMsg)?.quotedMessage as
        | { conversation?: string; extendedTextMessage?: { text?: string } }
        | undefined;
      const textBody = rest.join(' ').trim();
      if (!targetJid) {
        return `Usage: \`${p}forward <number|jid> [message]\` (or reply to any message with \`${p}forward <number|jid>\`).`;
      }
      if (this.sock && this.connectionState === 'connected') {
        try {
          const payloadText =
            textBody ||
            quoted?.conversation ||
            quoted?.extendedTextMessage?.text ||
            'Forwarded via WASBOT.io';
          const sent = await this.sock.sendMessage(targetJid, { text: `↪️ *Forwarded:*\n${payloadText}` });
          this.trackSentMessage(sent?.key?.id);
          return `↪️ *Forwarded* to \`${targetJid}\`.`;
        } catch (err) {
          return `⚠️ Forward failed: ${err instanceof Error ? err.message : 'Unable to send'}`;
        }
      }
      return `↪️ *Forward Ready* -> \`${targetJid}\` (${textBody || 'replied content'}). Connect WhatsApp to deliver live.`;
    }

    // .setabout & .setstatus
    if (cmd === 'setabout' || cmd === 'setbio' || cmd === 'bio2') {
      if (!args) return `Current About: _"${this.aboutText}"_\nUpdate with \`${p}setabout <text>\``;
      this.aboutText = args;
      if (this.sock && this.connectionState === 'connected') {
        try {
          await this.sock.updateProfileStatus(args);
        } catch (err) {
          return `⚠️ Failed updating WhatsApp About: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }
      return `✍️ *Profile About Updated:* "${args}"`;
    }

    if (cmd === 'setstatus' || cmd === 'statusset' || cmd === 'story') {
      if (!args) return `Last Status: _"${this.statusText}"_\nPost with \`${p}setstatus <text>\``;
      this.statusText = args;
      if (this.sock && this.connectionState === 'connected') {
        try {
          const sent = await this.sock.sendMessage('status@broadcast', { text: args });
          this.trackSentMessage(sent?.key?.id);
        } catch (err) {
          return `⚠️ Failed posting WhatsApp Status: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }
      return `🌟 *WhatsApp Status Updated:* "${args}"`;
    }

    // .vvdiag — Live View-Once & Platform Diagnostics
    if (cmd === 'vvdiag' || cmd === 'vvdebug') {
      const diag = this.getVvDiagnostics();
      const recentTrace = diag.logs.length
        ? diag.logs
            .slice(0, 5)
            .map((l) => `• ${l.event}: ${l.detail.slice(0, 120)}`)
            .join('\n')
        : '• No View-Once events recorded yet this session.';
      return `🔍 *View-Once Diagnostics (.vvdiag)*\n• *Connection:* \`${diag.connectionState}\` (${diag.mode || 'none'})\n• *Socket Profile:* \`${this.getCompanionLabel(diag.companionMode)}\`\n• *WhatsApp Creds Platform:* \`${diag.linkedPlatform || 'unknown'}\`\n• *Anti-VV Mode:* \`${diag.antivvConfig.mode}\` → \`${diag.antivvConfig.dest}\`\n• *Vault Items:* *${diag.mediaVaultSize}* · *Unlocked:* *${diag.savedViewOnceCount}*\n• *Withheld Stubs (\`view_once_unavailable\`):* *${diag.unavailableViewOnceCount}*\n\n*Recent Trace:*\n${recentTrace}`;
    }

    // .vv, .unlock, .vvunlock, .unviewonce, .reveal, .viewonce, .readviewonce, .vv2, .viewonce2, .vv3, .save, .vb
    if (
      cmd === 'vv' ||
      cmd === 'unlock' ||
      cmd === 'vvunlock' ||
      cmd === 'unviewonce' ||
      cmd === 'reveal' ||
      cmd === 'viewonce' ||
      cmd === 'readviewonce' ||
      cmd === 'vb' ||
      cmd === 'vv2' ||
      cmd === 'viewonce2' ||
      cmd === 'vv3' ||
      cmd === 'save'
    ) {
      const ctx = this.getQuotedContext(rawMsg);
      const isUnlockCmd =
        cmd === 'unlock' || cmd === 'vvunlock' || cmd === 'unviewonce' || cmd === 'reveal';
      const qMediaProbe = ctx?.quotedMessage ? this.extractMediaDetails(ctx.quotedMessage) : null;
      this.recordVvDiag(
        'cmd-vv',
        `cmd=${cmd} companion=${this.companionMode} platform=${this.getLinkedPlatform() || 'unknown'} chat=${wireJid} stanza=${ctx?.stanzaId || 'none'} inVault=${Boolean(ctx?.stanzaId && this.mediaVault.has(ctx.stanzaId))} inRaw=${Boolean(ctx?.stanzaId && this.rawMessagesById.has(ctx.stanzaId))} qKeys=${ctx?.quotedMessage ? Object.keys(ctx.quotedMessage).join(',') : 'none'} qHasKey=${Boolean(qMediaProbe && this.normalizeMediaKey(qMediaProbe.mediaObj.mediaKey))} qHasPath=${Boolean(qMediaProbe && (qMediaProbe.mediaObj.directPath || qMediaProbe.mediaObj.url))} unavail=${Boolean(ctx?.stanzaId && this.unavailableViewOnceIds.has(ctx.stanzaId))}`
      );
      const aliases = this.getChatAliases(
        wireJid,
        (rawMsg?.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt || chatId
      );
      const argLow = args.toLowerCase();
      const isVv2 = cmd === 'vv2' || cmd === 'viewonce2';
      const isVv3 = cmd === 'vv3' || cmd === 'save';
      const explicitTargetJids = this.parseJidsFromArgs(args);
      const explicitTargetJid = explicitTargetJids[0] || null;
      const sendToSelf =
        !explicitTargetJid &&
        (isVv2 ||
          isVv3 ||
          argLow === 'me' ||
          argLow === 'dm' ||
          argLow === 'self' ||
          argLow === 'pv' ||
          argLow === 'private' ||
          argLow === 'p');
      const selfJid = this.getSelfJid();
      const destJid = explicitTargetJid || (sendToSelf && selfJid ? selfJid : wireJid);
      const quoteForDest = destJid === wireJid ? rawMsg : undefined;
      const openCaption = isVv3
        ? ''
        : sendToSelf
        ? '✅ View Once Opened (Private)'
        : '✅ View Once Opened';
      const sendOpts = isVv3 ? { asDocument: true } : undefined;
      const privateSuccessMsg = explicitTargetJid
        ? `Sent unlocked View-Once to \`${explicitTargetJid}\` ✅`
        : isVv3
        ? 'Saved to your DM ✅'
        : 'Sent to your DM ✅';
      const shouldConfirmRedirect = destJid !== wireJid;

      if (this.sock && this.connectionState === 'connected') {
        const triedStrategies: string[] = [];
        const selfSet = new Set<string>();
        for (const ownJid of [selfJid, this.sock.user?.id, (this.sock.user as { lid?: string } | undefined)?.lid]) {
          if (!ownJid) continue;
          for (const alias of this.getChatAliases(ownJid)) {
            selfSet.add(alias);
          }
        }
        const participantAliases = ctx?.participant ? this.getChatAliases(ctx.participant) : [];
        const cachedStub = ctx?.stanzaId ? this.unavailableViewOnceInfoById.get(ctx.stanzaId) : undefined;
        const inferredFromMe =
          cachedStub?.key?.fromMe !== undefined
            ? Boolean(cachedStub.key.fromMe)
            : participantAliases.length > 0
            ? participantAliases.some((a) => selfSet.has(a))
            : Boolean(rawMsg?.key?.fromMe && this.isSelfChatJid(this.sock, wireJid));

        const sendMatchedRecord = async (rec: SavedMediaRecord, labelSuffix = ''): Promise<boolean> => {
          const cap = isVv3
            ? ''
            : rec.caption
            ? `${openCaption}${labelSuffix}\n💬 ${rec.caption}`
            : `${openCaption}${labelSuffix}`;
          const ok = await this.sendMediaRecord(destJid, rec, cap, quoteForDest, sendOpts);
          if (ok) this.savedViewOnceCount += 1;
          return ok;
        };

        // Strategy 1: If user sent .vv / .unlock directly as caption on media itself
        if (!ctx?.quotedMessage && rawMsg?.message) {
          const selfMedia = this.extractMediaDetails(rawMsg.message as Record<string, unknown>);
          if (selfMedia) {
            triedStrategies.push('direct-caption-media');
            const ok = await this.unwrapViewOnce(rawMsg, destJid, openCaption, quoteForDest, sendOpts);
            if (ok) return shouldConfirmRedirect ? privateSuccessMsg : null;
          }
        }

        // Strategy 2: Wait for in-flight background decryption / PDO download for quoted stanzaId
        if (ctx?.stanzaId) {
          const inFlightMedia = this.pendingMediaTasks.get(ctx.stanzaId);
          if (inFlightMedia) {
            triedStrategies.push('await-pending-decrypt');
            await Promise.race([inFlightMedia, new Promise((r) => setTimeout(r, 5500))]);
          }
        }

        // Strategy 3: Check cached mediaVault & lastViewOnceRecordByChat by exact stanzaId
        if (ctx?.stanzaId && this.mediaVault.has(ctx.stanzaId)) {
          triedStrategies.push('media-vault-id');
          if (await sendMatchedRecord(this.mediaVault.get(ctx.stanzaId)!)) {
            return shouldConfirmRedirect ? privateSuccessMsg : null;
          }
        }

        // Strategy 4: Check Levanter persistent msgstore (rawMessagesById + recentMessages) by stanzaId
        const storedRawMsg = ctx?.stanzaId
          ? this.rawMessagesById.get(ctx.stanzaId) || this.recentMessages.get(ctx.stanzaId)?.msg
          : undefined;
        if (storedRawMsg) {
          triedStrategies.push('raw-msgstore-id');
          if (await this.unwrapViewOnce(storedRawMsg, destJid, openCaption, quoteForDest, sendOpts)) {
            return shouldConfirmRedirect ? privateSuccessMsg : null;
          }
          // Try with canonical JID in case re-upload key differed
          if (chatId && chatId !== storedRawMsg.key?.remoteJid && storedRawMsg.key) {
            const altRaw = {
              ...storedRawMsg,
              key: { ...storedRawMsg.key, remoteJid: chatId },
            } as WAMessage;
            if (await this.unwrapViewOnce(altRaw, destJid, openCaption, quoteForDest, sendOpts)) {
              return shouldConfirmRedirect ? privateSuccessMsg : null;
            }
          }
        }

        // Strategy 5: Direct quoted extraction across all wrappers + key variations + hash match
        const directQuoted =
          (rawMsg?.message as { extendedTextMessage?: { contextInfo?: { quotedMessage?: Record<string, unknown> } } } | undefined)
            ?.extendedTextMessage?.contextInfo?.quotedMessage || ctx?.quotedMessage;

        let quotedMissingMediaPayload = false;
        let quotedVoDetails: ReturnType<WhatsAppBotManager['extractMediaDetails']> = null;
        if (directQuoted) {
          const viewOnceInner =
            (directQuoted.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined)?.message ||
            (directQuoted.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message ||
            (directQuoted.viewOnceMessageV2Extension as { message?: Record<string, unknown> } | undefined)?.message ||
            this.extractViewOncePayload(directQuoted);

          quotedVoDetails = this.extractMediaDetails(viewOnceInner || directQuoted);

          // 5a: Cross-match fileSha256 / fileEncSha256 against any full stored WAMessage in rawMessagesById
          if (quotedVoDetails) {
            const qSha = this.normalizeMediaKey(quotedVoDetails.mediaObj.fileSha256);
            const qEncSha = this.normalizeMediaKey(quotedVoDetails.mediaObj.fileEncSha256);
            const qShaB64 = qSha ? Buffer.from(qSha).toString('base64') : '';
            const qEncB64 = qEncSha ? Buffer.from(qEncSha).toString('base64') : '';
            if (qShaB64 || qEncB64) {
              triedStrategies.push('sha256-vault-scan');
              for (const rawEntry of Array.from(this.rawMessagesById.values()).reverse()) {
                if (!rawEntry?.message) continue;
                const entryDet = this.extractMediaDetails(rawEntry.message as Record<string, unknown>);
                if (!entryDet) continue;
                const eSha = this.normalizeMediaKey(entryDet.mediaObj.fileSha256);
                const eEnc = this.normalizeMediaKey(entryDet.mediaObj.fileEncSha256);
                const matched =
                  (qShaB64 && eSha && Buffer.from(eSha).toString('base64') === qShaB64) ||
                  (qEncB64 && eEnc && Buffer.from(eEnc).toString('base64') === qEncB64);
                if (matched) {
                  if (await this.unwrapViewOnce(rawEntry, destJid, openCaption, quoteForDest, sendOpts)) {
                    return shouldConfirmRedirect ? privateSuccessMsg : null;
                  }
                }
              }
            }

            // 5b: Direct download / CDN / reupload attempts on directQuoted across key variations
            const mediaData = quotedVoDetails.mediaObj;
            const normKey = this.normalizeMediaKey(mediaData.mediaKey);
            const hasDirectPath = typeof mediaData.directPath === 'string' && mediaData.directPath.startsWith('/');
            const hasUrl = typeof mediaData.url === 'string' && mediaData.url.startsWith('https://');
            const hasMediaFields = Boolean(normKey) && (hasDirectPath || hasUrl || Boolean(this.sock));

            if (hasMediaFields) {
              triedStrategies.push('direct-quoted-decrypt');
              const keyCandidates: Array<NonNullable<WAMessage['key']>> = [
                {
                  remoteJid: wireJid,
                  id: ctx?.stanzaId || `${Date.now()}`,
                  fromMe: inferredFromMe,
                  ...(wireJid.endsWith('@g.us') && ctx?.participant ? { participant: ctx.participant } : {}),
                },
              ];
              if (aliases.length > 1) {
                for (const a of aliases) {
                  if (a !== wireJid) {
                    keyCandidates.push({
                      remoteJid: a,
                      id: ctx?.stanzaId || `${Date.now()}`,
                      fromMe: inferredFromMe,
                      ...(a.endsWith('@g.us') && ctx?.participant ? { participant: ctx.participant } : {}),
                    });
                  }
                }
              }
              keyCandidates.push({
                remoteJid: wireJid,
                id: ctx?.stanzaId || `${Date.now()}`,
                fromMe: !inferredFromMe,
              });

              for (const kCand of keyCandidates) {
                const quotedFake = { key: kCand, message: directQuoted } as WAMessage;
                if (await this.unwrapViewOnce(quotedFake, destJid, openCaption, quoteForDest, sendOpts)) {
                  return shouldConfirmRedirect ? privateSuccessMsg : null;
                }
              }
            } else {
              quotedMissingMediaPayload = true;
            }
          }
        }

        // Strategy 6: Exact-ID check against lastViewOnceRecordByChat
        if (ctx?.stanzaId && !isVv3) {
          for (const a of aliases) {
            const chatVoRec = this.lastViewOnceRecordByChat.get(a);
            if (chatVoRec && chatVoRec.msgId === ctx.stanzaId) {
              triedStrategies.push('chat-vo-exact-id');
              if (await sendMatchedRecord(chatVoRec)) {
                return shouldConfirmRedirect ? privateSuccessMsg : null;
              }
            }
          }
        }

        // Strategy 7: Exhaustive Multi-Key PDO Placeholder Resend (wireJid + canonical PN/LID + fromMe toggle)
        if (ctx?.stanzaId && typeof this.sock.requestPlaceholderResend === 'function') {
          triedStrategies.push('pdo-placeholder-resend');
          const pdoKeys: Array<NonNullable<WAMessage['key']>> = [];
          const seenPdo = new Set<string>();
          const pushPdoKey = (rJid: string, fm: boolean, part?: string) => {
            if (!rJid) return;
            const kStr = `${rJid}|${fm}|${part || ''}`;
            if (seenPdo.has(kStr)) return;
            seenPdo.add(kStr);
            pdoKeys.push({
              remoteJid: rJid,
              fromMe: fm,
              id: cachedStub?.key?.id || ctx.stanzaId!,
              ...(!fm && rJid.endsWith('@g.us') && part ? { participant: part } : {}),
            });
          };

          const stubRemote = cachedStub?.key?.remoteJid || wireJid;
          const stubFromMe =
            cachedStub?.key?.fromMe !== undefined ? Boolean(cachedStub.key.fromMe) : inferredFromMe;
          const stubParticipant = cachedStub?.key?.participant || ctx.participant;

          pushPdoKey(stubRemote, stubFromMe, stubParticipant);
          for (const a of aliases) {
            pushPdoKey(a, stubFromMe, stubParticipant);
          }
          if (isUnlockCmd) {
            pushPdoKey(stubRemote, !stubFromMe, stubParticipant);
          }

          const ts = cachedStub?.timestamp || Math.floor(Date.now() / 1000);
          const primaryKey = pdoKeys[0];
          const pdoAgeMs = cachedStub?.pdoRequestedAt ? Date.now() - cachedStub.pdoRequestedAt : Infinity;

          if (primaryKey && (!cachedStub?.pdoRequestedAt || pdoAgeMs > 10_000 || isUnlockCmd)) {
            await this.placeholderResendCache.del(ctx.stanzaId);
            this.unavailableViewOnceInfoById.set(ctx.stanzaId, {
              key: primaryKey,
              remoteJidAlt: cachedStub?.remoteJidAlt,
              participantAlt: cachedStub?.participantAlt,
              timestamp: ts,
              pdoRequestedAt: Date.now(),
            });
            try {
              void this.sock
                .requestPlaceholderResend(primaryKey, { key: primaryKey, messageTimestamp: ts })
                .catch(() => {});
            } catch {
              // ignore
            }
          }

          // Poll for PDO answer, dispatching alternate JID/fromMe candidate midway if primary hasn't answered
          let altDispatched = false;
          const maxAttempts = isUnlockCmd ? 36 : 30;
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            await new Promise((r) => setTimeout(r, 350));
            if (attempt === 16 && !altDispatched && pdoKeys.length > 1) {
              altDispatched = true;
              triedStrategies.push('pdo-alt-jid-retry');
              await this.placeholderResendCache.del(ctx.stanzaId);
              const altKey = pdoKeys[1];
              try {
                void this.sock
                  .requestPlaceholderResend(altKey, { key: altKey, messageTimestamp: ts })
                  .catch(() => {});
              } catch {
                // ignore
              }
            }
            if (this.mediaVault.has(ctx.stanzaId)) {
              const recoveredRec = this.mediaVault.get(ctx.stanzaId)!;
              if (await sendMatchedRecord(recoveredRec)) {
                return shouldConfirmRedirect ? privateSuccessMsg : null;
              }
            }
            if (this.rawMessagesById.has(ctx.stanzaId)) {
              const recoveredRaw = this.rawMessagesById.get(ctx.stanzaId)!;
              if (await this.unwrapViewOnce(recoveredRaw, destJid, openCaption, quoteForDest, sendOpts)) {
                return shouldConfirmRedirect ? privateSuccessMsg : null;
              }
            }
          }
          if (!this.mediaVault.has(ctx.stanzaId) && !this.rawMessagesById.has(ctx.stanzaId)) {
            this.recordVvDiag('pdo-timeout', `id=${ctx.stanzaId} platform=${this.getLinkedPlatform() || 'unknown'}`);
          }
        }

        // Strategy 8: Quoted View-Once text message
        if (directQuoted && !isVv3) {
          const quotedTextBody = this.extractPlainText(directQuoted);
          const voTextInner = this.extractViewOncePayload(directQuoted);
          if (quotedTextBody && voTextInner) {
            triedStrategies.push('quoted-viewonce-text');
            const sentTxt = await this.sock.sendMessage(
              destJid,
              { text: `${openCaption}\n\n${quotedTextBody}` },
              quoteForDest ? { quoted: quoteForDest } : undefined
            ).catch(() => null);
            if (sentTxt) {
              this.trackSentMessage(sentTxt.key?.id, sentTxt.key, destJid, sentTxt);
              return shouldConfirmRedirect ? privateSuccessMsg : null;
            }
          }
        }

        // Strategy 9: Thumbnail / Blurred Preview Recovery (when WhatsApp stripped full HD key on quoted/stored stub)
        const previewSourceObj = quotedVoDetails?.mediaObj ||
          (storedRawMsg?.message ? this.extractMediaDetails(storedRawMsg.message as Record<string, unknown>)?.mediaObj : undefined);
        if (previewSourceObj && !isVv3) {
          const thumbDp =
            typeof previewSourceObj.thumbnailDirectPath === 'string' &&
            previewSourceObj.thumbnailDirectPath.startsWith('/')
              ? previewSourceObj.thumbnailDirectPath
              : undefined;
          const thumbKey = this.normalizeMediaKey(previewSourceObj.mediaKey);
          if (thumbDp && thumbKey) {
            triedStrategies.push('thumbnail-cdn-decrypt');
            try {
              const fakeThumbMsg = {
                key: { remoteJid: wireJid, id: `${Date.now()}`, fromMe: false },
                message: {
                  imageMessage: {
                    directPath: thumbDp,
                    mediaKey: thumbKey,
                    fileSha256: this.normalizeMediaKey(previewSourceObj.thumbnailSha256),
                    fileEncSha256: this.normalizeMediaKey(previewSourceObj.thumbnailEncSha256),
                    mimetype: 'image/jpeg',
                  },
                },
              } as WAMessage;
              const thumbDetails = this.extractMediaDetails(fakeThumbMsg.message as Record<string, unknown>);
              const thumbBuf = thumbDetails ? await this.downloadMediaBufferSafe(fakeThumbMsg, thumbDetails) : null;
              if (thumbBuf && thumbBuf.length > 200) {
                const sentPrev = await this.sock.sendMessage(
                  destJid,
                  {
                    image: thumbBuf,
                    caption: `🔓 *Recovered View-Once Preview*\n_(Full HD encryption key was withheld by WhatsApp — recovered preview via thumbnail stream)_`,
                  },
                  quoteForDest ? { quoted: quoteForDest } : undefined
                ).catch(() => null);
                if (sentPrev) {
                  this.trackSentMessage(sentPrev.key?.id, sentPrev.key, destJid, sentPrev);
                  this.savedViewOnceCount += 1;
                  return shouldConfirmRedirect ? privateSuccessMsg : null;
                }
              }
            } catch {
              // ignore thumbnail stream failure
            }
          }

          const rawThumbBytes = this.normalizeMediaKey(previewSourceObj.jpegThumbnail);
          if (rawThumbBytes && rawThumbBytes.length > 350) {
            triedStrategies.push('embedded-jpeg-preview');
            const thumbBuf = Buffer.from(rawThumbBytes);
            const sentPrev = await this.sock.sendMessage(
              destJid,
              {
                image: thumbBuf,
                caption: `🔓 *Recovered View-Once Preview*\n_(Full HD payload was withheld by WhatsApp — extracted embedded preview image)_`,
              },
              quoteForDest ? { quoted: quoteForDest } : undefined
            ).catch(() => null);
            if (sentPrev) {
              this.trackSentMessage(sentPrev.key?.id, sentPrev.key, destJid, sentPrev);
              this.savedViewOnceCount += 1;
              return shouldConfirmRedirect ? privateSuccessMsg : null;
            }
          }
        }

        // Strategy 10: Standalone / chatAdapterMemory fallback (latest View-Once in chat or vault when no explicit quote or .unlock fallback)
        if (!ctx?.stanzaId && !ctx?.quotedMessage) {
          const memQ = this.chatAdapterMemory.get(chatId)?.lastQuoted;
          if (memQ?.stanzaId && this.mediaVault.has(memQ.stanzaId)) {
            triedStrategies.push('chat-memory-vault');
            if (await sendMatchedRecord(this.mediaVault.get(memQ.stanzaId)!)) {
              return shouldConfirmRedirect ? privateSuccessMsg : null;
            }
          }
          if (memQ?.quotedMessage) {
            const memDetails = this.extractMediaDetails(memQ.quotedMessage);
            if (memDetails) {
              triedStrategies.push('chat-memory-quoted');
              const fakeMem = {
                key: {
                  remoteJid: wireJid,
                  id: memQ.stanzaId || `${Date.now()}`,
                  fromMe: false,
                  ...(memQ.participant ? { participant: memQ.participant } : {}),
                },
                message: memQ.quotedMessage,
              } as WAMessage;
              if (await this.unwrapViewOnce(fakeMem, destJid, openCaption, quoteForDest, sendOpts)) {
                return shouldConfirmRedirect ? privateSuccessMsg : null;
              }
            }
          }
        }

        if ((!ctx?.stanzaId || isUnlockCmd) && !isVv3) {
          let cachedVoRec: SavedMediaRecord | undefined;
          for (const a of aliases) {
            cachedVoRec = this.lastViewOnceRecordByChat.get(a);
            if (cachedVoRec) break;
          }
          if (!cachedVoRec && !ctx?.stanzaId && this.lastViewOnceRecordGlobal) {
            cachedVoRec = this.lastViewOnceRecordGlobal;
          }
          if (cachedVoRec && (!ctx?.stanzaId || cachedVoRec.msgId === ctx.stanzaId)) {
            triedStrategies.push('latest-chat-vo-vault');
            if (await sendMatchedRecord(cachedVoRec)) {
              return shouldConfirmRedirect ? privateSuccessMsg : null;
            }
          }

          let cachedVoMsg: WAMessage | undefined;
          for (const a of aliases) {
            cachedVoMsg = this.lastViewOnceByChat.get(a);
            if (cachedVoMsg) break;
          }
          if (!cachedVoMsg && !ctx?.stanzaId && this.lastViewOnceGlobal) {
            cachedVoMsg = this.lastViewOnceGlobal;
          }
          if (cachedVoMsg && (!ctx?.stanzaId || cachedVoMsg.key?.id === ctx.stanzaId)) {
            triedStrategies.push('latest-chat-vo-raw');
            if (await this.unwrapViewOnce(cachedVoMsg, destJid, openCaption, quoteForDest, sendOpts)) {
              return shouldConfirmRedirect ? privateSuccessMsg : null;
            }
          }
        }

        const enableHint =
          this.antivvConfig.mode === 'off'
            ? `\n• Tip: Enable \`${p}antivv vv\` (silent save) or \`${p}antivv p\` (auto-forward to DM) so future View-Once media is captured immediately on arrival.`
            : '';
        const traceLine =
          triedStrategies.length > 0 ? `\n• *Methods Tried:* \`${triedStrategies.join(' → ')}\`` : '';

        if (ctx?.stanzaId && this.unavailableViewOnceIds.has(ctx.stanzaId)) {
          const linkedPlatform = this.getLinkedPlatform() || 'unknown';
          const isWebSession = this.companionMode === 'web';
          const modeAdvice = isWebSession
            ? `\n• *Linked As:* *Ubuntu (Chrome)* (platform: \`${linkedPlatform}\`)\n• *Why:* WhatsApp's servers stripped the media key (\`unavailable type="view_once"\`) because this session is linked as Web Chrome instead of an Android Companion.\n• *How to Fix:* Click *Unlink Device* on the Connect tab and re-pair via *QR Code → Android (.vv)* (or *WA Business* if you use WhatsApp Business) so WhatsApp sends View-Once keys.`
            : `\n• *Linked As:* *${this.getCompanionLabel(this.companionMode)}* (platform: \`${linkedPlatform}\`)\n• WhatsApp's servers withheld View-Once keys for this message and the phone did not return a PDO resend. Keep the phone unlocked/online when new View-Once media arrives (if you linked earlier under Chrome/Ubuntu, *Unlink Device* and re-pair once in Android mode).`;
          return `🔓 *View-Once Extractor (${p}${cmd})*\nTried all recovery paths but WhatsApp withheld the encryption key (\`view_once_unavailable\`) and the phone did not return a PDO resend.${traceLine}${modeAdvice}${enableHint}`;
        }

        if (directQuoted && (quotedMissingMediaPayload || this.lastVvDiagnostic)) {
          const reason = quotedMissingMediaPayload
            ? 'WhatsApp stripped mediaKey/directPath from the quoted preview and PDO resend timed out'
            : this.lastVvDiagnostic;
          return `🔓 *View-Once Extractor (${p}${cmd})*\nTried all available unlock paths (${reason}).${traceLine}${enableHint}`;
        }
      }

      if (isVv3) return `Reply to media with ${p}vv3 (or ${p}save)`;
      if (isVv2) return `Reply to a view once photo/video/audio with ${p}vv2`;
      return `Reply to a view once photo/video/audio with ${p}vv or ${p}unlock [optional number/jid]\n• \`${p}unlock\` — Run every View-Once unlock strategy in cascade\n• \`${p}vv2\` — Send privately to your DM\n• \`${p}vv3\` / \`${p}save\` — Save media as file to your DM\n• \`${p}antivv list\` — View Anti-VV mode, scope & filters`;
    }

    if (cmd === 'antivv' || cmd === 'antiviewonce') {
      const SCOPES = ['pm', 'gm', 'no-pm', 'no-gm'] as const;
      const parts = args.trim() ? args.trim().split(/\s+/) : [];
      const sub = (parts[0] || '').toLowerCase();
      const restArgs = parts.slice(1).join(' ').trim();
      const current = this.antivvConfig;
      const normCurrentChat = this.safeNormalizeJid(chatId);

      if (sub === 'list') {
        return this.formatAntiVvStatus();
      }

      if (sub === 'only' || sub === 'ignore' || sub === 'remove') {
        const jids = restArgs ? this.parseJidsFromArgs(restArgs) : [normCurrentChat];
        if (!jids.length) {
          return `⚠️ Provide a valid JID or phone number (or run \`${p}antivv ${sub}\` inside the chat).`;
        }
        if (sub === 'remove') {
          current.only = current.only.filter((j) => !jids.includes(j));
          current.ignore = current.ignore.filter((j) => !jids.includes(j));
          this.saveAntiVvConfigToDisk();
          return `✅ Removed \`${jids.join(', ')}\` from Anti-VV lists.\n\n${this.formatAntiVvStatus()}`;
        }
        const merged = Array.from(new Set([...current[sub], ...jids]));
        current[sub] = merged;
        this.saveAntiVvConfigToDisk();
        return `✅ Added \`${jids.join(', ')}\` to Anti-VV *${sub.toUpperCase()}* list.\n\n${this.formatAntiVvStatus()}`;
      }

      if (sub === 'clear') {
        current.only = [];
        current.ignore = [];
        this.saveAntiVvConfigToDisk();
        return `🧹 Cleared Anti-VV *only* and *ignore* lists.\n\n${this.formatAntiVvStatus()}`;
      }

      if (sub === 'on') {
        const isGroup = chatId.endsWith('@g.us');
        if (isGroup) {
          this.antivvGroups.add(chatId);
          this.antivvGroups.add(wireJid);
        }
        this.antivvConfig = {
          ...current,
          mode: 'forward',
          dest: isGroup ? 'g' : 'p',
        };
        this.togglePlugin('antivv', true);
        this.togglePlugin('antivvoicenote', true);
        this.togglePlugin('antivvideo', true);
        this.saveAntiVvConfigToDisk();
        return `✅ Anti View Once ON (${isGroup ? 'posts in this group' : 'forwards to your DM'})`;
      }

      if (sub === 'off' || sub === 'false' || sub === 'null') {
        this.antivvGroups.delete(chatId);
        this.antivvGroups.delete(wireJid);
        this.antivvConfig = { ...current, mode: 'off' };
        this.togglePlugin('antivv', false);
        this.togglePlugin('antivvoicenote', false);
        this.togglePlugin('antivvideo', false);
        this.saveAntiVvConfigToDisk();
        return '❌ Anti View Once OFF';
      }

      if (sub === 'vv') {
        this.antivvGroups.delete(chatId);
        this.antivvGroups.delete(wireJid);
        this.antivvConfig = { ...current, mode: 'vv' };
        this.togglePlugin('antivv', true);
        this.saveAntiVvConfigToDisk();
        return `💾 *Anti-VV set to Silent Save (\`vv\`).*\nIncoming View-Once media is cached silently so you can unlock on demand with \`${p}vv\`.`;
      }

      const scope = (parts[1] || '').toLowerCase();
      const targetJid = sub && sub !== 'p' && sub !== 'g' ? this.parseJidsFromArgs(parts[0])[0] : null;

      if (sub === 'p' || sub === 'g' || targetJid) {
        if (scope && !(SCOPES as readonly string[]).includes(scope)) {
          return `⚠️ Invalid scope \`${scope}\`. Allowed scopes: \`pm\`, \`gm\`, \`no-pm\`, \`no-gm\`.`;
        }
        this.antivvConfig = {
          ...current,
          mode: 'forward',
          dest: targetJid || sub,
          scope: (scope as 'pm' | 'gm' | 'no-pm' | 'no-gm') || null,
        };
        this.togglePlugin('antivv', true);
        this.togglePlugin('antivvoicenote', true);
        this.togglePlugin('antivvideo', true);
        this.saveAntiVvConfigToDisk();

        const destDesc = targetJid
          ? `forwarding to \`${targetJid}\``
          : sub === 'p'
          ? 'forwarding privately to your DM (`p`)'
          : 'forwarding into the same chat/group (`g`)';
        const scopeDesc = scope ? `\n• Scope: *${scope}*` : '';
        return `✅ *Anti View Once ON* — ${destDesc}.${scopeDesc}`;
      }

      return `${this.formatAntiVvStatus()}\n\n*Usage:*\n• \`${p}antivv p [pm|gm|no-pm|no-gm]\` — Auto-forward to your DM\n• \`${p}antivv g [pm|gm|no-pm|no-gm]\` — Auto-forward in same chat/group\n• \`${p}antivv <number|jid> [scope]\` — Auto-forward to a specific chat\n• \`${p}antivv vv\` — Save silently for manual \`${p}vv\`\n• \`${p}antivv only|ignore|remove [jid]\` · \`${p}antivv clear\` · \`${p}antivv off\``;
    }

    if (cmd === 'antivvoicenote' || cmd === 'antivvvoice') {
      const low = args.toLowerCase();
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antivvoicenote');
      this.togglePlugin('antivvoicenote', next);
      return `🎙️ *Anti-VV Voice Note (.antivvoicenote)* is now *${next ? 'ON' : 'OFF'}*.\n${
        next
          ? 'Incoming View-Once voice notes are unlocked immediately and saved as playable audio copies.'
          : 'Auto-unlock for View-Once voice notes paused.'
      }`;
    }

    if (cmd === 'antivvideo' || cmd === 'antivvvideo') {
      const low = args.toLowerCase();
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antivvideo');
      this.togglePlugin('antivvideo', next);
      return `🎬 *Anti-VV Video (.antivvideo)* is now *${next ? 'ON' : 'OFF'}*.\n${
        next
          ? 'Incoming View-Once videos are decrypted immediately and saved to your vault.'
          : 'Auto-unlock for View-Once videos paused.'
      }`;
    }

    if (cmd === 'savecopies' || cmd === 'savedmedia' || cmd === 'mediacopies') {
      const low = args.toLowerCase();
      if (low === 'on' || low === 'off') {
        this.autoSaveCopiesToSelf = low === 'on';
        return `💾 *Auto-Save Media Copies (Voice Notes, Videos & Images)* is now *${this.autoSaveCopiesToSelf ? 'ON' : 'OFF'}*.`;
      }
      const items = Array.from(this.mediaVault.values()).slice(-12).reverse();
      if (items.length === 0) {
        return `💾 *Media Copy Vault (Auto-Save: ${this.autoSaveCopiesToSelf ? 'ON' : 'OFF'})*\nNo voice notes, videos, images, or stickers cached yet this session.\nIncoming media is automatically backed up cleanly (up to 30 recent items / 25 MB to keep Render lightweight).`;
      }
      const list = items
        .map(
          (m) =>
            `• *#${m.id}* [${m.kind.toUpperCase()}${m.isViewOnce ? ' · VV' : ''}] from *${m.sender}* (${Math.max(1, Math.round(m.buffer.length / 1024))} KB)`
        )
        .join('\n');
      return `💾 *Saved Media Vault (${this.mediaVault.size} in memory · ${this.savedMediaCopyCount} total saved)*\nAuto-backup copies to your chat: *${this.autoSaveCopiesToSelf ? 'ON' : 'OFF'}*\n\n${list}`;
    }

    // .antirestordeletedvoicenote / .antirestordeletedvideo / .antirestordeletedchatsticker
    if (cmd === 'antirestordeletedvoicenote' || cmd === 'antirestoredeletedvoicenote') {
      const low = args.toLowerCase();
      if (low === 'restore' || low === 'show') {
        const latestVn = this.deletedMedia.find((m) => m.kind === 'voicenote');
        if (!latestVn) {
          return `🎙️ No deleted voice notes captured yet (${Array.from(this.mediaVault.values()).filter((m) => m.kind === 'voicenote').length} live voice note copies saved in vault).`;
        }
        if (this.sock && this.connectionState === 'connected') {
          await this.sendMediaRecord(wireJid, latestVn, `♻️ *Restored Deleted Voice Note (#${latestVn.id})* from *${latestVn.sender}*`);
          return null;
        }
        return `🎙️ Restored Deleted Voice Note #${latestVn.id} from *${latestVn.sender}* (${latestVn.savedAt}).`;
      }
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antirestordeletedvoicenote');
      this.togglePlugin('antirestordeletedvoicenote', next);
      const savedVns = Array.from(this.mediaVault.values()).filter((m) => m.kind === 'voicenote').length;
      const deletedVns = this.deletedMedia.filter((m) => m.kind === 'voicenote').length;
      return `🎙️ *Anti-Restore Deleted Voice Note* is now *${next ? 'ON' : 'OFF'}*.\n• Saved Voice Note copies: *${savedVns}* · Deleted voice notes captured: *${deletedVns}*\n• Replay latest deleted voice note: \`${p}antirestordeletedvoicenote restore\``;
    }

    if (cmd === 'antirestordeletedvideo' || cmd === 'antirestoredeletedvideo') {
      const low = args.toLowerCase();
      if (low === 'restore' || low === 'show') {
        const latestVid = this.deletedMedia.find((m) => m.kind === 'video');
        if (!latestVid) {
          return `🎬 No deleted videos captured yet (${Array.from(this.mediaVault.values()).filter((m) => m.kind === 'video').length} live video copies saved in vault).`;
        }
        if (this.sock && this.connectionState === 'connected') {
          await this.sendMediaRecord(wireJid, latestVid, `♻️ *Restored Deleted Video (#${latestVid.id})* from *${latestVid.sender}*`);
          return null;
        }
        return `🎬 Restored Deleted Video #${latestVid.id} from *${latestVid.sender}* (${latestVid.savedAt}).`;
      }
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antirestordeletedvideo');
      this.togglePlugin('antirestordeletedvideo', next);
      const savedVids = Array.from(this.mediaVault.values()).filter((m) => m.kind === 'video').length;
      const deletedVids = this.deletedMedia.filter((m) => m.kind === 'video').length;
      return `🎬 *Anti-Restore Deleted Video* is now *${next ? 'ON' : 'OFF'}*.\n• Saved Video copies: *${savedVids}* · Deleted videos captured: *${deletedVids}*\n• Replay latest deleted video: \`${p}antirestordeletedvideo restore\``;
    }

    if (
      cmd === 'antirestordeletedchatsticker' ||
      cmd === 'antirestoredeletedchatsticker' ||
      cmd === 'antirestoredeletedsticker'
    ) {
      const low = args.toLowerCase();
      if (low === 'restore' || low === 'show') {
        const latestSt = this.deletedMedia.find((m) => m.kind === 'sticker');
        if (!latestSt) {
          return `🧩 No deleted stickers captured yet (${Array.from(this.mediaVault.values()).filter((m) => m.kind === 'sticker').length} live sticker copies saved in vault).`;
        }
        if (this.sock && this.connectionState === 'connected') {
          await this.sendMediaRecord(wireJid, latestSt, `♻️ *Restored Deleted Sticker (#${latestSt.id})* from *${latestSt.sender}*`);
          return null;
        }
        return `🧩 Restored Deleted Sticker #${latestSt.id} from *${latestSt.sender}* (${latestSt.savedAt}).`;
      }
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antirestordeletedchatsticker');
      this.togglePlugin('antirestordeletedchatsticker', next);
      const savedSts = Array.from(this.mediaVault.values()).filter((m) => m.kind === 'sticker').length;
      const deletedSts = this.deletedMedia.filter((m) => m.kind === 'sticker').length;
      return `🧩 *Anti-Restore Deleted Chat Sticker* is now *${next ? 'ON' : 'OFF'}*.\n• Saved Sticker copies: *${savedSts}* · Deleted stickers captured: *${deletedSts}*\n• Replay latest deleted sticker: \`${p}antirestordeletedchatsticker restore\``;
    }

    // .antiunblockself
    if (cmd === 'antiunblockself' || cmd === 'antiunblock') {
      const low = args.toLowerCase();
      if (low.startsWith('lock ')) {
        const target = this.normalizeTargetJid(args.slice(5));
        if (!target) return `Usage: \`${p}antiunblockself lock <phone_number>\``;
        this.blockedJids.add(target);
        if (this.sock && this.connectionState === 'connected') {
          await this.sock.updateBlockStatus(target, 'block').catch(() => {});
        }
        this.togglePlugin('antiunblockself', true);
        return `🛡️ *Anti-Unblock Locked:* \`${target}\` is blocked and protected against self/external unblock.`;
      }
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antiunblockself');
      this.togglePlugin('antiunblockself', next);
      return `🛡️ *Anti-Unblock Self Guard (.antiunblockself)* is now *${next ? 'ON' : 'OFF'}*.\n${
        next
          ? `Monitoring *${this.blockedJids.size}* blocked JID(s) via live blocklist events — any unauthorized unblock automatically re-locks and alerts your Self chat.`
          : 'Automatic blocklist re-lock paused.'
      }`;
    }

    if (cmd === 'anticannotblockme') {
      const low = args.toLowerCase();
      this.antiCannotBlockMe = low === 'on' ? true : low === 'off' ? false : !this.antiCannotBlockMe;
      if (this.antiCannotBlockMe) this.togglePlugin('antiunblockself', true);
      this.emitState();
      return `🛡️ *Anti-Cannot-Block-Me Shield* is now *${this.antiCannotBlockMe ? 'ON' : 'OFF'}*.\n• Protects bot owner session state & blocklist lock across ${this.knownChatJids.size} known chat(s).`;
    }

    if (cmd === 'antusercannotblockme' || cmd === 'antiusercannotblockme') {
      const low = args.toLowerCase();
      this.antiUserCannotBlockMe = low === 'on' ? true : low === 'off' ? false : !this.antiUserCannotBlockMe;
      if (this.antiUserCannotBlockMe) this.togglePlugin('antiunblockself', true);
      this.emitState();
      return `🛡️ *Anti-User-Cannot-Block-Me Guard* is now *${this.antiUserCannotBlockMe ? 'ON' : 'OFF'}*.\n• Preserves DM delivery, restores deleted context, and monitors ${this.blockedJids.size} blocked JID(s).`;
    }

    if (cmd === 'antoldchatsync' || cmd === 'antioldchatsync') {
      const low = args.toLowerCase();
      this.oldChatSync = low === 'on' ? true : low === 'off' ? false : !this.oldChatSync;
      if (this.oldChatSync && this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const jid of Object.keys(groups)) this.knownChatJids.add(jid);
        } catch {
          // ignore
        }
      }
      this.lastSyncAt = new Date().toISOString();
      this.emitState();
      return `🔄 *Old Chat Sync (.antoldchatsync)* is now *${this.oldChatSync ? 'ON' : 'OFF'}*.\n• Known Chats: *${this.knownChatJids.size}* · Old History Messages Synced: *${this.syncedOldMessagesCount}*`;
    }

    if (cmd === 'antnewchatsync' || cmd === 'antinewchatsync') {
      const low = args.toLowerCase();
      this.newChatSync = low === 'on' ? true : low === 'off' ? false : !this.newChatSync;
      this.lastSyncAt = new Date().toISOString();
      this.emitState();
      return `⚡ *New Chat Real-Time Sync (.antnewchatsync)* is now *${this.newChatSync ? 'ON' : 'OFF'}*.\n• Live Messages Synced: *${this.syncedNewMessagesCount}* · Active Monitored Buffer: *${this.recentMessages.size}*`;
    }

    if (
      cmd === 'antsyncandrestorallchatold&new' ||
      cmd === 'antsyncandrestoreallchatold&new' ||
      cmd === 'syncallchats'
    ) {
      this.oldChatSync = true;
      this.newChatSync = true;
      this.autoRestoreDeleted = true;
      this.togglePlugin('antiviewdelettext', true);
      if (this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const jid of Object.keys(groups)) this.knownChatJids.add(jid);
        } catch {
          // ignore
        }
      }
      this.lastSyncAt = new Date().toISOString();
      this.emitState();
      return `🔄✨ *All Old & New Chats Synced + Auto-Restore Active!*\n• Chats Tracked: *${this.knownChatJids.size}*\n• Old Messages Synced: *${this.syncedOldMessagesCount}* · New Messages Synced: *${this.syncedNewMessagesCount}*\n• Deleted Texts Captured: *${this.deletedTexts.length}* · Deleted Media: *${this.deletedMedia.length}*\n• Inspect deleted items anytime with \`${p}shoulddeletedtext\`.`;
    }

    if (
      cmd === 'antrestoralldeletedchatandsync' ||
      cmd === 'antirestorealldeletedchatandsync' ||
      cmd === 'restorealldeletedandsync'
    ) {
      this.oldChatSync = true;
      this.newChatSync = true;
      this.autoRestoreDeleted = true;
      this.togglePlugin('antiviewdelettext', true);
      this.togglePlugin('antirestordeletedvoicenote', true);
      this.togglePlugin('antirestordeletedvideo', true);
      this.togglePlugin('antirestordeletedchatsticker', true);
      if (this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const jid of Object.keys(groups)) this.knownChatJids.add(jid);
        } catch {
          // ignore
        }
      }
      this.lastSyncAt = new Date().toISOString();
      this.emitState();
      const recentDeleted = this.deletedTexts
        .slice(0, 5)
        .map((d) => `• *#${d.id}* *${d.sender}*: ${d.text}`)
        .join('\n');
      return `♻️🔄 *Restore All Deleted Chats & Full Sync ENABLED*\n• Old Sync: *ON* (${this.syncedOldMessagesCount}) · New Sync: *ON* (${this.syncedNewMessagesCount})\n• Deleted Texts Captured: *${this.deletedTexts.length}* · Deleted Media Captured: *${this.deletedMedia.length}*\n${
        recentDeleted ? `\n*Latest Restored/Captured Texts:*\n${recentDeleted}` : '\n_All future deleted texts, voice notes, videos & stickers will auto-restore immediately._'
      }`;
    }

    // .antiviewdelettext / .antirestordeletedchat / .shoulddeletedtext / .showdeletedchats / .viewdelettext / .restoredelettext
    if (cmd === 'antiviewdelettext' || cmd === 'antiviewdeletedtext' || cmd === 'antidelete' || cmd === 'ad') {
      const next =
        args.toLowerCase() === 'on'
          ? true
          : args.toLowerCase() === 'off'
          ? false
          : !this.isPluginOn('antiviewdelettext');
      this.togglePlugin('antiviewdelettext', next);
      return `🕵️ *Anti-View-Deleted-Text* is now *${next ? 'ON' : 'OFF'}* · Auto-Restore: *${this.autoRestoreDeleted ? 'ON' : 'OFF'}* (${this.deletedTexts.length} captured · ${this.recentMessages.size} recent messages monitored).`;
    }

    if (cmd === 'antirestordeletedchat' || cmd === 'antirestoredeletedchat') {
      const argLow = args.toLowerCase();
      this.autoRestoreDeleted = argLow === 'on' ? true : argLow === 'off' ? false : !this.autoRestoreDeleted;
      if (this.autoRestoreDeleted && !this.isPluginOn('antiviewdelettext')) {
        this.togglePlugin('antiviewdelettext', true);
      }
      return `♻️ *Anti-Restore Deleted Chat* is now *${this.autoRestoreDeleted ? 'ON' : 'OFF'}*.\n${
        this.autoRestoreDeleted
          ? 'Whenever someone deletes a message in WhatsApp, WASBOT.io will automatically capture and repost it right away.'
          : 'Auto-repost paused (deleted messages are still logged in `.shoulddeletedtext` while Anti-Delete is ON).'
      }`;
    }

    if (
      cmd === 'showdeletedchats' ||
      cmd === 'shoulddeletedtext' ||
      cmd === 'shoulddeletedchats' ||
      cmd === 'showdeleted' ||
      cmd === 'deletedchats' ||
      cmd === 'showdeletedtext' ||
      cmd === 'viewdelettext' ||
      cmd === 'viewdeletedtext' ||
      cmd === 'viewdelete'
    ) {
      if (this.deletedTexts.length === 0) {
        return `🕵️ *Deleted Chats & Texts Vault (${this.recentMessages.size} live messages tracked)*\n• Anti-Delete Capture: *${this.isPluginOn('antiviewdelettext') ? 'ON' : 'OFF'}*\n• Auto-Restore: *${this.autoRestoreDeleted ? 'ON' : 'OFF'}*\nWhen anyone deletes a sent text in a monitored WhatsApp chat, it appears here immediately and auto-restores (or use \`${p}restoredelettext\`).`;
      }
      const list = this.deletedTexts
        .slice(0, 12)
        .map((d) => `*#${d.id}* · *${d.sender}* (${d.deletedAt.slice(11, 19)})\n> ${d.text}`)
        .join('\n\n');
      return `🕵️ *Deleted Chats & Texts (${this.deletedTexts.length} captured)*\n\n${list}\n\nRestore any entry to chat: \`${p}restoredelettext\` or \`${p}restoredelettext <id>\``;
    }

    if (cmd === 'restoredelettext' || cmd === 'restoredeletedtext' || cmd === 'restoredelete') {
      const argLow = args.toLowerCase();
      if (argLow === 'on' || argLow === 'off') {
        this.autoRestoreDeleted = argLow === 'on';
        return `♻️ *Auto-Restore Deleted Texts* switched *${this.autoRestoreDeleted ? 'ON' : 'OFF'}*.`;
      }
      if (this.deletedTexts.length === 0) {
        return `🕵️ No deleted text messages captured yet (${this.recentMessages.size} live messages currently monitored). Try deleting a message in WhatsApp or toggle auto-restore with \`${p}antirestordeletedchat\`.`;
      }
      const targetId = Number(args);
      const record =
        Number.isInteger(targetId) && targetId > 0
          ? this.deletedTexts.find((d) => d.id === targetId)
          : this.deletedTexts[0];
      if (!record) return `Deleted message #${targetId} not found. Check \`${p}shoulddeletedtext\`.`;
      const restoredMsg = `♻️ *Restored Deleted Message (#${record.id})*\n👤 *Sender:* *${record.sender}*\n💬 *Text:* ${record.text}`;
      if (this.sock && this.connectionState === 'connected' && record.chatId && record.chatId !== chatId && !record.chatId.startsWith('console')) {
        await this.sock
          .sendMessage(record.chatId, { text: restoredMsg })
          .then((sent) => this.trackSentMessage(sent?.key?.id))
          .catch(() => {});
      }
      return restoredMsg;
    }

    // Real Baileys Group & Moderation Actions when connected
    if (this.sock && this.connectionState === 'connected') {
      const ctx = this.getQuotedContext(rawMsg);
      const quotedParticipant = ctx?.participant || ctx?.mentionedJid?.[0] || '';

      if (cmd === 'tagall' || cmd === 'tag' || cmd === 'everyone' || cmd === 'hidetag' || cmd === 'ht') {
        if (chatId.endsWith('@g.us')) {
          try {
            const meta = await this.sock.groupMetadata(chatId);
            const mentions = meta.participants.map((pt) => pt.id);
            const notice = args || 'Attention everyone!';
            const body =
              cmd === 'hidetag' || cmd === 'ht'
                ? notice
                : `📣 *${notice}*\n\n${mentions.map((j) => `@${j.split('@')[0]}`).join(' ')}`;
            const sent = await this.sock.sendMessage(chatId, { text: body, mentions });
            this.trackSentMessage(sent?.key?.id);
            return null;
          } catch (err) {
            return `⚠️ Group tag failed: ${err instanceof Error ? err.message : 'Unable to fetch participants'}`;
          }
        }
      }

      if (cmd === 'kick' || cmd === 'remove' || cmd === 'add' || cmd === 'inv' || cmd === 'promote' || cmd === 'admin' || cmd === 'demote' || cmd === 'unadmin') {
        if (chatId.endsWith('@g.us')) {
          const targetJid = this.normalizeTargetJid(args || quotedParticipant);
          if (!targetJid) return `Usage: \`${p}${cmd} <number>\` or reply to a group member's message.`;
          const action: 'add' | 'remove' | 'promote' | 'demote' =
            cmd === 'add' || cmd === 'inv'
              ? 'add'
              : cmd === 'kick' || cmd === 'remove'
              ? 'remove'
              : cmd === 'promote' || cmd === 'admin'
              ? 'promote'
              : 'demote';
          try {
            await this.sock.groupParticipantsUpdate(chatId, [targetJid], action);
            return `✅ Group *${action}* completed for \`${targetJid}\`.`;
          } catch (err) {
            return `⚠️ Group ${action} failed (make sure bot is admin): ${err instanceof Error ? err.message : 'Denied'}`;
          }
        }
      }

      if (cmd === 'mute' || cmd === 'close' || cmd === 'unmute' || cmd === 'open') {
        if (chatId.endsWith('@g.us')) {
          const isMute = cmd === 'mute' || cmd === 'close';
          try {
            await this.sock.groupSettingUpdate(chatId, isMute ? 'announcement' : 'not_announcement');
            return isMute ? '🔒 *Group Muted* (Admins only).' : '🔓 *Group Unmuted* (Open to all members).';
          } catch (err) {
            return `⚠️ Group mute update failed: ${err instanceof Error ? err.message : 'Ensure bot is admin'}`;
          }
        }
      }

      if ((cmd === 'gname' || cmd === 'subject') && args && chatId.endsWith('@g.us')) {
        try {
          await this.sock.groupUpdateSubject(chatId, args);
          return `✏️ *Group Name Updated:* *${args}*`;
        } catch (err) {
          return `⚠️ Group rename failed: ${err instanceof Error ? err.message : 'Ensure bot is admin'}`;
        }
      }

      if ((cmd === 'gdesc' || cmd === 'desc') && args && chatId.endsWith('@g.us')) {
        try {
          await this.sock.groupUpdateDescription(chatId, args);
          return `📝 *Group Description Updated.*`;
        } catch (err) {
          return `⚠️ Description update failed: ${err instanceof Error ? err.message : 'Ensure bot is admin'}`;
        }
      }

      if ((cmd === 'invite' || cmd === 'link') && chatId.endsWith('@g.us')) {
        try {
          const code = await this.sock.groupInviteCode(chatId);
          return `🔗 *Group Invite Link:*\nhttps://chat.whatsapp.com/${code}`;
        } catch (err) {
          return `⚠️ Could not fetch invite link: ${err instanceof Error ? err.message : 'Ensure bot is admin'}`;
        }
      }

      if ((cmd === 'revoke' || cmd === 'resetlink') && chatId.endsWith('@g.us')) {
        try {
          const code = await this.sock.groupRevokeInvite(chatId);
          return `♻️ *Group Link Reset:*\nhttps://chat.whatsapp.com/${code}`;
        } catch (err) {
          return `⚠️ Could not reset invite link: ${err instanceof Error ? err.message : 'Ensure bot is admin'}`;
        }
      }

      if (cmd === 'ison' || cmd === 'check') {
        const targetJid = this.normalizeTargetJid(args);
        if (!targetJid) return `Usage: \`${p}ison 2348012345678\``;
        try {
          const results = await this.sock.onWhatsApp(targetJid);
          const hit = results?.[0];
          return hit?.exists
            ? `✅ *Registered on WhatsApp:* \`${hit.jid}\``
            : `❌ Number \`${args}\` is not registered on WhatsApp.`;
        } catch (err) {
          return `⚠️ Lookup failed: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }

      if ((cmd === 'poll' || cmd === 'vote') && args.includes('|')) {
        const parts = args.split('|').map((s) => s.trim()).filter(Boolean);
        if (parts.length >= 3) {
          try {
            const [name, ...values] = parts;
            const sent = await this.sock.sendMessage(chatId, {
              poll: { name, values: values.slice(0, 12), selectableCount: 1 },
            });
            this.trackSentMessage(sent?.key?.id);
            return null;
          } catch {
            // Fall back to text poll in levanterCommands
          }
        }
      }

      if (
        cmd === 'sticker' ||
        cmd === 's' ||
        cmd === 's2' ||
        cmd === 'st' ||
        cmd === 'take' ||
        cmd === 'steal'
      ) {
        const [packPart, authorPart] = args.split('|').map((part) => part.trim());
        const packName = packPart || 'WASBOT.io';
        const authorName = authorPart || this.botMemory.ownerName || 'WASBOT';

        let sourceBuf: Buffer | null = null;
        let sourceKind: 'image' | 'video' | 'sticker' | null = null;

        // 1) Check already-cached media vault for the replied message
        if (ctx?.stanzaId) {
          const inFlightMedia = this.pendingMediaTasks.get(ctx.stanzaId);
          if (inFlightMedia) {
            await Promise.race([inFlightMedia, new Promise((r) => setTimeout(r, 4500))]);
          }
        }
        if (ctx?.stanzaId && this.mediaVault.has(ctx.stanzaId)) {
          const cached = this.mediaVault.get(ctx.stanzaId)!;
          if (cached.kind === 'image' || cached.kind === 'video' || cached.kind === 'sticker') {
            sourceBuf = cached.buffer;
            sourceKind = cached.kind;
          }
        }

        // 2) Check full raw incoming WAMessage for the replied message
        if (!sourceBuf && ctx?.stanzaId && this.rawMessagesById.has(ctx.stanzaId)) {
          const cachedRaw = this.rawMessagesById.get(ctx.stanzaId)!;
          const rawDetails = this.extractMediaDetails(cachedRaw.message as Record<string, unknown>);
          if (rawDetails && (rawDetails.kind === 'image' || rawDetails.kind === 'video' || rawDetails.kind === 'sticker')) {
            sourceBuf = await this.downloadMediaBufferSafe(cachedRaw, rawDetails);
            sourceKind = rawDetails.kind;
          }
        }

        // 3) Check direct quotedMessage payload
        if (!sourceBuf && ctx?.quotedMessage) {
          const quotedDetails = this.extractMediaDetails(ctx.quotedMessage);
          if (
            quotedDetails &&
            (quotedDetails.kind === 'image' || quotedDetails.kind === 'video' || quotedDetails.kind === 'sticker')
          ) {
            const fake = {
              key: {
                remoteJid: wireJid,
                id: ctx.stanzaId || `${Date.now()}`,
                fromMe: false,
                ...(ctx.participant ? { participant: ctx.participant } : {}),
              },
              message: ctx.quotedMessage,
            } as WAMessage;
            sourceBuf = await this.downloadMediaBufferSafe(fake, quotedDetails);
            sourceKind = quotedDetails.kind;
          }
        }

        // 4) Check if .sticker was sent directly as a caption on an image or video
        if (!sourceBuf && rawMsg?.message) {
          const selfDetails = this.extractMediaDetails(rawMsg.message as Record<string, unknown>);
          if (selfDetails && (selfDetails.kind === 'image' || selfDetails.kind === 'video' || selfDetails.kind === 'sticker')) {
            sourceBuf = await this.downloadMediaBufferSafe(rawMsg, selfDetails);
            sourceKind = selfDetails.kind;
          }
        }

        if (!sourceBuf || !sourceKind) {
          return `🎨 *Sticker Maker*\nReply to a photo, short video/GIF, or sticker with \`${p}sticker\` (or send a photo with \`${p}sticker\` as the caption).\n• Custom pack name: \`${p}sticker PackName | Author\``;
        }

        try {
          const webpSticker = await convertToWhatsAppSticker(sourceBuf, sourceKind, packName, authorName);
          let sent: WAMessage | undefined;
          try {
            sent = await this.sock.sendMessage(
              wireJid,
              { sticker: webpSticker },
              rawMsg ? { quoted: rawMsg } : undefined
            );
          } catch {
            sent = await this.sock.sendMessage(wireJid, { sticker: webpSticker });
          }
          this.trackSentMessage(sent?.key?.id, sent?.key, wireJid, sent);
          this.pushLog('out', 'WASBOT.io', `Sent ${sourceKind} sticker (${Math.round(webpSticker.length / 1024)}KB WebP · ${packName})`);
          return null;
        } catch (err) {
          const msgErr = err instanceof Error ? err.message : 'Conversion failed';
          this.pushLog('system', 'Sticker', `Sticker conversion failed: ${msgErr}`);
          return `⚠️ Could not create sticker: ${msgErr}`;
        }
      }
    }

    // Real Music & Audio Downloader (.play <song>, .song, .music, .mp3, .ytmp3)
    if (
      cmd === 'play' ||
      cmd === 'song' ||
      cmd === 'music' ||
      cmd === 'mp3' ||
      cmd === 'yta' ||
      cmd === 'ytmp3'
    ) {
      const targetArg = args.trim();
      const firstWordArg = targetArg.split(/\s+/)[0]?.toLowerCase() || '';
      const isGameLaunch =
        cmd === 'play' &&
        targetArg &&
        GAMES_CATALOG.some(
          (g) => g.slug === firstWordArg || g.title.toLowerCase() === targetArg.toLowerCase() || g.engine === firstWordArg
        );

      if (!isGameLaunch) {
        const queryOrUrl = targetArg || this.chatAdapterMemory.get(chatId)?.lastUrl || '';
        if (!queryOrUrl) {
          return `🎵 *Music Downloader*\nSend \`${p}play <song name or link>\` (e.g. \`${p}play Burna Boy Last Last\` or \`${p}play <TikTok link>\`).`;
        }
        return this.runTrackedTask(
          chatId,
          wireJid,
          rawMsg,
          meta,
          `Download audio (${queryOrUrl.slice(0, 32)})`,
          ['Searching track & mirrors', 'Downloading & converting MP3', 'Delivering audio file'],
          async (advance) => {
            const outcome = await downloadMusicFromUrlOrQuery(queryOrUrl);
            if (outcome.kind === 'audio') {
              await advance(1, `Converting "${outcome.title.slice(0, 36)}"`);
              const infoLine = `🎵 *${outcome.title}*${outcome.artist ? ` — ${outcome.artist}` : ''}\n🎧 Source: *${outcome.sourceName}* (${Math.max(1, Math.round(outcome.buffer.length / 1024))} KB)${
                outcome.youtubeUrl ? `\n🔗 ${outcome.youtubeUrl}` : outcome.sourceUrl ? `\n🔗 ${outcome.sourceUrl}` : ''
              }`;
              if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
                await advance(2, 'Uploading audio to WhatsApp');
                try {
                  const sentAudio = await this.sock.sendMessage(
                    wireJid,
                    {
                      audio: outcome.buffer,
                      mimetype: outcome.mimetype,
                      fileName: `${outcome.title.replace(/[^\w\s-]/g, '').slice(0, 40) || 'song'}.mp3`,
                      ptt: false,
                    },
                    rawMsg ? { quoted: rawMsg } : undefined
                  );
                  this.trackSentMessage(sentAudio?.key?.id, sentAudio?.key, wireJid, sentAudio);
                  return { result: infoLine };
                } catch (err) {
                  return {
                    result: `${infoLine}\n_(Audio upload skipped: ${err instanceof Error ? err.message : 'Error'})_`,
                  };
                }
              }
              return {
                result: `${infoLine}\n✅ Audio ready (${Math.max(1, Math.round(outcome.buffer.length / 1024))} KB ${outcome.mimetype}).`,
              };
            }
            if (outcome.kind === 'links') {
              const linkList = outcome.links.map((l) => `• *${l.label}:* ${l.url}`).join('\n');
              return {
                result: `🎵 *${outcome.title}*\n${outcome.summary}${linkList ? `\n\n${linkList}` : ''}`,
              };
            }
            return { result: `🎵 *${outcome.title}* ready.` };
          }
        );
      }
    }

    // Real Video & Link Media Downloader (.video, .mp4, .tiktok, .tt, .ig, .instagram, .ytmp4, .dl, .download, .media)
    if (
      cmd === 'video' ||
      cmd === 'mp4' ||
      cmd === 'ytv' ||
      cmd === 'ytmp4' ||
      cmd === 'tiktok' ||
      cmd === 'tt' ||
      cmd === 'ig' ||
      cmd === 'instagram' ||
      cmd === 'fb' ||
      cmd === 'twitter' ||
      cmd === 'x' ||
      cmd === 'dl' ||
      cmd === 'download' ||
      cmd === 'media'
    ) {
      const targetArg = args.trim() || this.chatAdapterMemory.get(chatId)?.lastUrl || '';
      if (!targetArg) {
        return `🎬 *Video & Media Downloader*\nSend \`${p}video <topic or TikTok/MP4 link>\` or \`${p}dl <any media link>\`.`;
      }
      return this.runTrackedTask(
        chatId,
        wireJid,
        rawMsg,
        meta,
        `Download video (${targetArg.slice(0, 32)})`,
        ['Finding video stream', 'Downloading & optimizing MP4', 'Sending video to chat'],
        async (advance) => {
          const outcome = await downloadVideoFromUrlOrQuery(targetArg);
          if (outcome.kind === 'video') {
            await advance(1, `Downloaded ${Math.max(1, Math.round(outcome.buffer.length / 1024))} KB (${outcome.sourceName})`);
            const cap = outcome.caption || `🎬 *${outcome.title}* (${outcome.sourceName})`;
            if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
              await advance(2, 'Uploading video to WhatsApp');
              try {
                const videoPayload = {
                  video: outcome.buffer,
                  mimetype: outcome.mimetype,
                  gifPlayback: false,
                  caption: cap,
                  ...(outcome.jpegThumbnail ? { jpegThumbnail: outcome.jpegThumbnail } : {}),
                  ...(outcome.width ? { width: outcome.width } : {}),
                  ...(outcome.height ? { height: outcome.height } : {}),
                  ...(outcome.seconds ? { seconds: outcome.seconds } : {}),
                };
                const sentVid = await this.sock.sendMessage(
                  wireJid,
                  videoPayload,
                  rawMsg ? { quoted: rawMsg } : undefined
                );
                this.trackSentMessage(sentVid?.key?.id, sentVid?.key, wireJid, sentVid);
                return { result: null, markMediaDone: true };
              } catch (err) {
                return {
                  result: `${cap}\n_(Video upload failed: ${err instanceof Error ? err.message : 'Error'})_`,
                };
              }
            }
            return {
              result: `${cap}\n✅ Video ready (${Math.max(1, Math.round(outcome.buffer.length / 1024))} KB ${outcome.mimetype}).`,
            };
          }
          if (outcome.kind === 'audio') {
            if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
              await advance(2, 'Uploading audio to WhatsApp');
              const sentAud = await this.sock.sendMessage(
                wireJid,
                { audio: outcome.buffer, mimetype: outcome.mimetype, ptt: false },
                rawMsg ? { quoted: rawMsg } : undefined
              );
              this.trackSentMessage(sentAud?.key?.id, sentAud?.key, wireJid, sentAud);
            }
            return {
              result: `🎵 *${outcome.title}* (${outcome.sourceName}, ${Math.max(1, Math.round(outcome.buffer.length / 1024))} KB)`,
            };
          }
          if (outcome.kind === 'image') {
            if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
              await advance(2, 'Uploading image to WhatsApp');
              const sentImg = await this.sock.sendMessage(
                wireJid,
                { image: outcome.buffer, caption: outcome.title },
                rawMsg ? { quoted: rawMsg } : undefined
              );
              this.trackSentMessage(sentImg?.key?.id, sentImg?.key, wireJid, sentImg);
              return { result: null, markMediaDone: true };
            }
            return {
              result: `🖼️ *${outcome.title}* (${Math.max(1, Math.round(outcome.buffer.length / 1024))} KB)`,
            };
          }
          const linkList = outcome.links.map((l) => `• *${l.label}:* ${l.url}`).join('\n');
          return {
            result: `🎬 *${outcome.title}*\n${outcome.summary}${linkList ? `\n\n${linkList}` : ''}`,
          };
        }
      );
    }

    // Smart Browser Media & Task Router: handle .Example.com use (example) and (example) to do X, or media links directly!
    if (cmd === 'browse' || cmd === 'open' || cmd === 'url' || cmd === 'web') {
      const linkUrls = extractUrlsFromText(args);
      const primaryUrl = linkUrls[0];
      if (primaryUrl) {
        if (/tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com|\.(?:mp4|mov|webm)(?:\?|$)/i.test(primaryUrl)) {
          return this.processIncomingText(chatId, `${p}dl ${primaryUrl}`, senderName, senderId, forceAiFallback, rawMsg, true, meta, wireJid);
        }
        if (/\.(?:mp3|m4a|ogg|wav)(?:\?|$)/i.test(primaryUrl)) {
          return this.processIncomingText(chatId, `${p}play ${primaryUrl}`, senderName, senderId, forceAiFallback, rawMsg, true, meta, wireJid);
        }
        const bareDomainOrPath = primaryUrl.replace(/^https?:\/\//i, '');
        const escFull = primaryUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const escBare = bareDomainOrPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const focus = args
          .replace(new RegExp(escFull, 'i'), ' ')
          .replace(new RegExp(escBare, 'i'), ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return this.runTrackedTask(
          chatId,
          wireJid,
          rawMsg,
          meta,
          `Browse ${bareDomainOrPath.slice(0, 36)}`,
          ['Parsing URL & task inputs', 'Fetching site, forms & sub-pages', 'Completing task & formatting report'],
          async (advance) => {
            await advance(1, `Reading ${bareDomainOrPath.slice(0, 40)}`);
            const pageReply = await openAnyLink(primaryUrl, focus);
            await advance(2, 'Task output ready');
            return { result: pageReply };
          }
        );
      }
    }

    if (cmd === 'trt' || cmd === 'tr' || cmd === 't' || cmd === 'translate') {
      if (!this.isPluginOn('trt')) return 'Translator plugin is currently disabled.';
      const firstSpace = args.indexOf(' ');
      if (firstSpace === -1) return `Usage: \`${p}t spanish Hello world\``;
      const lang = args.slice(0, firstSpace);
      const body = args.slice(firstSpace + 1);
      try {
        return await translateWithGemini(body, lang);
      } catch (err) {
        return `Translation error: ${err instanceof Error ? err.message : 'Request failed'}`;
      }
    }

    if (cmd === 'antilink' || cmd === 'al') {
      const next = args.toLowerCase() === 'on' ? true : args.toLowerCase() === 'off' ? false : !this.isPluginOn('antilink');
      this.togglePlugin('antilink', next);
      return `🛡️ *Anti-Link Guard* is now *${next ? 'ON' : 'OFF'}*.`;
    }

    if (cmd === 'vars' || cmd === 'env' || cmd === 'config') {
      return `⚙️ *WASBOT.io Config*
PREFIX=${this.prefix}
MODE=${this.botMode} (${this.botMode === 'private' ? 'Owner-Only' : 'Public'})
GEMINI_AUTO_REPLY=${this.geminiAutoReply}
ANTIVV=${this.isPluginOn('antivv')}
ANTIVV_VOICENOTE=${this.isPluginOn('antivvoicenote')}
ANTIVV_VIDEO=${this.isPluginOn('antivvideo')}
AUTO_SAVE_MEDIA_COPIES=${this.autoSaveCopiesToSelf}
ANTIDELETE_TEXT=${this.isPluginOn('antiviewdelettext')}
AUTO_RESTORE_DELETED_TEXT=${this.autoRestoreDeleted}
RESTORE_DELETED_VOICENOTE=${this.isPluginOn('antirestordeletedvoicenote')}
RESTORE_DELETED_VIDEO=${this.isPluginOn('antirestordeletedvideo')}
RESTORE_DELETED_STICKER=${this.isPluginOn('antirestordeletedchatsticker')}
ANTI_UNBLOCK_SELF=${this.isPluginOn('antiunblockself')}
SAVED_MEDIA_VAULT=${this.mediaVault.size}
CAPABILITIES=${ALL_CAPABILITIES.length}
GAMES=${GAMES_CATALOG.length}`;
    }

    if (this.isPluginOn('games')) {
      const hadGameBeforeCmd = hasActiveChatGame(chatId);
      const gameReply = handleChatGameCommand(chatId, cmd, args, p, senderId, senderName);
      if (gameReply) {
        const NON_BOARD_GAME_CMDS = new Set([
          'games',
          'gamelist',
          'arcade',
          'players',
          'scores',
          'lb',
          'setgametimer',
          'gametimer',
          'offgametimer',
          'gametimeroff',
          'ongametimer',
          'gametimeron',
          'setcountdown',
          'countdown',
          'offcountdown',
          'countdownoff',
          'oncountdown',
          'countdownon',
        ]);
        if (meta && !NON_BOARD_GAME_CMDS.has(cmd)) {
          const isActiveNow = hasActiveChatGame(chatId);
          const isValidStop = (cmd === 'stop' || cmd === 'quit') && hadGameBeforeCmd && !isActiveNow;
          const isValidGameAction =
            (hadGameBeforeCmd &&
              (cmd === 'enter' ||
                cmd === 'join' ||
                cmd === 'go' ||
                cmd === 'begin' ||
                cmd === 'move' ||
                cmd === 'wcg' ||
                cmd === 'guess' ||
                cmd === 'board' ||
                cmd === 'showboard')) ||
            (isActiveNow &&
              !gameReply.startsWith('Usage:') &&
              !gameReply.includes('not found.') &&
              !gameReply.startsWith('Specify a game') &&
              !gameReply.startsWith('🎮 *Start Any') &&
              !gameReply.startsWith('👥 *Unlimited Multiplayer Mode'));
          if (isValidStop || isValidGameAction) {
            meta.isGameTurn = true;
          }
        }
        return gameReply;
      }
    }

    if ((cmd in AI_ROLE_MAP || cmd === 'tts' || cmd === 'say') && !this.isPluginOn('gemini')) {
      return 'Gemini plugin is currently disabled.';
    }

    if (cmd === 'addcmd' || cmd === 'newcmd') {
      const pipeIdx = args.indexOf('|');
      if (pipeIdx === -1) {
        return `Usage: \`${p}addcmd <trigger> | <reply or ai:prompt>\`\nExample: \`${p}addcmd rules | Welcome {user}! Keep it respectful.\`\nAI Example: \`${p}addcmd pitch | ai:Write a short 2-line pitch for {args}\``;
      }
      const rawTrig = args.slice(0, pipeIdx).trim();
      const rawBody = args.slice(pipeIdx + 1).trim();
      const isAi = /^ai:/i.test(rawBody);
      const cleanBody = isAi ? rawBody.slice(3).trim() : rawBody;
      try {
        const updated = this.addCustomCommand({
          trigger: rawTrig,
          response: cleanBody,
          mode: isAi ? 'ai' : 'static',
          createdBy: senderName,
        });
        const cleanTrigger = rawTrig.replace(/^[.!/#]+/, '').toLowerCase();
        return `✅ *Custom Command Saved:* \`${p}${cleanTrigger}\` (${isAi ? 'Gemini AI' : 'Text'} · ${updated.length} total)\nRun it anytime with \`${p}${cleanTrigger}\` or \`${cleanTrigger}\`.`;
      } catch (err) {
        return `⚠️ ${err instanceof Error ? err.message : 'Unable to save custom command.'}`;
      }
    }

    if (cmd === 'delcmd' || cmd === 'removecmd') {
      if (!args) return `Usage: \`${p}delcmd <trigger>\``;
      const res = this.deleteCustomCommand(args);
      const cleanTrigger = args.trim().replace(/^[.!/#]+/, '').toLowerCase();
      return res.removed
        ? `🗑️ Deleted custom command \`${p}${cleanTrigger}\`.`
        : `Custom command \`${cleanTrigger}\` not found. Check \`${p}mycmds\`.`;
    }

    if (cmd === 'mycmds' || cmd === 'customcmds') {
      const customList = listCustomCommands();
      if (customList.length === 0) {
        return `🧩 *No Custom Commands Yet*\nCreate one with \`${p}addcmd rules | Welcome {user}!\` or from the Overview dashboard.`;
      }
      const lines = customList
        .slice(0, 25)
        .map((c) => `• \`${p}${c.trigger}\` (${c.mode === 'ai' ? 'Gemini AI' : 'Reply'}) — _${c.description}_`)
        .join('\n');
      return `🧩 *Custom Commands (${customList.length})*\n\n${lines}`;
    }

    const customCmd = listCustomCommands().find((c) => c.trigger === cmd);
    if (customCmd) {
      const rendered = customCmd.response
        .replace(/\{user\}/gi, senderName)
        .replace(/\{args\}/gi, args || '')
        .replace(/\{date\}/gi, new Date().toLocaleDateString());
      if (customCmd.mode === 'ai') {
        if (!this.isPluginOn('gemini')) {
          return 'Gemini AI plugin is currently disabled.';
        }
        try {
          const aiRes = await askGemini(rendered, {
            systemInstruction: this.geminiSystemPrompt,
          });
          return aiRes.text;
        } catch (err) {
          return `Custom AI command error: ${err instanceof Error ? err.message : 'Request failed'}`;
        }
      }
      return rendered;
    }

    const extendedReply = await handleExtendedLevanterCommand(
      chatId,
      cmd,
      args,
      p,
      this.geminiSystemPrompt
    );
    if (extendedReply !== null) {
      return extendedReply;
    }

    if (!resolvedTypo) {
      const smartCompound = resolveSmartRandomCommand(cmd, args, hasActiveChatGame(chatId));
      if (smartCompound && smartCompound.cmd !== cmd) {
        return this.processIncomingText(
          chatId,
          `${p}${smartCompound.cmd}${smartCompound.args ? ` ${smartCompound.args}` : ''}`,
          senderName,
          senderId,
          forceAiFallback,
          rawMsg,
          true,
          meta,
          wireJid
        );
      }

      const closest = findClosestCommand(cmd);
      if (closest && closest !== cmd) {
        return this.processIncomingText(
          chatId,
          `${p}${closest}${args ? ` ${args}` : ''}`,
          senderName,
          senderId,
          forceAiFallback,
          rawMsg,
          true,
          meta,
          wireJid
        );
      }
    }

    // Universal Random Command Execution: offer optional details on open-ended empty commands, or fulfill immediately!
    if (
      !resolvedTypo &&
      !args &&
      /^(find|search|buy|shop|plan|book|write|make|build|compare|design|check|suggest|recommend)/i.test(cmd)
    ) {
      const readableTopic = cmd
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/^(find|search|buy|shop|plan|book|write|make|build|compare|design|check|suggest|recommend)/i, '$1 ')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      this.pendingDetailByChat.set(chatId, {
        cmd: /^(find|search|buy|shop|compare|check|suggest|recommend)/i.test(cmd) ? 'search' : cmd,
        baseArgs: readableTopic,
        defaultArgs: readableTopic,
        question: `🌐 *Understood:* _"${readableTopic}"_\nWant to share any extra details *(optional)* — like location, budget, style, or links?\n_Reply with details, or send *skip* to run immediately._`,
        expiresAt: Date.now() + 5 * 60_000,
      });
      return this.pendingDetailByChat.get(chatId)!.question;
    }

    return this.runTrackedTask(
      chatId,
      wireJid,
      rawMsg,
      meta,
      `Process ${p}${cmd}`,
      ['Analyzing request & context', 'Generating response'],
      async (advance) => {
        await advance(1, 'Preparing final answer');
        const out = await this.executeDynamicCommand(cmd, args, senderName, p);
        return { result: out };
      }
    );
  }

  private async executeDynamicCommand(
    cmd: string,
    args: string,
    senderName: string,
    prefix: string
  ): Promise<string> {
    if (this.isPluginOn('gemini') && !isOfflineModeForced()) {
      try {
        const prompt = `A user named ${senderName} ran the WhatsApp bot command "${prefix}${cmd}"${
          args ? ` with arguments: "${args}"` : ''
        }. Fulfill or execute this command directly in a crisp, helpful WhatsApp-formatted reply (use *bold* for headings and clean bullets). Do NOT say the command is unrecognized—treat "${cmd}" as a real instant command and produce its useful output right away.`;
        const res = await askGemini(prompt, {
          systemInstruction: this.geminiSystemPrompt,
          timeoutMs: 9000,
        });
        return res.text;
      } catch {
        // Fall through to deterministic instant utility fallback
      }
    }

    return smartOfflineAnswer(args || cmd.replace(/[_-]+/g, ' '), {
      senderName,
      cmdName: cmd,
      systemInstruction: this.geminiSystemPrompt,
    });
  }

  private parseJidsFromArgs(raw: string): string[] {
    if (!raw) return [];
    const tokens = raw.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
    const results: string[] = [];
    for (const token of tokens) {
      if (token.includes('@')) {
        results.push(this.safeNormalizeJid(token));
      } else {
        const digits = token.replace(/^\+/, '').replace(/\D/g, '');
        if (digits.length >= 7 && digits.length <= 15) {
          results.push(`${digits}@s.whatsapp.net`);
        }
      }
    }
    return Array.from(new Set(results));
  }

  private formatAntiVvStatus(): string {
    const s = this.antivvConfig;
    const modeLabel =
      s.mode === 'forward'
        ? [s.dest, s.scope].filter(Boolean).join(' ')
        : s.mode;
    return `🛡️ *Anti-VV Status*\n• *Mode:* \`${modeLabel}\`\n• *Only:* ${s.only.join(', ') || '-'}\n• *Ignore:* ${s.ignore.join(', ') || '-'}`;
  }

  private saveAntiVvConfigToDisk(): void {
    try {
      const cfgPath = path.join(this.mediaDir, 'antivv-config.json');
      fs.writeFileSync(cfgPath, JSON.stringify(this.antivvConfig, null, 2), 'utf-8');
    } catch {
      // Non-fatal
    }
  }

  private hydrateAntiVvConfigFromDisk(): void {
    try {
      const cfgPath = path.join(this.mediaDir, 'antivv-config.json');
      if (!fs.existsSync(cfgPath)) return;
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<typeof this.antivvConfig>;
      if (parsed && (parsed.mode === 'off' || parsed.mode === 'vv' || parsed.mode === 'forward')) {
        this.antivvConfig = {
          mode: parsed.mode,
          dest: typeof parsed.dest === 'string' && parsed.dest ? parsed.dest : 'p',
          scope:
            parsed.scope === 'pm' ||
            parsed.scope === 'gm' ||
            parsed.scope === 'no-pm' ||
            parsed.scope === 'no-gm'
              ? parsed.scope
              : null,
          only: Array.isArray(parsed.only) ? parsed.only.filter((x): x is string => typeof x === 'string') : [],
          ignore: Array.isArray(parsed.ignore) ? parsed.ignore.filter((x): x is string => typeof x === 'string') : [],
        };
      }
    } catch {
      // Ignore corrupt config on boot
    }
  }

  public getVvDiagnostics(): {
    mode: string | null;
    companionMode: CompanionMode;
    linkedPlatform: string | null;
    connectionState: ConnectionState;
    antivvConfig: {
      mode: 'off' | 'vv' | 'forward';
      dest: string;
      scope: 'pm' | 'gm' | 'no-pm' | 'no-gm' | null;
      only: string[];
      ignore: string[];
    };
    mediaVaultSize: number;
    savedViewOnceCount: number;
    unavailableViewOnceCount: number;
    lastVvDiagnostic: string | null;
    logs: Array<{ time: string; event: string; detail: string }>;
  } {
    return {
      mode: this.mode,
      companionMode: this.companionMode,
      linkedPlatform: this.getLinkedPlatform(),
      connectionState: this.connectionState,
      antivvConfig: this.antivvConfig,
      mediaVaultSize: this.mediaVault.size,
      savedViewOnceCount: this.savedViewOnceCount,
      unavailableViewOnceCount: this.unavailableViewOnceIds.size,
      lastVvDiagnostic: this.lastVvDiagnostic,
      logs: this.vvDiagLogs,
    };
  }

  private recordVvDiag(event: string, detail: string): void {
    const entry = { time: new Date().toISOString(), event, detail };
    this.vvDiagLogs.unshift(entry);
    if (this.vvDiagLogs.length > 25) this.vvDiagLogs.length = 25;
    console.log(`[VV-DIAG] ${event}: ${detail}`);
  }

  private saveBotMemoryToDisk(): void {
    try {
      const memPath = path.join(this.mediaDir, 'bot-memory.json');
      fs.writeFileSync(memPath, JSON.stringify(this.botMemory, null, 2), 'utf-8');
    } catch {
      // Non-fatal
    }
  }

  private hydrateBotMemoryFromDisk(): void {
    try {
      const memPath = path.join(this.mediaDir, 'bot-memory.json');
      if (!fs.existsSync(memPath)) return;
      const parsed = JSON.parse(fs.readFileSync(memPath, 'utf-8')) as Partial<typeof this.botMemory>;
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.ownerName === 'string' && parsed.ownerName.trim()) {
          this.botMemory.ownerName = parsed.ownerName.trim();
        }
        if (typeof parsed.botName === 'string' && parsed.botName.trim()) {
          this.botMemory.botName = parsed.botName.trim();
        }
        if (Array.isArray(parsed.notes)) {
          this.botMemory.notes = parsed.notes.filter((n): n is string => typeof n === 'string').slice(-30);
        }
        if (parsed.learned && typeof parsed.learned === 'object' && !Array.isArray(parsed.learned)) {
          const cleanLearned: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed.learned)) {
            if (typeof v === 'string') cleanLearned[k.toLowerCase()] = v;
          }
          this.botMemory.learned = cleanLearned;
        }
        if (parsed.users && typeof parsed.users === 'object' && !Array.isArray(parsed.users)) {
          this.botMemory.users = parsed.users;
        }
      }
    } catch {
      // Ignore corrupt memory file
    }
  }

  private getDisplayOwnerName(fallbackName: string): string {
    if (this.botMemory.ownerName) return this.botMemory.ownerName;
    if (fallbackName && fallbackName !== 'WhatsApp Device' && fallbackName !== 'Owner') {
      return fallbackName;
    }
    return 'Boss';
  }

  private async handleBotBuddyChat(
    chatId: string,
    wireJid: string,
    rawArgs: string,
    senderName: string,
    senderId: string,
    rawMsg?: WAMessage,
    meta?: { isGameTurn?: boolean }
  ): Promise<string | null> {
    const prompt = rawArgs.trim();
    const p = this.prefix;
    const owner = this.getDisplayOwnerName(senderName);
    const botName = this.botMemory.botName || 'WASBOT';

    if (!prompt) {
      return `Hey ${owner}! ${botName} is right here — talk to me or tell me what you want me to do. (Use \`${p}m\` anytime you want Gemini AI!)`;
    }

    const low = prompt.toLowerCase();

    // 1. Personal memory: name setting ("call me miracle", "my name is miracle", "i am miracle")
    const callMeMatch = prompt.match(
      /^(?:please\s+)?(?:call\s+me|my\s+name\s+is|change\s+my\s+name\s+to|set\s+my\s+name\s+to|i\s*am|i'm)\s+([a-zA-Z0-9 _'.-]{2,28})[.!?]*$/i
    );
    if (callMeMatch && !/^(?:bored|tired|happy|sad|hungry|fine|good|okay|ok|here|back|busy|angry|stressed|sick)$/i.test(callMeMatch[1].trim())) {
      const chosen = callMeMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
      this.botMemory.ownerName = chosen;
      this.saveBotMemoryToDisk();
      return `Got it, ${chosen}! I'll call you ${chosen} from now on. What's up?`;
    }

    const botRenameMatch = prompt.match(
      /^(?:your\s+name\s+is|i(?:'ll|\s+will)?\s+call\s+you|rename\s+yourself\s+to|set\s+your\s+name\s+to)\s+([a-zA-Z0-9 _'-]{2,24})[.!?]*$/i
    );
    if (botRenameMatch) {
      const nextBotName = botRenameMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
      this.botMemory.botName = nextBotName;
      this.saveBotMemoryToDisk();
      return `Nice! You can call me ${nextBotName} now, ${owner}.`;
    }

    // Memory notes: remember / recall / forget
    const rememberMatch = prompt.match(/^remember\s+(?:that\s+)?(.+)$/i);
    if (rememberMatch) {
      const fact = rememberMatch[1].trim();
      this.botMemory.notes = [...this.botMemory.notes, fact].slice(-30);
      this.saveBotMemoryToDisk();
      return `Locked in, ${owner}! I'll remember: "${fact}"`;
    }
    if (/\b(what\s+do\s+you\s+remember|my\s+memories|show\s+memories|what\s+did\s+i\s+tell\s+you)\b/i.test(low)) {
      if (this.botMemory.notes.length === 0) {
        return `Nothing saved in my memory yet, ${owner}. Tell me \`${p}b remember <anything>\` and I'll keep it for you!`;
      }
      return `Here's what I remember for you, ${owner}:\n${this.botMemory.notes.map((n, i) => `${i + 1}. ${n}`).join('\n')}`;
    }

    // 2. Live bot self-diagnostics & status questions (e.g. "why is .vv not working", "are you online")
    if (/\b(\.?vv|view\s*once|antivv)\b/i.test(low) && /\b(why|not\s*working|broken|issue|error|problem|status|check|help)\b/i.test(low)) {
      const cfg = this.antivvConfig;
      const linkedPlatform = this.getLinkedPlatform() || 'unknown';
      const lastDiag = this.vvDiagLogs[0]
        ? `${this.vvDiagLogs[0].event} (${this.vvDiagLogs[0].detail})`
        : this.lastVvDiagnostic || 'No View-Once received yet this session';
      return `Here's my live View-Once check, ${owner}:\n• *Linked Profile:* \`${this.getCompanionLabel(this.companionMode)}\` (platform: \`${linkedPlatform}\`)\n• *Anti-VV Mode:* \`${cfg.mode}\` → \`${cfg.dest}\`${cfg.scope ? ` (${cfg.scope})` : ''}\n• *Unlocked so far:* ${this.savedViewOnceCount} · *Vault:* ${this.mediaVault.size} items\n• *Blocked by WhatsApp (no key):* ${this.unavailableViewOnceIds.size}\n• *Last trace:* ${lastDiag}\n\nTip: Run \`${p}vvdiag\` for the full trace, or reply to a fresh View-Once with \`${p}vv\` (or \`${p}vv2\` for DM).`;
    }

    if (/\b(what'?s\s+my\s+name|who\s+am\s+i|do\s+you\s+know\s+my\s+name)\b/i.test(low)) {
      return this.botMemory.ownerName
        ? `You're ${this.botMemory.ownerName}, of course!`
        : `I haven't got your nickname yet — just say \`${p}b call me <your name>\` and I won't forget it.`;
    }

    if (/\b(who\s+are\s+you|what'?s\s+your\s+name|introduce\s+yourself)\b/i.test(low)) {
      return `I'm ${botName}, your personal WhatsApp bot, ${owner}! Chat with me anytime using \`${p}b\`, or use \`${p}m\` when you want Gemini AI.`;
    }

    // 3. Direct bot task triggers inside `.b`
    if (/^(?:give\s+me\s+|send\s+me\s+|get\s+|show\s+|export\s+)?(?:my\s+)?session(?:\s*id)?$/i.test(low)) {
      return this.processIncomingText(chatId, `${p}session`, owner, senderId, false, rawMsg, true, meta, wireJid);
    }
    if (/^(?:make|turn|convert)\s+(?:this\s+)?(?:into\s+)?(?:a\s+)?sticker\b/i.test(low)) {
      return this.processIncomingText(chatId, `${p}sticker`, owner, senderId, false, rawMsg, true, meta, wireJid);
    }
    if (/^(?:unlock|open|reveal|get|save)\s+(?:this\s+|the\s+)?(?:view\s*once|vv)\b/i.test(low)) {
      const toMe = /\b(me|dm|private|privately|self)\b/i.test(low) ? '2' : '';
      return this.processIncomingText(chatId, `${p}vv${toMe}`, owner, senderId, false, rawMsg, true, meta, wireJid);
    }

    const naturalIntent = understandNaturalCommand(prompt, hasActiveChatGame(chatId));
    const isCasualQuestion =
      naturalIntent &&
      (naturalIntent.cmd === 'wiki' || naturalIntent.cmd === 'define') &&
      !/^(?:wiki|wikipedia|define)\b/i.test(prompt);
    if (naturalIntent && !isCasualQuestion) {
      return this.processIncomingText(
        chatId,
        `${p}${naturalIntent.cmd}${naturalIntent.args ? ` ${naturalIntent.args}` : ''}`,
        owner,
        senderId,
        false,
        rawMsg,
        true,
        meta,
        wireJid
      );
    }

    // 4. Built-in local conversational responses (ZERO Gemini API required — NEVER says offline mode!)
    if (/^(hi|hello|hey|yo|sup|heyy+|hii+|how\s*far|wetin\s*dey|bawo|ndewo|sannu|wassup|what'?s\s*up)\b/i.test(low)) {
      const replies = [
        `Hey ${owner}! What's going on today?`,
        `Yo ${owner}! Good to hear from you — what's the move?`,
        `Heyy ${owner}! I'm wide awake and ready. What's up?`,
      ];
      return replies[Math.floor(Math.random() * replies.length)];
    }
    if (/\bgood\s*(morning|afternoon|evening|night)\b/i.test(low)) {
      const part = low.match(/good\s*(morning|afternoon|evening|night)/i)?.[1] || 'day';
      return part === 'night'
        ? `Good night ${owner}! Sleep well — I'll keep watching your WhatsApp while you rest.`
        : `Good ${part}, ${owner}! Hope your ${part} is going smooth. Need anything?`;
    }
    if (/\b(how\s+are\s+you|how\s+you\s+dey|how\s+is\s+it\s+going|you\s+good|are\s+you\s+okay|how\s+far)\b/i.test(low)) {
      const upMin = Math.floor(process.uptime() / 60);
      return `I'm doing solid, ${owner}! Been running smoothly for ${upMin}m with ${this.deletedTexts.length} deleted messages caught and ${this.savedViewOnceCount} view-once unlocked. How are you doing?`;
    }
    if (/\b(are\s+you\s+(there|online|active|awake|up|alive))\b/i.test(low)) {
      return `Always here for you, ${owner}! 100% online and watching your chats.`;
    }
    if (/\b(i'?m\s+bored|am\s+bored|bored)\b/i.test(low)) {
      return `Let's fix that, ${owner}! Want to play a game (\`${p}snake\`, \`${p}ttt\`, \`${p}random\`), hear a joke (\`${p}joke\`), or just talk?`;
    }
    if (/\b(i'?m\s+tired|so\s+tired|exhausted|stressed)\b/i.test(low)) {
      return `Take a breather, ${owner}. Grab some water, step back for 10 minutes, and let your mind reset — I've got your WhatsApp covered.`;
    }
    if (/\b(i'?m\s+(happy|excited|great|good|fine|blessed))\b/i.test(low)) {
      return `Love to hear that, ${owner}! Keep that energy rolling.`;
    }
    if (/\b(i'?m\s+(sad|down|annoyed|mad|angry|upset))\b/i.test(low)) {
      return `Sorry you're feeling like that, ${owner}. Want to vent about what happened, or do you want a distraction?`;
    }
    if (/^(thanks|thank\s*you|thx|ty|appreciate|daalu|nagode|ese|nice|cool|awesome|good\s*job|well\s*done)\b/i.test(low)) {
      return `Anytime, ${owner}! You know I always got your back.`;
    }
    if (/^(lol|lmao|haha+|hehe+|😂+|🤣+)$/i.test(low)) {
      return `Haha glad you're laughing, ${owner}! What's next?`;
    }
    if (/\b(what\s+time|current\s+time|time\s+is\s+it|today'?s\s+date|what\s+day\s+is\s+it)\b/i.test(low)) {
      const now = new Date();
      return `Right now it's ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} on ${now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}, ${owner}.`;
    }
    if (/\b(joke|make\s+me\s+laugh|funny)\b/i.test(low)) {
      return this.processIncomingText(chatId, `${p}joke`, owner, senderId, false, rawMsg, true, meta, wireJid);
    }
    if (/\b(what\s+can\s+you\s+do|help\s+me|your\s+features)\b/i.test(low)) {
      return `Plenty, ${owner}! With \`${p}b\` we can just chat, I remember your name & notes, unlock view-once (\`${p}vv\`), restore deleted messages automatically, play ${GAMES_CATALOG.length} games (\`${p}games\` / \`${p}mp\`), translate, search, or make stickers. And whenever you want deep AI answers, just start with \`${p}m\`!`;
    }
    if (/\b(bye|goodbye|see\s+you|later|ttyl)\b/i.test(low)) {
      return `Catch you later, ${owner}! Ping \`${p}b\` whenever you need me.`;
    }

    // Check local knowledge/decision/offline answers first (without offline-mode error banner)
    const kbAnswer = smartOfflineAnswer(prompt, { senderName: owner, conversational: true });
    if (kbAnswer && !kbAnswer.includes('GEMINI_API_KEY') && !kbAnswer.includes('offline mode')) {
      return kbAnswer;
    }

    // Natural fallback buddy reply (NEVER complains about missing GEMINI_API_KEY)
    if (prompt.endsWith('?')) {
      return `Good question, ${owner}! I'm your built-in WhatsApp bot so I handle chat, memory, games, view-once, and bot tasks directly — for deep AI answers on "${prompt.slice(0, 70)}", try \`${p}m ${prompt.slice(0, 80)}\`, or tell me what action you want me to run!`;
    }
    const casualReplies = [
      `I hear you, ${owner}! Tell me more — or let me know if you want me to do something on your WhatsApp.`,
      `Got it, ${owner}! Anything you want me to remember or run for you?`,
      `Loud and clear, ${owner}. What are we getting into next?`,
    ];
    return casualReplies[Math.floor(Math.random() * casualReplies.length)];
  }

  private async handleNaturalAssistantCommand(
    chatId: string,
    wireJid: string,
    rawArgs: string,
    senderName: string,
    senderId: string,
    rawMsg?: WAMessage,
    meta?: { isGameTurn?: boolean },
    chatMode: 'bot' | 'assistant' = 'bot'
  ): Promise<string | null> {
    const prompt = rawArgs.trim();
    const p = this.prefix;

    if (!prompt) {
      return chatMode === 'bot'
        ? `Yo ${senderName}! I'm right here — talk to me, ask me anything, or tell me what to do on your WhatsApp.`
        : `Hey ${senderName}! What's up? Ask me anything or tell me what you'd like me to do.`;
    }

    const low = prompt.toLowerCase();

    if (/^(?:give\s+me\s+|send\s+me\s+|get\s+|show\s+|export\s+)?(?:my\s+)?session(?:\s*id)?$/i.test(low)) {
      return this.processIncomingText(chatId, `${p}session`, senderName, senderId, false, rawMsg, true, meta, wireJid);
    }

    // 1. Check explicit task / action instructions inside `.m <do something>`
    const translateToMatch = prompt.match(/^translate\s+(.+?)\s+(?:to|into)\s+([a-zA-Z]+)$/i);
    if (translateToMatch) {
      return this.processIncomingText(
        chatId,
        `${p}trt ${translateToMatch[2].trim()} ${translateToMatch[1].trim()}`,
        senderName,
        senderId,
        false,
        rawMsg,
        true,
        meta,
        wireJid
      );
    }
    const translateLangFirst = prompt.match(/^translate\s+(?:to|into)\s+([a-zA-Z]+)\s+(.+)$/i);
    if (translateLangFirst) {
      return this.processIncomingText(
        chatId,
        `${p}trt ${translateLangFirst[1].trim()} ${translateLangFirst[2].trim()}`,
        senderName,
        senderId,
        false,
        rawMsg,
        true,
        meta,
        wireJid
      );
    }

    if (/^(?:make|turn|convert)\s+(?:this\s+)?(?:into\s+)?(?:a\s+)?sticker\b/i.test(low)) {
      return this.processIncomingText(
        chatId,
        `${p}sticker`,
        senderName,
        senderId,
        false,
        rawMsg,
        true,
        meta,
        wireJid
      );
    }

    if (/^(?:unlock|open|reveal|get|save)\s+(?:this\s+|the\s+)?(?:view\s*once|vv)\b/i.test(low)) {
      const toMe = /\b(me|dm|private|privately|self)\b/i.test(low) ? ' me' : '';
      return this.processIncomingText(
        chatId,
        `${p}vv${toMe}`,
        senderName,
        senderId,
        false,
        rawMsg,
        true,
        meta,
        wireJid
      );
    }

    const toggleAction = low.match(
      /^(?:turn|switch|set)\s+(on|off)\s+(?:the\s+)?(anti\s*vv|view\s*once|anti\s*delete|restore\s*deleted|auto\s*restore|anti\s*link|offline(?:\s*mode)?|game\s*timer|countdown)\b/i
    ) || low.match(
      /^(?:turn|switch|set)\s+(?:the\s+)?(anti\s*vv|view\s*once|anti\s*delete|restore\s*deleted|auto\s*restore|anti\s*link|offline(?:\s*mode)?|game\s*timer|countdown)\s+(on|off)\b/i
    );
    if (toggleAction) {
      const state = /^(on|off)$/i.test(toggleAction[1]) ? toggleAction[1].toLowerCase() : toggleAction[2].toLowerCase();
      const target = (/^(on|off)$/i.test(toggleAction[1]) ? toggleAction[2] : toggleAction[1]).replace(/\s+/g, '');
      let mappedCmd = '';
      if (target.includes('vv') || target.includes('viewonce')) mappedCmd = `antivv ${state}`;
      else if (target.includes('delete') || target.includes('restore')) mappedCmd = `restoredelettext ${state}`;
      else if (target.includes('link')) mappedCmd = `antilink ${state}`;
      else if (target.includes('offline')) mappedCmd = `offline ${state}`;
      else if (target.includes('timer')) mappedCmd = state === 'on' ? 'ongametimer' : 'offgametimer';
      else if (target.includes('countdown')) mappedCmd = state === 'on' ? 'oncountdown' : 'offcountdown';
      if (mappedCmd) {
        return this.processIncomingText(
          chatId,
          `${p}${mappedCmd}`,
          senderName,
          senderId,
          false,
          rawMsg,
          true,
          meta,
          wireJid
        );
      }
    }

    // Check clear bot action intents (games, clear chat, deleted messages, weather, search, math, converters, password, etc.)
    // Skip general "who is ..." / "meaning of ..." wiki hijacks so normal questions get natural AI answers!
    const naturalIntent = understandNaturalCommand(prompt, hasActiveChatGame(chatId));
    const isConversationalQuestion =
      naturalIntent &&
      (naturalIntent.cmd === 'wiki' || naturalIntent.cmd === 'define') &&
      !/^(?:wiki|wikipedia|define)\b/i.test(prompt);

    if (naturalIntent && !isConversationalQuestion) {
      return this.processIncomingText(
        chatId,
        `${p}${naturalIntent.cmd}${naturalIntent.args ? ` ${naturalIntent.args}` : ''}`,
        senderName,
        senderId,
        false,
        rawMsg,
        true,
        meta,
        wireJid
      );
    }

    // 2. Normal conversational chat (with quoted message/image awareness + per-chat memory)
    const ctx = this.getQuotedContext(rawMsg);
    let quotedTextContext = '';
    let quotedImageBase64: string | undefined;
    let quotedImageMime: string | undefined;

    if (ctx?.quotedMessage) {
      const qPlain = this.extractPlainText(ctx.quotedMessage);
      if (qPlain) {
        quotedTextContext = qPlain.slice(0, 600);
      }
      if (this.sock && this.connectionState === 'connected') {
        const qDetails = this.extractMediaDetails(ctx.quotedMessage);
        if (qDetails && qDetails.kind === 'image') {
          const fakeMsg = {
            key: { remoteJid: wireJid, id: ctx.stanzaId || `${Date.now()}`, fromMe: false },
            message: ctx.quotedMessage,
          } as WAMessage;
          const imgBuf = await this.downloadMediaBufferSafe(fakeMsg, qDetails).catch(() => null);
          if (imgBuf && imgBuf.length > 0 && imgBuf.length <= 4 * 1024 * 1024) {
            quotedImageBase64 = imgBuf.toString('base64');
            quotedImageMime =
              (typeof qDetails.mediaObj.mimetype === 'string' && qDetails.mediaObj.mimetype) || 'image/jpeg';
          }
        }
      }
    }

    const effectivePrompt = quotedTextContext
      ? `[Replying to message: "${quotedTextContext}"]\n\n${prompt}`
      : prompt;

    const history = this.mChatHistoryByChat.get(chatId) || [];
    const uptimeMin = Math.floor(process.uptime() / 60);
    const notesContext =
      this.botMemory.notes.length > 0
        ? ` Saved owner notes: ${this.botMemory.notes.slice(-5).join('; ')}.`
        : '';
    const liveBotContext =
      `Live bot status right now: connected=${this.connectionState}, owner=${this.getDisplayOwnerName(senderName)}, mode=${this.botMode}, uptime=${uptimeMin}m, antivv=${this.antivvConfig.mode} (${this.antivvConfig.dest}), deletedTextsSaved=${this.deletedTexts.length}, viewOnceUnlocked=${this.savedViewOnceCount}, mediaVault=${this.mediaVault.size}, activeGameInChat=${hasActiveChatGame(chatId)}.${notesContext}`;

    const conversationalInstruction =
      chatMode === 'bot'
        ? `You are ${this.botMemory.botName || 'WASBOT'}, ${this.getDisplayOwnerName(senderName)}'s unlimited personal WhatsApp assistant & close chat companion. Understand English, Nigerian Pidgin, slang, links, media questions, and casual talk naturally. NEVER say "As an AI" or complain about limits — just help or converse warmly like a sharp, loyal WhatsApp friend. You can also mention live web info when searched. (${liveBotContext})`
        : `You are chatting normally with ${this.getDisplayOwnerName(senderName)} on WhatsApp. Reply like a sharp, friendly, natural human (understands English, Nigerian Pidgin, slang, links, and live topics) — warm, clear, direct, and concise. Do NOT add robotic headers or command menus unless asked. (${liveBotContext})`;

    const res = await askGemini(effectivePrompt, {
      systemInstruction: conversationalInstruction,
      history,
      imageBase64: quotedImageBase64,
      imageMimeType: quotedImageMime,
      timeoutMs: 12000,
      conversational: true,
      useSearchGrounding: true,
      useUrlContext: true,
      senderName,
    });

    // If Gemini is offline / unconfigured and returned generic offline prompt banner, smoothly use rich local Bot Buddy chat!
    let finalReplyText = res.text;
    if (
      res.model === 'wasbot-offline-smart-brain' &&
      (res.text.includes('GEMINI_API_KEY') || res.text.includes('currently in offline mode'))
    ) {
      const buddyReply = await this.handleBotBuddyChat(
        chatId,
        wireJid,
        prompt,
        senderName,
        senderId,
        rawMsg,
        meta
      );
      if (buddyReply) finalReplyText = buddyReply;
    }

    const updatedHistory = [
      ...history,
      { role: 'user' as const, text: effectivePrompt },
      { role: 'model' as const, text: finalReplyText },
    ].slice(-12);
    this.mChatHistoryByChat.set(chatId, updatedHistory);
    if (this.mChatHistoryByChat.size > 80) {
      const oldest = this.mChatHistoryByChat.keys().next().value;
      if (oldest) this.mChatHistoryByChat.delete(oldest);
    }

    return finalReplyText;
  }
}
