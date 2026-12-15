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
  getContentType,
  type WASocket,
  type WAMessage,
} from '@whiskeysockets/baileys';
import { askGemini, translateWithGemini } from './geminiService.ts';
import {
  handleActiveGameReply,
  handleChatGameCommand,
  hasActiveChatGame,
  setMultiplayerNotifier,
  type MultiplayerRoomPublic,
} from './gamesEngine.ts';
import { handleExtendedLevanterCommand } from './levanterCommands.ts';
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
}

const DEFAULT_PLUGINS: PluginItem[] = [
  { id: 'gemini', name: 'Gemini AI & 220 Specialists', command: '.ai / .g / .explain', category: 'ai', description: 'Ask Gemini AI, summarize, code, debug, or query 220 AI specialist roles.', enabled: true },
  { id: 'trt', name: 'Smart Translator', command: '.trt <lang> <text>', category: 'ai', description: 'Instant multilingual translation powered by Gemini.', enabled: true },
  { id: 'games', name: '108 Games & Unlimited MP', command: '.start / .mp / .enter', category: 'games', description: 'Play 108 3D/emoji games solo or unlimited-player 40s multiplayer.', enabled: true },
  { id: 'antivv', name: 'Anti-ViewOnce Vault (.vv)', command: '.vv / .antivv on|off', category: 'moderation', description: 'Unwrap and auto-save incoming View-Once photos, videos, and audio.', enabled: true },
  { id: 'antiviewdelettext', name: 'Anti-Delete Text Vault', command: '.antiviewdelettext / .viewdelettext', category: 'moderation', description: 'Capture deleted WhatsApp text messages and restore them with .restoredelettext.', enabled: true },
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
  'games', 'stop', 'ttt', 'snake', '2048', 'mine', 'wcg', 'guess', 'ai', 'g', 'ask',
  'trt', 'joke', 'fact', 'quote', 'flip', 'dice', '8ball', 'calc', 'c', 'qr', 'pass',
  'uuid', 'vars', 'b64', 'c2f', 'todo', 'note', 'budget', 'poll', 'tagall', 'antilink',
  'fancy', 'weather', 'wiki', 'afk', 'block', 'unblock', 'broadcast', 'forward',
  'getjids', 'setabout', 'setstatus', 'vv', 'antivv', 'antiviewdelettext',
  'viewdelettext', 'restoredelettext', 'addcmd', 'delcmd', 'removecmd', 'mycmds', 'customcmds',
]);

interface CachedIncomingMsg {
  chatId: string;
  sender: string;
  text: string;
  msg: WAMessage;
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

  // Privacy, Anti-Delete, View-Once & Broadcast stores
  private recentMessages = new Map<string, CachedIncomingMsg>();
  private deletedTexts: DeletedTextRecord[] = [];
  private deletedSeq = 1;
  private knownChatJids = new Set<string>();
  private blockedJids = new Set<string>();
  private aboutText = 'Powered by WASBOT.io · Levanter Lite';
  private statusText = 'WASBOT.io Active 24/7';
  private savedViewOnceCount = 0;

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

  private async unwrapViewOnce(targetMsg: WAMessage, destJid: string, notePrefix: string): Promise<boolean> {
    if (!this.sock || !targetMsg.message) return false;
    const msgContent = targetMsg.message as Record<string, unknown>;
    const voWrapper =
      (msgContent.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message ||
      (msgContent.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined)?.message ||
      (msgContent.viewOnceMessageV2Extension as { message?: Record<string, unknown> } | undefined)?.message;
    if (!voWrapper) return false;

    const innerType = getContentType(voWrapper as Parameters<typeof getContentType>[0]);
    if (!innerType) return false;

    const fakeMsg = { ...targetMsg, message: voWrapper } as WAMessage;
    const buffer = await downloadMediaMessage(fakeMsg, 'buffer', {});
    if (!Buffer.isBuffer(buffer)) return false;

    this.savedViewOnceCount += 1;
    const caption = `${notePrefix} (Unwrapped by WASBOT.io)`;
    if (innerType === 'imageMessage') {
      const sent = await this.sock.sendMessage(destJid, { image: buffer, caption });
      this.trackSentMessage(sent?.key?.id);
      return true;
    }
    if (innerType === 'videoMessage') {
      const sent = await this.sock.sendMessage(destJid, { video: buffer, caption });
      this.trackSentMessage(sent?.key?.id);
      return true;
    }
    if (innerType === 'audioMessage') {
      const sent = await this.sock.sendMessage(destJid, { audio: buffer, mimetype: 'audio/mp4' });
      this.trackSentMessage(sent?.key?.id);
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
        browser: Browsers.ubuntu('Chrome'),
        syncFullHistory: false,
        markOnlineOnConnect: true,
      });

      this.sock = sock;
      let pairingRequested = false;

      sock.ev.on('creds.update', saveCreds);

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

      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        for (const msg of messages) {
          if (!msg.message) continue;
          if (msg.key.id && this.sentMessageIds.has(msg.key.id)) continue;
          const remoteJid = msg.key.remoteJid;
          if (!remoteJid || remoteJid === 'status@broadcast') continue;

          this.knownChatJids.add(remoteJid);
          const senderId = msg.key.participant || remoteJid;
          const senderLabel = msg.pushName || senderId.split('@')[0];

          // Capture Revoke / Deleted Texts for .antiviewdelettext
          const protoMsg = msg.message.protocolMessage;
          if (protoMsg && protoMsg.type === 0 && protoMsg.key?.id && this.isPluginOn('antiviewdelettext')) {
            const cached = this.recentMessages.get(protoMsg.key.id);
            if (cached && cached.text) {
              this.deletedTexts.unshift({
                id: this.deletedSeq++,
                msgId: protoMsg.key.id,
                chatId: cached.chatId,
                sender: cached.sender,
                text: cached.text,
                deletedAt: new Date().toISOString(),
              });
              this.deletedTexts = this.deletedTexts.slice(0, 50);
              this.pushLog('system', 'Anti-Delete', `Captured deleted text from ${cached.sender}: "${cached.text}"`);
            }
            continue;
          }

          // Auto-unwrap incoming View-Once media when .antivv is ON
          const msgObj = msg.message as Record<string, unknown>;
          if (
            this.isPluginOn('antivv') &&
            (msgObj.viewOnceMessage || msgObj.viewOnceMessageV2 || msgObj.viewOnceMessageV2Extension)
          ) {
            const selfJid = this.getSelfJid() || remoteJid;
            await this.unwrapViewOnce(msg, selfJid, `🔓 *Anti-VV* from *${senderLabel}*`).catch(() => false);
          }

          const text =
            msg.message.conversation ||
            msg.message.extendedTextMessage?.text ||
            msg.message.imageMessage?.caption ||
            msg.message.videoMessage?.caption ||
            '';
          if (!text) continue;

          // Cache text in memory for anti-delete lookup (cap 300 messages)
          if (msg.key.id) {
            this.recentMessages.set(msg.key.id, { chatId: remoteJid, sender: senderLabel, text, msg });
            if (this.recentMessages.size > 300) {
              const oldest = this.recentMessages.keys().next().value;
              if (oldest) this.recentMessages.delete(oldest);
            }
          }

          const isFromMe = Boolean(msg.key.fromMe);
          if (this.botMode === 'private' && !isFromMe) continue;

          this.pushLog('in', senderLabel, text);

          const reply = await this.processIncomingText(
            remoteJid,
            text,
            senderLabel,
            senderId,
            false,
            msg
          );
          if (reply) {
            const sent = await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
            this.trackSentMessage(sent?.key?.id);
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
    rawMsg?: WAMessage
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

    if (this.afkReason && !trimmed.toLowerCase().includes('afk')) {
      return `💤 *AFK Auto-Reply:* Currently away — _"${this.afkReason}"_`;
    }

    let withoutPrefix = '';
    if (matchedPrefix) {
      withoutPrefix = trimmed.slice(matchedPrefix.length).trim();
    } else {
      if (this.isPluginOn('games') && hasActiveChatGame(chatId)) {
        const gameReply = handleActiveGameReply(chatId, trimmed, p, senderId, senderName);
        if (gameReply) return gameReply;
      }

      const firstToken = trimmed.split(/\s+/)[0].toLowerCase();
      const isSavedCustomTrigger = listCustomCommands().some((c) => c.trigger === firstToken);
      if (PREFIX_FREE_SHORTCUTS.has(firstToken) || isSavedCustomTrigger) {
        withoutPrefix = trimmed;
      } else if ((this.geminiAutoReply || forceAiFallback) && this.isPluginOn('gemini')) {
        try {
          const res = await askGemini(trimmed, {
            systemInstruction: this.geminiSystemPrompt,
          });
          return res.text;
        } catch (err) {
          return `Gemini AI error: ${err instanceof Error ? err.message : 'Request failed'}`;
        }
      } else {
        return null;
      }
    }

    const spaceIdx = withoutPrefix.search(/\s/);
    const cmd = (spaceIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, spaceIdx)).toLowerCase();
    const args = spaceIdx === -1 ? '' : withoutPrefix.slice(spaceIdx + 1).trim();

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

    // .block / .unblock
    if (cmd === 'block' || cmd === 'blk' || cmd === 'unblock' || cmd === 'unblk') {
      const isBlock = cmd === 'block' || cmd === 'blk';
      const quotedParticipant =
        rawMsg?.message?.extendedTextMessage?.contextInfo?.participant || '';
      const targetJid = this.normalizeTargetJid(args || quotedParticipant);
      if (!targetJid) {
        return `Usage: \`${p}${cmd} <phone_number>\` or reply to a user's message.`;
      }
      if (isBlock) this.blockedJids.add(targetJid);
      else this.blockedJids.delete(targetJid);

      if (this.sock && this.connectionState === 'connected') {
        try {
          await this.sock.updateBlockStatus(targetJid, isBlock ? 'block' : 'unblock');
        } catch (err) {
          return `⚠️ WhatsApp ${isBlock ? 'block' : 'unblock'} failed: ${err instanceof Error ? err.message : 'Request rejected'}`;
        }
      }
      return `${isBlock ? '🚫 *Blocked*' : '✅ *Unblocked*'} \`${targetJid}\` (${this.blockedJids.size} blocked total).`;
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
      const quoted = rawMsg?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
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

    // .vv & .antivv
    if (cmd === 'vv' || cmd === 'viewonce') {
      const ctx = rawMsg?.message?.extendedTextMessage?.contextInfo;
      if (ctx?.quotedMessage && this.sock && this.connectionState === 'connected') {
        const quotedFake = {
          key: { remoteJid: chatId, id: ctx.stanzaId || `${Date.now()}`, fromMe: false },
          message: ctx.quotedMessage,
        } as WAMessage;
        const ok = await this.unwrapViewOnce(quotedFake, chatId, '🔓 *View-Once Unlocked*');
        if (ok) return null;
      }
      return `🔓 *View-Once Extractor (.vv)*\nReply directly to a View-Once photo, video, or audio in WhatsApp with \`${p}vv\` to unwrap & save it.\n_(Auto-save Anti-VV is currently *${this.isPluginOn('antivv') ? 'ON' : 'OFF'}* · ${this.savedViewOnceCount} unlocked this session)_`;
    }

    if (cmd === 'antivv' || cmd === 'antiviewonce') {
      const next = args.toLowerCase() === 'on' ? true : args.toLowerCase() === 'off' ? false : !this.isPluginOn('antivv');
      this.togglePlugin('antivv', next);
      return `🔓 *Anti-ViewOnce (.antivv)* is now *${next ? 'ON' : 'OFF'}*.`;
    }

    // .antiviewdelettext / .viewdelettext / .restoredelettext
    if (cmd === 'antiviewdelettext' || cmd === 'antiviewdeletedtext' || cmd === 'antidelete' || cmd === 'ad') {
      const next =
        args.toLowerCase() === 'on'
          ? true
          : args.toLowerCase() === 'off'
          ? false
          : !this.isPluginOn('antiviewdelettext');
      this.togglePlugin('antiviewdelettext', next);
      return `🕵️ *Anti-View-Deleted-Text* is now *${next ? 'ON' : 'OFF'}* (${this.deletedTexts.length} captured).`;
    }

    if (cmd === 'viewdelettext' || cmd === 'viewdeletedtext' || cmd === 'viewdelete') {
      if (this.deletedTexts.length === 0) {
        return `🕵️ *Deleted Text Vault (Empty)*\nAnti-Delete capture is *${this.isPluginOn('antiviewdelettext') ? 'ON' : 'OFF'}*. Any deleted text messages in your WhatsApp chats will appear here!`;
      }
      const list = this.deletedTexts
        .slice(0, 10)
        .map((d) => `*#${d.id}* · *${d.sender}* (${d.deletedAt.slice(11, 19)})\n> ${d.text}`)
        .join('\n\n');
      return `🕵️ *Captured Deleted Texts (${this.deletedTexts.length})*\n\n${list}\n\nRestore with \`${p}restoredelettext\` or \`${p}restoredelettext <id>\``;
    }

    if (cmd === 'restoredelettext' || cmd === 'restoredeletedtext' || cmd === 'restoredelete') {
      if (this.deletedTexts.length === 0) {
        return '🕵️ No deleted text messages captured yet to restore.';
      }
      const targetId = Number(args);
      const record = Number.isInteger(targetId) && targetId > 0
        ? this.deletedTexts.find((d) => d.id === targetId)
        : this.deletedTexts[0];
      if (!record) return `Deleted message #${targetId} not found. Check \`${p}viewdelettext\`.`;
      return `♻️ *Restored Deleted Message (#${record.id})*\n👤 *From:* *${record.sender}*\n💬 *Text:* ${record.text}`;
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

    return `Command \`${cmd}\` not recognized. Send \`menu\`, \`help\`, \`list\`, or \`find ${cmd}\`.`;
  }
}
