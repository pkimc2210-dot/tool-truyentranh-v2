import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { signInWithGoogleBasic } from '../../firebase';
import type { AuthUserDTO } from '../../services/authClient';
import { upsertUserProfileInFirestore } from '../../services/firestoreArchive';
import { RoyalEmblem } from './RoyalEmblem';

interface AuthModalProps {
  isOpen: boolean;
  contextBanner?: string | null;
  onClose: () => void;
  onAuthSuccess: (user: AuthUserDTO, token: string) => void;
}

function formatFriendlyAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Bạn đã đóng cửa sổ chọn tài khoản Google. Bấm lại nút bên dưới để tiếp tục đăng nhập.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Trình duyệt đang chặn cửa sổ bật lên. Vui lòng cho phép cửa sổ bật lên rồi thử lại.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Kết nối mạng không ổn định. Vui lòng kiểm tra Internet rồi thử lại.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Không thể kết nối đăng nhập trên địa chỉ hiện tại. Vui lòng thử lại sau.';
  }

  // Never expose raw technical JSON payloads, UIDs, or internal auth info to the UI
  const rawMsg = err instanceof Error ? err.message : '';
  if (
    rawMsg &&
    !rawMsg.trim().startsWith('{') &&
    !rawMsg.includes('authInfo') &&
    !rawMsg.includes('Missing or insufficient permissions') &&
    !rawMsg.includes('Firebase:') &&
    rawMsg.length <= 160
  ) {
    return rawMsg;
  }

  return 'Không thể hoàn tất đăng nhập lúc này. Vui lòng thử lại sau giây lát.';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  contextBanner,
  onClose,
  onAuthSuccess,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const { user: fbUser, idToken } = await signInWithGoogleBasic();
      if (!fbUser.email) {
        throw new Error('Tài khoản Google này không có địa chỉ Gmail hợp lệ.');
      }
      const profile = await upsertUserProfileInFirestore(fbUser);
      const dto: AuthUserDTO = {
        id: profile.id,
        name: profile.name,
        email: profile.email,
        role: profile.role,
        createdAt: profile.createdAt,
      };
      onAuthSuccess(dto, idToken);
      onClose();
    } catch (err) {
      setError(formatFriendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between border-b border-[#E2E8F0] dark:border-white/10">
          <div className="flex items-center gap-3">
            <RoyalEmblem className="w-10 h-10" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                Đăng Nhập
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Ngàn Năm Sông Nile Vẫn Chảy
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#64748B] hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer transition-colors"
            aria-label="Đóng cửa sổ đăng nhập"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-6 space-y-4">
          {contextBanner && (
            <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
              {contextBanner}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-xs text-red-700 dark:text-red-300 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{error}</span>
            </div>
          )}

          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
            Đăng nhập bằng tài khoản <strong className="text-[#0F172A] dark:text-white">Gmail</strong> để mở khóa các tập truyện dành riêng cho bạn.
          </p>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={submitting}
            className="w-full min-h-[48px] px-4 rounded-xl bg-white hover:bg-slate-50 dark:bg-white dark:hover:bg-slate-100 border border-[#CBD5E1] text-[#0F172A] text-sm font-semibold shadow-sm transition-colors cursor-pointer flex items-center justify-center gap-3 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
            ) : (
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
            )}
            <span>{submitting ? 'Đang kết nối Google...' : 'Sign in with Google'}</span>
          </button>

          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed text-center">
            Bấm nút trên để chọn hoặc nhập địa chỉ Gmail trực tiếp trên cửa sổ Google, không cần tạo mật khẩu riêng.
          </p>
        </div>
      </div>
    </div>
  );
};
