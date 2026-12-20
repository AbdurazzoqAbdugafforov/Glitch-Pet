import React, { useId } from 'react';

interface EggArtProps {
  tier: 'COMMON' | 'RARE' | 'MYTHIC' | string;
  size?: number;
  className?: string;
}

/**
 * Luxury obsidian-and-gold cyber relic capsules (replacing childish eggs).
 * Geometric faceted monoliths with metallic rims and glowing inner reactor cores.
 */
export const EggArt: React.FC<EggArtProps> = ({ tier, size = 64, className = '' }) => {
  const uid = useId().replace(/:/g, '');

  if (tier === 'MYTHIC') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 96 96"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label="Genesis Singularity Core"
      >
        <defs>
          <radialGradient id={`m-aura-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFB800" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#FFB800" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`m-body-${uid}`} x1="20" y1="12" x2="76" y2="84" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B2F14" />
            <stop offset="45%" stopColor="#171412" />
            <stop offset="100%" stopColor="#09090B" />
          </linearGradient>
          <linearGradient id={`m-gold-${uid}`} x1="24" y1="10" x2="72" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFF4B8" />
            <stop offset="50%" stopColor="#FFB800" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
        </defs>
        <circle cx="48" cy="48" r="42" fill={`url(#m-aura-${uid})`} />
        <ellipse cx="48" cy="50" rx="37" ry="12" transform="rotate(-18 48 50)" stroke={`url(#m-gold-${uid})`} strokeWidth="2" strokeOpacity="0.8" />
        <polygon points="48,10 73,32 69,70 48,86 27,70 23,32" fill={`url(#m-body-${uid})`} stroke={`url(#m-gold-${uid})`} strokeWidth="2" />
        <polygon points="48,16 67,34 48,50 29,34" fill="#FFFFFF" fillOpacity="0.06" />
        <polygon points="48,32 58,48 48,64 38,48" fill={`url(#m-gold-${uid})`} />
        <polygon points="48,38 53,48 48,58 43,48" fill="#FFFBEB" />
      </svg>
    );
  }

  if (tier === 'RARE') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 96 96"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-label="Void Prism Capsule"
      >
        <defs>
          <radialGradient id={`r-aura-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#A78BFA" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`r-body-${uid}`} x1="22" y1="14" x2="74" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2E2052" />
            <stop offset="55%" stopColor="#141122" />
            <stop offset="100%" stopColor="#09090D" />
          </linearGradient>
          <linearGradient id={`r-rim-${uid}`} x1="24" y1="12" x2="72" y2="84" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DDD6FE" />
            <stop offset="50%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#4C1D95" />
          </linearGradient>
        </defs>
        <circle cx="48" cy="48" r="40" fill={`url(#r-aura-${uid})`} />
        <polygon points="48,12 72,34 67,72 48,84 29,72 24,34" fill={`url(#r-body-${uid})`} stroke={`url(#r-rim-${uid})`} strokeWidth="1.8" />
        <polygon points="48,16 66,35 48,52 30,35" fill="#C4B5FD" fillOpacity="0.09" />
        <polygon points="48,36 56,49 48,62 40,49" fill="#A78BFA" />
        <polygon points="48,42 52,49 48,56 44,49" fill="#F5F3FF" />
      </svg>
    );
  }

  // COMMON — Obsidian & Gold Volt Relic Capsule
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-label="Volt Relic Capsule"
    >
      <defs>
        <linearGradient id={`c-body-${uid}`} x1="24" y1="14" x2="72" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#27272A" />
          <stop offset="55%" stopColor="#141417" />
          <stop offset="100%" stopColor="#09090B" />
        </linearGradient>
        <linearGradient id={`c-rim-${uid}`} x1="24" y1="14" x2="72" y2="84" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E4E4E7" stopOpacity="0.5" />
          <stop offset="50%" stopColor="#FFB800" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#52525B" stopOpacity="0.4" />
        </linearGradient>
      </defs>
      <polygon points="48,14 70,34 66,70 48,82 30,70 26,34" fill={`url(#c-body-${uid})`} stroke={`url(#c-rim-${uid})`} strokeWidth="1.6" />
      <path d="M27 36 L48 48 L69 36" stroke="#FFB800" strokeOpacity="0.45" strokeWidth="1.4" />
      <path d="M48 48 V80" stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="1.4" />
      <circle cx="48" cy="48" r="7" fill="#FFB800" fillOpacity="0.22" />
      <circle cx="48" cy="48" r="3.5" fill="#FFE57F" />
    </svg>
  );
};
