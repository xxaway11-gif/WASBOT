import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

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

const BASE_DIR = path.resolve(os.tmpdir(), 'wasbot-auth');
fs.mkdirSync(BASE_DIR, { recursive: true });

function safeStorePath(fileName: string): string {
  const resolved = path.resolve(BASE_DIR, fileName);
  if (!resolved.startsWith(BASE_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

const USERS_FILE = safeStorePath('users.json');
const CUSTOM_CMDS_FILE = safeStorePath('custom-commands.json');

interface SessionEntry {
  userId: string;
  username: string;
  expiresAt: number;
}

const activeSessions = new Map<string, SessionEntry>();

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(BASE_DIR, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '_');
}

export function validateUsername(raw: string): { key: string; displayName: string } {
  const displayName = raw.trim().replace(/\s+/g, ' ');
  if (displayName.length < 2 || displayName.length > 24) {
    throw new Error('Username must be 2 to 24 characters.');
  }
  if (!/^[a-zA-Z0-9_ .-]+$/.test(displayName)) {
    throw new Error('Username may only use letters, numbers, spaces, dots, hyphens, and underscores.');
  }
  const key = normalizeUsername(displayName);
  return { key, displayName };
}

function loadUsers(): UserAccount[] {
  return readJsonFile<UserAccount[]>(USERS_FILE, []);
}

function saveUsers(users: UserAccount[]): void {
  writeJsonFile(USERS_FILE, users.slice(0, 500));
}

function issueToken(user: UserAccount): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, {
    userId: user.id,
    username: user.username,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });
  return token;
}

export function registerUser(rawUsername: string): { user: UserAccount; token: string } {
  const { key, displayName } = validateUsername(rawUsername);
  const users = loadUsers();
  if (users.some((u) => u.username === key)) {
    throw new Error('Username already exists. Tap Login instead.');
  }
  const now = new Date().toISOString();
  const user: UserAccount = {
    id: crypto.randomUUID(),
    username: key,
    displayName,
    createdAt: now,
    lastLoginAt: now,
  };
  users.unshift(user);
  saveUsers(users);
  return { user, token: issueToken(user) };
}

export function loginUser(rawUsername: string): { user: UserAccount; token: string } {
  const { key } = validateUsername(rawUsername);
  const users = loadUsers();
  const existing = users.find((u) => u.username === key);
  if (!existing) {
    throw new Error('USER_NOT_FOUND');
  }
  existing.lastLoginAt = new Date().toISOString();
  saveUsers(users);
  return { user: existing, token: issueToken(existing) };
}

export function verifyBearerToken(authHeader: string | undefined): UserAccount | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  const session = activeSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  const users = loadUsers();
  return users.find((u) => u.id === session.userId) || null;
}

export function revokeBearerToken(authHeader: string | undefined): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const token = authHeader.slice('Bearer '.length).trim();
  if (token) activeSessions.delete(token);
}

export function listCustomCommands(): CustomCommandItem[] {
  return readJsonFile<CustomCommandItem[]>(CUSTOM_CMDS_FILE, []);
}

export function upsertCustomCommand(input: {
  trigger: string;
  response: string;
  mode?: 'static' | 'ai';
  description?: string;
  createdBy: string;
}): CustomCommandItem[] {
  const cleanTrigger = input.trigger.trim().replace(/^[.!/#]+/, '').toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(cleanTrigger)) {
    throw new Error('Command trigger must be 1-32 characters (letters, numbers, _ or -).');
  }
  const cleanResponse = input.response.trim();
  if (!cleanResponse || cleanResponse.length > 1000) {
    throw new Error('Command response must be 1 to 1,000 characters.');
  }
  const mode: 'static' | 'ai' = input.mode === 'ai' ? 'ai' : 'static';
  const description = (input.description || '').trim().slice(0, 140) || `Custom ${mode === 'ai' ? 'Gemini AI' : 'reply'} command`;

  const current = listCustomCommands().filter((c) => c.trigger !== cleanTrigger);
  const next: CustomCommandItem[] = [
    {
      trigger: cleanTrigger,
      response: cleanResponse,
      mode,
      description,
      createdBy: input.createdBy || 'Owner',
      createdAt: new Date().toISOString(),
    },
    ...current,
  ].slice(0, 250);
  writeJsonFile(CUSTOM_CMDS_FILE, next);
  return next;
}

export function removeCustomCommand(rawTrigger: string): { removed: boolean; commands: CustomCommandItem[] } {
  const cleanTrigger = rawTrigger.trim().replace(/^[.!/#]+/, '').toLowerCase();
  const current = listCustomCommands();
  const next = current.filter((c) => c.trigger !== cleanTrigger);
  if (next.length === current.length) {
    return { removed: false, commands: current };
  }
  writeJsonFile(CUSTOM_CMDS_FILE, next);
  return { removed: true, commands: next };
}
