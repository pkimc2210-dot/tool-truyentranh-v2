import { getMediaSrcAsDataUrl } from './mediaStore';

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
}

export interface WebPCompressionResult {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
}

export function getCloudinaryConfig(): { cloudName: string; uploadPreset: string } {
  const cloudName = String(import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  const uploadPreset = String(import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();
  return { cloudName, uploadPreset };
}

export function isCloudinaryConfigured(): boolean {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  return Boolean(cloudName && uploadPreset);
}

/**
 * Converts Vietnamese/Unicode titles into clean URL/folder slugs:
 * e.g. "Ngàn Năm Sông Nile" -> "ngan-nam-song-nile"
 */
export function slugifySegment(input: string, fallback = 'untitled'): string {
  const normalized = String(input || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return normalized || fallback;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể đọc ảnh nguồn để nén sang WebP.'));
    img.src = src;
  });
}

/**
 * Compresses any image source (data URL, idb:, Blob, File, or safe URL) into WebP (quality 0.85)
 * right inside the browser using the HTML5 Canvas API before uploading to Cloudinary.
 */
export async function compressImageToWebP(
  source: string | Blob | File,
  options?: { quality?: number; maxDimension?: number; preserveTransparencyPng?: boolean }
): Promise<WebPCompressionResult> {
  const quality = options?.quality ?? 0.85;
  const maxDimension = options?.maxDimension ?? 2200;

  let tempObjectUrl: string | null = null;
  let loadableSrc = '';

  if (source instanceof Blob) {
    tempObjectUrl = URL.createObjectURL(source);
    loadableSrc = tempObjectUrl;
  } else {
    const trimmed = source.trim();
    if (!trimmed) {
      throw new Error('Ảnh nguồn đang trống.');
    }
    if (
      trimmed.startsWith('data:image/') ||
      trimmed.startsWith('blob:') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://')
    ) {
      loadableSrc = trimmed;
    } else {
      const resolvedDataUrl = await getMediaSrcAsDataUrl(trimmed);
      if (!resolvedDataUrl) {
        throw new Error('Không thể giải mã ảnh cục bộ để nén WebP.');
      }
      loadableSrc = resolvedDataUrl;
    }
  }

  try {
    const img = await loadImageElement(loadableSrc);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) {
      throw new Error('Kích thước ảnh không hợp lệ.');
    }

    const maxSide = Math.max(naturalW, naturalH);
    const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Canvas 2D để nén ảnh.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const targetMime = options?.preserveTransparencyPng ? 'image/png' : 'image/webp';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result && result.size > 0) {
            resolve(result);
            return;
          }
          // Fallback to JPEG if browser lacks WebP encoder
          canvas.toBlob(
            (fallback) => {
              if (!fallback) {
                reject(new Error('Không thể nén ảnh bằng Canvas API.'));
                return;
              }
              resolve(fallback);
            },
            'image/jpeg',
            quality
          );
        },
        targetMime,
        targetMime === 'image/png' ? undefined : quality
      );
    });

    return {
      blob,
      width: targetW,
      height: targetH,
      mimeType: blob.type || targetMime,
    };
  } finally {
    if (tempObjectUrl) {
      URL.revokeObjectURL(tempObjectUrl);
    }
  }
}

async function postToCloudinary(params: {
  blob: Blob;
  folder: string;
  publicId: string;
  fileName: string;
}): Promise<CloudinaryUploadResult> {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  if (!cloudName || !uploadPreset) {
    throw new Error(
      'Chưa cấu hình Cloudinary (VITE_CLOUDINARY_CLOUD_NAME và VITE_CLOUDINARY_UPLOAD_PRESET trong biến môi trường).'
    );
  }

  const formData = new FormData();
  formData.append('file', params.blob, params.fileName);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', params.folder);
  formData.append('public_id', params.publicId);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errPayload = await response.json().catch(() => null);
    const detail =
      errPayload &&
      typeof errPayload === 'object' &&
      'error' in errPayload &&
      errPayload.error &&
      typeof (errPayload.error as { message?: unknown }).message === 'string'
        ? (errPayload.error as { message: string }).message
        : `HTTP ${response.status}`;
    throw new Error(`Upload Cloudinary thất bại: ${detail}`);
  }

  const data = (await response.json()) as {
    secure_url?: string;
    public_id?: string;
    width?: number;
    height?: number;
    bytes?: number;
  };

  if (!data.secure_url || !data.secure_url.startsWith('https://')) {
    throw new Error('Cloudinary không trả về đường dẫn secure_url hợp lệ.');
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id || `${params.folder}/${params.publicId}`,
    width: Number(data.width) || 0,
    height: Number(data.height) || 0,
    bytes: Number(data.bytes) || params.blob.size,
  };
}

/**
 * Compresses a comic page to WebP (0.85) in browser and uploads to Cloudinary using Unsigned Upload Preset.
 * Folder/Asset path format: `truyentranh/{story_slug}/{chapter_slug}/trang_{page_number}_{timestamp}`
 */
export async function uploadComicPageToCloudinary(params: {
  source: string | Blob | File;
  storySlug: string;
  chapterSlug: string;
  pageNumber: number;
  quality?: number;
}): Promise<CloudinaryUploadResult> {
  // Preserve already-hosted HTTPS images (e.g., existing Cloudinary links) without re-uploading
  if (
    typeof params.source === 'string' &&
    (params.source.startsWith('https://res.cloudinary.com/') ||
      params.source.startsWith('https://') ||
      params.source.startsWith('http://'))
  ) {
    return {
      secureUrl: params.source,
      publicId: '',
      width: 0,
      height: 0,
      bytes: 0,
    };
  }

  const cleanStorySlug = slugifySegment(params.storySlug, 'bo-truyen');
  const cleanChapterSlug = slugifySegment(params.chapterSlug, 'tap-1');
  const safePageNum = Math.max(1, Math.floor(params.pageNumber || 1));
  const timestamp = Date.now();

  const compressed = await compressImageToWebP(params.source, {
    quality: params.quality ?? 0.85,
    maxDimension: 2200,
  });

  const ext = compressed.mimeType.includes('webp')
    ? 'webp'
    : compressed.mimeType.includes('png')
      ? 'png'
      : 'jpg';

  const folder = `truyentranh/${cleanStorySlug}/${cleanChapterSlug}`;
  const publicId = `trang_${safePageNum}_${timestamp}`;

  const uploaded = await postToCloudinary({
    blob: compressed.blob,
    folder,
    publicId,
    fileName: `${publicId}.${ext}`,
  });

  return {
    ...uploaded,
    width: uploaded.width || compressed.width,
    height: uploaded.height || compressed.height,
  };
}

/**
 * Compresses and uploads a story cover / chapter thumbnail / watermark asset to Cloudinary.
 */
export async function uploadAssetToCloudinary(params: {
  source: string | Blob | File;
  storySlug?: string;
  assetKind: 'cover' | 'thumbnail' | 'watermark' | 'studio';
  quality?: number;
}): Promise<CloudinaryUploadResult> {
  if (
    typeof params.source === 'string' &&
    (params.source.startsWith('https://') ||
      params.source.startsWith('http://') ||
      params.source.startsWith('/assets/'))
  ) {
    return {
      secureUrl: params.source,
      publicId: '',
      width: 0,
      height: 0,
      bytes: 0,
    };
  }

  const cleanStorySlug = slugifySegment(params.storySlug || 'chung', 'chung');
  const timestamp = Date.now();
  const isWatermark = params.assetKind === 'watermark';

  const compressed = await compressImageToWebP(params.source, {
    quality: params.quality ?? 0.85,
    maxDimension: params.assetKind === 'cover' ? 1200 : isWatermark ? 900 : 1800,
    preserveTransparencyPng: isWatermark,
  });

  const ext = compressed.mimeType.includes('png')
    ? 'png'
    : compressed.mimeType.includes('webp')
      ? 'webp'
      : 'jpg';

  const folder = `truyentranh/${cleanStorySlug}/${params.assetKind}`;
  const publicId = `${params.assetKind}_${timestamp}`;

  const uploaded = await postToCloudinary({
    blob: compressed.blob,
    folder,
    publicId,
    fileName: `${publicId}.${ext}`,
  });

  return {
    ...uploaded,
    width: uploaded.width || compressed.width,
    height: uploaded.height || compressed.height,
  };
}
