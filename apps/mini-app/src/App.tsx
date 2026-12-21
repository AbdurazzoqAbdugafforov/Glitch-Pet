import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Coins, Compass, Gift, ListChecks, PawPrint } from 'lucide-react';
import { GiftCoinIcon } from './components/CreatureArt';
import { PetAvatar } from './components/PetAvatar';
import { ProfileSheet } from './components/ProfileSheet';
import { DnaIcon, Reactor, SparkIcon, haptic } from './components/ui';
import { Locale, createTranslator, errorText } from './i18n/translations';
import { apiRequest, authenticateClient } from './lib/api';
import { fmt } from './lib/game';
import { AdventureView } from './views/AdventureView';
import { GiftsView } from './views/GiftsView';
import { HomeView } from './views/HomeView';
import { PetsView } from './views/PetsView';
import { TasksView } from './views/TasksView';

type TabKey = 'home' | 'adventure' | 'pets' | 'tasks' | 'gifts';

export interface ViewProps {
  profile: any;
  onRefresh: () => void;
  t: (k: string) => string;
  locale: Locale;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  fail: (err: unknown) => void;
  goTo: (tab: TabKey) => void;
}

export default function App() {
  const queryClient = useQueryClient();
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('home');
  const [profileOpen, setProfileOpen] = useState(false);
  const [locale, setLocale] = useState<Locale>(() => {
    const saved = localStorage.getItem('gp_locale');
    if (saved === 'uz' || saved === 'ru' || saved === 'en') return saved;
    const tgLang = (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.language_code?.slice(0, 2);
    return tgLang === 'ru' || tgLang === 'en' ? tgLang : 'uz';
  });
  const [toast, setToast] = useState<{ id: number; msg: string; tone: 'success' | 'error' } | null>(null);

  const t = useMemo(() => createTranslator(locale), [locale]);

  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, msg, tone });
    haptic(tone === 'success' ? 'success' : 'error');
    window.setTimeout(() => setToast((cur) => (cur?.id === id ? null : cur)), 2800);
  }, []);

  const fail = useCallback(
    (err: unknown) => notify(errorText((err as any)?.message || String(err), t), 'error'),
    [notify, t],
  );

  useEffect(() => {
    const tg = (window as any).Telegram?.WebApp;
    try {
      tg?.ready?.();
      tg?.expand?.();
      tg?.setHeaderColor?.('#000000');
      tg?.setBackgroundColor?.('#000000');
      tg?.disableVerticalSwipes?.();
    } catch {
      // outside Telegram
    }
    authenticateClient()
      .then(() => setAuthReady(true))
      .catch((err) => setAuthError(err.message || 'Authentication failed'));
  }, []);

  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: async () => {
      const res = await apiRequest('/v1/users/me');
      res.clockSkewMs = (res.serverTimeMs ?? Date.now()) - Date.now();
      return res;
    },
    enabled: authReady,
    refetchInterval: 30_000,
  });

  const refreshAll = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['profile'] });
    void queryClient.invalidateQueries({ queryKey: ['missions'] });
    void queryClient.invalidateQueries({ queryKey: ['achievements'] });
  }, [queryClient]);

  if (!authReady || profileQuery.isLoading) {
    return (
      <div className="notcoin-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <Reactor size={200} tone="gold">
          <PetAvatar speciesSlug="volt-kit" mood="happy" size={126} />
        </Reactor>
        <h1 className="mt-7 text-3xl font-black tracking-tight text-white">Glitch Pet</h1>
        <p className="mt-1.5 text-sm font-semibold text-ink-soft">{authError ? errorText(authError, t) : t('loading')}</p>
      </div>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <div className="notcoin-bg flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <Reactor size={180} tone="red">
          <PetAvatar speciesSlug="volt-kit" mood="sad" size={115} />
        </Reactor>
        <p className="font-bold text-ink-soft">{t('load_failed')}</p>
        <button type="button" className="btn btn-gold px-6 py-3.5" onClick={() => profileQuery.refetch()}>
          {t('retry')}
        </button>
      </div>
    );
  }

  const profile = profileQuery.data;

  if (!profile.user.onboardingCompleted) {
    return (
      <div className="notcoin-bg mx-auto flex min-h-screen max-w-md flex-col justify-between p-6">
        <div className="flex justify-center gap-2">
          {(['uz', 'ru', 'en'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => {
                setLocale(code);
                localStorage.setItem('gp_locale', code);
              }}
              className={`btn px-4 py-2 text-xs uppercase ${locale === code ? 'btn-gold' : 'btn-white'}`}
            >
              {code}
            </button>
          ))}
        </div>
        <div className="space-y-5 text-center">
          <div className="flex justify-center">
            <Reactor size={240} tone="gold">
              <PetAvatar speciesSlug="volt-kit" mood="ecstatic" size={150} />
            </Reactor>
          </div>
          <div>
            <h1 className="text-[30px] font-black leading-[1.1] tracking-tight text-white">{t('onboarding_title')}</h1>
            <p className="mx-auto mt-2 max-w-xs text-[15px] font-medium leading-relaxed text-ink-soft">{t('onboarding_desc')}</p>
          </div>
          <ul className="mx-auto max-w-xs space-y-2 text-left">
            {[
              { icon: Compass, text: t('onb_explore') },
              { icon: Gift, text: t('onb_gifts') },
            ].map((row, idx) => (
              <li key={idx} className="card flex items-center gap-3 px-3.5 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold-light">
                  <row.icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-[13px] font-semibold leading-snug text-ink">{row.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          onClick={async () => {
            await apiRequest('/v1/users/onboarding', { method: 'POST' });
            await apiRequest('/v1/users/settings', { method: 'PATCH', body: JSON.stringify({ locale }) }).catch(() => {});
            refreshAll();
          }}
          className="btn btn-gold w-full py-4 text-base"
        >
          {t('onboarding_cta')}
        </button>
      </div>
    );
  }

  const viewProps: ViewProps = { profile, onRefresh: refreshAll, t, locale, notify, fail, goTo: setTab };
  const readyCount = profile.collectionStats?.petsReturned ?? 0;

  const tabs: { key: TabKey; label: string; icon: React.ElementType; badge?: number }[] = [
    { key: 'home', label: t('nav_home'), icon: Coins },
    { key: 'adventure', label: t('nav_adventure'), icon: Compass, badge: readyCount },
    { key: 'pets', label: t('nav_pets'), icon: PawPrint },
    { key: 'tasks', label: t('nav_tasks'), icon: ListChecks },
    { key: 'gifts', label: t('nav_gifts'), icon: Gift },
  ];

  return (
    <div className={`${tab === 'home' ? 'notcoin-bg' : 'notcoin-bg-subtle'} mx-auto min-h-screen max-w-md pb-28 text-ink`}>
      {/* Top bar: compact avatar icon (no profile text) + currency pill */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 bg-black/55 px-4 pb-2.5 pt-3 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          className="relative flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.07] p-0.5 backdrop-blur-md transition active:scale-95"
          aria-label={profile.user.displayName || 'Account'}
        >
          <span
            className="flex h-full w-full items-center justify-center rounded-full text-xs font-black text-[#161000]"
            style={{ background: 'linear-gradient(180deg, #FFE270 0%, #FFB800 100%)' }}
          >
            {(profile.user.displayName || 'G').slice(0, 1).toUpperCase()}
          </span>
          {profile.unreadNotifications > 0 && (
            <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold text-[#161000] ring-2 ring-black">
              {profile.unreadNotifications}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.06] px-2 py-1 backdrop-blur-md">
          {tab !== 'home' && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 text-gold-light">
              <SparkIcon size={15} />
              <span className="num text-[12.5px]">{fmt(profile.wallets.SPARK)}</span>
            </span>
          )}
          <span className="flex items-center gap-1 px-1.5 py-0.5 text-ink">
            <DnaIcon size={15} />
            <span className="num text-[12.5px]">{fmt(profile.wallets.DNA)}</span>
          </span>
          <button
            type="button"
            onClick={() => setTab('gifts')}
            className="flex cursor-pointer items-center gap-1 px-1.5 py-0.5 text-ink transition active:opacity-75"
          >
            <GiftCoinIcon size={15} />
            <span className="num text-[12.5px]">{fmt(profile.wallets.GIFT_CREDITS)}</span>
          </button>
        </div>
      </header>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ x: '-50%', y: -30, opacity: 0 }}
            animate={{ x: '-50%', y: 0, opacity: 1 }}
            exit={{ x: '-50%', y: -30, opacity: 0 }}
            className="fixed left-1/2 top-3 z-[60] w-[92%] max-w-sm"
          >
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/[0.14] bg-[#1a1a1d]/95 px-4 py-3 text-center text-sm font-bold text-white shadow-chunky backdrop-blur-xl">
              <span className={`h-2 w-2 shrink-0 rounded-full ${toast.tone === 'success' ? 'bg-gold' : 'bg-candy-red'}`} />
              {toast.msg}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="px-4 pt-2">
        {tab === 'home' && <HomeView {...viewProps} />}
        {tab === 'adventure' && <AdventureView {...viewProps} />}
        {tab === 'pets' && <PetsView {...viewProps} />}
        {tab === 'tasks' && <TasksView {...viewProps} />}
        {tab === 'gifts' && <GiftsView {...viewProps} />}
      </main>

      <ProfileSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        setLocale={setLocale}
        {...viewProps}
      />

      {/* Signature Notcoin floating frosted glass dock */}
      <nav
        aria-label="Main"
        className="pointer-events-none fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 px-3"
        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
      >
        <div className="notcoin-dock pointer-events-auto grid grid-cols-5 divide-x divide-white/[0.06] p-1.5">
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  haptic('light');
                  setTab(item.key);
                }}
                className={`relative flex cursor-pointer flex-col items-center gap-1 rounded-2xl py-2 text-[10.5px] font-bold transition-colors ${
                  active ? 'text-gold-light' : 'text-ink-soft hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="notcoin-dock-active"
                    className="absolute inset-0 rounded-2xl bg-gold/[0.14] ring-1 ring-gold/30"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <item.icon className="relative h-[20px] w-[20px]" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                <span className="relative leading-none">{item.label}</span>
                {!!item.badge && (
                  <span className="absolute right-2 top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-black text-[#161000] ring-2 ring-[#18181b]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
