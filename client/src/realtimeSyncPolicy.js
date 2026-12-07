export const REALTIME_RENEW_EARLY_MS = 10_000;
export const REALTIME_RECONNECT_BASE_MS = 1_000;
export const REALTIME_RECONNECT_MAX_MS = 30_000;
export const REALTIME_RENEW_RETRY_MS = 1_000;

export function getRealtimeRenewalDelay(expiresAt, now = Date.now()) {
  const expiry = Number(expiresAt);
  if (!Number.isFinite(expiry)) return REALTIME_RENEW_RETRY_MS;
  return Math.max(0, expiry - now - REALTIME_RENEW_EARLY_MS);
}

export function getRealtimeReconnectDelay(attempt = 0) {
  const safeAttempt = Math.max(0, Math.floor(Number(attempt) || 0));
  return Math.min(
    REALTIME_RECONNECT_MAX_MS,
    REALTIME_RECONNECT_BASE_MS * (2 ** Math.min(safeAttempt, 5))
  );
}
