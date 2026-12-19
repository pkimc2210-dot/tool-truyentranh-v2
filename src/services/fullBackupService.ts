import JSZip from 'jszip';
import type {
  ComicPage,
  CustomFontRecord,
  DefaultFontPreference,
  ProjectState,
  WatermarkConfig,
} from '../types';
import type { ArchiveUser, ComicSeries } from '../types/archive';
import {
  loadStoredCustomFonts,
  registerFontFace,
  saveStoredCustomFonts,
} from '../utils/customFonts';
import {
  loadDefaultFontPreference,
  loadProjectFromIndexedDB,
  loadWatermarkConfig,
  saveDefaultFontPreference,
  saveProjectToIndexedDB,
  saveWatermarkConfig,
} from '../utils/storage';
import { auth } from '../firebase';
import { type PermissionsByEmailMap, uploadMediaDataUrl } from './archiveApi';
import { saveWatermarkToFirestore } from './firestoreArchive';
import { syncStudioStateToFirestore } from './firestoreStudio';
import {
  dataUrlToBlob,
  getMediaSrcAsDataUrl,
  rememberServerUrlLocalFallback,
  saveBlobToMediaStore,
} from './mediaStore';
import { syncStudioStateToServer } from './studioSyncApi';

const BACKUP_SCHEMA_VERSION = 1;
const ZIP_ASSET_PREFIX = 'zip:';

interface FullBackupManifest {
  version: number;
  exportedAt: string;
  appName: string;
  comics: ComicSeries[];
  permissionsByEmail: PermissionsByEmailMap;
  studioProject: ProjectState | null;
  watermarkConfig: WatermarkConfig | null;
  defaultFontPref: DefaultFontPreference | null;
  customFonts: CustomFontRecord[];
}

export interface ExportBackupResult {
  fileName: string;
  comicCount: number;
  chapterCount: number;
  studioPageCount: number;
  assetCount: number;
}

export interface ImportBackupResult {
  comics: ComicSeries[];
  permissionsByEmail: PermissionsByEmailMap;
  studioRestored: boolean;
  comicCount: number;
  chapterCount: number;
  studioPageCount: number;
  assetCount: number;
}

function getExtensionFromDataUrl(dataUrl: string): string {
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,/i);
  if (!match) return 'png';
  const raw = match[1].toLowerCase();
  if (raw === 'jpeg' || raw === 'jpg') return 'jpg';
  if (raw === 'svg+xml') return 'svg';
  if (raw === 'webp' || raw === 'png' || raw === 'gif' || raw === 'avif') return raw;
  return 'png';
}

function getMimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function extractBase64Payload(dataUrl: string): string | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  return dataUrl.slice(commaIdx + 1);
}

function formatBackupFileName(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `ngan-nam-song-nile-backup-${yyyy}${mm}${dd}-${hh}${mi}.zip`;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportFullWorkspaceBackupZip(params: {
  comics: ComicSeries[];
  users: ArchiveUser[];
  onProgress?: (text: string) => void;
}): Promise<ExportBackupResult> {
  const { comics, users, onProgress } = params;
  const zip = new JSZip();

  // Deduplicate identical images (by original src or dataUrl fingerprint)
  const srcToZipRef = new Map<string, string>();
  const dataFingerprintToZipRef = new Map<string, string>();
  let assetCounter = 0;

  const fingerprintDataUrl = (dataUrl: string): string => {
    const len = dataUrl.length;
    if (len <= 192) return dataUrl;
    const mid = Math.floor(len / 2);
    return `${len}:${dataUrl.slice(0, 64)}:${dataUrl.slice(mid - 32, mid + 32)}:${dataUrl.slice(-64)}`;
  };

  const packImage = async (src: string | null | undefined): Promise<string> => {
    if (!src || typeof src !== 'string') return '';
    const trimmed = src.trim();
    if (!trimmed) return '';

    const existing = srcToZipRef.get(trimmed);
    if (existing) return existing;

    const dataUrl = await getMediaSrcAsDataUrl(trimmed);
    if (!dataUrl) {
      // Preserve external http(s) URLs or static /assets/ paths untouched
      return trimmed;
    }

    const fp = fingerprintDataUrl(dataUrl);
    const existingByContent = dataFingerprintToZipRef.get(fp);
    if (existingByContent) {
      srcToZipRef.set(trimmed, existingByContent);
      return existingByContent;
    }

    const base64 = extractBase64Payload(dataUrl);
    if (!base64) return trimmed;

    assetCounter += 1;
    const ext = getExtensionFromDataUrl(dataUrl);
    const assetPath = `assets/img_${String(assetCounter).padStart(4, '0')}.${ext}`;
    zip.file(assetPath, base64, { base64: true });

    const zipRef = `${ZIP_ASSET_PREFIX}${assetPath}`;
    srcToZipRef.set(trimmed, zipRef);
    dataFingerprintToZipRef.set(fp, zipRef);
    return zipRef;
  };

  onProgress?.('Đang đóng gói Tủ Sách & ảnh các tập truyện...');

  const packedComics: ComicSeries[] = [];
  let totalChapters = 0;

  for (const comic of comics) {
    const packedCover = await packImage(comic.coverUrl);
    const packedChapters = [];
    for (const ch of comic.chapters) {
      totalChapters += 1;
      const packedThumb = ch.thumbnailUrl ? await packImage(ch.thumbnailUrl) : undefined;
      const packedPages = [];
      for (const pg of ch.pages) {
        const packedSrc = await packImage(pg.src);
        packedPages.push({
          ...pg,
          src: packedSrc,
        });
      }
      packedChapters.push({
        ...ch,
        thumbnailUrl: packedThumb,
        pages: packedPages,
        pageCount: packedPages.length,
      });
    }
    packedComics.push({
      ...comic,
      coverUrl: packedCover,
      chapters: packedChapters,
    });
  }

  onProgress?.('Đang đóng gói Xưởng Dàn Chữ & logo đóng dấu...');

  const rawStudioProject = await loadProjectFromIndexedDB();
  let packedStudioProject: ProjectState | null = null;
  let studioPageCount = 0;

  if (rawStudioProject && Array.isArray(rawStudioProject.pages)) {
    const packedStudioPages: ComicPage[] = [];
    for (const page of rawStudioProject.pages) {
      const sourcePacked = page.sourceImageUrl ? await packImage(page.sourceImageUrl) : null;
      const colorPacked = page.colorImageUrl ? await packImage(page.colorImageUrl) : null;
      const cleanPacked = page.renderedCleanDataUrl
        ? await packImage(page.renderedCleanDataUrl)
        : null;
      const thumbPacked = page.renderedThumbDataUrl
        ? await packImage(page.renderedThumbDataUrl)
        : null;

      packedStudioPages.push({
        ...page,
        sourceImageUrl: sourcePacked || null,
        colorImageUrl: colorPacked || null,
        renderedCleanDataUrl: cleanPacked || null,
        renderedThumbDataUrl: thumbPacked || null,
      });
    }
    studioPageCount = packedStudioPages.length;
    packedStudioProject = {
      ...rawStudioProject,
      pages: packedStudioPages,
    };
  }

  const rawWatermark = loadWatermarkConfig();
  let packedWatermark: WatermarkConfig | null = null;
  if (rawWatermark.rawDataUrl || rawWatermark.processedDataUrl) {
    packedWatermark = {
      ...rawWatermark,
      rawDataUrl: rawWatermark.rawDataUrl ? await packImage(rawWatermark.rawDataUrl) : null,
      processedDataUrl: rawWatermark.processedDataUrl
        ? await packImage(rawWatermark.processedDataUrl)
        : null,
    };
  }

  const defaultFontPref = loadDefaultFontPreference();
  const customFonts = loadStoredCustomFonts();

  // Collect Gmail chapter permissions for all non-admin users
  const permissionsByEmail: PermissionsByEmailMap = {};
  for (const u of users) {
    if (u.role === 'admin') continue;
    const cleanEmail = (u.email || '').trim().toLowerCase();
    if (!cleanEmail) continue;
    const validEntries: Record<string, number[]> = {};
    for (const [comicId, chNums] of Object.entries(u.permissions || {})) {
      if (Array.isArray(chNums) && chNums.length > 0) {
        validEntries[comicId] = Array.from(new Set(chNums)).sort((a, b) => a - b);
      }
    }
    if (Object.keys(validEntries).length > 0) {
      permissionsByEmail[cleanEmail] = validEntries;
    }
  }

  const manifest: FullBackupManifest = {
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appName: 'Ngàn Năm Sông Nile Vẫn Chảy',
    comics: packedComics,
    permissionsByEmail,
    studioProject: packedStudioProject,
    watermarkConfig: packedWatermark,
    defaultFontPref,
    customFonts,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  onProgress?.('Đang nén tệp sao lưu (.ZIP)...');
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 },
  });

  const fileName = formatBackupFileName();
  triggerBlobDownload(blob, fileName);

  return {
    fileName,
    comicCount: packedComics.length,
    chapterCount: totalChapters,
    studioPageCount,
    assetCount: assetCounter,
  };
}

export async function importFullWorkspaceBackupZip(
  file: File,
  options: {
    authToken?: string | null;
    onProgress?: (text: string) => void;
  }
): Promise<ImportBackupResult> {
  const { authToken, onProgress } = options;

  onProgress?.('Đang giải nén tệp sao lưu (.ZIP)...');
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Tệp ZIP không hợp lệ (không tìm thấy manifest.json).');
  }

  const manifestRaw = await manifestFile.async('string');
  const manifest = JSON.parse(manifestRaw) as Partial<FullBackupManifest>;
  if (!manifest || !Array.isArray(manifest.comics)) {
    throw new Error('Cấu trúc dữ liệu sao lưu không hợp lệ.');
  }

  // Caches to avoid duplicating blobs/uploads for reused zip assets
  const zipRefToDataUrl = new Map<string, string>();
  const zipRefToArchiveSrc = new Map<string, string>();
  let restoredAssets = 0;

  const readZipRefAsDataUrl = async (ref: string | null | undefined): Promise<string | null> => {
    if (!ref || typeof ref !== 'string') return null;
    const trimmed = ref.trim();
    if (!trimmed) return null;
    if (!trimmed.startsWith(ZIP_ASSET_PREFIX)) {
      return trimmed;
    }

    const cached = zipRefToDataUrl.get(trimmed);
    if (cached) return cached;

    const innerPath = trimmed.slice(ZIP_ASSET_PREFIX.length);
    const entry = zip.file(innerPath);
    if (!entry) return null;

    const base64 = await entry.async('base64');
    const mime = getMimeFromPath(innerPath);
    const dataUrl = `data:${mime};base64,${base64}`;
    zipRefToDataUrl.set(trimmed, dataUrl);
    restoredAssets += 1;
    return dataUrl;
  };

  // For Archive images: ALWAYS persist into local IndexedDB AND upload to active server (if logged in)
  // binding serverUrl -> idbSrc fallback so images never break even after a server restart!
  const restoreArchiveImage = async (ref: string | null | undefined): Promise<string> => {
    if (!ref || typeof ref !== 'string') return '';
    const trimmed = ref.trim();
    if (!trimmed) return '';
    if (!trimmed.startsWith(ZIP_ASSET_PREFIX)) {
      return trimmed;
    }

    const cached = zipRefToArchiveSrc.get(trimmed);
    if (cached) return cached;

    const dataUrl = await readZipRefAsDataUrl(trimmed);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return '';

    const blob = await dataUrlToBlob(dataUrl);
    const idbSrc = await saveBlobToMediaStore(blob);

    let finalSrc = idbSrc;
    if (authToken) {
      try {
        const serverUrl = await uploadMediaDataUrl(authToken, dataUrl);
        rememberServerUrlLocalFallback(serverUrl, idbSrc);
        finalSrc = serverUrl;
      } catch {
        // Keep local IndexedDB src if server upload fails
        finalSrc = idbSrc;
      }
    }

    zipRefToArchiveSrc.set(trimmed, finalSrc);
    return finalSrc;
  };

  onProgress?.('Đang khôi phục Tủ Sách, ảnh bìa và các tập truyện...');

  const restoredComics: ComicSeries[] = [];
  let totalChapters = 0;

  for (const comic of manifest.comics) {
    const restoredCover = await restoreArchiveImage(comic.coverUrl);
    const restoredChapters = [];
    for (const ch of comic.chapters || []) {
      totalChapters += 1;
      const restoredThumb = ch.thumbnailUrl
        ? await restoreArchiveImage(ch.thumbnailUrl)
        : undefined;
      const restoredPages = [];
      for (const pg of ch.pages || []) {
        const restoredSrc = await restoreArchiveImage(pg.src);
        restoredPages.push({
          ...pg,
          src: restoredSrc,
        });
      }
      restoredChapters.push({
        ...ch,
        thumbnailUrl: restoredThumb,
        pages: restoredPages,
        pageCount: restoredPages.length,
      });
    }
    restoredComics.push({
      ...comic,
      coverUrl: restoredCover,
      chapters: restoredChapters,
    });
  }

  // Restore fonts
  if (manifest.defaultFontPref && typeof manifest.defaultFontPref.fontFamily === 'string') {
    saveDefaultFontPreference(manifest.defaultFontPref);
  }
  const restoredCustomFonts: CustomFontRecord[] = Array.isArray(manifest.customFonts)
    ? manifest.customFonts
    : [];
  if (restoredCustomFonts.length > 0) {
    try {
      saveStoredCustomFonts(restoredCustomFonts);
    } catch {
      // Ignore quota issue for optional custom fonts
    }
    for (const fontRec of restoredCustomFonts) {
      try {
        await registerFontFace(fontRec);
      } catch {
        // Ignore font registration error
      }
    }
  }

  // Restore Watermark Config locally & push to active server
  if (manifest.watermarkConfig) {
    onProgress?.('Đang khôi phục cấu hình logo đóng dấu...');
    const restoredRaw = manifest.watermarkConfig.rawDataUrl
      ? await readZipRefAsDataUrl(manifest.watermarkConfig.rawDataUrl)
      : null;
    const restoredProcessed = manifest.watermarkConfig.processedDataUrl
      ? await readZipRefAsDataUrl(manifest.watermarkConfig.processedDataUrl)
      : null;
    const nextWatermark: WatermarkConfig = {
      ...manifest.watermarkConfig,
      rawDataUrl: restoredRaw,
      processedDataUrl: restoredProcessed,
    };
    saveWatermarkConfig(nextWatermark);

    if (auth.currentUser) {
      try {
        await saveWatermarkToFirestore(nextWatermark);
      } catch {
        // Non-blocking
      }
    } else if (authToken) {
      const activeSrc =
        nextWatermark.removeBackground && nextWatermark.processedDataUrl
          ? nextWatermark.processedDataUrl
          : nextWatermark.rawDataUrl;
      try {
        await fetch('/api/archive/watermark', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            imageDataUrl: activeSrc || null,
            scalePercent: nextWatermark.scalePercent,
            opacityPercent: nextWatermark.opacityPercent,
            posXPercent: nextWatermark.posXPercent,
            posYPercent: nextWatermark.posYPercent,
          }),
        });
      } catch {
        // Non-blocking
      }
    }
  }

  // Restore Xưởng Dàn Chữ locally (with full data URLs so local Studio never breaks)
  // and push to server so Phone syncs automatically!
  let studioRestored = false;
  let studioPageCount = 0;

  if (
    manifest.studioProject &&
    Array.isArray(manifest.studioProject.pages) &&
    manifest.studioProject.pages.length > 0
  ) {
    onProgress?.('Đang khôi phục dữ liệu Xưởng Dàn Chữ...');
    const restoredStudioPages: ComicPage[] = [];
    for (const page of manifest.studioProject.pages) {
      const sourceData = page.sourceImageUrl
        ? await readZipRefAsDataUrl(page.sourceImageUrl)
        : null;
      const colorData = page.colorImageUrl
        ? await readZipRefAsDataUrl(page.colorImageUrl)
        : null;
      const cleanData = page.renderedCleanDataUrl
        ? await readZipRefAsDataUrl(page.renderedCleanDataUrl)
        : null;
      const thumbData = page.renderedThumbDataUrl
        ? await readZipRefAsDataUrl(page.renderedThumbDataUrl)
        : null;

      restoredStudioPages.push({
        ...page,
        sourceImageUrl: sourceData,
        colorImageUrl: colorData,
        renderedCleanDataUrl: cleanData,
        renderedThumbDataUrl: thumbData,
      });
    }

    const nextStudioProject: ProjectState = {
      ...manifest.studioProject,
      pages: restoredStudioPages,
    };

    await saveProjectToIndexedDB(nextStudioProject);
    studioRestored = true;
    studioPageCount = restoredStudioPages.length;

    if (auth.currentUser) {
      onProgress?.('Đang đồng bộ Xưởng Dàn Chữ lên Firebase (vĩnh viễn)...');
      try {
        await syncStudioStateToFirestore(
          {
            seriesTitle: nextStudioProject.seriesTitle || 'Bộ Truyện Mới',
            pageNaming: nextStudioProject.pageNaming,
            pages: restoredStudioPages,
            activePageId: nextStudioProject.activePageId || restoredStudioPages[0]?.id || '',
            defaultFontPref: manifest.defaultFontPref || loadDefaultFontPreference(),
            customFonts: restoredCustomFonts,
          },
          { forceFullSync: true }
        );
      } catch (err) {
        console.warn('Firestore studio sync after backup import failed:', err);
      }
    } else if (authToken) {
      onProgress?.('Đang đồng bộ Xưởng Dàn Chữ lên máy chủ cho Điện thoại...');
      try {
        await syncStudioStateToServer(authToken, {
          seriesTitle: nextStudioProject.seriesTitle || 'Bộ Truyện Mới',
          pageNaming: nextStudioProject.pageNaming,
          pages: restoredStudioPages,
          activePageId: nextStudioProject.activePageId || restoredStudioPages[0]?.id || '',
          defaultFontPref: manifest.defaultFontPref || loadDefaultFontPreference(),
          customFonts: restoredCustomFonts,
        });
      } catch (err) {
        console.warn('Studio sync after backup import failed:', err);
      }
    }
  }

  const permissionsByEmail: PermissionsByEmailMap =
    manifest.permissionsByEmail && typeof manifest.permissionsByEmail === 'object'
      ? manifest.permissionsByEmail
      : {};

  return {
    comics: restoredComics,
    permissionsByEmail,
    studioRestored,
    comicCount: restoredComics.length,
    chapterCount: totalChapters,
    studioPageCount,
    assetCount: restoredAssets,
  };
}

export async function exportRecoveredMediaBlobsAsZip(
  items: { idbSrc: string; key: string; mimeType: string }[]
): Promise<number> {
  const zip = new JSZip();
  let count = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const dataUrl = await getMediaSrcAsDataUrl(item.idbSrc);
    if (!dataUrl) continue;
    const base64 = extractBase64Payload(dataUrl);
    if (!base64) continue;
    count += 1;
    const ext = getExtensionFromDataUrl(dataUrl);
    zip.file(`anh_cuu_du_lieu_${String(count).padStart(3, '0')}.${ext}`, base64, {
      base64: true,
    });
  }

  if (count === 0) {
    throw new Error('Không tìm thấy ảnh hợp lệ nào trong bộ nhớ trình duyệt để tải về.');
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 },
  });

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
  triggerBlobDownload(blob, `khoi-phuc-anh-trinh-duyet-${stamp}.zip`);
  return count;
}

