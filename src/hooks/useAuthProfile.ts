import { useCallback, useState } from 'react';
import type { UserPresenceStatus, UserProfile } from '../lib/types';
import { sanitizeDisplayName, VALIDATION } from '../lib/validation';

const GUEST_ID_KEY = 'openline-guest-id';
const GUEST_NAME_KEY = 'openline-guest-name';

function generateGuestId(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `g_${randomPart}`.slice(0, VALIDATION.ID_MAX);
}

function loadOrCreateGuestId(): string {
  try {
    const existing = localStorage.getItem(GUEST_ID_KEY);
    if (existing && VALIDATION.ID_PATTERN.test(existing)) {
      return existing;
    }
    const created = generateGuestId();
    localStorage.setItem(GUEST_ID_KEY, created);
    return created;
  } catch {
    return generateGuestId();
  }
}

function loadInitialProfile(): UserProfile | null {
  try {
    const savedName = localStorage.getItem(GUEST_NAME_KEY)?.trim();
    if (!savedName) return null;
    return {
      userId: loadOrCreateGuestId(),
      displayName: sanitizeDisplayName(savedName),
      photoURL: '',
      status: 'online',
      updatedAt: null,
    };
  } catch {
    return null;
  }
}

export function useAuthProfile() {
  const [profile, setProfile] = useState<UserProfile | null>(loadInitialProfile);
  const [authError, setAuthError] = useState<string | null>(null);

  const enterChat = useCallback((rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      setAuthError('Please enter a display name to join.');
      return false;
    }
    const displayName = sanitizeDisplayName(trimmed);
    const userId = loadOrCreateGuestId();
    try {
      localStorage.setItem(GUEST_ID_KEY, userId);
      localStorage.setItem(GUEST_NAME_KEY, displayName);
    } catch {
      // Proceed even if storage is restricted
    }
    setAuthError(null);
    setProfile({
      userId,
      displayName,
      photoURL: '',
      status: 'online',
      updatedAt: null,
    });
    return true;
  }, []);

  const updateDisplayName = useCallback(async (rawName: string) => {
    const displayName = sanitizeDisplayName(rawName);
    try {
      localStorage.setItem(GUEST_NAME_KEY, displayName);
    } catch {
      // Ignore storage errors
    }
    setProfile((prev) =>
      prev ? { ...prev, displayName } : null
    );
  }, []);

  const setPresenceStatus = useCallback(async (status: UserPresenceStatus) => {
    setProfile((prev) => (prev ? { ...prev, status } : null));
  }, []);

  const leaveChat = useCallback(async () => {
    try {
      localStorage.removeItem(GUEST_NAME_KEY);
    } catch {
      // Ignore storage errors
    }
    setProfile(null);
    setAuthError(null);
  }, []);

  return {
    profile,
    authReady: true,
    authError,
    enterChat,
    updateDisplayName,
    setPresenceStatus,
    leaveChat,
  };
}
