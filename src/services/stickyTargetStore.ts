export interface StickyTargetWorkspace {
  activeStoryId: string;
  activeStoryTitle: string;
  activeStorySlug: string;
  activeChapterId: string;
  activeChapterTitle: string;
  activeChapterNumber: number;
  activeChapterSlug: string;
}

const STICKY_TARGET_STORAGE_KEY = 'comic_studio_sticky_target_v1';

// Also mirror individual keys as requested for direct inspectability & backwards compatibility
const KEY_STORY_ID = 'activeStoryId';
const KEY_STORY_TITLE = 'activeStoryTitle';
const KEY_CHAPTER_ID = 'activeChapterId';
const KEY_CHAPTER_TITLE = 'activeChapterTitle';

export function loadStickyTargetWorkspace(): StickyTargetWorkspace | null {
  try {
    const raw = localStorage.getItem(STICKY_TARGET_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StickyTargetWorkspace>;
      if (
        parsed &&
        typeof parsed.activeStoryId === 'string' &&
        parsed.activeStoryId.trim() &&
        typeof parsed.activeChapterId === 'string' &&
        parsed.activeChapterId.trim()
      ) {
        return {
          activeStoryId: parsed.activeStoryId,
          activeStoryTitle: parsed.activeStoryTitle || 'Bộ truyện đã chọn',
          activeStorySlug: parsed.activeStorySlug || 'bo-truyen',
          activeChapterId: parsed.activeChapterId,
          activeChapterTitle: parsed.activeChapterTitle || `Tập ${parsed.activeChapterNumber || 1}`,
          activeChapterNumber: Number(parsed.activeChapterNumber) || 1,
          activeChapterSlug: parsed.activeChapterSlug || `tap-${parsed.activeChapterNumber || 1}`,
        };
      }
    }

    // Fallback to individual keys if present
    const storyId = localStorage.getItem(KEY_STORY_ID);
    const chapterId = localStorage.getItem(KEY_CHAPTER_ID);
    if (storyId && chapterId) {
      return {
        activeStoryId: storyId,
        activeStoryTitle: localStorage.getItem(KEY_STORY_TITLE) || 'Bộ truyện đã chọn',
        activeStorySlug: 'bo-truyen',
        activeChapterId: chapterId,
        activeChapterTitle: localStorage.getItem(KEY_CHAPTER_TITLE) || 'Tập 1',
        activeChapterNumber: 1,
        activeChapterSlug: 'tap-1',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStickyTargetWorkspace(target: StickyTargetWorkspace): void {
  try {
    localStorage.setItem(STICKY_TARGET_STORAGE_KEY, JSON.stringify(target));
    localStorage.setItem(KEY_STORY_ID, target.activeStoryId);
    localStorage.setItem(KEY_STORY_TITLE, target.activeStoryTitle);
    localStorage.setItem(KEY_CHAPTER_ID, target.activeChapterId);
    localStorage.setItem(KEY_CHAPTER_TITLE, target.activeChapterTitle);
  } catch {
    // Ignore storage quota issues
  }
}

export function clearStickyTargetWorkspace(): void {
  try {
    localStorage.removeItem(STICKY_TARGET_STORAGE_KEY);
    localStorage.removeItem(KEY_STORY_ID);
    localStorage.removeItem(KEY_STORY_TITLE);
    localStorage.removeItem(KEY_CHAPTER_ID);
    localStorage.removeItem(KEY_CHAPTER_TITLE);
  } catch {
    // Ignore
  }
}
