import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Compass, Flame, Lock, Medal, PlayCircle, RefreshCw, Shield, Swords, Trophy, Zap } from 'lucide-react';
import type { ViewProps } from '../App';
import { ExpeditionResult } from '../components/ExpeditionResult';
import { PetAvatar } from '../components/PetAvatar';
import {
  DnaIcon,
  EmptyState,
  LocationArt,
  ProgressBar,
  Segmented,
  Sheet,
  SparkIcon,
  haptic,
  useNow,
} from '../components/ui';
import { apiRequest } from '../lib/api';
import { useRewardedAd } from '../lib/useRewardedAd';
import { fmt, formatDuration, moodLabelOf, moodOf, projectNeeds, successChance } from '../lib/game';

export const AdventureView: React.FC<ViewProps> = (props) => {
  const { t } = props;
  const [mode, setMode] = useState<'explore' | 'arena'>('explore');
  return (
    <div className="space-y-4">
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'explore', label: <><Compass className="h-4 w-4" aria-hidden="true" />{t('tab_explore')}</> },
          { value: 'arena', label: <><Swords className="h-4 w-4" aria-hidden="true" />{t('tab_arena')}</> },
        ]}
      />
      {mode === 'explore' ? <Expeditions {...props} /> : <Arena {...props} />}
    </div>
  );
};

// ============================================================================
// Expeditions
// ============================================================================

const Expeditions: React.FC<ViewProps> = ({ profile, onRefresh, t, notify, fail }) => {
  const now = useNow(1000) + (profile.clockSkewMs ?? 0);
  const [location, setLocation] = useState<any | null>(null);
  const [petId, setPetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);

  const pets: any[] = profile.pets ?? [];
  const locations: any[] = profile.expeditionLocations ?? [];
  const active = pets.filter((p) => p.expedition).map((p) => ({ pet: p, exp: p.expedition }));
  const homePets = pets.filter((p) => !p.expedition);

  const openLocation = (loc: any) => {
    setLocation(loc);
    const best = homePets
      .filter((p) => p.level >= loc.minLevel)
      .sort((a, b) => b.power - a.power)[0];
    setPetId(best?.id ?? null);
  };

  const send = async () => {
    if (!location || !petId) return;
    setBusy(true);
    try {
      await apiRequest('/v1/expeditions', {
        method: 'POST',
        body: JSON.stringify({ petId, locationId: location.id }),
      });
      haptic('success');
      setLocation(null);
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const claim = async (expId: string) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/v1/expeditions/${expId}/claim`, { method: 'POST' });
      haptic('success');
      setResult(res);
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const { adBusy, watch } = useRewardedAd({ t, notify, fail, onRefresh });
  const adsLeft = profile.ads?.left ?? {};
  const speedupSec = profile.ads?.speedupSec ?? 1800;

  const speedUp = async (expId: string) => {
    if (await watch('expedition_speedup', expId)) {
      notify(t('ad_speedup_done').replace('{time}', formatDuration(speedupSec, t)));
    }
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

  const chosen = pets.find((p) => p.id === petId);
  const chosenNeeds = chosen ? projectNeeds(chosen, now) : null;
  const chosenMood = chosenNeeds ? moodOf(chosenNeeds) : 50;

  return (
    <>
      {active.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 font-display text-base font-extrabold tracking-tight text-white">{t('exp_active')}</h2>
          {active.map(({ pet, exp }) => {
            const left = Math.max(0, Math.ceil((exp.endsAtMs - now) / 1000));
            const progress = Math.min(100, Math.max(0, ((now - exp.startedAtMs) / Math.max(1, exp.endsAtMs - exp.startedAtMs)) * 100));
            return (
              <div key={exp.id} className="card flex items-center gap-3 p-3">
                <PetAvatar speciesSlug={pet.speciesSlug} skin={pet.activeSkin} stage={pet.evolutionStage} mood="happy" size={52} animate={false} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-sm font-bold leading-tight">
                    {pet.nickname} · {t(`loc_${exp.locationId}`)}
                  </div>
                  {left > 0 ? (
                    <>
                      <ProgressBar value={progress} height={7} className="mt-1.5" />
                      <div className="mt-1 text-xs font-bold tabular-nums text-gold-light">{formatDuration(left, t)}</div>
                    </>
                  ) : (
                    <div className="mt-0.5 text-xs font-bold text-gold-light">{t('exp_ready')}</div>
                  )}
                </div>
                {left > 0 && (adsLeft.expedition_speedup ?? 0) > 0 && (
                  <button
                    type="button"
                    disabled={adBusy}
                    onClick={() => speedUp(exp.id)}
                    aria-label={t('ad_speedup').replace('{time}', formatDuration(speedupSec, t))}
                    className="btn shrink-0 border border-gold/40 bg-gold/15 px-3 text-xs text-gold-light"
                  >
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />−{formatDuration(speedupSec, t)}
                  </button>
                )}
                {left === 0 && (
                  <button type="button" disabled={busy} onClick={() => claim(exp.id)} className="btn btn-gold px-3.5 text-sm">
                    {t('collect')}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="px-1 font-display text-base font-extrabold tracking-tight text-white">{t('exp_places')}</h2>
        {locations.map((loc) => {
          const maxLevel = Math.max(1, ...pets.map((p) => p.level));
          const locked = maxLevel < loc.minLevel;
          return (
            <button
              key={loc.id}
              type="button"
              disabled={locked}
              onClick={() => openLocation(loc)}
              className="card block w-full cursor-pointer overflow-hidden p-0 text-left transition active:scale-[0.99] disabled:cursor-not-allowed"
            >
              <div className="relative h-28">
                <LocationArt id={loc.id} />
                <div className="absolute inset-0 bg-gradient-to-t from-[#121214] via-[#121214]/35 to-transparent" />
                <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-end justify-between gap-2">
                  <div className="font-display text-base font-extrabold leading-tight tracking-tight text-white">{t(`loc_${loc.id}`)}</div>
                  <span className="chip shrink-0 border border-white/15 bg-black/55 text-gold-light backdrop-blur-md">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatDuration(loc.durationSec, t)}
                  </span>
                </div>
                {locked && (
                  <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/70 font-display text-[15px] font-bold tracking-tight text-white backdrop-blur-[2px]">
                    <Lock className="h-4 w-4 text-gold-light" /> {t('lvl')} {loc.minLevel}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 px-3.5 py-2.5">
                <span className="chip bg-white/[0.06] text-ink-soft">
                  <Zap className="h-3.5 w-3.5 text-gold" aria-hidden="true" />-{loc.energyCost}
                </span>
                <span className="chip bg-gold/10 text-gold-light">
                  <SparkIcon size={14} />
                  {fmt(loc.sparkRange[0])}–{fmt(loc.sparkRange[1])}
                </span>
                <span className="chip bg-white/[0.06] text-ink">
                  <DnaIcon size={14} />
                  {loc.dnaRange[0]}–{loc.dnaRange[1]}
                </span>
                {loc.giftCoinChance > 0 && (
                  <span className="chip bg-gold/10 text-gold-light">GC {Math.round(loc.giftCoinChance * 100)}%</span>
                )}
                <span className="chip bg-white/[0.06] text-ink-soft">CAP {Math.round(loc.eggChance * 100)}%</span>
              </div>
            </button>
          );
        })}
        <p className="px-2 text-center text-xs font-medium text-ink-faint">{t('exp_hint')}</p>
      </section>

      <Sheet open={!!location} onClose={() => setLocation(null)} title={location ? t(`loc_${location.id}`) : ''}>
        {location && (
          <div className="space-y-4">
            <div className="h-28 overflow-hidden rounded-2xl border border-white/[0.08]">
              <LocationArt id={location.id} />
            </div>
            <p className="text-sm font-medium text-ink-soft">{t(`loc_${location.id}_desc`)}</p>
            <div>
              <div className="mb-2 font-display text-[15px] font-bold tracking-tight">{t('exp_choose_pet')}</div>
              {homePets.length === 0 ? (
                <EmptyState emoji="🧭" text={t('exp_all_busy')} />
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {homePets.map((p) => {
                    const n = projectNeeds(p, now);
                    const tooLow = p.level < location.minLevel;
                    const tired = n.energy < location.energyCost;
                    const sel = p.id === petId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={tooLow}
                        onClick={() => setPetId(p.id)}
                        className={`flex cursor-pointer flex-col items-center rounded-2xl border p-2 transition disabled:opacity-40 ${
                          sel ? 'border-gold bg-gold/10' : 'border-white/[0.08] bg-white/[0.05]'
                        }`}
                      >
                        <PetAvatar speciesSlug={p.speciesSlug} skin={p.activeSkin} stage={p.evolutionStage} mood={moodLabelOf(moodOf(n))} size={56} animate={false} />
                        <div className="w-full truncate text-center text-xs font-bold">{p.nickname}</div>
                        <div className={`flex items-center gap-0.5 text-[11px] font-bold ${tired ? 'text-candy-red' : 'text-gold-light'}`}>
                          <Zap className="h-3 w-3" aria-hidden="true" />
                          {Math.round(n.energy)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {chosen && chosenNeeds && (
              <div className="card space-y-2 p-3.5">
                <div className="flex justify-between text-sm font-bold">
                  <span className="text-ink-soft">{t('exp_chance')}</span>
                  <span className="text-gold-light">{Math.round(successChance(chosen.power, location.difficulty, chosenMood) * 100)}%</span>
                </div>
                <div className="flex justify-between text-sm font-bold">
                  <span className="text-ink-soft">{t('exp_mood_bonus')}</span>
                  <span>×{(0.6 + (0.6 * chosenMood) / 100).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold">
                  <span className="text-ink-soft">{t('exp_duration')}</span>
                  <span>{formatDuration(location.durationSec, t)}</span>
                </div>
                {chosenNeeds.energy < location.energyCost && (
                  <div className="rounded-xl bg-candy-red/15 px-3 py-2 text-xs font-bold text-candy-red">{t('exp_too_tired')}</div>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={busy || !chosen || !chosenNeeds || chosenNeeds.energy < location.energyCost}
              onClick={send}
              className="btn btn-gold w-full py-3.5 text-base"
            >
              <Compass className="h-5 w-5" aria-hidden="true" />
              {t('exp_send')}
            </button>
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
    </>
  );
};

// ============================================================================
// Arena
// ============================================================================

const TIERS = ['TRAINING', 'RANKED', 'BOSS'] as const;
const STANCES = ['BLITZ', 'TACTICAL', 'FORTRESS'] as const;

const Arena: React.FC<ViewProps> = ({ profile, onRefresh, t, fail }) => {
  const now = useNow(5000) + (profile.clockSkewMs ?? 0);
  const [tier, setTier] = useState<(typeof TIERS)[number]>('TRAINING');
  const [stance, setStance] = useState<(typeof STANCES)[number]>('TACTICAL');
  const [busy, setBusy] = useState(false);
  const [battle, setBattle] = useState<any>(null);
  const [step, setStep] = useState(0);
  const [lbCategory, setLbCategory] = useState<'power' | 'battles'>('power');
  const timer = useRef<number | null>(null);

  const lbQuery = useQuery({
    queryKey: ['leaderboard', lbCategory],
    queryFn: () => apiRequest<{ entries: any[] }>(`/v1/leaderboard?category=${lbCategory}`),
  });

  const pets: any[] = profile.pets ?? [];
  const [chosenId, setChosenId] = useState<string | null>(null);
  const defaultPet =
    (profile.activePet && !profile.activePet.expedition ? profile.activePet : pets.find((p) => !p.expedition)) ??
    profile.activePet;
  const pet = pets.find((p) => p.id === chosenId) ?? defaultPet;
  const cyclePet = () => {
    if (pets.length < 2 || !pet) return;
    const i = pets.findIndex((p) => p.id === pet.id);
    setChosenId(pets[(i + 1) % pets.length].id);
  };
  const needs = pet ? projectNeeds(pet, now) : null;
  const cost = profile.economy.battleEnergyCost?.[tier] ?? 20;
  const away = !!pet?.expedition;

  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current);
  }, []);

  const fight = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ battle: any }>('/v1/battles/fight', {
        method: 'POST',
        body: JSON.stringify({ petId: pet.id, tier, stance }),
      });
      setBattle(res.battle);
      setStep(0);
      if (timer.current) window.clearInterval(timer.current);
      timer.current = window.setInterval(() => {
        setStep((s) => {
          if (s >= res.battle.rounds.length) {
            if (timer.current) window.clearInterval(timer.current);
            haptic(res.battle.isWinner ? 'success' : 'error');
            return s;
          }
          haptic('light');
          return s + 1;
        });
      }, 420);
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const shown = battle ? battle.rounds.slice(0, step) : [];
  const last = shown[shown.length - 1];
  const playerHp = last ? last.playerHp : battle?.playerMaxHp;
  const oppHp = last ? last.opponentHp : battle?.opponentMaxHp;
  const finished = battle && step >= battle.rounds.length;

  if (!pet) return null;

  return (
    <>
      <button type="button" onClick={cyclePet} className="card flex w-full cursor-pointer items-center gap-3 p-3 text-left transition active:scale-[0.99]">
        <PetAvatar speciesSlug={pet.speciesSlug} skin={pet.activeSkin} stage={pet.evolutionStage} mood={moodLabelOf(moodOf(needs!))} size={60} animate={false} />
        <div className="min-w-0 flex-1">
          <div className="font-display text-[15px] font-bold leading-tight tracking-tight">{pet.nickname}</div>
          <div className="mt-0.5 flex items-center gap-2 text-xs font-semibold text-ink-soft">
            <span className="text-gold-light">PWR {pet.power}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-0.5">
              <Zap className="h-3 w-3 text-gold" aria-hidden="true" />
              {Math.round(needs!.energy)}
            </span>
            <span>·</span>
            <span>{t(`el_${pet.element}`)}</span>
          </div>
        </div>
        <span className="chip bg-gold/15 text-gold-light">
          <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> {profile.user.battlesWon}
        </span>
        {pets.length > 1 && <RefreshCw className="h-4 w-4 shrink-0 text-ink-faint" aria-label={t('arena_switch')} />}
      </button>

      <section className="space-y-2.5">
        <h3 className="px-1 font-display text-[15px] font-extrabold tracking-tight">{t('arena_tier')}</h3>
        <div className="grid grid-cols-3 gap-2">
          {TIERS.map((k) => {
            const TierIcon = k === 'TRAINING' ? Shield : k === 'RANKED' ? Medal : Flame;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setTier(k)}
                className={`card flex cursor-pointer flex-col items-center gap-1 px-2 py-3 text-center transition ${
                  tier === k ? 'border-gold bg-gold/15' : ''
                }`}
              >
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tier === k ? 'bg-gold text-[#161000]' : 'bg-white/[0.06] text-gold-light'}`}>
                  <TierIcon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="mt-0.5 font-display text-xs font-bold">{t(`tier_${k}`)}</div>
                <div className="flex items-center gap-0.5 text-[11px] font-semibold text-ink-soft">
                  <Zap className="h-3 w-3 text-gold" aria-hidden="true" />-{profile.economy.battleEnergyCost?.[k]}
                </div>
              </button>
            );
          })}
        </div>

        <h3 className="px-1 pt-1 font-display text-[15px] font-extrabold tracking-tight">{t('arena_stance')}</h3>
        <div className="grid grid-cols-3 gap-2">
          {STANCES.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setStance(k)}
              className={`card cursor-pointer px-2 py-2.5 text-center transition ${
                stance === k ? 'border-gold bg-gold/15' : ''
              }`}
            >
              <div className={`font-display text-xs font-bold ${stance === k ? 'text-gold-light' : 'text-white'}`}>{t(`stance_${k}`)}</div>
              <div className="mt-0.5 text-[10px] font-medium leading-tight text-ink-soft">{t(`stance_${k}_desc`)}</div>
            </button>
          ))}
        </div>
      </section>

      <button
        type="button"
        disabled={busy || away || (needs?.energy ?? 0) < cost}
        onClick={fight}
        className="btn btn-gold w-full py-3.5 text-base"
      >
        <Swords className="h-5 w-5" aria-hidden="true" />
        {away ? t('arena_pet_away') : (needs?.energy ?? 0) < cost ? t('arena_tired') : t('arena_fight')}
      </button>

      {/* Notcoin-style League Leaderboard */}
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-[15px] font-extrabold tracking-tight">{t('leaderboard')}</h3>
          <div className="flex gap-1">
            {(['power', 'battles'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setLbCategory(c)}
                className={`chip cursor-pointer ${lbCategory === c ? 'bg-gold text-[#161000]' : 'bg-white/[0.07] text-ink-soft'}`}
              >
                {t(`lb_${c}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-white/[0.06]">
          {(lbQuery.data?.entries ?? []).slice(0, 10).map((e: any) => {
            const me = e.userId === profile.user.id;
            const rankColor = e.rank === 1 ? 'text-gold-light' : e.rank === 2 ? 'text-slate-200' : e.rank === 3 ? 'text-amber-500' : 'text-ink-faint';
            return (
              <div
                key={e.userId}
                className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-sm font-bold ${me ? 'bg-gold/15 text-gold-light' : ''}`}
              >
                <span className={`num w-6 text-center text-xs ${rankColor}`}>{e.rank}</span>
                <span className="min-w-0 flex-1 truncate">{e.displayName}</span>
                <span className="num text-xs text-ink-soft">{fmt(e.score)}</span>
              </div>
            );
          })}
        </div>
      </section>

      <Sheet open={!!battle} onClose={() => finished && setBattle(null)}>
        {battle && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-center">
              {[
                { name: battle.userPetName, hp: playerHp, max: battle.playerMaxHp, color: '#FFB800', who: t('you') },
                { name: battle.opponentPetName, hp: oppHp, max: battle.opponentMaxHp, color: '#FF453A', who: battle.opponentName },
              ].map((s, i) => (
                <div key={i} className="card p-3">
                  <div className="truncate text-[11px] font-semibold text-ink-soft">{s.who}</div>
                  <div className="truncate font-display text-[15px] font-bold tracking-tight">{s.name}</div>
                  <ProgressBar value={(s.hp / s.max) * 100} color={s.color} height={10} className="mt-2" />
                  <div className="mt-1 num text-xs">
                    {Math.max(0, s.hp)} / {s.max}
                  </div>
                </div>
              ))}
            </div>
            <div className="h-32 space-y-1 overflow-y-auto rounded-2xl border border-white/[0.08] bg-black/50 p-3 text-sm font-semibold">
              {shown.length === 0 && <div className="text-center text-ink-faint">⚔️ …</div>}
              {shown
                .slice()
                .reverse()
                .map((r: any) => (
                  <div key={r.round} className={r.actor === 'PLAYER' ? 'text-gold-light' : 'text-candy-red'}>
                    {r.actor === 'PLAYER' ? battle.userPetName : battle.opponentPetName} → −{r.damage}
                    {r.crit ? ` · ${t('crit')}` : ''}
                    {r.skillTriggered ? ` · ${r.skillTriggered}` : ''}
                  </div>
                ))}
            </div>
            {finished && (
              <div className="space-y-3 text-center">
                <div className="font-display text-2xl font-extrabold text-white">
                  {battle.isWinner ? t('win') : t('lose')}
                </div>
                <div className="flex justify-center gap-3 num text-lg text-gold-light">
                  <span className="flex items-center gap-1"><SparkIcon size={20} />+{fmt(battle.sparkReward)}</span>
                  {battle.dnaReward > 0 && <span className="flex items-center gap-1 text-white"><DnaIcon size={20} />+{battle.dnaReward}</span>}
                  {battle.eggDropped && <span>🥚</span>}
                </div>
                <button type="button" className="btn btn-gold w-full py-3.5 text-base" onClick={() => setBattle(null)}>
                  {t('great')}
                </button>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
};
