import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

let preferredFfmpegBin: string | null = null;
function getFfmpegCandidates(): string[] {
  const candidates: string[] = [];
  if (preferredFfmpegBin) candidates.push(preferredFfmpegBin);
  if (fs.existsSync('/usr/bin/ffmpeg')) candidates.push('/usr/bin/ffmpeg');
  candidates.push('ffmpeg');
  if (ffmpegPath) candidates.push(ffmpegPath);
  return Array.from(new Set(candidates));
}

async function execFfmpeg(args: string[], timeout = 30_000): Promise<void> {
  const candidates = getFfmpegCandidates();
  let lastErr: unknown = new Error('No ffmpeg binary available');
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, args, { timeout });
      preferredFfmpegBin = bin;
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

const DOWNLOAD_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_MEDIA_BYTES = 42 * 1024 * 1024; // WhatsApp safe ~42MB cap
const MAX_AUDIO_BYTES = 18 * 1024 * 1024;
const TIMEOUT_MS = 14_000;

export interface DownloadedAudioResult {
  kind: 'audio';
  buffer: Buffer;
  mimetype: string;
  title: string;
  artist?: string;
  sourceUrl?: string;
  youtubeUrl?: string;
  sourceName: string;
}

export interface DownloadedVideoResult {
  kind: 'video';
  buffer: Buffer;
  mimetype: string;
  title: string;
  caption?: string;
  sourceUrl?: string;
  sourceName: string;
  jpegThumbnail?: string;
  width?: number;
  height?: number;
  seconds?: number;
}

export interface DownloadedImageResult {
  kind: 'image';
  buffer: Buffer;
  mimetype: string;
  title: string;
  sourceUrl?: string;
}

export interface DownloadFallbackLinks {
  kind: 'links';
  title: string;
  summary: string;
  links: Array<{ label: string; url: string }>;
}

export type MediaDownloadOutcome =
  | DownloadedAudioResult
  | DownloadedVideoResult
  | DownloadedImageResult
  | DownloadFallbackLinks;

function isPrivateIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').toLowerCase();
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  if (net.isIP(clean) === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  return net.isIP(clean) !== 6;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const withProto = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  const parsed = new URL(withProto);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS links are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are blocked.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private/local network links are not allowed.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private IP addresses are not allowed.');
    return parsed;
  }
  const addrs = await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error(`Unable to safely resolve "${host}".`);
  }
  return parsed;
}

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  const regex =
    /(?:https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|ai|ng|co|uk|dev|app|info|edu|gov|tv|me|fm|xyz|gg|ly|be|to|cc)(?:\/[^\s<>"'`]*)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    let raw = m[0].replace(/[),.;!?]+$/, '');
    if (!raw) continue;
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
    if (!found.includes(raw)) found.push(raw);
  }
  return found;
}

async function fetchBufferWithCap(
  rawUrl: string,
  maxBytes: number,
  extraHeaders: Record<string, string> = {}
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  let current = await assertSafeExternalUrl(rawUrl);
  for (let hop = 0; hop <= 5; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': DOWNLOAD_UA,
          ...extraHeaders,
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`Redirect (${res.status}) missing location.`);
        current = await assertSafeExternalUrl(new URL(loc, current).toString());
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} while downloading media`);
      }
      const lenHeader = Number(res.headers.get('content-length') || 0);
      if (lenHeader > maxBytes) {
        throw new Error(`Media exceeds WhatsApp upload limit (${Math.round(lenHeader / 1024 / 1024)} MB).`);
      }
      if (!res.body) throw new Error('Empty response body.');
      const reader = res.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error(`Media exceeded ${Math.round(maxBytes / 1024 / 1024)} MB limit.`);
          }
          chunks.push(Buffer.from(value));
        }
      }
      return {
        buffer: Buffer.concat(chunks),
        contentType: (res.headers.get('content-type') || '').toLowerCase(),
        finalUrl: current.toString(),
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects.');
}

async function fetchJsonSafe<T>(url: string, headers: Record<string, string> = {}): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': DOWNLOAD_UA, ...headers },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type DetectedMediaKind = 'mp4' | 'webm' | 'audio' | 'image' | 'html' | 'unknown';

export function detectMediaKindFromBuffer(buf: Buffer): DetectedMediaKind {
  if (!buf || buf.length < 12) return 'unknown';
  const head4 = buf.subarray(0, 4).toString('ascii');
  const head3 = buf.subarray(0, 3).toString('ascii');
  const boxType = buf.subarray(4, 8).toString('ascii');

  if (boxType === 'ftyp') return 'mp4';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (head3 === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio';
  if (head4 === 'OggS' || head4 === 'fLaC') return 'audio';
  if (head4 === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio';
  if (head4 === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image';
  if (head4 === 'GIF8') return 'image';

  const probeText = buf.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
  if (probeText.startsWith('<!doctype') || probeText.startsWith('<html') || probeText.startsWith('<?xml')) {
    return 'html';
  }
  return 'unknown';
}

async function normalizeVideoForWhatsApp(
  inputBuffer: Buffer,
  extHint = 'mp4'
): Promise<{
  buffer: Buffer;
  mimetype: 'video/mp4';
  jpegThumbnail?: string;
  width?: number;
  height?: number;
  seconds?: number;
} | null> {
  if (getFfmpegCandidates().length === 0) return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-vid-'));
  const inFile = path.join(tmpDir, `in.${extHint}`);
  const outFile = path.join(tmpDir, 'out.mp4');
  const thumbFile = path.join(tmpDir, 'thumb.jpg');
  try {
    fs.writeFileSync(inFile, inputBuffer);
    await execFfmpeg(
      [
        '-y',
        '-i',
        inFile,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-profile:v',
        'baseline',
        '-level',
        '3.1',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        outFile,
      ],
      35_000
    );

    if (!fs.existsSync(outFile)) return null;
    const mp4Buf = fs.readFileSync(outFile);
    if (mp4Buf.length < 1024 || detectMediaKindFromBuffer(mp4Buf) !== 'mp4') {
      return null;
    }

    let jpegThumbnail: string | undefined;
    let width: number | undefined;
    let height: number | undefined;
    try {
      await execFfmpeg(
        ['-y', '-ss', '00:00:00.200', '-i', outFile, '-vframes', '1', thumbFile],
        8_000
      );
      if (fs.existsSync(thumbFile)) {
        const meta = await sharp(thumbFile).metadata();
        width = meta.width;
        height = meta.height;
        const smallThumb = await sharp(thumbFile).resize({ width: 120 }).jpeg({ quality: 60 }).toBuffer();
        jpegThumbnail = smallThumb.toString('base64');
      }
    } catch {
      // thumbnail optional
    }

    return {
      buffer: mp4Buf,
      mimetype: 'video/mp4',
      jpegThumbnail,
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function renderSlideshowToMp4(
  imageBuffers: Buffer[],
  audioBuffer?: Buffer
): Promise<{
  buffer: Buffer;
  mimetype: 'video/mp4';
  jpegThumbnail?: string;
  width: number;
  height: number;
  seconds: number;
} | null> {
  if (getFfmpegCandidates().length === 0 || imageBuffers.length === 0) return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-slide-'));
  const targetW = 720;
  const targetH = 960;
  const secPerSlide = imageBuffers.length === 1 ? 5 : 2.5;
  const totalSeconds = Math.max(4, Math.round(imageBuffers.length * secPerSlide));

  try {
    let validCount = 0;
    let firstThumb = '';
    for (let i = 0; i < Math.min(imageBuffers.length, 8); i++) {
      try {
        const jpegBuf = await sharp(imageBuffers[i])
          .rotate()
          .resize(targetW, targetH, {
            fit: 'contain',
            background: { r: 14, g: 16, b: 22, alpha: 1 },
          })
          .jpeg({ quality: 88 })
          .toBuffer();
        const slidePath = path.join(tmpDir, `slide_${String(validCount).padStart(2, '0')}.jpg`);
        fs.writeFileSync(slidePath, jpegBuf);
        if (validCount === 0) {
          const thumbBuf = await sharp(jpegBuf).resize({ width: 120 }).jpeg({ quality: 60 }).toBuffer();
          firstThumb = thumbBuf.toString('base64');
        }
        validCount++;
      } catch {
        // skip unreadable slide
      }
    }

    if (validCount === 0) return null;

    const listPath = path.join(tmpDir, 'slides.txt');
    const listLines: string[] = [];
    for (let i = 0; i < validCount; i++) {
      const slideFile = path.join(tmpDir, `slide_${String(i).padStart(2, '0')}.jpg`);
      listLines.push(`file '${slideFile.replace(/'/g, "'\\''")}'`);
      listLines.push(`duration ${secPerSlide}`);
    }
    const lastSlide = path.join(tmpDir, `slide_${String(validCount - 1).padStart(2, '0')}.jpg`);
    listLines.push(`file '${lastSlide.replace(/'/g, "'\\''")}'`);
    fs.writeFileSync(listPath, listLines.join('\n'));

    const outFile = path.join(tmpDir, 'slideshow.mp4');
    const ffArgs = ['-y', '-f', 'concat', '-safe', '0', '-i', listPath];

    let hasAudio = false;
    if (audioBuffer && audioBuffer.length > 512 && detectMediaKindFromBuffer(audioBuffer) === 'audio') {
      const audioFile = path.join(tmpDir, 'sound.mp3');
      fs.writeFileSync(audioFile, audioBuffer);
      ffArgs.push('-stream_loop', '-1', '-i', audioFile);
      hasAudio = true;
    }

    ffArgs.push(
      '-t',
      String(totalSeconds),
      '-r',
      '24',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-profile:v',
      'baseline',
      '-level',
      '3.1',
      '-pix_fmt',
      'yuv420p',
      ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-shortest'] : ['-an']),
      '-movflags',
      '+faststart',
      outFile
    );

    await execFfmpeg(ffArgs, 25_000);
    if (!fs.existsSync(outFile)) return null;
    const mp4Buf = fs.readFileSync(outFile);
    if (mp4Buf.length < 1024 || detectMediaKindFromBuffer(mp4Buf) !== 'mp4') return null;

    return {
      buffer: mp4Buf,
      mimetype: 'video/mp4',
      jpegThumbnail: firstThumb || undefined,
      width: targetW,
      height: targetH,
      seconds: totalSeconds,
    };
  } catch {
    return null;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function transcodeToMp3(inputBuffer: Buffer, extHint = 'm4a'): Promise<Buffer> {
  if (getFfmpegCandidates().length === 0) return inputBuffer;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-audio-'));
  const inFile = path.join(tmpDir, `in.${extHint}`);
  const outFile = path.join(tmpDir, 'out.mp3');
  try {
    fs.writeFileSync(inFile, inputBuffer);
    await execFfmpeg(
      ['-y', '-i', inFile, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', outFile],
      15_000
    );
    if (fs.existsSync(outFile)) {
      return fs.readFileSync(outFile);
    }
    return inputBuffer;
  } catch {
    return inputBuffer;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function resolveTikTokViaTikWm(url: string): Promise<{
  title: string;
  author: string;
  videoUrl?: string;
  musicUrl?: string;
  musicTitle?: string;
  images?: string[];
} | null> {
  const api = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`;
  const data = await fetchJsonSafe<{
    code?: number;
    data?: {
      title?: string;
      author?: { nickname?: string; unique_id?: string };
      play?: string;
      wmplay?: string;
      hdplay?: string;
      music?: string;
      images?: string[];
      music_info?: { title?: string; author?: string; play?: string };
    };
  }>(api);

  if (!data || data.code !== 0 || !data.data) return null;
  const d = data.data;
  const images = Array.isArray(d.images) ? d.images.filter((u) => typeof u === 'string' && u.startsWith('http')) : [];
  const videoUrl = images.length > 0 ? undefined : d.play || d.hdplay || d.wmplay;
  const musicUrl = d.music || d.music_info?.play || (images.length > 0 ? d.play : undefined);
  return {
    title: (d.title || 'TikTok Video').slice(0, 140),
    author: d.author?.nickname || d.author?.unique_id || 'TikTok',
    videoUrl: videoUrl && videoUrl.startsWith('http') ? videoUrl : undefined,
    musicUrl: musicUrl && musicUrl.startsWith('http') ? musicUrl : undefined,
    musicTitle: d.music_info?.title,
    images: images.length > 0 ? images : undefined,
  };
}

async function searchYouTubeTop(query: string): Promise<{ title: string; url: string; author?: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      headers: { 'User-Agent': DOWNLOAD_UA, 'Accept-Language': 'en-US,en;q=0.9' },
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const html = await res.text();
    const idMatch = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    if (!idMatch) return null;
    const watchUrl = `https://www.youtube.com/watch?v=${idMatch[1]}`;
    const oembed = await fetchJsonSafe<{ title?: string; author_name?: string }>(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`
    );
    return {
      title: oembed?.title || query,
      author: oembed?.author_name,
      url: watchUrl,
    };
  } catch {
    return null;
  }
}

async function downloadHlsToMp4(
  m3u8Url: string,
  extraHeaders: Record<string, string> = {}
): Promise<{
  buffer: Buffer;
  mimetype: 'video/mp4';
  jpegThumbnail?: string;
  width?: number;
  height?: number;
  seconds?: number;
} | null> {
  if (getFfmpegCandidates().length === 0) return null;
  let safeM3u8: URL;
  try {
    safeM3u8 = await assertSafeExternalUrl(m3u8Url);
  } catch {
    return null;
  }

  let targetStreamUrl = safeM3u8.toString();
  const reqHeaders = { 'User-Agent': DOWNLOAD_UA, ...extraHeaders };

  // If this is an HLS master playlist, pick a balanced variant (<= 720p) so it downloads fast and fits WhatsApp's 42MB limit
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(targetStreamUrl, {
      signal: controller.signal,
      headers: reqHeaders,
    }).finally(() => clearTimeout(timer));
    if (res.ok) {
      const text = await res.text();
      if (text.includes('#EXT-X-STREAM-INF')) {
        const lines = text.split(/\r?\n/);
        const variants: Array<{ bw: number; height: number; url: string }> = [];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line.startsWith('#EXT-X-STREAM-INF')) continue;
          const bwM = line.match(/BANDWIDTH=(\d+)/i);
          const resM = line.match(/RESOLUTION=\d+x(\d+)/i);
          const bw = bwM ? Number(bwM[1]) : 500_000;
          const height = resM ? Number(resM[1]) : 360;
          let nextLine = '';
          for (let j = i + 1; j < lines.length; j++) {
            const candidate = lines[j].trim();
            if (candidate && !candidate.startsWith('#')) {
              nextLine = candidate;
              break;
            }
          }
          if (nextLine) {
            try {
              const abs = new URL(nextLine, targetStreamUrl).toString();
              variants.push({ bw, height, url: abs });
            } catch {
              // ignore malformed playlist line
            }
          }
        }
        if (variants.length > 0) {
          const capped = variants.filter((v) => v.height <= 720);
          const pool = capped.length > 0 ? capped : variants;
          pool.sort((a, b) => Math.abs(480 - a.height) - Math.abs(480 - b.height) || b.bw - a.bw);
          const safeVariant = await assertSafeExternalUrl(pool[0].url).catch(() => null);
          if (safeVariant) targetStreamUrl = safeVariant.toString();
        }
      }
    }
  } catch {
    // Proceed directly with targetStreamUrl
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-hls-'));
  const outFile = path.join(tmpDir, 'out.mp4');
  const thumbFile = path.join(tmpDir, 'thumb.jpg');
  const headerLines = Object.entries(extraHeaders)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\r\n');
  const commonHeaderArgs = [
    '-user_agent',
    DOWNLOAD_UA,
    ...(headerLines ? ['-headers', `${headerLines}\r\n`] : []),
  ];

  try {
    // Fast stream copy first (~1s); fall back to re-encode if codecs fail or file > 38MB
    let copyOk = false;
    try {
      await execFfmpeg(
        [
          '-y',
          ...commonHeaderArgs,
          '-i',
          targetStreamUrl,
          '-t',
          '180',
          '-fs',
          String(38 * 1024 * 1024),
          '-c',
          'copy',
          '-bsf:a',
          'aac_adtstoasc',
          '-movflags',
          '+faststart',
          outFile,
        ],
        30_000
      );
      if (fs.existsSync(outFile)) {
        const size = fs.statSync(outFile).size;
        if (size > 4096 && size <= MAX_MEDIA_BYTES) {
          const head = Buffer.alloc(16);
          const fd = fs.openSync(outFile, 'r');
          fs.readSync(fd, head, 0, 16, 0);
          fs.closeSync(fd);
          if (detectMediaKindFromBuffer(head) === 'mp4') {
            copyOk = true;
          }
        }
      }
    } catch {
      copyOk = false;
    }

    if (!copyOk) {
      await execFfmpeg(
        [
          '-y',
          ...commonHeaderArgs,
          '-i',
          targetStreamUrl,
          '-t',
          '120',
          '-fs',
          String(36 * 1024 * 1024),
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '26',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          'scale=trunc(min(720\\,iw)/2)*2:trunc(ih*min(720\\,iw)/iw/2)*2',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-ac',
          '2',
          '-movflags',
          '+faststart',
          outFile,
        ],
        40_000
      );
    }

    if (!fs.existsSync(outFile)) return null;
    const mp4Buf = fs.readFileSync(outFile);
    if (mp4Buf.length < 4096 || mp4Buf.length > MAX_MEDIA_BYTES || detectMediaKindFromBuffer(mp4Buf) !== 'mp4') {
      return null;
    }

    let jpegThumbnail: string | undefined;
    let width: number | undefined;
    let height: number | undefined;
    try {
      await execFfmpeg(
        ['-y', '-ss', '00:00:00.500', '-i', outFile, '-vframes', '1', thumbFile],
        8_000
      );
      if (fs.existsSync(thumbFile)) {
        const meta = await sharp(thumbFile).metadata();
        width = meta.width;
        height = meta.height;
        const smallThumb = await sharp(thumbFile).resize({ width: 120 }).jpeg({ quality: 60 }).toBuffer();
        jpegThumbnail = smallThumb.toString('base64');
      }
    } catch {
      // thumbnail optional
    }

    return {
      buffer: mp4Buf,
      mimetype: 'video/mp4',
      jpegThumbnail,
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function resolveDailymotionVideo(
  videoId: string,
  titleHint?: string
): Promise<DownloadedVideoResult | null> {
  const cleanId = videoId.trim().replace(/[^a-zA-Z0-9]/g, '');
  if (!cleanId) return null;
  const dmHeaders = {
    Referer: 'https://www.dailymotion.com/',
    Origin: 'https://www.dailymotion.com',
  };
  const meta = await fetchJsonSafe<{
    title?: string;
    duration?: number;
    owner?: { screenname?: string; username?: string };
    qualities?: Record<string, Array<{ type?: string; url?: string }>>;
  }>(`https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(cleanId)}`, dmHeaders);

  if (!meta?.qualities) return null;
  const title = (meta.title || titleHint || 'Dailymotion Video').slice(0, 140);
  const author = meta.owner?.screenname || meta.owner?.username;
  const watchUrl = `https://www.dailymotion.com/video/${cleanId}`;

  const qualityOrder = ['480', '720', '380', '240', 'auto', '1080'];
  const directMp4s: string[] = [];
  const hlsUrls: string[] = [];

  for (const q of [...qualityOrder, ...Object.keys(meta.qualities)]) {
    const items = meta.qualities[q];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!item?.url || !item.url.startsWith('http')) continue;
      if ((item.type || '').includes('mp4') || /\.mp4(\?|$)/i.test(item.url)) {
        if (!directMp4s.includes(item.url)) directMp4s.push(item.url);
      } else if ((item.type || '').includes('mpegURL') || /\.m3u8(\?|$)/i.test(item.url)) {
        if (!hlsUrls.includes(item.url)) hlsUrls.push(item.url);
      }
    }
  }

  for (const mp4Url of directMp4s.slice(0, 2)) {
    try {
      const dl = await fetchBufferWithCap(mp4Url, MAX_MEDIA_BYTES, dmHeaders);
      if (detectMediaKindFromBuffer(dl.buffer) === 'mp4') {
        const normalized =
          dl.buffer.length <= 24 * 1024 * 1024
            ? await normalizeVideoForWhatsApp(dl.buffer, 'mp4')
            : null;
        return {
          kind: 'video',
          buffer: normalized ? normalized.buffer : dl.buffer,
          mimetype: 'video/mp4',
          title,
          caption: `🎬 *${title}*${author ? `\n👤 ${author}` : ''}\n_(Downloaded via WASBOT Video Engine)_`,
          sourceUrl: watchUrl,
          sourceName: 'Dailymotion',
          jpegThumbnail: normalized?.jpegThumbnail,
          width: normalized?.width,
          height: normalized?.height,
        };
      }
    } catch {
      // Try next stream
    }
  }

  for (const hlsUrl of hlsUrls.slice(0, 2)) {
    const hlsVid = await downloadHlsToMp4(hlsUrl, dmHeaders);
    if (hlsVid) {
      return {
        kind: 'video',
        buffer: hlsVid.buffer,
        mimetype: 'video/mp4',
        title,
        caption: `🎬 *${title}*${author ? `\n👤 ${author}` : ''}\n_(Downloaded via WASBOT Video Engine)_`,
        sourceUrl: watchUrl,
        sourceName: 'Dailymotion',
        jpegThumbnail: hlsVid.jpegThumbnail,
        width: hlsVid.width,
        height: hlsVid.height,
        seconds: meta.duration && meta.duration <= 180 ? Math.round(meta.duration) : hlsVid.seconds,
      };
    }
  }

  return null;
}

async function resolveVimeoVideo(videoId: string): Promise<DownloadedVideoResult | null> {
  const cfg = await fetchJsonSafe<{
    video?: { title?: string; owner?: { name?: string }; duration?: number };
    request?: {
      files?: {
        progressive?: Array<{ url?: string; quality?: string; width?: number; height?: number }>;
        hls?: {
          default_cdn?: string;
          cdns?: Record<string, { url?: string }>;
        };
      };
    };
  }>(`https://player.vimeo.com/video/${encodeURIComponent(videoId)}/config`, {
    Referer: 'https://vimeo.com/',
  });
  if (!cfg?.request?.files) return null;
  const title = (cfg.video?.title || 'Vimeo Video').slice(0, 140);
  const watchUrl = `https://vimeo.com/${videoId}`;
  const prog = (cfg.request.files.progressive || [])
    .filter((p) => p.url)
    .sort((a, b) => Math.abs(480 - (a.height || 360)) - Math.abs(480 - (b.height || 360)));

  for (const item of prog.slice(0, 2)) {
    try {
      const dl = await fetchBufferWithCap(item.url!, MAX_MEDIA_BYTES);
      if (detectMediaKindFromBuffer(dl.buffer) === 'mp4') {
        const normalized =
          dl.buffer.length <= 24 * 1024 * 1024 ? await normalizeVideoForWhatsApp(dl.buffer, 'mp4') : null;
        return {
          kind: 'video',
          buffer: normalized ? normalized.buffer : dl.buffer,
          mimetype: 'video/mp4',
          title,
          caption: `🎬 *${title}*\n🔗 ${watchUrl}`,
          sourceUrl: watchUrl,
          sourceName: 'Vimeo',
          jpegThumbnail: normalized?.jpegThumbnail,
          width: normalized?.width,
          height: normalized?.height,
        };
      }
    } catch {
      // ignore
    }
  }

  const defaultCdn = cfg.request.files.hls?.default_cdn;
  const hlsUrl =
    (defaultCdn && cfg.request.files.hls?.cdns?.[defaultCdn]?.url) ||
    Object.values(cfg.request.files.hls?.cdns || {}).find((c) => c.url)?.url;
  if (hlsUrl) {
    const hlsVid = await downloadHlsToMp4(hlsUrl, { Referer: 'https://vimeo.com/' });
    if (hlsVid) {
      return {
        kind: 'video',
        buffer: hlsVid.buffer,
        mimetype: 'video/mp4',
        title,
        caption: `🎬 *${title}*\n🔗 ${watchUrl}`,
        sourceUrl: watchUrl,
        sourceName: 'Vimeo',
        jpegThumbnail: hlsVid.jpegThumbnail,
        width: hlsVid.width,
        height: hlsVid.height,
      };
    }
  }
  return null;
}

async function resolveTwitterVideo(targetUrl: string): Promise<DownloadedVideoResult | null> {
  const m = targetUrl.match(/(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)\/([^/?#]+)\/status\/(\d+)/i);
  if (!m) return null;
  const [, handle, statusId] = m;
  const fx = await fetchJsonSafe<{
    tweet?: {
      text?: string;
      author?: { name?: string; screen_name?: string };
      media?: {
        videos?: Array<{ url?: string; thumbnail_url?: string }>;
        photos?: Array<{ url?: string }>;
      };
    };
  }>(`https://api.fxtwitter.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(statusId)}`);

  const vidUrl = fx?.tweet?.media?.videos?.[0]?.url;
  if (!vidUrl) return null;
  try {
    const dl = await fetchBufferWithCap(vidUrl, MAX_MEDIA_BYTES);
    if (detectMediaKindFromBuffer(dl.buffer) === 'mp4') {
      const normalized =
        dl.buffer.length <= 24 * 1024 * 1024 ? await normalizeVideoForWhatsApp(dl.buffer, 'mp4') : null;
      const author = fx?.tweet?.author?.screen_name ? `@${fx.tweet.author.screen_name}` : handle;
      const title = (fx?.tweet?.text || `X Video by ${author}`).replace(/\s+/g, ' ').slice(0, 120);
      return {
        kind: 'video',
        buffer: normalized ? normalized.buffer : dl.buffer,
        mimetype: 'video/mp4',
        title,
        caption: `🎬 *${title}*\n👤 ${author} _(X / Twitter)_`,
        sourceUrl: targetUrl,
        sourceName: 'X / Twitter',
        jpegThumbnail: normalized?.jpegThumbnail,
        width: normalized?.width,
        height: normalized?.height,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

async function extractDirectMediaFromWebpage(rawUrl: string): Promise<{
  title: string;
  videoUrls: string[];
  hlsUrls: string[];
  audioUrls: string[];
  imageUrls: string[];
} | null> {
  try {
    const safeUrl = await assertSafeExternalUrl(rawUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(safeUrl.toString(), {
      signal: controller.signal,
      headers: { 'User-Agent': DOWNLOAD_UA, Accept: 'text/html,*/*;q=0.8' },
    }).finally(() => clearTimeout(timer));
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) return null;
    if (ct.startsWith('video/')) {
      return { title: path.basename(safeUrl.pathname) || 'Video', videoUrls: [safeUrl.toString()], hlsUrls: [], audioUrls: [], imageUrls: [] };
    }
    if (ct.includes('mpegurl') || /\.m3u8(\?|$)/i.test(safeUrl.toString())) {
      return { title: path.basename(safeUrl.pathname) || 'Stream', videoUrls: [], hlsUrls: [safeUrl.toString()], audioUrls: [], imageUrls: [] };
    }
    if (ct.startsWith('audio/')) {
      return { title: path.basename(safeUrl.pathname) || 'Audio', videoUrls: [], hlsUrls: [], audioUrls: [safeUrl.toString()], imageUrls: [] };
    }
    if (ct.startsWith('image/')) {
      return { title: path.basename(safeUrl.pathname) || 'Image', videoUrls: [], hlsUrls: [], audioUrls: [], imageUrls: [safeUrl.toString()] };
    }
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
    const html = (await res.text()).slice(0, 750_000);
    const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = (titleM ? titleM[1].replace(/<[^>]+>/g, '').trim() : safeUrl.hostname).slice(0, 120);

    const videoUrls: string[] = [];
    const hlsUrls: string[] = [];
    const audioUrls: string[] = [];
    const imageUrls: string[] = [];

    const pushAbs = (arr: string[], candidate: string) => {
      try {
        const clean = candidate
          .replace(/\\u0026/g, '&')
          .replace(/\\\//g, '/')
          .replace(/&amp;/g, '&')
          .trim();
        if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return;
        const abs = new URL(clean, safeUrl).toString();
        if (!/^https?:\/\//i.test(abs)) return;
        if (/\.m3u8(?:\?|$)/i.test(abs)) {
          if (!hlsUrls.includes(abs)) hlsUrls.push(abs);
          return;
        }
        if (!arr.includes(abs)) arr.push(abs);
      } catch {
        // ignore invalid url
      }
    };

    const metaPatterns: Array<[RegExp, string[]]> = [
      [/<meta[^>]+(?:property|name)=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi, videoUrls],
      [/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:video(?::secure_url|:url)?["']/gi, videoUrls],
      [/<meta[^>]+(?:property|name)=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/gi, videoUrls],
      [/<meta[^>]+(?:property|name)=["']og:audio(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi, audioUrls],
      [/<video[^>]+src=["']([^"']+)["']/gi, videoUrls],
      [/<audio[^>]+src=["']([^"']+)["']/gi, audioUrls],
      [/<source[^>]+src=["']([^"']+\.(?:mp4|webm|mov|m4v|m3u8)(?:\?[^"']*)?)["']/gi, videoUrls],
      [/<source[^>]+src=["']([^"']+\.(?:mp3|m4a|ogg|wav|aac)(?:\?[^"']*)?)["']/gi, audioUrls],
      [/"(?:contentUrl|video_url|playable_url_quality_hd|playable_url|browser_native_hd_url|browser_native_sd_url|fallback_url)"\s*:\s*"([^"]+)"/gi, videoUrls],
      [/https?:\/\/[^"'\s<>\\]+\.(?:mp4|m3u8)(?:\?[^"'\s<>\\]*)?/gi, videoUrls],
      [/<meta[^>]+(?:property|name)=["']og:image["'][^>]+content=["']([^"']+)["']/gi, imageUrls],
    ];

    for (const [re, target] of metaPatterns) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(html)) !== null) {
        pushAbs(target, m[1] ?? m[0]);
      }
    }

    return { title, videoUrls, hlsUrls, audioUrls, imageUrls };
  } catch {
    return null;
  }
}

export async function downloadMusicFromUrlOrQuery(rawInput: string): Promise<MediaDownloadOutcome> {
  const input = rawInput.trim();
  if (!input) {
    return {
      kind: 'links',
      title: 'Music Downloader',
      summary: 'Send `.play <song name>` or paste any audio/TikTok link.',
      links: [],
    };
  }

  const urls = extractUrlsFromText(input);
  if (urls.length > 0) {
    const targetUrl = urls[0];
    if (/tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com/i.test(targetUrl)) {
      const tk = await resolveTikTokViaTikWm(targetUrl);
      if (tk?.musicUrl) {
        try {
          const dl = await fetchBufferWithCap(tk.musicUrl, MAX_AUDIO_BYTES);
          return {
            kind: 'audio',
            buffer: dl.buffer,
            mimetype: dl.contentType.includes('mp4') ? 'audio/mp4' : 'audio/mpeg',
            title: tk.musicTitle || tk.title,
            artist: tk.author,
            sourceUrl: targetUrl,
            sourceName: 'TikTok Audio',
          };
        } catch {
          // fall through
        }
      }
    }

    const mediaInfo = await extractDirectMediaFromWebpage(targetUrl);
    const directAudio =
      /\.(mp3|m4a|ogg|wav|aac)(\?|$)/i.test(targetUrl) ? targetUrl : mediaInfo?.audioUrls?.[0];
    if (directAudio) {
      try {
        const dl = await fetchBufferWithCap(directAudio, MAX_AUDIO_BYTES);
        const mp3Buf =
          dl.contentType.includes('mpeg') || directAudio.toLowerCase().includes('.mp3')
            ? dl.buffer
            : await transcodeToMp3(dl.buffer, 'm4a');
        return {
          kind: 'audio',
          buffer: mp3Buf,
          mimetype: 'audio/mpeg',
          title: mediaInfo?.title || 'Downloaded Audio',
          sourceUrl: targetUrl,
          sourceName: 'Direct Audio',
        };
      } catch {
        // fall through
      }
    }
  }

  const query = urls.length > 0 ? input.replace(urls[0], '').trim() || input : input;

  // Query Deezer, Audius, iTunes, and YouTube metadata in parallel
  const [deezerRes, audiusRes, itunesRes, ytHit] = await Promise.all([
    fetchJsonSafe<{
      data?: Array<{
        title?: string;
        link?: string;
        preview?: string;
        artist?: { name?: string };
      }>;
    }>(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=3`),
    fetchJsonSafe<{
      data?: Array<{
        id?: string;
        title?: string;
        permalink?: string;
        user?: { name?: string };
      }>;
    }>(`https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=WASBOT`),
    fetchJsonSafe<{
      results?: Array<{
        trackName?: string;
        artistName?: string;
        previewUrl?: string;
        trackViewUrl?: string;
      }>;
    }>(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=3`),
    searchYouTubeTop(query),
  ]);

  // 1) Audius full-track stream (when query clearly matches artist/title)
  const audiusTrack = audiusRes?.data?.find((t) => {
    const hay = `${t.title || ''} ${t.user?.name || ''}`.toLowerCase();
    const tokens = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    return t.id && tokens.length > 0 && tokens.every((tk) => hay.includes(tk));
  });

  if (audiusTrack?.id) {
    try {
      const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(audiusTrack.id)}/stream?app_name=WASBOT`;
      const dl = await fetchBufferWithCap(streamUrl, MAX_AUDIO_BYTES);
      return {
        kind: 'audio',
        buffer: dl.buffer,
        mimetype: 'audio/mpeg',
        title: audiusTrack.title || query,
        artist: audiusTrack.user?.name,
        sourceUrl: audiusTrack.permalink ? `https://audius.co${audiusTrack.permalink}` : undefined,
        youtubeUrl: ytHit?.url,
        sourceName: 'Audius',
      };
    } catch {
      // Fall through to Deezer / iTunes
    }
  }

  // 2) Deezer direct MP3
  const dz = deezerRes?.data?.find((d) => d.preview);
  if (dz?.preview) {
    try {
      const dl = await fetchBufferWithCap(dz.preview, MAX_AUDIO_BYTES);
      return {
        kind: 'audio',
        buffer: dl.buffer,
        mimetype: 'audio/mpeg',
        title: dz.title || ytHit?.title || query,
        artist: dz.artist?.name || ytHit?.author,
        sourceUrl: dz.link,
        youtubeUrl: ytHit?.url,
        sourceName: 'Deezer',
      };
    } catch {
      // Fall through
    }
  }

  // 3) iTunes M4A -> clean MP3 transcode
  const it = itunesRes?.results?.find((r) => r.previewUrl);
  if (it?.previewUrl) {
    try {
      const dl = await fetchBufferWithCap(it.previewUrl, MAX_AUDIO_BYTES);
      const mp3Buf = await transcodeToMp3(dl.buffer, 'm4a');
      return {
        kind: 'audio',
        buffer: mp3Buf,
        mimetype: 'audio/mpeg',
        title: it.trackName || ytHit?.title || query,
        artist: it.artistName || ytHit?.author,
        sourceUrl: it.trackViewUrl,
        youtubeUrl: ytHit?.url,
        sourceName: 'Apple Music / iTunes',
      };
    } catch {
      // Fall through
    }
  }

  // 4) Fallback any Audius stream even if partial token match
  const anyAudius = audiusRes?.data?.find((t) => t.id);
  if (anyAudius?.id) {
    try {
      const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(anyAudius.id)}/stream?app_name=WASBOT`;
      const dl = await fetchBufferWithCap(streamUrl, MAX_AUDIO_BYTES);
      return {
        kind: 'audio',
        buffer: dl.buffer,
        mimetype: 'audio/mpeg',
        title: anyAudius.title || query,
        artist: anyAudius.user?.name,
        youtubeUrl: ytHit?.url,
        sourceName: 'Audius',
      };
    } catch {
      // Fall through
    }
  }

  const links: Array<{ label: string; url: string }> = [];
  if (ytHit?.url) links.push({ label: `YouTube: ${ytHit.title}`, url: ytHit.url });
  if (dz?.link) links.push({ label: `Deezer: ${dz.title || query}`, url: dz.link });

  return {
    kind: 'links',
    title: ytHit?.title || query,
    summary: `Found track results for "${query}", though a direct downloadable stream was restricted.`,
    links,
  };
}

async function searchAndDownloadOnlineVideoByQuery(
  query: string,
  extraSourceUrl?: string
): Promise<DownloadedVideoResult | null> {
  const [dmRes, archiveRes] = await Promise.all([
    fetchJsonSafe<{
      list?: Array<{ id?: string; title?: string; duration?: number; url?: string }>;
    }>(
      `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&fields=id,title,duration,url&limit=6`
    ),
    fetchJsonSafe<{
      response?: { docs?: Array<{ identifier?: string; title?: string }> };
    }>(
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`mediatype:movies AND (${query})`)}&fl[]=identifier,title&rows=4&output=json`
    ),
  ]);

  const dmCandidates = [...(dmRes?.list || [])].filter((v) => v.id);
  dmCandidates.sort((a, b) => {
    const aGood = typeof a.duration === 'number' && a.duration >= 5 && a.duration <= 240 ? 0 : 1;
    const bGood = typeof b.duration === 'number' && b.duration >= 5 && b.duration <= 240 ? 0 : 1;
    return aGood - bGood;
  });

  for (const cand of dmCandidates.slice(0, 3)) {
    const vid = await resolveDailymotionVideo(cand.id!, cand.title || query);
    if (vid) {
      if (extraSourceUrl) {
        vid.caption = `${vid.caption || `🎬 *${vid.title}*`}\n🔗 ${extraSourceUrl}`;
      }
      return vid;
    }
  }

  const docs = archiveRes?.response?.docs || [];
  for (const doc of docs.slice(0, 3)) {
    if (!doc.identifier) continue;
    const meta = await fetchJsonSafe<{
      files?: Array<{ name?: string; format?: string; size?: string }>;
    }>(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`);
    const mp4 = (meta?.files || []).find(
      (f) =>
        f.name &&
        /\.mp4$/i.test(f.name) &&
        (!f.size || (Number(f.size) > 10_000 && Number(f.size) < 32 * 1024 * 1024))
    );
    if (mp4?.name) {
      const dlUrl = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${mp4.name
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`;
      try {
        const dl = await fetchBufferWithCap(dlUrl, MAX_MEDIA_BYTES);
        if (detectMediaKindFromBuffer(dl.buffer) === 'mp4') {
          const normalized =
            dl.buffer.length <= 24 * 1024 * 1024
              ? await normalizeVideoForWhatsApp(dl.buffer, 'mp4')
              : null;
          return {
            kind: 'video',
            buffer: normalized ? normalized.buffer : dl.buffer,
            mimetype: 'video/mp4',
            title: doc.title || query,
            caption: `🎬 *${doc.title || query}*\n_(Downloaded via WASBOT Video Engine)_`,
            sourceUrl: extraSourceUrl || `https://archive.org/details/${doc.identifier}`,
            sourceName: 'Internet Archive',
            jpegThumbnail: normalized?.jpegThumbnail,
            width: normalized?.width,
            height: normalized?.height,
          };
        }
      } catch {
        // try next item
      }
    }
  }

  return null;
}

export async function downloadVideoFromUrlOrQuery(rawInput: string): Promise<MediaDownloadOutcome> {
  const input = rawInput.trim();
  if (!input) {
    return {
      kind: 'links',
      title: 'Video Downloader',
      summary: 'Send `.video <search topic or video link>` to download & play video right in WhatsApp.',
      links: [],
    };
  }

  const urls = extractUrlsFromText(input);
  if (urls.length > 0) {
    const targetUrl = urls[0];

    // 1) TikTok links via TikWM (no watermark + slideshow support)
    if (/tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com/i.test(targetUrl)) {
      const tk = await resolveTikTokViaTikWm(targetUrl);
      if (tk?.images && tk.images.length > 0) {
        try {
          const slideBuffers: Buffer[] = [];
          for (const imgUrl of tk.images.slice(0, 6)) {
            try {
              const imgDl = await fetchBufferWithCap(imgUrl, MAX_AUDIO_BYTES);
              if (detectMediaKindFromBuffer(imgDl.buffer) === 'image') {
                slideBuffers.push(imgDl.buffer);
              }
            } catch {
              // skip failed slide
            }
          }
          let bgAudio: Buffer | undefined;
          if (tk.musicUrl) {
            try {
              const audDl = await fetchBufferWithCap(tk.musicUrl, MAX_AUDIO_BYTES);
              if (detectMediaKindFromBuffer(audDl.buffer) === 'audio') {
                bgAudio = audDl.buffer;
              }
            } catch {
              // audio optional
            }
          }
          if (slideBuffers.length > 0) {
            const slideVid = await renderSlideshowToMp4(slideBuffers, bgAudio);
            if (slideVid) {
              return {
                kind: 'video',
                buffer: slideVid.buffer,
                mimetype: 'video/mp4',
                title: tk.title,
                caption: `🎬 *${tk.title}*\n👤 ${tk.author} _(TikTok Slideshow · ${slideBuffers.length} photo${slideBuffers.length > 1 ? 's' : ''})_`,
                sourceUrl: targetUrl,
                sourceName: 'TikTok Slideshow',
                jpegThumbnail: slideVid.jpegThumbnail,
                width: slideVid.width,
                height: slideVid.height,
                seconds: slideVid.seconds,
              };
            }
            return {
              kind: 'image',
              buffer: slideBuffers[0],
              mimetype: 'image/jpeg',
              title: `${tk.title} — ${tk.author}`,
              sourceUrl: targetUrl,
            };
          }
        } catch {
          // fall through
        }
      }

      if (tk?.videoUrl) {
        try {
          const dl = await fetchBufferWithCap(tk.videoUrl, MAX_MEDIA_BYTES);
          const detected = detectMediaKindFromBuffer(dl.buffer);
          if (detected === 'audio') {
            return {
              kind: 'audio',
              buffer: dl.buffer,
              mimetype: 'audio/mpeg',
              title: tk.musicTitle || tk.title,
              artist: tk.author,
              sourceUrl: targetUrl,
              sourceName: 'TikTok Audio',
            };
          }
          if (detected === 'image') {
            return {
              kind: 'image',
              buffer: dl.buffer,
              mimetype: dl.contentType.startsWith('image/') ? dl.contentType : 'image/jpeg',
              title: tk.title,
              sourceUrl: targetUrl,
            };
          }
          if (detected === 'mp4' || detected === 'webm') {
            const normalized =
              dl.buffer.length <= 24 * 1024 * 1024
                ? await normalizeVideoForWhatsApp(dl.buffer, detected === 'webm' ? 'webm' : 'mp4')
                : null;
            if (normalized || detected === 'mp4') {
              return {
                kind: 'video',
                buffer: normalized ? normalized.buffer : dl.buffer,
                mimetype: 'video/mp4',
                title: tk.title,
                caption: `🎬 *${tk.title}*\n👤 ${tk.author} _(TikTok · No Watermark)_`,
                sourceUrl: targetUrl,
                sourceName: 'TikTok',
                jpegThumbnail: normalized?.jpegThumbnail,
                width: normalized?.width,
                height: normalized?.height,
              };
            }
          }
        } catch (err) {
          return {
            kind: 'links',
            title: tk.title,
            summary: `Found TikTok video by ${tk.author} (${err instanceof Error ? err.message : 'too large for WhatsApp'}).`,
            links: [{ label: 'Direct No-Watermark Video', url: tk.videoUrl }],
          };
        }
      }
    }

    // 2) Dailymotion URLs (dailymotion.com/video/:id or dai.ly/:id)
    const dmIdMatch = targetUrl.match(/(?:dailymotion\.com\/(?:embed\/)?video\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
    if (dmIdMatch?.[1]) {
      const dmVid = await resolveDailymotionVideo(dmIdMatch[1]);
      if (dmVid) return dmVid;
    }

    // 3) Vimeo URLs (vimeo.com/:id)
    const vimeoMatch = targetUrl.match(/vimeo\.com\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d+)/i);
    if (vimeoMatch?.[1]) {
      const vmVid = await resolveVimeoVideo(vimeoMatch[1]);
      if (vmVid) return vmVid;
    }

    // 4) X / Twitter URLs
    if (/(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)\/[^/]+\/status\/\d+/i.test(targetUrl)) {
      const xVid = await resolveTwitterVideo(targetUrl);
      if (xVid) return xVid;
    }

    // 5) YouTube URL -> attempt title resolution + online MP4 fallback
    if (/youtube\.com|youtu\.be/i.test(targetUrl)) {
      const oembed = await fetchJsonSafe<{ title?: string; author_name?: string }>(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`
      );
      const label = oembed?.title || targetUrl;
      if (oembed?.title) {
        const searchQuery = [oembed.title, oembed.author_name].filter(Boolean).join(' ');
        const matchedOnlineVid = await searchAndDownloadOnlineVideoByQuery(searchQuery, targetUrl);
        if (matchedOnlineVid) {
          return matchedOnlineVid;
        }
      }
      return {
        kind: 'links',
        title: label,
        summary: `Could not pull a direct downloadable MP4 for "${label}". Open the link below or send \`.play ${oembed?.title || ''}\` for audio!`,
        links: [
          { label: `Watch on YouTube (${oembed?.author_name || 'Video'})`, url: targetUrl },
        ],
      };
    }

    // 6) Direct MP4 / MOV / WEBM or embedded HTML video / HLS .m3u8
    const probed = await extractDirectMediaFromWebpage(targetUrl);
    if (probed) {
      for (const vUrl of probed.videoUrls.slice(0, 3)) {
        try {
          const dl = await fetchBufferWithCap(vUrl, MAX_MEDIA_BYTES);
          const detected = detectMediaKindFromBuffer(dl.buffer);
          if (detected === 'mp4' || detected === 'webm') {
            const normalized =
              dl.buffer.length <= 24 * 1024 * 1024
                ? await normalizeVideoForWhatsApp(dl.buffer, detected === 'webm' ? 'webm' : 'mp4')
                : null;
            if (normalized || detected === 'mp4') {
              return {
                kind: 'video',
                buffer: normalized ? normalized.buffer : dl.buffer,
                mimetype: 'video/mp4',
                title: probed.title,
                caption: `🎬 *${probed.title}*\n🔗 ${targetUrl}`,
                sourceUrl: targetUrl,
                sourceName: 'Direct Video',
                jpegThumbnail: normalized?.jpegThumbnail,
                width: normalized?.width,
                height: normalized?.height,
              };
            }
          } else if (detected === 'audio') {
            return {
              kind: 'audio',
              buffer: dl.buffer,
              mimetype: 'audio/mpeg',
              title: probed.title,
              sourceUrl: targetUrl,
              sourceName: 'Web Audio',
            };
          }
        } catch {
          // try next candidate
        }
      }
      for (const hlsUrl of probed.hlsUrls.slice(0, 2)) {
        const hlsVid = await downloadHlsToMp4(hlsUrl, { Referer: targetUrl });
        if (hlsVid) {
          return {
            kind: 'video',
            buffer: hlsVid.buffer,
            mimetype: 'video/mp4',
            title: probed.title,
            caption: `🎬 *${probed.title}*\n🔗 ${targetUrl}`,
            sourceUrl: targetUrl,
            sourceName: 'HLS Stream',
            jpegThumbnail: hlsVid.jpegThumbnail,
            width: hlsVid.width,
            height: hlsVid.height,
          };
        }
      }
      if (probed.audioUrls.length > 0) {
        for (const aUrl of probed.audioUrls.slice(0, 2)) {
          try {
            const dl = await fetchBufferWithCap(aUrl, MAX_AUDIO_BYTES);
            if (detectMediaKindFromBuffer(dl.buffer) === 'audio') {
              return {
                kind: 'audio',
                buffer: dl.buffer,
                mimetype: 'audio/mpeg',
                title: probed.title,
                sourceUrl: targetUrl,
                sourceName: 'Web Audio',
              };
            }
          } catch {
            // ignore
          }
        }
      }
      if (probed.imageUrls.length > 0 && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(targetUrl)) {
        try {
          const dl = await fetchBufferWithCap(probed.imageUrls[0], MAX_AUDIO_BYTES);
          if (detectMediaKindFromBuffer(dl.buffer) === 'image') {
            return {
              kind: 'image',
              buffer: dl.buffer,
              mimetype: dl.contentType || 'image/jpeg',
              title: probed.title,
              sourceUrl: targetUrl,
            };
          }
        } catch {
          // ignore
        }
      }
    }

    return {
      kind: 'links',
      title: probed?.title || targetUrl,
      summary: 'No direct MP4 stream was exposed on that link, so here is the verified page link:',
      links: [
        ...(probed?.videoUrls.slice(0, 2).map((u, idx) => ({ label: `Video Stream ${idx + 1}`, url: u })) || []),
        { label: 'Original Link', url: targetUrl },
      ],
    };
  }

  // Text query video search: actually download playable online MP4 from Dailymotion HLS / Archive.org!
  const downloaded = await searchAndDownloadOnlineVideoByQuery(input);
  if (downloaded) {
    return downloaded;
  }

  const [dmFallback, ytHit] = await Promise.all([
    fetchJsonSafe<{ list?: Array<{ id?: string; title?: string; url?: string }> }>(
      `https://api.dailymotion.com/videos?search=${encodeURIComponent(input)}&fields=id,title,url&limit=3`
    ),
    searchYouTubeTop(input),
  ]);

  const links: Array<{ label: string; url: string }> = [];
  if (ytHit?.url) links.push({ label: `YouTube: ${ytHit.title}`, url: ytHit.url });
  for (const v of (dmFallback?.list || []).slice(0, 3)) {
    if (v.url && v.title) links.push({ label: `Dailymotion: ${v.title}`, url: v.url });
  }
  return {
    kind: 'links',
    title: input,
    summary: links.length
      ? `Found video links for "${input}", though streams exceeded limits. Try pasting a direct link or a shorter search query:`
      : `Could not find a downloadable video for "${input}". Try a clearer search term or paste a TikTok/Dailymotion/X link.`,
    links,
  };
}

export async function downloadImageFromUrl(rawUrl: string): Promise<DownloadedImageResult | null> {
  try {
    const dl = await fetchBufferWithCap(rawUrl, MAX_AUDIO_BYTES);
    if (!dl.contentType.startsWith('image/')) return null;
    return {
      kind: 'image',
      buffer: dl.buffer,
      mimetype: dl.contentType,
      title: 'Web Image',
      sourceUrl: dl.finalUrl,
    };
  } catch {
    return null;
  }
}
