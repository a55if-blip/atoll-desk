import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authError: string | null;
  driveAccessToken: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  getDriveAccessToken: () => string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  // In-memory only (never persisted to localStorage or sessionStorage)
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const driveTokenRef = useRef<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setLoading(false);
      if (nextUser) {
        try {
          const token = await nextUser.getIdToken();
          await fetch('/api/me', {
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch {
          // Silently handled; protected requests re-verify token on demand
        }
      } else {
        driveTokenRef.current = null;
        setDriveAccessToken(null);
      }
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        driveTokenRef.current = credential.accessToken;
        setDriveAccessToken(credential.accessToken);
      }
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(err?.message || 'Unable to sign in with Google.');
      }
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: any) {
      const code = String(err?.code || '');
      const messages: Record<string, string> = {
        'auth/invalid-credential': 'Email or password is incorrect.',
        'auth/user-not-found': 'No account was found for this email address.',
        'auth/wrong-password': 'Email or password is incorrect.',
        'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
        'auth/operation-not-allowed': 'Email and password sign-in is not enabled yet. Please contact the platform administrator.',
        'auth/invalid-email': 'Enter a valid email address.',
      };
      const message = messages[code] || err?.message || 'Unable to sign in with email.';
      setAuthError(message);
      throw new Error(message);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err: any) {
      const message = err?.code === 'auth/user-not-found'
        ? 'If an account exists for this email, a reset link will be sent.'
        : err?.message || 'Unable to send password reset email.';
      setAuthError(message);
      throw new Error(message);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    driveTokenRef.current = null;
    setDriveAccessToken(null);
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false) => {
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken(forceRefresh);
  }, []);

  const getDriveAccessToken = useCallback(() => driveTokenRef.current, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authError,
        driveAccessToken,
        signInWithGoogle,
        signInWithEmail,
        sendPasswordReset,
        signOutUser,
        getIdToken,
        getDriveAccessToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
