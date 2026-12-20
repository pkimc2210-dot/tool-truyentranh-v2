import { Path, Point, util } from 'fabric';
import { DEFAULT_TEXT_STYLE } from '../constants/fonts';
import type { SerializedTextbox, SpeechBubbleVariant } from '../types';

export interface ComicBubble extends Path {
  objectKind: 'bubble';
  bubbleId: string;
  bubbleVariant: SpeechBubbleVariant;
  bubbleWidth: number;
  bubbleHeight: number;
  bubbleFill: string;
  bubbleStroke: string;
  bubbleStrokeWidth: number;
  tailEnabled: boolean;
  /** Tail tip position in unrotated local pixels relative to bubble body center (0, 0) */
  tailTipX: number;
  tailTipY: number;
}

export interface BubbleStyleState {
  bubbleVariant: SpeechBubbleVariant;
  bubbleFill: string;
  bubbleStroke: string;
  bubbleStrokeWidth: number;
  tailEnabled: boolean;
}

export const SPEECH_BUBBLE_PRESETS: Array<{
  variant: SpeechBubbleVariant;
  label: string;
  shortLabel: string;
  description: string;
  defaultTailEnabled: boolean;
}> = [
  {
    variant: 'oval',
    label: 'Bong bóng Tròn / Oval (Thoại thường)',
    shortLabel: 'Oval thoại',
    description: 'Khung thoại oval mềm mại kèm đuôi kéo chỉnh hướng',
    defaultTailEnabled: true,
  },
  {
    variant: 'shout',
    label: 'Bong bóng Răng cưa (Hét / Kịch tính)',
    shortLabel: 'Răng cưa / Hét',
    description: 'Viền tia nhọn nổi bật cho lời hét hoặc suy nghĩ mạnh',
    defaultTailEnabled: true,
  },
  {
    variant: 'thought',
    label: 'Bong bóng Đám mây (Suy nghĩ)',
    shortLabel: 'Đám mây suy nghĩ',
    description: 'Viền mây bồng bềnh kèm chuỗi chấm suy nghĩ kéo hướng',
    defaultTailEnabled: true,
  },
  {
    variant: 'narration',
    label: 'Khung Vuông (Dẫn truyện)',
    shortLabel: 'Khung dẫn truyện',
    description: 'Hộp chữ nhật viền sắc nét cho lời dẫn truyện / chú thích',
    defaultTailEnabled: false,
  },
];

export function isComicBubble(obj: unknown): obj is ComicBubble {
  return Boolean(obj && typeof obj === 'object' && (obj as ComicBubble).objectKind === 'bubble');
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0';
}

function circleSubpath(cx: number, cy: number, r: number): string {
  const safeR = Math.max(2, r);
  return (
    ` M ${fmt(cx - safeR)} ${fmt(cy)}` +
    ` A ${fmt(safeR)} ${fmt(safeR)} 0 1 0 ${fmt(cx + safeR)} ${fmt(cy)}` +
    ` A ${fmt(safeR)} ${fmt(safeR)} 0 1 0 ${fmt(cx - safeR)} ${fmt(cy)} Z`
  );
}

/**
 * Generates a single seamless vector SVG path centered on body origin (0, 0)
 * for oval, jagged shout, thought cloud, and narration speech bubbles with directional tails.
 */
export function buildSpeechBubbleSvgPath(params: {
  variant: SpeechBubbleVariant;
  width: number;
  height: number;
  tailEnabled: boolean;
  tailTipX: number;
  tailTipY: number;
}): string {
  const w = Math.max(56, params.width);
  const h = Math.max(40, params.height);
  const rx = w / 2;
  const ry = h / 2;
  const { variant, tailEnabled, tailTipX, tailTipY } = params;

  const normDist = Math.hypot(tailTipX / Math.max(1, rx), tailTipY / Math.max(1, ry));
  const showTail = tailEnabled && normDist > 1.04;
  const tailAngle = Math.atan2(tailTipY / Math.max(1, ry), tailTipX / Math.max(1, rx));

  if (variant === 'oval') {
    const segments = 64;
    if (!showTail) {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
      }
      return (
        `M ${fmt(pts[0][0])} ${fmt(pts[0][1])} ` +
        pts
          .slice(1)
          .map(([x, y]) => `L ${fmt(x)} ${fmt(y)}`)
          .join(' ') +
        ' Z'
      );
    }

    const halfSpread = 0.16;
    const startAngle = tailAngle + halfSpread;
    const endAngle = tailAngle - halfSpread + Math.PI * 2;
    const steps = 60;

    const pStartX = Math.cos(startAngle) * rx;
    const pStartY = Math.sin(startAngle) * ry;
    const pEndX = Math.cos(endAngle) * rx;
    const pEndY = Math.sin(endAngle) * ry;

    const cmds: string[] = [`M ${fmt(pStartX)} ${fmt(pStartY)}`];
    for (let i = 1; i <= steps; i++) {
      const a = startAngle + ((endAngle - startAngle) * i) / steps;
      cmds.push(`L ${fmt(Math.cos(a) * rx)} ${fmt(Math.sin(a) * ry)}`);
    }

    // Slight graceful curve on the comic tail toward tip
    const midLeftX = (pEndX + tailTipX) * 0.5 + (pEndY - tailTipY) * 0.06;
    const midLeftY = (pEndY + tailTipY) * 0.5 - (pEndX - tailTipX) * 0.06;
    const midRightX = (pStartX + tailTipX) * 0.5 - (pStartY - tailTipY) * 0.04;
    const midRightY = (pStartY + tailTipY) * 0.5 + (pStartX - tailTipX) * 0.04;

    cmds.push(`Q ${fmt(midLeftX)} ${fmt(midLeftY)} ${fmt(tailTipX)} ${fmt(tailTipY)}`);
    cmds.push(`Q ${fmt(midRightX)} ${fmt(midRightY)} ${fmt(pStartX)} ${fmt(pStartY)}`);
    cmds.push('Z');
    return cmds.join(' ');
  }

  if (variant === 'shout') {
    const spikeCount = 20;
    const totalPts = spikeCount * 2;
    const points: Array<{ x: number; y: number; angle: number }> = [];

    for (let i = 0; i < totalPts; i++) {
      const a = (i / totalPts) * Math.PI * 2;
      const isOuter = i % 2 === 0;
      const jitter = isOuter ? 1.07 + ((i * 7) % 3) * 0.03 : 0.85;
      points.push({
        x: Math.cos(a) * rx * jitter,
        y: Math.sin(a) * ry * jitter,
        angle: a,
      });
    }

    if (showTail) {
      // Find the outer spike closest to tailAngle and stretch it cleanly to the draggable tip
      let bestIdx = 0;
      let bestDiff = Infinity;
      const normalizedTarget = ((tailAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      for (let i = 0; i < totalPts; i += 2) {
        let diff = Math.abs(points[i].angle - normalizedTarget);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      points[bestIdx].x = tailTipX;
      points[bestIdx].y = tailTipY;
    }

    return (
      `M ${fmt(points[0].x)} ${fmt(points[0].y)} ` +
      points
        .slice(1)
        .map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`)
        .join(' ') +
      ' Z'
    );
  }

  if (variant === 'thought') {
    const lobes = 14;
    const cmds: string[] = [];
    for (let i = 0; i < lobes; i++) {
      const a0 = (i / lobes) * Math.PI * 2;
      const a1 = ((i + 1) / lobes) * Math.PI * 2;
      const aMid = (a0 + a1) / 2;

      const x0 = Math.cos(a0) * rx * 0.92;
      const y0 = Math.sin(a0) * ry * 0.92;
      const x1 = Math.cos(a1) * rx * 0.92;
      const y1 = Math.sin(a1) * ry * 0.92;
      const cx = Math.cos(aMid) * rx * 1.18;
      const cy = Math.sin(aMid) * ry * 1.18;

      if (i === 0) {
        cmds.push(`M ${fmt(x0)} ${fmt(y0)}`);
      }
      cmds.push(`Q ${fmt(cx)} ${fmt(cy)} ${fmt(x1)} ${fmt(y1)}`);
    }
    cmds.push('Z');

    if (showTail) {
      const edgeX = Math.cos(tailAngle) * rx * 0.98;
      const edgeY = Math.sin(tailAngle) * ry * 0.98;
      const baseR = Math.max(5, Math.min(rx, ry) * 0.14);
      const tStops: Array<{ t: number; scale: number }> = [
        { t: 0.25, scale: 1.0 },
        { t: 0.62, scale: 0.68 },
        { t: 0.95, scale: 0.42 },
      ];
      for (const stop of tStops) {
        const cx = edgeX + (tailTipX - edgeX) * stop.t;
        const cy = edgeY + (tailTipY - edgeY) * stop.t;
        cmds.push(circleSubpath(cx, cy, baseR * stop.scale));
      }
    }

    return cmds.join(' ');
  }

  // 'narration': crisp rectangular box with optional tail attached to nearest edge
  if (!showTail) {
    return `M ${fmt(-rx)} ${fmt(-ry)} L ${fmt(rx)} ${fmt(-ry)} L ${fmt(rx)} ${fmt(ry)} L ${fmt(-rx)} ${fmt(ry)} Z`;
  }

  const tailBaseHalf = Math.min(18, Math.min(rx, ry) * 0.28);
  const absX = Math.abs(tailTipX / Math.max(1, rx));
  const absY = Math.abs(tailTipY / Math.max(1, ry));

  if (absY >= absX) {
    if (tailTipY >= 0) {
      // Bottom edge
      const anchorX = Math.max(-rx + tailBaseHalf + 6, Math.min(rx - tailBaseHalf - 6, tailTipX * 0.55));
      return [
        `M ${fmt(-rx)} ${fmt(-ry)}`,
        `L ${fmt(rx)} ${fmt(-ry)}`,
        `L ${fmt(rx)} ${fmt(ry)}`,
        `L ${fmt(anchorX + tailBaseHalf)} ${fmt(ry)}`,
        `L ${fmt(tailTipX)} ${fmt(tailTipY)}`,
        `L ${fmt(anchorX - tailBaseHalf)} ${fmt(ry)}`,
        `L ${fmt(-rx)} ${fmt(ry)}`,
        'Z',
      ].join(' ');
    }
    // Top edge
    const anchorX = Math.max(-rx + tailBaseHalf + 6, Math.min(rx - tailBaseHalf - 6, tailTipX * 0.55));
    return [
      `M ${fmt(-rx)} ${fmt(-ry)}`,
      `L ${fmt(anchorX - tailBaseHalf)} ${fmt(-ry)}`,
      `L ${fmt(tailTipX)} ${fmt(tailTipY)}`,
      `L ${fmt(anchorX + tailBaseHalf)} ${fmt(-ry)}`,
      `L ${fmt(rx)} ${fmt(-ry)}`,
      `L ${fmt(rx)} ${fmt(ry)}`,
      `L ${fmt(-rx)} ${fmt(ry)}`,
      'Z',
    ].join(' ');
  }

  if (tailTipX >= 0) {
    // Right edge
    const anchorY = Math.max(-ry + tailBaseHalf + 6, Math.min(ry - tailBaseHalf - 6, tailTipY * 0.55));
    return [
      `M ${fmt(-rx)} ${fmt(-ry)}`,
      `L ${fmt(rx)} ${fmt(-ry)}`,
      `L ${fmt(rx)} ${fmt(anchorY - tailBaseHalf)}`,
      `L ${fmt(tailTipX)} ${fmt(tailTipY)}`,
      `L ${fmt(rx)} ${fmt(anchorY + tailBaseHalf)}`,
      `L ${fmt(rx)} ${fmt(ry)}`,
      `L ${fmt(-rx)} ${fmt(ry)}`,
      'Z',
    ].join(' ');
  }

  // Left edge
  const anchorY = Math.max(-ry + tailBaseHalf + 6, Math.min(ry - tailBaseHalf - 6, tailTipY * 0.55));
  return [
    `M ${fmt(-rx)} ${fmt(-ry)}`,
    `L ${fmt(rx)} ${fmt(-ry)}`,
    `L ${fmt(rx)} ${fmt(ry)}`,
    `L ${fmt(-rx)} ${fmt(ry)}`,
    `L ${fmt(-rx)} ${fmt(anchorY + tailBaseHalf)}`,
    `L ${fmt(tailTipX)} ${fmt(tailTipY)}`,
    `L ${fmt(-rx)} ${fmt(anchorY - tailBaseHalf)}`,
    'Z',
  ].join(' ');
}

/**
 * Computes the bubble body's world center (the visual center of the oval/box, ignoring tail asymmetry)
 * so resizing or moving the tail NEVER shifts the bubble body on the canvas!
 */
export function getBubbleBodyCenterWorld(bubble: ComicBubble): Point {
  const offset = bubble.pathOffset || new Point(0, 0);
  const localBodyCenter = new Point(-offset.x, -offset.y);
  return util.transformPoint(localBodyCenter, bubble.calcTransformMatrix());
}

/**
 * Computes the world-space position of the draggable tail tip for a ComicBubble.
 */
export function getBubbleTailTipWorld(bubble: ComicBubble): Point {
  const offset = bubble.pathOffset || new Point(0, 0);
  const localTailTip = new Point(bubble.tailTipX - offset.x, bubble.tailTipY - offset.y);
  return util.transformPoint(localTailTip, bubble.calcTransformMatrix());
}

/**
 * Converts a canvas world-space point into unrotated bubble-local coordinates relative to the body center.
 */
export function worldPointToBubbleLocal(bubble: ComicBubble, worldPt: Point): Point {
  const bodyCenter = getBubbleBodyCenterWorld(bubble);
  const dx = worldPt.x - bodyCenter.x;
  const dy = worldPt.y - bodyCenter.y;
  const rad = -((bubble.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  const sx = Math.abs(bubble.scaleX || 1) || 1;
  const sy = Math.abs(bubble.scaleY || 1) || 1;
  return new Point(rx / sx, ry / sy);
}

export function applyBubbleVisualDefaults(bubble: ComicBubble) {
  bubble.set({
    cornerColor: '#FFFFFF',
    cornerStrokeColor: '#38BDF8',
    borderColor: '#38BDF8',
    cornerStyle: 'circle',
    cornerSize: 9,
    transparentCorners: false,
    padding: 4,
    borderScaleFactor: 1.5,
    strokeLineJoin: 'round',
    strokeLineCap: 'round',
    strokeUniform: true,
    objectCaching: false,
  });
}

/**
 * Creates a fresh Fabric Path representing a Speech Bubble whose body center is placed
 * accurately at (bodyCenterX, bodyCenterY) regardless of tail direction/length.
 */
export function createComicBubbleObject(params: {
  bubbleId?: string;
  variant: SpeechBubbleVariant;
  bodyCenterX: number;
  bodyCenterY: number;
  width: number;
  height: number;
  angle?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  tailEnabled?: boolean;
  tailTipX?: number;
  tailTipY?: number;
}): ComicBubble {
  const w = Math.max(56, params.width);
  const h = Math.max(40, params.height);
  const tailEnabled =
    params.tailEnabled ?? (params.variant !== 'narration');
  const tailTipX = params.tailTipX ?? -w * 0.16;
  const tailTipY = params.tailTipY ?? h * 0.88;
  const fill = params.fill ?? '#FFFFFF';
  const stroke = params.stroke ?? '#111111';
  const strokeWidth = params.strokeWidth ?? 3;

  const pathStr = buildSpeechBubbleSvgPath({
    variant: params.variant,
    width: w,
    height: h,
    tailEnabled,
    tailTipX,
    tailTipY,
  });

  const bubble = new Path(pathStr, {
    originX: 'center',
    originY: 'center',
    fill,
    stroke,
    strokeWidth,
    angle: params.angle || 0,
    strokeLineJoin: 'round',
    strokeLineCap: 'round',
    strokeUniform: true,
    objectCaching: false,
  }) as unknown as ComicBubble;

  bubble.objectKind = 'bubble';
  bubble.bubbleId =
    params.bubbleId || `bubble_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  bubble.bubbleVariant = params.variant;
  bubble.bubbleWidth = w;
  bubble.bubbleHeight = h;
  bubble.bubbleFill = fill;
  bubble.bubbleStroke = stroke;
  bubble.bubbleStrokeWidth = strokeWidth;
  bubble.tailEnabled = tailEnabled;
  bubble.tailTipX = tailTipX;
  bubble.tailTipY = tailTipY;

  // Position Path so the body center (0, 0) in SVG path space aligns exactly with (bodyCenterX, bodyCenterY)
  const rad = ((params.angle || 0) * Math.PI) / 180;
  const ox = bubble.pathOffset?.x || 0;
  const oy = bubble.pathOffset?.y || 0;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pathCenterX = params.bodyCenterX + (ox * cos - oy * sin);
  const pathCenterY = params.bodyCenterY + (ox * sin + oy * cos);

  bubble.set({
    left: pathCenterX,
    top: pathCenterY,
    scaleX: 1,
    scaleY: 1,
  });
  applyBubbleVisualDefaults(bubble);
  bubble.setCoords();

  return bubble;
}

/**
 * Serializes a live ComicBubble into the unified SerializedTextbox array format (objectKind: 'bubble')
 * using exact percentage coordinates relative to pageW x pageH.
 */
export function serializeComicBubble(
  b: ComicBubble,
  pageW: number,
  pageH: number
): SerializedTextbox {
  const safeW = Math.max(1, pageW);
  const safeH = Math.max(1, pageH);
  const bodyCenter = getBubbleBodyCenterWorld(b);
  const sx = Math.abs(b.scaleX ?? 1) || 1;
  const sy = Math.abs(b.scaleY ?? 1) || 1;
  const effW = Math.max(56, (b.bubbleWidth || 200) * sx);
  const effH = Math.max(40, (b.bubbleHeight || 130) * sy);
  const effTailX = (b.tailTipX || 0) * sx;
  const effTailY = (b.tailTipY || 0) * sy;

  return {
    objectKind: 'bubble',
    text: '',
    rawText: '',
    left: Number(bodyCenter.x.toFixed(2)),
    top: Number(bodyCenter.y.toFixed(2)),
    width: Number(effW.toFixed(2)),
    height: Number(effH.toFixed(2)),
    xPercent: Number(((bodyCenter.x / safeW) * 100).toFixed(4)),
    yPercent: Number(((bodyCenter.y / safeH) * 100).toFixed(4)),
    widthPercent: Number(((effW / safeW) * 100).toFixed(4)),
    heightPercent: Number(((effH / safeH) * 100).toFixed(4)),
    angle: Number((b.angle || 0).toFixed(2)),
    fontFamily: DEFAULT_TEXT_STYLE.fontFamily,
    fontSize: DEFAULT_TEXT_STYLE.fontSize,
    lineHeight: DEFAULT_TEXT_STYLE.lineHeight,
    charSpacing: 0,
    fontWeight: 'normal',
    fontStyle: 'normal',
    textAlign: 'center',
    fill: '#000000',
    stroke: null,
    strokeWidth: 0,
    shadow: false,
    isUppercase: false,
    strokeEnabledFlag: false,
    savedStrokeColor: '#FFFFFF',
    savedStrokeWidth: 4,
    bubbleId: b.bubbleId,
    bubbleVariant: b.bubbleVariant,
    bubbleFill: b.bubbleFill,
    bubbleStroke: b.bubbleStroke,
    bubbleStrokeWidth: b.bubbleStrokeWidth,
    tailEnabled: b.tailEnabled,
    tailTipXRatio: Number((effTailX / Math.max(1, effW / 2)).toFixed(4)),
    tailTipYRatio: Number((effTailY / Math.max(1, effH / 2)).toFixed(4)),
  };
}

/**
 * Hydrates a serialized bubble entry back into a crisp vector Fabric Path object.
 */
export function createHydratedComicBubble(
  data: SerializedTextbox,
  pageW: number,
  pageH: number
): ComicBubble {
  const safeW = Math.max(1, pageW);
  const safeH = Math.max(1, pageH);

  const cx =
    typeof data.xPercent === 'number' && Number.isFinite(data.xPercent)
      ? (data.xPercent / 100) * safeW
      : Number.isFinite(data.left)
        ? data.left
        : safeW / 2;

  const cy =
    typeof data.yPercent === 'number' && Number.isFinite(data.yPercent)
      ? (data.yPercent / 100) * safeH
      : Number.isFinite(data.top)
        ? data.top
        : safeH / 2;

  const w =
    typeof data.widthPercent === 'number' && Number.isFinite(data.widthPercent) && data.widthPercent > 0
      ? Math.max(56, (data.widthPercent / 100) * safeW)
      : Math.max(56, Number.isFinite(data.width) ? data.width : 220);

  const h =
    typeof data.heightPercent === 'number' && Number.isFinite(data.heightPercent) && data.heightPercent > 0
      ? Math.max(40, (data.heightPercent / 100) * safeH)
      : Math.max(40, Number.isFinite(data.height || 0) ? (data.height as number) : 140);

  const variant: SpeechBubbleVariant = data.bubbleVariant || 'oval';
  const tailTipX =
    typeof data.tailTipXRatio === 'number' && Number.isFinite(data.tailTipXRatio)
      ? data.tailTipXRatio * (w / 2)
      : -w * 0.16;
  const tailTipY =
    typeof data.tailTipYRatio === 'number' && Number.isFinite(data.tailTipYRatio)
      ? data.tailTipYRatio * (h / 2)
      : h * 0.88;

  return createComicBubbleObject({
    bubbleId: data.bubbleId,
    variant,
    bodyCenterX: cx,
    bodyCenterY: cy,
    width: w,
    height: h,
    angle: data.angle || 0,
    fill: data.bubbleFill ?? '#FFFFFF',
    stroke: data.bubbleStroke ?? '#111111',
    strokeWidth: data.bubbleStrokeWidth ?? 3,
    tailEnabled: data.tailEnabled ?? variant !== 'narration',
    tailTipX,
    tailTipY,
  });
}
