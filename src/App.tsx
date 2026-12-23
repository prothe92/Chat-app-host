/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AuthLanding } from './components/AuthLanding';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useAuthProfile } from './hooks/useAuthProfile';

function getInitialDarkMode(): boolean {
  try {
    const saved = localStorage.getItem('openline-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function OpenlineApp() {
  const [darkMode, setDarkMode] = useState<boolean>(getInitialDarkMode);
  const {
    user,
    profile,
    authReady,
    authError,
    isSigningIn,
    signInWithGoogle,
    signOutUser,
    updateDisplayName,
    setPresenceStatus,
  } = useAuthProfile();

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('openline-theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
  }, [darkMode]);

  if (!authReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400">
        <div className="flex flex-col items-center gap-3">
          <div className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Openline
          </div>
          <div className="w-24 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div className="h-full w-1/2 rounded-full bg-blue-600 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    return (
      <AuthLanding
        isSigningIn={isSigningIn}
        authError={authError}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onSignIn={() => void signInWithGoogle()}
      />
    );
  }

  return (
    <ChatWorkspace
      profile={profile}
      authReady={authReady}
      emailVerified={Boolean(user.emailVerified)}
      darkMode={darkMode}
      onToggleTheme={() => setDarkMode((d) => !d)}
      onUpdateDisplayName={updateDisplayName}
      onPresenceChange={setPresenceStatus}
      onSignOut={signOutUser}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <OpenlineApp />
    </ErrorBoundary>
  );
}
