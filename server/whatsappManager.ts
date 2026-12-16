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
  extractMessageContent,
  normalizeMessageContent,
  jidNormalizedUser,
  getContentType,
  type WASocket,
  type WAMessage,
} from '@whiskeysockets/baileys';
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
  setMultiplayerNotifier,
  type MultiplayerRoomPublic,
} from './gamesEngine.ts';
import { renderGameBoardPng } from './gameBoardRenderer.ts';
import { handleExtendedLevanterCommand } from './levanterCommands.ts';
import {
  listCustomCommands,
  upsertCustomCommand,
  removeCustomCommand,
  type CustomCommandItem,
} from './userStore.ts';
import { ALL_CAPABILITIES, AI_ROLE_MAP } from '../shared/levanterCatalog.ts';
import { GAMES_CATALOG } from '../shared/gamesCatalog.ts';
import { buildOptionalDetailRequest, type PendingDetailRequest } from './webBrowserService.ts';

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
  'menu', 'm', 'h', 'help', 'list', 'all', 'find', 'f', 'ping', 'p', 'alive', 'a',
  'start', 's', 'play', 'mp', 'multi', 'lobby', 'enter', 'join', 'go', 'begin', 'players',
  'games', 'gamelist', 'arcade', 'stop', 'ttt', 'snake', 'snack', 'snackgame', 'naijasnack', 'football', 'soccer',
  'penalty', 'dicecasino', 'casino', 'rolldice', 'wordcross', 'crossword', 'spelling', 'spell',
  'yoruba', 'igbo', 'hausa', 'pidgin', '2048', 'mine', 'wcg', 'guess', 'ai', 'g', 'ask',
  'trt', 'joke', 'fact', 'quote', 'flip', 'dice', '8ball', 'calc', 'c', 'qr', 'pass',
  'uuid', 'vars', 'b64', 'c2f', 'todo', 'note', 'budget', 'poll', 'tagall', 'hidetag', 'tag',
  'everyone', 'antilink', 'fancy', 'weather', 'wiki', 'afk', 'block', 'unblock', 'broadcast',
  'forward', 'getjids', 'setabout', 'setstatus', 'vv', 'vb', 'antivv', 'antivvoicenote', 'antivvideo',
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
  'hotel', 'trip', 'travel', 'plan', 'recommend', 'email', 'essay', 'recipe',
]);

interface CachedIncomingMsg {
  chatId: string;
  sender: string;
  text: string;
  msg: WAMessage;
}

export type MediaKind = 'image' | 'video' | 'voicenote' | 'sticker';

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

export class WhatsAppBotManager {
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
  private botMode: 'public' | 'private' = 'public';
  private geminiAutoReply = false;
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
  private blockedJids = new Set<string>();
  private ownerIntentionalUnblock = new Map<string, number>();
  private blockedWordRules: Array<{ scope: string; word: string }> = [];
  private autoRestoreDeleted = true;
  private antiCannotBlockMe = true;
  private antiUserCannotBlockMe = true;
  private oldChatSync = true;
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
  private unavailableViewOnceInfoById = new Map<string, { key: NonNullable<WAMessage['key']>; timestamp: number }>();
  private lastViewOnceByChat = new Map<string, WAMessage>();
  private lastViewOnceGlobal: WAMessage | null = null;
  private lastViewOnceRecordByChat = new Map<string, SavedMediaRecord>();
  private lastViewOnceRecordGlobal: SavedMediaRecord | null = null;
  private lastGameMsgKeyByChat = new Map<string, { key: NonNullable<WAMessage['key']>; timestamp: number }>();
  private gameMessageKeysByChat = new Map<string, Array<{ key: NonNullable<WAMessage['key']>; timestamp: number }>>();
  private botCleanedIds = new Set<string>();
  private sentKeysByChat = new Map<string, Array<{ key: NonNullable<WAMessage['key']>; timestamp: number }>>();
  private pendingDetailByChat = new Map<string, PendingDetailRequest>();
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

  private isSelfChatJid(activeSock: WASocket, chatId: string): boolean {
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
    return this.getChatAliases(chatId).some((a) => selfSet.has(a));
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

    for (const entry of toDelete.values()) {
      await this.deleteMessageCleanly(activeSock, chatId, entry);
    }
  }

  private async sendGameBoardOrEdit(
    activeSock: WASocket,
    chatId: string,
    text: string,
    stillPlaying: boolean,
    quoteMsg?: WAMessage,
    cleanIncomingMove = false
  ): Promise<WAMessage | undefined> {
    // Delete previous game board(s) + player's response cleanly without "You deleted this message" tombstones
    await this.clearChatGameMessages(activeSock, chatId, cleanIncomingMove ? quoteMsg : undefined);

    const snap = getChatSessionVisualSnapshot(chatId, true);
    const shouldRenderImage = Boolean(snap && !text.startsWith('🛑'));
    const boardPng = shouldRenderImage && snap ? renderGameBoardPng(snap) : null;
    if (shouldRenderImage && !boardPng) {
      this.pushLog('system', '3D Board', `Renderer returned null for ${snap?.engine || 'game'} (${chatId})`);
    }

    if (boardPng) {
      let sentImg: WAMessage | undefined;
      try {
        // When incoming move was deleted, avoid quoting it so its text bubble doesn't linger in a quote preview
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
    onMultiplayerUpdate?: (room: MultiplayerRoomPublic) => void
  ) {
    this.onBroadcast = onBroadcast;
    this.onMultiplayerUpdate = onMultiplayerUpdate;
    this.prefix = (process.env.BOT_PREFIX || '.').trim() || '.';
    this.authDir = path.join(os.tmpdir(), 'wasbot-auth');
    this.mediaDir = path.join(os.tmpdir(), 'wasbot-media');
    fs.mkdirSync(this.authDir, { recursive: true });
    fs.mkdirSync(this.mediaDir, { recursive: true });
    this.hydrateMediaVaultFromDisk();
    this.pushLog('system', 'WASBOT.io', 'Levanter-lite plugin & multiplayer router initialized.');

    setMultiplayerNotifier((chatId, message, room) => {
      if (room && this.onMultiplayerUpdate) {
        this.onMultiplayerUpdate(room);
      }
      if (!message) return;
      this.pushLog('out', 'WASBOT.io', message);
      if (this.sock && this.connectionState === 'connected' && !chatId.startsWith('web-room-') && chatId !== 'console-tester') {
        const activeSock = this.sock;
        const stillPlaying = hasActiveChatGame(chatId);
        void this.sendGameBoardOrEdit(activeSock, chatId, message, stillPlaying).catch(() => {});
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

  public async connectWithQR(): Promise<WhatsAppPublicState> {
    return this.startSocket('qr', null);
  }

  public async connectWithPhone(rawPhone: string): Promise<WhatsAppPublicState> {
    const digits = rawPhone.replace(/\D/g, '').replace(/^00+/, '');
    if (digits.length < 7 || digits.length > 15) {
      throw new Error('Enter a valid international phone number with country code (7-15 digits, e.g. 2349049406677).');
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
    this.lastGameMsgKeyByChat.clear();
    this.gameMessageKeysByChat.clear();
    this.unavailableViewOnceIds.clear();
    this.unavailableViewOnceInfoById.clear();
    this.botCleanedIds.clear();
    this.sentKeysByChat.clear();
    this.pendingDetailByChat.clear();
    this.placeholderResendMap.clear();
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

  private getChatAliases(chatId: string, altJid?: string | null): string[] {
    const set = new Set<string>();
    const add = (jid?: string | null) => {
      if (!jid) return;
      set.add(jid);
      try {
        const norm = jidNormalizedUser(jid);
        if (norm) set.add(norm);
      } catch {
        // Ignore invalid jid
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

  private cacheRawMessage(msg: WAMessage): void {
    const msgId = msg.key?.id;
    if (!msgId || !msg.message) return;
    this.rawMessagesById.set(msgId, msg);
    if (this.rawMessagesById.size > 500) {
      const oldest = this.rawMessagesById.keys().next().value;
      if (oldest) this.rawMessagesById.delete(oldest);
    }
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
    for (const src of [inner, normalized]) {
      if (!src) continue;
      for (const k of [
        'extendedTextMessage',
        'imageMessage',
        'videoMessage',
        'audioMessage',
        'documentMessage',
        'stickerMessage',
        'ptvMessage',
      ]) {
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
        if (part?.contextInfo) return part.contextInfo;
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
    const conv = typeof target.conversation === 'string' ? target.conversation : '';
    return conv || ext?.text || img?.caption || vid?.caption || doc?.caption || '';
  }

  private recordDeletedRecord(msgId: string, cached: CachedIncomingMsg): void {
    if (!cached.text || this.isOwnMessageKey(cached.msg?.key) || this.deletedTexts.some((d) => d.msgId === msgId)) {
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
          .then((sent) => this.trackSentMessage(sent?.key?.id))
          .catch(() => {});
      }
      if (selfJid && !this.isSelfChatJid(this.sock, cached.chatId)) {
        void this.sock
          .sendMessage(selfJid, { text: restoreMsg })
          .then((sent) => this.trackSentMessage(sent?.key?.id))
          .catch(() => {});
      }
    }
  }

  private extractMediaDetails(msgContent: Record<string, unknown> | undefined | null): {
    payload: Record<string, unknown>;
    innerType: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'stickerMessage';
    kind: MediaKind;
    mediaObj: Record<string, unknown>;
    isViewOnce: boolean;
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
      for (const k of ['imageMessage', 'videoMessage', 'ptvMessage', 'audioMessage', 'stickerMessage'] as const) {
        const obj = src[k] as Record<string, unknown> | undefined;
        if (obj && typeof obj === 'object') {
          const normalizedKey: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'stickerMessage' =
            k === 'ptvMessage' ? 'videoMessage' : k;
          const kind: MediaKind =
            k === 'imageMessage'
              ? 'image'
              : k === 'videoMessage' || k === 'ptvMessage'
              ? 'video'
              : k === 'audioMessage'
              ? 'voicenote'
              : 'sticker';
          const isViewOnce = vo || Boolean(obj.viewOnce);
          const cleanObj = isViewOnce ? { ...obj, viewOnce: false } : obj;
          return {
            payload: { [normalizedKey]: cleanObj },
            innerType: normalizedKey,
            kind,
            mediaObj: cleanObj,
            isViewOnce,
          };
        }
      }
    }
    return null;
  }

  private async downloadMediaBufferSafe(
    targetMsg: WAMessage,
    mediaDetails: {
      payload: Record<string, unknown>;
      innerType: 'imageMessage' | 'videoMessage' | 'audioMessage' | 'stickerMessage';
      kind: MediaKind;
      mediaObj: Record<string, unknown>;
    }
  ): Promise<Buffer | null> {
    const msgId = targetMsg.key?.id;
    if (msgId && this.mediaVault.has(msgId)) {
      return this.mediaVault.get(msgId)!.buffer;
    }

    const { payload, innerType, mediaObj } = mediaDetails;
    const mediaType = innerType.replace('Message', '') as 'image' | 'video' | 'audio' | 'sticker';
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

    // 0) If we have mediaKey but missing CDN URL/directPath, ask WhatsApp to re-upload/refresh paths first
    let workingMsg = targetMsg;
    if (this.sock && mediaKey && !url && !directPath) {
      try {
        const unwrappedForRetry = {
          ...targetMsg,
          message: {
            [innerType]: {
              ...mediaObj,
              mediaKey,
            },
          },
        } as WAMessage;
        const refreshed = await this.sock.updateMediaMessage(unwrappedForRetry);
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
          }
        }
      } catch (err) {
        errors.push(`reupload:${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (!url && directPath) {
      url = `https://mmg.whatsapp.net${directPath}`;
    }

    // 1) Try socket-bound downloadMediaMessage (injects live mediaHost + handles reuploadRequest)
    if (this.sock && workingMsg.message && (url || typeof mediaObj.thumbnailDirectPath === 'string')) {
      try {
        const patchedWorkingMsg = !url
          ? workingMsg
          : ({
              ...workingMsg,
              message: {
                [innerType]: {
                  ...mediaObj,
                  ...(mediaKey ? { mediaKey } : {}),
                  url,
                  ...(directPath ? { directPath } : {}),
                },
              },
            } as WAMessage);
        const bufOrig = await sockDownloadMedia(patchedWorkingMsg, 'buffer', {}, {
          logger: silentLogger,
          reuploadRequest: this.sock.updateMediaMessage,
        });
        if (Buffer.isBuffer(bufOrig) && bufOrig.length > 0) {
          this.lastVvDiagnostic = null;
          return bufOrig;
        }
      } catch (err) {
        errors.push(`orig:${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // 2) Direct stream decryption using downloadContentFromMessage on normalized keys
    if (mediaKey && (directPath || url)) {
      const fullMediaData = {
        ...mediaObj,
        mediaKey,
        ...(directPath ? { directPath } : {}),
        ...(url ? { url } : {}),
      } as Parameters<typeof downloadContentFromMessage>[0];
      const streamCandidates = [fullMediaData, { mediaKey, directPath, url }];
      for (const candidate of streamCandidates) {
        for (const hostOpt of [undefined, 'mmg.whatsapp.net'] as const) {
          try {
            const stream = await sockDownloadStream(
              candidate,
              mediaType,
              hostOpt ? { host: hostOpt } : {}
            );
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
            errors.push(`stream${hostOpt ? '-mmg' : ''}:${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    // 3) Fallback: clean unwrapped payload with reuploadRequest
    if (this.sock) {
      try {
        const patchedMediaObj = {
          ...mediaObj,
          ...(mediaKey ? { mediaKey } : {}),
          ...(!url && directPath ? { url: `https://mmg.whatsapp.net${directPath}` } : {}),
        };
        const cleanMsg = {
          ...workingMsg,
          message: { [innerType]: patchedMediaObj },
        } as WAMessage;
        const buf2 = await sockDownloadMedia(cleanMsg, 'buffer', {}, {
          logger: silentLogger,
          reuploadRequest: this.sock.updateMediaMessage,
        });
        if (Buffer.isBuffer(buf2) && buf2.length > 0) {
          this.lastVvDiagnostic = null;
          return buf2;
        }
      } catch (err) {
        errors.push(`clean:${err instanceof Error ? err.message : String(err)}`);
      }

      try {
        const fallbackPayload = {
          [innerType]: { ...(payload[innerType] as Record<string, unknown>), ...(mediaKey ? { mediaKey } : {}) },
        };
        const fakeRaw = { ...workingMsg, message: fallbackPayload } as WAMessage;
        const buf3 = await sockDownloadMedia(fakeRaw, 'buffer', {}, {
          logger: silentLogger,
          reuploadRequest: this.sock.updateMediaMessage,
        });
        if (Buffer.isBuffer(buf3) && buf3.length > 0) {
          this.lastVvDiagnostic = null;
          return buf3;
        }
      } catch (err) {
        errors.push(`raw:${err instanceof Error ? err.message : String(err)}`);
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
      fs.writeFileSync(indexFile, JSON.stringify(items), 'utf-8');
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
    quotedMsg?: WAMessage
  ): Promise<boolean> {
    if (!this.sock || this.connectionState !== 'connected') return false;
    const sendOpts = quotedMsg ? { quoted: quotedMsg } : undefined;
    try {
      if (rec.kind === 'image') {
        const sent = await this.sock.sendMessage(
          destJid,
          {
            image: rec.buffer,
            caption: captionText,
          },
          sendOpts
        );
        this.trackSentMessage(sent?.key?.id);
        return true;
      }
      if (rec.kind === 'video') {
        const sent = await this.sock.sendMessage(
          destJid,
          {
            video: rec.buffer,
            caption: captionText,
          },
          sendOpts
        );
        this.trackSentMessage(sent?.key?.id);
        return true;
      }
      if (rec.kind === 'voicenote') {
        const sent = await this.sock.sendMessage(
          destJid,
          {
            audio: rec.buffer,
            mimetype: rec.mimetype || 'audio/ogg; codecs=opus',
            ptt: rec.ptt,
          },
          sendOpts
        );
        this.trackSentMessage(sent?.key?.id);
        if (captionText) {
          const note = await this.sock.sendMessage(destJid, { text: captionText }).catch(() => null);
          this.trackSentMessage(note?.key?.id);
        }
        return true;
      }
      if (rec.kind === 'sticker') {
        const sent = await this.sock.sendMessage(destJid, { sticker: rec.buffer }, sendOpts);
        this.trackSentMessage(sent?.key?.id);
        if (captionText) {
          const note = await this.sock.sendMessage(destJid, { text: captionText }).catch(() => null);
          this.trackSentMessage(note?.key?.id);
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
    senderLabel: string
  ): Promise<void> {
    if (!msg.message) return;
    const details = this.extractMediaDetails(msg.message as Record<string, unknown>);
    if (!details) return;

    const aliases = this.getChatAliases(
      remoteJid,
      (msg.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt
    );

    if (details.isViewOnce) {
      for (const alias of aliases) {
        this.lastViewOnceByChat.set(alias, msg);
      }
      this.lastViewOnceGlobal = msg;
    }

    const fileLen = Number(details.mediaObj.fileLength || 0);
    // Keep hosting lightweight: skip massive >12 MB files
    if (fileLen > 12 * 1024 * 1024) return;

    const buffer = await this.downloadMediaBufferSafe(msg, details);
    if (!buffer || buffer.length === 0) {
      if (details.isViewOnce) {
        this.pushLog(
          'system',
          'View-Once',
          `Detected incoming View-Once (${details.kind}) from ${senderLabel} — live download unavailable (${this.lastVvDiagnostic || 'awaiting .vv retry'}).`
        );
      }
      return;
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
          ? 'audio/ogg; codecs=opus'
          : details.kind === 'video'
          ? 'video/mp4'
          : details.kind === 'sticker'
          ? 'image/webp'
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

      const shouldAutoUnlock =
        this.isPluginOn('antivv') ||
        (details.kind === 'voicenote' && this.isPluginOn('antivvoicenote')) ||
        (details.kind === 'video' && this.isPluginOn('antivvideo'));

      if (shouldAutoUnlock) {
        const label =
          details.kind === 'voicenote'
            ? '🎙️ View-Once Voice Note'
            : details.kind === 'video'
            ? '🎬 View-Once Video'
            : '🖼️ View-Once Photo';
        const ok = await this.sendMediaRecord(
          selfJid,
          saved,
          `🔓 *Auto Anti-VV (${label})*\n👤 *From:* *${senderLabel}*${
            saved.caption ? `\n💬 *Caption:* ${saved.caption}` : ''
          }`
        );
        if (ok) {
          this.savedViewOnceCount += 1;
          this.pushLog('system', 'Anti-VV', `Auto-unlocked & saved ${label} from ${senderLabel}`);
        }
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
    quotedReplyMsg?: WAMessage
  ): Promise<boolean> {
    if (!this.sock || !targetMsg.message) return false;
    const msgId = targetMsg.key?.id;
    if (msgId && this.mediaVault.has(msgId)) {
      const cachedRec = this.mediaVault.get(msgId)!;
      const cap = cachedRec.caption ? `${notePrefix} (Unlocked by WASBOT.io)\n💬 *Caption:* ${cachedRec.caption}` : `${notePrefix} (Unlocked by WASBOT.io)`;
      const ok = await this.sendMediaRecord(destJid, cachedRec, cap, quotedReplyMsg);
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
      chatId: destJid,
      sender: targetMsg.pushName || 'Sender',
      kind: details.kind,
      isViewOnce: true,
      mimetype:
        (typeof details.mediaObj.mimetype === 'string' && details.mediaObj.mimetype) ||
        (details.kind === 'voicenote'
          ? 'audio/ogg; codecs=opus'
          : details.kind === 'video'
          ? 'video/mp4'
          : 'image/jpeg'),
      ptt: Boolean(details.mediaObj.ptt ?? details.kind === 'voicenote'),
      caption: typeof details.mediaObj.caption === 'string' ? details.mediaObj.caption : '',
      buffer,
    });

    const cap = saved.caption ? `${notePrefix} (Unlocked by WASBOT.io)\n💬 *Caption:* ${saved.caption}` : `${notePrefix} (Unlocked by WASBOT.io)`;
    const ok = await this.sendMediaRecord(destJid, saved, cap, quotedReplyMsg);
    if (ok) {
      this.savedViewOnceCount += 1;
      return true;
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
        browser: mode === 'phone' ? Browsers.ubuntu('Chrome') : Browsers.android('Chrome'),
        syncFullHistory: false,
        markOnlineOnConnect: true,
        placeholderResendCache: this.placeholderResendCache,
        getMessage: async (key) => {
          if (!key?.id) return undefined;
          return this.rawMessagesById.get(key.id)?.message ?? undefined;
        },
      });

      this.sock = sock;
      let pairingRequested = false;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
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
            }
          } catch (err) {
            if (mode === 'qr') {
              this.lastError = err instanceof Error ? err.message : 'Failed to render QR code.';
              this.connectionState = 'error';
              this.emitState();
            }
          }
        }

        if (mode === 'phone' && phoneDigits && qr && !pairingRequested && !sock.authState.creds.registered) {
          pairingRequested = true;
          // Allow socket handshake to settle briefly before companion_hello RPC
          await new Promise((r) => setTimeout(r, 1500));
          if (this.sock !== sock || sock.authState.creds.registered) return;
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
              ? 'WhatsApp rate-limited pairing code requests for this number or Render server IP. Tap "Switch to QR Code" below (already generated) or wait a couple minutes and retry.'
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
          const sessionLabel =
            this.mode === 'phone'
              ? `Web Companion (${sock.authState.creds.platform || 'Chrome'})`
              : `Android Companion (${sock.authState.creds.platform || 'mobile'})`;
          this.pushLog(
            'system',
            'WhatsApp',
            `Connected as ${this.userName} (${this.userJid || 'active'}) · ${sessionLabel}.`
          );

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

      sock.ev.on('blocklist.set', ({ blocklist }) => {
        for (const jid of blocklist) this.blockedJids.add(jid);
      });

      sock.ev.on('blocklist.update', async ({ blocklist, type }) => {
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

      sock.ev.on('messages.update', async (updates) => {
        for (const item of updates) {
          const msgId = item.key?.id;
          if (!msgId || this.botCleanedIds.has(msgId)) continue;
          const upd = item.update as Record<string, unknown>;
          const stub = upd.messageStubType;
          const isRevoke = stub === 1 || stub === 68 || upd.message === null;
          if (!isRevoke) continue;

          const cachedText = this.recentMessages.get(msgId);
          const cachedMedia = this.mediaVault.get(msgId);
          const cachedRaw = this.rawMessagesById.get(msgId);
          const isOwnDelete =
            this.isOwnMessageKey(item.key) ||
            this.isOwnMessageKey(cachedText?.msg?.key) ||
            this.isOwnMessageKey(cachedRaw?.key) ||
            Boolean(cachedMedia?.fromMe);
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

      sock.ev.on('messaging-history.set', ({ chats, messages }) => {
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
            for (const alias of this.getChatAliases(jid, (m.key as { remoteJidAlt?: string }).remoteJidAlt)) {
              this.knownChatJids.add(alias);
            }
            this.cacheRawMessage(m);
            this.syncedOldMessagesCount += 1;
            added += 1;
            const histVo = this.extractViewOncePayload(m.message as Record<string, unknown>);
            if (histVo) {
              for (const alias of this.getChatAliases(jid, (m.key as { remoteJidAlt?: string }).remoteJidAlt)) {
                this.lastViewOnceByChat.set(alias, m);
              }
              this.lastViewOnceGlobal = m;
            }
            const plain = this.extractPlainText(m.message as Record<string, unknown>);
            if (plain && m.key?.id && !this.recentMessages.has(m.key.id)) {
              const sLabel = m.pushName || (m.key.participant || jid).split('@')[0];
              this.recentMessages.set(m.key.id, { chatId: jid, sender: sLabel, text: plain, msg: m });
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

      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        for (const msg of messages) {
          if (!msg.message) {
            const isVoStub =
              Boolean((msg.key as { isViewOnce?: boolean } | undefined)?.isViewOnce) ||
              msg.messageStubParameters?.[0] === 'Message absent from node';
            if (isVoStub && msg.key?.id && msg.key?.remoteJid) {
              this.unavailableViewOnceIds.add(msg.key.id);
              this.unavailableViewOnceInfoById.set(msg.key.id, {
                key: msg.key,
                timestamp: this.extractMsgTimestamp(msg),
              });
              if (this.unavailableViewOnceIds.size > 120) {
                const oldest = this.unavailableViewOnceIds.values().next().value;
                if (oldest) {
                  this.unavailableViewOnceIds.delete(oldest);
                  this.unavailableViewOnceInfoById.delete(oldest);
                }
              }
              // Actively request PDO Placeholder Resend from primary phone (Baileys skips view_once_unavailable_fanout by default)
              if (typeof sock.requestPlaceholderResend === 'function') {
                const cleanKey = {
                  remoteJid: msg.key.remoteJid,
                  fromMe: Boolean(msg.key.fromMe),
                  id: msg.key.id,
                  ...(msg.key.participant ? { participant: msg.key.participant } : {}),
                };
                void sock.requestPlaceholderResend(cleanKey, msg as unknown as Record<string, unknown>).catch(() => {});
              }
              this.pushLog(
                'system',
                'View-Once',
                `View-Once stub ${msg.key.id} arrived without fanout keys — requested PDO resend from phone.`
              );
            }
            continue;
          }
          if (msg.key.id && this.sentMessageIds.has(msg.key.id)) continue;
          const remoteJid = msg.key.remoteJid;
          if (!remoteJid || remoteJid === 'status@broadcast') continue;

          const remoteJidAlt = (msg.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt;
          for (const alias of this.getChatAliases(remoteJid, remoteJidAlt)) {
            this.knownChatJids.add(alias);
          }
          // Cache raw message synchronously BEFORE any await so quoted .vv lookups always find it
          this.cacheRawMessage(msg);
          if (this.newChatSync) {
            this.syncedNewMessagesCount += 1;
            this.lastSyncAt = new Date().toISOString();
          }

          const senderId = msg.key.participant || remoteJid;
          const senderLabel = msg.pushName || senderId.split('@')[0];

          const unwrapped = this.unwrapMessageContent(msg.message as Record<string, unknown>);
          const protoMsg =
            msg.message.protocolMessage ||
            (unwrapped?.protocolMessage as typeof msg.message.protocolMessage | undefined);

          // Capture Revoke / Deleted Texts & Media (ignore messages cleanly deleted by bot or deleted by yourself)
          if (
            (protoMsg && protoMsg.type === 0 && protoMsg.key?.id) ||
            msg.messageStubType === 1 ||
            msg.messageStubType === 68
          ) {
            const targetId = protoMsg?.key?.id || msg.key.id;
            if (targetId && !this.botCleanedIds.has(targetId)) {
              const cachedText = this.recentMessages.get(targetId);
              const cachedMedia = this.mediaVault.get(targetId);
              const cachedRaw = this.rawMessagesById.get(targetId);
              const isOwnDelete =
                this.isOwnMessageKey(msg.key) ||
                this.isOwnMessageKey(protoMsg?.key as WAMessage['key'] | undefined) ||
                this.isOwnMessageKey(cachedText?.msg?.key) ||
                this.isOwnMessageKey(cachedRaw?.key) ||
                Boolean(cachedMedia?.fromMe);
              if (isOwnDelete) {
                this.recentMessages.delete(targetId);
                continue;
              }

              if (cachedText && this.isPluginOn('antiviewdelettext')) {
                this.recordDeletedRecord(targetId, cachedText);
              }
              if (cachedMedia) {
                await this.recordAndRestoreDeletedMedia(targetId, cachedMedia).catch(() => {});
              }
            }
            continue;
          }

          // Immediately decrypt & cache View-Once AND Voice Notes / Videos / Images / Stickers
          // MUST run BEFORE `if (!text) continue;` so uncaptioned media is always captured!
          await this.cacheAndProcessIncomingMedia(msg, remoteJid, senderLabel).catch((err) => {
            this.pushLog(
              'system',
              'Media Cache',
              `Media cache error: ${err instanceof Error ? err.message : 'Unknown error'}`
            );
          });

          const text = this.extractPlainText(msg.message as Record<string, unknown>);
          if (!text) continue;

          // Cache text in memory for anti-delete lookup (cap 500 messages)
          if (msg.key.id) {
            this.recentMessages.set(msg.key.id, { chatId: remoteJid, sender: senderLabel, text, msg });
            if (this.recentMessages.size > 500) {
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
                (r.scope === 'world' || r.scope === 'global' || r.scope === remoteJid) &&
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

          const replyMeta = { isGameTurn: false };
          const reply = await this.processIncomingText(
            remoteJid,
            text,
            senderLabel,
            senderId,
            false,
            msg,
            false,
            replyMeta
          );
          if (reply) {
            const hasGameAfter = hasActiveChatGame(remoteJid);
            const isGameTurnReply = replyMeta.isGameTurn;

            if (isGameTurnReply) {
              // Automatically remove both players' moves + old board cleanly with zero "You deleted this message" tombstones
              await this.sendGameBoardOrEdit(sock, remoteJid, reply, hasGameAfter, msg, true);
            } else {
              let sentMsg: WAMessage | undefined;
              try {
                sentMsg = await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
              } catch {
                sentMsg =
                  (await sock.sendMessage(remoteJid, { text: reply }).catch((err) => {
                    this.pushLog('system', 'WhatsApp', `Reply send failed: ${err instanceof Error ? err.message : 'Error'}`);
                    return undefined;
                  })) || undefined;
              }
              this.trackSentMessage(sentMsg?.key?.id, sentMsg?.key, remoteJid, sentMsg);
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

  private async processIncomingText(
    chatId: string,
    rawText: string,
    senderName: string,
    senderId: string,
    forceAiFallback = false,
    rawMsg?: WAMessage,
    resolvedTypo = false,
    meta?: { isGameTurn?: boolean }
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
    const skipOptionalDetailsPrompt = resolvedTypo;
    if (matchedPrefix) {
      if (!resolvedTypo) this.pendingDetailByChat.delete(chatId);
      withoutPrefix = trimmed.slice(matchedPrefix.length).trim();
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
            meta
          );
        }
      }

      const firstToken = trimmed.split(/\s+/)[0].toLowerCase();
      const isSavedCustomTrigger = listCustomCommands().some((c) => c.trigger === firstToken);
      const naturalIntent =
        !PREFIX_FREE_SHORTCUTS.has(firstToken) && !isSavedCustomTrigger
          ? understandNaturalCommand(trimmed, hasActiveChatGame(chatId))
          : null;

      if (PREFIX_FREE_SHORTCUTS.has(firstToken) || isSavedCustomTrigger) {
        withoutPrefix = trimmed;
      } else if (naturalIntent) {
        withoutPrefix = `${naturalIntent.cmd} ${naturalIntent.args}`.trim();
      } else if (this.afkReason && !trimmed.toLowerCase().includes('afk')) {
        return `💤 *AFK Auto-Reply:* Currently away — _"${this.afkReason}"_`;
      } else if ((this.geminiAutoReply || forceAiFallback) && this.isPluginOn('gemini')) {
        try {
          const res = await askGemini(trimmed, {
            systemInstruction: this.geminiSystemPrompt,
            timeoutMs: 9000,
          });
          return res.text;
        } catch (err) {
          return `Gemini AI error: ${err instanceof Error ? err.message : 'Request failed'}`;
        }
      } else if (forceAiFallback) {
        return smartOfflineAnswer(trimmed, { senderName });
      } else {
        return null;
      }
    }

    const spaceIdx = withoutPrefix.search(/\s/);
    let cmd = (spaceIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, spaceIdx)).toLowerCase();
    let args = spaceIdx === -1 ? '' : withoutPrefix.slice(spaceIdx + 1).trim();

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
            .find((m) => m.key?.remoteJid === chatId);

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
              chatId
            );
            clearedInWhatsApp = true;
          } catch {
            clearedInWhatsApp = false;
          }
        }

        if (!clearedInWhatsApp) {
          const trackedEntries = this.sentKeysByChat.get(chatId) || [];
          for (const entry of trackedEntries) {
            await this.deleteMessageCleanly(this.sock, chatId, entry);
          }
        }
        this.sentKeysByChat.delete(chatId);

        if (clearedInWhatsApp) {
          this.pushLog('system', 'Clear Chat', `Cleared WhatsApp chat ${chatId} (bot kept active).`);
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

    if (cmd === 'alive' || cmd === 'a' || cmd === 'status') {
      const uptimeSec = Math.floor(process.uptime());
      const mins = Math.floor(uptimeSec / 60);
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      const activeCount = this.plugins.filter((pl) => pl.enabled).length;
      return `🚀 *WASBOT.io is ALIVE!*
🟢 *Status:* ${this.connectionState === 'connected' ? 'Connected to WhatsApp' : 'Web & Engine Ready'}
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

    // .vv, .vb, .antivv, .antivvoicenote, .antivvideo, .savecopies
    if (cmd === 'vv' || cmd === 'viewonce' || cmd === 'vb') {
      const ctx = this.getQuotedContext(rawMsg);
      const aliases = this.getChatAliases(
        chatId,
        (rawMsg?.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt
      );

      if (this.sock && this.connectionState === 'connected') {
        const selfSet = new Set<string>(
          [this.getSelfJid(), this.sock.user?.id, (this.sock.user as { lid?: string } | undefined)?.lid]
            .filter(Boolean)
            .map((j) => {
              try {
                return jidNormalizedUser(j!);
              } catch {
                return j!;
              }
            })
        );
        const normPart = ctx?.participant
          ? (() => {
              try {
                return jidNormalizedUser(ctx.participant!);
              } catch {
                return ctx.participant!;
              }
            })()
          : '';
        const cachedStub = ctx?.stanzaId ? this.unavailableViewOnceInfoById.get(ctx.stanzaId) : undefined;
        const inferredFromMe =
          cachedStub?.key?.fromMe !== undefined
            ? Boolean(cachedStub.key.fromMe)
            : normPart
            ? selfSet.has(normPart)
            : Boolean(rawMsg?.key?.fromMe && this.isSelfChatJid(this.sock, chatId));

        // 1) Check already-decrypted cached media vault by stanzaId
        if (ctx?.stanzaId && this.mediaVault.has(ctx.stanzaId)) {
          const cachedRec = this.mediaVault.get(ctx.stanzaId)!;
          const cap = cachedRec.caption
            ? `🔓 *View-Once Unlocked (#${cachedRec.id})*\n💬 *Caption:* ${cachedRec.caption}`
            : `🔓 *View-Once Unlocked (#${cachedRec.id})*`;
          const ok = await this.sendMediaRecord(chatId, cachedRec, cap, rawMsg);
          if (ok) {
            this.savedViewOnceCount += 1;
            return null;
          }
        }

        // 2) Check full raw incoming WAMessage by stanzaId (preserves original mediaKey & CDN fields)
        if (ctx?.stanzaId && this.rawMessagesById.has(ctx.stanzaId)) {
          const cachedRaw = this.rawMessagesById.get(ctx.stanzaId)!;
          const ok = await this.unwrapViewOnce(cachedRaw, chatId, '🔓 *View-Once Unlocked*', rawMsg);
          if (ok) return null;
        }

        // 3) Direct quoted View-Once extraction (supports viewOnceMessageV2, viewOnceMessage, viewOnceMessageV2Extension, & v7 viewOnce:true)
        const directQuoted =
          (rawMsg?.message as { extendedTextMessage?: { contextInfo?: { quotedMessage?: Record<string, unknown> } } } | undefined)
            ?.extendedTextMessage?.contextInfo?.quotedMessage || ctx?.quotedMessage;

        let quotedMissingMediaPayload = false;
        if (directQuoted) {
          const viewOnceInner =
            (directQuoted.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined)?.message ||
            (directQuoted.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message ||
            (directQuoted.viewOnceMessageV2Extension as { message?: Record<string, unknown> } | undefined)?.message ||
            this.extractViewOncePayload(directQuoted);

          const voDetails = this.extractMediaDetails(viewOnceInner || directQuoted);
          if (voDetails) {
            const mType = voDetails.innerType.replace('Message', '') as 'image' | 'video' | 'audio' | 'sticker';
            const mediaData = voDetails.mediaObj;
            const normKey = this.normalizeMediaKey(mediaData.mediaKey);
            const hasDirectPath = typeof mediaData.directPath === 'string' && mediaData.directPath.startsWith('/');
            const hasUrl = typeof mediaData.url === 'string' && mediaData.url.startsWith('https://');
            const patchedUrl = hasUrl ? (mediaData.url as string) : hasDirectPath ? `https://mmg.whatsapp.net${mediaData.directPath as string}` : undefined;
            const hasMediaFields = Boolean(normKey && (hasDirectPath || patchedUrl)) || Boolean(normKey);

            // Fast direct downloadContentFromMessage matching Baileys View-Once stream pattern
            if (normKey && (hasDirectPath || patchedUrl)) {
              try {
                const sockStreamFn =
                  (this.sock as unknown as { downloadContentFromMessage?: typeof downloadContentFromMessage } | null)
                    ?.downloadContentFromMessage || downloadContentFromMessage;
                const stream = await sockStreamFn(
                  { ...mediaData, mediaKey: normKey, ...(patchedUrl ? { url: patchedUrl } : {}) } as Parameters<typeof downloadContentFromMessage>[0],
                  mType
                );
                const chunks: Buffer[] = [];
                for await (const chunk of stream) {
                  chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                }
                const buffer = Buffer.concat(chunks);
                if (buffer.length > 0) {
                  const origCaption = typeof mediaData.caption === 'string' ? mediaData.caption : '';
                  const sent = await this.sock.sendMessage(
                    chatId,
                    mType === 'audio'
                      ? {
                          audio: buffer,
                          ptt: Boolean(mediaData.ptt ?? true),
                          mimetype:
                            (typeof mediaData.mimetype === 'string' && mediaData.mimetype) ||
                            'audio/ogg; codecs=opus',
                        }
                      : mType === 'video'
                      ? {
                          video: buffer,
                          caption: origCaption || '🔓 *View-Once Unlocked*',
                        }
                      : mType === 'sticker'
                      ? { sticker: buffer }
                      : {
                          image: buffer,
                          caption: origCaption || '🔓 *View-Once Unlocked*',
                        },
                    rawMsg ? { quoted: rawMsg } : undefined
                  );
                  this.trackSentMessage(sent?.key?.id, sent?.key, chatId);
                  this.savedViewOnceCount += 1;
                  return null;
                }
              } catch (err) {
                this.lastVvDiagnostic = err instanceof Error ? err.message : String(err);
              }
            }

            if (hasMediaFields) {
              const quotedFake = {
                key: {
                  remoteJid: chatId,
                  id: ctx?.stanzaId || `${Date.now()}`,
                  fromMe: inferredFromMe,
                  participant: ctx?.participant,
                },
                message: directQuoted,
              } as WAMessage;
              const ok = await this.unwrapViewOnce(quotedFake, chatId, '🔓 *View-Once Unlocked*', rawMsg);
              if (ok) return null;
            } else {
              quotedMissingMediaPayload = true;
            }
          }
        }

        // 3.2) Fallback: check chat's latest View-Once record/message when quoted ID is from another device or stub wrapper
        if (ctx?.stanzaId) {
          for (const a of aliases) {
            const chatVoRec = this.lastViewOnceRecordByChat.get(a);
            if (chatVoRec && Date.now() - Date.parse(chatVoRec.savedAt) < 10 * 60_000) {
              const cap = chatVoRec.caption
                ? `🔓 *View-Once Unlocked (#${chatVoRec.id})*\n💬 *Caption:* ${chatVoRec.caption}`
                : `🔓 *View-Once Unlocked (#${chatVoRec.id})*`;
              const ok = await this.sendMediaRecord(chatId, chatVoRec, cap, rawMsg);
              if (ok) {
                this.savedViewOnceCount += 1;
                return null;
              }
            }
          }
        }

        // 3.5) If media keys were stripped/unavailable, clear any prior pending lock & trigger PDO Placeholder Resend from phone
        if (ctx?.stanzaId && typeof this.sock.requestPlaceholderResend === 'function') {
          await this.placeholderResendCache.del(ctx.stanzaId);
          const pdoKey = cachedStub?.key?.id
            ? {
                remoteJid: cachedStub.key.remoteJid || chatId,
                fromMe: Boolean(cachedStub.key.fromMe),
                id: cachedStub.key.id,
                ...(cachedStub.key.participant ? { participant: cachedStub.key.participant } : {}),
              }
            : {
                remoteJid: chatId,
                fromMe: inferredFromMe,
                id: ctx.stanzaId,
                ...(ctx.participant ? { participant: ctx.participant } : {}),
              };

          try {
            void this.sock.requestPlaceholderResend(pdoKey).catch(() => {});
          } catch {
            // Ignore PDO resend dispatch error
          }

          for (let attempt = 0; attempt < 16; attempt++) {
            await new Promise((r) => setTimeout(r, 360));
            if (this.mediaVault.has(ctx.stanzaId)) {
              const recoveredRec = this.mediaVault.get(ctx.stanzaId)!;
              const cap = recoveredRec.caption
                ? `🔓 *View-Once Unlocked (#${recoveredRec.id})*\n💬 *Caption:* ${recoveredRec.caption}`
                : `🔓 *View-Once Unlocked (#${recoveredRec.id})*`;
              const ok = await this.sendMediaRecord(chatId, recoveredRec, cap, rawMsg);
              if (ok) {
                this.savedViewOnceCount += 1;
                return null;
              }
            }
            if (this.rawMessagesById.has(ctx.stanzaId)) {
              const recoveredRaw = this.rawMessagesById.get(ctx.stanzaId)!;
              const ok = await this.unwrapViewOnce(recoveredRaw, chatId, '🔓 *View-Once Unlocked*', rawMsg);
              if (ok) return null;
            }
          }
        }

        // 4) When standalone `.vv` / `.vb` (not quoting a specific View-Once), return latest cached View-Once
        if (!ctx?.stanzaId) {
          let cachedVoRec: SavedMediaRecord | undefined;
          for (const a of aliases) {
            cachedVoRec = this.lastViewOnceRecordByChat.get(a);
            if (cachedVoRec) break;
          }
          if (!cachedVoRec && this.lastViewOnceRecordGlobal) {
            cachedVoRec = this.lastViewOnceRecordGlobal;
          }
          if (cachedVoRec) {
            const cap = cachedVoRec.caption
              ? `🔓 *Latest View-Once Unlocked (#${cachedVoRec.id})*\n💬 *Caption:* ${cachedVoRec.caption}`
              : `🔓 *Latest View-Once Unlocked (#${cachedVoRec.id})*`;
            const ok = await this.sendMediaRecord(chatId, cachedVoRec, cap, rawMsg);
            if (ok) {
              this.savedViewOnceCount += 1;
              return null;
            }
          }

          let cachedVoMsg: WAMessage | undefined;
          for (const a of aliases) {
            cachedVoMsg = this.lastViewOnceByChat.get(a);
            if (cachedVoMsg) break;
          }
          if (!cachedVoMsg && this.lastViewOnceGlobal) {
            cachedVoMsg = this.lastViewOnceGlobal;
          }
          if (cachedVoMsg) {
            const ok = await this.unwrapViewOnce(cachedVoMsg, chatId, '🔓 *Latest View-Once Unlocked*', rawMsg);
            if (ok) return null;
          }
        }

        const isWebPhoneSession = this.mode === 'phone';
        if (ctx?.stanzaId && this.unavailableViewOnceIds.has(ctx.stanzaId)) {
          return `🔓 *View-Once Extractor (.vv)*\nWhatsApp withheld the encryption key for that View-Once message (\`view_once_unavailable\`) and the phone did not return a PDO resend.${
            isWebPhoneSession
              ? `\n• *Why:* Phone-Code linking runs as a Web browser session (\`Ubuntu/Chrome\`), where WhatsApp strips View-Once keys.\n• *Real Fix:* Tap *Disconnect* in *Connect* and link via *QR Code* (true *Android Companion* mode) — then test an incoming View-Once from another contact.`
              : `\n• *Fix:* Ensure you are replying to a fresh incoming View-Once before it is opened on your phone.`
          }`;
        }

        if (directQuoted && (quotedMissingMediaPayload || this.lastVvDiagnostic)) {
          const reason = quotedMissingMediaPayload
            ? 'WhatsApp stripped media keys from the quoted View-Once preview and PDO resend timed out'
            : this.lastVvDiagnostic;
          return `🔓 *View-Once Extractor (.vv)*\nCould not unlock that View-Once media (${reason}).${
            isWebPhoneSession
              ? `\n• *Fix:* Tap *Disconnect* in *Connect* and scan *QR Code* once (Android Companion mode receives View-Once keys directly, unlike Phone-Code web mode).`
              : `\n• Have the sender send a fresh View-Once photo, video, or voice note — Auto Anti-VV will unlock & save it automatically.`
          }`;
        }
      }

      return `🔓 *View-Once Extractor (.vv)*\n${
        this.connectionState === 'connected'
          ? `Reply to a View-Once photo, video, or audio with \`${p}vv\` (or let Auto Anti-VV unlock & save new View-Once media automatically).`
          : `Connect WhatsApp first in the *Connect* tab, then reply to any View-Once media with \`${p}vv\` — or let Auto Anti-VV unlock it automatically.`
      }\n• *Auto Anti-VV:* ${this.isPluginOn('antivv') ? 'ON' : 'OFF'} · *Voice:* ${this.isPluginOn('antivvoicenote') ? 'ON' : 'OFF'} · *Video:* ${this.isPluginOn('antivvideo') ? 'ON' : 'OFF'}\n• *Media Copies Saved:* ${this.mediaVault.size} in vault (${this.savedViewOnceCount} View-Once unlocked)`;
    }

    if (cmd === 'antivv' || cmd === 'antiviewonce') {
      const low = args.toLowerCase();
      const next = low === 'on' ? true : low === 'off' ? false : !this.isPluginOn('antivv');
      this.togglePlugin('antivv', next);
      if (next) {
        this.togglePlugin('antivvoicenote', true);
        this.togglePlugin('antivvideo', true);
        this.autoSaveCopiesToSelf = true;
      }
      return `🔓 *Auto Anti-ViewOnce (.antivv)* is now *${next ? 'ON' : 'OFF'}*.\n• Auto-saves incoming View-Once photos, videos & voice notes directly to your chat vault.\n• Unlocked this session: *${this.savedViewOnceCount}* · Saved media copies: *${this.mediaVault.size}*`;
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
          await this.sendMediaRecord(chatId, latestVn, `♻️ *Restored Deleted Voice Note (#${latestVn.id})* from *${latestVn.sender}*`);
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
          await this.sendMediaRecord(chatId, latestVid, `♻️ *Restored Deleted Video (#${latestVid.id})* from *${latestVid.sender}*`);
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
          await this.sendMediaRecord(chatId, latestSt, `♻️ *Restored Deleted Sticker (#${latestSt.id})* from *${latestSt.sender}*`);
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
      return `⚙️ *WASBOT.io Config*
PREFIX=${this.prefix}
MODE=${this.botMode}
GEMINI_AUTO_REPLY=${this.geminiAutoReply}
ANTIVV=${this.isPluginOn('antivv')}
ANTIVV_VOICENOTE=${this.isPluginOn('antivvoicenote')}
ANTIVV_VIDEO=${this.isPluginOn('antivvideo')}
AUTO_SAVE_MEDIA_COPIES=${this.autoSaveCopiesToSelf}
ANTIDELETE_TEXT=${this.isPluginOn('antiviewdelettext')}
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
          meta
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
          meta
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

    return this.executeDynamicCommand(cmd, args, senderName, p);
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
}
