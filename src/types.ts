export type DialogueCategory = 'normal' | 'shout' | 'thought' | 'narration' | 'sfx';

export type ReadingDirection = 'rtl' | 'ltr';

export type ActivePanel = 'source' | 'color';

export type StitchDirection = 'left' | 'right' | 'bottom';

export interface StitchSession {
  baseImageUrl: string;
  baseWidth: number;
  baseHeight: number;
  baseFileName: string;
  addedImageUrl: string;
  addedWidth: number;
  addedHeight: number;
  addedFileName: string;
  direction: StitchDirection;
  offsetX: number;
  offsetY: number;
  applyDoubleSpreadNumbering: boolean;
}

export interface DialogueItem {
  id: string;
  text: string;
  category: DialogueCategory;
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 space */
  box?: [number, number, number, number];
  pushedToCanvas?: boolean;
}

export interface TextStyleState {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  charSpacing: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  uppercase: boolean;
  textAlign: 'left' | 'center' | 'right';
  fill: string;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
}

export interface DefaultFontPreference extends TextStyleState {
  fontDisplayName: string;
  hasUserCustomized: boolean;
}

export type AutoSaveStatus = 'idle' | 'saving' | 'saved';

export type SpeechBubbleVariant = 'oval' | 'shout' | 'thought' | 'narration';

export interface SerializedTextbox {
  /** Discriminator: omitted or 'textbox' = dialogue text layer; 'bubble' = interactive vector speech bubble */
  objectKind?: 'textbox' | 'bubble';
  text: string;
  /** Legacy / fallback absolute pixel coordinates in original color-image space */
  left: number;
  top: number;
  width: number;
  height?: number;
  /** Exact normalized percentage coordinates (0..100) relative to original color image dimensions */
  xPercent?: number;
  yPercent?: number;
  widthPercent?: number;
  heightPercent?: number;
  angle: number;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  charSpacing: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  textAlign: 'left' | 'center' | 'right';
  fill: string;
  stroke: string | null;
  strokeWidth: number;
  shadow: boolean;
  dialogueId?: string;
  rawText: string;
  isUppercase: boolean;
  strokeEnabledFlag: boolean;
  savedStrokeColor: string;
  savedStrokeWidth: number;
  /** Optional Speech Bubble metadata (used when objectKind === 'bubble', or bubbleId to pair text with its bubble) */
  bubbleId?: string;
  bubbleVariant?: SpeechBubbleVariant;
  bubbleFill?: string;
  bubbleStroke?: string;
  bubbleStrokeWidth?: number;
  tailEnabled?: boolean;
  /** Tail tip position normalized relative to half-width / half-height (e.g. 0.4, 1.55) */
  tailTipXRatio?: number;
  tailTipYRatio?: number;
}

export interface BackgroundTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
}

export interface PageNamingConfig {
  prefix: string;
  startNumber: string;
}

export interface ComicPage {
  id: string;
  name: string;
  isDoubleSpread?: boolean;
  isCompleted: boolean;
  completedAt?: number;
  renderedCleanDataUrl?: string | null;
  renderedThumbDataUrl?: string | null;
  sourceImageUrl: string | null;
  sourceFileName: string;
  sourceRotation: number;
  colorImageUrl: string | null;
  colorFileName: string;
  colorWidth: number;
  colorHeight: number;
  bgTransform: BackgroundTransform;
  dialogues: DialogueItem[];
  readingDirection: ReadingDirection;
  canvasObjects: SerializedTextbox[];
}

export interface WatermarkConfig {
  rawDataUrl: string | null;
  processedDataUrl: string | null;
  fileName: string;
  removeBackground: boolean;
  bgTolerance: number; // 10..80, default 36
  scalePercent: number; // 15..60, default 35
  opacityPercent: number; // 10..100, default 35
  posXPercent: number; // 0..100, default 50
  posYPercent: number; // 0..100, default 50
}

export interface CustomFontRecord {
  id: string;
  name: string;
  family: string;
  dataUrl: string;
  fileName: string;
}

export interface CanvasImageMeta {
  width: number;
  height: number;
  fileName: string;
}

export interface ProjectState {
  seriesTitle: string;
  pages: ComicPage[];
  activePageId: string;
  pageNaming?: PageNamingConfig;
  updatedAt?: number;
}
