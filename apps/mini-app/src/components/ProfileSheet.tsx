import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, Check, Compass, Flame, Globe, Heart, History, PawPrint, Pencil, Trophy, User } from 'lucide-react';
import type { ViewProps } from '../App';
import type { Locale } from '../i18n/translations';
import { apiRequest } from '../lib/api';
import { fmt } from '../lib/game';
import { DnaIcon, EmptyState, Segmented, Sheet, SparkIcon, haptic } from './ui';
import { GiftCoinIcon } from './CreatureArt';

interface Props extends ViewProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  setLocale: (l: Locale) => void;
}

const LANGS: { code: Locale; label: string }[] = [
  { code: 'uz', label: "O'zbek" },
  { code: 'ru', label: 'Русский' },
  { code: 'en', label: 'English' },
];

export const ProfileSheet: React.FC<Props> = ({ open, onClose, locale, setLocale, profile, onRefresh, t, notify, fail }) => {
  const [section, setSection] = useState<'me' | 'inbox' | 'history'>('me');
  const [name, setName] = useState<string | null>(null);
  const [haptics, setHaptics] = useState(() => localStorage.getItem('gp_haptics') !== 'false');
  const user = profile.user;

  const inbox = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<{ notifications: any[] }>('/v1/notifications'),
    enabled: open && section === 'inbox',
  });
  const history = useQuery({
    queryKey: ['ledger'],
    queryFn: () => apiRequest<{ transactions: any[] }>('/v1/ledger/history'),
    enabled: open && section === 'history',
  });

  useEffect(() => {
    if (open && section === 'inbox' && inbox.data?.notifications.some((n) => !n.isRead)) {
      apiRequest('/v1/notifications/read-all', { method: 'POST' }).then(onRefresh).catch(() => {});
    }
  }, [open, section, inbox.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSettings = async (body: Record<string, unknown>, ok?: string) => {
    try {
      await apiRequest('/v1/users/settings', { method: 'PATCH', body: JSON.stringify(body) });
      if (ok) notify(ok);
      onRefresh();
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };

  const unread = profile.unreadNotifications ?? 0;

  return (
    <Sheet open={open} onClose={onClose} title={user.displayName || ''}>
      <div className="space-y-4">
        <Segmented
          value={section}
          onChange={setSection}
          options={[
            { value: 'me', label: <><User className="h-3.5 w-3.5" aria-hidden="true" />{t('prof_me')}</> },
            { value: 'inbox', label: <><Bell className="h-3.5 w-3.5" aria-hidden="true" />{t('prof_inbox')}{unread ? ` (${unread})` : ''}</> },
            { value: 'history', label: <><History className="h-3.5 w-3.5" aria-hidden="true" />{t('prof_history')}</> },
          ]}
        />

        {section === 'me' && (
          <>
            <div className="card flex items-center gap-3 p-3">
              <div
                className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl font-display text-xl font-black text-[#161000]"
                style={{
                  width: 52,
                  height: 52,
                  background: 'linear-gradient(180deg, #FFE270 0%, #FFB800 100%)',
                }}
              >
                {(user.displayName ?? user.username ?? '?').slice(0, 1).toUpperCase()}
              </div>
              {name !== null ? (
                <form
                  className="flex min-w-0 flex-1 gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await saveSettings({ displayName: name }, t('saved'))) setName(null);
                  }}
                >
                  <input
                    autoFocus
                    value={name}
                    maxLength={64}
                    onChange={(e) => setName(e.target.value)}
                    className="field min-w-0 flex-1"
                  />
                  <button type="submit" disabled={name.trim().length < 2} className="btn btn-gold px-3">
                    <Check className="h-5 w-5" />
                  </button>
                </form>
              ) : (
                <button type="button" onClick={() => setName(user.displayName ?? '')} className="min-w-0 flex-1 cursor-pointer text-left">
                  <div className="flex items-center gap-1.5 font-display text-lg font-bold tracking-tight">
                    <span className="truncate">{user.displayName}</span> <Pencil className="h-4 w-4 shrink-0 text-ink-faint" />
                  </div>
                  {user.username && <div className="text-xs font-semibold text-ink-soft">@{user.username}</div>}
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Stat icon={<Compass className="h-4 w-4 text-gold-light" />} value={user.totalExpeditions ?? 0} label={t('st_expeditions')} />
              <Stat icon={<Heart className="h-4 w-4 text-candy-pink" />} value={user.totalCareActions ?? 0} label={t('st_care')} />
              <Stat icon={<Trophy className="h-4 w-4 text-gold" />} value={user.battlesWon ?? 0} label={t('st_wins')} />
              <Stat icon={<PawPrint className="h-4 w-4 text-candy-blue" />} value={profile.pets?.length ?? 0} label={t('st_pets')} />
              <Stat icon={<Flame className="h-4 w-4 text-candy-orange" />} value={user.loginStreak ?? 1} label={t('st_streak')} />
              <Stat icon={<SparkIcon size={16} />} value={fmt(profile.wallets?.SPARK ?? 0)} label="SPARK" />
            </div>

            <div className="card space-y-3.5 p-3.5">
              <div className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight">
                <Globe className="h-4 w-4 text-gold-light" aria-hidden="true" />
                {t('language')}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {LANGS.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      setLocale(l.code);
                      localStorage.setItem('gp_locale', l.code);
                      saveSettings({ locale: l.code });
                    }}
                    className={`btn px-2 py-2.5 text-xs ${locale === l.code ? 'btn-gold' : 'btn-white'}`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <div className="h-px bg-white/[0.07]" />
              <Toggle
                label={t('set_reminders')}
                hint={t('set_reminders_hint')}
                value={user.botNotifications !== false}
                onChange={(v) => saveSettings({ botNotifications: v }, v ? t('reminders_on') : t('reminders_off'))}
              />
              <Toggle
                label={t('set_haptics')}
                value={haptics}
                onChange={(v) => {
                  setHaptics(v);
                  localStorage.setItem('gp_haptics', String(v));
                  if (v) haptic('medium');
                }}
              />
            </div>
            {profile.isSandbox && <p className="text-center text-xs font-semibold text-ink-faint">Sandbox · v{profile.version}</p>}
          </>
        )}

        {section === 'inbox' &&
          (inbox.isLoading ? (
            <EmptyState emoji="⏳" text={t('loading')} />
          ) : !inbox.data?.notifications.length ? (
            <EmptyState emoji="📭" text={t('inbox_empty')} />
          ) : (
            <div className="space-y-2">
              {inbox.data.notifications.map((n) => (
                <div key={n.id} className={`card flex gap-3 p-3 ${n.isRead ? '' : 'border-gold/40 bg-gold/[0.06]'}`}>
                  <Bell className="mt-0.5 h-5 w-5 shrink-0 text-gold-light" />
                  <div className="min-w-0">
                    <div className="font-bold leading-tight">{n.title}</div>
                    <div className="text-sm font-medium text-ink-soft">{n.body}</div>
                    <div className="mt-0.5 text-[11px] font-semibold text-ink-faint">{new Date(n.createdAt).toLocaleString()}</div>
                  </div>
                </div>
              ))}
            </div>
          ))}

        {section === 'history' &&
          (history.isLoading ? (
            <EmptyState emoji="⏳" text={t('loading')} />
          ) : !history.data?.transactions.length ? (
            <EmptyState emoji="📜" text={t('history_empty')} />
          ) : (
            <div className="card divide-y divide-white/[0.07] px-3.5">
              {history.data.transactions.map((tx) => (
                <div key={tx.id} className="flex items-center gap-2.5 py-2.5 text-sm">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">
                    {tx.currency === 'SPARK' ? (
                      <SparkIcon size={18} />
                    ) : tx.currency === 'DNA' ? (
                      <DnaIcon size={18} />
                    ) : (
                      <GiftCoinIcon size={18} />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{txLabel(tx, t)}</div>
                    <div className="text-[11px] font-semibold text-ink-faint">{new Date(tx.createdAt).toLocaleString()}</div>
                  </div>
                  <span className={`num text-sm ${tx.deltaAvailable >= 0 ? 'text-candy-green' : 'text-candy-pink'}`}>
                    {tx.deltaAvailable >= 0 ? '+' : ''}
                    {fmt(tx.deltaAvailable)}
                  </span>
                </div>
              ))}
            </div>
          ))}
      </div>
    </Sheet>
  );
};

function txLabel(tx: any, t: (k: string) => string): string {
  const route = `${tx.source ?? ''} ${tx.destination ?? ''}`;
  let key = `tx_${tx.type}`;
  if (route.includes('hatchery')) key = tx.deltaAvailable < 0 ? 'tx_EGG_PURCHASE' : 'tx_EGG_REWARD';
  else if (route.includes('sink:species')) key = 'tx_SPECIES_UNLOCK';
  else if (route.includes('sink:skin')) key = 'tx_SKIN_PURCHASE';
  const text = t(key);
  return text === key ? tx.type : text;
}

const Stat: React.FC<{ icon: React.ReactNode; value: React.ReactNode; label: string }> = ({ icon, value, label }) => (
  <div className="card flex flex-col items-center gap-1 p-2.5 text-center">
    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06]">{icon}</div>
    <div className="num text-[15px] leading-tight text-white">{value}</div>
    <div className="w-full truncate text-[10px] font-semibold text-ink-soft">{label}</div>
  </div>
);

const Toggle: React.FC<{ label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, hint, value, onChange }) => (
  <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className="flex w-full cursor-pointer items-center gap-3 text-left">
    <div className="min-w-0 flex-1">
      <div className="text-sm font-bold">{label}</div>
      {hint && <div className="text-xs font-medium text-ink-soft">{hint}</div>}
    </div>
    <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${value ? 'bg-gold' : 'bg-white/15'}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? 'left-6' : 'left-1'}`} />
    </span>
  </button>
);
