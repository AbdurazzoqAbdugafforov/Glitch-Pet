/**
 * Client-side mirror of the pure formulas in @glitch-pet/shared.
 * Used only to animate numbers between server syncs — the server stays authoritative.
 */

export interface NeedsSnapshot {
  hunger: number;
  joy: number;
  energy: number;
  maxEnergy?: number;
  energyRegenPerHour?: number;
  sleepEnergyRegenPerHour?: number;
  needsUpdatedMs: number;
  sleeping: boolean;
  awayUntilMs: number;
}

export interface NeedRates {
  hungerDecayPerHour: number;
  joyDecayPerHour: number;
  energyRegenPerHour: number;
  sleepEnergyRegenPerHour: number;
}

export const DEFAULT_RATES: NeedRates = {
  hungerDecayPerHour: 6,
  joyDecayPerHour: 5,
  energyRegenPerHour: 6,
  sleepEnergyRegenPerHour: 18,
};

const HUNGRY = 25;
const clamp = (v: number) => Math.min(100, Math.max(0, v));

export function projectNeeds(s: NeedsSnapshot, nowMs: number, r: NeedRates = DEFAULT_RATES) {
  const elapsedH = Math.max(0, nowMs - s.needsUpdatedMs) / 3_600_000;
  const hungerRate = s.sleeping ? r.hungerDecayPerHour * 0.5 : r.hungerDecayPerHour;
  const hunger = clamp(s.hunger - hungerRate * elapsedH);
  const joyRate = s.sleeping ? 0 : r.joyDecayPerHour;
  const calmH = Math.min(elapsedH, hungerRate > 0 ? Math.max(0, (s.hunger - HUNGRY) / hungerRate) : Infinity);
  const joy = clamp(s.joy - joyRate * calmH - joyRate * 2 * (elapsedH - calmH));
  const maxEnergy = Math.max(100, s.maxEnergy ?? 100);
  const regenRate = s.sleeping
    ? (s.sleepEnergyRegenPerHour ?? r.sleepEnergyRegenPerHour)
    : (s.energyRegenPerHour ?? r.energyRegenPerHour);
  const regenFrom = Math.max(s.needsUpdatedMs, s.awayUntilMs || 0);
  const regenH = Math.max(0, nowMs - regenFrom) / 3_600_000;
  const energy = Math.min(maxEnergy, Math.max(0, s.energy + regenRate * regenH));
  return { hunger, joy, energy, maxEnergy };
}

export function moodOf(n: { hunger: number; joy: number; energy: number; maxEnergy?: number }) {
  const maxE = Math.max(1, n.maxEnergy ?? 100);
  const energyPct = Math.min(100, Math.max(0, (n.energy / maxE) * 100));
  return Math.round(n.hunger * 0.4 + n.joy * 0.35 + energyPct * 0.25);
}

export type MoodLabel = 'ecstatic' | 'happy' | 'okay' | 'sad' | 'miserable';

export function moodLabelOf(mood: number): MoodLabel {
  if (mood >= 85) return 'ecstatic';
  if (mood >= 65) return 'happy';
  if (mood >= 40) return 'okay';
  if (mood >= 20) return 'sad';
  return 'miserable';
}

export function successChance(power: number, difficulty: number, mood: number) {
  const raw = 0.6 + (power / Math.max(1, difficulty) - 1) * 0.7 + (mood - 50) / 400;
  return Math.min(0.97, Math.max(0.25, raw));
}

export function formatDuration(totalSec: number, t: (k: string) => string) {
  const s = Math.max(0, Math.ceil(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return m > 0 ? `${h}${t('unit_h')} ${m}${t('unit_m')}` : `${h}${t('unit_h')}`;
  if (m > 0) return sec > 0 ? `${m}${t('unit_m')} ${sec}${t('unit_s')}` : `${m}${t('unit_m')}`;
  return `${sec}${t('unit_s')}`;
}

export function fmt(n: number) {
  return Math.floor(n).toLocaleString('en-US').replace(/,/g, ' ');
}

export const RARITY_COLORS: Record<string, { bg: string; text: string }> = {
  COMMON: { bg: 'rgba(59, 232, 160, 0.14)', text: '#3BE8A0' },
  UNCOMMON: { bg: 'rgba(61, 184, 255, 0.14)', text: '#3DB8FF' },
  RARE: { bg: 'rgba(124, 92, 255, 0.2)', text: '#B7A4FF' },
  EPIC: { bg: 'rgba(255, 79, 216, 0.16)', text: '#FF7FE3' },
  LEGENDARY: { bg: 'rgba(255, 197, 61, 0.16)', text: '#FFC53D' },
  MYTHIC: { bg: 'rgba(255, 138, 61, 0.16)', text: '#FF9F5A' },
  LIMITED_EDITION: { bg: 'rgba(255, 90, 110, 0.16)', text: '#FF7A8A' },
};
