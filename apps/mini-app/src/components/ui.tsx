import React, { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, ChevronRight, X } from 'lucide-react';
import { GiftCoinIcon } from './CreatureArt';

// ============================================================================
// Currency icons — Notcoin 3D metallic gold coin style
// ============================================================================

/** SPARK: Notcoin-style 3D minted gold coin with beveled rim & spark emblem. */
export const SparkIcon: React.FC<{ size?: number; className?: string }> = ({ size = 18, className = '' }) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" className={`shrink-0 ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`sg-rim-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFF4B8" />
          <stop offset="0.45" stopColor="#FFC83D" />
          <stop offset="1" stopColor="#C86D00" />
        </linearGradient>
        <radialGradient id={`sg-face-${id}`} cx="35%" cy="30%" r="70%">
          <stop offset="0" stopColor="#FFE885" />
          <stop offset="0.55" stopColor="#FFB800" />
          <stop offset="1" stopColor="#D97706" />
        </radialGradient>
      </defs>
      <circle cx="18" cy="18" r="17" fill={`url(#sg-rim-${id})`} />
      <circle cx="18" cy="18" r="13.5" fill={`url(#sg-face-${id})`} stroke="#FFF3B0" strokeOpacity="0.45" strokeWidth="1" />
      <path
        d="M19.8 8.8 L12.4 19.4 H17.4 L16 27.2 L23.6 16.4 H18.6 Z"
        fill="#5C2D00"
        fillOpacity="0.82"
      />
      <path
        d="M19.3 8.5 L12.1 19 H17.1 L15.8 26.5 L23.1 16.1 H18.3 Z"
        fill="#FFF5C2"
        fillOpacity="0.28"
      />
    </svg>
  );
};

/** DNA: a violet gem with a double helix. */
export const DnaIcon: React.FC<{ size?: number; className?: string }> = ({ size = 18, className = '' }) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={`shrink-0 ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`dg${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#C4B5FD" />
          <stop offset="1" stopColor="#6D28D9" />
        </linearGradient>
      </defs>
      <path d="M16 1.5 L29 9 V23 L16 30.5 L3 23 V9 Z" fill={`url(#dg${id})`} />
      <path d="M11.5 8 C20.5 12.5 11.5 19.5 20.5 24" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <path d="M20.5 8 C11.5 12.5 20.5 19.5 11.5 24" stroke="#E9D5FF" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.85" />
    </svg>
  );
};

// ============================================================================
// League Helper (Bronze -> Silver -> Gold -> Platinum -> Diamond -> Legend)
// ============================================================================

export interface LeagueInfo {
  id: 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'legend';
  name: string;
  minLevel: number;
  tapPower: number;
  color: string;
}

export const LEAGUES_LIST: LeagueInfo[] = [
  { id: 'bronze', name: 'Bronze', minLevel: 1, tapPower: 1, color: '#F59E0B' },
  { id: 'silver', name: 'Silver', minLevel: 4, tapPower: 2, color: '#CBD5E1' },
  { id: 'gold', name: 'Gold', minLevel: 8, tapPower: 3, color: '#FFD54F' },
  { id: 'platinum', name: 'Platinum', minLevel: 15, tapPower: 5, color: '#E2E8F0' },
  { id: 'diamond', name: 'Diamond', minLevel: 25, tapPower: 8, color: '#7DD3FC' },
  { id: 'legend', name: 'Legend', minLevel: 40, tapPower: 12, color: '#C084FC' },
];

export function getLeague(level: number): LeagueInfo {
  let current = LEAGUES_LIST[0];
  for (const tier of LEAGUES_LIST) {
    if (level >= tier.minLevel) current = tier;
  }
  return current;
}

export function getNextLeague(level: number): LeagueInfo | null {
  return LEAGUES_LIST.find((tier) => tier.minLevel > level) ?? null;
}

export const LeagueBadge: React.FC<{ level: number; label?: string; onClick?: () => void }> = ({ level, label, onClick }) => {
  const league = getLeague(level);
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.06] px-3 py-1 text-xs font-bold text-ink backdrop-blur-md transition active:scale-95"
    >
      <Award className="h-3.5 w-3.5" style={{ color: league.color }} aria-hidden="true" />
      <span style={{ color: league.color }}>{label ?? league.name}</span>
      {onClick && <ChevronRight className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" />}
    </Tag>
  );
};

// ============================================================================
// Hooks
// ============================================================================

/** Re-renders every `intervalMs` and returns the current time. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function haptic(kind: 'light' | 'medium' | 'success' | 'error' = 'light') {
  if (localStorage.getItem('gp_haptics') === 'false') return;
  const h = (window as any).Telegram?.WebApp?.HapticFeedback;
  try {
    if (kind === 'success' || kind === 'error') h?.notificationOccurred?.(kind);
    else h?.impactOccurred?.(kind);
  } catch {
    // outside Telegram
  }
}

// ============================================================================
// Reactor — Notcoin 3D Metallic Gold Medallion with tactile tilt-on-tap
// ============================================================================

export const Reactor: React.FC<{
  size: number;
  /** 0–100: how much of the ring is filled (mood or expedition progress). */
  charge?: number;
  tone?: 'violet' | 'gold' | 'red';
  interactive?: boolean;
  onTap?: (e: React.PointerEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}> = ({ size, charge, tone = 'gold', interactive = false, onTap, children }) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, pressed: false });
  const isRed = tone === 'red';
  const strokeColor = isRed ? '#FF453A' : '#FFE066';
  const r = 48.5;
  const c = 2 * Math.PI * r;
  const pct = charge === undefined ? 1 : Math.max(0, Math.min(100, charge)) / 100;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -y * 18, ry: x * 18, pressed: true });
    onTap?.(e);
  };

  const resetTilt = () => {
    if (tilt.pressed || tilt.rx !== 0 || tilt.ry !== 0) {
      setTilt({ rx: 0, ry: 0, pressed: false });
    }
  };

  return (
    <div
      className="relative flex items-center justify-center select-none"
      style={{ width: size, height: size, perspective: 800 }}
      onPointerDown={handlePointerDown}
      onPointerUp={resetTilt}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
    >
      {/* Ambient Notcoin golden aura */}
      <div
        className="animate-coin-glow pointer-events-none absolute -inset-6 rounded-full blur-3xl"
        style={{
          background: isRed
            ? 'radial-gradient(circle, rgba(255,69,58,0.34) 0%, rgba(255,69,58,0) 70%)'
            : 'radial-gradient(circle, rgba(255,184,0,0.38) 0%, rgba(255,136,0,0.12) 45%, rgba(0,0,0,0) 72%)',
        }}
      />

      {/* 3D tilting coin shell */}
      <div
        className={`relative flex h-full w-full items-center justify-center rounded-full transition-transform duration-100 ease-out ${
          interactive ? 'cursor-pointer' : ''
        }`}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(${tilt.pressed ? 0.96 : 1})`,
          transformStyle: 'preserve-3d',
        }}
      >
        {/* Outer metallic gold coin disc */}
        <div
          className={`absolute inset-[4%] rounded-full ${isRed ? 'notcoin-coin-red' : 'notcoin-coin'}`}
        />

        {/* Inner recessed obsidian-gold medallion face */}
        <div className="notcoin-coin-inner absolute inset-[12.5%] rounded-full" />

        {/* Subtle specular sheen across top of coin */}
        <div
          className="pointer-events-none absolute inset-[12.5%] rounded-full"
          style={{
            background:
              'linear-gradient(145deg, rgba(255,244,184,0.14) 0%, rgba(255,255,255,0) 45%, rgba(255,184,0,0.06) 100%)',
          }}
        />

        {/* Outer golden progress arc */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,215,100,0.14)" strokeWidth="1.6" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeDasharray={`${c * pct} ${c}`}
            style={{
              transition: 'stroke-dasharray 600ms ease-out',
              filter: isRed ? 'drop-shadow(0 0 4px rgba(255,69,58,0.6))' : 'drop-shadow(0 0 4px rgba(255,208,70,0.6))',
            }}
          />
        </svg>

        {/* Center content (Pet or Expedition timer) */}
        <div className="relative z-10">{children}</div>
      </div>
    </div>
  );
};

// ============================================================================
// Building blocks
// ============================================================================

export const Sheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => (
  <AnimatePresence>
    {open && (
      <motion.div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-[30px] border-t border-white/[0.12] bg-[#111113]/95 px-5 pb-8 pt-3 backdrop-blur-2xl"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mx-auto mb-3 h-1 w-11 rounded-full bg-white/25" />
          {!title && (
            <div className="sticky top-0 z-10 -mb-9 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.08] text-ink-soft transition active:scale-95"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {title && (
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-xl font-extrabold leading-tight tracking-tight text-ink">{title}</h3>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.08] text-ink-soft transition active:scale-95"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {children}
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

export const ProgressBar: React.FC<{ value: number; color?: string; height?: number; className?: string }> = ({
  value,
  color,
  height = 6,
  className = '',
}) => (
  <div className={`w-full overflow-hidden rounded-full bg-white/[0.09] ${className}`} style={{ height }}>
    <div
      className={`h-full rounded-full transition-[width] duration-500 ease-out ${!color ? 'notcoin-energy-fill' : ''}`}
      style={{
        width: `${Math.min(100, Math.max(0, value))}%`,
        ...(color ? { background: color } : {}),
      }}
    />
  </div>
);

/** Compact need gauge: icon in a gold/red ring that fills with the value. */
export const NeedRing: React.FC<{ icon: React.ReactNode; label: string; value: number; color?: string }> = ({
  icon,
  label,
  value,
  color,
}) => {
  const low = value < 25;
  const c = 2 * Math.PI * 21;
  const stroke = low ? '#FF453A' : color ?? '#FFB800';
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative h-12 w-12">
        <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="24" cy="24" r="21" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="2.6" />
          <circle
            cx="24"
            cy="24"
            r="21"
            fill="none"
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray={`${(c * Math.max(0, Math.min(100, value))) / 100} ${c}`}
            style={{ transition: 'stroke-dasharray 500ms ease-out' }}
          />
        </svg>
        <span className={`absolute inset-0 flex items-center justify-center ${low ? 'text-candy-red' : 'text-gold-light'}`}>
          {icon}
        </span>
      </div>
      <div className="text-center leading-tight">
        <div className={`num text-[14px] ${low ? 'text-candy-red' : 'text-white'}`}>{Math.round(value)}%</div>
        <div className="mt-0.5 text-[11px] font-semibold text-ink-soft">{label}</div>
      </div>
    </div>
  );
};

export const NeedBar: React.FC<{ icon: string; label: string; value: number; color: string }> = ({ icon, label, value }) => {
  const low = value < 25;
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-base">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between text-xs font-semibold">
          <span className="text-ink-soft">{label}</span>
          <span className={`num text-[11px] ${low ? 'text-candy-red' : 'text-ink'}`}>{Math.round(value)}%</span>
        </div>
        <ProgressBar value={value} color={low ? '#FF453A' : undefined} height={5} />
      </div>
    </div>
  );
};

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
}) {
  const group = useId();
  return (
    <div className="flex rounded-2xl border border-white/[0.08] bg-white/[0.05] p-1 backdrop-blur-md" role="tablist">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={`relative flex-1 cursor-pointer rounded-xl py-2 text-[13px] font-bold transition-colors ${
              active ? 'text-[#161000]' : 'text-ink-soft hover:text-white'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${group}`}
                className="absolute inset-0 rounded-xl"
                style={{
                  background: 'linear-gradient(180deg, #FFE270 0%, #FFB800 100%)',
                  boxShadow: '0 4px 12px -2px rgba(255,184,0,0.45)',
                }}
                transition={{ type: 'spring', stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative flex items-center justify-center gap-1.5">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export const Reward: React.FC<{ kind: 'SPARK' | 'DNA' | 'GIFT' | string; amount: React.ReactNode; className?: string }> = ({
  kind,
  amount,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1 text-[13px] font-bold tabular-nums text-gold-light ${className}`}>
    {kind === 'SPARK' && <SparkIcon size={15} />}
    {kind === 'DNA' && <DnaIcon size={15} />}
    {(kind === 'GIFT' || kind === 'GIFT_CREDITS') && <GiftCoinIcon size={15} />}
    {amount}
  </span>
);

export const EmptyState: React.FC<{ emoji?: string; text: string }> = ({ text }) => (
  <div className="card flex flex-col items-center gap-2.5 px-6 py-8 text-center">
    <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.05] text-ink-soft">
      <Award className="h-5 w-5 opacity-75" aria-hidden="true" />
    </span>
    <p className="max-w-[240px] text-sm font-medium text-ink-soft">{text}</p>
  </div>
);

// ============================================================================
// Expedition sector visuals — dark luxury cyber-topographic vistas
// ============================================================================

export const LOCATION_TONE: Record<string, string> = {
  'sunny-meadow': '#FFB800',
  'whisper-woods': '#38BDF8',
  'crystal-caves': '#A78BFA',
  'neon-ruins': '#F43F5E',
};

export const LocationArt: React.FC<{ id: string; className?: string }> = ({ id, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const common = { viewBox: '0 0 240 120', preserveAspectRatio: 'xMidYMid slice', className: `h-full w-full ${className}` };

  if (id === 'whisper-woods') {
    return (
      <svg {...common} aria-hidden="true">
        <defs>
          <radialGradient id={`ww-g-${uid}`} cx="78%" cy="28%" r="70%">
            <stop offset="0" stopColor="#38BDF8" stopOpacity="0.34" />
            <stop offset="0.55" stopColor="#0C1B2E" stopOpacity="0.9" />
            <stop offset="1" stopColor="#07090E" />
          </radialGradient>
        </defs>
        <rect width="240" height="120" fill={`url(#ww-g-${uid})`} />
        <g stroke="#38BDF8" strokeOpacity="0.14" strokeWidth="0.8">
          {[24, 48, 72, 96].map((y) => <line key={y} x1="0" y1={y} x2="240" y2={y} />)}
          {[40, 80, 120, 160, 200].map((x) => <line key={x} x1={x} y1="0" x2={x} y2="120" />)}
        </g>
        <circle cx="188" cy="30" r="18" fill="none" stroke="#38BDF8" strokeOpacity="0.35" strokeWidth="1" />
        <circle cx="188" cy="30" r="5" fill="#7DD3FC" />
        <path d="M0 95 L38 58 L72 80 L118 44 L162 76 L204 52 L240 84 V120 H0 Z" fill="#0B1320" stroke="#38BDF8" strokeOpacity="0.3" strokeWidth="1" />
        <path d="M0 108 L54 82 L112 96 L176 74 L240 98 V120 H0 Z" fill="#070A10" />
      </svg>
    );
  }
  if (id === 'crystal-caves') {
    return (
      <svg {...common} aria-hidden="true">
        <defs>
          <radialGradient id={`cc-g-${uid}`} cx="50%" cy="35%" r="72%">
            <stop offset="0" stopColor="#A78BFA" stopOpacity="0.38" />
            <stop offset="0.55" stopColor="#19102E" stopOpacity="0.92" />
            <stop offset="1" stopColor="#08070D" />
          </radialGradient>
        </defs>
        <rect width="240" height="120" fill={`url(#cc-g-${uid})`} />
        <g stroke="#A78BFA" strokeOpacity="0.16" strokeWidth="0.9" fill="none">
          <polygon points="120,12 162,48 120,84 78,48" />
          <polygon points="120,24 148,48 120,72 92,48" />
        </g>
        <polygon points="46,110 64,46 82,110" fill="#1F153D" stroke="#A78BFA" strokeOpacity="0.45" strokeWidth="1" />
        <polygon points="158,110 178,36 198,110" fill="#231645" stroke="#C4B5FD" strokeOpacity="0.5" strokeWidth="1" />
        <polygon points="104,112 120,56 136,112" fill="#3B2175" stroke="#DDD6FE" strokeOpacity="0.65" strokeWidth="1" />
        <rect y="102" width="240" height="18" fill="#08070D" />
      </svg>
    );
  }
  if (id === 'neon-ruins') {
    return (
      <svg {...common} aria-hidden="true">
        <defs>
          <radialGradient id={`nr-g-${uid}`} cx="50%" cy="40%" r="70%">
            <stop offset="0" stopColor="#F43F5E" stopOpacity="0.38" />
            <stop offset="0.5" stopColor="#240A18" stopOpacity="0.92" />
            <stop offset="1" stopColor="#09070B" />
          </radialGradient>
        </defs>
        <rect width="240" height="120" fill={`url(#nr-g-${uid})`} />
        <circle cx="120" cy="48" r="28" fill="none" stroke="#FB7185" strokeOpacity="0.45" strokeWidth="1.2" />
        <circle cx="120" cy="48" r="16" fill="#F43F5E" fillOpacity="0.22" />
        <g fill="#120812" stroke="#F43F5E" strokeOpacity="0.35" strokeWidth="0.9">
          <rect x="18" y="42" width="26" height="78" />
          <rect x="52" y="64" width="20" height="56" />
          <rect x="166" y="54" width="24" height="66" />
          <rect x="198" y="34" width="26" height="86" />
        </g>
        <line x1="0" y1="96" x2="240" y2="96" stroke="#FB7185" strokeOpacity="0.5" strokeWidth="1" />
        <rect y="96" width="240" height="24" fill="#09070B" />
      </svg>
    );
  }
  // sunny-meadow — obsidian gold horizon sector
  return (
    <svg {...common} aria-hidden="true">
      <defs>
        <radialGradient id={`sm-g-${uid}`} cx="72%" cy="42%" r="75%">
          <stop offset="0" stopColor="#FFB800" stopOpacity="0.42" />
          <stop offset="0.5" stopColor="#211708" stopOpacity="0.92" />
          <stop offset="1" stopColor="#09090B" />
        </radialGradient>
      </defs>
      <rect width="240" height="120" fill={`url(#sm-g-${uid})`} />
      <g stroke="#FFB800" strokeOpacity="0.12" strokeWidth="0.8">
        {[28, 56, 84].map((y) => <line key={y} x1="0" y1={y} x2="240" y2={y} />)}
        {[48, 96, 144, 192].map((x) => <line key={x} x1={x} y1="0" x2={x} y2="120" />)}
      </g>
      <circle cx="174" cy="48" r="22" fill="none" stroke="#FFE57F" strokeOpacity="0.4" strokeWidth="1.2" />
      <circle cx="174" cy="48" r="9" fill="#FFB800" fillOpacity="0.8" />
      <path d="M0 92 L58 68 L112 84 L168 62 L240 88 V120 H0 Z" fill="#12100B" stroke="#FFB800" strokeOpacity="0.3" strokeWidth="1" />
      <path d="M0 106 L84 86 L156 98 L240 84 V120 H0 Z" fill="#09090B" />
    </svg>
  );
};
