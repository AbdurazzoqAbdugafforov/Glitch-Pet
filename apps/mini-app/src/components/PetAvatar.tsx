import React from 'react';
import { motion } from 'framer-motion';
import type { MoodLabel } from '../lib/game';

interface Palette {
  top: string;
  bottom: string;
  rim: string;
  accent: string;
  eye: string;
}

const SPECIES: Record<string, Palette> = {
  'volt-kit': { top: '#FFB800', bottom: '#92400E', rim: '#FFE57F', accent: '#FFB800', eye: '#FFF4B8' },
  'null-lynx': { top: '#A78BFA', bottom: '#3B0764', rim: '#DDD6FE', accent: '#C084FC', eye: '#E9D5FF' },
  'hex-drake': { top: '#10B981', bottom: '#064E3B', rim: '#A7F3D0', accent: '#34D399', eye: '#D1FAE5' },
  'aether-seraph': { top: '#FDE68A', bottom: '#78350F', rim: '#FFFBEB', accent: '#F59E0B', eye: '#FFFFFF' },
};

const SKINS: Record<string, Partial<Palette>> = {
  'violet-overclock': { top: '#A88BFF', bottom: '#4B2BC9', rim: '#DCD1FF', accent: '#A78BFA', eye: '#FFD6FA' },
  'obsidian-zero': { top: '#64748B', bottom: '#0F172A', rim: '#CBD5E1', accent: '#38BDF8', eye: '#7CF5FF' },
  'emerald-breach': { top: '#34D399', bottom: '#065F46', rim: '#A7F3D0', accent: '#10B981' },
  'toxic-surge': { top: '#A3E635', bottom: '#365314', rim: '#D9F99D', accent: '#84CC16' },
  'eclipse-prime': { top: '#FB7185', bottom: '#881337', rim: '#FECDD3', accent: '#F43F5E', eye: '#FFE38A' },
};

const SKIN_FILTERS: Record<string, string> = {
  default: 'none',
  'violet-overclock': 'hue-rotate(235deg) saturate(1.18) contrast(1.06)',
  'obsidian-zero': 'saturate(0.35) contrast(1.18) brightness(0.95)',
  'emerald-breach': 'hue-rotate(95deg) saturate(1.15)',
  'toxic-surge': 'hue-rotate(55deg) saturate(1.25)',
  'eclipse-prime': 'hue-rotate(315deg) saturate(1.22) contrast(1.08)',
};

const SPECIES_ASSET: Record<string, { src: string; baseFilter?: string }> = {
  'volt-kit': { src: '/assets/pet-volt-kit.jpg' },
  'null-lynx': { src: '/assets/pet-null-lynx.jpg' },
  'hex-drake': { src: '/assets/pet-hex-drake.jpg' },
  'aether-seraph': {
    src: '/assets/pet-null-lynx.jpg',
    baseFilter: 'hue-rotate(-215deg) brightness(1.15) saturate(1.35) contrast(1.08)',
  },
};

export function petPalette(speciesSlug: string, skin?: string): Palette {
  const base = SPECIES[speciesSlug] ?? SPECIES['volt-kit'];
  return { ...base, ...(skin && skin !== 'default' ? SKINS[skin] : {}) };
}

interface PetAvatarProps {
  speciesSlug: string;
  skin?: string;
  stage?: number;
  mood?: MoodLabel;
  sleeping?: boolean;
  size?: number;
  animate?: boolean;
  silhouette?: boolean;
  className?: string;
}

export const PetAvatar: React.FC<PetAvatarProps> = ({
  speciesSlug,
  skin = 'default',
  stage = 1,
  mood = 'happy',
  sleeping = false,
  size = 150,
  animate = true,
  silhouette = false,
  className = '',
}) => {
  const p = petPalette(speciesSlug, skin);
  const asset = SPECIES_ASSET[speciesSlug] ?? SPECIES_ASSET['volt-kit'];
  const src = asset.src;
  const skinFilter =
    skin && skin !== 'default' && SKIN_FILTERS[skin] ? SKIN_FILTERS[skin] : asset.baseFilter;

  const imgFilter = silhouette
    ? 'brightness(0) contrast(1.2) opacity(0.35)'
    : skinFilter;

  const stageRing =
    !silhouette && stage >= 4
      ? `0 0 0 2px ${p.rim}, 0 0 26px ${p.accent}80`
      : !silhouette && stage === 3
        ? `0 0 0 1.5px ${p.accent}, 0 0 18px ${p.accent}55`
        : !silhouette && stage === 2
          ? `0 0 0 1px ${p.accent}99, 0 0 12px ${p.accent}35`
          : '0 0 0 1px rgba(255,255,255,0.12)';

  return (
    <motion.div
      className={`relative shrink-0 select-none overflow-hidden rounded-full bg-black ${className}`}
      style={{
        width: size,
        height: size,
        boxShadow: stageRing,
      }}
      animate={animate && !silhouette ? { y: [0, -4, 0] } : undefined}
      transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
    >
      <img
        src={src}
        alt={silhouette ? 'Locked creature' : speciesSlug}
        draggable={false}
        style={{ filter: imgFilter }}
        className="pointer-events-none h-full w-full scale-[1.06] object-cover"
      />

      {/* Subtle radial vignette so the 3D render melts seamlessly into the obsidian coin */}
      <div
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, transparent 56%, rgba(0, 0, 0, 0.58) 100%)',
        }}
      />

      {/* Top specular highlight */}
      {!silhouette && (
        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            background:
              'linear-gradient(155deg, rgba(255,255,255,0.14) 0%, transparent 38%, rgba(255,184,0,0.06) 100%)',
          }}
        />
      )}

    </motion.div>
  );
};
