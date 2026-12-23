import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  HardDrive,
  Headphones,
  Link2,
  Moon,
  Sun,
} from 'lucide-react';
import { VALIDATION } from '../lib/validation';

interface AuthLandingProps {
  initialName: string;
  authError: string | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onJoin: (name: string) => boolean;
}

export function AuthLanding({
  initialName,
  authError,
  darkMode,
  onToggleTheme,
  onJoin,
}: AuthLandingProps) {
  const [name, setName] = useState(initialName);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onJoin(name);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Three-zone top bar */}
      <header className="w-full max-w-6xl mx-auto flex items-center justify-between gap-8 px-6 py-5 border-b border-slate-200/80 dark:border-slate-800/80">
        <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap shrink-0">
          Openline
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          <a
            href="#voice"
            className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Voice
          </a>
          <a
            href="#pairing"
            className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Direct Pairing
          </a>
          <a
            href="#self-contained"
            className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Self-Contained
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <a
            href="#join-name-input"
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            Open chat
          </a>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-16 md:py-24 flex flex-col justify-center gap-16">
        <div className="max-w-2xl space-y-6">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Self-contained HTML · No external services · Direct WebRTC voice
          </p>
          <h1
            className="font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08]"
            style={{ fontSize: 'clamp(2.25rem, 4.5vw, 3.5rem)', textWrap: 'balance' }}
          >
            Type a name and talk straight from one HTML file.
          </h1>
          <p className="text-base md:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
            Openline runs entirely by itself in your browser—no accounts, no external databases, and no login servers. Messages and voice sync live across open tabs and directly between devices using copy-paste WebRTC invite codes.
          </p>

          <form onSubmit={handleSubmit} className="pt-2 space-y-3 max-w-md">
            <label
              htmlFor="join-name-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Your display name
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="join-name-input"
                type="text"
                value={name}
                maxLength={VALIDATION.DISPLAY_NAME_MAX}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Alex"
                autoFocus
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={!name.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Continue
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
            {authError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stored locally on this device only. Nothing is sent to third-party servers.
            </p>
          </form>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-10 border-t border-slate-200 dark:border-slate-800">
          <div id="voice" className="space-y-2.5">
            <Headphones className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Live WebRTC voice
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Talk directly with your microphone using mute, deafen, push-to-talk (hold Space), speaking indicators, input device selection, and per-speaker volume.
            </p>
          </div>

          <div id="pairing" className="space-y-2.5">
            <Link2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Serverless peer pairing
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Multiple tabs sync automatically via BroadcastChannel. To talk with another device, exchange a compact WebRTC Offer and Answer code inside Connect Peer.
            </p>
          </div>

          <div id="self-contained" className="space-y-2.5">
            <HardDrive className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Zero external ties
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              No Firebase, no external fonts, no OAuth popups, and no API keys. History lives in browser storage with one-click JSON export and import.
            </p>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-6 py-6 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
        <span>Openline</span>
        <span>100% self-contained single HTML file</span>
      </footer>
    </div>
  );
}
