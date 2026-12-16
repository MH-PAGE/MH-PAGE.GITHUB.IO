// =========================================================================
// הגדרות חיבור Firebase — MH-PAGE (MEIR HADAD בלבד)
// הדבק כאן את הפרטים מהפרויקט החדש שתיצור ב-Firebase Console
// =========================================================================

export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyCXNVaSa6mBNfeTmn6JAmzsFcmQFbBw-t4",
  authDomain: "mh-page.firebaseapp.com",
  projectId: "mh-page",
  storageBucket: "mh-page.firebasestorage.app",
  messagingSenderId: "879663601787",
  appId: "1:879663601787:web:4cbf73977925c89f8beade",
  measurementId: "G-D4J4K8FYWD"
};

export function getActiveFirebaseConfig() {
  try {
    const raw = localStorage.getItem("mh_page_firebase_cfg_v1");
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && saved.apiKey && saved.projectId) return saved;
    }
  } catch (_) {}
  return DEFAULT_FIREBASE_CONFIG;
}

export const firebaseConfig = getActiveFirebaseConfig();

// חייב להיות תואם לחוקי firestore.rules
export const ADMIN_EMAILS = [
  "meirhadad74@gmail.com",
  "meirhadad75@gmail.com"
];

export function isFirebaseConfigured() {
  const cfg = getActiveFirebaseConfig();
  return Boolean(
    cfg &&
    cfg.apiKey &&
    !cfg.apiKey.startsWith("PASTE_") &&
    cfg.projectId &&
    !cfg.projectId.startsWith("PASTE_")
  );
}

// Owner-controlled compatibility switch; leave off unless cloud publishers and rules are audited.
export const ALLOW_LEGACY_CMS_CODE = false;
