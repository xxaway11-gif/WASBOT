import React, { useRef, useState } from 'react';
import type { UserAccount } from '../types/wasbot';
import { GAMES_CATALOG } from '../../shared/gamesCatalog';
import { ArrowRight, Moon, Sun, UserCheck, UserPlus } from 'lucide-react';

interface HeroAuthPageProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: UserAccount, token: string) => void;
}

export const HeroAuthPage: React.FC<HeroAuthPageProps> = ({
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [suggestCreate, setSuggestCreate] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const focusInput = (mode?: 'login' | 'register') => {
    if (mode) {
      setAuthMode(mode);
      setErrorMsg(null);
      setSuggestCreate(false);
    }
    inputRef.current?.focus();
    inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const submitAuth = async (targetMode: 'login' | 'register') => {
    const clean = username.trim();
    if (!clean) {
      setErrorMsg('Please enter a username first.');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuggestCreate(false);

    try {
      const endpoint = targetMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: clean }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        error?: string;
        user?: UserAccount;
        token?: string;
      };

      if (!res.ok || !data.ok || !data.user || !data.token) {
        if (data.code === 'USER_NOT_FOUND') {
          setSuggestCreate(true);
        }
        setErrorMsg(data.error || 'Authentication failed.');
        return;
      }

      onAuthenticated(data.user, data.token);
    } catch {
      setErrorMsg('Unable to reach WASBOT.io server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const capabilities = [
    {
      num: '01',
      title: 'QR & Phone Pairing',
      description: 'Connect any WhatsApp account via instant QR scan, 8-digit phone code, or portable WASBOT session ID.',
    },
    {
      num: '02',
      title: 'Custom Command Studio',
      description: 'Create your own bot triggers with static replies or Gemini AI prompts from the web panel or WhatsApp.',
    },
    {
      num: '03',
      title: `${GAMES_CATALOG.length} 3D & Multiplayer Games`,
      description: 'Launch interactive 3D browser games and unlimited-player WhatsApp lobbies with 40-second .enter joins.',
    },
    {
      num: '04',
      title: 'Render Anti-Sleep Guard',
      description: 'Built-in keep-alive heartbeat keeps free-tier Render services responsive around the clock in minimal storage.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-950/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-display font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            WASBOT.io
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              Capabilities
            </a>
            <a href="#games-preview" className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              3D Arcade
            </a>
            <a href="#commands-preview" className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              Custom Commands
            </a>
            <button
              type="button"
              onClick={() => focusInput('register')}
              className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap cursor-pointer"
            >
              Create User
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => focusInput('login')}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Login
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section with Inline Username Auth Gate */}
      <main id="top" className="flex-1">
        <section className="max-w-[1280px] mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left Column: Copy + Username Auth Form */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-8">
              <div className="flex flex-col gap-4">
                <span className="text-xs font-medium tracking-wide uppercase text-emerald-600 dark:text-emerald-400">
                  Lightweight Levanter-Compatible Platform
                </span>
                <h1 className="text-4xl sm:text-5xl font-display font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
                  Control WhatsApp bots, 3D games, and custom commands from one hub.
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                  Enter your username to access the control console, pair your WhatsApp device, add custom bot triggers, and host unlimited multiplayer lobbies.
                </p>
              </div>

              {/* Username Login / Create User Panel */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setErrorMsg(null);
                        setSuggestCreate(false);
                      }}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        authMode === 'login'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Login
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setErrorMsg(null);
                        setSuggestCreate(false);
                      }}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        authMode === 'register'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Create User
                    </button>
                  </div>

                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {authMode === 'login' ? 'Returning member' : 'New workspace profile'}
                  </span>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitAuth(authMode);
                  }}
                  className="flex flex-col sm:flex-row gap-3"
                >
                  <label htmlFor="wasbot-username" className="sr-only">
                    Username
                  </label>
                  <input
                    id="wasbot-username"
                    ref={inputRef}
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder={
                      authMode === 'login'
                        ? 'Enter your username...'
                        : 'Choose a username (e.g. Alex)...'
                    }
                    autoComplete="username"
                    maxLength={24}
                    className="flex-1 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>
                      {busy
                        ? 'Signing in...'
                        : authMode === 'login'
                        ? 'Login'
                        : 'Create User'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                {errorMsg && (
                  <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
                    <span>{errorMsg}</span>
                    {suggestCreate && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('register');
                          void submitAuth('register');
                        }}
                        className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Create &amp; Enter as {username.trim()}
                      </button>
                    )}
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {authMode === 'login'
                      ? 'New to WASBOT.io? Switch to Create User to register your username.'
                      : 'Usernames support 2–24 characters (letters, numbers, spaces, dots, hyphens).'}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Column: Hero Artwork */}
            <div className="lg:col-span-6 relative min-h-[340px] lg:min-h-[460px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/wasbot_hero_hub_1797326182331.jpg"
                  alt="WASBOT.io messaging and 3D arcade server hub"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-950" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-8 flex flex-col gap-2 text-white">
                <div className="text-xs font-medium text-emerald-400">
                  Live Multi-Device Runtime
                </div>
                <p className="text-lg sm:text-xl font-display font-semibold leading-snug max-w-md">
                  WhatsApp QR &amp; phone linking, Gemini AI tools, anti-delete vault, and 3D multiplayer games in a compact Node server.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Proof Strip */}
        <section id="games-preview" className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
          <div className="max-w-[1280px] mx-auto px-6 py-8 grid grid-cols-2 lg:grid-cols-4 gap-6 tabular-nums">
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
                1,046+
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Built-in &amp; Levanter bot commands
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
                {GAMES_CATALOG.length}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Playable 3D &amp; WhatsApp chat games
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
                40s Join
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Unlimited multiplayer via .enter
              </div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
                Every 9m
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Render Free Plan anti-sleep ping
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section id="capabilities" className="max-w-[1280px] mx-auto px-6 py-14">
          <div id="commands-preview" className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-slate-900 dark:text-white">
                Everything included once you log in
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                Sign in with any username or create a profile above to open your full bot and arcade workspace.
              </p>
            </div>
            <button
              type="button"
              onClick={() => focusInput('register')}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
            >
              Create New User
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {capabilities.map((cap) => (
              <div
                key={cap.num}
                className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-3"
              >
                <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {cap.num}
                </span>
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  {cap.title}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {cap.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-5 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>WASBOT.io · Lightweight WhatsApp Bot &amp; 3D Arcade</span>
          <div className="flex items-center gap-4">
            <span>Render Free Plan Keep-Alive Ready</span>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
