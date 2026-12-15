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
}

export interface CustomCommandItem {
  trigger: string;
  response: string;
  mode: 'static' | 'ai';
  description: string;
  createdBy: string;
  createdAt: string;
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

export interface MultiplayerRoomPublic {
  roomId: string;
  chatId: string;
  gameSlug: string;
  gameTitle: string;
  engine: string;
  hostName: string;
  status: 'lobby' | 'playing' | 'finished';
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
}

export type ActiveTab = 'overview' | 'connect' | 'games' | 'gemini' | 'keepalive';
