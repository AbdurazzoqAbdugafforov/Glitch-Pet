import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, BatteryCharging, Bot, Check, ChevronRight, Compass, Flame, Gauge, Hand, Lock, PlayCircle, Rocket, Zap } from 'lucide-react';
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
import { type AdPlacement, useRewardedAd } from '../lib/useRewardedAd';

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
  const [boostsOpen, setBoostsOpen] = useState(false);
  const [pendingTaps, setPendingTaps] = useState(0);
  const [inFlightTaps, setInFlightTaps] = useState(0);
  const pendingTapsRef = useRef(0);
  const flushTimerRef = useRef<number | null>(null);
  const flushPromiseRef = useRef<Promise<void> | null>(null);
  const petIdRef = useRef<string | undefined>(pet?.id);
  const queryClient = useQueryClient();
  const { adBusy, watch } = useRewardedAd({ t, notify, fail, onRefresh });
  const now = useNow(1000) + (profile.clockSkewMs ?? 0);

  /**
   * Writes the tap result straight into the cached profile, so the pet's energy and
   * SPARK come from the server's answer in the same render that drops the batch from
   * the optimistic counters. Waiting for a refetch instead left a gap in which the
   * energy bar jumped back up and SPARK dropped, then corrected itself.
   */
  const applyTapResult = useCallback(
    (res: any) => {
      queryClient.setQueryData(['profile'], (old: any) => {
        if (!old || !res?.pet) return old;
        const pets = (old.pets ?? []).map((p: any) => (p.id === res.pet.id ? { ...p, ...res.pet } : p));
        const w = res.wallets;
        return {
          ...old,
          pets,
          activePet: old.activePet?.id === res.pet.id ? { ...old.activePet, ...res.pet } : old.activePet,
          wallets: w
            ? {
                ...old.wallets,
                SPARK: w.SPARK?.available ?? old.wallets?.SPARK,
                SPARK_RESERVED: w.SPARK?.reserved ?? old.wallets?.SPARK_RESERVED,
                DNA: w.DNA?.available ?? old.wallets?.DNA,
                GIFT_CREDITS: w.GIFT_CREDITS?.available ?? old.wallets?.GIFT_CREDITS,
                GIFT_CREDITS_RESERVED: w.GIFT_CREDITS?.reserved ?? old.wallets?.GIFT_CREDITS_RESERVED,
              }
            : old.wallets,
        };
      });
    },
    [queryClient],
  );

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
    if (flushPromiseRef.current) {
      await flushPromiseRef.current;
      return;
    }
    const count = pendingTapsRef.current;
    const targetPetId = petIdRef.current;
    if (count <= 0 || !targetPetId) return;

    const batch = Math.min(50, count);
    pendingTapsRef.current -= batch;
    setPendingTaps(pendingTapsRef.current);
    setInFlightTaps((n) => n + batch);

    const run = (async () => {
      try {
        const res = await apiRequest(`/v1/pets/${targetPetId}/tap`, {
          method: 'POST',
          body: JSON.stringify({ taps: batch }),
        });
        // A profile refetch that started before this batch was saved would bring back
        // the old energy and SPARK: cancel it, then apply the server's answer.
        await queryClient.cancelQueries({ queryKey: ['profile'] });
        applyTapResult(res);
        setInFlightTaps((n) => Math.max(0, n - batch));
        if (res?.leveledUp) {
          notify(`${res.pet.nickname}: ${t('lvl')} ${res.pet.level}!`);
        }
      } catch (err) {
        pendingTapsRef.current = 0;
        setPendingTaps(0);
        setInFlightTaps((n) => Math.max(0, n - batch));
        fail(err);
        onRefresh();
      } finally {
        flushPromiseRef.current = null;
        if (pendingTapsRef.current > 0) {
          flushTimerRef.current = window.setTimeout(() => void flushTaps(), 200);
        } else {
          // Tapping has stopped: sync missions, achievements and the rest once.
          onRefresh();
        }
      }
    })();

    flushPromiseRef.current = run;
    await run;
  }, [applyTapResult, fail, notify, onRefresh, queryClient, t]);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      if (pendingTapsRef.current > 0) void flushTaps();
    };
  }, [flushTaps]);

  const needs = useMemo(() => (pet ? projectNeeds(pet, now) : { hunger: 100, joy: 100, energy: 0, maxEnergy: 100 }), [pet, now]);
  if (!pet) return null;

  const boosts = profile.boosts;
  const league = getLeague(pet.level);
  const nextLeague = getNextLeague(pet.level);
  const maxEnergy = pet.maxEnergy ?? boosts?.energyLimit?.maxEnergy ?? 100;
  const turboUntilMs = boosts?.daily?.turboUntilMs ?? 0;
  const turboLeftSec = Math.max(0, Math.ceil((turboUntilMs - now) / 1000));
  const turboActive = turboLeftSec > 0;
  const turboMult = boosts?.daily?.turboMultiplier ?? 3;
  const baseTapPower = pet.tapPower ?? league.tapPower;
  const effectiveTapPower = turboActive ? baseTapPower * turboMult : baseTapPower;

  const queuedTaps = pendingTaps + inFlightTaps;
  const liveEnergy = turboActive ? needs.energy : Math.max(0, needs.energy - queuedTaps);
  const energyPct = Math.min(100, Math.max(0, (liveEnergy / Math.max(1, maxEnergy)) * 100));
  const liveSpark = (profile.wallets?.SPARK ?? 0) + queuedTaps * effectiveTapPower;
  const liveXp = pet.xp + queuedTaps;
  const autoTapPending = boosts?.autoTap?.pendingSpark ?? 0;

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
    if (!turboActive && Math.floor(liveEnergy) < 1) {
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
    float(turboActive ? `+${effectiveTapPower} 🔥` : `+${effectiveTapPower}`, x, y);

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

  const adsLeft = profile.ads?.left ?? {};
  const energyGain = profile.ads?.energyGain ?? 50;
  const speedupTime = formatDuration(profile.ads?.speedupSec ?? 1800, t);

  /** Taps still in the queue spend energy, so save them before the server adds any. */
  const watchFor = async (placement: AdPlacement, targetId: string | undefined, doneText: string) => {
    if (pendingTapsRef.current > 0) await flushTaps();
    if (!(await watch(placement, targetId))) return false;
    notify(doneText);
    return true;
  };

  const doubleSpark = async () => {
    const expId = result?.expedition?.id;
    if (!expId) return;
    const got = await watch('expedition_double', expId);
    if (!got) return;
    notify(`${t('ad_thanks')} (+${fmt(got.rewardSpark ?? 0)} SPARK)`);
    setResult((cur: any) =>
      cur?.expedition?.id === expId
        ? { ...cur, expedition: { ...cur.expedition, result: { ...cur.expedition.result, sparkDoubled: true } } }
        : cur,
    );
  };

  // With the free daily boosters used up, one more of each is available for an ad.
  const adFullEnergy = !!boosts && boosts.daily.fullEnergyRemaining <= 0 && (adsLeft.booster_full_energy ?? 0) > 0;
  const adTurbo = !!boosts && boosts.daily.turboRemaining <= 0 && (adsLeft.booster_turbo ?? 0) > 0;
  const showEnergyAd =
    !isAway && !turboActive && (energyPct < 35 || liveEnergy < 20) && (adsLeft.energy ?? 0) > 0;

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
          <span className={`num text-[13px] ${turboActive ? 'text-candy-orange' : 'text-gold-light'}`}>
            +{effectiveTapPower} {t('per_tap')}
          </span>
          {turboActive && (
            <span className="inline-flex items-center gap-1 rounded-full bg-candy-orange/20 px-2 py-0.5 text-[11px] font-black text-candy-orange ring-1 ring-candy-orange/40">
              <Flame className="h-3 w-3" aria-hidden="true" /> {t('boost_turbo_active')} · {turboLeftSec}{t('unit_s')}
            </span>
          )}
        </div>

        {/* 3D Notcoin Gold Medallion */}
        <div className="relative mt-6">
          <Reactor
            size={292}
            charge={isAway ? progress : energyPct}
            tone={liveEnergy < 1 && !turboActive && !isAway ? 'red' : 'gold'}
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

        {isAway && (adsLeft.expedition_speedup ?? 0) > 0 && (
          <button
            type="button"
            disabled={adBusy || !!busy}
            onClick={() => void watchFor('expedition_speedup', exp.id, t('ad_speedup_done').replace('{time}', speedupTime))}
            className="btn mt-5 w-full border border-gold/40 bg-gold/15 py-3 text-sm text-gold-light"
          >
            <PlayCircle className="h-5 w-5" aria-hidden="true" />
            {adBusy ? t('ad_loading') : t('ad_speedup').replace('{time}', speedupTime)}
          </button>
        )}

        {isBack && (
          <div className="mt-4 w-full space-y-2 text-center">
            <div className="text-base font-extrabold text-gold-light">{t('back_title').replace('{pet}', pet.nickname)}</div>
            <button type="button" disabled={!!busy} onClick={claim} className="btn btn-gold w-full py-4 text-[15px]">
              {t('collect')}
            </button>
          </div>
        )}

        {/* Notcoin Signature Energy, Boost Button & XP Bar */}
        <div className="mt-6 w-full space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5">
              <Zap className={`h-5 w-5 ${energyPct < 15 && !turboActive ? 'fill-candy-red text-candy-red' : 'fill-gold text-gold'}`} aria-hidden="true" />
              <span className="num text-[18px] leading-none text-white">{Math.floor(liveEnergy)}</span>
              <span className="text-xs font-semibold text-ink-soft">/ {maxEnergy}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                haptic('light');
                setBoostsOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-gold/40 bg-gold/15 px-3.5 py-1.5 text-xs font-extrabold text-gold-light backdrop-blur-md transition active:scale-95"
            >
              <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
              {t('boosts_btn')}
            </button>
          </div>
          <ProgressBar value={energyPct} color={energyPct < 15 && !turboActive ? '#FF453A' : undefined} height={8} />
          <div className="flex items-center justify-between px-0.5 text-[11px] font-semibold tabular-nums text-ink-soft">
            <span>
              XP <span className="font-bold text-white">{Math.min(liveXp, pet.xpRequired)}</span> / {pet.xpRequired}
            </span>
            <span>+{Math.round(pet.energyRegenPerHour ?? 6)}{t('boost_per_hour')}</span>
          </div>
          <ProgressBar value={(liveXp / Math.max(1, pet.xpRequired)) * 100} color="rgba(255,255,255,0.45)" height={3} />
          {showEnergyAd && (
            <button
              type="button"
              disabled={adBusy || !!busy}
              onClick={() => void watchFor('energy', pet.id, t('ad_energy_done').replace('{n}', String(energyGain)))}
              className="btn w-full border border-gold/40 bg-gold/15 py-3 text-sm text-gold-light"
            >
              <PlayCircle className="h-5 w-5" aria-hidden="true" />
              {adBusy ? t('ad_loading') : t('ad_energy').replace('{n}', String(energyGain))}
            </button>
          )}
        </div>
      </section>

      {/* Auto-Tap Bot Claim Banner */}
      {autoTapPending >= 1 && (
        <div className="card flex items-center gap-3 border-gold/30 bg-gold/[0.08] p-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/20 text-gold-light ring-1 ring-gold/35">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold leading-tight text-white">{t('boost_autotap_ready')}</div>
            <div className="mt-0.5 flex items-center gap-1 text-xs font-bold text-gold-light">
              <SparkIcon size={13} /> +{fmt(autoTapPending)} SPARK
            </div>
          </div>
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              act('autotap', '/v1/boosts/autotap/claim', undefined, (res) =>
                notify(`+${fmt(res.sparkEarned)} SPARK`),
              )
            }
            className="btn btn-gold px-4 py-2 text-xs"
          >
            {t('collect')}
          </button>
        </div>
      )}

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

      {/* Boosts & Upgrades Sheet (Kuchaytirish) */}
      <Sheet open={boostsOpen} onClose={() => setBoostsOpen(false)} title={t('boosts_title')}>
        {boosts && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-gold/25 bg-gold/[0.06] px-4 py-3">
              <span className="text-xs font-bold uppercase tracking-wide text-ink-soft">SPARK</span>
              <span className="num flex items-center gap-1.5 text-lg text-white">
                <SparkIcon size={20} /> {fmt(liveSpark)}
              </span>
            </div>

            {/* Free Daily Boosters */}
            <div className="space-y-2">
              <h3 className="px-1 font-display text-sm font-extrabold tracking-tight text-white">
                {t('boosts_free_daily')}
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={
                    !!busy ||
                    adBusy ||
                    liveEnergy >= maxEnergy ||
                    (adFullEnergy ? isAway : boosts.daily.fullEnergyRemaining <= 0)
                  }
                  onClick={async () => {
                    if (adFullEnergy) {
                      if (await watchFor('booster_full_energy', pet.id, t('boost_activated'))) setBoostsOpen(false);
                      return;
                    }
                    void act(
                      'daily:fullEnergy',
                      '/v1/boosts/daily',
                      { booster: 'fullEnergy', petId: pet.id },
                      () => {
                        notify(t('boost_activated'));
                        setBoostsOpen(false);
                      },
                    );
                  }}
                  className="card flex cursor-pointer flex-col items-start gap-1.5 p-3.5 text-left transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold/20 text-gold-light">
                      <Zap className="h-5 w-5 fill-current" aria-hidden="true" />
                    </span>
                    {adFullEnergy ? (
                      <span className="chip bg-gold/20 text-[11px] text-gold-light">
                        <PlayCircle className="h-3 w-3" aria-hidden="true" />+1
                      </span>
                    ) : (
                      <span className="chip bg-white/[0.08] text-[11px] text-white">
                        {boosts.daily.fullEnergyRemaining}/{boosts.daily.fullEnergyLimit}
                      </span>
                    )}
                  </div>
                  <div className="text-[14px] font-bold leading-tight text-white">{t('boost_full_energy')}</div>
                  <div className="text-[11px] font-medium leading-snug text-ink-soft">{adFullEnergy ? t('ad_extra_booster') : t('boost_full_energy_desc')}</div>
                </button>

                <button
                  type="button"
                  disabled={!!busy || adBusy || turboActive || (!adTurbo && boosts.daily.turboRemaining <= 0)}
                  onClick={async () => {
                    if (adTurbo) {
                      if (await watchFor('booster_turbo', undefined, `${t('boost_turbo_active')}!`)) setBoostsOpen(false);
                      return;
                    }
                    void act(
                      'daily:turbo',
                      '/v1/boosts/daily',
                      { booster: 'turbo', petId: pet.id },
                      () => {
                        notify(`${t('boost_turbo_active')}!`);
                        setBoostsOpen(false);
                      },
                    );
                  }}
                  className="card flex cursor-pointer flex-col items-start gap-1.5 p-3.5 text-left transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-candy-orange/20 text-candy-orange">
                      <Flame className="h-5 w-5" aria-hidden="true" />
                    </span>
                    {adTurbo ? (
                      <span className="chip bg-gold/20 text-[11px] text-gold-light">
                        <PlayCircle className="h-3 w-3" aria-hidden="true" />+1
                      </span>
                    ) : (
                      <span className="chip bg-white/[0.08] text-[11px] text-white">
                        {boosts.daily.turboRemaining}/{boosts.daily.turboLimit}
                      </span>
                    )}
                  </div>
                  <div className="text-[14px] font-bold leading-tight text-white">{t('boost_turbo')}</div>
                  <div className="text-[11px] font-medium leading-snug text-ink-soft">{adTurbo ? t('ad_extra_booster') : t('boost_turbo_desc')}</div>
                </button>
              </div>
            </div>

            {/* Permanent Upgrades */}
            <div className="space-y-2">
              <h3 className="px-1 font-display text-sm font-extrabold tracking-tight text-white">
                {t('boosts_upgrades')}
              </h3>
              <div className="card divide-y divide-white/[0.07] overflow-hidden">
                {[
                  {
                    key: 'multitap',
                    icon: Hand,
                    title: t('boost_multitap'),
                    desc: t('boost_multitap_desc'),
                    level: boosts.multitap.level,
                    maxLevel: boosts.multitap.maxLevel,
                    stat: `+${baseTapPower} ${t('per_tap')}`,
                    nextCost: boosts.multitap.nextCost,
                  },
                  {
                    key: 'energyLimit',
                    icon: BatteryCharging,
                    title: t('boost_energy_limit'),
                    desc: t('boost_energy_limit_desc'),
                    level: boosts.energyLimit.level,
                    maxLevel: boosts.energyLimit.maxLevel,
                    stat: `${boosts.energyLimit.maxEnergy} ${t('boost_energy_unit')}`,
                    nextCost: boosts.energyLimit.nextCost,
                  },
                  {
                    key: 'rechargeSpeed',
                    icon: Gauge,
                    title: t('boost_recharge_speed'),
                    desc: t('boost_recharge_speed_desc'),
                    level: boosts.rechargeSpeed.level,
                    maxLevel: boosts.rechargeSpeed.maxLevel,
                    stat: `+${boosts.rechargeSpeed.regenPerHour}${t('boost_per_hour')}`,
                    nextCost: boosts.rechargeSpeed.nextCost,
                  },
                  {
                    key: 'autoTap',
                    icon: Bot,
                    title: t('boost_auto_tap'),
                    desc: t('boost_auto_tap_desc'),
                    level: boosts.autoTap.level,
                    maxLevel: boosts.autoTap.maxLevel,
                    stat:
                      boosts.autoTap.level > 0
                        ? `${fmt(boosts.autoTap.ratePerHour)} SPARK${t('boost_per_hour')}`
                        : `0 SPARK${t('boost_per_hour')}`,
                    nextCost: boosts.autoTap.nextCost,
                  },
                ].map((item) => {
                  const isMax = item.nextCost === null;
                  const canAfford = !isMax && liveSpark >= item.nextCost;
                  return (
                    <div key={item.key} className="flex items-center gap-3 p-3.5">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold-light ring-1 ring-gold/25">
                        <item.icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[14px] font-bold leading-tight text-white">{item.title}</span>
                          <span className="chip bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-ink-soft">
                            {t('lvl')} {item.level}/{item.maxLevel}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium leading-snug text-ink-soft">{item.desc}</div>
                        <div className="mt-1 text-[11px] font-bold text-gold-light">{item.stat}</div>
                      </div>
                      {isMax ? (
                        <span className="chip bg-gold/20 px-3 py-1.5 text-xs font-extrabold text-gold-light">
                          {t('boost_max')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!!busy || !canAfford}
                          onClick={() =>
                            act('boost:' + item.key, '/v1/boosts/upgrade', { boost: item.key }, () =>
                              notify(`${item.title} — ${t('boost_upgraded')}`),
                            )
                          }
                          className="btn btn-gold shrink-0 px-3 py-2 text-xs"
                        >
                          <SparkIcon size={13} /> {fmt(item.nextCost)}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Sheet>

      <ExpeditionResult
        result={result}
        onClose={() => setResult(null)}
        t={t}
        onDouble={(adsLeft.expedition_double ?? 0) > 0 ? doubleSpark : undefined}
        doubleBusy={adBusy}
      />
    </div>
  );
};
