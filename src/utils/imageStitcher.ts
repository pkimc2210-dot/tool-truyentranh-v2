import type { StitchDirection, StitchSession } from '../types';

export interface StitchLayoutMetrics {
  totalWidth: number;
  totalHeight: number;
  baseX: number;
  baseY: number;
  baseWidth: number;
  baseHeight: number;
  addedX: number;
  addedY: number;
  addedScaledWidth: number;
  addedScaledHeight: number;
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải dữ liệu ảnh để ghép nối.'));
    img.src = src;
  });
}

/**
 * If the base image in Khung 1 currently has a 90/180/270° rotation, bake it upright
 * into a clean dataUrl before opening the Stitch Composer so dimensions & seams match 1:1.
 */
export async function bakeImageWithRotation(
  imageUrl: string,
  rotationDeg: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadHtmlImage(imageUrl);
  const normRot = ((rotationDeg % 360) + 360) % 360;
  if (normRot === 0) {
    return {
      dataUrl: imageUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  }

  const swap = normRot === 90 || normRot === 270;
  const targetW = swap ? img.naturalHeight : img.naturalWidth;
  const targetH = swap ? img.naturalWidth : img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: imageUrl, width: img.naturalWidth, height: img.naturalHeight };
  }

  ctx.translate(targetW / 2, targetH / 2);
  ctx.rotate((normRot * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: targetW,
    height: targetH,
  };
}

/**
 * Automatically matches height (for left/right horizontal spreads) or width (for bottom vertical joins)
 * of piece 2 to piece 1, then applies exact pixel seam nudges (offsetX, offsetY).
 */
export function computeStitchLayout(
  baseWidth: number,
  baseHeight: number,
  addedWidth: number,
  addedHeight: number,
  direction: StitchDirection,
  offsetX: number,
  offsetY: number
): StitchLayoutMetrics {
  const safeBaseW = Math.max(1, Math.round(baseWidth));
  const safeBaseH = Math.max(1, Math.round(baseHeight));
  const safeAddW = Math.max(1, Math.round(addedWidth));
  const safeAddH = Math.max(1, Math.round(addedHeight));

  let addedScaledWidth = safeAddW;
  let addedScaledHeight = safeAddH;

  if (direction === 'left' || direction === 'right') {
    const scale = safeBaseH / safeAddH;
    addedScaledWidth = Math.max(1, Math.round(safeAddW * scale));
    addedScaledHeight = safeBaseH;
  } else {
    const scale = safeBaseW / safeAddW;
    addedScaledWidth = safeBaseW;
    addedScaledHeight = Math.max(1, Math.round(safeAddH * scale));
  }

  let relAddedX = 0;
  let relAddedY = 0;

  if (direction === 'left') {
    relAddedX = -addedScaledWidth + offsetX;
    relAddedY = offsetY;
  } else if (direction === 'right') {
    relAddedX = safeBaseW + offsetX;
    relAddedY = offsetY;
  } else {
    relAddedX = offsetX;
    relAddedY = safeBaseH + offsetY;
  }

  const minX = Math.min(0, relAddedX);
  const minY = Math.min(0, relAddedY);
  const maxX = Math.max(safeBaseW, relAddedX + addedScaledWidth);
  const maxY = Math.max(safeBaseH, relAddedY + addedScaledHeight);

  const totalWidth = Math.max(1, Math.round(maxX - minX));
  const totalHeight = Math.max(1, Math.round(maxY - minY));

  return {
    totalWidth,
    totalHeight,
    baseX: Math.round(-minX),
    baseY: Math.round(-minY),
    baseWidth: safeBaseW,
    baseHeight: safeBaseH,
    addedX: Math.round(relAddedX - minX),
    addedY: Math.round(relAddedY - minY),
    addedScaledWidth,
    addedScaledHeight,
  };
}

/**
 * Renders the final locked stitched image at full native resolution onto an HTML5 Canvas.
 */
export async function renderStitchedImageToDataUrl(
  session: StitchSession
): Promise<{ dataUrl: string; width: number; height: number }> {
  const [baseImg, addedImg] = await Promise.all([
    loadHtmlImage(session.baseImageUrl),
    loadHtmlImage(session.addedImageUrl),
  ]);

  const layout = computeStitchLayout(
    baseImg.naturalWidth || session.baseWidth,
    baseImg.naturalHeight || session.baseHeight,
    addedImg.naturalWidth || session.addedWidth,
    addedImg.naturalHeight || session.addedHeight,
    session.direction,
    session.offsetX,
    session.offsetY
  );

  const canvas = document.createElement('canvas');
  canvas.width = layout.totalWidth;
  canvas.height = layout.totalHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo Canvas ghép ảnh.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // White backing prevents dark hairline artifacts if subtle vertical nudge leaves a 1-2px margin
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, layout.totalWidth, layout.totalHeight);

  ctx.drawImage(
    baseImg,
    layout.baseX,
    layout.baseY,
    layout.baseWidth,
    layout.baseHeight
  );

  ctx.drawImage(
    addedImg,
    layout.addedX,
    layout.addedY,
    layout.addedScaledWidth,
    layout.addedScaledHeight
  );

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: layout.totalWidth,
    height: layout.totalHeight,
  };
}
