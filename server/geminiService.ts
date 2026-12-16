import { GoogleGenAI } from '@google/genai';
import {
  isOfflineModeForced,
  smartOfflineAnswer,
  translateOffline,
} from './smartOfflineBrain.ts';

const MODEL_ID = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('OFFLINE_NO_API_KEY');
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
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
  conversational?: boolean;
  senderName?: string;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('RESOURCE_EXHAUSTED');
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
        conversational: options.conversational,
        senderName: options.senderName,
      }),
      model: 'wasbot-offline-smart-brain',
    };
  }

  const ai = getClient();

  const systemInstruction =
    options.systemInstruction?.trim() ||
    (options.conversational
      ? 'You are chatting directly with the user on WhatsApp like a helpful, natural friend. Reply warmly, clearly, and concisely in plain conversation without robotic bot headers or command menus unless asked.'
      : 'You are WASBOT.io AI, a concise, helpful WhatsApp assistant inspired by Levanter. Format replies cleanly for messaging (short paragraphs, clear bullet points, no excessive markdown clutter).');

  const timeoutMs = Math.max(2500, options.timeoutMs ?? 12000);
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
      const interaction = await runWithTimeout(
        withRetry(() =>
          ai.interactions.create({
            model: MODEL_ID,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: 'low' },
            store: false,
            input: [
              { type: 'image', data, mime_type: mimeType },
              { type: 'text', text: cleanPrompt || 'Describe this image clearly and concisely.' },
            ],
          })
        )
      );
      const outText = (interaction.output_text || '').trim();
      return {
        text: outText || 'I received the image, but could not generate a reply. Try asking again!',
        model: MODEL_ID,
      };
    }

    if (options.history && options.history.length > 0) {
      const steps = [
        ...options.history.slice(-10).map((m) =>
          m.role === 'model'
            ? { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text }] }
            : { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text }] }
        ),
        { type: 'user_input' as const, content: [{ type: 'text' as const, text: cleanPrompt }] },
      ];
      const interaction = await runWithTimeout(
        withRetry(() =>
          ai.interactions.create({
            model: MODEL_ID,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: 'low' },
            store: false,
            input: steps,
          })
        )
      );
      const outText = (interaction.output_text || '').trim();
      return {
        text: outText || 'Could you rephrase that for me?',
        model: MODEL_ID,
      };
    }

    const interaction = await runWithTimeout(
      withRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          store: false,
          input: cleanPrompt,
        })
      )
    );
    const outText = (interaction.output_text || '').trim();

    return {
      text: outText || 'No response returned by Gemini.',
      model: MODEL_ID,
    };
  } catch (err) {
    console.warn('[WASBOT Gemini] Request failed, falling back to offline brain:', err instanceof Error ? err.message : err);
    return {
      text: smartOfflineAnswer(cleanPrompt || 'Help me with this request', {
        systemInstruction: options.systemInstruction,
        conversational: options.conversational,
        senderName: options.senderName,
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
