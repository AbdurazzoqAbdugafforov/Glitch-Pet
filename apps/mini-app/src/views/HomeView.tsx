import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, Check, ChevronRight, Compass, Lock, Zap } from 'lucide-react';
import type { ViewProps } from '../App';
import { EggArt } from '../components/EggArt';
import { ExpeditionResult } from '../components/ExpeditionResult';
import { PetAvatar } from '../components/PetAvatar';
import {
  LEAGUES_LIST,
  LeagueBadge,
  LocationArt,
  ProgressBar,
  Reactor,
  Sheet,
  SparkIcon,
  getLeague,
  getNextLeague,
  haptic,
  useNow,
} from '../components/ui';
import { apiRequest } from '../lib/api';
import { fmt, formatDuration, projectNeeds } from '../lib/game';

interface Floater {
  id: number;
  text: string;
  x: number;
  y: number;
}

export const HomeView: React.FC<ViewProps> = ({ profile, onRefresh, t, notify, fail, goTo }) => {
  const pets: any[] = profile.pets ?? [];
  const [selectedId, setSelectedId] = useState<string>(profile.activePet?.id ?? pets[0]?.id);
  const pet = pets.find((p) => p.id === selectedId) ?? pets[0];
  const [busy, setBusy] = useState<string | null>(null);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [result, setResult] = useState<any>(null);
  const [leaguesOpen, setLeaguesOpen] = useState(false);
  const [pendingTaps, setPendingTaps] = useState(0);
  const pendingTapsRef = useRef(0);
  const flushTimerRef = useRef<number | null>(null);
  const flushingRef = useRef(false);
  const petIdRef = useRef<string | undefined>(pet?.id);
  const now = useNow(1000) + (profile.clockSkewMs ?? 0);

  useEffect(() => {
    petIdRef.current = pet?.id;
  }, [pet?.id]);

  useEffect(() => {
    if (!pets.some((p) => p.id === selectedId) && pets[0]) setSelectedId(pets[0].id);
  }, [pets, selectedId]);

  const flushTaps = useCallback(async () => {
    if (flushTimerRef.current) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (flushingRef.current) return;
    const count = pendingTapsRef.current;
    const targetPetId = petIdRef.current;
    if (count <= 0 || !targetPetId) return;

    flushingRef.current = true;
    const batch = Math.min(50, count);
    pendingTapsRef.current -= batch;
    try {
      const res = await apiRequest(`/v1/pets/${targetPetId}/tap`, {
        method: 'POST',
        body: JSON.stringify({ taps: batch }),
      });
      if (res?.leveledUp) {
        notify(`${res.pet.nickname}: ${t('lvl')} ${res.pet.level}!`);
      }
      setPendingTaps(pendingTapsRef.current);
      onRefresh();
    } catch (err) {
      pendingTapsRef.current = 0;
      setPendingTaps(0);
      fail(err);
      onRefresh();
    } finally {
      flushingRef.current = false;
      if (pendingTapsRef.current > 0) {
        flushTimerRef.current = window.setTimeout(() => void flushTaps(), 200);
      }
    }
  }, [fail, notify, onRefresh, t]);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      if (pendingTapsRef.current > 0) void flushTaps();
    };
  }, [flushTaps]);

  const needs = useMemo(() => (pet ? projectNeeds(pet, now) : { hunger: 100, joy: 100, energy: 0 }), [pet, now]);
  if (!pet) return null;

  const league = getLeague(pet.level);
  const nextLeague = getNextLeague(pet.level);
  const tapPower = pet.tapPower ?? league.tapPower;

  const liveEnergy = Math.max(0, needs.energy - pendingTaps);
  const liveSpark = (profile.wallets?.SPARK ?? 0) + pendingTaps * tapPower;
  const liveXp = pet.xp + pendingTaps;

  const exp = pet.expedition;
  const awayLeft = exp ? Math.max(0, Math.ceil((exp.endsAtMs - now) / 1000)) : 0;
  const isAway = !!exp && awayLeft > 0;
  const isBack = !!exp && awayLeft === 0;

  const float = (text: string, x = 35 + Math.random() * 30, y = 35) => {
    const id = Date.now() + Math.random();
    setFloaters((f) => [...f.slice(-8), { id, text, x, y }]);
    window.setTimeout(() => setFloaters((f) => f.filter((item) => item.id !== id)), 850);
  };

  const act = async (key: string, path: string, body?: unknown, onOk?: (res: any) => void) => {
    if (pendingTapsRef.current > 0) await flushTaps();
    setBusy(key);
    haptic('medium');
    try {
      const res = await apiRequest(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      onOk?.(res);
      if (res?.leveledUp) notify(`${pet.nickname}: ${t('lvl')} ${res.pet.level}!`);
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const tapCoin = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (isAway) return;
    if (Math.floor(liveEnergy) < 1) {
      haptic('error');
      notify(t('arena_tired'), 'error');
      return;
    }
    haptic('light');
    let x = 38 + Math.random() * 24;
    let y = 34;
    if (e) {
      const rect = e.currentTarget.getBoundingClientRect();
      x = Math.min(82, Math.max(18, ((e.clientX - rect.left) / rect.width) * 100));
      y = Math.min(68, Math.max(18, ((e.clientY - rect.top) / rect.height) * 100));
    }
    float(`+${tapPower}`, x, y);

    pendingTapsRef.current += 1;
    setPendingTaps(pendingTapsRef.current);

    if (pendingTapsRef.current >= 20) {
      void flushTaps();
    } else {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = window.setTimeout(() => void flushTaps(), 420);
    }
  };

  const switchPet = async (id: string) => {
    if (id === pet.id) return;
    if (pendingTapsRef.current > 0) await flushTaps();
    setSelectedId(id);
  };

  const claim = () =>
    act('claim', `/v1/expeditions/${exp.id}/claim`, undefined, (res) => {
      setResult(res);
      haptic('success');
    });

  const checkIn = profile.dailyCheckIn;
  const progress = exp ? Math.min(100, ((now - exp.startedAtMs) / (exp.endsAtMs - exp.startedAtMs)) * 100) : 0;

  const leagueProgressPct = nextLeague
    ? Math.min(100, Math.max(0, ((pet.level - league.minLevel) / Math.max(1, nextLeague.minLevel - league.minLevel)) * 100))
    : 100;

  return (
    <div className="space-y-5">
      {/* Multi-pet switcher pills */}
      {pets.length > 1 && (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {pets.map((p) => {
            const sel = p.id === pet.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => void switchPet(p.id)}
                className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-[13px] font-bold transition ${
                  sel
                    ? 'border-gold/60 bg-gold text-[#161000]'
                    : 'border-white/[0.08] bg-white/[0.06] text-ink-soft backdrop-blur-md'
                }`}
              >
                <PetAvatar speciesSlug={p.speciesSlug} skin={p.activeSkin} stage={p.evolutionStage} size={28} animate={false} />
                {p.nickname}
                {p.status === 'AWAY' && <span className="h-1.5 w-1.5 rounded-full bg-candy-blue" />}
                {p.status === 'RETURNED' && <span className="h-1.5 w-1.5 rounded-full bg-candy-green" />}
              </button>
            );
          })}
        </div>
      )}

      {/* Notcoin Hero: Giant Gold Balance + League Badge + 3D Interactive Gold Medallion */}
      <section className="relative flex flex-col items-center pt-1">
        <div className="flex items-center gap-2.5">
          <SparkIcon size={40} className="drop-shadow-[0_4px_14px_rgba(255,184,0,0.45)]" />
          <span className="num text-[48px] leading-none text-white">{fmt(liveSpark)}</span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
          <LeagueBadge level={pet.level} label={t(`league_${league.id}`)} onClick={() => setLeaguesOpen(true)} />
          <span className="text-[13px] font-bold text-white">{pet.nickname}</span>
          <span className="h-1 w-1 rounded-full bg-white/25" />
          <span className="text-[13px] font-semibold text-ink-soft">
            {t('lvl')} {pet.level}
          </span>
          <span className="h-1 w-1 rounded-full bg-white/25" />
          <span className="num text-[13px] text-gold-light">
            +{tapPower} {t('per_tap')}
          </span>
        </div>

        {/* 3D Notcoin Gold Medallion */}
        <div className="relative mt-6">
          <Reactor
            size={292}
            charge={isAway ? progress : liveEnergy}
            tone={liveEnergy < 1 && !isAway ? 'red' : 'gold'}
            interactive={!isAway}
            onTap={!isAway ? tapCoin : undefined}
          >
            {isAway ? (
              <div className="flex flex-col items-center">
                <div className="h-[96px] w-[96px] overflow-hidden rounded-full ring-2 ring-gold/40">
                  <LocationArt id={exp.locationId} />
                </div>
                <div className="num mt-3 text-[24px] text-gold-light">{formatDuration(awayLeft, t)}</div>
                <div className="mt-0.5 max-w-[160px] text-center text-xs font-semibold text-ink-soft">
                  {t('away_title').replace('{pet}', pet.nickname)}
                </div>
              </div>
            ) : (
              <div className="pointer-events-none flex items-center justify-center">
                <PetAvatar
                  speciesSlug={pet.speciesSlug}
                  skin={pet.activeSkin}
                  stage={pet.evolutionStage}
                  sleeping={pet.sleeping}
                  size={180}
                />
              </div>
            )}
          </Reactor>

          <AnimatePresence>
            {floaters.map((f) => (
              <motion.span
                key={f.id}
                initial={{ opacity: 1, y: 0, scale: 0.85 }}
                animate={{ opacity: 0, y: -95, scale: 1.25 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.85, ease: 'easeOut' }}
                className="num pointer-events-none absolute z-20 text-2xl font-black text-gold-light drop-shadow-[0_2px_10px_rgba(255,184,0,0.8)]"
                style={{ left: `${f.x}%`, top: `${f.y}%`, transform: 'translate(-50%, -50%)' }}
              >
                {f.text}
              </motion.span>
            ))}
          </AnimatePresence>
        </div>

        {isBack && (
          <div className="mt-4 w-full space-y-2 text-center">
            <div className="text-base font-extrabold text-gold-light">{t('back_title').replace('{pet}', pet.nickname)}</div>
            <button type="button" disabled={!!busy} onClick={claim} className="btn btn-gold w-full py-4 text-[15px]">
              {t('collect')}
            </button>
          </div>
        )}

        {/* Notcoin Signature Energy & XP Bar */}
        <div className="mt-6 w-full space-y-2">
          <div className="flex items-end justify-between px-0.5">
            <div className="flex items-center gap-1.5">
              <Zap className={`h-5 w-5 ${liveEnergy < 15 ? 'fill-candy-red text-candy-red' : 'fill-gold text-gold'}`} aria-hidden="true" />
              <span className="num text-[18px] leading-none text-white">{Math.round(liveEnergy)}</span>
              <span className="text-xs font-semibold text-ink-soft">/ 100</span>
            </div>
            <div className="text-xs font-semibold tabular-nums text-ink-soft">
              XP <span className="font-bold text-white">{Math.min(liveXp, pet.xpRequired)}</span> / {pet.xpRequired}
            </div>
          </div>
          <ProgressBar value={liveEnergy} color={liveEnergy < 15 ? '#FF453A' : undefined} height={8} />
          <ProgressBar value={(liveXp / Math.max(1, pet.xpRequired)) * 100} color="rgba(255,255,255,0.45)" height={3} />
        </div>
      </section>

      {/* Explore banner */}
      {!exp && (
        <button
          type="button"
          onClick={() => goTo('adventure')}
          className="card flex w-full cursor-pointer items-center gap-3 p-3.5 text-left transition active:scale-[0.99]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold-light ring-1 ring-gold/30">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold leading-tight text-white">{t('cta_explore_title')}</div>
            <div className="mt-0.5 text-xs font-medium text-ink-soft">{t('cta_explore_desc').replace('{pet}', pet.nickname)}</div>
          </div>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#161000]"
            style={{ background: 'linear-gradient(180deg, #FFE270 0%, #FFB800 100%)' }}
          >
            <ChevronRight className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </span>
        </button>
      )}

      {/* Daily check-in */}
      {checkIn && (
        <section className="card p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-[15px] font-bold leading-tight text-white">{t('checkin_title')}</div>
              <div className="mt-0.5 text-xs font-medium text-ink-soft">{t('checkin_desc')}</div>
            </div>
            <button
              type="button"
              disabled={!!busy || checkIn.claimedToday}
              onClick={() =>
                act('checkin', '/v1/game/checkin/claim', undefined, (res) =>
                  notify(`+${fmt(res.reward.spark)} SPARK, +${res.reward.dna} DNA`),
                )
              }
              className="btn btn-gold px-4 py-2.5 text-xs"
            >
              {checkIn.claimedToday ? <Check className="h-4 w-4" /> : t('claim')}
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {checkIn.rewards.map((r: any) => {
              const done = r.day <= checkIn.currentDay;
              const next = r.day === checkIn.nextDay && !checkIn.claimedToday;
              return (
                <div
                  key={r.day}
                  className={`flex flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-bold ${
                    done
                      ? 'bg-gold text-[#161000]'
                      : next
                        ? 'border border-gold/70 bg-gold/15 text-gold-light'
                        : 'border border-white/[0.06] bg-white/[0.04] text-ink-faint'
                  }`}
                >
                  {r.eggTier ? (
                    <EggArt tier={r.eggTier} size={20} />
                  ) : done ? (
                    <Check className="h-4 w-4" strokeWidth={2.8} />
                  ) : (
                    <SparkIcon size={17} className={next ? '' : 'opacity-45'} />
                  )}
                  {r.day}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Leagues Progression Sheet (Bronze -> Silver -> Gold -> Platinum -> Diamond -> Legend) */}
      <Sheet open={leaguesOpen} onClose={() => setLeaguesOpen(false)} title={t('leagues_title')}>
        <div className="space-y-4">
          <div className="card border-gold/25 bg-gold/[0.06] p-4 text-center">
            <div
              className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.08] ring-1 ring-white/15"
              style={{ color: league.color }}
            >
              <Award className="h-8 w-8" aria-hidden="true" />
            </div>
            <div className="mt-2 font-display text-xl font-extrabold" style={{ color: league.color }}>
              {t(`league_${league.id}`)}
            </div>
            <div className="mt-0.5 text-xs font-semibold text-ink-soft">
              {nextLeague
                ? t('leagues_next')
                    .replace('{name}', t(`league_${nextLeague.id}`))
                    .replace('{lvl}', String(nextLeague.minLevel))
                : t('leagues_max')}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <ProgressBar value={leagueProgressPct} height={7} className="flex-1" />
              <span className="num text-xs text-white">
                {t('lvl')} {pet.level}
                {nextLeague ? `/${nextLeague.minLevel}` : ''}
              </span>
            </div>
          </div>

          <div className="card divide-y divide-white/[0.07] overflow-hidden">
            {LEAGUES_LIST.map((tier) => {
              const unlocked = pet.level >= tier.minLevel;
              const isCurrent = tier.id === league.id;
              return (
                <div
                  key={tier.id}
                  className={`flex items-center gap-3 p-3.5 ${isCurrent ? 'bg-gold/[0.08]' : unlocked ? '' : 'opacity-60'}`}
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/[0.07] ring-1 ring-white/10"
                    style={{ color: tier.color }}
                  >
                    <Award className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-[15px] font-bold" style={{ color: tier.color }}>
                        {t(`league_${tier.id}`)}
                      </span>
                      <span className="chip bg-white/[0.07] px-2 py-0.5 text-[10px] text-ink-soft">
                        {t('lvl')} {tier.minLevel}+
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-gold-light">
                      <SparkIcon size={13} /> +{tier.tapPower} {t('per_tap')}
                    </div>
                  </div>
                  {isCurrent ? (
                    <span className="chip bg-gold text-[#161000]">{t('you')}</span>
                  ) : unlocked ? (
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold/20 text-gold-light">
                      <Check className="h-4 w-4" strokeWidth={2.6} />
                    </span>
                  ) : (
                    <Lock className="h-4 w-4 text-ink-faint" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </Sheet>

      <ExpeditionResult result={result} onClose={() => setResult(null)} t={t} />
    </div>
  );
};
