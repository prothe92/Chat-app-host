import { useCallback, useState } from 'react';
import type { UserPresenceStatus, UserProfile } from '../lib/types';
import { generateLocalId, sanitizeDisplayName, VALIDATION } from '../lib/validation';

const TAB_PEER_ID_KEY = 'openline-tab-peer-id';
const SAVED_NAME_KEY = 'openline-display-name';

function getOrCreateTabPeerId(): string {
  try {
    const existing = sessionStorage.getItem(TAB_PEER_ID_KEY);
    if (existing && VALIDATION.ID_PATTERN.test(existing)) {
      return existing;
    }
    const created = generateLocalId('peer');
    sessionStorage.setItem(TAB_PEER_ID_KEY, created);
    return created;
  } catch {
    return generateLocalId('peer');
  }
}

export function useAuthProfile() {
  const [suggestedName] = useState<string>(() => {
    try {
      return localStorage.getItem(SAVED_NAME_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const enterChat = useCallback((rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      setAuthError('Please enter a display name to continue.');
      return false;
    }
    const displayName = sanitizeDisplayName(trimmed);
    const userId = getOrCreateTabPeerId();
    try {
      localStorage.setItem(SAVED_NAME_KEY, displayName);
    } catch {
      // Proceed even if storage is unavailable
    }
    setAuthError(null);
    setProfile({
      userId,
      displayName,
      status: 'online',
    });
    return true;
  }, []);

  const updateDisplayName = useCallback(async (rawName: string) => {
    const displayName = sanitizeDisplayName(rawName);
    try {
      localStorage.setItem(SAVED_NAME_KEY, displayName);
    } catch {
      // Ignore storage errors
    }
    setProfile((prev) => (prev ? { ...prev, displayName } : null));
  }, []);

  const setPresenceStatus = useCallback(async (status: UserPresenceStatus) => {
    setProfile((prev) => (prev ? { ...prev, status } : null));
  }, []);

  const leaveChat = useCallback(async () => {
    setProfile(null);
    setAuthError(null);
  }, []);

  return {
    suggestedName,
    profile,
    authError,
    enterChat,
    updateDisplayName,
    setPresenceStatus,
    leaveChat,
  };
}
