import { useState } from 'react';
import { haptic } from '../components/ui';
import { apiRequest } from './api';
import { showMonetagRewarded } from './monetag';

export type AdPlacement =
  | 'bonus'
  | 'expedition_double'
  | 'expedition_speedup'
  | 'energy'
  | 'booster_full_energy'
  | 'booster_turbo';

export interface AdReward {
  rewardSpark?: number;
  rewardGiftCoins?: number;
}

interface Options {
  t: (k: string) => string;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  fail: (err: unknown) => void;
  onRefresh: () => void;
}

/**
 * Shows one rewarded ad and waits for the server to confirm it. `watch` resolves to the
 * reward once the server applied it, or null (the player has already been told why).
 */
export function useRewardedAd({ t, notify, fail, onRefresh }: Options) {
  const [adBusy, setAdBusy] = useState(false);

  const watch = async (placement: AdPlacement, targetId?: string): Promise<AdReward | null> => {
    setAdBusy(true);
    try {
      const start = await apiRequest<{ provider: 'monetag' | 'sandbox'; zoneId?: string; ymid?: string }>(
        '/v1/ads/rewarded/start',
        { method: 'POST', body: JSON.stringify({ placement, targetId }) },
      );

      if (start.provider === 'sandbox' || !start.zoneId || !start.ymid) {
        const impressionId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const res = await apiRequest<AdReward>('/v1/ads/rewarded', {
          method: 'POST',
          body: JSON.stringify({ providerId: 'adsgram_sandbox', impressionId, placement, targetId }),
        });
        haptic('success');
        onRefresh();
        return res;
      }

      try {
        await showMonetagRewarded(start.zoneId, start.ymid);
      } catch {
        // Monetag may still confirm the view; the status check below decides.
      }

      // The reward is granted by Monetag's server postback; wait briefly for it.
      for (let i = 0; i < 12; i++) {
        const st = await apiRequest<any>(`/v1/ads/rewarded/${encodeURIComponent(start.ymid)}`);
        if (st.status === 'VERIFIED') {
          haptic('success');
          onRefresh();
          return st;
        }
        if (st.status === 'REJECTED') {
          haptic('error');
          notify(t('ad_unavailable'));
          onRefresh();
          return null;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      notify(t('ad_pending'));
      onRefresh();
      return null;
    } catch (err) {
      fail(err);
      return null;
    } finally {
      setAdBusy(false);
    }
  };

  return { adBusy, watch };
}
