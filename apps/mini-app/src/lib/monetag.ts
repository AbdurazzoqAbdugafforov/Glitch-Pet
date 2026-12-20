/**
 * Monetag Telegram Mini App SDK loader. The SDK script defines a global
 * `show_<zoneId>` function; calling it with { ymid } shows a Rewarded Interstitial
 * and Monetag later sends the same ymid to our server postback, which grants the reward.
 */
type ShowFn = (opts?: { ymid?: string }) => Promise<unknown>;

const loading = new Map<string, Promise<ShowFn>>();

function loadSdk(zoneId: string): Promise<ShowFn> {
  const fnName = `show_${zoneId}`;
  const existing = (window as any)[fnName] as ShowFn | undefined;
  if (typeof existing === 'function') return Promise.resolve(existing);
  const cached = loading.get(zoneId);
  if (cached) return cached;

  const p = new Promise<ShowFn>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://libtl.com/sdk.js';
    script.async = true;
    script.dataset.zone = zoneId;
    script.dataset.sdk = fnName;
    const timer = window.setTimeout(() => reject(new Error('AD_SDK_TIMEOUT')), 15000);
    script.onload = () => {
      // The SDK may define the function a tick after onload.
      let tries = 0;
      const poll = () => {
        const fn = (window as any)[fnName] as ShowFn | undefined;
        if (typeof fn === 'function') {
          window.clearTimeout(timer);
          resolve(fn);
        } else if (tries++ < 50) {
          window.setTimeout(poll, 100);
        } else {
          window.clearTimeout(timer);
          reject(new Error('AD_SDK_UNAVAILABLE'));
        }
      };
      poll();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('AD_SDK_UNAVAILABLE'));
    };
    document.head.appendChild(script);
  });
  loading.set(zoneId, p);
  p.catch(() => loading.delete(zoneId));
  return p;
}

/** Shows one rewarded ad. Resolves when the ad finishes; rejects if none could be shown. */
export async function showMonetagRewarded(zoneId: string, ymid: string): Promise<void> {
  const show = await loadSdk(zoneId);
  await show({ ymid });
}
