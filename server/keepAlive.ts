import net from 'node:net';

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

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 0) return true;
  }
  return false;
}

export function validateExternalPingUrl(raw: string): string {
  const trimmed = raw.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Keep-alive URL must start with http:// or https://');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Custom keep-alive URLs must point to a public host.');
  }
  return parsed.toString();
}

export class KeepAliveEngine {
  private enabled = true;
  private intervalMinutes: number;
  private customTargetUrl = '';
  private port: number;
  private timer: NodeJS.Timeout | null = null;
  private nextPingTime: number | null = null;
  private totalPings = 0;
  private successPings = 0;
  private history: KeepAlivePingRecord[] = [];
  private onUpdate?: (status: KeepAliveStatus) => void;

  constructor(port: number, onUpdate?: (status: KeepAliveStatus) => void) {
    this.port = port;
    this.onUpdate = onUpdate;
    const envMin = Number(process.env.KEEP_ALIVE_INTERVAL_MIN || 9);
    this.intervalMinutes =
      Number.isFinite(envMin) && envMin >= 1 && envMin <= 14 ? Math.round(envMin) : 9;
  }

  public resolveTargetUrl(): string {
    if (this.customTargetUrl) {
      return this.customTargetUrl;
    }
    const renderUrl = (process.env.RENDER_EXTERNAL_URL || '').trim();
    if (renderUrl) {
      return `${renderUrl.replace(/\/+$/, '')}/health`;
    }
    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl && !appUrl.includes('MY_APP_URL')) {
      return `${appUrl.replace(/\/+$/, '')}/health`;
    }
    return `http://127.0.0.1:${this.port}/health`;
  }

  public start(): void {
    this.stopTimer();
    if (!this.enabled) {
      this.nextPingTime = null;
      this.emitUpdate();
      return;
    }
    const intervalMs = this.intervalMinutes * 60 * 1000;
    this.nextPingTime = Date.now() + intervalMs;
    this.timer = setInterval(() => {
      void this.pingNow('scheduler');
    }, intervalMs);
    this.timer.unref?.();
    this.emitUpdate();
  }

  public configure(opts: {
    enabled?: boolean;
    intervalMinutes?: number;
    customTargetUrl?: string;
  }): KeepAliveStatus {
    if (typeof opts.enabled === 'boolean') {
      this.enabled = opts.enabled;
    }
    if (typeof opts.intervalMinutes === 'number' && Number.isFinite(opts.intervalMinutes)) {
      this.intervalMinutes = Math.min(14, Math.max(1, Math.round(opts.intervalMinutes)));
    }
    if (typeof opts.customTargetUrl === 'string') {
      const cleaned = opts.customTargetUrl.trim();
      if (cleaned === '') {
        this.customTargetUrl = '';
      } else {
        this.customTargetUrl = validateExternalPingUrl(cleaned);
      }
    }
    this.start();
    return this.getStatus();
  }

  public async pingNow(source: 'scheduler' | 'manual' | 'external' = 'manual'): Promise<KeepAlivePingRecord> {
    const targetUrl = this.resolveTargetUrl();
    const startMs = Date.now();
    let status: number | null = null;
    let ok = false;
    let error: string | undefined;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'WASBOT-KeepAlive/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      status = res.status;
      ok = res.ok;
    } catch (err) {
      error = err instanceof Error ? err.message : 'Ping request failed';
    }

    const latencyMs = Math.max(1, Date.now() - startMs);
    const record: KeepAlivePingRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      targetUrl,
      status,
      latencyMs,
      ok,
      source,
      error,
    };

    this.totalPings += 1;
    if (ok) this.successPings += 1;
    this.history = [record, ...this.history].slice(0, 30);

    if (this.enabled) {
      this.nextPingTime = Date.now() + this.intervalMinutes * 60 * 1000;
    }
    this.emitUpdate();
    return record;
  }

  public recordExternalPing(): void {
    const record: KeepAlivePingRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      targetUrl: '/health (inbound monitor)',
      status: 200,
      latencyMs: 1,
      ok: true,
      source: 'external',
    };
    this.totalPings += 1;
    this.successPings += 1;
    this.history = [record, ...this.history].slice(0, 30);
    this.emitUpdate();
  }

  public getStatus(): KeepAliveStatus {
    return {
      enabled: this.enabled,
      intervalMinutes: this.intervalMinutes,
      targetUrl: this.resolveTargetUrl(),
      lastPingAt: this.history[0]?.timestamp ?? null,
      nextPingAt: this.nextPingTime ? new Date(this.nextPingTime).toISOString() : null,
      totalPings: this.totalPings,
      successPings: this.successPings,
      history: this.history,
    };
  }

  public stop(): void {
    this.stopTimer();
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private emitUpdate(): void {
    if (this.onUpdate) {
      this.onUpdate(this.getStatus());
    }
  }
}
