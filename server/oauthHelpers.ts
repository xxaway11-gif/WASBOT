import crypto from 'node:crypto';
import type { UserAccount } from './userStore.ts';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  nonceHash: string;
  redirectUri?: string;
  expiresAt: number;
}

export interface OAuthSessionEntry {
  accessToken: string;
  user: UserAccount;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, OAuthSessionEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';
export const PRIMARY_RENDER_APP_URL = 'https://wasbot-07ep.onrender.com';

export function getAppUrl(): string {
  const raw =
    process.env['APP_URL']?.trim() ||
    process.env['RENDER_EXTERNAL_URL']?.trim() ||
    PRIMARY_RENDER_APP_URL;
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>([PRIMARY_RENDER_APP_URL]);
  for (const candidate of [
    process.env['APP_URL']?.trim(),
    process.env['RENDER_EXTERNAL_URL']?.trim(),
  ]) {
    if (!candidate) continue;
    try {
      origins.add(new URL(candidate).origin);
    } catch {
      // Ignore invalid env URL
    }
  }
  if (process.env['NODE_ENV'] !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }
  return origins;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  return Boolean(originHeader && getAllowedOrigins().has(originHeader));
}

export interface RequestUrlHints {
  headers?: Record<string, string | string[] | undefined>;
  protocol?: string;
  get?: (name: string) => string | undefined;
}

export function resolveRequestAppUrl(req?: RequestUrlHints): string {
  if (!req) return getAppUrl();
  const allowed = getAllowedOrigins();
  const candidates: string[] = [];

  const originHeader = req.headers?.['origin'];
  if (typeof originHeader === 'string' && originHeader) {
    candidates.push(originHeader);
  }
  const refererHeader = req.headers?.['referer'];
  if (typeof refererHeader === 'string' && refererHeader) {
    try {
      candidates.push(new URL(refererHeader).origin);
    } catch {
      // Ignore malformed referer
    }
  }
  const hostHeader = req.get?.('host') || req.headers?.['host'];
  if (typeof hostHeader === 'string' && hostHeader) {
    const proto = req.protocol || (hostHeader.includes('localhost') || hostHeader.startsWith('127.0.0.1') ? 'http' : 'https');
    candidates.push(`${proto}://${hostHeader}`);
  }

  for (const candidate of candidates) {
    if (allowed.has(candidate)) {
      return candidate.replace(/\/+$/, '');
    }
  }
  return getAppUrl();
}

export function getRedirectUri(callbackPath = '/auth/callback', req?: RequestUrlHints): string {
  return `${resolveRequestAppUrl(req)}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(redirectUri?: string): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    redirectUri,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthStateWithMeta(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: boolean; redirectUri?: string } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const match =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return match ? { valid: true, redirectUri: entry.redirectUri } : { valid: false };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  return consumeOAuthStateWithMeta(incomingState, cookieNonce).valid;
}

export function saveOAuthSession(sessionId: string, accessToken: string, user: UserAccount): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    user,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getOAuthSession(sessionId: string | undefined): OAuthSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteOAuthSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Meta authentication successful. This window will close automatically.'
    : 'Meta authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Meta Sign In</title></head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
