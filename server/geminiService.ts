import { GoogleGenAI } from '@google/genai';

const MODEL_ID = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in your environment secrets to activate Gemini AI.'
    );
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
}

export async function askGemini(
  prompt: string,
  options: GeminiRequestOptions = {}
): Promise<{ text: string; model: string }> {
  const ai = getClient();
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt && !options.imageBase64) {
    throw new Error('Please enter a message or attach an image for Gemini.');
  }

  const systemInstruction =
    options.systemInstruction?.trim() ||
    'You are WASBOT.io AI, a concise, helpful WhatsApp assistant inspired by Levanter. Format replies cleanly for messaging (short paragraphs, clear bullet points, no excessive markdown clutter).';

  if (options.imageBase64 && options.imageMimeType) {
    const response = await ai.models.generateContent({
      model: MODEL_ID,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: options.imageMimeType,
              data: options.imageBase64,
            },
          },
          { text: cleanPrompt || 'Describe this image clearly and concisely.' },
        ],
      },
      config: {
        systemInstruction,
      },
    });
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
    const response = await chat.sendMessage({ message: cleanPrompt });
    return {
      text: (response.text || '').trim() || 'No response returned by Gemini.',
      model: MODEL_ID,
    };
  }

  const response = await ai.models.generateContent({
    model: MODEL_ID,
    contents: cleanPrompt,
    config: {
      systemInstruction,
    },
  });

  return {
    text: (response.text || '').trim() || 'No response returned by Gemini.',
    model: MODEL_ID,
  };
}

export async function translateWithGemini(
  text: string,
  targetLang: string
): Promise<string> {
  const res = await askGemini(
    `Translate the following text into ${targetLang}. Return ONLY the translated text without quotes or commentary:\n\n${text}`,
    {
      systemInstruction: 'You are a precise multilingual translator.',
    }
  );
  return res.text;
}
