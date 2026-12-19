import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  Mail,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { ArchiveUser, ComicChapter, ComicSeries } from '../../types/archive';
import { RoyalImage } from './RoyalImage';

interface ShareChapterModalProps {
  isOpen: boolean;
  comic: ComicSeries | null;
  chapter: ComicChapter | null;
  users: ArchiveUser[];
  onClose: () => void;
  onGrantEmails: (emails: string[], comicId: string, chapterNumber: number) => Promise<void>;
  onRevokeEmail: (email: string, comicId: string, chapterNumber: number) => Promise<void>;
}

export function buildChapterShareUrl(comicId: string, chapterNumber: number): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('comic', comicId);
  url.searchParams.set('chapter', String(chapterNumber));
  return url.toString();
}

export const ShareChapterModal: React.FC<ShareChapterModalProps> = ({
  isOpen,
  comic,
  chapter,
  users,
  onClose,
  onGrantEmails,
  onRevokeEmail,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [revokingEmail, setRevokingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEmailInput('');
    setError(null);
    setCopied(false);
  }, [isOpen, comic?.id, chapter?.chapterNumber]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const shareUrl = useMemo(() => {
    if (!comic || !chapter) return '';
    return buildChapterShareUrl(comic.id, chapter.chapterNumber);
  }, [comic, chapter]);

  const allowedEntries = useMemo(() => {
    if (!comic || !chapter) return [];
    return users
      .filter(
        (u) =>
          u.role !== 'admin' &&
          Array.isArray(u.permissions[comic.id]) &&
          u.permissions[comic.id].includes(chapter.chapterNumber)
      )
      .sort((a, b) => a.email.localeCompare(b.email));
  }, [users, comic, chapter]);

  const otherRegisteredReaders = useMemo(() => {
    if (!comic || !chapter) return [];
    const allowedSet = new Set(allowedEntries.map((u) => u.email.toLowerCase()));
    return users.filter(
      (u) =>
        u.role !== 'admin' &&
        !u.id.startsWith('invited-') &&
        !allowedSet.has(u.email.toLowerCase())
    );
  }, [users, comic, chapter, allowedEntries]);

  if (!isOpen || !comic || !chapter) return null;

  const thumbSrc = chapter.thumbnailUrl || chapter.pages[0]?.src || comic.coverUrl;
  const displayPageCount = chapter.pages.length || chapter.pageCount || 0;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Fallback select & copy
      const input = document.createElement('input');
      input.value = shareUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    }
  };

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = emailInput
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (parsed.length === 0) {
      setError('Vui lòng nhập ít nhất một địa chỉ Gmail hợp lệ.');
      return;
    }

    const invalid = parsed.find((em) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em));
    if (invalid) {
      setError(`Địa chỉ email không hợp lệ: "${invalid}"`);
      return;
    }

    setSubmitting(true);
    try {
      await onGrantEmails(parsed, comic.id, chapter.chapterNumber);
      setEmailInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cấp quyền cho Gmail này.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickGrant = async (email: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await onGrantEmails([email], comic.id, chapter.chapterNumber);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cấp quyền cho Gmail này.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (email: string) => {
    setRevokingEmail(email);
    setError(null);
    try {
      await onRevokeEmail(email, comic.id, chapter.chapterNumber);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể thu hồi quyền.');
    } finally {
      setRevokingEmail(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-2xl overflow-hidden text-[#0F172A] dark:text-[#F8FAFC]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              <Share2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold truncate">
                Chia Sẻ Link Tập {chapter.chapterNumber}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                {comic.title} · {displayPageCount} trang
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#64748B] hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
            aria-label="Đóng cửa sổ chia sẻ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Chapter Preview Strip */}
          <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10">
            <div className="w-12 aspect-[2/3] rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-white/10 shrink-0 bg-slate-200 dark:bg-slate-800">
              <RoyalImage
                src={thumbSrc}
                alt={`Tập ${chapter.chapterNumber}`}
                fallbackTitle={`Tập ${chapter.chapterNumber}`}
                className="w-full h-full object-cover object-top"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] uppercase tracking-wide">
                {comic.title}
              </p>
              <p className="text-sm font-bold truncate mt-0.5">
                Tập {chapter.chapterNumber}
                {chapter.title ? ` — ${chapter.title}` : ''}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                Chỉ những tài khoản Gmail được bạn cho phép bên dưới mới mở đọc được liên kết này.
              </p>
            </div>
          </div>

          {/* Section 1: Direct Share Link */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#334155] dark:text-[#CBD5E1] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
              <span>Đường dẫn trực tiếp Tập {chapter.chapterNumber}</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs font-mono-tabular text-[#334155] dark:text-[#CBD5E1] focus:outline-none focus:border-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Sao chép link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Section 2: Add Allowed Gmail(s) */}
          <form onSubmit={handleGrantSubmit} className="space-y-2.5">
            <label className="text-xs font-bold text-[#334155] dark:text-[#CBD5E1] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Thêm Gmail được phép đọc Tập {chapter.chapterNumber}</span>
            </label>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Mail className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="Nhập Gmail người nhận (VD: banbe@gmail.com)..."
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs sm:text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !emailInput.trim()}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Cho phép</span>
              </button>
            </div>

            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              Có thể nhập nhiều Gmail cùng lúc (cách nhau bằng dấu phẩy). Nếu người nhận chưa có tài khoản, họ chỉ cần mở link và bấm <strong>Đăng Ký Mới</strong> bằng đúng Gmail này là xem được ngay.
            </p>

            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>
            )}
          </form>

          {/* Quick-add Existing Readers */}
          {otherRegisteredReaders.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                Chọn nhanh độc giả đã đăng ký:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {otherRegisteredReaders.slice(0, 8).map((reader) => (
                  <button
                    key={reader.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleQuickGrant(reader.email)}
                    className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 hover:border-[#2563EB] text-[11px] font-medium text-[#334155] dark:text-[#CBD5E1] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3 text-[#2563EB]" />
                    <span>{reader.email}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Section 3: Allowed Gmails List */}
          <div className="space-y-2 pt-2 border-t border-[#E2E8F0] dark:border-white/10">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[#334155] dark:text-[#CBD5E1] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Danh sách Gmail được phép xem Tập {chapter.chapterNumber}</span>
              </h3>
              <span className="text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                {allowedEntries.length} Gmail
              </span>
            </div>

            {allowedEntries.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120]/70 border border-dashed border-[#CBD5E1] dark:border-white/15 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                Chưa có Gmail nào được cấp quyền đọc tập này. Hãy nhập Gmail ở ô phía trên rồi bấm <strong>Cho phép</strong>.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {allowedEntries.map((entry) => {
                  const isPendingSignup = entry.id.startsWith('invited-');
                  return (
                    <div
                      key={entry.email}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate">{entry.email}</p>
                        <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                          {isPendingSignup
                            ? 'Đã duyệt trước · Chờ người nhận đăng ký/đăng nhập'
                            : `${entry.name} · Đã có tài khoản`}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={revokingEmail === entry.email}
                        onClick={() => void handleRevoke(entry.email)}
                        title="Thu hồi quyền xem tập này"
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {revokingEmail === entry.email ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>Thu hồi</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-[#0B1120]/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-white dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
