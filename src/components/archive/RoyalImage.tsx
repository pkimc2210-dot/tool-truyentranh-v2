import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  getLocalFallbackForServerUrl,
  isFirestoreMediaSrc,
  isIndexedDbSrc,
  isSafeMediaUrl,
  resolveMediaSrc,
} from '../../services/mediaStore';

interface RoyalImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  protectedMode?: boolean;
  onProtectedContextMenu?: () => void;
}

export const RoyalImage: React.FC<RoyalImageProps> = ({
  src,
  alt,
  className = '',
  fallbackTitle,
  protectedMode = false,
  onProtectedContextMenu,
}) => {
  const needsAsyncResolve = isIndexedDbSrc(src) || isFirestoreMediaSrc(src);
  const safeDirectSrc = !needsAsyncResolve && isSafeMediaUrl(src) ? src : '';
  const [resolvedSrc, setResolvedSrc] = useState<string>(safeDirectSrc);
  const [fallbackTried, setFallbackTried] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setFallbackTried(false);

    if (!src) {
      setResolvedSrc('');
      return;
    }

    if (!isIndexedDbSrc(src) && !isFirestoreMediaSrc(src)) {
      setResolvedSrc(isSafeMediaUrl(src) ? src : '');
      return;
    }

    setResolvedSrc('');
    resolveMediaSrc(src)
      .then((url) => {
        if (active) {
          setResolvedSrc(url);
          if (!url) setFailed(true);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [src]);

  const handleImageError = () => {
    if (!fallbackTried && src && src.startsWith('/api/media/')) {
      const localIdbFallback = getLocalFallbackForServerUrl(src);
      if (localIdbFallback) {
        setFallbackTried(true);
        void resolveMediaSrc(localIdbFallback).then((url) => {
          if (url) {
            setResolvedSrc(url);
          } else {
            setFailed(true);
          }
        });
        return;
      }
    }
    setFailed(true);
  };

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-100 dark:from-[#0B1120] dark:via-[#131C31] dark:to-[#0B1120] text-[#475569] dark:text-[#CBD5E1] p-4 text-center ${className}`}
      >
        <ImageIcon className="w-7 h-7 text-[#2563EB]/45 dark:text-[#3B82F6]/50 mb-1.5" />
        <span className="text-[11px] font-medium line-clamp-2">
          {fallbackTitle || alt || 'Chưa có ảnh'}
        </span>
      </div>
    );
  }

  if (!resolvedSrc) {
    return (
      <div className={`bg-slate-200/70 dark:bg-[#1E293B]/60 animate-pulse ${className}`} />
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      draggable={!protectedMode}
      onError={handleImageError}
      onContextMenu={
        protectedMode
          ? (e) => {
              e.preventDefault();
              onProtectedContextMenu?.();
            }
          : undefined
      }
      onDragStart={protectedMode ? (e) => e.preventDefault() : undefined}
      className={`${protectedMode ? 'reader-protected-img' : ''} ${className}`}
    />
  );
};
