/**
 * Monetag Telegram Mini App SDK (official `monetag-tg-sdk` package). Showing an ad with
 * { ymid } makes Monetag send that ymid to our server postback, which grants the reward.
 */
import createAdHandler from 'monetag-tg-sdk';

/** Shows one Rewarded Interstitial. Resolves when the ad is closed; rejects if none could be shown. */
export async function showMonetagRewarded(zoneId: string, ymid: string): Promise<void> {
  const show = createAdHandler(Number(zoneId));
  // Per Monetag docs a Rewarded Interstitial is show_XXX({ ymid }) with no type;
  // the package's typings require `type`, hence the cast.
  await show({ ymid } as Parameters<typeof show>[0]);
}
