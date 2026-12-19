import { DEFAULT_TEXT_STYLE } from '../constants/fonts';
import type { ComicPage, DefaultFontPreference, ProjectState, WatermarkConfig } from '../types';

const DB_NAME = 'comic_typesetter_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const PROJECT_KEY = 'current_project_v1';
const WATERMARK_STORAGE_KEY = 'comic_typesetter_watermark_v1';
const DEFAULT_FONT_STORAGE_KEY = 'comic_default_font';

export const INITIAL_DEFAULT_FONT_PREF: DefaultFontPreference = {
  ...DEFAULT_TEXT_STYLE,
  fontDisplayName: DEFAULT_TEXT_STYLE.fontFamily,
  hasUserCustomized: false,
};

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  rawDataUrl: null,
  processedDataUrl: null,
  fileName: '',
  removeBackground: true,
  bgTolerance: 36,
  scalePercent: 35,
  opacityPercent: 35,
  posXPercent: 50,
  posYPercent: 50,
};

export function createEmptyPage(name = 'Trang 001'): ComicPage {
  return {
    id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    isCompleted: false,
    renderedCleanDataUrl: null,
    renderedThumbDataUrl: null,
    sourceImageUrl: null,
    sourceFileName: '',
    sourceRotation: 0,
    colorImageUrl: null,
    colorFileName: '',
    colorWidth: 0,
    colorHeight: 0,
    bgTransform: { offsetX: 0, offsetY: 0, scale: 1 },
    dialogues: [],
    readingDirection: 'rtl',
    canvasObjects: [],
  };
}

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không thể mở IndexedDB.'));
  });
}

export async function loadProjectFromIndexedDB(): Promise<ProjectState | null> {
  try {
    const db = await openStudioDb();
    return await new Promise<ProjectState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PROJECT_KEY);
      req.onsuccess = () => {
        const data = req.result as ProjectState | undefined;
        if (data && Array.isArray(data.pages) && data.pages.length > 0) {
          const prefix = data.pageNaming?.prefix ?? 'Trang ';
          const startStr = data.pageNaming?.startNumber ?? '001';
          const digits = startStr.replace(/[^0-9]/g, '') || '001';
          const startInt = parseInt(digits, 10);
          const padLen = digits.length;

          const migratedPages: ComicPage[] = data.pages.map((p, idx) => ({
            ...p,
            name:
              typeof p.name === 'string' && p.name.trim().length > 0
                ? p.name
                : `${prefix}${String(startInt + idx).padStart(padLen, '0')}`,
            isCompleted: Boolean(p.isCompleted),
          }));

          resolve({
            ...data,
            pages: migratedPages,
            pageNaming: data.pageNaming ?? { prefix: 'Trang ', startNumber: '001' },
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveProjectToIndexedDB(state: ProjectState): Promise<void> {
  try {
    const db = await openStudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(state, PROJECT_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.error('IndexedDB auto-save error:', err);
  }
}

export function loadWatermarkConfig(): WatermarkConfig {
  try {
    const raw = localStorage.getItem(WATERMARK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WATERMARK_CONFIG };
    const parsed = JSON.parse(raw) as Partial<WatermarkConfig>;
    return {
      ...DEFAULT_WATERMARK_CONFIG,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_WATERMARK_CONFIG };
  }
}

export function saveWatermarkConfig(config: WatermarkConfig): void {
  try {
    localStorage.setItem(WATERMARK_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // If processed + raw are large, attempt to store trimmed version
    console.warn('Watermark config exceeds localStorage quota.');
  }
}

export function loadDefaultFontPreference(): DefaultFontPreference {
  try {
    const raw = localStorage.getItem(DEFAULT_FONT_STORAGE_KEY);
    if (!raw) return { ...INITIAL_DEFAULT_FONT_PREF };
    const parsed = JSON.parse(raw) as Partial<DefaultFontPreference>;
    if (!parsed || typeof parsed.fontFamily !== 'string' || !parsed.fontFamily.trim()) {
      return { ...INITIAL_DEFAULT_FONT_PREF };
    }
    return {
      ...INITIAL_DEFAULT_FONT_PREF,
      ...parsed,
      fontDisplayName: parsed.fontDisplayName || parsed.fontFamily,
    };
  } catch {
    return { ...INITIAL_DEFAULT_FONT_PREF };
  }
}

export function saveDefaultFontPreference(pref: DefaultFontPreference): void {
  try {
    localStorage.setItem(DEFAULT_FONT_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    console.warn('Failed to save default font preference to localStorage.');
  }
}

