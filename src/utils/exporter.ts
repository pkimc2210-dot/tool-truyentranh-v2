import { FabricImage, StaticCanvas } from 'fabric';
import JSZip from 'jszip';
import type { ComicPage, WatermarkConfig } from '../types';
import { sanitizeExportPageName } from './pageNaming';
import { createHydratedComicTextbox, loadHtmlImageDecoded } from './textboxCoords';
import { getActiveWatermarkSrc } from './watermark';

export interface PageRenderOptions {
  format?: 'png' | 'jpeg';
  quality?: number;
  includeWatermark: boolean;
  watermarkConfig: WatermarkConfig;
}

/**
 * Generates a lightweight JPEG thumbnail from a rendered full-res Data URL
 * for instant sidebar & gallery grid performance.
 */
export async function createThumbnailFromDataUrl(
  fullDataUrl: string,
  maxWidth = 480
): Promise<string> {
  const img = await loadHtmlImageDecoded(fullDataUrl);
  const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fullDataUrl;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.86);
}

/**
 * Renders any ComicPage offscreen at 100% original native color-page resolution
 * (Color Background + Fabric Textboxes + optional Watermark overlay).
 */
export async function renderComicPageToDataUrl(
  page: ComicPage,
  options: PageRenderOptions
): Promise<string | null> {
  if (!page.colorImageUrl) return null;

  await document.fonts.ready;

  const htmlImg = await loadHtmlImageDecoded(page.colorImageUrl);
  const pageW = htmlImg.naturalWidth || page.colorWidth || 900;
  const pageH = htmlImg.naturalHeight || page.colorHeight || 1280;

  const bgImg = new FabricImage(htmlImg, {
    originX: 'left',
    originY: 'top',
    left: 0,
    top: 0,
    scaleX: 1,
    scaleY: 1,
  });

  const offscreenEl = document.createElement('canvas');
  offscreenEl.width = pageW;
  offscreenEl.height = pageH;

  const staticCanvas = new StaticCanvas(offscreenEl, {
    width: pageW,
    height: pageH,
    backgroundColor: '#FFFFFF',
    enableRetinaScaling: false,
  });

  try {
    staticCanvas.backgroundImage = bgImg;

    for (const data of page.canvasObjects || []) {
      const tb = createHydratedComicTextbox(data, pageW, pageH);
      staticCanvas.add(tb);
    }

    staticCanvas.renderAll();

    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = pageW;
    finalCanvas.height = pageH;
    const ctx = finalCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(offscreenEl, 0, 0, pageW, pageH);

    if (options.includeWatermark) {
      const logoSrc = getActiveWatermarkSrc(options.watermarkConfig);
      if (logoSrc) {
        const logoImg = await loadHtmlImageDecoded(logoSrc);
        const targetLogoW = (options.watermarkConfig.scalePercent / 100) * pageW;
        const aspect = logoImg.naturalHeight / Math.max(1, logoImg.naturalWidth);
        const targetLogoH = targetLogoW * aspect;

        const centerX = (options.watermarkConfig.posXPercent / 100) * pageW;
        const centerY = (options.watermarkConfig.posYPercent / 100) * pageH;

        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, options.watermarkConfig.opacityPercent / 100));
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          logoImg,
          centerX - targetLogoW / 2,
          centerY - targetLogoH / 2,
          targetLogoW,
          targetLogoH
        );
        ctx.restore();
      }
    }

    const fmt = options.format ?? 'png';
    if (fmt === 'jpeg') {
      return finalCanvas.toDataURL('image/jpeg', options.quality ?? 0.96);
    }
    return finalCanvas.toDataURL('image/png');
  } finally {
    staticCanvas.dispose();
  }
}

export function buildSinglePageExportFilename(
  page: ComicPage,
  fallbackIndex: number,
  includeWatermark: boolean,
  ext = 'png'
): string {
  const base = sanitizeExportPageName(page.name, `Trang ${String(fallbackIndex + 1).padStart(3, '0')}`);
  return includeWatermark ? `${base}_logo.${ext}` : `${base}.${ext}`;
}

export function triggerDataUrlDownload(dataUrl: string, fileName: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function sanitizeFileSlug(input: string, fallback = 'comic-project'): string {
  const clean = input
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_');
  return clean || fallback;
}

export async function exportPagesAsZip(
  pages: ComicPage[],
  seriesTitle: string,
  options: {
    includeWatermark: boolean;
    watermarkConfig: WatermarkConfig;
    format?: 'png' | 'jpeg';
    quality?: number;
    onProgress?: (current: number, total: number) => void;
  }
): Promise<number> {
  const exportable = pages
    .map((page, originalIndex) => ({ page, originalIndex }))
    .filter((entry) => Boolean(entry.page.colorImageUrl));

  if (exportable.length === 0) {
    return 0;
  }

  const zip = new JSZip();
  const slug = sanitizeFileSlug(seriesTitle, 'truyen-tranh');
  const fmt = options.format ?? 'png';
  const ext = fmt === 'jpeg' ? 'jpg' : 'png';
  const usedNames = new Set<string>();

  for (let i = 0; i < exportable.length; i++) {
    const { page, originalIndex } = exportable[i];
    options.onProgress?.(i + 1, exportable.length);

    const dataUrl = await renderComicPageToDataUrl(page, {
      format: fmt,
      quality: options.quality ?? 0.96,
      includeWatermark: options.includeWatermark,
      watermarkConfig: options.watermarkConfig,
    });

    if (dataUrl) {
      const base64Data = dataUrl.split(',')[1];
      const base = sanitizeExportPageName(
        page.name,
        `Trang ${String(originalIndex + 1).padStart(3, '0')}`
      );
      const suffix = options.includeWatermark ? '_logo' : '';
      let fileName = `${base}${suffix}.${ext}`;
      let dupCounter = 2;
      while (usedNames.has(fileName.toLowerCase())) {
        fileName = `${base} (${dupCounter++})${suffix}.${ext}`;
      }
      usedNames.add(fileName.toLowerCase());
      zip.file(fileName, base64Data, { base64: true });
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const blobUrl = URL.createObjectURL(blob);
  const zipSuffix = options.includeWatermark ? 'Co_Logo' : 'Khong_Logo';
  triggerDataUrlDownload(blobUrl, `${slug}_${zipSuffix}.zip`);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

  return exportable.length;
}
