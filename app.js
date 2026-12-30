import { firebaseConfig, ADMIN_EMAILS, isFirebaseConfigured, getActiveFirebaseConfig, ALLOW_LEGACY_CMS_CODE, DEFAULT_FIREBASE_CONFIG } from "./firebase-config.js";
import { DEFAULT_SITE_CONFIG, DEFAULT_PROJECTS } from "./default-data.js";
import { initCloudBackup } from "./cloud-backup.js";

const $ = (id) => document.getElementById(id);

// Cloud is optional for public browsing, including when the SDK CDN fails.
let initializeApp, getAuth, signInWithPopup, signInWithRedirect, getRedirectResult,
  GoogleAuthProvider, signOut, onAuthStateChanged, initializeFirestore, getFirestore,
  memoryLocalCache, doc, getDoc, getDocs, setDoc, deleteDoc, collection, onSnapshot,
  query, orderBy, writeBatch, runTransaction, getDocFromServer, getDocsFromServer, serverTimestamp, Bytes;
let backupUi;
let firebaseStart;

const storage = {
  getItem(key) { try { return localStorage.getItem(key); } catch { return null; } },
  setItem(key, value) { try { localStorage.setItem(key, value); } catch {} },
  removeItem(key) { try { localStorage.removeItem(key); } catch {} }
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const scrollBehavior = () => reducedMotion.matches ? 'instant' : 'smooth';
const PACKAGED_ART = /^\.\/assets\/(project-(?:atlassub\.svg|substudio\.svg|mhlmp\.png|directors-cut\.png|tripmh\.jpg|hadad360\.png|sidduron\.png))$/;
const bundledImage = (src) => src.replace(PACKAGED_ART, './$1');

const CACHE_DB_NAME = "mh_page_fast_cache_v1";
const CACHE_STORE = "site_snapshot";
const AI_CFG_KEY = "mh_page_ai_cfg_v1";
const THEME_KEY = "mh_page_theme";
const LEGAL_ACK_KEY = "mh_page_legal_accepted_v1";
const ADMIN_KNOWN_KEY = "mh_page_admin_known_v1";
const AUTO_IMG_REGEX = /^(\d+)\.(jpe?g|png|webp|gif|bmp|avif|jfif|svg)$/i;
const PUBLIC_EMAIL = "meirhadad75@gmail.com";
const BLOCKED_PUBLIC_EMAIL = "meirhadad74@gmail.com";

function sanitizePublicEmail(email) {
  const clean = String(email || "").trim();
  if (!clean || clean.toLowerCase() === BLOCKED_PUBLIC_EMAIL) return PUBLIC_EMAIL;
  return clean;
}

function sanitizeConfigEmails(cfg) {
  if (!cfg || typeof cfg !== "object") return cfg;
  if (!cfg.profile || typeof cfg.profile !== "object") cfg.profile = {};
  cfg.profile.email = sanitizePublicEmail(cfg.profile.email);
  return cfg;
}

const resolvedImageCache = new Map();

function isLocalPlaceholderIcon(src = "") {
  const s = String(src || "").trim();
  if (!s) return true;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return u.origin === window.location.origin && /\/icon\.svg$/i.test(u.pathname);
    } catch { return false; }
  }
  return s === "./icon.svg" || s === "icon.svg" || s === "/icon.svg";
}

function getImageFallbackQueue(origSrc, liveUrl = "") {
  const queue = [];
  const add = (u) => {
    if (u && u !== origSrc && !queue.includes(u)) queue.push(u);
  };
  const s = String(origSrc || "").trim();
  if (/project-atlassub\.svg/i.test(s)) add("https://atlassub.github.io/icon.svg");
  if (/project-substudio\.svg/i.test(s)) add("https://meirsubstudio.github.io/icon.svg");
  if (/meirsubstudio\.github\.io\/icon\.svg/i.test(s)) add("./project-substudio.svg");
  if (s && !s.startsWith("data:image/")) {
    const fileName = s.split("/").pop().split("?")[0];
    if (s.includes("/assets/")) add(`./${fileName}`);
    else if (s.startsWith("./") && fileName && fileName !== "icon.svg") add(`./assets/${fileName}`);

    if (fileName && fileName !== "icon.svg" && !/^https?:\/\//i.test(s)) {
      const dotIdx = fileName.lastIndexOf(".");
      const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
      const altBases = [base];
      if (/hadad360/i.test(base)) altBases.push(base.replace(/hadad360/i, "hadad-360"));
      if (/hadad-360/i.test(base)) altBases.push(base.replace(/hadad-360/i, "hadad360"));
      if (/tripmh/i.test(base)) altBases.push("icon-512x512");

      ["png", "jpg", "jpeg", "webp", "svg"].forEach((ext) => {
        altBases.forEach((b) => {
          add(`./${b}.${ext}`);
          add(`./assets/${b}.${ext}`);
        });
      });
    }
  }

  const live = normalizeUrl(liveUrl || "");
  if (live && /^https?:\/\//i.test(live)) {
    try {
      const origin = new URL(live).origin;
      add(`${origin}/icon.svg`);
      add(`${origin}/icon.png`);
      add(`${origin}/icon.jpg`);
    } catch {}
  }

  return queue;
}

function getResolvedImgSrc(src) {
  const s = String(src || "./icon.svg").trim() || "./icon.svg";
  return resolvedImageCache.get(s) || bundledImage(s);
}

window.mhHandleImgLoad = (img) => {
  if (!img) return;
  const orig = img.dataset.origSrc || "";
  const loaded = img.getAttribute("src") || "";
  const isPlaceholder = isLocalPlaceholderIcon(loaded);
  img.classList.toggle("is-placeholder-logo", isPlaceholder);
  if (orig && loaded && !isPlaceholder) {
    resolvedImageCache.set(orig, loaded);
  }
};

window.mhHandleImgErr = (img) => {
  if (!img) return;
  const orig = img.dataset.origSrc || img.getAttribute("src") || "";
  if (!img.dataset.origSrc) img.dataset.origSrc = orig;

  let queue = [];
  if (img.dataset.fbQueue) {
    try { queue = JSON.parse(img.dataset.fbQueue); } catch { queue = []; }
  } else {
    queue = getImageFallbackQueue(orig, img.dataset.liveUrl || "");
    img.dataset.fbQueue = JSON.stringify(queue);
    img.dataset.fbIdx = "0";
  }

  const idx = Number(img.dataset.fbIdx || 0);
  if (idx < queue.length) {
    img.dataset.fbIdx = String(idx + 1);
    img.src = queue[idx];
    return;
  }

  img.onerror = null;
  img.removeAttribute("onerror");
  if (img.getAttribute("src") !== "./icon.svg") img.src = "./icon.svg";
  img.classList.add("is-placeholder-logo");
};

function setSmartImageSrc(imgEl, src, liveUrl = "") {
  if (!imgEl) return;
  const orig = String(src || "./icon.svg").trim() || "./icon.svg";
  const initial = getResolvedImgSrc(orig);
  imgEl.dataset.origSrc = orig;
  imgEl.dataset.liveUrl = liveUrl || "";
  delete imgEl.dataset.fbQueue;
  delete imgEl.dataset.fbIdx;
  imgEl.onload = () => window.mhHandleImgLoad(imgEl);
  imgEl.onerror = () => window.mhHandleImgErr(imgEl);
  imgEl.classList.toggle("is-placeholder-logo", isLocalPlaceholderIcon(initial));
  imgEl.src = initial;
}

const ICONS = {
  code: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
  gamepad: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="4"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15" cy="11" r="1"/><circle cx="17" cy="13" r="1"/></svg>',
  film: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/></svg>',
  cpu: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>',
  sparkles: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"/></svg>',
  compass: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
  layers: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>'
};

const DEFAULT_SECTIONS = {
  projectsEyebrow: "האפליקציות והאתרים שלי",
  projectsTitle: "פרויקטים שבניתי",
  projectsDesc: "גישה ישירה לכל האפליקציות, האתרים וכלי האוטומציה — לחצו לפתיחה מיידית או להגדלת צילום המסך.",
  interestsEyebrow: "עולמות תוכן",
  interestsTitle: "דברים שמעניינים אותי",
  interestsDesc: "התחומים שבהם אני יוצר, חוקר, מתנסה ומבלה את הזמן הפנוי שלי.",
  curatedEyebrow: "שווה להכיר",
  curatedTitle: "דברים מעניינים, כלים והמלצות",
  curatedDesc: "אוסף מתעדכן של אתרים שימושיים, תגליות טכנולוגיות, ציוד, מדיה והמלצות אישיות.",
  highlightsEyebrow: "מאחורי הקלעים",
  highlightsTitle: "הגישה והכלים שלי",
  highlightsDesc: "איך אני בונה את האפליקציות שלי, מה חשוב לי בחוויית המשתמש ומה נמצא על שולחן העבודה.",
  faqEyebrow: "טוב לדעת",
  faqTitle: "שאלות נפוצות",
  faqDesc: "כמה תשובות קצרות על האתר, הפרויקטים והאפליקציות שלי.",
  contactEyebrow: "שמרו על קשר",
  contactTitle: "דברו איתי",
  contactDesc: "יש לכם רעיון לפרויקט, המלצה מגניבה או פידבק על אחת האפליקציות? אשמח לשמוע.",
  contactCardTitle: "דרכי יצירת קשר וקישורים",
  contactCardDesc: "אפשר למצוא אותי בגיטהאב, לשלוח מייל ישיר או להשאיר הודעה כאן באתר.",
  formCardTitle: "השארת הודעה מהירה",
  formCardDesc: "ההודעה נשמרת ישירות בתיבה האישית שלי בענן (ואפשר גם לשלוח במייל)."
};

const state = {
  config: structuredClone(DEFAULT_SITE_CONFIG),
  projects: structuredClone(DEFAULT_PROJECTS),
  messages: [],
  user: null,
  isAdmin: false,
  activeProjectCategory: "הכל",
  activeCuratedCategory: "הכל",
  filteredProjects: [],
  lightboxItems: [],
  lightboxIndex: 0,
  unsubMessages: null,
  unsubAdminSecrets: null,
  draftConfig: null,
  draftProjects: null,
  cloudProjects: [],
  autoNumberedImages: [],
  heroSlides: [],
  heroSlideIndex: 0,
  heroTimer: null,
  heroPaused: false,
  liveEditMode: false,
  liveEditSession: null,
  liveSessionSnapshot: null,
  liveSessionDirty: false,
  clickTextEditEnabled: true,
  studioHasUnsaved: false,
  lastJsonRollback: null,
  lastCustomHtmlTop: null,
  lastCustomHtmlBottom: null,
  lastCustomJs: ""
};

const TRUST_CMS_CODE = ALLOW_LEGACY_CMS_CODE === true;
const IS_SAFE_MODE = new URLSearchParams(window.location.search).get("safemode") === "1";

function mergeCmsConfig(parsedCms = {}) {
  const baseCms = structuredClone(DEFAULT_SITE_CONFIG.cms || {});
  const src = (parsedCms && typeof parsedCms === "object") ? parsedCms : {};
  const mergedNav = {};
  Object.keys(baseCms.navLinks || {}).forEach((k) => {
    mergedNav[k] = { ...baseCms.navLinks[k], ...(src.navLinks?.[k] || {}) };
  });
  return {
    ...baseCms,
    ...src,
    allProjectCategoryLabel: String(src.allProjectCategoryLabel || baseCms.allProjectCategoryLabel || "הכל"),
    allCuratedCategoryLabel: String(src.allCuratedCategoryLabel || baseCms.allCuratedCategoryLabel || "הכל"),
    defaultAutoCategory: String(src.defaultAutoCategory || baseCms.defaultAutoCategory || "אפליקציות Web"),
    projectCategoryOrder: Array.isArray(src.projectCategoryOrder) ? src.projectCategoryOrder : (baseCms.projectCategoryOrder || []),
    curatedCategoryOrder: Array.isArray(src.curatedCategoryOrder) ? src.curatedCategoryOrder : (baseCms.curatedCategoryOrder || []),
    openAppBtnText: String(src.openAppBtnText || baseCms.openAppBtnText || "🚀 פתח אפליקציה"),
    openCuratedBtnText: String(src.openCuratedBtnText || baseCms.openCuratedBtnText || "🔗 פתח"),
    navOrder: Array.isArray(src.navOrder) ? src.navOrder.filter(k => Object.hasOwn(mergedNav, k)) : [],
    sectionOrder: Array.isArray(src.sectionOrder) ? src.sectionOrder.map(t => String(t)) : (baseCms.sectionOrder || []),
    contactTopics: (Array.isArray(src.contactTopics) && src.contactTopics.length ? src.contactTopics : (baseCms.contactTopics || [])).map(t => String(t)),
    announcement: { ...baseCms.announcement, ...(src.announcement || {}) },
    navLinks: mergedNav,
    visibility: { ...baseCms.visibility, ...(src.visibility || {}) },
    theme: { ...baseCms.theme, ...(src.theme || {}) },
    legal: { ...baseCms.legal, ...(src.legal || {}) },
    textOverrides: { ...(baseCms.textOverrides || {}), ...(src.textOverrides || {}) },
    customCode: { ...baseCms.customCode, ...(src.customCode || {}) }
  };
}

function mergeSiteConfig(raw = {}) {
  const base = structuredClone(DEFAULT_SITE_CONFIG);
  const src = (raw && typeof raw === "object") ? raw : {};
  return sanitizeConfigEmails({
    ...base,
    ...src,
    profile: { ...base.profile, ...(src.profile || {}) },
    hero: { ...base.hero, ...(src.hero || {}) },
    sections: { ...DEFAULT_SECTIONS, ...(src.sections || {}) },
    cms: mergeCmsConfig(src.cms)
  });
}

function ensureCms(targetCfg = state.config) {
  const merged = mergeCmsConfig(targetCfg.cms);
  // Merge in place: editors capture the cms object by reference, so replacing
  // state.draftConfig.cms here would silently orphan their later edits.
  if (targetCfg.cms && typeof targetCfg.cms === "object") {
    Object.keys(targetCfg.cms).forEach((k) => { delete targetCfg.cms[k]; });
    Object.assign(targetCfg.cms, merged);
  } else {
    targetCfg.cms = merged;
  }
  return targetCfg.cms;
}

let app = null;
let auth = null;
let db = null;
let deferredPwaPrompt = null;

// =========================================================================
// Fast IndexedDB Snapshot Cache
// =========================================================================
const fastCache = {
  open() {
    return new Promise((resolve) => {
      if (typeof indexedDB === "undefined") return resolve(null);
      try {
        const req = indexedDB.open(CACHE_DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(CACHE_STORE)) {
            req.result.createObjectStore(CACHE_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  },
  async get(key) {
    const idb = await this.open();
    if (!idb) return null;
    return new Promise((resolve) => {
      try {
        const tx = idb.transaction(CACHE_STORE, "readonly");
        const req = tx.objectStore(CACHE_STORE).get(key);
        req.onsuccess = () => { idb.close(); resolve(req.result || null); };
        req.onerror = () => { idb.close(); resolve(null); };
      } catch { idb.close(); resolve(null); }
    });
  },
  async set(key, value) {
    const idb = await this.open();
    if (!idb) return;
    return new Promise((resolve) => {
      try {
        const tx = idb.transaction(CACHE_STORE, "readwrite");
        tx.objectStore(CACHE_STORE).put(value, key);
        tx.oncomplete = () => { idb.close(); resolve(); };
        tx.onerror = () => { idb.close(); resolve(); };
      } catch { idb.close(); resolve(); }
    });
  }
};

// =========================================================================
// Utilities
// =========================================================================
function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeUrl(url = "") {
  const clean = String(url || "").trim();
  if (!clean) return "";
  if (/^(https?:\/\/|mailto:|#|\.\/)/i.test(clean)) return clean;
  return `https://${clean}`;
}

// AtlasSub and Meir SubStudio are both featured, in that order. Their
// canonical cards always win over duplicate cards arriving from Firestore
// or the fast cache, so neither site ever appears twice.
const ATLAS_PROJECT_ID = "proj-atlassub";
const SUBSTUDIO_PROJECT_ID = "proj-meir-substudio";
function isSupersededSubtitleProject(proj) {
  if (!proj || String(proj.id) === ATLAS_PROJECT_ID || String(proj.id) === SUBSTUDIO_PROJECT_ID) return false;
  let host = "";
  try { host = new URL(normalizeUrl(proj.liveUrl || "")).hostname.toLowerCase(); } catch {}
  if (host === "meirsubstudio.github.io" || host === "atlassub.github.io") return true;
  const title = String(proj.title || "").trim();
  return /substudio/i.test(title) || /^atlassub\b/i.test(title);
}
function isLegacySubStudioCard(proj) {
  // The pre-2.3.2 default card: last in order, offline status, Drive-backup
  // wording. Only that untouched card is upgraded to the updated wording;
  // a card Meir edited himself is preserved as-is.
  const desc = String(proj?.description || "");
  return desc.includes("Google Drive") ||
    (Number(proj?.order) >= 8 && String(proj?.status || "") === "PWA • אופליין" &&
     String(proj?.image || "").includes("meirsubstudio.github.io/icon.svg"));
}
function isIntentionalTombstone(proj) {
  return Boolean(proj?.hidden) &&
    (String(proj.title || "").trim() === "[הוסתר]" || !String(proj.title || "").trim() || Number(proj.order) >= 9999);
}
function compareProjects(a, b) {
  const byOrder = (a.order ?? 999) - (b.order ?? 999);
  if (byOrder) return byOrder;
  // On a tie (e.g. featured cards added beside cloud projects ordered
  // from 1) AtlasSub leads, then Meir SubStudio, in grid and hero alike.
  const rank = (p) => String(p.id) === ATLAS_PROJECT_ID ? 0 : String(p.id) === SUBSTUDIO_PROJECT_ID ? 1 : 2;
  return rank(a) - rank(b);
}

const isVerifiedAdmin = user => Boolean(user?.emailVerified && isAdminEmail(user.email));

function isAdminEmail(email) {
  const clean = String(email || "").toLowerCase().trim();
  return ADMIN_EMAILS.some((e) => e.toLowerCase().trim() === clean);
}

function showToast(message, type = "") {
  const host = $("toast-container");
  if (!host) return;
  const div = document.createElement("div");
  div.className = `toast-msg ${type}`;
  div.textContent = message;
  host.appendChild(div);
  setTimeout(() => {
    div.style.opacity = "0";
    div.style.transform = "translateY(10px)";
    div.style.transition = "0.25s ease";
    setTimeout(() => div.remove(), 260);
  }, 4000);
}

function setCloudStatus(status, text) {
  const dot = $("cloud-sync-dot");
  const lbl = $("cloud-sync-label");
  if (dot) dot.className = `sync-dot ${status}`;
  if (lbl) lbl.textContent = text;
}

function getProjectImages(proj) {
  const list = [];
  if (proj?.image) list.push(proj.image);
  if (Array.isArray(proj?.images)) {
    proj.images.forEach((img) => {
      if (img && !list.includes(img)) list.push(img);
    });
  }
  return list.length ? list : ["./icon.svg"];
}

function parseTags(raw) {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean).slice(0, 8);
  return String(raw || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 8);
}

async function compressImageForFirestore(file, maxWidth = 1200, maxBase64Len = 620000) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let quality = 0.82;
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        while (dataUrl.length > maxBase64Len && quality > 0.35) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }
        resolve(dataUrl);
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// =========================================================================
// Auto-Discovery of Numbered Images (1.jpg, 2.png...) on GitHub
// =========================================================================
function getGithubRepoInfo() {
  const host = window.location.hostname.toLowerCase();
  if (host.endsWith(".github.io")) {
    const owner = host.replace(".github.io", "");
    const pathSeg = window.location.pathname.split("/").filter(Boolean)[0];
    const repo = pathSeg && !pathSeg.includes(".") ? pathSeg : `${owner}.github.io`;
    return { owner, repo };
  }
  return null;
}

async function discoverNumberedImages() {
  const repoInfo = getGithubRepoInfo();
  if (!repoInfo) return [];
  const { owner, repo } = repoInfo;
  const found = [];

  const scanDir = async (dirPath = "") => {
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${dirPath}`;
    const res = await fetch(apiUrl, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const items = await res.json();
    if (!Array.isArray(items)) return;

    for (const entry of items) {
      if (entry.type === "file" && AUTO_IMG_REGEX.test(entry.name)) {
        const num = Number(entry.name.match(AUTO_IMG_REGEX)[1]);
        const relPath = dirPath ? `./${dirPath}/${entry.name}` : `./${entry.name}`;
        found.push({ num, name: entry.name, path: relPath });
      } else if (entry.type === "dir" && !dirPath && entry.name.toLowerCase() === "images") {
        await scanDir(entry.name).catch(() => {});
      }
    }
  };

  try {
    await scanDir("");
    found.sort((a, b) => a.num - b.num);
    state.autoNumberedImages = found;
    fastCache.set("autoNumberedImages", found);
    return found;
  } catch {
    const cached = await fastCache.get("autoNumberedImages");
    if (Array.isArray(cached) && cached.length) {
      state.autoNumberedImages = cached;
      return cached;
    }
    return [];
  }
}

function rebuildMergedProjects() {
  const cloudAll = state.cloudProjects || [];
  const cloudById = new Map(cloudAll.map((p) => [String(p.id), p]));

  const referencedPaths = new Set();
  cloudAll.forEach((p) => {
    if (p.image) referencedPaths.add(String(p.image).toLowerCase());
    if (Array.isArray(p.images)) {
      p.images.forEach((im) => referencedPaths.add(String(im).toLowerCase()));
    }
  });

  const defaultById = new Map((DEFAULT_PROJECTS || []).map((d) => [String(d.id), d]));
  const visibleCloud = cloudAll
    .filter((p) => !p.hidden && !isSupersededSubtitleProject(p))
    .map((p) => {
      const def = defaultById.get(String(p.id));
      if (!def) return p;
      if (String(p.id) === SUBSTUDIO_PROJECT_ID && isLegacySubStudioCard(p)) {
        return { ...p, title: def.title, category: def.category, status: def.status,
          description: def.description, liveUrl: def.liveUrl, tags: [...def.tags],
          image: def.image, images: [...def.images], imageMode: def.imageMode, order: def.order };
      }
      const merged = { ...p };
      const hasRealImg = merged.image && !String(merged.image).includes("icon.svg");
      if (!hasRealImg && def.image && !String(def.image).includes("icon.svg")) {
        merged.image = def.image;
        merged.images = Array.isArray(def.images) && def.images.length ? [...def.images] : [def.image];
        if (def.imageMode) merged.imageMode = def.imageMode;
      }
      if (!String(merged.liveUrl || "").trim() && def.liveUrl) merged.liveUrl = def.liveUrl;
      if ((!merged.description || merged.description.length < 15) && def.description) merged.description = def.description;
      if ((!Array.isArray(merged.tags) || merged.tags.length === 0) && Array.isArray(def.tags)) merged.tags = [...def.tags];
      return merged;
    });

  // הוספה אוטומטית של כל פרויקט מ-DEFAULT_PROJECTS שטרם שמור בענן (ולא נמחק בכוונה)
  const missingDefaults = (DEFAULT_PROJECTS || [])
    .filter((def) => {
      const cloud = cloudById.get(String(def.id));
      if (!cloud) return true;
      const featured = String(def.id) === ATLAS_PROJECT_ID || String(def.id) === SUBSTUDIO_PROJECT_ID;
      return featured && cloud.hidden && !isIntentionalTombstone(cloud);
    })
    .map((def) => structuredClone(def));

  const autoExtras = [];
  (state.autoNumberedImages || []).forEach((img) => {
    const autoId = `auto-img-${img.num}`;
    const existing = cloudById.get(autoId);
    if (existing) {
      if (!existing.hidden) {
        const sameNum = existing.image && new RegExp(`^\\./(?:images/)?${img.num}\\.[^/]+$`, "i").test(existing.image);
        if (sameNum && existing.image !== img.path) {
          existing.image = img.path;
          existing.images = [img.path, ...(existing.images || []).slice(1)];
        }
      }
      return;
    }
    if (referencedPaths.has(img.path.toLowerCase())) return;

    autoExtras.push({
      id: autoId,
      order: img.num + 50,
      title: `פרויקט #${img.num}`,
      category: ensureCms().defaultAutoCategory || "אפליקציות Web",
      status: "פעיל",
      liveUrl: "",
      repoUrl: "",
      tags: [],
      description: "",
      image: img.path,
      images: [img.path],
      isAutoDetected: true
    });
  });

  state.projects = [...visibleCloud, ...missingDefaults, ...autoExtras].sort(compareProjects);

  renderStats();
  renderProjects(state.activeProjectCategory);
  refreshHeroSlideshow();
  if ($('admin-studio-modal')?.classList.contains('open') && !state.studioSaving) {
    const oldDrafts = new Map((state.draftProjects || []).map(p => [String(p.id), p]));
    const next = state.projects.map(p => oldDrafts.get(String(p.id))?._dirty ? oldDrafts.get(String(p.id)) : structuredClone(p));
    const active = document.activeElement;
    if (JSON.stringify(next) !== JSON.stringify(state.draftProjects) && !active?.matches('#admin-projects-list input, #admin-projects-list textarea')) {
      state.draftProjects = next;
      renderAdminProjectsEditor();
    }
  }
}

// =========================================================================
// Public Site Rendering
// =========================================================================
function applySectionHeadings() {
  const s = { ...DEFAULT_SECTIONS, ...(state.config.sections || {}) };
  const setHeader = (selector, eyebrow, title, desc) => {
    const el = document.querySelector(selector);
    if (!el) return;
    const ey = el.querySelector(".section-eyebrow");
    const h2 = el.querySelector("h2");
    const p = el.querySelector("p");
    if (ey && eyebrow) ey.textContent = eyebrow;
    if (h2 && title) h2.textContent = title;
    if (p && desc) p.textContent = desc;
  };
  setHeader("#projects .section-header", s.projectsEyebrow, s.projectsTitle, s.projectsDesc);
  setHeader("#interests .section-header", s.interestsEyebrow, s.interestsTitle, s.interestsDesc);
  setHeader("#curated .section-header", s.curatedEyebrow, s.curatedTitle, s.curatedDesc);
  setHeader("#highlights .section-header", s.highlightsEyebrow, s.highlightsTitle, s.highlightsDesc);
  setHeader("#faq .section-header", s.faqEyebrow, s.faqTitle, s.faqDesc);
  setHeader("#contact .section-header", s.contactEyebrow, s.contactTitle, s.contactDesc);

  const infoH3 = document.querySelector(".contact-info-card h3");
  const infoP = document.querySelector(".contact-info-card > p");
  const formH3 = document.querySelector(".contact-form-card h3");
  const formP = document.querySelector(".contact-form-card > p");
  if (infoH3 && s.contactCardTitle) infoH3.textContent = s.contactCardTitle;
  if (infoP && s.contactCardDesc) infoP.textContent = s.contactCardDesc;
  if (formH3 && s.formCardTitle) formH3.textContent = s.formCardTitle;
  if (formP && s.formCardDesc) formP.textContent = s.formCardDesc;
}

function applyCmsTheme(theme = {}) {
  let styleEl = $("cms-dynamic-theme-style");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "cms-dynamic-theme-style";
    document.head.appendChild(styleEl);
  }
  const rad = Math.max(6, Math.min(30, Number(theme.radius) || 16));
  const scale = Math.max(85, Math.min(120, Number(theme.fontScale) || 100));
  const color = (value, fallback) => typeof value === 'string' && CSS.supports('color', value) ? value : fallback;
  const acc = color(theme.accent, '#38BDF8');
  const acc2 = color(theme.accent2, '#818CF8');
  const safeCustomCss = TRUST_CMS_CODE && !IS_SAFE_MODE ? String(theme.customCss || '') : '';
  styleEl.textContent = `
    html { font-size: ${scale}%; }
    :root {
      --accent: ${acc};
      --gold: ${acc};
      --accent-2: ${acc2};
      --gradient-brand: linear-gradient(135deg, ${acc} 0%, ${acc2} 100%);
      --bg: ${color(theme.bgDark, '#090D16')};
      --radius-md: ${rad}px;
    }
    body.light-mode {
      --bg: ${color(theme.bgLight, '#F8FAFC')};
    }
    ${safeCustomCss}
  `;
}

function applyCmsCustomCode(forceRunJs = false) {
  const cc = ensureCms().customCode || {};
  const enabled = TRUST_CMS_CODE && cc.enabled !== false && !IS_SAFE_MODE;

  const topHost = $("cms-custom-html-top");
  if (topHost) {
    const htmlTop = enabled ? String(cc.htmlTop || "").trim() : "";
    topHost.hidden = !htmlTop;
    if (state.lastCustomHtmlTop !== htmlTop) {
      topHost.innerHTML = htmlTop;
      state.lastCustomHtmlTop = htmlTop;
    }
  }

  const bottomHost = $("cms-custom-html-bottom");
  if (bottomHost) {
    const htmlBottom = enabled ? String(cc.htmlBottom || "").trim() : "";
    bottomHost.hidden = !htmlBottom;
    if (state.lastCustomHtmlBottom !== htmlBottom) {
      bottomHost.innerHTML = htmlBottom;
      state.lastCustomHtmlBottom = htmlBottom;
    }
  }

  if (enabled) window.MH_PAGE = { state, renderAllPublicSections, showToast, openAdminStudio, setLiveEditMode };
  else delete window.MH_PAGE;

  const jsCode = enabled ? String(cc.js || "").trim() : "";
  if (jsCode && (forceRunJs || jsCode !== state.lastCustomJs)) {
    state.lastCustomJs = jsCode;
    try {
      new Function("api", jsCode)(window.MH_PAGE);
    } catch (err) {
      console.error("Custom Firebase JS Error:", err);
      showToast(`⚠️ שגיאה בקוד ה-JS המותאם: ${err.message}`, "error");
    }
  } else if (!jsCode) {
    state.lastCustomJs = "";
  }
}

function registerInlineCmsTextTargets() {
  const assign = (el, key) => {
    if (!el || el.dataset.cmsText) return;
    el.dataset.cmsText = key;
    el.dataset.cmsDefaultText = el.textContent.trim();
  };

  const explicit = [
    ["hdrGithubText", "#header-github-btn"],
    ["hdrContactText", "#header-contact-btn"],
    ["installPwaText", "#install-pwa-btn"],
    ["heroShareText", "#hero-share-btn > span"],
    ["sendMsgBtnText", "#send-msg-btn"],
    ["sendMailBtnText", "#send-mail-btn"],
    ["footerShareText", "#footer-share-btn"],
    ["mobProjBtn", ".mobile-sticky-bar a[href='#projects']"],
    ["mobCurBtn", ".mobile-sticky-bar a[href='#curated']"]
  ];
  explicit.forEach(([k, sel]) => assign(document.querySelector(sel), k));

  const skipContainers = [
    "#stats-grid", "#projects-grid", "#project-filters", "#interests-grid",
    "#curated-grid", "#curated-filters", "#highlights-grid", "#faq-list",
    "#hero-showcase", "#social-links", "#cms-custom-html-top", "#cms-custom-html-bottom",
    ".section-header", ".brand-logo", ".main-nav", ".footer-links"
  ].join(",");

  const skipIds = new Set([
    "hero-badge", "hero-headline", "hero-description", "hero-now-text",
    "hero-primary-cta", "hero-secondary-cta", "hero-quick-prompt", "hero-quick-email",
    "contact-email-link", "contact-github-link", "contact-location", "contact-status",
    "form-status", "footer-brand", "footer-year", "open-admin-entry-btn"
  ]);

  let autoIdx = 0;
  document.querySelectorAll("#main-content label, #main-content .contact-list-text > span").forEach((el) => {
    if (el.dataset.cmsText) return;
    if (el.id && skipIds.has(el.id)) return;
    if (el.closest(skipContainers)) return;
    if (el.children.length > 0) return;
    const txt = el.textContent.trim();
    if (txt.length < 2) return;
    const key = el.id ? `id:${el.id}` : (el.tagName === "LABEL" && el.getAttribute("for")) ? `label:${el.getAttribute("for")}` : `auto:${autoIdx++}`;
    assign(el, key);
  });

  document.querySelectorAll("#message-form input[placeholder], #message-form textarea[placeholder]").forEach((inp) => {
    if (!inp.id || inp.dataset.cmsPlaceholderKey) return;
    inp.dataset.cmsPlaceholderKey = `ph:${inp.id}`;
    inp.dataset.cmsDefaultPlaceholder = inp.placeholder || "";
  });
}

function applyCmsToDom() {
  const cms = ensureCms();
  registerInlineCmsTextTargets();

  // 1. לוגו ו-Favicon
  const iconSrc = cms.brandIcon || "./icon.svg";
  const brandMark = document.querySelector(".brand-mark");
  if (brandMark) brandMark.src = iconSrc;
  document.querySelector('link[rel="icon"]')?.setAttribute("href", iconSrc);
  document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute("href", "./apple-touch-icon.png");

  // 2. עיצוב ו-CSS חי
  applyCmsTheme(cms.theme || {});

  // 3. פס הודעה עליון
  const annBar = $("site-announcement-bar");
  if (annBar) {
    const showAnn = Boolean(cms.announcement?.enabled && String(cms.announcement?.text || "").trim());
    annBar.hidden = !showAnn;
    annBar.className = `site-announcement-bar tone-${cms.announcement?.tone || "accent"}`;
    if ($("site-announcement-text")) $("site-announcement-text").textContent = cms.announcement?.text || "";
  }

  // 4. תפריט ניווט עליון ותחתון
  const navMap = cms.navLinks || {};
  Object.entries(navMap).forEach(([secId, cfg]) => {
    const isVis = cfg?.visible !== false;
    document.querySelectorAll(`.main-nav a[href="#${secId}"], .footer-links a[href="#${secId}"]`).forEach((a) => {
      a.hidden = !isVis;
      if (cfg?.label) a.textContent = cfg.label;
    });
  });

  const navOrder = [...new Set([...(cms.navOrder || []), ...Object.keys(navMap)])];
  for (const nav of document.querySelectorAll('.main-nav, .footer-links')) {
    const links = [...nav.querySelectorAll(':scope > a[href^="#"]')];
    const ordered = [...links].sort((a, b) => navOrder.indexOf(a.hash.slice(1)) - navOrder.indexOf(b.hash.slice(1)));
    if (links.some((link, i) => link !== ordered[i])) {
      const next = links.at(-1)?.nextSibling || null;
      ordered.forEach(a => nav.insertBefore(a, next));
    }
  }

  // 5. הצגה/הסתרה של סקציות וכפתורים
  const v = cms.visibility || {};
  const setHidden = (el, hide) => { if (el) el.hidden = Boolean(hide); };
  setHidden(document.querySelector(".hero-media"), v.showHeroShowcase === false);
  setHidden(document.querySelector(".stats-section"), v.showStats === false);
  setHidden($("projects"), v.showProjects === false);
  setHidden($("project-filters"), v.showProjectFilters === false);
  setHidden($("interests"), v.showInterests === false);
  setHidden($("curated"), v.showCurated === false);
  setHidden($("curated-filters"), v.showCuratedFilters === false);
  setHidden($("highlights"), v.showHighlights === false);
  setHidden($("faq"), v.showFaq === false);
  setHidden($("contact"), v.showContact === false);
  setHidden($("scroll-dock"), v.showScrollDock === false);
  setHidden(document.querySelector(".mobile-sticky-bar"), v.showMobileBar === false);
  ["header-share-btn", "hero-share-btn", "mobile-share-btn", "footer-share-btn"].forEach((id) => {
    setHidden($(id), v.showShareBtns === false);
  });
  setHidden($("install-pwa-btn"), v.showInstallPwa === false);

  // 6. חלון זכויות יוצרים
  const lg = cms.legal || {};
  const lgTitle = document.querySelector("#legal-notice-modal .modal-header h3");
  if (lgTitle && lg.modalTitle) lgTitle.textContent = lg.modalTitle;
  const lgCard = document.querySelector("#legal-notice-modal .legal-notice-card");
  if (lgCard && lg.copyrightBody) {
    lgCard.innerHTML = `
      <p style="margin-top:0;"><strong>${escapeHtml(lg.copyrightTitle || "")}</strong></p>
      <p style="white-space:pre-line;">${escapeHtml(lg.copyrightBody || "")}</p>
      <hr style="border:none;border-top:1px solid var(--border);margin:12px 0;">
      <p style="margin-bottom:0;white-space:pre-line;"><strong>⚠️ הגבלת אחריות:</strong> ${escapeHtml(lg.disclaimerBody || "")}</p>
    `;
  }
  if ($("legal-accept-btn") && lg.acceptBtnText) $("legal-accept-btn").textContent = lg.acceptBtnText;

  // 7. עקיפות טקסט חופשיות + Placeholders
  const overrides = cms.textOverrides || {};
  document.querySelectorAll("[data-cms-text]").forEach((el) => {
    const key = el.dataset.cmsText;
    const custom = overrides[key];
    el.textContent = (custom !== undefined && custom !== "") ? custom : (el.dataset.cmsDefaultText || el.textContent);
  });
  document.querySelectorAll("[data-cms-placeholder-key]").forEach((inp) => {
    const phKey = inp.dataset.cmsPlaceholderKey;
    const customPh = overrides[phKey];
    inp.placeholder = (customPh !== undefined && customPh !== "") ? customPh : (inp.dataset.cmsDefaultPlaceholder || "");
  });

  // 8.5 נושאי טופס יצירת קשר (נשלט מהסטודיו)
  const topicSel = $("msg-topic");
  if (topicSel) {
    const topics = (Array.isArray(cms.contactTopics) ? cms.contactTopics : []).map(t => String(t).trim()).filter(Boolean);
    if (topics.length) {
      const prevVal = topicSel.value;
      const curKey = [...topicSel.options].map(o => o.value).join("\n");
      if (curKey !== topics.join("\n")) {
        topicSel.innerHTML = topics.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
        if (topics.includes(prevVal)) topicSel.value = prevVal;
      }
    }
  }

  // 8.7 סדר הסקציות בדף (קישורי העוגן בתפריט לא מושפעים)
  applySectionOrder();

  // 9. קוד HTML ו-JS חי בענן
  applyCmsCustomCode(false);
}

function renderAllPublicSections() {
  renderProfileAndHero();
  applySectionHeadings();
  renderStats();
  renderProjects(state.activeProjectCategory);
  renderInterests();
  renderCurated(state.activeCuratedCategory);
  renderHighlights();
  renderFaqs();
  refreshHeroSlideshow();
  applyCmsToDom();
  if (state.liveEditMode) mountLiveEditPencils();
}

function renderProfileAndHero() {
  const p = { ...DEFAULT_SITE_CONFIG.profile, ...(state.config.profile || {}) };
  p.email = sanitizePublicEmail(p.email);
  const h = { ...DEFAULT_SITE_CONFIG.hero, ...(state.config.hero || {}) };
  const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };
  const setHref = (id, val) => { const el = $(id); if (el) el.href = val; };

  const mailSubject = encodeURIComponent(`הודעה מהאתר ${p.brandKicker || "MH-PAGE"}`);
  const mailBody = encodeURIComponent(`שלום ${p.brandFirst || "מאיר"},\nהגעתי דרך MH-PAGE ורציתי לכתוב לך לגבי:\n`);
  const mailHref = p.email ? `mailto:${p.email}?subject=${mailSubject}&body=${mailBody}` : "#contact";
  const ghHref = normalizeUrl(p.githubUrl) || "https://github.com";

  document.title = p.siteTitle || "MH-PAGE | מאיר חדד";
  setText("brand-kicker", p.brandKicker || "MH-PAGE");
  setText("brand-first", p.brandFirst || "מאיר");
  setText("brand-last", p.brandLast || "חדד");
  setText("brand-subtitle", p.subtitle || "");

  setHref("header-github-btn", ghHref);
  setText("hero-badge", h.badge || "MEIR HADAD • PERSONAL HUB");
  setText("hero-headline", h.headline || "");
  setText("hero-description", h.description || "");
  setText("hero-now-text", p.nowBuilding || p.tagline || "");
  setText("hero-primary-cta", h.primaryCta || "🚀 לאפליקציות והפרויקטים שלי");
  setText("hero-secondary-cta", h.secondaryCta || "💡 דברים מעניינים והמלצות");
  setHref("hero-primary-cta", normalizeUrl(h.primaryCtaUrl) || "#projects");
  setHref("hero-secondary-cta", normalizeUrl(h.secondaryCtaUrl) || "#curated");

  // SEO / share-preview meta tags stay in sync with the editable profile fields
  const setMetaContent = (selector, val) => { const m = document.querySelector(selector); if (m && val) m.setAttribute("content", val); };
  const metaDesc = (p.metaDescription || "").trim() || h.description || "";
  if (metaDesc) {
    setMetaContent('meta[name="description"]', metaDesc);
    setMetaContent('meta[property="og:description"]', metaDesc);
  }
  setMetaContent('meta[property="og:title"]', (p.shareTitle || "").trim() || p.siteTitle || "");

  setHref("hero-quick-link", mailHref);
  setText("hero-quick-prompt", h.quickPrompt || "יש רעיון, פידבק או שאלה? כתבו לי:");
  setText("hero-quick-email", p.email || "");

  setHref("contact-email-link", mailHref);
  setText("contact-email-link", p.email || "");
  setHref("contact-github-link", ghHref);
  setText("contact-github-link", p.githubUrl ? p.githubUrl.replace(/^https?:\/\//i, "") : "פרופיל GitHub");
  setText("contact-location", p.location || "ישראל");
  setText("contact-status", p.nowBuilding || p.tagline || "");

  setText("footer-brand", `${p.brandKicker || "MH-PAGE"} • ${p.ownerName || "מאיר חדד"}`);
  setText("footer-year", `© ${new Date().getFullYear()} ${p.footerText || "נבנה ומתוחזק על ידי מאיר חדד"}`);

  const socialEl = $("social-links");
  if (socialEl) {
    socialEl.innerHTML = "";
    if (p.githubUrl) {
      socialEl.innerHTML += `<a class="btn btn-outline-light btn-sm" href="${escapeHtml(normalizeUrl(p.githubUrl))}" target="_blank" rel="noopener noreferrer">🐙 GitHub</a>`;
    }
    if (p.telegramUrl) {
      socialEl.innerHTML += `<a class="btn btn-outline-light btn-sm" href="${escapeHtml(normalizeUrl(p.telegramUrl))}" target="_blank" rel="noopener noreferrer">✈️ קישור ישיר</a>`;
    }
    if (p.linkedinUrl) {
      socialEl.innerHTML += `<a class="btn btn-outline-light btn-sm" href="${escapeHtml(normalizeUrl(p.linkedinUrl))}" target="_blank" rel="noopener noreferrer">💼 LinkedIn</a>`;
    }
    if (p.youtubeUrl) {
      socialEl.innerHTML += `<a class="btn btn-outline-light btn-sm" href="${escapeHtml(normalizeUrl(p.youtubeUrl))}" target="_blank" rel="noopener noreferrer">▶️ YouTube</a>`;
    }
    if (p.extraSocialUrl) {
      socialEl.innerHTML += `<a class="btn btn-outline-light btn-sm" href="${escapeHtml(normalizeUrl(p.extraSocialUrl))}" target="_blank" rel="noopener noreferrer">🔗 ${escapeHtml(p.extraSocialLabel || "קישור נוסף")}</a>`;
    }
  }
}

function renderStats() {
  const el = $("stats-grid");
  if (!el) return;
  const totalProjects = state.projects.length;
  el.innerHTML = (state.config.stats || []).map((s) => {
    const val = /^\d+\s*פרויקטים$/.test(String(s.value || "").trim()) && totalProjects > 0
      ? `${totalProjects} פרויקטים`
      : s.value;
    return `
      <div class="stat-item">
        <div class="stat-value">${escapeHtml(val)}</div>
        <div class="stat-label">${escapeHtml(s.label)}</div>
      </div>
    `;
  }).join("");
}

function getOrderedCategories(items, orderArr) {
  const unique = [...new Set((items || []).map((x) => String(x.category || "").trim()).filter(Boolean))];
  const order = Array.isArray(orderArr) ? orderArr : [];
  if (!order.length) return unique;
  const rank = new Map(order.map((name, i) => [name, i]));
  return unique.sort((a, b) => (rank.has(a) ? rank.get(a) : 9999) - (rank.has(b) ? rank.get(b) : 9999));
}

const REORDERABLE_SECTIONS = ["projects", "interests", "curated", "highlights", "faq", "contact"];
function getSectionOrder(cms) {
  const cur = (Array.isArray(cms?.sectionOrder) ? cms.sectionOrder : []).filter((id) => REORDERABLE_SECTIONS.includes(id));
  return [...cur, ...REORDERABLE_SECTIONS.filter((id) => !cur.includes(id))];
}
function applySectionOrder() {
  const main = $("main-content");
  const anchor = $("cms-custom-html-bottom");
  if (!main || !anchor) return;
  getSectionOrder(ensureCms()).forEach((id) => {
    const sec = document.getElementById(id);
    if (sec) main.insertBefore(sec, anchor);
  });
}
function moveSectionLive(secId, dir) {
  if (!REORDERABLE_SECTIONS.includes(secId)) return;
  const cms = ensureCms();
  const order = getSectionOrder(cms);
  const i = order.indexOf(secId);
  const t = i + dir;
  if (i < 0 || t < 0 || t >= order.length) return;
  [order[i], order[t]] = [order[t], order[i]];
  cms.sectionOrder = order;
  quickSaveConfigNow("✅ סדר הסקציות עודכן ונשמר!");
}

function renderProjects(category = "__ALL__") {
  const cms = ensureCms();
  const sorted = [...state.projects].sort(compareProjects);
  const realCats = getOrderedCategories(sorted, cms.projectCategoryOrder);
  const allLabel = (cms.allProjectCategoryLabel || "הכל").trim() || "הכל";

  let nextCat = category;
  if (!nextCat || nextCat === "__ALL__" || (nextCat === "הכל" && !realCats.includes("הכל"))) nextCat = "__ALL__";
  else if (!realCats.includes(nextCat)) nextCat = "__ALL__";
  state.activeProjectCategory = nextCat;

  const filterEl = $("project-filters");
  if (filterEl) {
    filterEl.hidden = cms.visibility?.showProjectFilters === false;
    const buttons = [{ key: "__ALL__", label: allLabel }, ...realCats.map((c) => ({ key: c, label: c }))];
    const hadFocus = filterEl.contains(document.activeElement);
    filterEl.innerHTML = buttons.map((b) => `
      <button type="button" class="filter-btn ${b.key === state.activeProjectCategory ? "active" : ""}" aria-controls="projects-grid" aria-pressed="${b.key === state.activeProjectCategory}" data-cat="${escapeHtml(b.key)}">${escapeHtml(b.label)}</button>
    `).join("");
    if (hadFocus) filterEl.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    filterEl.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => renderProjects(btn.dataset.cat));
    });
  }

  state.filteredProjects = state.activeProjectCategory === "__ALL__"
    ? sorted
    : sorted.filter((p) => String(p.category || "").trim() === state.activeProjectCategory);
  const gridEl = $("projects-grid");
  if (!gridEl) return;
  if (!state.filteredProjects.length) {
    gridEl.innerHTML = '<p style="text-align:center;grid-column:1/-1;color:var(--text-muted)">אין פרויקטים בקטגוריה זו כרגע.</p>';
    return;
  }

  gridEl.innerHTML = state.filteredProjects.map((p, idx) => {
    const imgs = getProjectImages(p);
    const tags = parseTags(p.tags);
    const liveHref = normalizeUrl(p.liveUrl);
    const repoHref = normalizeUrl(p.repoUrl);
    return `
      <article class="project-card" data-project-id="${escapeHtml(p.id)}">
       <div class="project-thumb" data-open-lightbox="${idx}" tabindex="0" role="button" aria-label="הגדל תמונה: ${escapeHtml(p.title)}">
          <img src="${escapeHtml(getResolvedImgSrc(imgs[0]))}" data-orig-src="${escapeHtml(imgs[0])}" data-live-url="${escapeHtml(liveHref)}" class="${isLocalPlaceholderIcon(imgs[0]) ? "is-placeholder-logo" : ""}" alt="${escapeHtml(p.title)}" loading="lazy" onload="window.mhHandleImgLoad(this)" onerror="window.mhHandleImgErr(this)">
          ${p.category ? `<span class="project-cat-badge">${escapeHtml(p.category)}</span>` : ""}
          ${p.status ? `<span class="project-status-badge">${escapeHtml(p.status)}</span>` : ""}
          ${imgs.length > 1 ? `<span class="project-count-badge">📷 ${imgs.length}</span>` : ""}
        </div>
        <div class="project-body">
          <h3>${escapeHtml(p.title)}</h3>
          <p>${escapeHtml(p.description)}</p>
          ${tags.length ? `<div class="project-tags">${tags.map((t) => `<span class="tech-tag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
          <div class="project-actions">
            ${liveHref
              ? `<a href="${escapeHtml(liveHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">${escapeHtml(ensureCms().openAppBtnText || "🚀 פתח אפליקציה")}</a>`
              : `<span style="font-size:0.82rem;color:var(--text-muted);">קישור יתווסף בקרוב</span>`}
          </div>
        </div>
      </article>
    `;
  }).join("");

  gridEl.classList.toggle("grid-balanced-2", state.filteredProjects.length === 2 || state.filteredProjects.length === 4);

  gridEl.querySelectorAll("[data-open-lightbox]").forEach((thumb) => {
    const idx = Number(thumb.dataset.openLightbox);
    const proj = state.filteredProjects[idx];
    const imgEl = thumb.querySelector("img");
    const firstImg = getProjectImages(proj)[0] || "";
    const mode = proj?.imageMode || (/assets\/project-|\/icon\.(svg|png|jpe?g)$/i.test(firstImg) ? "squircle" : "");
    if (mode === "squircle" || mode === "square") {
      thumb.classList.add("is-app-icon");
      imgEl?.classList.add(mode === "square" ? "is-square-icon" : "is-squircle-icon");
    }

    const open = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openLightboxForProject(idx);
    };
    thumb.addEventListener("click", open);
    thumb.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") open(e);
    });
  });
  if (state.liveEditMode) mountLiveEditPencils();
}

function renderInterests() {
  const el = $("interests-grid");
  if (!el) return;
  const items = state.config.interests || [];
  el.innerHTML = items.map((item) => {
    const href = normalizeUrl(item.url);
    return `
      <article class="service-card">
        <div class="service-icon" aria-hidden="true">${ICONS[item.icon] || ICONS.sparkles}</div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.description)}</p>
        ${href ? `<a href="${escapeHtml(href)}" ${href.startsWith("#") ? "" : 'target="_blank" rel="noopener noreferrer"'} class="service-link">${escapeHtml(item.linkLabel || "לפרטים נוספים")} ←</a>` : ""}
      </article>
    `;
  }).join("");
}

function renderCurated(category = "__ALL__") {
  const cms = ensureCms();
  const all = state.config.curated || [];
  const realCats = getOrderedCategories(all, cms.curatedCategoryOrder);
  const allLabel = (cms.allCuratedCategoryLabel || "הכל").trim() || "הכל";

  let nextCat = category;
  if (!nextCat || nextCat === "__ALL__" || (nextCat === "הכל" && !realCats.includes("הכל"))) nextCat = "__ALL__";
  else if (!realCats.includes(nextCat)) nextCat = "__ALL__";
  state.activeCuratedCategory = nextCat;

  const filterEl = $("curated-filters");
  if (filterEl) {
    filterEl.hidden = cms.visibility?.showCuratedFilters === false;
    const buttons = [{ key: "__ALL__", label: allLabel }, ...realCats.map((c) => ({ key: c, label: c }))];
    const hadFocus = filterEl.contains(document.activeElement);
    filterEl.innerHTML = realCats.length >= 1
      ? buttons.map((b) => `<button type="button" class="filter-btn ${b.key === state.activeCuratedCategory ? "active" : ""}" aria-controls="curated-grid" aria-pressed="${b.key === state.activeCuratedCategory}" data-cur-cat="${escapeHtml(b.key)}">${escapeHtml(b.label)}</button>`).join("")
      : "";
    if (hadFocus) filterEl.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    filterEl.querySelectorAll("[data-cur-cat]").forEach((btn) => {
      btn.addEventListener("click", () => renderCurated(btn.dataset.curCat));
    });
  }

  const list = state.activeCuratedCategory === "__ALL__"
    ? all
    : all.filter((c) => String(c.category || "").trim() === state.activeCuratedCategory);

  const el = $("curated-grid");
  if (!el) return;
  if (!list.length) {
    el.innerHTML = '<p style="text-align:center;grid-column:1/-1;color:var(--text-muted)">עדיין אין פריטים בקטגוריה זו.</p>';
    return;
  }

  el.innerHTML = list.map((c) => {
    const origIdx = all.indexOf(c);
    const href = normalizeUrl(c.url);
    return `
      <article class="testimonial-card curated-card" data-curated-idx="${origIdx}">
        <div class="curated-top">
          <span class="tech-tag">${escapeHtml(c.category || "מומלץ")}</span>
          ${c.badge ? `<span class="curated-badge">${escapeHtml(c.badge)}</span>` : ""}
        </div>
        <h3 style="margin:10px 0 8px;font-size:1.12rem;">${escapeHtml(c.title)}</h3>
        <p class="testimonial-quote" style="margin-bottom:16px;">${escapeHtml(c.description)}</p>
        <div class="testimonial-author" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <span>${escapeHtml(c.note || "")}</span>
          ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">${escapeHtml(ensureCms().openCuratedBtnText || "🔗 פתח")}</a>` : ""}
        </div>
      </article>
    `;
  }).join("");

  if (state.liveEditMode) mountLiveEditPencils();
}

function renderHighlights() {
  const el = $("highlights-grid");
  if (!el) return;
  el.innerHTML = (state.config.highlights || []).map((item) => `
    <article class="process-card">
      <div class="process-step">${escapeHtml(item.badge || "⚡")}</div>
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.description)}</p>
    </article>
  `).join("");
}

function renderFaqs() {
  const el = $("faq-list");
  if (!el) return;
  el.innerHTML = (state.config.faqs || []).map((f, idx) => `
    <div class="faq-item ${idx === 0 ? "open" : ""}">
      <button type="button" class="faq-question" aria-expanded="${idx === 0}">
        <span>${escapeHtml(f.question)}</span>
        <span class="faq-icon" aria-hidden="true">+</span>
      </button>
      <div class="faq-answer">${escapeHtml(f.answer)}</div>
    </div>
  `).join("");

  el.querySelectorAll(".faq-question").forEach((btn) => {
    btn.addEventListener("click", () => {
      const open = btn.parentElement.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
    });
  });
}

// =========================================================================
// Hero Auto-Rotating Showcase
// =========================================================================
function buildHeroSlidesPool() {
  const sorted = [...state.projects].sort(compareProjects);
  const pool = [];
  sorted.forEach((p) => {
    const imgs = getProjectImages(p);
    imgs.forEach((img) => {
      pool.push({
        projectId: p.id,
        image: img || "./icon.svg",
        title: p.title || "פרויקט אישי",
        category: p.category || "אפליקציה",
       status: p.status || "",
        liveUrl: normalizeUrl(p.liveUrl),
        imageMode: p.imageMode || (/assets\/project-|\/icon\.(svg|png|jpe?g)$/i.test(img || "") ? "squircle" : ""),
        description: p.description || ""
      });
    });
  });
  const realImages = pool.filter((s) => s.image !== "./icon.svg");
  const finalPool = realImages.length ? realImages : pool;
  if (!finalPool.length) {
    finalPool.push({
      image: "./icon.svg",
      title: "MH-PAGE",
      category: "אפליקציות ופרויקטים",
      status: "פעיל",
      liveUrl: "",
      description: state.config.hero?.description || ""
    });
  }
  return finalPool;
}

function syncHeroOpenButton(slide) {
  const openBtn = $("hero-slide-open-btn");
  if (!openBtn) return;
  const targetUrl = normalizeUrl(slide?.liveUrl || "");
  if (targetUrl) {
    openBtn.href = targetUrl;
    openBtn.textContent = ensureCms().openAppBtnText || "🚀 פתח אפליקציה";
    openBtn.hidden = false;
    openBtn.style.display = "";
    openBtn.onclick = (e) => {
      e.stopPropagation();
      const activeSlide = state.heroSlides[state.heroSlideIndex];
      const liveNow = normalizeUrl(activeSlide?.liveUrl || "");
      if (!liveNow) {
        e.preventDefault();
        return;
      }
      openBtn.href = liveNow;
    };
  } else {
    openBtn.removeAttribute("href");
    openBtn.hidden = true;
    openBtn.style.display = "none";
    openBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); };
  }
}

function renderHeroSlide(index, animate = true) {
  if (!state.heroSlides.length) return;
  if (state.heroFadeTimer) {
    clearTimeout(state.heroFadeTimer);
    state.heroFadeTimer = null;
  }
  state.heroSlideIndex = ((index % state.heroSlides.length) + state.heroSlides.length) % state.heroSlides.length;
  const slide = state.heroSlides[state.heroSlideIndex];
  const imgEl = $("hero-featured-img");
  if (!imgEl) return;

  // מעדכן את הכפתור והקישור מיד כדי שגם בלחיצה מהירה ייפתח תמיד האתר הנכון
  syncHeroOpenButton(slide);

  const applySlideContent = () => {
    const slideSrc = slide.image || "./icon.svg";
    setSmartImageSrc(imgEl, slideSrc, slide.liveUrl || "");
    $('hero-image-button')?.setAttribute('aria-label', `הגדל תמונה: ${slide.title || 'פרויקט'}`);
    const heroCard = $("hero-showcase");
    const isIconSlide = slide.imageMode === "squircle" || slide.imageMode === "square";
    heroCard?.classList.toggle("is-app-icon", isIconSlide);
    imgEl.classList.toggle("is-squircle-icon", slide.imageMode === "squircle");
    imgEl.classList.toggle("is-square-icon", slide.imageMode === "square");
    if ($("hero-slide-cat")) $("hero-slide-cat").textContent = slide.category || "פרויקט";
    if ($("hero-featured-caption")) $("hero-featured-caption").textContent = slide.title || "";
    if ($("hero-slide-status")) $("hero-slide-status").textContent = slide.status ? `● ${slide.status}` : "";
    if ($("hero-slide-counter")) $("hero-slide-counter").textContent = state.heroSlides.length > 1 ? `${state.heroSlideIndex + 1} / ${state.heroSlides.length}` : "";
    if ($("hero-slide-desc")) $("hero-slide-desc").textContent = slide.description || "";

    syncHeroOpenButton(slide);

    const dotsHost = $('hero-dots');
    if (dotsHost) {
      const activeDot = document.activeElement?.dataset.heroDot;
      dotsHost.innerHTML = state.heroSlides.length > 1
        ? state.heroSlides.map((_, i) => `<button type="button" class="hero-dot ${i === state.heroSlideIndex ? "active" : ""}" data-hero-dot="${i}" aria-label="פריט ${i + 1}" aria-current="${i === state.heroSlideIndex}"></button>`).join("")
        : "";
      if (activeDot !== undefined) dotsHost.querySelector(`[data-hero-dot="${activeDot}"]`)?.focus({ preventScroll: true });
      dotsHost.querySelectorAll("[data-hero-dot]").forEach((d) => {
        d.onclick = (e) => {
          e.stopPropagation();
          renderHeroSlide(Number(d.dataset.heroDot));
          restartHeroAutoplay();
        };
      });
    }
    imgEl.classList.remove("is-fading");
  };

  if (animate && !reducedMotion.matches) {
    imgEl.classList.add("is-fading");
    state.heroFadeTimer = setTimeout(() => {
      state.heroFadeTimer = null;
      applySlideContent();
    }, 160);
  } else {
    applySlideContent();
  }
}

function restartHeroAutoplay() {
  if (state.heroTimer) clearInterval(state.heroTimer);
  const sec = Math.min(20, Math.max(2, Number(state.config.hero?.slideInterval || 5)));
  const toggle = $('hero-autoplay-btn');
  if (toggle) {
    toggle.hidden = state.heroSlides.length <= 1 || reducedMotion.matches;
    toggle.textContent = state.heroAutoplayStopped ? 'הפעל מצגת' : 'השהה מצגת';
  }
  if (state.heroSlides.length <= 1 || reducedMotion.matches || state.heroAutoplayStopped) return;
  state.heroTimer = setInterval(() => {
    if (state.heroPaused || state.liveEditMode || document.hidden || activeDialog()) return;
    const showcase = $('hero-showcase');
    if (showcase?.contains(document.activeElement) && document.activeElement !== toggle) return;
    renderHeroSlide(state.heroSlideIndex + 1, true);
  }, sec * 1000);
}

function refreshHeroSlideshow() {
  state.heroSlides = buildHeroSlidesPool();
  const multi = state.heroSlides.length > 1;
  if ($("hero-prev-btn")) $("hero-prev-btn").style.display = multi ? "flex" : "none";
  if ($("hero-next-btn")) $("hero-next-btn").style.display = multi ? "flex" : "none";
  renderHeroSlide(state.heroSlideIndex, false);
  restartHeroAutoplay();
}

// =========================================================================
// Lightbox & Modals
// =========================================================================
function showLightboxSlide() {
  const item = state.lightboxItems[state.lightboxIndex];
  if (!item) return;
  setSmartImageSrc($("lightbox-img"), item.image || "./icon.svg", item.liveUrl || "");
  $("lightbox-img").alt = item.title || "";
  $("lightbox-title").textContent = item.title || "";
  $("lightbox-desc").textContent = item.description || "";
}

// =========================================================================
// Smart Back Navigation (Mobile & Desktop — Back to Top + Double-Back Exit)
// =========================================================================
let navSectionStack = ["top"];
let backExitArmedUntil = 0;
let backRearmTimer = null;
let backNavSeq = 1;
let hasUserActivatedGuard = false;
let suppressNextPopstate = 0;

function ensureBackGuardOnUserGesture() {
  if (Date.now() < backExitArmedUntil) {
    backExitArmedUntil = 0;
    clearTimeout(backRearmTimer);
  }
  if (hasUserActivatedGuard) return;
  hasUserActivatedGuard = true;
  try {
    history.pushState({ mhPageGuard: true, seq: ++backNavSeq }, "", location.href);
    const curSec = navSectionStack[navSectionStack.length - 1];
    if (curSec && curSec !== "top") {
      history.pushState({ mhPageSection: curSec, seq: ++backNavSeq }, "", location.href);
    }
    if ($("lightbox")?.classList.contains("open")) {
      history.pushState({ mhPageOverlay: "lightbox", seq: ++backNavSeq }, "", location.href);
    }
    if ($("live-edit-drawer") && !$("live-edit-drawer").hidden) {
      history.pushState({ mhPageOverlay: "live-edit-drawer", seq: ++backNavSeq }, "", location.href);
    }
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => {
      if (m.id) history.pushState({ mhPageOverlay: m.id, seq: ++backNavSeq }, "", location.href);
    });
  } catch (_) {}
}

function pushNavHistoryEntry(kind, value) {
  if (!hasUserActivatedGuard) ensureBackGuardOnUserGesture();
  try {
    if (kind === "section" && history.state?.mhPageOverlay) {
      history.replaceState({ mhPageSection: value, seq: ++backNavSeq }, "", location.href);
      return;
    }
    const payload = kind === "overlay"
      ? { mhPageOverlay: value, seq: ++backNavSeq }
      : { mhPageSection: value, seq: ++backNavSeq };
    history.pushState(payload, "", location.href);
  } catch (_) {}
}

function popOverlayHistoryIfTop(overlayId) {
  if (history.state?.mhPageOverlay === overlayId) {
    suppressNextPopstate++;
    try { history.back(); } catch (_) { suppressNextPopstate = Math.max(0, suppressNextPopstate - 1); }
  }
}

function keepBackGuardAliveIfRoot() {
  if (history.state?.mhPageRoot) {
    hasUserActivatedGuard = false;
    try {
      history.pushState({ mhPageGuard: true, seq: ++backNavSeq }, "", location.href);
      hasUserActivatedGuard = true;
    } catch (_) {}
  }
}

function navigateToSection(sectionId, { fromBack = false, skipHistory = false } = {}) {
  const cleanId = String(sectionId || "top").replace(/^#/, "") || "top";
  if (!fromBack) {
    if (cleanId === "top") {
      navSectionStack = ["top"];
    } else if (navSectionStack[navSectionStack.length - 1] !== cleanId) {
      navSectionStack.push(cleanId);
      if (navSectionStack.length > 25) navSectionStack.shift();
    }
    if (!skipHistory) {
      if (cleanId === "top") {
        if (!hasUserActivatedGuard) ensureBackGuardOnUserGesture();
      } else {
        pushNavHistoryEntry("section", cleanId);
      }
    }
  }

  if (cleanId === "top") {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  } else {
    const target = $(cleanId);
    if (target && !target.hidden) target.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }
}

function initAppBackNavigation() {
  try { history.replaceState({ mhPageRoot: true }, "", location.href); } catch (_) {}

  window.addEventListener("pointerdown", ensureBackGuardOnUserGesture, { passive: true });
  window.addEventListener("touchend", ensureBackGuardOnUserGesture, { passive: true });
  window.addEventListener("click", ensureBackGuardOnUserGesture, { passive: true });
  window.addEventListener("keydown", ensureBackGuardOnUserGesture, { passive: true });

  // יירוט קישורים פנימיים (#projects, #contact וכו') לניהול נקי של היסטוריית ה"חזור"
  document.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute("href") || "";
    if (!hash || hash === "#" || hash === "#admin" || hash === "#main-content") return;
    const targetId = hash.slice(1);
    if (targetId !== "top" && !$(targetId)) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target === '_blank') return;
    e.preventDefault();
    navigateToSection(targetId);
    const target = $(targetId);
    if (target && !target.hidden) {
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  });

  window.addEventListener("popstate", () => {
    if (suppressNextPopstate > 0) {
      suppressNextPopstate--;
      return;
    }

    // לחיצה שנייה צמודה על "חזור" מראש הדף ← יציאה מהאתר/אפליקציה
    if (Date.now() < backExitArmedUntil) {
      clearTimeout(backRearmTimer);
      backExitArmedUntil = 0;
      if (history.state && !history.state.mhPageRoot) {
        try { history.back(); } catch (_) {}
      }
      return;
    }

    clearTimeout(backRearmTimer);
    backExitArmedUntil = 0;

    // 1) סגירת תפריט עריכה, חלוניות, Lightbox, עריכה חיה ותפריט מובייל לפי סדר עדיפות
    if ($("cms-ctx-backdrop") && !$("cms-ctx-backdrop").hidden) {
      closeCmsContextMenu();
      keepBackGuardAliveIfRoot();
      return;
    }
    const legalEl = $("legal-notice-modal");
    if (legalEl?.classList.contains("open")) {
      if (storage.getItem(LEGAL_ACK_KEY) === "1") {
        closeModal("legal-notice-modal", { fromBack: true });
      }
      keepBackGuardAliveIfRoot();
      return;
    }

    if ($("lightbox")?.classList.contains("open")) {
      closeLightbox({ fromBack: true });
      keepBackGuardAliveIfRoot();
      return;
    }

    if ($("live-edit-drawer") && !$("live-edit-drawer").hidden) {
      closeLiveEditDrawer(true, { fromBack: true });
      keepBackGuardAliveIfRoot();
      return;
    }

    const openModals = Array.from(document.querySelectorAll(".modal-backdrop.open"));
    if (openModals.length > 0) {
      const topModal = activeDialog() || openModals[openModals.length - 1];
      closeModal(topModal.id, { fromBack: true });
      keepBackGuardAliveIfRoot();
      return;
    }

    const navEl = $("main-nav");
    if (navEl?.classList.contains("open")) {
      navEl.classList.remove("open");
      $("menu-toggle")?.setAttribute("aria-expanded", "false");
      $("menu-toggle")?.setAttribute("aria-label", "פתח תפריט");
      keepBackGuardAliveIfRoot();
      return;
    }

    // 2) חזרה אחורה באזורים שביקרת בהם עד לראש הדף (#top)
    if (navSectionStack.length > 1) {
      navSectionStack.pop();
      const prevSec = navSectionStack[navSectionStack.length - 1] || "top";
      navigateToSection(prevSec, { fromBack: true });
      keepBackGuardAliveIfRoot();
      return;
    }

    // 3) אם גללת למטה בדף — לחיצה ראשונה מחזירה למעלה לראש הדף
    if (window.scrollY > 220) {
      navSectionStack = ["top"];
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
      keepBackGuardAliveIfRoot();
      return;
    }

    // 4) כבר בראש הדף ← דורש לחיצה שנייה צמודה (2.2 שניות) כדי לצאת
    hasUserActivatedGuard = false;
    backExitArmedUntil = Date.now() + 2200;
    showToast("לחץ שוב על 'חזור' כדי לצאת מהאתר");
    backRearmTimer = setTimeout(() => {
      backExitArmedUntil = 0;
      if (history.state?.mhPageRoot) {
        try {
          history.pushState({ mhPageGuard: true, seq: ++backNavSeq }, "", location.href);
          hasUserActivatedGuard = true;
        } catch (_) {}
      }
    }, 2300);
  });
}

const dialogStack = [];
const activeDialog = () => dialogStack.at(-1)?.element;
const dialogTabStops = el => [...el.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [tabindex]')]
  .filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);

function refreshDialogBoundary() {
  const active = activeDialog();
  document.body.classList.toggle('dialog-open', Boolean(active));
  // Main overlays in this app are direct children of body.
  for (const child of document.body.children) {
    if (child.matches('script, #toast-container')) continue;
    child.inert = Boolean(active && child !== active);
  }
}

function activateDialog(element) {
  dialogStack.push({ element, opener: document.activeElement });
  refreshDialogBoundary();
  element.tabIndex = -1;
  (dialogTabStops(element)[0] || element).focus({ preventScroll: true });
}

function deactivateDialog(element) {
  const idx = dialogStack.findIndex(item => item.element === element);
  if (idx < 0) return;
  const wasTop = idx === dialogStack.length - 1;
  const [{ opener }] = dialogStack.splice(idx, 1);
  refreshDialogBoundary();
  if (wasTop && opener?.getClientRects().length && (!activeDialog() || activeDialog().contains(opener))) {
    opener.focus({ preventScroll: true });
  } else if (wasTop && activeDialog()) {
    (dialogTabStops(activeDialog())[0] || activeDialog()).focus({ preventScroll: true });
  }
}

function openLightboxWithList(items, startIdx = 0) {
  if (!items || !items.length) return;
  const lb = $("lightbox");
  const wasOpen = lb?.classList.contains("open");
  state.lightboxItems = items;
  state.lightboxIndex = startIdx;
  showLightboxSlide();
  lb?.classList.add("open");
  if (!wasOpen && lb) {
    activateDialog(lb);
    pushNavHistoryEntry('overlay', 'lightbox');
  }
}

function openLightboxForProject(projIdx) {
  const flat = [];
  let targetStart = 0;
  state.filteredProjects.forEach((p, idx) => {
    if (idx === projIdx) targetStart = flat.length;
    getProjectImages(p).forEach((img) => {
      flat.push({ image: img, liveUrl: p.liveUrl || "", title: p.title, description: p.description });
    });
  });
  openLightboxWithList(flat, targetStart);
}

function closeLightbox(opts) {
  const safeOpts = (opts && typeof opts === "object" && !(opts instanceof Event)) ? opts : {};
  const lb = $("lightbox");
  const wasOpen = lb?.classList.contains("open");
  lb?.classList.remove("open");
  if (wasOpen) deactivateDialog(lb);
  if (wasOpen && !safeOpts.fromBack && !safeOpts.skipHistoryBack) popOverlayHistoryIfTop("lightbox");
}

function openModal(id, opts = {}) {
  const el = $(id);
  if (!el) return;
  const wasOpen = el.classList.contains("open");
  el.classList.add("open");
  if (!wasOpen) {
    activateDialog(el);
    if (!opts.skipHistory) pushNavHistoryEntry('overlay', id);
  }
}

function closeModal(id, opts) {
  const safeOpts = (opts && typeof opts === "object" && !(opts instanceof Event)) ? opts : {};
  const el = $(id);
  if (!el) return;
  const wasOpen = el.classList.contains("open");
  if (wasOpen && id === 'admin-studio-modal') {
    if (!safeOpts.force && state.studioSaving) return false;
    if (!safeOpts.force && state.studioHasUnsaved && !confirm('לצאת מהסטודיו בלי לפרסם את השינויים?')) {
      if (safeOpts.fromBack) pushNavHistoryEntry('overlay', id);
      return false;
    }
    markStudioDirty(false);
    applyCmsTheme(ensureCms().theme || {});
  }
  el.classList.remove('open');
  if (wasOpen) deactivateDialog(el);
  if (wasOpen && !safeOpts.fromBack && !safeOpts.skipHistoryBack) popOverlayHistoryIfTop(id);
  return true;
}

// =========================================================================
// Share Flow
// =========================================================================
function getSharePayload() {
  const p = { ...DEFAULT_SITE_CONFIG.profile, ...(state.config.profile || {}) };
  const url = `${window.location.origin}${window.location.pathname}`;
  const title = p.shareTitle || `${p.brandKicker || "MH-PAGE"} – ${p.ownerName || "מאיר חדד"}`;
  const text = p.shareText || "האתר האישי של מאיר חדד – אפליקציות, פרויקטים ודברים מעניינים.";
  return { title, text, url };
}

async function openShareFlow() {
  const { title, text, url } = getSharePayload();
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");

  if (isMobile && navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }

  const p = { ...DEFAULT_SITE_CONFIG.profile, ...(state.config.profile || {}) };
  const fullMsg = `${title}\n${text}\n\u200E${url}`;
  if ($("share-url-input")) $("share-url-input").value = url;
  if ($("share-wa-link")) $("share-wa-link").href = `https://wa.me/?text=${encodeURIComponent(fullMsg)}`;
  if ($("share-tg-link")) $("share-tg-link").href = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`${title} — ${text}`)}`;
  if ($("share-fb-link")) $("share-fb-link").href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;

  const mailInput = $("share-mail-to");
  const updateShareMailHref = () => {
    const recipient = (mailInput?.value || "").replace(/[\r\n\s]+/g, "");
    const toAddr = recipient || String(p.email || "meirhadad75@gmail.com").trim();
    if ($("share-mail-link")) {
      $("share-mail-link").href = `mailto:${encodeURIComponent(toAddr)}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(fullMsg)}`;
    }
  };
  if (mailInput) {
    mailInput.value = p.email || "meirhadad75@gmail.com";
    mailInput.oninput = updateShareMailHref;
  }
  if ($("share-mail-owner-btn")) {
    $("share-mail-owner-btn").onclick = () => {
      if (mailInput) mailInput.value = p.email || "meirhadad75@gmail.com";
      updateShareMailHref();
    };
  }
  updateShareMailHref();
  openModal("share-modal");
}

// =========================================================================
// Free Multi-Provider AI Assistant (Cloud Synced for Admin)
// =========================================================================
function getAiConfig() {
  try {
    const raw = state.isAdmin ? (state.adminAiConfig || {}) : {};
    return {
      provider: raw.provider || "auto",
      gemini: (raw.gemini || "").trim(),
      groq: (raw.groq || "").trim(),
      openrouter: (raw.openrouter || "").trim(),
      grok: (raw.grok || "").trim(),
      openai: (raw.openai || "").trim()
    };
  } catch {
    return { provider: "auto", gemini: "", groq: "", openrouter: "", grok: "", openai: "" };
  }
}

function saveAiConfigFromUi() {
  const cfg = {
    provider: $("ai-provider-select")?.value || "auto",
    gemini: ($("ai-key-gemini")?.value || "").replace(/\s+/g, ""),
    groq: ($("ai-key-groq")?.value || "").replace(/\s+/g, ""),
    openrouter: ($("ai-key-openrouter")?.value || "").replace(/\s+/g, ""),
    grok: ($("ai-key-grok")?.value || "").replace(/\s+/g, ""),
    openai: ($("ai-key-openai")?.value || "").replace(/\s+/g, "")
  };
  if (state.isAdmin) state.adminAiConfig = cfg;
  return cfg;
}

async function saveAiConfigToCloud(cfg, silent = false) {
  if (!db || !state.isAdmin || !navigator.onLine) throw new Error('נדרש חיבור לניהול בענן.');
  const payload = {
    provider: String(cfg?.provider || "auto").slice(0, 40),
    gemini: String(cfg?.gemini || "").trim().slice(0, 300),
    groq: String(cfg?.groq || "").trim().slice(0, 300),
    openrouter: String(cfg?.openrouter || "").trim().slice(0, 300),
    grok: String(cfg?.grok || "").trim().slice(0, 300),
    openai: String(cfg?.openai || "").trim().slice(0, 300),
    updatedAt: new Date().toISOString()
  };
  const uid = state.user?.uid;
  await setDoc(doc(db, 'adminSecrets', 'aiConfig'), payload);
  if (state.isAdmin && state.user?.uid === uid) state.adminAiConfig = payload;
  if (!silent) showToast("☁️ הגדרות ומפתחות ה-AI נשמרו בענן בהצלחה!", "success");
  return true;
}

function subscribeToAdminSecrets() {
  if (!db || !state.isAdmin) return;
  if (state.unsubAdminSecrets) state.unsubAdminSecrets();
  const uid = state.user.uid;
  state.unsubAdminSecrets = onSnapshot(doc(db, 'adminSecrets', 'aiConfig'), (snap) => {
    if (!state.isAdmin || state.user?.uid !== uid || snap.metadata?.hasPendingWrites) return;
    if ($('admin-studio-modal')?.classList.contains('open') && state.studioAiDirty) return;
    if (snap.exists()) {
      const d = snap.data() || {};
      const synced = {
        provider: d.provider || "auto",
        gemini: (d.gemini || "").trim(),
        groq: (d.groq || "").trim(),
        openrouter: (d.openrouter || "").trim(),
        grok: (d.grok || "").trim(),
        openai: (d.openai || "").trim()
      };
      state.adminAiConfig = synced;
      populateAiSettingsUi();
    } else { state.adminAiConfig = null; populateAiSettingsUi(); }
  }, () => {
    if (state.user?.uid !== uid) return;
    showToast('לא ניתן לקרוא את הגדרות ה-AI בענן.', 'error');
  });
}

function populateAiSettingsUi() {
  const cfg = getAiConfig();
  if ($("ai-provider-select")) $("ai-provider-select").value = cfg.provider;
  if ($("ai-key-gemini")) $("ai-key-gemini").value = cfg.gemini;
  if ($("ai-key-groq")) $("ai-key-groq").value = cfg.groq;
  if ($("ai-key-openrouter")) $("ai-key-openrouter").value = cfg.openrouter;
  if ($("ai-key-grok")) $("ai-key-grok").value = cfg.grok;
  if ($("ai-key-openai")) $("ai-key-openai").value = cfg.openai;
}

async function resolveImageToInlineData(src) {
  if (!src || src.endsWith(".svg")) return null;
  if (src.startsWith("data:image/")) {
    const [meta, b64] = src.split(",");
    const mimeMatch = meta.match(/data:(image\/[^;]+)/);
    return b64 ? { mimeType: mimeMatch ? mimeMatch[1] : "image/jpeg", data: b64 } : null;
  }
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/") || blob.type.includes("svg")) return null;
    const dataUrl = await compressImageForFirestore(blob, 800, 320000);
    const b64 = dataUrl.split(",")[1];
    return b64 ? { mimeType: "image/jpeg", data: b64 } : null;
  } catch {
    return null;
  }
}

async function callGeminiProvider(key, systemPrompt, userPrompt, imageData = null) {
  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  let lastErr = "Gemini error";
  for (const model of models) {
    const parts = [{ text: `${systemPrompt}\n\n${userPrompt}` }];
    if (imageData) parts.push({ inline_data: { mime_type: imageData.mimeType, data: imageData.data } });
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts }] }) }
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      const txt = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
      if (txt) return { text: txt, engine: `Google Gemini (${model})` };
    }
    lastErr = json?.error?.message || `HTTP ${res.status}`;
  }
  throw new Error(lastErr);
}

async function callOpenAICompatible(endpoint, key, model, systemPrompt, userPrompt, extraHeaders = {}) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, ...extraHeaders },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature: 0.65
    })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
  const txt = json?.choices?.[0]?.message?.content?.trim();
  if (!txt) throw new Error("Empty AI response");
  return txt;
}

async function callKeylessFreeAI(systemPrompt, userPrompt) {
  const res = await fetch("https://text.pollinations.ai/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      model: "openai",
      private: true
    })
  });
  if (!res.ok) throw new Error(`Free AI HTTP ${res.status}`);
  const txt = (await res.text()).trim();
  if (!txt || txt.startsWith("<!DOCTYPE")) throw new Error("תגובה לא תקינה מהמנוע החינמי");
  return { text: txt, engine: "מנוע חינמי ללא מפתח" };
}

async function runFreeAI(userPrompt, { imageSrc = null, expectJson = false } = {}) {
  const cfg = getAiConfig();
  const p = state.config.profile || DEFAULT_SITE_CONFIG.profile;
  const systemPrompt = [
    `אתה עוזר כתיבה אישי בעברית עבור "${p.ownerName || "מאיר חדד"}" והאתר האישי שלו "${p.brandKicker || "MH-PAGE"}".`,
    `האתר מציג אפליקציות Web, פרויקטים אישיים, כלים, תחומי עניין ודברים מעניינים.`,
    `כללי כתיבה:`,
    `1. כתוב בעברית טבעית, חדה, עכשווית ואישית — כמו שאדם טכנולוגי ויצירתי מדבר בגובה העיניים. בלי קלישאות מוגזמות ובלי סגנון רובוטי.`,
    `2. הפוך את התיאור למושך, ברור ומסקרן כך שמבקרים ירצו ללחוץ ולהתנסות באפליקציות ובקישורים.`,
    `3. אמינות מוחלטת: אל תמציא פיצ'רים, נתונים או פרטים שלא נמסרו לך ולא נראים בתמונה.`,
    expectJson ? "החזר אובייקט JSON תקין בלבד ללא טקסט מסביב וללא סימני markdown." : "החזר אך ורק את הטקסט הסופי המוכן להדבקה באתר, ללא הקדמות וללא מרכאות מיותרות."
  ].join("\n");

  const imageData = imageSrc && cfg.gemini ? await resolveImageToInlineData(imageSrc) : null;
  const runners = {
    gemini: cfg.gemini ? () => callGeminiProvider(cfg.gemini, systemPrompt, userPrompt, imageData) : null,
    groq: cfg.groq ? async () => ({
      text: await callOpenAICompatible("https://api.groq.com/openai/v1/chat/completions", cfg.groq, "llama-3.3-70b-versatile", systemPrompt, userPrompt),
      engine: "Groq (Llama 3.3)"
    }) : null,
    openrouter: cfg.openrouter ? async () => ({
      text: await callOpenAICompatible("https://openrouter.ai/api/v1/chat/completions", cfg.openrouter, "openrouter/free", systemPrompt, userPrompt, { "HTTP-Referer": window.location.origin, "X-Title": "MH-PAGE" }),
      engine: "OpenRouter (Free)"
    }) : null,
    grok: cfg.grok ? async () => ({
      text: await callOpenAICompatible("https://api.x.ai/v1/chat/completions", cfg.grok, "grok-3-mini", systemPrompt, userPrompt),
      engine: "xAI Grok"
    }) : null,
    openai: cfg.openai ? async () => ({
      text: await callOpenAICompatible("https://api.openai.com/v1/chat/completions", cfg.openai, "gpt-4o-mini", systemPrompt, userPrompt),
      engine: "ChatGPT (OpenAI)"
    }) : null,
    free: () => callKeylessFreeAI(systemPrompt, userPrompt)
  };

  const baseOrder = ["gemini", "groq", "openrouter", "grok", "openai", "free"];
  const order = cfg.provider !== "auto" && runners[cfg.provider]
    ? [cfg.provider, ...baseOrder.filter((k) => k !== cfg.provider)]
    : baseOrder;

  const errors = [];
  for (const name of order) {
    if (!runners[name]) continue;
    try { return await runners[name](); } catch (err) { errors.push(`${name}: ${err.message}`); }
  }
  throw new Error(`כל מנועי ה-AI נכשלו (${errors.join(" | ")}). מומלץ להזין מפתח חינמי בלשונית ✨ עוזר AI.`);
}

function extractJsonObject(raw) {
  const cleaned = String(raw || "").replace(/```json|```/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(match ? match[0] : cleaned);
}

// =========================================================================
// Firebase Cloud Sync & Auth
// =========================================================================
function startCloud() {
  if (!isFirebaseConfigured() || !navigator.onLine) return Promise.resolve(false);
  return firebaseStart ||= (async () => {
    try {
      const [core, authentication, database] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js')
      ]);
      ({ initializeApp } = core);
      ({ getAuth, signInWithPopup, signInWithRedirect, getRedirectResult,
        GoogleAuthProvider, signOut, onAuthStateChanged } = authentication);
      ({ initializeFirestore, getFirestore, memoryLocalCache, doc, getDoc, getDocs,
        setDoc, deleteDoc, collection, onSnapshot, query, orderBy, writeBatch, runTransaction, getDocFromServer, getDocsFromServer, serverTimestamp, Bytes } = database);
      return initFirebase();
    } catch (err) {
      console.warn('Firebase SDK unavailable', err);
      setCloudStatus('offline', 'הענן לא זמין כרגע');
      return false;
    }
  })().then(ok => { if (!ok) firebaseStart = null; return ok; });
}

function initFirebase() {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    try {
      db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true });
    } catch {
      db = getFirestore(app);
    }

    getRedirectResult(auth).then((res) => {
      if (isVerifiedAdmin(res?.user)) {
        showToast("✅ התחברת בהצלחה ל-MH-PAGE", "success");
      }
    }).catch((err) => {
      if (err?.code && err.code !== "auth/popup-closed-by-user") {
        showToast(`❌ שגיאת התחברות: ${err.message}`, "error");
      }
    });

    onSnapshot(doc(db, 'siteConfig', 'main'), { includeMetadataChanges: true }, (snap) => {
      if (snap.metadata?.hasPendingWrites || snap.metadata?.fromCache) {
        setCloudStatus('offline', 'ממתין לאישור מהענן');
        return;
      }
      state.cloudRawConfig = snap.exists() ? snap.data() : null;
      const saved = mergeSiteConfig(state.cloudRawConfig || {});
      fastCache.set(publicCacheKey('config'), saved);
      if (!state.liveEditSession) {
        state.config = saved;
        renderAllPublicSections();
      }
      setCloudStatus('online', 'מסונכרן לענן ✓');
    }, () => setCloudStatus('offline', 'הענן לא זמין. מציג את העותק האחרון.'));

    onSnapshot(collection(db, 'projects'), { includeMetadataChanges: true }, (snap) => {
      if (snap.metadata?.hasPendingWrites || snap.metadata?.fromCache) return;
      state.cloudProjects = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      fastCache.set(publicCacheKey('cloudProjects'), state.cloudProjects);
      if (!state.liveEditSession) rebuildMergedProjects();
    }, () => setCloudStatus('offline', 'אין גישה לפרויקטים בענן.'));

    onAuthStateChanged(auth, (user) => {
      if (state.user?.uid !== user?.uid || (state.isAdmin && !isVerifiedAdmin(user))) clearAdminSession();
      state.user = user;
      state.isAdmin = isVerifiedAdmin(user);
      updateAdminUiState();
      backupUi?.sessionChanged();
      if (user && $('cloud-backup-modal')?.classList.contains('open')) $('mh-cloud-check')?.focus();

      if (state.isAdmin) {
        storage.setItem(ADMIN_KNOWN_KEY, "1");
        closeModal("admin-login-modal", { skipHistoryBack: true });
        closeModal("legal-notice-modal", { skipHistoryBack: true });
        subscribeToMessages();
        subscribeToAdminSecrets();
        const legacy = $('ai-load-legacy-btn');
        if (legacy) legacy.hidden = firebaseConfig.projectId !== DEFAULT_FIREBASE_CONFIG.projectId || !storage.getItem(AI_CFG_KEY);
      } else {
        maybeShowFirstVisitLegalNotice();
        if (state.unsubMessages) { state.unsubMessages(); state.unsubMessages = null; }
        if (state.unsubAdminSecrets) { state.unsubAdminSecrets(); state.unsubAdminSecrets = null; }
        state.messages = [];
        if (user && !state.isAdmin) {
          populateAiSettingsUi();
          const warn = $("admin-login-warning");
          if (warn) {
            warn.style.display = "block";
            warn.textContent = `לחשבון ${user.email} אין הרשאת ניהול ב-MH-PAGE.`;
          }
        }
      }
    });
    return true;
  } catch (err) {
    console.warn('Firebase init failed:', err);
    return false;
  }
}

function clearAdminSession() {
  state.unsubMessages?.(); state.unsubMessages = null;
  state.unsubAdminSecrets?.(); state.unsubAdminSecrets = null;
  state.messages = [];
  state.adminAiConfig = null;
  state.draftConfig = state.draftProjects = state.lastJsonRollback = null;
  state.studioAiDirty = false;
  if ($('ai-load-legacy-btn')) $('ai-load-legacy-btn').hidden = true;
  closeModal('admin-studio-modal', { force: true });
  ['admin-messages-list', 'admin-firebase-editor', 'live-edit-fields'].forEach(id => $(id)?.replaceChildren());
  ['ai-sandbox-input', 'ai-sandbox-output'].forEach(id => { if ($(id)) $(id).value = ''; });
  ['new-messages-badge', 'tab-messages-count'].forEach(id => { if ($(id)) { $(id).hidden = true; $(id).textContent = ''; } });
  populateAiSettingsUi();
}

function subscribeToMessages() {
  if (!db || !state.isAdmin) return;
  if (state.unsubMessages) state.unsubMessages();
  const uid = state.user.uid;
  const q = query(collection(db, 'messages'), orderBy('createdAt', 'desc'));
  state.unsubMessages = onSnapshot(q, (snap) => {
    if (!state.isAdmin || state.user?.uid !== uid) return;
    state.messages = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    const newCount = state.messages.filter((m) => m.status === "new").length;
    ["new-messages-badge", "tab-messages-count"].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.textContent = String(newCount);
      el.hidden = newCount === 0;
    });
    if ($('admin-studio-modal')?.classList.contains('open')) renderAdminMessages();
  }, () => {
    if (state.user?.uid !== uid) return;
    state.messages = [];
    const host = $('admin-messages-list');
    if (host) host.textContent = 'אין גישה לתיבת ההודעות. בדקו את החיבור וההרשאות.';
  });
}

function updateAdminUiState() {
  const bar = $("admin-bar");
  if (bar) bar.hidden = !state.isAdmin;
  document.body.classList.toggle("admin-logged-in", state.isAdmin);
  if (!state.isAdmin && state.liveEditMode) setLiveEditMode(false);
  if (state.isAdmin && state.user && $("admin-user-label")) {
    $("admin-user-label").textContent = `מחובר: ${state.user.displayName || state.user.email}`;
  }
}

async function handleGoogleAdminLogin(forBackup = false) {
  const warn = $(forBackup === true ? 'mh-cloud-status' : 'admin-login-warning');
  if (!auth) {
    const ready = await startCloud();
    if (ready && auth) return handleGoogleAdminLogin(forBackup);
    if (warn) {
      warn.style.display = 'block';
      warn.textContent = !navigator.onLine ? 'אין חיבור לרשת. ההתחברות לניהול דורשת אינטרנט.' :
        'החיבור לענן עדיין לא זמין. נסו שוב, או רעננו לאחר שחזר החיבור. אם הבעיה נמשכת, בדקו את הגדרות Firebase.';
    }
    return;
  }
  if (warn) { warn.textContent = ''; warn.style.display = forBackup === true ? '' : 'none'; }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const result = await signInWithPopup(auth, provider);
    if (isVerifiedAdmin(result?.user) || forBackup === true && result?.user) showToast('✅ התחברת בהצלחה ל-MH-PAGE', 'success');
  } catch (err) {
    if (err.code === "auth/popup-closed-by-user") return;
    if (
      err.code === "auth/popup-blocked" ||
      err.code === "auth/cancelled-popup-request" ||
      err.code === "auth/operation-not-supported-in-this-environment"
    ) {
      showToast("🔄 מעביר למסך התחברות Google...");
      try {
        await signInWithRedirect(auth, provider);
      } catch (reErr) {
        if (warn) { warn.style.display = "block"; warn.textContent = `שגיאת התחברות: ${reErr?.message || err.message}`; }
      }
      return;
    }
    if (warn) {
      warn.style.display = "block";
      warn.textContent = err.code === "auth/unauthorized-domain"
        ? `הדומיין ${location.hostname} אינו מורשה ב-Firebase Console (Authentication ← Settings ← Authorized domains).`
        : `שגיאת התחברות: ${err.message}`;
    }
  }
}

// =========================================================================
// Live Inline Edit Mode (✏️ ליד כל טקסט ותמונה)
// =========================================================================
function setLiveEditMode(enabled) {
  const next = Boolean(enabled && state.isAdmin);
  const was = state.liveEditMode;
  state.liveEditMode = next;

  if (next && !was) {
    state.liveSessionSnapshot = {
      config: structuredClone(state.config),
      projects: structuredClone(state.projects),
      cloudProjects: structuredClone(state.cloudProjects)
    };
    state.liveSessionDirty = false;
    state.clickTextEditEnabled = true;
  } else if (!next) {
    state.liveSessionSnapshot = null;
    state.liveSessionDirty = false;
    closeCmsContextMenu();
  }

  document.body.classList.toggle("live-edit-mode", state.liveEditMode);
  document.body.classList.toggle("cms-text-edit-mode", state.liveEditMode && state.clickTextEditEnabled);
  if ($("floating-edit-dock")) $("floating-edit-dock").hidden = !state.liveEditMode;
  if ($("dock-click-text-btn")) $("dock-click-text-btn").classList.toggle("is-active", state.clickTextEditEnabled);

  const btn = $("toggle-live-edit-btn");
  if (btn) {
    btn.classList.toggle("is-active", state.liveEditMode);
    btn.textContent = state.liveEditMode ? "✅ שמור וצא מעריכה" : "🪄 מצב עריכה חי בדף";
  }
  if (state.liveEditMode) {
    mountLiveEditPencils();
    showToast("✏️ מצב עריכה חי פעיל: לחץ על עיפרון, על טקסט מסומן או לחיצה ארוכה / קליק ימני על כל אלמנט!", "success");
  } else {
    closeLiveEditDrawer(true, { skipHistoryBack: true });
    document.querySelectorAll(".live-edit-pencil").forEach((el) => el.remove());
    document.querySelectorAll("[data-live-editable]").forEach((el) => {
      el.removeAttribute("data-live-editable");
      el.classList.remove("live-editing-active");
    });
    document.querySelectorAll('[data-visual-edit]').forEach(el => {
      if (el.dataset.visualTab) { el.removeAttribute('tabindex'); delete el.dataset.visualTab; }
      delete el.dataset.visualEdit;
      visualEditors.delete(el);
    });
    restartHeroAutoplay();
  }
}

async function finishLiveEditAndSave() {
  if (!state.isAdmin || !state.liveEditMode) {
    setLiveEditMode(false);
    return;
  }
  if (!$('live-edit-drawer')?.hidden && $('live-edit-save-btn')) {
    if ($('live-edit-save-btn').disabled) return;
    await $('live-edit-save-btn').onclick?.();
    if (!$('live-edit-drawer')?.hidden) return; // a failed drawer save stays open
  }
  // Object drawers and explicit context actions perform their own writes. Never upload
  // the entire live preview again on exit, especially after a conflicting write.
  setLiveEditMode(false);
}

async function discardLiveEditAndExit() {
  if (!state.isAdmin || !state.liveEditMode) {
    setLiveEditMode(false);
    return;
  }
  const snap = state.liveSessionSnapshot;
  const hasDiff = Boolean(snap) && (
    state.liveSessionDirty ||
    !$("live-edit-drawer")?.hidden ||
    JSON.stringify(state.config) !== JSON.stringify(snap.config) ||
    JSON.stringify(state.cloudProjects) !== JSON.stringify(snap.cloudProjects || [])
  );
  if (hasDiff && !confirm('לצאת ולבטל את העריכה הנוכחית? שינויים שכבר פורסמו יישארו באתר.')) return;
  closeLiveEditDrawer(true, { skipHistoryBack: true });
  closeCmsContextMenu();
  if (state.cloudRawConfig !== undefined) state.config = mergeSiteConfig(state.cloudRawConfig || {});
  rebuildMergedProjects();
  renderAllPublicSections();
  setLiveEditMode(false);
  showToast('יצאת ממצב עריכה. שינויים שכבר פורסמו נשארו באתר.');
}

function openDirectTextOverrideDrawer(el, title = "עריכת טקסט ישירה") {
  const key = el?.dataset?.cmsText;
  if (!key) return;
  const cms = ensureCms();
  const linked = (el.tagName === "LABEL" && el.htmlFor) ? $(el.htmlFor) : null;
  const hasPh = Boolean(linked && linked.dataset.cmsPlaceholderKey);

  const fields = [
    {
      label: "טקסט חדש (השאר ריק לאיפוס לברירת המחדל)",
      type: "textarea",
      rows: 2,
      get: () => cms.textOverrides?.[key] ?? el.dataset.cmsDefaultText ?? el.textContent.replace(/✏️/g, "").trim(),
      set: (v) => {
        const c = ensureCms();
        if (v.trim()) c.textOverrides[key] = v.trim();
        else delete c.textOverrides[key];
      }
    }
  ];
  if (hasPh) {
    const phKey = linked.dataset.cmsPlaceholderKey;
    fields.push({
      label: "טקסט רמז (Placeholder) בתוך השדה (ריק = ברירת מחדל)",
      type: "textarea",
      rows: 2,
      get: () => ensureCms().textOverrides?.[phKey] ?? linked.placeholder ?? "",
      set: (v) => {
        const c = ensureCms();
        if (v.trim()) c.textOverrides[phKey] = v.trim();
        else delete c.textOverrides[phKey];
      }
    });
  }
  openLiveEditDrawer({ el, title, type: "config", fields });
}

let activeInspectedEl = null;

function closeCmsContextMenu() {
  if ($("cms-ctx-backdrop")) $("cms-ctx-backdrop").hidden = true;
  if (activeInspectedEl) {
    activeInspectedEl.classList.remove("cms-inspected-target");
    activeInspectedEl = null;
  }
}

async function quickSaveConfigNow(msg = "✅ השינוי נשמר ופורסם!") {
  state.liveSessionDirty = true;
  renderAllPublicSections();
  if (db && state.isAdmin) {
    if (new Blob([JSON.stringify(state.config)]).size > 980000) {
      showToast("⚠️ הנתונים חורגים ממגבלת 1MB בענן — הקטן תמונות לפני שמירה.", "error");
      return;
    }
    try {
      await setDoc(doc(db, "siteConfig", "main"), sanitizeConfigEmails(state.config));
      setCloudStatus("online", "מסונכרן לענן ✓");
      showToast(msg, "success");
    } catch (err) {
      showToast(`❌ שגיאת שמירה בענן: ${err.message}`, "error");
    }
  }
}

function resolveLiveObjectMenu(rawEl) {
  if (!rawEl || rawEl.closest(".modal-backdrop, #cms-ctx-backdrop, #floating-edit-dock, #live-edit-drawer, #admin-bar, #toast-container, #scroll-dock, #lightbox")) {
    return null;
  }
  const specific = rawEl.closest('[data-visual-edit]');
  const visual = visualEditors.get(specific);
  if (visual) return { el: specific, title: visual.title, actions: [{ icon: '✏️', label: visual.title, primary: true, run: visual.run }] };
  const cms = ensureCms();
  const triggerPencil = (el) => () => el?.querySelector(":scope > .live-edit-pencil")?.click();

  // 1. לוגו האתר
  const brand = rawEl.closest(".brand-logo");
  if (brand) {
    return {
      el: brand,
      title: "🏷️ לוגו ושם האתר",
      sub: `${state.config.profile.brandKicker || "MH-PAGE"} – ${state.config.profile.brandFirst} ${state.config.profile.brandLast}`,
      actions: [
        { icon: "📷", label: "החלף תמונת לוגו (מהמכשיר)", primary: true, run: () => $("cms-brand-icon-input")?.click() },
        { icon: "✏️", label: "ערוך שם, מותג ותת-כותרת", run: triggerPencil(brand) },
        { icon: "🎨", label: "ערוך צבעים ועיצוב האתר", run: () => { openAdminStudio(); switchAdminTab("panel-design"); } }
      ]
    };
  }

  // 1.5 כפתורי הסרגל העליון
  const hdrGh = rawEl.closest("#header-github-btn");
  if (hdrGh) {
    return {
      el: hdrGh, title: "🐙 כפתור GitHub בסרגל העליון", sub: state.config.profile.githubUrl || "",
      actions: [{ icon: "✏️", label: "ערוך כיתוב וקישור GitHub", primary: true, run: triggerPencil(hdrGh) }]
    };
  }
  const hdrContact = rawEl.closest("#header-contact-btn");
  if (hdrContact) {
    return {
      el: hdrContact, title: "✉️ כפתור 'דבר איתי' בסרגל העליון", sub: hdrContact.textContent.replace(/✏️/g, "").trim(),
      actions: [{ icon: "✏️", label: "ערוך כיתוב הכפתור", primary: true, run: () => openDirectTextOverrideDrawer(hdrContact) }]
    };
  }

  // 1.7 כפתורי ה-CTA באזור הפתיחה (כיתוב + יעד)
  const heroCta = rawEl.closest("#hero-primary-cta, #hero-secondary-cta");
  if (heroCta) {
    const isPrim = heroCta.id === "hero-primary-cta";
    const txtKey = isPrim ? "primaryCta" : "secondaryCta";
    const urlKey = isPrim ? "primaryCtaUrl" : "secondaryCtaUrl";
    return {
      el: heroCta,
      title: `🔘 כפתור פתיחה ${isPrim ? "ראשי" : "משני"}`,
      sub: heroCta.textContent.trim(),
      actions: [
        {
          icon: "✏️", label: "ערוך כיתוב ויעד כפתור", primary: true,
          run: () => openLiveEditDrawer({
            el: heroCta, title: "עריכת כפתור פתיחה", type: "config",
            fields: [
              { label: "כיתוב הכפתור", get: () => state.config.hero[txtKey] || "", set: (v) => state.config.hero[txtKey] = v },
              { label: "יעד (קישור או #סקציה)", dir: "ltr", get: () => state.config.hero[urlKey] || "", set: (v) => state.config.hero[urlKey] = v.trim() }
            ]
          })
        }
      ]
    };
  }

  // 2. תפריט ניווט עליון / תחתון
  const navLink = rawEl.closest(".main-nav a[href^='#'], .footer-links a[href^='#']");
  if (navLink) {
    const secKey = navLink.getAttribute("href").slice(1);
    const cur = cms.navLinks?.[secKey] || { label: navLink.textContent.trim(), visible: true };
    return {
      el: navLink,
      title: `🧭 קישור תפריט: ${cur.label}`,
      sub: "עריכת שם, הסתרה או עריכת כל התפריט",
      actions: [
        {
          icon: "✏️", label: "ערוך שם הקישור בתפריט", primary: true,
          run: () => openLiveEditDrawer({
            el: navLink, title: `עריכת קישור: ${cur.label}`, type: "config",
            fields: [{ label: "שם בתפריט", get: () => ensureCms().navLinks[secKey].label, set: (v) => ensureCms().navLinks[secKey].label = v }]
          })
        },
        { icon: "🧭", label: "ערוך את כל התפריט העליון בבת אחת", run: () => openTopNavLiveEdit($("main-nav")) },
        {
          icon: "👁️", label: "הסתר קישור זה מהתפריט", danger: true,
          run: () => { ensureCms().navLinks[secKey].visible = false; quickSaveConfigNow("👁️ הקישור הוסתר מהתפריט"); }
        }
      ]
    };
  }
  const mainNav = rawEl.closest("#main-nav");
  if (mainNav) {
    return {
      el: mainNav, title: "🧭 תפריט הניווט העליון", sub: "שמות והצגה/הסתרה של כל הקישורים",
      actions: [{ icon: "✏️", label: "ערוך את כל פריטי התפריט", primary: true, run: () => openTopNavLiveEdit(mainNav) }]
    };
  }

  // 3. פס הודעה / HTML מותאם
  const ann = rawEl.closest("#site-announcement-bar");
  if (ann) {
    return {
      el: ann, title: "📢 פס הודעה עליון", sub: "הודעה לכל המבקרים",
      actions: [
        { icon: "✏️", label: "ערוך נוסח וצבע הודעה", primary: true, run: () => { openAdminStudio(); switchAdminTab("panel-design"); } },
        { icon: "👁️", label: "הסתר פס הודעה", danger: true, run: () => { ensureCms().announcement.enabled = false; quickSaveConfigNow("פס ההודעה הוסתר"); } }
      ]
    };
  }
  const cHtml = rawEl.closest("#cms-custom-html-top, #cms-custom-html-bottom");
  if (cHtml) {
    return {
      el: cHtml, title: "⚡ קוד HTML מותאם (Firebase)", sub: "נשמר ורץ מהענן",
      actions: [{ icon: "🔥", label: "ערוך HTML / JS בלשונית Firebase", primary: true, run: () => { openAdminStudio(); switchAdminTab("panel-firebase"); } }]
    };
  }

  // 4. כפתורי סינון קטגוריות (פרויקטים + דברים מעניינים)
  const projFilterBtn = rawEl.closest("#project-filters .filter-btn");
  if (projFilterBtn) {
    const catKey = projFilterBtn.dataset.cat;
    if (catKey === "__ALL__") {
      return {
        el: projFilterBtn,
        title: `🏷️ כפתור סינון: ${cms.allProjectCategoryLabel || "הכל"}`,
        sub: "כפתור הצגת כל הפרויקטים",
        actions: [
          { icon: "✏️", label: "ערוך כיתוב כפתור זה", primary: true, run: () => openAllProjectCatLiveEdit(projFilterBtn) },
          { icon: "🏷️", label: "ערוך את כל קטגוריות הפרויקטים", run: () => openAllProjectCategoriesLiveEdit($("project-filters")) },
          { sep: true },
          { icon: "👁️", label: "הסתר סרגל סינון פרויקטים", danger: true, run: () => { ensureCms().visibility.showProjectFilters = false; quickSaveConfigNow("👁️ סרגל הסינון הוסתר"); } }
        ]
      };
    }
    return {
      el: projFilterBtn,
      title: `🏷️ קטגוריית פרויקטים: ${catKey}`,
      sub: "שינוי השם מעדכן את כל הפרויקטים בקטגוריה זו",
      actions: [
        { icon: "✏️", label: `שנה שם קטגוריה "${catKey}"`, primary: true, run: () => openProjectCategoryLiveEdit(projFilterBtn, catKey) },
        { icon: "→", label: "הזז ימינה", run: () => moveCategory("projects", catKey, -1) },
        { icon: "←", label: "הזז שמאלה", run: () => moveCategory("projects", catKey, 1) },
        { sep: true },
        { icon: "🏷️", label: "ערוך את כל קטגוריות הפרויקטים", run: () => openAllProjectCategoriesLiveEdit($("project-filters")) },
        { icon: "👁️", label: "הסתר סרגל סינון פרויקטים", danger: true, run: () => { ensureCms().visibility.showProjectFilters = false; quickSaveConfigNow("👁️ סרגל הסינון הוסתר"); } }
      ]
    };
  }

  const curFilterBtn = rawEl.closest("#curated-filters .filter-btn");
  if (curFilterBtn) {
    const catKey = curFilterBtn.dataset.curCat;
    if (catKey === "__ALL__") {
      return {
        el: curFilterBtn,
        title: `🏷️ כפתור סינון: ${cms.allCuratedCategoryLabel || "הכל"}`,
        sub: "כפתור הצגת כל ההמלצות",
        actions: [
          { icon: "✏️", label: "ערוך כיתוב כפתור זה", primary: true, run: () => openAllCuratedCatLiveEdit(curFilterBtn) },
          { icon: "👁️", label: "הסתר סרגל סינון המלצות", danger: true, run: () => { ensureCms().visibility.showCuratedFilters = false; quickSaveConfigNow("👁️ סרגל הסינון הוסתר"); } }
        ]
      };
    }
    return {
      el: curFilterBtn,
      title: `🏷️ קטגוריית המלצות: ${catKey}`,
      sub: "שינוי השם מעדכן את כל ההמלצות בקטגוריה זו",
      actions: [
        { icon: "✏️", label: `שנה שם קטגוריה "${catKey}"`, primary: true, run: () => openCuratedCategoryLiveEdit(curFilterBtn, catKey) },
        { icon: "→", label: "הזז ימינה", run: () => moveCategory("curated", catKey, -1) },
        { icon: "←", label: "הזז שמאלה", run: () => moveCategory("curated", catKey, 1) },
        { icon: "👁️", label: "הסתר סרגל סינון המלצות", danger: true, run: () => { ensureCms().visibility.showCuratedFilters = false; quickSaveConfigNow("👁️ סרגל הסינון הוסתר"); } }
      ]
    };
  }

  // 5. כרטיסי רשימות (פרויקטים, נתונים, תחומי עניין, דברים מעניינים, היילייטס, שאלות)
  const makeArrayMenu = (card, arr, idx, label, icon, addFactory, visKey = null) => {
    const move = (dir) => {
      const t = idx + dir;
      if (t < 0 || t >= arr.length) return;
      [arr[idx], arr[t]] = [arr[t], arr[idx]];
      quickSaveConfigNow("✅ הסדר עודכן ונשמר!");
    };
    return {
      el: card,
      title: `${icon} ${label} #${idx + 1}`,
      sub: (arr[idx]?.title || arr[idx]?.value || arr[idx]?.question || "").trim(),
      actions: [
        { icon: "✏️", label: `ערוך ${label} בזמן אמת`, primary: true, run: triggerPencil(card) },
        { icon: "↑", label: "הזז קדימה", run: () => move(-1) },
        { icon: "↓", label: "הזז אחורה", run: () => move(1) },
        { icon: "📑", label: `שכפל ${label}`, run: () => { const c = structuredClone(arr[idx]); if (c.id) c.id = `item-${Date.now()}`; arr.splice(idx + 1, 0, c); quickSaveConfigNow("📑 שוכפל ונשמר!"); } },
        { sep: true },
        { icon: "➕", label: `הוסף ${label} חדש`, run: () => { arr.push(addFactory()); quickSaveConfigNow(`➕ נוסף ${label} חדש!`); } },
        { icon: "🗑️", label: `מחק ${label}`, danger: true, run: () => { if (!confirm(`למחוק את ${label} #${idx + 1}?`)) return; arr.splice(idx, 1); quickSaveConfigNow("🗑️ נמחק ונשמר!"); } },
        ...(visKey ? [{ icon: "👁️", label: "הסתר סקציה זו לגמרי", danger: true, run: () => { ensureCms().visibility[visKey] = false; quickSaveConfigNow("👁️ הסקציה הוסתרה (ניתן להחזיר בסטודיו ← עיצוב)"); } }] : [])
      ]
    };
  };

  const statCard = rawEl.closest("#stats-grid .stat-item");
  if (statCard) {
    const i = Array.from(document.querySelectorAll("#stats-grid .stat-item")).indexOf(statCard);
    if (i >= 0) return makeArrayMenu(statCard, state.config.stats, i, "נתון מהיר", "📊", () => ({ value: "חדש", label: "תיאור קצר" }), "showStats");
  }
  const projCard = rawEl.closest("#projects-grid .project-card");
  if (projCard) {
    const proj = state.projects.find((p) => String(p.id) === String(projCard.dataset.projectId));
    if (proj) {
      return {
        el: projCard,
        title: `🚀 פרויקט: ${proj.title || "ללא כותרת"}`,
        sub: proj.category || "פרויקטים",
        actions: [
          { icon: "✏️", label: "ערוך פרויקט, תמונה וקישור", primary: true, run: () => openProjectLiveEdit(projCard, proj) },
          {
            icon: "🔗", label: "ערוך כיתוב כפתור 'פתח אפליקציה'",
            run: () => openLiveEditDrawer({
              el: projCard, title: "עריכת כיתוב כפתור פתיחה", type: "config",
              fields: [{ label: "טקסט הכפתור", get: () => ensureCms().openAppBtnText, set: (v) => ensureCms().openAppBtnText = v }]
            })
          },
          { icon: "➕", label: "הוסף פרויקט חדש", run: () => $("admin-add-project-btn")?.click() },
          { icon: "⚙️", label: "נהל את כל תמונות הפרויקט בסטודיו", run: () => { openAdminStudio(); switchAdminTab("panel-projects"); } },
          { sep: true },
          {
            icon: "🗑️", label: "הסר פרויקט מהאתר", danger: true,
            run: async () => {
              if (!confirm(`להסיר את "${proj.title}" מהאתר?`)) return;
              state.liveSessionDirty = true;
              if (String(proj.id).startsWith("auto-img-") || (DEFAULT_PROJECTS || []).some((d) => String(d.id) === String(proj.id))) {
                await setDoc(doc(db, "projects", String(proj.id)), { title: "[הוסתר]", category: "", status: "", liveUrl: "", repoUrl: "", tags: [], description: "", image: "", images: [], order: 9999, hidden: true });
              } else {
                await deleteDoc(doc(db, "projects", String(proj.id)));
              }
              showToast("🗑️ הפרויקט הוסר", "success");
            }
          }
        ]
      };
    }
  }
  const intCard = rawEl.closest("#interests-grid .service-card");
  if (intCard) {
    const i = Array.from(document.querySelectorAll("#interests-grid .service-card")).indexOf(intCard);
    if (i >= 0) return makeArrayMenu(intCard, state.config.interests, i, "תחום עניין", "🎯", () => ({ id: `int-${Date.now()}`, icon: "sparkles", title: "תחום חדש", description: "", url: "", linkLabel: "" }), "showInterests");
  }
  const curCard = rawEl.closest("#curated-grid .curated-card");
  if (curCard) {
    const i = Number(curCard.dataset.curatedIdx);
    if (i >= 0 && state.config.curated?.[i]) {
      const m = makeArrayMenu(curCard, state.config.curated, i, "פריט מעניין", "💡", () => ({ id: `cur-${Date.now()}`, title: "פריט חדש", category: "כלים", description: "", url: "", note: "" }), "showCurated");
      m.actions.splice(1, 0, {
        icon: "🔗", label: "ערוך כיתוב כפתור 'פתח'",
        run: () => openLiveEditDrawer({
          el: curCard, title: "עריכת כיתוב כפתור פתיחה", type: "config",
          fields: [{ label: "טקסט הכפתור", get: () => ensureCms().openCuratedBtnText, set: (v) => ensureCms().openCuratedBtnText = v }]
        })
      });
      return m;
    }
  }
  const hlCard = rawEl.closest("#highlights-grid .process-card");
  if (hlCard) {
    const i = Array.from(document.querySelectorAll("#highlights-grid .process-card")).indexOf(hlCard);
    if (i >= 0) return makeArrayMenu(hlCard, state.config.highlights, i, "כרטיס גישה/כלים", "⚡", () => ({ badge: "⚡", title: "כותרת חדשה", description: "" }), "showHighlights");
  }
  const faqCard = rawEl.closest("#faq-list .faq-item");
  if (faqCard) {
    const i = Array.from(document.querySelectorAll("#faq-list .faq-item")).indexOf(faqCard);
    if (i >= 0) return makeArrayMenu(faqCard, state.config.faqs, i, "שאלה נפוצה", "❓", () => ({ question: "שאלה חדשה?", answer: "" }), "showFaq");
  }

  // 6. כותרת סקציה + הסתרה
  const secHdr = rawEl.closest(".section-header");
  if (secHdr) {
    const sec = secHdr.closest("section");
    const visMap = { projects: "showProjects", interests: "showInterests", curated: "showCurated", highlights: "showHighlights", faq: "showFaq", contact: "showContact" };
    const visKey = sec?.id ? visMap[sec.id] : null;
    return {
      el: secHdr, title: "📝 כותרת סקציה", sub: secHdr.querySelector("h2")?.textContent?.trim() || "",
      actions: [
        { icon: "✏️", label: "ערוך כותרת ותיאור הסקציה", primary: true, run: triggerPencil(secHdr) },
        ...(sec?.id && REORDERABLE_SECTIONS.includes(sec.id) ? [
          { icon: "↑", label: "הזז סקציה למעלה", run: () => moveSectionLive(sec.id, -1) },
          { icon: "↓", label: "הזז סקציה למטה", run: () => moveSectionLive(sec.id, 1) }
        ] : []),
        ...(visKey ? [{ icon: "👁️", label: "הסתר סקציה זו מהאתר", danger: true, run: () => { ensureCms().visibility[visKey] = false; quickSaveConfigNow("👁️ הסקציה הוסתרה (ניתן להחזיר בסטודיו ← עיצוב)"); } }] : [])
      ]
    };
  }

  // 7. כל אלמנט עם עיפרון / טקסט סרוק
  const liveEl = rawEl.closest("[data-live-editable]");
  if (liveEl) {
    const pen = liveEl.querySelector(":scope > .live-edit-pencil");
    return {
      el: liveEl, title: "✏️ אובייקט ניתן לעריכה", sub: (pen?.title || "").replace(/^ערוך:\s*/, ""),
      actions: [
        { icon: "✏️", label: pen?.title || "ערוך אלמנט זה", primary: true, run: () => pen?.click() },
        { icon: "⚙️", label: "פתח ניהול מלא", run: () => openAdminStudio() }
      ]
    };
  }
  const txtEl = rawEl.closest("[data-cms-text]");
  if (txtEl) {
    return {
      el: txtEl, title: "🎯 טקסט / תווית / כפתור", sub: txtEl.textContent.trim(),
      actions: [
        { icon: "✏️", label: "ערוך טקסט זה", primary: true, run: () => openDirectTextOverrideDrawer(txtEl) },
        { icon: "⚙️", label: "פתח ניהול מלא", run: () => openAdminStudio() }
      ]
    };
  }

  return {
    el: null, title: "🛠️ ניהול MH-PAGE", sub: "שליטה מלאה בכל חלקי האתר",
    actions: [
      { icon: "🎨", label: "עיצוב, לוגו, צבעים, זכויות ו-CSS חי", primary: true, run: () => { openAdminStudio(); switchAdminTab("panel-design"); } },
      { icon: "🔥", label: "עורך Firebase וקוד חי", run: () => { openAdminStudio(); switchAdminTab("panel-firebase"); } },
      { icon: "⚙️", label: "פתח מערכת ניהול מלאה", run: () => openAdminStudio() }
    ]
  };
}

function openCmsContextMenu(targetEl, clientX, clientY) {
  const resolved = resolveLiveObjectMenu(targetEl);
  if (!resolved || !resolved.actions?.length) return;

  const exactTxt = targetEl?.closest?.("[data-cms-text]");
  if (exactTxt && exactTxt !== resolved.el) {
    const rawTxt = exactTxt.textContent.trim();
    const copy = resolved.actions.map((a) => ({ ...a, primary: false }));
    copy.unshift(
      { icon: "✏️", label: `ערוך טקסט זה: "${rawTxt}"`, primary: true, run: () => openDirectTextOverrideDrawer(exactTxt) },
      { sep: true }
    );
    resolved.actions = copy;
    resolved.el = exactTxt;
  }

  closeCmsContextMenu();
  const backdrop = $("cms-ctx-backdrop");
  const menu = $("cms-ctx-menu");
  const list = $("cms-ctx-actions");
  if (!backdrop || !menu || !list) return;

  if (resolved.el) {
    activeInspectedEl = resolved.el;
    activeInspectedEl.classList.add("cms-inspected-target");
  }
  $("cms-ctx-title").textContent = resolved.title;
  $("cms-ctx-sub").textContent = resolved.sub || "";
  list.innerHTML = "";

  resolved.actions.forEach((act) => {
    if (act.sep) {
      const sep = document.createElement("div");
      sep.className = "cms-ctx-sep";
      list.appendChild(sep);
      return;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cms-ctx-btn ${act.primary ? "is-primary" : ""} ${act.danger ? "is-danger" : ""}`;
    btn.innerHTML = `<span style="font-size:1.05rem;width:22px;text-align:center;">${escapeHtml(act.icon || "•")}</span><span>${escapeHtml(act.label)}</span>`;
    btn.onclick = () => { closeCmsContextMenu(); act.run?.(); };
    list.appendChild(btn);
  });

  backdrop.hidden = false;
  if (window.innerWidth > 768) {
    const mw = menu.offsetWidth || 310;
    const mh = menu.offsetHeight || 260;
    menu.style.left = `${Math.max(12, Math.min(window.innerWidth - mw - 12, clientX))}px`;
    menu.style.top = `${Math.max(12, Math.min(window.innerHeight - mh - 12, clientY))}px`;
    menu.style.right = "auto";
    menu.style.bottom = "auto";
  }
}

function initUniversalObjectEditor() {
  const backdrop = $("cms-ctx-backdrop");
  const ring = $("cms-hold-ring");
  if (!backdrop) return;

  $("cms-ctx-close-btn")?.addEventListener("click", closeCmsContextMenu);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeCmsContextMenu(); });

  let holdTimer = null, ringTimer = null, startX = 0, startY = 0, swallowClickUntil = 0;
  const cancelHold = () => {
    clearTimeout(holdTimer); clearTimeout(ringTimer);
    holdTimer = null; ringTimer = null;
    if (ring) ring.hidden = true;
  };

  document.addEventListener("pointerdown", (e) => {
    if (!state.liveEditMode) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest(".modal-backdrop, #cms-ctx-backdrop, #floating-edit-dock, #live-edit-drawer, #admin-bar, #toast-container, .live-edit-pencil")) return;
    if (!e.target.closest("[data-visual-edit], [data-cms-text], [data-live-editable]")) return;

    cancelHold();
    startX = e.clientX; startY = e.clientY;
    const pressed = e.target;
    ringTimer = setTimeout(() => {
      if (!ring) return;
      ring.style.left = `${startX}px`; ring.style.top = `${startY}px`; ring.hidden = false;
    }, 120);
    holdTimer = setTimeout(() => {
      cancelHold();
      swallowClickUntil = Date.now() + 450;
      navigator.vibrate?.(22);
      openCmsContextMenu(pressed, startX, startY);
    }, 450);
  }, { passive: true });

  document.addEventListener("pointermove", (e) => {
    if ((holdTimer || ringTimer) && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancelHold();
  }, { passive: true });
  document.addEventListener("pointerup", cancelHold, { passive: true });
  document.addEventListener("pointercancel", cancelHold, { passive: true });
  window.addEventListener("scroll", cancelHold, { passive: true });

  document.addEventListener("click", (e) => {
    if (Date.now() < swallowClickUntil && !e.target.closest("#cms-ctx-backdrop")) {
      e.preventDefault(); e.stopPropagation();
      return;
    }
    if (!state.liveEditMode) return;
    if (e.target.closest(".modal-backdrop, #cms-ctx-backdrop, #floating-edit-dock, #live-edit-drawer, #admin-bar, .live-edit-pencil, .filter-btn, .hero-slide-nav, .hero-dot, .faq-question, #menu-toggle")) return;
    const marked = e.target.closest('[data-visual-edit], [data-cms-text], [data-live-editable]');
    const entry = visualEditors.get(marked);
    if (entry && !entry.keepAction && state.clickTextEditEnabled) {
      e.preventDefault(); e.stopPropagation(); entry.run(); return;
    }

    const txtTarget = state.clickTextEditEnabled ? e.target.closest("[data-cms-text]") : null;
    if (txtTarget) {
      e.preventDefault(); e.stopPropagation();
      openDirectTextOverrideDrawer(txtTarget);
      return;
    }
    const pencil = marked?.querySelector(':scope > .live-edit-pencil');
    if (pencil && state.clickTextEditEnabled) {
      e.preventDefault(); e.stopPropagation(); pencil.click(); return;
    }
    const anchor = e.target.closest("a[href]");
    if (anchor) {
      const href = anchor.getAttribute("href") || "";
      if (!href.startsWith("#")) e.preventDefault();
    }
  }, true);

  document.addEventListener("contextmenu", (e) => {
    if (!state.liveEditMode || !e.target.closest('[data-visual-edit], [data-cms-text], [data-live-editable]')) return;
    if (e.target.closest('.modal-backdrop, #cms-ctx-backdrop, #floating-edit-dock, #live-edit-drawer, #admin-bar')) return;
    e.preventDefault();
    cancelHold();
    openCmsContextMenu(e.target, e.clientX, e.clientY);
  });
  document.addEventListener('keydown', e => {
    if (!state.liveEditMode || !e.target.matches('[data-visual-edit], [data-live-editable], [data-cms-text]')) return;
    if (!(e.key === 'ContextMenu' || e.key === 'F10' && e.shiftKey || e.key === 'Enter' && e.target.dataset.visualTab)) return;
    e.preventDefault();
    const box = e.target.getBoundingClientRect();
    openCmsContextMenu(e.target, box.left, box.bottom);
    $('cms-ctx-actions')?.querySelector('button')?.focus();
  });
}

function attachLivePencil(el, label, onClick) {
  if (!el) return;
  el.setAttribute("data-live-editable", "1");
  el.querySelector(":scope > .live-edit-pencil")?.remove();
  const pen = document.createElement("span");
  pen.className = "live-edit-pencil";
  pen.setAttribute("role", "button");
  pen.setAttribute("tabindex", "0");
  pen.title = `ערוך: ${label}`;
  pen.setAttribute("aria-label", `ערוך ${label}`);
  pen.textContent = "✏️";
  const trigger = (e) => { e.preventDefault(); e.stopPropagation(); onClick(el); };
  pen.addEventListener("click", trigger);
  pen.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") trigger(e); });
  el.appendChild(pen);
}

function ensureConfigReady() {
  state.config.profile = { ...DEFAULT_SITE_CONFIG.profile, ...(state.config.profile || {}) };
  state.config.hero = { ...DEFAULT_SITE_CONFIG.hero, ...(state.config.hero || {}) };
  state.config.sections = { ...DEFAULT_SECTIONS, ...(state.config.sections || {}) };
}

const visualEditors = new WeakMap();
function visualField(target, key, label, type = 'text', dir) {
  return { label, type, dir, get: () => target()[key] ?? '', set: v => { target()[key] = v; } };
}
function mountVisualEditors() {
  const mark = (el, title, run, keepAction = false) => {
    if (!el) return;
    if (!el.matches('a,button,input,select,textarea,[tabindex]')) {
      el.tabIndex = 0;
      el.dataset.visualTab = '1';
    }
    el.dataset.visualEdit = '1';
    visualEditors.set(el, { title, run: () => run(el), keepAction });
  };
  const drawer = (el, title, fields) => openLiveEditDrawer({ el, title, fields, type: 'config' });
  const cfg = () => state.config;
  const cms = () => ensureCms();
  const profile = () => cfg().profile;
  const hero = () => cfg().hero;
  const bind = (id, target, key, label, dir) => mark($(id), label, el => drawer(el, label, [visualField(target, key, label, 'text', dir)]));
  const viaPencil = (el, host, title, keepAction = false) => {
    if (!host?.querySelector(':scope > .live-edit-pencil')) return;
    mark(el, title, () => host.querySelector(':scope > .live-edit-pencil')?.click(), keepAction);
  };
  document.querySelectorAll('.main-nav a, .footer-links a').forEach(el => {
    const key = el.hash?.slice(1);
    if (!Object.hasOwn(cms().navLinks, key)) return;
    mark(el, 'עריכת פריט ניווט', a => drawer(a, 'עריכת פריט ניווט', [{
      label: 'כיתוב הפריט', type: 'toggle-text', get: () => cms().navLinks[key].label,
      set: v => { cms().navLinks[key].label = v; },
      getChecked: () => cms().navLinks[key].visible !== false,
      setChecked: v => { cms().navLinks[key].visible = v; }
    }, {
      label: 'מקום בתפריט הראשי', type: 'choice',
      choices: Object.keys(cms().navLinks).map((_, i) => [String(i), String(i+1)]),
      get: () => String([...new Set([...cms().navOrder, ...Object.keys(cms().navLinks)])].indexOf(key)),
      set: v => { const order = [...new Set([...cms().navOrder, ...Object.keys(cms().navLinks)])].filter(k => k !== key); order.splice(Number(v), 0, key); cms().navOrder = order; }
    }]));
  });
  for (const [id, base] of [['hero-primary-cta', 'primaryCta'], ['hero-secondary-cta', 'secondaryCta']]) {
    mark($(id), 'עריכת כפתור פתיחה', el => drawer(el, 'עריכת כפתור פתיחה', [
      visualField(hero, base, 'כיתוב הכפתור'), visualField(hero, base + 'Url', 'יעד (HTTPS או #סקציה)', 'text', 'ltr')
    ]));
  }
  mark(document.querySelector('.brand-mark'), 'עריכת תמונת לוגו', el => drawer(el, 'עריכת תמונת לוגו', [
    visualField(cms, 'brandIcon', 'תמונה מהמכשיר', 'image'), visualField(cms, 'brandIcon', 'כתובת תמונה', 'text', 'ltr')
  ]));
  bind('brand-kicker', profile, 'brandKicker', 'שם המותג');
  bind('brand-first', profile, 'brandFirst', 'שם פרטי');
  bind('brand-last', profile, 'brandLast', 'שם משפחה');
  bind('brand-subtitle', profile, 'subtitle', 'תיאור המותג');
  bind('contact-email-link', profile, 'email', 'כתובת דוא״ל', 'ltr');
  bind('contact-github-link', profile, 'githubUrl', 'קישור GitHub', 'ltr');
  bind('contact-location', profile, 'location', 'מיקום');
  bind('contact-status', profile, 'nowBuilding', 'סטטוס נוכחי');
  bind('hero-quick-prompt', hero, 'quickPrompt', 'כיתוב יצירת קשר');
  bind('hero-quick-email', profile, 'email', 'כתובת דוא״ל', 'ltr');
  bind('footer-year', profile, 'footerText', 'טקסט זכויות יוצרים');
  for (const [i, key] of [['linkedin', 'linkedinUrl'], ['youtube', 'youtubeUrl']]) {
    const a = [...document.querySelectorAll('#social-links a')].find(a => a.textContent.trim().toLowerCase().includes(i));
    mark(a, 'עריכת קישור חברתי', el => drawer(el, 'עריכת קישור חברתי', [visualField(profile, key, 'כתובת קישור', 'text', 'ltr')]));
  }
  const announcement = () => cms().announcement;
  mark($('site-announcement-text'), 'עריכת פס הודעה', el => drawer(el, 'עריכת פס הודעה', [
    visualField(announcement, 'enabled', 'הצג באתר', 'checkbox'), visualField(announcement, 'text', 'תוכן ההודעה', 'textarea'),
    { label: 'סגנון הודעה', type: 'choice', choices: [['accent','רגיל'], ['success','הצלחה'], ['warning','התראה'], ['danger','חשוב']], get: () => announcement().tone, set: v => { announcement().tone = v; } }
  ]));
  document.querySelectorAll('#message-form [data-cms-placeholder-key]').forEach(el => {
    const label = el.labels?.[0];
    if (label?.dataset.cmsText) mark(el, 'עריכת כיתוב שדה והנחיה', () => openDirectTextOverrideDrawer(label), true);
  });
  const topic = $('msg-topic');
  const editTopics = el => drawer(el, 'עריכת נושאי ההודעה', [{
    label: 'נושא אחד בכל שורה', type: 'textarea', rows: 5, get: () => cms().contactTopics.join('\n'),
    set: v => { cms().contactTopics = [...new Set(v.split(/\r?\n/).map(x => x.trim().slice(0,160)).filter(Boolean))].slice(0,30); }
  }]);
  mark(topic, 'עריכת נושאי ההודעה', editTopics, true);
  attachLivePencil(topic?.closest('.form-group'), 'עריכת נושאי ההודעה', editTopics);
  document.querySelectorAll('[data-live-editable]').forEach(host => {
    if (host.matches('.main-nav, .brand-logo, .footer-inner')) return;
    for (const el of host.querySelectorAll(':scope > :is(h2,h3,p,.section-eyebrow,.project-image-wrap,.curated-top,.stat-value,.stat-label,.faq-question,.faq-answer)')) {
      if (el.dataset.cmsText || visualEditors.has(el)) continue;
      viaPencil(el, host, 'עריכת תוכן הכרטיס', el.matches('.faq-question'));
    }
  });
  for (const id of ['hero-featured-caption','hero-slide-desc','hero-slide-cat','hero-slide-status','hero-image-button','hero-slide-open-btn']) {
    viaPencil($(id), $('hero-showcase'), 'עריכת הפרויקט במצגת');
  }
  for (const [id, selector] of [['projects-grid','.project-card'], ['curated-grid','.curated-card'], ['interests-grid','.service-card'], ['faq-list','.faq-item']]) {
    document.querySelectorAll(`#${id} ${selector} :is(a,img,.tech-tag,.project-desc,.faq-answer)`).forEach(el => viaPencil(el, el.closest(selector), 'עריכת תוכן הכרטיס'));
  }
  mark(document.querySelector('.mobile-sticky-bar'), 'עריכת סרגל מובייל', el => drawer(el, 'עריכת סרגל מובייל', [
    visualField(() => cms().visibility, 'showMobileBar', 'הצגת סרגל מובייל', 'checkbox')
  ]));
}

function mountLiveEditPencils() {
  if (!state.liveEditMode || !state.isAdmin) return;
  ensureConfigReady();

  attachLivePencil(document.querySelector(".brand-logo"), "לוגו ושם האתר", (el) => openLiveEditDrawer({
    el, title: "עריכת לוגו ושם האתר", type: "config",
    fields: [
      { label: "שם עליון (MH-PAGE)", dir: "ltr", get: () => state.config.profile.brandKicker || "MH-PAGE", set: (v) => state.config.profile.brandKicker = v },
      { label: "שם פרטי", get: () => state.config.profile.brandFirst, set: (v) => state.config.profile.brandFirst = v },
      { label: "שם משפחה", get: () => state.config.profile.brandLast, set: (v) => state.config.profile.brandLast = v },
      { label: "תת-כותרת", get: () => state.config.profile.subtitle, set: (v) => state.config.profile.subtitle = v }
    ]
  }));

  attachLivePencil($("main-nav"), "תפריט ניווט עליון", (el) => openTopNavLiveEdit(el));
  attachLivePencil($("header-github-btn"), "כפתור GitHub", (el) => openLiveEditDrawer({
    el, title: "עריכת כפתור GitHub בסרגל העליון", type: "config",
    fields: [
      {
        label: "כיתוב הכפתור",
        get: () => ensureCms().textOverrides?.hdrGithubText ?? "🐙 GitHub",
        set: (v) => { const c = ensureCms(); if (v.trim()) c.textOverrides.hdrGithubText = v.trim(); else delete c.textOverrides.hdrGithubText; }
      },
      { label: "קישור GitHub", dir: "ltr", get: () => state.config.profile.githubUrl || "", set: (v) => state.config.profile.githubUrl = v.trim() }
    ]
  }));
  attachLivePencil($("header-contact-btn"), "כפתור דבר איתי", (el) => openDirectTextOverrideDrawer(el, "עריכת כפתור 'דבר איתי'"));

  attachLivePencil($("hero-badge"), "תגית עליונה", (el) => openLiveEditDrawer({
    el, title: "עריכת תגית עליונה", type: "config",
    fields: [{ label: "טקסט התגית", get: () => state.config.hero.badge, set: (v) => state.config.hero.badge = v }]
  }));
  attachLivePencil($("hero-headline"), "כותרת ראשית", (el) => openLiveEditDrawer({
    el, title: "עריכת כותרת ראשית", type: "config",
    fields: [{ label: "כותרת ראשית", type: "textarea", rows: 2, get: () => state.config.hero.headline, set: (v) => state.config.hero.headline = v }],
    aiPrompt: () => `כתוב כותרת פתיחה טבעית, חדה ומזמינה (עד 10 מילים) לאתר האישי MH-PAGE של מאיר חדד שמציג אפליקציות, פרויקטים ודברים מעניינים. טיוטה: "${state.config.hero.headline}"`,
    aiTargetIdx: 0
  }));
  attachLivePencil($("hero-description"), "תיאור פתיחה", (el) => openLiveEditDrawer({
    el, title: "עריכת תיאור פתיחה", type: "config",
    fields: [{ label: "תיאור", type: "textarea", rows: 3, get: () => state.config.hero.description, set: (v) => state.config.hero.description = v }],
    aiPrompt: () => `כתוב פתיחה אישית קצרה וטבעית (2 משפטים) לאתר MH-PAGE של מאיר חדד. טיוטה: "${state.config.hero.description}"`,
    aiTargetIdx: 0
  }));
  attachLivePencil($("hero-now-box"), "מה בבנייה עכשיו", (el) => openLiveEditDrawer({
    el, title: "עריכת סטטוס נוכחי", type: "config",
    fields: [{ label: "מה בבנייה עכשיו", get: () => state.config.profile.nowBuilding, set: (v) => state.config.profile.nowBuilding = v }]
  }));
  attachLivePencil($("hero-showcase"), "פרויקט במצגת", (el) => {
    const slide = state.heroSlides[state.heroSlideIndex];
    const proj = slide?.projectId ? state.projects.find((p) => String(p.id) === String(slide.projectId)) : null;
    if (proj) openProjectLiveEdit(el, proj);
  });

  document.querySelectorAll("#stats-grid .stat-item").forEach((card, i) => {
    if (!state.config.stats?.[i]) return;
    attachLivePencil(card, `נתון #${i + 1}`, (el) => openLiveEditDrawer({
      el, title: `עריכת נתון #${i + 1}`, type: "config",
      fields: [
        { label: "ערך מובלט", get: () => state.config.stats[i].value, set: (v) => state.config.stats[i].value = v },
        { label: "כיתוב", get: () => state.config.stats[i].label, set: (v) => state.config.stats[i].label = v }
      ]
    }));
  });

  const secDefs = [
    ["#projects .section-header", "projectsEyebrow", "projectsTitle", "projectsDesc", "כותרת פרויקטים"],
    ["#interests .section-header", "interestsEyebrow", "interestsTitle", "interestsDesc", "כותרת תחומי עניין"],
    ["#curated .section-header", "curatedEyebrow", "curatedTitle", "curatedDesc", "כותרת דברים מעניינים"],
    ["#highlights .section-header", "highlightsEyebrow", "highlightsTitle", "highlightsDesc", "כותרת הגישה והכלים"],
    ["#faq .section-header", "faqEyebrow", "faqTitle", "faqDesc", "כותרת שאלות נפוצות"],
    ["#contact .section-header", "contactEyebrow", "contactTitle", "contactDesc", "כותרת יצירת קשר"]
  ];
  secDefs.forEach(([sel, eyK, tiK, deK, lbl]) => {
    attachLivePencil(document.querySelector(sel), lbl, (el) => openLiveEditDrawer({
      el, title: `עריכת ${lbl}`, type: "config",
      fields: [
        { label: "תגית עליונה", get: () => state.config.sections[eyK], set: (v) => state.config.sections[eyK] = v },
        { label: "כותרת", get: () => state.config.sections[tiK], set: (v) => state.config.sections[tiK] = v },
        { label: "תיאור", type: "textarea", rows: 2, get: () => state.config.sections[deK], set: (v) => state.config.sections[deK] = v }
      ]
    }));
  });

  document.querySelectorAll("#project-filters .filter-btn").forEach((btn) => {
    const catKey = btn.dataset.cat;
    if (catKey === "__ALL__") {
      attachLivePencil(btn, `כפתור "${ensureCms().allProjectCategoryLabel || "הכל"}"`, (el) => openAllProjectCatLiveEdit(el));
    } else {
      attachLivePencil(btn, `קטגוריה: ${catKey}`, (el) => openProjectCategoryLiveEdit(el, catKey));
    }
  });

  document.querySelectorAll("#projects-grid .project-card").forEach((card) => {
    const proj = state.projects.find((p) => String(p.id) === String(card.dataset.projectId));
    if (proj) attachLivePencil(card, `פרויקט: ${proj.title}`, (el) => openProjectLiveEdit(el, proj));
  });

  document.querySelectorAll("#interests-grid .service-card").forEach((card, i) => {
    if (!state.config.interests?.[i]) return;
    attachLivePencil(card, `תחום עניין #${i + 1}`, (el) => openLiveEditDrawer({
      el, title: `עריכת תחום עניין #${i + 1}`, type: "config",
      fields: [
        { label: "כותרת", get: () => state.config.interests[i].title, set: (v) => state.config.interests[i].title = v },
        { label: "תיאור", type: "textarea", rows: 2, get: () => state.config.interests[i].description, set: (v) => state.config.interests[i].description = v },
        { label: "קישור (אופציונלי)", dir: "ltr", get: () => state.config.interests[i].url || "", set: (v) => state.config.interests[i].url = v },
        { label: "טקסט קישור", get: () => state.config.interests[i].linkLabel || "", set: (v) => state.config.interests[i].linkLabel = v }
      ],
      aiPrompt: () => `כתוב תיאור קצר, אישי ומעניין (1-2 משפטים) לתחום העניין "${state.config.interests[i].title}" באתר האישי של מאיר חדד. טיוטה: "${state.config.interests[i].description || ""}"`,
      aiTargetIdx: 1
    }));
  });

  document.querySelectorAll("#curated-filters .filter-btn").forEach((btn) => {
    const catKey = btn.dataset.curCat;
    if (catKey === "__ALL__") {
      attachLivePencil(btn, `כפתור "${ensureCms().allCuratedCategoryLabel || "הכל"}"`, (el) => openAllCuratedCatLiveEdit(el));
    } else {
      attachLivePencil(btn, `קטגוריה: ${catKey}`, (el) => openCuratedCategoryLiveEdit(el, catKey));
    }
  });

  document.querySelectorAll("#curated-grid .curated-card").forEach((card) => {
    const i = Number(card.dataset.curatedIdx);
    if (!state.config.curated?.[i]) return;
    attachLivePencil(card, `פריט מעניין #${i + 1}`, (el) => openLiveEditDrawer({
      el, title: `עריכת פריט מעניין #${i + 1}`, type: "config",
      fields: [
        { label: "כותרת", get: () => state.config.curated[i].title, set: (v) => state.config.curated[i].title = v },
        { label: "קטגוריה", get: () => state.config.curated[i].category, set: (v) => state.config.curated[i].category = v },
        { label: "קישור", dir: "ltr", get: () => state.config.curated[i].url || "", set: (v) => state.config.curated[i].url = v },
        { label: "למה זה שווה? (תיאור)", type: "textarea", rows: 2, get: () => state.config.curated[i].description, set: (v) => state.config.curated[i].description = v },
        { label: "הערה קצרה בתחתית", get: () => state.config.curated[i].note || "", set: (v) => state.config.curated[i].note = v }
      ],
      aiPrompt: () => `כתוב המלצה קצרה וטבעית (1-2 משפטים) למה כדאי להכיר את "${state.config.curated[i].title}" (${state.config.curated[i].category || ""}). מידע קיים: "${state.config.curated[i].description || ""}"`,
      aiTargetIdx: 3
    }));
  });

  document.querySelectorAll("#highlights-grid .process-card").forEach((card, i) => {
    if (!state.config.highlights?.[i]) return;
    attachLivePencil(card, `כרטיס #${i + 1}`, (el) => openLiveEditDrawer({
      el, title: `עריכת כרטיס #${i + 1}`, type: "config",
      fields: [
        { label: "סמל / מספר", get: () => state.config.highlights[i].badge, set: (v) => state.config.highlights[i].badge = v },
        { label: "כותרת", get: () => state.config.highlights[i].title, set: (v) => state.config.highlights[i].title = v },
        { label: "תיאור", type: "textarea", rows: 2, get: () => state.config.highlights[i].description, set: (v) => state.config.highlights[i].description = v }
      ]
    }));
  });

  document.querySelectorAll("#faq-list .faq-item").forEach((card, i) => {
    if (!state.config.faqs?.[i]) return;
    attachLivePencil(card, `שאלה #${i + 1}`, (el) => openLiveEditDrawer({
      el, title: `עריכת שאלה #${i + 1}`, type: "config",
      fields: [
        { label: "שאלה", get: () => state.config.faqs[i].question, set: (v) => state.config.faqs[i].question = v },
        { label: "תשובה", type: "textarea", rows: 3, get: () => state.config.faqs[i].answer, set: (v) => state.config.faqs[i].answer = v }
      ],
      aiPrompt: () => `כתוב תשובה טבעית וברורה (2 משפטים) לשאלה "${state.config.faqs[i].question}" באתר האישי MH-PAGE. טיוטה: "${state.config.faqs[i].answer || ""}"`,
      aiTargetIdx: 1
    }));
  });

  attachLivePencil($("hero-primary-cta"), "כפתור ראשי", (el) => openLiveEditDrawer({
    el, title: "עריכת כפתור ראשי", type: "config",
    fields: [{ label: "טקסט הכפתור", get: () => state.config.hero.primaryCta, set: (v) => state.config.hero.primaryCta = v },
      visualField(() => state.config.hero, 'primaryCtaUrl', 'יעד (HTTPS או #סקציה)', 'text', 'ltr')]
  }));
  attachLivePencil($("hero-secondary-cta"), "כפתור משני", (el) => openLiveEditDrawer({
    el, title: "עריכת כפתור משני", type: "config",
    fields: [{ label: "טקסט הכפתור", get: () => state.config.hero.secondaryCta, set: (v) => state.config.hero.secondaryCta = v },
      visualField(() => state.config.hero, 'secondaryCtaUrl', 'יעד (HTTPS או #סקציה)', 'text', 'ltr')]
  }));
  attachLivePencil($("hero-quick-link"), "שורת יצירת קשר מהירה", (el) => openLiveEditDrawer({
    el, title: "עריכת שורת יצירת קשר", type: "config",
    fields: [
      { label: "טקסט לפני המייל", get: () => state.config.hero.quickPrompt || "", set: (v) => state.config.hero.quickPrompt = v },
      { label: "כתובת מייל", dir: "ltr", get: () => state.config.profile.email, set: (v) => state.config.profile.email = v.trim() }
    ]
  }));

  attachLivePencil(document.querySelector(".contact-info-card"), "פרטי קשר", (el) => openLiveEditDrawer({
    el, title: "עריכת פרטי קשר וקישורים", type: "config",
    fields: [
      { label: "כותרת הכרטיס", get: () => state.config.sections.contactCardTitle, set: (v) => state.config.sections.contactCardTitle = v },
      { label: "תיאור הכרטיס", get: () => state.config.sections.contactCardDesc, set: (v) => state.config.sections.contactCardDesc = v },
      { label: "דוא\"ל", dir: "ltr", get: () => state.config.profile.email, set: (v) => state.config.profile.email = v.trim() },
      { label: "קישור GitHub", dir: "ltr", get: () => state.config.profile.githubUrl, set: (v) => state.config.profile.githubUrl = v.trim() },
      { label: "מיקום", get: () => state.config.profile.location, set: (v) => state.config.profile.location = v },
      { label: "סטטוס נוכחי", get: () => state.config.profile.nowBuilding, set: (v) => state.config.profile.nowBuilding = v }
    ]
  }));

  attachLivePencil(document.querySelector(".contact-form-card"), "כרטיס טופס הודעה", (el) => openLiveEditDrawer({
    el, title: "עריכת כותרות הטופס", type: "config",
    fields: [
      { label: "כותרת הטופס", get: () => state.config.sections.formCardTitle, set: (v) => state.config.sections.formCardTitle = v },
      { label: "תיאור הטופס", get: () => state.config.sections.formCardDesc, set: (v) => state.config.sections.formCardDesc = v }
    ]
  }));

  attachLivePencil(document.querySelector(".site-footer .footer-inner"), "שורה תחתונה ושיתוף", (el) => openLiveEditDrawer({
    el, title: "עריכת פוטר ושיתוף", type: "config",
    fields: [
      { label: "טקסט זכויות יוצרים", get: () => state.config.profile.footerText || "", set: (v) => state.config.profile.footerText = v },
      { label: "כותרת שיתוף האתר", get: () => state.config.profile.shareTitle || "", set: (v) => state.config.profile.shareTitle = v },
      { label: "הודעת שיתוף האתר", get: () => state.config.profile.shareText || "", set: (v) => state.config.profile.shareText = v }
    ]
  }));
  mountVisualEditors();
}

function openTopNavLiveEdit(el) {
  const navOrder = [
    ["projects", "קישור 1 (פרויקטים)"],
    ["interests", "קישור 2 (תחומי עניין)"],
    ["curated", "קישור 3 (דברים מעניינים)"],
    ["highlights", "קישור 4 (אודות וסטאק)"],
    ["faq", "קישור 5 (שאלות)"],
    ["contact", "קישור 6 (יצירת קשר)"]
  ];
  openLiveEditDrawer({
    el,
    title: "עריכת תפריט הניווט העליון",
    type: "config",
    fields: navOrder.map(([k, lbl]) => ({
      type: "toggle-text",
      label: lbl,
      getChecked: () => ensureCms().navLinks?.[k]?.visible !== false,
      setChecked: (checked) => { ensureCms().navLinks[k].visible = checked; },
      get: () => ensureCms().navLinks?.[k]?.label || "",
      set: (val) => { ensureCms().navLinks[k].label = val; }
    }))
  });
}

function moveCategory(kind, catName, dir) {
  const cms = ensureCms();
  const list = kind === "projects"
    ? getOrderedCategories(state.projects, cms.projectCategoryOrder)
    : getOrderedCategories(state.config.curated || [], cms.curatedCategoryOrder);
  const i = list.indexOf(catName);
  const t = i + dir;
  if (i === -1 || t < 0 || t >= list.length) return;
  [list[i], list[t]] = [list[t], list[i]];
  if (kind === "projects") cms.projectCategoryOrder = list;
  else cms.curatedCategoryOrder = list;
  quickSaveConfigNow("✅ סדר הקטגוריות עודכן ונשמר!");
}

function openAllProjectCatLiveEdit(el) {
  openLiveEditDrawer({
    el, title: 'עריכת כפתור "הכל" בסינון הפרויקטים', type: "config",
    fields: [
      { label: "כיתוב הכפתור", get: () => ensureCms().allProjectCategoryLabel || "הכל", set: (v) => { ensureCms().allProjectCategoryLabel = v.trim() || "הכל"; } },
      { type: "checkbox", label: "הצג סרגל סינון פרויקטים", get: () => ensureCms().visibility?.showProjectFilters !== false, set: (v) => { ensureCms().visibility.showProjectFilters = Boolean(v); } }
    ]
  });
}

function openProjectCategoryLiveEdit(el, origName) {
  const matched = state.projects.filter((p) => String(p.category || "").trim() === origName);
  const wasDefaultAuto = (ensureCms().defaultAutoCategory || "אפליקציות Web") === origName;
  let current = origName;

  openLiveEditDrawer({
    el, title: `עריכת קטגוריה: ${origName} (${matched.length} פרויקטים)`, type: "custom",
    fields: [{
      label: "שם הקטגוריה החדש (מתעדכן בכל הפרויקטים שלה בזמן אמת)",
      get: () => current,
      set: (v) => {
        const clean = v.trim() || origName;
        const cms = ensureCms();
        matched.forEach((p) => { p.category = clean; p._dirty = true; });
        if (Array.isArray(cms.projectCategoryOrder)) {
          const idx = cms.projectCategoryOrder.indexOf(current);
          if (idx >= 0) cms.projectCategoryOrder[idx] = clean;
        }
        if (wasDefaultAuto) cms.defaultAutoCategory = clean;
        if (state.activeProjectCategory === current) state.activeProjectCategory = clean;
        current = clean;
      }
    }],
    onSave: async () => {
      await setDoc(doc(db, "siteConfig", "main"), sanitizeConfigEmails(state.config));
      for (const proj of matched) {
        const idx = state.projects.findIndex((p) => String(p.id) === String(proj.id));
        await persistSingleProject(proj, idx >= 0 ? idx + 1 : 1);
      }
    }
  });
}

function openAllProjectCategoriesLiveEdit(el) {
  const realCats = getOrderedCategories(state.projects, ensureCms().projectCategoryOrder);
  const entries = realCats.map((orig) => ({
    orig, current: orig,
    wasDefaultAuto: (ensureCms().defaultAutoCategory || "אפליקציות Web") === orig,
    projects: state.projects.filter((p) => String(p.category || "").trim() === orig)
  }));

  openLiveEditDrawer({
    el, title: "עריכת כל קטגוריות הפרויקטים", type: "custom",
    fields: [
      { type: "checkbox", label: "הצג סרגל סינון פרויקטים", get: () => ensureCms().visibility?.showProjectFilters !== false, set: (v) => { ensureCms().visibility.showProjectFilters = Boolean(v); } },
      { label: 'כפתור הצגת הכל', get: () => ensureCms().allProjectCategoryLabel || "הכל", set: (v) => { ensureCms().allProjectCategoryLabel = v.trim() || "הכל"; } },
      ...entries.map((entry, idx) => ({
        label: `קטגוריה #${idx + 1} (${entry.projects.length} פרויקטים)`,
        get: () => entry.current,
        set: (v) => {
          const clean = v.trim() || entry.orig;
          const cms = ensureCms();
          entry.projects.forEach((p) => { p.category = clean; p._dirty = true; });
          if (Array.isArray(cms.projectCategoryOrder)) {
            const ci = cms.projectCategoryOrder.indexOf(entry.current);
            if (ci >= 0) cms.projectCategoryOrder[ci] = clean;
          }
          if (entry.wasDefaultAuto) cms.defaultAutoCategory = clean;
          if (state.activeProjectCategory === entry.current) state.activeProjectCategory = clean;
          entry.current = clean;
        }
      }))
    ],
    onSave: async () => {
      await setDoc(doc(db, "siteConfig", "main"), sanitizeConfigEmails(state.config));
      const changed = new Set();
      entries.forEach((en) => { if (en.current !== en.orig) en.projects.forEach((p) => changed.add(p)); });
      for (const proj of changed) {
        const idx = state.projects.findIndex((p) => String(p.id) === String(proj.id));
        await persistSingleProject(proj, idx >= 0 ? idx + 1 : 1);
      }
    }
  });
}

function openAllCuratedCatLiveEdit(el) {
  openLiveEditDrawer({
    el, title: 'עריכת כפתור "הכל" בסינון ההמלצות', type: "config",
    fields: [
      { label: "כיתוב הכפתור", get: () => ensureCms().allCuratedCategoryLabel || "הכל", set: (v) => { ensureCms().allCuratedCategoryLabel = v.trim() || "הכל"; } },
      { type: "checkbox", label: "הצג סרגל סינון המלצות", get: () => ensureCms().visibility?.showCuratedFilters !== false, set: (v) => { ensureCms().visibility.showCuratedFilters = Boolean(v); } }
    ]
  });
}

function openCuratedCategoryLiveEdit(el, origName) {
  const matched = (state.config.curated || []).filter((c) => String(c.category || "").trim() === origName);
  let current = origName;
  openLiveEditDrawer({
    el, title: `עריכת קטגוריית המלצות: ${origName} (${matched.length} פריטים)`, type: "config",
    fields: [{
      label: "שם הקטגוריה החדש",
      get: () => current,
      set: (v) => {
        const clean = v.trim() || origName;
        const cms = ensureCms();
        matched.forEach((c) => { c.category = clean; });
        if (Array.isArray(cms.curatedCategoryOrder)) {
          const idx = cms.curatedCategoryOrder.indexOf(current);
          if (idx >= 0) cms.curatedCategoryOrder[idx] = clean;
        }
        if (state.activeCuratedCategory === current) state.activeCuratedCategory = clean;
        current = clean;
      }
    }]
  });
}

function openProjectLiveEdit(el, proj) {
  openLiveEditDrawer({
    el,
    title: `עריכת פרויקט: ${proj.title || "ללא כותרת"}`,
    type: "project",
    project: proj,
    fields: [
      {
        label: "צילום מסך / תמונת פרויקט", type: "image",
        get: () => getProjectImages(proj)[0],
        set: (v) => { proj.image = v; proj.images = [v, ...(proj.images || []).slice(1)]; proj._dirty = true; }
      },
      { label: "שם האפליקציה / הפרויקט", get: () => proj.title, set: (v) => { proj.title = v; proj._dirty = true; } },
      { label: "קטגוריה", get: () => proj.category, set: (v) => { proj.category = v; proj._dirty = true; } },
      { label: "סטטוס (פעיל / בפיתוח / ניסיוני)", get: () => proj.status || "", set: (v) => { proj.status = v; proj._dirty = true; } },
      { label: "קישור ישיר לאתר / אפליקציה", dir: "ltr", get: () => proj.liveUrl || "", set: (v) => { proj.liveUrl = v.trim(); proj._dirty = true; } },
      { label: "קישור GitHub (אופציונלי)", dir: "ltr", get: () => proj.repoUrl || "", set: (v) => { proj.repoUrl = v.trim(); proj._dirty = true; } },
      { label: "תגיות (מופרדות בפסיק: PWA, Firebase, AI)", dir: "ltr", get: () => parseTags(proj.tags).join(", "), set: (v) => { proj.tags = parseTags(v); proj._dirty = true; } },
      { label: "תיאור הפרויקט", type: "textarea", rows: 3, get: () => proj.description, set: (v) => { proj.description = v; proj._dirty = true; } }
    ],
    aiCustom: async (inputs) => {
      const prompt = `כתוב כותרת ברורה, קטגוריה מתאימה ותיאור טבעי ומסקרן (1-2 משפטים בעברית זורמת, בלי קלישאות ובלי להמציא פיצ'רים) עבור פרויקט/אפליקציה של מאיר חדד. פרטים קיימים: שם="${proj.title || ""}", קטגוריה="${proj.category || ""}", תגיות="${parseTags(proj.tags).join(", ")}", תיאור="${proj.description || ""}". החזר JSON בלבד: {"title":"...","category":"...","description":"..."}`;
      const { text, engine } = await runFreeAI(prompt, { imageSrc: getProjectImages(proj)[0], expectJson: true });
      const parsed = extractJsonObject(text);
      if (parsed.title) { proj.title = parsed.title; if (inputs[1]) inputs[1].value = parsed.title; }
      if (parsed.category) { proj.category = parsed.category; if (inputs[2]) inputs[2].value = parsed.category; }
      if (parsed.description) { proj.description = parsed.description; if (inputs[7]) inputs[7].value = parsed.description; }
      proj._dirty = true;
      renderAllPublicSections();
      showToast(`✨ התיאור עודכן בתצוגה החיה (${engine}) — לחץ 'שמור ופרסם'`, "success");
    }
  });
}

function openLiveEditDrawer(spec) {
  if (state.liveEditSession) closeLiveEditDrawer(true, { skipHistoryBack: true });
  document.querySelectorAll(".live-editing-active").forEach((x) => x.classList.remove("live-editing-active"));
  spec.el?.classList.add("live-editing-active");
  spec.el?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });

  state.liveEditSession = {
    spec,
    snapshotConfig: structuredClone(state.config),
    snapshotProjects: structuredClone(state.projects),
    cloudConfig: structuredClone(state.cloudRawConfig ?? null),
    cloudProject: structuredClone(state.cloudProjects.find(p => String(p.id) === String(spec.project?.id)) ?? null)
  };

  $("live-edit-title").textContent = `✏️ ${spec.title}`;
  const host = $("live-edit-fields");
  host.innerHTML = "";
  const inputRefs = [];

  spec.fields.forEach((f, idx) => {
    const group = document.createElement("div");
    group.className = "form-group";
    if (f.type === "image") {
      group.innerHTML = `
        <label>${escapeHtml(f.label)}</label>
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
          <img class="editor-thumb" style="width:96px;height:72px;" src="${escapeHtml(f.get() || "./icon.svg")}" alt="" onerror="this.src='./icon.svg'">
          <label class="btn btn-outline btn-xs">
            📸 בחר תמונה מהמכשיר
            <input type="file" accept="image/*" hidden>
          </label>
        </div>`;
      const thumb = group.querySelector("img");
      const fileInp = group.querySelector('input[type="file"]');
      fileInp.onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressImageForFirestore(file, 1150, 480000);
          f.set(compressed);
          thumb.src = compressed;
          renderAllPublicSections();
          showToast("👁️ התמונה עודכנה בתצוגה החיה — לחץ 'שמור ופרסם'", "success");
        } catch { showToast("❌ שגיאה בעיבוד התמונה", "error"); }
      };
      inputRefs[idx] = fileInp;
    } else if (f.type === 'choice') {
      const select = document.createElement('select');
      select.setAttribute('aria-label', f.label);
      f.choices.forEach(([value, label]) => select.append(new Option(label, value)));
      select.value = f.get();
      select.onchange = () => { f.set(select.value); renderAllPublicSections(); };
      group.textContent = f.label;
      group.append(select);
      inputRefs[idx] = select;
    } else if (f.type === "checkbox") {
      group.innerHTML = `<label class="studio-check-label"><input type="checkbox"> <span>${escapeHtml(f.label)}</span></label>`;
      const cb = group.querySelector('input[type="checkbox"]');
      cb.checked = Boolean(f.get());
      cb.onchange = () => { f.set(cb.checked); renderAllPublicSections(); };
      inputRefs[idx] = cb;
    } else if (f.type === "color") {
      group.innerHTML = `<label class="studio-color-box"><span>${escapeHtml(f.label)}</span><input type="color"></label>`;
      const col = group.querySelector('input[type="color"]');
      col.value = f.get() || "#38BDF8";
      col.oninput = () => { f.set(col.value); renderAllPublicSections(); };
      inputRefs[idx] = col;
    } else if (f.type === "toggle-text") {
      group.innerHTML = `
        <label>${escapeHtml(f.label)}</label>
        <div class="live-toggle-text-row">
          <label><input type="checkbox"> הצג</label>
          <input type="text">
        </div>`;
      const cb = group.querySelector('input[type="checkbox"]');
      const inp = group.querySelector('input[type="text"]');
      cb.checked = Boolean(f.getChecked());
      inp.value = f.get() ?? "";
      cb.onchange = () => { f.setChecked(cb.checked); renderAllPublicSections(); };
      inp.oninput = () => { f.set(inp.value); renderAllPublicSections(); };
      inputRefs[idx] = inp;
    } else {
      const tag = f.type === "textarea" ? `<textarea rows="${f.rows || 2}"></textarea>` : `<input type="text">`;
      group.innerHTML = `<label>${escapeHtml(f.label)}</label>${tag}`;
      const inp = group.querySelector("input, textarea");
      if (f.dir) inp.dir = f.dir;
      inp.value = f.get() ?? "";
      inp.oninput = () => { f.set(inp.value); renderAllPublicSections(); };
      inputRefs[idx] = inp;
    }
    const input = group.querySelector('input:not([type=file]), textarea, select');
    if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', f.label);
    host.appendChild(group);
  });

  const aiBtn = $("live-edit-ai-btn");
  const hasAi = Boolean(spec.aiCustom || spec.aiPrompt);
  aiBtn.hidden = !hasAi;
  aiBtn.onclick = hasAi ? async () => {
    aiBtn.disabled = true; aiBtn.textContent = "✨ מנסח...";
    try {
      if (spec.aiCustom) {
        await spec.aiCustom(inputRefs);
      } else {
        const { text, engine } = await runFreeAI(spec.aiPrompt());
        const clean = text.replace(/^["״]|["״]$/g, "");
        const target = spec.fields[spec.aiTargetIdx ?? 0];
        target.set(clean);
        if (inputRefs[spec.aiTargetIdx ?? 0]) inputRefs[spec.aiTargetIdx ?? 0].value = clean;
        renderAllPublicSections();
        showToast(`✨ נוצר ניסוח חדש (${engine}) — לחץ 'שמור ופרסם'`, "success");
      }
    } catch (err) {
      showToast(`❌ ${err.message}`, "error");
    } finally {
      aiBtn.disabled = false; aiBtn.textContent = "✨ נסח עם AI";
    }
  } : null;

  $('live-edit-save-btn').onclick = async () => {
    if (!state.isAdmin || !db || !navigator.onLine) { showToast('נדרש חיבור לניהול בענן.', 'error'); return; }
    const saveBtn = $("live-edit-save-btn");
    saveBtn.disabled = true; saveBtn.textContent = "שומר...";
    try {
      if (typeof spec.onSave === "function") {
        await spec.onSave();
      } else {
        const editing = state.liveEditSession;
        const uid = state.user?.uid;
        const project = spec.type === 'project' && spec.project;
        const base = project ? editing.cloudProject : editing.cloudConfig;
        const expected = project && base ? Object.fromEntries(Object.entries(base).filter(([key]) => key !== 'id')) : base;
        const ref = project ? doc(db, 'projects', String(project.id)) : doc(db, 'siteConfig', 'main');
        const data = project ? projectWriteData(project) : sanitizeConfigEmails(structuredClone(state.config));
        await runTransaction(db, async tx => {
          if (state.user?.uid !== uid || state.liveEditSession !== editing) throw new Error('העריכה או החשבון השתנו.');
          const snap = await tx.get(ref);
          if (!compareCloudValue(snap.exists() ? snap.data() : null, expected)) throw new Error('התוכן השתנה בחלון אחר. העתיקו את הטיוטה לפני רענון.');
          if (project) tx.set(ref, data, { merge: true }); else tx.set(ref, data);
        });
      }
      state.liveSessionDirty = true;
      state.liveEditSession = null;
      closeLiveEditDrawer(false);
      showToast("✅ השינוי נשמר ופורסם ב-MH-PAGE!", "success");
    } catch (err) {
      showToast(`❌ השמירה נכשלה: ${err.message}`, "error");
    } finally {
      saveBtn.disabled = false; saveBtn.textContent = "💾 שמור ופרסם לענן";
    }
  };

  const drawer = $("live-edit-drawer");
  const wasHidden = drawer.hidden;
  drawer.hidden = false;
  if (wasHidden) pushNavHistoryEntry("overlay", "live-edit-drawer");
}

function closeLiveEditDrawer(revert = false, opts = {}) {
  const drawer = $("live-edit-drawer");
  const wasOpen = drawer && !drawer.hidden;
  if (revert && state.liveEditSession) {
    state.config = state.liveEditSession.snapshotConfig;
    state.projects = state.liveEditSession.snapshotProjects;
    renderAllPublicSections();
  }
  state.liveEditSession = null;
  document.querySelectorAll(".live-editing-active").forEach((x) => x.classList.remove("live-editing-active"));
  if (drawer) drawer.hidden = true;
  if (wasOpen && !opts.fromBack && !opts.skipHistoryBack) popOverlayHistoryIfTop("live-edit-drawer");
}

// =========================================================================
// Admin Studio (Full CMS Modal)
// =========================================================================
function safeClone(val, fallback) {
  try {
    return val !== undefined && val !== null ? JSON.parse(JSON.stringify(val)) : JSON.parse(JSON.stringify(fallback));
  } catch {
    return JSON.parse(JSON.stringify(fallback));
  }
}

function safeCloneArray(val, fallback) {
  if (Array.isArray(val)) return safeClone(val, []);
  if (Array.isArray(fallback)) return safeClone(fallback, []);
  return [];
}

function switchAdminTab(tabId) {
  document.querySelectorAll(".admin-tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.adminTab === tabId);
    b.setAttribute("aria-pressed", String(b.dataset.adminTab === tabId));
  });
  document.querySelectorAll(".admin-panel").forEach((p) => {
    p.classList.toggle("active", p.id === tabId);
  });
  if (tabId === "panel-json") renderAdminJsonEditor();
}

function markStudioDirty(dirty = true) {
  state.studioHasUnsaved = dirty;
  const st = $("studio-save-status");
  if (!st) return;
  st.textContent = dirty ? "🟡 יש שינויים שטרם פורסמו לענן" : "☁️ הכל מעודכן בענן ✓";
  st.style.color = dirty ? "var(--accent)" : "var(--text-muted)";
}

function openAdminStudio() {
  if ($('admin-studio-modal')?.classList.contains('open')) return;
  if (!state.isAdmin) { openModal("admin-login-modal"); return; }
  try {
    state.draftConfig = mergeSiteConfig(safeClone(state.config, {}));
    state.draftConfig.interests = safeCloneArray(state.draftConfig.interests, DEFAULT_SITE_CONFIG.interests);
    state.draftConfig.curated = safeCloneArray(state.draftConfig.curated, DEFAULT_SITE_CONFIG.curated);
    state.draftConfig.highlights = safeCloneArray(state.draftConfig.highlights, DEFAULT_SITE_CONFIG.highlights);
    state.draftConfig.stats = safeCloneArray(state.draftConfig.stats, DEFAULT_SITE_CONFIG.stats);
    state.draftConfig.faqs = safeCloneArray(state.draftConfig.faqs, DEFAULT_SITE_CONFIG.faqs);
    state.draftProjects = safeCloneArray(state.projects, DEFAULT_PROJECTS).sort(compareProjects);

    state.studioBaseConfig = structuredClone(state.cloudRawConfig ?? null);
    state.studioBaseProjects = new Map(state.cloudProjects.map(p => [String(p.id), structuredClone(p)]));
    state.studioAiDirty = false;
    markStudioDirty(false);
    populateProfileForm();
    populateAiSettingsUi();
    renderAdminSectionsEditor();
    renderAdminProjectsEditor();
    renderAdminInterestsAndStats();
    renderAdminCuratedAndFaqs();
    renderAdminDesignEditor();
    renderAdminFirebaseEditor();
    renderAdminJsonEditor();
    renderAdminMessages();
    openModal("admin-studio-modal");
  } catch (err) {
    console.error("openAdminStudio error:", err);
    showToast(`❌ שגיאה בפתיחת ניהול מלא: ${err.message}`, "error");
  }
}
function bindDraftInput(id, getter, setter) {
  const el = $(id);
  if (!el) return;
  el.value = getter() ?? "";
  el.oninput = () => setter(el.value);
}

function populateProfileForm() {
  const p = state.draftConfig.profile;
  const h = state.draftConfig.hero;

  bindDraftInput("ed-brandKicker", () => p.brandKicker || "MH-PAGE", (v) => p.brandKicker = v);
  bindDraftInput("ed-siteTitle", () => p.siteTitle || "MH-PAGE | מאיר חדד", (v) => p.siteTitle = v);
  bindDraftInput("ed-brandFirst", () => p.brandFirst, (v) => p.brandFirst = v);
  bindDraftInput("ed-brandLast", () => p.brandLast, (v) => p.brandLast = v);
  bindDraftInput("ed-subtitle", () => p.subtitle, (v) => p.subtitle = v);
  bindDraftInput("ed-ownerName", () => p.ownerName, (v) => p.ownerName = v);
  bindDraftInput("ed-email", () => p.email, (v) => p.email = v.trim());
  bindDraftInput("ed-location", () => p.location, (v) => p.location = v);
  bindDraftInput("ed-nowBuilding", () => p.nowBuilding, (v) => p.nowBuilding = v);
  bindDraftInput("ed-githubUrl", () => p.githubUrl, (v) => p.githubUrl = v.trim());
  bindDraftInput("ed-telegramUrl", () => p.telegramUrl, (v) => p.telegramUrl = v.trim());
  bindDraftInput("ed-extraSocialUrl", () => p.extraSocialUrl, (v) => p.extraSocialUrl = v.trim());
  bindDraftInput("ed-extraSocialLabel", () => p.extraSocialLabel, (v) => p.extraSocialLabel = v);
  bindDraftInput("ed-linkedinUrl", () => p.linkedinUrl, (v) => p.linkedinUrl = v.trim());
  bindDraftInput("ed-youtubeUrl", () => p.youtubeUrl, (v) => p.youtubeUrl = v.trim());
  bindDraftInput("ed-metaDescription", () => p.metaDescription, (v) => p.metaDescription = v);
  bindDraftInput("ed-shareTitle", () => p.shareTitle, (v) => p.shareTitle = v);
  bindDraftInput("ed-shareText", () => p.shareText, (v) => p.shareText = v);
  bindDraftInput("ed-footerText", () => p.footerText, (v) => p.footerText = v);
  bindDraftInput("ed-formspreeEndpoint", () => p.formspreeEndpoint, (v) => p.formspreeEndpoint = v.trim());

  bindDraftInput("ed-hero-badge", () => h.badge, (v) => h.badge = v);
  bindDraftInput("ed-hero-headline", () => h.headline, (v) => h.headline = v);
  bindDraftInput("ed-hero-description", () => h.description, (v) => h.description = v);
  bindDraftInput("ed-hero-primaryCta", () => h.primaryCta, (v) => h.primaryCta = v);
  bindDraftInput("ed-hero-secondaryCta", () => h.secondaryCta, (v) => h.secondaryCta = v);
  bindDraftInput("ed-hero-primaryCtaUrl", () => h.primaryCtaUrl || "", (v) => h.primaryCtaUrl = v.trim());
  bindDraftInput("ed-hero-secondaryCtaUrl", () => h.secondaryCtaUrl || "", (v) => h.secondaryCtaUrl = v.trim());
  bindDraftInput("ed-hero-quickPrompt", () => h.quickPrompt, (v) => h.quickPrompt = v);
  bindDraftInput("ed-hero-slideInterval", () => h.slideInterval ?? 5, (v) => h.slideInterval = Number(v) || 5);
}

function renderAdminSectionsEditor() {
  const host = $("admin-sections-editor");
  if (!host) return;
  const s = state.draftConfig.sections;
  const fields = [
    ["projectsTitle", "כותרת – פרויקטים"], ["projectsDesc", "תיאור – פרויקטים"],
    ["interestsTitle", "כותרת – תחומי עניין"], ["interestsDesc", "תיאור – תחומי עניין"],
    ["curatedTitle", "כותרת – דברים מעניינים"], ["curatedDesc", "תיאור – דברים מעניינים"],
    ["highlightsTitle", "כותרת – אודות וסטאק"], ["highlightsDesc", "תיאור – אודות וסטאק"],
    ["faqTitle", "כותרת – שאלות נפוצות"], ["contactTitle", "כותרת – יצירת קשר"],
    ["contactDesc", "תיאור – יצירת קשר"]
  ];
  host.innerHTML = `<div class="form-row">${fields.map(([k, lbl]) => `
    <div class="form-group"><label>${lbl}</label><input data-sec-k="${k}"></div>
  `).join("")}</div>`;
  host.querySelectorAll("[data-sec-k]").forEach((inp) => {
    inp.value = s[inp.dataset.secK] || "";
    inp.oninput = () => { s[inp.dataset.secK] = inp.value; };
  });
}

function projectWriteData(proj, fallbackOrder = 1) {
  const imgs = getProjectImages(proj).filter((x) => x !== "./icon.svg");
  const payload = {
    title: (proj.title || "פרויקט").trim(),
    category: (proj.category || "אפליקציות Web").trim(),
    status: (proj.status || "פעיל").trim(),
    liveUrl: (proj.liveUrl || "").trim(),
    repoUrl: (proj.repoUrl || "").trim(),
    tags: parseTags(proj.tags),
    description: (proj.description || "").trim(),
    image: imgs[0] || "./icon.svg",
    images: imgs,
    imageMode: proj.imageMode || ((imgs[0] && /assets\/project-|\/icon\.(svg|png|jpe?g)$/i.test(imgs[0])) ? "squircle" : ""),
    order: Number(proj.order ?? fallbackOrder),
    hidden: false
  };
  return payload;
}

async function persistSingleProject(proj, fallbackOrder = 1) {
  if (!db || !state.isAdmin || !navigator.onLine) throw new Error('נדרש חיבור לניהול בענן.');
  const uid = state.user?.uid;
  const id = String(proj.id);
  const update = projectWriteData(proj, fallbackOrder);
  await setDoc(doc(db, 'projects', id), update, { merge: true });
  if (state.user?.uid !== uid) return;
  if (state.draftProjects?.includes(proj)) {
    const prior = state.studioBaseProjects.get(id) || state.cloudProjects.find(p => p.id === id);
    state.studioBaseProjects.set(id, { ...prior, ...update, id });
  }
  delete proj._dirty;
}

function renderAdminProjectsEditor() {
  const host = $("admin-projects-list");
  if (!host) return;
  const list = state.draftProjects || state.projects;
  host.innerHTML = "";

  list.forEach((proj, idx) => {
    const imgs = getProjectImages(proj).filter((x) => x !== "./icon.svg");
    const card = document.createElement("div");
    card.className = "editor-card";
    card.innerHTML = `
      <div class="editor-card-head">
        <strong>פרויקט #${idx + 1}: ${escapeHtml(proj.title || "ללא כותרת")} (${imgs.length} תמונות) ${proj.isAutoDetected ? '<span class="badge-pill" style="background:var(--gold);color:var(--navy-deep);margin-right:6px;">🆕 ממתין לעריכה</span>' : ""}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-ai btn-xs" data-ai-proj>✨ תאר עם AI</button>
          <button type="button" class="btn btn-outline btn-xs" data-move="-1">↑</button>
          <button type="button" class="btn btn-outline btn-xs" data-move="1">↓</button>
          <button type="button" class="btn btn-primary btn-xs" data-save-proj>💾 שמור</button>
          <button type="button" class="btn btn-danger-soft btn-xs" data-del-proj>🗑️ מחק</button>
        </div>
      </div>
      <div class="editor-img-row">
        <div>
          <img class="editor-thumb" src="${escapeHtml(getResolvedImgSrc(imgs[0] || "./icon.svg"))}" data-orig-src="${escapeHtml(imgs[0] || "./icon.svg")}" data-live-url="${escapeHtml(proj.liveUrl || "")}" alt="" onload="window.mhHandleImgLoad(this)" onerror="window.mhHandleImgErr(this)">
          <div class="admin-thumbs-strip" data-thumbs></div>
        </div>
        <div style="flex:1;min-width:220px;">
          <div class="form-row">
            <div class="form-group"><label>שם האפליקציה / האתר</label><input data-f="title"></div>
            <div class="form-group"><label>קטגוריה</label><input data-f="category" placeholder="אפליקציות Web / אוטומציה / אתרים"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>קישור ישיר לאפליקציה (URL)</label><input data-f="liveUrl" dir="ltr" placeholder="https://..."></div>
            <div class="form-group"><label>קישור GitHub (אופציונלי)</label><input data-f="repoUrl" dir="ltr" placeholder="https://github.com/..."></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>סטטוס</label><input data-f="status" placeholder="פעיל / בפיתוח / PWA"></div>
            <div class="form-group"><label>תגיות (מופרדות בפסיק)</label><input data-tags dir="ltr" placeholder="PWA, Firebase, AI"></div>
          </div>
          <div class="form-group">
            <label class="btn btn-outline btn-xs">
              📸 הוסף / החלף צילומי מסך
              <input type="file" accept="image/*" multiple hidden data-upload-proj>
            </label>
          </div>
          <div class="form-group" style="margin-bottom:0;"><label>תיאור הפרויקט</label><textarea rows="2" data-f="description"></textarea></div>
        </div>
      </div>
    `;

    const thumbsHost = card.querySelector("[data-thumbs]");
    imgs.forEach((src, imgIdx) => {
      const wrap = document.createElement("div");
      wrap.className = `admin-mini-thumb ${imgIdx === 0 ? "is-main" : ""}`;
      wrap.innerHTML = `<img src="${escapeHtml(getResolvedImgSrc(src))}" title="הגדר כצילום ראשי" onerror="this.onerror=null;this.src='./icon.svg'"><button type="button" title="הסר">✕</button>`;
      wrap.querySelector("img").onclick = async () => {
        const reordered = [src, ...imgs.filter((_, i) => i !== imgIdx)];
        proj.image = reordered[0]; proj.images = reordered;
        await persistSingleProject(proj, idx + 1);
        showToast("⭐ הוגדר כצילום ראשי", "success");
      };
      wrap.querySelector("button").onclick = async () => {
        const remaining = imgs.filter((_, i) => i !== imgIdx);
        proj.image = remaining[0] || ""; proj.images = remaining;
        await persistSingleProject(proj, idx + 1);
        showToast("🗑️ התמונה הוסרה", "success");
      };
      thumbsHost.appendChild(wrap);
    });

    card.querySelectorAll("[data-f]").forEach((inp) => {
      inp.value = proj[inp.dataset.f] || "";
      inp.oninput = () => { proj[inp.dataset.f] = inp.value; proj._dirty = true; };
    });
    const tagsInp = card.querySelector("[data-tags]");
    tagsInp.value = parseTags(proj.tags).join(", ");
    tagsInp.oninput = () => { proj.tags = parseTags(tagsInp.value); proj._dirty = true; };

    card.querySelector("[data-upload-proj]").onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      setCloudStatus("syncing", "מעלה תמונות...");
      try {
        const existing = getProjectImages(proj).filter((x) => x !== "./icon.svg");
        const nextImgs = [...existing];
        for (const file of files) {
          const cap = (nextImgs.length + files.length) > 1 ? 190000 : 500000;
          const compressed = await compressImageForFirestore(file, 1100, cap);
          const totalLen = nextImgs.reduce((sum, s) => sum + s.length, 0) + compressed.length;
          if (totalLen > 840000) { showToast("⚠️ הגעת למגבלת המשקל לפרויקט זה", "error"); break; }
          nextImgs.push(compressed);
        }
        proj.image = nextImgs[0] || ""; proj.images = nextImgs;
        await persistSingleProject(proj, idx + 1);
        setCloudStatus("online", "מסונכרן לענן ✓");
        showToast(`✅ ${files.length} תמונות נשמרו בענן!`, "success");
      } catch (err) {
        showToast(`❌ שגיאה בהעלאה: ${err.message}`, "error");
      } finally { e.target.value = ""; }
    };

    card.querySelector("[data-ai-proj]").onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = "✨ מנסח...";
      try {
        const prompt = `צור כותרת טבעית ומסקרנת, קטגוריה מתאימה ותיאור חד וקצר (1-2 משפטים בעברית מדוברת, בלי קלישאות) לפרויקט/אפליקציה באתר MH-PAGE. מידע קיים: שם="${proj.title || ""}", קטגוריה="${proj.category || ""}", תגיות="${parseTags(proj.tags).join(", ")}", תיאור="${proj.description || ""}". החזר JSON בלבד: {"title":"...","category":"...","description":"..."}`;
        const { text, engine } = await runFreeAI(prompt, { imageSrc: imgs[0] || null, expectJson: true });
        const parsed = extractJsonObject(text);
        if (parsed.title) proj.title = parsed.title;
        if (parsed.category) proj.category = parsed.category;
        if (parsed.description) proj.description = parsed.description;
        proj._dirty = true;
        card.querySelectorAll("[data-f]").forEach((inp) => { inp.value = proj[inp.dataset.f] || ""; });
        showToast(`✨ נוצר תיאור (${engine}) — לחץ 'שמור' לפרסום`, "success");
      } catch (err) { showToast(`❌ ${err.message}`, "error"); }
      finally { btn.disabled = false; btn.textContent = "✨ תאר עם AI"; }
    };

    card.querySelector("[data-save-proj]").onclick = async () => {
      setCloudStatus("syncing", "שומר פרויקט...");
      try {
        await persistSingleProject(proj, idx + 1);
        setCloudStatus("online", "מסונכרן לענן ✓");
        showToast("✅ הפרויקט נשמר ופורסם!", "success");
      } catch (err) { showToast(`❌ השמירה נכשלה: ${err.message}`, "error"); }
    };

    card.querySelector("[data-del-proj]").onclick = async () => {
      if (!confirm(`להסיר את "${proj.title}" מהאתר?`)) return;
      try {
        if (String(proj.id).startsWith("auto-img-") || (DEFAULT_PROJECTS || []).some((d) => String(d.id) === String(proj.id))) {
          await setDoc(doc(db, "projects", String(proj.id)), {
            title: "[הוסתר]", category: "", status: "", liveUrl: "", repoUrl: "", tags: [], description: "",
            image: "", images: [], order: 9999, hidden: true
          });
        } else {
          await deleteDoc(doc(db, "projects", String(proj.id)));
        }
        showToast("🗑️ הפרויקט הוסר", "success");
      } catch (err) { showToast(`❌ המחיקה נכשלה: ${err.message}`, "error"); }
    };

    card.querySelectorAll("[data-move]").forEach((btn) => {
      btn.onclick = async () => {
        const targetIdx = idx + Number(btn.dataset.move);
        if (targetIdx < 0 || targetIdx >= list.length) return;
        const a = list[idx]; const b = list[targetIdx];
        a.order = targetIdx + 1; b.order = idx + 1;
        await Promise.all([persistSingleProject(a, targetIdx + 1), persistSingleProject(b, idx + 1)]);
        showToast("✅ הסדר עודכן", "success");
      };
    });

    host.appendChild(card);
  });
}

function renderAdminInterestsAndStats() {
  const iHost = $("admin-interests-list");
  if (iHost) {
    iHost.innerHTML = "";
    state.draftConfig.interests.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = "editor-card";
      card.innerHTML = `
        <div class="editor-card-head">
          <strong>תחום עניין #${idx + 1}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-ai btn-xs" data-ai-int>✨ שפר AI</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-del>מחק</button>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>כותרת</label><input data-f="title"></div>
          <div class="form-group">
            <label>אייקון</label>
            <select data-f="icon">
              <option value="code">קוד / פיתוח</option>
              <option value="sparkles">AI ואוטומציה</option>
              <option value="gamepad">גיימינג ו-VR</option>
              <option value="film">סרטים, סדרות ואנימה</option>
              <option value="cpu">חומרה וגאדג'טים</option>
              <option value="compass">טיולים וגילויים</option>
              <option value="layers">מערכות וענן</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>קישור (אופציונלי)</label><input data-f="url" dir="ltr" placeholder="https:// או #projects"></div>
          <div class="form-group"><label>טקסט הקישור</label><input data-f="linkLabel" placeholder="לפרטים נוספים"></div>
        </div>
        <div class="form-group" style="margin-bottom:0;"><label>תיאור</label><textarea rows="2" data-f="description"></textarea></div>
      `;
      card.querySelectorAll("[data-f]").forEach((inp) => {
        inp.value = item[inp.dataset.f] || "";
        inp.oninput = () => { item[inp.dataset.f] = inp.value; };
      });
      card.querySelector("[data-ai-int]").onclick = async (e) => {
        const btn = e.currentTarget; btn.disabled = true; btn.textContent = "✨ מנסח...";
        try {
          const { text, engine } = await runFreeAI(`כתוב תיאור אישי קצר ומעניין (1-2 משפטים) לתחום העניין "${item.title}" באתר של מאיר חדד. טיוטה: "${item.description || ""}"`);
          item.description = text;
          card.querySelector('[data-f="description"]').value = text;
          showToast(`✨ שופר (${engine})`, "success");
        } catch (err) { showToast(`❌ ${err.message}`, "error"); }
        finally { btn.disabled = false; btn.textContent = "✨ שפר AI"; }
      };
      card.querySelector("[data-del]").onclick = () => { state.draftConfig.interests.splice(idx, 1); renderAdminInterestsAndStats(); };
      iHost.appendChild(card);
    });
  }

  const stHost = $("admin-stats-list");
  if (stHost) {
    stHost.innerHTML = "";
    state.draftConfig.stats.forEach((st, idx) => {
      const card = document.createElement("div");
      card.className = "editor-card";
      card.innerHTML = `
        <div class="editor-card-head"><strong>נתון #${idx + 1}</strong><button type="button" class="btn btn-danger-soft btn-xs" data-del>מחק</button></div>
        <div class="form-row">
          <div class="form-group" style="margin-bottom:0;"><label>ערך מובלט</label><input data-f="value"></div>
          <div class="form-group" style="margin-bottom:0;"><label>כיתוב</label><input data-f="label"></div>
        </div>
      `;
      card.querySelectorAll("[data-f]").forEach((inp) => {
        inp.value = st[inp.dataset.f] || "";
        inp.oninput = () => { st[inp.dataset.f] = inp.value; };
      });
      card.querySelector("[data-del]").onclick = () => { state.draftConfig.stats.splice(idx, 1); renderAdminInterestsAndStats(); };
      stHost.appendChild(card);
    });
  }

  const hHost = $("admin-highlights-list");
  if (hHost) {
    hHost.innerHTML = "";
    state.draftConfig.highlights.forEach((hl, idx) => {
      const card = document.createElement("div");
      card.className = "editor-card";
      card.innerHTML = `
        <div class="editor-card-head"><strong>כרטיס #${idx + 1}</strong><button type="button" class="btn btn-danger-soft btn-xs" data-del>מחק</button></div>
        <div class="form-row">
          <div class="form-group"><label>סמל / מספר</label><input data-f="badge"></div>
          <div class="form-group"><label>כותרת</label><input data-f="title"></div>
        </div>
        <div class="form-group" style="margin-bottom:0;"><label>תיאור</label><textarea rows="2" data-f="description"></textarea></div>
      `;
      card.querySelectorAll("[data-f]").forEach((inp) => {
        inp.value = hl[inp.dataset.f] || "";
        inp.oninput = () => { hl[inp.dataset.f] = inp.value; };
      });
      card.querySelector("[data-del]").onclick = () => { state.draftConfig.highlights.splice(idx, 1); renderAdminInterestsAndStats(); };
      hHost.appendChild(card);
    });
  }
}

function renderAdminCuratedAndFaqs() {
  const cHost = $("admin-curated-list");
  if (cHost) {
    cHost.innerHTML = "";
    state.draftConfig.curated.forEach((c, idx) => {
      const card = document.createElement("div");
      card.className = "editor-card";
      card.innerHTML = `
        <div class="editor-card-head">
          <strong>פריט מעניין #${idx + 1}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-ai btn-xs" data-ai-cur>✨ נסח AI</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-del>מחק</button>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>כותרת</label><input data-f="title"></div>
          <div class="form-group"><label>קטגוריה</label><input data-f="category" placeholder="כלים / אתרים / מדיה / ציוד"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>קישור (אופציונלי)</label><input data-f="url" dir="ltr" placeholder="https://..."></div>
          <div class="form-group"><label>תגית / הערה קצרה</label><input data-f="note" placeholder="חינמי • קוד פתוח"></div>
        </div>
        <div class="form-group" style="margin-bottom:0;"><label>למה זה מעניין / שווה?</label><textarea rows="2" data-f="description"></textarea></div>
      `;
      card.querySelectorAll("[data-f]").forEach((inp) => {
        inp.value = c[inp.dataset.f] || "";
        inp.oninput = () => { c[inp.dataset.f] = inp.value; };
      });
      card.querySelector("[data-ai-cur]").onclick = async (e) => {
        const btn = e.currentTarget; btn.disabled = true; btn.textContent = "✨ מנסח...";
        try {
          const { text, engine } = await runFreeAI(`כתוב המלצה קצרה וטבעית (1-2 משפטים) על "${c.title}" (${c.category || ""}) עבור מבקרים ב-MH-PAGE. מידע: "${c.description || ""}"`);
          c.description = text;
          card.querySelector('[data-f="description"]').value = text;
          showToast(`✨ נוסח (${engine})`, "success");
        } catch (err) { showToast(`❌ ${err.message}`, "error"); }
        finally { btn.disabled = false; btn.textContent = "✨ נסח AI"; }
      };
      card.querySelector("[data-del]").onclick = () => { state.draftConfig.curated.splice(idx, 1); renderAdminCuratedAndFaqs(); };
      cHost.appendChild(card);
    });
  }

  const fHost = $("admin-faqs-list");
  if (fHost) {
    fHost.innerHTML = "";
    state.draftConfig.faqs.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "editor-card";
      card.innerHTML = `
        <div class="editor-card-head">
          <strong>שאלה #${idx + 1}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-ai btn-xs" data-ai-faq>✨ נסח תשובה AI</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-del>מחק</button>
          </div>
        </div>
        <div class="form-group"><label>שאלה</label><input data-f="question"></div>
        <div class="form-group" style="margin-bottom:0;"><label>תשובה</label><textarea rows="2" data-f="answer"></textarea></div>
      `;
      card.querySelectorAll("[data-f]").forEach((inp) => {
        inp.value = f[inp.dataset.f] || "";
        inp.oninput = () => { f[inp.dataset.f] = inp.value; };
      });
      card.querySelector("[data-ai-faq]").onclick = async (e) => {
        const btn = e.currentTarget; btn.disabled = true; btn.textContent = "✨ מנסח...";
        try {
          const { text, engine } = await runFreeAI(`ענה בצורה טבעית וברורה (2 משפטים) על השאלה "${f.question}" באתר האישי MH-PAGE. טיוטה: "${f.answer || ""}"`);
          f.answer = text;
          card.querySelector('[data-f="answer"]').value = text;
          showToast(`✨ נוסח (${engine})`, "success");
        } catch (err) { showToast(`❌ ${err.message}`, "error"); }
        finally { btn.disabled = false; btn.textContent = "✨ נסח תשובה AI"; }
      };
      card.querySelector("[data-del]").onclick = () => { state.draftConfig.faqs.splice(idx, 1); renderAdminCuratedAndFaqs(); };
      fHost.appendChild(card);
    });
  }
}

function renderAdminMessages() {
  const host = $("admin-messages-list");
  if (!host) return;
  if (!state.messages.length) {
    host.innerHTML = '<div class="editor-card" style="text-align:center;color:var(--text-muted);">אין עדיין הודעות נכנסות.</div>';
    return;
  }
  host.innerHTML = state.messages.map((m) => {
    const dateStr = m.createdAt ? new Date(m.createdAt).toLocaleString("he-IL") : "";
    const isMail = m.contact && m.contact.includes("@");
    return `
      <div class="lead-card ${m.status === "handled" ? "handled" : ""}">
        <div class="editor-card-head">
          <div>
            <strong>${escapeHtml(m.name)}</strong>
            ${m.contact ? `<span style="margin-inline:8px;color:var(--gold);font-weight:700;" class="ltr-val">${escapeHtml(m.contact)}</span>` : ""}
            <small style="color:var(--text-muted);">${escapeHtml(dateStr)}</small>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${isMail ? `<a href="mailto:${encodeURIComponent(m.contact)}?subject=${encodeURIComponent(`תגובה להודעה שלך ב-MH-PAGE`)}" class="btn btn-navy btn-xs">✉️ השב במייל</a>` : ""}
            <button type="button" class="btn btn-outline btn-xs" data-toggle-msg="${escapeHtml(m.id)}" data-next-status="${m.status === "handled" ? "new" : "handled"}">
              ${m.status === "handled" ? "↩️ החזר לחדש" : "✅ סמן כנקרא"}
            </button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-del-msg="${escapeHtml(m.id)}">🗑️</button>
          </div>
        </div>
        <div style="font-size:0.92rem;">
          <strong>נושא:</strong> ${escapeHtml(m.topic || "-")}
          <p style="margin:6px 0 0;color:var(--text-muted);white-space:pre-line;">${escapeHtml(m.details || "")}</p>
        </div>
      </div>
    `;
  }).join("");

  host.querySelectorAll("[data-toggle-msg]").forEach((btn) => {
    btn.onclick = async () => {
      await setDoc(doc(db, "messages", btn.dataset.toggleMsg), { status: btn.dataset.nextStatus }, { merge: true });
    };
  });
  host.querySelectorAll("[data-del-msg]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("למחוק הודעה זו?")) return;
      await deleteDoc(doc(db, "messages", btn.dataset.delMsg));
    };
  });
}

function renderAdminDesignEditor() {
  const host = $("admin-design-editor");
  if (!host || !state.draftConfig) return;
  const cms = ensureCms(state.draftConfig);
  const th = cms.theme || {};
  const vis = cms.visibility || {};
  const lg = cms.legal || {};
  const navKeys = ["projects", "interests", "curated", "highlights", "faq", "contact"];

  host.innerHTML = `
    <div class="editor-card">
      <h4 style="margin:0 0 10px;">🏷️ לוגו האתר, כפתורי פעולה וקטגוריות</h4>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
        <img id="ed-logo-preview" src="${escapeHtml(cms.brandIcon || "./icon.svg")}" alt="לוגו" class="studio-logo-preview">
        <div style="flex:1;min-width:200px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="ed-brand-icon-url" dir="ltr" style="flex:1;min-width:150px;" value="${escapeHtml(cms.brandIcon || "./icon.svg")}">
          <button type="button" id="ed-upload-logo-btn" class="btn btn-outline btn-xs">📷 העלה תמונה</button>
          <button type="button" id="ed-reset-logo-btn" class="btn btn-outline btn-xs">↩️ ברירת מחדל</button>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>כיתוב כפתור פתיחת אפליקציה</label><input id="ed-open-app-txt" value="${escapeHtml(cms.openAppBtnText || "🚀 פתח אפליקציה")}"></div>
        <div class="form-group"><label>כיתוב כפתור פתיחה בהמלצות</label><input id="ed-open-cur-txt" value="${escapeHtml(cms.openCuratedBtnText || "🔗 פתח")}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>כיתוב "הכל" בסינון פרויקטים</label><input id="ed-all-proj-cat" value="${escapeHtml(cms.allProjectCategoryLabel || "הכל")}"></div>
        <div class="form-group"><label>כיתוב "הכל" בסינון המלצות</label><input id="ed-all-cur-cat" value="${escapeHtml(cms.allCuratedCategoryLabel || "הכל")}"></div>
      </div>
      <div class="form-group" style="margin-bottom:0;">
        <label>קטגוריית ברירת מחדל לתמונות אוטומטיות</label>
        <input id="ed-default-auto-cat" value="${escapeHtml(cms.defaultAutoCategory || "אפליקציות Web")}">
      </div>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">📢 פס הודעה עליון באתר</h4>
      <div class="form-row">
        <label class="studio-check-label"><input type="checkbox" id="ed-ann-enabled" ${cms.announcement?.enabled ? "checked" : ""}> הצג פס הודעה בראש האתר</label>
        <select id="ed-ann-tone">
          <option value="accent" ${cms.announcement?.tone === "accent" ? "selected" : ""}>💠 טורקיז/סגול מודרני</option>
          <option value="success" ${cms.announcement?.tone === "success" ? "selected" : ""}>✅ ירוק עדכון</option>
          <option value="danger" ${cms.announcement?.tone === "danger" ? "selected" : ""}>⚠️ התראה אדומה</option>
        </select>
      </div>
      <div class="form-group" style="margin-top:10px;margin-bottom:0;">
        <label>טקסט ההודעה</label>
        <input id="ed-ann-text" placeholder="למשל: אפליקציה חדשה עלתה לאוויר!" value="${escapeHtml(cms.announcement?.text || "")}">
      </div>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">🧭 תפריט הניווט העליון (שמות והצגה/הסתרה)</h4>
      ${navKeys.map((k) => {
        const item = cms.navLinks?.[k] || { label: k, visible: true };
        return `
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">
            <label style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:0.85rem;">
              <input type="checkbox" data-nav-vis="${k}" ${item.visible !== false ? "checked" : ""}> הצג
            </label>
            <input style="flex:1;min-width:160px;" data-nav-lbl="${k}" value="${escapeHtml(item.label || "")}">
          </div>
        `;
      }).join("")}
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">↕️ סדר הסקציות בדף</h4>
      <p style="margin:0 0 12px;color:var(--text-muted);font-size:0.88rem;">הסדר משפיע על תצוגת הדף בלבד. קישורי התפריט העליון והתחתון ממשיכים להגיע לכל סקציה מכל מיקום.</p>
      ${getSectionOrder(cms).map((id, i, arr) => `
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
          <strong style="flex:1;font-size:0.92rem;">${escapeHtml(cms.navLinks?.[id]?.label || id)}</strong>
          <button type="button" class="btn btn-outline btn-xs" data-sec-move="${id}" data-dir="-1" ${i === 0 ? "disabled" : ""} aria-label="הזז למעלה">↑</button>
          <button type="button" class="btn btn-outline btn-xs" data-sec-move="${id}" data-dir="1" ${i === arr.length - 1 ? "disabled" : ""} aria-label="הזז למטה">↓</button>
        </div>`).join("")}
      <button type="button" id="ed-reset-section-order-btn" class="btn btn-outline btn-xs" style="margin-top:4px;">↩️ אפס לסדר המקורי</button>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">👁️ הצגה והסתרה של סקציות וכפתורים</h4>
      <div class="studio-check-grid">
        <label class="studio-check-label"><input type="checkbox" data-vis="showHeroShowcase" ${vis.showHeroShowcase !== false ? "checked" : ""}> 🖼️ מצגת פרויקטים בראש האתר</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showStats" ${vis.showStats !== false ? "checked" : ""}> 📊 קוביות נתונים מהירים</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showProjects" ${vis.showProjects !== false ? "checked" : ""}> 🚀 סקציית פרויקטים</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showProjectFilters" ${vis.showProjectFilters !== false ? "checked" : ""}> 🏷️ סינון קטגוריות בפרויקטים</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showInterests" ${vis.showInterests !== false ? "checked" : ""}> 🎯 סקציית תחומי עניין</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showCurated" ${vis.showCurated !== false ? "checked" : ""}> 💡 סקציית דברים מעניינים</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showCuratedFilters" ${vis.showCuratedFilters !== false ? "checked" : ""}> 🏷️ סינון קטגוריות בהמלצות</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showHighlights" ${vis.showHighlights !== false ? "checked" : ""}> ⚡ סקציית אודות וסטאק</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showFaq" ${vis.showFaq !== false ? "checked" : ""}> ❓ שאלות נפוצות</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showContact" ${vis.showContact !== false ? "checked" : ""}> ✉️ אזור יצירת קשר</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showShareBtns" ${vis.showShareBtns !== false ? "checked" : ""}> 📤 כפתורי שיתוף</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showInstallPwa" ${vis.showInstallPwa !== false ? "checked" : ""}> 📲 כפתור התקנת אפליקציה</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showScrollDock" ${vis.showScrollDock !== false ? "checked" : ""}> ▲▼ סרגל גלילה מהירה</label>
        <label class="studio-check-label"><input type="checkbox" data-vis="showMobileBar" ${vis.showMobileBar !== false ? "checked" : ""}> 📱 סרגל ניווט תחתון במובייל</label>
      </div>
    </div>

    <div class="editor-card">
      <div class="editor-card-head">
        <h4 style="margin:0;">🎨 צבעים, גופן, עיגול פינות ו-CSS חי</h4>
        <button type="button" id="ed-reset-theme-btn" class="btn btn-danger-soft btn-xs">↩️ אפס עיצוב</button>
      </div>
      <div class="studio-color-grid" style="margin-bottom:12px;">
        <label class="studio-color-box"><span>צבע מותג ראשי</span><input type="color" id="ed-col-acc" value="${escapeHtml(th.accent || "#38BDF8")}"></label>
        <label class="studio-color-box"><span>צבע מותג משני</span><input type="color" id="ed-col-acc2" value="${escapeHtml(th.accent2 || "#818CF8")}"></label>
        <label class="studio-color-box"><span>רקע מצב לילה</span><input type="color" id="ed-col-bg-d" value="${escapeHtml(th.bgDark || "#090D16")}"></label>
        <label class="studio-color-box"><span>רקע מצב יום</span><input type="color" id="ed-col-bg-l" value="${escapeHtml(th.bgLight || "#F8FAFC")}"></label>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>עיגול פינות כרטיסים: <strong id="ed-rad-val">${Number(th.radius || 16)}px</strong></label>
          <input type="range" id="ed-radius" min="6" max="30" value="${Number(th.radius || 16)}" style="width:100%;accent-color:var(--accent);">
        </div>
        <div class="form-group">
          <label>גודל טקסט כללי: <strong id="ed-font-val">${Number(th.fontScale || 100)}%</strong></label>
          <input type="range" id="ed-font-scale" min="85" max="120" value="${Number(th.fontScale || 100)}" style="width:100%;accent-color:var(--accent);">
        </div>
      </div>
      <div class="form-group" style="margin-bottom:0;">
        <label>CSS מותאם אישית</label>
        <textarea id="ed-custom-css" rows="5" class="studio-code-area" style="min-height:110px;" placeholder="/* למשל: .project-card { border-width: 2px; } */">${escapeHtml(th.customCss || "")}</textarea>
      </div>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">⚖️ חלון זכויות יוצרים ותנאי שימוש</h4>
      <div class="form-row">
        <div class="form-group"><label>כותרת החלון</label><input id="ed-lg-title" value="${escapeHtml(lg.modalTitle || "")}"></div>
        <div class="form-group"><label>כיתוב כפתור אישור</label><input id="ed-lg-btn" value="${escapeHtml(lg.acceptBtnText || "")}"></div>
      </div>
      <div class="form-group"><label>שורת זכויות מודגשת</label><input id="ed-lg-copy-title" value="${escapeHtml(lg.copyrightTitle || "")}"></div>
      <div class="form-group"><label>טקסט זכויות יוצרים</label><textarea id="ed-lg-copy-body" rows="2">${escapeHtml(lg.copyrightBody || "")}</textarea></div>
      <div class="form-group"><label>טקסט הגבלת אחריות</label><textarea id="ed-lg-disc" rows="2">${escapeHtml(lg.disclaimerBody || "")}</textarea></div>
      <label class="studio-check-label"><input type="checkbox" id="ed-lg-popup" ${lg.showPopupToGuests !== false ? "checked" : ""}> הצג חלון אישור בכניסה ראשונה לאורחים</label>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">✉️ נושאים לבחירה בטופס יצירת קשר</h4>
      <div class="form-group" style="margin-bottom:0;">
        <label>נושא אחד בכל שורה — מחליף את רשימת הנושאים באתר</label>
        <textarea id="ed-contact-topics" rows="4">${escapeHtml((Array.isArray(cms.contactTopics) ? cms.contactTopics : []).join("\n"))}</textarea>
      </div>
    </div>

    <div class="editor-card">
      <div class="editor-card-head" style="margin-bottom:0;">
        <span>🎯 טקסטים ותוויות שנערכו בלחיצה ישירה: <strong>${Object.keys(cms.textOverrides || {}).length}</strong></span>
        <button type="button" id="ed-clear-overrides-btn" class="btn btn-danger-soft btn-xs">↩️ אפס שינויי טקסט חופשי</button>
      </div>
    </div>
  `;

  const syncDesignDraft = () => {
    cms.brandIcon = ($("ed-brand-icon-url")?.value || "").trim() || "./icon.svg";
    if ($("ed-logo-preview")) $("ed-logo-preview").src = cms.brandIcon;
    cms.openAppBtnText = ($("ed-open-app-txt")?.value || "").trim() || "🚀 פתח אפליקציה";
    cms.openCuratedBtnText = ($("ed-open-cur-txt")?.value || "").trim() || "🔗 פתח";
    cms.allProjectCategoryLabel = ($("ed-all-proj-cat")?.value || "").trim() || "הכל";
    cms.allCuratedCategoryLabel = ($("ed-all-cur-cat")?.value || "").trim() || "הכל";
    cms.defaultAutoCategory = ($("ed-default-auto-cat")?.value || "").trim() || "אפליקציות Web";
    cms.announcement = {
      enabled: Boolean($("ed-ann-enabled")?.checked),
      tone: $("ed-ann-tone")?.value || "accent",
      text: ($("ed-ann-text")?.value || "").trim()
    };
    navKeys.forEach((k) => {
      cms.navLinks[k] = {
        visible: Boolean(host.querySelector(`[data-nav-vis="${k}"]`)?.checked),
        label: (host.querySelector(`[data-nav-lbl="${k}"]`)?.value || "").trim() || k
      };
    });
    host.querySelectorAll("[data-vis]").forEach((cb) => { cms.visibility[cb.dataset.vis] = cb.checked; });
    cms.theme = {
      accent: $("ed-col-acc")?.value || "#38BDF8",
      accent2: $("ed-col-acc2")?.value || "#818CF8",
      bgDark: $("ed-col-bg-d")?.value || "#090D16",
      bgLight: $("ed-col-bg-l")?.value || "#F8FAFC",
      radius: Number($("ed-radius")?.value) || 16,
      fontScale: Number($("ed-font-scale")?.value) || 100,
      customCss: $("ed-custom-css")?.value || ""
    };
    cms.contactTopics = ($("ed-contact-topics")?.value || "").split("\n").map(t => t.trim()).filter(Boolean);
    cms.legal = {
      modalTitle: ($("ed-lg-title")?.value || "").trim(),
      acceptBtnText: ($("ed-lg-btn")?.value || "").trim(),
      copyrightTitle: ($("ed-lg-copy-title")?.value || "").trim(),
      copyrightBody: ($("ed-lg-copy-body")?.value || "").trim(),
      disclaimerBody: ($("ed-lg-disc")?.value || "").trim(),
      showPopupToGuests: Boolean($("ed-lg-popup")?.checked)
    };
    if ($("ed-rad-val")) $("ed-rad-val").textContent = `${cms.theme.radius}px`;
    if ($("ed-font-val")) $("ed-font-val").textContent = `${cms.theme.fontScale}%`;
    applyCmsTheme(cms.theme);
    markStudioDirty(true);
  };

  host.querySelectorAll("input, select, textarea").forEach((el) => {
    el.addEventListener("input", syncDesignDraft);
    el.addEventListener("change", syncDesignDraft);
  });

  host.querySelectorAll("[data-sec-move]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.secMove;
      const dir = Number(btn.dataset.dir);
      const order = getSectionOrder(cms);
      const i = order.indexOf(id);
      const t = i + dir;
      if (i < 0 || t < 0 || t >= order.length) return;
      [order[i], order[t]] = [order[t], order[i]];
      cms.sectionOrder = order;
      markStudioDirty(true);
      renderAdminDesignEditor();
    };
  });
  $("ed-reset-section-order-btn").onclick = () => {
    cms.sectionOrder = [];
    markStudioDirty(true);
    renderAdminDesignEditor();
  };

  $("ed-upload-logo-btn").onclick = () => $("cms-brand-icon-input")?.click();
  $("ed-reset-logo-btn").onclick = () => { $("ed-brand-icon-url").value = "./icon.svg"; syncDesignDraft(); };
  $("ed-reset-theme-btn").onclick = () => {
    cms.theme = structuredClone(DEFAULT_SITE_CONFIG.cms.theme);
    applyCmsTheme(cms.theme);
    markStudioDirty(true);
    renderAdminDesignEditor();
  };
  $("ed-clear-overrides-btn").onclick = () => {
    cms.textOverrides = {};
    markStudioDirty(true);
    renderAdminDesignEditor();
    showToast("↩️ שינויי הטקסט החופשי אופסו בטיוטה — לחץ שמור ופרסם");
  };
}

function renderAdminFirebaseEditor() {
  const host = $("admin-firebase-editor");
  if (!host || !state.draftConfig) return;
  const cms = ensureCms(state.draftConfig);
  const cc = cms.customCode || { enabled: true, htmlTop: "", htmlBottom: "", js: "" };
  const fbCfg = getActiveFirebaseConfig();
  const projectId = fbCfg?.projectId || "mh-page";
  host.innerHTML = `
    <div class="editor-card">
      <h4 style="margin:0 0 8px;">🔥 עורך מסמכי Firebase Firestore חי (עריכה ישירה בענן)</h4>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <select id="fb-doc-sel" style="flex:1;min-width:210px;">
          <option value="siteConfig::main">🌐 siteConfig / main (כל הגדרות ותוכן האתר)</option>
          <option value="adminSecrets::aiConfig">🔐 adminSecrets / aiConfig (מפתחות AI)</option>
        </select>
        <button type="button" id="fb-load-doc-btn" class="btn btn-outline btn-xs">⬇️ טען מ-Firebase</button>
        <button type="button" id="fb-scan-all-btn" class="btn btn-outline btn-xs">🔄 טען גם פרויקטים והודעות</button>
      </div>
      <div id="fb-doc-meta" style="font-size:0.8rem;font-weight:700;color:var(--accent);margin-bottom:6px;"></div>
      <textarea id="fb-doc-area" class="studio-code-area" placeholder="לחץ 'טען מ-Firebase' כדי לערוך את המסמך ישירות בענן..."></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button type="button" id="fb-save-doc-btn" class="btn btn-primary btn-xs">🔥 שמור ישירות ל-Firebase</button>
        <button type="button" id="fb-fmt-doc-btn" class="btn btn-outline btn-xs">✨ סדר פורמט</button>
        <button type="button" id="fb-copy-doc-btn" class="btn btn-outline btn-xs">📋 העתק</button>
        <button type="button" id="fb-del-doc-btn" class="btn btn-danger-soft btn-xs">🗑️ מחק מסמך</button>
      </div>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 8px;">⚡ קוד חי בענן (HTML ו-JavaScript שנשמרים ב-Firebase)</h4>
      <p style="margin:0 0 10px;font-size:0.84rem;color:var(--text-muted);">
        ${TRUST_CMS_CODE ? 'הקוד מופעל לפי הגדרת הקובץ. מצב בטוח זמין עם <code>?safemode=1</code>.' : 'קטעי HTML, JavaScript ו-CSS חופשיים נשמרים אך אינם רצים בגרסה זו; צבעים ותוכן רגיל פועלים כרגיל.'}
      </p>
      <label class="studio-check-label" style="margin-bottom:10px;">
        <input type="checkbox" id="ed-cc-enabled" ${cc.enabled !== false ? "checked" : ""}> הפעל קוד HTML / JS מותאם
      </label>
      <div class="form-group">
        <label>HTML מותאם בראש הדף (מעל אזור הפתיחה)</label>
        <textarea id="ed-cc-top" rows="3" class="studio-code-area" style="min-height:80px;">${escapeHtml(cc.htmlTop || "")}</textarea>
      </div>
      <div class="form-group">
        <label>HTML מותאם בתחתית הדף (מעל הפוטר)</label>
        <textarea id="ed-cc-bottom" rows="3" class="studio-code-area" style="min-height:80px;">${escapeHtml(cc.htmlBottom || "")}</textarea>
      </div>
      <div class="form-group">
        <label>JavaScript חי (מקבל <code>api</code> עם <code>state, renderAllPublicSections, showToast</code>)</label>
        <textarea id="ed-cc-js" rows="4" class="studio-code-area" style="min-height:100px;">${escapeHtml(cc.js || "")}</textarea>
      </div>
      <button type="button" id="ed-cc-test-btn" class="btn btn-outline btn-xs" ${!TRUST_CMS_CODE || IS_SAFE_MODE ? "disabled" : ""}>▶️ הרץ ובדוק JS עכשיו</button>
    </div>

    <div class="editor-card">
      <h4 style="margin:0 0 10px;">חיבור Firebase והרשאות</h4>
      <p>פרויקט: <code>${escapeHtml(projectId)}</code>. ההתחברות עם Google משתמשת בתצורת האתר הקיימת. לשינוי הפרויקט או חוקי הגישה, פעלו לפי מדריך ההתקנה שבחבילה.</p>
      <div class="mh-cloud-actions">
        <a href="https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/rules" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🔗 פתח Rules ב-Firebase Console ↗</a>
        <a href="https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/data" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-xs">📂 פתח Firestore Data ↗</a>
      </div>
    </div>
  `;

  const syncCustomCode = () => {
    cms.customCode = {
      enabled: Boolean($("ed-cc-enabled")?.checked),
      htmlTop: $("ed-cc-top")?.value || "",
      htmlBottom: $("ed-cc-bottom")?.value || "",
      js: $("ed-cc-js")?.value || ""
    };
    markStudioDirty(true);
  };
  ["ed-cc-enabled", "ed-cc-top", "ed-cc-bottom", "ed-cc-js"].forEach((id) => {
    $(id)?.addEventListener("input", syncCustomCode);
    $(id)?.addEventListener("change", syncCustomCode);
  });
  $("ed-cc-test-btn").onclick = () => {
    if (!TRUST_CMS_CODE || IS_SAFE_MODE) return;
    syncCustomCode();
    const published = state.config.cms;
    try { state.config.cms = mergeCmsConfig(cms); applyCmsCustomCode(true); }
    finally { state.config.cms = published; }
    showToast("▶️ הקוד הורץ לבדיקה — לחץ 'שמור ופרסם לענן' כדי לשמור", "success");
  };

  const loadDoc = async () => {
    if (!db || !state.isAdmin) return;
    const [col, id] = ($("fb-doc-sel").value || "").split("::");
    if (!col || !id) return;
    $("fb-doc-meta").textContent = "⏳ טוען מ-Firebase...";
    try {
      const snap = await getDoc(doc(db, col, id));
      if (!snap.exists()) {
        $("fb-doc-area").value = "{}";
        $("fb-doc-meta").textContent = `ℹ️ המסמך ${col}/${id} לא קיים עדיין בענן.`;
        return;
      }
      const txt = JSON.stringify(snap.data(), null, 2);
      const kb = (new Blob([txt]).size / 1024).toFixed(1);
      $("fb-doc-area").value = txt;
      $("fb-doc-meta").textContent = `✅ נטען: ${col}/${id} • משקל: ${kb} KB / 1000 KB`;
    } catch (err) { $("fb-doc-meta").textContent = `❌ שגיאה: ${err.message}`; }
  };
  $("fb-load-doc-btn").onclick = loadDoc;
  $("fb-doc-sel").onchange = loadDoc;
  $("fb-scan-all-btn").onclick = async () => {
    if (!db || !state.isAdmin) return;
    try {
      const [pSnap, mSnap] = await Promise.all([getDocs(collection(db, "projects")), getDocs(collection(db, "messages"))]);
      const sel = $("fb-doc-sel");
      sel.innerHTML = `<option value="siteConfig::main">🌐 siteConfig / main</option><option value="adminSecrets::aiConfig">🔐 adminSecrets / aiConfig</option>` +
        pSnap.docs.map((d) => `<option value="projects::${escapeHtml(d.id)}">🚀 projects / ${escapeHtml(d.data()?.title || d.id)}</option>`).join("") +
        mSnap.docs.map((d) => `<option value="messages::${escapeHtml(d.id)}">📩 messages / ${escapeHtml(d.data()?.name || d.id)}</option>`).join("");
      showToast(`✅ נטענו ${pSnap.size} פרויקטים ו-${mSnap.size} הודעות`, "success");
    } catch (err) { showToast(`❌ ${err.message}`, "error"); }
  };
  $("fb-fmt-doc-btn").onclick = () => {
    try {
      const p = JSON.parse($("fb-doc-area").value);
      $("fb-doc-area").value = JSON.stringify(p, null, 2);
      $("fb-doc-meta").textContent = `✅ JSON תקין • ${(new Blob([$("fb-doc-area").value]).size / 1024).toFixed(1)} KB`;
    } catch (err) { $("fb-doc-meta").textContent = `❌ שגיאת JSON: ${err.message}`; }
  };
  $("fb-copy-doc-btn").onclick = () => navigator.clipboard.writeText($("fb-doc-area").value).then(() => showToast("📋 הועתק!", "success")).catch(() => {});
  $("fb-save-doc-btn").onclick = async () => {
    const [col, id] = ($("fb-doc-sel").value || "").split("::");
    if (!col || !id || !db || !state.isAdmin) return;
    try {
      const parsed = JSON.parse($("fb-doc-area").value);
      const bytes = new Blob([JSON.stringify(parsed)]).size;
      if (bytes > 980000) throw new Error(`חריגה ממגבלת 1MB (${(bytes / 1024).toFixed(1)} KB)`);
      if (!confirm(`לשמור ישירות למסמך ${col}/${id} ב-Firebase?`)) return;
      await setDoc(doc(db, col, id), parsed);
      $("fb-doc-meta").textContent = `🔥 נשמר ישירות ב-Firebase (${col}/${id}) ✓`;
      showToast(`🔥 ${col}/${id} עודכן ישירות ב-Firebase!`, "success");
      if (col === "siteConfig" && id === "main") state.draftConfig = mergeSiteConfig(parsed);
    } catch (err) {
      $("fb-doc-meta").textContent = `❌ ${err.message}`;
      showToast(`❌ ${err.message}`, "error");
    }
  };
  $("fb-del-doc-btn").onclick = async () => {
    const [col, id] = ($("fb-doc-sel").value || "").split("::");
    if (!col || !id || col === "siteConfig") return showToast("⚠️ לא ניתן למחוק את siteConfig/main", "error");
    if (!confirm(`למחוק לצמיתות את ${col}/${id} מ-Firebase?`)) return;
    await deleteDoc(doc(db, col, id));
    $("fb-doc-area").value = "";
    showToast(`🗑️ ${col}/${id} נמחק מ-Firebase`, "success");
  };

  setTimeout(loadDoc, 60);
}

function renderAdminJsonEditor() {
  const host = $("admin-json-editor");
  if (!host || !state.draftConfig) return;
  host.innerHTML = `
    <div class="editor-card">
      <h4 style="margin:0 0 8px;">🧬 עורך JSON מלא (שליטה ב-100% בכל נתוני MH-PAGE)</h4>
      <textarea id="ed-raw-json" class="studio-code-area" style="min-height:320px;">${escapeHtml(JSON.stringify(state.draftConfig, null, 2))}</textarea>
      <div id="ed-raw-json-status" style="font-size:0.82rem;font-weight:700;margin-top:6px;"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
        <button type="button" id="ed-json-apply-btn" class="btn btn-primary btn-xs">✅ החל JSON לטיוטה</button>
        <button type="button" id="ed-json-fmt-btn" class="btn btn-outline btn-xs">✨ סדר פורמט</button>
        <button type="button" id="ed-json-copy-btn" class="btn btn-outline btn-xs">📋 העתק</button>
        <button type="button" id="ed-json-rollback-btn" class="btn btn-outline btn-xs" ${state.lastJsonRollback ? "" : "hidden"}>↩️ שחזר גרסה קודמת</button>
      </div>
    </div>
  `;
  $("ed-json-fmt-btn").onclick = () => {
    try {
      $("ed-raw-json").value = JSON.stringify(JSON.parse($("ed-raw-json").value), null, 2);
      $("ed-raw-json-status").textContent = "✅ JSON תקין"; $("ed-raw-json-status").style.color = "#22C55E";
    } catch (err) { $("ed-raw-json-status").textContent = `❌ ${err.message}`; $("ed-raw-json-status").style.color = "#EF4444"; }
  };
  $("ed-json-copy-btn").onclick = () => navigator.clipboard.writeText($("ed-raw-json").value).then(() => showToast("📋 הועתק!", "success")).catch(() => {});
  $("ed-json-apply-btn").onclick = () => {
    try {
      const parsed = JSON.parse($("ed-raw-json").value);
      state.lastJsonRollback = structuredClone(state.draftConfig);
      state.draftConfig = mergeSiteConfig(parsed);
      markStudioDirty(true);
      populateProfileForm();
      renderAdminSectionsEditor();
      renderAdminInterestsAndStats();
      renderAdminCuratedAndFaqs();
      renderAdminDesignEditor();
      renderAdminJsonEditor();
      showToast("✅ ה-JSON הוחל לטיוטה — לחץ 'שמור ופרסם לענן' לפרסום!", "success");
    } catch (err) { $("ed-raw-json-status").textContent = `❌ ${err.message}`; $("ed-raw-json-status").style.color = "#EF4444"; }
  };
  $("ed-json-rollback-btn").onclick = () => {
    if (!state.lastJsonRollback) return;
    state.draftConfig = structuredClone(state.lastJsonRollback);
    state.lastJsonRollback = null;
    renderAdminJsonEditor();
    showToast("↩️ הגרסה הקודמת שוחזרה לטיוטה");
  };
}

function compareCloudValue(a, b) {
  const stable = (value) => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
    return value;
  };
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

async function saveAllConfigToCloud() {
  if (!db || !state.isAdmin || !state.draftConfig || state.studioSaving) return;
  if (!navigator.onLine) { showToast('אין חיבור. הטיוטה נשארה פתוחה.', 'error'); return; }
  const cleanDraft = sanitizeConfigEmails(structuredClone(state.draftConfig));
  if (new Blob([JSON.stringify(cleanDraft)]).size > 980000) {
    showToast('הגדרות האתר חורגות ממגבלת הגודל בענן. הקטינו את התמונות.', 'error');
    return;
  }
  const btn = $('save-all-config-btn');
  const modalBody = $('admin-studio-modal').querySelector('.modal-body');
  const uid = state.user.uid;
  const base = structuredClone(state.studioBaseConfig);
  const configDirty = !compareCloudValue(cleanDraft, mergeSiteConfig(base || {}));
  const pending = (state.draftProjects || []).filter(p => p._dirty).map(p => {
    const { id, ...data } = state.studioBaseProjects.get(String(p.id)) || {};
    return { ref: doc(db, 'projects', String(p.id)), id: String(p.id), base: id ? data : null, update: projectWriteData(p) };
  });
  if (!configDirty && !pending.length) { showToast('אין שינויי תוכן לפרסם. הגדרות AI נשמרות בלשונית AI.'); return; }
  state.studioSaving = true;
  modalBody.inert = true;
  btn.disabled = true; btn.textContent = 'שומר לענן…';
  setCloudStatus('syncing', 'שומר שינויים…');
  try {
    const configRef = doc(db, 'siteConfig', 'main');
    await runTransaction(db, async tx => {
      if (state.user?.uid !== uid || !state.isAdmin) throw new Error('החשבון בניהול השתנה.');
      const read = async (ref, expected) => {
        const snap = await tx.get(ref);
        if (!compareCloudValue(snap.exists() ? snap.data() : null, expected)) {
          throw new Error('התוכן השתנה בחלון אחר. שמרו עותק של הטיוטה בלשונית גיבוי לפני פתיחה מחדש.');
        }
      };
      if (configDirty) await read(configRef, base);
      for (const item of pending) await read(item.ref, item.base);
      if (configDirty) tx.set(configRef, cleanDraft);
      for (const item of pending) tx.set(item.ref, item.update, { merge: true });
    });
    if (state.user?.uid !== uid) return;
    if (configDirty) {
      state.studioBaseConfig = structuredClone(cleanDraft);
      state.config = mergeSiteConfig(cleanDraft);
    }
    for (const item of pending) {
      const p = state.draftProjects.find(p => String(p.id) === item.id);
      if (p) delete p._dirty;
      state.studioBaseProjects.set(item.id, { ...item.base, ...item.update, id: item.id });
    }
    renderAllPublicSections();
    markStudioDirty(false);
    setCloudStatus('online', 'מסונכרן לענן ✓');
    showToast('✅ השינויים פורסמו ב-MH-PAGE!', 'success');
  } catch (err) {
    setCloudStatus('error', 'הטיוטה לא פורסמה');
    showToast(`השמירה נכשלה: ${err.message}`, 'error');
  } finally {
    state.studioSaving = false;
    modalBody.inert = false;
    btn.disabled = false; btn.textContent = '💾 שמור ופרסם שינויים לענן';
  }
}

async function seedDefaultDataToCloud() {
  if (!db || !state.isAdmin) return;
  if (!confirm("לטעון את נתוני הפתיחה של MH-PAGE והפרויקטים לדוגמה אל Cloud Firestore?")) return;
  setCloudStatus("syncing", "מעלה נתוני פתיחה...");
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "siteConfig", "main"), DEFAULT_SITE_CONFIG);
    batch.delete(doc(db, "projects", "proj-automation"));
    DEFAULT_PROJECTS.forEach((p) => {
      const { id, ...rest } = p;
      batch.set(doc(db, "projects", id), rest);
    });
    await batch.commit();
    setCloudStatus("online", "מסונכרן לענן ✓");
    showToast("☁️ נתוני הפתיחה הועלו לענן בהצלחה!", "success");
  } catch (err) {
    showToast(`❌ שגיאה: ${err.message}`, "error");
  }
}

// =========================================================================
// PWA, Service Worker, Theme, Smart Scroll & Events
// =========================================================================
function initPwaAndServiceWorker() {
  // Forced immediate updates. The moment a new release is live on the
  // server, an open site/app detects it (poll + foreground checks below)
  // and reloads itself onto it — no manual refresh, no closing tabs.
  // The one exception is an open CMS editor with unsaved edits: there the
  // update waits for the next refresh so a draft is never displaced.
  const hasUnsavedEdits = () => Boolean(
    $('admin-studio-modal')?.classList.contains('open')
    || state.studioSaving
    || (state.draftProjects || []).some((p) => p?._dirty)
  );
  const showUpdateBanner = () => {
    const banner = $('pwa-update-status');
    if (banner) {
      banner.textContent = 'עדכון מוכן וייכנס לתוקף ברענון הבא. שמור את העריכות ורענן כדי לעבור לגרסה החדשה.';
      banner.hidden = false;
    }
  };
  let reloadingForUpdate = false;
  const reloadForUpdate = () => {
    if (reloadingForUpdate) return;
    if (hasUnsavedEdits()) { showUpdateBanner(); return; }
    reloadingForUpdate = true;
    window.location.reload();
  };
  // Clean the cache-bust marker a forced reload may have left in the URL.
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('mhv')) {
      url.searchParams.delete('mhv');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch {}

  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) reloadForUpdate();
    });
    // The worker asks before force-navigating this window onto a new
    // version; answer honestly about unsaved edits.
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'MH_UPDATE_READY') {
        const dirty = hasUnsavedEdits();
        if (dirty) showUpdateBanner();
        event.ports?.[0]?.postMessage({ dirty });
      }
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        const activateWaiting = () => {
          if (reg.waiting && navigator.serviceWorker.controller) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        };
        activateWaiting();
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed') activateWaiting();
          });
        });

        // Last-resort force: if the normal worker update path has not
        // reloaded us shortly after a new release was detected, purge
        // every cache, drop the worker, and reload past the HTTP cache.
        const hardForceReload = async () => {
          if (reloadingForUpdate || hasUnsavedEdits()) { showUpdateBanner(); return; }
          try {
            const last = Number(sessionStorage.getItem('mh_force_reload_at') || 0);
            if (Date.now() - last < 90 * 1000) return; // never loop
            sessionStorage.setItem('mh_force_reload_at', String(Date.now()));
          } catch {}
          reloadingForUpdate = true;
          try {
            // Drop the precached shell and reload through the worker: its
            // network-first fetch revalidates every code file, so the new
            // release executes even though the browser HTTP cache may
            // still hold the previous app.js / default-data.js (GitHub
            // Pages serves them cacheable for 10 minutes). Unregistering
            // the worker here would remove that protection and let the
            // HTTP cache resurrect the old code.
            if ('caches' in window) {
              const names = await caches.keys();
              await Promise.all(names.map((name) => caches.delete(name)));
            }
          } catch {}
          window.location.reload();
        };
        const forceUpdateNow = async () => {
          if (hasUnsavedEdits()) { showUpdateBanner(); return; }
          try { await reg.update(); } catch {}
          activateWaiting();
          window.setTimeout(() => { if (!reloadingForUpdate) hardForceReload(); }, 4000);
        };

        // Detect a new release the moment it is live: poll the version
        // signatures (ETag / Last-Modified) of the code files. Any change
        // — even an upload that forgot to bump the worker — forces the
        // update. Confirmed twice, a few seconds apart, so a CDN still
        // propagating the upload cannot trigger a flip-flop reload.
        const WATCHED = ['./index.html', './app.js', './default-data.js', './sw.js'];
        let baseline = null;
        let pendingSignature = null;
        const fetchSignature = async () => {
          const parts = await Promise.all(WATCHED.map(async (path) => {
            const res = await fetch(path, { method: 'HEAD', cache: 'no-store' });
            if (!res.ok) throw new Error(`HEAD ${path} ${res.status}`);
            return `${res.headers.get('etag') || ''}|${res.headers.get('last-modified') || ''}`;
          }));
          return parts.join(';;');
        };
        const checkForNewRelease = async () => {
          if (reloadingForUpdate || document.visibilityState !== 'visible' || !navigator.onLine) return;
          let signature;
          try { signature = await fetchSignature(); } catch { return; }
          if (baseline === null) {
            // Compare against the signature stored by the previous session
            // too: an upload that finished while this page was loading (or
            // while the app was closed and the old shell was served) must
            // still be caught, not adopted as the new baseline.
            let stored = null;
            try { stored = localStorage.getItem('mh_release_signature'); } catch {}
            baseline = stored || signature;
            if (!stored) {
              try { localStorage.setItem('mh_release_signature', signature); } catch {}
              return;
            }
            if (signature === baseline) return;
            // fall through: signature differs from the stored baseline
          }
          if (signature === baseline) { pendingSignature = null; return; }
          if (pendingSignature !== signature) {
            pendingSignature = signature;
            window.setTimeout(checkForNewRelease, 3000);
            return;
          }
          pendingSignature = null;
          baseline = signature;
          try { localStorage.setItem('mh_release_signature', signature); } catch {}
          forceUpdateNow();
        };
        const checkForUpdate = () => {
          reg.update().catch(() => {});
          checkForNewRelease();
        };
        checkForUpdate();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForUpdate();
        });
        window.addEventListener('pageshow', checkForUpdate);
        window.addEventListener('focus', checkForUpdate);
        window.addEventListener('online', checkForUpdate);
        window.setInterval(checkForNewRelease, 20 * 1000);
      })
      .catch((err) => console.warn('Offline shell unavailable:', err));
  }

  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const installBtn = $("install-pwa-btn");
  if (installBtn && isStandalone) installBtn.classList.add("is-installed");

  if (installBtn) {
    installBtn.onclick = async () => {
      if (deferredPwaPrompt) {
        deferredPwaPrompt.prompt();
        const choice = await deferredPwaPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          installBtn.classList.add("is-installed");
          showToast("✅ MH-PAGE הותקן למסך הבית!", "success");
        }
        deferredPwaPrompt = null;
        return;
      }
      const ua = navigator.userAgent || "";
      const isIOS = /iPhone|iPad|iPod/i.test(ua);
      const isAndroid = /Android/i.test(ua);
      const body = $("pwa-install-guide-body");
      if (body) {
        if (isIOS) {
          body.innerHTML = `<p style="margin-top:0;"><strong>להתקנה באייפון / אייפד:</strong></p><ol style="padding-right:20px;margin:0;"><li>לחץ על כפתור ה<strong>שיתוף</strong> בתחתית Safari.</li><li>בחר <strong>"הוסף למסך הבית"</strong> ← <strong>"הוסף"</strong>.</li></ol>`;
        } else if (isAndroid) {
          body.innerHTML = `<p style="margin-top:0;"><strong>להתקנה באנדרואיד (Chrome):</strong></p><ol style="padding-right:20px;margin:0;"><li>לחץ על <strong>3 הנקודות (⋮)</strong> למעלה.</li><li>בחר <strong>"התקן אפליקציה"</strong> או <strong>"הוסף למסך הבית"</strong>.</li></ol>`;
        } else {
          body.innerHTML = `<p style="margin-top:0;"><strong>להתקנה במחשב:</strong></p><p style="margin:0;">ב-Chrome או Edge לחץ על אייקון ההתקנה שבשורת הכתובת למעלה.</p>`;
        }
      }
      openModal("pwa-install-modal");
    };
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    if (installBtn) installBtn.classList.remove("is-installed");
  });
  window.addEventListener("appinstalled", () => {
    deferredPwaPrompt = null;
    if (installBtn) installBtn.classList.add("is-installed");
    showToast("✅ MH-PAGE הותקן בהצלחה!", "success");
  });
}

function applyTheme(isDark) {
  document.body.classList.toggle("dark-mode", isDark);
  document.body.classList.toggle("light-mode", !isDark);
  if ($('theme-toggle-btn')) {
    $('theme-toggle-btn').textContent = isDark ? '☀️' : '🌙';
    $('theme-toggle-btn').setAttribute('aria-label', isDark ? 'עבור לתצוגה בהירה' : 'עבור לתצוגה כהה');
  }
}

function initTheme() {
  const saved = storage.getItem(THEME_KEY);
  const isDark = saved ? saved === "dark" : true;
  applyTheme(isDark);

  if ($("theme-toggle-btn")) {
    $("theme-toggle-btn").onclick = () => {
      const nextDark = document.body.classList.contains("light-mode");
      applyTheme(nextDark);
      storage.setItem(THEME_KEY, nextDark ? "dark" : "light");
    };
  }
}

function initSmartScrollDock() {
  const dock = $("scroll-dock");
  const upBtn = $("scroll-top-btn");
  const downBtn = $("scroll-bottom-btn");
  const divider = $("scroll-dock-divider");
  if (!dock || !upBtn || !downBtn) return;

  const updateDock = () => {
    const page = document.scrollingElement;
    const max = Math.max(0, page.scrollHeight - page.clientHeight);
    upBtn.hidden = page.scrollTop <= 2;
    downBtn.hidden = max - page.scrollTop <= 2;
    if (divider) divider.hidden = upBtn.hidden || downBtn.hidden;
    dock.classList.toggle('is-hidden', upBtn.hidden && downBtn.hidden);
  };
  const jump = (target, atEnd) => {
    $(target)?.focus({ preventScroll: true });
    window.scrollTo({ top: atEnd ? document.scrollingElement.scrollHeight : 0, behavior: scrollBehavior() });
  };
  upBtn.onclick = () => jump('top', false);
  downBtn.onclick = () => jump('site-footer', true);
  window.addEventListener('scroll', updateDock, { passive: true });
  window.addEventListener('resize', updateDock, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(updateDock).observe(document.body);
  updateDock();
}

let legalModalChecked = false;
function maybeShowFirstVisitLegalNotice() {
  if (legalModalChecked) return;
  if (state.isAdmin) return;
  if (ensureCms().legal?.showPopupToGuests === false) return;
  if (storage.getItem(ADMIN_KNOWN_KEY) === "1") return;
  if (storage.getItem(LEGAL_ACK_KEY) === "1") return;
  if (window.location.hash === "#admin") return;
  legalModalChecked = true;
  openModal("legal-notice-modal", { skipHistory: true });
}

function downloadBackupJson(payload) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `mh-page-content-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function snapshotPublishedWebsite(ctx) {
  if (!state.isAdmin) throw new Error('אין הרשאת ניהול.');
  const [raw, projects] = await Promise.all([ctx.getDocFromServer(doc(db, 'siteConfig', 'main')), getDocsFromServer(collection(db, 'projects'))]);
  ctx.guard();
  if (!state.isAdmin) throw new Error('אין הרשאת ניהול.');
  const cfg = mergeSiteConfig(raw.exists() ? raw.data() : {});
  // Only the public CMS collections. Never read the inbox or AI credentials here.
  // Back up dormant CMS fields as content; the site's normal safe mode still applies.
  const rows = new Map(DEFAULT_PROJECTS.map((p, i) => [String(p.id), { ...projectWriteData(p, i + 1), id: String(p.id) }]));
  for (const snap of projects.docs) {
    const p = snap.data();
    rows.set(snap.id, { ...projectWriteData(p), id: snap.id, hidden: p.hidden === true });
  }
  if (rows.size > 450) throw new Error('יותר מ־450 פרויקטים בעותק. השתמשו בייצוא JSON המקומי.');
  const cleanRows = [...rows.values()].filter(p => !isSupersededSubtitleProject(p));
  return { version: 3, exportedAt: new Date().toISOString(), config: cfg, projects: cleanRows.filter(p => !p.hidden), hiddenProjects: cleanRows.filter(p => p.hidden) };
}

function setupEventListeners() {
  initSmartScrollDock();
  backupUi = initCloudBackup({
    user: () => state.user,
    isAdmin: () => state.isAdmin,
    firebase: () => compareCloudValue(firebaseConfig, DEFAULT_FIREBASE_CONFIG) ? ({ db, doc, getDocFromServer, runTransaction, serverTimestamp, Bytes, setDoc }) : null,
    siteSnapshot: snapshotPublishedWebsite,
    download: downloadBackupJson,
    applyTheme: theme => { storage.setItem(THEME_KEY, theme); applyTheme(theme === 'dark'); }
  });
  const openBackup = () => {
    openModal('cloud-backup-modal');
    if (!compareCloudValue(firebaseConfig, DEFAULT_FIREBASE_CONFIG)) {
      $('mh-cloud-status').textContent = 'הדפדפן משתמש בהגדרת Firebase ישנה. הגיבוי החדש מושבת עד לעדכון מסודר של קובץ התצורה לפי המדריך.';
      $('mh-cloud-sign-in').disabled = true;
    }
  };
  $('mh-cloud-open').onclick = openBackup;
  $('mh-cloud-from-studio').onclick = openBackup;
  $('mh-cloud-sign-in').onclick = () => handleGoogleAdminLogin(true);
  $('mh-cloud-sign-out').onclick = () => $('admin-logout-btn').onclick();

  if ($("legal-accept-btn")) {
    $("legal-accept-btn").onclick = () => {
      storage.setItem(LEGAL_ACK_KEY, "1");
      closeModal("legal-notice-modal", { skipHistoryBack: true });
    };
  }
  if ($("legal-admin-shortcut-btn")) {
    $("legal-admin-shortcut-btn").onclick = () => {
      closeModal("legal-notice-modal", { skipHistoryBack: true });
      openModal("admin-login-modal");
    };
  }
  if ('ResizeObserver' in window) {
    const header = $('site-header');
    const admin = $('admin-bar');
    const mobile = document.querySelector('.mobile-sticky-bar');
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--page-header-offset', `${header.offsetHeight + admin.offsetHeight + 8}px`);
      document.documentElement.style.setProperty('--mobile-actions-inset', `${mobile.offsetHeight}px`);
    });
    [header, admin, mobile].forEach(el => observer.observe(el));
  }
  window.addEventListener("scroll", () => {
    $("site-header")?.classList.toggle("scrolled", window.scrollY > 12);
  }, { passive: true });

  const toggle = $("menu-toggle");
  const nav = $("main-nav");
  if (toggle && nav) {
    const closeNav = () => {
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'פתח תפריט');
    };
    toggle.onclick = () => {
      if (nav.classList.contains('open')) { closeNav(); toggle.focus(); return; }
      nav.classList.add('open');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'סגור תפריט');
      [...nav.querySelectorAll('a')].find(a => a.getClientRects().length)?.focus();
    };
    nav.addEventListener('click', e => { if (e.target.closest('a')) closeNav(); });
    document.addEventListener('pointerdown', e => {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) closeNav();
    });
    matchMedia('(max-width: 1080px)').addEventListener?.('change', closeNav);
  }

  // Hero Showcase
  if ($("hero-prev-btn")) $("hero-prev-btn").onclick = (e) => { e.stopPropagation(); renderHeroSlide(state.heroSlideIndex - 1); restartHeroAutoplay(); };
  if ($("hero-next-btn")) $("hero-next-btn").onclick = (e) => { e.stopPropagation(); renderHeroSlide(state.heroSlideIndex + 1); restartHeroAutoplay(); };
  reducedMotion.addEventListener?.('change', restartHeroAutoplay);
  $('hero-autoplay-btn').onclick = () => {
    state.heroAutoplayStopped = !state.heroAutoplayStopped;
    restartHeroAutoplay();
  };
  if ($('hero-image-button')) {
    $('hero-image-button').onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      openLightboxWithList(state.heroSlides, state.heroSlideIndex);
    };
  }
  if ($("hero-showcase")) {
    $('hero-showcase').addEventListener('focusin', (event) => {
      if (event.target === $('hero-autoplay-btn')) return;
      state.heroAutoplayStopped = true;
      restartHeroAutoplay();
    });
    $("hero-showcase").addEventListener("mouseenter", () => { state.heroPaused = true; });
    $("hero-showcase").addEventListener("mouseleave", () => { state.heroPaused = false; });
    let swipeOrigin;
    $('hero-showcase').addEventListener('touchstart', (e) => { swipeOrigin = e.touches[0]; }, { passive: true });
    $("hero-showcase").addEventListener("touchend", (e) => {
      if (!swipeOrigin) return;
      const dx = e.changedTouches[0].clientX - swipeOrigin.clientX;
      const dy = e.changedTouches[0].clientY - swipeOrigin.clientY;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) { renderHeroSlide(state.heroSlideIndex + (dx > 0 ? -1 : 1)); restartHeroAutoplay(); }
    }, { passive: true });
  }

  // Lightbox
  if ($("lightbox-close")) $("lightbox-close").onclick = closeLightbox;
  if ($("lightbox")) {
    $("lightbox").onclick = (e) => { if (e.target === $("lightbox")) closeLightbox(); };
    let lbSwipeX = 0;
    $("lightbox").addEventListener("touchstart", (e) => { lbSwipeX = e.touches[0].clientX; }, { passive: true });
    $("lightbox").addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - lbSwipeX;
      if (Math.abs(dx) > 45 && state.lightboxItems.length > 1) {
        state.lightboxIndex = (state.lightboxIndex + (dx > 0 ? -1 : 1) + state.lightboxItems.length) % state.lightboxItems.length;
        showLightboxSlide();
      }
    }, { passive: true });
  }
  if ($("lightbox-prev")) $("lightbox-prev").onclick = (e) => {
    e.stopPropagation();
    if (!state.lightboxItems.length) return;
    state.lightboxIndex = (state.lightboxIndex - 1 + state.lightboxItems.length) % state.lightboxItems.length;
    showLightboxSlide();
  };
  if ($("lightbox-next")) $("lightbox-next").onclick = (e) => {
    e.stopPropagation();
    if (!state.lightboxItems.length) return;
    state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxItems.length;
    showLightboxSlide();
  };

  document.addEventListener('keydown', (e) => {
    const dialog = activeDialog();
    if (e.key === 'Tab' && dialog) {
      const targets = dialogTabStops(dialog);
      if (!targets.length) { e.preventDefault(); dialog.focus(); return; }
      const pos = targets.indexOf(document.activeElement);
      if (pos < 0 || (!e.shiftKey && pos === targets.length - 1) || (e.shiftKey && pos === 0)) {
        e.preventDefault();
        targets[e.shiftKey ? targets.length - 1 : 0].focus();
      }
    }
    if (e.key === 'Escape') {
      if (!$('cms-ctx-backdrop')?.hidden) closeCmsContextMenu();
      else if (dialog?.id === 'legal-notice-modal') return;
      else if (dialog?.id === 'lightbox') closeLightbox();
      else if (dialog) closeModal(dialog.id);
      else if (!$('live-edit-drawer')?.hidden) closeLiveEditDrawer(true);
      else if (nav?.classList.contains('open')) toggle?.click();
    }
    if (dialog?.id === 'lightbox') {
      if (e.key === 'ArrowRight') $('lightbox-prev')?.click();
      if (e.key === 'ArrowLeft') $('lightbox-next')?.click();
    }
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => { btn.onclick = () => closeModal(btn.dataset.closeModal); });
  ["share-modal", "pwa-install-modal", "admin-login-modal", "cloud-backup-modal"].forEach((id) => {
    const modal = $(id);
    if (modal) modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(id); });
  });

  // Share
  ["header-share-btn", "hero-share-btn", "mobile-share-btn", "footer-share-btn"].forEach((id) => {
    if ($(id)) $(id).onclick = openShareFlow;
  });
  if ($("share-copy-btn")) {
    $("share-copy-btn").onclick = async () => {
      const url = $("share-url-input")?.value || window.location.href;
      try { await navigator.clipboard.writeText(url); } catch { $("share-url-input")?.select(); document.execCommand("copy"); }
      showToast("📋 הקישור הועתק!", "success");
    };
  }

  // Admin & Full CMS Controls
  if ($("open-admin-entry-btn")) $("open-admin-entry-btn").onclick = () => state.isAdmin ? openAdminStudio() : openModal("admin-login-modal");
  if ($("toggle-live-edit-btn")) $("toggle-live-edit-btn").onclick = () => state.liveEditMode ? finishLiveEditAndSave() : setLiveEditMode(true);
  if ($("dock-save-exit-btn")) $("dock-save-exit-btn").onclick = finishLiveEditAndSave;
  if ($("dock-discard-btn")) $("dock-discard-btn").onclick = discardLiveEditAndExit;
  if ($("dock-studio-btn")) $("dock-studio-btn").onclick = () => {
    if (!$("live-edit-drawer")?.hidden) closeLiveEditDrawer(true);
    openAdminStudio();
  };
  if ($("dock-click-text-btn")) $("dock-click-text-btn").onclick = () => {
    state.clickTextEditEnabled = !state.clickTextEditEnabled;
    document.body.classList.toggle("cms-text-edit-mode", state.liveEditMode && state.clickTextEditEnabled);
    $("dock-click-text-btn").classList.toggle("is-active", state.clickTextEditEnabled);
    showToast(state.clickTextEditEnabled ? "🎯 עריכת טקסט בלחיצה פעילה" : "🎯 עריכת טקסט בלחיצה כובתה");
  };
  if ($("discard-studio-btn")) $("discard-studio-btn").onclick = () => {
    if (closeModal('admin-studio-modal')) showToast('↩️ יצאת מהסטודיו');
  };
  if ($("cms-brand-icon-input")) $("cms-brand-icon-input").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageForFirestore(file, 256, 180000);
      if ($("admin-studio-modal")?.classList.contains("open") && state.draftConfig) {
        ensureCms(state.draftConfig).brandIcon = dataUrl;
        if ($("ed-brand-icon-url")) $("ed-brand-icon-url").value = dataUrl;
        if ($("ed-logo-preview")) $("ed-logo-preview").src = dataUrl;
        markStudioDirty(true);
        showToast("🖼️ הלוגו נטען — לחץ 'שמור ופרסם לענן'", "success");
      } else {
        ensureCms(state.config).brandIcon = dataUrl;
        await quickSaveConfigNow("🖼️ לוגו האתר עודכן ונשמר בענן!");
      }
    } catch { showToast("❌ שגיאה בעיבוד קובץ הלוגו", "error"); }
    finally { e.target.value = ""; }
  };
  if ($("live-edit-cancel-btn")) $("live-edit-cancel-btn").onclick = () => closeLiveEditDrawer(true);
  if ($("live-edit-cancel-x")) $("live-edit-cancel-x").onclick = () => closeLiveEditDrawer(true);
  if ($("open-admin-studio-btn")) $("open-admin-studio-btn").onclick = () => {
    if (!$("live-edit-drawer")?.hidden) closeLiveEditDrawer(true);
    openAdminStudio();
  };
  initUniversalObjectEditor();

  if ($("google-admin-login-btn")) $("google-admin-login-btn").onclick = () => handleGoogleAdminLogin();
  if ($("admin-logout-btn")) {
    $("admin-logout-btn").onclick = async () => {
      if ((state.liveEditSession || state.studioHasUnsaved) && !confirm('לצאת ולבטל את העריכה שלא פורסמה?')) return;
      if (!auth) return;
      try {
        await signOut(auth);
        showToast('התנתקת. הגדרות הניהול נוקו מהחלון.');
      } catch { showToast('הניתוק נכשל. נסו שוב.', 'error'); }
    };
  }

  document.querySelectorAll(".admin-tab-btn").forEach((btn) => {
    btn.onclick = () => switchAdminTab(btn.dataset.adminTab);
  });
  const studioBody = $("admin-studio-modal")?.querySelector(".modal-body");
  if (studioBody) {
    const onStudioInput = (e) => {
      const t = e.target;
      if (!t || !t.matches("input, textarea, select")) return;
      if (t.id === 'ai-provider-select' || t.id?.startsWith('ai-key-')) { state.studioAiDirty = true; return; }
      if (t.id === "fb-doc-sel" || t.id === "fb-doc-area" || t.id?.startsWith("ai-sandbox-")) return;
      markStudioDirty(true);
    };
    studioBody.addEventListener("input", onStudioInput);
    studioBody.addEventListener("change", onStudioInput);
  }

  if ($("admin-add-project-btn")) {
    $("admin-add-project-btn").onclick = async () => {
      if (!db || !state.isAdmin) return;
      if (state.liveEditMode) state.liveSessionDirty = true;
      await setDoc(doc(db, "projects", `proj-${Date.now()}`), {
        title: "אפליקציה / פרויקט חדש", category: "אפליקציות Web", status: "פעיל",
        liveUrl: "", repoUrl: "", tags: ["Web"], description: "",
        image: "./icon.svg", images: [], order: 0, hidden: false
      });
      showToast("➕ נוסף פרויקט חדש", "success");
    };
  }
  if ($("admin-multi-upload-input")) {
    $("admin-multi-upload-input").onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length || !db || !state.isAdmin) return;
      setCloudStatus("syncing", `מעלה ${files.length} תמונות...`);
      try {
        for (let i = 0; i < files.length; i++) {
          const compressed = await compressImageForFirestore(files[i], 1150, 480000);
          await setDoc(doc(db, "projects", `proj-${Date.now()}-${i}`), {
            title: `פרויקט חדש #${state.projects.length + i + 1}`,
            category: "אפליקציות Web", status: "פעיל", liveUrl: "", repoUrl: "", tags: [], description: "",
            image: compressed, images: [compressed], order: 0, hidden: false
          });
        }
        setCloudStatus("online", "מסונכרן לענן ✓");
        showToast(`✅ הועלו ${files.length} פרויקטים חדשים!`, "success");
      } catch (err) { showToast(`❌ שגיאה בהעלאה: ${err.message}`, "error"); }
      finally { e.target.value = ""; }
    };
  }

  if ($("admin-add-interest-btn")) $("admin-add-interest-btn").onclick = () => {
    state.draftConfig.interests.push({ id: `int-${Date.now()}`, icon: "sparkles", title: "תחום חדש", description: "", url: "", linkLabel: "" });
    renderAdminInterestsAndStats();
  };
  if ($("admin-add-stat-btn")) $("admin-add-stat-btn").onclick = () => {
    state.draftConfig.stats.push({ value: "חדש", label: "תיאור" });
    renderAdminInterestsAndStats();
  };
  if ($("admin-add-highlight-btn")) $("admin-add-highlight-btn").onclick = () => {
    state.draftConfig.highlights.push({ badge: "⚡", title: "כותרת חדשה", description: "" });
    renderAdminInterestsAndStats();
  };
  if ($("admin-add-curated-btn")) $("admin-add-curated-btn").onclick = () => {
    state.draftConfig.curated.push({ title: "פריט מעניין חדש", category: "כלים", url: "", description: "", note: "" });
    renderAdminCuratedAndFaqs();
  };
  if ($("admin-add-faq-btn")) $("admin-add-faq-btn").onclick = () => {
    state.draftConfig.faqs.push({ question: "שאלה חדשה?", answer: "" });
    renderAdminCuratedAndFaqs();
  };

  if ($("save-all-config-btn")) $("save-all-config-btn").onclick = saveAllConfigToCloud;
  if ($("seed-default-cloud-btn")) $("seed-default-cloud-btn").onclick = seedDefaultDataToCloud;

  // AI settings & sandbox
  $('ai-load-legacy-btn').onclick = () => {
    if (!state.isAdmin || firebaseConfig.projectId !== DEFAULT_FIREBASE_CONFIG.projectId) return;
    if (!confirm('לטעון את המפתחות הישנים לטופס בלבד? ודאו שהם שייכים לחשבון הזה.')) return;
    try {
      state.adminAiConfig = JSON.parse(storage.getItem(AI_CFG_KEY) || '{}');
      state.studioAiDirty = true;
      populateAiSettingsUi();
      showToast('המפתחות נטענו לטופס. הם לא נשלחו לענן.');
    } catch { showToast('לא ניתן היה לקרוא את ההגדרות הישנות.', 'error'); }
  };
  if ($("ai-save-keys-btn")) {
    $("ai-save-keys-btn").onclick = async () => {
      const btn = $("ai-save-keys-btn"); btn.disabled = true;
      try { if (await saveAiConfigToCloud(saveAiConfigFromUi())) { state.studioAiDirty = false; storage.removeItem(AI_CFG_KEY); $('ai-load-legacy-btn').hidden = true; } }
      catch (err) { showToast(`❌ השמירה נכשלה (וודא שעדכנת את חוקי Firestore): ${err.message}`, "error"); }
      finally { btn.disabled = false; }
    };
  }
  if ($("ai-test-btn")) {
    $("ai-test-btn").onclick = async () => {
      saveAiConfigFromUi();
      const status = $("ai-test-status");
      status.textContent = "⏳ בודק חיבור..."; status.style.color = "var(--text-muted)";
      try {
        const { engine } = await runFreeAI("החזר מילה אחת בלבד: עובד");
        status.textContent = `✅ מחובר דרך ${engine}`; status.style.color = "#22C55E";
      } catch (err) { status.textContent = `❌ ${err.message}`; status.style.color = "#EF4444"; }
    };
  }
  if ($("ai-polish-hero-btn")) {
    $("ai-polish-hero-btn").onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = "✨ משפר...";
      try {
        const h = state.draftConfig.hero;
        const { text, engine } = await runFreeAI(
          `שפר את כותרת הפתיחה והתיאור הקצר של האתר האישי MH-PAGE (מאיר חדד) שיהיו חדים, אישיים ומסקרנים. כותרת: "${h.headline}", תיאור: "${h.description}". החזר JSON בלבד: {"headline":"...","description":"..."}`,
          { expectJson: true }
        );
        const parsed = extractJsonObject(text);
        if (parsed.headline) { h.headline = parsed.headline; $("ed-hero-headline").value = parsed.headline; }
        if (parsed.description) { h.description = parsed.description; $("ed-hero-description").value = parsed.description; }
        showToast(`✨ שופר (${engine}) — לחץ 'שמור ופרסם'`, "success");
      } catch (err) { showToast(`❌ ${err.message}`, "error"); }
      finally { btn.disabled = false; btn.textContent = "✨ שפר פתיחה עם AI"; }
    };
  }
  if ($("ai-sandbox-run-btn")) {
    $("ai-sandbox-run-btn").onclick = async (e) => {
      const input = ($("ai-sandbox-input")?.value || "").trim();
      if (!input) { showToast("כתוב קודם כמה מילים לניסוח", "error"); return; }
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = "✨ מנסח...";
      try {
        const typeMap = {
          project: "תיאור אפליקציה / פרויקט לאתר MH-PAGE (כותרת + תיאור קצר וברור)",
          curated: "המלצה אישית קצרה על כלי / קישור מעניין",
          interest: "תיאור קצר לתחום עניין אישי",
          bio: "פסקת אודות / פתיחה אישית מרשימה וטבעית",
          share: "הודעת שיתוף קצרה ומזמינה לוואטסאפ או רשת חברתית"
        };
        const { text, engine } = await runFreeAI(`צור ${typeMap[$("ai-sandbox-type").value] || "טקסט"} בסגנון ${$("ai-sandbox-tone").value}, בהתבסס על:\n${input}`);
        const out = $("ai-sandbox-output");
        out.value = text; out.hidden = false; $("ai-sandbox-copy-btn").hidden = false;
        showToast(`✨ הטקסט מוכן (${engine})`, "success");
      } catch (err) { showToast(`❌ ${err.message}`, "error"); }
      finally { btn.disabled = false; btn.textContent = "✨ נסח עבורי עם AI"; }
    };
  }
  if ($("ai-sandbox-copy-btn")) {
    $("ai-sandbox-copy-btn").onclick = async () => {
      await navigator.clipboard.writeText($("ai-sandbox-output")?.value || "").catch(() => {});
      showToast("📋 הועתק!", "success");
    };
  }

  // Backup Export / Import (כולל מפתחות API)
  if ($("export-backup-btn")) {
    $("export-backup-btn").onclick = () => {
      if (!state.isAdmin) return;
      const payload = {
        version: 3,
        exportedAt: new Date().toISOString(),
        config: state.draftConfig || state.config,
        projects: (state.draftProjects || state.projects).map(({ _dirty, ...item }) => item),
        hiddenProjects: state.cloudProjects.filter(p => p.hidden && !isSupersededSubtitleProject(p)),
        theme: storage.getItem(THEME_KEY) || 'dark'
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mh-page-content-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('גיבוי תוכן ירד למכשיר, ללא מפתחות AI או הודעות.', 'success');
    };
  }
  if ($("import-backup-file")) {
    $("import-backup-file").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file || !db || !state.isAdmin) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed.config || typeof parsed.config !== 'object' || Array.isArray(parsed.config) || !Array.isArray(parsed.projects)) throw new Error('פורמט קובץ לא תקין');
        if (!navigator.onLine) throw new Error('אין חיבור לענן.');
        const list = parsed.version === 3 ? [...parsed.projects, ...(Array.isArray(parsed.hiddenProjects) ? parsed.hiddenProjects : [])] :
          Array.isArray(parsed.cloudProjects) && parsed.cloudProjects.length ? parsed.cloudProjects : parsed.projects;
        if (list.length > 450 || list.some(p => !p || typeof p !== 'object' || (p.id && (typeof p.id !== 'string' || p.id.includes('/'))))) throw new Error('רשימת פרויקטים לא תקינה או גדולה מדי.');
        if (!confirm(`לפרסם את ההגדרות ולעדכן ${list.length} פרויקטים מהגיבוי? הודעות ומפתחות AI לא ייובאו.`)) return;
        const batch = writeBatch(db);
        batch.set(doc(db, 'siteConfig', 'main'), sanitizeConfigEmails(parsed.config));
        list.forEach((p, idx) => {
          const { id, isAutoDetected, _dirty, ...rest } = p;
          batch.set(doc(db, "projects", id || `proj-${Date.now()}-${idx}`), { ...rest, order: rest.order ?? idx + 1, hidden: Boolean(rest.hidden) });
        });
        await batch.commit();
        if (parsed.theme === "dark" || parsed.theme === "light") {
          storage.setItem(THEME_KEY, parsed.theme);
          applyTheme(parsed.theme === "dark");
        }
        showToast("✅ הגיבוי שוחזר ופורסם לענן בהצלחה!", "success");
        closeModal("admin-studio-modal", { force: true });
      } catch (err) { showToast(`❌ הייבוא נכשל: ${err.message}`, "error"); }
      finally { e.target.value = ""; }
    };
  }

  // Contact Message Form
  const form = $("message-form");
  const statusEl = $("form-status");
  function getMsgValues() {
    const name = ($("msg-name")?.value || "").trim();
    const contact = ($("msg-contact")?.value || "").trim();
    const topic = $("msg-topic")?.value || "כללי";
    const details = ($("msg-details")?.value || "").trim();
    if (name.length < 2 || details.length < 2 || name.length > 120 || contact.length > 250 || details.length > 5000) {
      statusEl.textContent = "נא למלא שם והודעה.";
      statusEl.className = "form-status error";
      return null;
    }
    return { name, contact, topic, details };
  }

  if ($("send-mail-btn")) {
    $("send-mail-btn").onclick = () => {
      const vals = getMsgValues();
      if (!vals) return;
      const p = state.config.profile || DEFAULT_SITE_CONFIG.profile;
      const subject = encodeURIComponent(`MH-PAGE – ${vals.topic} (${vals.name})`);
      const body = encodeURIComponent(`שם: ${vals.name}\nליצירת קשר: ${vals.contact || "לא צוין"}\nנושא: ${vals.topic}\n\n${vals.details}`);
      window.location.href = `mailto:${p.email || "meirhadad75@gmail.com"}?subject=${subject}&body=${body}`;
    };
  }

  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const vals = getMsgValues();
      if (!vals) return;
      const p = state.config.profile || DEFAULT_SITE_CONFIG.profile;
      const btn = $('send-msg-btn');
      if (btn.disabled) return;
      const fail = message => { statusEl.textContent = message; statusEl.className = 'form-status error'; };
      if (!navigator.onLine) { fail('אין חיבור לרשת. ההודעה לא נשלחה. אפשר להכין מייל עם התוכן שהקלדתם.'); return; }
      btn.disabled = true;
      statusEl.textContent = 'שולח הודעה…'; statusEl.className = 'form-status';
      let waiting;
      try {
        const firebaseReady = db || await Promise.race([startCloud(), new Promise(resolve => setTimeout(() => resolve(false), 4000))]);
        if (firebaseReady && db) {
          waiting = setTimeout(() => { statusEl.textContent = 'השליחה עדיין ממתינה לאישור מהשרת. אל תשלחו שוב אם אין צורך.'; }, 12000);
          await setDoc(doc(collection(db, 'messages')), { ...vals, status: 'new', createdAt: new Date().toISOString() });
        } else if (String(p.formspreeEndpoint || '').startsWith('https://')) {
          const response = await fetch(p.formspreeEndpoint, {
            method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(vals)
          });
          if (!response.ok) throw new Error('Remote form rejected the request');
        } else {
          fail('הטופס לא מחובר כרגע. אפשר ללחוץ על ״פתח במייל״ בלי לאבד את הטקסט.');
          return;
        }
        statusEl.textContent = '✅ ההודעה נשלחה. תודה שכתבתם!';
        statusEl.className = 'form-status success';
        const current = Object.fromEntries(Object.keys(vals).map(key => [key, ($(`msg-${key}`)?.value || '').trim()]));
        if (compareCloudValue(current, vals)) form.reset();
      } catch {
        fail('לא התקבל אישור לשליחה. הטקסט נשאר בטופס; אפשר לפתוח במייל.');
      } finally { clearTimeout(waiting); btn.disabled = false; }
    };
  }

  if (window.location.hash === "#admin") openModal("admin-login-modal");
}

// =========================================================================
// Boot
// =========================================================================
function publicCacheKey(key) {
  // Keep the original keys for the original Firebase project (upgrade in place).
  return firebaseConfig.projectId === DEFAULT_FIREBASE_CONFIG.projectId ? key : `${firebaseConfig.projectId}:${key}`;
}

async function boot() {
  initTheme();
  initPwaAndServiceWorker();
  initAppBackNavigation();
  setupEventListeners();

  const [cachedCfg, cachedCloud, cachedAuto] = await Promise.all([
    fastCache.get(publicCacheKey("config")),
    fastCache.get(publicCacheKey("cloudProjects")),
    fastCache.get("autoNumberedImages")
  ]);
  if (cachedCfg) state.config = mergeSiteConfig(cachedCfg);
  if (Array.isArray(cachedCloud)) state.cloudProjects = cachedCloud;
  if (Array.isArray(cachedAuto)) state.autoNumberedImages = cachedAuto;

  renderAllPublicSections();
  rebuildMergedProjects();
  startCloud();
  window.addEventListener('online', () => startCloud());
  window.addEventListener('offline', () => setCloudStatus('offline', 'אין חיבור לרשת'));

  if (!isFirebaseConfigured() || !navigator.onLine) {
    maybeShowFirstVisitLegalNotice();
  } else {
    setTimeout(() => {
      if (!state.isAdmin) maybeShowFirstVisitLegalNotice();
    }, 1800);
  }

  if (navigator.onLine) discoverNumberedImages().then(() => rebuildMergedProjects());
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
