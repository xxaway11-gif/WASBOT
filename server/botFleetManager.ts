import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  WhatsAppBotManager,
  parsePortableSessionPayload,
  type BotInstanceConfig,
} from './whatsappManager.ts';
import { safeFetchText } from './webBrowserService.ts';
import type { ActiveBotTask, BotLogEntry, CompanionMode, ConnectionState } from '../src/types/wasbot.ts';

export type BotTemplateType = 'levanter' | 'wasbot' | 'custom';

export interface StoredFleetBotRecord {
  id: string;
  name: string;
  template: BotTemplateType;
  prefix: string;
  botMode: 'public' | 'private';
  companionMode: CompanionMode;
  geminiAutoReply: boolean;
  geminiSystemPrompt: string;
  autoStart: boolean;
  sessionConfigured: boolean;
  sessionPreview: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FleetBotPublicState {
  id: string;
  name: string;
  template: BotTemplateType;
  connectionState: ConnectionState;
  mode: 'qr' | 'phone' | null;
  companionMode: CompanionMode;
  linkedPlatform: string | null;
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
  autoStart: boolean;
  sessionAvailable: boolean;
  sessionPreview: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  logs: BotLogEntry[];
  activeTasks?: ActiveBotTask[];
}

export interface DeployBotInput {
  name: string;
  template?: BotTemplateType;
  sessionId?: string;
  prefix?: string;
  botMode?: 'public' | 'private';
  companionMode?: CompanionMode;
  geminiAutoReply?: boolean;
  geminiSystemPrompt?: string;
  createdBy?: string;
}

const TEMPLATE_PROMPTS: Record<BotTemplateType, string> = {
  levanter:
    'You are a Levanter Multi-Device WhatsApp bot hosted on WASBOT Fleet, specializing in fast commands, media extraction, .vv View-Once unlock, moderation, and smart browser tasks.',
  wasbot:
    'You are WASBOT.io AI, a fast, helpful multi-device WhatsApp assistant with 1,100+ commands, arcade games, and web automation.',
  custom:
    'You are a dedicated custom WhatsApp automation bot deployed via Session ID on WASBOT Fleet.',
};

function getDataRoot(): string {
  const isProdOrRender = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
  const root = isProdOrRender
    ? path.join(process.cwd(), '.wasbot-data', 'fleet')
    : path.join(os.tmpdir(), 'wasbot-data', 'fleet');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function maskSessionPreview(rawSessionId: string): string {
  const trimmed = rawSessionId.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 18) return `${trimmed.slice(0, 6)}...`;
  return `${trimmed.slice(0, 14)}...${trimmed.slice(-6)}`;
}

function sanitizeBotId(rawId: string): string {
  const clean = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean || clean.length < 3 || clean.length > 48) {
    throw new Error('Invalid bot identifier.');
  }
  return clean;
}

export class BotFleetManager {
  private readonly fleetRoot: string;
  private readonly registryPath: string;
  private records: StoredFleetBotRecord[] = [];
  private instances = new Map<string, WhatsAppBotManager>();
  private onFleetUpdate: (bots: FleetBotPublicState[]) => void;
  private broadcastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(onFleetUpdate: (bots: FleetBotPublicState[]) => void) {
    this.onFleetUpdate = onFleetUpdate;
    this.fleetRoot = getDataRoot();
    this.registryPath = path.join(this.fleetRoot, 'fleet-bots.json');
    this.loadRegistry();
  }

  private getBotDirs(botId: string): { baseDir: string; authDir: string; mediaDir: string } {
    const cleanId = sanitizeBotId(botId);
    const baseDir = path.resolve(this.fleetRoot, 'bots', cleanId);
    const botsRoot = path.resolve(this.fleetRoot, 'bots');
    if (!baseDir.startsWith(botsRoot + path.sep)) {
      throw new Error('Invalid bot workspace path.');
    }
    const authDir = path.join(baseDir, 'wa-auth');
    const mediaDir = path.join(baseDir, 'wa-media');
    fs.mkdirSync(authDir, { recursive: true });
    fs.mkdirSync(mediaDir, { recursive: true });
    return { baseDir, authDir, mediaDir };
  }

  private loadRegistry(): void {
    try {
      if (!fs.existsSync(this.registryPath)) {
        this.records = [];
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(this.registryPath, 'utf-8'));
      if (Array.isArray(parsed)) {
        this.records = parsed.filter(
          (r): r is StoredFleetBotRecord => Boolean(r && typeof r.id === 'string' && typeof r.name === 'string')
        );
      }
    } catch {
      this.records = [];
    }
  }

  private saveRegistry(): void {
    try {
      fs.mkdirSync(this.fleetRoot, { recursive: true });
      fs.writeFileSync(this.registryPath, JSON.stringify(this.records.slice(0, 25), null, 2), 'utf-8');
    } catch {
      // Non-fatal
    }
  }

  private scheduleBroadcast(): void {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      this.onFleetUpdate(this.listBots());
    }, 150);
  }

  private ensureManager(rec: StoredFleetBotRecord): WhatsAppBotManager {
    const existing = this.instances.get(rec.id);
    if (existing) return existing;

    const { authDir, mediaDir } = this.getBotDirs(rec.id);
    const config: BotInstanceConfig = {
      instanceId: rec.id,
      label: rec.name,
      authDir,
      mediaDir,
      isPrimary: false,
      defaultPrefix: rec.prefix,
      defaultBotMode: rec.botMode,
      defaultCompanionMode: rec.companionMode,
      defaultSystemPrompt: rec.geminiSystemPrompt,
    };

    const mgr = new WhatsAppBotManager(
      () => {
        this.scheduleBroadcast();
      },
      undefined,
      config
    );
    mgr.updateSettings({
      prefix: rec.prefix,
      botMode: rec.botMode,
      geminiAutoReply: rec.geminiAutoReply,
      geminiSystemPrompt: rec.geminiSystemPrompt,
    });
    this.instances.set(rec.id, mgr);
    return mgr;
  }

  private async tryResolveGistSession(gistId: string): Promise<string | null> {
    if (!/^[a-f0-9]{16,40}$/i.test(gistId)) return null;
    try {
      const apiRes = await safeFetchText(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
        Accept: 'application/vnd.github+json',
      });
      if (apiRes.status >= 400 || !apiRes.body.trim()) return null;
      const parsed = JSON.parse(apiRes.body) as {
        files?: Record<string, { content?: string; raw_url?: string }>;
      };
      const files = parsed.files || {};
      const entries = Object.entries(files);
      if (entries.length === 0) return null;

      let credsContent: string | null = null;
      const keyBundle: Record<string, Record<string, unknown>> = {};
      for (const [fname, fileObj] of entries) {
        let content = fileObj?.content || '';
        if (!content && fileObj?.raw_url) {
          const rawRes = await safeFetchText(fileObj.raw_url).catch(() => null);
          if (rawRes && rawRes.status < 400) content = rawRes.body;
        }
        if (!content.trim()) continue;
        const baseName = fname.split('/').pop() || fname;
        if (baseName === 'creds.json') {
          credsContent = content;
          continue;
        }
        if (/^(?:app-state-sync-key|app-state-sync-version|pre-key|session|sender-key)-(.+)\.json$/i.test(baseName)) {
          const match = baseName.match(/^(app-state-sync-key|app-state-sync-version|pre-key|session|sender-key)-(.+)\.json$/i);
          if (match) {
            try {
              const typeMap: Record<string, string> = {
                'app-state-sync-key': 'app-state-sync-key',
                'app-state-sync-version': 'app-state-sync-version',
                'pre-key': 'pre-key',
                session: 'session',
                'sender-key': 'sender-key',
              };
              const kType = typeMap[match[1].toLowerCase()];
              if (kType) {
                if (!keyBundle[kType]) keyBundle[kType] = {};
                keyBundle[kType][match[2]] = JSON.parse(content);
              }
            } catch {
              // ignore non-JSON auxiliary file
            }
          }
        }
      }

      if (credsContent) {
        const credsObj = JSON.parse(credsContent) as Record<string, unknown>;
        return JSON.stringify({ creds: credsObj, keys: keyBundle });
      }
      const firstContent = entries[0]?.[1]?.content?.trim();
      return firstContent || null;
    } catch {
      return null;
    }
  }

  private async resolveInputSessionString(rawInput: string): Promise<string> {
    const cleaned = rawInput
      .trim()
      .replace(/^SESSION_ID\s*=\s*/i, '')
      .replace(/^["']|["']$/g, '')
      .trim();
    if (!cleaned) return '';

    // Support direct GitHub Gist URLs, Pastebin URLs, or raw Session JSON URLs safely via SSRF-checked fetch
    if (/^https?:\/\//i.test(cleaned)) {
      const gistMatch = cleaned.match(/gist\.github\.com\/(?:[^/]+\/)?([a-f0-9]{16,40})/i);
      if (gistMatch?.[1]) {
        const resolvedGist = await this.tryResolveGistSession(gistMatch[1]);
        if (resolvedGist) return resolvedGist;
      }

      let fetchTarget = cleaned;
      const pasteMatch = cleaned.match(/^https?:\/\/(?:www\.)?pastebin\.com\/(?!raw\/)([a-zA-Z0-9]+)/i);
      if (pasteMatch?.[1]) {
        fetchTarget = `https://pastebin.com/raw/${pasteMatch[1]}`;
      }

      const res = await safeFetchText(fetchTarget, { Accept: 'application/json,text/plain,*/*' });
      if (res.status >= 400 || !res.body.trim()) {
        throw new Error(`Could not fetch Session ID URL (HTTP ${res.status}).`);
      }
      return res.body.trim();
    }

    // Try public Gist lookup if user pasted GIST~<hex> or levanter_<hex> (falls through gracefully if private)
    const tokenHexMatch = cleaned.match(/^(?:GIST[~_:-]|levanter_)([a-f0-9]{20,40})$/i);
    if (tokenHexMatch?.[1]) {
      const resolvedGist = await this.tryResolveGistSession(tokenHexMatch[1]);
      if (resolvedGist) return resolvedGist;
    }

    return cleaned;
  }

  private toPublicState(rec: StoredFleetBotRecord): FleetBotPublicState {
    const mgr = this.ensureManager(rec);
    const pub = mgr.getPublicState();
    return {
      id: rec.id,
      name: rec.name,
      template: rec.template,
      connectionState: pub.connectionState,
      mode: pub.mode,
      companionMode: pub.companionMode || rec.companionMode,
      linkedPlatform: pub.linkedPlatform || null,
      qrDataUrl: pub.qrDataUrl,
      pairingCode: pub.pairingCode,
      phoneNumber: pub.phoneNumber,
      userJid: pub.userJid,
      userName: pub.userName,
      lastError: pub.lastError,
      prefix: pub.prefix,
      botMode: pub.botMode,
      geminiAutoReply: pub.geminiAutoReply,
      geminiSystemPrompt: pub.geminiSystemPrompt,
      autoStart: rec.autoStart,
      sessionAvailable: pub.sessionAvailable || rec.sessionConfigured,
      sessionPreview: rec.sessionPreview,
      createdBy: rec.createdBy,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      logs: pub.logs.slice(0, 15),
      activeTasks: pub.activeTasks || [],
    };
  }

  public listBots(): FleetBotPublicState[] {
    return this.records.map((rec) => this.toPublicState(rec));
  }

  public getBot(rawId: string): FleetBotPublicState {
    const rec = this.findRecord(rawId);
    return this.toPublicState(rec);
  }

  private findRecord(rawId: string): StoredFleetBotRecord {
    const cleanId = sanitizeBotId(rawId);
    const rec = this.records.find((r) => r.id === cleanId);
    if (!rec) {
      throw new Error('Deployed bot not found.');
    }
    return rec;
  }

  public async deployBot(input: DeployBotInput): Promise<FleetBotPublicState> {
    if (this.records.length >= 12) {
      throw new Error('Bot Fleet limit (12 bots) reached. Remove an unused bot first.');
    }
    const cleanName = input.name.trim().replace(/\s+/g, ' ').slice(0, 36);
    if (cleanName.length < 2) {
      throw new Error('Bot name must be at least 2 characters.');
    }

    const template: BotTemplateType =
      input.template === 'wasbot' || input.template === 'custom' ? input.template : 'levanter';
    const prefix = ((input.prefix || '.').trim() || '.').slice(0, 2);
    const botMode: 'public' | 'private' = input.botMode === 'public' ? 'public' : 'private';
    const companionMode: CompanionMode =
      input.companionMode === 'web' || input.companionMode === 'smb_android'
        ? input.companionMode
        : 'android';
    const geminiAutoReply = Boolean(input.geminiAutoReply);
    const geminiSystemPrompt =
      (input.geminiSystemPrompt || '').trim().slice(0, 1000) || TEMPLATE_PROMPTS[template];

    const resolvedSession = await this.resolveInputSessionString(input.sessionId || '');
    if (resolvedSession) {
      // Validate session payload BEFORE persisting the bot record
      parsePortableSessionPayload(resolvedSession);
    }

    const now = new Date().toISOString();
    const id = `bot_${crypto.randomBytes(4).toString('hex')}`;
    const record: StoredFleetBotRecord = {
      id,
      name: cleanName,
      template,
      prefix,
      botMode,
      companionMode,
      geminiAutoReply,
      geminiSystemPrompt,
      autoStart: Boolean(resolvedSession),
      sessionConfigured: Boolean(resolvedSession),
      sessionPreview: resolvedSession ? maskSessionPreview(resolvedSession) : null,
      createdBy: (input.createdBy || 'Owner').trim().slice(0, 40) || 'Owner',
      createdAt: now,
      updatedAt: now,
    };

    this.records.unshift(record);
    this.saveRegistry();

    const mgr = this.ensureManager(record);
    if (resolvedSession) {
      await mgr.restoreSessionId(resolvedSession, companionMode);
    }

    this.onFleetUpdate(this.listBots());
    return this.toPublicState(record);
  }

  public async startBot(rawId: string): Promise<FleetBotPublicState> {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    rec.autoStart = true;
    rec.updatedAt = new Date().toISOString();
    this.saveRegistry();
    await mgr.autoBootSession();
    if (mgr.getPublicState().connectionState === 'disconnected' && !mgr.getPublicState().sessionAvailable) {
      await mgr.connectWithQR(rec.companionMode);
    }
    this.onFleetUpdate(this.listBots());
    return this.toPublicState(rec);
  }

  public async stopBot(rawId: string): Promise<FleetBotPublicState> {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    rec.autoStart = false;
    rec.updatedAt = new Date().toISOString();
    this.saveRegistry();
    await mgr.disconnect(false);
    this.onFleetUpdate(this.listBots());
    return this.toPublicState(rec);
  }

  public async connectBotQR(rawId: string, companionMode?: CompanionMode): Promise<FleetBotPublicState> {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    if (companionMode) {
      rec.companionMode = companionMode;
      rec.updatedAt = new Date().toISOString();
      this.saveRegistry();
    }
    await mgr.connectWithQR(rec.companionMode);
    this.onFleetUpdate(this.listBots());
    return this.toPublicState(rec);
  }

  public async connectBotPhone(
    rawId: string,
    phoneNumber: string,
    companionMode?: CompanionMode
  ): Promise<FleetBotPublicState> {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    if (companionMode) {
      rec.companionMode = companionMode;
      rec.updatedAt = new Date().toISOString();
      this.saveRegistry();
    }
    await mgr.connectWithPhone(phoneNumber, rec.companionMode);
    this.onFleetUpdate(this.listBots());
    return this.toPublicState(rec);
  }

  public async restoreBotSession(rawId: string, rawSessionId: string): Promise<FleetBotPublicState> {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    const resolvedSession = await this.resolveInputSessionString(rawSessionId);
    if (!resolvedSession) {
      throw new Error('Please paste a valid Session ID.');
    }
    await mgr.restoreSessionId(resolvedSession, rec.companionMode);
    rec.sessionConfigured = true;
    rec.sessionPreview = maskSessionPreview(resolvedSession);
    rec.autoStart = true;
    rec.updatedAt = new Date().toISOString();
    this.saveRegistry();
    this.onFleetUpdate(this.listBots());
    return this.toPublicState(rec);
  }

  public exportBotSession(rawId: string): string {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    return mgr.exportSessionId();
  }

  public updateBotSettings(
    rawId: string,
    opts: {
      name?: string;
      prefix?: string;
      botMode?: 'public' | 'private';
      companionMode?: CompanionMode;
      geminiAutoReply?: boolean;
      geminiSystemPrompt?: string;
    }
  ): FleetBotPublicState {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    if (typeof opts.name === 'string' && opts.name.trim().length >= 2) {
      rec.name = opts.name.trim().slice(0, 36);
    }
    if (typeof opts.prefix === 'string' && opts.prefix.trim()) {
      rec.prefix = opts.prefix.trim().slice(0, 2);
    }
    if (opts.botMode === 'public' || opts.botMode === 'private') {
      rec.botMode = opts.botMode;
    }
    if (opts.companionMode === 'android' || opts.companionMode === 'smb_android' || opts.companionMode === 'web') {
      rec.companionMode = opts.companionMode;
    }
    if (typeof opts.geminiAutoReply === 'boolean') {
      rec.geminiAutoReply = opts.geminiAutoReply;
    }
    if (typeof opts.geminiSystemPrompt === 'string' && opts.geminiSystemPrompt.trim()) {
      rec.geminiSystemPrompt = opts.geminiSystemPrompt.trim().slice(0, 1000);
    }
    rec.updatedAt = new Date().toISOString();
    this.saveRegistry();

    mgr.updateSettings({
      prefix: rec.prefix,
      botMode: rec.botMode,
      geminiAutoReply: rec.geminiAutoReply,
      geminiSystemPrompt: rec.geminiSystemPrompt,
    });
    this.onFleetUpdate(this.listBots());
    return this.toPublicState(rec);
  }

  public async runBotCommand(rawId: string, command: string): Promise<{ reply: string; bot: FleetBotPublicState }> {
    const rec = this.findRecord(rawId);
    const mgr = this.ensureManager(rec);
    const res = await mgr.executeConsoleCommand(command);
    this.onFleetUpdate(this.listBots());
    return { reply: res.reply, bot: this.toPublicState(rec) };
  }

  public async deleteBot(rawId: string): Promise<FleetBotPublicState[]> {
    const rec = this.findRecord(rawId);
    const mgr = this.instances.get(rec.id);
    if (mgr) {
      await mgr.shutdownGracefully().catch(() => {});
      this.instances.delete(rec.id);
    }
    this.records = this.records.filter((r) => r.id !== rec.id);
    this.saveRegistry();

    try {
      const { baseDir } = this.getBotDirs(rec.id);
      fs.rmSync(baseDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }

    const list = this.listBots();
    this.onFleetUpdate(list);
    return list;
  }

  public async autoBootFleet(): Promise<void> {
    for (const rec of this.records) {
      const mgr = this.ensureManager(rec);
      if (rec.autoStart) {
        void mgr.autoBootSession().catch(() => {});
      }
    }
  }

  public async shutdownAll(): Promise<void> {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    await Promise.all(
      Array.from(this.instances.values()).map((mgr) => mgr.shutdownGracefully().catch(() => {}))
    );
  }
}
