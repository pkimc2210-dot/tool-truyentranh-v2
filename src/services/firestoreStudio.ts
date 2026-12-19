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
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ComicPage,
  CustomFontRecord,
  DefaultFontPreference,
  PageNamingConfig,
} from '../types';
import { ensureFirestoreMediaRef, resolveFirestoreMediaToDataUrl } from './firestoreMedia';
import { isFirestoreMediaSrc } from './mediaStore';
import type { SyncedStudioState } from './studioSyncApi';

const STUDIO_META_DOC_ID = 'workspace';

function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned || `page_${Date.now()}`;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

function toTimestampMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

// Track last synced page fingerprints in memory so editing 1 page writes ONLY 1 Firestore doc!
const lastSyncedPageHashMap = new Map<string, string>();
let lastSyncedPageIds = new Set<string>();

function computePageContentSignature(page: Record<string, unknown>): string {
  return JSON.stringify(page);
}

/**
 * Strip undefined values recursively because Firestore rejects `undefined` in objects/arrays.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Keep customFonts payload safely under ~450KB so `/studio_meta/workspace` stays well under Firestore's 1MB limit.
 */
function boundCustomFontsForMeta(fonts: CustomFontRecord[] | undefined): CustomFontRecord[] {
  if (!Array.isArray(fonts) || fonts.length === 0) return [];
  const kept: CustomFontRecord[] = [];
  let totalChars = 0;
  for (const f of fonts.slice(0, 20)) {
    if (!f || typeof f.dataUrl !== 'string') continue;
    if (totalChars + f.dataUrl.length > 450_000) continue;
    totalChars += f.dataUrl.length;
    kept.push(stripUndefinedDeep(f));
  }
  return kept;
}

export async function fetchFirestoreStudioState(): Promise<SyncedStudioState | null> {
  const metaPath = `studio_meta/${STUDIO_META_DOC_ID}`;
  try {
    const metaSnap = await getDoc(doc(db, 'studio_meta', STUDIO_META_DOC_ID));
    if (!metaSnap.exists()) return null;

    const meta = metaSnap.data() as {
      seriesTitle?: string;
      pageNaming?: PageNamingConfig;
      activePageId?: string;
      pageOrder?: string[];
      defaultFontPref?: DefaultFontPreference;
      customFonts?: CustomFontRecord[];
      updatedAt?: unknown;
    };

    const pagesSnap = await getDocs(query(collection(db, 'studio_pages'), limit(500)));
    if (pagesSnap.empty) return null;

    const pageById = new Map<string, { orderIndex: number; page: ComicPage }>();
    const resolvedIds = new Set<string>();

    for (const pDoc of pagesSnap.docs) {
      const d = pDoc.data() as Record<string, unknown>;
      const pageId = pDoc.id;
      resolvedIds.add(pageId);

      // Resolve legacy fs:<assetId> refs to data URLs (Cloudinary HTTPS URLs pass straight through)
      const resolveMaybeFs = async (val: unknown): Promise<string | null> => {
        if (typeof val !== 'string' || !val.trim()) return null;
        if (isFirestoreMediaSrc(val)) {
          return (await resolveFirestoreMediaToDataUrl(val)) || null;
        }
        return val;
      };

      const [sourceDataUrl, colorDataUrl, cleanDataUrl, thumbDataUrl] = await Promise.all([
        resolveMaybeFs(d.sourceImageUrl),
        resolveMaybeFs(d.colorImageUrl),
        resolveMaybeFs(d.renderedCleanDataUrl),
        resolveMaybeFs(d.renderedThumbDataUrl),
      ]);

      const page: ComicPage = {
        id: pageId,
        name: typeof d.name === 'string' && d.name ? d.name : 'Trang 001',
        isCompleted: Boolean(d.isCompleted),
        isDoubleSpread: Boolean(d.isDoubleSpread),
        completedAt: typeof d.completedAt === 'number' && d.completedAt > 0 ? d.completedAt : undefined,
        renderedCleanDataUrl: cleanDataUrl || null,
        renderedThumbDataUrl: thumbDataUrl || null,
        sourceImageUrl: sourceDataUrl,
        sourceFileName: typeof d.sourceFileName === 'string' ? d.sourceFileName : '',
        sourceRotation: Number(d.sourceRotation) || 0,
        colorImageUrl: colorDataUrl,
        colorFileName: typeof d.colorFileName === 'string' ? d.colorFileName : '',
        colorWidth: Number(d.colorWidth) || 0,
        colorHeight: Number(d.colorHeight) || 0,
        bgTransform:
          d.bgTransform && typeof d.bgTransform === 'object'
            ? (d.bgTransform as ComicPage['bgTransform'])
            : { offsetX: 0, offsetY: 0, scale: 1 },
        dialogues: Array.isArray(d.dialogues) ? (d.dialogues as ComicPage['dialogues']) : [],
        readingDirection: d.readingDirection === 'ltr' ? 'ltr' : 'rtl',
        canvasObjects: Array.isArray(d.canvasObjects)
          ? (d.canvasObjects as ComicPage['canvasObjects'])
          : [],
      };

      pageById.set(pageId, {
        orderIndex: Number(d.orderIndex) || 0,
        page,
      });
    }

    lastSyncedPageIds = resolvedIds;

    // Order pages by meta.pageOrder first, then fallback to orderIndex
    const orderedPages: ComicPage[] = [];
    const seen = new Set<string>();
    const orderList = Array.isArray(meta.pageOrder) ? meta.pageOrder : [];
    for (const id of orderList) {
      const entry = pageById.get(id);
      if (entry && !seen.has(id)) {
        orderedPages.push(entry.page);
        seen.add(id);
      }
    }
    const remaining = Array.from(pageById.entries())
      .filter(([id]) => !seen.has(id))
      .sort((a, b) => a[1].orderIndex - b[1].orderIndex);
    for (const [, entry] of remaining) {
      orderedPages.push(entry.page);
    }

    return {
      seriesTitle: typeof meta.seriesTitle === 'string' ? meta.seriesTitle : 'Bộ Truyện Tranh Mới',
      pageNaming: meta.pageNaming,
      pages: orderedPages,
      activePageId:
        typeof meta.activePageId === 'string' && orderedPages.some((p) => p.id === meta.activePageId)
          ? meta.activePageId
          : orderedPages[0]?.id || '',
      defaultFontPref: meta.defaultFontPref,
      customFonts: Array.isArray(meta.customFonts) ? meta.customFonts : [],
      updatedAt: toTimestampMs(meta.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, metaPath);
  }
}

export async function syncStudioStateToFirestore(
  payload: Omit<SyncedStudioState, 'updatedAt'>,
  options?: { forceFullSync?: boolean }
): Promise<{ updatedAt: number; writtenPages: number }> {
  const forceFullSync = Boolean(options?.forceFullSync);
  const currentIds = new Set<string>();
  const pageOrder: string[] = [];
  let writtenPages = 0;

  for (let idx = 0; idx < payload.pages.length; idx++) {
    const page = payload.pages[idx];
    const safeId = sanitizeId(page.id, 128);
    currentIds.add(safeId);
    pageOrder.push(safeId);

    const [sourceFs, colorFs, cleanFs, thumbFs] = await Promise.all([
      page.sourceImageUrl ? ensureFirestoreMediaRef(page.sourceImageUrl, 'admin', 'studio') : Promise.resolve(''),
      page.colorImageUrl ? ensureFirestoreMediaRef(page.colorImageUrl, 'admin', 'studio') : Promise.resolve(''),
      page.renderedCleanDataUrl ? ensureFirestoreMediaRef(page.renderedCleanDataUrl, 'admin', 'page') : Promise.resolve(''),
      page.renderedThumbDataUrl ? ensureFirestoreMediaRef(page.renderedThumbDataUrl, 'admin', 'cover') : Promise.resolve(''),
    ]);

    const comparableBody = stripUndefinedDeep({
      name: clampString(page.name, 120, `Trang ${idx + 1}`),
      orderIndex: idx,
      isCompleted: Boolean(page.isCompleted),
      isDoubleSpread: Boolean(page.isDoubleSpread),
      completedAt: Number(page.completedAt) || 0,
      renderedCleanDataUrl: clampString(cleanFs, 500, ''),
      renderedThumbDataUrl: clampString(thumbFs, 500, ''),
      sourceImageUrl: clampString(sourceFs, 500, ''),
      sourceFileName: clampString(page.sourceFileName, 200, ''),
      sourceRotation: Number(page.sourceRotation) || 0,
      colorImageUrl: clampString(colorFs, 500, ''),
      colorFileName: clampString(page.colorFileName, 200, ''),
      colorWidth: Number(page.colorWidth) || 0,
      colorHeight: Number(page.colorHeight) || 0,
      bgTransform: page.bgTransform || { offsetX: 0, offsetY: 0, scale: 1 },
      dialogues: (page.dialogues || []).slice(0, 200),
      readingDirection: page.readingDirection === 'ltr' ? 'ltr' : 'rtl',
      canvasObjects: (page.canvasObjects || []).slice(0, 200),
    });

    const sig = computePageContentSignature(comparableBody);
    if (!forceFullSync && lastSyncedPageHashMap.get(safeId) === sig) {
      continue;
    }

    const pageRef = doc(db, 'studio_pages', safeId);
    const pagePath = `studio_pages/${safeId}`;
    try {
      const existingSnap = await getDoc(pageRef);
      if (!existingSnap.exists()) {
        await setDoc(pageRef, {
          id: safeId,
          ...comparableBody,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(pageRef, {
          ...comparableBody,
          updatedAt: serverTimestamp(),
        });
      }
      lastSyncedPageHashMap.set(safeId, sig);
      writtenPages += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, pagePath);
    }
  }

  // Delete removed pages cleanly
  for (const oldId of lastSyncedPageIds) {
    if (!currentIds.has(oldId)) {
      try {
        await deleteDoc(doc(db, 'studio_pages', oldId));
        lastSyncedPageHashMap.delete(oldId);
      } catch {
        // Non-blocking cleanup
      }
    }
  }
  lastSyncedPageIds = currentIds;

  // Update workspace metadata doc
  const metaRef = doc(db, 'studio_meta', STUDIO_META_DOC_ID);
  const metaPath = `studio_meta/${STUDIO_META_DOC_ID}`;
  const metaFields = stripUndefinedDeep({
    seriesTitle: clampString(payload.seriesTitle, 200, 'Bộ Truyện Tranh Mới'),
    pageNaming: payload.pageNaming || { prefix: 'Trang ', startNumber: '001' },
    activePageId: clampString(payload.activePageId, 128, pageOrder[0] || ''),
    pageOrder: pageOrder.slice(0, 600),
    defaultFontPref: payload.defaultFontPref || {},
    customFonts: boundCustomFontsForMeta(payload.customFonts),
    updatedAt: serverTimestamp(),
  });

  try {
    const metaSnap = await getDoc(metaRef);
    if (!metaSnap.exists()) {
      await setDoc(metaRef, {
        ...metaFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(metaRef, metaFields);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, metaPath);
  }

  return {
    updatedAt: Date.now(),
    writtenPages,
  };
}
