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

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
  lastLoginAt: string;
  authProvider?: 'local' | 'meta';
  metaId?: string;
  email?: string;
  avatarUrl?: string;
}

export interface CustomCommandItem {
  trigger: string;
  response: string;
  mode: 'static' | 'ai';
  description: string;
  createdBy: string;
  createdAt: string;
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

export interface ActiveBotTaskStep {
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
}

export interface ActiveBotTask {
  id: string;
  chatId: string;
  title: string;
  status: 'running' | 'done' | 'error';
  steps: ActiveBotTaskStep[];
  startedAt: string;
  updatedAt: string;
}

export type CompanionMode = 'android' | 'smb_android' | 'web';

export interface WhatsAppPublicState {
  connectionState: ConnectionState;
  mode: 'qr' | 'phone' | null;
  companionMode?: CompanionMode;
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
  activeTasks?: ActiveBotTask[];
  startedAt: string;
  sessionAvailable: boolean;
  envSessionConfigured?: boolean;
  protection?: ProtectionAndSyncState;
}

export interface KeepAlivePingRecord {
  id: string;
  timestamp: string;
  targetUrl: string;
  status: number | null;
  latencyMs: number;
  ok: boolean;
  source: 'scheduler' | 'manual' | 'external';
  error?: string;
}

export interface KeepAliveStatus {
  enabled: boolean;
  intervalMinutes: number;
  targetUrl: string;
  lastPingAt: string | null;
  nextPingAt: string | null;
  totalPings: number;
  successPings: number;
  history: KeepAlivePingRecord[];
}

export interface SystemMetrics {
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  nodeVersion: string;
  gamesCount: number;
}

export interface MultiplayerPlayer {
  id: string;
  name: string;
  score: number;
  symbol: string;
}

import type { GameDefinition, GameLevel } from '../../shared/gamesCatalog';

export interface MultiplayerRoomPublic {
  roomId: string;
  chatId: string;
  gameSlug: string;
  gameTitle: string;
  engine: string;
  difficulty: GameLevel;
  hostName: string;
  status: 'setup' | 'lobby' | 'playing' | 'finished';
  mode: 'multiplayer' | 'solo';
  maxPlayers: null;
  players: MultiplayerPlayer[];
  expiresAt: number | null;
  countdownSeconds: number;
  turnIndex: number;
  turnExpiresAt?: number | null;
  turnCountdownSeconds?: number;
  boardSummary: string;
  lastMessage: string;
  customGame?: GameDefinition;
}

export type BotTemplateType = 'levanter' | 'wasbot' | 'custom';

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
}

export type ActiveTab = 'overview' | 'connect' | 'deploy' | 'games' | 'gemini' | 'keepalive';
