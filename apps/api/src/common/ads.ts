/** Monetag zone id when the provider is fully configured, else null. */
export function monetagZoneId(): string | null {
  const zone = (process.env.MONETAG_ZONE_ID || '').trim();
  return /^\d+$/.test(zone) && (process.env.MONETAG_POSTBACK_SECRET || '').length > 0 ? zone : null;
}
