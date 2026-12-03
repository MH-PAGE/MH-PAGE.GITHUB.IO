// =========================================================================
// הגדרות חיבור Firebase — MH-PAGE (MEIR HADAD בלבד)
// הדבק כאן את הפרטים מהפרויקט החדש שתיצור ב-Firebase Console
// =========================================================================

export const firebaseConfig = {
  apiKey: "AIzaSyCXNVaSa6mBNfeTmn6JAmzsFcmQFbBw-t4",
  authDomain: "mh-page.firebaseapp.com",
  projectId: "mh-page",
  storageBucket: "mh-page.firebasestorage.app",
  messagingSenderId: "879663601787",
  appId: "1:879663601787:web:4cbf73977925c89f8beade",
  measurementId: "G-D4J4K8FYWD"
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
