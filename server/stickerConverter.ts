import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { resolveFfmpegBinary } from './liveAnimationEncoder.ts';

const execFileAsync = promisify(execFile);

/**
 * Builds a WhatsApp-compliant RIFF EXIF payload containing sticker pack metadata
 * so Android and iOS WhatsApp clients accept and render the WebP as a native sticker.
 */
function buildStickerExif(packName: string, publisher: string, emojis: string[] = ['✨']): Buffer {
  const json = JSON.stringify({
    'sticker-pack-id': 'io.wasbot.stickers.v1',
    'sticker-pack-name': packName.slice(0, 64) || 'WASBOT.io',
    'sticker-pack-publisher': publisher.slice(0, 64) || 'WASBOT',
    emojis,
  });
  const jsonBuf = Buffer.from(json, 'utf-8');
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, // TIFF little-endian header
    0x08, 0x00, 0x00, 0x00, // Offset to IFD0
    0x01, 0x00,             // 1 IFD entry
    0x41, 0x57,             // Tag 0x5741 (WhatsApp sticker metadata)
    0x07, 0x00,             // Type: UNDEFINED
    0x00, 0x00, 0x00, 0x00, // Length (filled below)
    0x16, 0x00, 0x00, 0x00, // Offset to value (22 bytes)
  ]);
  exifHeader.writeUInt32LE(jsonBuf.length, 14);
  return Buffer.concat([exifHeader, jsonBuf]);
}

/**
 * Injects an EXIF chunk into a WebP RIFF container (converting simple VP8/VP8L to VP8X if needed).
 * Falls back to returning the original valid WebP if the binary structure is unexpected.
 */
function injectWebpExif(webpBuf: Buffer, exifData: Buffer): Buffer {
  if (
    webpBuf.length < 16 ||
    webpBuf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    webpBuf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return webpBuf;
  }

  const chunks: Array<{ fourcc: string; data: Buffer }> = [];
  let offset = 12;
  let width = 512;
  let height = 512;
  let hasAlpha = false;
  let hasAnim = false;
  let hasIcc = false;

  while (offset + 8 <= webpBuf.length) {
    const fourcc = webpBuf.subarray(offset, offset + 4).toString('ascii');
    const size = webpBuf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > webpBuf.length) return webpBuf;
    const data = webpBuf.subarray(dataStart, dataEnd);

    if (fourcc === 'EXIF') {
      // Strip existing EXIF so we cleanly replace it
    } else {
      if (fourcc === 'VP8X' && data.length >= 10) {
        const flags = data[0];
        hasIcc = Boolean(flags & 0x20);
        hasAlpha = Boolean(flags & 0x10);
        hasAnim = Boolean(flags & 0x02);
        width = (data[4] | (data[5] << 8) | (data[6] << 16)) + 1;
        height = (data[7] | (data[8] << 8) | (data[9] << 16)) + 1;
      } else if (fourcc === 'ALPH') {
        hasAlpha = true;
      } else if (fourcc === 'ANIM') {
        hasAnim = true;
      } else if (fourcc === 'ICCP') {
        hasIcc = true;
      } else if (fourcc === 'VP8 ' && data.length >= 10 && data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a) {
        width = data.readUInt16LE(6) & 0x3fff;
        height = data.readUInt16LE(8) & 0x3fff;
      } else if (fourcc === 'VP8L' && data.length >= 5 && data[0] === 0x2f) {
        const bits = data.readUInt32LE(1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
        hasAlpha = Boolean((bits >> 28) & 1);
      }
      chunks.push({ fourcc, data });
    }

    offset = dataEnd + (size % 2);
  }

  const vp8xPayload = Buffer.alloc(10);
  let flags = 0x08; // EXIF flag
  if (hasIcc) flags |= 0x20;
  if (hasAlpha) flags |= 0x10;
  if (hasAnim) flags |= 0x02;
  vp8xPayload[0] = flags;
  const wMinus1 = Math.max(0, Math.min(0xffffff, width - 1));
  const hMinus1 = Math.max(0, Math.min(0xffffff, height - 1));
  vp8xPayload[4] = wMinus1 & 0xff;
  vp8xPayload[5] = (wMinus1 >> 8) & 0xff;
  vp8xPayload[6] = (wMinus1 >> 16) & 0xff;
  vp8xPayload[7] = hMinus1 & 0xff;
  vp8xPayload[8] = (hMinus1 >> 8) & 0xff;
  vp8xPayload[9] = (hMinus1 >> 16) & 0xff;

  const nonVp8xChunks = chunks.filter((c) => c.fourcc !== 'VP8X');
  const finalChunks: Array<{ fourcc: string; data: Buffer }> = [
    { fourcc: 'VP8X', data: vp8xPayload },
    ...nonVp8xChunks,
    { fourcc: 'EXIF', data: exifData },
  ];

  const serializedChunks: Buffer[] = [];
  for (const ch of finalChunks) {
    const hdr = Buffer.alloc(8);
    hdr.write(ch.fourcc, 0, 4, 'ascii');
    hdr.writeUInt32LE(ch.data.length, 4);
    serializedChunks.push(hdr, ch.data);
    if (ch.data.length % 2 === 1) {
      serializedChunks.push(Buffer.from([0x00]));
    }
  }

  const body = Buffer.concat(serializedChunks);
  const riffHdr = Buffer.alloc(12);
  riffHdr.write('RIFF', 0, 4, 'ascii');
  riffHdr.writeUInt32LE(4 + body.length, 4);
  riffHdr.write('WEBP', 8, 4, 'ascii');
  return Buffer.concat([riffHdr, body]);
}

async function convertVideoToAnimatedWebp(inputBuf: Buffer): Promise<Buffer> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-stk-'));
  const inFile = path.join(tmpDir, 'in.mp4');
  const outFile = path.join(tmpDir, 'out.webp');
  try {
    const ffmpegBin = (await resolveFfmpegBinary()) || 'ffmpeg';
    fs.writeFileSync(inFile, inputBuf);
    await execFileAsync(
      ffmpegBin,
      [
        '-y',
        '-i',
        inFile,
        '-t',
        '6',
        '-vf',
        'scale=512:512:force_original_aspect_ratio=decrease,fps=12,pad=512:512:-1:-1:color=0x00000000',
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '55',
        '-loop',
        '0',
        '-preset',
        'default',
        '-an',
        '-vsync',
        '0',
        outFile,
      ],
      { timeout: 25_000 }
    );
    return fs.readFileSync(outFile);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function convertImageWithFfmpegFallback(inputBuf: Buffer): Promise<Buffer> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasbot-stk-img-'));
  const inFile = path.join(tmpDir, 'in.bin');
  const outFile = path.join(tmpDir, 'out.webp');
  try {
    const ffmpegBin = (await resolveFfmpegBinary()) || 'ffmpeg';
    fs.writeFileSync(inFile, inputBuf);
    await execFileAsync(
      ffmpegBin,
      [
        '-y',
        '-i',
        inFile,
        '-vf',
        'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=0x00000000',
        '-vcodec',
        'libwebp',
        '-q:v',
        '80',
        outFile,
      ],
      { timeout: 15_000 }
    );
    return fs.readFileSync(outFile);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function convertToWhatsAppSticker(
  inputBuf: Buffer,
  kind: 'image' | 'video' | 'sticker',
  packName = 'WASBOT.io',
  publisher = 'WASBOT'
): Promise<Buffer> {
  let rawWebp: Buffer;

  if (kind === 'sticker') {
    const isWebp =
      inputBuf.length >= 12 &&
      inputBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      inputBuf.subarray(8, 12).toString('ascii') === 'WEBP';
    rawWebp = isWebp
      ? inputBuf
      : await sharp(inputBuf)
          .rotate()
          .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .webp({ quality: 82 })
          .toBuffer();
  } else if (kind === 'video') {
    rawWebp = await convertVideoToAnimatedWebp(inputBuf);
  } else {
    try {
      rawWebp = await sharp(inputBuf, { animated: false })
        .rotate()
        .resize(512, 512, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .webp({ quality: 82, effort: 4 })
        .toBuffer();
    } catch {
      rawWebp = await convertImageWithFfmpegFallback(inputBuf);
    }
  }

  try {
    const exif = buildStickerExif(packName, publisher);
    return injectWebpExif(rawWebp, exif);
  } catch {
    return rawWebp;
  }
}
