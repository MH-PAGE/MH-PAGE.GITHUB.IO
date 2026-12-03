// =========================================================================
// הגדרות חיבור Firebase — MH-PAGE (MEIR HADAD בלבד)
// הדבק כאן את הפרטים מהפרויקט החדש שתיצור ב-Firebase Console
// =========================================================================

export const firebaseConfig = {
  apiKey: "PASTE_YOUR_API_KEY_HERE",
  authDomain: "PASTE_YOUR_PROJECT.firebaseapp.com",
  projectId: "PASTE_YOUR_PROJECT_ID",
  storageBucket: "PASTE_YOUR_PROJECT.firebasestorage.app",
  messagingSenderId: "PASTE_YOUR_SENDER_ID",
  appId: "PASTE_YOUR_APP_ID"
};

// חייב להיות תואם לחוקי firestore.rules
export const ADMIN_EMAILS = [
  "meirhadad74@gmail.com",
  "meirhadad75@gmail.com"
];

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("PASTE_") &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.startsWith("PASTE_")
  );
}