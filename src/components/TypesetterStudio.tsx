import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Crown,
  Files,
  Image as ImageIcon,
  MessageSquareText,
  Paintbrush,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import { DEFAULT_TEXT_STYLE } from '../constants/fonts';
import { auth } from '../firebase';
import { isCloudinaryConfigured } from '../services/cloudinaryMedia';
import {
  fetchWatermarkFromFirestore,
  saveWatermarkToFirestore,
} from '../services/firestoreArchive';
import {
  fetchFirestoreStudioState,
  syncStudioStateToFirestore,
} from '../services/firestoreStudio';
import { getMediaSrcAsDataUrl } from '../services/mediaStore';
import {
  loadStickyTargetWorkspace,
  type StickyTargetWorkspace,
} from '../services/stickyTargetStore';
import { appendPagesToChapterInSupabase } from '../services/supabaseArchive';
import { isSupabaseConfigured } from '../services/supabaseClient';
import {
  hasRealStudioContent,
  type SyncedStudioState,
} from '../services/studioSyncApi';
import type {
  ActivePanel,
  AutoSaveStatus,
  ComicPage,
  CustomFontRecord,
  DefaultFontPreference,
  DialogueCategory,
  DialogueItem,
  PageNamingConfig,
  ReadingDirection,
  SerializedTextbox,
  StitchDirection,
  StitchSession,
  WatermarkConfig,
} from '../types';
import type { ComicChapter, ComicSeries, ThemeMode } from '../types/archive';
import {
  loadStoredCustomFonts,
  readFontFileAsRecord,
  registerFontFace,
  saveStoredCustomFonts,
} from '../utils/customFonts';
import {
  buildSinglePageExportFilename,
  createThumbnailFromDataUrl,
  exportPagesAsZip,
  renderComicPageToDataUrl,
  triggerDataUrlDownload,
} from '../utils/exporter';
import {
  prepareSmartOcrPayload,
  remapHalfBoxToFullSpread,
  sortDialoguesByReadingOrder,
} from '../utils/imageProcessing';
import {
  bakeImageWithRotation,
  renderStitchedImageToDataUrl,
} from '../utils/imageStitcher';
import {
  applyNamingConfigToPages,
  computeNextPageName,
  convertPageToDoubleSpreadAndCascade,
  DEFAULT_PAGE_NAMING,
  formatDoubleSpreadName,
  formatPageName,
  parsePageNumberRange,
  smartJumpAndRenumberPage,
} from '../utils/pageNaming';
import {
  createEmptyPage,
  loadDefaultFontPreference,
  loadProjectFromIndexedDB,
  loadWatermarkConfig,
  saveDefaultFontPreference,
  saveProjectToIndexedDB,
  saveWatermarkConfig,
} from '../utils/storage';
import { BatchPagesSidebar } from './BatchPagesSidebar';
import { ColorCanvasPanel, type ColorCanvasHandle } from './ColorCanvasPanel';
import { CompletedGalleryModal } from './CompletedGalleryModal';
import { ConfirmDialog } from './ConfirmDialog';
import { DialogueEditorPanel } from './DialogueEditorPanel';
import { Header, type CloudSyncStatus } from './Header';
import { OfflineIndicator } from './OfflineIndicator';
import { PublishToArchiveModal } from './PublishToArchiveModal';
import { SourceImagePanel } from './SourceImagePanel';
import { StickyTargetBar } from './StickyTargetBar';
import { StudioPagePickerModal } from './StudioPagePickerModal';
import { WatermarkModal } from './WatermarkModal';

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh.'));
    reader.readAsDataURL(blob);
  });
}

function measureImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 900, height: 1280 });
    img.src = dataUrl;
  });
}

const INITIAL_PAGE = createEmptyPage(
  formatPageName(DEFAULT_PAGE_NAMING.prefix, DEFAULT_PAGE_NAMING.startNumber, 0)
);

interface TypesetterStudioProps {
  isVisible: boolean;
  authToken: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSwitchToArchiveTab: (openAdmin?: boolean) => void;
  comics: ComicSeries[];
  onAddComic: (
    comic: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
  ) => Promise<ComicSeries>;
  onSaveChapter: (
    comicId: string,
    chapter: ComicChapter,
    isNew: boolean,
    onProgress?: (statusText: string) => void
  ) => Promise<ComicChapter>;
  onOpenPublishedInArchive: (comicId: string, chapterNumber: number) => void;
  onStoryCreatedFromStudio: (comic: ComicSeries) => void;
  onChapterCreatedFromStudio: (storyId: string, chapter: ComicChapter) => void;
  onChapterPagesAppended: (
    storyId: string,
    chapterId: string,
    appendedPages: ComicChapter['pages']
  ) => void;
}

export function TypesetterStudio({
  isVisible,
  authToken,
  theme,
  onToggleTheme,
  onSwitchToArchiveTab,
  comics,
  onAddComic,
  onSaveChapter,
  onOpenPublishedInArchive,
  onStoryCreatedFromStudio,
  onChapterCreatedFromStudio,
  onChapterPagesAppended,
}: TypesetterStudioProps) {
  const canvasRef = useRef<ColorCanvasHandle>(null);

  // Multi-page project state (auto-persisted to IndexedDB)
  const [seriesTitle, setSeriesTitle] = useState('Bộ Truyện Tranh Mới');
  const [pageNaming, setPageNaming] = useState<PageNamingConfig>(DEFAULT_PAGE_NAMING);
  const [pages, setPages] = useState<ComicPage[]>([INITIAL_PAGE]);
  const [activePageId, setActivePageId] = useState<string>(INITIAL_PAGE.id);
  const [isHydratedFromDb, setIsHydratedFromDb] = useState(false);

  // Active workspace focus (for Ctrl+V paste routing)
  const [activePanel, setActivePanel] = useState<ActivePanel>('source');

  // OCR & Selection UI states
  const [selectedDialogueId, setSelectedDialogueId] = useState<string | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);

  // Batch Page Management states
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [lastSelectedPageIdx, setLastSelectedPageIdx] = useState<number | null>(null);
  const [confirmDeleteState, setConfirmDeleteState] = useState<{
    ids: string[];
    title: string;
    description: string;
  } | null>(null);
  const [undoDeleteState, setUndoDeleteState] = useState<{
    pages: ComicPage[];
    activePageId: string;
    message: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Direct Publish Bridge modal state
  const [publishModalState, setPublishModalState] = useState<{
    isOpen: boolean;
    pages: ComicPage[];
    modeLabel: string;
  }>({ isOpen: false, pages: [], modeLabel: '' });

  // Sticky Target Workspace (persisted in localStorage across reloads) + Strict Append Publishing State
  const [stickyTarget, setStickyTarget] = useState<StickyTargetWorkspace | null>(() =>
    loadStickyTargetWorkspace()
  );
  const [isStickyPushing, setIsStickyPushing] = useState(false);
  const [stickyPushStatusText, setStickyPushStatusText] = useState<string | null>(null);
  const [stickyPushError, setStickyPushError] = useState<string | null>(null);
  const [stickyNextPageHint, setStickyNextPageHint] = useState<number | null>(null);

  // Persistent Custom Fonts, Default Font, & Watermark Config
  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [defaultFontPref, setDefaultFontPref] = useState<DefaultFontPreference>(() =>
    loadDefaultFontPreference()
  );
  const [watermarkConfig, setWatermarkConfig] = useState<WatermarkConfig>(() =>
    loadWatermarkConfig()
  );
  const [isWatermarkModalOpen, setIsWatermarkModalOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [isSavingPage, setIsSavingPage] = useState(false);

  // Interactive Multi-Paste & Stitch sessions
  const [sourceStitchSession, setSourceStitchSession] = useState<StitchSession | null>(null);
  const [colorStitchSession, setColorStitchSession] = useState<StitchSession | null>(null);
  const [isCommittingStitch, setIsCommittingStitch] = useState(false);

  // Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgressText, setExportProgressText] = useState<string | null>(null);

  // Real-time Auto-Save & Cross-Device Cloud Sync status & refs
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>('idle');
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('idle');
  const [mobileStudioTab, setMobileStudioTab] = useState<'pages' | 'source' | 'dialogues' | 'canvas'>('canvas');
  const pagesRef = useRef<ComicPage[]>(pages);
  pagesRef.current = pages;
  const activePageIdRef = useRef<string>(activePageId);
  activePageIdRef.current = activePageId;
  const seriesTitleRef = useRef<string>(seriesTitle);
  seriesTitleRef.current = seriesTitle;
  const pageNamingRef = useRef<PageNamingConfig>(pageNaming);
  pageNamingRef.current = pageNaming;
  const watermarkConfigRef = useRef<WatermarkConfig>(watermarkConfig);
  watermarkConfigRef.current = watermarkConfig;
  const customFontsRef = useRef<CustomFontRecord[]>(customFonts);
  customFontsRef.current = customFonts;
  const defaultFontPrefRef = useRef<DefaultFontPreference>(defaultFontPref);
  defaultFontPrefRef.current = defaultFontPref;
  const localUpdatedAtRef = useRef<number>(0);
  const hasInitialCloudSyncedRef = useRef<boolean>(false);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const isCloudSyncingRef = useRef<boolean>(false);
  const pendingCloudSyncRef = useRef<boolean>(false);
  const dirtyCompletedPageIdsRef = useRef<Set<string>>(new Set());
  const autoSaveTimerRef = useRef<number | null>(null);
  const saveRevisionRef = useRef<number>(0);
  const hasBootedAutoSaveRef = useRef<boolean>(false);
  const skipNextDebouncedSaveRef = useRef<boolean>(false);

  // Toast feedback & 1-second glowing jump highlight
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [highlightedPageId, setHighlightedPageId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const triggerJumpHighlight = useCallback((pageId: string) => {
    if (!pageId) return;
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    setHighlightedPageId(null);
    window.requestAnimationFrame(() => {
      setHighlightedPageId(pageId);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedPageId(null);
      }, 1050);
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  const currentPageIndex = useMemo(() => {
    const idx = pages.findIndex((p) => p.id === activePageId);
    return idx >= 0 ? idx : 0;
  }, [pages, activePageId]);

  const currentPage = pages[currentPageIndex] || pages[0];

  const updateCurrentPage = useCallback(
    (updater: (page: ComicPage) => ComicPage) => {
      setPages((prev) =>
        prev.map((p) => (p.id === activePageId ? updater(p) : p))
      );
    },
    [activePageId]
  );

  // Boot: Load project from IndexedDB + custom fonts from localStorage
  useEffect(() => {
    void (async () => {
      const storedFonts = loadStoredCustomFonts();
      const loadedFonts: CustomFontRecord[] = [];
      for (const rec of storedFonts) {
        try {
          await registerFontFace(rec);
          loadedFonts.push(rec);
        } catch {
          // Skip invalid cached font
        }
      }
      setCustomFonts(loadedFonts);

      const savedPref = loadDefaultFontPreference();
      if (
        savedPref.fontFamily.startsWith('UserFont_') &&
        !loadedFonts.some((f) => f.family === savedPref.fontFamily)
      ) {
        const fallback: DefaultFontPreference = {
          ...savedPref,
          fontFamily: DEFAULT_TEXT_STYLE.fontFamily,
          fontDisplayName: DEFAULT_TEXT_STYLE.fontFamily,
        };
        setDefaultFontPref(fallback);
        saveDefaultFontPreference(fallback);
      }

      const saved = await loadProjectFromIndexedDB();
      if (saved && saved.pages.length > 0) {
        setSeriesTitle(saved.seriesTitle || 'Bộ Truyện Tranh Mới');
        setPageNaming(saved.pageNaming || DEFAULT_PAGE_NAMING);
        setPages(saved.pages);
        const validActive = saved.pages.some((p) => p.id === saved.activePageId)
          ? saved.activePageId
          : saved.pages[0].id;
        setActivePageId(validActive);
        localUpdatedAtRef.current = Number(saved.updatedAt) || (hasRealStudioContent(saved.pages) ? 1 : 0);
      }
      setIsHydratedFromDb(true);
    })();
  }, []);

  // Trigger Fabric.js viewport resize whenever user switches back to the Canvas tab on mobile
  useEffect(() => {
    if (mobileStudioTab === 'canvas' && isVisible) {
      const raf = window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [mobileStudioTab, isVisible]);

  const applySyncedServerState = useCallback(async (serverState: SyncedStudioState) => {
    const incomingFonts = Array.isArray(serverState.customFonts) ? serverState.customFonts : [];
    if (incomingFonts.length > 0) {
      const mergedFontsMap = new Map<string, CustomFontRecord>();
      for (const f of customFontsRef.current) mergedFontsMap.set(f.family, f);
      for (const f of incomingFonts) {
        if (f && f.family && f.dataUrl) {
          try {
            await registerFontFace(f);
            mergedFontsMap.set(f.family, f);
          } catch {
            // Ignore malformed font
          }
        }
      }
      const nextFonts = Array.from(mergedFontsMap.values());
      saveStoredCustomFonts(nextFonts);
      setCustomFonts(nextFonts);
      customFontsRef.current = nextFonts;
    }

    if (serverState.defaultFontPref && serverState.defaultFontPref.fontFamily) {
      setDefaultFontPref(serverState.defaultFontPref);
      defaultFontPrefRef.current = serverState.defaultFontPref;
      saveDefaultFontPreference(serverState.defaultFontPref);
    }

    const nextTitle = serverState.seriesTitle || 'Bộ Truyện Tranh Mới';
    const nextNaming = serverState.pageNaming || DEFAULT_PAGE_NAMING;
    const localById = new Map(pagesRef.current.map((lp) => [lp.id, lp]));
    const nextPages =
      Array.isArray(serverState.pages) && serverState.pages.length > 0
        ? serverState.pages.map((sp) => {
            const localMatch = localById.get(sp.id);
            if (!localMatch) return sp;
            return {
              ...sp,
              sourceImageUrl: sp.sourceImageUrl || localMatch.sourceImageUrl || null,
              colorImageUrl: sp.colorImageUrl || localMatch.colorImageUrl || null,
              renderedCleanDataUrl: sp.renderedCleanDataUrl || localMatch.renderedCleanDataUrl || null,
              renderedThumbDataUrl: sp.renderedThumbDataUrl || localMatch.renderedThumbDataUrl || null,
            };
          })
        : [INITIAL_PAGE];
    const nextActiveId = nextPages.some((p) => p.id === serverState.activePageId)
      ? serverState.activePageId
      : nextPages[0].id;

    skipNextDebouncedSaveRef.current = true;
    seriesTitleRef.current = nextTitle;
    pageNamingRef.current = nextNaming;
    pagesRef.current = nextPages;
    activePageIdRef.current = nextActiveId;
    localUpdatedAtRef.current = serverState.updatedAt || Date.now();

    setSeriesTitle(nextTitle);
    setPageNaming(nextNaming);
    setPages(nextPages);
    setActivePageId(nextActiveId);

    await saveProjectToIndexedDB({
      seriesTitle: nextTitle,
      pages: nextPages,
      activePageId: nextActiveId,
      pageNaming: nextNaming,
      updatedAt: localUpdatedAtRef.current,
    });
  }, []);

  const pushStudioStateToCloud = useCallback(
    async (silent = true, forceFullSync = false): Promise<boolean> => {
      if (!auth.currentUser && !authToken) return false;
      if (isCloudSyncingRef.current) {
        pendingCloudSyncRef.current = true;
        return false;
      }
      isCloudSyncingRef.current = true;
      setCloudSyncStatus('syncing');

      try {
        const result = await syncStudioStateToFirestore(
          {
            seriesTitle: seriesTitleRef.current,
            pageNaming: pageNamingRef.current,
            pages: pagesRef.current,
            activePageId: activePageIdRef.current,
            defaultFontPref: defaultFontPrefRef.current,
            customFonts: customFontsRef.current,
          },
          { forceFullSync }
        );

        // Keep local data:image/... intact in browser IndexedDB for instant offline editing
        // while Firestore stores compressed deduplicated fs:<assetId> chunks permanently.
        localUpdatedAtRef.current = result.updatedAt;

        await saveProjectToIndexedDB({
          seriesTitle: seriesTitleRef.current,
          pages: pagesRef.current,
          activePageId: activePageIdRef.current,
          pageNaming: pageNamingRef.current,
          updatedAt: result.updatedAt,
        });

        setCloudSyncStatus('synced');
        if (!silent) {
          showToast(`Đã lưu bản nháp ${pagesRef.current.length} trang Xưởng Dàn Chữ lên đám mây`);
        }
        return true;
      } catch (err) {
        console.warn('Cloud studio sync error:', err);
        setCloudSyncStatus('error');
        if (!silent) {
          showToast('Không thể đồng bộ bản nháp lên đám mây. Vui lòng thử lại.');
        }
        return false;
      } finally {
        isCloudSyncingRef.current = false;
        if (pendingCloudSyncRef.current) {
          pendingCloudSyncRef.current = false;
          void pushStudioStateToCloud(true);
        }
      }
    },
    [authToken, showToast]
  );

  const scheduleCloudSync = useCallback(
    (delayMs = 1100) => {
      if (!auth.currentUser && !authToken) return;
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
      cloudSyncTimerRef.current = window.setTimeout(() => {
        cloudSyncTimerRef.current = null;
        void pushStudioStateToCloud(true);
      }, delayMs);
    },
    [authToken, pushStudioStateToCloud]
  );

  // Initial two-way PC <-> Phone reconciliation with permanent Firestore Studio
  useEffect(() => {
    if (!isHydratedFromDb || (!auth.currentUser && !authToken) || hasInitialCloudSyncedRef.current) return;
    hasInitialCloudSyncedRef.current = true;

    void (async () => {
      setCloudSyncStatus('syncing');
      try {
        const cloudState = await fetchFirestoreStudioState();
        const cloudHasContent = hasRealStudioContent(cloudState?.pages);
        const localHasContent = hasRealStudioContent(pagesRef.current);

        if (
          cloudState &&
          cloudHasContent &&
          (!localHasContent || cloudState.updatedAt > localUpdatedAtRef.current)
        ) {
          await applySyncedServerState(cloudState);
          setCloudSyncStatus('synced');
          showToast(`Đã tải ${cloudState.pages.length} trang Dàn chữ đồng bộ từ Firebase`);
        } else if (localHasContent) {
          await pushStudioStateToCloud(true, !cloudHasContent);
        } else {
          setCloudSyncStatus('synced');
        }
      } catch {
        setCloudSyncStatus('error');
      }
    })();
  }, [isHydratedFromDb, authToken, applySyncedServerState, pushStudioStateToCloud, showToast]);

  const markCompletedPageDirty = useCallback((pageId: string) => {
    const target = pagesRef.current.find((p) => p.id === pageId);
    if (target?.isCompleted && target.colorImageUrl) {
      dirtyCompletedPageIdsRef.current.add(pageId);
    }
  }, []);

  const persistProjectAndSyncCompleted = useCallback(
    async (pagesSnapshot: ComicPage[], targetActivePageId: string) => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      const rev = ++saveRevisionRef.current;
      setAutoSaveStatus('saving');

      const nowTs = Date.now();
      localUpdatedAtRef.current = nowTs;

      try {
        await saveProjectToIndexedDB({
          seriesTitle: seriesTitleRef.current,
          pages: pagesSnapshot,
          activePageId: targetActivePageId,
          pageNaming: pageNamingRef.current,
          updatedAt: nowTs,
        });

        const dirtyIds = Array.from(dirtyCompletedPageIdsRef.current);
        if (dirtyIds.length > 0) {
          const renderedUpdates = new Map<
            string,
            { cleanUrl: string; thumbUrl: string; completedAt: number }
          >();

          for (const pageId of dirtyIds) {
            const targetPage = pagesSnapshot.find((p) => p.id === pageId);
            dirtyCompletedPageIdsRef.current.delete(pageId);
            if (!targetPage || !targetPage.isCompleted || !targetPage.colorImageUrl) {
              continue;
            }

            try {
              const cleanUrl = await renderComicPageToDataUrl(targetPage, {
                format: 'png',
                quality: 1,
                includeWatermark: false,
                watermarkConfig: watermarkConfigRef.current,
              });
              if (cleanUrl) {
                const thumbUrl = await createThumbnailFromDataUrl(cleanUrl, 480);
                renderedUpdates.set(pageId, {
                  cleanUrl,
                  thumbUrl,
                  completedAt: Date.now(),
                });
              }
            } catch (renderErr) {
              console.warn('Auto re-render completed page preview failed:', renderErr);
            }
          }

          if (renderedUpdates.size > 0) {
            const mergedLatestPages = pagesRef.current.map((p) => {
              const upd = renderedUpdates.get(p.id);
              if (!upd) return p;
              return {
                ...p,
                renderedCleanDataUrl: upd.cleanUrl,
                renderedThumbDataUrl: upd.thumbUrl,
                completedAt: upd.completedAt,
              };
            });

            skipNextDebouncedSaveRef.current = true;
            pagesRef.current = mergedLatestPages;
            setPages(mergedLatestPages);

            const afterRenderTs = Date.now();
            localUpdatedAtRef.current = afterRenderTs;
            await saveProjectToIndexedDB({
              seriesTitle: seriesTitleRef.current,
              pages: mergedLatestPages,
              activePageId: activePageIdRef.current,
              pageNaming: pageNamingRef.current,
              updatedAt: afterRenderTs,
            });
          }
        }

        // Automatically sync updated Studio state + images to server for mobile/PC access
        scheduleCloudSync(900);
      } finally {
        if (rev === saveRevisionRef.current) {
          setAutoSaveStatus('saved');
        }
      }
    },
    [scheduleCloudSync]
  );

  // Real-time debounced auto-save (500ms)
  useEffect(() => {
    if (!isHydratedFromDb) return;

    if (!hasBootedAutoSaveRef.current) {
      hasBootedAutoSaveRef.current = true;
      setAutoSaveStatus('saved');
      return;
    }

    if (skipNextDebouncedSaveRef.current) {
      skipNextDebouncedSaveRef.current = false;
      return;
    }

    setAutoSaveStatus('saving');
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      void persistProjectAndSyncCompleted(pagesRef.current, activePageIdRef.current);
    }, 500);

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [isHydratedFromDb, seriesTitle, pages, activePageId, pageNaming, persistProjectAndSyncCompleted]);

  const snapshotActivePageCanvas = useCallback(
    (list: ComicPage[], commitActiveEditing = false): ComicPage[] => {
      const liveObjects = commitActiveEditing
        ? canvasRef.current?.flushCanvasState()
        : canvasRef.current?.getSerializedObjects();
      if (!liveObjects) return list;

      return list.map((p) => {
        if (p.id !== activePageId) return p;
        const prevSerialized = JSON.stringify(p.canvasObjects || []);
        const nextSerialized = JSON.stringify(liveObjects);
        if (prevSerialized !== nextSerialized && p.isCompleted && p.colorImageUrl) {
          dirtyCompletedPageIdsRef.current.add(p.id);
        }
        return { ...p, canvasObjects: liveObjects };
      });
    },
    [activePageId]
  );

  // Manual Cloud Sync button: pulls newer cloud draft if available, otherwise pushes current device state
  const handleManualCloudSync = useCallback(async () => {
    if (!auth.currentUser && !authToken) return;
    setCloudSyncStatus('syncing');
    try {
      const cloudState = await fetchFirestoreStudioState();
      const cloudHasContent = hasRealStudioContent(cloudState?.pages);
      const localHasContent = hasRealStudioContent(pagesRef.current);

      if (
        cloudState &&
        cloudHasContent &&
        (!localHasContent || cloudState.updatedAt > localUpdatedAtRef.current + 1500)
      ) {
        await applySyncedServerState(cloudState);
        setCloudSyncStatus('synced');
        showToast(`Đã đồng bộ ${cloudState.pages.length} trang mới nhất từ đám mây`);
        return;
      }

      const snapped = snapshotActivePageCanvas(pagesRef.current, true);
      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = snapped;
      setPages(snapped);
      await pushStudioStateToCloud(false);
    } catch {
      setCloudSyncStatus('error');
      showToast('Không thể đồng bộ bản nháp lên đám mây.');
    }
  }, [authToken, applySyncedServerState, pushStudioStateToCloud, showToast, snapshotActivePageCanvas]);

  // Strict 6-step Append-Only Publish from StickyTargetBar -> Supabase + Cloudinary Lossless PNG (original resolution)
  const handleStrictAppendCurrentPage = useCallback(
    async (target: StickyTargetWorkspace) => {
      if (isStickyPushing) return;
      setStickyPushError(null);

      // Step 1: Lock button & show status
      setIsStickyPushing(true);
      setStickyPushStatusText('Đang kiểm tra trang hiện có...');

      try {
        if (!isSupabaseConfigured() || !isCloudinaryConfigured()) {
          throw new Error(
            'Chưa cấu hình đủ 4 biến môi trường Cloudinary & Supabase (.env). Hãy thêm VITE_CLOUDINARY_CLOUD_NAME, VITE_CLOUDINARY_UPLOAD_PRESET, VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY để đẩy trang nối tiếp.'
          );
        }

        const snappedList = snapshotActivePageCanvas(pagesRef.current, true);
        const activeSnap =
          snappedList.find((p) => p.id === activePageIdRef.current) || snappedList[0];
        if (!activeSnap || !activeSnap.colorImageUrl) {
          throw new Error('Trang hiện tại chưa có Ảnh màu ở Khung 2 để đẩy sang Tủ Sách.');
        }

        const renderedDataUrl = await renderComicPageToDataUrl(activeSnap, {
          format: 'png',
          quality: 1,
          includeWatermark: false,
          watermarkConfig,
        });
        if (!renderedDataUrl) {
          throw new Error('Không thể kết xuất ảnh trang hiện tại.');
        }

        const dims = await measureImageDimensions(renderedDataUrl);

        // Steps 2–5: Query Supabase MAX(page_order) -> nextPageOrder -> lossless PNG (original resolution) -> Cloudinary -> INSERT
        const result = await appendPagesToChapterInSupabase({
          storyTitle: target.activeStoryTitle,
          storySlug: target.activeStorySlug,
          chapterId: target.activeChapterId,
          chapterNumber: target.activeChapterNumber,
          chapterTitle: target.activeChapterTitle,
          chapterSlug: target.activeChapterSlug,
          pages: [
            {
              source: renderedDataUrl,
              width: dims.width,
              height: dims.height,
              caption: activeSnap.name,
            },
          ],
          onProgress: (text) => setStickyPushStatusText(text),
        });

        // Step 6: Update Bookshelf live state, increment next page number, and display confirmation
        onChapterPagesAppended(
          target.activeStoryId,
          target.activeChapterId,
          result.insertedPages
        );
        setStickyNextPageHint(result.nextPageOrder);

        // Mark studio page as completed too
        const updatedPages = snappedList.map((p) =>
          p.id === activeSnap.id
            ? { ...p, isCompleted: true, completedAt: Date.now() }
            : p
        );
        pagesRef.current = updatedPages;
        setPages(updatedPages);

        showToast(
          `Đã thêm thành công Trang ${result.firstPageOrder} vào ${target.activeChapterTitle}`
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Lỗi kết nối máy chủ — đã dừng lưu để bảo vệ các trang cũ.';
        console.error('[TypesetterStudio] Lỗi lưu & đẩy trang lên Supabase:', err);
        setStickyPushError(msg);
        showToast(msg);
      } finally {
        setIsStickyPushing(false);
        setStickyPushStatusText(null);
      }
    },
    [
      isStickyPushing,
      onChapterPagesAppended,
      showToast,
      snapshotActivePageCanvas,
      watermarkConfig,
    ]
  );

  // Flush live canvas state to IndexedDB whenever Admin switches away from Studio to Tab 1
  const prevVisibleRef = useRef<boolean>(isVisible);
  useEffect(() => {
    if (prevVisibleRef.current && !isVisible && isHydratedFromDb) {
      const snapped = snapshotActivePageCanvas(pagesRef.current, true);
      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = snapped;
      setPages(snapped);
      void persistProjectAndSyncCompleted(snapped, activePageIdRef.current);
    }
    prevVisibleRef.current = isVisible;
  }, [isVisible, isHydratedFromDb, persistProjectAndSyncCompleted, snapshotActivePageCanvas]);

  // Safety flush to IndexedDB on pagehide / tab hide
  useEffect(() => {
    const flushOnLeave = () => {
      if (!isHydratedFromDb) return;
      const liveObjects = canvasRef.current?.flushCanvasState();
      const latestPages = liveObjects
        ? pagesRef.current.map((p) =>
            p.id === activePageIdRef.current ? { ...p, canvasObjects: liveObjects } : p
          )
        : pagesRef.current;

      void saveProjectToIndexedDB({
        seriesTitle: seriesTitleRef.current,
        pages: latestPages,
        activePageId: activePageIdRef.current,
        pageNaming: pageNamingRef.current,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushOnLeave();
    };

    window.addEventListener('pagehide', flushOnLeave);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushOnLeave);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isHydratedFromDb]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
    };
  }, []);

  const handleUpdateDefaultFontPref = useCallback(
    (nextPref: DefaultFontPreference, announceText?: string) => {
      setDefaultFontPref(nextPref);
      defaultFontPrefRef.current = nextPref;
      saveDefaultFontPreference(nextPref);
      scheduleCloudSync(800);
      if (announceText) showToast(announceText);
    },
    [scheduleCloudSync, showToast]
  );

  const syncWatermarkToServer = useCallback(async (cfg: WatermarkConfig) => {
    if (!auth.currentUser) return;
    try {
      await saveWatermarkToFirestore(cfg);
    } catch {
      // Ignore transient sync failures
    }
  }, []);

  useEffect(() => {
    if (!auth.currentUser && !authToken) return;
    let active = true;
    void (async () => {
      if (watermarkConfig.processedDataUrl || watermarkConfig.rawDataUrl) {
        await syncWatermarkToServer(watermarkConfig);
      } else {
        // Hydrate watermark logo from Firestore when opening Studio on a new device
        try {
          const fsWm = await fetchWatermarkFromFirestore();
          if (!active || !fsWm?.src) return;
          const [rawUrl, procUrl] = await Promise.all([
            fsWm.rawSrc ? getMediaSrcAsDataUrl(fsWm.rawSrc) : getMediaSrcAsDataUrl(fsWm.src),
            fsWm.processedSrc ? getMediaSrcAsDataUrl(fsWm.processedSrc) : Promise.resolve(null),
          ]);
          if (!active || (!rawUrl && !procUrl)) return;
          const hydrated: WatermarkConfig = {
            rawDataUrl: rawUrl || procUrl || null,
            processedDataUrl: procUrl || rawUrl || null,
            fileName: fsWm.fileName || 'logo.png',
            removeBackground: fsWm.removeBackground ?? true,
            bgTolerance: fsWm.bgTolerance ?? 36,
            scalePercent: fsWm.scalePercent || 35,
            opacityPercent: fsWm.opacityPercent || 35,
            posXPercent: fsWm.posXPercent ?? 50,
            posYPercent: fsWm.posYPercent ?? 50,
          };
          setWatermarkConfig(hydrated);
          saveWatermarkConfig(hydrated);
        } catch {
          // Non-blocking
        }
      }
    })();
    return () => {
      active = false;
    };
    // Sync or hydrate watermark once when Admin opens Studio
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken]);

  const handleWatermarkConfigChange = useCallback(
    (next: WatermarkConfig) => {
      setWatermarkConfig(next);
      saveWatermarkConfig(next);
      void syncWatermarkToServer(next);
    },
    [syncWatermarkToServer]
  );

  const handleUploadFont = useCallback(
    async (file: File) => {
      const record = await readFontFileAsRecord(file);
      const next = [record, ...customFonts];
      saveStoredCustomFonts(next);
      setCustomFonts(next);
      customFontsRef.current = next;

      const nextDefault: DefaultFontPreference = {
        ...defaultFontPref,
        fontFamily: record.family,
        fontDisplayName: record.name,
        hasUserCustomized: true,
      };
      setDefaultFontPref(nextDefault);
      defaultFontPrefRef.current = nextDefault;
      saveDefaultFontPreference(nextDefault);
      scheduleCloudSync(800);
      showToast(`Đã nạp và đặt "${record.name}" làm Font mặc định`);
    },
    [customFonts, defaultFontPref, scheduleCloudSync, showToast]
  );

  const handleDeleteCustomFont = useCallback(
    (id: string) => {
      const target = customFonts.find((f) => f.id === id);
      const next = customFonts.filter((f) => f.id !== id);
      saveStoredCustomFonts(next);
      setCustomFonts(next);
      customFontsRef.current = next;

      if (target && defaultFontPref.fontFamily === target.family) {
        const fallback: DefaultFontPreference = {
          ...defaultFontPref,
          fontFamily: DEFAULT_TEXT_STYLE.fontFamily,
          fontDisplayName: DEFAULT_TEXT_STYLE.fontFamily,
        };
        setDefaultFontPref(fallback);
        defaultFontPrefRef.current = fallback;
        saveDefaultFontPreference(fallback);
      }
      scheduleCloudSync(800);
      showToast('Đã xóa font khỏi bộ nhớ');
    },
    [customFonts, defaultFontPref, scheduleCloudSync, showToast]
  );

  // --- Batch Page Management Handlers ---
  const handleToggleSelectPage = useCallback(
    (index: number, pageId: string, shiftKey: boolean) => {
      setSelectedPageIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastSelectedPageIdx !== null) {
          const s = Math.min(lastSelectedPageIdx, index);
          const e = Math.max(lastSelectedPageIdx, index);
          for (let i = s; i <= e; i++) {
            if (pagesRef.current[i]) next.add(pagesRef.current[i].id);
          }
        } else {
          if (next.has(pageId)) next.delete(pageId);
          else next.add(pageId);
        }
        return next;
      });
      setLastSelectedPageIdx(index);
    },
    [lastSelectedPageIdx]
  );

  const handleSelectAllPages = useCallback(() => {
    setSelectedPageIds(new Set(pagesRef.current.map((p) => p.id)));
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedPageIds(new Set());
  }, []);

  const triggerUndoDeleteToast = useCallback(
    (prevPages: ComicPage[], prevActiveId: string, message: string) => {
      setUndoDeleteState({ pages: prevPages, activePageId: prevActiveId, message });
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => {
        setUndoDeleteState(null);
      }, 6000);
    },
    []
  );

  const handleUndoDelete = useCallback(() => {
    if (!undoDeleteState) return;
    skipNextDebouncedSaveRef.current = true;
    pagesRef.current = undoDeleteState.pages;
    activePageIdRef.current = undoDeleteState.activePageId;
    setPages(undoDeleteState.pages);
    setActivePageId(undoDeleteState.activePageId);
    void persistProjectAndSyncCompleted(undoDeleteState.pages, undoDeleteState.activePageId);
    setUndoDeleteState(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    showToast('Đã khôi phục toàn bộ trang vừa xóa!');
  }, [persistProjectAndSyncCompleted, showToast, undoDeleteState]);

  const requestDeletePages = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const isSingle = ids.length === 1;
    const targetPage = isSingle ? pagesRef.current.find((p) => p.id === ids[0]) : null;
    setConfirmDeleteState({
      ids,
      title: isSingle
        ? `Xóa "${targetPage?.name || 'trang này'}"?`
        : `Xóa ${ids.length} trang đã chọn?`,
      description: isSingle
        ? 'Các trang còn lại sẽ tự động đánh lại số thứ tự nối tiếp. Bạn có thể bấm Hoàn tác trong 6 giây nếu lỡ tay.'
        : `Bạn có chắc muốn xóa ${ids.length} trang đã chọn? Hệ thống sẽ tự động nối số thứ tự các trang còn lại (có thể Hoàn tác trong 6 giây).`,
    });
  }, []);

  const executeConfirmedDelete = useCallback(() => {
    if (!confirmDeleteState) return;
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const prevActive = activePageIdRef.current;
    const idSet = new Set(confirmDeleteState.ids);

    const remaining = snapped.filter((p) => !idSet.has(p.id));
    let nextPages: ComicPage[];
    let nextActiveId: string;

    if (remaining.length === 0) {
      const fresh = createEmptyPage(
        formatPageName(pageNaming.prefix, pageNaming.startNumber, 0)
      );
      nextPages = [fresh];
      nextActiveId = fresh.id;
    } else {
      nextPages = applyNamingConfigToPages(remaining, pageNaming);
      if (idSet.has(prevActive)) {
        const firstDeletedIdx = snapped.findIndex((p) => idSet.has(p.id));
        const fallbackIdx = Math.min(Math.max(0, firstDeletedIdx), nextPages.length - 1);
        nextActiveId = nextPages[fallbackIdx].id;
      } else {
        nextActiveId = prevActive;
      }
    }

    skipNextDebouncedSaveRef.current = true;
    pagesRef.current = nextPages;
    activePageIdRef.current = nextActiveId;
    setPages(nextPages);
    setActivePageId(nextActiveId);
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      idSet.forEach((id) => next.delete(id));
      return next;
    });
    setSelectedDialogueId(null);
    setExtractError(null);
    setSourceStitchSession(null);
    setColorStitchSession(null);
    void persistProjectAndSyncCompleted(nextPages, nextActiveId);

    triggerUndoDeleteToast(
      snapped,
      prevActive,
      idSet.size === 1
        ? 'Đã xóa 1 trang và cập nhật lại số thứ tự.'
        : `Đã xóa ${idSet.size} trang và đánh lại số thứ tự nối tiếp.`
    );
    setConfirmDeleteState(null);
  }, [
    confirmDeleteState,
    pageNaming,
    persistProjectAndSyncCompleted,
    snapshotActivePageCanvas,
    triggerUndoDeleteToast,
  ]);

  const handleBatchMoveSelected = useCallback(
    (direction: -1 | 1) => {
      if (selectedPageIds.size === 0) return;
      const snapped = snapshotActivePageCanvas(pagesRef.current, true);
      const copy = [...snapped];
      if (direction === -1) {
        for (let i = 1; i < copy.length; i++) {
          if (selectedPageIds.has(copy[i].id) && !selectedPageIds.has(copy[i - 1].id)) {
            [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
          }
        }
      } else {
        for (let i = copy.length - 2; i >= 0; i--) {
          if (selectedPageIds.has(copy[i].id) && !selectedPageIds.has(copy[i + 1].id)) {
            [copy[i], copy[i + 1]] = [copy[i + 1], copy[i]];
          }
        }
      }
      const renumbered = applyNamingConfigToPages(copy, pageNaming);
      setPages(renumbered);
    },
    [pageNaming, selectedPageIds, snapshotActivePageCanvas]
  );

  const handleDuplicatePage = useCallback(
    (pageIndex: number) => {
      const snapped = snapshotActivePageCanvas(pagesRef.current, true);
      const orig = snapped[pageIndex];
      if (!orig) return;
      const clone: ComicPage = {
        ...orig,
        id: `page_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        dialogues: orig.dialogues.map((d) => ({ ...d })),
        canvasObjects: orig.canvasObjects.map((o) => ({ ...o })),
        bgTransform: { ...orig.bgTransform },
        isCompleted: false,
        completedAt: undefined,
      };
      const copy = [...snapped];
      copy.splice(pageIndex + 1, 0, clone);
      const renumbered = applyNamingConfigToPages(copy, pageNaming);

      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = renumbered;
      activePageIdRef.current = clone.id;
      setPages(renumbered);
      setActivePageId(clone.id);
      triggerJumpHighlight(clone.id);
      void persistProjectAndSyncCompleted(renumbered, clone.id);
      showToast(`Đã nhân đôi "${orig.name}" và đánh lại số thứ tự`);
    },
    [pageNaming, persistProjectAndSyncCompleted, showToast, snapshotActivePageCanvas, triggerJumpHighlight]
  );

  const handleInsertBlankAtSlot = useCallback(
    (insertIndex: number) => {
      const snapped = snapshotActivePageCanvas(pagesRef.current, true);
      const blankPage = createEmptyPage();
      const copy = [...snapped];
      const clamped = Math.max(0, Math.min(copy.length, insertIndex));
      copy.splice(clamped, 0, blankPage);
      const updated = applyNamingConfigToPages(copy, pageNaming);
      const inserted = updated.find((p) => p.id === blankPage.id);

      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = updated;
      activePageIdRef.current = blankPage.id;
      setPages(updated);
      setActivePageId(blankPage.id);
      setSelectedDialogueId(null);
      setExtractError(null);
      setSourceStitchSession(null);
      setColorStitchSession(null);
      setActivePanel('source');
      triggerJumpHighlight(blankPage.id);
      void persistProjectAndSyncCompleted(updated, blankPage.id);
      showToast(`Đã chèn trang trắng "${inserted?.name || 'Trang mới'}" và tự động đánh lại số`);
    },
    [pageNaming, persistProjectAndSyncCompleted, showToast, snapshotActivePageCanvas, triggerJumpHighlight]
  );

  const handleInsertFilesAtSlot = useCallback(
    async (insertIndex: number, files: File[], target: 'source' | 'color') => {
      try {
        const snapped = snapshotActivePageCanvas(pagesRef.current, true);
        const newPages: ComicPage[] = [];
        for (const file of files) {
          const dataUrl = await readBlobAsDataUrl(file);
          const dims =
            target === 'color'
              ? await measureImageDimensions(dataUrl)
              : { width: 0, height: 0 };
          const np = createEmptyPage();
          if (target === 'source') {
            np.sourceImageUrl = dataUrl;
            np.sourceFileName = file.name;
          } else {
            np.colorImageUrl = dataUrl;
            np.colorFileName = file.name;
            np.colorWidth = dims.width;
            np.colorHeight = dims.height;
          }
          newPages.push(np);
        }
        if (newPages.length === 0) return;

        const copy = [...snapped];
        const clamped = Math.max(0, Math.min(copy.length, insertIndex));
        copy.splice(clamped, 0, ...newPages);
        const updated = applyNamingConfigToPages(copy, pageNaming);
        const firstId = newPages[0].id;

        skipNextDebouncedSaveRef.current = true;
        pagesRef.current = updated;
        activePageIdRef.current = firstId;
        setPages(updated);
        setActivePageId(firstId);
        triggerJumpHighlight(firstId);
        void persistProjectAndSyncCompleted(updated, firstId);
        showToast(
          `Đã chèn ${newPages.length} ảnh (${target === 'source' ? 'Ảnh Gốc' : 'Ảnh Màu'}) và cập nhật số trang`
        );
      } catch {
        showToast('Không thể đọc tệp ảnh để chèn vào danh sách.');
      }
    },
    [pageNaming, persistProjectAndSyncCompleted, showToast, snapshotActivePageCanvas, triggerJumpHighlight]
  );

  const handlePasteImageAtSlot = useCallback(
    async (insertIndex: number, target: 'source' | 'color') => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.read) {
          showToast('Trình duyệt không hỗ trợ nút dán Clipboard — hãy dùng nút Tải ảnh.');
          return;
        }
        const items = await navigator.clipboard.read();
        const files: File[] = [];
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const ext = imgType.split('/')[1] || 'png';
            files.push(new File([blob], `clipboard_${Date.now()}.${ext}`, { type: imgType }));
          }
        }
        if (files.length === 0) {
          showToast('Clipboard hiện không có hình ảnh nào.');
          return;
        }
        await handleInsertFilesAtSlot(insertIndex, files, target);
      } catch {
        showToast('Không thể đọc ảnh từ Clipboard — hãy cấp quyền trình duyệt hoặc chọn ảnh từ máy.');
      }
    },
    [handleInsertFilesAtSlot, showToast]
  );

  const handleReplacePageImage = useCallback(
    async (pageId: string, file: File, target: 'source' | 'color') => {
      try {
        const dataUrl = await readBlobAsDataUrl(file);
        const dims =
          target === 'color' ? await measureImageDimensions(dataUrl) : { width: 0, height: 0 };

        if (target === 'color') {
          markCompletedPageDirty(pageId);
        }

        setPages((prev) =>
          prev.map((p) => {
            if (p.id !== pageId) return p;
            if (target === 'source') {
              return {
                ...p,
                sourceImageUrl: dataUrl,
                sourceFileName: file.name,
                sourceRotation: 0,
              };
            }
            return {
              ...p,
              colorImageUrl: dataUrl,
              colorFileName: file.name,
              colorWidth: dims.width,
              colorHeight: dims.height,
              bgTransform: { offsetX: 0, offsetY: 0, scale: 1 },
            };
          })
        );
        showToast(`Đã thay nhanh ${target === 'source' ? 'Ảnh Gốc' : 'Ảnh Màu'} (giữ nguyên vị trí & hội thoại)`);
      } catch {
        showToast('Không thể thay ảnh trang này.');
      }
    },
    [markCompletedPageDirty, showToast]
  );

  // --- Direct Publish Bridge Triggers ---
  const handlePublishCurrentPage = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const active = snapped.find((p) => p.id === activePageIdRef.current);
    if (!active || !active.colorImageUrl) {
      showToast('Trang hiện tại chưa có ảnh màu (Khung 2) để đẩy sang Tủ Sách.');
      return;
    }
    setPublishModalState({
      isOpen: true,
      pages: [active],
      modeLabel: `Đẩy trang hiện tại: ${active.name}`,
    });
  }, [showToast, snapshotActivePageCanvas]);

  const handlePublishAllCompleted = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const done = snapped.filter((p) => p.isCompleted && Boolean(p.colorImageUrl));
    if (done.length === 0) {
      showToast('Chưa có trang nào được đánh dấu Đã xong để đẩy sang Tủ Sách.');
      return;
    }
    setPublishModalState({
      isOpen: true,
      pages: done,
      modeLabel: `Đẩy tất cả ${done.length} trang đã hoàn thành`,
    });
  }, [showToast, snapshotActivePageCanvas]);

  const [isPublishPickerOpen, setIsPublishPickerOpen] = useState(false);

  const handlePublishAllPages = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const allExportable = snapped.filter((p) => Boolean(p.colorImageUrl));
    if (allExportable.length === 0) {
      showToast('Chưa có trang nào có ảnh màu (Khung 2) để đẩy sang Tủ Sách.');
      return;
    }
    setPublishModalState({
      isOpen: true,
      pages: allExportable,
      modeLabel: `Đẩy toàn bộ ${allExportable.length} trang sang Tủ Sách`,
    });
  }, [showToast, snapshotActivePageCanvas]);

  const handleOpenPublishPagePicker = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    pagesRef.current = snapped;
    setPages(snapped);
    setIsPublishPickerOpen(true);
  }, [snapshotActivePageCanvas]);

  const handleConfirmPublishPicker = useCallback(
    (chosenPages: ComicPage[], modeLabel: string) => {
      setIsPublishPickerOpen(false);
      if (chosenPages.length === 0) return;
      setPublishModalState({
        isOpen: true,
        pages: chosenPages,
        modeLabel,
      });
    },
    []
  );

  const handlePublishSelectedBatch = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const selected = snapped.filter(
      (p) => selectedPageIds.has(p.id) && Boolean(p.colorImageUrl)
    );
    if (selected.length === 0) {
      showToast('Các trang đang chọn chưa có ảnh màu (Khung 2) để xuất bản.');
      return;
    }
    setPublishModalState({
      isOpen: true,
      pages: selected,
      modeLabel: `Đẩy nhóm ${selected.length} trang đã chọn`,
    });
  }, [selectedPageIds, showToast, snapshotActivePageCanvas]);

  // --- Naming & Page Navigation ---
  const handleChangePageNaming = useCallback((nextConfig: PageNamingConfig) => {
    setPageNaming(nextConfig);
    setPages((prev) => applyNamingConfigToPages(prev, nextConfig));
  }, []);

  const handleSmartJumpRenamePage = useCallback(
    (pageIndex: number, rawInput: string) => {
      const snapped = snapshotActivePageCanvas(pages, true);
      const result = smartJumpAndRenumberPage(snapped, pageIndex, rawInput, pageNaming);
      if (!result.movedPageId) return;

      setPages(result.pages);
      triggerJumpHighlight(result.movedPageId);

      if (result.jumped) {
        showToast(
          `Đã nhảy trang đến vị trí "${result.finalName}" và tự động đánh lại số nối tiếp toàn bộ danh sách`
        );
      } else {
        showToast(`Đã cập nhật số trang thành "${result.finalName}"`);
      }
    },
    [pageNaming, pages, showToast, snapshotActivePageCanvas, triggerJumpHighlight]
  );

  const handleAutoRenumberAllFromStart = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pages, true);
    const renumbered = applyNamingConfigToPages(snapped, pageNaming);
    setPages(renumbered);
    const startLabel = pageNaming.startNumber.replace(/[^0-9]/g, '') || '001';
    showToast(
      `Đã tự động đánh lại số thứ tự chuẩn (${startLabel} → Hết) cho toàn bộ ${renumbered.length} trang`
    );
  }, [pageNaming, pages, showToast, snapshotActivePageCanvas]);

  const handleSelectPage = useCallback(
    (pageId: string) => {
      if (window.innerWidth < 1024) {
        setMobileStudioTab('canvas');
      }
      if (pageId === activePageId) return;
      const snapped = snapshotActivePageCanvas(pagesRef.current, true);
      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = snapped;
      activePageIdRef.current = pageId;
      setPages(snapped);
      setActivePageId(pageId);
      setSelectedDialogueId(null);
      setExtractError(null);
      setSourceStitchSession(null);
      setColorStitchSession(null);
      void persistProjectAndSyncCompleted(snapped, pageId);
    },
    [activePageId, persistProjectAndSyncCompleted, snapshotActivePageCanvas]
  );

  const handleAddPage = useCallback(() => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const nextName = computeNextPageName(snapped, pageNaming);
    const newPage = createEmptyPage(nextName);
    const nextPages = [...snapped, newPage];
    skipNextDebouncedSaveRef.current = true;
    pagesRef.current = nextPages;
    activePageIdRef.current = newPage.id;
    setPages(nextPages);
    setActivePageId(newPage.id);
    setSelectedDialogueId(null);
    setExtractError(null);
    setSourceStitchSession(null);
    setColorStitchSession(null);
    triggerJumpHighlight(newPage.id);
    void persistProjectAndSyncCompleted(nextPages, newPage.id);
  }, [pageNaming, persistProjectAndSyncCompleted, snapshotActivePageCanvas, triggerJumpHighlight]);

  const handleOpenCompletedGallery = useCallback(async () => {
    const snapped = snapshotActivePageCanvas(pagesRef.current, true);
    const hasPendingSync =
      dirtyCompletedPageIdsRef.current.size > 0 ||
      autoSaveTimerRef.current !== null ||
      autoSaveStatus === 'saving';

    if (hasPendingSync) {
      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = snapped;
      setPages(snapped);
      await persistProjectAndSyncCompleted(snapped, activePageIdRef.current);
    }

    setIsGalleryOpen(true);
  }, [autoSaveStatus, persistProjectAndSyncCompleted, snapshotActivePageCanvas]);

  const handleReorderPages = useCallback(
    (fromIndex: number, toIndex: number) => {
      const snapped = snapshotActivePageCanvas(pages, true);
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= snapped.length ||
        toIndex >= snapped.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const copy = [...snapped];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      setPages(copy);
      triggerJumpHighlight(moved.id);
    },
    [pages, snapshotActivePageCanvas, triggerJumpHighlight]
  );

  const handleSaveCompleteAndNext = useCallback(async () => {
    if (isSavingPage) return;
    if (!currentPage?.colorImageUrl) {
      showToast('Vui lòng tải ảnh truyện màu ở Khung 2 trước khi lưu hoàn thành trang này.');
      return;
    }

    setIsSavingPage(true);
    setAutoSaveStatus('saving');
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    try {
      const latestObjects =
        canvasRef.current?.flushCanvasState() ?? currentPage.canvasObjects;
      const pageSnapshot: ComicPage = {
        ...currentPage,
        canvasObjects: latestObjects,
      };

      const renderedCleanDataUrl = await renderComicPageToDataUrl(pageSnapshot, {
        format: 'png',
        quality: 1,
        includeWatermark: false,
        watermarkConfig,
      });

      const renderedThumbDataUrl = renderedCleanDataUrl
        ? await createThumbnailFromDataUrl(renderedCleanDataUrl, 480)
        : currentPage.colorImageUrl;

      const completedPage: ComicPage = {
        ...pageSnapshot,
        isCompleted: true,
        completedAt: Date.now(),
        renderedCleanDataUrl,
        renderedThumbDataUrl,
      };

      dirtyCompletedPageIdsRef.current.delete(currentPage.id);

      const updatedPages = pages.map((p) =>
        p.id === currentPage.id ? completedPage : p
      );

      let finalPages = updatedPages;
      let nextPage: ComicPage;

      if (currentPageIndex < updatedPages.length - 1) {
        nextPage = updatedPages[currentPageIndex + 1];
      } else {
        const nextName = computeNextPageName(updatedPages, pageNaming);
        nextPage = createEmptyPage(nextName);
        finalPages = [...updatedPages, nextPage];
      }

      skipNextDebouncedSaveRef.current = true;
      pagesRef.current = finalPages;
      activePageIdRef.current = nextPage.id;
      setPages(finalPages);
      setActivePageId(nextPage.id);
      setSelectedDialogueId(null);
      setExtractError(null);
      setSourceStitchSession(null);
      setColorStitchSession(null);
      setActivePanel('source');

      const rev = ++saveRevisionRef.current;
      await saveProjectToIndexedDB({
        seriesTitle,
        pages: finalPages,
        activePageId: nextPage.id,
        pageNaming,
      });
      if (rev === saveRevisionRef.current) {
        setAutoSaveStatus('saved');
      }

      showToast(
        `Đã lưu hoàn thành "${currentPage.name}" và chuyển sang "${nextPage.name}"`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Lỗi khi lưu hoàn thiện trang hiện tại.'
      );
    } finally {
      setIsSavingPage(false);
    }
  }, [
    currentPage,
    currentPageIndex,
    isSavingPage,
    pageNaming,
    pages,
    seriesTitle,
    showToast,
    watermarkConfig,
  ]);

  const handleBatchUploadImages = useCallback(
    async (files: File[], target: 'source' | 'color') => {
      try {
        const prepared = await Promise.all(
          files.map(async (file) => {
            const dataUrl = await readBlobAsDataUrl(file);
            const dims =
              target === 'color'
                ? await measureImageDimensions(dataUrl)
                : { width: 0, height: 0 };
            return { dataUrl, fileName: file.name, width: dims.width, height: dims.height };
          })
        );

        let firstTouchedId: string | null = null;

        setPages((prev) => {
          const copy = prev.map((p) => ({ ...p }));
          let fileCursor = 0;

          for (let i = 0; i < copy.length && fileCursor < prepared.length; i++) {
            const needsSlot =
              target === 'source' ? !copy[i].sourceImageUrl : !copy[i].colorImageUrl;
            if (needsSlot) {
              const item = prepared[fileCursor++];
              if (!firstTouchedId) firstTouchedId = copy[i].id;
              if (target === 'source') {
                copy[i].sourceImageUrl = item.dataUrl;
                copy[i].sourceFileName = item.fileName;
                copy[i].sourceRotation = 0;
              } else {
                copy[i].colorImageUrl = item.dataUrl;
                copy[i].colorFileName = item.fileName;
                copy[i].colorWidth = item.width;
                copy[i].colorHeight = item.height;
                copy[i].bgTransform = { offsetX: 0, offsetY: 0, scale: 1 };
              }
            }
          }

          while (fileCursor < prepared.length) {
            const item = prepared[fileCursor++];
            const nextName = computeNextPageName(copy, pageNaming);
            const np = createEmptyPage(nextName);
            if (!firstTouchedId) firstTouchedId = np.id;
            if (target === 'source') {
              np.sourceImageUrl = item.dataUrl;
              np.sourceFileName = item.fileName;
            } else {
              np.colorImageUrl = item.dataUrl;
              np.colorFileName = item.fileName;
              np.colorWidth = item.width;
              np.colorHeight = item.height;
            }
            copy.push(np);
          }

          return copy;
        });

        if (firstTouchedId) setActivePageId(firstTouchedId);
        showToast(
          `Đã nạp ${prepared.length} ảnh vào ${
            target === 'source' ? 'Khung 1 (Ảnh gốc)' : 'Khung 2 (Ảnh màu)'
          }`
        );
      } catch {
        showToast('Không thể đọc một số tệp ảnh được chọn.');
      }
    },
    [pageNaming, showToast]
  );

  // Source image handlers
  const handleSourceImageLoad = useCallback(
    (url: string, fileName: string) => {
      updateCurrentPage((p) => ({
        ...p,
        sourceImageUrl: url,
        sourceFileName: fileName,
        sourceRotation: 0,
      }));
      setExtractError(null);
    },
    [updateCurrentPage]
  );

  const handleClearSourceImage = useCallback(() => {
    updateCurrentPage((p) => ({
      ...p,
      sourceImageUrl: null,
      sourceFileName: '',
      sourceRotation: 0,
    }));
    setExtractError(null);
    showToast('Đã xóa ảnh gốc ở trang hiện tại');
  }, [showToast, updateCurrentPage]);

  const handleSourceRotationChange = useCallback(
    (deg: number) => {
      updateCurrentPage((p) => ({ ...p, sourceRotation: deg }));
    },
    [updateCurrentPage]
  );

  // Color image handlers
  const handleLoadColorImage = useCallback(
    (dataUrl: string, fileName: string, width: number, height: number) => {
      markCompletedPageDirty(activePageIdRef.current);
      updateCurrentPage((p) => ({
        ...p,
        colorImageUrl: dataUrl,
        colorFileName: fileName,
        colorWidth: width,
        colorHeight: height,
        bgTransform: { offsetX: 0, offsetY: 0, scale: 1 },
      }));
    },
    [markCompletedPageDirty, updateCurrentPage]
  );

  const handleClearColorImage = useCallback(() => {
    dirtyCompletedPageIdsRef.current.delete(activePageIdRef.current);
    updateCurrentPage((p) => ({
      ...p,
      colorImageUrl: null,
      colorFileName: '',
      colorWidth: 0,
      colorHeight: 0,
      renderedCleanDataUrl: null,
      renderedThumbDataUrl: null,
      bgTransform: { offsetX: 0, offsetY: 0, scale: 1 },
    }));
    showToast('Đã xóa ảnh nền màu ở trang hiện tại');
  }, [showToast, updateCurrentPage]);

  const handleCanvasObjectsChange = useCallback(
    (canvasObjects: SerializedTextbox[]) => {
      markCompletedPageDirty(activePageIdRef.current);
      updateCurrentPage((p) => ({ ...p, canvasObjects }));
    },
    [markCompletedPageDirty, updateCurrentPage]
  );

  const doubleSpreadPreviewLabel = useMemo(() => {
    if (!currentPage) return '';
    const parsed = parsePageNumberRange(currentPage.name || '');
    if (parsed && parsed.isRange) return currentPage.name;
    const fallbackDigits = pageNaming.startNumber.replace(/[^0-9]/g, '') || '001';
    const prefix = parsed ? parsed.prefix : pageNaming.prefix;
    const startNum = parsed ? parsed.startNum : parseInt(fallbackDigits, 10) + currentPageIndex;
    const padLen = parsed ? parsed.padLen : fallbackDigits.length;
    return formatDoubleSpreadName(prefix, startNum, padLen);
  }, [currentPage, currentPageIndex, pageNaming]);

  const applyPastedImageBlob = useCallback(
    async (blob: Blob, targetPanel: ActivePanel) => {
      const dataUrl = await readBlobAsDataUrl(blob);
      const ext = blob.type.split('/')[1] || 'png';
      const fileName = `pasted_${Date.now().toString().slice(-4)}.${ext}`;
      const addedDims = await measureImageDimensions(dataUrl);
      const defaultDir: StitchDirection =
        currentPage.readingDirection === 'ltr' ? 'right' : 'left';

      if (targetPanel === 'source') {
        if (sourceStitchSession) {
          setSourceStitchSession((prev) =>
            prev
              ? {
                  ...prev,
                  addedImageUrl: dataUrl,
                  addedWidth: addedDims.width,
                  addedHeight: addedDims.height,
                  addedFileName: fileName,
                  offsetX: 0,
                  offsetY: 0,
                }
              : null
          );
          showToast('Đã cập nhật mảnh ảnh thứ 2 ở Khung 1 — Căn mép rồi bấm Khóa Ghép!');
          return;
        }

        if (currentPage.sourceImageUrl) {
          const bakedBase = await bakeImageWithRotation(
            currentPage.sourceImageUrl,
            currentPage.sourceRotation
          );
          setSourceStitchSession({
            baseImageUrl: bakedBase.dataUrl,
            baseWidth: bakedBase.width,
            baseHeight: bakedBase.height,
            baseFileName: currentPage.sourceFileName || 'anh-1.png',
            addedImageUrl: dataUrl,
            addedWidth: addedDims.width,
            addedHeight: addedDims.height,
            addedFileName: fileName,
            direction: defaultDir,
            offsetX: 0,
            offsetY: 0,
            applyDoubleSpreadNumbering: !currentPage.isDoubleSpread,
          });
          showToast(
            'Đã dán mảnh thứ 2 vào Khung 1 — Chọn hướng ghép & kéo căn mép rồi bấm Khóa Ghép!'
          );
          return;
        }

        handleSourceImageLoad(dataUrl, fileName);
        showToast('Đã dán ảnh vào Khung 1 (Ảnh gốc)');
      } else {
        if (colorStitchSession) {
          setColorStitchSession((prev) =>
            prev
              ? {
                  ...prev,
                  addedImageUrl: dataUrl,
                  addedWidth: addedDims.width,
                  addedHeight: addedDims.height,
                  addedFileName: fileName,
                  offsetX: 0,
                  offsetY: 0,
                }
              : null
          );
          showToast('Đã cập nhật mảnh ảnh thứ 2 ở Khung 2 — Căn mép rồi bấm Khóa Ghép!');
          return;
        }

        if (currentPage.colorImageUrl) {
          const baseDims =
            currentPage.colorWidth > 0 && currentPage.colorHeight > 0
              ? { width: currentPage.colorWidth, height: currentPage.colorHeight }
              : await measureImageDimensions(currentPage.colorImageUrl);
          setColorStitchSession({
            baseImageUrl: currentPage.colorImageUrl,
            baseWidth: baseDims.width,
            baseHeight: baseDims.height,
            baseFileName: currentPage.colorFileName || 'anh-mau-1.png',
            addedImageUrl: dataUrl,
            addedWidth: addedDims.width,
            addedHeight: addedDims.height,
            addedFileName: fileName,
            direction: defaultDir,
            offsetX: 0,
            offsetY: 0,
            applyDoubleSpreadNumbering: !currentPage.isDoubleSpread,
          });
          showToast(
            'Đã dán mảnh thứ 2 vào Khung 2 — Chọn hướng ghép & kéo căn mép rồi bấm Khóa Ghép!'
          );
          return;
        }

        handleLoadColorImage(dataUrl, fileName, addedDims.width, addedDims.height);
        showToast('Đã dán ảnh vào Khung 2 (Ảnh màu)');
      }
    },
    [
      colorStitchSession,
      currentPage,
      handleLoadColorImage,
      handleSourceImageLoad,
      showToast,
      sourceStitchSession,
    ]
  );

  const handleCommitStitch = useCallback(
    async (targetPanel: ActivePanel) => {
      const session = targetPanel === 'source' ? sourceStitchSession : colorStitchSession;
      if (!session || isCommittingStitch) return;

      setIsCommittingStitch(true);
      try {
        const stitched = await renderStitchedImageToDataUrl(session);
        const isHorizontalSpread =
          session.direction === 'left' || session.direction === 'right';
        const shouldMarkDoubleSpread =
          isHorizontalSpread && session.applyDoubleSpreadNumbering;

        if (targetPanel === 'color') {
          markCompletedPageDirty(activePageIdRef.current);
        }

        setPages((prev) => {
          const targetIdx = prev.findIndex((p) => p.id === activePageId);
          if (targetIdx < 0) return prev;

          const withImage = prev.map((p, idx) => {
            if (idx !== targetIdx) return p;
            if (targetPanel === 'source') {
              return {
                ...p,
                sourceImageUrl: stitched.dataUrl,
                sourceFileName: `ghep_${p.name}.png`,
                sourceRotation: 0,
                isDoubleSpread: isHorizontalSpread ? true : p.isDoubleSpread,
              };
            }
            return {
              ...p,
              colorImageUrl: stitched.dataUrl,
              colorFileName: `ghep_mau_${p.name}.png`,
              colorWidth: stitched.width,
              colorHeight: stitched.height,
              bgTransform: { offsetX: 0, offsetY: 0, scale: 1 },
              isDoubleSpread: isHorizontalSpread ? true : p.isDoubleSpread,
            };
          });

          if (shouldMarkDoubleSpread) {
            return convertPageToDoubleSpreadAndCascade(withImage, targetIdx, pageNaming);
          }
          return withImage;
        });

        if (targetPanel === 'source') setSourceStitchSession(null);
        else setColorStitchSession(null);

        showToast(
          shouldMarkDoubleSpread
            ? `Đã khóa ghép thành 1 ảnh (${stitched.width}×${stitched.height}px) & đánh số trang đôi ${doubleSpreadPreviewLabel}`
            : `Đã khóa ghép thành 1 ảnh hoàn chỉnh (${stitched.width}×${stitched.height}px)`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Lỗi khi khóa ghép 2 ảnh.');
      } finally {
        setIsCommittingStitch(false);
      }
    },
    [
      activePageId,
      colorStitchSession,
      doubleSpreadPreviewLabel,
      isCommittingStitch,
      markCompletedPageDirty,
      pageNaming,
      showToast,
      sourceStitchSession,
    ]
  );

  const handleReplaceStitchInstead = useCallback(
    (targetPanel: ActivePanel) => {
      if (targetPanel === 'source' && sourceStitchSession) {
        handleSourceImageLoad(
          sourceStitchSession.addedImageUrl,
          sourceStitchSession.addedFileName
        );
        setSourceStitchSession(null);
        showToast('Đã thay thế ảnh cũ ở Khung 1 bằng ảnh vừa dán');
      } else if (targetPanel === 'color' && colorStitchSession) {
        handleLoadColorImage(
          colorStitchSession.addedImageUrl,
          colorStitchSession.addedFileName,
          colorStitchSession.addedWidth,
          colorStitchSession.addedHeight
        );
        setColorStitchSession(null);
        showToast('Đã thay thế ảnh cũ ở Khung 2 bằng ảnh vừa dán');
      }
    },
    [
      colorStitchSession,
      handleLoadColorImage,
      handleSourceImageLoad,
      showToast,
      sourceStitchSession,
    ]
  );

  const handlePasteButtonClick = useCallback(
    async (targetPanel: ActivePanel) => {
      setActivePanel(targetPanel);
      try {
        if (!navigator.clipboard || !navigator.clipboard.read) {
          showToast('Hãy nhấn phím tắt Ctrl + V trên bàn phím để dán ảnh trực tiếp.');
          return;
        }
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await applyPastedImageBlob(blob, targetPanel);
            return;
          }
        }
        showToast('Clipboard hiện không có hình ảnh nào. Hãy sao chép ảnh trước khi dán.');
      } catch {
        showToast('Trình duyệt hạn chế nút dán nhanh — hãy nhấn trực tiếp Ctrl + V trên bàn phím!');
      }
    },
    [applyPastedImageBlob, showToast]
  );

  // Global Ctrl+V listener (active ONLY when Studio tab is currently visible!)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!isVisible || isWatermarkModalOpen || isGalleryOpen || publishModalState.isOpen) return;

      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea') return;

      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void applyPastedImageBlob(blob, activePanel);
            break;
          }
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [
    activePanel,
    applyPastedImageBlob,
    isGalleryOpen,
    isVisible,
    isWatermarkModalOpen,
    publishModalState.isOpen,
  ]);

  // Gemini AI OCR extraction (authenticated via Admin Bearer token)
  const handleExtractText = useCallback(async () => {
    if (!currentPage?.sourceImageUrl || isExtracting) return;
    setIsExtracting(true);
    setExtractError(null);

    const callOcrApi = async (base64: string, mimeType: string) => {
      const freshToken = (await auth.currentUser?.getIdToken()) || authToken;
      const response = await fetch('/api/extract-text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshToken}`,
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          readingDirection: currentPage.readingDirection,
        }),
      });

      const rawBody = await response.text();
      let payload: {
        dialogues?: Array<{
          text: string;
          category: DialogueCategory;
          box: [number, number, number, number];
        }>;
        error?: string;
      } = {};

      if (rawBody.trim()) {
        try {
          payload = JSON.parse(rawBody) as typeof payload;
        } catch {
          console.error('[OCR API] Phản hồi không phải JSON:', {
            status: response.status,
            preview: rawBody.slice(0, 300),
          });
          throw new Error(
            response.status === 404 || response.status === 405
              ? `Máy chủ hiện tại chưa bật API /api/extract-text (HTTP ${response.status}). Hãy đẩy bản cập nhật mới lên Cloudflare Pages / Vercel và thêm biến GEMINI_API_KEY.`
              : `Máy chủ trả về phản hồi không hợp lệ (HTTP ${response.status}). Vui lòng kiểm tra cấu hình GEMINI_API_KEY và thử lại.`
          );
        }
      } else if (!response.ok) {
        console.error('[OCR API] Phản hồi rỗng từ máy chủ:', { status: response.status });
        throw new Error(
          response.status === 405 || response.status === 404
            ? `API quét chữ /api/extract-text chưa được triển khai trên hosting (HTTP ${response.status}). Hãy đẩy bản code mới (có thư mục functions/api) lên Cloudflare Pages và thêm biến GEMINI_API_KEY trong Settings → Environment variables.`
            : `Máy chủ trả về phản hồi rỗng (HTTP ${response.status}). Hãy kiểm tra biến GEMINI_API_KEY hoặc thử lại sau giây lát.`
        );
      }

      if (!response.ok) {
        throw new Error(payload.error || `Không thể bóc tách chữ từ ảnh này (HTTP ${response.status}).`);
      }

      return Array.isArray(payload.dialogues) ? payload.dialogues : [];
    };

    try {
      const smartPayload = await prepareSmartOcrPayload(
        currentPage.sourceImageUrl,
        currentPage.sourceRotation,
        Boolean(currentPage.isDoubleSpread)
      );

      if (smartPayload.isDoubleSpread && smartPayload.leftHalf && smartPayload.rightHalf) {
        const [rightRaw, leftRaw] = await Promise.all([
          callOcrApi(smartPayload.rightHalf.base64, smartPayload.rightHalf.mimeType),
          callOcrApi(smartPayload.leftHalf.base64, smartPayload.leftHalf.mimeType),
        ]);

        const stamp = Date.now();
        const rightMapped: DialogueItem[] = rightRaw.map((d, i) => ({
          id: `dlg-${stamp}-r-${i}`,
          text: d.text,
          category: d.category,
          box: remapHalfBoxToFullSpread(d.box, 'right'),
          pushedToCanvas: false,
        }));

        const leftMapped: DialogueItem[] = leftRaw.map((d, i) => ({
          id: `dlg-${stamp}-l-${i}`,
          text: d.text,
          category: d.category,
          box: remapHalfBoxToFullSpread(d.box, 'left'),
          pushedToCanvas: false,
        }));

        const rightOrdered = sortDialoguesByReadingOrder(
          rightMapped,
          currentPage.readingDirection
        );
        const leftOrdered = sortDialoguesByReadingOrder(
          leftMapped,
          currentPage.readingDirection
        );

        const combined =
          currentPage.readingDirection === 'ltr'
            ? [...leftOrdered, ...rightOrdered]
            : [...rightOrdered, ...leftOrdered];

        if (combined.length === 0) {
          setExtractError(
            'Gemini AI không tìm thấy chữ tiếng Việt nào trên cả hai nửa trang đôi. Hãy kiểm tra lại hướng ảnh.'
          );
          return;
        }

        updateCurrentPage((p) => ({ ...p, dialogues: combined }));
        setSelectedDialogueId(combined[0]?.id ?? null);
        showToast(
          `Đã quét AI chia đôi trang: ${rightOrdered.length} khung (nửa Phải) + ${leftOrdered.length} khung (nửa Trái)`
        );
        return;
      }

      if (!smartPayload.full) {
        throw new Error('Không thể chuẩn bị dữ liệu ảnh để gửi AI.');
      }

      const rawList = await callOcrApi(smartPayload.full.base64, smartPayload.full.mimeType);
      if (rawList.length === 0) {
        setExtractError(
          'Gemini AI không tìm thấy chữ tiếng Việt nào trong ảnh. Hãy thử xoay thẳng ảnh hoặc chọn ảnh nét hơn.'
        );
        return;
      }

      const mapped: DialogueItem[] = rawList.map((d, i) => ({
        id: `dlg-${Date.now()}-${i}`,
        text: d.text,
        category: d.category,
        box: d.box,
        pushedToCanvas: false,
      }));

      const ordered = sortDialoguesByReadingOrder(mapped, currentPage.readingDirection);
      updateCurrentPage((p) => ({ ...p, dialogues: ordered }));
      setSelectedDialogueId(ordered[0]?.id ?? null);
      showToast(`Đã bóc tách thành công ${ordered.length} khung hội thoại`);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Lỗi kết nối khi gọi Gemini AI.');
    } finally {
      setIsExtracting(false);
    }
  }, [authToken, currentPage, isExtracting, showToast, updateCurrentPage]);

  // Dialogue Editor handlers
  const handleReadingDirectionChange = useCallback(
    (dir: ReadingDirection) => {
      updateCurrentPage((p) => ({
        ...p,
        readingDirection: dir,
        dialogues: sortDialoguesByReadingOrder(p.dialogues, dir),
      }));
    },
    [updateCurrentPage]
  );

  const handleSelectDialogue = useCallback((id: string) => {
    setSelectedDialogueId(id);
    canvasRef.current?.selectByDialogueId(id);
  }, []);

  const handleUpdateDialogueText = useCallback(
    (id: string, text: string) => {
      updateCurrentPage((p) => ({
        ...p,
        dialogues: p.dialogues.map((d) => (d.id === id ? { ...d, text } : d)),
      }));
      canvasRef.current?.syncDialogueTextFromEditor(id, text);
    },
    [updateCurrentPage]
  );

  const handleUpdateDialogueCategory = useCallback(
    (id: string, category: DialogueCategory) => {
      updateCurrentPage((p) => ({
        ...p,
        dialogues: p.dialogues.map((d) => (d.id === id ? { ...d, category } : d)),
      }));
    },
    [updateCurrentPage]
  );

  const handleDeleteDialogue = useCallback(
    (id: string) => {
      updateCurrentPage((p) => ({
        ...p,
        dialogues: p.dialogues.filter((d) => d.id !== id),
      }));
      setSelectedDialogueId((prev) => (prev === id ? null : prev));
    },
    [updateCurrentPage]
  );

  const handleClearAllDialogues = useCallback(() => {
    updateCurrentPage((p) => ({ ...p, dialogues: [] }));
    setSelectedDialogueId(null);
    showToast('Đã xóa hết thẻ hội thoại của trang này');
  }, [showToast, updateCurrentPage]);

  const handleReorderDialogues = useCallback(
    (fromIndex: number, toIndex: number) => {
      updateCurrentPage((p) => {
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= p.dialogues.length ||
          toIndex >= p.dialogues.length ||
          fromIndex === toIndex
        ) {
          return p;
        }
        const copy = [...p.dialogues];
        const [moved] = copy.splice(fromIndex, 1);
        copy.splice(toIndex, 0, moved);
        return { ...p, dialogues: copy };
      });
    },
    [updateCurrentPage]
  );

  const handleAddManualDialogue = useCallback(() => {
    const nextItem: DialogueItem = {
      id: `dlg-manual-${Date.now()}`,
      text: '',
      category: 'normal',
      pushedToCanvas: false,
    };
    updateCurrentPage((p) => ({ ...p, dialogues: [...p.dialogues, nextItem] }));
    setSelectedDialogueId(nextItem.id);
  }, [updateCurrentPage]);

  const handlePushSingleToCanvas = useCallback(
    (item: DialogueItem, forceNew = false) => {
      if (!item.text.trim()) {
        showToast('Hãy nhập nội dung lời thoại trước khi đẩy sang Khung 2');
        return;
      }
      canvasRef.current?.pushDialogue(item, forceNew);
      setSelectedDialogueId(item.id);
      if (window.innerWidth < 1024) {
        setMobileStudioTab('canvas');
      }
    },
    [showToast]
  );

  const handlePushAllToCanvas = useCallback(() => {
    const valid = currentPage.dialogues.filter((d) => d.text.trim().length > 0);
    if (valid.length === 0) {
      showToast('Không có khung chữ nào có nội dung để đẩy sang Khung 2');
      return;
    }
    canvasRef.current?.pushAllDialogues(valid);
    showToast(`Đã đẩy ${valid.length} khung chữ sang Khung 2 (${defaultFontPref.fontDisplayName})`);
    if (window.innerWidth < 1024) {
      setMobileStudioTab('canvas');
    }
  }, [currentPage.dialogues, defaultFontPref.fontDisplayName, showToast]);

  const handleCanvasTextEdited = useCallback(
    (dialogueId: string, newText: string) => {
      updateCurrentPage((p) => ({
        ...p,
        dialogues: p.dialogues.map((d) =>
          d.id === dialogueId ? { ...d, text: newText } : d
        ),
      }));
    },
    [updateCurrentPage]
  );

  const handleDialoguePresenceChange = useCallback(
    (presentIds: Set<string>) => {
      updateCurrentPage((p) => {
        let changed = false;
        const next = p.dialogues.map((d) => {
          const present = presentIds.has(d.id);
          if (Boolean(d.pushedToCanvas) !== present) {
            changed = true;
            return { ...d, pushedToCanvas: present };
          }
          return d;
        });
        return changed ? { ...p, dialogues: next } : p;
      });
    },
    [updateCurrentPage]
  );

  // Single-page Export
  const handleDownloadSinglePage = useCallback(
    async (targetPage: ComicPage, includeWatermark: boolean) => {
      if (!targetPage?.colorImageUrl || isExporting) return;

      if (includeWatermark && !watermarkConfig.rawDataUrl) {
        showToast('Chưa có Logo Watermark — hãy tải lên file Logo trước!');
        setIsWatermarkModalOpen(true);
        return;
      }

      setIsExporting(true);
      setExportProgressText(
        includeWatermark
          ? `Đang xuất ${targetPage.name} (Có Logo)...`
          : `Đang xuất ${targetPage.name}...`
      );

      try {
        const isCurrent = targetPage.id === activePageId;
        const latestObjects = isCurrent
          ? canvasRef.current?.getSerializedObjects() ?? targetPage.canvasObjects
          : targetPage.canvasObjects;

        const pageSnapshot: ComicPage = {
          ...targetPage,
          canvasObjects: latestObjects,
        };

        const dataUrl = await renderComicPageToDataUrl(pageSnapshot, {
          format: 'png',
          quality: 1,
          includeWatermark,
          watermarkConfig,
        });

        if (!dataUrl) throw new Error('Không thể xuất ảnh trang này.');

        const pageIdx = Math.max(
          0,
          pages.findIndex((p) => p.id === targetPage.id)
        );
        const filename = buildSinglePageExportFilename(
          pageSnapshot,
          pageIdx,
          includeWatermark,
          'png'
        );
        triggerDataUrlDownload(dataUrl, filename);
        showToast(`Đã tải "${filename}"`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Lỗi khi xuất ảnh trang này.');
      } finally {
        setIsExporting(false);
        setExportProgressText(null);
      }
    },
    [activePageId, isExporting, pages, showToast, watermarkConfig]
  );

  // Batch ZIP Export
  const handleDownloadZip = useCallback(
    async (includeWatermark: boolean, onlyCompleted = false) => {
      if (isExporting) return;

      if (includeWatermark && !watermarkConfig.rawDataUrl) {
        showToast('Chưa có Logo Watermark — hãy tải lên file Logo trước khi xuất ZIP có Logo!');
        setIsWatermarkModalOpen(true);
        return;
      }

      const latestCurrentObjects =
        canvasRef.current?.getSerializedObjects() ?? currentPage.canvasObjects;
      const snapshotPages = pages.map((p) =>
        p.id === activePageId ? { ...p, canvasObjects: latestCurrentObjects } : p
      );

      const targetPages = onlyCompleted
        ? snapshotPages.filter((p) => p.isCompleted && Boolean(p.colorImageUrl))
        : snapshotPages;

      setIsExporting(true);
      setExportProgressText('Đang chuẩn bị đóng gói ZIP...');

      try {
        const count = await exportPagesAsZip(targetPages, seriesTitle, {
          includeWatermark,
          watermarkConfig,
          format: 'png',
          quality: 1,
          onProgress: (cur, total) => {
            setExportProgressText(`Đang xuất ${cur}/${total}...`);
          },
        });

        if (count === 0) {
          showToast(
            onlyCompleted
              ? 'Chưa có trang đã lưu hoàn thiện nào để đóng gói ZIP.'
              : 'Chưa có trang nào có ảnh màu để xuất ZIP.'
          );
        } else {
          showToast(
            `Đã đóng gói ZIP thành công ${count} trang (${
              includeWatermark ? 'Có Logo' : 'Không Logo'
            })`
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Lỗi khi tạo file ZIP.');
      } finally {
        setIsExporting(false);
        setExportProgressText(null);
      }
    },
    [
      activePageId,
      currentPage.canvasObjects,
      isExporting,
      pages,
      seriesTitle,
      showToast,
      watermarkConfig,
    ]
  );

  const exportablePagesCount = useMemo(
    () => pages.filter((p) => Boolean(p.colorImageUrl)).length,
    [pages]
  );

  const completedPages = useMemo(
    () => pages.filter((p) => p.isCompleted && Boolean(p.colorImageUrl)),
    [pages]
  );

  return (
    <div className="h-[100dvh] w-full max-w-full flex flex-col bg-[#121316] text-[#F3F4F6] overflow-hidden pb-[58px] md:pb-0">
      {/* Top Studio Header (Compact 0-overflow on Mobile, Full Toolbar on Desktop) */}
      <Header
        seriesTitle={seriesTitle}
        onChangeSeriesTitle={setSeriesTitle}
        currentPageName={currentPage.name}
        currentPageIndex={currentPageIndex}
        totalPages={pages.length}
        autoSaveStatus={autoSaveStatus}
        cloudSyncStatus={cloudSyncStatus}
        onManualCloudSync={() => void handleManualCloudSync()}
        completedCount={completedPages.length}
        canSaveCompletePage={Boolean(currentPage?.colorImageUrl)}
        isSavingPage={isSavingPage}
        onPrevPage={() => {
          if (currentPageIndex > 0) handleSelectPage(pages[currentPageIndex - 1].id);
        }}
        onNextPage={() => {
          if (currentPageIndex < pages.length - 1)
            handleSelectPage(pages[currentPageIndex + 1].id);
        }}
        onAddPage={handleAddPage}
        onSmartJumpCurrentPage={(rawInput) =>
          handleSmartJumpRenamePage(currentPageIndex, rawInput)
        }
        onSaveCompleteAndNext={() => void handleSaveCompleteAndNext()}
        onOpenCompletedGallery={() => void handleOpenCompletedGallery()}
        onDeleteCurrentPage={() => requestDeletePages([currentPage.id])}
        hasWatermarkLogo={Boolean(watermarkConfig.rawDataUrl)}
        onOpenWatermarkModal={() => setIsWatermarkModalOpen(true)}
        canExportCurrentPage={Boolean(currentPage?.colorImageUrl)}
        exportablePagesCount={exportablePagesCount}
        onDownloadCurrentNoLogo={() => void handleDownloadSinglePage(currentPage, false)}
        onDownloadCurrentWithLogo={() => void handleDownloadSinglePage(currentPage, true)}
        onDownloadZipNoLogo={() => void handleDownloadZip(false, false)}
        onDownloadZipWithLogo={() => void handleDownloadZip(true, false)}
        isExporting={isExporting}
        exportProgressText={exportProgressText}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onSwitchToArchiveTab={() => onSwitchToArchiveTab(false)}
        onPublishCurrentPage={handlePublishCurrentPage}
        onPublishAllCompletedPages={handlePublishAllCompleted}
        onPublishAllPages={handlePublishAllPages}
        onOpenPublishPagePicker={handleOpenPublishPagePicker}
        selectedPagesCount={selectedPageIds.size}
        onPublishSelectedPages={handlePublishSelectedBatch}
      />

      {/* Sticky Target Workspace Toolbar (localStorage persistent target + strict append-only publish) */}
      <StickyTargetBar
        comics={comics}
        canPushCurrentPage={Boolean(currentPage?.colorImageUrl)}
        isPushing={isStickyPushing}
        pushStatusText={stickyPushStatusText}
        lastPushedError={stickyPushError}
        nextPageHint={stickyNextPageHint}
        stickyTarget={stickyTarget}
        onChangeStickyTarget={(next) => {
          setStickyTarget(next);
          setStickyPushError(null);
        }}
        onSyncNextPageHint={setStickyNextPageHint}
        onPushCurrentPageAppend={handleStrictAppendCurrentPage}
        onStoryCreated={onStoryCreatedFromStudio}
        onChapterCreated={onChapterCreatedFromStudio}
        onNotify={showToast}
      />

      {/* Mobile & Tablet 4-Tab Panel Switcher (< 1024px): Prevents 4-Column Horizontal Overflow */}
      <div
        role="tablist"
        aria-label="Chọn khu vực làm việc Xưởng Dàn Chữ"
        className="grid lg:hidden grid-cols-4 h-[42px] shrink-0 bg-[#17191E] border-b border-[#2E323B] px-1.5 gap-1 items-center w-full max-w-full"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileStudioTab === 'pages'}
          onClick={() => setMobileStudioTab('pages')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap truncate transition-colors cursor-pointer ${
            mobileStudioTab === 'pages'
              ? 'bg-[#2563EB] text-white shadow-xs'
              : 'text-[#CBD5E1] hover:bg-[#232732]'
          }`}
        >
          <Files className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Trang ({pages.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mobileStudioTab === 'source'}
          onClick={() => setMobileStudioTab('source')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap truncate transition-colors cursor-pointer ${
            mobileStudioTab === 'source'
              ? 'bg-[#2563EB] text-white shadow-xs'
              : 'text-[#CBD5E1] hover:bg-[#232732]'
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Ảnh Gốc</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mobileStudioTab === 'dialogues'}
          onClick={() => setMobileStudioTab('dialogues')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap truncate transition-colors cursor-pointer ${
            mobileStudioTab === 'dialogues'
              ? 'bg-[#2563EB] text-white shadow-xs'
              : 'text-[#CBD5E1] hover:bg-[#232732]'
          }`}
        >
          <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            Thoại{currentPage.dialogues.length > 0 ? ` (${currentPage.dialogues.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mobileStudioTab === 'canvas'}
          onClick={() => setMobileStudioTab('canvas')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap truncate transition-colors cursor-pointer ${
            mobileStudioTab === 'canvas'
              ? 'bg-[#2563EB] text-white shadow-xs'
              : 'text-[#CBD5E1] hover:bg-[#232732]'
          }`}
        >
          <Paintbrush className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Dàn Chữ</span>
        </button>
      </div>

      {/* 4-Area Responsive Workspace: Single Full-Width Active Tab on Mobile (< 1024px), 4 Columns Side-by-Side on Desktop */}
      <div className="flex-1 flex min-h-0 min-w-0 w-full overflow-hidden">
        <div
          className={`${
            mobileStudioTab === 'pages' ? 'flex w-full' : 'hidden'
          } lg:flex lg:w-[168px] shrink-0 h-full min-h-0 min-w-0`}
        >
          <BatchPagesSidebar
            pages={pages}
            activePageId={currentPage.id}
            highlightedPageId={highlightedPageId}
            pageNaming={pageNaming}
            selectedPageIds={selectedPageIds}
            onToggleSelectPage={handleToggleSelectPage}
            onSelectAllPages={handleSelectAllPages}
            onClearSelection={handleClearSelection}
            onBatchDeleteSelected={() => requestDeletePages(Array.from(selectedPageIds))}
            onBatchMoveSelected={handleBatchMoveSelected}
            onBatchPublishSelected={handlePublishSelectedBatch}
            onChangePageNaming={handleChangePageNaming}
            onSmartJumpRenamePage={handleSmartJumpRenamePage}
            onAutoRenumberAllFromStart={handleAutoRenumberAllFromStart}
            onInsertBlankAtSlot={handleInsertBlankAtSlot}
            onInsertFilesAtSlot={(idx, files, target) =>
              void handleInsertFilesAtSlot(idx, files, target)
            }
            onPasteImageAtSlot={(idx, target) => void handlePasteImageAtSlot(idx, target)}
            onDuplicatePage={handleDuplicatePage}
            onReplacePageImage={(id, file, target) =>
              void handleReplacePageImage(id, file, target)
            }
            onSelectPage={handleSelectPage}
            onRequestDeletePage={(id) => requestDeletePages([id])}
            onReorderPages={handleReorderPages}
            onBatchUploadImages={(files, target) => void handleBatchUploadImages(files, target)}
          />
        </div>

        <main
          className={`${
            mobileStudioTab === 'pages' ? 'hidden lg:flex' : 'flex'
          } flex-1 min-w-0 min-h-0 w-full overflow-hidden`}
        >
          <div
            className={`${
              mobileStudioTab === 'source' ? 'flex w-full' : 'hidden'
            } lg:flex lg:w-[30%] lg:min-w-[260px] h-full min-h-0 min-w-0`}
          >
            <SourceImagePanel
              isFocused={activePanel === 'source'}
              onFocusPanel={() => setActivePanel('source')}
              sourceImageUrl={currentPage.sourceImageUrl}
              sourceFileName={currentPage.sourceFileName}
              rotation={currentPage.sourceRotation}
              onRotationChange={handleSourceRotationChange}
              onImageLoad={handleSourceImageLoad}
              onClearImage={handleClearSourceImage}
              onPasteButtonClick={() => void handlePasteButtonClick('source')}
              onExtractText={() => void handleExtractText()}
              isExtracting={isExtracting}
              extractError={extractError}
              onDismissError={() => setExtractError(null)}
              dialogues={currentPage.dialogues}
              selectedDialogueId={selectedDialogueId}
              onSelectDialogue={handleSelectDialogue}
              isDoubleSpread={currentPage.isDoubleSpread}
              doubleSpreadPreviewLabel={doubleSpreadPreviewLabel}
              stitchSession={sourceStitchSession}
              isCommittingStitch={isCommittingStitch}
              onUpdateStitchSession={(updater) =>
                setSourceStitchSession((prev) => (prev ? updater(prev) : null))
              }
              onCommitStitch={() => void handleCommitStitch('source')}
              onReplaceStitchInstead={() => handleReplaceStitchInstead('source')}
              onCancelStitch={() => setSourceStitchSession(null)}
            />
          </div>

          <div
            className={`${
              mobileStudioTab === 'dialogues' ? 'flex w-full' : 'hidden'
            } lg:flex lg:w-[26%] lg:min-w-[240px] h-full min-h-0 min-w-0`}
          >
            <DialogueEditorPanel
              dialogues={currentPage.dialogues}
              readingDirection={currentPage.readingDirection}
              onReadingDirectionChange={handleReadingDirectionChange}
              selectedDialogueId={selectedDialogueId}
              onSelectDialogue={handleSelectDialogue}
              onUpdateDialogueText={handleUpdateDialogueText}
              onUpdateDialogueCategory={handleUpdateDialogueCategory}
              onDeleteDialogue={handleDeleteDialogue}
              onClearAllDialogues={handleClearAllDialogues}
              onReorderDialogues={handleReorderDialogues}
              onAddManualDialogue={handleAddManualDialogue}
              onPushSingleToCanvas={handlePushSingleToCanvas}
              onPushAllToCanvas={handlePushAllToCanvas}
              isExtracting={isExtracting}
            />
          </div>

          <div
            className={`${
              mobileStudioTab === 'canvas' ? 'flex w-full' : 'hidden'
            } lg:flex lg:w-[44%] lg:min-w-[340px] h-full min-h-0 min-w-0`}
          >
            <ColorCanvasPanel
              ref={canvasRef}
              page={currentPage}
              isFocused={activePanel === 'color'}
              onFocusPanel={() => setActivePanel('color')}
              onLoadColorImage={handleLoadColorImage}
              onClearColorImage={handleClearColorImage}
              onPasteButtonClick={() => void handlePasteButtonClick('color')}
              onCanvasObjectsChange={handleCanvasObjectsChange}
              customFonts={customFonts}
              defaultFontPref={defaultFontPref}
              onUpdateDefaultFontPref={handleUpdateDefaultFontPref}
              onUploadFont={handleUploadFont}
              onDeleteCustomFont={handleDeleteCustomFont}
              onSelectDialogueFromCanvas={setSelectedDialogueId}
              onCanvasTextEdited={handleCanvasTextEdited}
              onDialoguePresenceChange={handleDialoguePresenceChange}
              watermarkConfig={watermarkConfig}
              onOpenWatermarkModal={() => setIsWatermarkModalOpen(true)}
              onSaveCompleteAndNext={() => void handleSaveCompleteAndNext()}
              isSavingPage={isSavingPage}
              doubleSpreadPreviewLabel={doubleSpreadPreviewLabel}
              stitchSession={colorStitchSession}
              isCommittingStitch={isCommittingStitch}
              onUpdateStitchSession={(updater) =>
                setColorStitchSession((prev) => (prev ? updater(prev) : null))
              }
              onCommitStitch={() => void handleCommitStitch('color')}
              onReplaceStitchInstead={() => handleReplaceStitchInstead('color')}
              onCancelStitch={() => setColorStitchSession(null)}
            />
          </div>
        </main>
      </div>

      {/* Mobile Admin Bottom Switcher Bar when in Tab 2 */}
      <nav
        aria-label="Chuyển đổi tab quản trị điện thoại"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[58px] bg-[#1E2025]/95 backdrop-blur-md border-t border-[#2E323B] grid grid-cols-3 items-center px-2 pb-safe"
      >
        <button
          type="button"
          onClick={() => onSwitchToArchiveTab(false)}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[#CBD5E1] hover:text-white"
        >
          <BookOpen className="w-5 h-5" />
          <span className="text-[10px] font-medium">Tủ Sách</span>
        </button>
        <button
          type="button"
          onClick={() => onSwitchToArchiveTab(true)}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[#CBD5E1] hover:text-white"
        >
          <Crown className="w-5 h-5" />
          <span className="text-[10px] font-medium">Quản Trị</span>
        </button>
        <button
          type="button"
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[#60A5FA] font-semibold"
        >
          <Wrench className="w-5 h-5" />
          <span className="text-[10px]">Xưởng Chữ</span>
        </button>
      </nav>

      {/* 6-Second Undo Toast after Single or Batch Delete */}
      {undoDeleteState && (
        <div className="fixed bottom-16 md:bottom-5 left-1/2 -translate-x-1/2 z-[65] px-4 py-2.5 rounded-xl bg-[#0F172A] border border-[#3B82F6]/65 shadow-2xl flex items-center gap-3">
          <span className="text-xs font-medium text-[#F8FAFC]">{undoDeleteState.message}</span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="px-3 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Hoàn tác</span>
          </button>
        </div>
      )}

      {/* Subtle Studio Toast Feedback */}
      {toastMessage && !undoDeleteState && (
        <div className="fixed bottom-16 md:bottom-4 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-md bg-[#1E2025] border border-[#3B82F6]/65 shadow-2xl text-xs font-medium text-[#F3F4F6] pointer-events-none">
          {toastMessage}
        </div>
      )}

      <OfflineIndicator />

      {/* Completed Pages Gallery Modal */}
      <CompletedGalleryModal
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
        completedPages={completedPages}
        watermarkConfig={watermarkConfig}
        onOpenWatermarkModal={() => setIsWatermarkModalOpen(true)}
        onEditPage={(pageId) => handleSelectPage(pageId)}
        onDownloadSinglePage={(page, includeWatermark) =>
          void handleDownloadSinglePage(page, includeWatermark)
        }
        onDownloadAllCompletedZip={(includeWatermark) =>
          void handleDownloadZip(includeWatermark, true)
        }
        isExporting={isExporting}
        exportProgressText={exportProgressText}
      />

      {/* Watermark Configuration Modal */}
      <WatermarkModal
        isOpen={isWatermarkModalOpen}
        onClose={() => setIsWatermarkModalOpen(false)}
        config={watermarkConfig}
        onChangeConfig={handleWatermarkConfigChange}
      />

      {/* Visual Picker Modal: Choose 1 or Multiple Studio Pages to Publish */}
      <StudioPagePickerModal
        isOpen={isPublishPickerOpen}
        onClose={() => setIsPublishPickerOpen(false)}
        pages={pages}
        activePageId={currentPage.id}
        initialSelectedIds={selectedPageIds}
        onConfirmSelection={handleConfirmPublishPicker}
      />

      {/* Direct Publish Bridge Modal (Studio -> Nile Royal Archive) */}
      <PublishToArchiveModal
        isOpen={publishModalState.isOpen}
        onClose={() => setPublishModalState((s) => ({ ...s, isOpen: false }))}
        sourcePages={publishModalState.pages}
        modeLabel={publishModalState.modeLabel}
        watermarkConfig={watermarkConfig}
        comics={comics}
        onAddComic={onAddComic}
        onSaveChapter={onSaveChapter}
        onOpenPublishedInArchive={onOpenPublishedInArchive}
      />

      {/* Safe Deletion Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(confirmDeleteState)}
        title={confirmDeleteState?.title || ''}
        description={confirmDeleteState?.description || ''}
        onConfirm={executeConfirmedDelete}
        onCancel={() => setConfirmDeleteState(null)}
      />
    </div>
  );
}
