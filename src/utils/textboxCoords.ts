import { Point, Shadow, Textbox, util } from 'fabric';
import { DEFAULT_TEXT_STYLE } from '../constants/fonts';
import type { SerializedTextbox } from '../types';

export interface ComicTextbox extends Textbox {
  objectKind?: 'textbox';
  dialogueId?: string;
  bubbleId?: string;
  rawText?: string;
  isUppercase?: boolean;
  strokeEnabledFlag?: boolean;
  savedStrokeColor?: string;
  savedStrokeWidth?: number;
}

/**
 * Loads an image URL and waits for both onload AND image decode()
 * so naturalWidth and naturalHeight are guaranteed ready before hydrating textboxes.
 */
export function loadHtmlImageDecoded(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const trimmed = typeof src === 'string' ? src.trim() : '';
    if (
      !trimmed ||
      trimmed.startsWith('gdrive:') ||
      trimmed.startsWith('fs:') ||
      trimmed.startsWith('idb:')
    ) {
      reject(new Error('Không thể tải ảnh nền màu.'));
      return;
    }

    const isRemoteHttp = trimmed.startsWith('https://') || trimmed.startsWith('http://');

    const finishLoad = (img: HTMLImageElement) => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .catch(() => undefined)
          .finally(() => resolve(img));
      } else {
        resolve(img);
      }
    };

    const img = new Image();
    if (isRemoteHttp) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => finishLoad(img);
    img.onerror = () => {
      if (isRemoteHttp && img.crossOrigin) {
        // Retry once without crossOrigin in case a third-party image host omits CORS headers
        const fallbackImg = new Image();
        fallbackImg.onload = () => finishLoad(fallbackImg);
        fallbackImg.onerror = () => reject(new Error('Không thể tải ảnh nền màu.'));
        fallbackImg.src = trimmed;
        return;
      }
      reject(new Error('Không thể tải ảnh nền màu.'));
    };
    img.src = trimmed;
  });
}

/**
 * Resolves exact pixel coordinates in native image space from a SerializedTextbox,
 * prioritizing normalized percentage coordinates (xPercent, yPercent, widthPercent)
 * so textboxes never drift across resizes, zooms, or page switches.
 */
export function resolveTextboxPixelGeometry(
  data: SerializedTextbox,
  pageW: number,
  pageH: number
): { left: number; top: number; width: number } {
  const safeW = Math.max(1, pageW);
  const safeH = Math.max(1, pageH);

  const left =
    typeof data.xPercent === 'number' && Number.isFinite(data.xPercent)
      ? (data.xPercent / 100) * safeW
      : Number.isFinite(data.left)
        ? data.left
        : safeW / 2;

  const top =
    typeof data.yPercent === 'number' && Number.isFinite(data.yPercent)
      ? (data.yPercent / 100) * safeH
      : Number.isFinite(data.top)
        ? data.top
        : safeH / 2;

  const width =
    typeof data.widthPercent === 'number' &&
    Number.isFinite(data.widthPercent) &&
    data.widthPercent > 0
      ? Math.max(24, (data.widthPercent / 100) * safeW)
      : Math.max(24, Number.isFinite(data.width) ? data.width : 200);

  return { left, top, width };
}

/**
 * Serializes a live Fabric Textbox into both exact world-space pixels AND
 * percentage coordinates relative to the color image's true natural dimensions.
 * Completely independent of canvas viewportTransform (zoom/pan) or screen size.
 */
export function serializeComicTextbox(
  o: ComicTextbox,
  pageW: number,
  pageH: number
): SerializedTextbox {
  const safeW = Math.max(1, pageW);
  const safeH = Math.max(1, pageH);

  const worldCenter = o.group
    ? util.transformPoint(new Point(0, 0), o.calcTransformMatrix())
    : o.getCenterPoint();
  const centerX = Number.isFinite(worldCenter.x) ? worldCenter.x : o.left || 0;
  const centerY = Number.isFinite(worldCenter.y) ? worldCenter.y : o.top || 0;

  const sx = Math.abs(o.scaleX ?? 1) || 1;
  const sy = Math.abs(o.scaleY ?? 1) || 1;
  const uniformScale = (sx + sy) / 2;
  const effectiveWidth = Math.max(24, (o.width || 200) * sx);
  const effectiveHeight = Math.max(12, (o.height || 40) * sy);
  const effectiveFontSize = Math.max(8, (o.fontSize || 24) * uniformScale);

  const xPercent = Number(((centerX / safeW) * 100).toFixed(4));
  const yPercent = Number(((centerY / safeH) * 100).toFixed(4));
  const widthPercent = Number(((effectiveWidth / safeW) * 100).toFixed(4));
  const heightPercent = Number(((effectiveHeight / safeH) * 100).toFixed(4));

  return {
    text: o.text || '',
    left: Number(centerX.toFixed(2)),
    top: Number(centerY.toFixed(2)),
    width: Number(effectiveWidth.toFixed(2)),
    height: Number(effectiveHeight.toFixed(2)),
    xPercent,
    yPercent,
    widthPercent,
    heightPercent,
    angle: Number((o.angle || 0).toFixed(2)),
    fontFamily: o.fontFamily || DEFAULT_TEXT_STYLE.fontFamily,
    fontSize: Number(effectiveFontSize.toFixed(2)),
    lineHeight: Number((o.lineHeight || 1.18).toFixed(2)),
    charSpacing: Math.round(o.charSpacing || 0),
    fontWeight: o.fontWeight === 'bold' || Number(o.fontWeight) >= 600 ? 'bold' : 'normal',
    fontStyle: o.fontStyle === 'italic' ? 'italic' : 'normal',
    textAlign:
      o.textAlign === 'left' || o.textAlign === 'right' || o.textAlign === 'center'
        ? o.textAlign
        : 'center',
    fill: typeof o.fill === 'string' ? o.fill : '#000000',
    stroke: typeof o.stroke === 'string' ? o.stroke : null,
    strokeWidth: Number(o.strokeWidth || 0),
    shadow: Boolean(o.shadow),
    objectKind: 'textbox',
    dialogueId: o.dialogueId,
    bubbleId: o.bubbleId,
    rawText: o.rawText ?? o.text ?? '',
    isUppercase: Boolean(o.isUppercase),
    strokeEnabledFlag: Boolean(o.strokeEnabledFlag),
    savedStrokeColor: o.savedStrokeColor || '#FFFFFF',
    savedStrokeWidth: Number(o.savedStrokeWidth || 4),
  };
}

/**
 * Creates a Fabric Textbox positioned identically in both the interactive editor
 * and offscreen exporter using exact percentage coordinates relative to pageW x pageH.
 */
export function createHydratedComicTextbox(
  data: SerializedTextbox,
  pageW: number,
  pageH: number
): ComicTextbox {
  const { left, top, width } = resolveTextboxPixelGeometry(data, pageW, pageH);

  const tb = new Textbox(data.text || '', {
    left,
    top,
    width,
    angle: data.angle || 0,
    originX: 'center',
    originY: 'center',
    fontFamily: data.fontFamily || DEFAULT_TEXT_STYLE.fontFamily,
    fontSize: data.fontSize || 24,
    lineHeight: data.lineHeight || 1.18,
    charSpacing: data.charSpacing || 0,
    fontWeight: data.fontWeight || 'normal',
    fontStyle: data.fontStyle || 'normal',
    textAlign: data.textAlign || 'center',
    fill: data.fill || '#000000',
    stroke: data.strokeEnabledFlag ? data.stroke : null,
    strokeWidth: data.strokeEnabledFlag ? data.strokeWidth : 0,
    paintFirst: 'stroke',
    strokeLineJoin: 'round',
    strokeLineCap: 'round',
    strokeMiterLimit: 2,
    splitByGrapheme: false,
    objectCaching: false,
    shadow: data.shadow
      ? new Shadow({ color: 'rgba(0,0,0,0.75)', blur: 8, offsetX: 2, offsetY: 3 })
      : null,
  }) as ComicTextbox;

  tb.objectKind = 'textbox';
  tb.dialogueId = data.dialogueId;
  tb.bubbleId = data.bubbleId;
  tb.rawText = data.rawText ?? data.text ?? '';
  tb.isUppercase = Boolean(data.isUppercase);
  tb.strokeEnabledFlag = Boolean(data.strokeEnabledFlag);
  tb.savedStrokeColor = data.savedStrokeColor || '#FFFFFF';
  tb.savedStrokeWidth = data.savedStrokeWidth || 4;

  tb.initDimensions();
  tb.setPositionByOrigin(new Point(left, top), 'center', 'center');
  tb.setCoords();

  return tb;
}
