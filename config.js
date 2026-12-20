/**
 * SkillBridge – Central Configuration
 * ============================================================
 * Paste your own Firebase, Google Sheet, and Apps Script values
 * below when deploying independently (GitHub Pages, Firebase
 * Hosting, Netlify, or any static web server).
 *
 * When hosted in this workspace preview, SkillBridge will
 * automatically load the provisioned Firebase config from
 * /firebase-applet-config.json if FIREBASE_CONFIG.apiKey still
 * holds the placeholder string below.
 *
 * Never commit real production secrets to public repositories.
 * Note: SHEET_SECRET is sent from the browser as a lightweight
 * shared token for a Google Apps Script endpoint—always validate
 * payloads and keep sensitive write access protected in Apps Script.
 */

export const FIREBASE_CONFIG = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
  appId: 'YOUR_APP_ID',
  measurementId: '',
  // Optional: set to a named Firestore database ID if not using '(default)'
  firestoreDatabaseId: '',
};

/**
 * Link to the Google Sheet where student records & exports are stored
 * (shown in the Admin console and Privacy notice).
 * Example: 'https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit'
 */
export const GOOGLE_SHEET_URL = 'YOUR_GOOGLE_SHEET_URL';

/**
 * Deployed Google Apps Script Web App URL (doPost endpoint)
 * See README.md for the ready-to-paste Apps Script source code.
 * Example: 'https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec'
 */
export const GOOGLE_SCRIPT_URL = 'YOUR_GOOGLE_SCRIPT_URL';

/**
 * Lightweight shared token checked by your Google Apps Script doPost().
 * Replace with a custom string matching Script Properties in Apps Script.
 */
export const SHEET_SECRET = 'YOUR_SHEET_SECRET';

/**
 * Optional email list displayed in Admin guidance notes only.
 * Actual admin authorization is enforced strictly inside firestore.rules
 * and the /admins Firestore collection.
 */
export const APP_CONFIG = {
  appName: 'SkillBridge',
  tagline: 'Internship Skill-Gap Platform',
  sheetSyncTimeoutMs: 12000,
  themeStorageKey: 'skillbridge_theme',
  selectedInternshipStorageKey: 'skillbridge_selected_internship',
};

function isPlaceholder(value) {
  return (
    !value ||
    typeof value !== 'string' ||
    value.startsWith('YOUR_') ||
    value.trim() === ''
  );
}

/**
 * Resolves the effective Firebase configuration.
 * Uses FIREBASE_CONFIG when customized by the user; otherwise attempts
 * to load /firebase-applet-config.json served by the preview runtime.
 */
export async function resolveFirebaseConfig() {
  if (!isPlaceholder(FIREBASE_CONFIG.apiKey) && !isPlaceholder(FIREBASE_CONFIG.projectId)) {
    return { ...FIREBASE_CONFIG, source: 'config.js' };
  }

  try {
    const res = await fetch('./firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) {
      return { ...FIREBASE_CONFIG, source: 'placeholder' };
    }
    const runtimeCfg = await res.json();
    if (runtimeCfg && runtimeCfg.apiKey && runtimeCfg.projectId) {
      return {
        apiKey: runtimeCfg.apiKey,
        authDomain: runtimeCfg.authDomain || '',
        projectId: runtimeCfg.projectId,
        storageBucket: runtimeCfg.storageBucket || '',
        messagingSenderId: runtimeCfg.messagingSenderId || '',
        appId: runtimeCfg.appId || '',
        measurementId: runtimeCfg.measurementId || '',
        firestoreDatabaseId: runtimeCfg.firestoreDatabaseId || '',
        source: 'runtime',
      };
    }
  } catch {
    // Graceful fallback when running standalone before config.js is filled in
  }

  return { ...FIREBASE_CONFIG, source: 'placeholder' };
}

export function isSheetsConfigured() {
  return !isPlaceholder(GOOGLE_SCRIPT_URL) && GOOGLE_SCRIPT_URL.startsWith('https://');
}

export function hasSheetViewUrl() {
  return !isPlaceholder(GOOGLE_SHEET_URL) && GOOGLE_SHEET_URL.startsWith('https://');
}

export function hasSheetSecret() {
  return !isPlaceholder(SHEET_SECRET);
}
