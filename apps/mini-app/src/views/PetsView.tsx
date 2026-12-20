import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Egg, Gamepad2, Heart, PawPrint, Pencil, Shield, Sparkles, Star, Swords, Utensils, Wind } from 'lucide-react';
import type { ViewProps } from '../App';
import { EggArt } from '../components/EggArt';
import { PetAvatar } from '../components/PetAvatar';
import { DnaIcon, EmptyState, Segmented, Sheet, SparkIcon, haptic, useNow } from '../components/ui';
import { apiRequest } from '../lib/api';
import { RARITY_COLORS, fmt, moodLabelOf, moodOf, projectNeeds } from '../lib/game';

const STATS = [
  { key: 'attack', icon: Swords },
  { key: 'defense', icon: Shield },
  { key: 'speed', icon: Wind },
  { key: 'glitchAffinity', icon: Sparkles },
] as const;

export const PetsView: React.FC<ViewProps> = (props) => {
  const { t } = props;
  const [mode, setMode] = useState<'pets' | 'eggs'>('pets');
  return (
    <div className="space-y-4">
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'pets', label: <><PawPrint className="h-4 w-4" aria-hidden="true" />{t('tab_my_pets')}</> },
          { value: 'eggs', label: <><Egg className="h-4 w-4" aria-hidden="true" />{t('tab_eggs')}</> },
        ]}
      />
      {mode === 'pets' ? <Collection {...props} /> : <Eggs {...props} />}
    </div>
  );
};

const RarityChip: React.FC<{ rarity: string; t: (k: string) => string }> = ({ rarity, t }) => {
  const c = RARITY_COLORS[rarity] ?? RARITY_COLORS.COMMON;
  return (
    <span className="chip text-[10px]" style={{ background: c.bg, color: c.text }}>
      {t(`rarity_${rarity}`)}
    </span>
  );
};

const Collection: React.FC<ViewProps> = ({ profile, onRefresh, t, notify, fail }) => {
  const now = useNow(5000) + (profile.clockSkewMs ?? 0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const pets: any[] = profile.pets ?? [];
  const species: any[] = profile.speciesCatalog ?? [];
  const owned = new Set(pets.map((p) => p.speciesId));
  const locked = species.filter((s) => !owned.has(s.id));
  const pet = pets.find((p) => p.id === openId);

  const run = async (key: string, path: string, body?: unknown, okMsg?: (res: any) => string, method = 'POST') => {
    setBusy(key);
    haptic('medium');
    try {
      const res = await apiRequest(path, { method, body: body ? JSON.stringify(body) : undefined });
      if (okMsg) notify(okMsg(res));
      onRefresh();
      return res;
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const speciesOf = (p: any) => species.find((s) => s.id === p.speciesId);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {pets.map((p) => {
          const n = projectNeeds(p, now);
          const m = moodOf(n);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setOpenId(p.id)}
              className={`card relative flex cursor-pointer flex-col items-center p-3 transition active:scale-[0.98] ${
                p.isActive ? 'border-gold/45 bg-gold/[0.06]' : ''
              }`}
            >
              {p.isActive && (
                <span className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-gold text-[#161000]">
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                </span>
              )}
              {(p.status === 'AWAY' || p.status === 'RETURNED') && (
                <span className="chip absolute right-2 top-2 bg-black/65 px-2 py-0.5 text-[10px] font-bold text-gold-light backdrop-blur">
                  {p.status === 'AWAY' ? 'AWAY' : 'READY'}
                </span>
              )}
              <PetAvatar speciesSlug={p.speciesSlug} skin={p.activeSkin} stage={p.evolutionStage} mood={moodLabelOf(m)} sleeping={p.sleeping && !p.expedition} size={102} animate={false} />
              <div className="mt-1 w-full truncate text-center font-display text-[15px] font-bold leading-tight tracking-tight">{p.nickname}</div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-ink-soft">
                {t('lvl')} {p.level} · <span className="text-gold-light">PWR {p.power}</span>
              </div>
              <div className="mt-1.5"><RarityChip rarity={p.rarity} t={t} /></div>
            </button>
          );
        })}
        {locked.map((s) => (
          <div key={s.id} className="card flex flex-col items-center p-3 opacity-85">
            <PetAvatar speciesSlug={s.slug} silhouette size={102} />
            <div className="mt-1 font-display text-[15px] font-bold leading-tight tracking-tight text-ink-soft">???</div>
            <div className="mb-2 mt-1"><RarityChip rarity={s.rarity} t={t} /></div>
            <button
              type="button"
              disabled={!!busy || profile.wallets.DNA < s.unlockDnaCost}
              onClick={() => run(`unlock:${s.id}`, '/v1/pets/unlock', { speciesId: s.id }, () => `${s.name}!`)}
              className="btn btn-gold w-full px-2 py-2 text-xs"
            >
              <DnaIcon size={14} /> {s.unlockDnaCost}
            </button>
          </div>
        ))}
      </div>
      <p className="px-4 text-center text-xs font-medium text-ink-faint">{t('pets_hint')}</p>

      <Sheet open={!!pet} onClose={() => { setOpenId(null); setRenaming(null); }}>
        {pet && (() => {
          const n = projectNeeds(pet, now);
          const mood = moodOf(n);
          const sp = speciesOf(pet);
          const maxStage = sp?.maxEvolutionStage ?? 4;
          const canEvolveLevel = pet.level >= pet.evolveRequiredLevel;
          const happyEnough = mood >= profile.economy.minMoodToEvolve;
          const hasDna = profile.wallets.DNA >= pet.evolveCostDna;
          return (
            <div className="space-y-4">
              <div className="flex flex-col items-center text-center">
                <PetAvatar speciesSlug={pet.speciesSlug} skin={pet.activeSkin} stage={pet.evolutionStage} mood={moodLabelOf(mood)} size={144} />
                {renaming !== null ? (
                  <form
                    className="mt-1 flex w-full max-w-xs gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await run('rename', `/v1/pets/${pet.id}/rename`, { nickname: renaming }, () => t('saved'), 'PATCH');
                      if (ok) setRenaming(null);
                    }}
                  >
                    <input
                      autoFocus
                      value={renaming}
                      maxLength={24}
                      onChange={(e) => setRenaming(e.target.value)}
                      className="field min-w-0 flex-1 font-display text-[15px] font-bold"
                    />
                    <button type="submit" disabled={!!busy || renaming.trim().length < 2} className="btn btn-gold px-3">
                      <Check className="h-5 w-5" />
                    </button>
                  </form>
                ) : (
                  <button type="button" onClick={() => setRenaming(pet.nickname)} className="mt-1 flex cursor-pointer items-center gap-1.5 font-display text-xl font-extrabold tracking-tight">
                    {pet.nickname} <Pencil className="h-4 w-4 text-ink-faint" />
                  </button>
                )}
                <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
                  <RarityChip rarity={pet.rarity} t={t} />
                  <span className="chip bg-white/[0.07] text-ink">{t(`el_${pet.element}`)}</span>
                  <span className="chip bg-white/[0.07] text-ink">{t('lvl')} {pet.level}</span>
                  <span className="chip bg-gold/15 text-gold-light">PWR {pet.power}</span>
                </div>
                <p className="mt-2 text-xs font-medium text-ink-soft">{t(`lore_${pet.speciesSlug}`)}</p>
              </div>

              {!pet.isActive && (
                <button type="button" disabled={!!busy} onClick={() => run('activate', `/v1/pets/${pet.id}/activate`, undefined, () => t('now_main'))} className="btn btn-gold w-full">
                  <Star className="h-4 w-4" aria-hidden="true" /> {t('make_main')}
                </button>
              )}

              {!pet.expedition && (
                <div className="card p-3.5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="font-display text-[15px] font-bold tracking-tight">{t('care_section')}</span>
                    <span className="chip bg-white/[0.08] text-xs text-ink-soft">
                      {t(`mood_${moodLabelOf(mood)}`)} · {mood}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={!!busy || n.hunger >= 95 || profile.wallets.SPARK < (profile.economy?.feedCostSpark ?? 60)}
                      onClick={() => run('feed', `/v1/pets/${pet.id}/feed`, undefined, () => t('act_feed'))}
                      className="btn btn-white flex-col gap-0.5 py-2.5 text-xs"
                    >
                      <Utensils className="h-4 w-4 text-gold-light" aria-hidden="true" />
                      <span>{n.hunger >= 95 ? t('act_full') : t('act_feed')}</span>
                      {n.hunger < 95 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-gold-light">
                          <SparkIcon size={10} /> {profile.economy?.feedCostSpark ?? 60}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || (pet.playReadyInSec ?? 0) > 0 || n.energy < (profile.economy?.playEnergyCost ?? 12)}
                      onClick={() => run('play', `/v1/pets/${pet.id}/play`, undefined, () => t('act_play'))}
                      className="btn btn-white flex-col gap-0.5 py-2.5 text-xs"
                    >
                      <Gamepad2 className="h-4 w-4 text-candy-blue" aria-hidden="true" />
                      <span>{t('act_play')}</span>
                      <span className="text-[10px] text-ink-soft">
                        {(pet.playReadyInSec ?? 0) > 0 ? `${Math.ceil(pet.playReadyInSec / 60)}${t('unit_m')}` : `-${profile.economy?.playEnergyCost ?? 12}⚡`}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || (pet.cuddleReadyInSec ?? 0) > 0}
                      onClick={() => run('cuddle', `/v1/pets/${pet.id}/cuddle`, undefined, () => t('act_cuddle'))}
                      className="btn btn-white flex-col gap-0.5 py-2.5 text-xs"
                    >
                      <Heart className="h-4 w-4 text-candy-pink" aria-hidden="true" />
                      <span>{t('act_cuddle')}</span>
                      <span className="text-[10px] text-ink-soft">
                        {(pet.cuddleReadyInSec ?? 0) > 0 ? `${Math.ceil(pet.cuddleReadyInSec / 60)}${t('unit_m')}` : '+6💖'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className="card p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="font-display text-[15px] font-bold tracking-tight">{t('stats')}</span>
                  <span className="chip bg-gold/15 text-gold-light">
                    +5 · <SparkIcon size={13} /> {fmt(pet.upgradeCost)}
                  </span>
                </div>
                <div className="space-y-2">
                  {STATS.map((s) => (
                    <div key={s.key} className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-gold-light">
                        <s.icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="flex-1 text-sm font-semibold">{t(`stat_${s.key}`)}</span>
                      <span className="num w-10 text-right text-[15px]">{pet[s.key]}</span>
                      <button
                        type="button"
                        disabled={!!busy || profile.wallets.SPARK < pet.upgradeCost}
                        onClick={() => run(`up:${s.key}`, `/v1/pets/${pet.id}/upgrade`, { attribute: s.key }, () => `${t(`stat_${s.key}`)} +5`)}
                        className="btn btn-gold h-8 w-9 px-0 text-lg"
                        aria-label={`+5 ${t(`stat_${s.key}`)}`}
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card p-3.5">
                <div className="mb-2 font-display text-[15px] font-bold tracking-tight">
                  {t('evolution')} {pet.evolutionStage}/{maxStage}
                </div>
                {pet.evolutionStage >= maxStage ? (
                  <div className="text-sm font-semibold text-gold-light">{t('evo_max')}</div>
                ) : (
                  <>
                    <div className="space-y-1.5 text-sm font-semibold">
                      <Req ok={canEvolveLevel} text={`${t('lvl')} ${pet.evolveRequiredLevel}+`} />
                      <Req ok={hasDna} text={<span className="inline-flex items-center gap-1"><DnaIcon size={14} /> {pet.evolveCostDna}</span>} />
                      <Req ok={happyEnough} text={t('evo_happy').replace('{n}', String(profile.economy.minMoodToEvolve))} />
                    </div>
                    <button
                      type="button"
                      disabled={!!busy || !canEvolveLevel || !happyEnough || !hasDna || !!pet.expedition}
                      onClick={() => run('evolve', `/v1/pets/${pet.id}/evolve`, undefined, () => t('evolved'))}
                      className="btn btn-gold mt-3 w-full"
                    >
                      {t('evolve')}
                    </button>
                  </>
                )}
              </div>

              {sp?.skins?.length > 1 && (
                <div className="card p-3.5">
                  <div className="mb-2 font-display text-[15px] font-bold tracking-tight">{t('skins')}</div>
                  <div className="grid grid-cols-3 gap-2">
                    {sp.skins.map((skin: any) => {
                      const has = pet.unlockedSkins.includes(skin.id);
                      const on = pet.activeSkin === skin.id;
                      return (
                        <button
                          key={skin.id}
                          type="button"
                          disabled={!!busy || on || (!has && profile.wallets.SPARK < skin.sparkCost)}
                          onClick={() => run(`skin:${skin.id}`, `/v1/pets/${pet.id}/skin`, { skinId: skin.id }, () => skin.name)}
                          className={`flex cursor-pointer flex-col items-center rounded-2xl border p-2 disabled:cursor-default ${
                            on ? 'border-gold bg-gold/15' : 'border-white/[0.08] bg-white/[0.05]'
                          }`}
                        >
                          <PetAvatar speciesSlug={pet.speciesSlug} skin={skin.id} stage={pet.evolutionStage} size={50} animate={false} />
                          <div className="w-full truncate text-center text-[11px] font-bold">{skin.name}</div>
                          <div className="text-[11px] font-semibold text-gold-light">
                            {on ? '✓' : has ? t('equip') : <span className="inline-flex items-center gap-0.5"><SparkIcon size={11} />{fmt(skin.sparkCost)}</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </Sheet>
    </>
  );
};

const Req: React.FC<{ ok: boolean; text: React.ReactNode }> = ({ ok, text }) => (
  <div className={`flex items-center gap-2 ${ok ? 'text-gold-light' : 'text-ink-soft'}`}>
    <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-black ${ok ? 'bg-gold text-[#161000]' : 'bg-white/10'}`}>
      {ok ? '✓' : ''}
    </span>
    {text}
  </div>
);

// ============================================================================
// Eggs
// ============================================================================

const Eggs: React.FC<ViewProps> = ({ profile, onRefresh, t, fail }) => {
  const [busy, setBusy] = useState(false);
  const [hatching, setHatching] = useState<{ tier: string; egg?: any } | null>(null);
  const eggsQuery = useQuery({
    queryKey: ['eggs'],
    queryFn: () => apiRequest<{ catalog: any[]; inventory: any[] }>('/v1/eggs'),
  });

  const inventory = eggsQuery.data?.inventory ?? [];
  const unhatched = inventory.filter((e) => !e.hatched);
  const hatched = inventory.filter((e) => e.hatched).slice(0, 6);

  const hatch = async (egg: any) => {
    setBusy(true);
    setHatching({ tier: egg.tier });
    haptic('medium');
    try {
      const res = await apiRequest<{ egg: any }>(`/v1/eggs/${egg.id}/hatch`, { method: 'POST' });
      window.setTimeout(() => {
        setHatching({ tier: egg.tier, egg: res.egg });
        haptic('success');
      }, 1400);
      eggsQuery.refetch();
      onRefresh();
    } catch (err) {
      setHatching(null);
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const buy = async (tier: string) => {
    setBusy(true);
    try {
      await apiRequest('/v1/eggs/buy', { method: 'POST', body: JSON.stringify({ tier }) });
      haptic('success');
      eggsQuery.refetch();
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const reward = hatching?.egg?.hatchedReward;

  return (
    <>
      <section className="space-y-2">
        <h2 className="px-1 font-display text-base font-extrabold tracking-tight">{t('eggs_mine')}</h2>
        {unhatched.length === 0 ? (
          <EmptyState emoji="🥚" text={t('eggs_none')} />
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {unhatched.map((egg) => (
              <div key={egg.id} className="card flex flex-col items-center p-2.5">
                <div className="animate-floaty"><EggArt tier={egg.tier} size={62} /></div>
                <div className="w-full truncate text-center text-[11px] font-bold text-ink-soft">{egg.name}</div>
                <button type="button" disabled={busy} onClick={() => hatch(egg)} className="btn btn-gold mt-1.5 w-full px-1 py-2 text-xs">
                  {t('hatch')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="px-1 font-display text-base font-extrabold tracking-tight">{t('eggs_shop')}</h2>
        {(eggsQuery.data?.catalog ?? []).map((item) => {
          const bal = item.costCurrency === 'DNA' ? profile.wallets.DNA : profile.wallets.SPARK;
          return (
            <div key={item.tier} className="card flex items-center gap-3 p-3">
              <EggArt tier={item.tier} size={58} />
              <div className="min-w-0 flex-1">
                <div className="font-display text-[15px] font-bold leading-tight tracking-tight">{item.name}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {item.dropTable.map((d: any) => (
                    <span key={d.label} className="chip bg-white/[0.06] px-2 py-0.5 text-[10px] text-ink-soft">
                      {d.chancePct}% {d.type === 'PET' ? 'UNIT' : d.type === 'DNA' ? 'DNA' : d.type === 'SPARK' ? 'SPARK' : 'GC'}
                    </span>
                  ))}
                </div>
              </div>
              <button type="button" disabled={busy || bal < item.costAmount} onClick={() => buy(item.tier)} className="btn btn-gold px-3 text-xs">
                {item.costCurrency === 'DNA' ? <DnaIcon size={14} /> : <SparkIcon size={14} />}
                {fmt(item.costAmount)}
              </button>
            </div>
          );
        })}
      </section>

      {hatched.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 font-display text-base font-extrabold tracking-tight">{t('eggs_history')}</h2>
          <div className="card divide-y divide-white/[0.06] px-3.5">
            {hatched.map((e) => (
              <div key={e.id} className="flex items-center gap-2.5 py-2.5 text-sm font-bold">
                <EggArt tier={e.tier} size={28} />
                <span className="min-w-0 flex-1 truncate">{e.hatchedReward?.label}</span>
                {e.hatchedReward?.bonusGiftCoins ? <span className="text-xs text-gold-light">+{e.hatchedReward.bonusGiftCoins} 🎁</span> : null}
              </div>
            ))}
          </div>
        </section>
      )}

      <Sheet open={!!hatching} onClose={() => reward && setHatching(null)}>
        {hatching && (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <AnimatePresence mode="wait">
              {!reward ? (
                <motion.div key="egg" className="animate-wobble" exit={{ scale: 1.6, opacity: 0 }}>
                  <EggArt tier={hatching.tier} size={140} />
                </motion.div>
              ) : (
                <motion.div key="reward" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex flex-col items-center">
                  {reward.type === 'PET' ? (
                    <PetAvatar speciesSlug={reward.speciesSlug} mood="ecstatic" size={148} />
                  ) : (
                    <div className="text-7xl">{reward.type === 'DNA' ? '🧬' : reward.type === 'SPARK' ? '✨' : '🎁'}</div>
                  )}
                  <div className="mt-2 font-display text-xl font-extrabold tracking-tight text-white">{reward.label}</div>
                  {reward.bonusGiftCoins ? <div className="text-sm font-bold text-gold-light">+{reward.bonusGiftCoins} Gift Coins</div> : null}
                </motion.div>
              )}
            </AnimatePresence>
            {reward && (
              <button type="button" className="btn btn-gold mt-2 w-full py-3.5 text-base" onClick={() => setHatching(null)}>
                {t('great')}
              </button>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
};
