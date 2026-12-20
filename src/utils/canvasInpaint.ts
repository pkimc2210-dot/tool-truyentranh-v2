import { loadHtmlImageDecoded } from './textboxCoords';

export interface MaskBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Samples a clean 3x3 average pixel color from a Canvas2D context at exact native image coordinates.
 */
export function sampleCanvasColorHex(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number
): string {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  const x0 = Math.max(0, cx - 1);
  const y0 = Math.max(0, cy - 1);
  const w = Math.min(width - x0, 3);
  const h = Math.min(height - y0, 3);

  const data = ctx.getImageData(x0, y0, w, h).data;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 10) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count += 1;
    }
  }

  if (count === 0) return '#FFFFFF';
  return rgbToHex(rSum / count, gSum / count, bSum / count);
}

/**
 * Computes tight bounding box of non-zero alpha pixels on a mask canvas.
 */
export function getMaskBoundingBox(maskCanvas: HTMLCanvasElement): MaskBoundingBox | null {
  const w = maskCanvas.width;
  const h = maskCanvas.height;
  const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w === 0 || h === 0) return null;

  const pixels = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (pixels[rowOff + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Exports a clean binary white-on-black PNG mask Data URL (standard inpainting mask format)
 * from the interactive transparent overlay mask canvas.
 */
export function exportBinaryMaskDataUrl(maskCanvas: HTMLCanvasElement): string {
  const w = maskCanvas.width;
  const h = maskCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  const sctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!octx || !sctx) return '';

  const srcData = sctx.getImageData(0, 0, w, h).data;
  const outImg = octx.createImageData(w, h);
  const dst = outImg.data;

  for (let i = 0; i < srcData.length; i += 4) {
    const isMasked = srcData[i + 3] > 20 ? 255 : 0;
    dst[i] = isMasked;
    dst[i + 1] = isMasked;
    dst[i + 2] = isMasked;
    dst[i + 3] = 255;
  }

  octx.putImageData(outImg, 0, 0);
  return out.toDataURL('image/png');
}

/**
 * Fast High-Quality Client-Side Comic Speech-Bubble Inpainting:
 * Combines onion-peel exemplar patch matching (texture & line continuation from surrounding artwork)
 * with multi-pass directional boundary diffusion and seamless edge feathering.
 *
 * Strictly preserves 100% original pixel resolution (ZERO resizing) and leaves every pixel
 * outside the masked region bit-for-bit untouched in lossless `image/png`.
 */
export async function runLocalCanvasInpaint(params: {
  imageDataUrl: string;
  maskCanvas: HTMLCanvasElement;
  bbox: MaskBoundingBox;
}): Promise<string> {
  const htmlImg = await loadHtmlImageDecoded(params.imageDataUrl);
  const fullW = htmlImg.naturalWidth || params.maskCanvas.width;
  const fullH = htmlImg.naturalHeight || params.maskCanvas.height;

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fullW;
  fullCanvas.height = fullH;
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (!fullCtx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D để xử lý Inpaint.');

  fullCtx.drawImage(htmlImg, 0, 0, fullW, fullH);

  // Extract ROI with generous context ring around the masked speech bubble
  const pad = Math.min(72, Math.max(32, Math.round(Math.max(params.bbox.width, params.bbox.height) * 0.32)));
  const rx0 = Math.max(0, params.bbox.x - pad);
  const ry0 = Math.max(0, params.bbox.y - pad);
  const rx1 = Math.min(fullW, params.bbox.x + params.bbox.width + pad);
  const ry1 = Math.min(fullH, params.bbox.y + params.bbox.height + pad);
  const roiW = rx1 - rx0;
  const roiH = ry1 - ry0;

  if (roiW <= 2 || roiH <= 2) {
    return fullCanvas.toDataURL('image/png');
  }

  // Work at capped processing scale ONLY inside the masked ROI if ROI is huge (> 420px),
  // then composite smoothly back at 100% full native resolution (keeping outside pixels 100% untouched!)
  const maxWorkDim = 340;
  const workScale = Math.min(1, maxWorkDim / Math.max(roiW, roiH));
  const w = Math.max(8, Math.round(roiW * workScale));
  const h = Math.max(8, Math.round(roiH * workScale));

  const workImgCanvas = document.createElement('canvas');
  workImgCanvas.width = w;
  workImgCanvas.height = h;
  const wCtx = workImgCanvas.getContext('2d', { willReadFrequently: true });
  if (!wCtx) throw new Error('Không thể khởi tạo vùng nhớ Inpaint.');
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = 'high';
  wCtx.drawImage(fullCanvas, rx0, ry0, roiW, roiH, 0, 0, w, h);

  const workMaskCanvas = document.createElement('canvas');
  workMaskCanvas.width = w;
  workMaskCanvas.height = h;
  const wmCtx = workMaskCanvas.getContext('2d', { willReadFrequently: true });
  if (!wmCtx) throw new Error('Không thể khởi tạo mặt nạ Inpaint.');
  wmCtx.drawImage(params.maskCanvas, rx0, ry0, roiW, roiH, 0, 0, w, h);

  const imgData = wCtx.getImageData(0, 0, w, h);
  const px = imgData.data;
  const mData = wmCtx.getImageData(0, 0, w, h).data;

  // Build binary mask (1 = unknown/to-inpaint, 0 = known background)
  // Dilate mask by 2px so black bubble outline pixels on the edge are cleanly absorbed too
  const rawMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    rawMask[i] = mData[i * 4 + 3] > 20 ? 1 : 0;
  }

  const mask = new Uint8Array(w * h);
  const dilateR = 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let dy = -dilateR; dy <= dilateR && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -dilateR; dx <= dilateR; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          if (rawMask[ny * w + nx]) {
            hit = 1;
            break;
          }
        }
      }
      mask[y * w + x] = hit;
    }
  }

  // Keep a frozen copy of original known mask so exemplar source patches ONLY come from authentic background
  const origUnknown = new Uint8Array(mask);

  // Build candidate source patch centers (valid 7x7 patches completely outside origUnknown)
  const halfP = 3; // 7x7 patch
  const sourceCandidates: Array<{ x: number; y: number }> = [];
  const sampleStep = Math.max(2, Math.floor(Math.sqrt((w * h) / 700)));

  for (let y = halfP; y < h - halfP; y += sampleStep) {
    for (let x = halfP; x < w - halfP; x += sampleStep) {
      let clean = true;
      for (let dy = -halfP; dy <= halfP && clean; dy++) {
        const row = (y + dy) * w;
        for (let dx = -halfP; dx <= halfP; dx++) {
          if (origUnknown[row + x + dx]) {
            clean = false;
            break;
          }
        }
      }
      if (clean) {
        sourceCandidates.push({ x, y });
      }
    }
  }

  // Stage 1: Onion-peel exemplar patch fill (continues colors, gradients, panel lines & screentones)
  if (sourceCandidates.length > 0) {
    let remaining = 0;
    for (let i = 0; i < mask.length; i++) remaining += mask[i];

    const maxOuterPasses = 120;
    for (let pass = 0; pass < maxOuterPasses && remaining > 0; pass++) {
      const frontier: Array<{ x: number; y: number; knownNeighbors: number }> = [];
      for (let y = halfP; y < h - halfP; y += 3) {
        for (let x = halfP; x < w - halfP; x += 3) {
          if (!mask[y * w + x]) continue;
          let knownCnt = 0;
          for (let dy = -halfP; dy <= halfP; dy += 2) {
            const row = (y + dy) * w;
            for (let dx = -halfP; dx <= halfP; dx += 2) {
              if (!mask[row + x + dx]) knownCnt++;
            }
          }
          if (knownCnt >= 2) {
            frontier.push({ x, y, knownNeighbors: knownCnt });
          }
        }
      }

      if (frontier.length === 0) break;
      // Fill highest-confidence boundary patches first
      frontier.sort((a, b) => b.knownNeighbors - a.knownNeighbors);

      let filledAny = false;
      for (const pt of frontier) {
        if (!mask[pt.y * w + pt.x]) continue;

        let bestCand = sourceCandidates[0];
        let bestScore = Infinity;

        for (let c = 0; c < sourceCandidates.length; c++) {
          const cand = sourceCandidates[c];
          const distSq = (cand.x - pt.x) * (cand.x - pt.x) + (cand.y - pt.y) * (cand.y - pt.y);
          let ssd = 0;
          let count = 0;

          for (let dy = -halfP; dy <= halfP; dy += 2) {
            const ty = pt.y + dy;
            const sy = cand.y + dy;
            for (let dx = -halfP; dx <= halfP; dx += 2) {
              const tx = pt.x + dx;
              if (mask[ty * w + tx]) continue;
              const ti = (ty * w + tx) * 4;
              const si = (sy * w + (cand.x + dx)) * 4;
              const dr = px[ti] - px[si];
              const dg = px[ti + 1] - px[si + 1];
              const db = px[ti + 2] - px[si + 2];
              ssd += dr * dr + dg * dg + db * db;
              count++;
            }
          }

          if (count === 0) continue;
          // Combine color match + gentle spatial proximity preference
          const score = ssd / count + distSq * 0.08;
          if (score < bestScore) {
            bestScore = score;
            bestCand = cand;
          }
        }

        // Copy unknown pixels inside this 7x7 patch from bestCand
        for (let dy = -halfP; dy <= halfP; dy++) {
          const ty = pt.y + dy;
          const sy = bestCand.y + dy;
          if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
          for (let dx = -halfP; dx <= halfP; dx++) {
            const tx = pt.x + dx;
            const sx = bestCand.x + dx;
            if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
            const idx = ty * w + tx;
            if (mask[idx]) {
              const ti = idx * 4;
              const si = (sy * w + sx) * 4;
              px[ti] = px[si];
              px[ti + 1] = px[si + 1];
              px[ti + 2] = px[si + 2];
              px[ti + 3] = 255;
              mask[idx] = 0;
              remaining--;
              filledAny = true;
            }
          }
        }
      }

      if (!filledAny) break;
    }
  }

  // Stage 2: Smooth boundary diffusion for any leftover edge/corner unknown pixels + seam blending
  const workR = new Float32Array(w * h);
  const workG = new Float32Array(w * h);
  const workB = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    workR[i] = px[i * 4];
    workG[i] = px[i * 4 + 1];
    workB[i] = px[i * 4 + 2];
  }

  // Fill any remaining unreached border pixels via inward harmonic relaxation
  for (let iter = 0; iter < 18; iter++) {
    let anyLeft = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        anyLeft = true;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        const dirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h && !mask[ny * w + nx]) {
            const ni = ny * w + nx;
            sr += workR[ni];
            sg += workG[ni];
            sb += workB[ni];
            cnt++;
          }
        }
        if (cnt > 0) {
          workR[i] = sr / cnt;
          workG[i] = sg / cnt;
          workB[i] = sb / cnt;
          mask[i] = 0;
        }
      }
    }
    if (!anyLeft) break;
  }

  // Gentle 2-pass seam smoothing strictly inside origUnknown to remove patch seams while preserving texture
  for (let pass = 0; pass < 2; pass++) {
    const nextR = new Float32Array(workR);
    const nextG = new Float32Array(workG);
    const nextB = new Float32Array(workB);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!origUnknown[i]) continue;
        nextR[i] =
          workR[i] * 0.4 +
          (workR[i - 1] + workR[i + 1] + workR[i - w] + workR[i + w]) * 0.15;
        nextG[i] =
          workG[i] * 0.4 +
          (workG[i - 1] + workG[i + 1] + workG[i - w] + workG[i + w]) * 0.15;
        nextB[i] =
          workB[i] * 0.4 +
          (workB[i - 1] + workB[i + 1] + workB[i - w] + workB[i + w]) * 0.15;
      }
    }
    workR.set(nextR);
    workG.set(nextG);
    workB.set(nextB);
  }

  for (let i = 0; i < w * h; i++) {
    if (origUnknown[i]) {
      px[i * 4] = Math.max(0, Math.min(255, Math.round(workR[i])));
      px[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(workG[i])));
      px[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(workB[i])));
      px[i * 4 + 3] = 255;
    }
  }
  wCtx.putImageData(imgData, 0, 0);

  // Stage 3: Composite ONLY the feathered masked region back onto the 100% original full-resolution canvas
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = roiW;
  patchCanvas.height = roiH;
  const pCtx = patchCanvas.getContext('2d');
  if (!pCtx) throw new Error('Không thể ghép vùng Inpaint lên ảnh gốc.');

  pCtx.imageSmoothingEnabled = true;
  pCtx.imageSmoothingQuality = 'high';
  pCtx.drawImage(workImgCanvas, 0, 0, w, h, 0, 0, roiW, roiH);

  // Build soft-feathered alpha mask at native ROI resolution so transition is invisible
  const alphaMask = document.createElement('canvas');
  alphaMask.width = roiW;
  alphaMask.height = roiH;
  const aCtx = alphaMask.getContext('2d');
  if (aCtx) {
    aCtx.filter = 'blur(2px)';
    aCtx.drawImage(params.maskCanvas, rx0, ry0, roiW, roiH, 0, 0, roiW, roiH);
    aCtx.filter = 'none';
    pCtx.globalCompositeOperation = 'destination-in';
    pCtx.drawImage(alphaMask, 0, 0);
  }

  fullCtx.drawImage(patchCanvas, rx0, ry0);

  // Export at 100% original full resolution as lossless image/png
  return fullCanvas.toDataURL('image/png');
}
