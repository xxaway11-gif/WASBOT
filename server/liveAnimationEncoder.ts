import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Resvg, type ResvgRenderOptions } from '@resvg/resvg-js';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

export interface LiveAnimatedVideoResult {
  mp4: Buffer;
  jpegThumbnail: string;
  width: number;
  height: number;
  seconds: number;
}

let cachedFfmpegPath: string | null | undefined;
let cachedFontConfig: ResvgRenderOptions['font'] | undefined;

export async function resolveFfmpegBinary(): Promise<string | null> {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;

  // Prefer bundled ffmpeg-static if present (works everywhere including Render Node runtime)
  try {
    const staticPath = require('ffmpeg-static') as string | null | undefined;
    if (typeof staticPath === 'string' && staticPath.trim() && fs.existsSync(staticPath)) {
      cachedFfmpegPath = staticPath;
      return cachedFfmpegPath;
    }
  } catch {
    // Try system ffmpeg below
  }

  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    cachedFfmpegPath = 'ffmpeg';
    return cachedFfmpegPath;
  } catch {
    cachedFfmpegPath = null;
    return null;
  }
}

export function resolveResvgFontOptions(): ResvgRenderOptions['font'] {
  if (cachedFontConfig) return cachedFontConfig;

  const candidates = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf',
  ];

  const found = candidates.filter((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });

  if (found.length > 0) {
    cachedFontConfig = {
      fontFiles: found,
      loadSystemFonts: false,
      defaultFontFamily: 'DejaVu Sans',
      sansSerifFamily: 'DejaVu Sans',
      monospaceFamily: 'DejaVu Sans Mono',
    };
  } else {
    cachedFontConfig = {
      loadSystemFonts: true,
    };
  }

  return cachedFontConfig;
}

/**
 * Renders an array of SVG frames directly into a compact, fast-loading H.264 MP4
 * suitable for WhatsApp `gifPlayback: true` live looping animations.
 * Target width defaults to 468px so 720x760 viewBoxes scale cleanly to 468x494 (both even for yuv420p).
 */
export async function renderSvgFramesToLiveMp4(
  frameSvgs: string[],
  opts?: { width?: number; fps?: number }
): Promise<LiveAnimatedVideoResult | null> {
  if (!frameSvgs || frameSvgs.length === 0) return null;

  const ffmpegBin = await resolveFfmpegBinary();
  if (!ffmpegBin) return null;

  const rawWidth = opts?.width ?? 468;
  const targetWidth = rawWidth % 2 === 0 ? rawWidth : rawWidth - 1;
  const fps = Math.max(4, Math.min(24, opts?.fps ?? 10));
  const fontOpts = resolveResvgFontOptions();

  const rawFrames: Buffer[] = [];
  let frameW = 0;
  let frameH = 0;

  try {
    for (let i = 0; i < frameSvgs.length; i++) {
      const resvg = new Resvg(frameSvgs[i], {
        fitTo: { mode: 'width', value: targetWidth },
        font: fontOpts,
      });
      const rendered = resvg.render();
      if (i === 0) {
        frameW = rendered.width;
        frameH = rendered.height;
      }
      rawFrames.push(Buffer.from(rendered.pixels));
    }

    if (rawFrames.length === 0 || frameW <= 0 || frameH <= 0) {
      return null;
    }

    const evenW = frameW % 2 === 0 ? frameW : frameW - 1;
    const evenH = frameH % 2 === 0 ? frameH : frameH - 1;

    // Pre-generate JPEG thumbnail from frame 0 so Baileys skips shelling out to ffmpeg for a preview
    const thumbPromise = sharp(rawFrames[0], {
      raw: { width: frameW, height: frameH, channels: 4 },
    })
      .resize({ width: 96 })
      .jpeg({ quality: 55 })
      .toBuffer()
      .then((b) => b.toString('base64'))
      .catch(() => '');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-live-'));
    const outPath = path.join(tmpDir, 'live.mp4');

    try {
      const vfArgs =
        evenW !== frameW || evenH !== frameH
          ? ['-vf', `crop=${evenW}:${evenH}:0:0`]
          : [];

      await new Promise<void>((resolve, reject) => {
        const ff = spawn(ffmpegBin, [
          '-y',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-s',
          `${frameW}x${frameH}`,
          '-r',
          String(fps),
          '-i',
          'pipe:0',
          ...vfArgs,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'animation',
          '-profile:v',
          'baseline',
          '-level',
          '3.0',
          '-pix_fmt',
          'yuv420p',
          '-crf',
          '25',
          '-movflags',
          '+faststart',
          '-an',
          outPath,
        ]);

        let stderr = '';
        const timer = setTimeout(() => {
          ff.kill('SIGKILL');
          reject(new Error('ffmpeg live animation timeout'));
        }, 12_000);

        ff.stderr.on('data', (chunk) => {
          if (stderr.length < 1500) stderr += chunk.toString();
        });
        ff.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        ff.on('close', (code) => {
          clearTimeout(timer);
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-300)}`));
        });

        for (const buf of rawFrames) {
          ff.stdin.write(buf);
        }
        ff.stdin.end();
      });

      const mp4 = fs.readFileSync(outPath);
      const jpegThumbnail = await thumbPromise;
      return {
        mp4,
        jpegThumbnail,
        width: evenW,
        height: evenH,
        seconds: Math.max(1, Math.round(rawFrames.length / fps)),
      };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } catch (err) {
    console.error('[LiveAnim] Encode error:', err instanceof Error ? err.message : err);
    return null;
  }
}
