import { AlertCircle, Globe, Headphones, MessageSquare, Moon, Sun } from 'lucide-react';

interface AuthLandingProps {
  isSigningIn: boolean;
  authError: string | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSignIn: () => void;
}

export function AuthLanding({
  isSigningIn,
  authError,
  darkMode,
  onToggleTheme,
  onSignIn,
}: AuthLandingProps) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Three-zone top bar */}
      <header className="w-full max-w-6xl mx-auto flex items-center justify-between gap-8 px-6 py-5 border-b border-slate-200/80 dark:border-slate-800/80">
        <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap shrink-0">
          Openline
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          <a href="#voice" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
            Voice Rooms
          </a>
          <a href="#text" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
            Public Chat
          </a>
          <a href="#static" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
            Static Hosting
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
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSigningIn ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-16 md:py-24 flex flex-col justify-center gap-16">
        <div className="max-w-2xl space-y-6">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Public messaging · Direct WebRTC voice · Static HTML ready
          </p>
          <h1
            className="font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08]"
            style={{ fontSize: 'clamp(2.25rem, 4.5vw, 3.5rem)', textWrap: 'balance' }}
          >
            Talk and type together from any static host.
          </h1>
          <p className="text-base md:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
            Openline pairs real-time public text channels with direct peer-to-peer WebRTC microphone voice rooms—compiled into plain static HTML, CSS, and JavaScript with no custom backend server to run.
          </p>

          {authError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300 max-w-lg">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSigningIn ? 'Opening Google Sign-In…' : 'Continue with Google'}
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Only your chosen display name is shown in public rooms.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-10 border-t border-slate-200 dark:border-slate-800">
          <div id="voice" className="space-y-2.5">
            <Headphones className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Peer-to-peer VoIP voice
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Streams microphone audio directly between browsers over WebRTC with echo cancellation, mute, deafen, push-to-talk, and per-speaker volume controls.
            </p>
          </div>

          <div id="text" className="space-y-2.5">
            <MessageSquare className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Real-time public channels
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Switch or create public rooms instantly with shareable hash URLs, live message sync, reply quotes, code blocks, and edit or delete support for your posts.
            </p>
          </div>

          <div id="static" className="space-y-2.5">
            <Globe className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Built for static hosting
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Relative asset paths and hash routing let you drop the built output straight onto GitHub Pages, Netlify, Cloudflare Pages, or any object store.
            </p>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-6 py-6 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
        <span>Openline</span>
        <span>WebRTC peer audio · Relative static build</span>
      </footer>
    </div>
  );
}
