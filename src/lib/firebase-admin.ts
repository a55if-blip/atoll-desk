import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { resolveFirebaseProjectId } from './firebase-config.ts';

if (!getApps().length) {
  initializeApp({
    projectId: resolveFirebaseProjectId(process.env),
  });
}

export const adminAuth = getAuth();
