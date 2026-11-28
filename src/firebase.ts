import { initializeApp, getApps, getApp } from "firebase/app";
import { getAnalytics, isSupported, type Analytics } from "firebase/analytics";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { doc, getDocFromServer, getFirestore } from "firebase/firestore";

export const BOOTSTRAPPED_ADMIN_EMAIL = "kanascnyt@gmail.com";

export const OperationType = {
  GET: "get",
  LIST: "list",
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  WRITE: "write",
} as const;

export type OperationType = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    providerIds: string[];
  };
}

const firebaseConfig = {
  apiKey: "AIzaSyDHFNRcKL9iuuE6IL8NLJ1FkH9m51jxoXM",
  authDomain: "kadro-kur-oyna.firebaseapp.com",
  projectId: "kadro-kur-oyna",
  storageBucket: "kadro-kur-oyna.firebasestorage.app",
  messagingSenderId: "55973257721",
  appId: "1:55973257721:web:37286f7c89dc9835785d28",
  measurementId: "G-4TR5LBDLED"
};

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export let analytics: Analytics | null = null;
if (typeof window !== "undefined") {
  isSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      // Analytics is optional in restricted environments
    });
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null = null
): never {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      providerIds: currentUser
        ? currentUser.providerData.map((p) => p.providerId)
        : [],
    },
  };

  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function verifyFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, "platformSettings", "billing"));
    return true;
  } catch {
    return false;
  }
}

export async function testConnection(): Promise<boolean> {
  return verifyFirestoreConnection();
}

export default app;
