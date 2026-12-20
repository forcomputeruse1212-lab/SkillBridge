/**
 * Authentication module supporting Google Sign-In (signInWithPopup)
 * and Email/Password authentication with friendly error mapping.
 */

import {
  getFirebaseServices,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from './firebase.js';

export function formatAuthError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Please allow popups for this site and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console. Use Google Sign-In or enable Email/Password under Authentication → Sign-in method.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email address. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Console → Authentication → Settings → Authorized domains.';
    default:
      return error?.message || 'Authentication failed. Please try again.';
  }
}

export function subscribeAuth(callback) {
  const { auth, isConfigured } = getFirebaseServices();
  if (!isConfigured || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function loginWithGoogle() {
  const { auth, googleProvider, isConfigured } = getFirebaseServices();
  if (!isConfigured || !auth || !googleProvider) {
    throw new Error('Firebase is not configured yet. Update config.js with your Firebase project values.');
  }
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function loginWithEmail(email, password) {
  const { auth, isConfigured } = getFirebaseServices();
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Update config.js with your Firebase project values.');
  }
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function registerWithEmail(email, password, displayName) {
  const { auth, isConfigured } = getFirebaseServices();
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Update config.js with your Firebase project values.');
  }
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName) {
    await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 100) });
  }
  try {
    await sendEmailVerification(cred.user);
  } catch (err) {
    console.warn('Could not send verification email:', err);
  }
  return cred.user;
}

export async function resendVerificationEmail() {
  const { auth } = getFirebaseServices();
  if (!auth?.currentUser) return false;
  await sendEmailVerification(auth.currentUser);
  return true;
}

export async function requestPasswordReset(email) {
  const { auth, isConfigured } = getFirebaseServices();
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet.');
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser() {
  const { auth } = getFirebaseServices();
  if (!auth) return;
  await signOut(auth);
}
