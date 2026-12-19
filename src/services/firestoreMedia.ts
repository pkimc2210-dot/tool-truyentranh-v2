import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isCloudinaryConfigured, uploadAssetToCloudinary } from './cloudinaryMedia';
import {
  dataUrlToBlob,
  getCachedFsMediaBlob,
  isFirestoreMediaSrc,
  putCachedFsMediaBlob,
} from './mediaStore';

export const FS_MEDIA_PREFIX = 'fs:';

export type MediaCompressionProfile = 'cover' | 'page' | 'studio' | 'watermark';

const inMemoryObjectUrlCache = new Map<string, string>();
const inMemoryDataUrlCache = new Map<string, string>();
const inflightDownloads = new Map<string, Promise<Blob | null>>();

/**
 * Ensures any local image (idb:, data:image/) is uploaded as lossless PNG (`image/png`) at original resolution to Cloudinary.
 * Already-hosted HTTPS URLs (including Cloudinary links), legacy `fs:` refs, and `/assets/` paths are preserved.
 */
export async function ensureFirestoreMediaRef(
  src: string | null | undefined,
  _visibility: 'public' | 'admin' = 'public',
  profile: MediaCompressionProfile = 'page'
): Promise<string> {
  if (!src || typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (!trimmed) return '';

  if (
    isFirestoreMediaSrc(trimmed) ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }

  if (isCloudinaryConfigured()) {
    const assetKind =
      profile === 'cover'
        ? 'cover'
        : profile === 'watermark'
          ? 'watermark'
          : profile === 'studio'
            ? 'studio'
            : 'thumbnail';
    const uploaded = await uploadAssetToCloudinary({
      source: trimmed,
      assetKind,
    });
    return uploaded.secureUrl;
  }

  return trimmed;
}

async function fetchFirestoreMediaBlob(assetId: string): Promise<Blob | null> {
  const cachedBlob = await getCachedFsMediaBlob(assetId);
  if (cachedBlob) return cachedBlob;

  const inflight = inflightDownloads.get(assetId);
  if (inflight) return inflight;

  const task = (async (): Promise<Blob | null> => {
    try {
      const metaRef = doc(db, 'media_assets', assetId);
      const metaSnap = await getDoc(metaRef);
      if (!metaSnap.exists()) return null;

      const meta = metaSnap.data() as { mimeType?: string; chunkCount?: number };
      const mimeType = typeof meta.mimeType === 'string' ? meta.mimeType : 'image/webp';

      const chunksCol = collection(db, 'media_assets', assetId, 'chunks');
      const chunksSnap = await getDocs(query(chunksCol, orderBy('index', 'asc')));
      if (chunksSnap.empty) return null;

      const parts: string[] = [];
      chunksSnap.forEach((docSnap) => {
        const d = docSnap.data() as { data?: string };
        if (typeof d.data === 'string') {
          parts.push(d.data);
        }
      });

      const base64 = parts.join('');
      if (!base64) return null;

      const dataUrl = `data:${mimeType};base64,${base64}`;
      const blob = await dataUrlToBlob(dataUrl);
      await putCachedFsMediaBlob(assetId, blob);
      return blob;
    } catch (err) {
      console.warn(`Could not fetch legacy media ${assetId}:`, err);
      return null;
    } finally {
      inflightDownloads.delete(assetId);
    }
  })();

  inflightDownloads.set(assetId, task);
  return task;
}

export async function resolveFirestoreMediaToObjectUrl(fsSrc: string): Promise<string> {
  if (!isFirestoreMediaSrc(fsSrc)) return '';
  const mem = inMemoryObjectUrlCache.get(fsSrc);
  if (mem) return mem;

  const assetId = fsSrc.slice(FS_MEDIA_PREFIX.length);
  if (!assetId) return '';

  const blob = await fetchFirestoreMediaBlob(assetId);
  if (!blob) return '';

  const objUrl = URL.createObjectURL(blob);
  inMemoryObjectUrlCache.set(fsSrc, objUrl);
  return objUrl;
}

export async function resolveFirestoreMediaToDataUrl(fsSrc: string): Promise<string | null> {
  if (!isFirestoreMediaSrc(fsSrc)) return null;
  const mem = inMemoryDataUrlCache.get(fsSrc);
  if (mem) return mem;

  const assetId = fsSrc.slice(FS_MEDIA_PREFIX.length);
  if (!assetId) return null;

  const blob = await fetchFirestoreMediaBlob(assetId);
  if (!blob) return null;

  const dataUrl = await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });

  if (dataUrl) {
    inMemoryDataUrlCache.set(fsSrc, dataUrl);
  }
  return dataUrl;
}
