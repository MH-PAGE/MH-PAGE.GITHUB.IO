import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getAuth, signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {
  initializeFirestore, getFirestore, memoryLocalCache,
  doc, setDoc, deleteDoc, collection, onSnapshot, query, orderBy, writeBatch
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import { firebaseConfig, ADMIN_EMAILS, isFirebaseConfigured } from "./firebase-config.js";
import { DEFAULT_SITE_CONFIG, DEFAULT_PROJECTS } from "./default-data.js";

const $ = (id) => document.getElementById(id);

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
  return resolvedImageCache.get(s) || s;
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
  img.src = "./icon.svg";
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
  liveEditSession: null
};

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
    .filter((p) => !p.hidden)
    .map((p) => {
      const def = defaultById.get(String(p.id));
      if (!def) return p;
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
    .filter((def) => !cloudById.has(String(def.id)))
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
      category: "אפליקציות Web",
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

  state.projects = [...visibleCloud, ...missingDefaults, ...autoExtras].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

  renderStats();
  renderProjects(state.activeProjectCategory);
  refreshHeroSlideshow();
  if ($("admin-studio-modal")?.classList.contains("open")) {
    state.draftProjects = structuredClone(state.projects);
    renderAdminProjectsEditor();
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

function renderProjects(category = "הכל") {
  state.activeProjectCategory = category;
  const sorted = [...state.projects].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const categories = ["הכל", ...new Set(sorted.map((p) => p.category).filter(Boolean))];
  if (!categories.includes(state.activeProjectCategory)) state.activeProjectCategory = "הכל";

  const filterEl = $("project-filters");
  if (filterEl) {
    filterEl.innerHTML = categories.map((cat) => `
      <button type="button" class="filter-btn ${cat === state.activeProjectCategory ? "active" : ""}" role="tab" aria-selected="${cat === state.activeProjectCategory}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
    `).join("");
    filterEl.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => renderProjects(btn.dataset.cat));
    });
  }

  state.filteredProjects = state.activeProjectCategory === "הכל"
    ? sorted
    : sorted.filter((p) => p.category === state.activeProjectCategory);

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
              ? `<a href="${escapeHtml(liveHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🚀 פתח אפליקציה</a>`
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

function renderCurated(category = "הכל") {
  state.activeCuratedCategory = category;
  const all = state.config.curated || [];
  const categories = ["הכל", ...new Set(all.map((c) => c.category).filter(Boolean))];
  if (!categories.includes(state.activeCuratedCategory)) state.activeCuratedCategory = "הכל";

  const filterEl = $("curated-filters");
  if (filterEl) {
    filterEl.innerHTML = categories.length > 1
      ? categories.map((cat) => `<button type="button" class="filter-btn ${cat === state.activeCuratedCategory ? "active" : ""}" role="tab" aria-selected="${cat === state.activeCuratedCategory}" data-cur-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`).join("")
      : "";
    filterEl.querySelectorAll("[data-cur-cat]").forEach((btn) => {
      btn.addEventListener("click", () => renderCurated(btn.dataset.curCat));
    });
  }

  const list = state.activeCuratedCategory === "הכל"
    ? all
    : all.filter((c) => c.category === state.activeCuratedCategory);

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
          ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🔗 פתח</a>` : ""}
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
  const sorted = [...state.projects].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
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
    openBtn.textContent = "🚀 פתח אפליקציה";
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
    imgEl.alt = slide.title;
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

    const dotsHost = $("hero-dots");
    if (dotsHost) {
      dotsHost.innerHTML = state.heroSlides.length > 1
        ? state.heroSlides.map((_, i) => `<button type="button" class="hero-dot ${i === state.heroSlideIndex ? "active" : ""}" data-hero-dot="${i}" aria-label="פריט ${i + 1}"></button>`).join("")
        : "";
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

  if (animate) {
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
  if (state.heroSlides.length <= 1) return;
  state.heroTimer = setInterval(() => {
    if (state.heroPaused || state.liveEditMode) return;
    if ($("lightbox")?.classList.contains("open") || $("admin-studio-modal")?.classList.contains("open")) return;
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else {
    const target = $(cleanId);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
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
    e.preventDefault();
    navigateToSection(targetId);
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

    // 1) סגירת חלוניות, Lightbox, עריכה חיה ותפריט מובייל לפי סדר עדיפות
    const legalEl = $("legal-notice-modal");
    if (legalEl?.classList.contains("open")) {
      if (localStorage.getItem(LEGAL_ACK_KEY) === "1") {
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
      const topModal = openModals[openModals.length - 1];
      closeModal(topModal.id, { fromBack: true });
      keepBackGuardAliveIfRoot();
      return;
    }

    const navEl = $("main-nav");
    if (navEl?.classList.contains("open")) {
      navEl.classList.remove("open");
      $("menu-toggle")?.setAttribute("aria-expanded", "false");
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
      window.scrollTo({ top: 0, behavior: "smooth" });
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

function openLightboxWithList(items, startIdx = 0) {
  if (!items || !items.length) return;
  const lb = $("lightbox");
  const wasOpen = lb?.classList.contains("open");
  state.lightboxItems = items;
  state.lightboxIndex = startIdx;
  showLightboxSlide();
  lb?.classList.add("open");
  document.body.style.overflow = "hidden";
  if (!wasOpen) pushNavHistoryEntry("overlay", "lightbox");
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
  document.body.style.overflow = "";
  if (wasOpen && !safeOpts.fromBack && !safeOpts.skipHistoryBack) popOverlayHistoryIfTop("lightbox");
}

function openModal(id, opts = {}) {
  const el = $(id);
  if (!el) return;
  const wasOpen = el.classList.contains("open");
  el.classList.add("open");
  document.body.style.overflow = "hidden";
  if (!wasOpen && !opts.skipHistory) pushNavHistoryEntry("overlay", id);
}

function closeModal(id, opts) {
  const safeOpts = (opts && typeof opts === "object" && !(opts instanceof Event)) ? opts : {};
  const el = $(id);
  if (!el) return;
  const wasOpen = el.classList.contains("open");
  el.classList.remove("open");
  document.body.style.overflow = "";
  if (wasOpen && !safeOpts.fromBack && !safeOpts.skipHistoryBack) popOverlayHistoryIfTop(id);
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
    const raw = JSON.parse(localStorage.getItem(AI_CFG_KEY) || "{}");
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
  localStorage.setItem(AI_CFG_KEY, JSON.stringify(cfg));
  return cfg;
}

async function saveAiConfigToCloud(cfg, silent = false) {
  if (!db || !state.isAdmin) return false;
  const payload = {
    provider: String(cfg?.provider || "auto").slice(0, 40),
    gemini: String(cfg?.gemini || "").trim().slice(0, 300),
    groq: String(cfg?.groq || "").trim().slice(0, 300),
    openrouter: String(cfg?.openrouter || "").trim().slice(0, 300),
    grok: String(cfg?.grok || "").trim().slice(0, 300),
    openai: String(cfg?.openai || "").trim().slice(0, 300),
    updatedAt: new Date().toISOString()
  };
  await setDoc(doc(db, "adminSecrets", "aiConfig"), payload);
  localStorage.setItem(AI_CFG_KEY, JSON.stringify(payload));
  if (!silent) showToast("☁️ הגדרות ומפתחות ה-AI נשמרו בענן בהצלחה!", "success");
  return true;
}

function subscribeToAdminSecrets() {
  if (!db || !state.isAdmin) return;
  if (state.unsubAdminSecrets) state.unsubAdminSecrets();
  state.unsubAdminSecrets = onSnapshot(doc(db, "adminSecrets", "aiConfig"), (snap) => {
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
      localStorage.setItem(AI_CFG_KEY, JSON.stringify(synced));
      populateAiSettingsUi();
    } else {
      const localCfg = getAiConfig();
      if (localCfg.gemini || localCfg.groq || localCfg.openrouter || localCfg.grok || localCfg.openai) {
        saveAiConfigToCloud(localCfg, true).catch(() => {});
      }
    }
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
function initFirebase() {
  if (!isFirebaseConfigured()) return;
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    try {
      db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true });
    } catch {
      db = getFirestore(app);
    }

    onSnapshot(doc(db, "siteConfig", "main"), (snap) => {
      if (snap.exists()) {
        const raw = snap.data() || {};
        const hadBlockedEmail = String(raw?.profile?.email || "").trim().toLowerCase() === BLOCKED_PUBLIC_EMAIL;
        state.config = sanitizeConfigEmails({ ...structuredClone(DEFAULT_SITE_CONFIG), ...raw });
        fastCache.set("config", state.config);
        renderAllPublicSections();
        if (hadBlockedEmail && state.isAdmin) {
          setDoc(doc(db, "siteConfig", "main"), { profile: state.config.profile }, { merge: true }).catch(() => {});
        }
      }
      setCloudStatus("online", "מסונכרן לענן ✓");
    }, () => {
      setCloudStatus("offline", "עובד ממטמון מקומי");
    });

    onSnapshot(collection(db, "projects"), (snap) => {
      state.cloudProjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      fastCache.set("cloudProjects", state.cloudProjects);
      rebuildMergedProjects();
    });

    onAuthStateChanged(auth, (user) => {
      state.user = user;
      state.isAdmin = Boolean(user && isAdminEmail(user.email));
      updateAdminUiState();

      if (state.isAdmin) {
        localStorage.setItem(ADMIN_KNOWN_KEY, "1");
        closeModal("admin-login-modal", { skipHistoryBack: true });
        closeModal("legal-notice-modal", { skipHistoryBack: true });
        subscribeToMessages();
        subscribeToAdminSecrets();
      } else {
        maybeShowFirstVisitLegalNotice();
        if (state.unsubMessages) { state.unsubMessages(); state.unsubMessages = null; }
        if (state.unsubAdminSecrets) { state.unsubAdminSecrets(); state.unsubAdminSecrets = null; }
        state.messages = [];
        if (user && !state.isAdmin) {
          localStorage.removeItem(AI_CFG_KEY);
          populateAiSettingsUi();
          const warn = $("admin-login-warning");
          if (warn) {
            warn.style.display = "block";
            warn.textContent = `לחשבון ${user.email} אין הרשאת ניהול ב-MH-PAGE.`;
          }
          signOut(auth).catch(() => {});
        }
      }
    });
  } catch (err) {
    console.error("Firebase init failed:", err);
  }
}

function subscribeToMessages() {
  if (!db || !state.isAdmin) return;
  if (state.unsubMessages) state.unsubMessages();
  const q = query(collection(db, "messages"), orderBy("createdAt", "desc"));
  state.unsubMessages = onSnapshot(q, (snap) => {
    state.messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const newCount = state.messages.filter((m) => m.status === "new").length;
    ["new-messages-badge", "tab-messages-count"].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.textContent = String(newCount);
      el.hidden = newCount === 0;
    });
    if ($("admin-studio-modal")?.classList.contains("open")) renderAdminMessages();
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

async function handleGoogleAdminLogin() {
  const warn = $("admin-login-warning");
  if (!isFirebaseConfigured() || !auth) {
    if (warn) { warn.style.display = "block"; warn.textContent = "יש לבדוק את הגדרות Firebase בקובץ firebase-config.js."; }
    return;
  }
  if (warn) warn.style.display = "none";
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
    showToast("✅ התחברת בהצלחה ל-MH-PAGE", "success");
  } catch (err) {
    if (err.code !== "auth/popup-closed-by-user" && warn) {
      warn.style.display = "block";
      warn.textContent = `שגיאת התחברות: ${err.message}`;
    }
  }
}

// =========================================================================
// Live Inline Edit Mode (✏️ ליד כל טקסט ותמונה)
// =========================================================================
function setLiveEditMode(enabled) {
  state.liveEditMode = Boolean(enabled && state.isAdmin);
  document.body.classList.toggle("live-edit-mode", state.liveEditMode);
  const btn = $("toggle-live-edit-btn");
  if (btn) {
    btn.classList.toggle("is-active", state.liveEditMode);
    btn.textContent = state.liveEditMode ? "✅ יציאה ממצב עריכה חי" : "🪄 מצב עריכה חי בדף";
  }
  if (state.liveEditMode) {
    mountLiveEditPencils();
    showToast("✏️ מצב עריכה חי הופעל — לחץ על כל עיפרון לעריכה בזמן אמת", "success");
 } else {
    closeLiveEditDrawer(true, { skipHistoryBack: true });
    document.querySelectorAll(".live-edit-pencil").forEach((el) => el.remove());
    document.querySelectorAll("[data-live-editable]").forEach((el) => {
      el.removeAttribute("data-live-editable");
      el.classList.remove("live-editing-active");
    });
    restartHeroAutoplay();
  }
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
    fields: [{ label: "טקסט הכפתור", get: () => state.config.hero.primaryCta, set: (v) => state.config.hero.primaryCta = v }]
  }));
  attachLivePencil($("hero-secondary-cta"), "כפתור משני", (el) => openLiveEditDrawer({
    el, title: "עריכת כפתור משני", type: "config",
    fields: [{ label: "טקסט הכפתור", get: () => state.config.hero.secondaryCta, set: (v) => state.config.hero.secondaryCta = v }]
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
  spec.el?.scrollIntoView({ behavior: "smooth", block: "center" });

  state.liveEditSession = {
    spec,
    snapshotConfig: structuredClone(state.config),
    snapshotProjects: structuredClone(state.projects)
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
    } else {
      const tag = f.type === "textarea" ? `<textarea rows="${f.rows || 2}"></textarea>` : `<input type="text">`;
      group.innerHTML = `<label>${escapeHtml(f.label)}</label>${tag}`;
      const inp = group.querySelector("input, textarea");
      if (f.dir) inp.dir = f.dir;
      inp.value = f.get() ?? "";
      inp.oninput = () => { f.set(inp.value); renderAllPublicSections(); };
      inputRefs[idx] = inp;
    }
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

  $("live-edit-save-btn").onclick = async () => {
    const saveBtn = $("live-edit-save-btn");
    saveBtn.disabled = true; saveBtn.textContent = "שומר...";
    try {
      if (spec.type === "project" && spec.project) {
        const idx = state.projects.findIndex((p) => String(p.id) === String(spec.project.id));
        await persistSingleProject(spec.project, idx >= 0 ? idx + 1 : 1);
      } else {
        await setDoc(doc(db, "siteConfig", "main"), state.config);
      }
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

function openAdminStudio() {
  if (!state.isAdmin) { openModal("admin-login-modal"); return; }
  try {
    state.draftConfig = safeClone(state.config, {});
    state.draftConfig.profile = { ...(DEFAULT_SITE_CONFIG.profile || {}), ...(state.draftConfig.profile || {}) };
    state.draftConfig.hero = { ...(DEFAULT_SITE_CONFIG.hero || {}), ...(state.draftConfig.hero || {}) };
    state.draftConfig.sections = { ...DEFAULT_SECTIONS, ...(state.draftConfig.sections || {}) };
    state.draftConfig.interests = safeCloneArray(state.draftConfig.interests, DEFAULT_SITE_CONFIG.interests);
    state.draftConfig.curated = safeCloneArray(state.draftConfig.curated, DEFAULT_SITE_CONFIG.curated);
    state.draftConfig.highlights = safeCloneArray(state.draftConfig.highlights, DEFAULT_SITE_CONFIG.highlights);
    state.draftConfig.stats = safeCloneArray(state.draftConfig.stats, DEFAULT_SITE_CONFIG.stats);
    state.draftConfig.faqs = safeCloneArray(state.draftConfig.faqs, DEFAULT_SITE_CONFIG.faqs);
    state.draftProjects = safeCloneArray(state.projects, DEFAULT_PROJECTS).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

    populateProfileForm();
    populateAiSettingsUi();
    renderAdminSectionsEditor();
    renderAdminProjectsEditor();
    renderAdminInterestsAndStats();
    renderAdminCuratedAndFaqs();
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
  bindDraftInput("ed-shareTitle", () => p.shareTitle, (v) => p.shareTitle = v);
  bindDraftInput("ed-shareText", () => p.shareText, (v) => p.shareText = v);
  bindDraftInput("ed-footerText", () => p.footerText, (v) => p.footerText = v);
  bindDraftInput("ed-formspreeEndpoint", () => p.formspreeEndpoint, (v) => p.formspreeEndpoint = v.trim());

  bindDraftInput("ed-hero-badge", () => h.badge, (v) => h.badge = v);
  bindDraftInput("ed-hero-headline", () => h.headline, (v) => h.headline = v);
  bindDraftInput("ed-hero-description", () => h.description, (v) => h.description = v);
  bindDraftInput("ed-hero-primaryCta", () => h.primaryCta, (v) => h.primaryCta = v);
  bindDraftInput("ed-hero-secondaryCta", () => h.secondaryCta, (v) => h.secondaryCta = v);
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

async function persistSingleProject(proj, fallbackOrder = 1) {
  if (!db || !state.isAdmin) return;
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
  await setDoc(doc(db, "projects", String(proj.id)), payload, { merge: true });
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
      wrap.innerHTML = `<img src="${escapeHtml(src)}" title="הגדר כצילום ראשי" onerror="this.src='./icon.svg'"><button type="button" title="הסר">✕</button>`;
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

async function saveAllConfigToCloud() {
  if (!db || !state.isAdmin || !state.draftConfig) return;
  const btn = $("save-all-config-btn");
  btn.disabled = true; btn.textContent = "שומר לענן...";
  setCloudStatus("syncing", "שומר שינויים...");
  try {
    await setDoc(doc(db, "siteConfig", "main"), state.draftConfig);
    if ($("ai-provider-select")) await saveAiConfigToCloud(saveAiConfigFromUi(), true);
    if (Array.isArray(state.draftProjects)) {
      for (let i = 0; i < state.draftProjects.length; i++) {
        const p = state.draftProjects[i];
        if (!p.isAutoDetected || p._dirty) await persistSingleProject(p, i + 1);
      }
    }
    setCloudStatus("online", "מסונכרן לענן ✓");
    showToast("✅ כל השינויים נשמרו ופורסמו ב-MH-PAGE!", "success");
  } catch (err) {
    setCloudStatus("error", "שגיאת שמירה");
    showToast(`❌ השמירה נכשלה: ${err.message}`, "error");
  } finally {
    btn.disabled = false; btn.textContent = "💾 שמור ופרסם שינויים לענן";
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
  if ("serviceWorker" in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") reg.update().catch(() => {});
        });
      })
      .catch(() => {});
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
  if ($("theme-toggle-btn")) $("theme-toggle-btn").textContent = isDark ? "☀️" : "🌙";
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  const isDark = saved ? saved === "dark" : true;
  applyTheme(isDark);

  if ($("theme-toggle-btn")) {
    $("theme-toggle-btn").onclick = () => {
      const nextDark = document.body.classList.contains("light-mode");
      applyTheme(nextDark);
      localStorage.setItem(THEME_KEY, nextDark ? "dark" : "light");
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
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (maxScroll < 260) { dock.classList.add("is-hidden"); return; }
    dock.classList.remove("is-hidden");
    const y = window.scrollY;
    const showUp = y > 160;
    const showDown = y < maxScroll - 160;
    upBtn.hidden = !showUp;
    downBtn.hidden = !showDown;
    if (divider) divider.hidden = !(showUp && showDown);
  };

  upBtn.onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
  downBtn.onclick = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
  window.addEventListener("scroll", updateDock, { passive: true });
  window.addEventListener("resize", updateDock, { passive: true });
  setTimeout(updateDock, 250);
}

let legalModalChecked = false;
function maybeShowFirstVisitLegalNotice() {
  if (legalModalChecked) return;
  if (state.isAdmin) return;
  if (localStorage.getItem(ADMIN_KNOWN_KEY) === "1") return;
  if (localStorage.getItem(LEGAL_ACK_KEY) === "1") return;
  if (window.location.hash === "#admin") return;
  legalModalChecked = true;
  openModal("legal-notice-modal", { skipHistory: true });
}

function setupEventListeners() {
  initSmartScrollDock();

  if ($("legal-accept-btn")) {
    $("legal-accept-btn").onclick = () => {
      localStorage.setItem(LEGAL_ACK_KEY, "1");
      closeModal("legal-notice-modal", { skipHistoryBack: true });
    };
  }
  if ($("legal-admin-shortcut-btn")) {
    $("legal-admin-shortcut-btn").onclick = () => {
      closeModal("legal-notice-modal", { skipHistoryBack: true });
      openModal("admin-login-modal");
    };
  }
  window.addEventListener("scroll", () => {
    $("site-header")?.classList.toggle("scrolled", window.scrollY > 12);
  }, { passive: true });

  const toggle = $("menu-toggle");
  const nav = $("main-nav");
  if (toggle && nav) {
    toggle.onclick = () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    };
    nav.querySelectorAll("a").forEach((a) => {
      a.onclick = () => { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); };
    });
  }

  // Hero Showcase
  if ($("hero-prev-btn")) $("hero-prev-btn").onclick = (e) => { e.stopPropagation(); renderHeroSlide(state.heroSlideIndex - 1); restartHeroAutoplay(); };
  if ($("hero-next-btn")) $("hero-next-btn").onclick = (e) => { e.stopPropagation(); renderHeroSlide(state.heroSlideIndex + 1); restartHeroAutoplay(); };
  if ($("hero-featured-img")) {
    $("hero-featured-img").onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      openLightboxWithList(state.heroSlides, state.heroSlideIndex);
    };
  }
  if ($("hero-showcase")) {
    $("hero-showcase").addEventListener("mouseenter", () => { state.heroPaused = true; });
    $("hero-showcase").addEventListener("mouseleave", () => { state.heroPaused = false; });
    let swipeStartX = 0;
    $("hero-showcase").addEventListener("touchstart", (e) => { swipeStartX = e.touches[0].clientX; }, { passive: true });
    $("hero-showcase").addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - swipeStartX;
      if (Math.abs(dx) > 45) { renderHeroSlide(state.heroSlideIndex + (dx > 0 ? -1 : 1)); restartHeroAutoplay(); }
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

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeLightbox();
      ["admin-login-modal", "admin-studio-modal", "pwa-install-modal", "share-modal"].forEach((id) => closeModal(id));
      if (!$("live-edit-drawer")?.hidden) closeLiveEditDrawer(true);
    }
    if ($("lightbox")?.classList.contains("open")) {
      if (e.key === "ArrowRight") $("lightbox-prev")?.click();
      if (e.key === "ArrowLeft") $("lightbox-next")?.click();
    }
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => { btn.onclick = () => closeModal(btn.dataset.closeModal); });
  ["share-modal", "pwa-install-modal", "admin-login-modal"].forEach((id) => {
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

  // Admin
  if ($("open-admin-entry-btn")) $("open-admin-entry-btn").onclick = () => state.isAdmin ? openAdminStudio() : openModal("admin-login-modal");
  if ($("toggle-live-edit-btn")) $("toggle-live-edit-btn").onclick = () => setLiveEditMode(!state.liveEditMode);
  if ($("live-edit-cancel-btn")) $("live-edit-cancel-btn").onclick = () => closeLiveEditDrawer(true);
  if ($("live-edit-cancel-x")) $("live-edit-cancel-x").onclick = () => closeLiveEditDrawer(true);
  if ($("open-admin-studio-btn")) $("open-admin-studio-btn").onclick = () => {
    if (!$("live-edit-drawer")?.hidden) closeLiveEditDrawer(true);
    openAdminStudio();
  };
  if ($("google-admin-login-btn")) $("google-admin-login-btn").onclick = handleGoogleAdminLogin;
  if ($("admin-logout-btn")) {
    $("admin-logout-btn").onclick = async () => {
      localStorage.removeItem(AI_CFG_KEY);
      populateAiSettingsUi();
      if (auth) await signOut(auth);
      closeModal("admin-studio-modal");
      showToast("התנתקת והמפתחות נוקו מהמכשיר");
    };
  }

  document.querySelectorAll(".admin-tab-btn").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".admin-tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".admin-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(btn.dataset.adminTab)?.classList.add("active");
    };
  });

  if ($("admin-add-project-btn")) {
    $("admin-add-project-btn").onclick = async () => {
      if (!db || !state.isAdmin) return;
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
  if ($("ai-save-keys-btn")) {
    $("ai-save-keys-btn").onclick = async () => {
      const btn = $("ai-save-keys-btn"); btn.disabled = true;
      try { await saveAiConfigToCloud(saveAiConfigFromUi()); }
      catch (err) { showToast(`❌ השמירה נכשלה (וודא שעדכנת את חוקי Firestore): ${err.message}`, "error"); }
      finally { btn.disabled = false; }
    };
  }
  if ($("ai-test-btn")) {
    $("ai-test-btn").onclick = async () => {
      saveAiConfigToCloud(saveAiConfigFromUi(), true).catch(() => {});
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
      if ($("admin-studio-modal")?.classList.contains("open")) saveAiConfigFromUi();
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        config: state.draftConfig || state.config,
        projects: state.projects,
        cloudProjects: state.cloudProjects,
        messages: state.messages,
        aiConfig: getAiConfig(),
        theme: localStorage.getItem(THEME_KEY) || "dark"
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mh-page-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast("📤 גיבוי מלא (כולל מפתחות API) ירד למכשיר", "success");
    };
  }
  if ($("import-backup-file")) {
    $("import-backup-file").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file || !db || !state.isAdmin) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed.config || !Array.isArray(parsed.projects)) throw new Error("פורמט קובץ לא תקין");
        const batch = writeBatch(db);
        batch.set(doc(db, "siteConfig", "main"), parsed.config);
        const list = Array.isArray(parsed.cloudProjects) && parsed.cloudProjects.length ? parsed.cloudProjects : parsed.projects;
        list.forEach((p, idx) => {
          const { id, isAutoDetected, _dirty, ...rest } = p;
          batch.set(doc(db, "projects", id || `proj-${Date.now()}-${idx}`), { ...rest, order: rest.order ?? idx + 1, hidden: Boolean(rest.hidden) });
        });
        await batch.commit();
        if (parsed.aiConfig && typeof parsed.aiConfig === "object") {
          localStorage.setItem(AI_CFG_KEY, JSON.stringify(parsed.aiConfig));
          populateAiSettingsUi();
          await saveAiConfigToCloud(parsed.aiConfig, true);
        }
        if (parsed.theme === "dark" || parsed.theme === "light") {
          localStorage.setItem(THEME_KEY, parsed.theme);
          applyTheme(parsed.theme === "dark");
        }
        showToast("✅ הגיבוי שוחזר ופורסם לענן בהצלחה!", "success");
        closeModal("admin-studio-modal");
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
    if (name.length < 2 || details.length < 2) {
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
      const btn = $("send-msg-btn");
      btn.disabled = true;
      statusEl.textContent = "שולח הודעה..."; statusEl.className = "form-status";
      try {
        let sent = false;
        if (db && isFirebaseConfigured()) {
          await setDoc(doc(db, "messages", `msg-${Date.now()}`), {
            ...vals, status: "new", createdAt: new Date().toISOString()
          });
          sent = true;
        }
        if (p.formspreeEndpoint && p.formspreeEndpoint.startsWith("https://")) {
          await fetch(p.formspreeEndpoint, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            body: JSON.stringify(vals)
          });
          sent = true;
        }
        if (sent) {
          statusEl.textContent = "✅ ההודעה נשלחה בהצלחה! תודה שכתבת.";
          statusEl.className = "form-status success";
          form.reset();
        }
      } catch {
        statusEl.textContent = "אירעה שגיאה בשליחה — ניתן ללחוץ על 'פתח במייל'.";
        statusEl.className = "form-status error";
      } finally { btn.disabled = false; }
    };
  }

  if (window.location.hash === "#admin") openModal("admin-login-modal");
}

// =========================================================================
// Boot
// =========================================================================
async function boot() {
  initTheme();
  initPwaAndServiceWorker();
  initAppBackNavigation();
  setupEventListeners();

  const [cachedCfg, cachedCloud, cachedAuto] = await Promise.all([
    fastCache.get("config"),
    fastCache.get("cloudProjects"),
    fastCache.get("autoNumberedImages")
  ]);
  if (cachedCfg) state.config = sanitizeConfigEmails({ ...structuredClone(DEFAULT_SITE_CONFIG), ...cachedCfg });
  if (Array.isArray(cachedCloud)) state.cloudProjects = cachedCloud;
  if (Array.isArray(cachedAuto)) state.autoNumberedImages = cachedAuto;

  renderAllPublicSections();
  rebuildMergedProjects();
  initFirebase();

  if (!isFirebaseConfigured()) {
    maybeShowFirstVisitLegalNotice();
  } else {
    setTimeout(() => {
      if (!state.isAdmin) maybeShowFirstVisitLegalNotice();
    }, 1800);
  }

  discoverNumberedImages().then(() => rebuildMergedProjects());
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
