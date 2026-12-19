import type { PageOrientation } from '../types/archive';

const MEDIA_DB_NAME = 'nile_royal_media_db';
const MEDIA_DB_VERSION = 1;
const MEDIA_STORE_NAME = 'media_blobs';
const IDB_PREFIX = 'idb:';
const FS_PREFIX = 'fs:';
const FS_CACHE_KEY_PREFIX = 'fs_cache_';

const objectUrlCache = new Map<string, string>();

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        db.createObjectStore(MEDIA_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không thể mở bộ nhớ ảnh IndexedDB.'));
  });
}

export function isIndexedDbSrc(src: string | null | undefined): boolean {
  return typeof src === 'string' && src.startsWith(IDB_PREFIX);
}

export function isFirestoreMediaSrc(src: string | null | undefined): boolean {
  return typeof src === 'string' && src.startsWith(FS_PREFIX);
}

export async function getCachedFsMediaBlob(assetId: string): Promise<Blob | null> {
  if (!assetId) return null;
  try {
    const db = await openMediaDb();
    const stored = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const store = tx.objectStore(MEDIA_STORE_NAME);
      const req = store.get(`${FS_CACHE_KEY_PREFIX}${assetId}`);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    return stored instanceof Blob ? stored : null;
  } catch {
    return null;
  }
}

export async function putCachedFsMediaBlob(assetId: string, blob: Blob): Promise<void> {
  if (!assetId || !(blob instanceof Blob)) return;
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE_NAME);
      const req = store.put(blob, `${FS_CACHE_KEY_PREFIX}${assetId}`);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Non-fatal cache write error
  }
}

export function isSafeMediaUrl(src: string | null | undefined): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith(IDB_PREFIX)) return true;
  if (trimmed.startsWith(FS_PREFIX)) return true;
  if (trimmed.startsWith('blob:')) return true;
  if (trimmed.startsWith('/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function detectOrientation(width: number, height: number): PageOrientation {
  if (width > 0 && height > 0 && width / height >= 1.12) {
    return 'horizontal';
  }
  return 'vertical';
}

export function measureImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    if (!isSafeMediaUrl(src)) {
      resolve({ width: 0, height: 0 });
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = src;
  });
}

export async function saveBlobToMediaStore(blob: Blob): Promise<string> {
  const key = `media_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE_NAME);
    const req = store.put(blob, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Không thể lưu ảnh vào IndexedDB.'));
  });

  const url = URL.createObjectURL(blob);
  const fullRef = `${IDB_PREFIX}${key}`;
  objectUrlCache.set(fullRef, url);
  return fullRef;
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function saveDataUrlToMediaStore(
  dataUrl: string
): Promise<{ src: string; width: number; height: number; orientation: PageOrientation }> {
  const dims = await measureImageDimensions(dataUrl);
  const blob = await dataUrlToBlob(dataUrl);
  const idbSrc = await saveBlobToMediaStore(blob);
  return {
    src: idbSrc,
    width: dims.width,
    height: dims.height,
    orientation: detectOrientation(dims.width, dims.height),
  };
}

export async function resolveMediaSrc(src: string): Promise<string> {
  if (!src) return '';
  if (isFirestoreMediaSrc(src)) {
    const { resolveFirestoreMediaToObjectUrl } = await import('./firestoreMedia');
    return resolveFirestoreMediaToObjectUrl(src);
  }
  if (!isIndexedDbSrc(src)) {
    return isSafeMediaUrl(src) ? src : '';
  }

  const cached = objectUrlCache.get(src);
  if (cached) return cached;

  const key = src.slice(IDB_PREFIX.length);
  try {
    const db = await openMediaDb();
    const stored = await new Promise<Blob | string | undefined>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const store = tx.objectStore(MEDIA_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as Blob | string | undefined);
      req.onerror = () => reject(req.error);
    });

    if (!stored) return '';
    if (typeof stored === 'string') {
      return isSafeMediaUrl(stored) ? stored : '';
    }
    const url = URL.createObjectURL(stored);
    objectUrlCache.set(src, url);
    return url;
  } catch {
    return '';
  }
}

export async function processUploadedImageFile(
  file: File
): Promise<{ src: string; width: number; height: number; orientation: PageOrientation }> {
  const tempUrl = URL.createObjectURL(file);
  try {
    const dims = await measureImageDimensions(tempUrl);
    const idbSrc = await saveBlobToMediaStore(file);
    return {
      src: idbSrc,
      width: dims.width,
      height: dims.height,
      orientation: detectOrientation(dims.width, dims.height),
    };
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

export async function getMediaBlobAsDataUrl(src: string): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/')) return src;
  if (!isIndexedDbSrc(src)) return null;

  const key = src.slice(IDB_PREFIX.length);
  try {
    const db = await openMediaDb();
    const stored = await new Promise<Blob | string | undefined>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const store = tx.objectStore(MEDIA_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as Blob | string | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!stored) return null;
    if (typeof stored === 'string') {
      return stored.startsWith('data:image/') ? stored : null;
    }
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(stored);
    });
  } catch {
    return null;
  }
}

const SERVER_TO_IDB_MAP_KEY = 'nile_royal_server_to_idb_map_v1';

function readServerToIdbMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SERVER_TO_IDB_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function rememberServerUrlLocalFallback(serverUrl: string, idbSrc: string): void {
  if (!serverUrl || !idbSrc || !isIndexedDbSrc(idbSrc)) return;
  try {
    const map = readServerToIdbMap();
    if (map[serverUrl] === idbSrc) return;
    map[serverUrl] = idbSrc;
    localStorage.setItem(SERVER_TO_IDB_MAP_KEY, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota issues
  }
}

export function getLocalFallbackForServerUrl(serverUrl: string): string | null {
  if (!serverUrl || !serverUrl.startsWith('/api/media/')) return null;
  const map = readServerToIdbMap();
  const idbSrc = map[serverUrl];
  return idbSrc && isIndexedDbSrc(idbSrc) ? idbSrc : null;
}

export function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

export async function getMediaSrcAsDataUrl(src: string | null | undefined): Promise<string | null> {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (isFirestoreMediaSrc(trimmed)) {
    const { resolveFirestoreMediaToDataUrl } = await import('./firestoreMedia');
    return resolveFirestoreMediaToDataUrl(trimmed);
  }
  if (isIndexedDbSrc(trimmed)) {
    return getMediaBlobAsDataUrl(trimmed);
  }

  // Try fetching from active server / same-origin path first
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/assets/') || trimmed.startsWith('blob:')) {
    try {
      const res = await fetch(trimmed);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.type.startsWith('image/') || blob.size > 0) {
          const dataUrl = await blobToDataUrl(blob);
          if (dataUrl && dataUrl.startsWith('data:image/')) {
            return dataUrl;
          }
        }
      }
    } catch {
      // Fall through to local IndexedDB fallback
    }
  }

  // Fallback to locally preserved IndexedDB blob if server container restarted
  const fallbackIdb = getLocalFallbackForServerUrl(trimmed);
  if (fallbackIdb) {
    return getMediaBlobAsDataUrl(fallbackIdb);
  }

  return null;
}

export interface RecoveredLocalMediaItem {
  idbSrc: string;
  key: string;
  objectUrl: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: number | null;
}

function parseTimestampFromMediaKey(key: string): number | null {
  const match = key.match(/^media_(\d{10,15})_/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) ? n : null;
}

export async function listAllIndexedDbMediaBlobs(): Promise<RecoveredLocalMediaItem[]> {
  try {
    const db = await openMediaDb();
    const items = await new Promise<RecoveredLocalMediaItem[]>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const store = tx.objectStore(MEDIA_STORE_NAME);
      const req = store.openCursor();
      const results: RecoveredLocalMediaItem[] = [];

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(results);
          return;
        }
        const key = String(cursor.key);
        const val = cursor.value as Blob | string | undefined;
        const idbSrc = `${IDB_PREFIX}${key}`;

        if (val instanceof Blob) {
          let objectUrl = objectUrlCache.get(idbSrc);
          if (!objectUrl) {
            objectUrl = URL.createObjectURL(val);
            objectUrlCache.set(idbSrc, objectUrl);
          }
          results.push({
            idbSrc,
            key,
            objectUrl,
            sizeBytes: val.size,
            mimeType: val.type || 'image/png',
            createdAt: parseTimestampFromMediaKey(key),
          });
        } else if (typeof val === 'string' && val.startsWith('data:image/')) {
          results.push({
            idbSrc,
            key,
            objectUrl: val,
            sizeBytes: Math.round((val.length * 3) / 4),
            mimeType: 'image/png',
            createdAt: parseTimestampFromMediaKey(key),
          });
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });

    items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return items;
  } catch {
    return [];
  }
}


