import dns from 'node:dns/promises';
import net from 'node:net';
import { askGemini } from './geminiService.ts';
import { isOfflineModeForced, smartOfflineAnswer } from './smartOfflineBrain.ts';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 WASBOT-Browser/1.0';
const MAX_FETCH_BYTES = 1_200_000;
const FETCH_TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 6;

export interface PendingDetailRequest {
  cmd: string;
  baseArgs: string;
  question: string;
  defaultArgs: string;
  expiresAt: number;
}

export interface ParsedWebTask {
  rawTask: string;
  inputs: string[];
  steps: string[];
  keywords: string[];
}

export interface ExtractedFormField {
  tag: 'input' | 'textarea' | 'select' | 'button';
  name: string;
  type: string;
  placeholder: string;
  defaultValue?: string;
}

export interface ExtractedForm {
  action: string;
  method: 'GET' | 'POST';
  fields: ExtractedFormField[];
  hiddenFields: Array<{ name: string; value: string }>;
  submitLabels: string[];
}

export interface ChatBrowserSession {
  chatId: string;
  active: boolean;
  currentUrl: string;
  history: string[];
  title: string;
  description: string;
  headings: string[];
  links: Array<{ text: string; url: string }>;
  forms: ExtractedForm[];
  textLines: string[];
  excerpt: string;
  cookies: Record<string, string>;
  updatedAt: number;
}

const chatBrowserSessions = new Map<string, ChatBrowserSession>();
const BROWSER_SESSION_TTL_MS = 30 * 60_000;

export function getBrowserSession(chatId: string): ChatBrowserSession | null {
  const s = chatBrowserSessions.get(chatId);
  if (!s) return null;
  if (Date.now() - s.updatedAt > BROWSER_SESSION_TTL_MS) {
    chatBrowserSessions.delete(chatId);
    return null;
  }
  return s;
}

export function hasActiveBrowserSession(chatId: string): boolean {
  const s = getBrowserSession(chatId);
  return Boolean(s && s.active);
}

export function closeBrowserSession(chatId: string): boolean {
  const existed = chatBrowserSessions.has(chatId);
  chatBrowserSessions.delete(chatId);
  return existed;
}

function getOrCreateBrowserSession(chatId: string, active = false): ChatBrowserSession {
  const existing = getBrowserSession(chatId);
  if (existing) {
    if (active) existing.active = true;
    existing.updatedAt = Date.now();
    return existing;
  }
  const created: ChatBrowserSession = {
    chatId,
    active,
    currentUrl: '',
    history: [],
    title: '',
    description: '',
    headings: [],
    links: [],
    forms: [],
    textLines: [],
    excerpt: '',
    cookies: {},
    updatedAt: Date.now(),
  };
  chatBrowserSessions.set(chatId, created);
  if (chatBrowserSessions.size > 120) {
    const oldest = chatBrowserSessions.keys().next().value;
    if (oldest) chatBrowserSessions.delete(oldest);
  }
  return created;
}

function isPrivateIpAddress(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').toLowerCase();
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export function looksLikeUrl(input: string): boolean {
  const s = input.trim();
  if (!s || /\s/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^www\.[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(s)) return true;
  if (!s.includes('/') && /\.(?:png|jpe?g|gif|webp|mp4|mov|webm|mp3|m4a|wav|ogg|pdf|zip|json|txt|ts|tsx|js|css|svg)$/i.test(s)) {
    return false;
  }
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,16}(?:\/[^\s]*)?$/i.test(s);
}

export function normalizeUserUrl(raw: string): string {
  const s = raw.trim().replace(/^<|>$/g, '');
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export async function validateSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(normalizeUserUrl(rawUrl));
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS web addresses are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or private network addresses cannot be browsed.');
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Private or reserved IP addresses cannot be browsed.');
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error(`Could not resolve website host "${host}".`);
  }
  for (const entry of resolved) {
    if (isPrivateIpAddress(entry.address)) {
      throw new Error('Target domain resolves to a restricted private address.');
    }
  }
  return parsed;
}

export function parseWebTaskInstruction(rawTask: string): ParsedWebTask {
  const cleaned = rawTask.trim();
  const inputs: string[] = [];
  const pushInput = (val: string) => {
    const t = val.trim();
    if (t && !inputs.includes(t)) inputs.push(t);
  };

  // Extract parenthesized parameters: (example1), (example2)
  const parenRe = /\(([^()]{1,220})\)/g;
  let pm: RegExpExecArray | null;
  while ((pm = parenRe.exec(cleaned)) !== null) {
    pushInput(pm[1]);
  }

  // Extract quoted parameters: "example" or 'example'
  const quoteRe = /["']([^"']{1,220})["']/g;
  let qm: RegExpExecArray | null;
  while ((qm = quoteRe.exec(cleaned)) !== null) {
    pushInput(qm[1]);
  }

  // Also capture unquoted "use A and B to ..." if no parens/quotes covered them
  if (inputs.length === 0) {
    const useClause = cleaned.match(/\b(?:use|using|with|enter|input|pass|try)\s+(.+?)(?=\s+(?:to|and\s+do|then|for|on)\b|$)/i);
    if (useClause?.[1]) {
      for (const piece of useClause[1].split(/\s*(?:,|&|\band\b)\s*/i)) {
        const cleanPiece = piece.replace(/^[(["']|[)\].,;"']$/g, '').trim();
        if (cleanPiece && cleanPiece.length <= 120 && !/^(?:do|this|that|it|them)$/i.test(cleanPiece)) {
          pushInput(cleanPiece);
        }
      }
    }
  }

  // Extract ordered steps from "to do X and do Y" or "then ..."
  const stepSource = cleaned
    .replace(/^(?:please\s+)?(?:use|using|with)\s+(?:\([^)]+\)|"[^"]+"|[^\n]+?)\s+(?:to\b|and\s+then\b)/i, '')
    .trim();
  const rawSteps = stepSource
    .split(/\s*(?:;|->|\bthen\b|\band\s+(?:also\s+)?(?:do|find|get|check|list|compare|show|summarize|extract|fill|submit|search|tell|give)\b)\s*/i)
    .map((s) => s.replace(/^to\s+/i, '').trim())
    .filter((s) => s.length >= 3);

  const steps = rawSteps.length > 0 ? rawSteps.slice(0, 6) : cleaned ? [cleaned] : [];

  const stopWords = new Set([
    'use', 'using', 'with', 'and', 'then', 'the', 'this', 'that', 'for', 'from', 'into',
    'onto', 'about', 'what', 'when', 'where', 'which', 'how', 'can', 'you', 'please',
    'link', 'page', 'site', 'website', 'browse', 'open', 'visit', 'check', 'find', 'get',
    'give', 'tell', 'show', 'make', 'perform', 'task', 'some', 'more', 'example',
  ]);
  const kwRaw = `${cleaned} ${inputs.join(' ')}`
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const keywords = Array.from(new Set(kwRaw)).slice(0, 14);

  return { rawTask: cleaned, inputs, steps, keywords };
}

async function readResponseWithCap(res: Response, capBytes = MAX_FETCH_BYTES): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const remaining = capBytes - total;
      if (remaining <= 0) break;
      chunks.push(value.byteLength > remaining ? value.slice(0, remaining) : value);
      total += value.byteLength;
      if (total >= capBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

function captureSetCookies(headersObj: Headers, session?: ChatBrowserSession): void {
  if (!session) return;
  const anyHeaders = headersObj as Headers & { getSetCookie?: () => string[] };
  const rawList: string[] =
    typeof anyHeaders.getSetCookie === 'function'
      ? anyHeaders.getSetCookie()
      : headersObj.get('set-cookie')
      ? [headersObj.get('set-cookie') as string]
      : [];
  for (const cookieStr of rawList) {
    const firstPart = cookieStr.split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (name) session.cookies[name] = val;
    }
  }
}

function buildCookieHeader(session?: ChatBrowserSession): string | undefined {
  if (!session) return undefined;
  const entries = Object.entries(session.cookies);
  if (entries.length === 0) return undefined;
  return entries.map(([k, v]) => `${k}=${v}`).join('; ');
}

export async function safeFetchWithSession(
  rawUrl: string,
  session?: ChatBrowserSession,
  opts?: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string }
): Promise<{ finalUrl: string; contentType: string; status: number; body: string }> {
  let currentUrl = await validateSafeExternalUrl(rawUrl);
  let method: 'GET' | 'POST' = opts?.method || 'GET';
  let bodyPayload = opts?.body;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const cookieHdr = buildCookieHeader(session);
      const reqHeaders: Record<string, string> = {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        ...(cookieHdr ? { Cookie: cookieHdr } : {}),
        ...(method === 'POST' && bodyPayload !== undefined
          ? { 'Content-Type': 'application/x-www-form-urlencoded' }
          : {}),
        ...(opts?.headers || {}),
      };
      const res = await fetch(currentUrl.toString(), {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: reqHeaders,
        ...(method === 'POST' && bodyPayload !== undefined ? { body: bodyPayload } : {}),
      });
      captureSetCookies(res.headers, session);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`Redirect (${res.status}) missing destination.`);
        const nextUrl = new URL(loc, currentUrl);
        currentUrl = await validateSafeExternalUrl(nextUrl.toString());
        if (res.status === 301 || res.status === 302 || res.status === 303) {
          method = 'GET';
          bodyPayload = undefined;
        }
        continue;
      }
      const body = await readResponseWithCap(res);
      return {
        finalUrl: currentUrl.toString(),
        contentType: (res.headers.get('content-type') || '').toLowerCase(),
        status: res.status,
        body,
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects while opening page.');
}

export async function safeFetchText(
  rawUrl: string,
  headers: Record<string, string> = {}
): Promise<{ finalUrl: string; contentType: string; status: number; body: string }> {
  return safeFetchWithSession(rawUrl, undefined, { method: 'GET', headers });
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num: string) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function getAttr(tagHtml: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tagHtml.match(re);
  return decodeHtmlEntities((m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim());
}

function extractFormsFromHtml(html: string, pageUrl: string): ExtractedForm[] {
  const forms: ExtractedForm[] = [];
  const formRe = /<form([^>]*)>([\s\S]*?)<\/form>/gi;
  let fm: RegExpExecArray | null;
  while ((fm = formRe.exec(html)) !== null && forms.length < 6) {
    const attrs = fm[1] || '';
    const inner = fm[2] || '';
    const rawAction = getAttr(attrs, 'action') || pageUrl;
    let action = pageUrl;
    try {
      action = new URL(rawAction, pageUrl).toString();
    } catch {
      action = pageUrl;
    }
    const methodRaw = getAttr(attrs, 'method').toUpperCase();
    const method: 'GET' | 'POST' = methodRaw === 'POST' ? 'POST' : 'GET';

    const fields: ExtractedFormField[] = [];
    const hiddenFields: Array<{ name: string; value: string }> = [];
    const submitLabels: string[] = [];

    const inputRe = /<(input|textarea|select|button)([^>]*)(?:>([\s\S]*?)<\/\1>|\/?>)/gi;
    let im: RegExpExecArray | null;
    while ((im = inputRe.exec(inner)) !== null && fields.length < 16) {
      const tag = im[1].toLowerCase() as ExtractedFormField['tag'];
      const fAttrs = im[2] || '';
      const fBody = im[3] || '';
      const fType = (getAttr(fAttrs, 'type') || (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : 'text')).toLowerCase();
      const fName = getAttr(fAttrs, 'name') || getAttr(fAttrs, 'id');
      const placeholder = getAttr(fAttrs, 'placeholder') || getAttr(fAttrs, 'aria-label');
      const fVal = getAttr(fAttrs, 'value');

      if (tag === 'button' || fType === 'submit') {
        const lbl = stripTags(fBody) || fVal || 'Submit';
        if (lbl && !submitLabels.includes(lbl)) submitLabels.push(lbl.slice(0, 40));
        if (fName && fVal) hiddenFields.push({ name: fName, value: fVal });
        continue;
      }
      if (fType === 'hidden') {
        if (fName) hiddenFields.push({ name: fName, value: fVal });
        continue;
      }
      if (fName || placeholder) {
        let defaultValue = fVal;
        if (!defaultValue && tag === 'select') {
          const optMatch = fBody.match(/<option[^>]+value\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
          if (optMatch) defaultValue = decodeHtmlEntities((optMatch[1] ?? optMatch[2] ?? '').trim());
        }
        fields.push({ tag, name: fName || placeholder, type: fType, placeholder, defaultValue });
      }
    }

    if (fields.length > 0 || submitLabels.length > 0 || hiddenFields.length > 0) {
      forms.push({ action, method, fields, hiddenFields, submitLabels });
    }
  }
  return forms;
}

function extractReadablePage(html: string, pageUrl: string): {
  title: string;
  description: string;
  ogImage: string;
  headings: string[];
  excerpt: string;
  links: Array<{ text: string; url: string }>;
  forms: ExtractedForm[];
  textLines: string[];
} {
  const ogTitleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+property=["']og:title["'][^>]*>/i);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (
    (titleMatch ? stripTags(titleMatch[1]) : '') ||
    (ogTitleMatch ? stripTags(ogTitleMatch[1]) : '') ||
    new URL(pageUrl).hostname
  ).slice(0, 140);

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i);
  const description = descMatch ? stripTags(descMatch[1]).slice(0, 260) : '';

  const ogImgMatch =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ||
    html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+property=["']og:image["'][^>]*>/i);
  let ogImage = '';
  if (ogImgMatch?.[1]) {
    try {
      ogImage = new URL(decodeHtmlEntities(ogImgMatch[1].trim()), pageUrl).toString();
    } catch {
      ogImage = '';
    }
  }

  const headings: string[] = [];
  const headingRegex = /<(?:h1|h2|h3)[^>]*>([\s\S]*?)<\/(?:h1|h2|h3)>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRegex.exec(html)) !== null && headings.length < 8) {
    const clean = stripTags(hm[1]);
    if (clean.length >= 3 && !headings.includes(clean)) {
      headings.push(clean.slice(0, 100));
    }
  }

  const links: Array<{ text: string; url: string }> = [];
  const linkRegex = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRegex.exec(html)) !== null && links.length < 14) {
    const href = lm[1].trim();
    const label = stripTags(lm[2]).slice(0, 70);
    if (!href || /^javascript:|^mailto:|^tel:/i.test(href) || label.length < 2) continue;
    try {
      const abs = new URL(href, pageUrl).toString();
      if (/^https?:\/\//i.test(abs) && !links.some((l) => l.url === abs)) {
        links.push({ text: label, url: abs });
      }
    } catch {
      // Ignore malformed href
    }
  }

  const forms = extractFormsFromHtml(html, pageUrl);

  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');

  const textLines: string[] = [];
  const pRegex = /<(?:p|li|article|section|td|th|dd|dt|label)[^>]*>([\s\S]*?)<\/(?:p|li|article|section|td|th|dd|dt|label)>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRegex.exec(cleanedHtml)) !== null && textLines.join(' ').length < 3200) {
    const line = stripTags(pm[1]);
    if (line.length >= 16 && !textLines.includes(line)) {
      textLines.push(line);
    }
  }

  const fallbackBody = stripTags(cleanedHtml).slice(0, 2000);
  const excerpt = (textLines.length > 0 ? textLines.join('\n• ') : fallbackBody).slice(0, 2200);

  return { title, description, ogImage, headings, excerpt, links, forms, textLines };
}

function mapFormValues(
  form: ExtractedForm,
  inputs: string[],
  rawTask: string
): Array<{ field: ExtractedFormField; value: string }> {
  const fillable = form.fields.filter(
    (f) => f.tag !== 'button' && f.type !== 'submit' && f.type !== 'reset' && f.type !== 'file'
  );
  if (fillable.length === 0) return [];

  // Parse explicit key=value pairs from task or inputs if provided
  const namedAssignments: Array<{ key: string; val: string }> = [];
  for (const inp of inputs) {
    const kv = inp.match(/^([a-zA-Z0-9_.-]{2,30})\s*[:=]\s*(.+)$/);
    if (kv) namedAssignments.push({ key: kv[1].toLowerCase(), val: kv[2].trim() });
  }
  const inlineKvRe = /\b(email|user(?:name)?|pass(?:word)?|name|phone|query|q|search|title|message|comment|url|code|otp)\s*[:=]\s*(?:\(([^)]+)\)|"([^"]+)"|([^\s,;]+))/gi;
  let kvm: RegExpExecArray | null;
  while ((kvm = inlineKvRe.exec(rawTask)) !== null) {
    namedAssignments.push({
      key: kvm[1].toLowerCase(),
      val: (kvm[2] || kvm[3] || kvm[4] || '').trim(),
    });
  }

  const usedInputs = new Set<number>();
  const mapped: Array<{ field: ExtractedFormField; value: string }> = [];

  for (const field of fillable) {
    const fHint = `${field.name} ${field.placeholder} ${field.type}`.toLowerCase();
    const namedHit = namedAssignments.find(
      (a) => fHint.includes(a.key) || (a.key === 'user' && fHint.includes('email'))
    );
    if (namedHit) {
      mapped.push({ field, value: namedHit.val });
      continue;
    }
    // Smart email matching
    const emailInputIdx = inputs.findIndex((inp, i) => !usedInputs.has(i) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inp));
    if ((field.type === 'email' || fHint.includes('email')) && emailInputIdx !== -1) {
      usedInputs.add(emailInputIdx);
      mapped.push({ field, value: inputs[emailInputIdx] });
      continue;
    }
    const nextIdx = inputs.findIndex((_, i) => !usedInputs.has(i));
    if (nextIdx !== -1) {
      usedInputs.add(nextIdx);
      mapped.push({ field, value: inputs[nextIdx] });
    } else if (field.defaultValue) {
      mapped.push({ field, value: field.defaultValue });
    }
  }
  return mapped;
}

function mapInputsToForms(forms: ExtractedForm[], inputs: string[], rawTask = ''): string[] {
  if (forms.length === 0 || inputs.length === 0) return [];
  const notes: string[] = [];
  for (const form of forms.slice(0, 2)) {
    const pairs = mapFormValues(form, inputs, rawTask);
    if (pairs.length === 0) continue;
    const mappings = pairs.map(({ field, value }) => {
      const masked = /pass|secret|token/i.test(`${field.type} ${field.name} ${field.placeholder}`)
        ? `${value.slice(0, 2)}${'*'.repeat(Math.max(2, Math.min(6, value.length - 2)))}`
        : value;
      return `${field.name} (${field.type}) <- "${masked}"`;
    });
    notes.push(`• ${form.method} ${form.action}: ${mappings.join(' · ')}`);
  }
  return notes;
}

async function executeFormSubmission(
  forms: ExtractedForm[],
  inputs: string[],
  rawTask: string,
  pageHost: string,
  session?: ChatBrowserSession
): Promise<{
  actionSummary: string;
  finalUrl: string;
  status: number;
  title: string;
  excerpt: string;
  parsed?: ReturnType<typeof extractReadablePage>;
} | null> {
  if (forms.length === 0) return null;
  const wantsSubmit =
    inputs.length > 0 ||
    /\b(submit|send|fill|enter|login|sign\s*in|sign\s*up|register|search|calculate|check|post|apply|run)\b/i.test(rawTask);
  if (!wantsSubmit) return null;

  // Pick best matching form (prefer GET search forms if query task, or form with fillable fields matching input count)
  const sortedForms = [...forms].sort((a, b) => {
    const aHasText = a.fields.filter((f) => f.tag !== 'button' && f.type !== 'submit').length;
    const bHasText = b.fields.filter((f) => f.tag !== 'button' && f.type !== 'submit').length;
    return Math.abs(aHasText - inputs.length) - Math.abs(bHasText - inputs.length);
  });

  const targetForm = sortedForms.find((f) => f.fields.some((fld) => fld.tag !== 'button' && fld.type !== 'submit'));
  if (!targetForm) return null;

  try {
    const actionUrl = new URL(targetForm.action);
    if (actionUrl.hostname.replace(/^www\./i, '') !== pageHost.replace(/^www\./i, '')) {
      return null;
    }

    const params = new URLSearchParams();
    for (const h of targetForm.hiddenFields) {
      if (h.name) params.append(h.name, h.value);
    }
    const assigned = mapFormValues(targetForm, inputs, rawTask);
    if (assigned.length === 0 && inputs.length === 0) return null;
    for (const { field, value } of assigned) {
      if (field.name) params.set(field.name, value);
    }

    let res: { finalUrl: string; contentType: string; status: number; body: string };
    if (targetForm.method === 'POST') {
      res = await safeFetchWithSession(actionUrl.toString(), session, {
        method: 'POST',
        body: params.toString(),
      });
    } else {
      for (const [k, v] of params.entries()) {
        actionUrl.searchParams.set(k, v);
      }
      res = await safeFetchWithSession(actionUrl.toString(), session, { method: 'GET' });
    }

    const actionSummary = `Submitted ${targetForm.method} form (${assigned.map((p) => p.field.name).join(', ') || 'form'}) -> HTTP ${res.status}`;
    if (res.contentType.includes('html')) {
      const parsed = extractReadablePage(res.body, res.finalUrl);
      return {
        actionSummary,
        finalUrl: res.finalUrl,
        status: res.status,
        title: parsed.title,
        excerpt: parsed.excerpt.slice(0, 1400),
        parsed,
      };
    }
    return {
      actionSummary,
      finalUrl: res.finalUrl,
      status: res.status,
      title: `${targetForm.method} Response (${res.status})`,
      excerpt: res.body.slice(0, 1200),
    };
  } catch {
    return null;
  }
}

async function openLinkWithGeminiFallback(url: string, focusDetails?: string): Promise<string | null> {
  if (!(process.env.GEMINI_API_KEY || '').trim() || isOfflineModeForced()) {
    return null;
  }
  try {
    const normalized = normalizeUserUrl(url);
    const focus = (focusDetails || '').trim();
    const task = focus ? parseWebTaskInstruction(focus) : null;
    const aiRes = await askGemini(
      `Open and read this exact webpage link: ${normalized}\n${
        task
          ? `User task to execute on this page: "${task.rawTask}".\nSupplied inputs: ${
              task.inputs.length ? task.inputs.map((x) => `(${x})`).join(', ') : 'none'
            }\nRequested steps:\n${task.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\nUse the page contents and URL context to fulfill all possible steps cleanly for WhatsApp, and note clearly if any step requires signing in or submitting a private POST form.`
          : 'Summarize what this link is about, key points, main links/facts, and any useful details cleanly for WhatsApp.'
      }`,
      {
        useUrlContext: true,
        useSearchGrounding: true,
        timeoutMs: 11_000,
      }
    );
    if (aiRes.model === 'wasbot-offline-smart-brain') return null;
    return `🌐 *Web Link Opened*\n🔗 ${normalized}\n\n${aiRes.text}`;
  } catch {
    return null;
  }
}

const BLOCKED_PAGE_PATTERN =
  /just a moment|attention required|cloudflare|enable javascript|access denied|temporarily blocked|misusing this feature|log in or sign up|you must log in|unsupported browser|browser is not supported|verify you are human|captcha|something went wrong/i;

async function fetchViaJinaReader(
  validatedUrl: string
): Promise<{ title: string; summary: string; links: Array<{ text: string; url: string }> } | null> {
  try {
    const res = await safeFetchText(`https://r.jina.ai/${validatedUrl}`, {
      'X-No-Cache': 'true',
      Accept: 'text/plain,text/markdown,*/*;q=0.8',
    });
    if (res.status >= 400 || !res.body || res.body.trim().length < 40) return null;

    const titleMatch = res.body.match(/^Title:\s*(.+)$/im);
    const title = (titleMatch?.[1] || new URL(validatedUrl).hostname).trim().slice(0, 140);
    const mdMarker = 'Markdown Content:';
    const mdIdx = res.body.indexOf(mdMarker);
    const rawContent = (mdIdx !== -1 ? res.body.slice(mdIdx + mdMarker.length) : res.body).trim();

    if (!rawContent || BLOCKED_PAGE_PATTERN.test(rawContent.slice(0, 350))) {
      return null;
    }

    const links: Array<{ text: string; url: string }> = [];
    const mdLinkRe = /(!)?\[([^\]]{2,60})\]\((https?:\/\/[^\s)]+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = mdLinkRe.exec(rawContent)) !== null && links.length < 5) {
      if (m[1]) continue;
      const label = m[2].replace(/\s+/g, ' ').trim();
      const url = m[3].trim();
      if (label && url && !links.some((l) => l.url === url)) {
        links.push({ text: label, url });
      }
    }

    const cleanedLines = rawContent
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .split(/\r?\n/)
      .map((l) => l.replace(/^[#>*\s-]+/, '').trim())
      .filter((l) => l.length >= 4 && !/^=+$|^[-_*]{3,}$/.test(l));

    const summary = Array.from(new Set(cleanedLines)).slice(0, 12).join('\n• ').slice(0, 1400);
    if (!summary) return null;
    return { title, summary, links };
  } catch {
    return null;
  }
}

async function openBlockedLinkFallback(
  rawOrFinalUrl: string,
  focusDetails?: string
): Promise<string | null> {
  let normalizedUrl = normalizeUserUrl(rawOrFinalUrl);
  let hostname = '';
  try {
    const parsed = await validateSafeExternalUrl(normalizedUrl);
    normalizedUrl = parsed.toString();
    hostname = parsed.hostname.replace(/^www\./i, '');
  } catch {
    return null;
  }

  const geminiOpen = await openLinkWithGeminiFallback(normalizedUrl, focusDetails);
  if (geminiOpen) return geminiOpen;

  const [jina, ddg] = await Promise.all([
    fetchViaJinaReader(normalizedUrl),
    fetchDuckDuckGoResults(focusDetails ? `${hostname} ${focusDetails}` : hostname).catch(() => ({
      abstract: '',
      abstractUrl: '',
      hits: [],
    })),
  ]);

  const brand = hostname.split('.')[0] || hostname;
  const wikiOverview =
    !ddg.abstract && brand.length >= 2 ? await fetchLiveWiki(brand, true).catch(() => '') : '';

  if (jina || ddg.abstract || ddg.hits.length > 0 || wikiOverview) {
    const displayTitle = jina?.title && !/^(?:log in|sign in|sign up)/i.test(jina.title)
      ? jina.title
      : hostname;
    const sections: string[] = [`🌐 *${displayTitle}*`, `🔗 ${normalizedUrl}`];
    if (focusDetails?.trim()) {
      const task = parseWebTaskInstruction(focusDetails);
      sections.push(`\n*Requested Task:* ${task.rawTask}`);
      if (task.inputs.length > 0) {
        sections.push(`*Supplied Inputs:* ${task.inputs.map((i) => `(${i})`).join(', ')}`);
      }
    }

    if (ddg.abstract) {
      sections.push(`\n*Site Overview:* ${ddg.abstract.slice(0, 500)}`);
    } else if (wikiOverview) {
      const cleanWiki = wikiOverview.replace(/^📖 \*Wikipedia:[^\n]*\n\n/, '').split('\n\n🔗 ')[0];
      if (cleanWiki) sections.push(`\n*Site Overview:* ${cleanWiki.slice(0, 480)}`);
    }

    if (jina?.summary && jina.summary.length > 40) {
      sections.push(`\n*Live Page Snapshot:*\n• ${jina.summary.slice(0, 900)}${jina.summary.length > 900 ? '...' : ''}`);
    }

    const mergedLinks = [
      ...(ddg.hits || []).slice(0, 3).map((h) => `• ${h.title}: ${h.url}`),
      ...(jina?.links || []).slice(0, 3).map((l) => `• ${l.text}: ${l.url}`),
    ];
    if (mergedLinks.length > 0) {
      sections.push(`\n*Related Links:*\n${Array.from(new Set(mergedLinks)).slice(0, 4).join('\n')}`);
    }

    sections.push(`\n_Tip: Reply with \`.search <topic> ${hostname}\` to search public pages on ${hostname}._`);
    return sections.join('\n');
  }

  return null;
}

function saveParsedPageToSession(
  session: ChatBrowserSession | undefined,
  url: string,
  parsed: ReturnType<typeof extractReadablePage>
): void {
  if (!session) return;
  if (session.currentUrl && session.currentUrl !== url) {
    session.history = [...session.history, session.currentUrl].slice(-12);
  }
  session.currentUrl = url;
  session.title = parsed.title;
  session.description = parsed.description;
  session.headings = parsed.headings;
  session.links = parsed.links;
  session.forms = parsed.forms;
  session.textLines = parsed.textLines;
  session.excerpt = parsed.excerpt;
  session.updatedAt = Date.now();
}

function findMatchingLinkOnPage(
  links: Array<{ text: string; url: string }>,
  instruction: string,
  keywords: string[]
): { text: string; url: string } | null {
  if (links.length === 0) return null;
  const idxMatch = instruction.match(/\b(?:click|open|visit|select|choose|tap|press|link)\s*#?(\d{1,2})\b/i);
  if (idxMatch) {
    const idx = Number(idxMatch[1]) - 1;
    if (links[idx]) return links[idx];
  }
  const clickPhrase = instruction.match(
    /\b(?:click|open|tap|press|go\s+to|navigate\s+to|visit|check)\s+(?:on\s+|the\s+)?["']?([a-z0-9\s-]{2,40})["']?/i
  );
  const needle = clickPhrase?.[1]?.trim().toLowerCase() || '';
  let best: { text: string; url: string; score: number } | null = null;
  for (const link of links) {
    const hay = `${link.text} ${link.url}`.toLowerCase();
    let score = 0;
    if (needle && hay.includes(needle)) score += 4;
    for (const kw of keywords) {
      if (kw.length >= 3 && hay.includes(kw)) score += 1;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { ...link, score };
    }
  }
  return best ? { text: best.text, url: best.url } : null;
}

export async function browseWebPage(
  rawUrl: string,
  focusDetails?: string,
  session?: ChatBrowserSession,
  onStep?: (stepText: string) => void | Promise<void>
): Promise<string> {
  if (isOfflineModeForced()) {
    return `🌐 *Offline Browser Mode:* Cannot reach *${rawUrl}* while offline mode is ON. Send \`.offline off\` to browse live websites, or ask me directly!\n\n${smartOfflineAnswer(
      `${rawUrl} ${focusDetails || ''}`.trim()
    )}`;
  }

  try {
    if (onStep) await onStep(`Opening ${rawUrl}`);
    const page = await safeFetchWithSession(rawUrl, session);
    if (page.status >= 400) {
      const fallback = await openBlockedLinkFallback(page.finalUrl, focusDetails);
      if (fallback) return fallback;
      return `🌐 *Browser (${page.status}):* Could not open \`${page.finalUrl}\` (HTTP ${page.status}).`;
    }

    const focus = (focusDetails || '').trim();
    const task = focus ? parseWebTaskInstruction(focus) : null;

    if (
      page.contentType.includes('application/json') ||
      page.contentType.includes('text/plain') ||
      page.contentType.includes('xml')
    ) {
      if (task && (process.env.GEMINI_API_KEY || '').trim()) {
        try {
          const aiData = await askGemini(
            `Analyze this fetched API/data response from ${page.finalUrl} and complete this task: "${task.rawTask}" using inputs [${task.inputs.join(', ')}].\nData:\n${page.body.slice(0, 3000)}`,
            { timeoutMs: 8500 }
          );
          if (aiData.model !== 'wasbot-offline-smart-brain') {
            return `🌐 *Browser Task Completed*\n🔗 ${page.finalUrl}\n\n${aiData.text}`;
          }
        } catch {
          // Fall through to structured preview
        }
      }
      const preview = page.body.trim().slice(0, 1200);
      return `🌐 *Browser View:* \`${page.finalUrl}\`\n\n\`\`\`\n${preview}${page.body.length > 1200 ? '\n...' : ''}\n\`\`\``;
    }

    if (
      page.contentType &&
      !page.contentType.includes('text/html') &&
      !page.contentType.includes('application/xhtml')
    ) {
      const geminiOpen = await openLinkWithGeminiFallback(page.finalUrl, focusDetails);
      if (geminiOpen) return geminiOpen;
      return `🌐 *Direct File Link:* \`${page.finalUrl}\`\n• *Type:* \`${page.contentType}\`\n• Tip: Use \`.dl ${page.finalUrl}\` if this is audio, video, or an image.`;
    }

    let currentUrl = page.finalUrl;
    let parsed = extractReadablePage(page.body, currentUrl);
    saveParsedPageToSession(session, currentUrl, parsed);

    const looksBlockedOrEmpty =
      BLOCKED_PAGE_PATTERN.test(`${parsed.title} ${parsed.description} ${parsed.excerpt.slice(0, 300)}`) ||
      (!parsed.description && parsed.excerpt.trim().length < 60 && parsed.headings.length === 0 && parsed.forms.length === 0);

    if (looksBlockedOrEmpty) {
      const fallback = await openBlockedLinkFallback(page.finalUrl, focusDetails);
      if (fallback) return fallback;
    }

    // Perform live multi-step actions inside the page when a task is requested!
    const subPages: Array<{ url: string; title: string; excerpt: string; forms: ExtractedForm[] }> = [];
    const actionsPerformed: string[] = [`Opened ${currentUrl}`];
    let formSubmission: Awaited<ReturnType<typeof executeFormSubmission>> = null;

    if (task) {
      const pageOriginHost = new URL(currentUrl).hostname.replace(/^www\./i, '');

      // 1) Navigate/click matching link if user asked to open/click/check a section or button
      const wantsNavigation =
        /\b(click|tap|press|open|go\s+to|visit|navigate|login|sign\s*in|sign\s*up|register|pricing|contact|support|about|docs)\b/i.test(
          task.rawTask
        );
      if (wantsNavigation) {
        const linkMatch = findMatchingLinkOnPage(parsed.links, task.rawTask, task.keywords);
        if (linkMatch && linkMatch.url !== currentUrl) {
          try {
            if (onStep) await onStep(`Clicking "${linkMatch.text.slice(0, 28)}"`);
            const navRes = await safeFetchWithSession(linkMatch.url, session);
            if (navRes.status < 400 && navRes.contentType.includes('html')) {
              const navParsed = extractReadablePage(navRes.body, navRes.finalUrl);
              currentUrl = navRes.finalUrl;
              parsed = navParsed;
              saveParsedPageToSession(session, currentUrl, parsed);
              actionsPerformed.push(`Clicked "${linkMatch.text}" -> ${currentUrl}`);
            }
          } catch {
            // Keep initial page if link navigation fails
          }
        }
      }

      // 2) Execute form submission (GET or POST) if inputs or submit intent exist!
      const allFormsForSubmit = [...parsed.forms];
      if (allFormsForSubmit.length > 0 && (task.inputs.length > 0 || /\b(submit|fill|enter|login|sign\s*in|search|check|calculate)\b/i.test(task.rawTask))) {
        if (onStep) await onStep(`Executing form action on ${new URL(currentUrl).hostname}`);
        formSubmission = await executeFormSubmission(
          allFormsForSubmit,
          task.inputs,
          task.rawTask,
          new URL(currentUrl).hostname.replace(/^www\./i, ''),
          session
        );
        if (formSubmission) {
          actionsPerformed.push(formSubmission.actionSummary);
          if (formSubmission.parsed) {
            currentUrl = formSubmission.finalUrl;
            parsed = formSubmission.parsed;
            saveParsedPageToSession(session, currentUrl, parsed);
          }
        }
      }

      // 3) Inspect top 2 same-origin subpages matching task keywords for extra context
      const scoredLinks = parsed.links
        .filter((l) => {
          try {
            return new URL(l.url).hostname.replace(/^www\./i, '') === pageOriginHost && l.url !== currentUrl;
          } catch {
            return false;
          }
        })
        .map((l) => {
          const hay = `${l.text} ${l.url}`.toLowerCase();
          const score = task.keywords.reduce((acc, kw) => acc + (hay.includes(kw) ? 1 : 0), 0);
          return { ...l, score };
        })
        .filter((l) => l.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);

      if (scoredLinks.length > 0) {
        if (onStep) await onStep(`Inspecting ${scoredLinks.length} related sub-page(s)`);
        const fetchedSubs = await Promise.all(
          scoredLinks.map(async (sub) => {
            try {
              const subRes = await safeFetchWithSession(sub.url, session);
              if (subRes.status < 400 && subRes.contentType.includes('html')) {
                const subParsed = extractReadablePage(subRes.body, subRes.finalUrl);
                return {
                  url: subRes.finalUrl,
                  title: subParsed.title,
                  excerpt: subParsed.excerpt.slice(0, 850),
                  forms: subParsed.forms,
                };
              }
            } catch {
              // ignore subpage error
            }
            return null;
          })
        );
        for (const item of fetchedSubs) {
          if (item) subPages.push(item);
        }
      }

      const allFormsCombined = [...parsed.forms, ...subPages.flatMap((s) => s.forms)];
      const fieldMappings = mapInputsToForms(allFormsCombined, task.inputs, task.rawTask);

      if ((process.env.GEMINI_API_KEY || '').trim()) {
        try {
          if (onStep) await onStep('Completing task from live browser data');
          const formSummary = allFormsCombined
            .slice(0, 3)
            .map(
              (f, idx) =>
                `Form #${idx + 1} (${f.method} ${f.action}): fields=[${f.fields
                  .map((fld) => `${fld.name}:${fld.type}`)
                  .join(', ')}] buttons=[${f.submitLabels.join(', ')}]`
            )
            .join('\n');
          const subSummary = subPages
            .map((s) => `Subpage: ${s.title} (${s.url})\n${s.excerpt}`)
            .join('\n---\n');

          const aiSummary = await askGemini(
            `You are WASBOT Interactive Browser Agent. You just operated a live web browser for the user.
User Task: "${task.rawTask}"
Extracted Inputs: ${task.inputs.length ? task.inputs.map((i, idx) => `[#${idx + 1}] "${i}"`).join(', ') : 'none'}
Actions Already Executed in Browser:
${actionsPerformed.map((a, i) => `${i + 1}. ${a}`).join('\n')}

Current Page (${parsed.title} - ${currentUrl}):
Description: ${parsed.description}
Headings: ${parsed.headings.join(' | ')}
Content:
${parsed.excerpt.slice(0, 2200)}
${formSummary ? `\nInteractive Forms on Page:\n${formSummary}` : ''}
${fieldMappings.length ? `\nField Mappings:\n${fieldMappings.join('\n')}` : ''}
${subSummary ? `\nSubpages Checked:\n${subSummary}` : ''}
${formSubmission ? `\nForm Submission Result (${formSubmission.finalUrl}, HTTP ${formSubmission.status}):\n${formSubmission.excerpt}` : ''}

Respond clearly for WhatsApp:
1. Report what browser actions were actually performed and what happened on the page.
2. Complete/answer all parts of the user's task (extraction, comparison, calculation, summary, writing, or lookup) using the live result.
3. Show clickable next actions only if needed (e.g. reply \`click #1\` or \`use (...) to submit\`).`,
            { timeoutMs: 9500, useUrlContext: true }
          );
          if (aiSummary.model !== 'wasbot-offline-smart-brain') {
            const numberedLinks = parsed.links
              .slice(0, 4)
              .map((l, idx) => `[${idx + 1}] ${l.text}: ${l.url}`)
              .join('\n');
            return `🌐 *${parsed.title}*\n🔗 ${currentUrl}\n\n${aiSummary.text}${numberedLinks ? `\n\n*Page Links (reply \`click <num>\` to open):*\n${numberedLinks}` : ''}`;
          }
        } catch {
          // Fall through to structured offline task execution below
        }
      }

      // Deterministic Structured Web Task Report (works 100% without Gemini key)
      const taskSections: string[] = [`🌐 *Browser Task Completed — ${parsed.title}*`, `🔗 ${currentUrl}`];
      taskSections.push(
        `\n*Actions Executed:*\n${actionsPerformed.map((a, i) => `${i + 1}. ${a}`).join('\n')}${
          task.inputs.length > 0 ? `\n• *Inputs Used:* ${task.inputs.map((inp) => `(${inp})`).join(', ')}` : ''
        }`
      );

      if (formSubmission) {
        taskSections.push(
          `\n*Live Form Response (HTTP ${formSubmission.status}):*\n🔗 ${formSubmission.finalUrl}\n${formSubmission.excerpt.slice(0, 750)}`
        );
      } else if (fieldMappings.length > 0) {
        taskSections.push(`\n*Matched Form Inputs:*\n${fieldMappings.join('\n')}`);
      } else if (allFormsCombined.length > 0) {
        const briefForms = allFormsCombined
          .slice(0, 2)
          .map(
            (f) =>
              `• ${f.method} ${f.action} → fields: ${f.fields.map((fld) => fld.name).join(', ') || f.submitLabels.join(', ')}`
          );
        taskSections.push(`\n*Interactive Forms on Page:*\n${briefForms.join('\n')}`);
      }

      const relevantLines = parsed.textLines.filter((line) => {
        const low = line.toLowerCase();
        return [...task.keywords, ...task.inputs.map((i) => i.toLowerCase())].some(
          (kw) => kw.length >= 2 && low.includes(kw)
        );
      });
      if (relevantLines.length > 0) {
        taskSections.push(
          `\n*Extracted Result:*\n${relevantLines
            .slice(0, 6)
            .map((l) => `• ${l.slice(0, 220)}`)
            .join('\n')}`
        );
      } else if (parsed.description || parsed.excerpt) {
        taskSections.push(`\n*Page Output:*\n${parsed.description || parsed.excerpt.slice(0, 700)}`);
      }

      if (subPages.length > 0) {
        taskSections.push(
          `\n*Sub-Pages Checked:*\n${subPages
            .map((s) => `• *${s.title}* (${s.url})\n  ${s.excerpt.slice(0, 240)}`)
            .join('\n')}`
        );
      }

      if (parsed.links.length > 0) {
        taskSections.push(
          `\n*Links (send \`click <number>\` to follow):*\n${parsed.links
            .slice(0, 5)
            .map((l, i) => `[${i + 1}] ${l.text}: ${l.url}`)
            .join('\n')}`
        );
      }
      return taskSections.join('\n');
    }

    const sections: string[] = [`🌐 *${parsed.title}*`, `🔗 ${currentUrl}`];
    if (parsed.description) {
      sections.push(`\n*Summary:* ${parsed.description}`);
    }
    if (parsed.headings.length > 0) {
      sections.push(`\n*Key Sections:*\n${parsed.headings.slice(0, 4).map((h) => `• ${h}`).join('\n')}`);
    }
    if (parsed.forms.length > 0) {
      sections.push(
        `\n*Interactive Forms:*\n${parsed.forms
          .slice(0, 2)
          .map((f) => `• ${f.method} (${f.fields.map((fld) => fld.name).join(', ') || 'action'})`)
          .join('\n')}`
      );
    }
    if (parsed.excerpt) {
      sections.push(`\n*Page Content:*\n${parsed.excerpt.slice(0, 850)}${parsed.excerpt.length > 850 ? '...' : ''}`);
    }
    if (parsed.links.length > 0) {
      sections.push(
        `\n*Links (say \`click <num>\` or tell me a task):*\n${parsed.links
          .slice(0, 5)
          .map((l, i) => `[${i + 1}] ${l.text}: ${l.url}`)
          .join('\n')}`
      );
    }
    sections.push(`\n_Tell me what task to do on this page (e.g. \`click 1\`, \`use (a) and (b) to submit\`, or \`summarize pricing\`)!_`);
    return sections.join('\n');
  } catch (err) {
    const fallback = await openBlockedLinkFallback(rawUrl, focusDetails);
    if (fallback) return fallback;
    const msg = err instanceof Error ? err.message : 'Unable to reach website.';
    return `🌐 *Browser Error:* ${msg}\n\n${smartOfflineAnswer(`${rawUrl} ${focusDetails || ''}`.trim())}`;
  }
}

export async function openAnyLink(rawUrl: string, focusDetails?: string): Promise<string> {
  return browseWebPage(rawUrl, focusDetails);
}

export function formatBrowserSessionOverview(session: ChatBrowserSession, prefix = '.'): string {
  if (!session.currentUrl) {
    return `🌐 *Interactive Browser Opened*\nTell me what to open or do next — for example:\n• \`example.com use (input1) and (input2) to do this\`\n• \`find cheapest smartphones in Lagos\`\n• \`check bitcoin price today\`\n\n_When you're done, send \`${prefix}browser close\`._`;
  }
  const linksList = session.links
    .slice(0, 6)
    .map((l, i) => `[${i + 1}] ${l.text}: ${l.url}`)
    .join('\n');
  const formList = session.forms
    .slice(0, 2)
    .map((f) => `• ${f.method} (${f.fields.map((fld) => fld.name).join(', ') || 'submit'})`)
    .join('\n');
  return `🌐 *Active Browser Page — ${session.title || session.currentUrl}*\n🔗 ${session.currentUrl}\n${
    formList ? `\n*Forms Ready:*\n${formList}` : ''
  }${linksList ? `\n\n*Links:*\n${linksList}` : ''}\n\n_Tell me what to do next (e.g. \`click 2\`, \`use (a) and (b) to submit\`, \`back\`, or \`${prefix}browser close\`)._`;
}

export async function handleBrowserCommandForChat(
  chatId: string,
  rawInput: string,
  prefix = '.',
  onStep?: (stepText: string) => void | Promise<void>
): Promise<string> {
  const trimmed = rawInput.trim();
  const low = trimmed.toLowerCase();

  if (!trimmed || /^(?:status|open|start)$/i.test(low)) {
    const sess = getOrCreateBrowserSession(chatId, true);
    return formatBrowserSessionOverview(sess, prefix);
  }

  if (/^(?:close|exit|stop|quit|off)(?:\s+browser)?$/i.test(low)) {
    const closed = closeBrowserSession(chatId);
    return closed
      ? '🌐 *Browser Closed.* Ended your active browser session & cleared temporary cookies.'
      : '🌐 No active browser session was open.';
  }

  const sess = getOrCreateBrowserSession(chatId, true);

  if (/^(?:back|go\s+back|prev(?:ious)?)$/i.test(low)) {
    const prevUrl = sess.history.pop();
    if (!prevUrl) {
      return sess.currentUrl
        ? `🌐 Already at the first page (\`${sess.currentUrl}\`).`
        : '🌐 No previous page in browser history yet.';
    }
    return browseWebPage(prevUrl, '', sess, onStep);
  }

  if (/^(?:refresh|reload)$/i.test(low) && sess.currentUrl) {
    return browseWebPage(sess.currentUrl, '', sess, onStep);
  }

  // Check if user passed a URL or domain inside the command
  const urlMatch = trimmed.match(
    /(?:https?:\/\/[^\s<>"'`()]+|www\.[^\s<>"'`()]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|ai|ng|co|uk|dev|app|info|edu|gov|tv|me|fm|xyz|gg|ly|be|to|cc)(?:\/[^\s<>"'`]*)?)/i
  );
  if (urlMatch?.[0]) {
    const rawUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
    const focus = trimmed
      .replace(rawUrl, ' ')
      .replace(/^\s*(?:please\s+)?(?:go\s+to|open|browse|browser|visit|navigate\s+to|check)\s+(?:the\s+)?(?:link|url|site|website|page)?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return browseWebPage(rawUrl, focus, sess, onStep);
  }

  // If a page is already open in this chat, operate directly on that open page!
  if (sess.currentUrl) {
    return browseWebPage(sess.currentUrl, trimmed, sess, onStep);
  }

  // Otherwise: web search + automatically open top page to perform the user's task!
  const task = parseWebTaskInstruction(trimmed);
  const searchQuery = task.inputs.length > 0 ? `${task.rawTask} ${task.inputs.join(' ')}` : trimmed;
  if (onStep) await onStep(`Searching live web for "${searchQuery.slice(0, 32)}"`);
  const searchOut = await fetchDuckDuckGoResults(searchQuery);

  if (searchOut.hits.length > 0) {
    const topHit = searchOut.hits[0];
    if (onStep) await onStep(`Opening top page (${new URL(topHit.url).hostname}) to perform task`);
    const openedResult = await browseWebPage(topHit.url, trimmed, sess, onStep);
    const moreHits = searchOut.hits
      .slice(1, 4)
      .map((h, i) => `• ${i + 2}. ${h.title}: ${h.url}`)
      .join('\n');
    return `${openedResult}${moreHits ? `\n\n*Other Relevant Sources:*\n${moreHits}` : ''}`;
  }

  return browserSearch(searchQuery);
}

interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

async function fetchDuckDuckGoResults(query: string): Promise<{ abstract: string; abstractUrl: string; hits: SearchHit[] }> {
  const hits: SearchHit[] = [];
  let abstract = '';
  let abstractUrl = '';

  try {
    const iaUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const iaRes = await safeFetchText(iaUrl);
    if (iaRes.status === 200) {
      const data = JSON.parse(iaRes.body) as {
        AbstractText?: string;
        AbstractURL?: string;
        Answer?: string;
        Heading?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string; Topics?: Array<{ Text?: string; FirstURL?: string }> }>;
      };
      abstract = (data.AbstractText || data.Answer || '').trim();
      abstractUrl = (data.AbstractURL || '').trim();
      const topics = data.RelatedTopics || [];
      for (const item of topics) {
        if (hits.length >= 5) break;
        if (item.FirstURL && item.Text) {
          hits.push({
            title: item.Text.split(' - ')[0].slice(0, 90),
            url: item.FirstURL,
            snippet: item.Text.slice(0, 160),
          });
        } else if (Array.isArray(item.Topics)) {
          for (const sub of item.Topics) {
            if (hits.length >= 5) break;
            if (sub.FirstURL && sub.Text) {
              hits.push({
                title: sub.Text.split(' - ')[0].slice(0, 90),
                url: sub.FirstURL,
                snippet: sub.Text.slice(0, 160),
              });
            }
          }
        }
      }
    }
  } catch {
    // Ignore Instant Answer error and try HTML search
  }

  if (hits.length < 3) {
    try {
      const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const res = await safeFetchText(htmlUrl);
      if (res.status === 200) {
        const resultRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/div>)?/gi;
        let m: RegExpExecArray | null;
        while ((m = resultRegex.exec(res.body)) !== null && hits.length < 5) {
          let href = decodeHtmlEntities(m[1]);
          const uddgMatch = href.match(/[?&]uddg=([^&]+)/);
          if (uddgMatch) {
            try {
              href = decodeURIComponent(uddgMatch[1]);
            } catch {
              // keep raw href
            }
          }
          if (href.startsWith('//')) href = `https:${href}`;
          const title = stripTags(m[2]).slice(0, 100);
          const snippet = stripTags(m[3] || m[4] || '').slice(0, 180);
          if (title && /^https?:\/\//i.test(href) && !hits.some((h) => h.url === href)) {
            hits.push({ title, url: href, snippet });
          }
        }
      }
    } catch {
      // Fall back to Wiki/Gemini/Offline below
    }
  }

  return { abstract, abstractUrl, hits };
}

export async function browserSearch(query: string, optionalDetails?: string): Promise<string> {
  const cleanQuery = query.trim();
  const extra = (optionalDetails || '').trim();
  if (!cleanQuery) {
    return browserSearch('latest technology headlines today');
  }
  if (looksLikeUrl(cleanQuery)) {
    return browseWebPage(cleanQuery, extra);
  }

  const effectiveQuery = extra ? `${cleanQuery} ${extra}` : cleanQuery;
  if (isOfflineModeForced()) {
    return `🌐 *Offline Search Preview:*\n${smartOfflineAnswer(effectiveQuery)}`;
  }

  const { abstract, abstractUrl, hits } = await fetchDuckDuckGoResults(effectiveQuery);
  const lines: string[] = [`🔎 *WASBOT Browser Search:* _"${effectiveQuery}"_`];

  if (abstract) {
    lines.push(`\n*Quick Answer:* ${abstract}${abstractUrl ? `\n🔗 ${abstractUrl}` : ''}`);
  }

  if (hits.length > 0) {
    lines.push(
      `\n*Top Web Results:*\n${hits
        .slice(0, 5)
        .map(
          (h, idx) =>
            `${idx + 1}. *${h.title}*\n   ${h.snippet ? `${h.snippet}\n   ` : ''}🔗 ${h.url}`
        )
        .join('\n')}`
    );
    lines.push(`\n_Open any link directly with \`.browse <url>\`_`);
    return lines.join('\n');
  }

  const wikiFallback = await fetchLiveWiki(effectiveQuery, true);
  if (wikiFallback) return wikiFallback;

  if ((process.env.GEMINI_API_KEY || '').trim()) {
    try {
      const ai = await askGemini(`Answer concisely like a helpful web browser result for: "${effectiveQuery}"`, {
        timeoutMs: 8000,
      });
      return `🔎 *WASBOT Smart Browser:* _"${effectiveQuery}"_\n\n${ai.text}`;
    } catch {
      // Fall through to offline brain
    }
  }

  return `🔎 *WASBOT Browser (${effectiveQuery}):*\n${smartOfflineAnswer(effectiveQuery)}`;
}

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky ☀️',
  1: 'Mainly clear 🌤️',
  2: 'Partly cloudy ⛅',
  3: 'Overcast ☁️',
  45: 'Foggy 🌫️',
  48: 'Rime fog 🌫️',
  51: 'Light drizzle 🌦️',
  53: 'Drizzle 🌦️',
  55: 'Dense drizzle 🌧️',
  61: 'Light rain 🌧️',
  63: 'Moderate rain 🌧️',
  65: 'Heavy rain ⛈️',
  71: 'Light snow 🌨️',
  73: 'Snow ❄️',
  75: 'Heavy snow ❄️',
  80: 'Rain showers 🌦️',
  81: 'Heavy showers 🌧️',
  95: 'Thunderstorm ⛈️',
};

export async function fetchLiveWeather(locationQuery: string): Promise<string> {
  const clean = locationQuery.trim();
  if (!clean) return 'Usage: `.weather <city>`';
  if (isOfflineModeForced()) {
    return smartOfflineAnswer(clean, { cmdName: 'weather' });
  }
  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=1&language=en&format=json`;
    const geoRes = await safeFetchText(geoUrl);
    const geoJson = JSON.parse(geoRes.body) as {
      results?: Array<{ name: string; country?: string; admin1?: string; latitude: number; longitude: number }>;
    };
    const loc = geoJson.results?.[0];
    if (!loc) {
      return `🌦️ Could not find city *"${clean}"*. Try adding country name (e.g. \`.weather Lagos Nigeria\`).`;
    }

    const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=2`;
    const wxRes = await safeFetchText(wxUrl);
    const wx = JSON.parse(wxRes.body) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    };
    const cur = wx.current;
    if (!cur) throw new Error('No weather payload');
    const cond = WMO_WEATHER_LABELS[cur.weather_code ?? 0] || 'Variable conditions 🌤️';
    const hi = wx.daily?.temperature_2m_max?.[0];
    const lo = wx.daily?.temperature_2m_min?.[0];
    const place = [loc.name, loc.admin1, loc.country].filter(Boolean).join(', ');
    return `🌦️ *Live Weather — ${place}*\n• *Condition:* ${cond}\n• *Temperature:* *${cur.temperature_2m}°C* (Feels like ${cur.apparent_temperature}°C)\n• *Humidity:* ${cur.relative_humidity_2m}% · *Wind:* ${cur.wind_speed_10m} km/h${
      hi !== undefined && lo !== undefined ? `\n• *Today High/Low:* ${hi}°C / ${lo}°C` : ''
    }`;
  } catch {
    return smartOfflineAnswer(clean, { cmdName: 'weather' });
  }
}

export async function fetchLiveWiki(topic: string, silentOnMiss = false): Promise<string> {
  const clean = topic.trim();
  if (!clean) return 'Usage: `.wiki <topic>`';
  if (isOfflineModeForced()) {
    return silentOnMiss ? '' : smartOfflineAnswer(clean, { cmdName: 'wiki' });
  }
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(clean)}&limit=1&namespace=0&format=json`;
    const searchRes = await safeFetchText(searchUrl);
    const parsedSearch = JSON.parse(searchRes.body) as [string, string[], string[], string[]];
    const bestTitle = parsedSearch?.[1]?.[0] || clean;

    const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(bestTitle.replace(/\s+/g, '_'))}`;
    const sumRes = await safeFetchText(summaryUrl);
    if (sumRes.status === 200) {
      const data = JSON.parse(sumRes.body) as {
        title?: string;
        description?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      if (data.extract) {
        const url = data.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(bestTitle.replace(/\s+/g, '_'))}`;
        return `📖 *Wikipedia: ${data.title || bestTitle}*${data.description ? ` _(${data.description})_` : ''}\n\n${data.extract.slice(0, 700)}${data.extract.length > 700 ? '...' : ''}\n\n🔗 ${url}`;
      }
    }
  } catch {
    // Ignore wiki error
  }
  return silentOnMiss ? '' : smartOfflineAnswer(clean, { cmdName: 'wiki' });
}

export async function fetchLiveNews(topic?: string): Promise<string> {
  const clean = (topic || '').trim();
  if (isOfflineModeForced()) {
    return smartOfflineAnswer(clean || 'world technology news', { cmdName: 'news' });
  }
  try {
    const rssUrl = clean
      ? `https://news.google.com/rss/search?q=${encodeURIComponent(clean)}&hl=en-US&gl=US&ceid=US:en`
      : 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en';
    const res = await safeFetchText(rssUrl);
    if (res.status === 200) {
      const items: Array<{ title: string; link: string }> = [];
      const chunks = res.body.split(/<item>/i).slice(1, 7);
      for (const ch of chunks) {
        const tM = ch.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        const lM = ch.match(/<link>([\s\S]*?)<\/link>/i);
        const title = tM ? decodeHtmlEntities(tM[1]).trim() : '';
        const link = lM ? lM[1].trim() : '';
        if (title) items.push({ title: title.slice(0, 120), link });
      }
      if (items.length > 0) {
        return `📰 *Live News Headlines${clean ? ` — ${clean}` : ''}*\n\n${items
          .slice(0, 5)
          .map((it, i) => `${i + 1}. *${it.title}*${it.link ? `\n   🔗 ${it.link}` : ''}`)
          .join('\n')}\n\n_Open any headline with \`.browse <url>\` or ask \`.news <topic>\`._`;
      }
    }
  } catch {
    // Try HN Algolia fallback below
  }

  try {
    const hnUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(clean || 'technology')}&hitsPerPage=5`;
    const hnRes = await safeFetchText(hnUrl);
    const data = JSON.parse(hnRes.body) as { hits?: Array<{ title?: string; url?: string }> };
    const hits = (data.hits || []).filter((h) => h.title);
    if (hits.length > 0) {
      return `📰 *Live Tech Headlines${clean ? ` (${clean})` : ''}*\n\n${hits
        .slice(0, 5)
        .map((h, i) => `${i + 1}. *${h.title}*${h.url ? `\n   🔗 ${h.url}` : ''}`)
        .join('\n')}`;
    }
  } catch {
    // Fall back to offline
  }
  return smartOfflineAnswer(clean || 'news', { cmdName: 'news' });
}

export async function fetchLiveDictionary(word: string): Promise<string> {
  const clean = word.trim().split(/\s+/)[0];
  if (!clean) return 'Usage: `.define <word>`';
  if (isOfflineModeForced()) {
    return smartOfflineAnswer(clean, { cmdName: 'define' });
  }
  try {
    const res = await safeFetchText(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
    if (res.status === 200) {
      const entries = JSON.parse(res.body) as Array<{
        word?: string;
        phonetic?: string;
        meanings?: Array<{
          partOfSpeech?: string;
          definitions?: Array<{ definition?: string; example?: string }>;
        }>;
      }>;
      const first = entries?.[0];
      if (first?.meanings?.length) {
        const defs = first.meanings
          .slice(0, 3)
          .map((m) => {
            const d = m.definitions?.[0];
            return `• *(${m.partOfSpeech || 'word'})* ${d?.definition || ''}${d?.example ? `\n  _Ex: "${d.example}"_` : ''}`;
          })
          .join('\n');
        return `📚 *Dictionary: ${first.word || clean}* ${first.phonetic ? `\`${first.phonetic}\`` : ''}\n\n${defs}`;
      }
    }
  } catch {
    // Fall through
  }
  return fetchLiveWiki(clean);
}

export function buildOptionalDetailRequest(
  cmd: string,
  args: string,
  _prefix: string
): Omit<PendingDetailRequest, 'expiresAt'> | null {
  const c = cmd.toLowerCase().trim();
  const a = args.trim();

  if ((c === 'open' || c === 'url' || c === 'web' || c === 'website') && !a) {
    return {
      cmd: 'browse',
      baseArgs: '',
      defaultArgs: 'https://news.ycombinator.com',
      question:
        `🌐 *Web Browser Ready*\nWhat website link or task would you like me to open?\n_(Example: \`.example.com use (input1) and (input2) to check prices\` — or reply *skip* for top tech news.)_`,
    };
  }

  if ((c === 'search' || c === 'google' || c === 'ddg' || c === 'lookup' || c === 'internet') && !a) {
    return {
      cmd: 'search',
      baseArgs: '',
      defaultArgs: 'trending technology news today',
      question:
        `🔎 *Browser Search*\nWhat do you want me to look up online?\n_(Optional: include country, budget, year, or specific focus — or reply *skip* for today's top tech search.)_`,
    };
  }

  if ((c === 'weather' || c === 'wt') && !a) {
    return {
      cmd: 'weather',
      baseArgs: '',
      defaultArgs: 'Lagos',
      question:
        `🌦️ *Live Weather Check*\nWhich city should I check?\n_(Optional: include country for exact match — or reply *skip* for Lagos.)_`,
    };
  }

  if (c === 'wiki' && !a) {
    return {
      cmd: 'wiki',
      baseArgs: '',
      defaultArgs: 'Artificial intelligence',
      question:
        `📖 *Wikipedia Browser*\nWhich person, place, or topic should I look up?\n_(Optional: mention if you want a short or detailed summary — or reply *skip* for Artificial Intelligence.)_`,
    };
  }

  if (c === 'define' && !a) {
    return {
      cmd: 'define',
      baseArgs: '',
      defaultArgs: 'resilience',
      question:
        `📚 *Dictionary Lookup*\nWhich word do you want defined?\n_(Or reply *skip* to check "resilience".)_`,
    };
  }

  if (
    !a &&
    ['plan', 'trip', 'travel', 'flight', 'hotel', 'shop', 'buy', 'compare', 'recommend', 'write', 'email', 'essay', 'recipe'].includes(c)
  ) {
    return {
      cmd: c === 'shop' || c === 'buy' || c === 'compare' || c === 'flight' || c === 'hotel' ? 'search' : c,
      baseArgs: a || c,
      defaultArgs: c,
      question:
        `🧭 *Got it (${c})!* Want to add any extra details *(optional)*?\nFor example: destination, budget, preferred brand, dates, or tone.\n_Reply with your details, or send *skip* to go ahead right away._`,
    };
  }

  return null;
}
