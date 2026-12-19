import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Crown,
  Landmark,
  LogIn,
  LogOut,
  Moon,
  Search,
  Sun,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ActiveView,
  ArchiveUser,
  HomeFilter,
  ThemeMode,
  UnifiedWorkspaceTab,
} from '../../types/archive';
import { RoyalEmblem } from './RoyalEmblem';

interface NavbarProps {
  currentUser: ArchiveUser | null;
  activeView: ActiveView;
  workspaceTab: UnifiedWorkspaceTab;
  onChangeWorkspaceTab: (tab: UnifiedWorkspaceTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeFilter: HomeFilter;
  onFilterChange: (filter: HomeFilter) => void;
  onNavigateHome: () => void;
  onNavigateAdmin: () => void;
  onOpenAuthModal: () => void;
  onLogout: () => void;
}

const FILTER_OPTIONS: { id: HomeFilter; label: string }[] = [
  { id: 'latest', label: 'Mới cập nhật' },
  { id: 'hot', label: 'Truyện Hot' },
  { id: 'completed', label: 'Truyện Full' },
];

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  activeView,
  workspaceTab,
  onChangeWorkspaceTab,
  theme,
  onToggleTheme,
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  onNavigateHome,
  onNavigateAdmin,
  onOpenAuthModal,
  onLogout,
}) => {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileAccountOpen, setMobileAccountOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  const handleMobileSearchToggle = () => {
    if (activeView.name !== 'home') {
      onNavigateHome();
    }
    setMobileSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
      }
      return next;
    });
  };

  const handleFilterClick = (filter: HomeFilter) => {
    onFilterChange(filter);
    if (activeView.name !== 'home') {
      onNavigateHome();
    }
  };

  const userInitial = currentUser?.name?.trim().charAt(0).toUpperCase() || 'U';
  const isAdmin = Boolean(currentUser && currentUser.role === 'admin');

  return (
    <>
      {/* Top Sticky Header: Clean White in Light Mode, Deep Navy in Dark Mode */}
      <header className="sticky top-0 z-40 h-14 md:h-16 bg-white/95 dark:bg-[#131C31]/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-white/10 shadow-sm">
        <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-5 flex items-center justify-between gap-2 lg:gap-3">
          {/* Left: Brand Logo + Site Name */}
          <button
            type="button"
            onClick={onNavigateHome}
            className="flex items-center gap-2 text-left group min-w-0 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] dark:focus-visible:ring-[#3B82F6] rounded-lg py-1 cursor-pointer"
            aria-label="Ngàn Năm Sông Nile Vẫn Chảy - Về trang chủ"
          >
            <RoyalEmblem className="w-9 h-9 md:w-10 md:h-10 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display text-sm sm:text-base font-bold tracking-normal text-[#0F172A] dark:text-[#F8FAFC] group-hover:text-[#2563EB] dark:group-hover:text-[#3B82F6] transition-colors whitespace-nowrap truncate max-w-[150px] sm:max-w-[195px] 2xl:max-w-none">
              Ngàn Năm Sông Nile Vẫn Chảy
            </span>
          </button>

          {/* ADMIN-ONLY 2-Tab Unified Workspace Switcher (Desktop) */}
          {isAdmin && (
            <div
              className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 shrink-0"
              role="tablist"
              aria-label="Chuyển đổi không gian làm việc Quản trị"
            >
              <button
                type="button"
                role="tab"
                aria-selected={workspaceTab === 'archive'}
                onClick={() => onChangeWorkspaceTab('archive')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  workspaceTab === 'archive'
                    ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-xs'
                    : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <Landmark className="w-3.5 h-3.5 shrink-0" />
                <span>Tủ Sách &amp; Quản Trị</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceTab === 'studio'}
                onClick={() => onChangeWorkspaceTab('studio')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  workspaceTab === 'studio'
                    ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-xs'
                    : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span>Xưởng Dàn Chữ</span>
              </button>
            </div>
          )}

          {/* Center (Desktop): Search + Quick Filter Buttons */}
          <div className="hidden md:flex items-center justify-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[110px] max-w-[260px]">
              <Search
                className="w-4 h-4 text-[#475569] dark:text-[#CBD5E1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  if (activeView.name !== 'home') {
                    onNavigateHome();
                  }
                }}
                placeholder="Tìm bộ truyện, tác giả..."
                className="w-full h-9 pl-9 pr-8 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6] focus:ring-2 focus:ring-[#2563EB]/15 transition-colors"
                aria-label="Tìm kiếm bộ truyện"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white p-1 cursor-pointer"
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div
              className={`${
                isAdmin ? 'hidden min-[1360px]:flex' : 'hidden xl:flex'
              } items-center gap-1 p-1 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10 shrink-0`}
              role="group"
              aria-label="Bộ lọc nhanh tủ sách"
            >
              {FILTER_OPTIONS.map((opt) => {
                const isActive = activeView.name === 'home' && activeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFilterClick(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-xs'
                        : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right (Desktop): Theme Toggle + Compact Avatar Initial + Auth / Strictly Admin-only Controls */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-9 h-9 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] dark:hover:border-[#3B82F6] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title={theme === 'light' ? 'Chuyển sang Chế độ Tối' : 'Chuyển sang Chế độ Sáng'}
              aria-label={theme === 'light' ? 'Chuyển sang Chế độ Tối' : 'Chuyển sang Chế độ Sáng'}
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4 text-[#475569]" />
              ) : (
                <Sun className="w-4 h-4 text-amber-300" />
              )}
            </button>

            {currentUser ? (
              <>
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 select-none ${
                    isAdmin
                      ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-xs'
                      : 'bg-blue-50 dark:bg-blue-500/20 text-[#2563EB] dark:text-blue-300 border border-blue-200 dark:border-blue-500/30'
                  }`}
                  title={`${currentUser.name}${isAdmin ? ' · Quản trị viên' : ''}`}
                  aria-label={currentUser.name}
                >
                  {userInitial}
                </div>

                {/* STRICTLY HIDDEN FOR NON-ADMIN */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={onNavigateAdmin}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      activeView.name === 'admin'
                        ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-sm'
                        : 'bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-[#2563EB] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span>Quản Trị</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 border border-[#E2E8F0] dark:border-white/10 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  title="Đăng xuất"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden lg:inline">Đăng Xuất</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] whitespace-nowrap shrink-0 transition-colors shadow-sm cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Đăng Nhập</span>
              </button>
            )}
          </div>

          {/* Right (Mobile < 768px): Compact Theme + Search + Account */}
          <div className="flex md:hidden items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              aria-label={theme === 'light' ? 'Bật chế độ tối' : 'Bật chế độ sáng'}
            >
              {theme === 'light' ? (
                <Moon className="w-5 h-5" />
              ) : (
                <Sun className="w-5 h-5 text-amber-300" />
              )}
            </button>

            <button
              type="button"
              onClick={handleMobileSearchToggle}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#0F172A] dark:text-[#F8FAFC] hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              aria-label="Mở thanh tìm kiếm"
            >
              {mobileSearchOpen ? (
                <X className="w-5 h-5 text-[#2563EB] dark:text-[#3B82F6]" />
              ) : (
                <Search className="w-5 h-5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => (currentUser ? setMobileAccountOpen(true) : onOpenAuthModal())}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#0F172A] dark:text-[#F8FAFC] hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              aria-label={currentUser ? 'Tài khoản cá nhân' : 'Đăng nhập'}
            >
              {currentUser ? (
                <span
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                    isAdmin
                      ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white'
                      : 'bg-blue-50 dark:bg-blue-500/20 text-[#2563EB] dark:text-blue-300 border border-blue-200 dark:border-blue-500/35'
                  }`}
                >
                  {userInitial}
                </span>
              ) : (
                <User className="w-5 h-5 text-[#2563EB] dark:text-[#3B82F6]" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Expandable Search Panel */}
        {mobileSearchOpen && (
          <div className="md:hidden px-4 pb-3 pt-2 bg-white dark:bg-[#131C31] border-b border-[#E2E8F0] dark:border-white/10 shadow-md">
            <div className="relative">
              <Search className="w-4 h-4 text-[#475569] dark:text-[#CBD5E1] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  if (activeView.name !== 'home') {
                    onNavigateHome();
                  }
                }}
                placeholder="Tìm bộ truyện, tác giả..."
                className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[#475569] dark:text-[#CBD5E1]"
                  aria-label="Xóa tìm kiếm"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile Bottom Navigation Bar (< 768px only) */}
      <nav
        aria-label="Điều hướng điện thoại"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#131C31]/95 backdrop-blur-md border-t border-[#E2E8F0] dark:border-white/10 pb-safe shadow-[0_-2px_10px_rgba(15,23,42,0.06)]"
      >
        <div
          className={`grid ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'} items-center h-[58px] max-w-lg mx-auto px-1`}
        >
          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen(false);
              onChangeWorkspaceTab('archive');
              onNavigateHome();
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              workspaceTab === 'archive' && activeView.name === 'home' && !mobileSearchOpen
                ? 'text-[#2563EB] dark:text-[#3B82F6] font-semibold'
                : 'text-[#475569] dark:text-[#CBD5E1]'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[10px] font-medium whitespace-nowrap">Tủ Sách</span>
          </button>

          {!isAdmin && (
            <button
              type="button"
              onClick={handleMobileSearchToggle}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                mobileSearchOpen
                  ? 'text-[#2563EB] dark:text-[#3B82F6] font-semibold'
                  : 'text-[#475569] dark:text-[#CBD5E1]'
              }`}
            >
              <Search className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap">Tìm Kiếm</span>
            </button>
          )}

          {/* STRICTLY HIDDEN FOR NON-ADMIN */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setMobileSearchOpen(false);
                onChangeWorkspaceTab('archive');
                onNavigateAdmin();
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                workspaceTab === 'archive' && activeView.name === 'admin'
                  ? 'text-[#2563EB] dark:text-[#3B82F6] font-semibold'
                  : 'text-[#475569] dark:text-[#CBD5E1]'
              }`}
            >
              <Crown className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap">Quản Trị</span>
            </button>
          )}

          {/* STRICTLY HIDDEN FOR NON-ADMIN: Switch to Typesetter Studio */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setMobileSearchOpen(false);
                onChangeWorkspaceTab('studio');
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                workspaceTab === 'studio'
                  ? 'text-[#2563EB] dark:text-[#3B82F6] font-semibold'
                  : 'text-[#475569] dark:text-[#CBD5E1]'
              }`}
            >
              <Wrench className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap">Xưởng Chữ</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[#475569] dark:text-[#CBD5E1] transition-colors"
          >
            {theme === 'light' ? (
              <Moon className="w-5 h-5" />
            ) : (
              <Sun className="w-5 h-5 text-amber-300" />
            )}
            <span className="text-[10px] font-medium whitespace-nowrap">
              {theme === 'light' ? 'Tối' : 'Sáng'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => (currentUser ? setMobileAccountOpen(true) : onOpenAuthModal())}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileAccountOpen
                ? 'text-[#2563EB] dark:text-[#3B82F6] font-semibold'
                : 'text-[#475569] dark:text-[#CBD5E1]'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-medium whitespace-nowrap">Tài Khoản</span>
          </button>
        </div>
      </nav>

      {/* Mobile Account Bottom Sheet */}
      {mobileAccountOpen && currentUser && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end"
          onClick={() => setMobileAccountOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl bg-white dark:bg-[#131C31] border-t border-[#E2E8F0] dark:border-white/10 p-5 pb-8 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto" />
            <div className="flex items-center gap-3.5">
              <div
                className={`w-12 h-12 rounded-full flex items-center justify-center text-base font-bold ${
                  isAdmin
                    ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white'
                    : 'bg-blue-50 dark:bg-blue-500/20 text-[#2563EB] dark:text-blue-300 border border-blue-200 dark:border-blue-500/35'
                }`}
              >
                {userInitial}
              </div>
              <div className="min-w-0">
                <p className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                  {currentUser.name}
                </p>
                <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                  {currentUser.email}
                </p>
                <p className="text-xs font-medium text-[#2563EB] dark:text-[#3B82F6] mt-0.5">
                  {isAdmin ? 'Tài khoản Quản trị viên' : 'Tài khoản Độc giả'}
                </p>
              </div>
            </div>

            <div className="grid gap-2.5 pt-2">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileAccountOpen(false);
                      onChangeWorkspaceTab('studio');
                    }}
                    className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <Wrench className="w-4 h-4" />
                    <span>Mở Xưởng Dàn Chữ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileAccountOpen(false);
                      onChangeWorkspaceTab('archive');
                      onNavigateAdmin();
                    }}
                    className="w-full min-h-[46px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <Crown className="w-4 h-4" />
                    <span>Mở Bảng Quản Trị</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileAccountOpen(false);
                  onLogout();
                }}
                className="w-full min-h-[46px] rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 font-semibold text-sm flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Đăng Xuất</span>
              </button>

              <button
                type="button"
                onClick={() => setMobileAccountOpen(false)}
                className="w-full min-h-[44px] rounded-xl text-[#475569] dark:text-[#CBD5E1] text-sm font-medium"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
