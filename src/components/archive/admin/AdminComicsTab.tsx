import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { processUploadedImageFile } from '../../../services/mediaStore';
import type { ComicSeries, ComicStatus } from '../../../types/archive';
import { RoyalImage } from '../RoyalImage';

interface AdminComicsTabProps {
  comics: ComicSeries[];
  initialEditComicId?: string;
  initialOpenCreate?: boolean;
  onAddComic: (
    comic: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
  ) => Promise<ComicSeries>;
  onUpdateComic: (comicId: string, updates: Partial<ComicSeries>) => Promise<void>;
  onDeleteComic: (comicId: string) => Promise<void>;
  onJumpToChapters: (comicId: string) => void;
  onNotify: (message: string) => void;
}

interface ComicFormState {
  title: string;
  author: string;
  coverUrl: string;
  description: string;
  genresInput: string;
  status: ComicStatus;
  isPrivateVip: boolean;
  isHot: boolean;
  isHidden: boolean;
}

const EMPTY_FORM: ComicFormState = {
  title: '',
  author: '',
  coverUrl: '',
  description: '',
  genresInput: 'Cổ đại, Hoàng gia, Tình cảm',
  status: 'ongoing',
  isPrivateVip: true,
  isHot: false,
  isHidden: false,
};

export const AdminComicsTab: React.FC<AdminComicsTabProps> = ({
  comics,
  initialEditComicId,
  initialOpenCreate = false,
  onAddComic,
  onUpdateComic,
  onDeleteComic,
  onJumpToChapters,
  onNotify,
}) => {
  const initialComic = initialEditComicId
    ? comics.find((c) => c.id === initialEditComicId)
    : undefined;

  const [editingId, setEditingId] = useState<string | null>(initialComic ? initialComic.id : null);
  const [showForm, setShowForm] = useState<boolean>(Boolean(initialComic) || initialOpenCreate);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [form, setForm] = useState<ComicFormState>(() =>
    initialComic
      ? {
          title: initialComic.title,
          author: initialComic.author,
          coverUrl: initialComic.coverUrl,
          description: initialComic.description,
          genresInput: initialComic.genres.join(', '),
          status: initialComic.status,
          isPrivateVip: initialComic.isPrivateVip,
          isHot: initialComic.isHot,
          isHidden: initialComic.isHidden,
        }
      : EMPTY_FORM
  );

  const openCreateForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEditForm = (comic: ComicSeries) => {
    setEditingId(comic.id);
    setForm({
      title: comic.title,
      author: comic.author,
      coverUrl: comic.coverUrl,
      description: comic.description,
      genresInput: comic.genres.join(', '),
      status: comic.status,
      isPrivateVip: comic.isPrivateVip,
      isHot: comic.isHot,
      isHidden: comic.isHidden,
    });
    setShowForm(true);
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const processed = await processUploadedImageFile(file);
      setForm((prev) => ({ ...prev, coverUrl: processed.src }));
      onNotify('Đã tải ảnh bìa lên thành công.');
    } catch {
      onNotify('Không thể đọc tệp ảnh bìa. Vui lòng thử ảnh khác.');
    } finally {
      setUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setSaveError('Vui lòng nhập tên bộ truyện.');
      return;
    }

    const parsedGenres = form.genresInput
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);

    const payload = {
      title: form.title.trim(),
      author: form.author.trim() || 'Đang cập nhật',
      coverUrl: form.coverUrl.trim(),
      description:
        form.description.trim() ||
        'Tác phẩm truyện tranh được lưu trữ tại Ngàn Năm Sông Nile Vẫn Chảy.',
      genres: parsedGenres.length > 0 ? parsedGenres : ['Cổ đại'],
      status: form.status,
      isPrivateVip: form.isPrivateVip,
      isHot: form.isHot,
      isHidden: form.isHidden,
    };

    setIsSaving(true);
    setSaveError(null);
    try {
      if (editingId) {
        await onUpdateComic(editingId, payload);
        onNotify(`Đã cập nhật thông tin bộ "${payload.title}" lên Supabase.`);
      } else {
        await onAddComic(payload);
        onNotify(`Đã thêm bộ truyện mới "${payload.title}" lên Supabase.`);
      }

      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (err) {
      console.error('[AdminComicsTab] Lỗi lưu bộ truyện lên Supabase:', err);
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu bộ truyện lên Supabase. Kiểm tra biến môi trường và quyền RLS.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const inputClass =
    'w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            Quản Lý Bộ Truyện ({comics.length})
          </h2>
          <p className="text-xs sm:text-sm text-[#475569] dark:text-[#CBD5E1] mt-0.5">
            Thêm không giới hạn bộ truyện mới, tải ảnh bìa, ẩn/hiện trên trang chủ hoặc xóa bộ truyện.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors shrink-0 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Thêm Bộ Truyện Mới</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white dark:bg-[#131C31] border border-[#2563EB]/40 dark:border-[#3B82F6]/40 shadow-sm rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0] dark:border-white/10">
            <h3 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              {editingId ? 'Chỉnh Sửa Bộ Truyện' : 'Thêm Bộ Truyện Mới'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
                setSaveError(null);
              }}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              aria-label="Đóng biểu mẫu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {saveError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/40 text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-6">
            <div className="space-y-3">
              <div className="w-44 lg:w-full mx-auto aspect-[2/3] rounded-2xl overflow-hidden border border-[#E2E8F0] dark:border-white/15 bg-[#F8FAFC] dark:bg-[#0B1120]">
                <RoyalImage
                  src={form.coverUrl}
                  alt={form.title || 'Ảnh bìa xem trước'}
                  fallbackTitle={form.title || 'Chưa chọn ảnh bìa'}
                  className="w-full h-full object-cover"
                />
              </div>

              <label className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-xs font-semibold text-[#2563EB] dark:text-blue-300 flex items-center justify-center gap-2 cursor-pointer transition-colors">
                <ImagePlus className="w-4 h-4" />
                <span>{uploadingCover ? 'Đang xử lý ảnh...' : 'Tải ảnh bìa từ máy'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                    Tên bộ truyện *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="Ví dụ: Nữ Hoàng Ai Cập"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                    Tác giả / Nhóm dịch
                  </label>
                  <input
                    type="text"
                    value={form.author}
                    onChange={(e) => setForm((prev) => ({ ...prev, author: e.target.value }))}
                    placeholder="Ví dụ: Chieko Hosokawa"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                    Thể loại (phân cách bằng dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={form.genresInput}
                    onChange={(e) => setForm((prev) => ({ ...prev, genresInput: e.target.value }))}
                    placeholder="Cổ đại, Hoàng gia, Tình cảm"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                    Trạng thái phát hành
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, status: e.target.value as ComicStatus }))
                    }
                    className={inputClass}
                  >
                    <option value="ongoing" className="bg-white dark:bg-[#131C31]">
                      Đang ra
                    </option>
                    <option value="completed" className="bg-white dark:bg-[#131C31]">
                      Đã hoàn thành (Full)
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                  Đường dẫn ảnh bìa (URL tùy chọn)
                </label>
                <input
                  type="text"
                  value={form.coverUrl.startsWith('idb:') ? '' : form.coverUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, coverUrl: e.target.value }))}
                  placeholder={
                    form.coverUrl.startsWith('idb:')
                      ? 'Đang sử dụng ảnh đã tải lên từ máy tính'
                      : 'https://... hoặc bấm nút tải ảnh từ máy bên trái'
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                  Tóm tắt nội dung
                </label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Mô tả ngắn gọn bối cảnh, nhân vật và nội dung chính của bộ truyện..."
                  className="w-full p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]"
                />
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={form.isPrivateVip}
                    onChange={(e) => setForm((prev) => ({ ...prev, isPrivateVip: e.target.checked }))}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>Nhãn VIP · Riêng tư</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={form.isHot}
                    onChange={(e) => setForm((prev) => ({ ...prev, isHot: e.target.checked }))}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>Hiển thị mục Truyện Hot</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={form.isHidden}
                    onChange={(e) => setForm((prev) => ({ ...prev, isHidden: e.target.checked }))}
                    className="w-4 h-4 accent-rose-600"
                  />
                  <span>Ẩn khỏi trang chủ</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={isSaving || uploadingCover}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center gap-2 shadow-sm cursor-pointer"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>
                    {isSaving
                      ? 'Đang lưu lên Supabase...'
                      : editingId
                        ? 'Lưu Thay Đổi'
                        : 'Tạo Bộ Truyện'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  Hủy
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {comics.length === 0 ? (
        <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-10 text-center">
          <BookOpen className="w-10 h-10 text-[#2563EB]/60 dark:text-[#3B82F6]/70 mx-auto mb-3" />
          <p className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            Chưa có bộ truyện nào trong thư viện
          </p>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] mt-1">
            Bấm nút "Thêm Bộ Truyện Mới" ở góc trên để bắt đầu đăng tải bộ truyện của bạn.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {comics.map((comic) => {
            const isConfirmingDelete = confirmDeleteId === comic.id;
            return (
              <div
                key={comic.id}
                className={`bg-white dark:bg-[#131C31] border shadow-sm rounded-2xl p-4 flex flex-col sm:flex-row gap-4 transition-opacity ${
                  comic.isHidden
                    ? 'opacity-75 border-rose-300 dark:border-rose-500/40'
                    : 'border-[#E2E8F0] dark:border-white/10'
                }`}
              >
                <div className="w-24 shrink-0 aspect-[2/3] rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-white/10 mx-auto sm:mx-0">
                  <RoyalImage
                    src={comic.coverUrl}
                    alt={comic.title}
                    fallbackTitle={comic.title}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-[#F8FAFC] line-clamp-2">
                        {comic.title}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          comic.isHidden
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                            : comic.status === 'completed'
                              ? 'bg-[#CCFBF1] text-[#0D9488] dark:bg-teal-500/20 dark:text-teal-300'
                              : 'bg-blue-50 text-[#2563EB] dark:bg-blue-500/20 dark:text-blue-300'
                        }`}
                      >
                        {comic.isHidden
                          ? 'Đang ẩn'
                          : comic.status === 'completed'
                            ? 'FULL'
                            : 'Đang ra'}
                      </span>
                    </div>

                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1 truncate">
                      {comic.author} · <span className="tabular-nums">{comic.chapters.length} Tập</span>{' '}
                      · {comic.genres.join(', ')}
                    </p>
                  </div>

                  {isConfirmingDelete ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35">
                      <span className="text-xs text-rose-700 dark:text-rose-200 font-semibold">
                        Xóa vĩnh viễn bộ này?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void (async () => {
                              try {
                                await onDeleteComic(comic.id);
                                setConfirmDeleteId(null);
                                onNotify(`Đã xóa bộ truyện "${comic.title}" trên Supabase.`);
                              } catch (err) {
                                console.error('[AdminComicsTab] Xóa bộ truyện thất bại:', err);
                              }
                            })();
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Xác nhận xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onJumpToChapters(comic.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs font-semibold text-[#2563EB] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Đăng tập</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditForm(comic)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Sửa</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          void (async () => {
                            try {
                              await onUpdateComic(comic.id, { isHidden: !comic.isHidden });
                              onNotify(
                                comic.isHidden
                                  ? `Đã hiển thị bộ "${comic.title}" lên trang chủ.`
                                  : `Đã ẩn bộ "${comic.title}" khỏi trang chủ.`
                              );
                            } catch (err) {
                              console.error('[AdminComicsTab] Cập nhật ẩn/hiện thất bại:', err);
                            }
                          })();
                        }}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          comic.isHidden
                            ? 'bg-[#CCFBF1] dark:bg-teal-500/20 border-teal-300 dark:border-teal-500/40 text-[#0D9488] dark:text-teal-300'
                            : 'bg-[#F8FAFC] dark:bg-[#0B1120] border-[#E2E8F0] dark:border-white/15 text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                        }`}
                      >
                        {comic.isHidden ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                        <span>{comic.isHidden ? 'Hiện lại' : 'Ẩn trang chủ'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(comic.id)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 inline-flex items-center gap-1 cursor-pointer"
                        aria-label={`Xóa bộ ${comic.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
