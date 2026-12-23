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
    suggestedName,
    profile,
    authError,
    enterChat,
    updateDisplayName,
    setPresenceStatus,
    leaveChat,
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

  if (!profile) {
    return (
      <AuthLanding
        initialName={suggestedName}
        authError={authError}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onJoin={enterChat}
      />
    );
  }

  return (
    <ChatWorkspace
      profile={profile}
      darkMode={darkMode}
      onToggleTheme={() => setDarkMode((d) => !d)}
      onUpdateDisplayName={updateDisplayName}
      onPresenceChange={setPresenceStatus}
      onLeaveChat={leaveChat}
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
