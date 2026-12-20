import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCircle2, Clock, Flame, Gift, Lock, Package, Sparkles, Star, Trophy, TrendingUp, Users } from 'lucide-react';
import type { ViewProps } from '../App';
import { GiftCoinIcon } from '../components/CreatureArt';
import { TelegramGiftSticker } from '../components/TelegramGiftSticker';
import { EmptyState, ProgressBar, Segmented, Sheet, haptic } from '../components/ui';
import { apiRequest } from '../lib/api';
import { RARITY_COLORS, fmt } from '../lib/game';

const CATEGORIES = ['ALL', 'COMMON', 'RARE', 'EPIC', 'LEGENDARY', 'LIMITED_EDITION'];

const REQS: { key: string; icon: React.ElementType }[] = [
  { key: 'qualifiedReferrals', icon: Users },
  { key: 'petLevel', icon: TrendingUp },
  { key: 'evolutionStage', icon: Sparkles },
  { key: 'battlesWon', icon: Trophy },
  { key: 'loginStreak', icon: Flame },
];

const STATUS_TONE: Record<string, string> = {
  WAITING_FOR_STARS: 'bg-gold/15 text-gold-light',
  DELIVERED: 'bg-candy-green/15 text-candy-green',
  CANCELLED: 'bg-white/[0.08] text-ink-soft',
  FAILED: 'bg-candy-red/20 text-candy-red',
};

export const GiftsView: React.FC<ViewProps> = ({ profile, onRefresh, t, notify, fail }) => {
  const [mode, setMode] = useState<'shop' | 'orders'>('shop');
  const [category, setCategory] = useState('ALL');
  const [selected, setSelected] = useState<any | null>(null);
  const [order, setOrder] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const giftsQuery = useQuery({ queryKey: ['gifts'], queryFn: () => apiRequest<{ gifts: any[] }>('/v1/gifts') });
  const ordersQuery = useQuery({ queryKey: ['gift-orders'], queryFn: () => apiRequest<{ orders: any[] }>('/v1/gifts/orders') });

  const gifts = (giftsQuery.data?.gifts ?? []).filter((g) => category === 'ALL' || g.category === category);
  const orders = ordersQuery.data?.orders ?? [];
  const balance = profile.wallets?.GIFT_CREDITS ?? 0;
  const earned = profile.giftCoinStats?.dailyEarned ?? 0;
  const cap = profile.giftCoinStats?.dailyCap ?? 10;

  const refreshAll = () => {
    ordersQuery.refetch();
    giftsQuery.refetch();
    onRefresh();
  };

  const redeem = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const idempotencyKey = `rdm_${selected.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest<{ redemption: any }>('/v1/gifts/redeem', {
        method: 'POST',
        body: JSON.stringify({ giftId: selected.id, idempotencyKey, acceptStarsCommission: true, paymentCurrency: 'GIFT_CREDITS' }),
      });
      setSelected(null);
      setOrder(res.redemption);
      haptic('success');
      const tg = (window as any).Telegram?.WebApp;
      if (!res.redemption.isSandbox && res.redemption.invoiceUrl && tg?.openInvoice) {
        tg.openInvoice(res.redemption.invoiceUrl, () => refreshAll());
      }
      notify(t('gift_reserved'));
      refreshAll();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const orderAction = async (path: string, ok: string) => {
    setBusy(true);
    try {
      const res = await apiRequest<any>(path, { method: 'POST' });
      setOrder(res.redemption ?? res.order);
      notify(ok);
      refreshAll();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card flex items-center gap-3.5 border-gold/25 bg-gold/[0.06] p-3.5">
        <GiftCoinIcon size={44} />
        <div className="min-w-0 flex-1">
          <div className="num text-2xl leading-none text-white">{fmt(balance)}</div>
          <div className="mt-0.5 text-xs font-semibold text-gold-light">Gift Coins</div>
          <div className="mt-2 flex items-center gap-2">
            <ProgressBar value={(earned / Math.max(1, cap)) * 100} height={6} className="flex-1" />
            <span className="num text-[11px] text-ink-soft">
              {t('gift_today')} {earned}/{cap}
            </span>
          </div>
        </div>
      </div>
      <p className="-mt-2 px-2 text-center text-xs font-medium text-ink-faint">{t('gift_how')}</p>

      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'shop', label: <><Gift className="h-4 w-4" aria-hidden="true" />{t('gift_shop')}</> },
          { value: 'orders', label: <><Package className="h-4 w-4" aria-hidden="true" />{t('gift_orders')}{orders.length ? ` (${orders.length})` : ''}</> },
        ]}
      />

      {mode === 'shop' ? (
        <>
          <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`chip shrink-0 cursor-pointer border px-3 py-1.5 text-xs transition ${
                  category === c
                    ? 'border-gold bg-gold text-[#161000]'
                    : 'border-white/[0.08] bg-white/[0.05] text-ink-soft'
                }`}
              >
                {c === 'ALL' ? t('all') : t(`rarity_${c}`)}
              </button>
            ))}
          </div>
          {giftsQuery.isLoading ? (
            <EmptyState emoji="⏳" text={t('loading')} />
          ) : gifts.length === 0 ? (
            <EmptyState emoji="🎁" text={t('gift_none')} />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {gifts.map((g) => {
                const c = RARITY_COLORS[g.category] ?? { bg: 'rgba(255,184,0,0.14)', text: '#FFE57F' };
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelected(g)}
                    className="card relative flex cursor-pointer flex-col items-center p-3 transition active:scale-[0.98]"
                  >
                    {!g.allRequirementsMet && (
                      <span className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 backdrop-blur">
                        <Lock className="h-3.5 w-3.5 text-ink-soft" />
                      </span>
                    )}
                    {g.remainingStock !== null && g.remainingStock !== undefined && (
                      <span className="chip absolute right-2.5 top-2.5 bg-gold/20 px-2 py-0.5 text-[10px] text-gold-light">
                        {g.remainingStock} {t('left')}
                      </span>
                    )}
                    <div className="my-1 flex h-24 w-full items-center justify-center rounded-2xl" style={{ background: c.bg }}>
                      <TelegramGiftSticker sticker={g.telegramSticker} size={78} name={g.name} />
                    </div>
                    <div className="mt-1 w-full truncate text-center text-sm font-bold text-white">{g.name}</div>
                    <div className="mt-1 flex items-center gap-1 num text-[15px] text-gold-light">
                      <GiftCoinIcon size={17} /> {fmt(g.giftCoinPrice)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : orders.length === 0 ? (
        <EmptyState emoji="📦" text={t('orders_none')} />
      ) : (
        <div className="card divide-y divide-white/[0.07] overflow-hidden">
          {orders.map((o) => (
            <button key={o.id} type="button" onClick={() => setOrder(o)} className="flex w-full cursor-pointer items-center gap-3 p-3.5 text-left transition active:bg-white/[0.04]">
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold text-white">{o.giftName}</div>
                <div className="text-[11px] font-semibold text-ink-faint">{new Date(o.createdAt).toLocaleString()}</div>
              </div>
              <span className={`chip text-[11px] ${STATUS_TONE[o.status] ?? 'bg-white/10 text-ink-soft'}`}>{t(`ord_${o.status}`)}</span>
            </button>
          ))}
        </div>
      )}

      {/* Gift detail */}
      <Sheet open={!!selected} onClose={() => setSelected(null)}>
        {selected && (
          <div className="space-y-4 text-center">
            <div className="flex justify-center">
              <TelegramGiftSticker sticker={selected.telegramSticker} size={132} name={selected.name} />
            </div>
            <div>
              <div className="font-display text-xl font-extrabold tracking-tight">{selected.name}</div>
              {selected.description && <p className="mt-1 text-sm font-medium text-ink-soft">{selected.description}</p>}
            </div>
            <div className="card space-y-2 p-3.5 text-left">
              <div className="font-display text-[15px] font-bold tracking-tight">{t('gift_reqs')}</div>
              {REQS.map(({ key, icon: Icon }) => {
                const r = selected.requirementChecks?.[key];
                if (!r || (key === 'evolutionStage' && r.required <= 1)) return null;
                return (
                  <div key={key} className={`flex items-center gap-2.5 text-sm font-semibold ${r.met ? 'text-gold-light' : 'text-ink-soft'}`}>
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.06]">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className="flex-1">{t(`req_${key}`)}</span>
                    <span className="num text-xs">
                      {Math.min(r.current, r.required)}/{r.required}
                    </span>
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full ${r.met ? 'bg-gold text-[#161000]' : 'bg-white/10'}`}>
                      {r.met && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-center gap-1.5 rounded-2xl border border-gold/25 bg-gold/10 p-3 text-xs font-bold text-gold-light">
              <Star className="h-4 w-4 fill-gold text-gold" aria-hidden="true" />
              {t('gift_commission').replace('{n}', String(selected.starsCommission ?? profile.economy?.defaultStarsCommission ?? ''))}
            </div>
            <button
              type="button"
              disabled={busy || !selected.allRequirementsMet || balance < selected.giftCoinPrice}
              onClick={redeem}
              className="btn btn-gold w-full py-3.5 text-base"
            >
              {!selected.allRequirementsMet ? (
                <><Lock className="h-4 w-4" /> {t('gift_locked')}</>
              ) : balance < selected.giftCoinPrice ? (
                t('gift_not_enough')
              ) : (
                <>{t('gift_get')} · <GiftCoinIcon size={18} /> {fmt(selected.giftCoinPrice)}</>
              )}
            </button>
          </div>
        )}
      </Sheet>

      {/* Order detail */}
      <Sheet open={!!order} onClose={() => setOrder(null)}>
        {order && (
          <div className="space-y-3 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gold/15 text-gold-light ring-1 ring-gold/30">
              {order.status === 'DELIVERED' ? (
                <CheckCircle2 className="h-8 w-8 text-candy-green" />
              ) : order.status === 'WAITING_FOR_STARS' ? (
                <Clock className="h-8 w-8 text-gold-light" />
              ) : (
                <Package className="h-8 w-8 text-ink-soft" />
              )}
            </div>
            <div className="font-display text-xl font-extrabold tracking-tight">{order.giftName}</div>
            <span className={`chip ${STATUS_TONE[order.status] ?? 'bg-white/10 text-ink-soft'}`}>{t(`ord_${order.status}`)}</span>
            <div className="card grid grid-cols-2 gap-2 p-3 text-sm font-bold">
              <div>
                <div className="text-[11px] text-ink-soft">Gift Coins</div>
                <div className="mt-0.5 flex items-center justify-center gap-1 text-gold-light"><GiftCoinIcon size={16} /> {fmt(order.paymentAmount ?? 0)}</div>
              </div>
              <div>
                <div className="text-[11px] text-ink-soft">Telegram Stars</div>
                <div className="mt-0.5 text-white">⭐ {order.starsCommission}</div>
              </div>
            </div>
            {order.status === 'WAITING_FOR_STARS' && (
              <div className="space-y-2">
                {order.isSandbox ? (
                  <button type="button" disabled={busy} onClick={() => orderAction(`/v1/sandbox/payments/${order.id}/confirm`, t('ord_paid'))} className="btn btn-gold w-full">
                    {t('ord_sandbox_pay')}
                  </button>
                ) : (
                  order.invoiceUrl && (
                    <button type="button" disabled={busy} onClick={() => (window as any).Telegram?.WebApp?.openInvoice?.(order.invoiceUrl, () => refreshAll())} className="btn btn-gold w-full">
                      ⭐ {t('ord_pay')}
                    </button>
                  )
                )}
                <button type="button" disabled={busy} onClick={() => orderAction(`/v1/gifts/orders/${order.id}/cancel`, t('ord_cancelled'))} className="btn btn-white w-full">
                  {t('ord_cancel')}
                </button>
              </div>
            )}
            {order.status === 'DELIVERED' && <p className="text-sm font-medium text-ink-soft">{t('ord_delivered_desc')}</p>}
          </div>
        )}
      </Sheet>
    </div>
  );
};
