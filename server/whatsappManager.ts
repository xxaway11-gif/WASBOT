import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
  downloadMediaMessage,
  downloadContentFromMessage,
  normalizeMessageContent,
  getContentType,
  type WASocket,
  type WAMessage,
} from '@whiskeysockets/baileys';
import { askGemini, translateWithGemini } from './geminiService.ts';
import {
  clearChatGameSession,
  handleActiveGameReply,
  handleChatGameCommand,
  hasActiveChatGame,
  setMultiplayerNotifier,
  type MultiplayerRoomPublic,
} from './gamesEngine.ts';
import { handleExtendedLevanterCommand } from './levanterCommands.ts';
import {
  findClosestCommand,
  isGeminiConfigured,
  isOfflineModeForced,
  setOfflineModeForced,
  smartOfflineAnswer,
  understandNaturalCommand,
} from './smartOfflineBrain.ts';
import {
  listCustomCommands,
  upsertCustomCommand,
  removeCustomCommand,
  type CustomCommandItem,
} from './userStore.ts';
import { ALL_CAPABILITIES, AI_ROLE_MAP } from '../shared/levanterCatalog.ts';
import { GAMES_CATALOG } from '../shared/gamesCatalog.ts';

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

export interface DeletedMediaRecord {
  id: number;
  msgId: string;
  chatId: string;
  sender: string;
  kind: 'voicenote' | 'video' | 'sticker';
  mimetype: string;
  caption?: string;
  buffer: Buffer | null;
  msg: WAMessage;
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

export interface WhatsAppPublicState {
  connectionState: ConnectionState;
  mode: 'qr' | 'phone' | null;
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
  protection?: ProtectionAndSyncState;
}

const DEFAULT_PLUGINS: PluginItem[] = [
  { id: 'gemini', name: 'Gemini AI & 220 Specialists', command: '.ai / .g / .explain', category: 'ai', description: 'Ask Gemini AI, summarize, code, debug, or query 220 AI specialist roles.', enabled: true },
  { id: 'trt', name: 'Smart Translator', command: '.trt <lang> <text>', category: 'ai', description: 'Instant multilingual translation powered by Gemini.', enabled: true },
  { id: 'games', name: '108 Games & Unlimited MP', command: '.start / .mp / .enter', category: 'games', description: 'Play 108 3D/emoji games solo or unlimited-player 40s multiplayer.', enabled: true },
  { id: 'antivv', name: 'Anti-ViewOnce Vault (.vv)', command: '.vv / .antivv / .antivvoicenote / .antivvideo', category: 'moderation', description: 'Unwrap and auto-save incoming View-Once photos, videos, and voice notes.', enabled: true },
  { id: 'antiviewdelettext', name: 'Anti-Delete Text & Media Vault', command: '.antiviewdelettext / .antirestordeletedvoicenote / .antirestordeletedvideo / .antirestordeletedchatsticker', category: 'moderation', description: 'Capture & auto-restore deleted texts, voice notes, videos, and stickers.', enabled: true },
  { id: 'antiblock', name: 'Anti-Block & Self-Unblock Shield', command: '.antiunblockself / .anticannotblockme / .antusercannotblockme', category: 'moderation', description: 'Monitors blocklist events, auto-unblocks protected numbers, and guards against blocks.', enabled: true },
  { id: 'chatsync', name: 'Old & New Chat Sync Engine', command: '.antoldchatsync / .antnewchatsync / .antsyncandrestorallchatold&new', category: 'automation', description: 'Syncs old & new WhatsApp chats and restores all captured deleted messages.', enabled: true },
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
  'menu', 'm', 'h', 'help', 'list', 'all', 'find', 'f', 'ping', 'p', 'alive', 'a',
  'start', 's', 'play', 'mp', 'multi', 'lobby', 'enter', 'join', 'go', 'begin', 'players',
  'random', 'randomgame', 'randgame', 'autogen', 'autogame', 'generate', 'creategame', 'skip', 'setup',
  'games', 'stop', 'ttt', 'snake', 'snack', 'snackgame', 'naijasnack', 'football', 'soccer',
  'penalty', 'dicecasino', 'casino', 'rolldice', 'wordcross', 'crossword', 'spelling', 'spell',
  'yoruba', 'igbo', 'hausa', 'pidgin', '2048', 'mine', 'miner', 'goldminer',
  'aircraft', 'jet', 'plane', 'fighter', 'wcg', 'guess', 'ai', 'g', 'ask',
  'trt', 'joke', 'fact', 'quote', 'flip', 'dice', '8ball', 'calc', 'c', 'qr', 'pass',
  'uuid', 'vars', 'b64', 'c2f', 'todo', 'note', 'budget', 'poll', 'tagall', 'hidetag', 'tag',
  'everyone', 'antilink', 'fancy', 'weather', 'wiki', 'afk', 'block', 'unblock', 'broadcast',
  'forward', 'getjids', 'setabout', 'setstatus', 'vv', 'antivv', 'antiviewonce',
  'antivvoicenote', 'antivvvoicenote', 'antivvaudio', 'vvvoicenote',
  'antivvideo', 'antivvvideo', 'vvvideo',
  'antiviewdelettext', 'viewdelettext', 'restoredelettext',
  'antirestordeletedchat', 'antirestoredeletedchat',
  'antirestordeletedvoicenote', 'antirestoredeletedvoicenote', 'restordeletedvoicenote', 'restoredeletedvoicenote',
  'antirestordeletedvideo', 'antirestoredeletedvideo', 'restordeletedvideo', 'restoredeletedvideo',
  'antirestordeletedchatsticker', 'antirestoredeletedchatsticker', 'restordeletedsticker', 'restoredeletedsticker',
  'antiunblockself', 'unblockself', 'antiselfblock',
  'anticannotblockme', 'cannotblockme',
  'antusercannotblockme', 'antiusercannotblockme', 'usercannotblockme',
  'antoldchatsync', 'oldchatsync', 'syncoldchat', 'syncoldchats',
  'antnewchatsync', 'newchatsync', 'syncnewchat', 'syncnewchats',
  'antsyncandrestorallchatold&new', 'antsyncandrestoreallchatold&new', 'syncallchats', 'syncoldandnew',
  'antrestoralldeletedchatandsync', 'antirestorealldeletedchatandsync', 'restorealldeletedchats', 'restoralldeletedchatandsync',
  'showdeletedchats', 'showdeleted', 'deletedchats', 'showdeletedtext', 'shoulddeletedtext',
  'shoulddeletedchats', 'addcmd', 'delcmd', 'removecmd', 'mycmds', 'customcmds',
  'kick', 'add', 'promote', 'demote', 'mute', 'unmute', 'invite', 'revoke', 'gname', 'gdesc',
  'ison', 'sticker', 'offline', 'offlinemode', 'clearchat', 'clear', 'cls', 'wipechat',
  'allgames', 'gamelist', 'motivate', 'story', 'poem', 'plan', 'advice', 'ask', 'gpt', 'gemini',
  'autowork', 'autoreply',
]);

interface CachedIncomingMsg {
  chatId: string;
  sender: string;
  text: string;
  msg: WAMessage;
}

interface CachedMediaMsg {
  chatId: string;
  sender: string;
  kind: 'voicenote' | 'video' | 'sticker';
  mimetype: string;
  caption?: string;
  buffer: Buffer | null;
  msg: WAMessage;
}

interface SyncedChatRecord {
  jid: string;
  name: string;
  source: 'old' | 'new';
  messageCount: number;
  lastActivity: string;
}

interface ViewOnceVaultItem {
  id: string;
  chatId: string;
  sender: string;
  kind: 'image' | 'video' | 'voicenote';
  mimetype: string;
  caption?: string;
  buffer: Buffer;
  capturedAt: string;
}

export class WhatsAppBotManager {
  private authDir: string;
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
  private botMode: 'public' | 'private' = 'public';
  private geminiAutoReply = true;
  private geminiSystemPrompt =
    'You are WASBOT.io AI, a fast, witty, concise WhatsApp assistant built on Levanter architecture.';
  private afkReason: string | null = null;
  private plugins: PluginItem[] = DEFAULT_PLUGINS.map((p) => ({ ...p }));
  private logs: BotLogEntry[] = [];
  private startedAt = new Date().toISOString();
  private onBroadcast: (state: WhatsAppPublicState) => void;
  private onMultiplayerUpdate?: (room: MultiplayerRoomPublic) => void;
  private reconnectAttempts = 0;
  private welcomeSentForSession = false;
  private sentMessageIds = new Set<string>();

  // Privacy, Anti-Delete, View-Once, Anti-Block & Chat Sync stores
  private rawMessageById = new Map<string, WAMessage>();
  private recentMessages = new Map<string, CachedIncomingMsg>();
  private recentMediaMessages = new Map<string, CachedMediaMsg>();
  private deletedTexts: DeletedTextRecord[] = [];
  private deletedMediaRecords: DeletedMediaRecord[] = [];
  private deletedSeq = 1;
  private knownChatJids = new Set<string>();
  private blockedJids = new Set<string>();
  private protectedJids = new Set<string>();
  private blockedWordRules: Array<{ scope: string; word: string }> = [];
  private autoRestoreDeleted = true;
  private autoRestoreDeletedVoiceNote = true;
  private autoRestoreDeletedVideo = true;
  private autoRestoreDeletedSticker = true;
  private antivvVoiceNote = true;
  private antivvVideo = true;
  private antiUnblockSelf = true;
  private antiCannotBlockMe = true;
  private antiUserCannotBlockMe = true;
  private oldChatSyncEnabled = true;
  private newChatSyncEnabled = true;
  private syncedChats = new Map<string, SyncedChatRecord>();
  private syncedOldMessagesCount = 0;
  private syncedNewMessagesCount = 0;
  private lastSyncAt: string | null = null;
  private aboutText = 'Powered by WASBOT.io · Levanter Lite';
  private statusText = 'WASBOT.io Active 24/7';
  private savedViewOnceCount = 0;
  private lastViewOnceByChat = new Map<string, WAMessage>();
  private lastViewOnceGlobal: WAMessage | null = null;
  private lastViewOnceError: string | null = null;
  private lastViewOnceSelfStripped = false;
  private viewOnceVault: ViewOnceVaultItem[] = [];

  private trackSentMessage(id?: string | null): void {
    if (!id) return;
    this.sentMessageIds.add(id);
    if (this.sentMessageIds.size > 150) {
      const oldest = this.sentMessageIds.values().next().value;
      if (oldest) this.sentMessageIds.delete(oldest);
    }
  }

  constructor(
    onBroadcast: (state: WhatsAppPublicState) => void,
    onMultiplayerUpdate?: (room: MultiplayerRoomPublic) => void
  ) {
    this.onBroadcast = onBroadcast;
    this.onMultiplayerUpdate = onMultiplayerUpdate;
    this.prefix = (process.env.BOT_PREFIX || '.').trim() || '.';
    this.authDir = path.join(os.tmpdir(), 'wasbot-auth');
    fs.mkdirSync(this.authDir, { recursive: true });
    this.pushLog('system', 'WASBOT.io', 'Levanter-lite plugin & multiplayer router initialized.');

    setMultiplayerNotifier((chatId, message, room) => {
      if (room && this.onMultiplayerUpdate) {
        this.onMultiplayerUpdate(room);
      }
      if (!message) return;
      this.pushLog('out', 'WASBOT.io', message);
      if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('web-room-') && chatId !== 'console-tester') {
        void this.sock
          .sendMessage(chatId, { text: message })
          .then((sent) => this.trackSentMessage(sent?.key?.id))
          .catch(() => {});
      }
    });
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

  private emitState(): void {
    this.onBroadcast(this.getPublicState());
  }

  public getPublicState(): WhatsAppPublicState {
    const credsPath = path.join(this.authDir, 'creds.json');
    return {
      connectionState: this.connectionState,
      mode: this.mode,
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
      startedAt: this.startedAt,
      sessionAvailable: fs.existsSync(credsPath),
      protection: {
        antivv: this.isPluginOn('antivv'),
        antivvVoiceNote: this.antivvVoiceNote,
        antivvVideo: this.antivvVideo,
        autoRestoreDeletedText: this.autoRestoreDeleted && this.isPluginOn('antiviewdelettext'),
        autoRestoreDeletedVoiceNote: this.autoRestoreDeletedVoiceNote,
        autoRestoreDeletedVideo: this.autoRestoreDeletedVideo,
        autoRestoreDeletedSticker: this.autoRestoreDeletedSticker,
        antiUnblockSelf: this.antiUnblockSelf,
        antiCannotBlockMe: this.antiCannotBlockMe,
        antiUserCannotBlockMe: this.antiUserCannotBlockMe,
        oldChatSync: this.oldChatSyncEnabled,
        newChatSync: this.newChatSyncEnabled,
        syncedChatsCount: Math.max(this.syncedChats.size, this.knownChatJids.size),
        syncedOldMessagesCount: this.syncedOldMessagesCount,
        syncedNewMessagesCount: this.syncedNewMessagesCount,
        deletedCapturedCount: this.deletedTexts.length + this.deletedMediaRecords.length,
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

  public async connectWithQR(): Promise<WhatsAppPublicState> {
    return this.startSocket('qr', null);
  }

  public async connectWithPhone(rawPhone: string): Promise<WhatsAppPublicState> {
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      throw new Error('Enter a valid international phone number with country code (7-15 digits, e.g. 15551234567).');
    }
    return this.startSocket('phone', digits);
  }

  private async cleanupSocketOnly(): Promise<void> {
    if (this.sock) {
      try {
        this.sock.ev.removeAllListeners('connection.update');
        this.sock.ev.removeAllListeners('creds.update');
        this.sock.ev.removeAllListeners('messages.upsert');
        this.sock.ev.removeAllListeners('messages.update');
        this.sock.ev.removeAllListeners('messaging-history.set');
        this.sock.ev.removeAllListeners('chats.upsert');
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
    this.sentMessageIds.clear();
    this.pushLog('system', 'WASBOT.io', clearAuth ? 'Session disconnected and local auth cleared.' : 'Socket disconnected.');
    return this.getPublicState();
  }

  public exportSessionId(): string {
    const credsPath = path.join(this.authDir, 'creds.json');
    if (!fs.existsSync(credsPath)) {
      throw new Error('No active WhatsApp credentials found yet. Pair a device first.');
    }
    const raw = fs.readFileSync(credsPath, 'utf-8');
    return `WASBOT~${Buffer.from(raw, 'utf-8').toString('base64')}`;
  }

  public async restoreSessionId(sessionId: string): Promise<WhatsAppPublicState> {
    const cleaned = sessionId.trim();
    if (!cleaned.startsWith('WASBOT~')) {
      throw new Error('Invalid Session ID format. Expected prefix WASBOT~...');
    }
    const b64 = cleaned.slice('WASBOT~'.length);
    const jsonStr = Buffer.from(b64, 'base64').toString('utf-8');
    JSON.parse(jsonStr);
    fs.mkdirSync(this.authDir, { recursive: true });
    fs.writeFileSync(path.join(this.authDir, 'creds.json'), jsonStr, 'utf-8');
    this.pushLog('system', 'WASBOT.io', 'Restored credentials from SESSION_ID. Reconnecting...');
    return this.startSocket('qr', null, false);
  }

  private getSelfJid(): string {
    const rawJid = this.sock?.user?.id || (this.phoneNumber ? `${this.phoneNumber}@s.whatsapp.net` : '');
    return rawJid ? rawJid.replace(/:\d+@/, '@') : '';
  }

  private getSelfJids(): string[] {
    const out = new Set<string>();
    const rawId = this.sock?.user?.id;
    if (rawId) out.add(rawId.replace(/:\d+@/, '@'));
    const rawLid = (this.sock?.user as { lid?: string } | undefined)?.lid;
    if (rawLid) out.add(rawLid.replace(/:\d+@/, '@'));
    if (this.phoneNumber) out.add(`${this.phoneNumber}@s.whatsapp.net`);
    return Array.from(out);
  }

  private isSelfChat(remoteJid: string): boolean {
    const clean = remoteJid.replace(/:\d+@/, '@');
    return this.getSelfJids().some((s) => s === clean);
  }

  private cacheRawMessage(msg: WAMessage): void {
    const id = msg.key?.id;
    if (!id || !msg.message) return;
    this.rawMessageById.set(id, msg);
    if (this.rawMessageById.size > 600) {
      const oldest = this.rawMessageById.keys().next().value;
      if (oldest) this.rawMessageById.delete(oldest);
    }
  }

  private unwrapMessageContent(
    msgContent: Record<string, unknown> | undefined | null
  ): Record<string, unknown> | null {
    if (!msgContent || typeof msgContent !== 'object') return null;
    let cur: Record<string, unknown> | undefined = msgContent;
    for (let depth = 0; depth < 8 && cur && typeof cur === 'object'; depth++) {
      const baileysNorm: Record<string, unknown> | undefined = normalizeMessageContent(
        cur as Parameters<typeof normalizeMessageContent>[0]
      ) as Record<string, unknown> | undefined;
      if (baileysNorm && baileysNorm !== cur) {
        cur = baileysNorm;
        continue;
      }
      if (cur.deviceSentMessage && typeof cur.deviceSentMessage === 'object') {
        const innerMsg: Record<string, unknown> | undefined = (
          cur.deviceSentMessage as { message?: Record<string, unknown> }
        ).message;
        if (innerMsg) {
          cur = innerMsg;
          continue;
        }
      }
      if (cur.botInvokeMessage && typeof cur.botInvokeMessage === 'object') {
        const innerMsg: Record<string, unknown> | undefined = (
          cur.botInvokeMessage as { message?: Record<string, unknown> }
        ).message;
        if (innerMsg) {
          cur = innerMsg;
          continue;
        }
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
    const root = rawMsg?.message as Record<string, unknown> | undefined;
    if (!root) return null;
    const candidates: Array<Record<string, unknown>> = [root];
    const unwrapped = this.unwrapMessageContent(root);
    if (unwrapped && unwrapped !== root) candidates.unshift(unwrapped);

    for (const obj of candidates) {
      for (const val of Object.values(obj)) {
        if (val && typeof val === 'object' && 'contextInfo' in val) {
          const ci = (val as {
            contextInfo?: {
              stanzaId?: string;
              participant?: string;
              mentionedJid?: string[];
              quotedMessage?: Record<string, unknown>;
            };
          }).contextInfo;
          if (ci && (ci.quotedMessage || ci.stanzaId || ci.mentionedJid?.length)) {
            return ci;
          }
        }
      }
    }
    return null;
  }

  private normalizeMediaWrapperObject(
    mediaKey: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'ptvMessage',
    mediaObj: Record<string, unknown>
  ): Record<string, unknown> {
    const clone: Record<string, unknown> = { ...mediaObj, viewOnce: false };
    if (!clone.url && typeof clone.directPath === 'string' && clone.directPath.trim()) {
      const dp = clone.directPath.trim();
      clone.url = dp.startsWith('http') ? dp : `https://mmg.whatsapp.net${dp.startsWith('/') ? '' : '/'}${dp}`;
    }
    if (mediaKey === 'ptvMessage') {
      return { videoMessage: clone };
    }
    return { [mediaKey]: clone };
  }

  private extractViewOncePayload(
    msgContent: Record<string, unknown> | undefined | null,
    allowDirectMediaFallback = false
  ): Record<string, unknown> | null {
    if (!msgContent || typeof msgContent !== 'object') return null;

    // Deep recursive finder across nested WhatsApp wrappers (viewOnceMessage, viewOnceMessageV2,
    // viewOnceMessageV2Extension, ephemeralMessage, deviceSentMessage, associatedChildMessage, etc.)
    const scan = (
      node: unknown,
      insideViewOnceWrapper: boolean,
      depth: number
    ): Record<string, unknown> | null => {
      if (!node || typeof node !== 'object' || depth > 8) return null;
      const obj = node as Record<string, unknown>;

      for (const voKey of ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'] as const) {
        const wrapped = obj[voKey] as { message?: Record<string, unknown> } | undefined;
        if (wrapped?.message) {
          const hit = scan(wrapped.message, true, depth + 1);
          if (hit) return hit;
        }
      }

      for (const mediaKey of ['imageMessage', 'videoMessage', 'audioMessage', 'ptvMessage'] as const) {
        const mediaObj = obj[mediaKey] as (Record<string, unknown> & { viewOnce?: boolean }) | undefined;
        if (mediaObj && typeof mediaObj === 'object') {
          if (insideViewOnceWrapper || Boolean(mediaObj.viewOnce) || allowDirectMediaFallback) {
            return this.normalizeMediaWrapperObject(mediaKey, mediaObj);
          }
        }
      }

      for (const wrapKey of [
        'ephemeralMessage',
        'deviceSentMessage',
        'documentWithCaptionMessage',
        'editedMessage',
        'associatedChildMessage',
        'botInvokeMessage',
        'groupStatusMessage',
        'groupStatusMessageV2',
        'pollCreationOptionImageMessage',
      ] as const) {
        const inner = (obj[wrapKey] as { message?: Record<string, unknown> } | undefined)?.message;
        if (inner) {
          const hit = scan(inner, insideViewOnceWrapper, depth + 1);
          if (hit) return hit;
        }
      }

      return null;
    };

    const directHit = scan(msgContent, false, 0);
    if (directHit) return directHit;

    const normalized = this.unwrapMessageContent(msgContent);
    if (normalized && normalized !== msgContent) {
      return scan(normalized, false, 0);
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
    const conv = typeof target.conversation === 'string' ? target.conversation : '';
    return conv || ext?.text || img?.caption || vid?.caption || doc?.caption || '';
  }

  private detectMediaKind(
    msgContent: Record<string, unknown> | undefined | null
  ): { kind: 'voicenote' | 'video' | 'sticker'; mimetype: string; caption?: string; downloadPayload: Record<string, unknown> } | null {
    const unwrapped = this.unwrapMessageContent(msgContent);
    if (!unwrapped) return null;
    if (unwrapped.audioMessage && typeof unwrapped.audioMessage === 'object') {
      const audio = unwrapped.audioMessage as { mimetype?: string };
      return {
        kind: 'voicenote',
        mimetype: audio.mimetype || 'audio/ogg; codecs=opus',
        downloadPayload: { audioMessage: audio },
      };
    }
    if (unwrapped.videoMessage && typeof unwrapped.videoMessage === 'object') {
      const video = unwrapped.videoMessage as { mimetype?: string; caption?: string };
      return {
        kind: 'video',
        mimetype: video.mimetype || 'video/mp4',
        caption: video.caption,
        downloadPayload: { videoMessage: video },
      };
    }
    if (unwrapped.ptvMessage && typeof unwrapped.ptvMessage === 'object') {
      const ptv = unwrapped.ptvMessage as { mimetype?: string; caption?: string };
      return {
        kind: 'video',
        mimetype: ptv.mimetype || 'video/mp4',
        caption: ptv.caption,
        downloadPayload: { videoMessage: ptv },
      };
    }
    if (unwrapped.stickerMessage && typeof unwrapped.stickerMessage === 'object') {
      const sticker = unwrapped.stickerMessage as { mimetype?: string };
      return {
        kind: 'sticker',
        mimetype: sticker.mimetype || 'image/webp',
        downloadPayload: { stickerMessage: sticker },
      };
    }
    return null;
  }

  private recordDeletedRecord(msgId: string, cached: CachedIncomingMsg): void {
    if (!cached.text || this.deletedTexts.some((d) => d.msgId === msgId)) return;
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
          .then((sent) => this.trackSentMessage(sent?.key?.id))
          .catch(() => {});
      }
      if (selfJid && selfJid !== cached.chatId) {
        void this.sock
          .sendMessage(selfJid, { text: restoreMsg })
          .then((sent) => this.trackSentMessage(sent?.key?.id))
          .catch(() => {});
      }
    }
  }

  private async dispatchRestoredMedia(rec: DeletedMediaRecord, targetJid: string, labelPrefix: string): Promise<boolean> {
    if (!this.sock || this.connectionState !== 'connected') return false;
    let buf = rec.buffer;
    if (!buf) {
      try {
        const downloaded = await downloadMediaMessage(rec.msg, 'buffer', {}, {
          logger: pino({ level: 'silent' }),
          reuploadRequest: this.sock.updateMediaMessage,
        });
        if (Buffer.isBuffer(downloaded)) {
          buf = downloaded;
          rec.buffer = downloaded;
        }
      } catch {
        buf = null;
      }
    }
    if (!buf) return false;
    try {
      if (rec.kind === 'voicenote') {
        const sent = await this.sock.sendMessage(targetJid, {
          audio: buf,
          mimetype: rec.mimetype || 'audio/mp4',
          ptt: true,
        });
        this.trackSentMessage(sent?.key?.id);
        const note = await this.sock.sendMessage(targetJid, {
          text: `${labelPrefix} 🎙️ *Restored Deleted Voice Note (#${rec.id})* from *${rec.sender}*`,
        });
        this.trackSentMessage(note?.key?.id);
        return true;
      }
      if (rec.kind === 'video') {
        const sent = await this.sock.sendMessage(targetJid, {
          video: buf,
          caption: `${labelPrefix} 🎬 *Restored Deleted Video (#${rec.id})* from *${rec.sender}*${rec.caption ? `\n> ${rec.caption}` : ''}`,
        });
        this.trackSentMessage(sent?.key?.id);
        return true;
      }
      if (rec.kind === 'sticker') {
        const sent = await this.sock.sendMessage(targetJid, { sticker: buf });
        this.trackSentMessage(sent?.key?.id);
        const note = await this.sock.sendMessage(targetJid, {
          text: `${labelPrefix} 🧩 *Restored Deleted Sticker (#${rec.id})* from *${rec.sender}*`,
        });
        this.trackSentMessage(note?.key?.id);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  private async recordDeletedMedia(msgId: string, cached: CachedMediaMsg): Promise<void> {
    if (this.deletedMediaRecords.some((d) => d.msgId === msgId)) return;
    const rec: DeletedMediaRecord = {
      id: this.deletedSeq++,
      msgId,
      chatId: cached.chatId,
      sender: cached.sender,
      kind: cached.kind,
      mimetype: cached.mimetype,
      caption: cached.caption,
      buffer: cached.buffer,
      msg: cached.msg,
      deletedAt: new Date().toISOString(),
    };
    this.deletedMediaRecords.unshift(rec);
    this.deletedMediaRecords = this.deletedMediaRecords.slice(0, 40);
    this.pushLog('system', 'Anti-Delete Media', `Captured deleted ${rec.kind} from ${rec.sender} (#${rec.id}).`);

    const shouldAutoRestore =
      (rec.kind === 'voicenote' && this.autoRestoreDeletedVoiceNote) ||
      (rec.kind === 'video' && this.autoRestoreDeletedVideo) ||
      (rec.kind === 'sticker' && this.autoRestoreDeletedSticker);

    if (shouldAutoRestore && this.sock && this.connectionState === 'connected') {
      const selfJid = this.getSelfJid();
      if (cached.chatId && !cached.chatId.startsWith('console')) {
        await this.dispatchRestoredMedia(rec, cached.chatId, '♻️');
      }
      if (selfJid && selfJid !== cached.chatId) {
        await this.dispatchRestoredMedia(rec, selfJid, '♻️');
      }
    }
  }

  private async sendVaultItemToChat(item: ViewOnceVaultItem, destJid: string, notePrefix: string): Promise<boolean> {
    if (!this.sock || this.connectionState !== 'connected') return false;
    const caption = `${notePrefix} (Unlocked by WASBOT.io)${item.caption ? `\n> ${item.caption}` : ''}`;
    if (item.kind === 'image') {
      const sent = await this.sock.sendMessage(destJid, { image: item.buffer, caption });
      this.trackSentMessage(sent?.key?.id);
      return true;
    }
    if (item.kind === 'video') {
      const sent = await this.sock.sendMessage(destJid, { video: item.buffer, caption });
      this.trackSentMessage(sent?.key?.id);
      return true;
    }
    const sent = await this.sock.sendMessage(destJid, {
      audio: item.buffer,
      mimetype: item.mimetype || 'audio/mp4',
      ptt: true,
    });
    this.trackSentMessage(sent?.key?.id);
    const note = await this.sock.sendMessage(destJid, {
      text: `${notePrefix} 🎙️ *View-Once Voice Note Unlocked* from *${item.sender}*`,
    });
    this.trackSentMessage(note?.key?.id);
    return true;
  }

  private async unwrapViewOnce(
    targetMsg: WAMessage,
    destJid: string,
    notePrefix: string,
    options?: { allowDirectMediaFallback?: boolean; filterKind?: 'image' | 'video' | 'voicenote'; senderName?: string }
  ): Promise<boolean> {
    if (!this.sock || !targetMsg.message) return false;
    const voWrapper = this.extractViewOncePayload(
      targetMsg.message as Record<string, unknown>,
      Boolean(options?.allowDirectMediaFallback)
    );
    if (!voWrapper) return false;

    const innerType = voWrapper.imageMessage
      ? 'imageMessage'
      : voWrapper.videoMessage
      ? 'videoMessage'
      : voWrapper.audioMessage
      ? 'audioMessage'
      : voWrapper.ptvMessage
      ? 'ptvMessage'
      : getContentType(voWrapper as Parameters<typeof getContentType>[0]);
    if (!innerType) return false;

    const kind: 'image' | 'video' | 'voicenote' | null =
      innerType === 'imageMessage'
        ? 'image'
        : innerType === 'videoMessage' || innerType === 'ptvMessage'
        ? 'video'
        : innerType === 'audioMessage'
        ? 'voicenote'
        : null;
    if (!kind) return false;
    if (options?.filterKind && options.filterKind !== kind) return false;

    // Respect granular auto-capture toggles unless explicitly invoked via command reply
    if (!options?.allowDirectMediaFallback && !options?.filterKind) {
      if (kind === 'voicenote' && !this.isPluginOn('antivv') && !this.antivvVoiceNote) return false;
      if (kind === 'video' && !this.isPluginOn('antivv') && !this.antivvVideo) return false;
      if (kind === 'image' && !this.isPluginOn('antivv')) return false;
    }

    try {
      const logger = pino({ level: 'silent' });
      const normalizedWrapper =
        innerType === 'ptvMessage'
          ? { videoMessage: { ...(voWrapper.ptvMessage as Record<string, unknown>), viewOnce: false } }
          : voWrapper;
      const targetMediaKey = innerType === 'ptvMessage' ? 'videoMessage' : innerType;
      const mediaMeta = (normalizedWrapper[targetMediaKey] || {}) as {
        mimetype?: string;
        caption?: string;
        url?: string;
        directPath?: string;
        thumbnailDirectPath?: string;
        mediaKey?: Uint8Array | Buffer | string;
        jpegThumbnail?: Uint8Array | Buffer;
      };

      const hasDecryptKeys = Boolean(
        mediaMeta.mediaKey && (mediaMeta.url || mediaMeta.directPath || mediaMeta.thumbnailDirectPath)
      );
      if (!hasDecryptKeys) {
        const metaKeys = Object.keys(mediaMeta).join(', ') || 'none';
        this.pushLog(
          'system',
          'View-Once',
          `View-Once ${innerType} missing download keys (fromMe=${Boolean(targetMsg.key?.fromMe)}, fields=[${metaKeys}]).`
        );
      }

      let buffer: Buffer | null = null;
      const fakeMsg = { ...targetMsg, message: normalizedWrapper } as WAMessage;

      try {
        const dl = await downloadMediaMessage(fakeMsg, 'buffer', {}, {
          logger,
          reuploadRequest: this.sock.updateMediaMessage,
        });
        if (Buffer.isBuffer(dl)) buffer = dl;
      } catch (firstErr) {
        // Fallback: decrypt straight from mediaKey + directPath/url via Baileys downloadContentFromMessage
        if (mediaMeta.mediaKey && (mediaMeta.directPath || mediaMeta.url)) {
          try {
            const mediaTypeArg =
              kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'audio';
            const normalizedMediaKey =
              typeof mediaMeta.mediaKey === 'string'
                ? Buffer.from(mediaMeta.mediaKey, 'base64')
                : mediaMeta.mediaKey;
            const stream = await downloadContentFromMessage(
              {
                mediaKey: normalizedMediaKey,
                directPath: mediaMeta.directPath,
                url: mediaMeta.url,
              },
              mediaTypeArg
            );
            const chunks: Buffer[] = [];
            for await (const chunk of stream) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            if (chunks.length > 0) buffer = Buffer.concat(chunks);
          } catch (secondErr) {
            this.lastViewOnceSelfStripped = false;
            this.lastViewOnceError =
              secondErr instanceof Error
                ? secondErr.message
                : firstErr instanceof Error
                ? firstErr.message
                : 'Media decryption failed';
          }
        } else if (kind === 'image' && mediaMeta.jpegThumbnail && mediaMeta.jpegThumbnail.length > 0) {
          // If WhatsApp stripped mediaKey on an old quoted placeholder, recover embedded thumbnail preview
          buffer = Buffer.from(mediaMeta.jpegThumbnail);
        } else {
          this.lastViewOnceSelfStripped = Boolean(targetMsg.key?.fromMe) && !hasDecryptKeys;
          this.lastViewOnceError = this.lastViewOnceSelfStripped
            ? 'WhatsApp stripped keys from your own outgoing View-Once message'
            : firstErr instanceof Error
            ? firstErr.message
            : 'WhatsApp stripped encryption keys for that older View-Once message.';
        }
      }

      if (!buffer || buffer.length === 0) {
        if (this.lastViewOnceError) {
          this.pushLog('system', 'View-Once', `VV unwrap warning: ${this.lastViewOnceError}`);
        }
        return false;
      }

      this.lastViewOnceError = null;
      this.lastViewOnceSelfStripped = false;
      const sender = options?.senderName || targetMsg.pushName || 'Contact';
      const vaultItem: ViewOnceVaultItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        chatId: targetMsg.key?.remoteJid || destJid,
        sender,
        kind,
        mimetype: mediaMeta.mimetype || (kind === 'voicenote' ? 'audio/mp4' : kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        caption: mediaMeta.caption,
        buffer,
        capturedAt: new Date().toISOString(),
      };
      this.viewOnceVault.unshift(vaultItem);
      this.viewOnceVault = this.viewOnceVault.slice(0, 30);
      this.savedViewOnceCount += 1;

      const ok = await this.sendVaultItemToChat(vaultItem, destJid, notePrefix);
      if (ok) {
        this.pushLog('system', 'Anti-VV', `Unlocked View-Once ${kind} from ${sender} (#${this.savedViewOnceCount}).`);
      }
      this.emitState();
      return ok;
    } catch (err) {
      this.lastViewOnceError = err instanceof Error ? err.message : 'Unable to download media';
      this.pushLog('system', 'View-Once', `VV unwrap warning: ${this.lastViewOnceError}`);
    }
    return false;
  }

  private async startSocket(
    mode: 'qr' | 'phone',
    phoneDigits: string | null,
    freshAuth = true
  ): Promise<WhatsAppPublicState> {
    await this.cleanupSocketOnly();
    if (freshAuth) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
      this.welcomeSentForSession = false;
    }

    this.mode = mode;
    this.connectionState = 'connecting';
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.phoneNumber = phoneDigits;
    this.lastError = null;
    this.emitState();

    try {
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      let waVersion: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        waVersion = latest.version;
      } catch {
        waVersion = undefined;
      }

      const logger = pino({ level: 'silent' });
      const sock = makeWASocket({
        ...(waVersion ? { version: waVersion } : {}),
        auth: state,
        logger,
        printQRInTerminal: false,
        browser: Browsers.ubuntu('Chrome'),
        syncFullHistory: this.oldChatSyncEnabled,
        markOnlineOnConnect: true,
      });

      this.sock = sock;
      let pairingRequested = false;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('messaging-history.set', ({ chats, messages }) => {
        if (!this.oldChatSyncEnabled) return;
        const nowIso = new Date().toISOString();
        for (const ch of chats.slice(0, 400)) {
          if (!ch.id) continue;
          this.knownChatJids.add(ch.id);
          if (!this.syncedChats.has(ch.id) && this.syncedChats.size < 500) {
            this.syncedChats.set(ch.id, {
              jid: ch.id,
              name: ch.name || ch.id.split('@')[0],
              source: 'old',
              messageCount: 0,
              lastActivity: nowIso,
            });
          }
        }
        let addedOld = 0;
        for (const histMsg of messages.slice(-600)) {
          const jid = histMsg.key?.remoteJid;
          if (!jid || jid === 'status@broadcast') continue;
          this.knownChatJids.add(jid);
          addedOld += 1;
          const existingChat = this.syncedChats.get(jid);
          if (existingChat) {
            existingChat.messageCount += 1;
          } else if (this.syncedChats.size < 500) {
            this.syncedChats.set(jid, {
              jid,
              name: histMsg.pushName || jid.split('@')[0],
              source: 'old',
              messageCount: 1,
              lastActivity: nowIso,
            });
          }
          const txt = this.extractPlainText(histMsg.message as Record<string, unknown> | undefined);
          if (txt && histMsg.key?.id && this.recentMessages.size < 600) {
            this.recentMessages.set(histMsg.key.id, {
              chatId: jid,
              sender: histMsg.pushName || jid.split('@')[0],
              text: txt,
              msg: histMsg,
            });
          }
        }
        this.syncedOldMessagesCount += addedOld;
        this.lastSyncAt = nowIso;
        this.pushLog(
          'system',
          'Chat Sync',
          `Synced ${chats.length} old chat(s) and ${addedOld} historical message(s).`
        );
      });

      sock.ev.on('chats.upsert', (chats) => {
        if (!this.newChatSyncEnabled) return;
        const nowIso = new Date().toISOString();
        let added = 0;
        for (const ch of chats) {
          if (!ch.id) continue;
          this.knownChatJids.add(ch.id);
          if (!this.syncedChats.has(ch.id) && this.syncedChats.size < 500) {
            this.syncedChats.set(ch.id, {
              jid: ch.id,
              name: ch.name || ch.id.split('@')[0],
              source: 'new',
              messageCount: 0,
              lastActivity: nowIso,
            });
            added += 1;
          }
        }
        if (added > 0) {
          this.lastSyncAt = nowIso;
          this.emitState();
        }
      });

      sock.ev.on('blocklist.set', ({ blocklist }) => {
        if (!this.antiUnblockSelf && !this.antiCannotBlockMe && !this.antiUserCannotBlockMe) return;
        const selfJid = this.getSelfJid();
        for (const jid of blocklist) {
          if ((selfJid && jid === selfJid) || this.protectedJids.has(jid)) {
            void sock.updateBlockStatus(jid, 'unblock').catch(() => {});
            this.blockedJids.delete(jid);
            this.pushLog('system', 'Anti-Block', `Auto-unblocked protected JID ${jid}.`);
          }
        }
      });

      sock.ev.on('blocklist.update', ({ blocklist, type }) => {
        if (type !== 'add') return;
        if (!this.antiUnblockSelf && !this.antiCannotBlockMe && !this.antiUserCannotBlockMe) return;
        const selfJid = this.getSelfJid();
        for (const jid of blocklist) {
          if (this.antiUnblockSelf || (selfJid && jid === selfJid) || this.protectedJids.has(jid)) {
            void sock.updateBlockStatus(jid, 'unblock').catch(() => {});
            this.blockedJids.delete(jid);
            this.pushLog('system', 'Anti-Block', `Anti-Unblock Self reversed block on ${jid}.`);
          }
        }
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (mode === 'qr' && qr) {
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: { dark: '#0F172A', light: '#FFFFFF' },
            });
            this.connectionState = 'qr';
            this.lastError = null;
            this.pushLog('system', 'WhatsApp', 'Fresh QR code ready to scan.');
          } catch (err) {
            this.lastError = err instanceof Error ? err.message : 'Failed to render QR code.';
            this.connectionState = 'error';
            this.emitState();
          }
        }

        if (mode === 'phone' && phoneDigits && qr && !pairingRequested && !sock.authState.creds.registered) {
          pairingRequested = true;
          try {
            const code = await sock.requestPairingCode(phoneDigits);
            const formatted = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
            this.pairingCode = formatted;
            this.connectionState = 'pairing_code';
            this.lastError = null;
            this.pushLog('system', 'WhatsApp', `Pairing code issued for +${phoneDigits}: ${formatted}`);
          } catch (err) {
            const rawErr = err instanceof Error ? err.message : 'Unable to request pairing code.';
            this.lastError = rawErr.includes('rate-overlimit')
              ? 'WhatsApp rate-limited pairing code requests for this number or server IP. Verify your real phone number with country code, wait a moment, or use QR Code pairing.'
              : rawErr;
            this.connectionState = 'error';
            this.pushLog('system', 'WhatsApp', this.lastError);
          }
        }

        if (connection === 'open') {
          this.connectionState = 'connected';
          this.qrDataUrl = null;
          this.pairingCode = null;
          this.lastError = null;
          this.reconnectAttempts = 0;
          this.userJid = sock.user?.id || null;
          this.userName = sock.user?.name || 'WhatsApp Device';
          this.pushLog('system', 'WhatsApp', `Connected as ${this.userName} (${this.userJid || 'active'}).`);

          if (!this.welcomeSentForSession) {
            this.welcomeSentForSession = true;
            const selfJid = this.getSelfJid();
            if (selfJid) {
              this.knownChatJids.add(selfJid);
              const connectMsg = `🚀 *WASBOT.io Connected!*\nYour WhatsApp bot is online with *${ALL_CAPABILITIES.length.toLocaleString()}+ commands*, *${GAMES_CATALOG.length} games*, and *Unlimited Multiplayer*.\n\n*Quick Start (with or without \`${this.prefix}\`):*\n• \`${this.prefix}menu\` — Full command menu\n• \`${this.prefix}alive\` — System & keep-alive status\n• \`${this.prefix}mp snake\` — Unlimited multiplayer (40s \`${this.prefix}enter\`)\n• \`${this.prefix}ai <question>\` — Ask Gemini AI`;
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
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
            ?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut;

          if (loggedOut) {
            await this.disconnect(true);
            this.lastError = 'Device logged out from WhatsApp. Link again to reconnect.';
            this.emitState();
          } else if (this.sock === sock && this.reconnectAttempts < 3 && sock.authState.creds.registered) {
            this.reconnectAttempts += 1;
            this.pushLog('system', 'WhatsApp', `Connection dropped (${statusCode || 'network'}). Reconnecting (${this.reconnectAttempts}/3)...`);
            setTimeout(() => {
              void this.startSocket(mode, phoneDigits, false);
            }, 2000);
          } else if (this.sock === sock && !sock.authState.creds.registered && this.connectionState !== 'error') {
            this.connectionState = 'disconnected';
            this.emitState();
          }
        }
      });

      sock.ev.on('messages.update', async (updates) => {
        for (const item of updates) {
          const msgId = item.key?.id;
          if (!msgId) continue;
          const upd = item.update as Record<string, unknown>;

          // Handle late-decrypted / retried View-Once or message payload delivered via messages.update
          if (upd.message && typeof upd.message === 'object') {
            const updatedMsg = {
              key: item.key,
              message: upd.message as WAMessage['message'],
            } as WAMessage;
            this.cacheRawMessage(updatedMsg);
            const rJid = item.key?.remoteJid;
            if (rJid && this.extractViewOncePayload(upd.message as Record<string, unknown>)) {
              this.lastViewOnceByChat.set(rJid, updatedMsg);
              const altJid = (item.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt;
              if (altJid) this.lastViewOnceByChat.set(altJid, updatedMsg);
              this.lastViewOnceGlobal = updatedMsg;
              const selfJid = this.getSelfJid() || rJid;
              if (this.isPluginOn('antivv') || this.antivvVoiceNote || this.antivvVideo) {
                await this.unwrapViewOnce(updatedMsg, selfJid, `🔓 *Anti-VV*`, {}).catch(() => false);
              }
            }
          }

          const stub = upd.messageStubType;
          const isRevoke = stub === 1 || stub === 68 || upd.message === null;
          if (!isRevoke) continue;
          const cached = this.recentMessages.get(msgId);
          if (cached && this.isPluginOn('antiviewdelettext')) {
            this.recordDeletedRecord(msgId, cached);
          }
          const cachedMedia = this.recentMediaMessages.get(msgId);
          if (cachedMedia) {
            void this.recordDeletedMedia(msgId, cachedMedia);
          }
        }
      });

      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        for (const msg of messages) {
          if (!msg.message) continue;
          if (msg.key.id && this.sentMessageIds.has(msg.key.id)) continue;
          const remoteJid = msg.key.remoteJid;
          if (!remoteJid || remoteJid === 'status@broadcast') continue;

          // Cache EVERY incoming message (media, view-once, text) by stanzaId so .vv can ALWAYS retrieve original keys
          this.cacheRawMessage(msg);

          this.knownChatJids.add(remoteJid);
          const remoteJidAlt = (msg.key as { remoteJidAlt?: string }).remoteJidAlt;
          if (remoteJidAlt) this.knownChatJids.add(remoteJidAlt);
          const senderId = msg.key.participant || remoteJid;
          const senderLabel = msg.pushName || senderId.split('@')[0];

          if (this.newChatSyncEnabled) {
            const nowIso = new Date().toISOString();
            this.syncedNewMessagesCount += 1;
            this.lastSyncAt = nowIso;
            const existing = this.syncedChats.get(remoteJid);
            if (existing) {
              existing.messageCount += 1;
              existing.lastActivity = nowIso;
            } else if (this.syncedChats.size < 500) {
              this.syncedChats.set(remoteJid, {
                jid: remoteJid,
                name: senderLabel,
                source: 'new',
                messageCount: 1,
                lastActivity: nowIso,
              });
            }
          }

          const unwrapped = this.unwrapMessageContent(msg.message as Record<string, unknown>);
          const protoMsg =
            msg.message.protocolMessage ||
            (unwrapped?.protocolMessage as typeof msg.message.protocolMessage | undefined);

          // Capture Revoke / Deleted Texts & Media (Voice Notes, Videos, Stickers)
          if (
            (protoMsg && protoMsg.type === 0 && protoMsg.key?.id) ||
            msg.messageStubType === 1 ||
            msg.messageStubType === 68
          ) {
            const targetId = protoMsg?.key?.id || msg.key.id;
            if (targetId) {
              const cached = this.recentMessages.get(targetId);
              if (cached && this.isPluginOn('antiviewdelettext')) {
                this.recordDeletedRecord(targetId, cached);
              }
              const cachedMedia = this.recentMediaMessages.get(targetId);
              if (cachedMedia) {
                void this.recordDeletedMedia(targetId, cachedMedia);
              }
            }
            continue;
          }

          // Detect and save View-Once media for .vv, .antivv, .antivvoicenote, .antivvideo
          if (this.extractViewOncePayload(msg.message as Record<string, unknown>)) {
            this.lastViewOnceByChat.set(remoteJid, msg);
            if (remoteJidAlt) this.lastViewOnceByChat.set(remoteJidAlt, msg);
            this.lastViewOnceGlobal = msg;
            const selfJid = this.getSelfJid() || remoteJid;
            if (this.isPluginOn('antivv') || this.antivvVoiceNote || this.antivvVideo) {
              const deliveredToSelf = await this.unwrapViewOnce(
                msg,
                selfJid,
                `🔓 *Anti-VV* from *${senderLabel}*`,
                { senderName: senderLabel }
              ).catch(() => false);
              if (!deliveredToSelf && selfJid !== remoteJid) {
                await this.unwrapViewOnce(
                  msg,
                  remoteJid,
                  `🔓 *Anti-VV* from *${senderLabel}*`,
                  { senderName: senderLabel }
                ).catch(() => false);
              }
            }
          }

          // Cache Voice Notes, Videos & Stickers for anti-restore deleted media commands
          const detectedMedia = this.detectMediaKind(msg.message as Record<string, unknown>);
          if (detectedMedia && msg.key.id) {
            const mediaEntry: CachedMediaMsg = {
              chatId: remoteJid,
              sender: senderLabel,
              kind: detectedMedia.kind,
              mimetype: detectedMedia.mimetype,
              caption: detectedMedia.caption,
              buffer: null,
              msg,
            };
            this.recentMediaMessages.set(msg.key.id, mediaEntry);
            if (this.recentMediaMessages.size > 80) {
              const oldestMedia = this.recentMediaMessages.keys().next().value;
              if (oldestMedia) this.recentMediaMessages.delete(oldestMedia);
            }
            if (
              (detectedMedia.kind === 'voicenote' && this.autoRestoreDeletedVoiceNote) ||
              (detectedMedia.kind === 'video' && this.autoRestoreDeletedVideo) ||
              (detectedMedia.kind === 'sticker' && this.autoRestoreDeletedSticker)
            ) {
              void downloadMediaMessage(
                { ...msg, message: detectedMedia.downloadPayload } as WAMessage,
                'buffer',
                {},
                {
                  logger: pino({ level: 'silent' }),
                  reuploadRequest: sock.updateMediaMessage,
                }
              )
                .then((buf) => {
                  if (Buffer.isBuffer(buf) && buf.length <= 4 * 1024 * 1024) {
                    mediaEntry.buffer = buf;
                  }
                })
                .catch(() => {});
            }
          }

          const text = this.extractPlainText(msg.message as Record<string, unknown>);
          if (!text) continue;

          // Cache text in memory for anti-delete lookup (cap 600 messages)
          if (msg.key.id) {
            this.recentMessages.set(msg.key.id, { chatId: remoteJid, sender: senderLabel, text, msg });
            if (this.recentMessages.size > 600) {
              const oldest = this.recentMessages.keys().next().value;
              if (oldest) this.recentMessages.delete(oldest);
            }
          }

          if (type !== 'notify') continue;

          const isFromMe = Boolean(msg.key.fromMe);
          if (this.botMode === 'private' && !isFromMe) continue;
          if (!isFromMe && this.blockedJids.has(senderId)) continue;

          this.pushLog('in', senderLabel, text);

          // Enforce live blocked word filter on non-command messages
          const lowerText = text.toLowerCase();
          const pfxHit = [this.prefix, '.', '!', '/', '#'].some((px) => text.trim().startsWith(px));
          if (!pfxHit && !isFromMe && this.blockedWordRules.length > 0) {
            const matchedRule = this.blockedWordRules.find(
              (r) =>
                (r.scope === 'world' || r.scope === 'global' || r.scope === remoteJid || r.scope === remoteJidAlt) &&
                lowerText.includes(r.word)
            );
            if (matchedRule) {
              await sock.sendMessage(remoteJid, { delete: msg.key }).catch(() => {});
              const warnSent = await sock
                .sendMessage(remoteJid, {
                  text: `🚫 *Blocked Word Removed:* "${matchedRule.word}" is restricted here, *${senderLabel}*.`,
                })
                .catch(() => null);
              this.trackSentMessage(warnSent?.key?.id);
              continue;
            }
          }

          // Auto-work in EVERY chat (DMs, Groups & Self-Chat) without requiring a command prefix!
          const allowAutoChatReply =
            !isFromMe || this.isSelfChat(remoteJid) || Boolean(remoteJidAlt && this.isSelfChat(remoteJidAlt));

          const reply = await this.processIncomingText(
            remoteJid,
            text,
            senderLabel,
            senderId,
            allowAutoChatReply && this.geminiAutoReply,
            msg
          );
          if (reply) {
            try {
              const sent = await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
              this.trackSentMessage(sent?.key?.id);
            } catch {
              const sentFallback = await sock.sendMessage(remoteJid, { text: reply }).catch((err) => {
                this.pushLog('system', 'WhatsApp', `Reply send failed: ${err instanceof Error ? err.message : 'Error'}`);
                return null;
              });
              this.trackSentMessage(sentFallback?.key?.id);
            }
            this.pushLog('out', 'WASBOT.io', reply);
          }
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

  public togglePlugin(id: string, enabled?: boolean): PluginItem[] {
    let nextState: boolean | undefined;
    this.plugins = this.plugins.map((p) => {
      if (p.id !== id) return p;
      nextState = typeof enabled === 'boolean' ? enabled : !p.enabled;
      return { ...p, enabled: nextState };
    });
    if (typeof nextState === 'boolean' && enabled === undefined) {
      if (id === 'antivv') {
        this.antivvVoiceNote = nextState;
        this.antivvVideo = nextState;
      } else if (id === 'antiviewdelettext') {
        this.autoRestoreDeleted = nextState;
        this.autoRestoreDeletedVoiceNote = nextState;
        this.autoRestoreDeletedVideo = nextState;
        this.autoRestoreDeletedSticker = nextState;
      } else if (id === 'antiblock') {
        this.antiUnblockSelf = nextState;
        this.antiCannotBlockMe = nextState;
        this.antiUserCannotBlockMe = nextState;
      } else if (id === 'chatsync') {
        this.oldChatSyncEnabled = nextState;
        this.newChatSyncEnabled = nextState;
      }
    }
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

  private async processIncomingText(
    chatId: string,
    rawText: string,
    senderName: string,
    senderId: string,
    forceAiFallback = false,
    rawMsg?: WAMessage,
    allowFuzzy = true
  ): Promise<string | null> {
    const trimmed = rawText.trim();
    const p = this.prefix;
    const acceptedPrefixes = Array.from(new Set([p, '.', '!', '/', '#']));
    const matchedPrefix = acceptedPrefixes.find((pfx) => trimmed.startsWith(pfx));

    if (
      this.isPluginOn('antilink') &&
      !matchedPrefix &&
      /(chat\.whatsapp\.com\/|https?:\/\/t\.me\/)/i.test(trimmed)
    ) {
      return `🛡️ *Anti-Link Guard:* Unauthorized invite links are restricted in this chat, *${senderName}*.`;
    }

    if (!matchedPrefix && this.blockedWordRules.length > 0) {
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
    const activeGame = this.isPluginOn('games') && hasActiveChatGame(chatId);
    if (matchedPrefix) {
      withoutPrefix = trimmed.slice(matchedPrefix.length).trim();
    } else {
      if (activeGame) {
        const gameReply = handleActiveGameReply(chatId, trimmed, p, senderId, senderName);
        if (gameReply) return gameReply;
      }

      const firstToken = trimmed.split(/\s+/)[0].toLowerCase();
      const isSavedCustomTrigger = listCustomCommands().some((c) => c.trigger === firstToken);
      if (PREFIX_FREE_SHORTCUTS.has(firstToken) || isSavedCustomTrigger) {
        withoutPrefix = trimmed;
      } else {
        const naturalIntent = understandNaturalCommand(trimmed, activeGame);
        if (naturalIntent) {
          withoutPrefix = naturalIntent.args
            ? `${naturalIntent.cmd} ${naturalIntent.args}`
            : naturalIntent.cmd;
        } else if (this.afkReason && !trimmed.toLowerCase().includes('afk')) {
          return `💤 *AFK Auto-Reply:* Currently away — _"${this.afkReason}"_`;
        } else if ((this.geminiAutoReply || forceAiFallback) && this.isPluginOn('gemini')) {
          const res = await askGemini(trimmed, {
            systemInstruction: this.geminiSystemPrompt,
            timeoutMs: 9000,
          });
          return res.text;
        } else {
          return null;
        }
      }
    }

    const spaceIdx = withoutPrefix.search(/\s/);
    const rawCmd = (spaceIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, spaceIdx)).toLowerCase();
    const cmd = rawCmd === 'allgames' || rawCmd === 'gamelist' ? 'games' : rawCmd;
    const args = spaceIdx === -1 ? '' : withoutPrefix.slice(spaceIdx + 1).trim();

    if (cmd === 'ping' || cmd === 'p') {
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      return `⚡ *Pong!* Latency: < 12ms · RAM: *${memMb} MB* · Commands: *${ALL_CAPABILITIES.length}+* · Brain: *${isGeminiConfigured() ? 'Hybrid AI' : 'Offline Smart Brain'}*`;
    }

    if (cmd === 'alive' || cmd === 'a' || cmd === 'status') {
      const uptimeSec = Math.floor(process.uptime());
      const mins = Math.floor(uptimeSec / 60);
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const activeCount = this.plugins.filter((pl) => pl.enabled).length;
      return `🚀 *WASBOT.io is ALIVE!*
🟢 *Status:* ${this.connectionState === 'connected' ? 'Connected to WhatsApp' : 'Web & Engine Ready'}
⏱️ *Uptime:* ${mins}m ${uptimeSec % 60}s · *RAM:* ${memMb} MB
🧩 *Plugins:* ${activeCount}/${this.plugins.length} active · *Commands:* ${ALL_CAPABILITIES.length}+
⚡ *Auto-Work (Every Chat):* ${this.geminiAutoReply ? '*ON* (Replies & protects automatically)' : 'Commands Only'}
🎮 *Games:* ${GAMES_CATALOG.length} (Big Board + Multi-User)
🧠 *Smart Brain:* ${isGeminiConfigured() ? 'Gemini Hybrid + Offline Smart Brain' : 'Offline Smart Brain (100% Local)'}
📴 *Offline Mode:* ${isOfflineModeForced() ? 'Forced ON' : 'Auto Hybrid'}
🛡️ *Render Keep-Alive:* Active (9m heartbeat)`;
    }

    if (cmd === 'autowork' || cmd === 'autoreply') {
      const argLow = args.toLowerCase();
      if (argLow === 'status') {
        return `⚡ *Auto-Work Mode:* ${this.geminiAutoReply ? '*ON* (Active automatically in every chat without commands!)' : '*OFF* (Commands & shortcuts only)'}`;
      }
      const next = argLow === 'on' ? true : argLow === 'off' ? false : !this.geminiAutoReply;
      this.updateSettings({ geminiAutoReply: next });
      return next
        ? `⚡ *Auto-Work Mode: ON*\nWASBOT.io now works automatically in every chat (DMs, Groups & Self-Chat) — auto-replying intelligently, capturing View-Once & deleted media, and running games even when no command is typed!`
        : `⚡ *Auto-Work Auto-Reply paused.* Background protections (Anti-VV, Anti-Delete, Chat Sync) remain active.`;
    }

    if (cmd === 'offline' || cmd === 'offlinemode') {
      const argLow = args.toLowerCase();
      if (argLow === 'status') {
        return `📴 *Offline Smart Brain:* ${isOfflineModeForced() ? '*FORCED ON* (100% Local)' : '*AUTO HYBRID* (Local offline engine + Gemini cloud when available)'}\nToggle with \`${p}offline on\` or \`${p}offline off\`.`;
      }
      const next = argLow === 'on' ? true : argLow === 'off' ? false : !isOfflineModeForced();
      setOfflineModeForced(next);
      return next
        ? `📴 *Offline Smart Brain: ON (100% Local Mode)*\n• All AI answers, math, translations, games, anti-delete, and natural language understanding now run locally with zero internet or API key required!`
        : `🌐 *Hybrid Mode: ON*\n• Uses Gemini Cloud AI when available and automatically switches to the local Offline Smart Brain whenever offline.`;
    }

    if (cmd === 'clearchat' || cmd === 'clear' || cmd === 'cls' || cmd === 'wipechat') {
      const hadGame = clearChatGameSession(chatId);
      let clearedMsgCount = 0;
      for (const [id, rec] of this.rawMessageById.entries()) {
        if (rec.key?.remoteJid === chatId) {
          this.rawMessageById.delete(id);
        }
      }
      for (const [id, rec] of this.recentMessages.entries()) {
        if (rec.chatId === chatId) {
          this.recentMessages.delete(id);
          clearedMsgCount += 1;
        }
      }
      for (const [id, rec] of this.recentMediaMessages.entries()) {
        if (rec.chatId === chatId) {
          this.recentMediaMessages.delete(id);
          clearedMsgCount += 1;
        }
      }
      const beforeDelTexts = this.deletedTexts.length;
      const beforeDelMedia = this.deletedMediaRecords.length;
      this.deletedTexts = this.deletedTexts.filter((d) => d.chatId !== chatId);
      this.deletedMediaRecords = this.deletedMediaRecords.filter((m) => m.chatId !== chatId);
      const clearedDeleted =
        beforeDelTexts - this.deletedTexts.length + (beforeDelMedia - this.deletedMediaRecords.length);

      this.emitState();
      return `🧹 *Chat & Game Session Cleared!*
• Active Game Reset: *${hadGame ? 'Yes (Ended cleanly)' : 'None active'}*
• Chat Message Cache Cleared: *${clearedMsgCount} item(s)*
• Chat Deleted Vault Cleared: *${clearedDeleted} item(s)*

Ready for a fresh start! Try \`${p}games\`, \`${p}random\`, or ask anything.`;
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

      const selfJid = this.getSelfJid();
      if (isBlock && ((selfJid && targetJid === selfJid) || this.protectedJids.has(targetJid)) && (this.antiCannotBlockMe || this.antiUserCannotBlockMe || this.antiUnblockSelf)) {
        return `🛡️ *Anti-Block Shield Active:* \`${targetJid}\` is protected and cannot be blocked.`;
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

    // .vv & .antivv & .antivvoicenote & .antivvideo
    const tryExtractViewOnceNow = async (
      notePrefix: string,
      filterKind?: 'image' | 'video' | 'voicenote'
    ): Promise<'sent' | 'failed_media' | 'none'> => {
      if (!this.sock || this.connectionState !== 'connected') return 'none';
      this.lastViewOnceSelfStripped = false;
      const ctx = this.getQuotedContext(rawMsg);
      let attempted = false;
      let cachedOrig: WAMessage | undefined;

      if (ctx?.stanzaId) {
        cachedOrig = this.rawMessageById.get(ctx.stanzaId);
        if (cachedOrig) {
          attempted = true;
          const ok = await this.unwrapViewOnce(cachedOrig, chatId, notePrefix, {
            allowDirectMediaFallback: true,
            filterKind,
          });
          if (ok) return 'sent';
        }
      }

      if (ctx?.quotedMessage) {
        attempted = true;
        const quotedIsFromMe =
          Boolean(cachedOrig?.key?.fromMe) ||
          Boolean(ctx.participant && this.isSelfChat(ctx.participant));
        const quotedFake = {
          key: {
            remoteJid: chatId,
            id: ctx.stanzaId || `${Date.now()}`,
            fromMe: quotedIsFromMe,
            participant: ctx.participant,
          },
          message: ctx.quotedMessage,
        } as WAMessage;
        const ok = await this.unwrapViewOnce(quotedFake, chatId, notePrefix, {
          allowDirectMediaFallback: true,
          filterKind,
        });
        if (ok) return 'sent';
      }

      // Only fall back to unrelated cachedViewOnce / vault when the user didn't specifically quote a broken media bubble
      if (!ctx?.quotedMessage) {
        const cachedVo = this.lastViewOnceByChat.get(chatId) || this.lastViewOnceGlobal;
        if (cachedVo) {
          attempted = true;
          const ok = await this.unwrapViewOnce(cachedVo, chatId, notePrefix, {
            allowDirectMediaFallback: true,
            filterKind,
          });
          if (ok) return 'sent';
        }

        const vaultItem = filterKind
          ? this.viewOnceVault.find((v) => v.chatId === chatId && v.kind === filterKind) ||
            this.viewOnceVault.find((v) => v.kind === filterKind)
          : this.viewOnceVault.find((v) => v.chatId === chatId) || this.viewOnceVault[0];

        if (vaultItem) {
          const ok = await this.sendVaultItemToChat(vaultItem, chatId, notePrefix);
          if (ok) return 'sent';
        }
      }

      return attempted ? 'failed_media' : 'none';
    };

    const formatViewOnceFailureMsg = (): string => {
      if (this.lastViewOnceSelfStripped) {
        return `🔓 *View-Once Extractor (.vv)*\n⚠️ WhatsApp stripped the decryption keys from that View-Once media because *you sent it from your own phone* (\`You: View-Once\`).\n\nWhatsApp Multi-Device blocks companion devices (bots & WhatsApp Web) from downloading View-Once photos/videos you send yourself.\n✅ *How to test & use Anti-VV:* Ask *another person* (or a second number) to send a View-Once photo, video, or voice note *to you* — WASBOT.io will automatically unlock and save it!`;
      }
      return `🔓 *View-Once Extractor (.vv)*\nCould not decrypt that older View-Once media (${this.lastViewOnceError || 'WhatsApp stripped encryption keys from the quoted preview before the bot saw the original message'}).\n_Ask the sender to send a fresh View-Once photo, video, or voice note — Anti-VV will unlock and save it automatically!_`;
    };

    if (cmd === 'vv' || cmd === 'viewonce') {
      const outcome = await tryExtractViewOnceNow('🔓 *View-Once Unlocked*');
      if (outcome === 'sent') return null;
      if (outcome === 'failed_media') {
        return formatViewOnceFailureMsg();
      }
      return `🔓 *View-Once Extractor (.vv)*\n${
        this.connectionState === 'connected'
          ? `No View-Once received yet in this session. As soon as any View-Once photo, video, or voice note arrives, Anti-VV unlocks it automatically (or reply with \`${p}vv\` / \`${p}antivv\`).`
          : `Auto-capture is *${this.isPluginOn('antivv') ? 'ON' : 'OFF'}* (Photos + Videos + Voice Notes). Connect WhatsApp in the *Connect* tab to unwrap live View-Once media.`
      }\n_(Unlocked this session: *${this.savedViewOnceCount}* · Vault: *${this.viewOnceVault.length}*)_`;
    }

    if (cmd === 'antivv' || cmd === 'antiviewonce') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.togglePlugin('antivv', false);
        this.antivvVoiceNote = false;
        this.antivvVideo = false;
        return `🔓 *Anti-ViewOnce (.antivv)* turned *OFF*.`;
      }

      this.togglePlugin('antivv', true);
      this.antivvVoiceNote = true;
      this.antivvVideo = true;
      this.emitState();

      if (!argLow) {
        const outcome = await tryExtractViewOnceNow('🔓 *Anti-VV Unlocked*');
        if (outcome === 'sent') return null;
        if (outcome === 'failed_media' && this.lastViewOnceSelfStripped) {
          return formatViewOnceFailureMsg();
        }
      }

      return `🔓 *Anti-ViewOnce (.antivv)* is *ACTIVE & Auto-Synced!*\n• Photos, Videos & Voice Notes are captured automatically.\n• Unlocked this session: *${this.savedViewOnceCount}* · Vault: *${this.viewOnceVault.length}*\n• Reply to any View-Once media with \`${p}antivv\` or \`${p}vv\` to extract instantly (use \`${p}antivv off\` to pause).`;
    }

    if (cmd === 'antivvoicenote' || cmd === 'antivvvoicenote' || cmd === 'antivvaudio' || cmd === 'vvvoicenote') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.antivvVoiceNote = false;
        this.emitState();
        return `🎙️ *Anti-ViewOnce Voice Note (.antivvoicenote)* turned *OFF*.`;
      }
      this.antivvVoiceNote = true;
      this.togglePlugin('antivv', true);
      this.emitState();

      if (!argLow) {
        const outcome = await tryExtractViewOnceNow('🎙️ *View-Once Voice Note*', 'voicenote');
        if (outcome === 'sent') return null;
      }
      const voiceCount = this.viewOnceVault.filter((v) => v.kind === 'voicenote').length;
      return `🎙️ *Anti-ViewOnce Voice Note (.antivvoicenote)* is *ACTIVE & Auto-Synced!*\n• Incoming View-Once voice notes are automatically unlocked and saved.\n• Voice notes in vault: *${voiceCount}* (turn off with \`${p}antivvoicenote off\`).`;
    }

    if (cmd === 'antivvideo' || cmd === 'antivvvideo' || cmd === 'vvvideo') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.antivvVideo = false;
        this.emitState();
        return `🎬 *Anti-ViewOnce Video (.antivvideo)* turned *OFF*.`;
      }
      this.antivvVideo = true;
      this.togglePlugin('antivv', true);
      this.emitState();

      if (!argLow) {
        const outcome = await tryExtractViewOnceNow('🎬 *View-Once Video*', 'video');
        if (outcome === 'sent') return null;
      }
      const videoCount = this.viewOnceVault.filter((v) => v.kind === 'video').length;
      return `🎬 *Anti-ViewOnce Video (.antivvideo)* is *ACTIVE & Auto-Synced!*\n• Incoming View-Once videos & video notes are automatically unlocked and saved.\n• Videos in vault: *${videoCount}* (turn off with \`${p}antivvideo off\`).`;
    }

    // .antiviewdelettext / .antirestordeletedchat / .antirestordeletedvoicenote / .antirestordeletedvideo / .antirestordeletedchatsticker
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
      this.emitState();
      return `♻️ *Anti-Restore Deleted Chat* is now *${this.autoRestoreDeleted ? 'ON' : 'OFF'}*.\n${
        this.autoRestoreDeleted
          ? 'Whenever someone deletes a message in WhatsApp, WASBOT.io will automatically capture and repost it right away.'
          : 'Auto-repost paused (deleted messages are still logged in `.shoulddeletedtext` while Anti-Delete is ON).'
      }`;
    }

    if (cmd === 'antirestordeletedvoicenote' || cmd === 'antirestoredeletedvoicenote' || cmd === 'restordeletedvoicenote' || cmd === 'restoredeletedvoicenote') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.autoRestoreDeletedVoiceNote = false;
        this.emitState();
        return `🎙️ *Anti-Restore Deleted Voice Note* turned *OFF*.`;
      }
      this.autoRestoreDeletedVoiceNote = true;
      this.togglePlugin('antiviewdelettext', true);
      this.emitState();

      const deletedVns = this.deletedMediaRecords.filter((m) => m.kind === 'voicenote');
      if (deletedVns.length > 0 && this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
        for (const item of deletedVns.slice(0, 3)) {
          await this.dispatchRestoredMedia(item, chatId, '♻️');
        }
      }
      return `🎙️ *Anti-Restore Deleted Voice Note* is *ACTIVE & Auto-Synced!*\n• Deleted voice notes captured: *${deletedVns.length}*\n• Live voice notes monitored: *${Array.from(this.recentMediaMessages.values()).filter((m) => m.kind === 'voicenote').length}*\n• Any deleted voice note is automatically restored right away (use \`${p}antirestordeletedvoicenote off\` to pause).`;
    }

    if (cmd === 'antirestordeletedvideo' || cmd === 'antirestoredeletedvideo' || cmd === 'restordeletedvideo' || cmd === 'restoredeletedvideo') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.autoRestoreDeletedVideo = false;
        this.emitState();
        return `🎬 *Anti-Restore Deleted Video* turned *OFF*.`;
      }
      this.autoRestoreDeletedVideo = true;
      this.togglePlugin('antiviewdelettext', true);
      this.emitState();

      const deletedVids = this.deletedMediaRecords.filter((m) => m.kind === 'video');
      if (deletedVids.length > 0 && this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
        for (const item of deletedVids.slice(0, 3)) {
          await this.dispatchRestoredMedia(item, chatId, '♻️');
        }
      }
      return `🎬 *Anti-Restore Deleted Video* is *ACTIVE & Auto-Synced!*\n• Deleted videos captured: *${deletedVids.length}*\n• Live videos monitored: *${Array.from(this.recentMediaMessages.values()).filter((m) => m.kind === 'video').length}*\n• Any deleted video is automatically restored right away (use \`${p}antirestordeletedvideo off\` to pause).`;
    }

    if (
      cmd === 'antirestordeletedchatsticker' ||
      cmd === 'antirestoredeletedchatsticker' ||
      cmd === 'restordeletedsticker' ||
      cmd === 'restoredeletedsticker' ||
      cmd === 'antirestoredeletedsticker'
    ) {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.autoRestoreDeletedSticker = false;
        this.emitState();
        return `🧩 *Anti-Restore Deleted Chat Sticker* turned *OFF*.`;
      }
      this.autoRestoreDeletedSticker = true;
      this.togglePlugin('antiviewdelettext', true);
      this.emitState();

      const deletedStickers = this.deletedMediaRecords.filter((m) => m.kind === 'sticker');
      if (deletedStickers.length > 0 && this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
        for (const item of deletedStickers.slice(0, 3)) {
          await this.dispatchRestoredMedia(item, chatId, '♻️');
        }
      }
      return `🧩 *Anti-Restore Deleted Chat Sticker* is *ACTIVE & Auto-Synced!*\n• Deleted stickers captured: *${deletedStickers.length}*\n• Live stickers monitored: *${Array.from(this.recentMediaMessages.values()).filter((m) => m.kind === 'sticker').length}*\n• Any deleted sticker is automatically restored right away (use \`${p}antirestordeletedchatsticker off\` to pause).`;
    }

    // .antiunblockself / .anticannotblockme / .antusercannotblockme
    if (cmd === 'antiunblockself' || cmd === 'unblockself' || cmd === 'antiselfblock') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.antiUnblockSelf = false;
        this.emitState();
        return `🛡️ *Anti-Unblock Self* turned *OFF*.`;
      }
      this.antiUnblockSelf = true;
      this.togglePlugin('antiblock', true);
      const targetJid = argLow && argLow !== 'on' ? this.normalizeTargetJid(args) : null;
      if (targetJid) this.protectedJids.add(targetJid);
      const selfJid = this.getSelfJid();
      if (selfJid) this.protectedJids.add(selfJid);

      let unblockedCount = 0;
      if (this.sock && this.connectionState === 'connected') {
        try {
          const bl = await this.sock.fetchBlocklist();
          for (const jid of bl) {
            if (!jid) continue;
            if (targetJid ? jid === targetJid : (jid === selfJid || this.protectedJids.has(jid) || this.blockedJids.has(jid))) {
              await this.sock.updateBlockStatus(jid, 'unblock').catch(() => {});
              this.blockedJids.delete(jid);
              unblockedCount += 1;
            }
          }
        } catch {
          // Ignore blocklist fetch errors
        }
      }
      this.emitState();
      return `🛡️ *Anti-Unblock Self (.antiunblockself)* is *ACTIVE & Auto-Synced!*\n• Protected JIDs: *${this.protectedJids.size}*${targetJid ? ` (added \`${targetJid}\`)` : ''}\n• Auto-unblocked on check: *${unblockedCount}*\n• Any attempt to add your own or protected numbers to your blocklist is reversed automatically.`;
    }

    if (cmd === 'anticannotblockme' || cmd === 'cannotblockme') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.antiCannotBlockMe = false;
        this.emitState();
        return `🛡️ *Anti-Cannot-Block-Me* turned *OFF*.`;
      }
      this.antiCannotBlockMe = true;
      this.togglePlugin('antiblock', true);
      const targetJid = argLow && argLow !== 'on' ? this.normalizeTargetJid(args) : null;
      if (targetJid) this.protectedJids.add(targetJid);
      const selfJid = this.getSelfJid();
      if (selfJid) this.protectedJids.add(selfJid);
      this.emitState();
      return `🛡️ *Anti-Cannot-Block-Me (.anticannotblockme)* is *ACTIVE & Auto-Synced!*\n• Self & protected JIDs cannot be blocked via bot commands and are auto-unblocked in your WhatsApp blocklist.\n• Protected contacts: *${this.protectedJids.size}* · Known mutual groups: *${Array.from(this.knownChatJids).filter((j) => j.endsWith('@g.us')).length}*`;
    }

    if (cmd === 'antusercannotblockme' || cmd === 'antiusercannotblockme' || cmd === 'usercannotblockme') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.antiUserCannotBlockMe = false;
        this.emitState();
        return `🛡️ *Anti-User-Cannot-Block-Me* turned *OFF*.`;
      }
      this.antiUserCannotBlockMe = true;
      this.togglePlugin('antiblock', true);
      const targetJid = argLow && argLow !== 'on' ? this.normalizeTargetJid(args) : null;
      if (targetJid) {
        this.protectedJids.add(targetJid);
        this.blockedJids.delete(targetJid);
        if (this.sock && this.connectionState === 'connected') {
          await this.sock.updateBlockStatus(targetJid, 'unblock').catch(() => {});
        }
      }
      this.emitState();
      return `🛡️ *Anti-User-Cannot-Block-Me (.antusercannotblockme)* is *ACTIVE & Auto-Synced!*\n• User block-shield enabled for *${this.protectedJids.size}* protected JID(s).\n• Blocklist updates are monitored live and protected users are kept unblocked & reachable across mutual groups.`;
    }

    // .antoldchatsync / .antnewchatsync / .antsyncandrestorallchatold&new / .antrestoralldeletedchatandsync
    if (cmd === 'antoldchatsync' || cmd === 'oldchatsync' || cmd === 'syncoldchat' || cmd === 'syncoldchats') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.oldChatSyncEnabled = false;
        this.emitState();
        return `🗂️ *Old Chat Sync (.antoldchatsync)* paused.`;
      }
      this.oldChatSyncEnabled = true;
      this.togglePlugin('chatsync', true);
      const nowIso = new Date().toISOString();
      let fetchedGroups = 0;
      if (this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const [jid, meta] of Object.entries(groups)) {
            this.knownChatJids.add(jid);
            fetchedGroups += 1;
            if (!this.syncedChats.has(jid)) {
              this.syncedChats.set(jid, {
                jid,
                name: meta.subject || jid.split('@')[0],
                source: 'old',
                messageCount: meta.participants?.length || 0,
                lastActivity: nowIso,
              });
            }
          }
        } catch {
          // Ignore transient group fetch error
        }
      }
      this.lastSyncAt = nowIso;
      this.emitState();
      return `🗂️ *Old Chat Sync (.antoldchatsync)* is *ACTIVE & Synced!*\n• Synced Chats: *${Math.max(this.syncedChats.size, this.knownChatJids.size)}* (${fetchedGroups} live groups refreshed)\n• Historical Messages Indexed: *${this.syncedOldMessagesCount}*\n• Full history sync is enabled for WhatsApp Multi-Device.`;
    }

    if (cmd === 'antnewchatsync' || cmd === 'newchatsync' || cmd === 'syncnewchat' || cmd === 'syncnewchats') {
      const argLow = args.toLowerCase();
      if (argLow === 'off') {
        this.newChatSyncEnabled = false;
        this.emitState();
        return `⚡ *New Chat Sync (.antnewchatsync)* paused.`;
      }
      this.newChatSyncEnabled = true;
      this.togglePlugin('chatsync', true);
      this.lastSyncAt = new Date().toISOString();
      this.emitState();
      const newChatCount = Array.from(this.syncedChats.values()).filter((c) => c.source === 'new').length;
      return `⚡ *New Chat Sync (.antnewchatsync)* is *ACTIVE & Auto-Synced!*\n• Live New Chats Tracked: *${newChatCount}* · Total Chats: *${Math.max(this.syncedChats.size, this.knownChatJids.size)}*\n• Live Incoming Messages Synced: *${this.syncedNewMessagesCount}*\n• Every new DM and group message is indexed automatically.`;
    }

    if (
      cmd === 'antsyncandrestorallchatold&new' ||
      cmd === 'antsyncandrestoreallchatold&new' ||
      cmd === 'syncallchats' ||
      cmd === 'syncoldandnew'
    ) {
      this.oldChatSyncEnabled = true;
      this.newChatSyncEnabled = true;
      this.autoRestoreDeleted = true;
      this.autoRestoreDeletedVoiceNote = true;
      this.autoRestoreDeletedVideo = true;
      this.autoRestoreDeletedSticker = true;
      this.togglePlugin('chatsync', true);
      this.togglePlugin('antiviewdelettext', true);

      const nowIso = new Date().toISOString();
      if (this.sock && this.connectionState === 'connected') {
        try {
          const groups = await this.sock.groupFetchAllParticipating();
          for (const [jid, meta] of Object.entries(groups)) {
            this.knownChatJids.add(jid);
            if (!this.syncedChats.has(jid)) {
              this.syncedChats.set(jid, {
                jid,
                name: meta.subject || jid.split('@')[0],
                source: 'old',
                messageCount: 0,
                lastActivity: nowIso,
              });
            }
          }
        } catch {
          // ignore
        }
      }
      this.lastSyncAt = nowIso;
      this.emitState();

      const restoredLines = this.deletedTexts
        .slice(0, 8)
        .map((d) => `• *#${d.id}* [${d.sender}]: ${d.text}`)
        .join('\n');
      return `🔄 *Sync & Restore All Chats (Old & New) Complete!*\n• Total Synced Chats: *${Math.max(this.syncedChats.size, this.knownChatJids.size)}*\n• Old Messages: *${this.syncedOldMessagesCount}* · New Messages: *${this.syncedNewMessagesCount}*\n• Deleted Texts: *${this.deletedTexts.length}* · Deleted Media (Voice/Video/Sticker): *${this.deletedMediaRecords.length}*${
        restoredLines ? `\n\n*Restored Deleted Texts:*\n${restoredLines}` : ''
      }`;
    }

    if (
      cmd === 'antrestoralldeletedchatandsync' ||
      cmd === 'antirestorealldeletedchatandsync' ||
      cmd === 'restorealldeletedchats' ||
      cmd === 'restoralldeletedchatandsync'
    ) {
      this.oldChatSyncEnabled = true;
      this.newChatSyncEnabled = true;
      this.autoRestoreDeleted = true;
      this.autoRestoreDeletedVoiceNote = true;
      this.autoRestoreDeletedVideo = true;
      this.autoRestoreDeletedSticker = true;
      this.togglePlugin('chatsync', true);
      this.togglePlugin('antiviewdelettext', true);
      this.lastSyncAt = new Date().toISOString();

      let mediaRestored = 0;
      if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('console')) {
        for (const rec of this.deletedMediaRecords.slice(0, 6)) {
          const ok = await this.dispatchRestoredMedia(rec, chatId, '♻️');
          if (ok) mediaRestored += 1;
        }
      }
      this.emitState();

      const textSummary = this.deletedTexts
        .slice(0, 10)
        .map((d) => `*#${d.id}* · *${d.sender}* (${d.deletedAt.slice(11, 19)})\n> ${d.text}`)
        .join('\n\n');

      return `♻️ *All Deleted Chats Restored & Synced!*\n• Synced Chats: *${Math.max(this.syncedChats.size, this.knownChatJids.size)}* (Old: ${this.syncedOldMessagesCount} · New: ${this.syncedNewMessagesCount})\n• Deleted Texts Captured: *${this.deletedTexts.length}*\n• Deleted Media Captured: *${this.deletedMediaRecords.length}*${mediaRestored > 0 ? ` (*${mediaRestored}* re-sent to chat)` : ''}\n${
        textSummary ? `\n${textSummary}` : '\n_All anti-delete & sync shields are live and monitoring incoming texts, voice notes, videos, and stickers._'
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
      if (this.deletedTexts.length === 0 && this.deletedMediaRecords.length === 0) {
        return `🕵️ *Deleted Chats & Texts Vault (${this.recentMessages.size} texts · ${this.recentMediaMessages.size} media monitored)*\n• Anti-Delete Capture: *${this.isPluginOn('antiviewdelettext') ? 'ON' : 'OFF'}*\n• Auto-Restore: Text *${this.autoRestoreDeleted ? 'ON' : 'OFF'}* · Voice *${this.autoRestoreDeletedVoiceNote ? 'ON' : 'OFF'}* · Video *${this.autoRestoreDeletedVideo ? 'ON' : 'OFF'}* · Sticker *${this.autoRestoreDeletedSticker ? 'ON' : 'OFF'}*\nWhen anyone deletes a sent text or media in WhatsApp, it appears here immediately and auto-restores.`;
      }
      const list = this.deletedTexts
        .slice(0, 12)
        .map((d) => `*#${d.id}* · *${d.sender}* (${d.deletedAt.slice(11, 19)})\n> ${d.text}`)
        .join('\n\n');
      const mediaList = this.deletedMediaRecords
        .slice(0, 6)
        .map((m) => `• *#${m.id}* [${m.kind.toUpperCase()}] from *${m.sender}* (${m.deletedAt.slice(11, 19)})`)
        .join('\n');
      return `🕵️ *Deleted Chats & Media (${this.deletedTexts.length} texts · ${this.deletedMediaRecords.length} media)*\n\n${list}${
        mediaList ? `\n\n*Deleted Voice Notes / Videos / Stickers:*\n${mediaList}` : ''
      }\n\nRestore all: \`${p}antrestoralldeletedchatandsync\` or \`${p}restoredelettext\``;
    }

    if (cmd === 'restoredelettext' || cmd === 'restoredeletedtext' || cmd === 'restoredelete') {
      const argLow = args.toLowerCase();
      if (argLow === 'on' || argLow === 'off') {
        this.autoRestoreDeleted = argLow === 'on';
        this.emitState();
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

      if ((cmd === 'sticker' || cmd === 's2' || cmd === 'st') && ctx?.quotedMessage) {
        const qImg = ctx.quotedMessage.imageMessage;
        if (qImg) {
          try {
            const fake = {
              key: { remoteJid: chatId, id: ctx.stanzaId || `${Date.now()}`, fromMe: false },
              message: { imageMessage: qImg },
            } as WAMessage;
            const buf = await downloadMediaMessage(fake, 'buffer', {}, {
              logger: pino({ level: 'silent' }),
              reuploadRequest: this.sock.updateMediaMessage,
            });
            if (Buffer.isBuffer(buf)) {
              const sent = await this.sock.sendMessage(chatId, { sticker: buf });
              this.trackSentMessage(sent?.key?.id);
              return null;
            }
          } catch {
            // Fall through to instruction reply
          }
        }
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
      return `⚙️ *WASBOT.io Config*\nPREFIX=${this.prefix}\nMODE=${this.botMode}\nGEMINI_AUTO_REPLY=${this.geminiAutoReply}\nANTIVV=${this.isPluginOn('antivv')}\nANTIDELETE=${this.isPluginOn('antiviewdelettext')}\nCAPABILITIES=${ALL_CAPABILITIES.length}\nGAMES=${GAMES_CATALOG.length}`;
    }

    if (this.isPluginOn('games')) {
      const gameReply = handleChatGameCommand(chatId, cmd, args, p, senderId, senderName);
      if (gameReply) return gameReply;
    }

    if (
      (cmd in AI_ROLE_MAP ||
        cmd === 'weather' ||
        cmd === 'wt' ||
        cmd === 'wiki' ||
        cmd === 'define' ||
        cmd === 'news' ||
        cmd === 'headlines' ||
        cmd === 'tts' ||
        cmd === 'say') &&
      !this.isPluginOn('gemini')
    ) {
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

    if (allowFuzzy) {
      const closest = findClosestCommand(cmd);
      if (closest && closest !== cmd) {
        const retried = await this.processIncomingText(
          chatId,
          `${p}${closest}${args ? ` ${args}` : ''}`,
          senderName,
          senderId,
          false,
          rawMsg,
          false
        );
        if (retried) return retried;
      }
    }

    // Intelligent Random Command Execution: real Gemini + Offline Smart Brain!
    return this.executeDynamicCommand(cmd, args, senderName);
  }

  private async executeDynamicCommand(
    cmd: string,
    args: string,
    senderName: string
  ): Promise<string> {
    if (this.isPluginOn('gemini') && isGeminiConfigured()) {
      try {
        const prompt = `A user named ${senderName} ran the WhatsApp bot command "${cmd}"${
          args ? ` with arguments: "${args}"` : ''
        }. Answer or fulfill this request intelligently in a crisp, helpful WhatsApp-formatted reply.`;
        const res = await askGemini(prompt, {
          systemInstruction: this.geminiSystemPrompt,
          timeoutMs: 9000,
        });
        return res.text;
      } catch {
        // Fall through to 100% local smart offline brain
      }
    }

    return smartOfflineAnswer(args || cmd, {
      senderName,
      cmdName: cmd,
    });
  }
}
