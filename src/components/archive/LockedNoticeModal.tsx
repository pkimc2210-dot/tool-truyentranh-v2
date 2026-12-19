import React from 'react';
import { Lock, LogIn, X } from 'lucide-react';

interface LockedNoticeModalProps {
  isOpen: boolean;
  chapterNumber: number | null;
  comicTitle: string;
  isLoggedIn: boolean;
  onClose: () => void;
  onOpenAuth: () => void;
}

export const LockedNoticeModal: React.FC<LockedNoticeModalProps> = ({
  isOpen,
  chapterNumber,
  comicTitle,
  isLoggedIn,
  onClose,
  onOpenAuth,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-2xl p-6 text-center space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end -mt-2 -mr-2">
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            aria-label="Đóng thông báo"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 flex items-center justify-center">
          <Lock className="w-7 h-7 text-amber-600 dark:text-amber-300" />
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB] dark:text-[#3B82F6]">
            {comicTitle} {chapterNumber ? `· Tập ${chapterNumber}` : ''}
          </p>
          <h3 className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-1">
            Tập Truyện Đang Được Khóa
          </h3>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] mt-2 leading-relaxed">
            Vui lòng đăng nhập và liên hệ Admin để được cấp quyền đọc tập truyện này.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          {!isLoggedIn && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Đăng Nhập Ngay</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] dark:hover:border-[#3B82F6] cursor-pointer"
          >
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
};
