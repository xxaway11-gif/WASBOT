import React, { useEffect, useState, useRef } from 'react';
import type { WhatsAppPublicState } from '../types/wasbot';
import { ImagePlus, Send, Trash2 } from 'lucide-react';

interface GeminiBotPanelProps {
  whatsapp: WhatsAppPublicState;
  onUpdateSettings: (opts: {
    geminiAutoReply?: boolean;
    geminiSystemPrompt?: string;
  }) => Promise<void>;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  imagePreview?: string;
}

export const GeminiBotPanel: React.FC<GeminiBotPanelProps> = ({
  whatsapp,
  onUpdateSettings,
}) => {
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'model',
      text: `WASBOT.io Gemini AI is ready. Test prompts or image analysis here, or message "${whatsapp.prefix}gemini <question>" from WhatsApp.`,
    },
  ]);
  const [prompt, setPrompt] = useState('');
  const [persona, setPersona] = useState(whatsapp.geminiSystemPrompt);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [emblemFailed, setEmblemFailed] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPersona(whatsapp.geminiSystemPrompt);
  }, [whatsapp.geminiSystemPrompt]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Select a valid image file (PNG, JPG, WEBP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx !== -1) {
        setImageBase64(dataUrl.slice(commaIdx + 1));
        setImageMime(file.type);
        setImagePreview(dataUrl);
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setImageBase64(null);
    setImageMime(null);
    setImagePreview(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if ((!clean && !imageBase64) || busy) return;

    const userTurn: ChatTurn = {
      id: `${Date.now()}-u`,
      role: 'user',
      text: clean || 'Analyze this attached image.',
      imagePreview: imagePreview || undefined,
    };
    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userTurn]);
    setPrompt('');
    const imgB64 = imageBase64;
    const imgType = imageMime;
    clearImage();
    setBusy(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: userTurn.text,
          systemInstruction: persona,
          imageBase64: imgB64 || undefined,
          imageMimeType: imgType || undefined,
          history: imgB64 ? undefined : historyPayload,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; text?: string; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Gemini AI request failed');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-m`,
          role: 'model',
          text: data.text || '',
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Gemini AI');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Gemini AI WhatsApp Bot
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Powered by server-side Gemini 4 Hydrogen for chat replies, image vision, and automatic translation (<code className="font-mono">{whatsapp.prefix}trt</code>).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chat Playground */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-[560px]">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              {!emblemFailed ? (
                <img
                  src="/src/assets/images/wasbot_ai_emblem_1797326184737.jpg"
                  alt="WASBOT Gemini AI Core"
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemFailed(true)}
                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-xs font-bold text-emerald-500">
                  AI
                </div>
              )}
              <div>
                <div className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Gemini Bot Studio
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Command: {whatsapp.prefix}gemini &lt;prompt&gt; · Vision enabled
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMessages(messages.slice(0, 1))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Chat
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {m.imagePreview && (
                    <img
                      src={m.imagePreview}
                      alt="Uploaded attachment"
                      className="max-h-44 rounded-lg mb-2 object-contain"
                    />
                  )}
                  {m.text}
                </div>
              </div>
            ))}
            {busy && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Gemini is thinking...
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="mx-6 mb-2 p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {imagePreview && (
            <div className="mx-6 mb-2 flex items-center gap-3 p-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <img src={imagePreview} alt="Preview" className="w-10 h-10 rounded object-cover" />
              <span className="text-xs text-slate-600 dark:text-slate-300 flex-1">Image attached for Gemini Vision</span>
              <button type="button" onClick={clearImage} className="text-xs text-red-500 cursor-pointer">
                Remove
              </button>
            </div>
          )}

          <form
            onSubmit={sendMessage}
            className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
          >
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500 cursor-pointer"
              aria-label="Attach image for Gemini Vision"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask Gemini AI anything or attach an image..."
              className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </form>
        </div>

        {/* WhatsApp AI Rules */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-4">
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              WhatsApp AI Behavior
            </h2>

            <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  DM Auto-Reply
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Reply automatically to non-command messages with Gemini
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onUpdateSettings({ geminiAutoReply: !whatsapp.geminiAutoReply })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap ${
                  whatsapp.geminiAutoReply
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {whatsapp.geminiAutoReply ? 'Active' : 'Off'}
              </button>
            </div>

            <div>
              <label htmlFor="ai-persona" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Bot System Persona
              </label>
              <textarea
                id="ai-persona"
                rows={4}
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => void onUpdateSettings({ geminiSystemPrompt: persona })}
                className="mt-2.5 w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Persona
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-3">
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Suggested AI Commands (Tap to Fill)
            </h2>
            <div className="flex flex-col gap-2 text-xs text-slate-600 dark:text-slate-300">
              <button
                type="button"
                onClick={() => setPrompt('Explain how Render keep-alive works in 3 bullets')}
                className="text-left px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 hover:bg-emerald-500/10 border border-slate-200 dark:border-slate-800 cursor-pointer transition-colors"
              >
                <code className="font-mono text-emerald-600 dark:text-emerald-400">{whatsapp.prefix}gemini &lt;prompt&gt;</code> — Ask any question in chat
              </button>
              <button
                type="button"
                onClick={() => setPrompt('Write a short welcome message for our WhatsApp group')}
                className="text-left px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 hover:bg-emerald-500/10 border border-slate-200 dark:border-slate-800 cursor-pointer transition-colors"
              >
                <code className="font-mono text-emerald-600 dark:text-emerald-400">{whatsapp.prefix}ai &lt;prompt&gt;</code> — Quick alias for Gemini
              </button>
              <button
                type="button"
                onClick={() => setPrompt('Translate "Welcome to WASBOT.io" to Spanish, French, and Yoruba')}
                className="text-left px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 hover:bg-emerald-500/10 border border-slate-200 dark:border-slate-800 cursor-pointer transition-colors"
              >
                <code className="font-mono text-emerald-600 dark:text-emerald-400">{whatsapp.prefix}trt &lt;lang&gt; &lt;text&gt;</code> — Instant translation
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
