import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  MonitorDown,
  PlusSquare,
  Share,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setCopiedUrl(false);
    setShowGuideModal(true);
  };

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={
          isInstallable
            ? 'Cài đặt Comic Typesetter Pro Studio thành ứng dụng máy tính (PWA)'
            : 'Hướng dẫn cài ứng dụng Comic Typesetter Pro Studio ra Desktop / Màn hình chính'
        }
        className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          isInstallable
            ? 'bg-[#3B82F6]/15 hover:bg-[#3B82F6]/25 border-[#3B82F6]/65 text-[#93C5FD]'
            : 'bg-[#262932] hover:bg-[#313643] border-[#3C4252] text-[#E5E7EB]'
        }`}
      >
        <MonitorDown className="w-3.5 h-3.5 shrink-0" />
        <span>Cài App</span>
      </button>

      {showGuideModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4"
            onClick={() => setShowGuideModal(false)}
          >
            <div
              className="w-full max-w-md rounded-lg bg-[#1E2025] border border-[#2E323B] shadow-2xl overflow-hidden text-[#F3F4F6]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-[#2E323B] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-[#3B82F6]/15 border border-[#3B82F6]/50 flex items-center justify-center text-[#60A5FA] shrink-0">
                    <MonitorDown className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold leading-tight">
                      Cài Comic Typesetter Pro thành App
                    </h2>
                    <p className="text-[11px] text-[#9CA3AF]">
                      Chạy cửa sổ riêng có icon ngoài Desktop &amp; hỗ trợ dùng offline
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="p-1 rounded text-[#9CA3AF] hover:bg-[#2E323B] hover:text-white transition-colors cursor-pointer"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3 text-xs text-[#D1D5DB] leading-relaxed">
                {isIOS ? (
                  <>
                    <p className="text-[#9CA3AF]">
                      Trên iPhone / iPad (Safari), thực hiện nhanh 2 bước sau để đưa app ra màn hình chính:
                    </p>
                    <ol className="space-y-2.5 bg-[#121316] border border-[#2E323B] rounded-md p-3">
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded bg-[#3B82F6]/20 text-[#60A5FA] font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <span className="flex-1">
                          Nhấn nút <strong className="text-white inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 text-[#3B82F6]" /> Chia sẻ</strong> ở thanh công cụ dưới cùng của Safari.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded bg-[#3B82F6]/20 text-[#60A5FA] font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <span className="flex-1">
                          Cuộn xuống chọn <strong className="text-white inline-flex items-center gap-1"><PlusSquare className="w-3.5 h-3.5 text-[#3B82F6]" /> Thêm vào MH chính</strong> rồi nhấn <strong className="text-white">Thêm</strong>.
                        </span>
                      </li>
                    </ol>
                  </>
                ) : (
                  <>
                    {isInIframe && (
                      <div className="px-3 py-2 rounded-md bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-[#FDE68A] text-[11px]">
                        Bạn đang mở ứng dụng bên trong <strong>khung Xem trước (Preview)</strong>. Trình duyệt chỉ cho phép cài App khi bạn mở ra <strong>tab Chrome / Edge riêng</strong>.
                      </div>
                    )}

                    <ol className="space-y-2.5 bg-[#121316] border border-[#2E323B] rounded-md p-3">
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded bg-[#3B82F6]/20 text-[#60A5FA] font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <span className="flex-1">
                          Nhấn nút <strong className="text-white">Sao chép địa chỉ</strong> bên dưới (hoặc nút mở tab mới ở góc khung xem trước) và dán vào một <strong className="text-white">tab Chrome / Edge riêng</strong>.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded bg-[#3B82F6]/20 text-[#60A5FA] font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <span className="flex-1">
                          Tại tab riêng đó, bấm lại nút <strong className="text-[#93C5FD]">Cài App</strong> này hoặc bấm biểu tượng <strong className="text-white">Cài đặt</strong> ở góc phải thanh địa chỉ.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="w-5 h-5 rounded bg-[#10B981]/20 text-[#34D399] font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span className="flex-1">
                          <strong>Mẹo cài nhanh 100% trên mọi máy:</strong> Bấm dấu <strong className="text-white">⋮</strong> góc trên phải Chrome → <strong className="text-white">Truyền, lưu và chia sẻ</strong> → <strong className="text-white">Cài đặt trang dưới dạng ứng dụng</strong> (trên Edge: bấm <strong className="text-white">⋯</strong> → <strong className="text-white">Ứng dụng</strong> → <strong className="text-white">Cài đặt trang này dưới dạng ứng dụng</strong>).
                        </span>
                      </li>
                    </ol>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyCurrentUrl()}
                        className="flex-1 h-8 px-3 rounded-md bg-[#272B35] hover:bg-[#323846] border border-[#3E4556] text-xs font-semibold text-[#F3F4F6] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copiedUrl ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#10B981]" />
                            <span>Đã sao chép địa chỉ ứng dụng</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-[#60A5FA]" />
                            <span>Sao chép địa chỉ để mở ở Chrome / Edge</span>
                          </>
                        )}
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="px-4 py-2.5 bg-[#17191D] border-t border-[#2E323B] flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="h-8 px-3.5 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  Đã hiểu
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
