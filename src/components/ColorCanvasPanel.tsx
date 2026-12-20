import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ActiveSelection, Canvas, FabricImage, Point, Shadow, Textbox, util } from 'fabric';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  ClipboardPlus,
  Crosshair,
  Eye,
  EyeOff,
  Hand,
  Loader2,
  Lock,
  Maximize2,
  Redo2,
  RefreshCw,
  Save,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BUILTIN_COMIC_FONTS,
  DEFAULT_TEXT_STYLE,
  getDefaultStyleForCategory,
} from '../constants/fonts';
import type {
  ComicPage,
  CustomFontRecord,
  DefaultFontPreference,
  DialogueItem,
  SerializedTextbox,
  SpeechBubbleVariant,
  StitchSession,
  TextStyleState,
  WatermarkConfig,
} from '../types';
import { inpaintImageWithMask } from '../services/inpaintService';
import { sampleCanvasColorHex } from '../utils/canvasInpaint';
import {
  type BubbleStyleState,
  type ComicBubble,
  createComicBubbleObject,
  createHydratedComicBubble,
  getBubbleBodyCenterWorld,
  getBubbleTailTipWorld,
  isComicBubble,
  serializeComicBubble,
  worldPointToBubbleLocal,
} from '../utils/speechBubbles';
import {
  type ComicTextbox,
  createHydratedComicTextbox,
  loadHtmlImageDecoded,
  serializeComicTextbox,
} from '../utils/textboxCoords';
import { getActiveWatermarkSrc } from '../utils/watermark';
import { CanvasImageToolsBar, type CanvasToolMode } from './CanvasImageToolsBar';
import { ImageStitchOverlay } from './ImageStitchOverlay';
import { TextFormattingToolbar } from './TextFormattingToolbar';

export interface ColorCanvasHandle {
  pushDialogue: (item: DialogueItem, forceNew?: boolean) => void;
  pushAllDialogues: (items: DialogueItem[]) => void;
  syncDialogueTextFromEditor: (dialogueId: string, newText: string) => void;
  selectByDialogueId: (dialogueId: string) => void;
  getSerializedObjects: () => SerializedTextbox[] | null;
  /** Commits any in-progress canvas text editing and returns exact percentage-serialized objects (or null if mid-hydration) */
  flushCanvasState: () => SerializedTextbox[] | null;
}

interface ColorCanvasPanelProps {
  page: ComicPage;
  isFocused: boolean;
  onFocusPanel: () => void;
  onLoadColorImage: (dataUrl: string, fileName: string, width: number, height: number) => void;
  onClearColorImage: () => void;
  onPasteButtonClick: () => void;
  onCanvasObjectsChange: (objects: SerializedTextbox[]) => void;
  customFonts: CustomFontRecord[];
  defaultFontPref: DefaultFontPreference;
  onUpdateDefaultFontPref: (pref: DefaultFontPreference, announceText?: string) => void;
  onUploadFont: (file: File) => Promise<void>;
  onDeleteCustomFont: (id: string) => void;
  onSelectDialogueFromCanvas: (dialogueId: string | null) => void;
  onCanvasTextEdited: (dialogueId: string, newText: string) => void;
  onDialoguePresenceChange: (presentDialogueIds: Set<string>) => void;
  watermarkConfig: WatermarkConfig;
  onOpenWatermarkModal: () => void;
  onSaveCompleteAndNext: () => void;
  isSavingPage: boolean;
  doubleSpreadPreviewLabel?: string;
  stitchSession: StitchSession | null;
  isCommittingStitch: boolean;
  onUpdateStitchSession: (updater: (prev: StitchSession) => StitchSession) => void;
  onCommitStitch: () => void;
  onReplaceStitchInstead: () => void;
  onCancelStitch: () => void;
}

const DEFAULT_PAGE_W = 900;
const DEFAULT_PAGE_H = 1280;

function extractStyleFromTextbox(tb: ComicTextbox): TextStyleState {
  const strokeWidth = typeof tb.strokeWidth === 'number' && tb.strokeWidth > 0 ? tb.strokeWidth : 0;
  const hasStroke = Boolean(tb.strokeEnabledFlag ?? (tb.stroke && strokeWidth > 0));
  return {
    fontFamily: tb.fontFamily || DEFAULT_TEXT_STYLE.fontFamily,
    fontSize: Math.round(tb.fontSize || DEFAULT_TEXT_STYLE.fontSize),
    lineHeight: Number((tb.lineHeight || DEFAULT_TEXT_STYLE.lineHeight).toFixed(2)),
    charSpacing: Math.round(tb.charSpacing || 0),
    fontWeight: tb.fontWeight === 'bold' || Number(tb.fontWeight) >= 600 ? 'bold' : 'normal',
    fontStyle: tb.fontStyle === 'italic' ? 'italic' : 'normal',
    uppercase: Boolean(tb.isUppercase),
    textAlign:
      tb.textAlign === 'left' || tb.textAlign === 'right' || tb.textAlign === 'center'
        ? tb.textAlign
        : 'center',
    fill: typeof tb.fill === 'string' ? tb.fill : '#000000',
    strokeEnabled: hasStroke,
    strokeColor:
      typeof tb.stroke === 'string' && tb.stroke
        ? tb.stroke
        : tb.savedStrokeColor || '#FFFFFF',
    strokeWidth: hasStroke ? strokeWidth : tb.savedStrokeWidth || 4,
    shadowEnabled: Boolean(tb.shadow),
  };
}

function applyTextboxVisualDefaults(tb: ComicTextbox) {
  tb.set({
    cornerColor: '#FFFFFF',
    cornerStrokeColor: '#F59E0B',
    borderColor: '#F59E0B',
    cornerStyle: 'circle',
    cornerSize: 9,
    transparentCorners: false,
    padding: 6,
    borderScaleFactor: 1.5,
    paintFirst: 'stroke',
    strokeLineJoin: 'round',
    strokeLineCap: 'round',
    strokeMiterLimit: 2,
    editable: true,
    splitByGrapheme: false,
    objectCaching: false,
  });
}

type CanvasLayerObject = ComicTextbox | ComicBubble;

function extractBubbleStyle(b: ComicBubble): BubbleStyleState {
  return {
    bubbleVariant: b.bubbleVariant || 'oval',
    bubbleFill: b.bubbleFill || '#FFFFFF',
    bubbleStroke: b.bubbleStroke || '#111111',
    bubbleStrokeWidth: typeof b.bubbleStrokeWidth === 'number' ? b.bubbleStrokeWidth : 3,
    tailEnabled: Boolean(b.tailEnabled),
  };
}

function serializeCanvasObject(
  o: CanvasLayerObject,
  pageW: number,
  pageH: number
): SerializedTextbox {
  if (isComicBubble(o)) {
    return serializeComicBubble(o, pageW, pageH);
  }
  return serializeComicTextbox(o, pageW, pageH);
}

function hydrateCanvasObject(
  data: SerializedTextbox,
  pageW: number,
  pageH: number
): CanvasLayerObject {
  if (data.objectKind === 'bubble') {
    return createHydratedComicBubble(data, pageW, pageH);
  }
  const tb = createHydratedComicTextbox(data, pageW, pageH);
  applyTextboxVisualDefaults(tb);
  return tb;
}

export const ColorCanvasPanel = forwardRef<ColorCanvasHandle, ColorCanvasPanelProps>(
  function ColorCanvasPanel(
    {
      page,
      isFocused,
      onFocusPanel,
      onLoadColorImage,
      onClearColorImage,
      onPasteButtonClick,
      onCanvasObjectsChange,
      customFonts,
      defaultFontPref,
      onUpdateDefaultFontPref,
      onUploadFont,
      onDeleteCustomFont,
      onSelectDialogueFromCanvas,
      onCanvasTextEdited,
      onDialoguePresenceChange,
      watermarkConfig,
      onOpenWatermarkModal,
      onSaveCompleteAndNext,
      isSavingPage,
      doubleSpreadPreviewLabel,
      stitchSession,
      isCommittingStitch,
      onUpdateStitchSession,
      onCommitStitch,
      onReplaceStitchInstead,
      onCancelStitch,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasElRef = useRef<HTMLCanvasElement>(null);
    const fabricRef = useRef<Canvas | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const hasActiveStitchRef = useRef(false);
    hasActiveStitchRef.current = Boolean(stitchSession);

    const pageSizeRef = useRef<{ width: number; height: number }>({
      width: page.colorWidth || DEFAULT_PAGE_W,
      height: page.colorHeight || DEFAULT_PAGE_H,
    });
    const panModeRef = useRef(false);
    const spaceHeldRef = useRef(false);
    const isPanningViewportRef = useRef(false);
    const panPointerIdRef = useRef<number | null>(null);
    const panLastClientRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const isHydratingPageRef = useRef(false);
    const skipNextAutoFitRef = useRef(false);

    // Undo / Redo per page (layers: textboxes & bubbles)
    const historyRef = useRef<SerializedTextbox[][]>([[]]);
    const historyIndexRef = useRef<number>(0);

    // Image edit undo stack per page (for brush erase & inpaint)
    const imageUndoStackRef = useRef<Array<{ dataUrl: string; width: number; height: number }>>([]);

    // Paired bubble drag tracking & tail handle drag state
    const bubbleLastCenterRef = useRef<{ bubbleId: string; x: number; y: number } | null>(null);
    const isDraggingTailRef = useRef(false);

    // Interactive image-editing tool refs (overlay canvas, full-res work image, full-res inpaint mask)
    const toolOverlayCanvasRef = useRef<HTMLCanvasElement>(null);
    const workImageCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const workImageLoadedUrlRef = useRef<string | null>(null);
    const inpaintMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingToolRef = useRef(false);
    const activeDrawPointerIdRef = useRef<number | null>(null);
    const lastImagePointRef = useRef<{ x: number; y: number } | null>(null);
    const lassoPointsRef = useRef<Array<{ x: number; y: number }>>([]);
    const hoverScreenPosRef = useRef<{ x: number; y: number } | null>(null);
    const eyedropperHoverHexRef = useRef<string | null>(null);

    // Live refs for callbacks & default font pref
    const defaultFontPrefRef = useRef(defaultFontPref);
    defaultFontPrefRef.current = defaultFontPref;
    const customFontsRef = useRef(customFonts);
    customFontsRef.current = customFonts;
    const onCanvasObjectsChangeRef = useRef(onCanvasObjectsChange);
    onCanvasObjectsChangeRef.current = onCanvasObjectsChange;
    const onSelectDialogueFromCanvasRef = useRef(onSelectDialogueFromCanvas);
    onSelectDialogueFromCanvasRef.current = onSelectDialogueFromCanvas;
    const onCanvasTextEditedRef = useRef(onCanvasTextEdited);
    onCanvasTextEditedRef.current = onCanvasTextEdited;
    const onDialoguePresenceChangeRef = useRef(onDialoguePresenceChange);
    onDialoguePresenceChangeRef.current = onDialoguePresenceChange;
    const onLoadColorImageRef = useRef(onLoadColorImage);
    onLoadColorImageRef.current = onLoadColorImage;
    const pageColorImageUrlRef = useRef(page.colorImageUrl);
    pageColorImageUrlRef.current = page.colorImageUrl;
    const pageColorFileNameRef = useRef(page.colorFileName);
    pageColorFileNameRef.current = page.colorFileName;

    const [zoomPct, setZoomPct] = useState(100);
    const [viewportRect, setViewportRect] = useState<{
      left: number;
      top: number;
      width: number;
      height: number;
    }>({ left: 0, top: 0, width: 0, height: 0 });

    const [hasSelection, setHasSelection] = useState(false);
    const [activeStyle, setActiveStyle] = useState<TextStyleState>(defaultFontPref);
    const [selectedBubbleStyle, setSelectedBubbleStyle] = useState<BubbleStyleState | null>(null);
    const [tailHandlePos, setTailHandlePos] = useState<{ x: number; y: number } | null>(null);

    // Interactive image tools state
    const [toolMode, setToolMode] = useState<CanvasToolMode>('select');
    const toolModeRef = useRef<CanvasToolMode>('select');
    toolModeRef.current = toolMode;
    const [eraseBrushSize, setEraseBrushSize] = useState(26);
    const eraseBrushSizeRef = useRef(26);
    eraseBrushSizeRef.current = eraseBrushSize;
    const [eraseBrushColor, setEraseBrushColor] = useState('#FFFFFF');
    const eraseBrushColorRef = useRef('#FFFFFF');
    eraseBrushColorRef.current = eraseBrushColor;
    const [inpaintBrushSize, setInpaintBrushSize] = useState(38);
    const inpaintBrushSizeRef = useRef(38);
    inpaintBrushSizeRef.current = inpaintBrushSize;
    const [hasInpaintMask, setHasInpaintMask] = useState(false);
    const [isInpainting, setIsInpainting] = useState(false);
    const [inpaintError, setInpaintError] = useState<string | null>(null);
    const [imageUndoCount, setImageUndoCount] = useState(0);

    const [panMode, setPanMode] = useState(false);
    const [isSpaceHeld, setIsSpaceHeld] = useState(false);
    const [isActivelyPanning, setIsActivelyPanning] = useState(false);
    const [showWatermarkPreview, setShowWatermarkPreview] = useState(false);
    const [isFileDragOver, setIsFileDragOver] = useState(false);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);
    const [layerCount, setLayerCount] = useState(0);
    const [justPinnedLabel, setJustPinnedLabel] = useState<string | null>(null);
    const pinnedTimerRef = useRef<number | null>(null);

    const resolveFontDisplayName = useCallback((family: string): string => {
      const custom = customFontsRef.current.find((f) => f.family === family);
      if (custom) return custom.name;
      const builtin = BUILTIN_COMIC_FONTS.find((f) => f.family === family);
      if (builtin) return builtin.name;
      return family;
    }, []);

    const flashPinnedStatus = useCallback((label: string) => {
      setJustPinnedLabel(label);
      if (pinnedTimerRef.current) window.clearTimeout(pinnedTimerRef.current);
      pinnedTimerRef.current = window.setTimeout(() => {
        setJustPinnedLabel(null);
      }, 2600);
    }, []);

    const syncTailHandleOverlay = useCallback(() => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (
        !canvas ||
        !active ||
        !isComicBubble(active) ||
        !active.tailEnabled ||
        toolModeRef.current !== 'select' ||
        panModeRef.current
      ) {
        setTailHandlePos(null);
        return;
      }
      const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
      const worldTip = getBubbleTailTipWorld(active);
      const screenTip = util.transformPoint(worldTip, vpt);
      setTailHandlePos({ x: screenTip.x, y: screenTip.y });
    }, []);

    const redrawToolOverlay = useCallback(() => {
      const overlayEl = toolOverlayCanvasRef.current;
      const container = containerRef.current;
      const canvas = fabricRef.current;
      if (!overlayEl || !container || !canvas) return;

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(cw * dpr);
      const targetH = Math.round(ch * dpr);
      if (overlayEl.width !== targetW || overlayEl.height !== targetH) {
        overlayEl.width = targetW;
        overlayEl.height = targetH;
      }

      const ctx = overlayEl.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const mode = toolModeRef.current;
      if (mode === 'select') return;

      const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
      const zoom = vpt[0] || 1;

      ctx.save();
      ctx.transform(vpt[0], vpt[1], vpt[2], vpt[3], vpt[4], vpt[5]);

      // Live stroke preview during active erase-brush drag
      if (mode === 'erase-brush' && isDrawingToolRef.current && workImageCanvasRef.current) {
        ctx.drawImage(workImageCanvasRef.current, 0, 0);
      }

      // Translucent pink mask overlay for inpaint tools
      if (
        (mode === 'inpaint-brush' || mode === 'inpaint-lasso') &&
        inpaintMaskCanvasRef.current
      ) {
        ctx.save();
        ctx.globalAlpha = 0.48;
        ctx.drawImage(inpaintMaskCanvasRef.current, 0, 0);
        ctx.restore();
      }

      // Live freehand lasso polygon while dragging
      if (mode === 'inpaint-lasso' && lassoPointsRef.current.length > 1) {
        const pts = lassoPointsRef.current;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(236, 72, 153, 0.28)';
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, 2 / zoom);
        ctx.strokeStyle = '#F472B6';
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();

      // Screen-space cursor preview (brush circle or eyedropper swatch)
      const hover = hoverScreenPosRef.current;
      if (hover && !panModeRef.current && !spaceHeldRef.current) {
        if (mode === 'erase-brush' || mode === 'inpaint-brush') {
          const brushImgSize =
            mode === 'erase-brush' ? eraseBrushSizeRef.current : inpaintBrushSizeRef.current;
          const radius = Math.max(3, (brushImgSize * zoom) / 2);
          ctx.save();
          ctx.beginPath();
          ctx.arc(hover.x, hover.y, radius, 0, Math.PI * 2);
          ctx.fillStyle =
            mode === 'erase-brush' ? 'rgba(255,255,255,0.18)' : 'rgba(236,72,153,0.22)';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = mode === 'erase-brush' ? '#F59E0B' : '#F472B6';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(hover.x, hover.y, Math.max(1.5, radius - 1), 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(0,0,0,0.65)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        } else if (mode === 'eyedropper') {
          const sampled = eyedropperHoverHexRef.current || eraseBrushColorRef.current;
          ctx.save();
          ctx.beginPath();
          ctx.arc(hover.x, hover.y, 12, 0, Math.PI * 2);
          ctx.lineWidth = 4;
          ctx.strokeStyle = sampled;
          ctx.stroke();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
          ctx.restore();
        }
      }
    }, []);

    const updateViewportOverlayRect = useCallback(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
      const zoom = vpt[0] || 1;
      const { width: pw, height: ph } = pageSizeRef.current;
      setViewportRect({
        left: vpt[4],
        top: vpt[5],
        width: pw * zoom,
        height: ph * zoom,
      });
      setZoomPct(Math.round(zoom * 100));
      syncTailHandleOverlay();
      redrawToolOverlay();
    }, [redrawToolOverlay, syncTailHandleOverlay]);

    const getSerializedFromCanvas = useCallback((): SerializedTextbox[] | null => {
      const canvas = fabricRef.current;
      if (!canvas || isHydratingPageRef.current) return null;
      const { width: pw, height: ph } = pageSizeRef.current;
      return (canvas.getObjects() as CanvasLayerObject[]).map((o) =>
        serializeCanvasObject(o, pw, ph)
      );
    }, []);

    const notifyObjectsAndPresence = useCallback(
      (recordHistory: boolean) => {
        if (isHydratingPageRef.current) return;
        const serialized = getSerializedFromCanvas();
        if (!serialized) return;
        setLayerCount(serialized.length);

        const ids = new Set<string>();
        for (const item of serialized) {
          if (item.dialogueId) ids.add(item.dialogueId);
        }
        onDialoguePresenceChangeRef.current(ids);
        onCanvasObjectsChangeRef.current(serialized);

        if (recordHistory) {
          const prevKey = JSON.stringify(historyRef.current[historyIndexRef.current] ?? []);
          const nextKey = JSON.stringify(serialized);
          if (prevKey !== nextKey) {
            const trimmed = historyRef.current.slice(0, historyIndexRef.current + 1);
            trimmed.push(serialized);
            if (trimmed.length > 35) trimmed.shift();
            historyRef.current = trimmed;
            historyIndexRef.current = trimmed.length - 1;
            setCanUndo(historyIndexRef.current > 0);
            setCanRedo(false);
          }
        }
      },
      [getSerializedFromCanvas]
    );

    const restoreObjectsToCanvas = useCallback((items: SerializedTextbox[]) => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      isHydratingPageRef.current = true;
      try {
        const existing = [...canvas.getObjects()];
        existing.forEach((o) => canvas.remove(o));

        const { width: pw, height: ph } = pageSizeRef.current;
        for (const data of items) {
          const obj = hydrateCanvasObject(data, pw, ph);
          if (panModeRef.current || toolModeRef.current !== 'select') {
            obj.selectable = false;
            obj.evented = false;
          }
          canvas.add(obj);
        }

        canvas.discardActiveObject();
        canvas.requestRenderAll();
        setHasSelection(false);
        setSelectedBubbleStyle(null);
        setTailHandlePos(null);
        setLayerCount(items.length);
        onSelectDialogueFromCanvasRef.current(null);

        const ids = new Set<string>();
        for (const item of items) {
          if (item.dialogueId) ids.add(item.dialogueId);
        }
        onDialoguePresenceChangeRef.current(ids);
      } finally {
        isHydratingPageRef.current = false;
      }
    }, []);

    const handleUndo = useCallback(() => {
      if (historyIndexRef.current <= 0) return;
      historyIndexRef.current -= 1;
      const snap = historyRef.current[historyIndexRef.current] || [];
      restoreObjectsToCanvas(snap);
      onCanvasObjectsChangeRef.current(snap);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }, [restoreObjectsToCanvas]);

    const handleRedo = useCallback(() => {
      if (historyIndexRef.current >= historyRef.current.length - 1) return;
      historyIndexRef.current += 1;
      const snap = historyRef.current[historyIndexRef.current] || [];
      restoreObjectsToCanvas(snap);
      onCanvasObjectsChangeRef.current(snap);
      setCanUndo(historyIndexRef.current > 0);
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }, [restoreObjectsToCanvas]);

    const fitCanvasToViewport = useCallback(() => {
      const canvas = fabricRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      if (canvas.getWidth() !== cw || canvas.getHeight() !== ch) {
        canvas.setDimensions({ width: cw, height: ch });
      }

      const { width: pw, height: ph } = pageSizeRef.current;
      const pad = 34;
      const zoom = Math.max(0.1, Math.min((cw - pad) / pw, (ch - pad) / ph, 1.5));
      const offsetX = (cw - pw * zoom) / 2;
      const offsetY = (ch - ph * zoom) / 2;

      canvas.setViewportTransform([zoom, 0, 0, zoom, offsetX, offsetY]);
      canvas.forEachObject((o) => o.setCoords());
      canvas.renderAll();
      updateViewportOverlayRect();
    }, [updateViewportOverlayRect]);

    const centerCurrentZoomViewport = useCallback(() => {
      const canvas = fabricRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      if (canvas.getWidth() !== cw || canvas.getHeight() !== ch) {
        canvas.setDimensions({ width: cw, height: ch });
      }

      const zoom = canvas.getZoom() || 1;
      const { width: pw, height: ph } = pageSizeRef.current;
      const offsetX = (cw - pw * zoom) / 2;
      const offsetY = (ch - ph * zoom) / 2;

      canvas.setViewportTransform([zoom, 0, 0, zoom, offsetX, offsetY]);
      canvas.forEachObject((o) => o.setCoords());
      canvas.renderAll();
      updateViewportOverlayRect();
    }, [updateViewportOverlayRect]);

    // Initialize Fabric Canvas once
    useEffect(() => {
      const canvasEl = canvasElRef.current;
      const container = containerRef.current;
      if (!canvasEl || !container) return;

      const canvas = new Canvas(canvasEl, {
        width: container.clientWidth || 500,
        height: container.clientHeight || 600,
        backgroundColor: 'transparent',
        enableRetinaScaling: true,
        preserveObjectStacking: true,
        selection: true,
        fireRightClick: true,
        fireMiddleClick: true,
        stopContextMenu: true,
      });

      fabricRef.current = canvas;

      const handleSelection = () => {
        const active = canvas.getActiveObject();
        bubbleLastCenterRef.current = null;
        if (active && active instanceof Textbox) {
          const tb = active as ComicTextbox;
          setHasSelection(true);
          setSelectedBubbleStyle(null);
          setTailHandlePos(null);
          setActiveStyle(extractStyleFromTextbox(tb));
          onSelectDialogueFromCanvasRef.current(tb.dialogueId ?? null);
        } else if (active && isComicBubble(active)) {
          setHasSelection(false);
          setSelectedBubbleStyle(extractBubbleStyle(active));
          const paired = canvas
            .getObjects()
            .find(
              (o): o is ComicTextbox =>
                o instanceof Textbox && (o as ComicTextbox).bubbleId === active.bubbleId
            );
          if (paired) {
            setActiveStyle(extractStyleFromTextbox(paired));
          }
          onSelectDialogueFromCanvasRef.current(null);
          syncTailHandleOverlay();
        } else {
          setHasSelection(false);
          setSelectedBubbleStyle(null);
          setTailHandlePos(null);
          onSelectDialogueFromCanvasRef.current(null);
        }
      };

      canvas.on('selection:created', handleSelection);
      canvas.on('selection:updated', handleSelection);
      canvas.on('selection:cleared', () => {
        bubbleLastCenterRef.current = null;
        setHasSelection(false);
        setSelectedBubbleStyle(null);
        setTailHandlePos(null);
        onSelectDialogueFromCanvasRef.current(null);
      });

      canvas.on('object:moving', (e) => {
        const target = e.target;
        if (target && isComicBubble(target)) {
          const curCenter = getBubbleBodyCenterWorld(target);
          const prev = bubbleLastCenterRef.current;
          if (prev && prev.bubbleId === target.bubbleId) {
            const dx = curCenter.x - prev.x;
            const dy = curCenter.y - prev.y;
            if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
              for (const obj of canvas.getObjects()) {
                if (obj instanceof Textbox && (obj as ComicTextbox).bubbleId === target.bubbleId) {
                  obj.set({
                    left: (obj.left || 0) + dx,
                    top: (obj.top || 0) + dy,
                  });
                  obj.setCoords();
                }
              }
            }
          }
          bubbleLastCenterRef.current = {
            bubbleId: target.bubbleId,
            x: curCenter.x,
            y: curCenter.y,
          };
          syncTailHandleOverlay();
        }
      });

      canvas.on('object:scaling', (e) => {
        if (e.target && isComicBubble(e.target)) {
          syncTailHandleOverlay();
        }
      });

      canvas.on('object:rotating', (e) => {
        if (e.target && isComicBubble(e.target)) {
          syncTailHandleOverlay();
        }
      });

      canvas.on('mouse:up', () => {
        bubbleLastCenterRef.current = null;
      });

      // Double-click any speech bubble to immediately edit (or create) its paired text inline!
      canvas.on('mouse:dblclick', (opt) => {
        if (toolModeRef.current !== 'select' || panModeRef.current) return;
        const target = opt.target;
        if (!target || !isComicBubble(target)) return;

        let paired = canvas
          .getObjects()
          .find(
            (o): o is ComicTextbox =>
              o instanceof Textbox && (o as ComicTextbox).bubbleId === target.bubbleId
          );

        if (!paired) {
          const bodyCenter = getBubbleBodyCenterWorld(target);
          const pref = defaultFontPrefRef.current;
          const initialText = pref.uppercase
            ? 'Nhập lời thoại...'.toLocaleUpperCase('vi-VN')
            : 'Nhập lời thoại...';

          paired = new Textbox(initialText, {
            left: bodyCenter.x,
            top: bodyCenter.y,
            width: Math.max(90, Math.round(target.bubbleWidth * 0.72)),
            originX: 'center',
            originY: 'center',
            fontFamily: pref.fontFamily,
            fontSize: pref.hasUserCustomized
              ? pref.fontSize
              : Math.max(16, Math.round(pageSizeRef.current.width * 0.023)),
            lineHeight: pref.lineHeight,
            charSpacing: pref.charSpacing,
            fontWeight: pref.fontWeight,
            fontStyle: pref.fontStyle,
            textAlign: 'center',
            fill: pref.fill,
            stroke: pref.strokeEnabled ? pref.strokeColor : null,
            strokeWidth: pref.strokeEnabled ? pref.strokeWidth : 0,
            shadow: pref.shadowEnabled
              ? new Shadow({ color: 'rgba(0,0,0,0.75)', blur: 8, offsetX: 2, offsetY: 3 })
              : null,
          }) as ComicTextbox;

          paired.objectKind = 'textbox';
          paired.bubbleId = target.bubbleId;
          paired.rawText = 'Nhập lời thoại...';
          paired.isUppercase = pref.uppercase;
          paired.strokeEnabledFlag = pref.strokeEnabled;
          paired.savedStrokeColor = pref.strokeColor;
          paired.savedStrokeWidth = pref.strokeWidth;
          applyTextboxVisualDefaults(paired);
          canvas.add(paired);
        }

        canvas.setActiveObject(paired);
        setHasSelection(true);
        setSelectedBubbleStyle(null);
        setTailHandlePos(null);
        setActiveStyle(extractStyleFromTextbox(paired));
        paired.enterEditing();
        paired.selectAll();
        canvas.requestRenderAll();
      });

      canvas.on('object:modified', (e) => {
        bubbleLastCenterRef.current = null;
        const target = e.target;
        if (target && target instanceof Textbox) {
          const tb = target as ComicTextbox;
          const sx = tb.scaleX ?? 1;
          const sy = tb.scaleY ?? 1;
          if (Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) {
            const center = tb.getCenterPoint();
            const uniformScale = (sx + sy) / 2;
            const nextFontSize = Math.max(8, Math.round((tb.fontSize || 24) * uniformScale));
            const nextWidth = Math.max(40, Math.round((tb.width || 160) * sx));
            tb.set({
              fontSize: nextFontSize,
              width: nextWidth,
              scaleX: 1,
              scaleY: 1,
            });
            tb.initDimensions();
            tb.setPositionByOrigin(center, 'center', 'center');
            tb.setCoords();
            canvas.requestRenderAll();
            setActiveStyle(extractStyleFromTextbox(tb));
          }
        } else if (target && isComicBubble(target)) {
          const sx = Math.abs(target.scaleX ?? 1) || 1;
          const sy = Math.abs(target.scaleY ?? 1) || 1;
          if (Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) {
            const bodyCenter = getBubbleBodyCenterWorld(target);
            const objects = canvas.getObjects();
            const zIndex = objects.indexOf(target);
            const rebuilt = createComicBubbleObject({
              bubbleId: target.bubbleId,
              variant: target.bubbleVariant,
              bodyCenterX: bodyCenter.x,
              bodyCenterY: bodyCenter.y,
              width: Math.max(64, Math.round(target.bubbleWidth * sx)),
              height: Math.max(46, Math.round(target.bubbleHeight * sy)),
              angle: target.angle || 0,
              fill: target.bubbleFill,
              stroke: target.bubbleStroke,
              strokeWidth: target.bubbleStrokeWidth,
              tailEnabled: target.tailEnabled,
              tailTipX: target.tailTipX * sx,
              tailTipY: target.tailTipY * sy,
            });
            canvas.remove(target);
            if (zIndex >= 0) {
              canvas.insertAt(zIndex, rebuilt);
            } else {
              canvas.add(rebuilt);
            }
            canvas.setActiveObject(rebuilt);
            canvas.requestRenderAll();
            setSelectedBubbleStyle(extractBubbleStyle(rebuilt));
          }
          syncTailHandleOverlay();
        }
        notifyObjectsAndPresence(true);
      });

      canvas.on('text:changed', (e) => {
        const target = e.target as ComicTextbox | undefined;
        if (!target) return;
        const currentText = target.text || '';
        target.rawText = currentText;
        if (target.dialogueId) {
          onCanvasTextEditedRef.current(target.dialogueId, currentText);
        }
        notifyObjectsAndPresence(false);
      });

      canvas.on('text:editing:exited', () => {
        notifyObjectsAndPresence(true);
      });

      // Smooth wheel zoom toward mouse cursor
      canvas.on('mouse:wheel', (opt) => {
        const evt = opt.e;
        evt.preventDefault();
        evt.stopPropagation();

        let nextZoom = canvas.getZoom() * Math.pow(0.9985, evt.deltaY);
        nextZoom = Math.max(0.12, Math.min(5, nextZoom));
        canvas.zoomToPoint(new Point(evt.offsetX, evt.offsetY), nextZoom);
        updateViewportOverlayRect();
      });

      const ro = new ResizeObserver(() => {
        if (!containerRef.current || !fabricRef.current) return;
        const nextW = containerRef.current.clientWidth;
        const nextH = containerRef.current.clientHeight;
        if (nextW > 0 && nextH > 0) {
          const prevW = fabricRef.current.getWidth() || nextW;
          const prevH = fabricRef.current.getHeight() || nextH;
          fabricRef.current.setDimensions({ width: nextW, height: nextH });
          // Keep page centered smoothly on window/panel resize without altering object coordinates
          const vpt = fabricRef.current.viewportTransform;
          if (vpt && (prevW !== nextW || prevH !== nextH)) {
            const shifted: [number, number, number, number, number, number] = [
              vpt[0],
              vpt[1],
              vpt[2],
              vpt[3],
              vpt[4] + (nextW - prevW) / 2,
              vpt[5] + (nextH - prevH) / 2,
            ];
            fabricRef.current.setViewportTransform(shifted);
          }
          fabricRef.current.requestRenderAll();
          updateViewportOverlayRect();
        }
      });
      ro.observe(container);

      return () => {
        ro.disconnect();
        canvas.dispose();
        fabricRef.current = null;
      };
    }, [notifyObjectsAndPresence, syncTailHandleOverlay, updateViewportOverlayRect]);

    // Capture-phase Pan Handler on Canvas Container:
    // Works reliably for Space+Left-Drag, Middle-Drag, Right-Drag, and ✋ Kéo/Zoom Nền Left-Drag
    // WITHOUT ever triggering accidental Textbox selection or browser context menus!
    useEffect(() => {
      const handleWindowPointerMove = (e: PointerEvent) => {
        if (!isPanningViewportRef.current || panPointerIdRef.current !== e.pointerId) return;
        const canvas = fabricRef.current;
        if (!canvas) return;

        const dx = e.clientX - panLastClientRef.current.x;
        const dy = e.clientY - panLastClientRef.current.y;
        panLastClientRef.current = { x: e.clientX, y: e.clientY };

        const curVpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
        const nextVpt: [number, number, number, number, number, number] = [
          curVpt[0],
          curVpt[1],
          curVpt[2],
          curVpt[3],
          curVpt[4] + dx,
          curVpt[5] + dy,
        ];
        canvas.setViewportTransform(nextVpt);
        canvas.requestRenderAll();
        updateViewportOverlayRect();
      };

      const handleWindowPointerUp = (e: PointerEvent) => {
        if (!isPanningViewportRef.current || panPointerIdRef.current !== e.pointerId) return;
        isPanningViewportRef.current = false;
        panPointerIdRef.current = null;
        setIsActivelyPanning(false);
      };

      window.addEventListener('pointermove', handleWindowPointerMove);
      window.addEventListener('pointerup', handleWindowPointerUp);
      window.addEventListener('pointercancel', handleWindowPointerUp);
      return () => {
        window.removeEventListener('pointermove', handleWindowPointerMove);
        window.removeEventListener('pointerup', handleWindowPointerUp);
        window.removeEventListener('pointercancel', handleWindowPointerUp);
      };
    }, [updateViewportOverlayRect]);

    const handleContainerPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
      onFocusPanel();
      if (hasActiveStitchRef.current) return;

      // Ignore clicks on floating overlay buttons (e.g. Watermark preview toggle or empty state buttons)
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && targetEl.closest('button')) {
        return;
      }

      const isMiddleOrRight = e.button === 1 || e.button === 2;
      const isSpaceDrag = e.button === 0 && spaceHeldRef.current;
      const isHandModeDrag = e.button === 0 && panModeRef.current;

      if (!isMiddleOrRight && !isSpaceDrag && !isHandModeDrag) {
        return;
      }

      // Intercept BEFORE Fabric.js handles mousedown so textboxes never get accidentally grabbed
      e.preventDefault();
      e.stopPropagation();

      isPanningViewportRef.current = true;
      panPointerIdRef.current = e.pointerId;
      panLastClientRef.current = { x: e.clientX, y: e.clientY };
      setIsActivelyPanning(true);
    };

    // Live refs for page hydration so background saves/re-renders never cancel an active page switch
    const pageCanvasObjectsRef = useRef<SerializedTextbox[]>(page.canvasObjects);
    pageCanvasObjectsRef.current = page.canvasObjects;
    const pageColorWidthRef = useRef<number>(page.colorWidth);
    pageColorWidthRef.current = page.colorWidth;
    const pageColorHeightRef = useRef<number>(page.colorHeight);
    pageColorHeightRef.current = page.colorHeight;

    // Sync active page into Fabric Canvas whenever page.id or colorImageUrl changes.
    // Strictly waits for HTMLImageElement onload + decode() before hydrating textboxes in % coords,
    // and auto-resets Zoom & Pan to centered Fit on every page switch.
    const loadedPageKeyRef = useRef<string>('');
    const hydrationRunIdRef = useRef<number>(0);

    useEffect(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      const pageKey = `${page.id}::${page.colorImageUrl || ''}`;
      if (loadedPageKeyRef.current === pageKey) return;

      const isPageSwitch = !loadedPageKeyRef.current.startsWith(`${page.id}::`);
      const prevSize = { ...pageSizeRef.current };
      const runId = ++hydrationRunIdRef.current;
      let rafFitId: number | null = null;

      // Immediately clear previous page visuals & lock serialization while new page image loads
      isHydratingPageRef.current = true;
      if (isPageSwitch) {
        const activeObj = canvas.getActiveObject();
        if (activeObj && activeObj instanceof Textbox && activeObj.isEditing) {
          activeObj.exitEditing();
        }
        canvas.discardActiveObject();
        const staleObjects = [...canvas.getObjects()];
        staleObjects.forEach((o) => canvas.remove(o));
        canvas.backgroundImage = undefined;
        canvas.renderAll();
        setHasSelection(false);
        setSelectedBubbleStyle(null);
        setTailHandlePos(null);
        setLayerCount(0);
        // Reset per-page image edit undo stack & mask state on page switch
        imageUndoStackRef.current = [];
        setImageUndoCount(0);
        inpaintMaskCanvasRef.current = null;
        workImageCanvasRef.current = null;
        workImageLoadedUrlRef.current = null;
        setHasInpaintMask(false);
        setInpaintError(null);
      } else {
        // In-place image update (brush erase, inpaint, image undo): invalidate cached work canvas
        workImageCanvasRef.current = null;
        workImageLoadedUrlRef.current = null;
      }

      void (async () => {
        try {
          // 1. Wait for web & custom fonts so Textbox dimensions are measured accurately
          if (typeof document !== 'undefined' && document.fonts?.ready) {
            await document.fonts.ready;
          }
          if (runId !== hydrationRunIdRef.current || fabricRef.current !== canvas) return;

          // 2. Wait for color image onload + decode() to get exact native naturalWidth x naturalHeight
          if (page.colorImageUrl) {
            try {
              const htmlImg = await loadHtmlImageDecoded(page.colorImageUrl);
              if (runId !== hydrationRunIdRef.current || fabricRef.current !== canvas) return;

              const naturalW = htmlImg.naturalWidth || pageColorWidthRef.current || DEFAULT_PAGE_W;
              const naturalH = htmlImg.naturalHeight || pageColorHeightRef.current || DEFAULT_PAGE_H;

              const bgImg = new FabricImage(htmlImg, {
                originX: 'left',
                originY: 'top',
                left: 0,
                top: 0,
                scaleX: 1,
                scaleY: 1,
                selectable: false,
                evented: false,
                objectCaching: false,
              });
              bgImg.setCoords();

              canvas.backgroundImage = bgImg;
              pageSizeRef.current = { width: naturalW, height: naturalH };
            } catch (imgErr) {
              if (runId !== hydrationRunIdRef.current || fabricRef.current !== canvas) return;
              console.warn('Could not load color background image; falling back to blank canvas:', imgErr);
              canvas.backgroundImage = undefined;
              pageSizeRef.current = {
                width: pageColorWidthRef.current || DEFAULT_PAGE_W,
                height: pageColorHeightRef.current || DEFAULT_PAGE_H,
              };
            }
          } else {
            canvas.backgroundImage = undefined;
            pageSizeRef.current = { width: DEFAULT_PAGE_W, height: DEFAULT_PAGE_H };
          }

          const { width: pw, height: ph } = pageSizeRef.current;

          // 3. ONLY AFTER background image has fully loaded & natural size is locked, hydrate layers
          if (isPageSwitch) {
            const existing = [...canvas.getObjects()];
            existing.forEach((o) => canvas.remove(o));

            const objects = pageCanvasObjectsRef.current || [];
            for (const data of objects) {
              const obj = hydrateCanvasObject(data, pw, ph);
              if (panModeRef.current || toolModeRef.current !== 'select') {
                obj.selectable = false;
                obj.evented = false;
              }
              canvas.add(obj);
            }

            canvas.discardActiveObject();
            setHasSelection(false);
            setSelectedBubbleStyle(null);
            setTailHandlePos(null);
            setLayerCount(objects.length);

            const normalizedSnap = (canvas.getObjects() as CanvasLayerObject[]).map((o) =>
              serializeCanvasObject(o, pw, ph)
            );
            historyRef.current = [normalizedSnap];
            historyIndexRef.current = 0;
            setCanUndo(false);
            setCanRedo(false);
          } else if (
            (prevSize.width !== pw || prevSize.height !== ph) &&
            canvas.getObjects().length > 0
          ) {
            // Color image replaced with different dimensions on same page: re-project layers strictly via %
            const reprojected = (canvas.getObjects() as CanvasLayerObject[]).map((o) =>
              serializeCanvasObject(o, prevSize.width, prevSize.height)
            );
            const existing = [...canvas.getObjects()];
            existing.forEach((o) => canvas.remove(o));
            for (const data of reprojected) {
              const obj = hydrateCanvasObject(data, pw, ph);
              if (panModeRef.current || toolModeRef.current !== 'select') {
                obj.selectable = false;
                obj.evented = false;
              }
              canvas.add(obj);
            }
          }

          // 4. Mark page loaded; preserve zoom/pan on in-place brush/inpaint commits, auto-fit on page switch
          loadedPageKeyRef.current = pageKey;
          isHydratingPageRef.current = false;

          if (!isPageSwitch && skipNextAutoFitRef.current) {
            skipNextAutoFitRef.current = false;
            canvas.requestRenderAll();
            updateViewportOverlayRect();
          } else {
            skipNextAutoFitRef.current = false;
            fitCanvasToViewport();
            rafFitId = window.requestAnimationFrame(() => {
              if (runId === hydrationRunIdRef.current) {
                fitCanvasToViewport();
              }
            });
          }
        } catch (err) {
          console.error('Failed to hydrate color page canvas:', err);
          if (runId === hydrationRunIdRef.current) {
            isHydratingPageRef.current = false;
            skipNextAutoFitRef.current = false;
            fitCanvasToViewport();
          }
        }
      })();

      return () => {
        if (rafFitId !== null) {
          window.cancelAnimationFrame(rafFitId);
        }
      };
    }, [page.id, page.colorImageUrl, fitCanvasToViewport, updateViewportOverlayRect]);

    const applyCanvasInteractivity = useCallback((nextPan: boolean, nextTool: CanvasToolMode) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const lockLayers = nextPan || nextTool !== 'select';
      if (lockLayers) {
        const active = canvas.getActiveObject();
        if (active && active instanceof Textbox && active.isEditing) {
          active.exitEditing();
        }
        canvas.discardActiveObject();
        setHasSelection(false);
        setSelectedBubbleStyle(null);
        setTailHandlePos(null);
      }
      canvas.selection = !lockLayers;
      canvas.skipTargetFind = lockLayers;
      canvas.defaultCursor = nextPan ? 'grab' : 'default';
      canvas.forEachObject((obj) => {
        obj.selectable = !lockLayers;
        obj.evented = !lockLayers;
      });
      canvas.requestRenderAll();
    }, []);

    // Toggle ✋ Kéo/Zoom Nền (Hand Tool Pan Mode vs Typesetting Select Mode)
    const togglePanMode = () => {
      const next = !panMode;
      setPanMode(next);
      panModeRef.current = next;
      applyCanvasInteractivity(next, toolModeRef.current);
      if (!next) {
        syncTailHandleOverlay();
      }
      redrawToolOverlay();
    };

    // Keyboard shortcuts (Space pan, Undo, Redo, Delete, Duplicate, Arrow nudge)
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (hasActiveStitchRef.current) return;
        const activeTag = (document.activeElement?.tagName || '').toLowerCase();
        const isTypingInDom =
          activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';
        const canvas = fabricRef.current;
        const activeObj = canvas?.getActiveObject();
        const isEditingCanvasText = Boolean(
          activeObj && activeObj instanceof Textbox && activeObj.isEditing
        );

        if (e.code === 'Space' && !isTypingInDom && !isEditingCanvasText) {
          e.preventDefault();
          if (!spaceHeldRef.current) {
            spaceHeldRef.current = true;
            setIsSpaceHeld(true);
            if (canvas) {
              canvas.defaultCursor = 'grab';
              canvas.skipTargetFind = true;
            }
          }
          return;
        }

        if (e.key === 'Escape' && toolModeRef.current !== 'select') {
          e.preventDefault();
          setToolMode('select');
          toolModeRef.current = 'select';
          applyCanvasInteractivity(panModeRef.current, 'select');
          redrawToolOverlay();
          return;
        }

        if (isTypingInDom || isEditingCanvasText) return;

        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }

        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }

        if (!canvas || !activeObj) return;

        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (activeObj instanceof ActiveSelection) {
            const members = activeObj.getObjects();
            canvas.discardActiveObject();
            members.forEach((m) => canvas.remove(m));
          } else {
            canvas.remove(activeObj);
            canvas.discardActiveObject();
          }
          canvas.requestRenderAll();
          setHasSelection(false);
          setSelectedBubbleStyle(null);
          setTailHandlePos(null);
          onSelectDialogueFromCanvasRef.current(null);
          notifyObjectsAndPresence(true);
          return;
        }

        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
          e.preventDefault();
          void duplicateActiveObject();
          return;
        }

        const step = e.shiftKey ? 10 : 1;
        let dx = 0;
        let dy = 0;
        if (e.key === 'ArrowLeft') dx = -step;
        else if (e.key === 'ArrowRight') dx = step;
        else if (e.key === 'ArrowUp') dy = -step;
        else if (e.key === 'ArrowDown') dy = step;

        if (dx !== 0 || dy !== 0) {
          e.preventDefault();
          activeObj.set({
            left: (activeObj.left || 0) + dx,
            top: (activeObj.top || 0) + dy,
          });
          activeObj.setCoords();
          if (isComicBubble(activeObj)) {
            for (const obj of canvas.getObjects()) {
              if (obj instanceof Textbox && (obj as ComicTextbox).bubbleId === activeObj.bubbleId) {
                obj.set({
                  left: (obj.left || 0) + dx,
                  top: (obj.top || 0) + dy,
                });
                obj.setCoords();
              }
            }
            syncTailHandleOverlay();
          }
          canvas.requestRenderAll();
          notifyObjectsAndPresence(false);
        }
      };

      const handleKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') {
          spaceHeldRef.current = false;
          setIsSpaceHeld(false);
          const canvas = fabricRef.current;
          if (canvas) {
            canvas.defaultCursor = panModeRef.current ? 'grab' : 'default';
            canvas.skipTargetFind = panModeRef.current || toolModeRef.current !== 'select';
          }
          redrawToolOverlay();
        }
      };

      const handleWindowBlur = () => {
        spaceHeldRef.current = false;
        setIsSpaceHeld(false);
      };

      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      window.addEventListener('blur', handleWindowBlur);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('blur', handleWindowBlur);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [applyCanvasInteractivity, handleRedo, handleUndo, notifyObjectsAndPresence, redrawToolOverlay, syncTailHandleOverlay]);

    const handleColorImageFile = async (file: File | undefined) => {
      if (!file || !file.type.startsWith('image/')) return;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh màu.'));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ w: DEFAULT_PAGE_W, h: DEFAULT_PAGE_H });
        img.src = dataUrl;
      });

      onLoadColorImage(dataUrl, file.name, dims.w, dims.h);
    };

    const createTextboxForDialogue = useCallback(
      (item: DialogueItem, offsetIndex = 0): ComicTextbox => {
        const { width: pw, height: ph } = pageSizeRef.current;
        const baseFont = Math.max(16, Math.min(44, Math.round(pw * 0.024)));
        const savedPref = defaultFontPrefRef.current;

        // Always honor the user's saved default font & style when customized;
        // otherwise start from smart category defaults while keeping the saved fontFamily.
        const preset: TextStyleState = savedPref.hasUserCustomized
          ? {
              fontFamily: savedPref.fontFamily,
              fontSize: savedPref.fontSize,
              lineHeight: savedPref.lineHeight,
              charSpacing: savedPref.charSpacing,
              fontWeight: savedPref.fontWeight,
              fontStyle: savedPref.fontStyle,
              uppercase: savedPref.uppercase || item.category === 'shout' || item.category === 'sfx',
              textAlign: savedPref.textAlign,
              fill: savedPref.fill,
              strokeEnabled: savedPref.strokeEnabled,
              strokeColor: savedPref.strokeColor,
              strokeWidth: savedPref.strokeWidth,
              shadowEnabled: savedPref.shadowEnabled,
            }
          : {
              ...getDefaultStyleForCategory(item.category, baseFont),
              fontFamily: savedPref.fontFamily,
            };

        let left = pw / 2 + (offsetIndex % 4) * 28 - 40;
        let top = ph * 0.25 + ((offsetIndex * 72) % (ph * 0.55));
        let boxWidth = Math.max(140, Math.round(pw * 0.24));

        if (item.box) {
          const [ymin, xmin, ymax, xmax] = item.box;
          const cx = ((xmin + xmax) / 2000) * pw;
          const cy = ((ymin + ymax) / 2000) * ph;
          const bw = ((xmax - xmin) / 1000) * pw;
          left = cx;
          top = cy;
          boxWidth = Math.max(96, Math.min(pw * 0.72, Math.round(bw * 1.08)));

          // Only auto-fit size when the user has NOT explicitly saved a preferred default size
          if (!savedPref.hasUserCustomized) {
            const lineEstimate = Math.max(1, item.text.split('\n').length);
            const bh = ((ymax - ymin) / 1000) * ph;
            const fitted = Math.round(Math.min(bh / (lineEstimate * 1.45), bw * 0.22));
            if (Number.isFinite(fitted) && fitted >= 12) {
              preset.fontSize = Math.max(13, Math.min(58, fitted));
            }
          }
        }

        const displayText = preset.uppercase
          ? item.text.toLocaleUpperCase('vi-VN')
          : item.text;

        const tb = new Textbox(displayText || 'Lời thoại mới', {
          left,
          top,
          width: boxWidth,
          originX: 'center',
          originY: 'center',
          fontFamily: preset.fontFamily,
          fontSize: preset.fontSize,
          lineHeight: preset.lineHeight,
          charSpacing: preset.charSpacing,
          fontWeight: preset.fontWeight,
          fontStyle: preset.fontStyle,
          textAlign: preset.textAlign,
          fill: preset.fill,
          stroke: preset.strokeEnabled ? preset.strokeColor : null,
          strokeWidth: preset.strokeEnabled ? preset.strokeWidth : 0,
          shadow: preset.shadowEnabled
            ? new Shadow({ color: 'rgba(0,0,0,0.75)', blur: 8, offsetX: 2, offsetY: 3 })
            : null,
        }) as ComicTextbox;

        tb.dialogueId = item.id;
        tb.rawText = item.text || 'Lời thoại mới';
        tb.isUppercase = preset.uppercase;
        tb.strokeEnabledFlag = preset.strokeEnabled;
        tb.savedStrokeColor = preset.strokeColor;
        tb.savedStrokeWidth = preset.strokeWidth;
        applyTextboxVisualDefaults(tb);
        if (panModeRef.current) {
          tb.selectable = false;
          tb.evented = false;
        }
        return tb;
      },
      []
    );

    const addQuickStandaloneTextbox = () => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      if (panModeRef.current) {
        setPanMode(false);
        panModeRef.current = false;
      }
      if (toolModeRef.current !== 'select') {
        setToolMode('select');
        toolModeRef.current = 'select';
      }
      applyCanvasInteractivity(false, 'select');
      redrawToolOverlay();

      const { width: pw, height: ph } = pageSizeRef.current;
      const pref = defaultFontPrefRef.current;
      const initialText = pref.uppercase
        ? 'Nhập lời thoại...'.toLocaleUpperCase('vi-VN')
        : 'Nhập lời thoại...';

      const tb = new Textbox(initialText, {
        left: pw / 2,
        top: ph / 2,
        width: Math.max(160, Math.round(pw * 0.24)),
        originX: 'center',
        originY: 'center',
        fontFamily: pref.fontFamily,
        fontSize: pref.hasUserCustomized
          ? pref.fontSize
          : Math.max(18, Math.round(pw * 0.025)),
        lineHeight: pref.lineHeight,
        charSpacing: pref.charSpacing,
        fontWeight: pref.fontWeight,
        fontStyle: pref.fontStyle,
        textAlign: pref.textAlign,
        fill: pref.fill,
        stroke: pref.strokeEnabled ? pref.strokeColor : null,
        strokeWidth: pref.strokeEnabled ? pref.strokeWidth : 0,
        shadow: pref.shadowEnabled
          ? new Shadow({ color: 'rgba(0,0,0,0.75)', blur: 8, offsetX: 2, offsetY: 3 })
          : null,
      }) as ComicTextbox;

      tb.objectKind = 'textbox';
      tb.rawText = 'Nhập lời thoại...';
      tb.isUppercase = pref.uppercase;
      tb.strokeEnabledFlag = pref.strokeEnabled;
      tb.savedStrokeColor = pref.strokeColor;
      tb.savedStrokeWidth = pref.strokeWidth;
      applyTextboxVisualDefaults(tb);

      canvas.add(tb);
      canvas.setActiveObject(tb);
      canvas.requestRenderAll();
      setHasSelection(true);
      setSelectedBubbleStyle(null);
      setTailHandlePos(null);
      setActiveStyle(extractStyleFromTextbox(tb));
      notifyObjectsAndPresence(true);
    };

    const handleAddSpeechBubble = (variant: SpeechBubbleVariant) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      if (panModeRef.current) {
        setPanMode(false);
        panModeRef.current = false;
      }
      if (toolModeRef.current !== 'select') {
        setToolMode('select');
        toolModeRef.current = 'select';
      }
      applyCanvasInteractivity(false, 'select');
      redrawToolOverlay();

      const { width: pw, height: ph } = pageSizeRef.current;
      // Place bubble right in the center of the user's current visible viewport
      const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
      const inv = util.invertTransform(vpt);
      const viewCenterWorld = util.transformPoint(
        new Point(canvas.getWidth() / 2, canvas.getHeight() / 2),
        inv
      );
      const bubbleW = Math.max(150, Math.min(340, Math.round(pw * 0.28)));
      const bubbleH = Math.max(100, Math.min(230, Math.round(bubbleW * 0.64)));
      const marginX = Math.min(pw * 0.45, bubbleW * 0.55);
      const marginY = Math.min(ph * 0.45, bubbleH * 0.55);
      const cx = Math.max(marginX, Math.min(pw - marginX, viewCenterWorld.x));
      const cy = Math.max(marginY, Math.min(ph - marginY, viewCenterWorld.y));

      const bubble = createComicBubbleObject({
        variant,
        bodyCenterX: cx,
        bodyCenterY: cy,
        width: bubbleW,
        height: bubbleH,
        fill: '#FFFFFF',
        stroke: '#111111',
        strokeWidth: Math.max(2.5, Math.min(5, Math.round(pw * 0.003))),
        tailEnabled: variant !== 'narration',
        tailTipX: -bubbleW * 0.16,
        tailTipY: bubbleH * 0.9,
      });

      // Keep speech bubbles stacked behind textboxes so dialogue text is always visible & clickable on top
      const objs = canvas.getObjects();
      const firstTextboxIdx = objs.findIndex((o) => o instanceof Textbox);
      if (firstTextboxIdx >= 0) {
        canvas.insertAt(firstTextboxIdx, bubble);
      } else {
        canvas.add(bubble);
      }

      // Create paired centered dialogue textbox inside the bubble
      const pref = defaultFontPrefRef.current;
      const defaultPrompt =
        variant === 'narration' ? 'Lời dẫn truyện...' : 'Nhập lời thoại...';
      const initialText = pref.uppercase
        ? defaultPrompt.toLocaleUpperCase('vi-VN')
        : defaultPrompt;
      const tb = new Textbox(initialText, {
        left: cx,
        top: cy,
        width: Math.max(100, Math.round(bubbleW * 0.72)),
        originX: 'center',
        originY: 'center',
        fontFamily: pref.fontFamily,
        fontSize: pref.hasUserCustomized
          ? pref.fontSize
          : Math.max(16, Math.round(pw * 0.023)),
        lineHeight: pref.lineHeight,
        charSpacing: pref.charSpacing,
        fontWeight: pref.fontWeight,
        fontStyle: pref.fontStyle,
        textAlign: 'center',
        fill: '#111111',
        stroke: null,
        strokeWidth: 0,
        shadow: null,
      }) as ComicTextbox;

      tb.objectKind = 'textbox';
      tb.bubbleId = bubble.bubbleId;
      tb.rawText = defaultPrompt;
      tb.isUppercase = pref.uppercase;
      tb.strokeEnabledFlag = false;
      tb.savedStrokeColor = '#FFFFFF';
      tb.savedStrokeWidth = 3;
      applyTextboxVisualDefaults(tb);
      canvas.add(tb);

      canvas.setActiveObject(bubble);
      canvas.requestRenderAll();
      setHasSelection(false);
      setSelectedBubbleStyle(extractBubbleStyle(bubble));
      syncTailHandleOverlay();
      notifyObjectsAndPresence(true);
    };

    const handleChangeBubbleStyle = (patch: Partial<BubbleStyleState>) => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active || !isComicBubble(active)) return;

      const bodyCenter = getBubbleBodyCenterWorld(active);
      const zIndex = canvas.getObjects().indexOf(active);
      const nextStyle: BubbleStyleState = {
        ...extractBubbleStyle(active),
        ...patch,
      };

      const rebuilt = createComicBubbleObject({
        bubbleId: active.bubbleId,
        variant: nextStyle.bubbleVariant,
        bodyCenterX: bodyCenter.x,
        bodyCenterY: bodyCenter.y,
        width: active.bubbleWidth,
        height: active.bubbleHeight,
        angle: active.angle || 0,
        fill: nextStyle.bubbleFill,
        stroke: nextStyle.bubbleStroke,
        strokeWidth: nextStyle.bubbleStrokeWidth,
        tailEnabled: nextStyle.tailEnabled,
        tailTipX: active.tailTipX,
        tailTipY: active.tailTipY,
      });

      canvas.remove(active);
      if (zIndex >= 0) {
        canvas.insertAt(zIndex, rebuilt);
      } else {
        canvas.add(rebuilt);
      }
      canvas.setActiveObject(rebuilt);
      canvas.requestRenderAll();
      setSelectedBubbleStyle(extractBubbleStyle(rebuilt));
      syncTailHandleOverlay();
      notifyObjectsAndPresence(true);
    };

    const handleTailHandlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      isDraggingTailRef.current = true;
    };

    const handleTailHandlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingTailRef.current) return;
      const canvas = fabricRef.current;
      const container = containerRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !container || !active || !isComicBubble(active)) return;

      const rect = container.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
      const inv = util.invertTransform(vpt);
      const worldPt = util.transformPoint(new Point(sx, sy), inv);
      const localTip = worldPointToBubbleLocal(active, worldPt);

      const maxReach = Math.max(active.bubbleWidth, active.bubbleHeight) * 2.4;
      const dist = Math.hypot(localTip.x, localTip.y);
      const clampedX = dist > maxReach ? (localTip.x / dist) * maxReach : localTip.x;
      const clampedY = dist > maxReach ? (localTip.y / dist) * maxReach : localTip.y;

      const bodyCenter = getBubbleBodyCenterWorld(active);
      const zIndex = canvas.getObjects().indexOf(active);

      const rebuilt = createComicBubbleObject({
        bubbleId: active.bubbleId,
        variant: active.bubbleVariant,
        bodyCenterX: bodyCenter.x,
        bodyCenterY: bodyCenter.y,
        width: active.bubbleWidth,
        height: active.bubbleHeight,
        angle: active.angle || 0,
        fill: active.bubbleFill,
        stroke: active.bubbleStroke,
        strokeWidth: active.bubbleStrokeWidth,
        tailEnabled: true,
        tailTipX: clampedX,
        tailTipY: clampedY,
      });

      canvas.remove(active);
      if (zIndex >= 0) {
        canvas.insertAt(zIndex, rebuilt);
      } else {
        canvas.add(rebuilt);
      }
      canvas.setActiveObject(rebuilt);
      canvas.requestRenderAll();
      syncTailHandleOverlay();
    };

    const handleTailHandlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingTailRef.current) return;
      isDraggingTailRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer already released
      }
      notifyObjectsAndPresence(true);
    };

    const duplicateActiveObject = async () => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active) return;

      if (isComicBubble(active)) {
        const bodyCenter = getBubbleBodyCenterWorld(active);
        const newBubble = createComicBubbleObject({
          variant: active.bubbleVariant,
          bodyCenterX: bodyCenter.x + 28,
          bodyCenterY: bodyCenter.y + 28,
          width: active.bubbleWidth,
          height: active.bubbleHeight,
          angle: active.angle || 0,
          fill: active.bubbleFill,
          stroke: active.bubbleStroke,
          strokeWidth: active.bubbleStrokeWidth,
          tailEnabled: active.tailEnabled,
          tailTipX: active.tailTipX,
          tailTipY: active.tailTipY,
        });

        const firstTextboxIdx = canvas.getObjects().findIndex((o) => o instanceof Textbox);
        if (firstTextboxIdx >= 0) {
          canvas.insertAt(firstTextboxIdx, newBubble);
        } else {
          canvas.add(newBubble);
        }

        // Duplicate paired textbox if present
        const paired = canvas
          .getObjects()
          .find(
            (o): o is ComicTextbox =>
              o instanceof Textbox && (o as ComicTextbox).bubbleId === active.bubbleId
          );
        if (paired) {
          const clonedTb = (await paired.clone()) as ComicTextbox;
          clonedTb.set({
            left: (paired.left || 0) + 28,
            top: (paired.top || 0) + 28,
            originX: 'center',
            originY: 'center',
          });
          clonedTb.objectKind = 'textbox';
          clonedTb.bubbleId = newBubble.bubbleId;
          clonedTb.rawText = paired.rawText;
          clonedTb.isUppercase = paired.isUppercase;
          clonedTb.strokeEnabledFlag = paired.strokeEnabledFlag;
          clonedTb.savedStrokeColor = paired.savedStrokeColor;
          clonedTb.savedStrokeWidth = paired.savedStrokeWidth;
          applyTextboxVisualDefaults(clonedTb);
          canvas.add(clonedTb);
        }

        canvas.setActiveObject(newBubble);
        canvas.requestRenderAll();
        setSelectedBubbleStyle(extractBubbleStyle(newBubble));
        syncTailHandleOverlay();
        notifyObjectsAndPresence(true);
        return;
      }

      if (!(active instanceof Textbox)) return;

      const src = active as ComicTextbox;
      const cloned = (await src.clone()) as ComicTextbox;
      cloned.set({
        left: (src.left || 0) + 24,
        top: (src.top || 0) + 24,
        originX: 'center',
        originY: 'center',
      });
      cloned.objectKind = 'textbox';
      cloned.dialogueId = src.dialogueId;
      cloned.rawText = src.rawText;
      cloned.isUppercase = src.isUppercase;
      cloned.strokeEnabledFlag = src.strokeEnabledFlag;
      cloned.savedStrokeColor = src.savedStrokeColor;
      cloned.savedStrokeWidth = src.savedStrokeWidth;
      applyTextboxVisualDefaults(cloned);

      canvas.add(cloned);
      canvas.setActiveObject(cloned);
      canvas.requestRenderAll();
      notifyObjectsAndPresence(true);
    };

    const persistStyleAsDefault = (styleToSave: TextStyleState, explicitPin = false) => {
      const displayName = resolveFontDisplayName(styleToSave.fontFamily);
      const nextPref: DefaultFontPreference = {
        ...styleToSave,
        fontDisplayName: displayName,
        hasUserCustomized: true,
      };
      onUpdateDefaultFontPref(
        nextPref,
        explicitPin ? `Đã đặt "${displayName}" (${Math.round(styleToSave.fontSize)}px) làm Font mặc định` : undefined
      );
      if (explicitPin) {
        flashPinnedStatus(`Đã đặt mặc định: ${displayName}`);
      }
    };

    const handleChangeStyle = (patch: Partial<TextStyleState>) => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();

      // Resolve target textbox: either the active Textbox itself, or the paired Textbox of a selected ComicBubble
      let tb: ComicTextbox | null = null;
      if (canvas && active) {
        if (active instanceof Textbox) {
          tb = active as ComicTextbox;
        } else if (isComicBubble(active)) {
          tb =
            canvas
              .getObjects()
              .find(
                (o): o is ComicTextbox =>
                  o instanceof Textbox && (o as ComicTextbox).bubbleId === active.bubbleId
              ) || null;
        }
      }

      // If NO textbox (or bubble with paired textbox) is selected, directly update the saved default font/style preference
      if (!canvas || !tb) {
        const nextDefault: TextStyleState = { ...defaultFontPrefRef.current, ...patch };
        setActiveStyle(nextDefault);
        persistStyleAsDefault(nextDefault, false);
        if (patch.fontFamily !== undefined) {
          flashPinnedStatus(`Đã lưu font mặc định: ${resolveFontDisplayName(patch.fontFamily)}`);
        }
        return;
      }

      const centerBefore = tb.getCenterPoint();
      const baseStyle = extractStyleFromTextbox(tb);
      const next: TextStyleState = { ...baseStyle, ...patch };
      setActiveStyle(next);

      if (patch.fontFamily !== undefined) tb.set('fontFamily', patch.fontFamily);
      if (patch.fontSize !== undefined) tb.set('fontSize', patch.fontSize);
      if (patch.lineHeight !== undefined) tb.set('lineHeight', patch.lineHeight);
      if (patch.charSpacing !== undefined) tb.set('charSpacing', patch.charSpacing);
      if (patch.fontWeight !== undefined) tb.set('fontWeight', patch.fontWeight);
      if (patch.fontStyle !== undefined) tb.set('fontStyle', patch.fontStyle);
      if (patch.textAlign !== undefined) tb.set('textAlign', patch.textAlign);
      if (patch.fill !== undefined) tb.set('fill', patch.fill);

      if (patch.uppercase !== undefined) {
        tb.isUppercase = patch.uppercase;
        const base = tb.rawText ?? tb.text ?? '';
        tb.set('text', patch.uppercase ? base.toLocaleUpperCase('vi-VN') : base);
      }

      if (
        patch.strokeEnabled !== undefined ||
        patch.strokeColor !== undefined ||
        patch.strokeWidth !== undefined
      ) {
        tb.strokeEnabledFlag = next.strokeEnabled;
        tb.savedStrokeColor = next.strokeColor;
        tb.savedStrokeWidth = next.strokeWidth;
        if (next.strokeEnabled) {
          tb.set({
            stroke: next.strokeColor,
            strokeWidth: next.strokeWidth,
            paintFirst: 'stroke',
            strokeLineJoin: 'round',
            strokeLineCap: 'round',
          });
        } else {
          tb.set({ stroke: null, strokeWidth: 0 });
        }
      }

      if (patch.shadowEnabled !== undefined) {
        tb.set(
          'shadow',
          next.shadowEnabled
            ? new Shadow({ color: 'rgba(0,0,0,0.75)', blur: 8, offsetX: 2, offsetY: 3 })
            : null
        );
      }

      tb.initDimensions();
      tb.setPositionByOrigin(centerBefore, 'center', 'center');
      tb.setCoords();
      canvas.requestRenderAll();
      notifyObjectsAndPresence(true);

      // Automatically remember the user's latest Font, Size, and Style as persistent default!
      persistStyleAsDefault(next, false);
      if (patch.fontFamily !== undefined) {
        flashPinnedStatus(`Đã ghi nhớ mặc định: ${resolveFontDisplayName(patch.fontFamily)}`);
      }
    };

    const handlePinAsDefaultFont = () => {
      const styleToPin = hasSelection ? activeStyle : defaultFontPref;
      persistStyleAsDefault(styleToPin, true);
    };

    const handleBringToFront = () => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active) return;
      canvas.bringObjectToFront(active);
      canvas.requestRenderAll();
      notifyObjectsAndPresence(true);
    };

    const handleSendToBack = () => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active) return;
      canvas.sendObjectToBack(active);
      canvas.requestRenderAll();
      notifyObjectsAndPresence(true);
    };

    const handleDeleteSelected = () => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active) return;
      if (active instanceof ActiveSelection) {
        const members = active.getObjects();
        canvas.discardActiveObject();
        members.forEach((m) => canvas.remove(m));
      } else {
        canvas.remove(active);
        canvas.discardActiveObject();
      }
      canvas.requestRenderAll();
      setHasSelection(false);
      setSelectedBubbleStyle(null);
      setTailHandlePos(null);
      onSelectDialogueFromCanvasRef.current(null);
      notifyObjectsAndPresence(true);
    };

    // === Direct Image Editing Tools (Brush Eraser, Eyedropper, Inpaint Mask & Lasso) ===

    const ensureWorkImageCanvas = useCallback(async (): Promise<HTMLCanvasElement | null> => {
      const srcUrl = pageColorImageUrlRef.current;
      if (!srcUrl) return null;

      if (workImageCanvasRef.current && workImageLoadedUrlRef.current === srcUrl) {
        return workImageCanvasRef.current;
      }

      const htmlImg = await loadHtmlImageDecoded(srcUrl);
      const w = htmlImg.naturalWidth || pageSizeRef.current.width;
      const h = htmlImg.naturalHeight || pageSizeRef.current.height;
      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(htmlImg, 0, 0, w, h);

      workImageCanvasRef.current = offscreen;
      workImageLoadedUrlRef.current = srcUrl;
      return offscreen;
    }, []);

    const ensureInpaintMaskCanvas = useCallback((): HTMLCanvasElement => {
      const { width: pw, height: ph } = pageSizeRef.current;
      if (
        inpaintMaskCanvasRef.current &&
        inpaintMaskCanvasRef.current.width === pw &&
        inpaintMaskCanvasRef.current.height === ph
      ) {
        return inpaintMaskCanvasRef.current;
      }
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = Math.max(1, pw);
      maskCanvas.height = Math.max(1, ph);
      inpaintMaskCanvasRef.current = maskCanvas;
      return maskCanvas;
    }, []);

    const handleChangeToolMode = useCallback(
      (nextMode: CanvasToolMode) => {
        setInpaintError(null);
        setToolMode(nextMode);
        toolModeRef.current = nextMode;

        // Switching to a drawing/inpaint tool automatically leaves panMode so painting works immediately
        if (nextMode !== 'select' && panModeRef.current) {
          setPanMode(false);
          panModeRef.current = false;
        }

        applyCanvasInteractivity(panModeRef.current, nextMode);

        if (nextMode === 'erase-brush' || nextMode === 'eyedropper') {
          void ensureWorkImageCanvas();
        } else if (nextMode === 'inpaint-brush' || nextMode === 'inpaint-lasso') {
          ensureInpaintMaskCanvas();
        }

        window.requestAnimationFrame(() => {
          syncTailHandleOverlay();
          redrawToolOverlay();
        });
      },
      [applyCanvasInteractivity, ensureInpaintMaskCanvas, ensureWorkImageCanvas, redrawToolOverlay, syncTailHandleOverlay]
    );

    const pushImageUndoSnapshot = useCallback((prevUrl: string, width: number, height: number) => {
      const next = [...imageUndoStackRef.current, { dataUrl: prevUrl, width, height }];
      if (next.length > 12) next.shift();
      imageUndoStackRef.current = next;
      setImageUndoCount(next.length);
    }, []);

    const handleUndoImageEdit = useCallback(() => {
      const stack = imageUndoStackRef.current;
      if (stack.length === 0) return;
      const prev = stack[stack.length - 1];
      imageUndoStackRef.current = stack.slice(0, -1);
      setImageUndoCount(imageUndoStackRef.current.length);

      skipNextAutoFitRef.current = true;
      workImageCanvasRef.current = null;
      workImageLoadedUrlRef.current = null;
      onLoadColorImageRef.current(
        prev.dataUrl,
        pageColorFileNameRef.current || 'edited.png',
        prev.width,
        prev.height
      );
    }, []);

    const handleClearInpaintMask = useCallback(() => {
      if (inpaintMaskCanvasRef.current) {
        const ctx = inpaintMaskCanvasRef.current.getContext('2d');
        ctx?.clearRect(
          0,
          0,
          inpaintMaskCanvasRef.current.width,
          inpaintMaskCanvasRef.current.height
        );
      }
      lassoPointsRef.current = [];
      setHasInpaintMask(false);
      setInpaintError(null);
      redrawToolOverlay();
    }, [redrawToolOverlay]);

    const handleRunInpaint = useCallback(async () => {
      const currentUrl = pageColorImageUrlRef.current;
      const maskCanvas = inpaintMaskCanvasRef.current;
      if (!currentUrl || !maskCanvas || isInpainting) return;

      setIsInpainting(true);
      setInpaintError(null);
      try {
        const result = await inpaintImageWithMask({
          imageDataUrl: currentUrl,
          maskCanvas,
        });

        pushImageUndoSnapshot(
          currentUrl,
          pageSizeRef.current.width,
          pageSizeRef.current.height
        );

        // Clear mask cleanly after successful inpaint
        const mCtx = maskCanvas.getContext('2d');
        mCtx?.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
        lassoPointsRef.current = [];
        setHasInpaintMask(false);

        skipNextAutoFitRef.current = true;
        workImageCanvasRef.current = null;
        workImageLoadedUrlRef.current = null;
        onLoadColorImageRef.current(
          result.resultDataUrl,
          pageColorFileNameRef.current || 'inpainted.png',
          pageSizeRef.current.width,
          pageSizeRef.current.height
        );
        redrawToolOverlay();
      } catch (err) {
        setInpaintError(
          err instanceof Error ? err.message : 'Không thể xử lý xóa bong bóng lúc này.'
        );
      } finally {
        setIsInpainting(false);
      }
    }, [isInpainting, pushImageUndoSnapshot, redrawToolOverlay]);

    const screenClientToImagePoint = useCallback((clientX: number, clientY: number) => {
      const container = containerRef.current;
      const canvas = fabricRef.current;
      if (!container || !canvas) return null;
      const rect = container.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
      const inv = util.invertTransform(vpt);
      const pt = util.transformPoint(new Point(sx, sy), inv);
      return { screenX: sx, screenY: sy, imgX: pt.x, imgY: pt.y };
    }, []);

    const drawBrushSegment = (
      ctx: CanvasRenderingContext2D,
      from: { x: number; y: number },
      to: { x: number; y: number },
      size: number,
      color: string
    ) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = size;
      if (Math.hypot(to.x - from.x, to.y - from.y) < 0.5) {
        ctx.beginPath();
        ctx.arc(to.x, to.y, size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
      ctx.restore();
    };

    const handleOverlayPointerDown = async (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0 || panModeRef.current || spaceHeldRef.current) return;
      const mode = toolModeRef.current;
      if (mode === 'select' || !pageColorImageUrlRef.current) return;

      const coords = screenClientToImagePoint(e.clientX, e.clientY);
      if (!coords) return;

      e.preventDefault();
      e.stopPropagation();

      if (mode === 'eyedropper') {
        const workCanvas = await ensureWorkImageCanvas();
        if (!workCanvas) return;
        const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        const sampledHex = sampleCanvasColorHex(
          ctx,
          coords.imgX,
          coords.imgY,
          workCanvas.width,
          workCanvas.height
        );
        setEraseBrushColor(sampledHex);
        eraseBrushColorRef.current = sampledHex;
        setToolMode('erase-brush');
        toolModeRef.current = 'erase-brush';
        redrawToolOverlay();
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      activeDrawPointerIdRef.current = e.pointerId;

      if (mode === 'erase-brush') {
        const workCanvas = await ensureWorkImageCanvas();
        if (!workCanvas) return;
        const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        isDrawingToolRef.current = true;
        const pt = { x: coords.imgX, y: coords.imgY };
        lastImagePointRef.current = pt;
        drawBrushSegment(ctx, pt, pt, eraseBrushSizeRef.current, eraseBrushColorRef.current);
        redrawToolOverlay();
      } else if (mode === 'inpaint-brush') {
        const maskCanvas = ensureInpaintMaskCanvas();
        const ctx = maskCanvas.getContext('2d');
        if (!ctx) return;
        isDrawingToolRef.current = true;
        const pt = { x: coords.imgX, y: coords.imgY };
        lastImagePointRef.current = pt;
        drawBrushSegment(ctx, pt, pt, inpaintBrushSizeRef.current, '#EC4899');
        setHasInpaintMask(true);
        redrawToolOverlay();
      } else if (mode === 'inpaint-lasso') {
        ensureInpaintMaskCanvas();
        isDrawingToolRef.current = true;
        lassoPointsRef.current = [{ x: coords.imgX, y: coords.imgY }];
        redrawToolOverlay();
      }
    };

    const handleOverlayPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const coords = screenClientToImagePoint(e.clientX, e.clientY);
      if (!coords) return;

      hoverScreenPosRef.current = { x: coords.screenX, y: coords.screenY };

      const mode = toolModeRef.current;

      if (mode === 'eyedropper' && workImageCanvasRef.current) {
        const ctx = workImageCanvasRef.current.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          eyedropperHoverHexRef.current = sampleCanvasColorHex(
            ctx,
            coords.imgX,
            coords.imgY,
            workImageCanvasRef.current.width,
            workImageCanvasRef.current.height
          );
        }
      }

      if (isDrawingToolRef.current && activeDrawPointerIdRef.current === e.pointerId) {
        const pt = { x: coords.imgX, y: coords.imgY };
        if (mode === 'erase-brush' && workImageCanvasRef.current) {
          const ctx = workImageCanvasRef.current.getContext('2d', { willReadFrequently: true });
          if (ctx && lastImagePointRef.current) {
            drawBrushSegment(
              ctx,
              lastImagePointRef.current,
              pt,
              eraseBrushSizeRef.current,
              eraseBrushColorRef.current
            );
          }
          lastImagePointRef.current = pt;
        } else if (mode === 'inpaint-brush' && inpaintMaskCanvasRef.current) {
          const ctx = inpaintMaskCanvasRef.current.getContext('2d');
          if (ctx && lastImagePointRef.current) {
            drawBrushSegment(
              ctx,
              lastImagePointRef.current,
              pt,
              inpaintBrushSizeRef.current,
              '#EC4899'
            );
          }
          lastImagePointRef.current = pt;
        } else if (mode === 'inpaint-lasso') {
          const prev = lassoPointsRef.current[lassoPointsRef.current.length - 1];
          if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 3) {
            lassoPointsRef.current.push(pt);
          }
        }
      }

      redrawToolOverlay();
    };

    const handleOverlayPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isDrawingToolRef.current || activeDrawPointerIdRef.current !== e.pointerId) return;

      isDrawingToolRef.current = false;
      activeDrawPointerIdRef.current = null;
      lastImagePointRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }

      const mode = toolModeRef.current;

      if (mode === 'erase-brush' && workImageCanvasRef.current && pageColorImageUrlRef.current) {
        const prevUrl = pageColorImageUrlRef.current;
        const w = workImageCanvasRef.current.width;
        const h = workImageCanvasRef.current.height;
        pushImageUndoSnapshot(prevUrl, w, h);

        // Commit lossless PNG at 100% original resolution without resetting zoom/pan
        const nextPng = workImageCanvasRef.current.toDataURL('image/png');
        skipNextAutoFitRef.current = true;
        workImageLoadedUrlRef.current = nextPng;
        onLoadColorImageRef.current(
          nextPng,
          pageColorFileNameRef.current || 'edited.png',
          w,
          h
        );
      } else if (mode === 'inpaint-lasso' && inpaintMaskCanvasRef.current) {
        const pts = lassoPointsRef.current;
        if (pts.length >= 3) {
          const ctx = inpaintMaskCanvasRef.current.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) {
              ctx.lineTo(pts[i].x, pts[i].y);
            }
            ctx.closePath();
            ctx.fillStyle = '#EC4899';
            ctx.fill();
            ctx.restore();
            setHasInpaintMask(true);
          }
        }
        lassoPointsRef.current = [];
      }

      redrawToolOverlay();
    };

    const handleOverlayWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      const canvas = fabricRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = container.getBoundingClientRect();
      let nextZoom = canvas.getZoom() * Math.pow(0.9985, e.deltaY);
      nextZoom = Math.max(0.12, Math.min(5, nextZoom));
      canvas.zoomToPoint(new Point(e.clientX - rect.left, e.clientY - rect.top), nextZoom);
      updateViewportOverlayRect();
    };

    const zoomByFactor = (factor: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const nextZoom = Math.max(0.12, Math.min(5, canvas.getZoom() * factor));
      canvas.zoomToPoint(new Point(canvas.getWidth() / 2, canvas.getHeight() / 2), nextZoom);
      updateViewportOverlayRect();
    };

    useImperativeHandle(
      ref,
      () => ({
        pushDialogue(item: DialogueItem, forceNew = false) {
          const canvas = fabricRef.current;
          if (!canvas) return;

          if (!forceNew) {
            const existing = canvas
              .getObjects()
              .find(
                (o): o is ComicTextbox =>
                  o instanceof Textbox && (o as ComicTextbox).dialogueId === item.id
              );
            if (existing) {
              const centerBefore = existing.getCenterPoint();
              existing.rawText = item.text;
              existing.set(
                'text',
                existing.isUppercase ? item.text.toLocaleUpperCase('vi-VN') : item.text
              );
              existing.initDimensions();
              existing.setPositionByOrigin(centerBefore, 'center', 'center');
              existing.setCoords();
              if (!panModeRef.current && toolModeRef.current === 'select') {
                canvas.setActiveObject(existing);
                setHasSelection(true);
                setSelectedBubbleStyle(null);
                setTailHandlePos(null);
                setActiveStyle(extractStyleFromTextbox(existing));
              }
              canvas.requestRenderAll();
              notifyObjectsAndPresence(true);
              return;
            }
          }

          const tb = createTextboxForDialogue(item, canvas.getObjects().length);
          if (panModeRef.current || toolModeRef.current !== 'select') {
            tb.selectable = false;
            tb.evented = false;
          }
          canvas.add(tb);
          if (!panModeRef.current && toolModeRef.current === 'select') {
            canvas.setActiveObject(tb);
            setHasSelection(true);
            setSelectedBubbleStyle(null);
            setTailHandlePos(null);
            setActiveStyle(extractStyleFromTextbox(tb));
          }
          canvas.requestRenderAll();
          notifyObjectsAndPresence(true);
        },

        pushAllDialogues(items: DialogueItem[]) {
          const canvas = fabricRef.current;
          if (!canvas || items.length === 0) return;

          const existingByDialogueId = new Map<string, ComicTextbox>();
          for (const obj of canvas.getObjects()) {
            if (obj instanceof Textbox && (obj as ComicTextbox).dialogueId) {
              existingByDialogueId.set((obj as ComicTextbox).dialogueId!, obj as ComicTextbox);
            }
          }

          let lastObj: ComicTextbox | null = null;
          items.forEach((item, idx) => {
            const existing = existingByDialogueId.get(item.id);
            if (existing) {
              const centerBefore = existing.getCenterPoint();
              existing.rawText = item.text;
              existing.set(
                'text',
                existing.isUppercase ? item.text.toLocaleUpperCase('vi-VN') : item.text
              );
              existing.initDimensions();
              existing.setPositionByOrigin(centerBefore, 'center', 'center');
              existing.setCoords();
              lastObj = existing;
            } else {
              const tb = createTextboxForDialogue(item, idx);
              if (panModeRef.current || toolModeRef.current !== 'select') {
                tb.selectable = false;
                tb.evented = false;
              }
              canvas.add(tb);
              lastObj = tb;
            }
          });

          if (lastObj && !panModeRef.current && toolModeRef.current === 'select') {
            canvas.setActiveObject(lastObj);
            setHasSelection(true);
            setSelectedBubbleStyle(null);
            setTailHandlePos(null);
            setActiveStyle(extractStyleFromTextbox(lastObj));
          }
          canvas.requestRenderAll();
          notifyObjectsAndPresence(true);
        },

        syncDialogueTextFromEditor(dialogueId: string, newText: string) {
          const canvas = fabricRef.current;
          if (!canvas) return;
          let changed = false;
          for (const obj of canvas.getObjects()) {
            if (obj instanceof Textbox && (obj as ComicTextbox).dialogueId === dialogueId) {
              const tb = obj as ComicTextbox;
              const centerBefore = tb.getCenterPoint();
              tb.rawText = newText;
              tb.set('text', tb.isUppercase ? newText.toLocaleUpperCase('vi-VN') : newText);
              tb.initDimensions();
              tb.setPositionByOrigin(centerBefore, 'center', 'center');
              tb.setCoords();
              changed = true;
            }
          }
          if (changed) {
            canvas.requestRenderAll();
            notifyObjectsAndPresence(false);
          }
        },

        selectByDialogueId(dialogueId: string) {
          const canvas = fabricRef.current;
          if (!canvas) return;
          if (panModeRef.current || toolModeRef.current !== 'select') {
            setPanMode(false);
            panModeRef.current = false;
            setToolMode('select');
            toolModeRef.current = 'select';
            applyCanvasInteractivity(false, 'select');
            redrawToolOverlay();
          }
          const match = (canvas.getObjects() as CanvasLayerObject[]).find(
            (o): o is ComicTextbox => o instanceof Textbox && (o as ComicTextbox).dialogueId === dialogueId
          );
          if (match) {
            canvas.setActiveObject(match);
            canvas.requestRenderAll();
            setHasSelection(true);
            setSelectedBubbleStyle(null);
            setTailHandlePos(null);
            setActiveStyle(extractStyleFromTextbox(match));
          }
        },

        getSerializedObjects() {
          return getSerializedFromCanvas();
        },

        flushCanvasState() {
          const canvas = fabricRef.current;
          if (!canvas || isHydratingPageRef.current) return null;
          const active = canvas.getActiveObject();
          if (active && active instanceof Textbox && active.isEditing) {
            active.exitEditing();
          }
          canvas.requestRenderAll();
          return getSerializedFromCanvas();
        },
      }),
      [
        applyCanvasInteractivity,
        createTextboxForDialogue,
        getSerializedFromCanvas,
        notifyObjectsAndPresence,
        redrawToolOverlay,
      ]
    );

    const activeWatermarkSrc = getActiveWatermarkSrc(watermarkConfig);

    const canvasCursorClass = isActivelyPanning
      ? 'cursor-grabbing'
      : panMode || isSpaceHeld
        ? 'cursor-grab'
        : '';

    return (
      <section
        onMouseDown={onFocusPanel}
        className="w-full h-full flex flex-col bg-[#1E2025] overflow-hidden relative min-w-0"
      >
        {/* Active paste target bar */}
        <div
          className={`h-[2px] w-full shrink-0 transition-colors ${
            isFocused ? 'bg-[#F59E0B]' : 'bg-transparent'
          }`}
        />

        {/* Panel Header: Color Image Import + Hand Pan Mode + Viewport Controls */}
        <div className="min-h-10 shrink-0 px-2.5 py-1.5 bg-[#1E2025] border-b border-[#2E323B] flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold text-[#F3F4F6] truncate">
              Khung 2 · Ảnh màu
            </span>
            <span className="text-[10px] text-[#9CA3AF] font-mono-tabular whitespace-nowrap shrink-0">
              · {layerCount} lớp
            </span>
            {page.isCompleted && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#064E3B]/80 border border-[#10B981]/60 text-[9px] font-semibold text-[#6EE7B7] whitespace-nowrap shrink-0">
                <CheckCircle2 className="w-2.5 h-2.5 text-[#10B981] shrink-0" />
                <span>Đã xong</span>
              </span>
            )}
            {isFocused && (
              <span className="text-[10px] text-[#FBBF24] whitespace-nowrap hidden 2xl:inline shrink-0">
                · Ctrl+V
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusPanel();
                onPasteButtonClick();
              }}
              title={
                page.colorImageUrl
                  ? 'Dán thêm mảnh ảnh màu thứ 2 để tự động ghép nối (Ctrl+V không ghi đè ảnh cũ)'
                  : 'Dán ảnh truyện màu từ Clipboard vào Khung 2 (Ctrl+V)'
              }
              className={`h-6 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                page.colorImageUrl
                  ? 'bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border-[#F59E0B]/55 text-[#FBBF24]'
                  : 'bg-[#252831] hover:bg-[#313643] border-[#343A47] text-[#E5E7EB]'
              }`}
            >
              {page.colorImageUrl ? (
                <>
                  <ClipboardPlus className="w-3 h-3 shrink-0" />
                  <span className="hidden 2xl:inline">Dán Ghép Thêm</span>
                  <span className="2xl:hidden">Dán Ghép</span>
                </>
              ) : (
                <>
                  <ClipboardPaste className="w-3 h-3 text-[#F59E0B] shrink-0" />
                  <span>Dán</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              title={page.colorImageUrl ? 'Thay ảnh nền màu khác' : 'Chọn ảnh truyện màu sạch'}
              className="h-6 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {page.colorImageUrl ? (
                <>
                  <RefreshCw className="w-3 h-3 text-[#9CA3AF] shrink-0" />
                  <span className="hidden xl:inline">Thay Ảnh</span>
                  <span className="xl:hidden">Thay</span>
                </>
              ) : (
                <>
                  <Upload className="w-3 h-3 text-[#9CA3AF] shrink-0" />
                  <span className="hidden xl:inline">Chọn Ảnh Màu</span>
                  <span className="xl:hidden">Chọn Ảnh</span>
                </>
              )}
            </button>

            {page.colorImageUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearColorImage();
                }}
                title="Xóa ảnh nền màu khỏi trang này"
                className="h-6 px-1.5 rounded bg-[#EF4444]/15 hover:bg-[#EF4444] border border-[#EF4444]/40 text-[#FCA5A5] hover:text-white inline-flex items-center gap-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}

            <div className="w-px h-4 bg-[#2E323B] hidden sm:block shrink-0" />

            {/* ✋ Kéo/Zoom Nền (Pan Canvas Hand Mode vs Select Text Mode) */}
            <button
              type="button"
              disabled={!page.colorImageUrl}
              onClick={togglePanMode}
              title={
                panMode
                  ? 'Đang bật Kéo/Zoom Nền — Giữ chuột trái để kéo trượt vùng nhìn tự do. Bấm lại để chuyển về chọn khung chữ.'
                  : 'Bật Chế độ Kéo/Zoom Nền để kéo di chuyển ảnh tự do bằng chuột trái (hoặc giữ Space + Kéo bất cứ lúc nào)'
              }
              className={`h-6 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 disabled:opacity-35 disabled:pointer-events-none cursor-pointer ${
                panMode
                  ? 'bg-[#F59E0B] text-[#111317] border-[#F59E0B] font-semibold'
                  : 'bg-[#191B20] hover:bg-[#2A2E37] text-[#D1D5DB] border-[#2E323B]'
              }`}
            >
              {panMode ? (
                <Hand className="w-3 h-3 shrink-0" />
              ) : (
                <Lock className="w-3 h-3 text-[#9CA3AF] shrink-0" />
              )}
              <span className="hidden 2xl:inline">
                {panMode ? 'Đang Kéo Nền' : 'Kéo/Zoom Nền'}
              </span>
              <span className="2xl:hidden">{panMode ? 'Kéo Nền' : 'Kéo/Zoom'}</span>
            </button>

            <div className="w-px h-4 bg-[#2E323B] hidden sm:block shrink-0" />

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Hoàn tác (Ctrl+Z)"
                className="w-6 h-6 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Làm lại (Ctrl+Y)"
                className="w-6 h-6 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="w-px h-4 bg-[#2E323B] hidden sm:block shrink-0" />

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => zoomByFactor(0.85)}
                title="Thu nhỏ vùng nhìn"
                className="w-6 h-6 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-9 text-center text-[10px] text-[#9CA3AF] font-mono-tabular">
                {zoomPct}%
              </span>
              <button
                type="button"
                onClick={() => zoomByFactor(1.18)}
                title="Phóng to vùng nhìn"
                className="w-6 h-6 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={centerCurrentZoomViewport}
                title="Căn giữa ảnh tại mức Zoom hiện tại"
                className="w-6 h-6 rounded flex items-center justify-center text-[#F59E0B] hover:bg-[#2A2E37] cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitCanvasToViewport}
                title="Căn vừa toàn khung (Fit)"
                className="w-6 h-6 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Speech Bubbles + Image Erase/Inpaint Toolbar */}
        <CanvasImageToolsBar
          hasImage={Boolean(page.colorImageUrl)}
          toolMode={toolMode}
          onChangeToolMode={handleChangeToolMode}
          onAddSpeechBubble={handleAddSpeechBubble}
          eraseBrushSize={eraseBrushSize}
          onChangeEraseBrushSize={(sz) => {
            setEraseBrushSize(sz);
            eraseBrushSizeRef.current = sz;
            redrawToolOverlay();
          }}
          eraseBrushColor={eraseBrushColor}
          onChangeEraseBrushColor={(c) => {
            setEraseBrushColor(c);
            eraseBrushColorRef.current = c;
            redrawToolOverlay();
          }}
          inpaintBrushSize={inpaintBrushSize}
          onChangeInpaintBrushSize={(sz) => {
            setInpaintBrushSize(sz);
            inpaintBrushSizeRef.current = sz;
            redrawToolOverlay();
          }}
          hasInpaintMask={hasInpaintMask}
          isInpainting={isInpainting}
          inpaintError={inpaintError}
          onDismissInpaintError={() => setInpaintError(null)}
          onRunInpaint={() => void handleRunInpaint()}
          onClearInpaintMask={handleClearInpaintMask}
          imageUndoCount={imageUndoCount}
          onUndoImageEdit={handleUndoImageEdit}
          selectedBubbleStyle={selectedBubbleStyle}
          onChangeBubbleStyle={handleChangeBubbleStyle}
          onDeleteSelectedBubble={handleDeleteSelected}
        />

        {/* Fixed Text Formatting Toolbar */}
        <TextFormattingToolbar
          hasSelection={(hasSelection || Boolean(selectedBubbleStyle)) && !panMode && toolMode === 'select'}
          style={activeStyle}
          defaultFontPref={defaultFontPref}
          justPinnedLabel={justPinnedLabel}
          onChangeStyle={handleChangeStyle}
          onPinAsDefaultFont={handlePinAsDefaultFont}
          customFonts={customFonts}
          onUploadFont={onUploadFont}
          onDeleteCustomFont={onDeleteCustomFont}
          onAddNewTextbox={addQuickStandaloneTextbox}
          onBringToFront={handleBringToFront}
          onSendToBack={handleSendToBack}
          onDuplicate={() => void duplicateActiveObject()}
          onDeleteSelected={handleDeleteSelected}
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleColorImageFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Interactive Fabric.js Canvas Workspace */}
        <div
          ref={containerRef}
          onPointerDownCapture={handleContainerPointerDownCapture}
          onContextMenu={(e) => e.preventDefault()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsFileDragOver(true);
          }}
          onDragLeave={() => setIsFileDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsFileDragOver(false);
            onFocusPanel();
            void handleColorImageFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex-1 relative overflow-hidden studio-checkerboard touch-none select-none ${canvasCursorClass} ${
            isFileDragOver ? 'ring-2 ring-inset ring-[#3B82F6]' : ''
          }`}
        >
          <canvas ref={canvasElRef} className="block" />

          {/* Interactive Brush Eraser / Eyedropper / Inpaint Mask Overlay Canvas */}
          {page.colorImageUrl && toolMode !== 'select' && !stitchSession && (
            <canvas
              ref={toolOverlayCanvasRef}
              onPointerDown={(e) => void handleOverlayPointerDown(e)}
              onPointerMove={handleOverlayPointerMove}
              onPointerUp={handleOverlayPointerUp}
              onPointerCancel={handleOverlayPointerUp}
              onPointerLeave={() => {
                hoverScreenPosRef.current = null;
                redrawToolOverlay();
              }}
              onWheel={handleOverlayWheel}
              className={`absolute inset-0 w-full h-full z-15 ${
                panMode || isSpaceHeld || isActivelyPanning
                  ? 'pointer-events-none'
                  : toolMode === 'eyedropper'
                    ? 'cursor-crosshair'
                    : toolMode === 'inpaint-lasso'
                      ? 'cursor-crosshair'
                      : 'cursor-none'
              }`}
            />
          )}

          {/* Draggable Speech Bubble Tail Tip Handle */}
          {tailHandlePos && toolMode === 'select' && !panMode && !stitchSession && (
            <div
              onPointerDown={handleTailHandlePointerDown}
              onPointerMove={handleTailHandlePointerMove}
              onPointerUp={handleTailHandlePointerUp}
              onPointerCancel={handleTailHandlePointerUp}
              title="Kéo chấm cam để chỉnh hướng & độ dài đuôi bong bóng thoại"
              style={{
                left: `${tailHandlePos.x}px`,
                top: `${tailHandlePos.y}px`,
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute z-20 w-4 h-4 rounded-full bg-[#F59E0B] border-2 border-white shadow-[0_0_0_2px_rgba(17,24,39,0.75)] hover:scale-125 transition-transform cursor-grab active:cursor-grabbing"
            />
          )}

          {/* Non-blocking Live Watermark Preview Overlay */}
          {showWatermarkPreview && page.colorImageUrl && activeWatermarkSrc && viewportRect.width > 0 && (
            <div
              style={{
                left: `${viewportRect.left}px`,
                top: `${viewportRect.top}px`,
                width: `${viewportRect.width}px`,
                height: `${viewportRect.height}px`,
              }}
              className="absolute pointer-events-none overflow-hidden z-10"
            >
              <img
                src={activeWatermarkSrc}
                alt="Xem trước lớp Logo Watermark"
                style={{
                  width: `${watermarkConfig.scalePercent}%`,
                  opacity: watermarkConfig.opacityPercent / 100,
                  left: `${watermarkConfig.posXPercent}%`,
                  top: `${watermarkConfig.posYPercent}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                className="absolute pointer-events-none select-none object-contain"
              />
            </div>
          )}

          {/* Watermark Preview Toggle Switch at Top-Right Corner of Canvas */}
          {page.colorImageUrl && (
            <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!activeWatermarkSrc) {
                    onOpenWatermarkModal();
                    return;
                  }
                  setShowWatermarkPreview((v) => !v);
                }}
                title={
                  activeWatermarkSrc
                    ? 'Bật/tắt xem trước lớp Logo Watermark giữa trang (không cản trở bấm chọn chữ)'
                    : 'Chưa có Logo — Nhấn để mở Cài Đặt Logo Watermark'
                }
                className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 border shadow-lg transition-colors cursor-pointer ${
                  showWatermarkPreview && activeWatermarkSrc
                    ? 'bg-[#F59E0B] text-[#111317] border-[#F59E0B]'
                    : 'bg-[#1E2025]/92 hover:bg-[#2A2E37] text-[#E5E7EB] border-[#383E4C]'
                }`}
              >
                {showWatermarkPreview && activeWatermarkSrc ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-[#9CA3AF]" />
                )}
                <span>Xem trước vị trí Logo</span>
              </button>
            </div>
          )}

          {/* Empty state overlay when no color page uploaded yet */}
          {!page.colorImageUrl && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="pointer-events-auto mx-6 max-w-sm w-full p-6 rounded-lg border border-dashed border-[#383E4A] hover:border-[#F59E0B] bg-[#16181D]/92 transition-colors flex flex-col items-center text-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#232730] border border-[#2E323B] flex items-center justify-center text-[#9CA3AF]">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#F3F4F6]">
                    Nhập trang truyện màu sạch (Khung 2)
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    Kéo thả ảnh màu không chữ vào đây, nhấn <strong className="text-[#E5E7EB]">Ctrl + V</strong> để dán nhanh, hoặc chọn tệp từ máy.
                  </p>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-1.5 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[11px] font-semibold text-white transition-colors cursor-pointer"
                  >
                    + Chọn Ảnh Màu
                  </button>
                  <button
                    type="button"
                    onClick={onPasteButtonClick}
                    className="px-3.5 py-1.5 rounded-md bg-[#262B35] hover:bg-[#323846] border border-[#383F4E] text-[11px] font-medium text-[#E5E7EB] transition-colors cursor-pointer"
                  >
                    Dán (Ctrl+V)
                  </button>
                </div>
              </div>
            </div>
          )}

          {isFileDragOver && (
            <div className="absolute inset-0 bg-[#3B82F6]/12 backdrop-blur-[1px] flex items-center justify-center pointer-events-none z-20">
              <div className="px-4 py-2 rounded-md bg-[#1E2025] border border-[#3B82F6] text-xs font-semibold text-[#F3F4F6]">
                Thả trang truyện màu vào Khung 2
              </div>
            </div>
          )}

          {/* Bottom bar: Pan hint + Resolution on left, Prominent Emerald Save & Next on bottom-right */}
          {!stitchSession && (
            <div className="absolute bottom-2.5 left-2.5 right-2.5 z-20 flex items-end justify-between gap-2 pointer-events-none">
              {page.colorImageUrl ? (
                <div className="flex items-center gap-1.5 min-w-0 max-w-[62%] text-[10px] text-[#9CA3AF]">
                  <span className="bg-[#121316]/88 border border-[#2E323B] rounded px-2 py-1 font-mono-tabular shrink-0 text-[#D1D5DB]">
                    {page.colorWidth}×{page.colorHeight}
                  </span>
                  {Math.max(page.colorWidth || 0, page.colorHeight || 0) > 0 &&
                    Math.max(page.colorWidth || 0, page.colorHeight || 0) < 1000 && (
                      <span
                        title="Ảnh nền tải lên đang có độ phân giải nhỏ. Chữ gõ mới sẽ tự động nâng nét vector khi xuất PNG, còn ảnh/chữ cũ có sẵn trong ảnh nền cần bản scan gốc lớn hơn (từ 1200px trở lên) để phóng to không bị mờ."
                        className="bg-amber-500/15 border border-amber-500/40 rounded px-2 py-1 text-amber-300 font-medium shrink-0"
                      >
                        Ảnh gốc nhỏ · Tự nâng nét chữ khi xuất PNG
                      </span>
                    )}
                  <span className="bg-[#121316]/88 border border-[#2E323B] rounded px-2 py-1 truncate hidden xl:inline-block">
                    {panMode
                      ? 'Kéo/Zoom Nền: Giữ chuột trái kéo ảnh · Lăn chuột Zoom'
                      : 'Space + Kéo trái / Chuột phải kéo vùng nhìn · Ctrl+V dán ghép thêm'}
                  </span>
                </div>
              ) : (
                <div />
              )}

              <button
                type="button"
                disabled={!page.colorImageUrl || isSavingPage}
                onClick={(e) => {
                  e.stopPropagation();
                  onSaveCompleteAndNext();
                }}
                title="Lưu hoàn thiện trang hiện tại vào bộ nhớ & tự động chuyển sang trang tiếp theo"
                className={`pointer-events-auto h-9 px-3.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 shadow-xl transition-colors whitespace-nowrap shrink-0 ${
                  page.colorImageUrl && !isSavingPage
                    ? 'bg-[#10B981] hover:bg-[#059669] text-[#052E16] border border-[#34D399]/70 cursor-pointer'
                    : 'bg-[#182620]/90 text-[#6B7280] border border-[#2E323B] cursor-not-allowed'
                }`}
              >
                {isSavingPage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Save className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {isSavingPage ? 'Đang lưu trang...' : 'Lưu Hoàn Thành & Sang Trang Mới'}
                </span>
                <span className="sm:hidden">
                  {isSavingPage ? 'Đang lưu...' : 'Lưu & Trang Tiếp'}
                </span>
                {!isSavingPage && <ArrowRight className="w-3.5 h-3.5 shrink-0" />}
              </button>
            </div>
          )}

          {/* Interactive Multi-Paste Stitch Composer Overlay */}
          {stitchSession && (
            <ImageStitchOverlay
              panelLabel="Khung 2"
              session={stitchSession}
              isFocused={isFocused}
              isCommitting={isCommittingStitch}
              doubleSpreadPreviewLabel={doubleSpreadPreviewLabel}
              alreadyDoubleSpread={page.isDoubleSpread}
              onUpdateSession={onUpdateStitchSession}
              onCommit={onCommitStitch}
              onReplaceInstead={onReplaceStitchInstead}
              onCancel={onCancelStitch}
            />
          )}
        </div>
      </section>
    );
  }
);
