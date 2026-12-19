import type { WatermarkConfig } from '../types';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh Logo.'));
    img.src = src;
  });
}

/**
 * Smart Chroma & Fake-Checkerboard Background Removal on HTML5 Canvas.
 * Turns pure white (#FFFFFF) and light neutral gray fake-checkerboard squares
 * into 100% transparent pixels (alpha = 0), keeping colorful artwork & dark outlines crisp,
 * then auto-trims transparent borders so width scaling (e.g. 35%) matches visible artwork.
 */
export async function processWatermarkLogo(
  rawDataUrl: string,
  removeBackground: boolean,
  tolerance = 36
): Promise<string> {
  const img = await loadImage(rawDataUrl);

  const maxEdge = 1200;
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return rawDataUrl;

  ctx.drawImage(img, 0, 0, w, h);

  if (!removeBackground) {
    return canvas.toDataURL('image/png');
  }

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Thresholds tuned for pure white + fake JPG/PNG gray checkerboard grids (#CCC, #DDD, #EEE, #FFF)
  const whiteFloor = Math.max(175, 255 - tolerance * 1.45);
  const checkerFloor = Math.max(150, 206 - tolerance * 0.9);
  const maxSatForNeutral = Math.min(34, 14 + Math.round(tolerance * 0.35));

  const isBackgroundCandidate = (idx: number): boolean => {
    const a = data[idx + 3];
    if (a < 15) return true;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC - minC;

    // Preserve colored pixels (gold, yellow, red, blue, etc.) and dark ink outlines
    if (sat > maxSatForNeutral) return false;

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    // Pure/near-white or neutral checkerboard light gray
    if (luma >= whiteFloor) return true;
    if (luma >= checkerFloor && sat <= 14) return true;
    return false;
  };

  // Pass 1: Flood-fill from all 4 edges to remove exterior white & fake checkerboard tiles
  const visited = new Uint8Array(w * h);
  const isBg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryEnqueue = (x: number, y: number) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    visited[pos] = 1;
    if (isBackgroundCandidate(pos * 4)) {
      isBg[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x++) {
    tryEnqueue(x, 0);
    tryEnqueue(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    tryEnqueue(0, y);
    tryEnqueue(w - 1, y);
  }

  while (head < tail) {
    const pos = queue[head++];
    const x = pos % w;
    const y = (pos - x) / w;
    if (x > 0) tryEnqueue(x - 1, y);
    if (x < w - 1) tryEnqueue(x + 1, y);
    if (y > 0) tryEnqueue(x, y - 1);
    if (y < h - 1) tryEnqueue(x, y + 1);
  }

  // Pass 2: Also clear enclosed pure-white & neutral checkerboard holes (inside letters like O, A, D)
  // while keeping dark outlines and colored elements untouched.
  for (let pos = 0; pos < w * h; pos++) {
    if (isBg[pos]) continue;
    const idx = pos * 4;
    const a = data[idx + 3];
    if (a < 15) {
      isBg[pos] = 1;
      continue;
    }
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC - minC;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    if (sat <= Math.min(18, maxSatForNeutral) && luma >= Math.max(210, whiteFloor)) {
      isBg[pos] = 1;
    } else if (sat <= 10 && luma >= checkerFloor && luma <= 246) {
      // Neutral gray checkerboard square trapped inside an emblem
      isBg[pos] = 1;
    }
  }

  // Apply alpha = 0 to removed background pixels
  for (let pos = 0; pos < w * h; pos++) {
    if (isBg[pos]) {
      data[pos * 4 + 3] = 0;
    }
  }

  // Pass 3: Soft edge fringe decontamination on pixels bordering transparent background
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const pos = y * w + x;
      if (isBg[pos]) continue;
      const touchesBg =
        isBg[pos - 1] || isBg[pos + 1] || isBg[pos - w] || isBg[pos + w];
      if (!touchesBg) continue;

      const idx = pos * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      if (sat <= 26 && luma > 185) {
        const fade = Math.max(0, Math.min(1, (245 - luma) / 60));
        data[idx + 3] = Math.round(data[idx + 3] * fade);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Pass 4: Auto-trim empty transparent border so 35% page width matches visible logo bounds
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let foundVisible = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 12) {
        foundVisible = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!foundVisible) {
    return canvas.toDataURL('image/png');
  }

  const pad = 2;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(w - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(h - cropY, maxY - minY + 1 + pad * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = cropW;
  trimmed.height = cropH;
  const tctx = trimmed.getContext('2d');
  if (!tctx) return canvas.toDataURL('image/png');

  tctx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return trimmed.toDataURL('image/png');
}

export function getActiveWatermarkSrc(config: WatermarkConfig): string | null {
  if (!config.rawDataUrl) return null;
  if (config.removeBackground && config.processedDataUrl) {
    return config.processedDataUrl;
  }
  return config.rawDataUrl;
}
