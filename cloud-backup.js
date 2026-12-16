// Explicit snapshots only. No listener automatically uploads or applies data.
const MAX_RAW = 24 * 1024 * 1024;
const MAX_PACKED = 3932160; // 3.75 MiB; leave room for commit overhead.
const PART = 640000;
const MAX_PARTS = 7;
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const enc = new TextEncoder();

async function readBounded(stream, limit) {
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('הגיבוי חורג ממגבלת הגודל. השתמשו בגיבוי JSON מקומי.');
      parts.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { all.set(part, offset); offset += part.length; }
  return all;
}

const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
  .map(x => x.toString(16).padStart(2,'0')).join('');

export function initCloudBackup(ui) {
  const $ = id => document.getElementById(id);
  const browserTheme = () => document.body.classList.contains('dark-mode') ? 'dark' : 'light';
  let generation = 0;
  let busy = false;
  let seen = undefined;
  const message = text => { $('mh-cloud-status').textContent = text; };
  const manage = text => { $('mh-cloud-admin-status').textContent = text; };
  const update = () => {
    const user = ui.user();
    $('mh-cloud-login-row').hidden = Boolean(user);
    $('mh-cloud-account').hidden = !user;
    $('mh-cloud-uid').textContent = user?.uid || '';
    $('mh-cloud-admin-panel').hidden = !ui.isAdmin();
    $('mh-cloud-site-save').hidden = !ui.isAdmin();
    $('mh-cloud-site-download').hidden = !ui.isAdmin();
    for (const el of document.querySelectorAll('[data-mh-cloud-control]')) el.disabled = busy;
  };
  const ensure = () => {
    const user = ui.user();
    const firebase = ui.firebase();
    if (!user?.emailVerified || !user.providerData?.some(x => x.providerId === 'google.com') || !uidPattern.test(user.uid) || !firebase?.db || !navigator.onLine) {
      throw new Error('נדרש חיבור לאינטרנט וחשבון Google מאומת.');
    }
    const g = generation;
    return { ...firebase, uid: user.uid, guard: () => {
      if (g !== generation || ui.user()?.uid !== user.uid) throw new Error('החשבון השתנה.');
    } };
  };
  const key = head => head ? `${head.digest}:${head.savedAt.seconds}:${head.savedAt.nanoseconds}` : null;
  const setup = ctx => {
    const ref = ctx.doc(ctx.db, 'mhPageBackupV1', ctx.uid);
    return { ref, chunk: i => ctx.doc(ref, 'chunks', String(i)) };
  };
  const report = head => head ? `גיבוי קיים מ־${head.savedAt.toDate().toLocaleString('he-IL')}${head.site ? ' (כולל תוכן אתר)' : ' (העדפות בלבד)'}.` : 'אין גיבוי שמור בחשבון הזה.';
  const execute = async (target, f) => {
    if (busy) return;
    const g = generation;
    busy = true; update(); target('בודק מול Firebase…');
    try { await f(ensure()); }
    catch (e) {
      if (g === generation) target(e.code === 'permission-denied' ? 'הגישה נדחתה. בדקו הרשאת גיבוי, התחברות וחוקי Firestore.' : (e.message || 'הפעולה לא הושלמה.'));
    } finally { if (g === generation) { busy = false; update(); } }
  };
  const listen = (id, f, target = message) => { $(id).onclick = () => execute(target, f); };
  const check = async ctx => {
    const snap = await ctx.getDocFromServer(setup(ctx).ref);
    ctx.guard();
    const head = snap.exists() ? snap.data() : null;
    seen = key(head);
    return head;
  };
  listen('mh-cloud-check', async ctx => message(report(await check(ctx))));
  const save = includeSite => async ctx => {
    if (includeSite && !ui.isAdmin()) throw new Error('רק מנהל יכול לגבות תמונת מצב של האתר.');
    const head = await check(ctx);
    if (head?.site && !includeSite) throw new Error('בעותק הקיים יש תוכן אתר. השתמשו בכפתור גיבוי התוכן וההעדפות כדי שלא יוחלף בעותק חלקי.');
    const expected = seen;
    if (head && !confirm(`${report(head)} להחליף בעותק הנוכחי?`)) { message('השמירה בוטלה.'); return; }
    if (!globalThis.CompressionStream || !crypto.subtle) throw new Error('הדפדפן אינו תומך בגיבוי דחוס. נסו Chrome או השתמשו בגיבוי JSON מקומי.');
    const payload = { version: 1, theme: browserTheme(), site: includeSite ? await ui.siteSnapshot(ctx) : null };
    ctx.guard();
    const raw = enc.encode(JSON.stringify(payload));
    if (raw.length > MAX_RAW) throw new Error('גיבוי גדול מדי. השתמשו בגיבוי JSON מקומי.');
    const packed = await readBounded(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')), MAX_PACKED);
    const hash = await digest(packed);
    const count = Math.ceil(packed.length / PART);
    const { ref, chunk } = setup(ctx);
    await ctx.runTransaction(ctx.db, async tx => {
      ctx.guard();
      const snap = await tx.get(ref);
      const current = snap.exists() ? snap.data() : null;
      if (key(current) !== expected) throw new Error('עותק הענן השתנה במכשיר אחר. בדקו אותו ונסו שוב.');
      tx.set(ref, { version: 1, site: includeSite, digest: hash, count, savedAt: ctx.serverTimestamp() });
      for (let i=0; i<count; i++) tx.set(chunk(i), { digest: hash, bytes: ctx.Bytes.fromUint8Array(packed.slice(i * PART, (i+1) * PART)) });
      for (let i=count; i<Math.min(current?.count || 0, MAX_PARTS); i++) tx.delete(chunk(i));
    });
    ctx.guard(); message('Firebase אישר את שמירת הגיבוי הפרטי.');
  };
  listen('mh-cloud-save', save(false));
  listen('mh-cloud-site-save', save(true));
  async function restore(ctx) {
    if (!globalThis.DecompressionStream || !crypto.subtle) throw new Error('הדפדפן אינו תומך בפתיחת גיבוי דחוס. נסו Chrome.');
    const head = await check(ctx);
    if (!head) throw new Error('אין גיבוי שמור בחשבון הזה.');
    if (head.version !== 1 || !Number.isInteger(head.count) || head.count < 1 || head.count > MAX_PARTS || !/^[a-f0-9]{64}$/.test(head.digest)) throw new Error('מבנה הגיבוי אינו תקין.');
    const { chunk } = setup(ctx);
    const slots = await Promise.all(Array.from({ length: head.count }, (_, i) => ctx.getDocFromServer(chunk(i))));
    const buffers = slots.map((snap, i) => {
      const data = snap.exists() ? snap.data() : null;
      const bytes = data?.bytes?.toUint8Array();
      if (data?.digest !== head.digest || !bytes?.length || bytes.length > PART || (i < slots.length - 1 && bytes.length !== PART)) throw new Error('הגיבוי השתנה או אינו שלם. לא הוחל שינוי.');
      return bytes;
    });
    const packed = new Uint8Array(await new Blob(buffers).arrayBuffer());
    if (packed.length > MAX_PACKED || await digest(packed) !== head.digest) throw new Error('בדיקת שלמות הגיבוי נכשלה.');
    const raw = await readBounded(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_RAW);
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    if (payload?.version !== 1 || !['dark','light'].includes(payload.theme) || Boolean(payload.site) !== head.site) throw new Error('מבנה הגיבוי אינו תקין.');
    ctx.guard();
    return payload;
  }
  listen('mh-cloud-restore', async ctx => {
    const data = await restore(ctx);
    if (!confirm('להחיל את מצב התצוגה השמור במכשיר הזה? תוכן האתר לא ישתנה.')) { message('השחזור בוטל.'); return; }
    ui.applyTheme(data.theme); message('מצב התצוגה שוחזר.');
  });
  listen('mh-cloud-site-download', async ctx => {
    const data = await restore(ctx);
    if (!ui.isAdmin() || !data.site?.config || !Array.isArray(data.site?.projects)) throw new Error('אין בגיבוי תמונת מצב תקינה של האתר.');
    ui.download({ ...data.site, theme: data.theme });
    message('תמונת המצב הורדה. לא בוצע פרסום לאתר.');
  });
  const targetUID = () => {
    const uid = $('mh-cloud-admin-uid').value.trim();
    if (!uidPattern.test(uid)) throw new Error('הזינו UID מדויק של המשתמש.');
    if (!ui.isAdmin()) throw new Error('אין הרשאת ניהול.');
    return uid;
  };
  const policyRef = ctx => ctx.doc(ctx.db, 'mhPageCloudV1', 'policy');
  const accessRef = (ctx, uid) => ctx.doc(ctx.db, 'mhPageCloudAccessV1', uid);
  listen('mh-cloud-access-check', async ctx => {
    const uid = targetUID();
    const [policy, access] = await Promise.all([ctx.getDocFromServer(policyRef(ctx)),ctx.getDocFromServer(accessRef(ctx, uid))]);
    ctx.guard();
    const requires = policy.data()?.requireApproval === true;
    const status = access.data()?.status;
    manage(`מדיניות: ${requires ? 'נדרש אישור מראש' : 'פתוח כברירת מחדל'}. ל־${uid}: ${status === 'suspended' ? 'מושעה' : status === 'approved' ? 'מאושר' : 'אין החלטה מפורשת'}.`);
  }, manage);
  for (const [id, status, label] of [['mh-cloud-access-allow','approved','לאשר'],['mh-cloud-access-block','suspended','להשעות']]) {
    listen(id, async ctx => {
      const uid = targetUID();
      if (!confirm(`${label} גישה לגיבוי ל־${uid}? תוכן הגיבוי לא יוצג ולא יימחק.`)) { manage('לא בוצע שינוי.'); return; }
      await ctx.setDoc(accessRef(ctx, uid), { status, updatedAt: ctx.serverTimestamp() });
      ctx.guard(); manage(`הגישה ל־${uid} עודכנה.`);
    }, manage);
  }
  for (const [id, requireApproval] of [['mh-cloud-require', true],['mh-cloud-optional', false]]) {
    listen(id, async ctx => {
      if (!ui.isAdmin()) throw new Error('אין הרשאת ניהול.');
      const choice = requireApproval ? 'לדרוש אישור מראש, גם לחשבונות מנהלים ללא אישור מפורש' : 'לבטל את הדרישה לאישור מראש (השעיות קיימות יישארו)';
      if (!confirm(`${choice}?`)) { manage('לא בוצע שינוי.'); return; }
      await ctx.setDoc(policyRef(ctx), { requireApproval, updatedAt: ctx.serverTimestamp() });
      ctx.guard(); manage('מדיניות הגיבוי עודכנה.');
    }, manage);
  }
  update();
  return { sessionChanged() {
    generation++; seen = undefined; busy = false;
    $('mh-cloud-admin-uid').value = '';
    message(''); manage(''); update();
  }, update };
}
