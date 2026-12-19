import type { DialogueItem, ReadingDirection } from '../types';

export interface OcrPreparedImage {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface SplitOcrPayload {
  isDoubleSpread: boolean;
  fullWidth: number;
  fullHeight: number;
  full?: OcrPreparedImage;
  leftHalf?: OcrPreparedImage;
  rightHalf?: OcrPreparedImage;
}

async function renderRotatedSourceCanvas(
  imageUrl: string,
  rotationDeg: number
): Promise<HTMLCanvasElement> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không thể đọc ảnh nguồn để gửi AI.'));
    el.src = imageUrl;
  });

  const normalizedRot = ((rotationDeg % 360) + 360) % 360;
  const swapAxes = normalizedRot === 90 || normalizedRot === 270;

  const rawW = swapAxes ? img.naturalHeight : img.naturalWidth;
  const rawH = swapAxes ? img.naturalWidth : img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, rawW);
  canvas.height = Math.max(1, rawH);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo bộ xử lý ảnh.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((normalizedRot * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  return canvas;
}

function cropAndCapCanvasRegion(
  sourceCanvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  maxEdge = 2200
): OcrPreparedImage {
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const targetW = Math.max(1, Math.round(sw * scale));
  const targetH = Math.max(1, Math.round(sh * scale));

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;

  const ctx = out.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo bộ cắt ảnh AI.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, targetW, targetH);

  const dataUrl = out.toDataURL('image/jpeg', 0.92);
  const base64 = dataUrl.split(',')[1] || '';

  return {
    base64,
    mimeType: 'image/jpeg',
    width: targetW,
    height: targetH,
  };
}

/**
 * Renders the source image with the user's current 0/90/180/270 rotation baked in,
 * capped to a crisp 2200px max dimension so Gemini OCR reads upright text accurately.
 */
export async function prepareImageForOcr(
  imageUrl: string,
  rotationDeg: number
): Promise<{ base64: string; mimeType: string }> {
  const upright = await renderRotatedSourceCanvas(imageUrl, rotationDeg);
  const prepared = cropAndCapCanvasRegion(upright, 0, 0, upright.width, upright.height, 2200);
  return { base64: prepared.base64, mimeType: prepared.mimeType };
}

/**
 * Detects wide double-spread pages (aspect ratio >= 1.25 or flagged as double spread)
 * and automatically splits them into Left & Right high-res halves for sharp AI OCR scanning.
 */
export async function prepareSmartOcrPayload(
  imageUrl: string,
  rotationDeg: number,
  forceSplitIfWide = false
): Promise<SplitOcrPayload> {
  const upright = await renderRotatedSourceCanvas(imageUrl, rotationDeg);
  const aspectRatio = upright.width / Math.max(1, upright.height);
  const shouldSplit = aspectRatio >= 1.25 || (forceSplitIfWide && aspectRatio >= 1.1);

  if (!shouldSplit) {
    const full = cropAndCapCanvasRegion(upright, 0, 0, upright.width, upright.height, 2200);
    return {
      isDoubleSpread: false,
      fullWidth: upright.width,
      fullHeight: upright.height,
      full,
    };
  }

  const halfW = Math.floor(upright.width / 2);
  const rightW = upright.width - halfW;

  const leftHalf = cropAndCapCanvasRegion(upright, 0, 0, halfW, upright.height, 2200);
  const rightHalf = cropAndCapCanvasRegion(upright, halfW, 0, rightW, upright.height, 2200);

  return {
    isDoubleSpread: true,
    fullWidth: upright.width,
    fullHeight: upright.height,
    leftHalf,
    rightHalf,
  };
}

/**
 * Remaps normalized [ymin, xmin, ymax, xmax] coordinates from a split half back to
 * full-spread 0..1000 coordinates.
 */
export function remapHalfBoxToFullSpread(
  box: [number, number, number, number],
  side: 'left' | 'right'
): [number, number, number, number] {
  const [ymin, xmin, ymax, xmax] = box;
  if (side === 'left') {
    return [
      Math.round(ymin),
      Math.round(xmin * 0.5),
      Math.round(ymax),
      Math.round(xmax * 0.5),
    ];
  }
  return [
    Math.round(ymin),
    Math.round(500 + xmin * 0.5),
    Math.round(ymax),
    Math.round(500 + xmax * 0.5),
  ];
}

/**
 * Sorts comic dialogue bubbles into natural panel reading order:
 * top-to-bottom bands, then right-to-left (Manga) or left-to-right (Manhwa/Comic).
 */
export function sortDialoguesByReadingOrder(
  items: DialogueItem[],
  direction: ReadingDirection
): DialogueItem[] {
  const withBox = items.filter((item) => Boolean(item.box));
  const withoutBox = items.filter((item) => !item.box);

  if (withBox.length <= 1) {
    return items;
  }

  // Group bubbles that overlap vertically into horizontal bands
  const sortedByTop = [...withBox].sort((a, b) => a.box![0] - b.box![0]);
  const bands: DialogueItem[][] = [];

  for (const item of sortedByTop) {
    const [ymin, , ymax] = item.box!;
    const itemCenterY = (ymin + ymax) / 2;

    const existingBand = bands.find((band) => {
      const bandTop = Math.min(...band.map((b) => b.box![0]));
      const bandBottom = Math.max(...band.map((b) => b.box![2]));
      const bandHeight = Math.max(40, bandBottom - bandTop);
      return itemCenterY >= bandTop - 25 && itemCenterY <= bandBottom + bandHeight * 0.25;
    });

    if (existingBand) {
      existingBand.push(item);
    } else {
      bands.push([item]);
    }
  }

  // Sort bands top-to-bottom, and within each band sort horizontally by reading direction
  bands.sort((bandA, bandB) => {
    const avgA = bandA.reduce((acc, i) => acc + i.box![0], 0) / bandA.length;
    const avgB = bandB.reduce((acc, i) => acc + i.box![0], 0) / bandB.length;
    return avgA - avgB;
  });

  const ordered: DialogueItem[] = [];
  for (const band of bands) {
    band.sort((a, b) => {
      const centerXA = (a.box![1] + a.box![3]) / 2;
      const centerXB = (b.box![1] + b.box![3]) / 2;
      return direction === 'rtl' ? centerXB - centerXA : centerXA - centerXB;
    });
    ordered.push(...band);
  }

  return [...ordered, ...withoutBox];
}
