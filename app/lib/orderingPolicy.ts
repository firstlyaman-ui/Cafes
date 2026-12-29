/**
 * A last call only closes ordering until the next day: once it ended more than
 * this long ago, the cafe takes orders again. Without this, a last call left on
 * overnight kept the menu closed for good. The server uses the same rule.
 */
export const LAST_CALL_HOLD_MS = 10 * 60 * 60 * 1000;

export function lastCallActive(cafe: {
  lastCallEnabled?: boolean;
  lastCallEndsAt?: number | null;
}) {
  return !!(cafe.lastCallEnabled && cafe.lastCallEndsAt && Number(cafe.lastCallEndsAt) > 0);
}

export function lastCallExpired(cafe: {
  lastCallEnabled?: boolean;
  lastCallEndsAt?: number | null;
}, now = Date.now()) {
  if (!cafe.lastCallEnabled) return false;
  const ends = cafe.lastCallEndsAt == null ? null : Number(cafe.lastCallEndsAt);
  if (!ends) return false;
  return ends <= now && now - ends < LAST_CALL_HOLD_MS;
}

