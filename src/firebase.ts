import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signOut,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Enable real IndexedDB persistent cache across tabs + long polling for proxy compatibility
export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
    experimentalForceLongPolling: true,
  },
  firebaseConfig.firestoreDatabaseId
);

export const auth = getAuth(app);

// Single startup connection check (avoids duplicate calls inside components)
let connectionCheckStarted = false;
export async function testConnection(retries = 2): Promise<boolean> {
  if (connectionCheckStarted) return true;
  connectionCheckStarted = true;

  for (let i = 0; i < retries; i++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('firestore-connection-status', { detail: { online: true } })
        );
      }
      return true;
    } catch (error) {
      if (i === retries - 1) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('firestore-connection-status', {
              detail: {
                online: false,
                error: error instanceof Error ? error.message : String(error),
              },
            })
          );
        }
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  return false;
}

export { signOut, onAuthStateChanged, signInAnonymously, signInWithPopup, GoogleAuthProvider };
