import { GoogleGenAI } from '@google/genai';
import {
  isOfflineModeForced,
  smartOfflineAnswer,
  translateOffline,
} from './smartOfflineBrain.ts';

const MODEL_ID = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('OFFLINE_NO_API_KEY');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export interface GeminiRequestOptions {
  systemInstruction?: string;
  imageBase64?: string;
  imageMimeType?: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  timeoutMs?: number;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE') || msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient || attempt === maxRetries) {
        break;
      }
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
    }
  }
  const rawMsg = lastErr instanceof Error ? lastErr.message : 'Gemini request failed';
  try {
    const parsed = JSON.parse(rawMsg) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      throw new Error(parsed.error.message);
    }
  } catch (parseErr) {
    if (parseErr instanceof Error && parseErr.message !== rawMsg && !parseErr.message.includes('JSON')) {
      throw parseErr;
    }
  }
  throw new Error(rawMsg);
}

export async function askGemini(
  prompt: string,
  options: GeminiRequestOptions = {}
): Promise<{ text: string; model: string }> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt && !options.imageBase64) {
    throw new Error('Please enter a message or attach an image for Gemini.');
  }

  if (isOfflineModeForced() || !(process.env.GEMINI_API_KEY || '').trim()) {
    return {
      text: smartOfflineAnswer(cleanPrompt || 'Describe image', {
        systemInstruction: options.systemInstruction,
      }),
      model: 'wasbot-offline-smart-brain',
    };
  }

  const ai = getClient();

  const systemInstruction =
    options.systemInstruction?.trim() ||
    'You are WASBOT.io AI, a concise, helpful WhatsApp assistant inspired by Levanter. Format replies cleanly for messaging (short paragraphs, clear bullet points, no excessive markdown clutter).';

  const timeoutMs = Math.max(2000, options.timeoutMs ?? 12000);
  const runWithTimeout = async <T>(promise: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Gemini request timed out.')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    if (options.imageBase64 && options.imageMimeType) {
      const mimeType = options.imageMimeType;
      const data = options.imageBase64;
      const response = await runWithTimeout(
        withRetry(() =>
          ai.models.generateContent({
            model: MODEL_ID,
            contents: {
              parts: [
                { inlineData: { mimeType, data } },
                { text: cleanPrompt || 'Describe this image clearly and concisely.' },
              ],
            },
            config: { systemInstruction },
          })
        )
      );
      return {
        text: (response.text || '').trim() || 'No response returned by Gemini.',
        model: MODEL_ID,
      };
    }

    if (options.history && options.history.length > 0) {
      const chat = ai.chats.create({
        model: MODEL_ID,
        config: { systemInstruction },
        history: options.history.map((m) => ({
          role: m.role,
          parts: [{ text: m.text }],
        })),
      });
      const response = await runWithTimeout(withRetry(() => chat.sendMessage({ message: cleanPrompt })));
      return {
        text: (response.text || '').trim() || 'No response returned by Gemini.',
        model: MODEL_ID,
      };
    }

    const response = await runWithTimeout(
      withRetry(() =>
        ai.models.generateContent({
          model: MODEL_ID,
          contents: cleanPrompt,
          config: { systemInstruction },
        })
      )
    );

    return {
      text: (response.text || '').trim() || 'No response returned by Gemini.',
      model: MODEL_ID,
    };
  } catch {
    return {
      text: smartOfflineAnswer(cleanPrompt || 'Help me with this request', {
        systemInstruction: options.systemInstruction,
      }),
      model: 'wasbot-offline-smart-brain',
    };
  }
}

export async function translateWithGemini(
  text: string,
  targetLang: string
): Promise<string> {
  if (isOfflineModeForced() || !(process.env.GEMINI_API_KEY || '').trim()) {
    return translateOffline(text, targetLang);
  }
  try {
    const res = await askGemini(
      `Translate the following text into ${targetLang}. Return ONLY the translated text without quotes or commentary:\n\n${text}`,
      {
        systemInstruction: 'You are a precise multilingual translator.',
        timeoutMs: 8000,
      }
    );
    if (res.model === 'wasbot-offline-smart-brain') {
      return translateOffline(text, targetLang);
    }
    return res.text;
  } catch {
    return translateOffline(text, targetLang);
  }
}
