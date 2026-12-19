import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[65] max-w-md px-3.5 py-2 rounded-md bg-[#1E2025] border border-[#F59E0B]/65 shadow-2xl text-xs font-medium text-[#FDE68A] flex items-center gap-2"
    >
      <WifiOff className="w-4 h-4 text-[#F59E0B] shrink-0" />
      <span>
        Đang ngoại tuyến — Dàn chữ, ghép ảnh &amp; xuất file vẫn hoạt động bình thường (Quét AI cần mạng)
      </span>
    </div>
  );
}
