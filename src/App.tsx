import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { AlertTriangle, CheckCircle2, Info, RefreshCw, X } from 'lucide-react';
import { AuthModal } from './components/archive/AuthModal';
import { BookshelfGrid } from './components/archive/BookshelfGrid';
import { LockedNoticeModal } from './components/archive/LockedNoticeModal';
import { Navbar } from './components/archive/Navbar';
import { RoyalEmblem } from './components/archive/RoyalEmblem';
import { SeriesDetailView } from './components/archive/SeriesDetailView';
import { ShareChapterModal } from './components/archive/ShareChapterModal';
import { WebtoonReader } from './components/archive/WebtoonReader';
import { AdminDashboard } from './components/archive/admin/AdminDashboard';
import { TypesetterStudio } from './components/TypesetterStudio';
import { auth } from './firebase';
import { type PermissionsByEmailMap } from './services/archiveApi';
import {
  archiveRepository,
  canUserReadChapter,
} from './services/archiveRepository';
import type { AuthUserDTO } from './services/authClient';
import {
  fetchFirestoreArchiveCatalog,
  grantChapterAccessFirestore,
  revokeChapterAccessFirestore,
  upsertUserProfileInFirestore,
} from './services/firestoreArchive';
import {
  exportFullWorkspaceBackupZip,
  importFullWorkspaceBackupZip,
} from './services/fullBackupService';
import {
  createStoryInSupabase,
  deleteChapterInSupabase,
  deleteStoryInSupabase,
  fetchArchiveFromSupabase,
  fetchChapterPagesFromSupabase,
  incrementStoryViewsInSupabase,
  saveFullChapterInSupabase,
  updateStoryInSupabase,
} from './services/supabaseArchive';
import { getMissingSupabaseEnvVars, isSupabaseConfigured } from './services/supabaseClient';
import type {
  ActiveView,
  ArchiveUser,
  ComicChapter,
  ComicSeries,
  HomeFilter,
  ThemeMode,
  UnifiedWorkspaceTab,
} from './types/archive';

interface ActiveSession {
  token: string;
  user: AuthUserDTO;
}

interface PendingSharedTarget {
  comicId: string;
  chapterNumber: number;
}

function parseSharedLinkFromUrl(): PendingSharedTarget | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const comicId = (params.get('comic') || '').trim();
    const rawChapter = params.get('chapter');
    const chapterNumber = rawChapter ? Math.floor(Number(rawChapter)) : NaN;
    if (comicId && Number.isFinite(chapterNumber) && chapterNumber > 0) {
      return { comicId, chapterNumber };
    }
    return null;
  } catch {
    return null;
  }
}

function clearSharedQueryParams(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('comic') || url.searchParams.has('chapter')) {
      url.searchParams.delete('comic');
      url.searchParams.delete('chapter');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // Ignore history API issues
  }
}

function mergeUserDTOIntoList(
  existingUsers: ArchiveUser[],
  dto: AuthUserDTO
): ArchiveUser[] {
  const email = dto.email.trim().toLowerCase();
  const safeRole = dto.role === 'admin' ? 'admin' : 'reader';
  const idx = existingUsers.findIndex(
    (u) => u.id === dto.id || u.email.toLowerCase() === email
  );
  if (idx >= 0) {
    const existing = existingUsers[idx];
    const updated: ArchiveUser = {
      ...existing,
      id: dto.id,
      name: dto.name || existing.name,
      email,
      role: safeRole,
      createdAt: dto.createdAt || existing.createdAt,
    };
    const next = [...existingUsers];
    next[idx] = updated;
    return next;
  }
  return [
    ...existingUsers,
    {
      id: dto.id,
      name: dto.name || email,
      email,
      role: safeRole,
      createdAt: dto.createdAt || new Date().toISOString(),
      permissions: {},
    },
  ];
}

function mergePermissionsByEmailIntoUsers(
  existingUsers: ArchiveUser[],
  permissionsByEmail: PermissionsByEmailMap
): ArchiveUser[] {
  const byEmail = new Map<string, ArchiveUser>();
  for (const u of existingUsers) {
    byEmail.set(u.email.toLowerCase(), { ...u });
  }

  for (const [rawEmail, perms] of Object.entries(permissionsByEmail)) {
    const email = rawEmail.trim().toLowerCase();
    if (!email) continue;
    const existing = byEmail.get(email);
    if (existing) {
      byEmail.set(email, {
        ...existing,
        permissions: { ...perms },
      });
    } else {
      byEmail.set(email, {
        id: `invited-${email}`,
        name: email.split('@')[0] || email,
        email,
        role: 'reader',
        createdAt: new Date().toISOString(),
        permissions: { ...perms },
      });
    }
  }

  for (const [email, u] of byEmail.entries()) {
    if (u.role === 'admin') continue;
    if (!permissionsByEmail[email]) {
      if (u.id.startsWith('invited-')) {
        byEmail.delete(email);
      } else {
        byEmail.set(email, { ...u, permissions: {} });
      }
    }
  }

  return Array.from(byEmail.values());
}

export function App() {
  // Theme (Light default for Royal Archive, persisted)
  const [theme, setTheme] = useState<ThemeMode>(() => archiveRepository.loadTheme());

  // Archive data: stories/chapters/pages ALWAYS come live from Supabase (never stale localStorage cache)
  const initialSnapshot = useMemo(() => archiveRepository.loadSnapshot(), []);
  const [comics, setComics] = useState<ComicSeries[]>([]);
  const [users, setUsers] = useState<ArchiveUser[]>(initialSnapshot.users);
  const [snapshotHydrated, setSnapshotHydrated] = useState(false);
  const [cloudArchiveLoaded, setCloudArchiveLoaded] = useState(false);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [supabaseSyncError, setSupabaseSyncError] = useState<string | null>(null);

  // Firebase Auth session (Google Sign-In)
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Shared link target parsed from URL (?comic=...&chapter=...)
  const [pendingSharedTarget, setPendingSharedTarget] = useState<PendingSharedTarget | null>(
    () => parseSharedLinkFromUrl()
  );

  // Unified workspace tab: ALWAYS defaults to 'archive' (Royal Bookshelf)
  const [workspaceTab, setWorkspaceTab] = useState<UnifiedWorkspaceTab>('archive');
  const [activeView, setActiveView] = useState<ActiveView>({ name: 'home' });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<HomeFilter>('latest');

  // Modals & toast
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [shareModalTarget, setShareModalTarget] = useState<{
    comicId: string;
    chapterNumber: number;
  } | null>(null);
  const [lockedModal, setLockedModal] = useState<{
    isOpen: boolean;
    comicTitle: string;
    chapterNumber: number | null;
  }>({ isOpen: false, comicTitle: '', chapterNumber: null });
  const [toast, setToast] = useState<{
    message: string;
    kind: 'success' | 'info' | 'error';
  } | null>(null);
  const [isBackupBusy, setIsBackupBusy] = useState(false);
  const [backupProgressText, setBackupProgressText] = useState<string | null>(null);
  const [studioReloadKey, setStudioReloadKey] = useState(0);
  const toastTimerRef = useRef<number | null>(null);
  const comicsRef = useRef<ComicSeries[]>(comics);
  comicsRef.current = comics;
  const usersRef = useRef<ArchiveUser[]>(users);
  usersRef.current = users;
  const activeViewRef = useRef<ActiveView>(activeView);
  activeViewRef.current = activeView;
  const loadingChapterKeysRef = useRef<Set<string>>(new Set());

  const showToast = useCallback(
    (message: string, kind: 'success' | 'info' | 'error' = 'success') => {
      setToast({ message, kind });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(
        () => {
          setToast(null);
        },
        kind === 'error' ? 6500 : 3800
      );
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    archiveRepository.saveTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Hydrate ONLY user list cache from IndexedDB (never load stale comics from browser storage)
  useEffect(() => {
    let active = true;
    archiveRepository
      .loadSnapshotAsync()
      .then((idbSnap) => {
        if (!active) return;
        if (idbSnap && idbSnap.users.length > 0) {
          setUsers((prev) => {
            const merged = [...idbSnap.users];
            for (const localUser of prev) {
              if (!merged.some((u) => u.email.toLowerCase() === localUser.email.toLowerCase())) {
                merged.push(localUser);
              }
            }
            return merged;
          });
        }
      })
      .finally(() => {
        if (active) setSnapshotHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist ONLY users cache locally — NEVER persist comics in localStorage/IndexedDB
  useEffect(() => {
    if (!snapshotHydrated) return;
    archiveRepository.saveSnapshot({ comics: [], users });
  }, [users, snapshotHydrated]);

  // Primary Authentication: Firebase Google Sign-In observer
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser || !fbUser.email) {
        setSession(null);
        setWorkspaceTab('archive');
        setActiveView((prev) => (prev.name === 'admin' ? { name: 'home' } : prev));
        setAuthReady(true);
        return;
      }

      try {
        const [profile, idToken] = await Promise.all([
          upsertUserProfileInFirestore(fbUser),
          fbUser.getIdToken(),
        ]);
        if (!active) return;
        const dto: AuthUserDTO = {
          id: profile.id,
          name: profile.name,
          email: profile.email,
          role: profile.role,
          createdAt: profile.createdAt,
        };
        setSession({ token: idToken, user: dto });
        setUsers((prev) => mergeUserDTOIntoList(prev, dto));
      } catch (err) {
        console.error('Could not initialize Firebase user profile:', err);
      } finally {
        if (active) setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Compute currentUser with live permissions from `users`
  const currentUser: ArchiveUser | null = useMemo(() => {
    if (!session?.user) return null;
    const email = session.user.email.toLowerCase();
    const matched = users.find(
      (u) => u.id === session.user.id || u.email.toLowerCase() === email
    );
    const safeRole = session.user.role === 'admin' ? 'admin' : 'reader';
    if (matched) {
      return {
        ...matched,
        role: safeRole,
        name: session.user.name || matched.name,
      };
    }
    return {
      id: session.user.id,
      name: session.user.name,
      email,
      role: safeRole,
      createdAt: session.user.createdAt,
      permissions: {},
    };
  }, [session, users]);

  // STRICT RBAC: Only verified Firebase Admin can access Studio or Admin Dashboard
  const isAdmin = Boolean(
    session?.token && currentUser && currentUser.role === 'admin'
  );

  // Guard: If user is NOT admin, immediately lock workspaceTab to 'archive' and block 'admin' view
  useEffect(() => {
    if (!isAdmin) {
      if (workspaceTab !== 'archive') {
        setWorkspaceTab('archive');
      }
      if (activeView.name === 'admin') {
        setActiveView({ name: 'home' });
      }
    }
  }, [isAdmin, workspaceTab, activeView.name]);

  // ALWAYS fetch the latest ordered pages directly from Supabase when opening a chapter
  const ensureChapterPagesLoaded = useCallback(
    async (comicId: string, chapterNumber: number) => {
      const targetComic = comicsRef.current.find((c) => c.id === comicId);
      const targetCh = targetComic?.chapters.find((ch) => ch.chapterNumber === chapterNumber);
      if (!targetCh) return;

      const key = `${comicId}:${targetCh.id}`;
      if (loadingChapterKeysRef.current.has(key)) return;
      loadingChapterKeysRef.current.add(key);

      try {
        const loadedPages = await fetchChapterPagesFromSupabase(targetCh.id);
        setComics((prev) =>
          prev.map((c) => {
            if (c.id !== comicId) return c;
            return {
              ...c,
              chapters: c.chapters.map((ch) =>
                ch.id === targetCh.id
                  ? {
                      ...ch,
                      pages: loadedPages,
                      pageCount: loadedPages.length,
                      thumbnailUrl: ch.thumbnailUrl || loadedPages[0]?.src,
                    }
                  : ch
              ),
            };
          })
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách trang của tập truyện từ Supabase.';
        console.error('[App] Lỗi tải trang tập truyện từ Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
      } finally {
        loadingChapterKeysRef.current.delete(key);
      }
    },
    [showToast]
  );

  // Load Archive catalog directly from Supabase (single source of truth) and permissions from Firestore
  const refreshCatalogAndPermissions = useCallback(
    async (
      userEmail: string | null,
      userIsAdmin: boolean,
      _token: string | null,
      options?: { silent?: boolean }
    ) => {
      if (!options?.silent) {
        setIsLoadingCatalog(true);
      }

      // 1. Load live stories & chapters strictly from Supabase
      if (!isSupabaseConfigured()) {
        const missing = getMissingSupabaseEnvVars();
        const msg = `Chưa cấu hình biến môi trường Supabase (${missing.join(', ')}) trên môi trường hiện tại. Hãy thêm các biến này trong phần Environment Variables của Cloudflare Pages / Vercel (hoặc file .env) để đồng bộ dữ liệu truyện giữa máy tính và điện thoại.`;
        console.warn('[App] Chưa cấu hình Supabase trên môi trường hiện tại:', { missing });
        setSupabaseSyncError(msg);
        setComics([]);
        setIsLoadingCatalog(false);
        setCloudArchiveLoaded(true);
      } else {
        try {
          const supabaseStories = await fetchArchiveFromSupabase(userIsAdmin);
          setSupabaseSyncError(null);
          setComics((prev) => {
            // Preserve currently opened reader pages momentarily to avoid screen flash while live pages reload
            const currentView = activeViewRef.current;
            if (currentView.name !== 'reader') return supabaseStories;
            const prevComic = prev.find((c) => c.id === currentView.comicId);
            const prevCh = prevComic?.chapters.find(
              (ch) => ch.chapterNumber === currentView.chapterNumber
            );
            if (!prevCh || prevCh.pages.length === 0) return supabaseStories;
            return supabaseStories.map((story) => {
              if (story.id !== currentView.comicId) return story;
              return {
                ...story,
                chapters: story.chapters.map((ch) =>
                  ch.id === prevCh.id ? { ...ch, pages: prevCh.pages } : ch
                ),
              };
            });
          });
        } catch (sbErr) {
          const msg =
            sbErr instanceof Error
              ? sbErr.message
              : 'Không thể tải dữ liệu Tủ Sách từ Supabase. Kiểm tra kết nối mạng, bảng dữ liệu và quyền RLS.';
          console.error('[App] Lỗi đồng bộ Tủ Sách từ Supabase:', sbErr);
          setSupabaseSyncError(msg);
          if (!options?.silent) {
            showToast(msg, 'error');
          }
        } finally {
          setIsLoadingCatalog(false);
          setCloudArchiveLoaded(true);
        }
      }

      // 2. Load Gmail reader permissions from Firestore (non-blocking for Supabase catalog)
      try {
        const result = await fetchFirestoreArchiveCatalog({
          isAdmin: userIsAdmin,
          userEmail,
        });

        if (userIsAdmin) {
          setUsers((prev) => {
            let next = [...prev];
            for (const regUser of result.registeredUsers) {
              next = mergeUserDTOIntoList(next, {
                id: regUser.id,
                name: regUser.name,
                email: regUser.email,
                role: regUser.role,
                createdAt: regUser.createdAt,
              });
            }
            next = mergePermissionsByEmailIntoUsers(next, result.allPermissionsByEmail);
            return next;
          });
        } else if (userEmail) {
          const cleanEmail = userEmail.trim().toLowerCase();
          setUsers((prev) => {
            const exists = prev.some((u) => u.email.toLowerCase() === cleanEmail);
            if (!exists) return prev;
            return prev.map((u) =>
              u.email.toLowerCase() === cleanEmail
                ? { ...u, permissions: result.myPermissions }
                : u
            );
          });
        }
      } catch (err) {
        console.warn('[App] Could not load reader permissions from Firestore:', err);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!authReady) return;
    void refreshCatalogAndPermissions(
      session?.user?.email || null,
      isAdmin,
      session?.token || null
    );
  }, [
    authReady,
    session?.user?.email,
    session?.token,
    isAdmin,
    refreshCatalogAndPermissions,
  ]);

  // Refresh live Supabase catalog whenever the user returns to the browser tab/device
  useEffect(() => {
    if (!authReady) return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && workspaceTab === 'archive') {
        void refreshCatalogAndPermissions(
          session?.user?.email || null,
          isAdmin,
          session?.token || null,
          { silent: true }
        );
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    authReady,
    workspaceTab,
    session?.user?.email,
    session?.token,
    isAdmin,
    refreshCatalogAndPermissions,
  ]);

  // Whenever Reader view is active, always fetch fresh pages from Supabase
  useEffect(() => {
    if (activeView.name !== 'reader' || !cloudArchiveLoaded) return;
    void ensureChapterPagesLoaded(activeView.comicId, activeView.chapterNumber);
  }, [activeView, cloudArchiveLoaded, ensureChapterPagesLoaded]);

  // Deep-link handler: when someone opens /?comic=<id>&chapter=<num>
  useEffect(() => {
    if (!pendingSharedTarget || !cloudArchiveLoaded || !authReady) return;

    const targetComic = comics.find((c) => c.id === pendingSharedTarget.comicId);

    if (!currentUser) {
      if (targetComic) {
        setActiveView({ name: 'series', comicId: targetComic.id });
      }
      setAuthModalOpen(true);
      return;
    }

    if (!targetComic) {
      showToast('Không tìm thấy bộ truyện từ liên kết chia sẻ.', 'info');
      setPendingSharedTarget(null);
      clearSharedQueryParams();
      return;
    }

    const allowed = canUserReadChapter(
      currentUser,
      targetComic.id,
      pendingSharedTarget.chapterNumber
    );
    if (allowed) {
      setWorkspaceTab('archive');
      setActiveView({
        name: 'reader',
        comicId: targetComic.id,
        chapterNumber: pendingSharedTarget.chapterNumber,
      });
      void ensureChapterPagesLoaded(targetComic.id, pendingSharedTarget.chapterNumber);
      setPendingSharedTarget(null);
      clearSharedQueryParams();
      showToast(
        `Đã mở Tập ${pendingSharedTarget.chapterNumber} — ${targetComic.title}!`
      );
    } else {
      setActiveView({ name: 'series', comicId: targetComic.id });
      setLockedModal({
        isOpen: true,
        comicTitle: targetComic.title,
        chapterNumber: pendingSharedTarget.chapterNumber,
      });
      setPendingSharedTarget(null);
      clearSharedQueryParams();
    }
  }, [
    pendingSharedTarget,
    cloudArchiveLoaded,
    authReady,
    currentUser,
    comics,
    ensureChapterPagesLoaded,
    showToast,
  ]);

  // Auth handlers
  const handleAuthSuccess = useCallback(
    async (dto: AuthUserDTO, token: string) => {
      setSession({ token, user: dto });
      setUsers((prev) => mergeUserDTOIntoList(prev, dto));
      setAuthModalOpen(false);

      const adminLogin = dto.role === 'admin';
      setCloudArchiveLoaded(false);
      await refreshCatalogAndPermissions(dto.email, adminLogin, token);

      if (adminLogin) {
        showToast('Chào mừng Quản trị viên! Đã kết nối Supabase Tủ Sách & Xưởng Dàn Chữ.');
      } else {
        setWorkspaceTab('archive');
        showToast(`Đăng nhập Google thành công. Xin chào ${dto.name}!`);
      }
    },
    [refreshCatalogAndPermissions, showToast]
  );

  const handleLogout = useCallback(() => {
    void signOut(auth).catch(() => {});
    setSession(null);
    setWorkspaceTab('archive');
    setActiveView((prev) =>
      prev.name === 'admin' || prev.name === 'reader' ? { name: 'home' } : prev
    );
    showToast('Đã đăng xuất khỏi tài khoản Google.', 'info');
  }, [showToast]);

  // Workspace tab switch (strictly Admin only)
  const handleChangeWorkspaceTab = useCallback(
    (tab: UnifiedWorkspaceTab) => {
      if (!isAdmin) {
        setWorkspaceTab('archive');
        return;
      }
      setWorkspaceTab(tab);
      if (tab === 'archive') {
        void refreshCatalogAndPermissions(
          session?.user?.email || null,
          isAdmin,
          session?.token || null,
          { silent: true }
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [isAdmin, refreshCatalogAndPermissions, session?.token, session?.user?.email]
  );

  const handleSwitchToArchiveFromStudio = useCallback(
    (openAdmin?: boolean) => {
      setWorkspaceTab('archive');
      if (openAdmin && isAdmin) {
        setActiveView({ name: 'admin', initialTab: 'chapters' });
      }
      void refreshCatalogAndPermissions(
        session?.user?.email || null,
        isAdmin,
        session?.token || null,
        { silent: true }
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [isAdmin, refreshCatalogAndPermissions, session?.token, session?.user?.email]
  );

  // Navigation handlers for Tab 1 (Royal Archive) — always refresh latest data from Supabase
  const handleNavigateHome = useCallback(() => {
    setWorkspaceTab('archive');
    setActiveView({ name: 'home' });
    void refreshCatalogAndPermissions(
      session?.user?.email || null,
      isAdmin,
      session?.token || null,
      { silent: true }
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [isAdmin, refreshCatalogAndPermissions, session?.token, session?.user?.email]);

  const handleNavigateAdmin = useCallback(() => {
    if (!isAdmin) {
      setAuthModalOpen(true);
      return;
    }
    setWorkspaceTab('archive');
    setActiveView({ name: 'admin', initialTab: 'comics' });
    void refreshCatalogAndPermissions(
      session?.user?.email || null,
      isAdmin,
      session?.token || null,
      { silent: true }
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [isAdmin, refreshCatalogAndPermissions, session?.token, session?.user?.email]);

  const handleSelectComic = useCallback(
    (comicId: string) => {
      setActiveView({ name: 'series', comicId });
      void refreshCatalogAndPermissions(
        session?.user?.email || null,
        isAdmin,
        session?.token || null,
        { silent: true }
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [isAdmin, refreshCatalogAndPermissions, session?.token, session?.user?.email]
  );

  const handleOpenChapter = useCallback(
    (comicId: string, chapterNumber: number) => {
      const targetComic = comicsRef.current.find((c) => c.id === comicId);
      if (!targetComic) return;
      if (!canUserReadChapter(currentUser, comicId, chapterNumber)) {
        setLockedModal({
          isOpen: true,
          comicTitle: targetComic.title,
          chapterNumber,
        });
        return;
      }
      const nextViews = targetComic.views + 1;
      setComics((prev) =>
        prev.map((c) => (c.id === comicId ? { ...c, views: nextViews } : c))
      );
      void incrementStoryViewsInSupabase(comicId, nextViews);
      setActiveView({ name: 'reader', comicId, chapterNumber });
      void ensureChapterPagesLoaded(comicId, chapterNumber);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [currentUser, ensureChapterPagesLoaded]
  );

  const handleOpenPublishedInArchive = useCallback(
    (comicId: string, chapterNumber: number) => {
      setWorkspaceTab('archive');
      setActiveView({ name: 'reader', comicId, chapterNumber });
      void ensureChapterPagesLoaded(comicId, chapterNumber);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      showToast(`Đã mở Tập ${chapterNumber} trên Tủ Sách Hoàng Gia!`);
    },
    [ensureChapterPagesLoaded, showToast]
  );

  // Admin CRUD handlers — STRICTLY await Supabase & Cloudinary before updating UI state (no fake success)
  const handleAddComic = useCallback(
    async (
      comicInput: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
    ): Promise<ComicSeries> => {
      if (!isAdmin) {
        const err = new Error('Chỉ Quản trị viên mới có quyền tạo bộ truyện mới.');
        console.error('[App] handleAddComic bị từ chối:', err);
        throw err;
      }
      try {
        const saved = await createStoryInSupabase(comicInput);
        setSupabaseSyncError(null);
        setComics((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
        return saved;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể lưu bộ truyện lên Supabase / Cloudinary. Vui lòng thử lại.';
        console.error('[App] Lỗi tạo bộ truyện trên Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [isAdmin, showToast]
  );

  const handleUpdateComic = useCallback(
    async (comicId: string, updates: Partial<ComicSeries>): Promise<void> => {
      if (!isAdmin) {
        throw new Error('Chỉ Quản trị viên mới có quyền cập nhật bộ truyện.');
      }
      try {
        const appliedUpdates = await updateStoryInSupabase(comicId, updates);
        setSupabaseSyncError(null);
        setComics((prev) =>
          prev.map((c) =>
            c.id === comicId
              ? { ...c, ...appliedUpdates, updatedAt: new Date().toISOString() }
              : c
          )
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể cập nhật bộ truyện trên Supabase.';
        console.error('[App] Lỗi cập nhật bộ truyện trên Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [isAdmin, showToast]
  );

  const handleDeleteComic = useCallback(
    async (comicId: string): Promise<void> => {
      if (!isAdmin) {
        throw new Error('Chỉ Quản trị viên mới có quyền xóa bộ truyện.');
      }
      try {
        await deleteStoryInSupabase(comicId);
        setSupabaseSyncError(null);
        setComics((prev) => prev.filter((c) => c.id !== comicId));
        setUsers((prev) =>
          prev.map((u) => {
            if (!u.permissions[comicId]) return u;
            const nextPerm = { ...u.permissions };
            delete nextPerm[comicId];
            return { ...u, permissions: nextPerm };
          })
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể xóa bộ truyện trên Supabase.';
        console.error('[App] Lỗi xóa bộ truyện trên Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [isAdmin, showToast]
  );

  const handleSaveChapter = useCallback(
    async (
      comicId: string,
      chapter: ComicChapter,
      _isNew: boolean,
      onProgress?: (statusText: string) => void
    ): Promise<ComicChapter> => {
      if (!isAdmin) {
        throw new Error('Chỉ Quản trị viên mới có quyền lưu và xuất bản tập truyện.');
      }
      const parentComic = comicsRef.current.find((c) => c.id === comicId);
      try {
        const savedChapter = await saveFullChapterInSupabase({
          storyId: comicId,
          storyTitle: parentComic?.title || 'bo-truyen',
          chapter: {
            ...chapter,
            pageCount: chapter.pages.length,
          },
          onProgress,
        });
        setSupabaseSyncError(null);

        setComics((prev) =>
          prev.map((comic) => {
            if (comic.id !== comicId) return comic;
            const exists = comic.chapters.some(
              (ch) =>
                ch.id === savedChapter.id ||
                ch.chapterNumber === savedChapter.chapterNumber
            );
            const nextChapters = exists
              ? comic.chapters.map((ch) =>
                  ch.id === savedChapter.id ||
                  ch.chapterNumber === savedChapter.chapterNumber
                    ? savedChapter
                    : ch
                )
              : [...comic.chapters, savedChapter];
            nextChapters.sort((a, b) => a.chapterNumber - b.chapterNumber);
            return {
              ...comic,
              chapters: nextChapters,
              updatedAt: new Date().toISOString(),
            };
          })
        );

        return savedChapter;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Lỗi lưu tập truyện lên Cloudinary / Supabase.';
        console.error('[App] Lỗi lưu tập truyện lên Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [isAdmin, showToast]
  );

  const handleStoryCreatedFromStudio = useCallback((comic: ComicSeries) => {
    setComics((prev) => {
      if (prev.some((c) => c.id === comic.id)) return prev;
      return [comic, ...prev];
    });
  }, []);

  const handleChapterCreatedFromStudio = useCallback((storyId: string, chapter: ComicChapter) => {
    setComics((prev) =>
      prev.map((c) => {
        if (c.id !== storyId) return c;
        if (c.chapters.some((ch) => ch.id === chapter.id)) return c;
        const nextChapters = [...c.chapters, chapter].sort(
          (a, b) => a.chapterNumber - b.chapterNumber
        );
        return { ...c, chapters: nextChapters, updatedAt: new Date().toISOString() };
      })
    );
  }, []);

  const handleChapterPagesAppendedFromStudio = useCallback(
    (storyId: string, chapterId: string, appendedPages: ComicChapter['pages']) => {
      setComics((prev) =>
        prev.map((c) => {
          if (c.id !== storyId) return c;
          return {
            ...c,
            updatedAt: new Date().toISOString(),
            chapters: c.chapters.map((ch) => {
              if (ch.id !== chapterId) return ch;
              const nextPages =
                ch.pages.length > 0 ? [...ch.pages, ...appendedPages] : ch.pages;
              const nextCount =
                nextPages.length > 0
                  ? nextPages.length
                  : (ch.pageCount || 0) + appendedPages.length;
              return {
                ...ch,
                pages: nextPages,
                pageCount: nextCount,
                thumbnailUrl: ch.thumbnailUrl || appendedPages[0]?.src,
                updatedAt: new Date().toISOString(),
              };
            }),
          };
        })
      );
    },
    []
  );

  const handleDeleteChapter = useCallback(
    async (comicId: string, chapterNumber: number): Promise<void> => {
      if (!isAdmin) {
        throw new Error('Chỉ Quản trị viên mới có quyền xóa tập truyện.');
      }
      const targetComic = comicsRef.current.find((c) => c.id === comicId);
      const targetChapter = targetComic?.chapters.find(
        (ch) => ch.chapterNumber === chapterNumber
      );
      if (!targetChapter) return;

      try {
        await deleteChapterInSupabase(targetChapter.id);
        setSupabaseSyncError(null);

        setComics((prev) =>
          prev.map((comic) => {
            if (comic.id !== comicId) return comic;
            return {
              ...comic,
              chapters: comic.chapters.filter((ch) => ch.chapterNumber !== chapterNumber),
              updatedAt: new Date().toISOString(),
            };
          })
        );
        setUsers((prev) =>
          prev.map((u) => {
            const list = u.permissions[comicId];
            if (!list) return u;
            return {
              ...u,
              permissions: {
                ...u.permissions,
                [comicId]: list.filter((n) => n !== chapterNumber),
              },
            };
          })
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể xóa tập truyện trên Supabase.';
        console.error('[App] Lỗi xóa tập truyện trên Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
        throw err instanceof Error ? err : new Error(msg);
      }
    },
    [isAdmin, showToast]
  );

  // Share Chapter Modal handlers (Firestore-persisted Gmail allowlist)
  const handleOpenShareModal = useCallback(
    (comicId: string, chapterNumber: number) => {
      if (!isAdmin) return;
      setShareModalTarget({ comicId, chapterNumber });
    },
    [isAdmin]
  );

  const handleGrantEmailsForChapter = useCallback(
    async (emails: string[], comicId: string, chapterNumber: number) => {
      if (!isAdmin || !session?.user?.id) return;
      const cleanEmails = Array.from(
        new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))
      );
      if (cleanEmails.length === 0) return;

      await grantChapterAccessFirestore({
        adminUid: session.user.id,
        emails: cleanEmails,
        comicId,
        chapterNumbers: [chapterNumber],
      });

      setUsers((prev) => {
        const byEmail = new Map(prev.map((u) => [u.email.toLowerCase(), { ...u }]));
        for (const email of cleanEmails) {
          const existing = byEmail.get(email);
          const nextNums = Array.from(
            new Set([...(existing?.permissions[comicId] || []), chapterNumber])
          ).sort((a, b) => a - b);
          if (existing) {
            byEmail.set(email, {
              ...existing,
              permissions: { ...existing.permissions, [comicId]: nextNums },
            });
          } else {
            byEmail.set(email, {
              id: `invited-${email}`,
              name: email.split('@')[0] || email,
              email,
              role: 'reader',
              createdAt: new Date().toISOString(),
              permissions: { [comicId]: nextNums },
            });
          }
        }
        return Array.from(byEmail.values());
      });

      showToast(
        cleanEmails.length === 1
          ? `Đã cấp quyền đọc Tập ${chapterNumber} cho ${cleanEmails[0]}`
          : `Đã cấp quyền đọc Tập ${chapterNumber} cho ${cleanEmails.length} Gmail`
      );
    },
    [isAdmin, session?.user?.id, showToast]
  );

  const handleRevokeEmailForChapter = useCallback(
    async (email: string, comicId: string, chapterNumber: number) => {
      if (!isAdmin) return;
      const cleanEmail = email.trim().toLowerCase();
      await revokeChapterAccessFirestore({
        email: cleanEmail,
        comicId,
        chapterNumbers: [chapterNumber],
      });

      setUsers((prev) =>
        prev.map((u) => {
          if (u.email.toLowerCase() !== cleanEmail) return u;
          const nextList = (u.permissions[comicId] || []).filter((n) => n !== chapterNumber);
          return {
            ...u,
            permissions: {
              ...u.permissions,
              [comicId]: nextList,
            },
          };
        })
      );
      showToast(`Đã thu hồi quyền đọc Tập ${chapterNumber} của ${cleanEmail}`, 'info');
    },
    [isAdmin, showToast]
  );

  const handleToggleChapterPermission = useCallback(
    (userId: string, comicId: string, chapterNumber: number) => {
      if (!isAdmin || !session?.user?.id) return;
      const targetUser = usersRef.current.find((u) => u.id === userId);
      const currentlyAllowed = Boolean(
        targetUser?.permissions[comicId]?.includes(chapterNumber)
      );

      setUsers((prev) =>
        prev.map((u) => {
          if (u.id !== userId) return u;
          const current = new Set(u.permissions[comicId] || []);
          if (current.has(chapterNumber)) {
            current.delete(chapterNumber);
          } else {
            current.add(chapterNumber);
          }
          return {
            ...u,
            permissions: {
              ...u.permissions,
              [comicId]: Array.from(current).sort((a, b) => a - b),
            },
          };
        })
      );

      if (targetUser) {
        if (currentlyAllowed) {
          void revokeChapterAccessFirestore({
            email: targetUser.email,
            comicId,
            chapterNumbers: [chapterNumber],
          });
        } else {
          void grantChapterAccessFirestore({
            adminUid: session.user.id,
            emails: [targetUser.email],
            comicId,
            chapterNumbers: [chapterNumber],
          });
        }
      }
    },
    [isAdmin, session?.user?.id]
  );

  const handleUnlockAllForComic = useCallback(
    (userId: string, comicId: string) => {
      if (!isAdmin || !session?.user?.id) return;
      const target = comicsRef.current.find((c) => c.id === comicId);
      const targetUser = usersRef.current.find((u) => u.id === userId);
      if (!target) return;
      const allNums = target.chapters.map((ch) => ch.chapterNumber).sort((a, b) => a - b);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? {
                ...u,
                permissions: {
                  ...u.permissions,
                  [comicId]: allNums,
                },
              }
            : u
        )
      );
      if (targetUser && allNums.length > 0) {
        void grantChapterAccessFirestore({
          adminUid: session.user.id,
          emails: [targetUser.email],
          comicId,
          chapterNumbers: allNums,
        });
      }
    },
    [isAdmin, session?.user?.id]
  );

  const handleLockAllForComic = useCallback(
    (userId: string, comicId: string) => {
      if (!isAdmin) return;
      const targetUser = usersRef.current.find((u) => u.id === userId);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? {
                ...u,
                permissions: {
                  ...u.permissions,
                  [comicId]: [],
                },
              }
            : u
        )
      );
      if (targetUser) {
        void revokeChapterAccessFirestore({
          email: targetUser.email,
          comicId,
          chapterNumbers: [],
          revokeAll: true,
        });
      }
    },
    [isAdmin]
  );

  // Admin 1-Click Full Backup & Restore (.ZIP)
  const handleExportFullBackup = useCallback(async () => {
    if (!isAdmin || isBackupBusy) return;
    setIsBackupBusy(true);
    setBackupProgressText('Đang chuẩn bị tệp sao lưu toàn bộ...');
    try {
      const result = await exportFullWorkspaceBackupZip({
        comics: comicsRef.current,
        users: usersRef.current,
        onProgress: (text) => setBackupProgressText(text),
      });
      showToast(
        `Đã tải tệp sao lưu (${result.comicCount} bộ truyện, ${result.chapterCount} tập, ${result.studioPageCount} trang Dàn Chữ).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tạo tệp sao lưu (.ZIP).';
      showToast(msg, 'info');
    } finally {
      setIsBackupBusy(false);
      setBackupProgressText(null);
    }
  }, [isAdmin, isBackupBusy, showToast]);

  const handleImportFullBackup = useCallback(
    async (file: File) => {
      if (!isAdmin || isBackupBusy || !session?.user?.id) return;
      setIsBackupBusy(true);
      setBackupProgressText('Đang đọc tệp sao lưu (.ZIP)...');
      try {
        const result = await importFullWorkspaceBackupZip(file, {
          authToken: session.token,
          onProgress: (text) => setBackupProgressText(text),
        });

        setBackupProgressText('Đang lưu Tủ Sách & ảnh PNG lên Cloudinary + Supabase...');
        const comicIdRemap = new Map<string, string>();
        for (const importedComic of result.comics) {
          setBackupProgressText(`Đang tạo bộ truyện "${importedComic.title}" trên Supabase...`);
          const createdStory = await createStoryInSupabase({
            title: importedComic.title,
            author: importedComic.author,
            coverUrl: importedComic.coverUrl,
            description: importedComic.description,
            genres: importedComic.genres,
            status: importedComic.status,
            isPrivateVip: importedComic.isPrivateVip,
            isHot: importedComic.isHot,
            isHidden: importedComic.isHidden,
          });
          comicIdRemap.set(importedComic.id, createdStory.id);

          for (const ch of importedComic.chapters) {
            await saveFullChapterInSupabase({
              storyId: createdStory.id,
              storyTitle: createdStory.title,
              chapter: { ...ch, id: '' },
              onProgress: (text) =>
                setBackupProgressText(`${createdStory.title} — Tập ${ch.chapterNumber}: ${text}`),
            });
          }
        }

        await refreshCatalogAndPermissions(session.user.email, true, session.token);

        // Push restored Gmail chapter permissions to Firestore (mapped to new Supabase story UUIDs)
        const entries = Object.entries(result.permissionsByEmail);
        if (entries.length > 0) {
          setBackupProgressText('Đang khôi phục danh sách Gmail được cấp quyền...');
          for (const [email, comicMap] of entries) {
            for (const [oldComicId, chNums] of Object.entries(comicMap)) {
              const mappedId = comicIdRemap.get(oldComicId) || oldComicId;
              if (Array.isArray(chNums) && chNums.length > 0) {
                try {
                  await grantChapterAccessFirestore({
                    adminUid: session.user.id,
                    emails: [email],
                    comicId: mappedId,
                    chapterNumbers: chNums,
                  });
                } catch {
                  // Continue restoring remaining permissions
                }
              }
            }
          }
        }

        if (result.studioRestored) {
          setStudioReloadKey((k) => k + 1);
        }

        showToast(
          `Khôi phục lên Supabase xong: ${result.comicCount} bộ truyện, ${result.chapterCount} tập và ${result.studioPageCount} trang Xưởng Dàn Chữ!`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Không thể khôi phục từ tệp sao lưu (.ZIP).';
        console.error('[App] Lỗi khôi phục bản sao lưu lên Supabase:', err);
        setSupabaseSyncError(msg);
        showToast(msg, 'error');
      } finally {
        setIsBackupBusy(false);
        setBackupProgressText(null);
      }
    },
    [
      isAdmin,
      isBackupBusy,
      refreshCatalogAndPermissions,
      session?.token,
      session?.user?.email,
      session?.user?.id,
      showToast,
    ]
  );

  // Active comic for Series Detail or Reader
  const activeComic = useMemo(() => {
    if (activeView.name === 'series' || activeView.name === 'reader') {
      return comics.find((c) => c.id === activeView.comicId) || null;
    }
    return null;
  }, [activeView, comics]);

  const shareTargetComic = useMemo(() => {
    if (!shareModalTarget) return null;
    return comics.find((c) => c.id === shareModalTarget.comicId) || null;
  }, [comics, shareModalTarget]);

  const shareTargetChapter = useMemo(() => {
    if (!shareModalTarget || !shareTargetComic) return null;
    return (
      shareTargetComic.chapters.find(
        (ch) => ch.chapterNumber === shareModalTarget.chapterNumber
      ) || null
    );
  }, [shareModalTarget, shareTargetComic]);

  const authContextBanner = useMemo(() => {
    if (!pendingSharedTarget || currentUser) return null;
    const targetComic = comics.find((c) => c.id === pendingSharedTarget.comicId);
    const titlePart = targetComic ? ` — ${targetComic.title}` : '';
    return `Bạn đang mở liên kết chia sẻ Tập ${pendingSharedTarget.chapterNumber}${titlePart}. Hãy đăng nhập bằng đúng tài khoản Google (Gmail) được cấp quyền để xem tập truyện này.`;
  }, [pendingSharedTarget, currentUser, comics]);

  const showArchiveView = !isAdmin || workspaceTab === 'archive';
  const showReaderFullscreen = showArchiveView && activeView.name === 'reader' && Boolean(activeComic);

  return (
    <>
      {/* =====================================================================
          TAB 1: TỦ SÁCH HOÀNG GIA & QUẢN TRỊ (DEFAULT FOR ALL USERS)
      ====================================================================== */}
      <div
        className={
          showArchiveView
            ? 'min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC] transition-colors'
            : 'hidden'
        }
      >
        {!showReaderFullscreen && (
          <Navbar
            currentUser={currentUser}
            activeView={activeView}
            workspaceTab={workspaceTab}
            onChangeWorkspaceTab={handleChangeWorkspaceTab}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            searchQuery={searchQuery}
            onSearchChange={(q) => {
              setSearchQuery(q);
              if (activeView.name !== 'home') {
                setActiveView({ name: 'home' });
              }
            }}
            activeFilter={activeFilter}
            onFilterChange={(f) => {
              setActiveFilter(f);
              if (activeView.name !== 'home') {
                setActiveView({ name: 'home' });
              }
            }}
            onNavigateHome={handleNavigateHome}
            onNavigateAdmin={handleNavigateAdmin}
            onOpenAuthModal={() => setAuthModalOpen(true)}
            onLogout={handleLogout}
          />
        )}

        <main className="flex-1">
          {supabaseSyncError && (
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-4">
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-500/40 text-rose-900 dark:text-rose-100 shadow-xs"
              >
                <div className="flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Lỗi đồng bộ dữ liệu với Supabase</p>
                    <p className="mt-0.5 text-rose-800 dark:text-rose-200">{supabaseSyncError}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void refreshCatalogAndPermissions(
                        session?.user?.email || null,
                        isAdmin,
                        session?.token || null
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Thử tải lại</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupabaseSyncError(null)}
                    aria-label="Đóng thông báo lỗi"
                    className="p-1.5 rounded-lg hover:bg-rose-200/60 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeView.name === 'home' && (
            <BookshelfGrid
              comics={comics}
              isLoading={isLoadingCatalog}
              currentUser={currentUser}
              searchQuery={searchQuery}
              activeFilter={activeFilter}
              onFilterChange={setActiveFilter}
              onClearSearch={() => setSearchQuery('')}
              onSelectComic={handleSelectComic}
              onAdminCreateFirstComic={() => {
                if (!isAdmin) return;
                setActiveView({
                  name: 'admin',
                  initialTab: 'comics',
                  openCreateComic: true,
                });
              }}
            />
          )}

          {activeView.name === 'series' && activeComic && (
            <SeriesDetailView
              comic={activeComic}
              currentUser={currentUser}
              onBackHome={handleNavigateHome}
              onOpenChapter={handleOpenChapter}
              onLockedChapterClick={(chapterNumber) =>
                setLockedModal({
                  isOpen: true,
                  comicTitle: activeComic.title,
                  chapterNumber,
                })
              }
              onAdminEditChapter={(comicId, chapterNumber) => {
                if (!isAdmin) return;
                setActiveView({
                  name: 'admin',
                  initialTab: 'chapters',
                  editComicId: comicId,
                  editChapterNumber: chapterNumber,
                });
              }}
              onAdminShareChapter={handleOpenShareModal}
              onAdminEditComic={(comicId) => {
                if (!isAdmin) return;
                setActiveView({
                  name: 'admin',
                  initialTab: 'comics',
                  editComicId: comicId,
                });
              }}
            />
          )}

          {activeView.name === 'series' && !activeComic && (
            <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
              <p className="text-lg font-bold">Không tìm thấy bộ truyện này.</p>
              <button
                type="button"
                onClick={handleNavigateHome}
                className="px-5 py-2.5 rounded-xl bg-[#2563EB] text-white font-semibold text-sm cursor-pointer"
              >
                Quay lại Tủ Sách
              </button>
            </div>
          )}

          {activeView.name === 'reader' && activeComic && (
            <WebtoonReader
              comic={activeComic}
              chapterNumber={activeView.chapterNumber}
              currentUser={currentUser}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onExitToSeries={() =>
                setActiveView({ name: 'series', comicId: activeComic.id })
              }
              onSelectChapter={(chNum) => handleOpenChapter(activeComic.id, chNum)}
              onLockedChapterAttempt={(chNum) =>
                setLockedModal({
                  isOpen: true,
                  comicTitle: activeComic.title,
                  chapterNumber: chNum,
                })
              }
              onAdminShareChapter={isAdmin ? handleOpenShareModal : undefined}
            />
          )}

          {activeView.name === 'admin' && isAdmin && (
            <AdminDashboard
              key={`${activeView.initialTab || 'comics'}-${activeView.editComicId || ''}-${activeView.editChapterNumber || ''}-${activeView.openCreateComic ? 'create' : 'view'}`}
              comics={comics}
              users={users}
              initialTab={activeView.initialTab}
              initialEditComicId={activeView.editComicId}
              initialEditChapterNumber={activeView.editChapterNumber}
              initialOpenCreateComic={activeView.openCreateComic}
              onBackHome={handleNavigateHome}
              onAddComic={handleAddComic}
              onUpdateComic={handleUpdateComic}
              onDeleteComic={handleDeleteComic}
              onSaveChapter={handleSaveChapter}
              onDeleteChapter={handleDeleteChapter}
              onToggleChapterPermission={handleToggleChapterPermission}
              onUnlockAllForComic={handleUnlockAllForComic}
              onLockAllForComic={handleLockAllForComic}
              onShareChapter={handleOpenShareModal}
              onExportFullBackup={handleExportFullBackup}
              onImportFullBackup={handleImportFullBackup}
              isBackupBusy={isBackupBusy}
              backupProgressText={backupProgressText}
              onNotify={(msg) => showToast(msg)}
            />
          )}
        </main>

        {/* Subtle Footer on Bookshelf & Series views */}
        {!showReaderFullscreen && (
          <footer className="mt-auto border-t border-[#E2E8F0] dark:border-white/10 bg-white/70 dark:bg-[#0D1426]/80 pb-20 md:pb-6">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B] dark:text-[#94A3B8]">
              <div className="flex items-center gap-2.5">
                <RoyalEmblem className="w-6 h-6" />
                <span className="font-display font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                  Ngàn Năm Sông Nile Vẫn Chảy
                </span>
                <span>· Tủ Sách Hoàng Gia</span>
              </div>
              <p className="text-[11px]">
                © {new Date().getFullYear()} Lưu trữ &amp; trưng bày truyện tranh bản đẹp
              </p>
            </div>
          </footer>
        )}
      </div>

      {/* =====================================================================
          TAB 2: XƯỞNG DÀN CHỮ (STRICTLY ADMIN-ONLY)
      ====================================================================== */}
      {isAdmin && session?.token && (
        <div className={workspaceTab === 'studio' ? 'block w-full max-w-full overflow-x-clip' : 'hidden'}>
          <TypesetterStudio
            key={`studio-instance-${studioReloadKey}`}
            isVisible={workspaceTab === 'studio'}
            authToken={session.token}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onSwitchToArchiveTab={handleSwitchToArchiveFromStudio}
            comics={comics}
            onAddComic={handleAddComic}
            onSaveChapter={handleSaveChapter}
            onOpenPublishedInArchive={handleOpenPublishedInArchive}
            onStoryCreatedFromStudio={handleStoryCreatedFromStudio}
            onChapterCreatedFromStudio={handleChapterCreatedFromStudio}
            onChapterPagesAppended={handleChapterPagesAppendedFromStudio}
          />
        </div>
      )}

      {/* Admin-only Share Chapter Modal */}
      {isAdmin && (
        <ShareChapterModal
          isOpen={Boolean(shareModalTarget && shareTargetComic && shareTargetChapter)}
          comic={shareTargetComic}
          chapter={shareTargetChapter}
          users={users}
          onClose={() => setShareModalTarget(null)}
          onGrantEmails={handleGrantEmailsForChapter}
          onRevokeEmail={handleRevokeEmailForChapter}
        />
      )}

      {/* Global Archive Modals */}
      <AuthModal
        isOpen={authModalOpen}
        contextBanner={authContextBanner}
        onClose={() => {
          setAuthModalOpen(false);
          if (pendingSharedTarget && !currentUser) {
            setPendingSharedTarget(null);
            clearSharedQueryParams();
          }
        }}
        onAuthSuccess={(user, token) => {
          void handleAuthSuccess(user, token);
        }}
      />

      <LockedNoticeModal
        isOpen={lockedModal.isOpen}
        chapterNumber={lockedModal.chapterNumber}
        comicTitle={lockedModal.comicTitle}
        isLoggedIn={Boolean(currentUser)}
        onClose={() => setLockedModal((prev) => ({ ...prev, isOpen: false }))}
        onOpenAuth={() => {
          setLockedModal((prev) => ({ ...prev, isOpen: false }));
          setAuthModalOpen(true);
        }}
      />

      {/* Global Toast Notification */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
          className={`fixed bottom-20 md:bottom-5 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-2.5 px-4 py-2.5 rounded-xl border shadow-2xl text-xs sm:text-sm font-medium max-w-[92vw] ${
            toast.kind === 'error'
              ? 'bg-rose-700 text-white border-rose-400/50'
              : 'bg-slate-900 dark:bg-slate-800 text-white border-white/15'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : toast.kind === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-amber-200 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-sky-400 shrink-0" />
          )}
          <span className={toast.kind === 'error' ? 'line-clamp-3' : 'truncate'}>
            {toast.message}
          </span>
        </div>
      )}
    </>
  );
}

export default App;
