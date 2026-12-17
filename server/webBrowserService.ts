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

async function validateSafeExternalUrl(rawUrl: string): Promise<URL> {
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

async function safeFetchText(
  rawUrl: string,
  headers: Record<string, string> = {}
): Promise<{ finalUrl: string; contentType: string; status: number; body: string }> {
  let currentUrl = await validateSafeExternalUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          ...headers,
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`Redirect (${res.status}) missing destination.`);
        const nextUrl = new URL(loc, currentUrl);
        currentUrl = await validateSafeExternalUrl(nextUrl.toString());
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

function extractReadablePage(html: string, pageUrl: string): {
  title: string;
  description: string;
  ogImage: string;
  headings: string[];
  excerpt: string;
  links: Array<{ text: string; url: string }>;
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
  while ((hm = headingRegex.exec(html)) !== null && headings.length < 6) {
    const clean = stripTags(hm[1]);
    if (clean.length >= 4 && !headings.includes(clean)) {
      headings.push(clean.slice(0, 100));
    }
  }

  const links: Array<{ text: string; url: string }> = [];
  const linkRegex = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRegex.exec(html)) !== null && links.length < 5) {
    const href = lm[1].trim();
    const label = stripTags(lm[2]).slice(0, 60);
    if (!href || /^javascript:/i.test(href) || label.length < 3) continue;
    try {
      const abs = new URL(href, pageUrl).toString();
      if (!links.some((l) => l.url === abs)) {
        links.push({ text: label, url: abs });
      }
    } catch {
      // Ignore malformed href
    }
  }

  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

  const textBlocks: string[] = [];
  const pRegex = /<(?:p|li|article|section)[^>]*>([\s\S]*?)<\/(?:p|li|article|section)>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRegex.exec(cleanedHtml)) !== null && textBlocks.join(' ').length < 2400) {
    const line = stripTags(pm[1]);
    if (line.length >= 25 && !textBlocks.includes(line)) {
      textBlocks.push(line);
    }
  }

  const fallbackBody = stripTags(cleanedHtml).slice(0, 1800);
  const excerpt = (textBlocks.length > 0 ? textBlocks.join('\n• ') : fallbackBody).slice(0, 1800);

  return { title, description, ogImage, headings, excerpt, links };
}

async function openLinkWithGeminiFallback(url: string, focusDetails?: string): Promise<string | null> {
  if (!(process.env.GEMINI_API_KEY || '').trim() || isOfflineModeForced()) {
    return null;
  }
  try {
    const normalized = normalizeUserUrl(url);
    const focus = (focusDetails || '').trim();
    const aiRes = await askGemini(
      `Open and read this exact webpage link: ${normalized}\n${
        focus
          ? `Specifically answer/summarize: "${focus}".`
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
      if (m[1]) continue; // skip markdown image embeds ![alt](url)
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

export async function browseWebPage(rawUrl: string, focusDetails?: string): Promise<string> {
  if (isOfflineModeForced()) {
    return `🌐 *Offline Browser Mode:* Cannot reach *${rawUrl}* while offline mode is ON. Send \`.offline off\` to browse live websites, or ask me directly!\n\n${smartOfflineAnswer(
      `${rawUrl} ${focusDetails || ''}`.trim()
    )}`;
  }

  try {
    const page = await safeFetchText(rawUrl);
    if (page.status >= 400) {
      const fallback = await openBlockedLinkFallback(page.finalUrl, focusDetails);
      if (fallback) return fallback;
      return `🌐 *Browser (${page.status}):* Could not open \`${page.finalUrl}\` (HTTP ${page.status}).`;
    }

    if (
      page.contentType.includes('application/json') ||
      page.contentType.includes('text/plain') ||
      page.contentType.includes('xml')
    ) {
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

    const parsed = extractReadablePage(page.body, page.finalUrl);
    const focus = (focusDetails || '').trim();
    const looksBlockedOrEmpty =
      BLOCKED_PAGE_PATTERN.test(`${parsed.title} ${parsed.description} ${parsed.excerpt.slice(0, 300)}`) ||
      (!parsed.description && parsed.excerpt.trim().length < 60 && parsed.headings.length === 0);

    if (looksBlockedOrEmpty) {
      const fallback = await openBlockedLinkFallback(page.finalUrl, focusDetails);
      if (fallback) return fallback;
    }

    if (focus && (process.env.GEMINI_API_KEY || '').trim()) {
      try {
        const aiSummary = await askGemini(
          `Summarize the webpage below specifically focusing on: "${focus}".\nTitle: ${parsed.title}\nURL: ${page.finalUrl}\nDescription: ${parsed.description}\nContent:\n${parsed.excerpt.slice(0, 2200)}`,
          { timeoutMs: 8500, useUrlContext: true }
        );
        const topLinks = parsed.links
          .slice(0, 3)
          .map((l) => `• ${l.text}: ${l.url}`)
          .join('\n');
        return `🌐 *${parsed.title}*\n🔗 ${page.finalUrl}\n\n${aiSummary.text}${topLinks ? `\n\n*Key Links:*\n${topLinks}` : ''}`;
      } catch {
        // Fall back to structured extraction below
      }
    }

    const sections: string[] = [`🌐 *${parsed.title}*`, `🔗 ${page.finalUrl}`];
    if (parsed.description) {
      sections.push(`\n*Summary:* ${parsed.description}`);
    }
    if (parsed.headings.length > 0) {
      sections.push(`\n*Key Sections:*\n${parsed.headings.slice(0, 4).map((h) => `• ${h}`).join('\n')}`);
    }
    if (parsed.excerpt) {
      sections.push(`\n*Page Content:*\n${parsed.excerpt.slice(0, 850)}${parsed.excerpt.length > 850 ? '...' : ''}`);
    }
    if (parsed.links.length > 0) {
      sections.push(`\n*Links on Page:*\n${parsed.links.slice(0, 4).map((l) => `• ${l.text}: ${l.url}`).join('\n')}`);
    }
    sections.push(`\n_Tip: Reply with \`.browse ${page.finalUrl} <question>\` or \`.dl ${page.finalUrl}\` for media!_`);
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

  // Fallback to Wikipedia search if DDG returned zero results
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

  if ((c === 'browse' || c === 'open' || c === 'url' || c === 'web' || c === 'website') && !a) {
    return {
      cmd: 'browse',
      baseArgs: '',
      defaultArgs: 'https://news.ycombinator.com',
      question:
        `🌐 *Web Browser Ready*\nWhat website link or topic would you like me to open?\n_(Optional: also mention what you want summarized, e.g. prices or main points — or reply *skip* to browse top tech news.)_`,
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
