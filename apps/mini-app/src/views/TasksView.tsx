import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  Check,
  Compass,
  Copy,
  Egg,
  ExternalLink,
  Flame,
  Heart,
  ListChecks,
  Megaphone,
  PlayCircle,
  Share2,
  Sparkles,
  Swords,
  Target,
  Trophy,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { ViewProps } from '../App';
import { GiftCoinIcon } from '../components/CreatureArt';
import { DnaIcon, EmptyState, ProgressBar, Reward, Segmented, SparkIcon, haptic } from '../components/ui';
import { apiRequest } from '../lib/api';
import { fmt } from '../lib/game';

const GROUPS = [
  { type: 'DAILY', key: 'tasks_daily' },
  { type: 'WEEKLY', key: 'tasks_weekly' },
  { type: 'SPECIAL_EVENT', key: 'tasks_special' },
  { type: 'SPONSORED', key: 'tasks_partners' },
];

const MISSION_ICON: Record<string, React.ElementType> = {
  daily_login: Flame,
  daily_care: Heart,
  daily_expedition: Compass,
  weekly_expeditions: Compass,
  weekly_battles: Swords,
  sponsor_channel: Megaphone,
  sponsor_offerwall: Target,
  hatch_egg: Egg,
  invite_3: Users,
  invite_5: Users,
  invite_10: Users,
  invite_20: Users,
  invite_35: Users,
  invite_50: Users,
  event_genesis: Sparkles,
};

export const TasksView: React.FC<ViewProps> = (props) => {
  const { t } = props;
  const [mode, setMode] = useState<'missions' | 'achievements' | 'friends'>('missions');
  return (
    <div className="space-y-4">
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'missions', label: <><ListChecks className="h-3.5 w-3.5" aria-hidden="true" />{t('tab_missions')}</> },
          { value: 'achievements', label: <><Award className="h-3.5 w-3.5" aria-hidden="true" />{t('tab_achievements')}</> },
          { value: 'friends', label: <><Users className="h-3.5 w-3.5" aria-hidden="true" />{t('tab_friends')}</> },
        ]}
      />
      {mode === 'missions' && <Missions {...props} />}
      {mode === 'achievements' && <Achievements {...props} />}
      {mode === 'friends' && <Friends {...props} />}
    </div>
  );
};

const missionKey = (m: any) => String(m.titleKey ?? '').replace(/^missions\./, '').replace(/\.title$/, '');

const Missions: React.FC<ViewProps> = ({ profile, onRefresh, t, notify, fail }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const missionsQuery = useQuery({ queryKey: ['missions'], queryFn: () => apiRequest<any[]>('/v1/missions') });
  const missions: any[] = Array.isArray(missionsQuery.data) ? missionsQuery.data : (missionsQuery.data as any)?.missions ?? [];

  const tr = (key: string, fallback: string) => {
    const v = t(key);
    return v === key ? fallback : v;
  };

  const claim = async (m: any) => {
    setBusy(m.id);
    haptic('medium');
    try {
      await apiRequest(`/v1/missions/${m.id}/verify`, { method: 'POST' });
      haptic('success');
      const unit = m.rewardCurrency === 'GIFT_CREDITS' ? 'Gift Coins' : m.rewardCurrency;
      notify(`${t('reward_got')} +${fmt(m.rewardAmount)} ${unit}${m.bonusDna > 0 ? ` · +${m.bonusDna} DNA` : ''}`);
      missionsQuery.refetch();
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const openLink = (url: string) => {
    const tg = (window as any).Telegram?.WebApp;
    if (url.startsWith('https://t.me/') && tg?.openTelegramLink) tg.openTelegramLink(url);
    else if (tg?.openLink) tg.openLink(url);
    else window.open(url, '_blank', 'noopener');
  };

  const [adBusy, setAdBusy] = useState(false);
  const [adsUsed, setAdsUsed] = useState<number | null>(null);
  const watchAd = async () => {
    setAdBusy(true);
    try {
      const impressionId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest<any>('/v1/ads/rewarded', {
        method: 'POST',
        body: JSON.stringify({ providerId: 'adsgram_sandbox', impressionId }),
      });
      setAdsUsed(res.dailyAdsUsed);
      haptic('success');
      notify(t('ad_thanks'));
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setAdBusy(false);
    }
  };

  if (missionsQuery.isLoading) return <EmptyState emoji="⏳" text={t('loading')} />;

  return (
    <>
      {/* Notcoin Earn Highlight Banner */}
      <div className="card flex items-center gap-3 border-gold/25 bg-gold/[0.07] p-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gold/20 text-gold-light ring-1 ring-gold/30">
          <PlayCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[15px] font-bold leading-tight tracking-tight text-white">{t('ad_title')}</div>
          <div className="mt-0.5 text-xs font-medium text-ink-soft">
            {t('ad_desc')}
            {adsUsed !== null && ` · ${adsUsed}/${profile.economy?.dailyAdWatchLimit ?? 8}`}
          </div>
        </div>
        <button type="button" disabled={adBusy} onClick={watchAd} className="btn btn-gold px-3.5 py-2.5 text-xs">
          {t('watch')}
        </button>
      </div>

      {GROUPS.map((g) => {
        const list = missions.filter((m) => m.type === g.type);
        if (!list.length) return null;
        return (
          <section key={g.type} className="space-y-2">
            <h2 className="px-1 font-display text-base font-extrabold tracking-tight text-white">{t(g.key)}</h2>
            <div className="card divide-y divide-white/[0.07] overflow-hidden">
              {list.map((m) => {
                const key = missionKey(m);
                const auto = m.verificationMethod === 'AUTOMATIC_GAME_STATE';
                const url: string | undefined = m.verificationConfig?.url;
                const pct = m.target ? Math.min(100, (m.progress / m.target) * 100) : 0;
                return (
                  <div key={m.id} className={`flex items-center gap-3 p-3.5 ${m.completed ? 'opacity-50' : ''}`}>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.07] text-gold-light ring-1 ring-white/[0.08]">
                      {(() => {
                        const Icon = MISSION_ICON[key] ?? Sparkles;
                        return <Icon className="h-5 w-5" aria-hidden="true" />;
                      })()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-bold leading-tight text-white">{tr(m.titleKey, m.titleFallback)}</div>
                      <div className="mt-0.5 text-xs font-medium text-ink-soft">{tr(m.descriptionKey, m.descriptionFallback)}</div>
                      <div className="mt-1 flex items-center gap-2.5">
                        <Reward kind={m.rewardCurrency === 'GIFT_CREDITS' ? 'GIFT' : m.rewardCurrency} amount={`+${fmt(m.rewardAmount)}`} />
                        {m.bonusDna > 0 && <Reward kind="DNA" amount={`+${m.bonusDna}`} />}
                      </div>
                      {auto && !m.completed && m.target > 1 && (
                        <div className="mt-1.5 flex items-center gap-2">
                          <ProgressBar value={pct} height={6} className="flex-1" />
                          <span className="num text-[11px] text-ink-soft">
                            {Math.min(m.progress, m.target)}/{m.target}
                          </span>
                        </div>
                      )}
                    </div>
                    {m.completed ? (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold/20 text-gold-light">
                        <Check className="h-4 w-4" strokeWidth={2.6} />
                      </span>
                    ) : auto ? (
                      <button
                        type="button"
                        disabled={!m.readyToClaim || busy === m.id}
                        onClick={() => claim(m)}
                        className="btn btn-gold px-3.5 py-2 text-xs"
                      >
                        {t('claim')}
                      </button>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {url && (
                          <button type="button" onClick={() => openLink(url)} className="btn btn-white px-3 py-1.5 text-xs">
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> {t('open')}
                          </button>
                        )}
                        <button type="button" disabled={busy === m.id} onClick={() => claim(m)} className="btn btn-gold px-3 py-1.5 text-xs">
                          {t('check')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
};

const ACH_ICON: Record<string, React.ElementType> = {
  expeditions: Compass,
  care: Heart,
  battles_won: Trophy,
  pet_level: TrendingUp,
  referrals: Users,
  evolution: Sparkles,
};

const Achievements: React.FC<ViewProps> = ({ onRefresh, t, notify, fail }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['achievements'], queryFn: () => apiRequest<any>('/v1/achievements') });
  const list: any[] = Array.isArray(q.data) ? q.data : q.data?.achievements ?? [];

  const claim = async (a: any) => {
    setBusy(a.id);
    try {
      await apiRequest(`/v1/achievements/${a.id}/claim`, { method: 'POST' });
      haptic('success');
      notify(`🏆 ${a.title}`);
      q.refetch();
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  if (q.isLoading) return <EmptyState emoji="⏳" text={t('loading')} />;

  return (
    <div className="card divide-y divide-white/[0.07] overflow-hidden">
      {list.map((a) => (
        <div key={a.id} className={`flex items-center gap-3 p-3.5 ${a.claimed ? 'opacity-50' : ''}`}>
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${a.unlocked ? 'bg-gold/15 text-gold-light ring-1 ring-gold/30' : 'bg-white/[0.06] text-ink-faint'}`}>
            {(() => {
              const Icon = ACH_ICON[a.metric] ?? Award;
              return <Icon className="h-5 w-5" aria-hidden="true" />;
            })()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold leading-tight text-white">{a.title}</div>
            <div className="mt-0.5 text-xs font-medium text-ink-soft">{a.description}</div>
            <div className="mt-1.5 flex items-center gap-2">
              <ProgressBar value={(a.progress / a.targetValue) * 100} height={6} className="flex-1" />
              <span className="num text-[11px] text-ink-soft">
                {a.progress}/{a.targetValue}
              </span>
            </div>
          </div>
          {a.claimed ? (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold/20 text-gold-light">
              <Check className="h-4 w-4" strokeWidth={2.6} />
            </span>
          ) : (
            <button type="button" disabled={!a.unlocked || busy === a.id} onClick={() => claim(a)} className="btn btn-gold flex-col gap-0 px-3 py-2 text-xs">
              <span className="flex items-center gap-0.5"><SparkIcon size={12} />{fmt(a.rewardSpark)}</span>
              {a.rewardDna > 0 && <span className="flex items-center gap-0.5"><DnaIcon size={12} />{a.rewardDna}</span>}
            </button>
          )}
        </div>
      ))}
    </div>
  );
};

const Friends: React.FC<ViewProps> = ({ onRefresh, t, notify, fail }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['referrals'], queryFn: () => apiRequest<any>('/v1/referrals') });
  const missionsQuery = useQuery({ queryKey: ['missions'], queryFn: () => apiRequest<any>('/v1/missions') });
  const r = q.data;
  if (!r) return <EmptyState emoji="⏳" text={t('loading')} />;

  const allMissions: any[] = Array.isArray(missionsQuery.data)
    ? missionsQuery.data
    : missionsQuery.data?.missions ?? [];
  const referralMissions = allMissions
    .filter((m) => Number(m.verificationConfig?.minReferrals) > 0)
    .sort((a, b) => Number(a.verificationConfig?.minReferrals ?? 0) - Number(b.verificationConfig?.minReferrals ?? 0));

  const tr = (key: string, fallback: string) => {
    const v = t(key);
    return v === key ? fallback : v;
  };

  const claimReferralMission = async (m: any) => {
    setBusy(m.id);
    haptic('medium');
    try {
      await apiRequest(`/v1/missions/${m.id}/verify`, { method: 'POST' });
      haptic('success');
      const unit = m.rewardCurrency === 'GIFT_CREDITS' ? 'Gift Coins' : m.rewardCurrency;
      notify(`${t('reward_got')} +${fmt(m.rewardAmount)} ${unit}${m.bonusDna > 0 ? ` · +${m.bonusDna} DNA` : ''}`);
      missionsQuery.refetch();
      onRefresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const share = () => {
    const text = t('invite_share_text');
    const url = `https://t.me/share/url?url=${encodeURIComponent(r.deepLink)}&text=${encodeURIComponent(text)}`;
    const tg = (window as any).Telegram?.WebApp;
    if (tg?.openTelegramLink) tg.openTelegramLink(url);
    else window.open(url, '_blank', 'noopener');
  };
  const copy = () => {
    navigator.clipboard?.writeText(r.deepLink).catch(() => {});
    haptic('light');
    notify(t('link_copied'));
  };

  return (
    <div className="space-y-3">
      {/* Notcoin Frens Hero Card */}
      <div className="card overflow-hidden border-gold/25 bg-gold/[0.06] p-5 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gold/20 text-gold-light ring-1 ring-gold/35">
          <Users className="h-7 w-7" aria-hidden="true" />
        </div>
        <div className="mt-3 font-display text-xl font-extrabold tracking-tight text-white">{t('invite_title')}</div>
        <p className="mt-1 text-sm font-medium text-ink-soft">
          {t('invite_desc').replace('{n}', String(r.qualifyingExpeditionsRequired ?? 1))}
        </p>
        <div className="mt-3 flex justify-center gap-3">
          <span className="chip bg-gold/15 px-3 py-1.5 text-gold-light">
            <SparkIcon size={15} /> +{fmt(r.rewardSparkPerQualified)}
          </span>
          <span className="chip bg-white/[0.08] px-3 py-1.5 text-white">
            <DnaIcon size={15} /> +{r.rewardDnaPerQualified}
          </span>
        </div>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={share} className="btn btn-gold flex-1 py-3.5">
            <Share2 className="h-4 w-4" aria-hidden="true" /> {t('invite_btn')}
          </button>
          <button type="button" onClick={copy} className="btn btn-white px-3.5" aria-label={t('copy')}>
            <Copy className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Stat label={t('ref_invited')} value={r.totalInvited} />
        <Stat label={t('ref_qualified')} value={r.qualifiedCount} />
        <Stat label={t('ref_earned')} value={<span className="inline-flex items-center gap-1 text-gold-light"><SparkIcon size={14} />{fmt(r.totalSparkEarned)}</span>} />
      </div>

      {referralMissions.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 font-display text-base font-extrabold tracking-tight text-white">
            {tr('ref_missions_title', 'Invite milestones')}
          </h2>
          <div className="card divide-y divide-white/[0.07] overflow-hidden">
            {referralMissions.map((m) => {
              const pct = m.target ? Math.min(100, (m.progress / m.target) * 100) : 0;
              return (
                <div key={m.id} className={`flex items-center gap-3 p-3.5 ${m.completed ? 'opacity-50' : ''}`}>
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold-light ring-1 ring-gold/30">
                    <GiftCoinIcon size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-bold leading-tight text-white">{tr(m.titleKey, m.titleFallback)}</div>
                    <div className="mt-1 flex items-center gap-2.5">
                      <Reward kind={m.rewardCurrency === 'GIFT_CREDITS' ? 'GIFT' : m.rewardCurrency} amount={`+${fmt(m.rewardAmount)}`} />
                      {m.bonusDna > 0 && <Reward kind="DNA" amount={`+${m.bonusDna}`} />}
                    </div>
                    {!m.completed && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <ProgressBar value={pct} height={6} className="flex-1" />
                        <span className="num text-[11px] text-ink-soft">
                          {Math.min(m.progress, m.target)}/{m.target}
                        </span>
                      </div>
                    )}
                  </div>
                  {m.completed ? (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold/20 text-gold-light">
                      <Check className="h-4 w-4" strokeWidth={2.6} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!m.readyToClaim || busy === m.id}
                      onClick={() => claimReferralMission(m)}
                      className="btn btn-gold px-3.5 py-2 text-xs"
                    >
                      {t('claim')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {r.referrals?.length > 0 ? (
        <div className="card divide-y divide-white/[0.07] px-3.5">
          {r.referrals.map((x: any) => (
            <div key={x.id} className="flex items-center justify-between py-3 text-sm font-bold">
              <span className="truncate">{x.refereeName ?? x.refereeUsername ?? `#${String(x.refereeId ?? x.id).slice(-5)}`}</span>
              <span className={`chip ${x.isQualified ? 'bg-gold/15 text-gold-light' : 'bg-white/[0.07] text-ink-soft'}`}>
                {x.isQualified ? `✓ ${t('ref_active')}` : t('ref_waiting')}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState emoji="💌" text={t('ref_none')} />
      )}
      <p className="flex items-center justify-center gap-1 px-4 text-center text-xs font-medium text-ink-faint">
        <GiftCoinIcon size={14} /> {t('ref_gift_hint')}
      </p>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="card p-2.5 text-center">
    <div className="num text-lg leading-tight text-white">{value}</div>
    <div className="mt-0.5 text-[11px] font-semibold text-ink-soft">{label}</div>
  </div>
);
