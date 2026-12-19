import { INITIAL_ARCHIVE_SNAPSHOT } from '../data/seedData';
import type {
  ArchiveStateSnapshot,
  ArchiveUser,
  ComicSeries,
  ThemeMode,
} from '../types/archive';

const ARCHIVE_LS_KEY = 'nile_royal_archive_snapshot_v1';
const THEME_LS_KEY = 'nile_royal_theme_v1';
const ARCHIVE_IDB_NAME = 'nile_royal_archive_db';
const ARCHIVE_IDB_STORE = 'archive_state';
const ARCHIVE_IDB_KEY = 'snapshot_v1';

function openArchiveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(ARCHIVE_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ARCHIVE_IDB_STORE)) {
        db.createObjectStore(ARCHIVE_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không thể mở Archive IndexedDB.'));
  });
}

function sanitizeUserRecord(raw: unknown): ArchiveUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.email !== 'string') return null;
  const email = r.email.trim().toLowerCase();
  const permissions: Record<string, number[]> = {};
  if (r.permissions && typeof r.permissions === 'object') {
    for (const [comicId, chList] of Object.entries(r.permissions as Record<string, unknown>)) {
      if (Array.isArray(chList)) {
        permissions[comicId] = chList
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n) && n > 0);
      }
    }
  }
  return {
    id: r.id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : email,
    email,
    role: r.role === 'admin' ? 'admin' : 'reader',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    permissions,
  };
}

function normalizeSnapshot(parsed: unknown): ArchiveStateSnapshot {
  if (!parsed || typeof parsed !== 'object') {
    return INITIAL_ARCHIVE_SNAPSHOT;
  }
  const obj = parsed as Record<string, unknown>;
  const comics = Array.isArray(obj.comics) ? (obj.comics as ComicSeries[]) : [];
  const users = Array.isArray(obj.users)
    ? obj.users.map(sanitizeUserRecord).filter((u): u is ArchiveUser => u !== null)
    : [];
  return { comics, users };
}

export const archiveRepository = {
  loadSnapshot(): ArchiveStateSnapshot {
    try {
      const raw = localStorage.getItem(ARCHIVE_LS_KEY);
      if (!raw) return INITIAL_ARCHIVE_SNAPSHOT;
      return normalizeSnapshot(JSON.parse(raw));
    } catch {
      return INITIAL_ARCHIVE_SNAPSHOT;
    }
  },

  async loadSnapshotAsync(): Promise<ArchiveStateSnapshot | null> {
    try {
      const db = await openArchiveDb();
      const stored = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(ARCHIVE_IDB_STORE, 'readonly');
        const store = tx.objectStore(ARCHIVE_IDB_STORE);
        const req = store.get(ARCHIVE_IDB_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (!stored) return null;
      return normalizeSnapshot(stored);
    } catch {
      return null;
    }
  },

  saveSnapshot(snapshot: ArchiveStateSnapshot): void {
    const cleanSnapshot: ArchiveStateSnapshot = {
      comics: snapshot.comics,
      users: snapshot.users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt,
        permissions: u.permissions,
      })),
    };

    try {
      localStorage.setItem(ARCHIVE_LS_KEY, JSON.stringify(cleanSnapshot));
    } catch {
      // Fallback safely to IndexedDB when localStorage is full
    }

    void (async () => {
      try {
        const db = await openArchiveDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(ARCHIVE_IDB_STORE, 'readwrite');
          const store = tx.objectStore(ARCHIVE_IDB_STORE);
          const req = store.put(cleanSnapshot, ARCHIVE_IDB_KEY);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      } catch (err) {
        console.warn('Archive IndexedDB save failed:', err);
      }
    })();
  },

  loadTheme(): ThemeMode {
    try {
      const saved = localStorage.getItem(THEME_LS_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
      return 'light';
    } catch {
      return 'light';
    }
  },

  saveTheme(theme: ThemeMode): void {
    try {
      localStorage.setItem(THEME_LS_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  },
};

export function canUserReadChapter(
  user: ArchiveUser | null,
  comicId: string,
  chapterNumber: number
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const granted = user.permissions[comicId];
  return Array.isArray(granted) && granted.includes(chapterNumber);
}

export function getUnlockedCountForComic(user: ArchiveUser | null, comic: ComicSeries): number {
  if (!user) return 0;
  if (user.role === 'admin') {
    return comic.chapters.length;
  }
  const grantedSet = new Set(user.permissions[comic.id] || []);
  return comic.chapters.filter((ch) => grantedSet.has(ch.chapterNumber)).length;
}

export function formatViews(views: number): string {
  const safe = Math.max(0, Number(views) || 0);
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1)}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(1)}K`;
  return String(safe);
}
