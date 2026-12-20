import React, { useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Cloud,
  Crown,
  Download,
  HardDriveDownload,
  Layers,
  Loader2,
  Upload,
  Users,
} from 'lucide-react';
import { isCloudinaryConfigured } from '../../../services/cloudinaryMedia';
import { isSupabaseConfigured } from '../../../services/supabaseClient';
import type { ArchiveUser, ComicChapter, ComicSeries } from '../../../types/archive';
import { AdminChaptersTab } from './AdminChaptersTab';
import { AdminComicsTab } from './AdminComicsTab';
import { AdminUsersTab } from './AdminUsersTab';
import { LocalMediaRecoveryModal } from './LocalMediaRecoveryModal';

type AdminTabId = 'comics' | 'chapters' | 'users';

interface AdminDashboardProps {
  comics: ComicSeries[];
  users: ArchiveUser[];
  initialTab?: AdminTabId;
  initialEditComicId?: string;
  initialEditChapterNumber?: number;
  initialOpenCreateComic?: boolean;
  onBackHome: () => void;
  onAddComic: (
    comic: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
  ) => Promise<ComicSeries>;
  onUpdateComic: (comicId: string, updates: Partial<ComicSeries>) => Promise<void>;
  onDeleteComic: (comicId: string) => Promise<void>;
  onSaveChapter: (
    comicId: string,
    chapter: ComicChapter,
    isNew: boolean,
    onProgress?: (statusText: string) => void
  ) => Promise<ComicChapter>;
  onDeleteChapter: (comicId: string, chapterNumber: number) => Promise<void>;
  onToggleChapterPermission: (userId: string, comicId: string, chapterNumber: number) => void;
  onUnlockAllForComic: (userId: string, comicId: string) => void;
  onLockAllForComic: (userId: string, comicId: string) => void;
  onShareChapter?: (comicId: string, chapterNumber: number) => void;
  onExportFullBackup: () => Promise<void>;
  onImportFullBackup: (file: File) => Promise<void>;
  isBackupBusy?: boolean;
  backupProgressText?: string | null;
  onNotify: (message: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  comics,
  users,
  initialTab = 'comics',
  initialEditComicId,
  initialEditChapterNumber,
  initialOpenCreateComic = false,
  onBackHome,
  onAddComic,
  onUpdateComic,
  onDeleteComic,
  onSaveChapter,
  onDeleteChapter,
  onToggleChapterPermission,
  onUnlockAllForComic,
  onLockAllForComic,
  onShareChapter,
  onExportFullBackup,
  onImportFullBackup,
  isBackupBusy = false,
  backupProgressText = null,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>(initialTab);
  const [chapterTabComicId, setChapterTabComicId] = useState<string | undefined>(
    initialEditComicId
  );
  const [chapterTabNumber, setChapterTabNumber] = useState<number | undefined>(
    initialEditChapterNumber
  );
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  const totalChapters = comics.reduce((sum, c) => sum + c.chapters.length, 0);
  const readerCount = users.filter((u) => u.role === 'reader').length;

  const tabs: { id: AdminTabId; label: string; icon: React.ReactNode }[] = [
    { id: 'comics', label: '1. Quản lý Bộ truyện', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
    {
      id: 'chapters',
      label: '2. Đăng & Sửa Tập truyện',
      icon: <Layers className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'users',
      label: '3. Người dùng & Cấp quyền',
      icon: <Users className="w-4 h-4 shrink-0" />,
    },
  ];

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportFullBackup(file);
  };

  return (
    <main className="max-w-[1360px] mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-16 space-y-6">
      {/* Header & Summary Strip */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-white/10">
        <div>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#2563EB] dark:hover:text-[#3B82F6] mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay về Tủ Sách</span>
          </button>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2.5">
            <Crown className="w-6 h-6 sm:w-7 sm:h-7 text-[#2563EB] dark:text-[#3B82F6] shrink-0" />
            <span>Bảng Điều Khiển Quản Trị</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#475569] dark:text-[#CBD5E1] mt-1">
            Toàn quyền xuất bản bộ truyện, quản lý ảnh đại diện từng tập và phân quyền độc giả.
          </p>
        </div>

        <div className="flex items-center gap-5 sm:gap-7 text-xs sm:text-sm tabular-nums">
          <div>
            <span className="block text-[#475569] dark:text-[#CBD5E1] text-[11px]">Bộ truyện</span>
            <span className="font-display text-xl font-bold text-[#2563EB] dark:text-[#3B82F6]">
              {comics.length}
            </span>
          </div>
          <div className="h-8 w-px bg-[#E2E8F0] dark:bg-white/15" aria-hidden="true" />
          <div>
            <span className="block text-[#475569] dark:text-[#CBD5E1] text-[11px]">Tổng số tập</span>
            <span className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              {totalChapters}
            </span>
          </div>
          <div className="h-8 w-px bg-[#E2E8F0] dark:bg-white/15" aria-hidden="true" />
          <div>
            <span className="block text-[#475569] dark:text-[#CBD5E1] text-[11px]">Độc giả</span>
            <span className="font-display text-xl font-bold text-[#0D9488] dark:text-teal-300">
              {readerCount}
            </span>
          </div>
        </div>
      </div>

      {/* Cloudinary WebP + Supabase Cloud Architecture Status Strip */}
      {(() => {
        const cloudReady = isCloudinaryConfigured() && isSupabaseConfigured();
        return (
          <div className="rounded-2xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  cloudReady
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30 text-amber-600 dark:text-amber-400'
                }`}
              >
                {cloudReady ? <CheckCircle2 className="w-5 h-5" /> : <Cloud className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2 flex-wrap">
                  <span>Kho Ảnh Cloudinary (PNG Nguyên Gốc) &amp; Cơ Sở Dữ Liệu Supabase</span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                      cloudReady
                        ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {cloudReady ? 'Đã sẵn sàng' : 'Chưa cấu hình biến môi trường'}
                  </span>
                </h2>
                <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5 leading-relaxed">
                  {cloudReady
                    ? 'Ảnh truyện sau dàn chữ được giữ nguyên độ phân giải gốc và xuất định dạng PNG không nén mất dữ liệu (image/png) lên Cloudinary theo thư mục truyentranh/{story}/{chapter}, đồng bộ nối tiếp an toàn qua 3 bảng Supabase.'
                    : 'Khi triển khai lên Cloudflare Pages hoặc Vercel, hãy cấu hình đủ 4 biến môi trường (VITE_CLOUDINARY_CLOUD_NAME, VITE_CLOUDINARY_UPLOAD_PRESET, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) và chạy file supabase_schema.sql.'}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Admin Backup & Cross-Origin Transfer Strip */}
      <div className="rounded-2xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 p-4 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-[#2563EB]/15 border border-blue-200/70 dark:border-[#3B82F6]/30 flex items-center justify-center shrink-0">
            <Archive className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              Sao lưu &amp; Chuyển toàn bộ dữ liệu (.ZIP)
            </h2>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5 leading-relaxed">
              {isBackupBusy && backupProgressText
                ? backupProgressText
                : 'Đóng gói toàn bộ Tủ Sách, ảnh bìa, các tập, phân quyền Gmail, logo đóng dấu và Xưởng Dàn Chữ để chuyển sang bản web xuất bản hoặc giữa Máy tính & Điện thoại.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
          <input
            ref={backupFileInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={handleBackupFileSelected}
          />
          <button
            type="button"
            disabled={isBackupBusy}
            onClick={() => void onExportFullBackup()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer flex-1 sm:flex-initial"
          >
            {isBackupBusy ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Download className="w-4 h-4 shrink-0" />
            )}
            <span>Sao lưu toàn bộ (.ZIP)</span>
          </button>

          <button
            type="button"
            disabled={isBackupBusy}
            onClick={() => backupFileInputRef.current?.click()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F8FAFC] dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-60 border border-[#CBD5E1] dark:border-white/15 text-[#0F172A] dark:text-[#F8FAFC] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer flex-1 sm:flex-initial"
          >
            <Upload className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
            <span>Khôi phục từ (.ZIP)</span>
          </button>

          <button
            type="button"
            onClick={() => setRecoveryModalOpen(true)}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-300/80 dark:border-amber-400/30 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer flex-1 sm:flex-initial"
          >
            <HardDriveDownload className="w-4 h-4 shrink-0" />
            <span>Quét ảnh trong máy</span>
          </button>
        </div>
      </div>

      {/* Horizontally Scrollable Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1" role="tablist">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-sm'
                  : 'bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white hover:border-[#2563EB]/50'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <section>
        {activeTab === 'comics' && (
          <AdminComicsTab
            comics={comics}
            initialEditComicId={initialEditComicId}
            initialOpenCreate={initialOpenCreateComic}
            onAddComic={onAddComic}
            onUpdateComic={onUpdateComic}
            onDeleteComic={onDeleteComic}
            onJumpToChapters={(comicId) => {
              setChapterTabComicId(comicId);
              setChapterTabNumber(undefined);
              setActiveTab('chapters');
            }}
            onNotify={onNotify}
          />
        )}

        {activeTab === 'chapters' && (
          <AdminChaptersTab
            comics={comics}
            initialComicId={chapterTabComicId}
            initialChapterNumber={chapterTabNumber}
            onSaveChapter={onSaveChapter}
            onDeleteChapter={onDeleteChapter}
            onShareChapter={onShareChapter}
            onNotify={onNotify}
          />
        )}

        {activeTab === 'users' && (
          <AdminUsersTab
            users={users}
            comics={comics}
            onToggleChapterPermission={onToggleChapterPermission}
            onUnlockAllForComic={onUnlockAllForComic}
            onLockAllForComic={onLockAllForComic}
            onNotify={onNotify}
          />
        )}
      </section>

      <LocalMediaRecoveryModal
        isOpen={recoveryModalOpen}
        comics={comics}
        onClose={() => setRecoveryModalOpen(false)}
        onAssignAsCover={(comicId, idbSrc) => {
          void onUpdateComic(comicId, { coverUrl: idbSrc }).catch((err) => {
            console.error('[AdminDashboard] Lỗi gán ảnh bìa:', err);
          });
        }}
        onNotify={onNotify}
      />
    </main>
  );
};
