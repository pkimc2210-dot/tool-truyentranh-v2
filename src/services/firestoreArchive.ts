import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, isAdminEmail, OperationType } from '../firebase';
import type { WatermarkConfig } from '../types';
import type { ArchiveUser, ComicChapter, ComicPage as ArchiveComicPage, ComicSeries } from '../types/archive';
import type { PermissionsByEmailMap } from './archiveApi';
import { ensureFirestoreMediaRef } from './firestoreMedia';

function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned || `id_${Date.now()}`;
}

export function emailToSlug(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function makeGrantDocId(comicId: string, chapterNumber: number, email: string): string {
  return `${sanitizeId(comicId, 80)}__ch${Math.floor(chapterNumber)}__${emailToSlug(email).slice(0, 100)}`;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

const inflightUserProfileUpserts = new Map<string, Promise<ArchiveUser>>();

export async function upsertUserProfileInFirestore(
  fbUser: FirebaseUser
): Promise<ArchiveUser> {
  const uid = sanitizeId(fbUser.uid, 128);
  const existingTask = inflightUserProfileUpserts.get(uid);
  if (existingTask) {
    return existingTask;
  }

  const task = (async (): Promise<ArchiveUser> => {
    const email = (fbUser.email || '').trim().toLowerCase();
    const displayName = clampString(
      fbUser.displayName || email.split('@')[0] || 'Độc giả',
      120,
      'Độc giả'
    );
    const adminRole = fbUser.emailVerified && isAdminEmail(email) ? 'admin' : 'reader';

    // Ensure the Firebase ID token is ready before Firestore evaluates auth rules
    await fbUser.getIdToken();

    const userRef = doc(db, 'users', uid);
    const path = `users/${uid}`;

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        try {
          await setDoc(userRef, {
            uid,
            email,
            name: displayName,
            role: adminRole,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return {
            id: uid,
            email,
            name: displayName,
            role: adminRole,
            createdAt: new Date().toISOString(),
            permissions: {},
          };
        } catch (createErr) {
          // If another tab/listener created the doc milliseconds earlier, read and return it cleanly
          const retrySnap = await getDoc(userRef).catch(() => null);
          if (retrySnap && retrySnap.exists()) {
            const retryData = retrySnap.data() as {
              name?: string;
              role?: string;
              createdAt?: unknown;
            };
            const effectiveRetryRole =
              adminRole === 'admin' || retryData.role === 'admin' ? 'admin' : 'reader';
            return {
              id: uid,
              email,
              name: retryData.name || displayName,
              role: effectiveRetryRole,
              createdAt: toIsoString(retryData.createdAt),
              permissions: {},
            };
          }
          throw createErr;
        }
      }

      const existingData = snap.data() as {
        name?: string;
        role?: string;
        createdAt?: unknown;
      };
      const effectiveRole =
        adminRole === 'admin' || existingData.role === 'admin' ? 'admin' : 'reader';

      const updates: Record<string, unknown> = {};
      if (displayName && displayName !== existingData.name) {
        updates.name = displayName;
      }
      if (adminRole === 'admin' && existingData.role !== 'admin') {
        updates.role = 'admin';
      }
      if (Object.keys(updates).length > 0) {
        updates.updatedAt = serverTimestamp();
        await updateDoc(userRef, updates);
      }

      return {
        id: uid,
        email,
        name: displayName || existingData.name || 'Độc giả',
        role: effectiveRole,
        createdAt: toIsoString(existingData.createdAt),
        permissions: {},
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  })();

  inflightUserProfileUpserts.set(uid, task);
  try {
    return await task;
  } finally {
    if (inflightUserProfileUpserts.get(uid) === task) {
      inflightUserProfileUpserts.delete(uid);
    }
  }
}

export async function fetchFirestoreArchiveCatalog(params: {
  isAdmin: boolean;
  userEmail: string | null;
}): Promise<{
  comics: ComicSeries[];
  myPermissions: Record<string, number[]>;
  allPermissionsByEmail: PermissionsByEmailMap;
  registeredUsers: ArchiveUser[];
}> {
  const { isAdmin, userEmail } = params;
  const cleanEmail = userEmail ? userEmail.trim().toLowerCase() : null;

  // 1. Fetch Comics (strictly matching Firestore list rules)
  const comicsPath = 'comics';
  let comicsSnap;
  try {
    const comicsQuery = isAdmin
      ? query(collection(db, comicsPath), limit(100))
      : query(collection(db, comicsPath), where('isHidden', '==', false), limit(100));
    comicsSnap = await getDocs(comicsQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, comicsPath);
  }

  const rawComics: ComicSeries[] = [];
  for (const docSnap of comicsSnap.docs) {
    const d = docSnap.data() as Record<string, unknown>;
    const comicId = docSnap.id;

    // Fetch public chapter metadata for each comic
    const chaptersPath = `comics/${comicId}/chapters`;
    let chapters: ComicChapter[] = [];
    try {
      const chSnap = await getDocs(query(collection(db, chaptersPath), limit(300)));
      chapters = chSnap.docs.map((chDoc) => {
        const cd = chDoc.data() as Record<string, unknown>;
        return {
          id: chDoc.id,
          comicId,
          chapterNumber: Number(cd.chapterNumber) || 1,
          title: typeof cd.title === 'string' ? cd.title : `Tập ${Number(cd.chapterNumber) || 1}`,
          thumbnailUrl: typeof cd.thumbnailUrl === 'string' && cd.thumbnailUrl ? cd.thumbnailUrl : undefined,
          updatedAt: toIsoString(cd.updatedAt),
          pages: [],
          pageCount: Number(cd.pageCount) || 0,
        };
      });
      chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, chaptersPath);
    }

    // For Admin, also preload chapter_contents so Admin Dashboard & Backup ZIP have full pages ready
    if (isAdmin && chapters.length > 0) {
      const contentsPath = `comics/${comicId}/chapter_contents`;
      try {
        const contentSnap = await getDocs(query(collection(db, contentsPath), limit(300)));
        const pagesByChapterId = new Map<string, ArchiveComicPage[]>();
        contentSnap.forEach((cDoc) => {
          const cd = cDoc.data() as { pages?: ArchiveComicPage[] };
          if (Array.isArray(cd.pages)) {
            pagesByChapterId.set(cDoc.id, cd.pages);
          }
        });
        chapters = chapters.map((ch) => {
          const loadedPages = pagesByChapterId.get(ch.id);
          return loadedPages
            ? { ...ch, pages: loadedPages, pageCount: loadedPages.length }
            : ch;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, contentsPath);
      }
    }

    rawComics.push({
      id: comicId,
      title: typeof d.title === 'string' ? d.title : 'Không tên',
      author: typeof d.author === 'string' ? d.author : '',
      coverUrl: typeof d.coverUrl === 'string' ? d.coverUrl : '',
      description: typeof d.description === 'string' ? d.description : '',
      genres: Array.isArray(d.genres) ? (d.genres as string[]) : [],
      status: d.status === 'completed' ? 'completed' : 'ongoing',
      isPrivateVip: Boolean(d.isPrivateVip),
      isHot: Boolean(d.isHot),
      isHidden: Boolean(d.isHidden),
      views: Number(d.views) || 0,
      updatedAt: toIsoString(d.updatedAt),
      chapters,
    });
  }

  rawComics.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  // 2. Fetch Grants (Admin gets all grants + users; verified reader gets only own grants)
  const myPermissions: Record<string, number[]> = {};
  const allPermissionsByEmail: PermissionsByEmailMap = {};
  const registeredUsers: ArchiveUser[] = [];

  if (isAdmin) {
    try {
      const [grantsSnap, usersSnap] = await Promise.all([
        getDocs(query(collection(db, 'chapter_grants'), limit(500))),
        getDocs(query(collection(db, 'users'), limit(500))),
      ]);

      grantsSnap.forEach((gDoc) => {
        const g = gDoc.data() as { email?: string; comicId?: string; chapterNumber?: number };
        const email = (g.email || '').trim().toLowerCase();
        const cid = g.comicId || '';
        const chNum = Number(g.chapterNumber);
        if (!email || !cid || !Number.isFinite(chNum) || chNum <= 0) return;
        if (!allPermissionsByEmail[email]) allPermissionsByEmail[email] = {};
        const set = new Set(allPermissionsByEmail[email][cid] || []);
        set.add(chNum);
        allPermissionsByEmail[email][cid] = Array.from(set).sort((a, b) => a - b);
      });

      usersSnap.forEach((uDoc) => {
        const u = uDoc.data() as Record<string, unknown>;
        const email = typeof u.email === 'string' ? u.email.trim().toLowerCase() : '';
        if (!email) return;
        registeredUsers.push({
          id: uDoc.id,
          name: typeof u.name === 'string' ? u.name : email,
          email,
          role: u.role === 'admin' || isAdminEmail(email) ? 'admin' : 'reader',
          createdAt: toIsoString(u.createdAt),
          permissions: allPermissionsByEmail[email] || {},
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'chapter_grants');
    }
  } else if (cleanEmail) {
    try {
      const myGrantsSnap = await getDocs(
        query(collection(db, 'chapter_grants'), where('email', '==', cleanEmail), limit(300))
      );
      myGrantsSnap.forEach((gDoc) => {
        const g = gDoc.data() as { comicId?: string; chapterNumber?: number };
        const cid = g.comicId || '';
        const chNum = Number(g.chapterNumber);
        if (!cid || !Number.isFinite(chNum) || chNum <= 0) return;
        const set = new Set(myPermissions[cid] || []);
        set.add(chNum);
        myPermissions[cid] = Array.from(set).sort((a, b) => a - b);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'chapter_grants');
    }
  }

  return {
    comics: rawComics,
    myPermissions,
    allPermissionsByEmail,
    registeredUsers,
  };
}

export async function fetchFirestoreChapterPages(
  comicId: string,
  chapterId: string
): Promise<ArchiveComicPage[]> {
  const path = `comics/${comicId}/chapter_contents/${chapterId}`;
  try {
    const snap = await getDoc(doc(db, 'comics', comicId, 'chapter_contents', chapterId));
    if (!snap.exists()) return [];
    const data = snap.data() as { pages?: ArchiveComicPage[] };
    return Array.isArray(data.pages) ? data.pages : [];
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveComicToFirestore(comic: ComicSeries): Promise<ComicSeries> {
  const comicId = sanitizeId(comic.id, 128);
  const coverFsRef = comic.coverUrl
    ? await ensureFirestoreMediaRef(comic.coverUrl, 'public', 'cover')
    : '';

  const genres = Array.isArray(comic.genres)
    ? comic.genres
        .map((g) => clampString(g, 60))
        .filter(Boolean)
        .slice(0, 15)
    : [];

  const comicRef = doc(db, 'comics', comicId);
  const path = `comics/${comicId}`;

  try {
    const snap = await getDoc(comicRef);
    const commonFields = {
      title: clampString(comic.title, 200, 'Bộ truyện mới'),
      author: clampString(comic.author, 160, ''),
      coverUrl: clampString(coverFsRef, 500, ''),
      description: clampString(comic.description, 5000, ''),
      genres,
      status: comic.status === 'completed' ? 'completed' : 'ongoing',
      isPrivateVip: Boolean(comic.isPrivateVip),
      isHot: Boolean(comic.isHot),
      isHidden: Boolean(comic.isHidden),
      views: Math.max(0, Math.floor(Number(comic.views) || 0)),
      updatedAt: serverTimestamp(),
    };

    if (!snap.exists()) {
      await setDoc(comicRef, {
        id: comicId,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(comicRef, commonFields);
    }

    return {
      ...comic,
      id: comicId,
      coverUrl: coverFsRef,
      genres,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveChapterToFirestore(
  comicId: string,
  chapter: ComicChapter
): Promise<ComicChapter> {
  const safeComicId = sanitizeId(comicId, 128);
  const safeChapterId = sanitizeId(
    chapter.id || `${safeComicId}-chap-${chapter.chapterNumber}`,
    128
  );

  const thumbFsRef = chapter.thumbnailUrl
    ? await ensureFirestoreMediaRef(chapter.thumbnailUrl, 'public', 'cover')
    : '';

  const rawPages = (chapter.pages || []).slice(0, 600);
  const uploadedPages: ArchiveComicPage[] = new Array(rawPages.length);
  const CONCURRENCY = 4;
  for (let i = 0; i < rawPages.length; i += CONCURRENCY) {
    const chunk = rawPages.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (pg, offset) => {
        const fsSrc = await ensureFirestoreMediaRef(pg.src, 'public', 'page');
        uploadedPages[i + offset] = {
          id: sanitizeId(pg.id, 128),
          src: clampString(fsSrc, 500, ''),
          orientation: pg.orientation === 'horizontal' ? 'horizontal' : 'vertical',
          width: Number(pg.width) || 0,
          height: Number(pg.height) || 0,
          caption: pg.caption ? clampString(pg.caption, 120) : '',
        };
      })
    );
  }

  const metaRef = doc(db, 'comics', safeComicId, 'chapters', safeChapterId);
  const contentRef = doc(db, 'comics', safeComicId, 'chapter_contents', safeChapterId);
  const path = `comics/${safeComicId}/chapters/${safeChapterId}`;

  try {
    const [metaSnap, contentSnap] = await Promise.all([getDoc(metaRef), getDoc(contentRef)]);
    const batch = writeBatch(db);

    const chapterNum = Math.max(1, Math.min(10000, Math.floor(Number(chapter.chapterNumber) || 1)));
    const safeTitle = clampString(chapter.title, 200, `Tập ${chapterNum}`);

    if (!metaSnap.exists()) {
      batch.set(metaRef, {
        id: safeChapterId,
        comicId: safeComicId,
        chapterNumber: chapterNum,
        title: safeTitle,
        thumbnailUrl: clampString(thumbFsRef, 500, ''),
        pageCount: uploadedPages.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(metaRef, {
        chapterNumber: chapterNum,
        title: safeTitle,
        thumbnailUrl: clampString(thumbFsRef, 500, ''),
        pageCount: uploadedPages.length,
        updatedAt: serverTimestamp(),
      });
    }

    if (!contentSnap.exists()) {
      batch.set(contentRef, {
        id: safeChapterId,
        comicId: safeComicId,
        chapterNumber: chapterNum,
        pages: uploadedPages,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(contentRef, {
        chapterNumber: chapterNum,
        pages: uploadedPages,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      ...chapter,
      id: safeChapterId,
      comicId: safeComicId,
      chapterNumber: chapterNum,
      title: safeTitle,
      thumbnailUrl: thumbFsRef || undefined,
      pages: uploadedPages,
      pageCount: uploadedPages.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteChapterFromFirestore(
  comicId: string,
  chapterId: string
): Promise<void> {
  const safeComicId = sanitizeId(comicId, 128);
  const safeChapterId = sanitizeId(chapterId, 128);
  const path = `comics/${safeComicId}/chapters/${safeChapterId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'comics', safeComicId, 'chapters', safeChapterId));
    batch.delete(doc(db, 'comics', safeComicId, 'chapter_contents', safeChapterId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteComicFromFirestore(comic: ComicSeries): Promise<void> {
  const safeComicId = sanitizeId(comic.id, 128);
  const path = `comics/${safeComicId}`;
  try {
    const batch = writeBatch(db);
    for (const ch of comic.chapters) {
      const chId = sanitizeId(ch.id, 128);
      batch.delete(doc(db, 'comics', safeComicId, 'chapters', chId));
      batch.delete(doc(db, 'comics', safeComicId, 'chapter_contents', chId));
    }
    batch.delete(doc(db, 'comics', safeComicId));
    await batch.commit();

    // Clean up any associated chapter grants
    const grantsSnap = await getDocs(
      query(collection(db, 'chapter_grants'), where('comicId', '==', safeComicId), limit(300))
    );
    if (!grantsSnap.empty) {
      const grantBatch = writeBatch(db);
      grantsSnap.forEach((g) => grantBatch.delete(g.ref));
      await grantBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function grantChapterAccessFirestore(params: {
  adminUid: string;
  emails: string[];
  comicId: string;
  chapterNumbers: number[];
}): Promise<void> {
  const { adminUid, emails, comicId, chapterNumbers } = params;
  const safeComicId = sanitizeId(comicId, 128);
  const safeAdminUid = sanitizeId(adminUid, 128);
  const cleanEmails = Array.from(
    new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))
  );
  const cleanChapters = Array.from(
    new Set(chapterNumbers.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n > 0))
  );

  if (cleanEmails.length === 0 || cleanChapters.length === 0) return;

  try {
    const batch = writeBatch(db);
    let writeCount = 0;
    for (const email of cleanEmails) {
      for (const chNum of cleanChapters) {
        const grantId = makeGrantDocId(safeComicId, chNum, email);
        const grantRef = doc(db, 'chapter_grants', grantId);
        const existingSnap = await getDoc(grantRef);
        if (existingSnap.exists()) continue;
        batch.set(grantRef, {
          id: grantId,
          comicId: safeComicId,
          chapterNumber: chNum,
          email,
          grantedByUid: safeAdminUid,
          createdAt: serverTimestamp(),
        });
        writeCount += 1;
      }
    }
    if (writeCount > 0) {
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'chapter_grants');
  }
}

export async function revokeChapterAccessFirestore(params: {
  email: string;
  comicId: string;
  chapterNumbers: number[];
  revokeAll?: boolean;
}): Promise<void> {
  const { email, comicId, chapterNumbers, revokeAll = false } = params;
  const cleanEmail = email.trim().toLowerCase();
  const safeComicId = sanitizeId(comicId, 128);

  try {
    if (revokeAll) {
      const snap = await getDocs(
        query(
          collection(db, 'chapter_grants'),
          where('email', '==', cleanEmail),
          where('comicId', '==', safeComicId),
          limit(300)
        )
      );
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      return;
    }

    const batch = writeBatch(db);
    for (const chNum of chapterNumbers) {
      const grantId = makeGrantDocId(safeComicId, chNum, cleanEmail);
      batch.delete(doc(db, 'chapter_grants', grantId));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'chapter_grants');
  }
}

export async function incrementComicViewsFirestore(
  comicId: string,
  currentViews: number
): Promise<void> {
  const safeComicId = sanitizeId(comicId, 128);
  try {
    await updateDoc(doc(db, 'comics', safeComicId), {
      views: Math.max(0, Math.floor(Number(currentViews) || 0)) + 1,
    });
  } catch {
    // Non-blocking analytics increment
  }
}

export interface FirestoreWatermarkDTO {
  src: string;
  rawSrc?: string;
  processedSrc?: string;
  fileName?: string;
  removeBackground?: boolean;
  bgTolerance?: number;
  scalePercent: number;
  opacityPercent: number;
  posXPercent: number;
  posYPercent: number;
}

export async function fetchWatermarkFromFirestore(): Promise<FirestoreWatermarkDTO | null> {
  const path = 'app_config/watermark';
  try {
    const snap = await getDoc(doc(db, 'app_config', 'watermark'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    const src = typeof d.src === 'string' ? d.src : '';
    if (!src) return null;
    return {
      src,
      rawSrc: typeof d.rawSrc === 'string' ? d.rawSrc : undefined,
      processedSrc: typeof d.processedSrc === 'string' ? d.processedSrc : undefined,
      fileName: typeof d.fileName === 'string' ? d.fileName : '',
      removeBackground: typeof d.removeBackground === 'boolean' ? d.removeBackground : true,
      bgTolerance: Number.isFinite(Number(d.bgTolerance)) ? Number(d.bgTolerance) : 36,
      scalePercent: Number(d.scalePercent) || 35,
      opacityPercent: Number(d.opacityPercent) || 35,
      posXPercent: Number.isFinite(Number(d.posXPercent)) ? Number(d.posXPercent) : 50,
      posYPercent: Number.isFinite(Number(d.posYPercent)) ? Number(d.posYPercent) : 50,
    };
  } catch {
    return null;
  }
}

export async function saveWatermarkToFirestore(config: WatermarkConfig): Promise<void> {
  const path = 'app_config/watermark';
  const ref = doc(db, 'app_config', 'watermark');

  const activeDataUrl =
    config.removeBackground && config.processedDataUrl
      ? config.processedDataUrl
      : config.rawDataUrl;

  if (!activeDataUrl) {
    try {
      await deleteDoc(ref);
    } catch {
      // Ignore if doc did not exist
    }
    return;
  }

  const activeFsRef = await ensureFirestoreMediaRef(activeDataUrl, 'public', 'watermark');
  const rawFsRef = config.rawDataUrl
    ? await ensureFirestoreMediaRef(config.rawDataUrl, 'public', 'watermark')
    : activeFsRef;
  const processedFsRef = config.processedDataUrl
    ? await ensureFirestoreMediaRef(config.processedDataUrl, 'public', 'watermark')
    : '';

  const payload = {
    src: clampString(activeFsRef, 500, ''),
    rawSrc: clampString(rawFsRef, 500, ''),
    processedSrc: clampString(processedFsRef, 500, ''),
    fileName: clampString(config.fileName, 200, ''),
    removeBackground: Boolean(config.removeBackground),
    bgTolerance: Math.max(0, Math.min(255, Math.round(Number(config.bgTolerance) || 36))),
    scalePercent: Math.max(5, Math.min(100, Math.round(Number(config.scalePercent) || 35))),
    opacityPercent: Math.max(5, Math.min(100, Math.round(Number(config.opacityPercent) || 35))),
    posXPercent: Math.max(0, Math.min(100, Math.round(Number(config.posXPercent) || 50))),
    posYPercent: Math.max(0, Math.min(100, Math.round(Number(config.posYPercent) || 50))),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function migrateComicsToFirestore(
  comics: ComicSeries[],
  onProgress?: (msg: string) => void
): Promise<ComicSeries[]> {
  const migrated: ComicSeries[] = [];
  for (const comic of comics) {
    onProgress?.(`Đang đưa bộ truyện "${comic.title}" lên Firebase...`);
    const savedComic = await saveComicToFirestore(comic);
    const savedChapters: ComicChapter[] = [];
    for (const ch of comic.chapters) {
      onProgress?.(`Đang lưu Tập ${ch.chapterNumber} (${ch.pages.length} trang) lên Firebase...`);
      const savedCh = await saveChapterToFirestore(savedComic.id, ch);
      savedChapters.push(savedCh);
    }
    migrated.push({
      ...savedComic,
      chapters: savedChapters,
    });
  }
  return migrated;
}
