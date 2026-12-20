import React, { useEffect, useRef, useState } from 'react';
import lottie, { AnimationItem } from 'lottie-web/build/player/lottie_light';
import { Gift } from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_URL || '';

export interface TelegramGiftStickerMeta {
  giftId: string;
  fileId: string;
  format: 'tgs' | 'webm' | 'webp';
  url: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  starCount?: number;
}

interface Props {
  sticker?: TelegramGiftStickerMeta | null;
  size?: number;
  name?: string;
  className?: string;
}

// Module-level cache of fetched Lottie animation JSON so opening detail sheets is instant.
const lottieCache = new Map<string, Promise<any>>();

function loadLottieJson(fullUrl: string): Promise<any> {
  let pending = lottieCache.get(fullUrl);
  if (!pending) {
    pending = fetch(fullUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        return res.json();
      })
      .catch((err) => {
        lottieCache.delete(fullUrl);
        throw err;
      });
    lottieCache.set(fullUrl, pending);
  }
  return pending;
}

/**
 * Renders an official Telegram Gift sticker fetched through the backend proxy.
 * Supports TGS/Lottie animations, WEBM video stickers, and static WEBP stickers,
 * with smooth loading states and a graceful dark-gold fallback when unavailable.
 */
export const TelegramGiftSticker: React.FC<Props> = ({
  sticker,
  size = 78,
  name = 'Telegram Gift',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    sticker?.url ? 'loading' : 'error',
  );

  const fullUrl = sticker?.url ? `${API_BASE}${sticker.url}` : '';
  const thumbUrl = sticker?.thumbnailUrl ? `${API_BASE}${sticker.thumbnailUrl}` : undefined;
  const format = sticker?.format;

  useEffect(() => {
    if (!fullUrl || !format) {
      setStatus('error');
      return;
    }
    if (format !== 'tgs') {
      setStatus('loading');
      return;
    }

    let cancelled = false;
    setStatus('loading');

    loadLottieJson(fullUrl)
      .then((animationData) => {
        if (cancelled || !containerRef.current) return;
        animRef.current?.destroy();
        // Clone animationData so multiple instances (grid card + modal) play independently
        const dataCopy =
          typeof structuredClone === 'function'
            ? structuredClone(animationData)
            : JSON.parse(JSON.stringify(animationData));
        const anim = lottie.loadAnimation({
          container: containerRef.current,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData: dataCopy,
          rendererSettings: {
            preserveAspectRatio: 'xMidYMid meet',
            progressiveLoad: true,
          },
        });
        animRef.current = anim;
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });

    return () => {
      cancelled = true;
      animRef.current?.destroy();
      animRef.current = null;
    };
  }, [fullUrl, format]);

  // Pause offscreen Lottie animations to keep scrolling smooth and battery-friendly
  useEffect(() => {
    const el = containerRef.current;
    if (!el || format !== 'tgs' || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!animRef.current) return;
        if (entry.isIntersecting) animRef.current.play();
        else animRef.current.pause();
      },
      { threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [format, status]);

  const boxStyle: React.CSSProperties = { width: size, height: size };

  if (!sticker?.url || status === 'error') {
    return (
      <div
        style={boxStyle}
        role="img"
        aria-label={name}
        className={`relative flex shrink-0 items-center justify-center rounded-2xl border border-gold/25 bg-black/35 text-gold-light ${className}`}
      >
        <Gift style={{ width: Math.round(size * 0.42), height: Math.round(size * 0.42) }} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div
      style={boxStyle}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden ${className}`}
      aria-label={name}
    >
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span
            className="animate-pulse rounded-full border border-gold/30 bg-gold/10"
            style={{ width: Math.round(size * 0.68), height: Math.round(size * 0.68) }}
          />
        </div>
      )}

      {format === 'tgs' && (
        <div
          ref={containerRef}
          className={`h-full w-full transition-opacity duration-300 ${status === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}

      {format === 'webm' && (
        <video
          src={fullUrl}
          poster={thumbUrl}
          autoPlay
          loop
          muted
          playsInline
          onLoadedData={() => setStatus('ready')}
          onError={() => setStatus('error')}
          className={`h-full w-full object-contain transition-opacity duration-300 ${status === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}

      {format === 'webp' && (
        <img
          src={fullUrl}
          alt={name}
          loading="lazy"
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('error')}
          className={`h-full w-full object-contain transition-opacity duration-300 ${status === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  );
};
