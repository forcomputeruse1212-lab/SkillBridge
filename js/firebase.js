/**
 * Firebase Modular SDK Loader (official gstatic CDN ESM imports)
 * Zero npm packages or build step required.
 */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  orderBy,
  serverTimestamp,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

import { resolveFirebaseConfig } from '../config.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let app = null;
let auth = null;
let db = null;
let googleProvider = null;
let isConfigured = false;
let configSource = 'placeholder';
let initPromise = null;

export function isFirebaseReady() {
  return isConfigured && app !== null && auth !== null && db !== null;
}

export function getFirebaseServices() {
  return { app, auth, db, googleProvider, isConfigured, configSource };
}

export function handleFirestoreError(error, operationType, path) {
  const currentUser = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid || null,
      email: currentUser?.email || null,
      emailVerified: Boolean(currentUser?.emailVerified),
      isAnonymous: Boolean(currentUser?.isAnonymous),
      tenantId: currentUser?.tenantId || null,
      providerInfo: (currentUser?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })),
    },
    operationType,
    path: path || null,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('client is offline')) {
      console.error('Please check your Firebase configuration: client appears offline.');
    }
    // Permission denied from server confirms live connectivity with default-deny rules
  }
}

export function initFirebase() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const cfg = await resolveFirebaseConfig();
    configSource = cfg.source;

    if (cfg.source === 'placeholder') {
      isConfigured = false;
      return getFirebaseServices();
    }

    try {
      app = getApps().length ? getApp() : initializeApp(cfg);
      auth = getAuth(app);
      db = cfg.firestoreDatabaseId
        ? getFirestore(app, cfg.firestoreDatabaseId)
        : getFirestore(app);
      googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      isConfigured = true;

      // Non-blocking startup connectivity check
      testConnection();
    } catch (err) {
      console.error('Failed to initialize Firebase:', err);
      isConfigured = false;
    }

    return getFirebaseServices();
  })();

  return initPromise;
}

export {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  orderBy,
  serverTimestamp,
  writeBatch,
};
