import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { resolveFirebaseClientConfig } from './firebase-config';

const firebaseEnv = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env;
const app = initializeApp(resolveFirebaseClientConfig(firebaseConfig, firebaseEnv));
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
