import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { UserPresenceStatus, UserProfile } from '../lib/types';
import { sanitizeDisplayName, sanitizePhotoUrl } from '../lib/validation';

export function useAuthProfile() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);

      if (!nextUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      const profilePath = `users/${nextUser.uid}`;
      try {
        const ref = doc(db, 'users', nextUser.uid);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setProfile({
            userId: nextUser.uid,
            displayName: sanitizeDisplayName(data.displayName),
            photoURL: sanitizePhotoUrl(data.photoURL),
            status: data.status ?? 'online',
            updatedAt: data.updatedAt ?? null,
          });
        } else {
          const initialName = sanitizeDisplayName(nextUser.displayName);
          const initialPhoto = sanitizePhotoUrl(nextUser.photoURL);
          if (nextUser.emailVerified) {
            await setDoc(ref, {
              userId: nextUser.uid,
              displayName: initialName,
              photoURL: initialPhoto,
              status: 'online' satisfies UserPresenceStatus,
              updatedAt: serverTimestamp(),
            });
          }
          setProfile({
            userId: nextUser.uid,
            displayName: initialName,
            photoURL: initialPhoto,
            status: 'online',
            updatedAt: null,
          });
        }
      } catch (error) {
        // Fallback to in-memory auth identity if profile bootstrap fails transiently
        console.warn('Could not load user profile:', error);
        setProfile({
          userId: nextUser.uid,
          displayName: sanitizeDisplayName(nextUser.displayName),
          photoURL: sanitizePhotoUrl(nextUser.photoURL),
          status: 'online',
          updatedAt: null,
        });
        if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(error, OperationType.GET, profilePath);
        }
      } finally {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups for this site and try again.');
      } else {
        setAuthError('Sign-in failed. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const updateDisplayName = useCallback(
    async (rawName: string) => {
      if (!user) return;
      const displayName = sanitizeDisplayName(rawName);
      const photoURL = sanitizePhotoUrl(profile?.photoURL ?? user.photoURL);
      const status: UserPresenceStatus = profile?.status ?? 'online';
      const path = `users/${user.uid}`;
      try {
        await setDoc(
          doc(db, 'users', user.uid),
          {
            userId: user.uid,
            displayName,
            photoURL,
            status,
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );
        setProfile((prev) => ({
          userId: user.uid,
          displayName,
          photoURL,
          status: prev?.status ?? 'online',
          updatedAt: prev?.updatedAt ?? null,
        }));
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, profile?.photoURL, profile?.status]
  );

  const setPresenceStatus = useCallback(
    async (status: UserPresenceStatus) => {
      if (!user || !user.emailVerified) return;
      const path = `users/${user.uid}`;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          status,
          updatedAt: serverTimestamp(),
        });
        setProfile((prev) => (prev ? { ...prev, status } : prev));
      } catch {
        // Non-fatal background presence update
      }
    },
    [user]
  );

  return {
    user,
    profile,
    authReady,
    authError,
    isSigningIn,
    signInWithGoogle,
    signOutUser,
    updateDisplayName,
    setPresenceStatus,
  };
}
