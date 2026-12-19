import { dataUrlToBlob, getMediaSrcAsDataUrl } from './mediaStore';

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
}

export interface EncodedImageResult {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
}

export type WebPCompressionResult = EncodedImageResult;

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
    const isRemoteHttp = src.startsWith('https://') || src.startsWith('http://');
    const img = new Image();
    if (isRemoteHttp) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể đọc ảnh nguồn để xuất định dạng PNG.'));
    img.src = src;
  });
}

async function resolveSourceForEncoding(
  source: string | Blob | File
): Promise<{ loadableSrc: string; tempObjectUrl: string | null; originalBlob?: Blob }> {
  if (source instanceof Blob) {
    const tempObjectUrl = URL.createObjectURL(source);
    return { loadableSrc: tempObjectUrl, tempObjectUrl, originalBlob: source };
  }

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
    return { loadableSrc: trimmed, tempObjectUrl: null };
  }

  const resolvedDataUrl = await getMediaSrcAsDataUrl(trimmed);
  if (!resolvedDataUrl) {
    throw new Error('Không thể giải mã ảnh cục bộ để xuất PNG.');
  }
  return { loadableSrc: resolvedDataUrl, tempObjectUrl: null };
}

/**
 * Converts any image source into lossless PNG (`image/png`) while strictly preserving
 * 100% original native pixel dimensions (ZERO resizing, ZERO lossy compression)
 * so dialogue text inside comic bubbles stays razor-sharp when zoomed in.
 */
export async function encodeImageToLosslessPng(
  source: string | Blob | File
): Promise<EncodedImageResult> {
  const { loadableSrc, tempObjectUrl, originalBlob } = await resolveSourceForEncoding(source);

  try {
    const img = await loadImageElement(loadableSrc);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) {
      throw new Error('Kích thước ảnh không hợp lệ.');
    }

    // Fast-path: preserve exact lossless PNG bytes untouched if already PNG
    if (originalBlob && originalBlob.type === 'image/png' && originalBlob.size > 0) {
      return {
        blob: originalBlob,
        width: naturalW,
        height: naturalH,
        mimeType: 'image/png',
      };
    }
    if (loadableSrc.startsWith('data:image/png;')) {
      const pngBlob = await dataUrlToBlob(loadableSrc);
      if (pngBlob.size > 0) {
        return {
          blob: pngBlob,
          width: naturalW,
          height: naturalH,
          mimeType: 'image/png',
        };
      }
    }

    // Re-encode non-PNG sources at exact 1:1 original resolution as lossless image/png
    const canvas = document.createElement('canvas');
    canvas.width = naturalW;
    canvas.height = naturalH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Canvas 2D để xuất ảnh PNG.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, naturalW, naturalH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (!result || result.size === 0) {
          reject(new Error('Không thể xuất ảnh định dạng PNG không nén mất dữ liệu.'));
          return;
        }
        resolve(result);
      }, 'image/png');
    });

    return {
      blob,
      width: naturalW,
      height: naturalH,
      mimeType: 'image/png',
    };
  } finally {
    if (tempObjectUrl) {
      URL.revokeObjectURL(tempObjectUrl);
    }
  }
}

/**
 * Legacy helper retained for compatibility; defaults to lossless PNG at full native resolution.
 */
export async function compressImageToWebP(
  source: string | Blob | File,
  _options?: { quality?: number; maxDimension?: number; preserveTransparencyPng?: boolean }
): Promise<EncodedImageResult> {
  return encodeImageToLosslessPng(source);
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
 * Encodes a comic page as lossless PNG (`image/png`) at 100% original native resolution
 * (no downscaling / no lossy compression) and uploads to Cloudinary using Unsigned Upload Preset.
 * Folder/Asset path format: `truyentranh/{story_slug}/{chapter_slug}/trang_{page_number}_{timestamp}`
 */
export async function uploadComicPageToCloudinary(params: {
  source: string | Blob | File;
  storySlug: string;
  chapterSlug: string;
  pageNumber: number;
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

  const encoded = await encodeImageToLosslessPng(params.source);

  const folder = `truyentranh/${cleanStorySlug}/${cleanChapterSlug}`;
  const publicId = `trang_${safePageNum}_${timestamp}`;

  const uploaded = await postToCloudinary({
    blob: encoded.blob,
    folder,
    publicId,
    fileName: `${publicId}.png`,
  });

  return {
    ...uploaded,
    width: uploaded.width || encoded.width,
    height: uploaded.height || encoded.height,
  };
}

/**
 * Uploads a story cover / chapter thumbnail / watermark / studio asset to Cloudinary
 * as lossless PNG (`image/png`) at 100% original resolution without resizing.
 */
export async function uploadAssetToCloudinary(params: {
  source: string | Blob | File;
  storySlug?: string;
  assetKind: 'cover' | 'thumbnail' | 'watermark' | 'studio';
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

  const encoded = await encodeImageToLosslessPng(params.source);

  const folder = `truyentranh/${cleanStorySlug}/${params.assetKind}`;
  const publicId = `${params.assetKind}_${timestamp}`;

  const uploaded = await postToCloudinary({
    blob: encoded.blob,
    folder,
    publicId,
    fileName: `${publicId}.png`,
  });

  return {
    ...uploaded,
    width: uploaded.width || encoded.width,
    height: uploaded.height || encoded.height,
  };
}
