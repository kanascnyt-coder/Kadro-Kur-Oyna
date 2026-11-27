import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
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
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase';
import type { PlayerCardPreset, UserProfile } from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  dbConnected: boolean;
  isAdmin: boolean;
  isVerified: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  updateUserProfile: (name: string, photoData: string) => Promise<void>;
  saveCardPreset: (card: PlayerCardPreset) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dbConnected, setDbConnected] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const loadUserProfile = useCallback(async (firebaseUser: User) => {
    const verified = firebaseUser.emailVerified;
    let adminFlag = false;

    if (verified) {
      if (firebaseUser.email === BOOTSTRAPPED_ADMIN_EMAIL) {
        adminFlag = true;
      } else {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
          adminFlag = adminSnap.exists();
        } catch {
          adminFlag = false;
        }
      }
    }
    setIsAdmin(adminFlag);

    let privateData: Partial<UserProfile> = {};
    let publicData: Partial<UserProfile> = {};

    try {
      const privSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (privSnap.exists()) {
        privateData = privSnap.data() as Partial<UserProfile>;
      }
    } catch {
      // ignore if not created yet
    }

    try {
      const pubSnap = await getDoc(doc(db, 'publicProfiles', firebaseUser.uid));
      if (pubSnap.exists()) {
        publicData = pubSnap.data() as Partial<UserProfile>;
      }
    } catch {
      // ignore
    }

    const fallbackName =
      privateData.name ||
      publicData.name ||
      firebaseUser.displayName ||
      (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Oyuncu');

    const resolvedProfile: UserProfile = {
      uid: firebaseUser.uid,
      name: fallbackName,
      email: firebaseUser.email || privateData.email || '',
      photoData: privateData.photoData || publicData.photoData || '',
      role: adminFlag ? 'admin' : 'user',
      savedCard: publicData.savedCard || null,
      createdAt: privateData.createdAt || Date.now(),
    };
    setProfile(resolvedProfile);

    if (verified) {
      try {
        const privRef = doc(db, 'users', firebaseUser.uid);
        const privExists = await getDoc(privRef);
        if (!privExists.exists()) {
          await setDoc(privRef, {
            uid: firebaseUser.uid,
            name: fallbackName.slice(0, 60),
            email: (firebaseUser.email || 'user@kadrokur.app').slice(0, 160),
            photoData: '',
            role: 'user',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        const pubRef = doc(db, 'publicProfiles', firebaseUser.uid);
        const pubExists = await getDoc(pubRef);
        if (!pubExists.exists()) {
          await setDoc(pubRef, {
            uid: firebaseUser.uid,
            name: fallbackName.slice(0, 60),
            photoData: '',
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // non-blocking bootstrap
      }
    }
  }, []);

  useEffect(() => {
    setPersistence(auth, browserLocalPersistence).catch(() => {});
    testConnection().then((ok) => setDbConnected(ok));

    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        await loadUserProfile(u);
      } else {
        setProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });

    return () => unsub();
  }, [loadUserProfile]);

  const loginWithGoogle = async () => {
    const res = await signInWithPopup(auth, googleProvider);
    await loadUserProfile(res.user);
  };

  const loginWithEmail = async (email: string, password: string) => {
    const res = await signInWithEmailAndPassword(auth, email, password);
    await loadUserProfile(res.user);
  };

  const registerWithEmail = async (name: string, email: string, password: string) => {
    const res = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(res.user, { displayName: name }).catch(() => {});
    await sendEmailVerification(res.user).catch(() => {});
    await loadUserProfile(res.user);
  };

  const sendResetEmail = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  };

  const resendVerification = async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  };

  const refreshAuthUser = async () => {
    if (!auth.currentUser) return;
    await reload(auth.currentUser);
    setUser({ ...auth.currentUser });
    await loadUserProfile(auth.currentUser);
  };

  const updateUserProfile = async (name: string, photoData: string) => {
    if (!auth.currentUser) throw new Error('Oturum açmalısınız.');
    const uid = auth.currentUser.uid;
    const cleanName = name.trim().slice(0, 60);
    if (!cleanName) throw new Error('Kullanıcı adı boş olamaz.');

    try {
      await updateDoc(doc(db, 'users', uid), {
        name: cleanName,
        photoData: photoData || '',
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'publicProfiles', uid),
        {
          uid,
          name: cleanName,
          photoData: photoData || '',
          ...(profile?.savedCard ? { savedCard: profile.savedCard } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});
      setProfile((prev) =>
        prev ? { ...prev, name: cleanName, photoData: photoData || '' } : prev
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  };

  const saveCardPreset = async (card: PlayerCardPreset) => {
    if (!auth.currentUser) throw new Error('Kartı kaydetmek için giriş yapmalısınız.');
    const uid = auth.currentUser.uid;
    try {
      await setDoc(
        doc(db, 'publicProfiles', uid),
        {
          uid,
          name: profile?.name || card.name,
          photoData: profile?.photoData || '',
          savedCard: card,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await setDoc(
        doc(db, 'userRosters', uid),
        {
          uid,
          card,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setProfile((prev) => (prev ? { ...prev, savedCard: card } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `userRosters/${uid}`);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        dbConnected,
        isAdmin,
        isVerified: Boolean(user?.emailVerified),
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        sendResetEmail,
        resendVerification,
        refreshAuthUser,
        updateUserProfile,
        saveCardPreset,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
