export type ThemeMode = 'light' | 'dark';

export type HomeFilter = 'latest' | 'hot' | 'completed';

export type PageOrientation = 'vertical' | 'horizontal';

export type ReaderWidthMode = '800' | '1000' | 'full';

export type ComicStatus = 'ongoing' | 'completed';

export type UserRole = 'admin' | 'reader';

export interface ComicPage {
  id: string;
  src: string;
  orientation: PageOrientation;
  width?: number;
  height?: number;
  caption?: string;
}

export interface ComicChapter {
  id: string;
  comicId: string;
  chapterNumber: number;
  title: string;
  thumbnailUrl?: string;
  updatedAt: string;
  pages: ComicPage[];
  pageCount?: number;
}

export interface ComicSeries {
  id: string;
  title: string;
  author: string;
  coverUrl: string;
  description: string;
  genres: string[];
  status: ComicStatus;
  views: number;
  updatedAt: string;
  isPrivateVip: boolean;
  isHot: boolean;
  isHidden: boolean;
  chapters: ComicChapter[];
}

export interface ArchiveUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  /** Map of comicId -> array of unlocked chapter numbers */
  permissions: Record<string, number[]>;
}

export interface ArchiveStateSnapshot {
  comics: ComicSeries[];
  users: ArchiveUser[];
}

export type ActiveView =
  | { name: 'home' }
  | { name: 'series'; comicId: string }
  | { name: 'reader'; comicId: string; chapterNumber: number }
  | {
      name: 'admin';
      initialTab?: 'comics' | 'chapters' | 'users';
      editComicId?: string;
      editChapterNumber?: number;
      openCreateComic?: boolean;
    };

export type UnifiedWorkspaceTab = 'archive' | 'studio';
