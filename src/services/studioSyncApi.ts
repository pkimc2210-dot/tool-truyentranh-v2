import type {
  ComicPage,
  CustomFontRecord,
  DefaultFontPreference,
  PageNamingConfig,
} from '../types';
import { uploadMediaDataUrl } from './archiveApi';

export interface SyncedStudioState {
  seriesTitle: string;
  pageNaming?: PageNamingConfig;
  pages: ComicPage[];
  activePageId: string;
  defaultFontPref?: DefaultFontPreference;
  customFonts?: CustomFontRecord[];
  updatedAt: number;
}

const dataUrlToServerCache = new Map<string, string>();

function fingerprintDataUrl(dataUrl: string): string {
  const len = dataUrl.length;
  if (len <= 192) return dataUrl;
  const mid = Math.floor(len / 2);
  return `${len}:${dataUrl.slice(0, 64)}:${dataUrl.slice(mid - 32, mid + 32)}:${dataUrl.slice(-64)}`;
}

async function ensureStudioImageOnServer(
  token: string,
  src: string | null | undefined,
  forceReupload = false
): Promise<string | null> {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('/api/media/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  if (!trimmed.startsWith('data:image/')) {
    return trimmed;
  }

  const key = fingerprintDataUrl(trimmed);
  if (!forceReupload) {
    const cached = dataUrlToServerCache.get(key);
    if (cached) return cached;
  }

  try {
    const serverUrl = await uploadMediaDataUrl(token, trimmed);
    dataUrlToServerCache.set(key, serverUrl);
    return serverUrl;
  } catch {
    return trimmed;
  }
}

export function hasRealStudioContent(pages: ComicPage[] | null | undefined): boolean {
  if (!Array.isArray(pages) || pages.length === 0) return false;
  if (pages.length > 1) return true;
  const p = pages[0];
  return Boolean(
    p.sourceImageUrl ||
      p.colorImageUrl ||
      p.renderedCleanDataUrl ||
      p.renderedThumbDataUrl ||
      (p.dialogues && p.dialogues.length > 0) ||
      (p.canvasObjects && p.canvasObjects.length > 0)
  );
}

export async function fetchStudioStateFromServer(
  token: string
): Promise<SyncedStudioState | null> {
  const res = await fetch('/api/studio/state', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { state?: SyncedStudioState | null };
  if (!data?.state || !Array.isArray(data.state.pages)) return null;
  return data.state;
}

export async function syncStudioStateToServer(
  token: string,
  payload: Omit<SyncedStudioState, 'updatedAt'>,
  options?: { forceReupload?: boolean }
): Promise<{ pages: ComicPage[]; changedUrls: boolean; updatedAt: number }> {
  const forceReupload = Boolean(options?.forceReupload);
  let changedUrls = false;
  const normalizedPages: ComicPage[] = [];

  for (const page of payload.pages) {
    const [sourceUrl, colorUrl, cleanUrl, thumbUrl] = await Promise.all([
      ensureStudioImageOnServer(token, page.sourceImageUrl, forceReupload),
      ensureStudioImageOnServer(token, page.colorImageUrl, forceReupload),
      ensureStudioImageOnServer(token, page.renderedCleanDataUrl, forceReupload),
      ensureStudioImageOnServer(token, page.renderedThumbDataUrl, forceReupload),
    ]);

    if (
      sourceUrl !== (page.sourceImageUrl || null) ||
      colorUrl !== (page.colorImageUrl || null) ||
      cleanUrl !== (page.renderedCleanDataUrl || null) ||
      thumbUrl !== (page.renderedThumbDataUrl || null)
    ) {
      changedUrls = true;
    }

    normalizedPages.push({
      ...page,
      sourceImageUrl: sourceUrl,
      colorImageUrl: colorUrl,
      renderedCleanDataUrl: cleanUrl || undefined,
      renderedThumbDataUrl: thumbUrl || undefined,
    });
  }

  const res = await fetch('/api/studio/state', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      seriesTitle: payload.seriesTitle,
      pageNaming: payload.pageNaming,
      pages: normalizedPages,
      activePageId: payload.activePageId,
      defaultFontPref: payload.defaultFontPref,
      customFonts: payload.customFonts || [],
    }),
  });

  if (!res.ok) {
    throw new Error('Không thể đồng bộ dữ liệu Xưởng Dàn Chữ lên máy chủ.');
  }

  const data = (await res.json()) as { updatedAt?: number };
  return {
    pages: normalizedPages,
    changedUrls,
    updatedAt: Number(data.updatedAt) || Date.now(),
  };
}
