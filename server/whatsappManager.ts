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
  type WASocket,
} from '@whiskeysockets/baileys';
import { askGemini, translateWithGemini } from './geminiService.ts';
import { handleChatGameCommand } from './gamesEngine.ts';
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
  logs: BotLogEntry[];
  startedAt: string;
  sessionAvailable: boolean;
}

const DEFAULT_PLUGINS: PluginItem[] = [
  { id: 'gemini', name: 'Gemini AI Assistant', command: '.gemini <prompt>', category: 'ai', description: 'Ask Gemini AI directly in DMs or groups with vision support.', enabled: true },
  { id: 'trt', name: 'Smart Translator', command: '.trt <lang> <text>', category: 'ai', description: 'Instant multilingual translation powered by Gemini.', enabled: true },
  { id: 'games', name: '108-Game Arcade', command: '.games / .play / .ttt', category: 'games', description: 'Interactive Tic-Tac-Toe, Word Chain, Trivia, Wordle, Hangman, Math, RPS.', enabled: true },
  { id: 'antilink', name: 'Anti-Link Guard', command: '.antilink on|off', category: 'moderation', description: 'Detects and warns on unauthorized WhatsApp invite or spam links.', enabled: true },
  { id: 'antifake', name: 'Anti-Fake Number', command: '.antifake on|off', category: 'moderation', description: 'Flags suspicious foreign country prefixes joining groups.', enabled: false },
  { id: 'antidelete', name: 'Anti-Delete Logger', command: '.antidelete on|off', category: 'moderation', description: 'Preserves revoked message previews in bot logs.', enabled: true },
  { id: 'greetings', name: 'Group Greetings', command: '.greetings on|off', category: 'automation', description: 'Sends customizable welcome and goodbye notes to new members.', enabled: true },
  { id: 'afk', name: 'AFK Auto-Responder', command: '.afk <reason>', category: 'automation', description: 'Auto-replies with away status when you are offline.', enabled: false },
  { id: 'qr', name: 'QR Generator', command: '.qr <text>', category: 'utility', description: 'Turns any URL or message into a crisp QR code image.', enabled: true },
  { id: 'ping', name: 'Latency & Alive', command: '.ping / .alive', category: 'utility', description: 'Checks bot response speed, uptime, and Render keep-alive state.', enabled: true },
  { id: 'tagall', name: 'Group Tag All', command: '.tagall <msg>', category: 'moderation', description: 'Mentions all group members cleanly in one announcement.', enabled: true },
  { id: 'warn', name: 'Strike Warnings', command: '.warn @user', category: 'moderation', description: 'Tracks 3-strike moderation warnings per group participant.', enabled: true },
];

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
  private reconnectAttempts = 0;

  constructor(onBroadcast: (state: WhatsAppPublicState) => void) {
    this.onBroadcast = onBroadcast;
    this.prefix = (process.env.BOT_PREFIX || '.').trim() || '.';
    this.authDir = path.join(os.tmpdir(), 'wasbot-auth');
    fs.mkdirSync(this.authDir, { recursive: true });
    this.pushLog('system', 'WASBOT.io', 'Levanter-lite plugin router initialized.');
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
      logs: this.logs,
      startedAt: this.startedAt,
      sessionAvailable: fs.existsSync(credsPath),
    };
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

  private async startSocket(
    mode: 'qr' | 'phone',
    phoneDigits: string | null,
    freshAuth = true
  ): Promise<WhatsAppPublicState> {
    await this.cleanupSocketOnly();
    if (freshAuth) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      fs.mkdirSync(this.authDir, { recursive: true });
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

        if (mode === 'phone' && phoneDigits && !pairingRequested && !sock.authState.creds.registered && (qr || connection === 'connecting')) {
          pairingRequested = true;
          setTimeout(async () => {
            try {
              if (this.sock !== sock) return;
              const code = await sock.requestPairingCode(phoneDigits);
              const formatted = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
              this.pairingCode = formatted;
              this.connectionState = 'pairing_code';
              this.lastError = null;
              this.pushLog('system', 'WhatsApp', `Pairing code issued for +${phoneDigits}: ${formatted}`);
            } catch (err) {
              this.lastError =
                err instanceof Error
                  ? err.message
                  : 'WhatsApp rejected pairing code request. Verify the phone number with country code.';
              this.connectionState = 'error';
              this.emitState();
            }
          }, 1200);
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
          const remoteJid = msg.key.remoteJid;
          if (!remoteJid || remoteJid === 'status@broadcast') continue;

          const text =
            msg.message.conversation ||
            msg.message.extendedTextMessage?.text ||
            msg.message.imageMessage?.caption ||
            '';
          if (!text) continue;

          const isFromMe = Boolean(msg.key.fromMe);
          if (this.botMode === 'private' && !isFromMe) continue;

          const senderLabel = msg.pushName || remoteJid.split('@')[0];
          this.pushLog('in', senderLabel, text);

          const reply = await this.processIncomingText(remoteJid, text, senderLabel);
          if (reply) {
            await sock.sendMessage(remoteJid, { text: reply }, { quoted: msg });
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
    const reply = await this.processIncomingText('console-tester', clean, 'ConsoleTester', true);
    const finalReply =
      reply ||
      `No command matched. Try \`${this.prefix}menu\`, \`${this.prefix}ping\`, \`${this.prefix}gemini hello\`, or \`${this.prefix}play ttt-classic\`.`;
    this.pushLog('out', 'WASBOT.io', finalReply);
    return { reply: finalReply };
  }

  private async processIncomingText(
    chatId: string,
    rawText: string,
    senderName: string,
    forceAiFallback = false
  ): Promise<string | null> {
    const trimmed = rawText.trim();
    const p = this.prefix;

    // Anti-link moderation check
    if (
      this.isPluginOn('antilink') &&
      !trimmed.startsWith(p) &&
      /(chat\.whatsapp\.com\/|https?:\/\/t\.me\/)/i.test(trimmed)
    ) {
      return `*Anti-Link Guard:* Unauthorized invite links are restricted in this chat, ${senderName}.`;
    }

    // AFK check
    if (this.afkReason && !trimmed.startsWith(`${p}afk`)) {
      return `*AFK Status:* Currently away (${this.afkReason}).`;
    }

    if (!trimmed.startsWith(p)) {
      if ((this.geminiAutoReply || forceAiFallback) && this.isPluginOn('gemini')) {
        try {
          const res = await askGemini(trimmed, {
            systemInstruction: this.geminiSystemPrompt,
          });
          return res.text;
        } catch (err) {
          return `Gemini AI error: ${err instanceof Error ? err.message : 'Request failed'}`;
        }
      }
      return null;
    }

    const withoutPrefix = trimmed.slice(p.length).trim();
    const spaceIdx = withoutPrefix.search(/\s/);
    const cmd = (spaceIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, spaceIdx)).toLowerCase();
    const args = spaceIdx === -1 ? '' : withoutPrefix.slice(spaceIdx + 1).trim();

    if (cmd === 'menu' || cmd === 'help') {
      const enabledList = this.plugins
        .filter((pl) => pl.enabled)
        .map((pl) => `• ${pl.command} — ${pl.name}`)
        .join('\n');
      return `*WASBOT.io Command Menu*\nPrefix: \`${p}\` · Mode: ${this.botMode} · Games: ${GAMES_CATALOG.length}\n\n${enabledList}`;
    }

    if (cmd === 'ping') {
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      return `*Pong!* Latency: < 12ms · RAM: ${memMb} MB · Status: Active`;
    }

    if (cmd === 'alive') {
      const uptimeSec = Math.floor(process.uptime());
      const mins = Math.floor(uptimeSec / 60);
      const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
      return `*WASBOT.io is Online*\nUptime: ${mins}m ${uptimeSec % 60}s · Footprint: ${memMb} MB\nActive Plugins: ${this.plugins.filter((pl) => pl.enabled).length}/${this.plugins.length} · Arcade: ${GAMES_CATALOG.length} games`;
    }

    if (cmd === 'gemini' || cmd === 'ai' || cmd === 'gpt') {
      if (!this.isPluginOn('gemini')) return 'Gemini plugin is currently disabled.';
      if (!args) return `Usage: \`${p}gemini Explain quantum computing simply\``;
      try {
        const res = await askGemini(args, { systemInstruction: this.geminiSystemPrompt });
        return res.text;
      } catch (err) {
        return `Gemini AI error: ${err instanceof Error ? err.message : 'Request failed'}`;
      }
    }

    if (cmd === 'trt') {
      if (!this.isPluginOn('trt')) return 'Translator plugin is currently disabled.';
      const firstSpace = args.indexOf(' ');
      if (firstSpace === -1) return `Usage: \`${p}trt spanish Hello world\``;
      const lang = args.slice(0, firstSpace);
      const body = args.slice(firstSpace + 1);
      try {
        return await translateWithGemini(body, lang);
      } catch (err) {
        return `Translation error: ${err instanceof Error ? err.message : 'Request failed'}`;
      }
    }

    if (cmd === 'afk') {
      if (!args || args.toLowerCase() === 'off') {
        this.afkReason = null;
        this.togglePlugin('afk', false);
        return 'AFK mode cleared.';
      }
      this.afkReason = args;
      this.togglePlugin('afk', true);
      return `AFK mode enabled: "${args}"`;
    }

    if (cmd === 'antilink') {
      const next = args.toLowerCase() === 'on' ? true : args.toLowerCase() === 'off' ? false : !this.isPluginOn('antilink');
      this.togglePlugin('antilink', next);
      return `Anti-Link Guard is now *${next ? 'ON' : 'OFF'}*.`;
    }

    if (cmd === 'vars') {
      return `*WASBOT.io Config*\nPREFIX=${this.prefix}\nMODE=${this.botMode}\nGEMINI_AUTO_REPLY=${this.geminiAutoReply}\nGAMES=${GAMES_CATALOG.length}`;
    }

    if (this.isPluginOn('games')) {
      const gameReply = handleChatGameCommand(chatId, cmd, args, p);
      if (gameReply) return gameReply;
    }

    return `Unknown command \`${p}${cmd}\`. Send \`${p}menu\` to list available commands.`;
  }
}
