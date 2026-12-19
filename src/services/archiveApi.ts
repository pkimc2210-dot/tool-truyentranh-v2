import type { ComicSeries } from '../types/archive';
import {
  getLocalFallbackForServerUrl,
  getMediaBlobAsDataUrl,
  isIndexedDbSrc,
  rememberServerUrlLocalFallback,
} from './mediaStore';

export type PermissionsByEmailMap = Record<string, Record<string, number[]>>;

const uploadedRefCache = new Map<string, string>();

export async function uploadMediaDataUrl(token: string, dataUrl: string): Promise<string> {
  const res = await fetch('/api/media', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ dataUrl }),
  });
  const data = (await res.json()) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Không thể tải ảnh lên máy chủ.');
  }
  return data.url;
}

async function ensureServerMediaUrl(
  token: string,
  src: string | undefined,
  reuploadFromFallback = false
): Promise<string> {
  if (!src) return '';
  const trimmed = src.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('/api/media/')) {
    if (reuploadFromFallback) {
      const fallbackIdb = getLocalFallbackForServerUrl(trimmed);
      if (fallbackIdb) {
        const fallbackDataUrl = await getMediaBlobAsDataUrl(fallbackIdb);
        if (fallbackDataUrl) {
          try {
            const restoredUrl = await uploadMediaDataUrl(token, fallbackDataUrl);
            rememberServerUrlLocalFallback(restoredUrl, fallbackIdb);
            uploadedRefCache.set(fallbackIdb, restoredUrl);
            return restoredUrl;
          } catch {
            // Keep existing URL if upload fails
          }
        }
      }
    }
    return trimmed;
  }

  if (
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }

  if (!reuploadFromFallback) {
    const cached = uploadedRefCache.get(trimmed);
    if (cached) {
      if (isIndexedDbSrc(trimmed)) {
        rememberServerUrlLocalFallback(cached, trimmed);
      }
      return cached;
    }
  }

  let dataUrl: string | null = null;
  if (trimmed.startsWith('data:image/')) {
    dataUrl = trimmed;
  } else if (isIndexedDbSrc(trimmed)) {
    dataUrl = await getMediaBlobAsDataUrl(trimmed);
  }

  if (!dataUrl) return trimmed;

  try {
    const serverUrl = await uploadMediaDataUrl(token, dataUrl);
    uploadedRefCache.set(trimmed, serverUrl);
    if (isIndexedDbSrc(trimmed)) {
      rememberServerUrlLocalFallback(serverUrl, trimmed);
    }
    return serverUrl;
  } catch {
    return trimmed;
  }
}

export async function syncComicsToServer(
  token: string,
  comics: ComicSeries[],
  options?: { reuploadFromFallback?: boolean }
): Promise<{ comics: ComicSeries[]; changedUrls: boolean }> {
  const reuploadFromFallback = Boolean(options?.reuploadFromFallback);
  let changedUrls = false;
  const normalizedComics: ComicSeries[] = [];

  for (const comic of comics) {
    const nextCover = await ensureServerMediaUrl(token, comic.coverUrl, reuploadFromFallback);
    if (nextCover !== comic.coverUrl) changedUrls = true;

    const nextChapters = [];
    for (const ch of comic.chapters) {
      const nextThumb = ch.thumbnailUrl
        ? await ensureServerMediaUrl(token, ch.thumbnailUrl, reuploadFromFallback)
        : undefined;
      if (nextThumb !== ch.thumbnailUrl) changedUrls = true;

      const nextPages = [];
      for (const pg of ch.pages) {
        const nextSrc = await ensureServerMediaUrl(token, pg.src, reuploadFromFallback);
        if (nextSrc !== pg.src) changedUrls = true;
        nextPages.push({
          ...pg,
          src: nextSrc,
        });
      }

      nextChapters.push({
        ...ch,
        thumbnailUrl: nextThumb,
        pages: nextPages,
        pageCount: nextPages.length,
      });
    }

    normalizedComics.push({
      ...comic,
      coverUrl: nextCover,
      chapters: nextChapters,
    });
  }

  const res = await fetch('/api/archive/comics', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ comics: normalizedComics }),
  });

  if (!res.ok) {
    throw new Error('Không thể đồng bộ tủ sách lên máy chủ.');
  }

  return { comics: normalizedComics, changedUrls };
}

export async function fetchServerArchive(token?: string | null): Promise<{
  comics: ComicSeries[];
  myPermissions: Record<string, number[]>;
}> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch('/api/archive/comics', { headers });
  if (!res.ok) {
    throw new Error('Không thể tải tủ sách từ máy chủ.');
  }
  const data = (await res.json()) as {
    comics?: ComicSeries[];
    myPermissions?: Record<string, number[]>;
  };
  return {
    comics: Array.isArray(data.comics) ? data.comics : [],
    myPermissions:
      data.myPermissions && typeof data.myPermissions === 'object' ? data.myPermissions : {},
  };
}

export async function fetchAllAccessPermissions(
  token: string
): Promise<PermissionsByEmailMap> {
  const res = await fetch('/api/access/all', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return {};
  const data = (await res.json()) as { permissionsByEmail?: PermissionsByEmailMap };
  return data.permissionsByEmail && typeof data.permissionsByEmail === 'object'
    ? data.permissionsByEmail
    : {};
}

export async function grantChapterAccess(
  token: string,
  emails: string[],
  comicId: string,
  chapterNumbers: number[]
): Promise<PermissionsByEmailMap> {
  const res = await fetch('/api/access/grant', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ emails, comicId, chapterNumbers }),
  });
  const data = (await res.json()) as {
    permissionsByEmail?: PermissionsByEmailMap;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không thể cấp quyền đọc cho Gmail này.');
  }
  return data.permissionsByEmail || {};
}

export async function revokeChapterAccess(
  token: string,
  email: string,
  comicId: string,
  chapterNumbers: number[],
  revokeAll = false
): Promise<PermissionsByEmailMap> {
  const res = await fetch('/api/access/revoke', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ email, comicId, chapterNumbers, revokeAll }),
  });
  const data = (await res.json()) as {
    permissionsByEmail?: PermissionsByEmailMap;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không thể thu hồi quyền đọc.');
  }
  return data.permissionsByEmail || {};
}
