import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  HardDriveDownload,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { exportRecoveredMediaBlobsAsZip } from '../../../services/fullBackupService';
import {
  listAllIndexedDbMediaBlobs,
  saveDataUrlToMediaStore,
} from '../../../services/mediaStore';
import type { ComicSeries } from '../../../types/archive';
import { loadProjectFromIndexedDB } from '../../../utils/storage';

interface LocalMediaRecoveryModalProps {
  isOpen: boolean;
  comics: ComicSeries[];
  onClose: () => void;
  onAssignAsCover: (comicId: string, idbSrc: string) => void;
  onNotify: (message: string) => void;
}

interface ScannedMediaCard {
  idbSrc: string;
  key: string;
  objectUrl: string;
  sizeBytes: number;
  mimeType: string;
  sourceLabel: string;
  isDataUrlOnly?: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return 0;
  return Math.round(((dataUrl.length - commaIdx - 1) * 3) / 4);
}

function detectMimeFromDataUrl(dataUrl: string): string {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/i);
  return m ? m[1].toLowerCase() : 'image/png';
}

export const LocalMediaRecoveryModal: React.FC<LocalMediaRecoveryModalProps> = ({
  isOpen,
  comics,
  onClose,
  onAssignAsCover,
  onNotify,
}) => {
  const [items, setItems] = useState<ScannedMediaCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [selectedComicId, setSelectedComicId] = useState<string>(comics[0]?.id || '');
  const [assignedKey, setAssignedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedComicId && comics[0]?.id) {
      setSelectedComicId(comics[0].id);
    }
  }, [comics, selectedComicId]);

  const scanMedia = async () => {
    setLoading(true);
    try {
      const [idbItems, studioProject] = await Promise.all([
        listAllIndexedDbMediaBlobs(),
        loadProjectFromIndexedDB(),
      ]);

      const combined: ScannedMediaCard[] = idbItems.map((it, idx) => ({
        idbSrc: it.idbSrc,
        key: it.key,
        objectUrl: it.objectUrl,
        sizeBytes: it.sizeBytes,
        mimeType: it.mimeType,
        sourceLabel: `Tủ Sách #${idx + 1}`,
      }));

      // Also scan local Xưởng Dàn Chữ IndexedDB for any preserved data:image/... pages
      if (studioProject && Array.isArray(studioProject.pages)) {
        const seenFingerprints = new Set<string>();
        const addStudioImg = (url: string | null | undefined, label: string, keySuffix: string) => {
          if (!url || !url.startsWith('data:image/')) return;
          const fp = `${url.length}:${url.slice(0, 64)}:${url.slice(-48)}`;
          if (seenFingerprints.has(fp)) return;
          seenFingerprints.add(fp);
          combined.push({
            idbSrc: url,
            key: `studio_${keySuffix}`,
            objectUrl: url,
            sizeBytes: estimateDataUrlBytes(url),
            mimeType: detectMimeFromDataUrl(url),
            sourceLabel: label,
            isDataUrlOnly: true,
          });
        };

        studioProject.pages.forEach((pg, idx) => {
          const name = pg.name || `Trang ${idx + 1}`;
          addStudioImg(pg.renderedCleanDataUrl, `Dàn Chữ · ${name} (Hoàn thiện)`, `${pg.id}_clean`);
          addStudioImg(pg.colorImageUrl, `Dàn Chữ · ${name} (Ảnh màu)`, `${pg.id}_color`);
          addStudioImg(pg.sourceImageUrl, `Dàn Chữ · ${name} (Ảnh gốc)`, `${pg.id}_source`);
        });
      }

      setItems(combined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setAssignedKey(null);
      void scanMedia();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDownloadAll = async () => {
    if (items.length === 0 || exportingZip) return;
    setExportingZip(true);
    try {
      const count = await exportRecoveredMediaBlobsAsZip(items);
      onNotify(`Đã tải về ${count} ảnh từ bộ nhớ trình duyệt (.ZIP).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể nén ảnh để tải về.');
    } finally {
      setExportingZip(false);
    }
  };

  const handleDownloadSingle = (item: ScannedMediaCard, index: number) => {
    const ext = item.mimeType.includes('webp')
      ? 'webp'
      : item.mimeType.includes('jpeg') || item.mimeType.includes('jpg')
      ? 'jpg'
      : 'png';
    const a = document.createElement('a');
    a.href = item.objectUrl;
    a.download = `anh_khoi_phuc_${String(index + 1).padStart(3, '0')}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSetCover = async (item: ScannedMediaCard) => {
    const targetId = selectedComicId || comics[0]?.id;
    if (!targetId) return;
    let finalIdbSrc = item.idbSrc;
    if (item.isDataUrlOnly && item.idbSrc.startsWith('data:image/')) {
      const saved = await saveDataUrlToMediaStore(item.idbSrc);
      finalIdbSrc = saved.src;
    }
    onAssignAsCover(targetId, finalIdbSrc);
    setAssignedKey(item.key);
    const comicTitle = comics.find((c) => c.id === targetId)?.title || 'bộ truyện';
    onNotify(`Đã khôi phục và đặt làm ảnh bìa cho "${comicTitle}"!`);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Kho ảnh lưu trong trình duyệt"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-[#E2E8F0] dark:border-white/10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2">
              <HardDriveDownload className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
              <span>Kho Ảnh Đã Lưu Trong Trình Duyệt</span>
            </h2>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
              Tự động quét toàn bộ ảnh gốc từ cả Tủ Sách và Xưởng Dàn Chữ còn nằm trong bộ nhớ trình duyệt ở đường link này để cứu ảnh và tải về máy.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#64748B] hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Strip */}
        <div className="px-4 sm:px-6 py-3 bg-[#F8FAFC] dark:bg-[#131C31] border-b border-[#E2E8F0] dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
            <span className="font-semibold text-[#0F172A] dark:text-white tabular-nums">
              Tìm thấy {items.length} ảnh
            </span>
            {comics.length > 0 && (
              <label className="inline-flex items-center gap-1.5">
                <span>Gán ảnh bìa cho:</span>
                <select
                  value={selectedComicId}
                  onChange={(e) => setSelectedComicId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0B1120] border border-[#CBD5E1] dark:border-white/15 text-[#0F172A] dark:text-white text-xs font-medium"
                >
                  {comics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void scanMedia()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-white/5 border border-[#CBD5E1] dark:border-white/15 text-xs font-semibold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/10 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Quét lại</span>
            </button>

            <button
              type="button"
              disabled={items.length === 0 || exportingZip}
              onClick={() => void handleDownloadAll()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {exportingZip ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Tải tất cả về máy (.ZIP)</span>
            </button>
          </div>
        </div>

        {/* Grid Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-sm text-[#64748B] dark:text-[#94A3B8]">
              <Loader2 className="w-7 h-7 animate-spin text-[#2563EB]" />
              <span>Đang quét toàn bộ ảnh trong bộ nhớ trình duyệt...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-14 px-4 text-center space-y-2.5">
              <ImageIcon className="w-10 h-10 mx-auto text-[#94A3B8]" />
              <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                Không có ảnh cục bộ nào trong trình duyệt ở địa chỉ web này.
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-md mx-auto leading-relaxed">
                Hãy mở đúng trình duyệt và đúng đường link bạn từng dùng để đăng ảnh, sau đó mở Quản Trị → bấm Quét ảnh trong máy.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {items.map((item, idx) => {
                const isAssigned = assignedKey === item.key;
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-[#131C31] overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[3/4] bg-slate-200/70 dark:bg-[#0B1120] overflow-hidden relative">
                      <img
                        src={item.objectUrl}
                        alt={item.sourceLabel}
                        loading="lazy"
                        className="w-full h-full object-contain"
                      />
                      <span className="absolute top-1.5 left-1.5 max-w-[85%] truncate px-1.5 py-0.5 rounded bg-slate-950/75 text-white text-[10px] font-medium">
                        {item.sourceLabel}
                      </span>
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-950/75 text-white text-[10px] font-medium tabular-nums">
                        {formatBytes(item.sizeBytes)}
                      </span>
                    </div>

                    <div className="p-2 flex flex-col gap-1.5">
                      {comics.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleSetCover(item)}
                          className={`w-full py-1.5 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                            isAssigned
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#2563EB]/10 hover:bg-[#2563EB] text-[#2563EB] dark:text-[#60A5FA] hover:text-white'
                          }`}
                        >
                          {isAssigned ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Đã đặt làm bìa</span>
                            </>
                          ) : (
                            <span>Đặt làm ảnh bìa</span>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(item, idx)}
                        className="w-full py-1.5 px-2 rounded-lg bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-[#E2E8F0] dark:border-white/10 text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Tải ảnh này</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
