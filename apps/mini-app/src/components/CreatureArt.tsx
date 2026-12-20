import React from 'react';

interface CreatureArtProps {
  speciesSlug: string;
  evolutionStage?: number;
  accent?: string;
  size?: number;
  className?: string;
}

const SKIN_FILTERS: Record<string, string> = {
  default: 'none',
  'violet-overclock': 'hue-rotate(115deg) saturate(1.2)',
  'obsidian-zero': 'hue-rotate(45deg) contrast(1.08)',
  'emerald-breach': 'hue-rotate(-40deg) saturate(1.15)',
  'toxic-surge': 'hue-rotate(-75deg) saturate(1.25)',
  'eclipse-prime': 'hue-rotate(175deg) saturate(1.2)',
};

export function resolveSkinAccent(skinId?: string, speciesSlug?: string): string {
  if (skinId === 'violet-overclock') return '#A78BFA';
  if (skinId === 'obsidian-zero') return '#38BDF8';
  if (skinId === 'eclipse-prime') return '#F43F5E';
  if (speciesSlug === 'null-lynx') return '#A855F7';
  if (speciesSlug === 'hex-drake') return '#C084FC';
  if (speciesSlug === 'aether-seraph') return '#F59E0B';
  return '#00E699';
}

export const CreatureArt: React.FC<CreatureArtProps> = ({
  speciesSlug,
  evolutionStage = 1,
  accent,
  size = 180,
  className = '',
}) => {
  // Use our real studio-rendered 3D character assets with tailored lighting/color grades per species
  let src = '/assets/pet-volt-kit.jpg';
  let speciesFilter = 'none';

  if (speciesSlug === 'hex-drake') {
    src = '/assets/pet-hex-drake.jpg';
  } else if (speciesSlug === 'null-lynx') {
    src = '/assets/pet-volt-kit.jpg';
    speciesFilter = 'hue-rotate(120deg) saturate(1.18) contrast(1.06)';
  } else if (speciesSlug === 'aether-seraph') {
    src = '/assets/pet-hex-drake.jpg';
    speciesFilter = 'hue-rotate(-95deg) brightness(1.08) saturate(1.25)';
  }

  const skinFilter = accent && SKIN_FILTERS[accent] ? SKIN_FILTERS[accent] : 'none';
  const combinedFilter =
    skinFilter !== 'none' ? skinFilter : speciesFilter !== 'none' ? speciesFilter : undefined;

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative overflow-hidden rounded-full select-none ${className}`}
    >
      <img
        src={src}
        alt={speciesSlug}
        draggable={false}
        style={{ filter: combinedFilter }}
        className="h-full w-full object-cover scale-[1.06] pointer-events-none"
      />
      {/* Subtle evolution rim sheen */}
      {evolutionStage >= 2 && (
        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow: `inset 0 0 ${evolutionStage * 10}px rgba(167, 139, 250, 0.32)`,
          }}
        />
      )}
    </div>
  );
};

export const GiftCoinIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 20,
  className = '',
}) => {
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={`shrink-0 drop-shadow-[0_2px_8px_rgba(251,191,36,0.55)] ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`gc_rim_${uid}`} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="35%" stopColor="#F59E0B" />
          <stop offset="70%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <radialGradient id={`gc_core_${uid}`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="28%" stopColor="#FCD34D" />
          <stop offset="72%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#78350F" />
        </radialGradient>
        <linearGradient id={`gc_ribbon_${uid}`} x1="20" y1="18" x2="44" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7ED" />
          <stop offset="100%" stopColor="#FEF08A" />
        </linearGradient>
      </defs>
      {/* Outer beveled gold coin */}
      <circle cx="32" cy="32" r="29" fill={`url(#gc_rim_${uid})`} />
      <circle cx="32" cy="32" r="24.5" fill={`url(#gc_core_${uid})`} stroke="#FEF3C7" strokeOpacity="0.65" strokeWidth="1.5" />
      {/* Top-left glossy specular highlight */}
      <path d="M15 24C18.5 15 27 11 36 12" stroke="white" strokeOpacity="0.55" strokeWidth="2.6" strokeLinecap="round" />
      {/* Embossed Gift Box inside coin */}
      <rect x="20" y="29" width="24" height="17" rx="3.5" fill="#7C2D12" fillOpacity="0.48" />
      <rect x="20" y="28" width="24" height="16.5" rx="3.2" fill={`url(#gc_ribbon_${uid})`} />
      <rect x="18" y="24" width="28" height="6.5" rx="2.5" fill="#FFFBEB" />
      {/* Vertical & horizontal ribbon */}
      <rect x="29.5" y="24" width="5" height="20.5" fill="#EA580C" />
      <rect x="20" y="34.5" width="24" height="3.2" fill="#EA580C" fillOpacity="0.85" />
      {/* Bow loops */}
      <path d="M32 24C29.5 18 22.5 17 22.5 21.2C22.5 23.6 27 24 32 24Z" fill="#FB923C" stroke="#FFFBEB" strokeWidth="1.2" />
      <path d="M32 24C34.5 18 41.5 17 41.5 21.2C41.5 23.6 37 24 32 24Z" fill="#FB923C" stroke="#FFFBEB" strokeWidth="1.2" />
      {/* Corner sparkle */}
      <path d="M49 12L50.5 15.5L54 17L50.5 18.5L49 22L47.5 18.5L44 17L47.5 15.5L49 12Z" fill="#FFFBEB" />
    </svg>
  );
};

export const GiftArt: React.FC<{ imageKey: string; size?: number }> = ({
  imageKey,
  size = 64,
}) => {
  const uid = React.useId().replace(/:/g, '');

  if (imageKey === 'cyber-bear') {
    return (
      <div
        style={{ width: size, height: size }}
        className="relative overflow-hidden rounded-[22px] bg-[#141724] ring-1 ring-white/[0.08] shrink-0"
      >
        <img
          src="/assets/gift-cyber-bear.jpg"
          alt="Cyber Bear Gift"
          draggable={false}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  // Clean, authentic Telegram Star Gift collectible stages
  const styles: Record<string, { glow: string; svg: React.ReactNode }> = {
    'neon-heart': {
      glow: 'radial-gradient(circle at 50% 45%, rgba(244,63,94,0.28) 0%, rgba(244,63,94,0.04) 65%, transparent 100%)',
      svg: (
        <svg viewBox="0 0 64 64" className="h-[72%] w-[72%] drop-shadow-[0_10px_18px_rgba(244,63,94,0.38)]">
          <defs>
            <linearGradient id={`hrt_${uid}`} x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDA4AF" />
              <stop offset="38%" stopColor="#F43F5E" />
              <stop offset="100%" stopColor="#9F1239" />
            </linearGradient>
          </defs>
          <path d="M32 53.5C32 53.5 9.5 39.2 9.5 22.8C9.5 15.2 15.3 9.8 22.1 9.8C26.5 9.8 30.1 12.2 32 15.6C33.9 12.2 37.5 9.8 41.9 9.8C48.7 9.8 54.5 15.2 54.5 22.8C54.5 39.2 32 53.5 32 53.5Z" fill={`url(#hrt_${uid})`} />
          <path d="M19.5 17.5C16.5 19 15 21.8 15 25" stroke="white" strokeOpacity="0.55" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      ),
    },
    'glitch-trophy': {
      glow: 'radial-gradient(circle at 50% 45%, rgba(251,191,36,0.26) 0%, rgba(251,191,36,0.03) 65%, transparent 100%)',
      svg: (
        <svg viewBox="0 0 64 64" className="h-[72%] w-[72%] drop-shadow-[0_10px_18px_rgba(245,158,11,0.35)]">
          <defs>
            <linearGradient id={`trp_${uid}`} x1="16" y1="10" x2="48" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF3C7" />
              <stop offset="42%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <path d="M18 13H46V27.5C46 36 39.8 42 32 42C24.2 42 18 36 18 27.5V13Z" fill={`url(#trp_${uid})`} />
          <path d="M18 17.5H11.5C11.5 25.5 14.5 30.8 19.5 30.8" stroke="#FDE68A" strokeWidth="3.2" fill="none" strokeLinecap="round" />
          <path d="M46 17.5H52.5C52.5 25.5 49.5 30.8 44.5 30.8" stroke="#FDE68A" strokeWidth="3.2" fill="none" strokeLinecap="round" />
          <rect x="28" y="42" width="8" height="7.5" fill="#B45309" />
          <rect x="20" y="49.5" width="24" height="5" rx="2.5" fill={`url(#trp_${uid})`} />
          <path d="M23 18V27" stroke="white" strokeOpacity="0.45" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      ),
    },
    'obsidian-diamond': {
      glow: 'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.28) 0%, rgba(99,102,241,0.05) 65%, transparent 100%)',
      svg: (
        <svg viewBox="0 0 64 64" className="h-[72%] w-[72%] drop-shadow-[0_10px_20px_rgba(56,189,248,0.4)]">
          <defs>
            <linearGradient id={`dmd_${uid}`} x1="12" y1="12" x2="52" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E0F2FE" />
              <stop offset="40%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#4338CA" />
            </linearGradient>
          </defs>
          <polygon points="19,14 45,14 55,27 32,54 9,27" fill={`url(#dmd_${uid})`} />
          <polygon points="19,14 32,27 45,14" fill="white" fillOpacity="0.48" />
          <polygon points="9,27 22,27 32,54" fill="#BAE6FD" fillOpacity="0.22" />
          <polygon points="32,27 55,27 32,54" fill="#1E1B4B" fillOpacity="0.3" />
        </svg>
      ),
    },
    'genesis-crown': {
      glow: 'radial-gradient(circle at 50% 45%, rgba(167,139,250,0.3) 0%, rgba(0,240,160,0.06) 65%, transparent 100%)',
      svg: (
        <svg viewBox="0 0 64 64" className="h-[72%] w-[72%] drop-shadow-[0_10px_20px_rgba(139,92,246,0.42)]">
          <defs>
            <linearGradient id={`crn_${uid}`} x1="12" y1="14" x2="52" y2="50" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <path d="M12 45L15.5 20L26.5 31.5L32 15L37.5 31.5L48.5 20L52 45H12Z" fill={`url(#crn_${uid})`} />
          <circle cx="32" cy="14" r="3" fill="#FEF08A" />
          <rect x="12" y="46.5" width="40" height="5.5" rx="2.75" fill="#6D28D9" />
          <circle cx="32" cy="36.5" r="3.5" fill="#00F0A0" />
        </svg>
      ),
    },
  };

  const item = styles[imageKey] ?? styles['neon-heart'];
  return (
    <div
      style={{ width: size, height: size, background: item.glow }}
      className="relative flex shrink-0 items-center justify-center rounded-[22px] bg-[#141724]/80 ring-1 ring-white/[0.06]"
    >
      {item.svg}
    </div>
  );
};
